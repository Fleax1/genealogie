# Mise en ligne

Guide pas à pas, dans l'ordre. Le site : <https://genealogie.antoineratieuville.fr>.

**Règle :** aucun vrai fichier n'est importé en ligne avant la fin de l'étape 7. Aucun secret ne passe par Git ou par une conversation : ils se saisissent seulement là où ce guide le dit.

## 1. Nom de domaine

Chez l'hébergeur du domaine, ajoute un enregistrement `A` pour `genealogie.antoineratieuville.fr`, vers l'adresse IPv4 du VPS. Pour vérifier : `nslookup genealogie.antoineratieuville.fr` doit donner la même adresse que `nslookup coolify.antoineratieuville.fr`.

## 2. Identifiants Google

Sur <https://console.cloud.google.com/auth/clients>, avec un projet nouveau ou existant :

1. Premier passage seulement : « Get started », nom de l'appli « Généalogie », ton adresse, audience « External ». Laisse l'appli en mode test : voir l'étape 11.
2. « Clients », « Create client », type « Web application ».
3. « Authorized redirect URIs » : `https://genealogie.antoineratieuville.fr/api/auth/callback/google`, exactement.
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

`1000` est l'utilisateur qui fait tourner l'appli dans son conteneur. Les deux dernières lignes ne servent qu'au NAS.

## 5. Application dans Coolify

Fait le 22 décembre 2026, avec Coolify 4.7.13.

L'image est construite par GitHub Actions, quand tous les contrôles sont au vert. Le VPS la télécharge, il ne construit rien.

1. Accès à l'image, qui est privée. Sur <https://github.com/settings/tokens>, crée un jeton « classic » avec le seul droit `read:packages`. Dans Coolify, « Integrations », « Registries », « Log in » : choisis le serveur, « GHCR », ton identifiant GitHub et ce jeton. Si ta version n'a pas ce menu, lance sur le VPS `docker login ghcr.io -u Fleax1` et colle le jeton quand il est demandé.
2. Nouvelle ressource, « Docker Compose » (« Docker Compose Empty » selon la version), et non une application créée depuis le dépôt Git : elle serait construite sur le VPS et perdrait ses données à chaque mise à jour. Colle le contenu de [`compose.yaml`](../compose.yaml).
3. Domaine du service `app` : `https://genealogie.antoineratieuville.fr:3000`. Le `:3000` indique le port du conteneur ; le site s'ouvre sans lui.
4. « Environment Variables », ces cinq-là seulement. N'importe pas `.env.example`, qui sert sur un ordinateur :

| Variable | Valeur |
| --- | --- |
| `PUBLIC_URL` | `https://genealogie.antoineratieuville.fr` |
| `OWNER_EMAIL` | l'adresse de ton compte Google. Les autres s'ajoutent dans l'appli (étape 11) |
| `GOOGLE_CLIENT_ID` | étape 2 |
| `GOOGLE_CLIENT_SECRET` | étape 2 |
| `BACKUP_PUBLIC_KEY` | étape 3, elle commence par `age1` |

Coolify crée lui-même le secret des sessions (`SERVICE_BASE64_64_SESSION`). Ne définis ni `HOST`, ni `PORT`, ni `NODE_ENV`, ni `DATA_DIR`, ni `BACKUP_DIR` : l'image les fixe.

5. Déploie. S'il manque un réglage, l'appli refuse de démarrer et le journal dit lequel.

### Mises à jour automatiques

Rien à faire : quand tous les contrôles d'une version de `main` sont au vert, GitHub Actions publie l'image, demande à Coolify de mettre à jour ce seul service, puis attend que le site réponde avec la nouvelle version. Le site est coupé quelques instants, et un import en cours est à relancer. Une version qui ne change que des documents n'est pas déployée.

