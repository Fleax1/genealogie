# genealogie

Appli web de généalogie multi-arbres. Référence fonctionnelle : [docs/cahier-des-charges.md](docs/cahier-des-charges.md). Avancement : [docs/avancement.md](docs/avancement.md).

## Lancer l'appli sur son Mac

Il faut [Node.js](https://nodejs.org) 26. Docker n'est pas nécessaire. Vérifie la version avec `node -v`.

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

- `data/app/` : données de l'application. Ignoré par Git.
- `data/private/` : vrais fichiers GEDCOM. Ignoré par Git.

## Développement

| Commande | Rôle |
| --- | --- |
| `npm run dev` | Serveur et page avec rechargement automatique, sur <http://localhost:5173> |
| `npm run check` | Lint, typage, tests Vitest et Playwright |
| `npm run test:container` | Construit l'image, teste la page et la persistance du volume (Docker nécessaire) |

Avant le premier `npm run check`, installe le navigateur de test avec `npx playwright install chromium`.

La version de Node est fixée par `.nvmrc`. Un test vérifie que `package.json`, le `Dockerfile` et GitHub Actions utilisent la même.

## Docker

```sh
docker build --platform linux/amd64 -t genealogie .
docker run -p 3000:3000 -v genealogie-data:/data genealogie
```

Toutes les données sont dans le volume `/data`.
