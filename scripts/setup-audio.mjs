import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { audio, root, sha256, writeFile } from './asset-files.mjs';

try {
  if (!process.env.NITRO_AUDIO_SOURCE) {
    throw Error('Set NITRO_AUDIO_SOURCE to an existing RocketLeague-Audio checkout or extracted directory. Recorded effects are optional.');
  }
  const source = resolve(process.env.NITRO_AUDIO_SOURCE);
  // Verify the whole selection before touching the runtime copies.
  const files = audio.files.map(file => {
    const data = readFileSync(resolve(source, file.source));
    if (data.length !== file.bytes || sha256(data) !== file.sha256) throw Error(`Audio checksum mismatch: ${file.source}. Expected revision ${audio.revision}.`);
    return { file, data };
  });
  for (const { file, data } of files) writeFile(resolve(root, 'public/audio/rocket-league', file.file), data);
  writeFile(resolve(root, 'public/audio/rocket-league/source.json'), JSON.stringify(audio, null, 2) + '\n');
  console.log(`Imported ${files.length - 1} unchanged sound files and the upstream LICENSE. These generated copies are ignored by Git.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
