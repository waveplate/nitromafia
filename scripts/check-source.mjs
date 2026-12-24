import { gitFiles, isLocalFile } from './source-files.mjs';

try {
  const failures = [];
  for (const entry of gitFiles('--stage')) {
    const tab = entry.indexOf('\t');
    const [mode, , stage] = entry.slice(0, tab).split(' ');
    const path = entry.slice(tab + 1);
    if (stage !== '0' || !['100644', '100755'].includes(mode) || isLocalFile(path)) failures.push(path);
  }
  if (failures.length) throw Error(`Remove local files or unsupported entries from the source index:\n${failures.join('\n')}`);
  console.log('Source index passed the asset, build output and local file checks.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
