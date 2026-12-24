# Asset inputs and source releases

The source repository keeps asset recipes, hashes and credits. `npm ci` pulls
Orbitron and Share Tech Mono from the pinned Fontsource packages. Asset files
for the collision geometry, optional car and optional sound effects live in
ignored directories alongside generated build outputs.

## Build a fresh checkout

Requirements: Git, Node.js 22.12+, Rust/rustup, Python 3 and a C++20 compiler for
the native server. Emscripten 4.0.23 is installed locally by the setup command.

```sh
git clone <repo-url> nitromafia
cd nitromafia
npm ci
npm run setup
npm run dev
```

`setup` obtains the 16 collision files at the pinned RLGym revision, verifies
their SHA-256 hashes, installs the WASM toolchain, and compiles RocketSim and
the MIT-licensed engine-sound generator. The game uses its procedural practice
car and generated sound effects until you import the optional model and clips.

`npm run build` creates `dist/`. It uses optional assets if they are installed.
`npm run build:basic` deliberately uses the procedural car and omits the optional
model and recorded audio from `dist/`, even when they are installed locally.
Both distributions contain externally sourced collision geometry in the WASM
and `arena.json`. The native server binary also embeds that geometry.

After the first setup, source changes normally need just `npm run build`.
Changes to physics need `npm run build:physics`; changes to the engine generator
need `npm run build:engine`. Set `EMSDK` to reuse an existing 4.0.23 SDK and
`CARGO_BUILD_JOBS` to limit C++ build parallelism (default 4 for WASM).

For multiplayer, keep Vite running and run `npm run server` in another terminal.
For a static Linux server binary, install Zig and the Rust
`x86_64-unknown-linux-musl` target, then run `scripts/build-server-musl.sh`.

## Optional original sound effects

If you have a local checkout or extracted copy of the original recordings,
pass its root directory to the importer. The expected source paths and hashes
are recorded in `rocket-league-audio.json`.

```sh
NITRO_AUDIO_SOURCE=/path/to/RocketLeague-Audio npm run assets:audio
```

The importer verifies the 11 selected Ogg clips and upstream LICENSE before
copying them to `public/audio/rocket-league/`. Restart Vite or rebuild after
importing. The manifest credits the original source and rights holders.

## Optional Octane model

Download the model yourself from the source in `public/models/README.txt`, or
use the GLB you already have, then run:

```sh
npm run assets:car -- /path/to/octane.glb
```

The importer accepts binary glTF 2.0 and copies it to the ignored model path.
Credits remain in the source notices. The project does not redistribute the
download or rely on a third-party download token. Without it, the original
procedural car is fully playable.

## Collision data and offline setup

`soccar-collision.json` pins the RLGym commit, source paths, mesh counts and hashes.
`npm run assets:setup` downloads missing files directly from that revision and
generates matching render geometry. Already verified local files are reused.
To avoid network downloads, supply an existing directory containing all
`mesh_0.cmf` through `mesh_15.cmf` files:

```sh
NITRO_COLLISION_SOURCE=/path/to/soccar npm run assets:setup
```

The encrypted collision files in the vendored Rust binding are also excluded
from the source repository. Runtime collision data is an external build input,
not something covered by the binding's code license.

## Checking and exporting source

GitHub Actions checks a clean checkout, builds the basic client and runs the
JavaScript, WASM and native server tests. To check staged files and export a
source snapshot locally:

```sh
git add .
npm run source:check
npm run source:export
```

The check catches common media files, generated outputs and local configuration
even when force-added. The archive at `releases/nitromafia-source.tar.gz` captures
the current working tree with those files and Git history excluded. Use the same
`npm ci`, `npm run setup` and `npm run build` commands from the extracted source.