- **Mise en place, une fois** : dans Coolify, « Settings », « Advanced », active « API access ». Dans « Keys & Tokens », « API Tokens », crée un jeton avec la seule permission `deploy` (décoche `read`), limité à la ressource `genealogie`. Enregistre-le dans GitHub, « Settings », « Secrets and variables », « Actions », sous le nom `COOLIFY_TOKEN`. À refaire quand le jeton expire.
- **Données** : si la base change de structure, l'appli en fait d'abord une copie dans `/data/backups`. Si la mise à jour de la base échoue, elle est annulée et l'appli refuse de démarrer.
- **Place sur le disque** : chaque mise en ligne garde l'ancienne image sur le VPS. Les dépendances inchangées sont partagées entre les images : environ 30 Mo par mise en ligne, et 310 quand une dépendance ou Node change. Le 23 décembre 2026, avant ce partage, le disque était plein et le site restait sur l'ancienne version. Pour libérer de la place : nettoyage Docker de Coolify, sans les volumes ni les réseaux. Les volumes contiennent les arbres.
- **Si l'image ne se télécharge pas** : la tâche « Mettre le site à jour » échoue et GitHub prévient par e-mail.
- **Si la nouvelle version ne démarre pas** : même alerte, et le site reste coupé. Il n'y a pas de retour automatique, car une ancienne version ne doit pas ouvrir une base déjà modifiée. Le journal du service, dans Coolify, dit la cause. Pour revenir en arrière quand la base n'a pas changé : « Edit Compose File », remplace `latest` par l'identifiant complet d'un commit précédent de `main`, puis déploie. Remets `latest` ensuite.
- **À la main** : redéploie le service depuis Coolify en demandant la dernière image. L'appli refuse de démarrer si une autre instance utilise déjà les données.

### Ce que l'appli demande au serveur

Mesuré le 22 décembre 2026 hors du VPS, serveur et sauvegarde ensemble :

| | Petit arbre, fichier de 50 Mo | 50 000 individus |
| --- | --- | --- |
| Mémoire au repos | 125 Mo | 250 Mo |
| Mémoire en pointe (réimport, sauvegarde) | 230 Mo | 770 Mo |

- **Mémoire** : `compose.yaml` fixe un plafond de 1 Go. S'il est trop bas, un gros réimport est refusé et l'arbre en place ne change pas.
- **Disque** : compte environ 650 Mo par fichier de 50 Mo réimporté plusieurs fois, sauvegardes comprises. Les images des deux derniers imports sont gardées, pour pouvoir revenir en arrière. Garde au moins 5 Go libres.

## 6. NAS TrueNAS SCALE

Cette étape peut attendre. Sans elle, les sauvegardes restent sur le VPS et disparaîtraient avec lui : garde tes fichiers GEDCOM d'origine ailleurs.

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

1. Ouvre `https://genealogie.antoineratieuville.fr` : seul l'accueil public s'affiche, sans aucune donnée d'arbre.
2. Connecte-toi avec ton compte, puis essaie un autre compte Google en navigation privée : il est refusé.
3. Accès de secours : dans Coolify, « Terminal » du service `app`, lance `node server/auth/emergency-link.ts` et ouvre le lien affiché.
4. « Mon compte » : déconnecte un autre appareil, puis constate qu'il a perdu l'accès.
5. Rapidité : crée un nouveau lien de secours. Sur ton ordinateur, `npx playwright install chromium`, puis `npm run test:online`, et colle le lien. Supprime ensuite les arbres fictifs créés.
6. Importe un arbre fictif, par exemple celui de `npm run gedcom:generate -- 500 arbre-fictif.gdz`. Dans le terminal de Coolify, lance `node server/backup/run-backup.ts`, puis lance à la main la tâche du NAS.
7. Fais la restauration de l'étape 9 avec ce fichier. Les nombres affichés doivent être ceux de l'appli en ligne.

Quand tout est bon, supprime l'arbre fictif et importe tes vrais fichiers. Le lendemain, vérifie que le NAS a une nouvelle archive.

## 8. Surveillance avec Uptime Kuma

Utilise un Uptime Kuma installé **sur le NAS**. Celui qui tourne sur le VPS s'arrête avec lui : il ne peut pas signaler sa panne.

Deux sondes « HTTP(s) », avec une notification :

