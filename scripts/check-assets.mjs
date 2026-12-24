import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { root, checkMeshes } from './asset-files.mjs';

try {
  checkMeshes();
  if (!process.argv.includes('--meshes-only')) {
    for (const file of ['public/arena.json', 'public/physics/rocketsim.js', 'public/physics/nitromafia_physics.wasm', 'public/audio/engine-generator/engine-worklet.js']) {
      if (!existsSync(resolve(root, file))) throw Error(`Missing ${file}. Run npm run setup to fetch the arena inputs and compile the physics and engine sound.`);
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
