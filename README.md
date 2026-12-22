# genealogie

Appli web de généalogie multi-arbres. Référence fonctionnelle : [docs/cahier-des-charges.md](docs/cahier-des-charges.md). Avancement : [docs/avancement.md](docs/avancement.md).

## Lancer l'appli sur son ordinateur

Sur Mac ou Windows, il faut [Node.js](https://nodejs.org) 26. Docker n'est pas nécessaire. Vérifie la version avec `node -v`.

Avec nvm, pour garder une autre version à côté : `nvm install 26` une fois, puis `nvm use 26` avant de lancer l'appli, et `nvm use 24` par exemple pour revenir à la version d'un autre projet. Sous Windows, ce choix vaut pour toutes les fenêtres à la fois. Si PowerShell refuse `npm`, utilise l'« Invite de commandes ».

Dans le dossier du projet, installe les dépendances, une première fois puis après chaque mise à jour du code :

```sh
npm ci
```

Démarre l'appli :

```sh
npm start
```

Ouvre ensuite <http://localhost:3000>. `Ctrl+C` arrête l'appli.

Les réglages sont facultatifs. Pour changer le port ou le dossier de données, copie `.env.example` en `.env` et modifie-le.

## Données

- `data/app/` : base, images, fichiers d'origine et copies de secours de l'application. Ignoré par Git.
- `data/private/` : vrais fichiers GEDCOM. Ignoré par Git.

## Compter le contenu d'un GEDCOM

Dépose tes fichiers `.ged` ou `.gdz` dans `data/private/`, puis lance :

```sh
npm run gedcom
```

La commande affiche le logiciel, l'encodage, les individus, les familles, les sources, les médias, les tags inconnus, les dates non comprises, les liens cassés et les boucles de filiation. Elle n'affiche ni nom, ni date, ni lieu : son résultat peut être copié sans risque. Elle ne modifie rien.

Pour un fichier rangé ailleurs : `npm run gedcom -- chemin/vers/arbre.gdz`.

## Développement

| Commande | Rôle |
| --- | --- |
| `npm run dev` | Serveur et page avec rechargement automatique, sur <http://localhost:5173> |
| `npm run check` | Lint, typage, tests Vitest et Playwright |
| `npm run gedcom:generate -- 50000 /tmp/arbre.gdz` | Crée un arbre fictif, en 7.0 ou en 5.5.1 (ajouter `5.5.1` à la fin) |
| `npm run db:generate` | Écrit une migration après un changement de `server/db/schema.ts` |
| `npm run gedcom:spec` | Régénère les tables de la norme GEDCOM 7 |
| `npm run test:container` | Construit l'image, teste la page et la persistance du volume (Docker nécessaire) |

GitHub Actions lance une série rapide pour une petite correction et la série complète pour le reste : voir « Contrôles » dans [docs/avancement.md](docs/avancement.md).

Avant le premier `npm run check`, installe le navigateur de test avec `npx playwright install chromium`.

La version de Node est fixée par `.nvmrc`. Un test vérifie que `package.json`, le `Dockerfile` et GitHub Actions utilisent la même.

## Mise en ligne et sauvegardes

Le guide complet est dans [docs/mise-en-ligne.md](docs/mise-en-ligne.md). En ligne, l'appli demande une connexion Google et refuse de démarrer si elle n'est pas configurée. Sur ton ordinateur, elle s'ouvre sans connexion et ne répond qu'à lui.

| Commande | Rôle |
| --- | --- |
| `npm run backup:key` | Crée la paire de clés des sauvegardes |
| `npm run backup:restore -- archive dossier-vide` | Restaure et vérifie une sauvegarde |
| `npm run test:online` | Mesure la rapidité de l'appli en ligne avec un lien de secours |

L'image Docker garde ses données dans le volume `/data` et ses sauvegardes dans `/backups`. Elle ne démarre qu'avec tous les réglages de connexion, listés à l'étape 5 du guide.
