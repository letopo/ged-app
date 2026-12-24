#!/bin/bash
# ─────────────────────────────────────────────────────────────────────────────
#  Réplicat de secours — copie depuis la production, côté RÉPLICAT (ged1)
#
#    synchro.sh base       copie la base si elle a changé (toutes les 2 min)
#    synchro.sh fichiers   copie les fichiers nouveaux ou modifiés (toutes les 2 min)
#    synchro.sh etat       résumé lisible de la dernière copie
#
#  Sur le réplicat, seule la base PostgreSQL tourne : la GED (backend, frontend)
#  reste arrêtée, donc aucun e-mail, notification ni synchronisation Sage/DME
#  ne part en double. Si la GED tourne ici (bascule faite), la copie s'arrête
#  d'elle-même pour ne jamais écraser les saisies faites sur ce serveur.
#
#  crontab de l'utilisateur ged :
#    */2 * * * * flock -n /home/ged/replicat/base.lock     /home/ged/ged-app/scripts/replicat/synchro.sh base
#    */2 * * * * flock -n /home/ged/replicat/fichiers.lock /home/ged/ged-app/scripts/replicat/synchro.sh fichiers
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

PROD="${PROD:-ged@192.168.1.186}"
REP="$HOME/replicat"
CLE="$REP/cle"
APP="$HOME/ged-app"
SSH_OPTS=(-i "$CLE/id_ed25519" -o BatchMode=yes -o ConnectTimeout=10
          -o ServerAliveInterval=15 -o ServerAliveCountMax=4
          -o UserKnownHostsFile="$CLE/known_hosts" -o StrictHostKeyChecking=yes)
# Au plus 500 suppressions par passage : si les fichiers disparaissaient en
# masse en production (erreur, volume vidé), le réplicat les garde.
MAX_SUPPRESSIONS="${MAX_SUPPRESSIONS:-500}"
# Débit maximal de la copie des fichiers (Ko/s) : laisse le réseau et le disque
# de la production aux utilisateurs.
DEBIT_MAX="${DEBIT_MAX:-20000}"

mkdir -p "$REP/etat" "$REP/journal" "$REP/base"
QUOI="${1:-}"

journal() { printf '%s %s\n' "$(date '+%F %T')" "$*" >> "$REP/journal/$QUOI-$(date +%F).log"; }
succes()  { date '+%F %T' > "$REP/etat/$QUOI.ok"; rm -f "$REP/etat/$QUOI.erreur"; journal "OK $*"; }
echec()   { printf '%s %s\n' "$(date '+%F %T')" "$*" > "$REP/etat/$QUOI.erreur"; journal "ERREUR $*"; exit 1; }
trap 'echec "ligne $LINENO : $BASH_COMMAND"' ERR

valeur() { grep -E "^$1=" "$APP/.env" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '"'"'"; }
DBU="$(valeur DB_USER)"; DBU="${DBU:-ged_user}"
DBN="$(valeur DB_NAME)"; DBN="${DBN:-ged_db}"

garde_fou() {
  # La GED tourne ici : ce serveur est la production, on ne copie plus rien.
  if docker ps --format '{{.Names}}' | grep -qx ged-backend; then
    echo "GED active sur ce serveur (bascule faite) : copie arrêtée" > "$REP/etat/$QUOI.erreur"
    journal "ARRÊT : ged-backend tourne sur ce serveur"
    exit 0
  fi
  docker ps --format '{{.Names}}' | grep -qx ged-postgres || echec "ged-postgres n'est pas démarré"
}

psql_local() {
  docker exec -i -e PGOPTIONS='-c client_min_messages=warning' ged-postgres \
    psql -v ON_ERROR_STOP=1 -q -tA -U "$DBU" "$@" > /dev/null
}

