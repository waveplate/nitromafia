import { existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const sdk=process.env.EMSDK || resolve(root,'.toolchains/emsdk');
function run(command,args){const r=spawnSync(command,args,{stdio:'inherit'});if(r.error)throw r.error;if(r.status!==0)process.exit(r.status||1);}
run('rustup',['target','add','wasm32-unknown-emscripten']);
if(!existsSync(resolve(sdk,'emsdk'))){mkdirSync(dirname(sdk),{recursive:true});run('git',['clone','--depth','1','https://github.com/emscripten-core/emsdk.git',sdk]);}
run(resolve(sdk,'emsdk'),['install','4.0.23']);run(resolve(sdk,'emsdk'),['activate','4.0.23']);
console.log(`Physics toolchain ready at ${sdk}. Run npm run build:physics.`);
