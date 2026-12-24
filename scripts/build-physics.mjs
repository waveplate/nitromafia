import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkMeshes, writeArena } from './asset-files.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
checkMeshes();
const emsdk = process.env.EMSDK || resolve(root,'.toolchains/emsdk');
const emscripten = resolve(emsdk, 'upstream/emscripten');
if (!existsSync(resolve(emscripten, 'em++'))) throw Error('Emscripten is missing. Run npm run setup:physics or set EMSDK to an installed SDK.');
const out = resolve(root, 'public/physics');
mkdirSync(out, { recursive: true });
const exports = ['_main', '_sim_init', '_sim_step', '_sim_state', '_sim_reset', '_sim_ball', '_sim_car', '_predict_buffer', '_predict_restore', '_predict_step', '_predict_state', '_predict_other', '_predict_others', '_predict_restore_v2'];
const flags = [
  '-C', `link-arg=-sEXPORTED_FUNCTIONS=${JSON.stringify(exports)}`,
  '-C', 'link-arg=-sEXPORTED_RUNTIME_METHODS=HEAPF32',
  '-C', 'link-arg=-sMODULARIZE=1', '-C', 'link-arg=-sEXPORT_ES6=1',
  '-C', 'link-arg=-sENVIRONMENT=web,node', '-C', 'link-arg=-sALLOW_MEMORY_GROWTH=1',
  '-C', 'link-arg=-sINITIAL_MEMORY=33554432', '-C', 'link-arg=-sSTACK_SIZE=1048576',
].join(' ');
const result = spawnSync('cargo', ['build', '--locked', '--release', '--target', 'wasm32-unknown-emscripten', '-j', process.env.CARGO_BUILD_JOBS || '4'], {
  cwd: resolve(root, 'physics'), stdio: 'inherit',
  env: { ...process.env, PATH: `${emscripten}:${process.env.PATH}`, EMSDK: emsdk,
    RUSTFLAGS: flags, CXX_wasm32_unknown_emscripten: resolve(emscripten, 'em++'),
    CC_wasm32_unknown_emscripten: resolve(emscripten, 'emcc'),
    AR_wasm32_unknown_emscripten: resolve(emscripten, 'emar') },
});
if (result.status !== 0) process.exit(result.status || 1);
const build = resolve(root, 'physics/target/wasm32-unknown-emscripten/release');
copyFileSync(resolve(build, 'nitromafia-physics.js'), resolve(out, 'rocketsim.js'));
copyFileSync(resolve(build, 'nitromafia_physics.wasm'), resolve(out, 'nitromafia_physics.wasm'));
// The renderer uses the same verified collision triangles as the physics.
writeArena();
console.log('Built RocketSim WASM and matching arena geometry.');
