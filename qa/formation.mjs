/* Stress the busiest Hold and Skirmish against a local ledger.
 *   node qa/formation.mjs qa/reports/formation [desk phone tiny side pad laptop] [--detail]
 *   node qa/formation.mjs qa/reports/fall --fall-only [desk phone]
 *   node qa/formation.mjs qa/reports/join --join-only
 *   node qa/formation.mjs qa/reports/realms --filters-only [desk phone tiny]
 *   node qa/formation.mjs qa/reports/changes --changes-only
 *   node qa/formation.mjs qa/reports/world --world-only [short side tiny phone pad laptop desk]
 *   node qa/formation.mjs qa/reports/pass --travel-only [desk phone]
 *   node qa/formation.mjs qa/reports/turn --turn-only [desk phone]
 *   node qa/formation.mjs qa/reports/lake --swim-only [desk phone tiny]
 *   node qa/formation.mjs qa/reports/guide --guide-only
 *   node qa/formation.mjs qa/reports/realms --shift-only [desk phone]
 *   node qa/formation.mjs qa/reports/full --full-only [desk phone]
 * Projected triangles include occluded figures. Inspect the adjacent PNGs for scenery,
 * transparent effects and labels.
 * Keep this expensive probe out of the app and the performance suite.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchChrome } from './lib/cdp.mjs';
import { Ledger } from './lib/ledger.mjs';
import { standardSky, addStruct, ST } from './lib/world.mjs';
import { fullHold } from './lib/garrison.mjs';
import { outlines } from './lib/outline.mjs';
import { startApp } from './lib/app.mjs';
import { openGame, swear, awake, sleep, ALLOW, ctl, QUIET } from './lib/game.mjs';

const dir = process.argv[2] || 'qa/reports/formation';
mkdirSync(dir,{recursive:true});
const ledger = new Ledger(null);
await ledger.start({blockMs:2600});
const sky = standardSky(ledger.lcdUrl);
const {crowd, foe, w} = sky;
const me = process.argv.includes('--travel-only') ? fullHold(w) : sky.me;
ledger.world = w;
w.anyAddressPlayer = me.pid;
const results = {}, failures = [];
const ourSize = me.beasts.filter(s => s && !(Number(s.structAttributes.status) & 32) && (Number(s.structAttributes.status) & 2)).length;
let app, browser, page;

async function open(battle, width, height, owner=crowd) {
  const route = battle ? '#/skirmish/' : '#/hold/';
  await openGame(page, app.url, route+owner.pid, {
    playerId: me.pid, sworn: battle, storage: QUIET, viewport: { width, height, mobile:width<=520 }
  });
  await awake(page);
  // The guest scene can paint before the test wallet has supplied our own roster.
  const minimum = [...owner.beasts, ...owner.hallows].filter(Boolean).length + (battle ? ourSize : 0);
  await page.waitFor(`document.querySelector('canvas.awake')?.__wyrmCtl?.census().units.length >= ${minimum}`,{timeout:90000});
  await page.waitFor("getComputedStyle(document.querySelector('.stage canvas')).opacity==='1'");
  await sleep(2500);
}

async function snap(name, delay=500, { expectId, overview=true, sideView=false, guard, only, turned=false, portrait=false }={}) {
  await sleep(delay);
  const r = await page.eval(`(${survey})(${outlines},${JSON.stringify(guard)})`);
  await page.screenshot(dir+'/'+name+'.png');
  const errors = page.errors(ALLOW);
  if (errors.length) failures.push(name+' '+errors[0].text);
  if (r.tagHits.length) failures.push(name+' overlapping captions');
  if (r.bodyHits.length) failures.push(name+' caption covers a selected figure');
  // A voluntary orbit can place reserves behind the principals. Keep
  // measuring the full crowd, but require the three active seals apart.
  if (turned) {
    const marked=r.units.filter(u=>u.mark).map(u=>u.id);
    if (marked.length!==3) failures.push(name+' missing a champion or guard');
    if (r.overlaps.some(([a,b])=>marked.includes(a)&&marked.includes(b))) failures.push(name+' overlapping seals');
  } else if (r.focus) failures.push(name+' selected figures overlap');
  if ((overview || portrait) && r.pairs) failures.push(name+' overlapping ranks');
  if (r.obscured.some(([id])=>r.units.some(u=>u.id===id && u.mark))) failures.push(name+' panel covers a selected figure');
  const checkAll=overview && !sideView;
  if (checkAll && r.obscured.length) failures.push(name+' panel over an overview figure');
  if (checkAll && r.backgroundHits.length) failures.push(name+' caption covers a background figure');
  if (only && (r.units.filter(u=>u.count).length!==only.length || only.some(id=>!r.units.find(u=>u.id===id)?.count))) failures.push(name+' visible figures do not match the realm');
  if (r.units.some(u=>((checkAll && (!only || only.includes(u.id))) || u.mark) && (!u.count || u.clipped))) failures.push(name+' hidden or cropped figure');
  if (expectId && !r.units.some(u=>u.id===expectId && u.mark && u.count)) failures.push(name+' selection missing');
  results[name]=r;
  console.log(name,r.units.length,'pairs',r.pairs,'panels',r.obscured.length,'tags',r.tagHits,'marked',r.focus);
  writeFileSync(dir+'/measurements.json',JSON.stringify(results,null,1));
}

function survey(outlines, guard) {
  const st=window.__wyrmStage, c=st.canvas;
  const subjects=st.scene.children.filter(o=>o.userData.pick).map(o=>[o.userData.pick,o]);
  // Use the actual mesh coverage, including where a panel hides the whole
  // actor. Panel rectangles conservatively include their rounded corners.
  const w=c.clientWidth, h=c.clientHeight, rect=c.getBoundingClientRect();
  const mask=new Uint16Array(w*h), labels=[''], obscured=[];
  for (const el of document.querySelectorAll('.glass,.topbar,.warbar,.path,.world-ctl')) {
    const b=el.getBoundingClientRect(), style=getComputedStyle(el);
    if (b.width<2 || b.height<2 || style.visibility==='hidden' || Number(style.opacity)<.2) continue;
    const index=labels.push(el.className)-1;
    const x0=Math.max(0,Math.round(b.left-rect.left)), x1=Math.min(w,Math.round(b.right-rect.left));
    if (x0>=x1) continue;
    const y0=Math.max(0,Math.round(b.top-rect.top)), y1=Math.min(h,Math.round(b.bottom-rect.top));
    for (let y=y0;y<y1;y++) mask.fill(index,y*w+x0,y*w+x1);
  }
  const chosen=[...document.querySelectorAll('[aria-pressed=true].item')].map(el=>el.dataset.key?.split(':').at(-1));
  const cast=c.__wyrmCtl.census();
  if (cast.engaged) chosen.splice(0,chosen.length,cast.oursFocus,cast.theirsFocus,cast.guard);
  else if (guard || cast.guard) chosen.push(guard || cast.guard);
  const tags=[...document.querySelectorAll('.unit-tag,.scene-tip,.isle-flag,.sk-pop')]
    .filter(e=>e.getClientRects().length && getComputedStyle(e).visibility==='visible' && Number(getComputedStyle(e).opacity)>.4)
    .map(e=>{
      const b=e.getBoundingClientRect();
      const pin=e.matches('.unit-tag,.scene-tip'), below=e.classList.contains('below'), side=e.dataset.beside;
      return [e.textContent,b.x-(side==='right'?5:0),b.y-(pin&&below?5:0),b.right+(side==='left'?5:0),b.bottom+(pin&&!side&&!below?5:0),pin];
    });
  const axis=(a,b)=>a[1]<b[3]&&a[3]>b[1]&&a[2]<b[4]&&a[4]>b[2];
  const tagHits=tags.flatMap((tag,i)=>tags.slice(0,i).filter(o=>axis(tag,o)).map(o=>[tag[0],o[0]]));
  const bodyHits=[],backgroundHits=[];
  const {figures,overlaps}=outlines(st.camera,subjects,w,h,(id,pixels)=>{
    let count=0;
    const panels=new Set();
    for (const p of pixels) if (mask[p]) { count++; panels.add(labels[mask[p]]); }
    if (count) obscured.push([id,count,Math.round(100*count/pixels.length),[...panels]]);
    const selected=chosen.includes(id);
    for (const [name,left,top,right,bottom,pin] of tags) {
      if (!selected && !pin) continue;
      let n=0;
      for (const p of pixels) {
        const x=rect.left+p%w+.5,y=rect.top+Math.floor(p/w)+.5;
        if (x>=left && x<right && y>=top && y<bottom) n++;
      }
      if (n) (selected ? bodyHits : backgroundHits).push([id,name,n]);
    }
  });
  const units=figures.map(({name:id,count,bounds})=>({
    id,count,bounds,mark:chosen.includes(id),
    clipped:bounds[0]<=0 || bounds[1]<=0 || bounds[2]>=w-1 || bounds[3]>=h-1
  }));
  const focus=overlaps.filter(([a,b])=>units.some(u=>u.mark&&(u.id===a||u.id===b))).length;
  const bar=document.querySelector('.warbar');
  const exchange=bar && {
    height:bar.offsetHeight, title:bar.querySelector('.wb-title').textContent,
    held:cast.engaged, ours:cast.oursFocus, theirs:cast.theirsFocus,
    locked:document.querySelector('.unleash').disabled, badge:document.querySelector('.fc-arrow .badge')?.textContent,
    pair:document.querySelector('.fc-who')?.textContent, chant:bar.querySelector('.wb-plunder')?.textContent,
    guard:document.querySelector('.sk-pop.fell')?.dataset.guard,
    primary:document.querySelector('.ub-l')?.textContent,
    home:[...document.querySelectorAll('.sk-hud button')].filter(b=>b.getClientRects().length && b.innerText.startsWith('Ride home')).length
  };
  return {units,tags,tagHits,bodyHits,backgroundHits,overlaps,obscured,pairs:overlaps.length,focus,exchange};
}

// A visitor moving also changes the foreign planet's queue. A return
// fleet event alone names only home and leaves the old queue stale.
function travel(away, opponent=crowd) {
  const fleet=w.fleets.get(me.fleetId), target=w.planets.get(opponent.planetId);
  fleet.status = away ? 'away' : 'onStation';
  fleet.locationId = away ? opponent.planetId : me.planetId;
  target.Planet.locationListStart = target.Planet.locationListLast = away ? fleet.id : '';
  target.Planet.locationListCount = away ? '1' : '0';
  target.planetAttributes.blockRaiderArrived = away ? String(w.height) : '0';
  target.planetAttributes.blockStartRaid = '0'; // an awake Wyrm guards each test destination
  ledger.emitTx([
    {type:'EventRaid', key:'eventRaidDetail', data:{fleetId:fleet.id, planetId:opponent.planetId, status:away?'initiated':'attackerRetreated'}},
    {type:'EventFleet', key:'fleet', data:fleet},
    {type:'EventPlanet', key:'planet', data:target.Planet}
  ]);
}

async function hover(name,id,word) {
  const [x,y]=await page.eval(`(() => {
    const st=window.__wyrmStage,c=st.canvas,rect=c.getBoundingClientRect();
    const model=st.scene.children.find(o=>o.userData.pick==='${id}');
    const draw=${outlines};
    const {bounds:[x0,y0,x1,y1]}=draw(st.camera,[['subject',model]],c.clientWidth,c.clientHeight).figures[0];
    return [rect.left+(x0+x1)/2,rect.top+(y0+y1)/2];
  })()`);
  await page.move(x,y);
  await page.waitFor(`document.querySelector('.cursor-tip:not([hidden]) b')?.textContent.includes('${word}')`,{timeout:3500});
  await snap(name,130);
  const label=results[name].tags.find(([text])=>text.includes(word));
  if (!label || (name==='desk-reserve' && !/3\/3|3 of 3 hearts/.test(label[0]))) failures.push(name+' missing hover details');
  await page.move(8,10);
}

async function turn(kind) {
  const ours=me.beasts[0].Struct.id, foe=crowd.beasts[0].Struct.id;
  const guard=crowd.beasts.find(s=>s.Struct.type==='2').Struct.id;
  travel(true);
  await page.waitFor("!!document.querySelector('[data-tut=home]')");
  await sleep(1500);
  ledger.paused=true;
  await page.eval(`document.querySelector('[data-key="ours:${ours}"]').click();document.querySelector('[data-key="theirs:${foe}"]').click();window.scrollTo(0,0)`);
  await ctl(page,`k.mark('g','${guard}')`);
  await sleep(2400);
  let az=0, pitch=0;
  for (const [view,x,y] of [['front',0,0],['side',10,0],['low',10,-4],['reverse',-10,-4],['high',-10,4],['sky',10,10],['back',0,0]]) {
    await page.eval(`(() => {
      const st=window.__wyrmStage;
      const keys=(n,a,b)=>{for(let i=0;i<Math.abs(n);i++)st.canvas.dispatchEvent(new CustomEvent('wyrm-orbit',{detail:n<0?a:b}))};
      keys(${x-az},'ArrowLeft','ArrowRight');
      keys(${y-pitch},'ArrowDown','ArrowUp');
      window.__turnTime=0;
      const f=st.add((t,dt)=>{if((window.__turnTime+=dt)>1.5)st.remove(f)});
    })()`);
    az=x; pitch=y;
    await page.waitFor("window.__turnTime>1.5",{timeout:25000});
    const turned=x!==0 || y!==0;
    await snap(kind+'-'+view,120,{overview:!turned,turned,expectId:guard});
  }
  ledger.paused=false;
  travel(false);
}

async function duel(kind) {
  const ours = me.beasts[0].Struct.id, foe = crowd.beasts[0].Struct.id;
  const guard = crowd.beasts.find(s=>s.Struct.type==='9').Struct.id;
  await page.eval(`document.querySelector('[data-key="ours:${ours}"]').click();document.querySelector('[data-key="theirs:${foe}"]').click();window.scrollTo(0,0)`);
  await snap(kind+'-duel',1800,{expectId:ours});
  if (kind==='desk') await hover('desk-reserve',me.beasts[1].Struct.id,'Void Behemoth');
  await page.clickSel('.world-btn');
  await sleep(900);
  const [width,height]=await page.eval('[innerWidth,innerHeight]');
  await page.drag(.38*width,.52*height,.55*width,.45*height);
  await page.waitFor("!!document.querySelector('.world-home:not([hidden])')");
  await page.clickSel('.world-home');
  await snap(kind+'-reset',1800,{expectId:foe});
  await page.clickSel('.world-btn');
  for (const text of ['Theirs','Both']) {
    await page.clickSel('[aria-label="Camera view"] button',{text});
    await page.eval('window.scrollTo(0,0)');
    await snap(kind+'-'+text.toLowerCase(),1800,{expectId:foe,sideView:text!=='Both'});
  }
  travel(true);
  await page.waitFor("!!document.querySelector('[data-tut=home]')",{timeout:20000});
  for (let i=0; i<5; i++) await snap(kind+'-riding-'+i,280);
  await snap(kind+'-raid',2100);
  if (results[kind+'-raid'].exchange.home!==1) failures.push(kind+' needs one visible way home');
  // Simultaneous impact, fall, parry and counter. The repeated target should get one caption.
  await ctl(page,`return (() => {
    k.mark('g','${guard}');
    k.pop('${foe}','Guarded','guard');
    k.pop('${guard}','−3','hit');
    k.pop('${guard}','Falls!','fell');
    k.pop('${ours}','−2','back');
  })()`);
  await snap(kind+'-pops',580,{guard});
  if (results[kind+'-pops'].exchange.guard!=='Their Stone Troll') failures.push(kind+' guard not identified');
  await snap(kind+'-events',560);
  travel(false);
}

// One complete lake circuit for each body shape. Advance with the stage
// clock so a slow renderer still covers the far side of the shore.
async function lake(kind) {
  for (const type of ['11','12','13']) {
    const id=crowd.beasts.find(s=>s.Struct.type===type).Struct.id;
    await page.eval(`document.querySelector('.roster-panel .item[data-key="${id}"]').click();window.scrollTo(0,0)`);
    await page.waitFor("document.querySelector('canvas.awake').__wyrmCtl.census().settled");
    await page.eval(`(() => {
      const st=window.__wyrmStage, start=window.lakeClock={seconds:0};
      if (st.motion.matches) throw Error('The lake study requires moving water');
      const f=st.add((_,dt)=>{ if ((start.seconds+=dt)>=37) st.remove(f); });
    })()`);
    for (let i=0;i<12;i++) {
      await page.waitFor(`window.lakeClock.seconds>=${.5+3*i}`);
      await snap(kind+'-lake-'+type+'-'+i,0,{expectId:id,overview:false,portrait:true});
    }
    await page.waitFor('window.lakeClock.seconds>=36');
  }
}

async function hold(kind, detail) {
  await snap(kind+'-hold');
  for (let i=0; i<4; i++) await snap(kind+'-still-'+i,520);
  if (kind==='desk') await hover('desk-swim',crowd.beasts.find(s=>s.Struct.type==='11').Struct.id,'Kraken');
  if (kind==='phone') {
    // A selection can move a rite under the fingertip. Its follow-up click
    // must never fire after the canvas has already consumed pointerup.
    const target=await page.eval(`(() => {
      const st=window.__wyrmStage, c=st.canvas, k=c.__wyrmCtl, b=c.getBoundingClientRect();
      const v=st.camera.position.clone();
      for (const id of k.census().units) {
        v.fromArray(k.where(id));
        if (v.y<8) continue;
        v.y+=.6;
        v.project(st.camera);
        const x=b.left+(1+v.x)*b.width/2, y=b.top+(1-v.y)*b.height/2;
        if (document.elementFromPoint(x,y)!==c) continue;
        // All of these begin on the same flyer but should leave the card
        // closed: cancel, lost capture, wander, two fingers, and a hidden rig.
        const point=(type,n=91,dx=0)=>c.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'touch',pointerId:n,clientX:x+dx,clientY:y}));
        const check=()=>{if (k.census().selected) throw Error('A cancelled gesture selected a unit');};
        for (const end of ['pointercancel','lostpointercapture']) {
          point('pointerdown'); point(end); point('pointerup'); check();
        }
        point('pointerdown'); point('pointerup',91,42); check();
        point('pointerdown'); point('pointerdown',92,25); point('pointerup',92,25); point('pointerup'); check();
        const root=st.scene.children.find(o=>o.userData.pick===id);
        point('pointerdown'); root.visible=false; point('pointerup'); root.visible=true; check();
        window.tapClicks=0;
        document.addEventListener('click',()=>window.tapClicks++,{once:true,capture:true});
        return {x,y,id:1,model:id};
      }
    })()`);
    if (!target) throw new Error('No visible touch target');
    const {model,...point}=target;
    await page.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await sleep(290);
    await page.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await sleep(650);
    if (!await page.eval(`window.tapClicks===0 && document.querySelector('.stage canvas')?.__wyrmCtl?.census().selected==='${model}'`)) {
      throw new Error('The tap was missed or clicked through to another action');
    }
  }
  const selected = new Set();
  for (const u of [...crowd.beasts, ...crowd.hallows]) {
    if (!detail && !['1','7','11','12','18','21'].includes(u.Struct.type)) continue;
    if (selected.has(u.Struct.type)) continue;
    selected.add(u.Struct.type);
    const id=u.Struct.id;
    await page.eval(`document.querySelector('.roster-panel .item[data-key="${id}"]').click();window.scrollTo(0,0)`);
    await page.waitFor("document.querySelector('canvas.awake').__wyrmCtl.census().settled");
    await snap(kind+'-close-'+u.Struct.type,600,{expectId:id,overview:false,portrait:true});
  }
  await resetHold(kind);
}

// A reset may look right at both ends even though the entire flock was
// pulled across the isle for one frame. A normal bank is under one body
// length, even when the frame step reaches its 50ms ceiling.
async function resetHold(kind) {
  const {peak,actor,selected}=await page.eval(`
    const k=document.querySelector('canvas.awake').__wyrmCtl;
    const {units,selected}=k.census();
    const positions=units.map(id=>k.where(id));
    document.querySelector('.world-home:not([hidden])').click();
    let peak=0,actor;
    do {
      await new Promise(requestAnimationFrame);
      units.forEach((id,i)=>{
        const p=k.where(id), previous=positions[i];
        const step=Math.hypot(p[0]-previous[0],p[1]-previous[1],p[2]-previous[2]);
        if (step>peak) { peak=step; actor=id; }
        positions[i]=p;
      });
    } while (!k.census().settled);
    return {peak,actor,selected};
  `,{timeout:45000});
  console.log(kind,'largest frame step on reset',peak.toFixed(2));
  if (peak>7) failures.push(kind+' '+actor+' jumped across the isle on reset');
  await snap(kind+'-whole',600,{expectId:selected});
}

async function guideTarget() {
  const id=me.beasts[0].Struct.id;
  await openGame(page,app.url,'#/hold',{
    playerId:me.pid,sworn:true,storage:{...QUIET,'wyrmhold.path.hidden':''},viewport:{width:320,height:568,mobile:true}
  });
  await page.waitFor(`document.querySelector('canvas.awake')?.__wyrmCtl?.census().units.includes('${id}')`,{timeout:90000});
  await snap('guide-start',3000);
  await page.eval(`(() => {
    const st=window.__wyrmStage;
    const p=window.guideProbe={seconds:0,label:0,marker:0,none:0};
    const f=st.add((t,dt)=>{
      p.seconds+=dt;
      const name=[...document.querySelectorAll('.unit-tag.on')].find(e=>e.style.visibility==='visible');
      if (!name) p.none++;
      else if (name.classList.contains('quest-dot')) p.marker++;
      else p.label++;
      if (p.seconds>=14) st.remove(f);
    });
  })()`);
  await page.waitFor('window.guideProbe.seconds>=14',{timeout:85000});
  const counts=await page.eval('window.guideProbe');
  console.log('Guide visibility',counts);
  if (counts.none) failures.push('unmarked first Wyrm on '+counts.none+' frames');
  const active=`[...document.querySelectorAll('.unit-tag.on')].find(e=>e.style.visibility==='visible')`;
  if (counts.marker) {
    await page.waitFor("document.querySelector('.quest-dot')?.style.visibility==='visible'",{timeout:30000,every:30}).catch(()=>null);
  }
  await snap('guide-marker',10);
  await page.waitFor('!!'+active);
  const point=await page.eval(`(() => {
    const node=${active}, box=node.getBoundingClientRect();
    return { x:box.left+box.width/2,y:box.top+box.height/2,marker:node.classList.contains('quest-dot') };
  })()`);
  console.log('Tapping guide target',point);
  await page.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y,id:1}]});
  await sleep(90);
  await page.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await page.waitFor(`document.querySelector('canvas.awake').__wyrmCtl.census().follow==='${id}'`);
  await snap('guide-chosen',2300,{expectId:id,overview:false});
}

async function greeting() {
  const id=me.beasts[0].Struct.id;
  await openGame(page,app.url,'#/hold',{
    playerId:me.pid,sworn:true,storage:QUIET,viewport:{width:390,height:844,mobile:true}
  });
  await page.waitFor(`document.querySelector('canvas.awake')?.__wyrmCtl?.census().units.includes('${id}')`,{timeout:90000});
  await snap('welcome',3500);
  const course=()=>page.eval(`(() => {
    const st=window.__wyrmStage, u=st.scene.children.find(o=>o.userData.pick==='${id}');
    const v=u.getWorldDirection(st.camera.position.clone());
    return [Math.atan2(v.x,v.z),st.grade.uniforms.uTime.value];
  })()`);
  const [a,t]=await course();
  await page.eval(`document.querySelector('.roster-panel .item[data-key="${id}"]').click(); window.scrollTo(0,0)`);
  await page.waitFor("document.querySelector('canvas.awake').__wyrmCtl.census().settled");
  await snap('welcome-close',550,{expectId:id,overview:false});
  const [b,end]=await course();
  const yaw=Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));
  console.log('First close-up heading change',Math.round(yaw*180/Math.PI),'degrees over',(end-t).toFixed(2),'seconds');
  if (yaw > (end-t)*.18+.2) failures.push('first inspection spun the Wyrm');
  await changeDuringFlight(me.beasts[0]);
  await resetHold('welcome');
}

// A status change rebuilds the rig while the player is looking at it.
// Watch the actual trajectory, including the first render of the new rig.
async function changeDuringFlight(u,prefix='welcome') {
  const id=u.Struct.id, status=u.structAttributes.status;
  await page.eval(`(() => {
    const k=document.querySelector('canvas.awake').__wyrmCtl;
    const target='${id}';
    const probe=window.flightProbe={peak:0, previous:k.where(target), active:true};
    function tick() {
      const p=k.where(target);
      if (!p || k.census().follow!==target) { probe.lost=true; return; }
      probe.peak=Math.max(probe.peak,Math.hypot(...p.map((x,i)=>x-probe.previous[i])));
      probe.previous=p;
      if (probe.active) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  })()`);
  for (const [value,word] of [[String(ST.offline),'Slumbering'],[status,'Awake']]) {
    u.structAttributes.status=value;
    ledger.emitTx([{type:'EventStruct',key:'structure',data:{id,owner:me.pid,locationId:me.fleetId}}]);
    await page.waitFor(`document.querySelector('.roster-panel .item[data-key="${id}"]')?.textContent.includes('${word}')`,{timeout:30000});
    await snap(prefix+'-'+word.toLowerCase(),440,{expectId:id,overview:false});
  }
  const {lost,peak}=await page.eval('(() => {window.flightProbe.active=false; return window.flightProbe;})()');
  console.log('Largest step during roster refresh',peak.toFixed(2));
  if (lost || peak>1.8) failures.push(prefix+' moved abruptly or lost focus on a status change');
}

async function changes() {
  await openGame(page,app.url,'#/hold',{
    playerId:me.pid,sworn:true,storage:QUIET,viewport:{width:390,height:844,mobile:true}
  });
  const cast="document.querySelector('canvas.awake')?.__wyrmCtl?.census()";
  const settled=()=>page.waitFor(cast+'.settled',{timeout:45000});
  const select=async id=>{
    await page.clickSel('.roster-panel .item[data-key="'+id+'"]');
    await page.waitFor(cast+'.selected==='+JSON.stringify(id));
    await settled();
  };
  const filter=async key=>{
    await page.clickSel('[data-key="filter-'+key+'"]');
    await settled();
  };
  const ids=()=>page.eval("[...document.querySelectorAll('.roster-panel .item')].map(e=>e.dataset.key)");
  const active=key=>page.eval('!!document.querySelector(\'[data-key="filter-'+key+'"][aria-pressed=true]\')');
  const kraken=me.beasts.find(s=>s.Struct.type==='11');
  await page.waitFor(cast+'.units.includes('+JSON.stringify(kraken.Struct.id)+')',{timeout:90000});
  await filter('deeps');
  await select(kraken.Struct.id);
  await changeDuringFlight(kraken,'kraken');
  await page.clickSel('.world-btn');
  await settled();
  await snap('kraken-world',1000,{expectId:kraken.Struct.id,overview:false});
  await page.key('Escape');
  await settled();
  await snap('kraken-panels',1000,{expectId:kraken.Struct.id,overview:false});
  await resetHold('kraken');
  if (!await active('all')) failures.push('Whole isle retained a stale filter');

  // Departure removes all fleet figures, even a beast we are following.
  // The cards still describe them abroad. On return resume the chosen view.
  const home=me.hallows.map(h=>h.Struct.id);
  await filter('starfall');
  await select(me.beasts[0].Struct.id);
  travel(true);
  await page.waitFor("document.querySelector('.roster-panel .item').textContent.includes('Riding abroad')");
  await settled();
  await snap('departed',1000,{only:home});
  if (await ctl(page,'k.census().selected || k.census().strayed')) failures.push('camera stayed on the absent Wyrm');
  if (!await page.eval("document.querySelector('.hold-card').textContent.includes('Riding abroad')")) failures.push('away card lacks location');
  await filter('skies');
  await snap('abroad-skies',550,{only:home});
  const first=(await ids())[0];
  await page.clickSel('.roster-panel .item');
  travel(false);
  await page.waitFor("!document.querySelector('.roster-panel .item').textContent.includes('Riding abroad')");
  await settled();
  await snap('returned',1600,{expectId:first,overview:false});
  if (await ctl(page,'k.census().selected')!==first) failures.push('the camera did not resume the chosen rider on return');

  // A new occupant of the same plot has a different id and its own rune.
  await filter('hallows');
  const old=me.hallows[0], {operatingAmbit:ambit,slot,id}=old.Struct;
  await select(id);
  const before=await ctl(page,'k.where('+JSON.stringify(id)+')');
  Object.assign(old.structAttributes,{status:String(ST.fallen),isDestroyed:true,health:'0'});
  const fresh=addStruct(w,{typeId:14,owner:me.pid,locationType:'planet',locationId:me.planetId,ambit,slot,status:ST.building});
  const next=fresh.Struct.id;
  w.planets.get(me.planetId).Planet[ambit][slot]=next;
  ledger.emitTx([id,next].map(key=>({type:'EventStruct',key:'structure',data:{id:key,owner:me.pid,locationId:me.planetId}})));
  await page.waitFor(cast+'.units.includes('+JSON.stringify(next)+')',{timeout:30000});
  await settled();
  await snap('replaced',1600,{only:await ids()});
  const after=await ctl(page,'k.where('+JSON.stringify(next)+')');
  const samePlot=Math.hypot(...before.map((v,i)=>v-after[i]))<.01;
  if (!samePlot || (await ids()).includes(id) || !await active('hallows')) failures.push('replacement lost its plot, retained its predecessor or reset the realm');
  await select(next);
  await snap('new-occupant',520,{expectId:next,overview:false});
}

async function realms(kind) {
  const ids=()=>page.eval(`[...document.querySelectorAll('.roster-panel .item')].map(e=>e.dataset.key)`);
  const press=async key=>{
    await page.clickSel('[data-key="filter-'+key+'"]');
    await page.waitFor(`document.querySelector('[data-key="filter-${key}"][aria-pressed=true]') && document.querySelector('canvas.awake')?.__wyrmCtl.census().settled`);
    const only=await ids();
    await snap(kind+'-'+key,620,{only});
    if ((kind==='phone' || kind==='tiny') && !await page.eval(`[...document.querySelectorAll('.roster-panel .chip')].every(e=>e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().right<=innerWidth && e.offsetHeight>=42)`)) {
      failures.push(kind+' '+key+' clipped realm control');
    }
  };
  for (const key of ['wilds','deeps','starfall','skies','hallows','all']) await press(key);
  if (kind!=='phone') return;
  await page.clickSel('[data-key="filter-wilds"]');
  const first=(await ids())[0];
  await page.clickSel('.roster-panel .item');
  await page.waitFor(`document.querySelector('canvas.awake')?.__wyrmCtl.census().selected==='${first}'`);
  const s=crowd.beasts.find(u=>u.Struct.id===first);
  const prior={...s.structAttributes};
  const emit=()=>ledger.emitTx([{type:'EventStruct',key:'structure',data:{id:first,owner:crowd.pid,locationId:crowd.fleetId}}]);
  Object.assign(s.structAttributes,{status:String(ST.fallen),isDestroyed:true,health:'0'});
  emit();
  await page.waitFor(`!document.querySelector('.roster-panel .item[data-key="${first}"]') && document.querySelector('canvas.awake')?.__wyrmCtl.census().settled`);
  await page.eval('window.scrollTo(0,0)');
  await snap('phone-lost',1200,{only:await ids()});
  Object.assign(s.structAttributes,prior);
  emit();
  await page.waitFor(`document.querySelector('.roster-panel .item[data-key="${first}"]')`);
  await snap('phone-back',2600,{only:await ids()});
  await page.clickSel('.world-home');
  await page.waitFor(`document.querySelector('[data-key="filter-all"][aria-pressed=true]') && document.querySelector('canvas.awake')?.__wyrmCtl.census().settled`);
  await snap('phone-restored',700);
}

async function fullRanks(sizes) {
  const owner=fullHold(w);
  for (const [kind,width,height] of [['desk',1440,900],['phone',390,844]]) {
    if (sizes.length && !sizes.includes(kind)) continue;
    await open(false,width,height,owner);
    for (let i=0;i<4;i++) await snap(kind+'-full-'+i,450);
    await open(true,width,height,owner);
    await snap(kind+'-full-battle',400);
    travel(true,owner);
    await page.waitFor("!!document.querySelector('[data-tut=home]')",{timeout:20000});
    await snap(kind+'-full-abroad',3250);
    travel(false,owner);
  }
}

// Record transitions against the stage's own time, so a slow frame or
// a delayed roster read cannot skip over the middle of the crossing.
async function motion(name, starts, action, arrival=null) {
  const duration=arrival ? 1.85 : 3;
  await page.eval(`(() => {
    const st=window.__wyrmStage, check=${survey}, outline=${outlines};
    const samples=window.__crossing=[];
    let elapsed=0, since=0;
    const watch=st.add((_t,dt)=>{
      if (!elapsed && !(${starts})) return;
      elapsed+=dt;
      if ((since+=dt)<.038) return;
      since=0;
      st.camera.updateMatrixWorld(true);
      st.scene.updateMatrixWorld(true);
      const {units,overlaps,obscured,tagHits,bodyHits,backgroundHits}=check(outline);
      const clipped=units.filter(u=>(!u.count || u.clipped) && (u.id!==${JSON.stringify(arrival)} || elapsed>.72)).map(u=>u.id);
      samples.push({elapsed,overlaps,obscured,clipped,tagHits,bodyHits,backgroundHits});
      if (elapsed>=${duration}) st.remove(watch);
    });
  })()`);
  action();
  if (!arrival) {
    await page.waitFor('window.__crossing.at(-1)?.elapsed>=1.15',{timeout:45000,every:90});
    await page.screenshot(dir+'/'+name+'-mid.png');
  }
  await page.waitFor('window.__crossing.at(-1)?.elapsed>='+duration,{timeout:60000,every:200});
  const samples=await page.eval('window.__crossing');
  const hits=samples.filter(({elapsed,...counts})=>Object.values(counts).some(a=>a.length));
  writeFileSync(dir+'/'+name+'.json',JSON.stringify(samples,null,1));
  console.log(name,samples.length,'samples,',hits.length,'collisions');
  if (hits.length) failures.push(name+' first collision '+JSON.stringify(hits[0]));
}

async function shifts(sizes) {
  const owner=fullHold(w), wyrm=owner.beasts[0].Struct;
  const cases=[['water','Deeps'],['land','Wilds'],['air','Skies'],['space','Starfall']];
  const row=JSON.stringify('.roster-panel .item[data-key="'+wyrm.id+'"]');
  const ready=word=>`document.querySelector(${row})?.textContent.includes('${word}')`;
  const settled=()=>page.waitFor("document.querySelector('canvas.awake').__wyrmCtl.census().settled",{timeout:45000});
  const update=ambit=>{
    wyrm.operatingAmbit=ambit;
    ledger.emitTx([{type:'EventStruct',key:'structure',data:wyrm}]);
  };
  for (const [kind,width,height] of [['phone',390,844],['desk',1440,900]]) {
    if (sizes.length && !sizes.includes(kind)) continue;
    await open(false,width,height,owner);
    await snap(kind+'-ready');
    for (const [ambit,word] of cases) {
      const name=kind+'-idle-'+ambit;
      await motion(name,ready(word),()=>update(ambit),wyrm.id);
      await settled();
      await snap(name,260);
    }
    // Keep the same card open while the Wyrm moves out of this realm.
    await page.clickSel('[data-key="filter-starfall"]');
    await settled();
    await page.eval(`document.querySelector(${row}).click();window.scrollTo(0,0)`);
    await settled();
    await snap(kind+'-star',500,{expectId:wyrm.id,overview:false});
    for (const [ambit,word] of cases) {
      update(ambit);
      await page.waitFor(ready(word),{timeout:30000});
      await settled();
      await snap(kind+'-close-'+ambit,460,{expectId:wyrm.id,overview:false});
      if (!await page.eval(`!!document.querySelector('[data-key="filter-all"][aria-pressed=true]')`)) failures.push('filter did not release');
    }
    await page.clickSel('.world-home');
    await settled();
    await snap(kind+'-whole',1000);
  }
}

// Watch a full warband cross the pass both ways. Static endpoints
// cannot catch two flyers passing through one another mid-charge.
async function crossing(sizes) {
  for (const [kind,width,height] of [['desk',1440,900],['phone',390,844]]) {
    if (sizes.length && !sizes.includes(kind)) continue;
    await open(true,width,height);
    await snap(kind+'-ready');
    for (const away of [true,false]) {
      const name=kind+(away?'-charge':'-return');
      await motion(name,`!!document.querySelector('[data-tut=home]')===${away}`,()=>travel(away));
      await snap(name+'-end');
      if (!away && !await page.eval(`!!document.querySelector('.unleash[data-tut="ride"]:enabled') &&
        !document.querySelector('.strike-panel').innerText.includes('Another warband already hangs')`)) {
        failures.push(name+' the emptied sky should allow another ride');
      }
    }
  }
}

// In World the strike button remains while the rosters are tucked away.
// Keep it reachable, even if a warning wraps or Fight on takes a second row.
async function world(sizes) {
  const screens=[['side',844,390],['short',568,320],['tiny',320,568],['phone',390,844],['pad',768,1024],['laptop',1024,700],['desk',1440,900]];
  await open(true,844,390);
  await page.clickSel('.world-btn');
  for (const abroad of [false,true]) {
    if (abroad) {
      travel(true);
      await page.waitFor("!document.querySelector('.fight-on').hidden");
      await sleep(2600);
    }
    for (const [kind,width,height] of screens) {
      if (sizes.length && !sizes.includes(kind)) continue;
      const name=kind+(abroad ? '-raid' : '-world');
      await page.setViewport(width,height,{mobile:width<=520});
      await page.eval('await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
      await page.waitFor("document.querySelector('canvas.awake').__wyrmCtl.census().settled");
      await snap(name,490);
      const controls=await page.eval(`[...document.querySelectorAll('.world-btn,.unleash,.fight-on:not([hidden])')].filter(e=>{
        const r=e.getBoundingClientRect();
        return r.width>=42 && r.height>=34 && r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight &&
          e.scrollWidth<=e.clientWidth+1 && e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }).length`);
      if (controls!==(abroad?3:2)) failures.push(name+' clipped or unreachable controls');
    }
  }
}

// Bind only once the opponent's island is already on screen. The arriving
// roster includes a loss from long ago. It should not start a fall timer.
async function joinBattle() {
  await openGame(page,app.url,'#/skirmish/'+foe.pid,{storage:QUIET,viewport:{width:1366,height:862}});
  await awake(page);
  const theirs=foe.beasts.length+foe.hallows.length;
  await page.waitFor(`document.querySelector('canvas.awake')?.__wyrmCtl?.census().units.length===${theirs}`);
  await snap('join-guest',1450);
  await page.eval(`(() => {
    const stage=window.__wyrmStage;
    const probe=window.joinProbe={active:true,stale:0,frames:0,reset:false};
    function frame() {
      const id=document.querySelector('.sk-ours [aria-pressed=true]')?.dataset.key?.split(':').at(-1);
      const cast=stage.canvas.__wyrmCtl?.census();
      if (id) {
        probe.frames++;
        if (!cast?.units.includes(id) || cast.oursFocus!==id) probe.stale++;
      }
      if (window.__wyrmStage!==stage) probe.reset=true;
      if (probe.active) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })()`);
  await swear(page,me.pid);
  await page.waitFor('window.joinProbe.frames>2');
  const probe=await page.eval('(() => {window.joinProbe.active=false;return window.joinProbe;})()');
  console.log('Active roster on first frame',probe);
  if (probe.stale || probe.reset) failures.push('arrival reset the field or left a suggested attacker missing');
  await snap('join-bound',460);
  if (results['join-bound'].units.length!==theirs+ourSize) failures.push('incomplete joined roster');
}

// The ledger event changes the next playable pairing immediately. On screen,
// watch the same Archer and Wyrm through impact, even as the roster updates.
async function fall(reduced, desktop=false) {
  const prefix = (desktop ? 'desk-' : '') + (reduced ? 'quiet-' : 'fall-');
  const archer = me.beasts.find(s => s?.Struct.type==='10').Struct.id;
  const wyrm=foe.beasts[0], target=wyrm.Struct.id, attributes=wyrm.structAttributes;
  const before={...attributes};
  travel(true,foe);
  attributes.health='2';
  await openGame(page,app.url,'#/skirmish/'+foe.pid,{
    playerId:me.pid,sworn:true,storage:QUIET,viewport:desktop ? {width:1440,height:900} : {width:390,height:844,mobile:true},
    media:{'prefers-reduced-motion':reduced?'reduce':'no-preference'}
  });
  await awake(page);
  await page.waitFor(`document.querySelector('[data-key="theirs:${target}"]')`);
  await page.waitFor(`document.querySelector('canvas.awake')?.__wyrmCtl?.census().units.includes('${archer}') && getComputedStyle(document.querySelector('canvas.awake')).opacity==='1'`,{timeout:90000});
  await sleep(1400);
  await page.eval(`document.querySelector('[data-key="ours:${archer}"]').click();document.querySelector('[data-key="theirs:${target}"]').click();window.scrollTo(0,0)`);
  await snap(prefix+'before',1500,{expectId:target});
  attributes.health='0';
  attributes.status=String(Number(attributes.status)|32);
  ledger.emitTx([{type:'EventAttack',key:'eventAttackDetail',data:{
    attackerStructId:archer,attackerStructTypeId:'10',attackerPlayerId:me.pid,
    weaponSystem:'primaryWeapon',weaponControl:'guided',attackerHealthBefore:'3',attackerHealthAfter:'3',attackerHealthMax:'3',
    eventAttackShotDetail:[{targetStructId:target,targetPlayerId:foe.pid,targetStructTypeId:'1',
      damageDealt:'2',damage:'2',targetHealthBefore:'2',targetHealthAfter:'0',targetHealthMax:'6',targetDestroyed:true}]
  }}]);
  await page.waitFor("document.querySelector('.fray-row')");
  if (!reduced) {
    await snap(prefix+'flight',60,{expectId:target});
    const shot=results[prefix+'flight'].exchange;
    if (!shot.held || shot.ours!==archer || shot.theirs!==target || !shot.locked || shot.badge!=='in flight' || !/Ghoul Archer.*Elder Wyrm/.test(shot.pair) || !shot.title.endsWith('strikes')) failures.push('premature reveal or actionable strike during flight');
  }
  await page.waitFor("document.querySelector('.sk-pop.fell')");
  await snap(prefix+'impact',200);
  const hit=results[prefix+'impact'];
  if (!hit.exchange.title.includes('Elder Wyrm falls') || !hit.tags.some(tag=>tag[0]==='−2 · Falls!')) failures.push(prefix+'missing impact');
  if (!hit.exchange.held || hit.exchange.theirs!==target || !hit.exchange.locked) failures.push(prefix+'gave up target before recoil');
  await page.waitFor("!document.querySelector('.sk-pop.fell') && !document.querySelector('.unleash').disabled");
  await snap(prefix+'ready',400);
  const ready=results[prefix+'ready'];
  if (!ready.exchange.chant || ready.exchange.primary!=='Optional strike' || ready.exchange.home!==1) failures.push(prefix+'unclear next step after the ward broke');
  if (ready.exchange.held || ready.exchange.theirs===target || ready.units.some(u=>u.id===target)) failures.push(prefix+'stale selection after fall');
  if (!reduced && Math.abs(hit.exchange.height-results[prefix+'flight'].exchange.height)>3) failures.push('war bar moved during impact');
  Object.assign(attributes,before);
  travel(false,foe);
}

try {
  app=await startApp({lcdUrl:ledger.lcdUrl,wsUrl:ledger.wsUrl});
  browser=await launchChrome({gpu:true});
  page=await browser.newPage({width:1440,height:900});
  const args=process.argv.slice(3);
  const sizes=args.filter(arg=>!arg.startsWith('--'));
  for (const [kind,width,height] of [['desk',1440,900],['phone',390,844],['tiny',320,568],['side',844,390],['pad',768,1024],['laptop',1024,700]]) {
    if (args.some(a=>['--guide-only','--fall-only','--full-only','--join-only','--changes-only','--world-only','--travel-only','--shift-only'].includes(a))) break;
    if (sizes.length && !sizes.includes(kind)) continue;
    if (args.includes('--swim-only')) {
      if (sizes.length || ['desk','phone','tiny'].includes(kind)) {
        await open(false,width,height);
        await lake(kind);
      }
      continue;
    }
    if (args.includes('--turn-only')) {
      if (sizes.length || ['desk','phone'].includes(kind)) {
        await open(true,width,height);
        await turn(kind);
      }
      continue;
    }
    if (args.includes('--filters-only')) {
      if (sizes.length || ['desk','phone','tiny'].includes(kind)) {
        await open(false,width,height);
        await realms(kind);
      }
      continue;
    }
    const holdOnly=args.includes('--hold-only');
    if (!holdOnly) {
      await open(true,width,height);
      await snap(kind);
    }
    if (kind==='desk' || kind==='phone') {
      if (!holdOnly) await duel(kind);
      await open(false,width,height);
      await hold(kind,args.includes('--detail'));
    }
  }
  if (args.includes('--guide-only')) await guideTarget();
  if (args.includes('--changes-only')) await changes();
  if (args.includes('--world-only')) await world(sizes);
  if (args.includes('--travel-only')) await crossing(sizes);
  if (args.includes('--shift-only')) await shifts(sizes);
  if (args.includes('--detail') || args.includes('--join-only')) await joinBattle();
  if (args.includes('--detail') || args.includes('--full-only')) {
    if (!sizes.length || sizes.includes('phone')) await greeting();
    await fullRanks(sizes);
  }
  if (args.includes('--detail') || args.includes('--fall-only')) {
    for (const kind of ['phone','desk']) if (!sizes.length || sizes.includes(kind)) {
      await fall(false, kind==='desk');
      await fall(true, kind==='desk');
    }
  }
  if (!Object.keys(results).length) throw new Error('No matching viewport');
  if (failures.length) throw new Error(failures.join('\n'));
} finally {
  await browser?.close();
  await app?.stop();
  await ledger.stop();
}
process.exit(0);
