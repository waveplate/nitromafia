#!/usr/bin/env bash
set -Eeuo pipefail

nitro_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
nitro_dry_run=0

usage() {
  cat <<'HELP'
Usage: npm run deploy -- [--dry-run]

Builds and deploys to the configured SSH host:
  npm dependencies, WASM physics, engine audio, frontend, static Linux server.
Runs deployment/physics/server/replay/clock/control unit tests before uploading.
Stages and verifies files, backs up profiles and the previous release, then
restarts nitromafia. Failed activation checks automatically restore the old release.
Existing hashed assets stay available for browsers with an older page open.

--dry-run  Build, test, and check remote access without uploading or restarting.
--help     Show this help.

Requires Node.js 22.12+, Python 3, Rust, Zig, rsync, SSH, curl, flock, and sha256sum.
Prepare local assets and Emscripten with npm run setup on a fresh checkout;
install the Rust x86_64-unknown-linux-musl target with rustup target add.
Set NITRO_DEPLOY_HOST, NITRO_DEPLOY_DESTINATION and NITRO_DEPLOY_PUBLIC_URL.
NITRO_DEPLOY_STATE_DIR defaults to /var/lib/nitromafia. The SSH account needs
noninteractive access to the deployment directory and service controls.
HELP
}
case "${1:-}" in
  --help|-h) usage; exit 0 ;;
  --dry-run) nitro_dry_run=1 ;;
  '') ;;
  *) usage >&2; exit 2 ;;
esac
if (( $# > 1 )); then usage >&2; exit 2; fi
nitro_host="${NITRO_DEPLOY_HOST:?Set NITRO_DEPLOY_HOST to the configured SSH host}"
nitro_destination="${NITRO_DEPLOY_DESTINATION:?Set NITRO_DEPLOY_DESTINATION to the server install path}"
nitro_public_url="${NITRO_DEPLOY_PUBLIC_URL:?Set NITRO_DEPLOY_PUBLIC_URL to the HTTPS site URL}"
nitro_state_dir="${NITRO_DEPLOY_STATE_DIR:-/var/lib/nitromafia}"
[[ "$nitro_host" =~ ^[[:alnum:]_][[:alnum:]_.@-]*$ &&
   "$nitro_destination" =~ ^/[[:alnum:]_./-]+$ && "$nitro_destination" != *..* &&
   "$nitro_state_dir" =~ ^/[[:alnum:]_./-]+$ && "$nitro_state_dir" != *..* &&
   "$nitro_public_url" =~ ^https://[[:alnum:].-]+(:[0-9]+)?$ ]] || {
  printf 'Use an SSH host or alias, absolute paths without spaces and an HTTPS origin.\n' >&2
  exit 2
}
for nitro_tool in node npm python3 cargo rustup zig ssh rsync curl flock sha256sum; do
  command -v "$nitro_tool" >/dev/null || { printf 'Missing required tool: %s\n' "$nitro_tool" >&2; exit 1; }
done
cd "$nitro_root"
mkdir -p releases
exec 9>releases/.deploy.lock
flock -n 9 || { printf 'Another local deployment is already running.\n' >&2; exit 1; }
nitro_payload="$(mktemp -d "$nitro_root/releases/.deploy.XXXXXXXX")"
trap 'rm -rf -- "$nitro_payload"' EXIT
nitro_release="$(date -u +%Y%m%dT%H%M%SZ)-$$-${RANDOM}"
nitro_ssh=(ssh -o BatchMode=yes -o ConnectTimeout=15)

printf 'Checking %s:%s\n' "$nitro_host" "$nitro_destination"
"${nitro_ssh[@]}" "$nitro_host" bash -s -- "$nitro_destination" "$nitro_state_dir" <<'PREFLIGHT'
set -euo pipefail
test -d "$1/dist"
test -x "$1/bin/nitromafia-server"
test -w "$1"
command -v rsync >/dev/null
command -v flock >/dev/null
command -v sha256sum >/dev/null
sudo -n true
sudo -n test -d "$2"
sudo -n systemctl is-active --quiet nitromafia
curl -fsS --max-time 15 http://127.0.0.1:4434/health
PREFLIGHT
printf '\nBuilding and testing the complete release…\n'
npm ci
npm run build:physics
npm run build:engine
npm test
npm run test:server
node --test tests/deploy.test.mjs tests/goal-replay.test.mjs tests/menu-navigation.test.mjs tests/network-clock.test.mjs tests/mouse-steering.test.mjs
"$nitro_root/scripts/build-server-musl.sh"
npm run build

if (( nitro_dry_run )); then
  printf 'Dry run passed. No files uploaded and no remote services changed.\n'
  exit 0
fi
cp -a dist "$nitro_payload/dist"
mkdir "$nitro_payload/bin"
cp server/target/x86_64-unknown-linux-musl/release/nitromafia-server "$nitro_payload/bin/nitromafia-server"
(
  cd "$nitro_payload"
  find dist bin -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > SHA256SUMS
)
printf 'Uploading release %s…\n' "$nitro_release"
"${nitro_ssh[@]}" "$nitro_host" mkdir -- "$nitro_destination/.release-$nitro_release"
rsync -az --chmod=D755,F644 -e 'ssh -o BatchMode=yes -o ConnectTimeout=15' \
  "$nitro_payload/" "$nitro_host:$nitro_destination/.release-$nitro_release/"
printf 'Activating and checking release…\n'
"${nitro_ssh[@]}" "$nitro_host" bash -s -- "$nitro_destination" "$nitro_release" "$nitro_public_url" "$nitro_state_dir" \
  < "$nitro_root/scripts/deploy-remote.sh"
printf 'Deployed %s (release %s).\n' "$nitro_public_url" "$nitro_release"
