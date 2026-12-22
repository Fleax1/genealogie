#!/usr/bin/env bash
# Construit l'image, la démarre, teste la page, puis vérifie qu'un fichier du
# volume survit à un redémarrage et au remplacement du conteneur. Vérifie aussi
# le refus de démarrer sans connexion et une restauration dans un volume vide.
# Les arguments vont à Playwright, par exemple « --shard=1/2 ». Sans argument, tous les écrans.
set -euo pipefail
cd "$(dirname "$0")/.."

image=genealogie:test
name="genealogie-test-$$"
volume="$name"
restored="$name-restaure"
backups="$name-sauvegardes"
port="${CONTAINER_PORT:-3200}"
url="http://127.0.0.1:$port"

cleanup() {
  local status=$?
  if [ "$status" -ne 0 ]; then docker logs "$name" 2>&1 || true; fi
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker volume rm "$volume" "$restored" "$backups" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# Réglages d'une application en ligne, avec des identifiants fictifs.
keys="$(node server/backup/generate-key.ts)"
public_key="$(grep -m1 '^age1' <<<"$keys")"
private_key="$(grep -m1 '^AGE-SECRET-KEY-' <<<"$keys")"
settings=(
  -e PUBLIC_URL="$url" -e OWNER_EMAIL=proprietaire@example.com
  -e GOOGLE_CLIENT_ID=client-fictif -e GOOGLE_CLIENT_SECRET=secret-fictif
  -e SESSION_SECRET=secret-de-test-assez-long-pour-passer -e BACKUP_PUBLIC_KEY="$public_key"
)

start() {
  docker run -d --platform linux/amd64 --name "$name" -p "127.0.0.1:$port:3000" \
    -v "${1:-$volume}:/data" -v "$backups:/backups" "${settings[@]}" "$image" >/dev/null
}

emergency_link() {
  docker exec "$name" node server/auth/emergency-link.ts | grep -m1 '^http'
}

wait_ready() {
  for _ in $(seq 60); do
    if curl -fsS --noproxy '*' "$url/api/health" >/dev/null 2>&1; then return; fi
    sleep 0.5
  done
  echo "Le conteneur ne répond pas sur $url" >&2
  return 1
}

check_file() {
  if [ "$(docker exec "$name" cat /data/temoin.txt)" != 'témoin' ]; then
    echo "Le fichier du volume a disparu : $1" >&2
    return 1
  fi
  echo "✓ Le fichier du volume survit : $1"
}

# shellcheck disable=SC2086
docker build --platform linux/amd64 ${DOCKER_BUILD_ARGS:-} -t "$image" "${BUILD_CONTEXT:-.}"
platform="$(docker image inspect -f '{{.Os}}/{{.Architecture}}' "$image")"
[ "$platform" = linux/amd64 ] || { echo "Architecture inattendue : $platform" >&2; exit 1; }
echo "✓ Image construite pour $platform"

if output="$(docker run --rm --platform linux/amd64 "$image" 2>&1)"; then
  echo "Le conteneur démarre sans connexion configurée" >&2
  exit 1
fi
grep -q 'connexion n’est pas configurée' <<<"$output"
echo "✓ Démarrage refusé sans connexion configurée"

start
wait_ready
[ "$(curl -s --noproxy '*' -o /dev/null -w '%{http_code}' "$url/api/trees")" = 401 ]
echo "✓ Aucune donnée sans connexion"
BASE_URL="$url" LOGIN_LINK="$(emergency_link)" npm run test:e2e -- "$@"
docker exec "$name" sh -c 'echo témoin > /data/temoin.txt'

docker restart "$name" >/dev/null
wait_ready
check_file 'redémarrage'

docker rm -f "$name" >/dev/null
start
wait_ready
check_file 'remplacement du conteneur'

# Sauvegarde faite par le conteneur, relue avec la seule clé privée dans un volume vide.
docker exec "$name" node server/backup/run-backup.ts
curl -fsS --noproxy '*' "$url/api/health/backup"
archive="$(docker exec "$name" sh -c 'ls /backups | tail -n 1')"
docker rm -f "$name" >/dev/null
docker run --rm -i --platform linux/amd64 -v "$restored:/data" -v "$backups:/backups:ro" "$image" \
  node server/backup/restore-backup.ts "/backups/$archive" /data <<<"$private_key"
start "$restored"
wait_ready
echo "✓ L’application redémarre sur la sauvegarde restaurée"
