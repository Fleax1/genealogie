#!/usr/bin/env bash
# Met en ligne le commit courant sans GitHub Actions : tous les tests, l'image, main, puis Coolify.
# Rien n'est publié si une étape échoue. « --verifier » s'arrête avant toute publication.
# Demande Docker, GHCR_TOKEN (droit « write:packages ») et COOLIFY_TOKEN (droit « Deploy »).
set -euo pipefail
cd "$(dirname "$0")/.."

check_only=false
if [ "${1:-}" = --verifier ]; then check_only=true; fi

fail() { echo "Arrêt : $1" >&2; exit 1; }

[ -z "$(git status --porcelain)" ] || fail 'des fichiers ne sont pas enregistrés dans un commit.'
sha="$(git rev-parse HEAD)"
git fetch --quiet origin main
git merge-base --is-ancestor origin/main HEAD || fail 'intègre d’abord origin/main dans la branche.'
if [ "$check_only" = false ]; then
  : "${GHCR_TOKEN:?manque}" "${COOLIFY_TOKEN:?manque}"
fi

# L'image est construite depuis le commit, jamais depuis le dossier de travail.
context="$(mktemp -d)"
trap 'rm -rf "$context"' EXIT
git archive HEAD | tar -x -C "$context"

# Un environnement en ligne passe par un proxy qui a son propre certificat. Il ne sert qu'aux
# étapes de construction : l'image finale ne copie ni .npmrc, ni ce fichier.
build_args=(--build-arg "APP_VERSION=$sha")
if [ -n "${BUILD_CA_FILE:-}" ]; then
  cp "$BUILD_CA_FILE" "$context/build-ca.crt"
  printf '\ncafile=/app/build-ca.crt\n' >>"$context/.npmrc"
  sed -i 's/^COPY package.json package-lock.json .npmrc /&build-ca.crt /' "$context/Dockerfile"
  build_args+=(--network host --build-arg "HTTPS_PROXY=${HTTPS_PROXY:-}")
fi

npm run lint
npm run typecheck
npm run test
# Les tests qui demandent l'instance locale, puis tous les écrans dans l'image.
npm run test:e2e -- e2e/home.spec.ts e2e/import.spec.ts e2e/sign-in.spec.ts
BUILD_CONTEXT="$context" DOCKER_BUILD_ARGS="${build_args[*]}" npm run test:container

if [ "$check_only" = true ]; then
  echo '✓ Tous les contrôles sont au vert. Rien n’a été publié.'
  exit 0
fi

image=ghcr.io/fleax1/genealogie
docker login ghcr.io --username Fleax1 --password-stdin <<<"$GHCR_TOKEN"
docker tag genealogie:test "$image:$sha"
docker push "$image:$sha"
# main avance seulement sur le commit testé. Git refuse si quelqu'un l'a avancé entre-temps.
git push origin "$sha:refs/heads/main"
docker tag genealogie:test "$image:latest"
docker push "$image:latest"
GITHUB_SHA="$sha" bash scripts/deploy.sh