copier_base() {
  garde_fou
  local position precedente
  position="$(ssh "${SSH_OPTS[@]}" "$PROD" position | tr -d '[:space:]')"
  [ -n "$position" ] || echec "position du journal illisible"
  precedente="$(cat "$REP/etat/base.position" 2>/dev/null || true)"
  if [ "$position" = "$precedente" ]; then
    date '+%F %T' > "$REP/etat/base.ok"; rm -f "$REP/etat/base.erreur"
    return 0   # rien n'a changé : pas de copie, pas de ligne de journal
  fi

  local t0 fichier="$REP/base/en-cours.dump"
  t0=$(date +%s)
  ssh "${SSH_OPTS[@]}" "$PROD" dump > "$fichier"
  [ -s "$fichier" ] || echec "copie de la base vide"
  docker exec -i ged-postgres pg_restore -l < "$fichier" > /dev/null || echec "copie de la base illisible"

  # Restauration dans une base à côté, puis échange des noms : si quelque chose
  # échoue, la copie précédente reste intacte.
  psql_local -d postgres \
    -c "DROP DATABASE IF EXISTS ${DBN}_nouvelle" \
    -c "CREATE DATABASE ${DBN}_nouvelle OWNER $DBU"
  # Une seule transaction, sans attendre l'écriture disque à chaque ordre :
  # ~3 s au lieu de ~65 s sur le disque de la VM (base jetable si coupure).
  docker exec -i -e PGOPTIONS='-c synchronous_commit=off -c client_min_messages=warning' ged-postgres \
    pg_restore -U "$DBU" -d "${DBN}_nouvelle" --exit-on-error --single-transaction < "$fichier"
  psql_local -d postgres \
    -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$DBN' AND pid <> pg_backend_pid()" \
    -c "DROP DATABASE IF EXISTS ${DBN}_precedente" \
    -c "ALTER DATABASE $DBN RENAME TO ${DBN}_precedente" \
    -c "ALTER DATABASE ${DBN}_nouvelle RENAME TO $DBN" \
    -c "DROP DATABASE ${DBN}_precedente"

  mv -f "$fichier" "$REP/base/derniere.dump"
  # Une copie par heure, gardée 24 h (heure-00 … heure-23)
  local horaire
  horaire="$REP/base/heure-$(date +%H).dump"
  if [ ! -f "$horaire" ] || [ -n "$(find "$horaire" -mmin +60)" ]; then
    cp -f "$REP/base/derniere.dump" "$horaire"
  fi
  echo "$position" > "$REP/etat/base.position"
  succes "base copiée ($position, $(du -h "$REP/base/derniere.dump" | cut -f1), $(( $(date +%s) - t0 )) s)"
}

copier_fichiers() {
  garde_fou
  local t0 sortie code resume=""
  t0=$(date +%s)
  for v in uploads signatures; do
    sortie="$(docker run --rm --log-driver none \
      -v "ged-app_${v}_data:/data/$v" \
      -v "$CLE:/cle:ro" \
      ged-rsync:1 \
      rsync -a --numeric-ids --delete --max-delete="$MAX_SUPPRESSIONS" --bwlimit="$DEBIT_MAX" --stats \
        -e "ssh -i /cle/id_ed25519 -o BatchMode=yes -o ConnectTimeout=10 -o UserKnownHostsFile=/cle/known_hosts -o StrictHostKeyChecking=yes" \
        "$PROD:/data/$v/" "/data/$v/" 2>&1)" || {
      code=$?
      # 24 : des fichiers ont disparu pendant la copie (fichiers temporaires
      # supprimés par la GED) — normal, la copie est bonne.
      [ "$code" -eq 24 ] || echec "rsync $v (code $code) : $(echo "$sortie" | tail -3 | tr '\n' ' ')"
    }
    resume+="$v $(echo "$sortie" | grep -m1 'Number of regular files transferred' | grep -o '[0-9,]*$' || echo '?') fichier(s) ; "
  done
  succes "fichiers : ${resume}$(( $(date +%s) - t0 )) s"
}

etat() {
  for q in base fichiers; do
    if [ -f "$REP/etat/$q.erreur" ]; then
      echo "$q : ERREUR depuis $(cat "$REP/etat/$q.erreur")"
    fi
    echo "$q : dernière copie réussie $(cat "$REP/etat/$q.ok" 2>/dev/null || echo 'jamais')"
  done
}

case "$QUOI" in
  base)     copier_base ;;
  fichiers) copier_fichiers ;;
  etat)     trap - ERR; etat ;;
  *) echo "usage : $0 base|fichiers|etat" >&2; exit 2 ;;
esac
