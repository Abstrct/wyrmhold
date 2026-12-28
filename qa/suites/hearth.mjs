import { expect } from '../lib/report.mjs';
import { openGame, swear, ALLOW, sleep } from '../lib/game.mjs';
import { games } from '../../src/hearth/catalogue.ts';

export default async function(t,ctx) {
  const p=await ctx.newPage(), {me}=ctx.sky;
  const riteCount=ctx.ledger.broadcasts;
  const wait=selector=>p.waitFor('!!document.querySelector('+JSON.stringify(selector)+')',{what:selector,timeout:30000});
  const phase=name=>wait('.hg-table[data-phase='+name+']');
  const nav=async path=>p.eval("const {go}=await import('/src/core/nav.ts');go("+JSON.stringify(path)+",{again:true})");
  const check=async()=>{
    expect.eq(ctx.ledger.broadcasts,riteCount,'no rites signed or broadcast');
    expect.noErrors(p.errors(ALLOW),'console');
  };
  try {
    await t.test('a deep link stays sealed until its host is present', 'S0',async()=>{
      const spire=me.hallows.find(s=>s.Struct.type==='19');
      const delver=me.hallows.find(s=>s.Struct.type==='14');
      Object.assign(delver.structAttributes,{status:'3',isOnline:false});
      await openGame(p,ctx.app.url,'#/hearth/storm',{viewport:{width:390,height:844,mobile:true}});
      await wait('.hg-cover');
      expect.eq(await p.eval('location.search'),'?game=storm','portable daily address');
      await p.eval('await document.fonts.ready');
      for(const [w,h] of [[568,320],[375,547],[320,480]]) {
        await p.setViewport(w,h,{mobile:true});
        await p.waitFor(`innerWidth===${w} && innerHeight===${h}`,{what:'compact phone'});
        expect.ok(await p.eval(`const panel=document.querySelector('.hg');
          const links=[...panel.querySelectorAll('.hg-cover a,.hg-cover button')];
          return panel.scrollHeight<=panel.clientHeight && links.length===4 && links.every(e=>{
            const r=e.getBoundingClientRect();
            return r.top>=0 && r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth &&
              e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
          })`),'all four sealed game controls fit without scrolling at '+w+' × '+h);
      }
      await p.setViewport(390,844,{mobile:true});
      await swear(p,me.pid);
      await wait('.hg-cover a.gold');
      expect.ok(!await p.eval("!!document.querySelector('.hg-board')"),'an unfinished Spire cannot play');
      Object.assign(spire.structAttributes,{status:'7',isBuilt:true,isOnline:true,blockStartBuild:'0'});
      await p.eval("const {empire}=await import('/src/game/empire.ts');await empire.refresh(empire.commander.playerId)");
      await phase('ready');
      await p.clickSel('.hg-rail nav a');
      await wait('.hg-grid');
      expect.eq(await p.eval("document.querySelectorAll('.hg-tale:not(.shut)').length"),9,'sleeping Delver and completed Spire both open');
      await check();
    });
    await t.test('touch the roots, rotate, resume and unwind','S1',async c=>{
      await p.clickSel('.hg-tale');
      await phase('ready');
      await p.clickSel('.hg-menu>.gold');
      await phase('playing');
      await p.clickSel('.hg-board canvas');
      await wait('.hg-key[data-key=unwind][aria-disabled=false]');
      await p.setViewport(852,343,{mobile:true});
      await phase('paused');
      await p.clickSel('.hg-menu>.gold');
      await phase('playing');
      await p.clickSel('.hg-key[data-key=unwind]');
      await wait('.hg-key[data-key=unwind][aria-disabled=true]');
      await p.screenshot(c.evidencePath('unwound.png'));
      await p.clickSel('.hg-pause');
      await phase('paused');
      // Some phones retarget a release and its click to the fresh menu
      // when the game replaces a held key. A keyboard activation still works.
      const phases=await p.eval(`const resume=document.querySelector('.hg-menu>.gold');
        const table=document.querySelector('.hg-table');
        resume.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));
        const afterRelease=table.dataset.phase;
        resume.click();
        return [afterRelease,table.dataset.phase].join('/');`);
      expect.eq(phases,'paused/playing','only a fresh activation resumes the game');
      await p.clickSel('.hg-pause');
      await phase('paused');
      await check();
    });
    await t.test('every board and key stays reachable in both orientations','S1',async()=>{
      for(const [w,h] of [[1440,900],[900,1440],[320,568],[852,343]]) {
        const phone=Math.max(w,h)<900;
        await p.setViewport(w,h,{mobile:phone});
        await p.eval("for(const side of ['left','right','bottom'])document.documentElement.style.setProperty('--safe-'+side,innerWidth===852?(side==='bottom'?'21px':'59px'):'0px')");
        await sleep(250);
        for(const game of games) {
          await nav('/hearth/'+game.slug);
          await wait('[data-phase=ready] canvas');
          await p.clickSel('.hg-menu>.gold');
          await phase('playing');
          const misses=await p.eval(`[...document.querySelectorAll('.hg-board canvas,.hg-key,.hg-pause,.hg-rail nav button,.hg-rail nav a:first-child')].filter(e=>{
            const r=e.getBoundingClientRect();
            return r.height<33 || r.width<33 || r.left<0 || r.top<0 || r.right>innerWidth+1 || r.bottom>innerHeight+1 ||
              !e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
          }).map(e=>e.textContent||e.tagName)`);
          expect.eq(misses.length,0,game.title+' at '+w+' × '+h,misses);
        }
      }
      await check();
    });
    await t.test('a partial read pauses the round, a confirmed loss closes it','S0',async()=>{
      await nav('/hearth/amber');
      await phase('ready');
      await p.clickSel('.hg-menu>.gold');
      await phase('playing');
      const read=async change=>{
        Object.assign(me.hallows.find(s=>s.Struct.type==='14').structAttributes,change);
        await p.eval("const {empire}=await import('/src/game/empire.ts');await empire.refresh(empire.commander.playerId)");
      };
      await read({status:'unavailable'});
      await wait('.hg-await');
      await read({status:'3'});
      await p.waitFor("!document.querySelector('.hg-await')",{what:'fresh read'});
      await phase('paused');
      await read({isDestroyed:true,status:'35'});
      await wait('.hg-cover');
      expect.ok(!await p.eval("!!document.querySelector('.hg-board')"),'revoked');
      await check();
    });
  } finally { await p.close(); }
}
