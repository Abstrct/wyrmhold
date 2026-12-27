/* A controlled raid against a local ledger. Keep the bell paused while a
 * blow is waiting, then move it deliberately to check both sides of a turn.
 *   node qa/encounter.mjs qa/reports/encounter
 */
import { mkdirSync } from 'node:fs';
import { launchChrome } from './lib/cdp.mjs';
import { Ledger, readTx } from './lib/ledger.mjs';
import { standardSky, raid, ST } from './lib/world.mjs';
import { startApp } from './lib/app.mjs';
import { openGame, awake, sleep, ALLOW } from './lib/game.mjs';

const dir=process.argv[2] || 'qa/reports/encounter';
mkdirSync(dir,{recursive:true});
const ledger=new Ledger(null);
await ledger.start({blockMs:2600});
const {me,foe,w,crowd}=standardSky(ledger.lcdUrl);
ledger.world=w;
w.anyAddressPlayer=me.pid;
raid(w,me.pid,foe.pid);
const striker=foe.beasts.find(s=>s.Struct.type==='5').Struct;
const mark=me.beasts.find(s=>s.Struct.type==='5').Struct;
const ward=foe.beasts[0];
const attack={type:'EventAttack',key:'eventAttackDetail',data:{
  attackerStructId:striker.id,attackerStructTypeId:striker.type,attackerPlayerId:foe.pid,
  weaponSystem:'primaryWeapon',weaponControl:'guided',attackerHealthBefore:'3',attackerHealthAfter:'3',attackerHealthMax:'3',
  eventAttackShotDetail:[{
    targetStructId:mark.id,targetPlayerId:me.pid,targetStructTypeId:mark.type,
    damageDealt:'0',damage:'0',targetHealthBefore:'3',targetHealthAfter:'3',targetHealthMax:'3',evaded:true,evadedCause:'signalJamming'
  }]
}};
const label="document.querySelector('.unleash').innerText";
const active="document.querySelector('.fight-on').getAttribute('aria-pressed')==='true'";
const lines="document.querySelectorAll('.fray-row').length";
const quiet="!document.querySelector('canvas.awake').__wyrmCtl.census().engaged && !document.querySelector('.unleash').disabled";
const failures=[];
let browser,app,page,strikes=0,guards=0;
ledger.onBroadcast=(_,raw)=>{
  for (const m of readTx(raw)?.msgs || []) {
    if (m.type.endsWith('MsgStructAttack')) strikes++;
    if (m.type.endsWith('MsgStructDefenseSet')) guards++;
  }
};
const space=down=>page.send('Input.dispatchKeyEvent',{type:down?'keyDown':'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32,text:down?' ':''});
function check(ok,note) {
  console.log(ok?'pass':'FAIL',note);
  if (!ok) failures.push(note);
}
async function shot(name) {
  await sleep(340);
  await page.screenshot(dir+'/'+name+'.png');
  const state=await page.eval(`({lines:${lines},action:${label}.replace(/\\s+/g,' '),auto:${active}})`);
  console.log(name,state);
  return state;
}
function bell() {
  ledger.paused=false;
  ledger.tick();
  ledger.paused=true;
}
async function noBreath() {
  w.players.get(me.pid).gridAttributes.lastAction=String(w.height);
  ledger.emitTx([{type:'EventPlayer',key:'player',data:{id:me.pid}}]);
  await page.waitFor(`/0 of [0-9]+ breath/.test(${label})`);
}
async function aim() {
  await page.eval(`document.querySelector('[data-key="ours:${mark.id}"]').click();
    document.querySelector('[data-key="theirs:${striker.id}"]').click(); window.scrollTo(0,0);`);
  await sleep(650);
}
async function escapes() {
  const wyrm=me.beasts[0], troll=me.beasts[8];
  const refresh=()=>ledger.emitTx([{type:'EventPlayer',key:'player',data:{id:me.pid}}]);
  const safeOrders=()=>page.eval(`[...document.querySelectorAll('.fc-danger button')].filter(b=>b.getClientRects().length).map(b=>b.dataset.order)`);
  const home=orders=>orders.includes('home');
  const guard=orders=>orders.filter(s=>s.startsWith('guard:')).length;
  const saved=[wyrm.structAttributes.health,wyrm.structDefenders,troll.structAttributes.protectedStructIndex];
  wyrm.structAttributes.health='2';
  refresh();
  await page.waitFor(`!!document.querySelector('.fc-danger') && ${label}.includes('Ride home')`);
  check(!home(await safeOrders()) && await page.eval("document.querySelector('[data-tut=home]')===document.querySelector('.unleash')"),'the primary way home is also the guide target');
  wyrm.structDefenders=[];
  troll.structAttributes.protectedStructIndex='0';
  refresh();
  await page.waitFor(`!!document.querySelector('.fc-danger') && ${label}.includes('Guard your Wyrm')`);
  await page.eval("document.querySelector('.strike-panel').scrollIntoView({block:'center',behavior:'instant'})");
  const protect=await shot('offer-guard'), offered=await safeOrders();
  check(!guard(offered) && home(offered) && protect.action.includes('with your'),'default guard is offered once, with Ride home retained');
  // Keep the same native button focused while its guard changes.
  const ally=me.beasts[1], old={...ally.structAttributes};
  await page.eval("document.querySelector('.unleash').focus()");
  await space(true);
  Object.assign(ally.structAttributes,{status:String(ST.offline),isOnline:false});
  refresh();
  await page.waitFor(label+'.includes("Guard") && !'+label+'.includes("Void Behemoth")');
  const retained=await page.eval("document.activeElement.matches('.unleash')");
  await space(false);
  await sleep(800);
  check(retained && !guards && await page.eval(label+'.includes("Guard")'),'releasing Space cannot order a replacement guard');
  Object.assign(ally.structAttributes,old);
  refresh();
  await page.waitFor(label+'.includes("Void Behemoth")');
  await aim();
  const attacking=await safeOrders();
  check(guard(attacking)===1 && home(attacking),'a chosen blow restores the guard option beside Ride home');
  [wyrm.structAttributes.health,wyrm.structDefenders,troll.structAttributes.protectedStructIndex]=saved;
  refresh();
  await page.waitFor(`document.querySelector('[data-key="ours:${wyrm.Struct.id}"] .hearts')?.getAttribute('aria-label')==='vigor 6 of 6'`);
}
async function misses() {
  // Both feeds can tell the same exchange. A fresh strike that also
  // misses, however, must be heard and seen again.
  const first='A'.repeat(64);
  ledger.emitTx([attack],{hash:first});
  await page.waitFor(lines+'===1');
  ledger.emitTx([attack],{hash:first});
  await page.waitFor(quiet);
  check(await page.eval(lines)===1,'one line for two copies of an event');
  bell();
  ledger.emitTx([attack],{hash:'B'.repeat(64)});
  await sleep(1250);
  await page.waitFor(quiet);
  const result=await shot('two-misses');
  check(result.lines===2,'two lines for two identical evades on different bells');
}
async function delayed() {
  await noBreath();
  // Reach for the control just as another result arrives. Neither a
  // double tap during the exchange nor a late release should sign a
  // fresh order. Keep the bell paused so an erroneous order can be seen.
  const button=await page.eval(`(() => {
    const b=document.querySelector('.unleash');
    const r=b.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
    if (!b.contains(document.elementFromPoint(x,y))) throw Error('unreachable strike');
    return {x,y};
  })()`);
  const touch=down=>page.send('Input.dispatchTouchEvent',{type:down?'touchStart':'touchEnd',touchPoints:down?[{...button,id:1}]:[]});
  const mouse=down=>page.send('Input.dispatchMouseEvent',{type:down?'mousePressed':'mouseReleased',...button,button:'left',clickCount:1});
  const pending="document.querySelector('.unleash').disabled";
  const clean=async note=>{
    await sleep(200);
    const queued=await page.eval(label+".includes('Gathering breath')");
    check(!queued && !strikes,note);
    if (queued) await page.clickSel('.unleash');
  };
  await touch(true);
  ledger.emitTx([attack],{hash:'C'.repeat(64)});
  await page.waitFor(pending,{timeout:3500,every:40});
  await touch(false);
  await touch(true); await touch(false);
  await page.waitFor(quiet);
  await clean('late result consumes neither tap as a new order');
  await mouse(true);
  ledger.emitTx([attack],{hash:'D'.repeat(64)});
  await page.waitFor(pending,{timeout:3500,every:40});
  await shot('incoming');
  await page.waitFor(quiet);
  await mouse(false);
  await clean('releasing across an exchange does not order a new attack');
}
async function breath() {
  await aim();
  await noBreath();
  const start=await shot('empty');
  const cost=Number(start.action.match(/0 of (\d+) breath/)?.[1]);
  check(cost>1,'empty breath and cost visible together');
  await page.eval("document.querySelector('.unleash').focus()");
  const enter=(type,autoRepeat=false)=>page.send('Input.dispatchKeyEvent',{
    type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,autoRepeat,text:type==='keyDown'?'\r':''
  });
  await enter('keyDown',true); // focus arrived while the previous key was still down
  await enter('keyUp');
  await sleep(240);
  const pending=label+".includes('Gathering breath')";
  const unexpected=await page.eval(pending);
  check(!unexpected,'holding Enter onto a newly focused action does not queue an attack');
  if (unexpected) await page.clickSel('.unleash');
  await enter('keyDown');
  await page.waitFor(label+".includes('Gathering breath')");
  await sleep(560);
  await enter('keyDown',true);
  await enter('keyUp');
  await sleep(240);
  check(await page.eval(pending),'one Enter queues one order and its repeat cannot cancel it');
  for (let n=1;n<cost;n++) bell();
  await page.waitFor(label+'.includes("'+(cost-1)+' of '+cost+'")');
  const almost=await shot('almost');
  check(!strikes && almost.action.includes('call it off'),'order waits and offers cancellation one bell before release');
  await page.eval("document.querySelector('.unleash').focus()");
  await space(true); await space(false);
  await page.waitFor('!'+label+".includes('Gathering breath')");
  bell();
  await page.waitFor(label+".includes('ready')");
  check(!strikes,'a strike cancelled with Space stays cancelled past the ready bell');
}
async function auto() {
  const start=async()=>{
    await noBreath();
    await page.waitFor("!document.querySelector('.fight-on').hidden && !document.querySelector('.fight-on').disabled");
    await page.clickSel('.fight-on');
    await page.waitFor(active);
  };
  const stop=async name=>{
    await page.waitFor('!('+active+')');
    for(let n=0;n<14;n++) bell();
    const state=await shot(name);
    check(!state.auto && !strikes && !state.action.includes('Gathering breath'),name+' stops Fight on through the next ready bell');
  };
  await start();
  const update=()=>{
    ledger.emitTx([{type:'EventStruct',key:'structure',data:{id:ward.Struct.id,owner:foe.pid,locationId:foe.fleetId}}]);
  };
  const prior={...ward.structAttributes};
  Object.assign(ward.structAttributes,{status:String(ST.fallen),health:'0',isDestroyed:true});
  update();
  await stop('ward-broken');
  Object.assign(ward.structAttributes,prior);
  update();
  await page.waitFor(`!!document.querySelector('[data-key="theirs:${ward.Struct.id}"]')`);
  await start();
  raid(w,foe.pid,crowd.pid);
  ledger.emitTx([{type:'EventFleet',key:'fleet',data:{id:foe.fleetId,owner:foe.pid,locationId:crowd.planetId}}]);
  await stop('defenders-departed');
  await page.waitFor(`!document.querySelector('[data-key="theirs:${ward.Struct.id}"]')`);
  check(await page.eval("document.querySelectorAll('[aria-label=\"Their hold\"] .item').length")===foe.hallows.length,'only the hallows remain at home');
}
try {
  app=await startApp({lcdUrl:ledger.lcdUrl,wsUrl:ledger.wsUrl});
  browser=await launchChrome({gpu:true});
  page=await browser.newPage({width:390,height:844});
  await openGame(page,app.url,'#/skirmish/'+foe.pid,{playerId:me.pid,sworn:true,viewport:{width:390,height:844,mobile:true}});
  await awake(page);
  await page.waitFor(`document.querySelector('canvas.awake')?.__wyrmCtl?.census().units.includes('${striker.id}') && ${quiet}`,{timeout:90000});
  ledger.paused=true;
  await escapes();
  await aim();
  await misses();
  await delayed();
  await breath();
  await auto();
  check(!page.errors(ALLOW).length,'no unexpected browser errors');
  if (failures.length) throw new Error(failures.join('\n'));
} catch(e) {
  if (page) await page.screenshot(dir+'/last.png').catch(()=>{});
  throw e;
} finally {
  await browser?.close();
  await app?.stop();
  await ledger.stop();
}
process.exit(0);
