import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const audio = JSON.parse(readFileSync(resolve(root, 'assets/rocket-league-audio.json')));
export const collision = JSON.parse(readFileSync(resolve(root, 'assets/soccar-collision.json')));
export const sha256 = data => createHash('sha256').update(data).digest('hex');
export const matches = (path, hash) => existsSync(path) && sha256(readFileSync(path)) === hash;

export function writeFile(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

export function checkMeshes() {
  for (const mesh of collision.meshes) {
    const path = resolve(root, 'physics/meshes', mesh.file);
    if (!matches(path, mesh.sha256)) throw Error(`Missing or changed ${mesh.file}. Run npm run assets:setup (or set NITRO_COLLISION_SOURCE to your mesh directory).`);
  }
}

export function writeArena() {
  checkMeshes();
  const meshes = collision.meshes.map(mesh => {
    const data = readFileSync(resolve(root, 'physics/meshes', mesh.file));
    const triangles = data.readInt32LE(0), count = data.readInt32LE(4);
    if (triangles !== mesh.triangles || count !== mesh.vertices || data.length !== 8 + triangles * 12 + count * 12) throw Error(`Invalid collision geometry: ${mesh.file}`);
    return {
      indices: Array.from({ length: triangles * 3 }, (_, i) => data.readInt32LE(8 + i * 4)),
      vertices: Array.from({ length: count * 3 }, (_, i) => data.readFloatLE(8 + triangles * 12 + i * 4) * 50),
    };
  });
  writeFile(resolve(root, 'public/arena.json'), JSON.stringify(meshes));
  writeFile(resolve(root, 'physics/meshes/source.json'), JSON.stringify(collision, null, 2) + '\n');
}

export function optionalAssets() {
  return {
    carModel: existsSync(resolve(root, 'public/models/octane.glb')),
    recordedAudio: audio.files.every(file => matches(resolve(root, 'public/audio/rocket-league', file.file), file.sha256)),
  };
}
