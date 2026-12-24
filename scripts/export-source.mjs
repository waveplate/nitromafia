import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { gitFiles, isLocalFile, project } from './source-files.mjs';

try {
  const paths = [...new Set(gitFiles('--cached', '--others', '--exclude-standard'))].filter(path => {
    const full = resolve(project, path);
    if (!existsSync(full)) return false;
    if (isLocalFile(path)) throw Error(`Remove ${path} from the Git index or ignore it before exporting source.`);
    if (!lstatSync(full).isFile() || realpathSync(full) !== full) throw Error(`Source export requires a regular file: ${path}`);
    return true;
  });
  const output = resolve(project, 'releases/nitromafia-source.tar.gz');
  mkdirSync(dirname(output), { recursive: true });
  const archive = spawnSync('tar', ['-czf', output, '-C', project, '--null', '-T', '-'], {
    input: paths.join('\0') + '\0', stdio: ['pipe', 'inherit', 'inherit'],
  });
  if (archive.error || archive.status !== 0) throw Error('Could not create source archive; a tar implementation with --null support is required.');
  console.log(`${output}\n${paths.length} source files; ${Math.round(statSync(output).size / 1024)} KiB. Git history excluded.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
