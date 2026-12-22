#!/usr/bin/env bash
# Demande à Coolify de mettre le site à jour, puis attend que la nouvelle version réponde.
# Lancé par GitHub Actions après la publication de l'image. Le jeton ne peut que déployer ce service.
set -euo pipefail

site="${SITE_URL:-https://genealogie.antoineratieuville.fr}"
deploy="${DEPLOY_URL:-https://coolify.antoineratieuville.fr/api/v1/deploy?uuid=gf2jqkfndvb63hcwf519nelx&force=false}"
wanted="${GITHUB_SHA:?}"
patience="${PATIENCE:-480}"

live_version() {
  curl -fsS --max-time 10 "$site/api/health" 2>/dev/null | jq -r '.version // empty' 2>/dev/null || true
}

# Relancer un ancien passage ne doit pas remettre une ancienne version en ligne.
git fetch --quiet origin main
if [ "$(git rev-parse origin/main)" != "$wanted" ]; then
  echo "main a avancé depuis : cette version n'est pas déployée."
  exit 0
fi

# Un déploiement coupe le site quelques secondes : inutile si seuls des documents ont changé.
live="$(live_version)"
if [ -n "$live" ] && git diff --quiet "$live" "$wanted" -- . ':!docs' ':!*.md' 2>/dev/null; then
  echo "La version en ligne ($live) ne diffère que par des documents : rien à déployer."
  exit 0
fi

if [ -z "${COOLIFY_TOKEN:-}" ]; then
  echo "::error::Le secret COOLIFY_TOKEN manque : voir docs/mise-en-ligne.md, étape 5."
  exit 1
fi

# Le jeton passe par l'entrée standard, pour ne pas figurer dans la liste des processus.
curl -sS --fail-with-body --max-time 60 -X POST -H @- "$deploy" <<<"Authorization: Bearer $COOLIFY_TOKEN"
echo

for ((waited = 0; waited < patience; waited += 5)); do
  if [ "$(live_version)" = "$wanted" ]; then
    echo "✓ Le site répond avec la nouvelle version."
    exit 0
  fi
  sleep 5
done
echo "::error::La nouvelle version ne répond pas sur $site. Le journal du service, dans Coolify, dit pourquoi."
exit 1