| Adresse | Intervalle | Ce qu'elle signale |
| --- | --- | --- |
| `https://genealogie.antoineratieuville.fr/api/health` | 60 secondes | L'appli ne répond plus ou ne peut plus écrire |
| `https://genealogie.antoineratieuville.fr/api/health/backup` | 15 minutes | La dernière sauvegarde a échoué ou a plus de 26 heures |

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
sudo docker run --rm -v NOM_DU_VOLUME:/data -u root ghcr.io/fleax1/genealogie:latest sh -c 'mkdir -p /data/ancien && find /data -mindepth 1 -maxdepth 1 ! -name ancien -exec mv {} /data/ancien/ \;'
```

Cette dernière commande met de côté les données en place, sans rien effacer. Comme la restauration demande un dossier vide, elle se fait à côté, puis prend la place :

```sh
sudo docker run --rm -it -v NOM_DU_VOLUME:/data -v /chemin/de/l/archive:/archive:ro ghcr.io/fleax1/genealogie:latest \
  node server/backup/restore-backup.ts /archive/genealogie-….tar.gz.age /data/restauration
sudo docker run --rm -v NOM_DU_VOLUME:/data ghcr.io/fleax1/genealogie:latest sh -c 'mv /data/restauration/* /data/ && rmdir /data/restauration'
```

Relance l'application, compare les nombres, puis efface `/data/ancien` quand tout est vérifié. Une restauration ferme toutes les sessions et les connexions de Claude : il faut se reconnecter et les recréer.

Sans l'appli, une archive se lit aussi avec les outils courants : `age -d -i cle.txt archive.tar.gz.age | tar xz`.

## 10. En cas de problème

- **Google est inaccessible, ou ton compte est perdu** : lien de secours, étape 7, point 3. Il dure 15 minutes et sert une fois.
- **Compte Google perdu pour de bon** : dans `OWNER_EMAIL`, remplace son adresse par une nouvelle, jamais utilisée dans l'appli, et redéploie. Le nouveau compte reçoit les arbres du premier, qui perd l'accès.
- **Un appareil perdu** : « Mon compte », « Déconnecter ». Une session dure 30 jours au plus. Si Claude y était connecté : « Connecter Claude », « Couper ».

## 11. Ajouter un compte et inviter

**Ajouter un compte à toi.** Connecté avec le compte réglé dans `OWNER_EMAIL`, ouvre « Mon compte », « Comptes autorisés », et saisis l'adresse. Le nouveau compte part d'un espace vide, et le premier garde ses arbres. Rien à changer dans Coolify : ne remplace pas l'adresse de `OWNER_EMAIL`. Retirer une adresse lui ferme ses arbres, qui restent enregistrés et reviennent si tu la remets. `OWNER_EMAIL` accepte aussi plusieurs adresses séparées par des virgules : chacune peut alors en autoriser d'autres.

**Inviter.** Dans un arbre, « Partager » : saisis l'adresse exacte du compte Google de la personne, puis envoie-lui le message affiché. L'appli n'envoie pas d'e-mail.

**Côté Google**, d'après sa documentation, lue le 22 décembre 2026 :

| | Mode « Testing » (actuel) | Mode « In production » |
| --- | --- | --- |
| Qui peut se connecter | Tout compte Google, car l'appli ne demande que nom, adresse et profil. À confirmer avec un vrai invité | Tout compte Google |
| Accueil public et politique de confidentialité | Conseillés | Obligatoires, sur un domaine vérifié |
| Logo | Facultatif | Facultatif, mais il déclenche une vérification par Google |

Sources : [audience](https://support.google.com/cloud/answer/15549945), [informations de l'appli](https://support.google.com/cloud/answer/15549049), [vérification](https://support.google.com/cloud/answer/13464323). Si un invité est refusé par Google avant de revenir sur l'appli, ajoute son adresse dans « Audience », « Test users ». Dans les deux modes, c'est l'appli qui décide qui entre.

Adresses à donner à Google si tu publies l'appli : `https://genealogie.antoineratieuville.fr/` et `https://genealogie.antoineratieuville.fr/confidentialite`.
