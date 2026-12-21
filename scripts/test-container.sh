#!/usr/bin/env bash
# Construit l'image, la démarre, teste la page, puis vérifie qu'un fichier du
# volume survit à un redémarrage et au remplacement du conteneur.
set -euo pipefail
cd "$(dirname "$0")/.."

image=genealogie:test
name="genealogie-test-$$"
volume="$name"
port="${CONTAINER_PORT:-3200}"
url="http://127.0.0.1:$port"

cleanup() {
  local status=$?
  if [ "$status" -ne 0 ]; then docker logs "$name" 2>&1 || true; fi
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
}
trap cleanup EXIT

start() {
  docker run -d --platform linux/amd64 --name "$name" -p "127.0.0.1:$port:3000" -v "$volume:/data" "$image" >/dev/null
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
docker build --platform linux/amd64 ${DOCKER_BUILD_ARGS:-} -t "$image" .
platform="$(docker image inspect -f '{{.Os}}/{{.Architecture}}' "$image")"
[ "$platform" = linux/amd64 ] || { echo "Architecture inattendue : $platform" >&2; exit 1; }
echo "✓ Image construite pour $platform"

start
wait_ready
BASE_URL="$url" npm run test:e2e
docker exec "$name" sh -c 'echo témoin > /data/temoin.txt'

docker restart "$name" >/dev/null
wait_ready
check_file 'redémarrage'

docker rm -f "$name" >/dev/null
start
wait_ready
check_file 'remplacement du conteneur'
