import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,statSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const helper=fileURLToPath(new URL('../scripts/deploy-remote.sh',import.meta.url));
// These tests activate only temporary directories. Both systemd and HTTP are simulated.
const fakeTool=`#!/usr/bin/python3
import os, sys, subprocess, pathlib, json
base=pathlib.Path(os.environ['NITRO_DEPLOY_FIXTURE'])
args=sys.argv[1:]
if pathlib.Path(sys.argv[0]).name=='sudo':
    if args[0]=='-n': args=args[1:]
    if args[0]=='systemctl':
        action=args[1]
        if action=='stop': (base/'active').unlink(missing_ok=True)
        elif action=='start':
            (base/'active').touch()
            with (base/'starts').open('a') as f: f.write((base/'site/bin/nitromafia-server').read_text().splitlines()[-1]+'\\n')
        elif action=='is-active': sys.exit(0 if (base/'active').exists() else 3)
        else: raise RuntimeError('Unexpected systemctl command')
        sys.exit(0)
    if args[0]=='journalctl': sys.exit(0)
    if args[0] not in ['test','cp']: raise RuntimeError('Unexpected sudo command')
    sys.exit(subprocess.run(args).returncode)
url=args[-1]
if url.endswith('/health'): print(json.dumps({'ok':True})); sys.exit(0)
if url.endswith('/api/multiplayer'): print(json.dumps({'protocol':1})); sys.exit(0)
if '?release=' in url:
    scenario=os.environ['NITRO_DEPLOY_SCENARIO']
    if scenario=='http-failure': sys.exit(22)
    if scenario=='wrong-page': print('old cached page'); sys.exit(0)
    sys.stdout.write((base/'site/dist/index.html').read_text()); sys.exit(0)
raise RuntimeError('Unexpected URL')
`;

for(const scenario of ['success','wrong-page','http-failure','corrupt-upload'])test('deployment '+scenario,()=>{
  const base=mkdtempSync(join(tmpdir(),'nitromafia-deploy-'));
  const root=join(base,'site'),stage=join(root,'.release-test-release'),state=join(base,'profiles'),mock=join(base,'tools');
  const oldServer='#!/usr/bin/env bash\nexit 0 # old-server\n',newServer='#!/usr/bin/env bash\nexit 0 # new-server\n';
  try{
    for(const path of ['site/dist/assets','site/bin','site/.release-test-release/dist/assets','site/.release-test-release/bin','profiles','tools'])mkdirSync(join(base,path),{recursive:true});
    writeFileSync(join(root,'dist/index.html'),'old page');writeFileSync(join(root,'dist/assets/old.js'),'old asset');
    writeFileSync(join(root,'bin/nitromafia-server'),oldServer,{mode:0o755});
    writeFileSync(join(stage,'dist/index.html'),'new page');writeFileSync(join(stage,'dist/assets/new.js'),'new asset');
    writeFileSync(join(stage,'bin/nitromafia-server'),newServer,{mode:0o755});
    writeFileSync(join(state,'players.json'),'existing profiles',{mode:0o600});writeFileSync(join(base,'active'),'');
    for(const tool of ['sudo','curl'])writeFileSync(join(mock,tool),fakeTool,{mode:0o755});
    const paths=['dist/index.html','dist/assets/new.js','bin/nitromafia-server'];
    writeFileSync(join(stage,'SHA256SUMS'),paths.map(path=>createHash('sha256').update(readFileSync(join(stage,path))).digest('hex')+'  '+path+'\n').join(''));
    if(scenario==='corrupt-upload')writeFileSync(join(stage,'dist/index.html'),'corrupted');
    const result=spawnSync('bash',[helper,root,'test-release','https://example.test',state],{encoding:'utf8',env:{...process.env,PATH:mock+':'+process.env.PATH,NITRO_DEPLOY_FIXTURE:base,NITRO_DEPLOY_SCENARIO:scenario},timeout:10000});
    assert.ifError(result.error);
    assert.equal(result.status,scenario==='success'?0:scenario==='http-failure'?22:1,result.stdout+result.stderr);
    assert.equal(readFileSync(join(root,'dist/index.html'),'utf8'),scenario==='success'?'new page':'old page');
    assert.equal(readFileSync(join(root,'bin/nitromafia-server'),'utf8'),scenario==='success'?newServer:oldServer);
    assert.equal(readFileSync(join(state,'players.json'),'utf8'),'existing profiles');
    assert.ok(existsSync(join(base,'active')),'the site stays available or the previous service is restarted');
    if(scenario==='corrupt-upload'){
      assert.ok(!existsSync(join(base,'starts')),'verification failure cannot stop or restart the service');
    }else{
      assert.equal(readFileSync(join(state,'players.previous.test-release.json'),'utf8'),'existing profiles');
      assert.equal(statSync(join(state,'players.previous.test-release.json')).mode&0o777,0o600);
      const starts=readFileSync(join(base,'starts'),'utf8').trim().split('\n');
      assert.equal(starts.length,scenario==='success'?1:2,'a failed command substitution must roll back exactly once');
      if(scenario==='success'){
        assert.equal(readFileSync(join(root,'dist/assets/old.js'),'utf8'),'old asset');
        assert.equal(readFileSync(join(root,'dist.previous.test-release/index.html'),'utf8'),'old page');
      }else assert.equal(readFileSync(join(root,'dist.failed.test-release/index.html'),'utf8'),'new page');
    }
  }finally{rmSync(base,{recursive:true,force:true});}
});
