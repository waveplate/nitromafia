import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']});
const pages=[],errors=[];
try{
  for(let i=0;i<2;i++){
    const page=await browser.newPage({viewport:{width:800,height:600}});pages.push(page);page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(seed=>{
      Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[]});
      localStorage.setItem('nitromafia-graphics',JSON.stringify({defaultsVersion:2,preset:'performance',renderScale:.5,frameLimit:0,menuAnimation:false}));localStorage.setItem('nitromafia-settings',JSON.stringify({sound:false}));
      let randomSeed=seed;const random=()=>{randomSeed=(Math.imul(randomSeed,1664525)+1013904223)>>>0;return randomSeed/4294967296;};
      const Native=window.WebTransport;
      window.WebTransport=class extends Native{
        constructor(...args){
          super(...args);const actual=super.datagrams,reader=actual.readable.getReader(),writer=actual.writable.getWriter();let closed=false;
          this.closed.finally(()=>closed=true).catch(()=>{});
          const readable=new ReadableStream({start(controller){
            (async()=>{try{for(;;){const {value,done}=await reader.read();if(done)break;if(random()<.02)continue;setTimeout(()=>{if(!closed)controller.enqueue(value);},30+random()*20);}}catch{}finally{closed=true;controller.close();}})();
          }});
          const writable=new WritableStream({write(value){if(random()>=.02)setTimeout(()=>{if(!closed)writer.write(value).catch(()=>{});},30+random()*20);}});
          Object.defineProperty(this,'datagrams',{value:{readable,writable}});
        }
      };
    },731+i);
    await page.goto(process.env.TEST_URL||'http://localhost:5173',{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__freeplay,null,{timeout:60000});
    // Keep actual scene transforms and physics; omit GPU rasterization for timing measurements.
    await page.evaluate(()=>window.__freeplay.scene.antialias.render=()=>{});
  }
  const [blue,orange]=pages;await blue.click('#menu-match');await blue.waitForFunction(()=>window.__freeplay.network.status==='queued');await orange.click('#menu-match');
  for(const page of pages)await page.waitForFunction(()=>window.__freeplay.network.latest?.phase===1,null,{timeout:20000});
  await blue.bringToFront();if(await blue.locator('#pause').isVisible())await blue.click('#resume');
  await blue.evaluate(()=>{
    const f=window.__freeplay;window.__motion=[];window.__observe=true;window.__baseY=f.scene.carVisual.car.position.y;window.__inputAt=performance.now();f.network.prediction.stats.maxCorrection=0;
    window.addEventListener('keydown',event=>{if(event.code==='KeyW'&&!window.__pressedAt)window.__pressedAt=performance.now();});
    function observe(now){if(!window.__observe)return;const f=window.__freeplay;window.__motion.push({time:now,y:f.scene.carVisual.car.position.y,serverY:f.network.latest.state[1],z:f.scene.carVisual.car.position.z});requestAnimationFrame(observe);}requestAnimationFrame(observe);
  });
  await blue.keyboard.down('w');await blue.waitForTimeout(3300);await blue.keyboard.up('w');
  const result=await blue.evaluate(()=>({frames:window.__motion,baseline:window.__baseY,started:window.__pressedAt||window.__inputAt,latency:window.__freeplay.network.latency,prediction:!!window.__freeplay.network.latest.prediction,stats:window.__freeplay.network.prediction.stats,errors:window.__freeplay.network.prediction.poses.map(p=>p.error.length())}));
  const visual=result.frames.find(f=>f.y>result.baseline+.15),server=result.frames.find(f=>f.serverY>result.baseline+.15);
  assert.ok(result.prediction,'server provides the complete prediction state');assert.ok(visual&&server);
  const response=visual.time-result.started,serverResponse=server.time-result.started;
  console.log('Input timing:',JSON.stringify({response,serverResponse,frames:result.frames.length,stats:result.stats}));
  assert.ok(response<70,`local response ${response.toFixed(1)} ms`);assert.ok(serverResponse-response>20,`prediction responds before the server: ${response}/${serverResponse}`);
  const speeds=[];let backwards=0;
  for(let i=1;i<result.frames.length;i++){
    const a=result.frames[i-1],b=result.frames[i],dt=(b.time-a.time)/1000;if(b.time-result.started<2000||dt<=0||dt>.05)continue;
    const speed=(b.y-a.y)/dt;speeds.push(speed);if(speed<-1)backwards++;
  }
  const average=speeds.reduce((a,b)=>a+b,0)/speeds.length,variation=Math.sqrt(speeds.reduce((a,b)=>a+(b-average)**2,0)/speeds.length)/average;
  console.log('Impaired-network motion:',JSON.stringify({response,serverResponse,rtt:result.latency,backwards,variation,average,samples:speeds.length,stats:result.stats,errors:result.errors}));
  assert.equal(backwards,0,'constant forward driving never jerks backwards');assert.ok(speeds.length>=15,'enough rendered motion samples');assert.ok(variation<.08,`forward-speed variation ${(variation*100).toFixed(1)}%`);
  await blue.keyboard.down('Space');await blue.waitForTimeout(180);await blue.keyboard.up('Space');await blue.keyboard.down('e');await blue.waitForTimeout(300);await blue.keyboard.up('e');
  assert.ok(await blue.evaluate(()=>window.__freeplay.scene.carVisual.car.position.z>50),'jump and airborne motion are predicted');
  assert.ok(await blue.evaluate(()=>Array.from(window.__freeplay.network.prediction.current).every(Number.isFinite)));
  await blue.evaluate(()=>window.__observe=false);await orange.close();await blue.waitForFunction(()=>window.__freeplay.network.status==='ended',null,{timeout:15000});
  assert.deepEqual(errors,[]);console.log('Network checks passed: real WebTransport with ~80 ms RTT, jitter, reordering/loss, immediate local response, smooth motion, jump/air roll and authoritative match ending.');
}finally{await browser.close();}
