import { expect } from '../lib/report.mjs';
import { openGame, awake, sleep, ALLOW } from '../lib/game.mjs';

export default async function(t, ctx) {
  const p = await ctx.newPage();
  const before = ctx.ledger.broadcasts;
  const step = async i => {
    await p.clickSel('.bb-move',{index:i});
    await p.clickSel('.bb-fire');
    await p.waitFor("!document.querySelector('[data-phase=striking]')",{timeout:30000,what:'impact and counter'});
  };
  const result = async phase => expect.eq(await p.eval("document.querySelector('.bb').dataset.phase"),phase,'battle verdict');
  await t.test('an intercepted attack, loss and uninterrupted replay', 'S1',async c=>{
    await openGame(p,ctx.app.url,'#/brood/siren',{viewport:{width:1440,height:900}});
    await awake(p);
    await p.screenshot(c.evidencePath('challenge.png'));
    await step(0);
    await step(0);
    await result('lost');
    await p.clickSel('.bb-replay');
    await p.waitFor("!!document.querySelector('.bb-again')",{timeout:50000,what:'replay complete'});
    await result('lost');
    expect.eq(ctx.ledger.broadcasts,before,'no rites');
    expect.noErrors(p.errors(ALLOW),'console');
  });
  await t.test('brood smoke · portrait and short landscape keep every blow tappable', 'S0', async c=>{
    await openGame(p,ctx.app.url,'#/brood/siren',{viewport:{width:390,height:844,mobile:true}});
    await awake(p);
    for(const [w,h] of [[390,844],[844,320],[320,560],[768,1024],[1024,768]]) {
      await p.setViewport(w,h,{mobile:true}); await sleep(580);
      await p.screenshot(c.evidencePath('phone-'+w+'.png'));
      const misses=await p.eval(`[...document.querySelectorAll('.bb-move,.bb-fire,.bb-bar select')].filter(b=>{const r=b.getBoundingClientRect(); return r.left < -1 || r.right>innerWidth+1 || !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}).map(b=>b.innerText)`);
      expect.eq(misses.length,0,w+' × '+h+' hidden actions',misses);
    }
    expect.noErrors(p.errors(ALLOW),'console');
  });
  await t.test('win three crowns by touch, change course mid-replay and keep the best scores','S1',async c=>{
    await openGame(p,ctx.app.url,'#/brood/siren',{viewport:{width:390,height:844,mobile:true}});
    await awake(p);
    for (const [i,path] of [[2,1,0],[1,0,0],[0,1,0]].entries()) {
      if(i) await p.clickSel('.bb-next');
      await p.setViewport(...[[390,844],[844,390],[768,1024]][i],{mobile:true});
      if (!p.geometryOnly) await sleep(500);
      for (const choice of path) await step(choice);
      await result('won');
      expect.ok((await p.eval("document.querySelector('.bb-summary').textContent")).includes('★★★'),'three stars');
      if (!p.geometryOnly) await sleep(550);
      await p.screenshot(c.evidencePath('victory-'+i+'.png'));
      const covered=await p.eval(`[...document.querySelectorAll('.bb-acts .btn')].filter(b=>{const r=b.getBoundingClientRect();return !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}).map(b=>b.innerText)`);
      expect.eq(covered.length,0,'result actions visible',covered);
      await p.clickSel('.bb-replay'); if(!p.geometryOnly) await sleep(320); await p.clickSel('.bb-skip'); await result('won');
    }
    await p.clickSel('.bb-again'); await result('play');
    expect.eq(await p.eval("[...document.querySelectorAll('.bb option')].filter(o=>o.text.includes('★★★')).length"),3,'three records');
    expect.eq(ctx.ledger.broadcasts,before,'no rites');
    expect.noErrors(p.errors(ALLOW),'console');
  });
  await p.close();
}
