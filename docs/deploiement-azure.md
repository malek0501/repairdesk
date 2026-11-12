# Mettre RepairDesk en ligne sur une VM Azure (démarrage)

Ce guide met l'application en ligne sur une petite machine virtuelle Azure, le temps de préparer le serveur en Tunisie.
Les mêmes étapes (à partir de l'étape 5) servent telles quelles pour n'importe quel serveur Ubuntu, y compris le futur
serveur tunisien.

Durée : environ 1 heure la première fois.

> **À savoir avant de commencer**
> - L'offre « Azure for Students » est prévue pour apprendre, tester et faire des démonstrations, pas pour un service
>   commercial. Utilisez-la pour le démarrage et le pilote (idéalement gratuit pour les boutiques), puis passez au
>   serveur tunisien. Lisez les conditions de l'offre.
> - Une VM B1s (1 Go de mémoire) suffit pour démarrer : mesuré à environ 300 Mo pour toute l'application, plus le
>   système. Comptez 3 à 5 boutiques. Au-delà, agrandissez la VM (étape 11).
> - Les sauvegardes doivent aussi être copiées HORS d'Azure (étape 9). Si l'abonnement étudiant est coupé ou expire,
>   tout ce qui est dans Azure devient inaccessible.

---

## 1. Sur votre PC : la clé des sauvegardes (une seule fois)

Les sauvegardes sont chiffrées. Créez la paire de clés **sur votre PC**, jamais sur le serveur :

```bash
docker run --rm --entrypoint age-keygen repairdesk-backup:local > backup-key.txt
grep "public key" backup-key.txt
```

- La ligne `# public key: age1...` est la **clé publique** : elle ira sur le serveur.
- Le fichier `backup-key.txt` est la **clé privée** : rangez-le dans un gestionnaire de mots de passe et sur une clé
  USB. Sans elle, personne ne peut relire les sauvegardes, vous non plus. Ne la mettez jamais sur le serveur.

## 2. Sur votre PC : une clé SSH pour se connecter au serveur

```bash
ssh-keygen -t ed25519 -f ~/.ssh/repairdesk -C repairdesk
cat ~/.ssh/repairdesk.pub     # à coller dans Azure à l'étape 4
```

## 3. Sur GitHub : les images de l'application

La petite VM ne peut pas fabriquer l'application (il faut plus de mémoire). GitHub la fabrique et la publie :

1. Chaque `git push` sur `main` lance la CI, puis le workflow **Images** qui publie
   `ghcr.io/malek0501/repairdesk-api`, `-web` et `-backup`. Vérifiez dans l'onglet **Actions** que « Images » est vert
   (vous pouvez aussi le lancer à la main : Actions > Images > Run workflow).
2. Le dépôt est privé, donc les images aussi. Le serveur aura besoin d'un jeton en lecture seule :
   GitHub > Settings > Developer settings > Personal access tokens > **Tokens (classic)** > Generate new token,
   cochez **uniquement `read:packages`**, expiration 90 jours. Gardez le jeton pour l'étape 7.

## 4. Sur Azure : créer la VM

Portail Azure > **Machines virtuelles** > Créer :

| Champ | Valeur |
|---|---|
| Région | **France Central** (ou Italy North : les plus proches de la Tunisie) |
| Image | **Ubuntu Server 24.04 LTS – x64** |
| Taille | **Standard_B1s** (vérifiez la mention « éligible aux services gratuits ») |
| Authentification | Clé publique SSH, nom d'utilisateur `azureuser`, collez `repairdesk.pub` |
| Ports entrants | SSH (22), HTTP (80), HTTPS (443) |
| Disque | SSD Standard, 64 Go |

Après la création :

- **Adresse fixe** : ressource « Adresse IP publique » > Configuration > Affectation **Statique**.
- **Nom DNS gratuit** : même écran, « Étiquette de nom DNS », par ex. `repairdesk-pilote`. Vous obtenez
  `repairdesk-pilote.francecentral.cloudapp.azure.com`, utilisable tout de suite avec HTTPS. Si vous avez votre propre
  domaine, créez plutôt un enregistrement DNS `A` vers l'IP de la VM.
- **Limiter SSH à votre IP** : Réseau > règle SSH > Source : « Mon adresse IP ». (À refaire si votre IP change.)
- **Alertes de budget** : Gestion des coûts > Budgets > Ajouter : montant 100 $, alertes à 25 %, 50 % et 75 % par
  e-mail. Vous ne serez jamais surpris.

## 5. Sur votre PC : envoyer les fichiers au serveur

Dans Git Bash, depuis le dossier du projet (remplacez `IP` par l'adresse de la VM) :

```bash
ssh -i ~/.ssh/repairdesk azureuser@IP 'mkdir -p ~/setup'
scp -i ~/.ssh/repairdesk infra/deploy/server-setup.sh azureuser@IP:~/setup/
ssh -i ~/.ssh/repairdesk azureuser@IP 'sudo bash ~/setup/server-setup.sh'
```

Le script installe Docker, ajoute 2 Go de swap, active les mises à jour de sécurité automatiques et le pare-feu
(SSH, HTTP, HTTPS seulement), et prépare `/opt/repairdesk`. Ensuite :

```bash
scp -i ~/.ssh/repairdesk docker-compose.yml docker-compose.small.yml infra/deploy/update.sh infra/deploy/new-env.sh azureuser@IP:/opt/repairdesk/
scp -i ~/.ssh/repairdesk infra/caddy/Caddyfile azureuser@IP:/opt/repairdesk/infra/caddy/
```

## 6. Sur le serveur : la configuration (.env)

```bash
ssh -i ~/.ssh/repairdesk azureuser@IP
cd /opt/repairdesk
bash new-env.sh repairdesk-pilote.francecentral.cloudapp.azure.com age1VOTRE_CLE_PUBLIQUE "+216 XX XXX XXX" malek0501
```

Le fichier `.env` contient des secrets générés au hasard. **Copiez son contenu dans votre gestionnaire de mots de passe**
(`cat .env`) : sans eux, les données chiffrées et les sessions ne peuvent pas être reprises sur un autre serveur.

## 7. Sur le serveur : démarrer

```bash
echo "VOTRE_JETON_GITHUB" | docker login ghcr.io -u malek0501 --password-stdin
bash update.sh
```

Au premier démarrage, la base de données est créée et préparée automatiquement, et Caddy obtient le certificat HTTPS
(quelques secondes à une minute). Ouvrez `https://repairdesk-pilote.francecentral.cloudapp.azure.com` : la page
d'accueil doit s'afficher avec le cadenas.

## 8. Sur le serveur : votre compte opérateur et les premières invitations

```bash
docker compose run --rm migrate node dist/cli/admins.js create --email vous@exemple.tn --name "Votre Nom"
```

Le mot de passe et le code 2FA ne sont affichés **qu'une fois** : ajoutez le code à votre application
d'authentification et notez le mot de passe. Puis connectez-vous sur `/fr/admin/login` et créez les invitations
des boutiques (durée d'essai, jours avant lecture seule).

### Les e-mails (code de vérification, mot de passe oublié)

À l'inscription, le gérant reçoit un code à 6 chiffres par e-mail : sans ce code, l'application reste bloquée.
« Mot de passe oublié ? » envoie aussi un code par e-mail.

- **Tant que l'envoi n'est pas configuré**, rien n'est envoyé. Le code apparaît seulement dans les journaux du
  serveur, et vous pouvez le donner au gérant par téléphone :
  `ssh repairdesk 'cd /opt/repairdesk && docker compose logs api | grep kind=verify_email | tail -5'`
- **Pour envoyer de vrais e-mails** (recommandé : Brevo, offre gratuite pour de petits volumes) :
  1. Créez un compte Brevo, ajoutez **votre domaine** et ajoutez chez votre registraire les enregistrements DNS
     qu'il demande (SPF et DKIM). Sans domaine vérifié, les e-mails arrivent dans les spams.
  2. Brevo > SMTP & API : notez l'identifiant SMTP et créez une clé SMTP.
  3. Sur le serveur, ajoutez à `/opt/repairdesk/.env` :
     ```
     MAIL_DRIVER=smtp
     SMTP_HOST=smtp-relay.brevo.com
     SMTP_PORT=587
     SMTP_USER=<identifiant SMTP affiché dans Brevo>
     SMTP_PASS=<clé SMTP créée dans Brevo>
     MAIL_FROM=RepairDesk <no-reply@votredomaine.tn>
     ```
  4. `bash /opt/repairdesk/update.sh`, puis testez « Mot de passe oublié ? » avec votre propre compte.

## 9. Les sauvegardes, copiées chez vous

Le serveur fait une sauvegarde chiffrée chaque nuit à 02:30. Faites-en une tout de suite pour vérifier :

```bash
docker compose exec backup backup.sh
```

Puis, **sur votre PC**, déclarez le serveur une fois pour toutes dans `~/.ssh/config` :

```
Host repairdesk
  HostName IP
  User azureuser
  IdentityFile ~/.ssh/repairdesk
```

et copiez les sauvegardes (chiffrées) dans OneDrive :

```bash
bash infra/deploy/pull-backups.sh repairdesk "$HOME/OneDrive/RepairDesk-sauvegardes"
```

Planifiez cette commande chaque matin (Planificateur de tâches Windows > Créer une tâche de base > Programme :
`C:\Program Files\Git\bin\bash.exe`, arguments : `-lc "bash /c/Users/<vous>/OneDrive/Bureau/majd/infra/deploy/pull-backups.sh repairdesk /c/Users/<vous>/OneDrive/RepairDesk-sauvegardes"`).

Une fois par mois, vérifiez qu'une sauvegarde se restaure (section « Backups » du README, avec votre clé privée).

### Être prévenu quand quelque chose ne va pas (monitoring)

Trois niveaux, tous gratuits :

1. **Le serveur se surveille lui-même** (installé par `deploy.sh`) : toutes les 5 minutes, `watchdog.sh` vérifie le
   disque, la mémoire, chaque service, la réponse du site et la date d'expiration du certificat HTTPS. Il envoie un
   e-mail à `ALERT_EMAIL` (dans `.env`) quand un problème apparaît, toutes les 6 heures tant qu'il dure, et quand il
   est résolu. Tester : `ssh repairdesk 'bash /opt/repairdesk/watchdog.sh --test'`.
2. **Un service externe vérifie que le site répond** (s'il tombe, ou si tout le serveur est éteint) :
   [UptimeRobot](https://uptimerobot.com) > Add New Monitor > HTTP(s), URL `https://votre-site/healthz`, toutes les
   5 minutes, alerte par e-mail (et Telegram si vous voulez). `/healthz` répond « ok » seulement si l'API **et** la
   base de données fonctionnent.
3. **Être prévenu si le serveur ne donne plus de nouvelles** ou si une sauvegarde manque :
   [healthchecks.io](https://healthchecks.io), créez deux « checks » :
   - « watchdog » : période 5 minutes, délai de grâce 15 minutes ;
   - « sauvegarde » : période 1 jour, délai de grâce 2 heures.

   Copiez leurs adresses de ping dans `/opt/repairdesk/.env` :
   ```
   WATCHDOG_HEARTBEAT_URL=https://hc-ping.com/...
   BACKUP_HEARTBEAT_URL=https://hc-ping.com/...
   ```
   puis `bash /opt/repairdesk/update.sh` (pour la sauvegarde ; le watchdog relit `.env` à chaque passage).

## 10. Mettre à jour l'application

Après chaque modification poussée sur GitHub (CI verte, puis « Images » verte) :

```bash
ssh repairdesk 'bash /opt/repairdesk/update.sh'
```

Les migrations de base de données s'appliquent toutes seules. Pour revenir à une version précédente, remplacez
`latest` par le tag de la version (les 12 premiers caractères du commit) dans `.env`, puis relancez `update.sh`.

## 11. Quand les boutiques augmentent (sans perdre de données)

Avec Terraform (`infra/terraform`), la machine et les données sont séparées : le **disque de données** (`/data`) contient
la base, les photos et les sauvegardes ; la machine peut être agrandie ou même recréée sans y toucher.

| Boutiques | Machine (`vm_size`) | Prix catalogue* | Commande sur le serveur |
|---|---|---|---|
| 1 à 8 | `Standard_B2ats_v2` (2 vCPU, 1 Go) | gratuite (offre étudiante), sinon ~9 $/mois | `bash update.sh` |
| 8 à 30 | `Standard_B2als_v2` (2 vCPU, 4 Go) | ~36 $/mois | `SMALL=0 bash update.sh` |

\* Spain Central, Linux, prix publics Azure. Disque de données 64 Go SSD Standard ~5 $/mois, IP fixe ~4 $/mois.

**Avant chaque changement** (le soir, boutiques fermées) :

```bash
ssh repairdesk 'cd /opt/repairdesk && docker compose exec -T backup backup.sh'           # sauvegarde
bash infra/deploy/pull-backups.sh repairdesk "$HOME/OneDrive/RepairDesk-sauvegardes"      # copie chez vous
az snapshot create -g repairdesk-rg -n data-$(date +%Y%m%d) --source repairdesk-data --sku Standard_LRS -o none   # instantané du disque
```

**Agrandir la machine** : dans `infra/terraform/terraform.tfvars`, `vm_size = "Standard_B2als_v2"`, puis
`terraform plan` (doit annoncer « 1 to change, 0 to destroy ») et `terraform apply`. La VM redémarre (2 à 5 minutes).
Puis sur le serveur : `SMALL=0 bash /opt/repairdesk/update.sh` (plus de limites mémoire).

**Agrandir le disque de données** (quand `df -h /data` dépasse ~70 %) : `data_disk_gb = 128` dans `terraform.tfvars`,
`terraform apply`, puis sur le serveur `sudo bash grow-disk.sh` (copié depuis `infra/deploy/`). Un disque peut grandir,
jamais rétrécir.

**Garde-fou** : Terraform refuse de supprimer le disque de données (`prevent_destroy`). Si un `plan` annonce
« destroy » sur la VM ou le disque, n'appliquez pas et demandez de l'aide.

Supprimer les vieux instantanés (ils coûtent un peu) : `az snapshot list -g repairdesk-rg -o table` puis
`az snapshot delete -g repairdesk-rg -n <nom>`.

Pour voir l'état : `docker compose ps`, `free -h` et `df -h /data` sur le serveur.

## 12. Passer au serveur tunisien

1. Préparez le nouveau serveur avec les étapes 5 à 7, **en recopiant le même `.env`** (mêmes secrets), avec la
   nouvelle adresse dans `SITE_ADDRESS` et `PUBLIC_WEB_URL`.
2. Prévenez les boutiques d'une courte coupure. Sur Azure : `docker compose exec backup backup.sh`, puis récupérez
   la sauvegarde (étape 9).
3. Sur le nouveau serveur, restaurez-la (README, section « Backups », restauration).
4. Changez le DNS vers le nouveau serveur, vérifiez que tout marche, puis **supprimez la VM Azure** et ses disques
   (les données des clients ne doivent pas rester derrière).

Attention : les liens de suivi déjà envoyés aux clients contiennent l'adresse du site. Si l'adresse change (par
exemple de `…cloudapp.azure.com` vers votre domaine), les anciens liens ne marcheront plus. Pour l'éviter, utilisez
dès le début votre propre domaine (par ex. `app.votredomaine.tn`), qu'il suffira de faire pointer vers le nouveau
serveur.
