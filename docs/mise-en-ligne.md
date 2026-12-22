# Mise en ligne

Guide pas à pas, dans l'ordre. `ADRESSE` tient la place du nom complet du site, par exemple `genealogie.exemple.fr`.

**Règle :** aucun vrai fichier n'est importé en ligne avant la fin de l'étape 7. Aucun secret ne passe par Git ou par une conversation : ils se saisissent seulement là où ce guide le dit.

## 1. Nom de domaine

Chez l'hébergeur du domaine, ajoute un enregistrement `A` pour `ADRESSE`, vers l'adresse IPv4 du VPS.

## 2. Identifiants Google

Sur <https://console.cloud.google.com/auth/clients>, avec un projet nouveau ou existant :

1. Premier passage seulement : « Get started », nom de l'appli « Généalogie », ton adresse, audience « External ». Laisse l'appli en mode test et ajoute ton adresse dans « Audience », « Test users ».
2. « Clients », « Create client », type « Web application ».
3. « Authorized redirect URIs » : `https://ADRESSE/api/auth/callback/google`, exactement.
4. Garde l'identifiant et le secret pour l'étape 5. Google ne montre le secret qu'une fois.

## 3. Clés des sauvegardes

Sur ton ordinateur, dans le dossier du projet : `npm run backup:key`.

- La clé **privée** va dans ton gestionnaire de mots de passe, et nulle part ailleurs. Sans elle, aucune sauvegarde n'est lisible.
- La clé **publique** sert à l'étape 5.

## 4. Dossier des sauvegardes sur le VPS

En SSH, crée le dossier et un utilisateur qui ne peut que lire ce dossier :

```sh
sudo apt install rsync
sudo install -d -m 755 -o 1000 -g 1000 /srv/genealogie/sauvegardes
sudo adduser --disabled-password --gecos "" nas
sudo install -d -m 700 -o nas -g nas /home/nas/.ssh
```

`1000` est l'utilisateur qui fait tourner l'appli dans son conteneur.

## 5. Application dans Coolify

1. Nouvelle ressource, dépôt privé par la GitHub App, dépôt `genealogie`, branche `main`.
2. Build pack « Docker Compose », fichier `/compose.yaml`.
3. Domaine du service `app` : `https://ADRESSE:3000`. Le `:3000` indique le port du conteneur ; le site s'ouvre sans lui.
4. « Environment Variables » :

| Variable | Valeur |
| --- | --- |
| `PUBLIC_URL` | `https://ADRESSE` |
| `OWNER_EMAIL` | l'adresse de ton compte Google |
| `GOOGLE_CLIENT_ID` | étape 2 |
| `GOOGLE_CLIENT_SECRET` | étape 2 |
| `BACKUP_PUBLIC_KEY` | étape 3, elle commence par `age1` |

Coolify crée lui-même le secret des sessions (`SERVICE_BASE64_64_SESSION`). Ne définis ni `HOST`, ni `NODE_ENV`, ni `DATA_DIR`.

5. Déploie. S'il manque un réglage, l'appli refuse de démarrer et le journal dit lequel.

Une mise à jour arrête l'ancienne instance avant de lancer la nouvelle : le site est coupé quelques instants. L'appli refuse aussi de démarrer si une autre instance utilise déjà les données.

## 6. NAS TrueNAS SCALE

1. « Credentials », « Backup Credentials » : crée une paire de clés SSH, puis une connexion SSH « Manual » vers le VPS, utilisateur `nas`.
2. Sur le VPS, colle la clé **publique** du NAS dans `/home/nas/.ssh/authorized_keys`, sur une seule ligne, précédée de cette restriction :

```text
restrict,command="/usr/bin/rrsync -ro /srv/genealogie/sauvegardes" ssh-ed25519 AAAA…
```

   Puis `sudo chown nas:nas /home/nas/.ssh/authorized_keys && sudo chmod 600 /home/nas/.ssh/authorized_keys`. Si `/usr/bin/rrsync` n'existe pas, `dpkg -L rsync | grep rrsync` donne son emplacement.

3. Crée un dataset réservé aux sauvegardes.
4. « Data Protection », « Rsync Tasks » : sens « Pull », mode « SSH », connexion du point 1, « Remote Path » `/`, tous les jours à 6 h. Décoche « Validate Remote Path », que la restriction empêche, et coche « Delete ».
5. « Periodic Snapshot Tasks » sur ce dataset, après 7 h. Ce sont elles qui gardent l'historique :

