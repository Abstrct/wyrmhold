/* The Warden's Path is a guide, not a queue. Follow it with real key and tap
 * events and check the game never issues an order for pointing at a control. */
import { expect } from '../lib/report.mjs';
import { openGame, awake, swear, ALLOW, sleep } from '../lib/game.mjs';

export default async function (t, ctx) {
  const page = await ctx.newPage();
  const { me } = ctx.sky;
  const storage = { 'wyrmhold.music': 'off', 'wyrmhold.tour.hold': 'seen' };
  const flags = { wyrm:true, delve:true, grimoire:true, tithe:true };
  const guided = (extra = {}) => ({
    ...storage, ['wyrmhold.path.' + me.pid]: JSON.stringify({ ...flags, ...extra }),
  });
  const focus = (selector) => page.waitFor('document.activeElement?.matches(' + JSON.stringify(selector) + ')',
    { what:'focus on ' + selector, timeout:10000 });
  const tabTo = async (selector, backwards = false) => {
    const seen = [];
    for (let n=0; n<30; n++) {
      if (await page.eval('document.activeElement.matches(' + JSON.stringify(selector) + ')')) return;
      await page.key('Tab', { modifiers:backwards ? 8 : 0 });
      seen.push(await page.eval("document.activeElement.className || document.activeElement.tagName"));
    }
    expect.ok(false, 'Tab to ' + selector, seen);
  };

  await t.test('keyboard from the Gate to the Grimoire, into the guide and back to the oath', 'S1', async c => {
    const before = ctx.ledger.broadcasts;
    await openGame(page, ctx.app.url, '#/', { storage, viewport:{width:1440,height:900} });
    await tabTo('.nav a[href*="grimoire"]');
    await page.key('Enter');
    await page.waitFor("!!document.querySelector('.codex-hero')");
    await tabTo('.codex-hero button');
    await page.key('Enter');
    await focus('.path h2');
    await page.key('Tab'); await focus('.path .icon-btn');
    await page.key('Tab'); await focus('.path .path-show');
    await page.key('Escape'); await focus('.path-pill');
    await page.key('Enter'); await focus('.path h2');
    await tabTo('.path-show');
    await sleep(1100);
    await page.screenshot(c.evidencePath('keyboard-guide.png'));
    await page.key('Enter'); await focus('[data-tut="begin"]');
    await page.key('Enter');
    await page.waitFor('!!document.querySelector(".veil #oath-title")');
    await page.key('Escape');
    await page.waitFor('!document.querySelector(".veil")');
    expect.eq(ctx.ledger.broadcasts,before,'the tour sent no order');
    expect.noErrors(page.errors(ALLOW));
  });

  await t.test('a cold sound device waits until the first tap has landed and the screen has painted', 'S1', async () => {
    await openGame(page,ctx.app.url,'#/grimoire',{storage:{'wyrmhold.music':'on'},viewport:{width:390,height:844,mobile:true}});
    await page.waitFor("!document.getElementById('boot')");
    // A missing output must not swallow the first tap. In particular,
    // opening a real device on pointerdown could turn it into a long press.
    await page.eval(`
      const trace = window.firstSound=[];
      document.addEventListener('click', () => {
        trace.push('click');
        requestAnimationFrame(() => trace.push('frame'));
      }, {capture:true,once:true});
      window.AudioContext=class { constructor() { trace.push('device'); throw new Error('no output'); } };
      return true;`);
    await page.clickSel('.help-btn');
    await page.waitFor("!!document.querySelector('.help') && window.firstSound.includes('device')",{what:'the first Help tap to land'});
    expect.same(await page.eval('window.firstSound'),['click','frame','device'],'a tap and a frame before opening the device');
    await page.key('Escape');
    expect.noErrors(page.errors(ALLOW));
  });

  await t.test('typing in the Atlas cancels a delayed direction and keeps the caret through new bells', 'S1', async c => {
    await openGame(page, ctx.app.url, '#/hold', { storage:guided(), sworn:true, playerId:me.pid,
      viewport:{width:390,height:844,mobile:true} });
    await awake(page);
    await page.waitFor("document.querySelector('.path-pill')?.innerText.includes('Read the sky')");
    const faults = ctx.ledger.faults, latency = faults.latencyMs;
    try {
      faults.latencyMs = 800;
      await page.clickSel('.path-show');
      await page.waitFor("document.body.dataset.route === 'atlas' && !!document.querySelector('#warden-search')");
      await page.clickSel('#warden-search');
      await page.type('ward');
      await page.key('ArrowLeft');
      const start = await page.eval("(await import('/src/chain/live.ts')).live.height");
      faults.latencyMs = latency;
      await page.waitFor("!!document.querySelector('[data-tut=rich]:enabled')", {what:'stores are known'});
      await page.waitFor("(await import('/src/chain/live.ts')).live.height >= " + (start + 2), {what:'two more bells'});
      const input = await page.eval(`
        const s=document.querySelector('#warden-search');
        return [document.activeElement===s,s.value,s.selectionStart,s.selectionEnd];`);
      expect.same(input,[true,'ward',3,3],'guide and readings leave the search intact');
      await page.screenshot(c.evidencePath('typing.png'));
      expect.noErrors(page.errors(ALLOW));
    } finally { faults.latencyMs = latency; }
  });

  await t.test('Help and the first look keep Tab inside, then hand control back to the guide or its caller', 'S1', async c => {
    await openGame(page,ctx.app.url,'#/hold',{storage,sworn:true,playerId:me.pid,viewport:{width:320,height:568,mobile:true}});
    await awake(page);
    await page.clickSel('.help-btn');
    await focus('.help .icon-btn');
    // A tap on plain text used to leave Shift+Tab free to reach a
    // button in the Hold through the modal.
    await sleep(400);
    await page.clickSel('#help-title');
    await page.key('Tab',{modifiers:8}); await focus('.help-loop li:last-child .btn');
    await page.key('Tab'); await focus('.help .icon-btn');
    await page.key('Escape'); await focus('.help-btn');
    await page.key('Enter'); await focus('.help .icon-btn');
    await page.key('Tab'); await focus('.help-body');
    await tabTo('.help-tour');
    await page.key('Enter'); await focus('.tour .gold');
    await sleep(450);
    const first = await page.eval(`
      const r=document.querySelector('.roster-panel').getBoundingClientRect();
      const card=document.querySelector('.tour-card').getBoundingClientRect();
      return [r.top >= card.bottom, r.top+180 < innerHeight];`);
    expect.same(first,[true,true],'the roster title and filters remain visible below the tour');
    const y = await page.eval('scrollY');
    await page.wheel(142,460,-180);
    await sleep(350);
    expect.eq(await page.eval('scrollY'),y,'the dimmed page stays under the spotlight');
    await page.clickSel('.tour-text');
    await page.key('Tab',{modifiers:8}); await focus('.tour .gold');
    await page.screenshot(c.evidencePath('roster-tour.png'));
    await page.key('Tab'); await focus('.tour .ghost');
    await page.key('Tab'); await focus('.tour .gold');
    await page.key('ArrowRight');
    await page.waitFor("document.querySelector('.tour-n')?.innerText.includes('2')");
    await sleep(450);
    const fits = await page.eval(`
      const card=document.querySelector('.tour-card'),r=card.getBoundingClientRect();
      return r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight && r.top>=0 && card.scrollWidth<=card.clientWidth+1;`);
    expect.ok(fits,'tour card remains on the screen');
    await page.screenshot(c.evidencePath('first-look.png'));
    await page.setViewport(568,320,{mobile:true});
    await sleep(660);
    const meters = await page.eval(`
      const r=document.querySelector('.topbar .meters').getBoundingClientRect();
      const card=document.querySelector('.tour-card').getBoundingClientRect();
      return [card.top>=r.bottom, card.bottom<=innerHeight];`);
    expect.same(meters,[true,true],'the sideways tour leaves all five meters in view');
    await page.screenshot(c.evidencePath('meters-landscape.png'));
    await page.key('Escape'); await focus('.help-btn');
    await page.key('Enter'); await focus('.help .icon-btn');
    await tabTo('.help-guide');
    await page.key('Enter'); await focus('.path h2');
    await page.key('Escape'); await focus('.path-pill');
    expect.noErrors(page.errors(ALLOW));
  });

  await t.test('a guest can tour the Hold before the oath and still gets a full first look after it', 'S1', async c => {
    const before=ctx.ledger.broadcasts;
    await openGame(page,ctx.app.url,'#/grimoire',{storage:{'wyrmhold.music':'off'},viewport:{width:390,height:844,mobile:true}});
    await page.waitFor("!document.getElementById('boot') && document.fonts.status==='loaded'", {what:'the guest page to settle'});
    await page.clickSel('.codex-hero button',{text:'Tour the Hold'});
    await page.waitFor("document.body.dataset.route==='hold' && !!document.querySelector('.tour')");
    await awake(page);
    const advance = async i => {
      await page.waitFor("document.querySelector('.tour-n')?.textContent.includes('"+i+" of 4')");
      await sleep(520);
      const target = ['.roster-panel','nav.rites','.help-btn','.path'][i-1];
      const lit=await page.eval(`
        const r=document.querySelector(${JSON.stringify(target)}).getBoundingClientRect();
        const card=document.querySelector('.tour-card').getBoundingClientRect();
        const light=document.querySelector('.tour-hole').getBoundingClientRect();
        return r.height>0 && r.top>=light.top && light.top>=r.top-12 &&
          (card.bottom<=r.top || card.top>=r.bottom || card.right<=r.left || card.left>=r.right);`);
      expect.ok(lit,'the right control lit and left uncovered at '+target);
      if(i===1) await page.screenshot(c.evidencePath('guest-tour.png'));
      await page.clickSel('.tour .gold');
    };
    for(let i=1;i<=4;i++) await advance(i);
    expect.ok(!await page.eval("!!document.querySelector('.tour') || !!localStorage.getItem('wyrmhold.tour.hold')"),'guest tour leaves the full tour available');
    expect.eq(ctx.ledger.broadcasts,before,'a tour never takes the oath');
    // Bind only to the existing mock warden. Their first automatic tour
    // should now include the extra stop on the new row of meters.
    await swear(page,me.pid);
    await page.waitFor("document.querySelector('.tour-n')?.textContent.includes('1 of 5')",{what:'the full first look'});
    await page.key('ArrowRight');
    await page.waitFor("document.querySelector('.tour-card h3')?.textContent === 'Your meters'");
    await page.key('Escape');
    expect.eq(await page.eval("localStorage.getItem('wyrmhold.tour.hold')"),'seen','the full visit is remembered');
    expect.noErrors(page.errors(ALLOW));
  });

  await t.test('the final step has one farewell, stays readable sideways and survives a return', 'S1', async c => {
    const before = ctx.ledger.broadcasts;
    await openGame(page, ctx.app.url, '#/hold', { storage:guided({atlas:true,ride:true}), sworn:true,playerId:me.pid,
      viewport:{width:844,height:390,mobile:true} });
    await awake(page);
    await page.waitFor("document.querySelector('.path .mono')?.textContent === '12/13'");
    // The flows suite performs the real mock strike. Here isolate the farewell
    // and dismissal from any battle announcements.
    await page.eval("const g=await import('/src/ui/guide.ts'); g.markPath('strike');return true;");
    await page.waitFor("document.querySelector('.path-finished .mono')?.textContent === '13/13'");
    await page.clickSel('.path-pill');
    await focus('.path h2');
    await sleep(1800);
    const final = await page.eval(`
      const p=document.querySelector('.path');
      const r=p.getBoundingClientRect();
      return [p.querySelector('h2')?.textContent,p.querySelectorAll('.path-steps i.on').length,
        !!document.querySelector('.proclaim'), r.top>=0 && r.bottom<=innerHeight,
        p.scrollWidth<=p.clientWidth + 1];`);
    expect.same(final,['The path is walked',13,false,true,true],'one readable farewell');
    await page.screenshot(c.evidencePath('thirteen.png'));
    await page.key('Escape'); await focus('.path-pill');
    await page.reload();
    await page.waitFor('!document.querySelector("#boot")');
    await awake(page);
    await page.waitFor("document.querySelector('.path-finished .mono')?.textContent === '13/13'", {what:'return to step thirteen'});
    await page.clickSel('.path-pill');
    await focus('.path h2');
    await tabTo('.path-book');
    await page.key('Enter');
    await page.waitFor("document.body.dataset.route === 'grimoire'");
    expect.eq(ctx.ledger.broadcasts,before,'rereading the ending sent no order');
    expect.noErrors(page.errors(ALLOW));
  });

  await t.test('a finger turns the chosen Wyrm and keeps it in open sky through a phone rotation', 'S1', async c => {
    const before=ctx.ledger.broadcasts;
    await openGame(page,ctx.app.url,'#/hold',{storage,sworn:true,playerId:me.pid,
      viewport:{width:390,height:844,mobile:true}});
    await awake(page);
    const selected = JSON.stringify(me.beasts[0].Struct.id);
    const view = "document.querySelector('.stage canvas').__wyrmCtl";
    const settled = () => page.waitFor(`${view}.census().settled`,{what:'the isle to settle',timeout:90000});
    await settled();
    const center = selector => page.eval(`const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return {x:r.left+r.width/2,y:r.top+r.height/2};`);
    const swipe = async (point, dx=0, dy=0) => {
      const send = (type,i) => page.send('Input.dispatchTouchEvent',{type,touchPoints:
        type==='touchEnd' ? [] : [{id:1,x:point.x+dx*i/10,y:point.y+dy*i/10}]});
      await send('touchStart',0);
      if (dx || dy) for (let i=1;i<=10;i++) { await sleep(20); await send('touchMove',i); }
      await send('touchEnd',10);
    };
    const pose = () => page.eval(`
      const canvas=document.querySelector('.stage canvas'), camera=window.__wyrmStage.camera;
      const k=canvas.__wyrmCtl, state=k.census(), w=state.selected && k.where(state.selected);
      if (!w) return {visible:false};
      const p=camera.position.clone().set(...w).project(camera), r=canvas.getBoundingClientRect();
      const x=r.left+(p.x+1)*r.width/2, y=r.top+(1-p.y)*r.height/2;
      return {id:state.selected,visible:p.z<1 && document.elementFromPoint(x,y)===canvas,x,y,
        angle:Math.atan2(camera.position.x-w[0],camera.position.z-w[2])};`);
    await swipe(await center('.isle-window'),0,-105);
    await sleep(550);
    // Firefox BiDi cannot pan a document with synthetic touch, but the
    // gesture still has to leave the camera alone.
    if (ctx.browser.kind !== 'firefox') expect.gte(await page.eval('window.scrollY'),30,'the sky swipe pans the page');
    expect.ok(!await page.eval(`${view}.census().strayed`),'vertical swipes leave the isle alone');
    await page.eval("window.scrollTo({top:0,behavior:'smooth'});return true");
    await page.waitFor('window.scrollY===0');
    await swipe(await center('.path-pill'));
    await focus('.path h2');
    // A quick second tap after the panel folds used to choose a beast
    // or hallow underneath the vanished Show me button.
    const at=await center('.path-show');
    await swipe(at);
    await sleep(90);
    await swipe({x:at.x+3,y:at.y+2});
    await focus('[data-tut=wyrm]');
    expect.eq(await page.eval(`${view}.census().selected`),null,'repeated tap left the choice to the player');
    expect.eq(await page.eval("document.querySelectorAll('[data-guide-target]').length"),1,'one highlighted target');
    await page.waitFor(`(() => {
      const a=document.activeElement,r=a.getBoundingClientRect();
      return r.top>=0 && r.bottom<=innerHeight && a.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    })()`,{what:'a tappable Wyrm'});
    await sleep(480);
    await page.screenshot(c.evidencePath('guided-row.png'));
    await swipe(await center('.roster-panel [data-tut=wyrm]'));
    await page.waitFor(`${view}.census().selected===${selected}`, {what:'the Wyrm selected'});
    await settled();
    await sleep(500);
    const start=await pose();
    expect.ok(start.visible,'the chosen Wyrm is visible',start);
    await swipe(await center('.isle-window'),125,2);
    await sleep(600);
    await settled();
    const turned=await pose();
    expect.ok(Math.abs(Math.sin(turned.angle-start.angle))>.16,'a sideways swipe circles the Wyrm',{start,turned});
    for (const [width,height] of [[844,390],[390,844],[568,320],[320,568]]) {
      await page.setViewport(width,height,{mobile:true});
      await sleep(900);
      await settled();
      const p=await pose();
      expect.eq(p.id,start.id,'same Wyrm after rotation',p);
      expect.ok(p.visible,'Wyrm clear of panels at '+width+'×'+height,p);
      await page.screenshot(c.evidencePath('turn-'+width+'.png'));
    }
    expect.eq(ctx.ledger.broadcasts,before,'the gestures sent no orders');
    expect.noErrors(page.errors(ALLOW));
  });
  if (ctx.browser.kind === 'chrome') await t.test('holding Enter on Show me never presses Unleash', 'S0', async c => {
    const { w, guilds } = ctx.sky;
    const { addWarden, removeWarden, raid, ST } = ctx.worldLib;
    const ours=addWarden(w,{name:'Windswept',guildId:guilds.hearth.id,beasts:[[1],[2]],hallows:[[14,ST.offline],[15,ST.offline]]});
    const foe=addWarden(w,{name:'Daylight',guildId:guilds.watch.id,beasts:[[1]],ore:1});
    ours.beasts[1].structAttributes.protectedStructIndex = ours.beasts[0].Struct.index;
    ours.beasts[0].structDefenders = [ours.beasts[1].Struct.id];
    const previous=w.anyAddressPlayer;
    const key = (type,autoRepeat=false) => page.send('Input.dispatchKeyEvent',
      {type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,autoRepeat,...(type==='keyDown'?{text:'\r',unmodifiedText:'\r'}:{})});
    try {
      w.anyAddressPlayer=ours.pid;
      raid(w,ours.pid,foe.pid);
      const start=ctx.ledger.broadcasts;
      await openGame(page,ctx.app.url,'#/skirmish/'+foe.pid,{
        sworn:true,playerId:ours.pid,viewport:{width:1280,height:800},storage:{
          ...storage,'wyrmhold.path.hidden':'1',
          ['wyrmhold.path.'+ours.pid]:JSON.stringify({...flags,atlas:true,ride:true}),
        }});
      await awake(page);
      await page.waitFor("document.querySelector('.path-pill')?.innerText.includes('Strike') && !!document.querySelector('.unleash:enabled')");
      await page.clickSel('.path-pill');
      await focus('.path h2');
      await tabTo('.path-show');
      await key('keyDown');
      await focus('.unleash');
      await key('keyDown',true);
      await key('keyDown',true);
      await key('keyUp');
      await sleep(1000);
      expect.eq(ctx.ledger.broadcasts,start,'the whole held key was only a request for guidance');
      await page.screenshot(c.evidencePath('held-key.png'));
      await page.key('Enter');
      await page.waitFor("(await import('/src/ui/guide.ts')).pathHas('strike')",{what:'a fresh key to send the first attack'});
      expect.eq(ctx.ledger.broadcasts,start+1,'a new press still sends exactly one attack');
      expect.noErrors(page.errors(ALLOW));
    } finally {
      w.anyAddressPlayer=previous;
      removeWarden(w,ours.pid); removeWarden(w,foe.pid);
    }
  });
  await page.close();
}
