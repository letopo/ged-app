#!/bin/sh
# ─────────────────────────────────────────────────────────────────────────────
#  Réplicat de secours — garde d'accès, côté PRODUCTION
#
#  La clé SSH du réplicat est déclarée dans ~/.ssh/authorized_keys de la
#  production avec une commande forcée :
#
#    command="/home/ged/replicat/acces-replicat.sh",from="192.168.1.13",
#    no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty ssh-ed25519 …
#
#  Quelle que soit la commande demandée par le réplicat, c'est ce script qui
#  tourne. Il n'accepte que trois choses, toutes en lecture seule :
#    position   position du journal PostgreSQL (rien de copié si elle n'a pas bougé)
#    dump       copie de la base (pg_dump, format personnalisé)
#    rsync …    lecture des fichiers (uploads, signatures), volumes montés en :ro
# ─────────────────────────────────────────────────────────────────────────────
set -eu

cmd="${SSH_ORIGINAL_COMMAND:-}"
cd "$HOME/ged-app"

valeur() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '"'"'"; }
DBU="$(valeur DB_USER)"; DBU="${DBU:-ged_user}"
DBN="$(valeur DB_NAME)"; DBN="${DBN:-ged_db}"

case "$cmd" in
  position)
    exec docker exec ged-postgres psql -U "$DBU" -d "$DBN" -tAc "select pg_current_wal_lsn()"
    ;;
  dump)
    exec docker exec ged-postgres pg_dump -U "$DBU" -d "$DBN" -Fc -Z 3
    ;;
  "rsync --server --sender "*)
    # Aucun caractère de shell, aucun chemin hors de /data
    case "$cmd" in
      *[\;\&\|\`\$\<\>\(\)\\]*|*..*) echo "commande refusée" >&2; exit 1 ;;
    esac
    # Garde-fou : jamais de copie si le disque de la production est presque plein
    libre=$(df -P / | awk 'NR==2 {print 100 - $5}')
    if [ "$libre" -lt 15 ]; then echo "disque de la production trop plein ($libre % libre)" >&2; exit 1; fi
    # --log-driver none : sans lui, Docker enregistre dans son journal tout ce
    # que rsync envoie (les fichiers eux-mêmes) et remplit le disque (24/12/2026).
    # shellcheck disable=SC2086 # découpage voulu : arguments du serveur rsync
    exec docker run --rm -i --log-driver none --network none \
      -v ged-app_uploads_data:/data/uploads:ro \
      -v ged-app_signatures_data:/data/signatures:ro \
      ged-rsync:1 $cmd
    ;;
  *)
    echo "commande refusée : réplicat en lecture seule" >&2
    exit 1
    ;;
esac
