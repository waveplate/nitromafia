#!/usr/bin/env bash
set -euo pipefail
nitro_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
node "$nitro_root/scripts/check-assets.mjs" --meshes-only
command -v zig >/dev/null
export CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER="$nitro_root/scripts/musl-cxx.sh"
export CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_RUSTFLAGS='-C link-self-contained=no'
export CXX_x86_64_unknown_linux_musl="$nitro_root/scripts/musl-cxx.sh"
export CC_x86_64_unknown_linux_musl="$nitro_root/scripts/musl-cc.sh"
export CXXSTDLIB_x86_64_unknown_linux_musl=c++
cargo build --locked --release --target x86_64-unknown-linux-musl --manifest-path "$nitro_root/server/Cargo.toml"
file "$nitro_root/server/target/x86_64-unknown-linux-musl/release/nitromafia-server"
