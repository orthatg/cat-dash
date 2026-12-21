#!/usr/bin/env bash
# Build Cat Dash on this Mac and deploy it to the Synology NAS in one go:
#   1. check the NAS answers over SSH, then build the linux/arm64 image
#   2. stream it to the NAS over SSH and `docker load` it
#   3. recreate the container from the project folder (`docker compose up -d`)
#   4. remove the image it replaced, and wait for /api/health
#
#   deploy/push-to-nas.sh
#
# Settings (environment variables):
#   NAS_SSH   SSH destination, default "cat-dash-nas" (a Host in ~/.ssh/config; see
#             deploy/synology.md). Any `user@host` works too.
#   NAS_DIR   the Container Manager project folder, default /volume1/docker/cat-dash
#   NAS_URL   where the dashboard answers, default http://192.168.0.42:8000
#
# On the NAS this runs `sudo` in an interactive session, so you type your NAS password
# once per deploy and nothing on the NAS needs changing. The project's .env and data/
# stay as they are.
set -euo pipefail

NAS_SSH="${NAS_SSH:-cat-dash-nas}"
NAS_DIR="${NAS_DIR:-/volume1/docker/cat-dash}"
NAS_URL="${NAS_URL:-http://192.168.0.42:8000}"
IMAGE="cat-dash:latest"
UPLOAD="$NAS_DIR/cat-dash-upload.tar.gz"

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

step() { printf '\n==> %s\n' "$*"; }

command -v docker >/dev/null || { echo "docker not found: start OrbStack first." >&2; exit 1; }

step "Checking SSH to $NAS_SSH"
ssh -o ConnectTimeout=10 "$NAS_SSH" "test -f '$NAS_DIR/docker-compose.yml'" || {
  echo "Can't reach $NAS_SSH, or $NAS_DIR/docker-compose.yml is missing." >&2
  echo "See 'Deploying with one command' in deploy/synology.md." >&2
  exit 1
}

revision="$(git rev-parse --short HEAD) on $(git rev-parse --abbrev-ref HEAD)"
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  revision="$revision, plus uncommitted changes"
fi
step "Building $IMAGE for linux/arm64 from $revision"
docker buildx build --platform linux/arm64 --provenance=false -t "$IMAGE" --load .

step "Copying the image to $NAS_SSH:$UPLOAD"
docker save "$IMAGE" | gzip | ssh "$NAS_SSH" "cat > '$UPLOAD'"

step "Loading it and recreating the container (sudo on the NAS asks for your password)"
# DSM's sudo drops /usr/local/bin from PATH, so docker is called by its full path.
ssh -t "$NAS_SSH" "
  set -e
  docker_bin=\$(command -v docker || echo /usr/local/bin/docker)
  # Container Manager has the Compose plugin or, on older versions, docker-compose.
  if \"\$docker_bin\" compose version >/dev/null 2>&1; then
    compose() { sudo \"\$docker_bin\" compose \"\$@\"; }
  else
    compose_bin=\$(command -v docker-compose || echo /usr/local/bin/docker-compose)
    compose() { sudo \"\$compose_bin\" \"\$@\"; }
  fi
  cd '$NAS_DIR'
  previous=\$(sudo \"\$docker_bin\" image inspect --format '{{.Id}}' '$IMAGE' 2>/dev/null || true)
  sudo \"\$docker_bin\" load -i '$UPLOAD'
  rm -f '$UPLOAD'
  compose up -d
  current=\$(sudo \"\$docker_bin\" image inspect --format '{{.Id}}' '$IMAGE')
  if [ -n \"\$previous\" ] && [ \"\$previous\" != \"\$current\" ]; then
    sudo \"\$docker_bin\" image rm \"\$previous\" >/dev/null 2>&1 && echo 'Removed the previous image.' \
      || echo 'Left the previous image: still in use, or already gone.'
  fi
"

step "Waiting for $NAS_URL/api/health"
for _ in $(seq 1 30); do
  if curl -fsS --max-time 3 "$NAS_URL/api/health" >/dev/null 2>&1; then
    echo "Cat Dash is up at $NAS_URL ($revision)."
    exit 0
  fi
  sleep 2
done
echo "No answer from $NAS_URL/api/health after 60 s: check the container's log in Container Manager." >&2
exit 1
