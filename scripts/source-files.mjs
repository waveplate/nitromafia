import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const project = fileURLToPath(new URL('..', import.meta.url));

const localDirectories = /(?:^|\/)(?:node_modules|dist|target|data|releases|test-results|\.toolchains|\.openai|\.sites-runtime|\.sites-checkout)\//;
const importedFiles = /^(?:physics\/meshes\/|public\/(?:arena\.json$|physics\/|models\/(?!README\.txt$)|audio\/rocket-league\/|audio\/engine-generator\/engine-worklet\.js$)|vendor\/(?:rocket-league-audio(?:\/|$)|rocketsim-rs\/collision_meshes\/))/;
const binaryAssets = /\.(?:avif|bmp|gif|ico|jpe?g|png|webp|fbx|glb|gltf|obj|cmf|gpg|aac|flac|m4a|mp3|ogg|wav|opus|mp4|webm|otf|ttf|woff2?|wasm|exe|so|dll|zip|tgz|gz|tar|7z)$/i;
const localConfig = /(?:^|\/)(?:\.env(?:\.(?!example$)[^/]+)?|[^/]+\.(?:key|pem|p12|pfx))$/i;

export function isLocalFile(path) {
  return [localDirectories, importedFiles, binaryAssets, localConfig].some(pattern => pattern.test(path));
}

export function gitFiles(...args) {
  const options = { cwd: project, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };
  if (execFileSync('git', ['rev-parse', '--show-prefix'], options).trim()) {
    throw Error('Run source checks from the Nitromafia Git repository root.');
  }
  return execFileSync('git', ['ls-files', '-z', ...args], options).split('\0').filter(Boolean);
}
