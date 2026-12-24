#!/bin/bash
# ─────────────────────────────────────────────────────────────────────────────
#  Réplicat de secours — BASCULE : ged1 devient la GED de production
#
#  À lancer sur ged1 (192.168.1.13), dans un vrai terminal (sudo demande le
#  mot de passe) :
#
#    ~/ged-app/scripts/replicat/bascule.sh --verifier   contrôles seulement, rien ne change
#    ~/ged-app/scripts/replicat/bascule.sh              bascule (demande de taper BASCULER)
#
#  Ce que fait la bascule :
#    1. vérifie que la production (192.168.1.186) est vraiment hors ligne :
#       elle ne doit répondre ni au ping, ni en HTTPS, ni au réseau (ARP) ;
#    2. arrête les copies automatiques (crontab) et attend la fin d'une copie en cours ;
#    3. ajoute l'adresse 192.168.1.186 à ged1 (en plus de 192.168.1.13) : postes,
#       téléphones et application Android continuent sans réglage, le certificat
#       HTTPS reste valable ;
#    4. démarre la GED complète (base, serveur, interface) et vérifie qu'elle répond.
#
#  L'adresse .186 ajoutée ne survit pas à un redémarrage de ged1 : après un
#  redémarrage, relancer ce script (la GED, elle, redémarre seule).
#
#  ⚠ L'ancienne VM ne doit PAS être rallumée branchée au réseau tant que ged1
#  porte l'adresse .186 (conflit d'adresse, deux GED). Pour la rallumer :
#  déconnecter d'abord sa carte réseau dans VMware. Retour : voir README.md.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

IP_PROD="${IP_PROD:-192.168.1.186}"
PASSERELLE="${PASSERELLE:-192.168.1.254}"
CARTE="${CARTE:-ens160}"
APP="$HOME/ged-app"
REP="$HOME/replicat"
COMPOSE=(docker compose -f "$APP/docker-compose.prod.yml")

VERIFIER=0
[ "${1:-}" = "--verifier" ] && VERIFIER=1

ok()   { printf '  \033[32m✔\033[0m %s\n' "$*"; }
ko()   { printf '  \033[31m✘\033[0m %s\n' "$*"; }
info() { printf '\n\033[1m%s\033[0m\n' "$*"; }

probleme=0

info "1. La production ($IP_PROD) est-elle vraiment hors ligne ?"
if ip -4 addr show "$CARTE" | grep -q " $IP_PROD/"; then
  ko "ged1 porte déjà $IP_PROD : la bascule est déjà faite"
  probleme=1
else
  if ping -c 3 -W 2 "$IP_PROD" > /dev/null 2>&1; then
    ko "la production répond au ping"; probleme=1
  else
    ok "aucune réponse au ping"
  fi
  if curl -sk -m 8 -o /dev/null "https://$IP_PROD/api/health"; then
    ko "la GED de production répond en HTTPS"; probleme=1
  else
    ok "aucune réponse HTTPS"
  fi
  # Une machine allumée répond à l'ARP même si elle bloque le ping
  voisin="$(ip neigh show "$IP_PROD" dev "$CARTE" | head -1)"
  if echo "$voisin" | grep -qE 'REACHABLE|DELAY|PROBE'; then
    ko "une machine répond encore à l'adresse $IP_PROD sur le réseau ($voisin)"; probleme=1
  else
    ok "personne ne répond à l'adresse $IP_PROD sur le réseau"
  fi
fi

info "2. ged1 est-il prêt ?"
if ping -c 2 -W 2 "$PASSERELLE" > /dev/null 2>&1; then
  ok "le routeur $PASSERELLE répond (ged1 n'est pas isolé du réseau)"
else
  ko "le routeur $PASSERELLE ne répond pas : c'est peut-être ged1 qui est coupé du réseau"; probleme=1
fi
if docker ps --format '{{.Names}}' | grep -qx ged-postgres; then
  ok "la base de secours tourne"
else
  ko "ged-postgres n'est pas démarré"; probleme=1
fi
for q in base fichiers; do
  derniere="$(cat "$REP/etat/$q.ok" 2>/dev/null || echo 'jamais')"
  echo "    dernière copie réussie ($q) : $derniere"
done
echo "    (ce qui a été saisi en production après la dernière copie de la base est perdu)"

if [ "$VERIFIER" = 1 ]; then
  info "Contrôles terminés (--verifier) : rien n'a été modifié."
  [ "$probleme" = 0 ] && echo "  La bascule serait possible." || echo "  La bascule serait REFUSÉE."
  exit "$probleme"
fi

if [ "$probleme" != 0 ]; then
  info "Bascule REFUSÉE : la production semble encore en ligne, ou ged1 n'est pas prêt."
  echo "  Deux GED en même temps = saisies impossibles à réconcilier."
  echo "  Si vous êtes CERTAIN que l'ancienne VM est éteinte : FORCER=1 $0"
  [ "${FORCER:-0}" = 1 ] || exit 1
fi

info "Confirmation"
read -r -p "  Taper BASCULER pour faire de ged1 la GED de production : " reponse
[ "$reponse" = "BASCULER" ] || { echo "  Abandon, rien n'a été modifié."; exit 1; }

info "3. Arrêt des copies automatiques"
crontab -l 2>/dev/null | sed 's|^\(\*/2 .*replicat/synchro.sh\)|#BASCULE \1|' | crontab -
flock -w 300 "$REP/base.lock" true && flock -w 300 "$REP/fichiers.lock" true
ok "copies arrêtées"
date '+%F %T' > "$REP/etat/BASCULE"

info "4. Prise de l'adresse $IP_PROD"
sudo ip addr add "$IP_PROD/24" dev "$CARTE"
# Annonce de la nouvelle adresse au réseau (routeur, postes)
if command -v arping > /dev/null; then
  sudo arping -U -c 3 -I "$CARTE" "$IP_PROD" > /dev/null 2>&1 || true
fi
ping -c 2 -W 2 -I "$IP_PROD" "$PASSERELLE" > /dev/null 2>&1 || true
ok "ged1 répond maintenant aussi à $IP_PROD"

info "5. Démarrage de la GED"
"${COMPOSE[@]}" up -d --no-build
for i in $(seq 1 36); do
  if curl -sk -m 5 -o /dev/null -w '%{http_code}' https://127.0.0.1/api/health | grep -q 200; then
    ok "la GED répond (https://$IP_PROD)"
    info "BASCULE TERMINÉE — $(date '+%F %T')"
    echo "  Les postes retrouvent la GED en 1 à 5 minutes (le temps que le réseau oublie l'ancienne machine)."
    echo "  Ne rallumez pas l'ancienne VM branchée au réseau. Retour : scripts/replicat/README.md"
    exit 0
  fi
  sleep 5
done
ko "la GED ne répond pas après 3 minutes : voir « ${COMPOSE[*]} logs backend »"
exit 1
