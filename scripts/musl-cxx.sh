#!/usr/bin/env bash
set -euo pipefail
nitro_args=()
for nitro_arg in "$@";do
  case "$nitro_arg" in --target=*) ;; *) nitro_args+=("$nitro_arg");; esac
done
exec zig c++ -target x86_64-linux-musl "${nitro_args[@]}"
