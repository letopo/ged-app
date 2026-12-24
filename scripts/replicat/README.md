# Réplicat de secours de la GED

| | Production | Réplicat de secours |
|---|---|---|
| VM | `192.168.1.186` | `ged1`, IP fixe `192.168.1.13` |
| Rôle | GED en service | Base copiée toutes les 2 min, fichiers toutes les 2 min, **GED arrêtée** |

Sur le réplicat, seule la base PostgreSQL tourne. Le serveur et l'interface de la GED sont arrêtés : aucun e-mail, aucune notification et aucune synchronisation Sage ou DME ne part en double.

## Les fichiers

| Fichier | Où | Rôle |
|---|---|---|
| `synchro.sh` | ged1, crontab de `ged` | `base` : copie la base si elle a changé, la restaure à côté de l'ancienne, puis échange les deux. `fichiers` : rsync des volumes uploads et signatures. `etat` : résumé lisible. |
| `acces-replicat.sh` | production, `~/replicat/` | Commande forcée de la clé SSH de ged1 dans `~/.ssh/authorized_keys`. Elle n'autorise que `position`, `dump` et `rsync --server --sender`, avec les volumes montés en lecture seule. |
| `Dockerfile.rsync` | image `ged-rsync:1` sur les deux VM | rsync et ssh, pour lire et écrire les volumes Docker sans droits d'administrateur. |
| `bascule.sh` | ged1 | Fait de ged1 la GED de production. |

Sur ged1 :
- `~/replicat/etat/` : date de la dernière copie réussie, et dernière erreur s'il y en a une.
- `~/replicat/journal/` : un journal par jour.
- `~/replicat/base/` : `derniere.dump`, plus une copie par heure gardée 24 h (`heure-HH.dump`).

### Garde-fous

- **Rien ne passe par le journal Docker.** Le conteneur rsync tourne avec `--log-driver none`. Sans cette option, Docker enregistre tout ce que rsync envoie, c'est-à-dire les fichiers eux-mêmes. Le 24/12/2026, ce journal a rempli le disque de la production en 35 minutes et arrêté la GED.
- **Disque de la production** : aucune copie de fichiers s'il reste moins de 15 % de place libre.
- **Débit** : la copie des fichiers est limitée à 20 Mo/s (`DEBIT_MAX`).
- **Suppressions** : au plus 500 par passage (`MAX_SUPPRESSIONS`). Si des fichiers disparaissent en masse en production, le réplicat les garde.
- **Base** : la nouvelle copie est restaurée à côté de l'ancienne. Si la restauration échoue, la copie précédente reste intacte.
- **Après une bascule** : si `ged-backend` tourne sur ged1, `synchro.sh` s'arrête de lui-même. Il ne peut donc jamais écraser les saisies faites sur ged1.

## Basculer sur ged1 (panne de la production)

Dans un terminal, sur ged1 :

```sh
ssh ged@192.168.1.13
~/ged-app/scripts/replicat/bascule.sh --verifier   # contrôles seulement
~/ged-app/scripts/replicat/bascule.sh              # bascule ; taper BASCULER
```

Le script refuse de basculer si la production répond encore, que ce soit au ping, en HTTPS ou au réseau (ARP). Il refuse aussi si ged1 ne voit pas le routeur.

S'il accepte, voici ce qu'il fait :
1. il arrête les copies ;
2. il ajoute l'adresse `192.168.1.186` à ged1 ;
3. il démarre la GED.

Les postes retrouvent la GED en 1 à 5 minutes.

**Perte de données** : ce qui a été saisi en production après la dernière copie de la base, soit 2 à 4 minutes au plus.

> ⚠ **Ne pas rallumer l'ancienne VM branchée au réseau** tant que ged1 porte `.186`. Dans VMware, déconnectez d'abord sa carte réseau.

## Revenir sur l'ancienne VM (à faire à un moment calme)

1. **Rallumer l'ancienne VM avec sa carte réseau déconnectée**, puis arrêter sa GED :
   ```sh
   docker compose -f docker-compose.prod.yml stop backend frontend
   ```
2. **Sur ged1, arrêter la GED** (la base reste démarrée) :
   ```sh
   cd ~/ged-app && docker compose -f docker-compose.prod.yml stop backend frontend
   ```
3. **Copier les saisies faites sur ged1 vers l'ancienne VM**, en passant par le réseau `.13` :
   - la base : `pg_dump -Fc` sur ged1, puis `pg_restore --clean` sur l'ancienne VM ;
   - les fichiers : `rsync` de ged1 vers l'ancienne VM.
4. **Sur ged1, rendre l'adresse** :
   ```sh
   sudo ip addr del 192.168.1.186/24 dev ens160
   ```
5. **Reconnecter la carte réseau de l'ancienne VM**, puis démarrer sa GED :
   ```sh
   docker compose -f docker-compose.prod.yml up -d
   ```
6. **Sur ged1, réactiver les copies** :
   ```sh
   crontab -l | sed 's/^#BASCULE //' | crontab -
   rm ~/replicat/etat/BASCULE
   ```

## Installation (pour mémoire, 24/12/2026)

- ged1 : Ubuntu 24.04, Docker (paquets `docker.io` et `docker-compose-v2`), `~/ged-app` sur le même commit que la production.
- Les images sont chargées depuis le Mac. `.env`, `nginx/ssl` et `telechargements` sont copiés directement depuis la production.
- Les conteneurs backend et frontend de ged1 sont supprimés (`docker compose rm`), donc rien ne démarre au boot.
- Clé `~/replicat/cle/id_ed25519` de ged1, déclarée sur la production :
  ```
  command="/home/ged/replicat/acces-replicat.sh",from="192.168.1.13",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty ssh-ed25519 …
  ```
- Mise à jour de ged1 après un déploiement : recharger les mêmes images (`docker save | ssh ged@192.168.1.13 docker load`) et mettre `~/ged-app` sur le même commit.

## Limites connues

- **Même alimentation** : le 24/12, une coupure de courant a arrêté les deux VM à la même seconde. Tant que ged1 tourne sur la même machine ou le même onduleur que la production, il ne protège pas contre les coupures électriques.
- **Disque de ged1 lent** : 20 Mo/s contre 1 Go/s en production. Après une bascule, la GED serait lente. À voir côté VMware : stockage, provisionnement.
- **Bascule automatique** : pas encore active. Elle viendra après quelques jours de copies sans incident, avec 5 minutes de panne confirmée et aucun retour automatique.
- **Images de ged1** : ged1 garde les images du jour de son installation. Elles sont à remettre à jour après chaque déploiement. Sinon, une bascule ferait tourner une version plus ancienne de la GED sur une base déjà migrée, ce qui peut provoquer des erreurs. Prochaine étape : que `deploy-ubuntu-vm.sh` mette aussi ged1 à jour.
