import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { audio, collision, root, matches, sha256, writeFile, writeArena, optionalAssets } from './asset-files.mjs';

try {
  let downloaded = 0;
  for (const mesh of collision.meshes) {
    const target = resolve(root, 'physics/meshes', mesh.file);
    if (matches(target, mesh.sha256)) continue;
    let data;
    if (process.env.NITRO_COLLISION_SOURCE) {
      data = readFileSync(resolve(process.env.NITRO_COLLISION_SOURCE, mesh.file));
    } else {
      const url = `https://raw.githubusercontent.com/RLGym/rlgym/${collision.commit}/${collision.path}/${mesh.file}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw Error(`Collision download failed: HTTP ${response.status} for ${mesh.file}. Set NITRO_COLLISION_SOURCE to an existing mesh directory to import locally.`);
      data = Buffer.from(await response.arrayBuffer());
    }
    if (sha256(data) !== mesh.sha256) throw Error(`Checksum mismatch for ${mesh.file}; no file was imported.`);
    writeFile(target, data);
    downloaded++;
  }
  writeArena();
  const assets = optionalAssets();
  if (assets.recordedAudio) writeFile(resolve(root, 'public/audio/rocket-league/source.json'), JSON.stringify(audio, null, 2) + '\n');
  console.log(`Arena ready (${downloaded} meshes imported; pinned revision ${collision.commit.slice(0, 12)}).`);
  console.log(`Optional model: ${assets.carModel ? 'local Octane' : 'procedural practice car'}. Recorded effects: ${assets.recordedAudio ? 'local clips' : 'off; generated engine and synthetic effects remain available'}.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