| Fréquence | Durée de conservation |
| --- | --- |
| Tous les jours | 7 jours |
| Toutes les semaines | 4 semaines |
| Tous les mois | 12 mois |

6. Vérifie que les alertes de TrueNAS t'arrivent par e-mail : elles signalent une copie ratée.

Le VPS garde seulement les 2 dernières archives. Il en crée une à son premier démarrage, puis chaque nuit à 2 h en temps universel.

## 7. Vérifications avant les vrais fichiers

1. Ouvre `https://ADRESSE` : seule la page de connexion s'affiche.
2. Connecte-toi avec ton compte, puis essaie un autre compte Google en navigation privée : il est refusé.
3. Accès de secours : dans Coolify, « Terminal » du service `app`, lance `node server/auth/emergency-link.ts` et ouvre le lien affiché.
4. « Mon compte » : déconnecte un autre appareil, puis constate qu'il a perdu l'accès.
5. Rapidité : crée un nouveau lien de secours. Sur ton ordinateur, `npx playwright install chromium`, puis `npm run test:online`, et colle le lien. Supprime ensuite les arbres fictifs créés.
6. Importe un arbre fictif, par exemple celui de `npm run gedcom:generate -- 500 arbre-fictif.gdz`. Dans le terminal de Coolify, lance `node server/backup/run-backup.ts`, puis lance à la main la tâche du NAS.
7. Fais la restauration de l'étape 9 avec ce fichier. Les nombres affichés doivent être ceux de l'appli en ligne.

Quand tout est bon, supprime l'arbre fictif et importe tes vrais fichiers. Le lendemain, vérifie que le NAS a une nouvelle archive.

## 8. Surveillance avec Uptime Kuma

Deux sondes « HTTP(s) », avec une notification :

| Adresse | Intervalle | Ce qu'elle signale |
| --- | --- | --- |
| `https://ADRESSE/api/health` | 60 secondes | L'appli ne répond plus ou ne peut plus écrire |
| `https://ADRESSE/api/health/backup` | 15 minutes | La dernière sauvegarde a échoué ou a plus de 26 heures |

Ces deux adresses sont publiques. Elles ne donnent qu'un état et une date.

## 9. Restaurer une sauvegarde

Sur ton ordinateur, pour vérifier ou relire une archive :

```sh
npm run backup:restore -- chemin/genealogie-….tar.gz.age dossier-vide
```

La commande demande la clé privée, déchiffre, compare le contenu à l'inventaire de la sauvegarde et affiche les individus et les familles de chaque arbre. Elle refuse un dossier qui contient déjà quelque chose. Pour ouvrir le résultat dans l'appli, mets `DATA_DIR=dossier-vide` dans `.env` le temps de l'essai.

Sur un serveur neuf, refais les étapes 1 à 5 sans importer de fichier, arrête l'application dans Coolify, copie l'archive sur le serveur, puis, en SSH :

```sh
sudo docker volume ls | grep genealogie-data     # nom exact du volume
sudo docker images                               # nom de l'image construite par Coolify
sudo docker run --rm -v NOM_DU_VOLUME:/data -u root IMAGE sh -c 'mkdir -p /data/ancien && find /data -mindepth 1 -maxdepth 1 ! -name ancien -exec mv {} /data/ancien/ \;'
```

Cette dernière commande met de côté les données en place, sans rien effacer. Comme la restauration demande un dossier vide, elle se fait à côté, puis prend la place :

```sh
sudo docker run --rm -it -v NOM_DU_VOLUME:/data -v /chemin/de/l/archive:/archive:ro IMAGE \
  node server/backup/restore-backup.ts /archive/genealogie-….tar.gz.age /data/restauration
sudo docker run --rm -v NOM_DU_VOLUME:/data IMAGE sh -c 'mv /data/restauration/* /data/ && rmdir /data/restauration'
```

Relance l'application, compare les nombres, puis efface `/data/ancien` quand tout est vérifié. Une restauration ferme toutes les sessions : il faut se reconnecter.

Sans l'appli, une archive se lit aussi avec les outils courants : `age -d -i cle.txt archive.tar.gz.age | tar xz`.

## 10. En cas de problème

- **Google est inaccessible, ou ton compte est perdu** : lien de secours, étape 7, point 3. Il dure 15 minutes et sert une fois.
- **Changer de compte Google** : modifie `OWNER_EMAIL` et redéploie. L'ancien compte et tous les appareils perdent l'accès.
- **Un appareil perdu** : « Mon compte », « Déconnecter ». Une session dure 30 jours au plus.
