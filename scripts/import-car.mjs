import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { root, writeFile } from './asset-files.mjs';

try {
  if (process.argv.length !== 3) throw Error('Usage: npm run assets:car -- /path/to/octane.glb');
  const data = readFileSync(resolve(process.argv[2]));
  if (data.length < 20 || data.toString('ascii', 0, 4) !== 'glTF' || data.readUInt32LE(4) !== 2 || data.readUInt32LE(8) !== data.length) throw Error('Expected a binary glTF 2.0 (.glb) model.');
  writeFile(resolve(root, 'public/models/octane.glb'), data);
  console.log('Imported local car model. It is ignored by Git. Restart Vite or rebuild to use it.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
