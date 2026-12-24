#!/usr/bin/env bash
# Internal activation helper, sent over SSH by deploy.sh.
set -euo pipefail
if (( $# != 4 )); then printf 'Use deploy.sh to build and deploy.\n' >&2; exit 2; fi
nitro_destination=$1
nitro_release=$2
nitro_public_url=$3
nitro_state_dir=$4
[[ "$nitro_destination" == /* && "$nitro_destination" != / && "$nitro_destination" != *..* ]]
[[ "$nitro_state_dir" == /* && "$nitro_state_dir" != / && "$nitro_state_dir" != *..* ]]
[[ "$nitro_release" =~ ^[A-Za-z0-9-]+$ ]]
[[ "$nitro_public_url" == https://* ]]
nitro_stage="$nitro_destination/.release-$nitro_release"
exec 8>"$nitro_destination/.deploy.lock"
flock -n 8 || { printf 'Another remote release is being activated. Staged files were kept.\n' >&2; exit 1; }
cd "$nitro_stage"
sha256sum --check --quiet SHA256SUMS
chmod 755 bin/nitromafia-server
bin/nitromafia-server --help >/dev/null
nitro_index_hash="$(sha256sum dist/index.html | cut -d ' ' -f 1)"
# Keep immutable filenames that an existing page may still request.
rsync -a --ignore-existing "$nitro_destination/dist/assets/" dist/assets/
cp -p "$nitro_destination/bin/nitromafia-server" "$nitro_destination/bin/nitromafia-server.previous.$nitro_release"
nitro_moved_dist=0
nitro_replaced_bin=0
rollback() {
  local nitro_failure=$1
  trap - ERR INT TERM HUP
  set +e
  printf 'Release failed; restoring the previous release…\n' >&2
  sudo -n systemctl stop nitromafia
  if (( nitro_moved_dist )); then
    if [[ -d "$nitro_destination/dist" ]]; then mv "$nitro_destination/dist" "$nitro_destination/dist.failed.$nitro_release"; fi
    mv "$nitro_destination/dist.previous.$nitro_release" "$nitro_destination/dist"
  fi
  if (( nitro_replaced_bin )); then
    cp -p "$nitro_destination/bin/nitromafia-server.previous.$nitro_release" "$nitro_destination/bin/nitromafia-server.restore.$nitro_release"
    mv "$nitro_destination/bin/nitromafia-server.restore.$nitro_release" "$nitro_destination/bin/nitromafia-server"
  fi
  sudo -n systemctl start nitromafia
  if sudo -n systemctl is-active --quiet nitromafia; then
    printf 'Previous release restored. Failed files and profile backup were kept.\n' >&2
  else
    printf 'Rollback needs attention: check systemctl status nitromafia.\n' >&2
  fi
  exit "$nitro_failure"
}
trap 'rollback $?' ERR
trap 'rollback 130' INT
trap 'rollback 143' TERM
trap 'rollback 129' HUP
sudo -n systemctl stop nitromafia
if sudo -n test -f "$nitro_state_dir/players.json"; then
  sudo -n cp --preserve=all "$nitro_state_dir/players.json" "$nitro_state_dir/players.previous.$nitro_release.json"
fi
mv "$nitro_destination/dist" "$nitro_destination/dist.previous.$nitro_release"
nitro_moved_dist=1
mv "$nitro_stage/dist" "$nitro_destination/dist"
mv "$nitro_stage/bin/nitromafia-server" "$nitro_destination/bin/nitromafia-server"
nitro_replaced_bin=1
sudo -n systemctl start nitromafia
nitro_ready=0
for _nitro_attempt in {1..30}; do
  if sudo -n systemctl is-active --quiet nitromafia && curl -fsS --max-time 2 http://127.0.0.1:4434/health >/dev/null; then nitro_ready=1; break; fi
  sleep 0.5
done
if (( ! nitro_ready )); then
  sudo -n journalctl -u nitromafia -n 20 --no-pager >&2
  false
fi
curl -fsS --retry 3 --max-time 15 "$nitro_public_url/health"
curl -fsS --retry 3 --max-time 15 "$nitro_public_url/api/multiplayer"
nitro_live_hash="$(curl -fsS --retry 3 --max-time 30 "$nitro_public_url/?release=$nitro_release" | sha256sum | cut -d ' ' -f 1)"
[[ "$nitro_live_hash" == "$nitro_index_hash" ]]
sudo -n systemctl is-active --quiet nitromafia
trap - ERR INT TERM HUP
printf '\nHealth and live frontend checks passed. Previous release: dist.previous.%s\n' "$nitro_release"
