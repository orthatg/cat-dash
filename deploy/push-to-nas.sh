#!/usr/bin/env bash
# Build Cat Dash on this Mac and deploy it to the Synology NAS in one go:
#   1. check the NAS answers over SSH, then build the linux/arm64 image
#   2. stream it to the NAS over SSH and `docker load` it
#   3. recreate the container from the project folder (`docker compose up -d`), first
#      updating its docker-compose.yml if that differs from this repo's and you agree
#   4. remove the image it replaced, and wait for /api/health
#
#   deploy/push-to-nas.sh
#
# Settings (environment variables):
#   NAS_SSH   SSH destination, default "cat-dash-nas" (a Host in ~/.ssh/config; see
#             deploy/synology.md). Any `user@host` works too.
#   NAS_DIR   the Container Manager project folder; by default docker/cat-dash on
#             whichever volume has it, e.g. /volume1/docker/cat-dash
#   NAS_URL   where the dashboard answers, default http://192.168.0.42:8000
#
# The NAS password, for SSH and `sudo`, comes from the Mac's Keychain if you saved it there:
#   security add-generic-password -U -s cat-dash-nas -a "$USER" -w
# Otherwise you type it when asked. Nothing on the NAS needs changing, and the project's
# .env and data/ are never touched.
set -euo pipefail

NAS_SSH="${NAS_SSH:-cat-dash-nas}"
NAS_DIR="${NAS_DIR:-}"
NAS_URL="${NAS_URL:-http://192.168.0.42:8000}"
IMAGE="cat-dash:latest"
KEYCHAIN_ITEM="cat-dash-nas"

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

step() { printf '\n==> %s\n' "$*"; }

# One SSH connection shared by every step, so SSH asks for a password at most once.
work_dir="$(mktemp -d)"
ssh_options=(-o ControlMaster=auto -o "ControlPath=$work_dir/ssh" -o ControlPersist=15m)
nas() { ssh "${ssh_options[@]}" "$@"; }
cleanup() {
  nas -O exit "$NAS_SSH" >/dev/null 2>&1 || true
  rm -rf "$work_dir"
}
trap cleanup EXIT

nas_password="$(security find-generic-password -s "$KEYCHAIN_ITEM" -w 2>/dev/null || true)"
if [ -n "$nas_password" ]; then
  # ssh runs this helper to get the password; the helper reads the Keychain, so the
  # password is never written to disk or passed on a command line.
  cat > "$work_dir/askpass" <<EOF
#!/bin/sh
case "\$1" in
  *[Pp]assword*) exec security find-generic-password -s "$KEYCHAIN_ITEM" -w ;;
  *) exit 1 ;;
esac
EOF
  chmod 700 "$work_dir/askpass"
  export SSH_ASKPASS="$work_dir/askpass" SSH_ASKPASS_REQUIRE=force
  # One try: repeated wrong passwords can make DSM block this Mac.
  ssh_options+=(-o NumberOfPasswordPrompts=1)
fi

command -v docker >/dev/null || { echo "docker not found: start OrbStack first." >&2; exit 1; }

step "Checking SSH to $NAS_SSH"
nas -o ConnectTimeout=10 "$NAS_SSH" true || {
  echo "Can't log in to $NAS_SSH. See 'Deploying with one command' in deploy/synology.md." >&2
  exit 1
}

step "Finding the project folder"
found="$(nas "$NAS_SSH" "ls -d ${NAS_DIR:-/volume*/docker/cat-dash}/docker-compose.yml 2>/dev/null" || true)"
if [ -z "$found" ]; then
  echo "No docker-compose.yml in ${NAS_DIR:-docker/cat-dash on any volume}." >&2
  echo "If the project folder is somewhere else, set NAS_DIR to its full path." >&2
  exit 1
elif [ "$(printf '%s\n' "$found" | wc -l)" -gt 1 ]; then
  printf 'More than one project folder; set NAS_DIR to the right one:\n%s\n' "$found" >&2
  exit 1
fi
NAS_DIR="${found%/docker-compose.yml}"
UPLOAD="$NAS_DIR/cat-dash-upload.tar.gz"
echo "$NAS_DIR"

step "Comparing docker-compose.yml with the NAS copy"
update_compose=no
nas "$NAS_SSH" "cat '$NAS_DIR/docker-compose.yml'" > "$work_dir/nas-compose.yml"
if diff -u --label "on the NAS" --label "in this repo" \
  "$work_dir/nas-compose.yml" deploy/docker-compose.yml; then
  echo "Same file."
else
  answer=""
  read -r -p "Replace the NAS copy with this repo's (the old one is kept as .bak)? [y/N] " answer || true
  case "$answer" in
    [yY]*) update_compose=yes ;;
    *) echo "Keeping the NAS copy." ;;
  esac
fi

revision="$(git rev-parse --short HEAD) on $(git rev-parse --abbrev-ref HEAD)"
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  revision="$revision, plus uncommitted changes"
fi
step "Building $IMAGE for linux/arm64 from $revision"
docker buildx build --platform linux/arm64 --provenance=false -t "$IMAGE" --load .

step "Copying the image to $NAS_SSH:$UPLOAD"
docker save "$IMAGE" | gzip | nas "$NAS_SSH" "cat > '$UPLOAD'"

if [ "$update_compose" = yes ]; then
  step "Updating docker-compose.yml on the NAS"
  nas "$NAS_SSH" "
    set -e
    cd '$NAS_DIR'
    cat > docker-compose.yml.new
    cp docker-compose.yml docker-compose.yml.bak
    mv docker-compose.yml.new docker-compose.yml
  " < deploy/docker-compose.yml
fi

# DSM's sudo drops /usr/local/bin from PATH, so docker is called by its full path.
recreate="
  set -e
  docker_bin=\$(command -v docker || echo /usr/local/bin/docker)
  # Container Manager has the Compose plugin or, on older versions, docker-compose.
  if \"\$docker_bin\" compose version >/dev/null 2>&1; then
    compose() { as_root \"\$docker_bin\" compose \"\$@\"; }
  else
    compose_bin=\$(command -v docker-compose || echo /usr/local/bin/docker-compose)
    compose() { as_root \"\$compose_bin\" \"\$@\"; }
  fi
  cd '$NAS_DIR'
  previous=\$(as_root \"\$docker_bin\" image inspect --format '{{.Id}}' '$IMAGE' 2>/dev/null || true)
  as_root \"\$docker_bin\" load -i '$UPLOAD'
  rm -f '$UPLOAD'
  compose up -d
  current=\$(as_root \"\$docker_bin\" image inspect --format '{{.Id}}' '$IMAGE')
  if [ -n \"\$previous\" ] && [ \"\$previous\" != \"\$current\" ]; then
    as_root \"\$docker_bin\" image rm \"\$previous\" >/dev/null 2>&1 && echo 'Removed the previous image.' \
      || echo 'Left the previous image: still in use, or already gone.'
  fi
"
if [ -n "$nas_password" ]; then
  step "Loading it and recreating the container"
  printf '%s\n' "$nas_password" | nas "$NAS_SSH" "
    IFS= read -r password
    as_root() { printf '%s\n' \"\$password\" | sudo -S -p '' \"\$@\"; }
    $recreate"
else
  step "Loading it and recreating the container (sudo on the NAS asks for your password)"
  nas -t "$NAS_SSH" "
    as_root() { sudo \"\$@\"; }
    $recreate"
fi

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
