/** Check the Atlas on a local ledger. Camera flights here only replay
 * the view. The Atlas suite checks submission and acceptance separately.
 * Run node qa/voyage.mjs [--gpu] [--interrupt] [widthxheight ...]. */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { launchChrome } from './lib/cdp.mjs';
import { Ledger } from './lib/ledger.mjs';
import { standardSky } from './lib/world.mjs';
import { startApp } from './lib/app.mjs';
import { openGame, awake, sleep, ALLOW } from './lib/game.mjs';

await mkdir('qa/reports',{ recursive:true });
const dir=await mkdtemp('qa/reports/voyage-');
console.log(dir);
const ledger=await new Ledger(null).start({blockMs:5000});
const sky=standardSky(ledger.lcdUrl);
ledger.world=sky.w;
sky.w.anyAddressPlayer=sky.me.pid;
const app=await startApp({lcdUrl:ledger.lcdUrl,wsUrl:ledger.wsUrl});
let browser;
const sizes=process.argv.slice(2).filter(s=>/^\d+x\d+$/.test(s));
try {
  browser=await launchChrome({gpu:process.argv.includes('--gpu')});
  const page=await browser.newPage();
  for (const size of sizes.length ? sizes : ['1440x900','390x844']) {
    const [width,height]=size.split('x').map(Number);
    const mobile=width<=720;
    const shot=name=>page.screenshot(dir+'/'+size+'-'+name+'.png');
    await openGame(page,app.url,'#/atlas',{sworn:true,playerId:sky.me.pid,viewport:{width,height,mobile}});
    await awake(page);
    await page.waitFor("!!document.querySelector('.map-name:not([hidden])')");
    await page.eval(`
      window.st=__wyrmStage;
      window.chart=st.canvas.__wyrmCtl;
      window.look=()=>chart.census();
      window.framed=()=>{
        const win=document.querySelector('.sky-atlas .isle-window')?.getBoundingClientRect();
        if (win?.height>0) return [0,win.top,innerWidth,win.bottom];
        // In landscape the chosen card and list share a scroll column.
        // Only rectangles intersecting the on-screen sky can hide the rider.
        let left=0,right=innerWidth,top=0,bottom=innerHeight;
        for(const aside of document.querySelectorAll('[aria-label="Wardens"],[aria-label="Chosen isle"]')){
          const r=aside.getBoundingClientRect();
          if (r.bottom<=0 || r.top>=innerHeight || !r.width) continue;
          if (r.right<=innerWidth*.5) left=Math.max(left,r.right);
          if (r.left>=innerWidth*.5) right=Math.min(right,r.left);
        }
        for (const bar of document.querySelectorAll('.topbar,.path.min,.sky-atlas footer')){
          const r=bar.getBoundingClientRect(),cx=(left+right)/2;
          if(!r.width || r.right<=cx || r.left>=cx) continue;
          if (r.top>innerHeight/2) bottom=Math.min(bottom,r.top);
          else top=Math.max(top,r.bottom);
        }
        return [left,top,right,bottom];
      };
      window.at=(m,local=[0,0,0])=>{
        st.camera.updateMatrixWorld();
        const p=m.localToWorld(m.position.clone().set(...local)).project(st.camera);
        return [(1+p.x)*innerWidth/2,(1-p.y)*innerHeight/2,p.z];
      };
      window.selected=()=>look().isles[look().selected]?.id;
      // A well-centred chest can still leave a wing tip behind the HUD.
      // Project every solid vertex on a second, lower-frequency pass.
      window.outline=(obj,l,t,r,b)=>{
        const v=obj.position.clone(), mv=obj.matrix.clone(), mvp=mv.clone(), part=mv.clone();
        const vp=mv.clone().multiplyMatrices(st.camera.projectionMatrix,st.camera.matrixWorldInverse);
        let min=Infinity;
        obj.updateMatrixWorld(true);
        obj.traverseVisible(m=>{
          if(!m.isMesh || m.material?.transparent && m.material.opacity<.6) return;
          const p=m.geometry.attributes.position;
          mv.multiplyMatrices(vp,m.matrixWorld);
          for(let j=0;j<(m.isInstancedMesh ? m.count : 1);j++){
            if(m.isInstancedMesh) {m.getMatrixAt(j,part);mvp.multiplyMatrices(mv,part);}
            else mvp.copy(mv);
            for(let i=0;i<p.count;i++){
              v.fromBufferAttribute(p,i).applyMatrix4(mvp);
              const x=(1+v.x)*innerWidth/2, y=(1-v.y)*innerHeight/2;
              min=Math.min(min,x-l,r-x,y-t,b-y);
            }
          }
        });
        return min;
      };
      window.identity=()=>__wyrmStage===st && st.canvas.__wyrmCtl===chart;
      window.rescale=k=>{ st.resizeTo(innerWidth,innerHeight,k); st.wake(); };
    `);
    await sleep(1600);
    const hit=async (x,y)=>{
      if (!mobile) return page.click(x,y);
      await page.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      await sleep(70);
      await page.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    };
    const baseline=ledger.log.length;
    for (const ratio of [1,.75,1.5]) {
      await page.eval(`rescale(${ratio})`);
      await sleep(260);
      const pt=await page.eval(`
        const nodes=[...document.querySelectorAll('.map-name:not([hidden])')];
        const candidates=nodes.map(n=>{
          const r=n.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
          return [n.index,x,y,n===document.elementFromPoint(x,y)];
        });
        return candidates.find(p=>p[3]);
      `);
      assert.ok(pt,'tap target at '+size+' ratio '+ratio);
      await hit(pt[1],pt[2]);
      await page.waitFor('look().selected==='+pt[0],{what:'pin selects island at '+ratio,timeout:7200});
      await sleep(1100);
      assert.ok(await page.eval('identity()'));
      await shot('pin-'+ratio);
      await page.clickSel('.world-home');
      await page.waitFor("look().selected===-1");
      await sleep(1100);
    }
    console.log(size,'3 pins after rescaling,',ledger.log.length-baseline,'ledger reads');
    await page.eval('rescale(1)');
    const logs=ledger.log.length;
    const home=sky.me.planetId;
    if (process.argv.includes('--interrupt')) {
      await page.clickSel('[aria-label="Wardens"] .item[data-key="'+sky.foe.pid+'"]');
      await page.waitFor("!!document.querySelector('.atlas-expand')");
      await sleep(1000);
      const fly=async()=>{
        await page.eval(`
          window.done=false;
          chart.ride(look().selected,'${home}').then(()=>window.done=true)
        `);
        await page.waitFor('look().riding');
      };
      const finish=async(pid)=>{
        await page.waitFor("done && !look().riding && !st.scene.getObjectByName('riding Wyrm')");
        assert.equal(await page.eval('selected()'),pid);
        assert.ok(await page.eval('identity()'));
        assert.equal(ledger.broadcasts,0);
      };
      const pose=async(label)=>{
        const p=await page.eval(`
          const m=st.scene.getObjectByName('riding Wyrm'), [l,t,r,b]=framed();
          if (!m) return null;
          const [x,y]=at(m), edge=outline(m,l,t,r,b);
          return {x,y,edge,l,t,r,b};
        `);
        console.log(size,label,p);
        await shot(label);
        assert.ok(p?.edge>1,label+' must leave both tips in the sky');
      };
      await fly();
      await sleep(470);
      await page.setViewport(height,width,{mobile:true});
      await sleep(360);
      await pose('turned');
      await sleep(1260);
      await page.setViewport(width,height,{mobile});
      await sleep(360);
      await pose('again');
      await finish(sky.foe.pid);
      await sleep(1300);
      await shot('landed');
      await fly();
      await sleep(550);
      await page.emulateMedia({'prefers-reduced-motion':'reduce'});
      await finish(sky.foe.pid);
      await sleep(650);
      await shot('still');
      await page.emulateMedia({'prefers-reduced-motion':'no-preference'});
      await page.waitFor('!st.motion.matches');
      const markers=await page.eval('look().markers');
      await fly();
      await sleep(460);
      const [x,y]=await page.eval("at(st.scene.getObjectByName('riding Wyrm'))");
      assert.equal(await page.eval(`document.elementFromPoint(${x},${y})===st.canvas`),true,'the window must pass taps to the rider');
      await hit(x,y);
      await page.waitFor('done && !look().riding',{timeout:1100,what:'tap to skip the flight'});
      await finish(sky.foe.pid);
      await sleep(350);
      assert.equal(await page.eval('look().markers'),markers,'other isles keep their inventory after skipping a ride');
      await fly();
      await sleep(900);
      await page.clickSel('[aria-label="Wardens"] .item[data-key="'+sky.crowd.pid+'"]');
      await finish(sky.crowd.pid);
      await sleep(1100);
      await shot('interrupted');
      assert.deepEqual(page.errors(ALLOW),[]);
      continue;
    }
    for (const [n,target] of [sky.foe,sky.fill[0],sky.crowd,sky.foe].entries()) {
      const selector='[aria-label="Wardens"] .item[data-key="'+target.pid+'"]';
      await page.clickSel(selector);
      await page.waitFor(`selected()==='${target.pid}' && !!document.querySelector('.atlas-expand')`);
      await sleep(1300);
      await page.eval(`
        window.rideFrames=[];
        let nextPose=0;
        window.done=false;
        const probe=()=>{
          const m=st.scene.getObjectByName('riding Wyrm');
          if (m) {
            const [l,t,r,b]=framed();
            const [x,y,z]=at(m);
            const clear=Math.min(x-l,r-x,y-t,b-y);
            const time=performance.now();
            const edge=time>=nextPose ? outline(m,l,t,r,b) : null;
            if (edge!=null) nextPose=time+60;
            rideFrames.push({x,y,z,clear,time,edge});
          }
          if (!window.done) requestAnimationFrame(probe);
        };
        chart.ride(look().selected,'${home}').then(()=>window.done=true);
        requestAnimationFrame(probe);
      `);
      await sleep(430);
      await shot('lift-'+n);
      await sleep(1880);
      await shot('flight-'+n);
      await page.waitFor('window.done && !look().riding',{what:'arrival',timeout:9000});
      const data=await page.eval(`({
        samples:rideFrames.length,
        clearance:Math.floor(Math.min(...rideFrames.map(s=>s.clear))),
        poses:rideFrames.filter(s=>s.edge!=null).length,
        edge:Math.floor(Math.min(...rideFrames.filter(s=>s.edge!=null).map(s=>s.edge))),
        clipped:rideFrames.filter(s=>Math.abs(s.z)>1).length,
        stable:identity() && !st.scene.getObjectByName('riding Wyrm'),
        to:selected(),
      })`);
      console.log(size,n,JSON.stringify(data));
      assert.equal(data.to,target.pid);
      assert.equal(data.stable,true);
      assert.ok(data.samples>=8 && data.poses>=6 && data.clearance>0 && data.edge>0 && data.clipped===0,'camera lost the rider');
      await sleep(1100);
      await shot('arrival-'+n);
      if(n!==3){
        await page.clickSel('.world-home');
        await page.waitFor('look().selected===-1');
        await sleep(550);
      }
    }
    const trips=ledger.log.slice(logs);
    console.log(size,'4 visits',trips.length,'reads,',new Set(trips.map(r=>r.path)).size,'distinct paths');
    assert.deepEqual(page.errors(ALLOW),[]);
    assert.equal(ledger.broadcasts,0);
  }
} finally {
  await browser?.close();
  await app.stop();
  await ledger.stop();
}
process.exit(0);
