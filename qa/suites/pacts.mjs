import { expect } from '../lib/report.mjs';
import { openGame,sleep,ALLOW } from '../lib/game.mjs';
import {winterMarket} from '../winter-market.mjs';

export default async function(t,ctx){
  const page=await ctx.newPage();
  const mock=winterMarket(ctx);
  const wait=s=>page.waitFor("!!document.querySelector("+JSON.stringify(s)+")",{what:s,timeout:18000});
  const review=async s=>{await wait(s);await page.clickSel(s);await wait('.veil [role=dialog]');};
  const seal=async()=>{await page.clickSel('.veil button:not([data-dismiss])');await page.waitFor("!document.querySelector('.hall-content[aria-busy]')",{what:'ledger settlement',timeout:30000});};
  try{
    await t.test('full price, first whole increment and rounded exit penalty across viewports','S0',async c=>{
      await openGame(page,ctx.app.url,'#/pacts',{sworn:true,playerId:ctx.sky.me.pid,viewport:{width:1440,height:900}});
      await wait('.wp-offer');
      const first=await page.eval("document.querySelector('.wp-price').innerText");
      expect.ok(first.includes('0.05 alpha'),'rate per 0.5 mana',first);
      const calc=await page.eval(`const P=await import('/src/game/pacts.ts'), p=${JSON.stringify(mock.offers[0])};return String(P.settlement(p,{startBlock:'50',endBlock:'52',capacity:'500'},51n).fee)`);
      expect.eq(calc,'7','fee rounded up from 6.25');
      const closing=await page.eval(`const P=await import('/src/game/pacts.ts'),p=${JSON.stringify(mock.offers[0])};p.closing=true;const {fee,refund}=P.settlement(p,{startBlock:'50',endBlock:'52',capacity:'500'},51n);return [String(fee),String(refund)]`);
      expect.eq(closing.join(','),'0,252','keeper ends early, compensation rounds down');
      for(const [width,height] of [[1440,900],[390,844],[844,320],[320,560],[768,1024]]){
        await page.setViewport(width,height,{mobile:width<1400});await sleep(260);
        await page.screenshot(c.evidencePath('rates-'+width+'.png'));
        expect.lte(await page.eval("const h=document.querySelector('.coven-hall');return h.scrollWidth-h.clientWidth"),1,'width '+width);
      }
      await page.clickSel('.wp-offer .ghost:not([hidden])');
      expect.eq(await page.eval("document.querySelector('.wp-terms input').value"),'6','round capacity minimum to 3 mana step');
    });
    await t.test('a capped shrine stops a useless purchase before a review or signature','S0',async c=>{
      const {w,me,guilds:{hearth}}=ctx.sky;
      const shrine=w.substations.get(hearth.subId).gridAttributes;
      const before=ctx.ledger.broadcasts;
      shrine.connectionCapacityMaximum='45000';
      try {
        await openGame(page,ctx.app.url,'#/pacts',{sworn:true,playerId:me.pid,viewport:{width:844,height:390,mobile:true}});
        await page.waitFor("(await import('/src/wallet/queue.ts')).txq.signerHere && document.querySelector('.wp-review')!=null");
        await page.clickSel('.wp-review');
        await page.waitFor("document.querySelector('.st-status').textContent.includes('No increase')",{timeout:6000,what:'share capped'});
        expect.ok(!await page.eval("!!document.querySelector('.veil [role=dialog]')"),'no confirmation');
        expect.eq(ctx.ledger.broadcasts,before,'no spend');
        expect.noErrors(page.errors(ALLOW),'console');
      }finally{shrine.connectionCapacityMaximum='0';}
    });
    await t.test('a changed offer cannot settle, then open, bind, extend and end with four reviews','S0',async c=>{
      await openGame(page,ctx.app.url,'#/pacts',{sworn:true,playerId:ctx.sky.me.pid,viewport:{width:390,height:844,mobile:true}});
      await page.waitFor("(await import('/src/wallet/queue.ts')).txq.signerHere && document.querySelector('.wp-review')!=null");
      await review('.wp-review');
      expect.ok(await page.eval("document.querySelector('.veil').innerText.includes('Warden "+ctx.sky.me.pid+"')"),'signed warden visible');
      await page.screenshot(c.evidencePath('review.png'));
      mock.offers[0].rate.amount='999';
      await seal();
      expect.eq(ctx.ledger.broadcasts,0,'stale pledge');
      mock.offers[0].rate.amount='250';
      await review('.wp-review');await seal();
      expect.eq(mock.sent[0],'MsgAgreementOpen','open');
      await review('.wp-bind:not([hidden])');await seal();
      expect.eq(mock.sent[1],'MsgSubstationAllocationConnect','bind');
      await wait('.wp-check:not([hidden])');
      const check=async()=>{
        await page.clickSel('.wp-check');
        await wait('.wp-check:enabled');
        return page.eval("document.querySelector('.wp-forecast').innerText");
      };
      const forecast=await check();
      expect.ok(forecast.includes('45.45 → 45') && forecast.includes('Wynyn') && forecast.includes('0.25 mana short'),'expiry names the affected hold',forecast);
      await page.screenshot(c.evidencePath('expiry.png'));
      const draw=ctx.sky.w.players.get(ctx.sky.fill[0].pid).gridAttributes;
      delete draw.structsLoad;
      expect.ok((await check()).includes('Checked 1 of 2 holds'),'partial forecast clearly marked');
      draw.structsLoad='45250';
      await page.setViewport(844,390,{mobile:true});
      await page.clickSel('.wp-active summary');
      await review('.wp-extend');await seal();
      expect.eq(mock.sent[2],'MsgAgreementDurationIncrease','extend');
      await page.clickSel('.wp-active summary');
      await review('.wp-end');
      expect.ok(await page.eval("document.querySelector('.veil').innerText.includes('0.25 mana short')"),'exit repeats the forecast');
      draw.structsLoad='45100';
      await seal();
      expect.eq(ctx.ledger.broadcasts,3,'changed shortfall blocks the old approval');
      await review('.wp-end');
      expect.ok(await page.eval("document.querySelector('.veil').innerText.includes('0.1 mana short')"),'fresh exit forecast');
      await page.screenshot(c.evidencePath('early-end.png'));await seal();
      expect.eq(mock.sent[3],'MsgAgreementClose','close');
      expect.eq(ctx.ledger.broadcasts,4,'one signature per accepted step');
      expect.noErrors(page.errors(ALLOW),'console');
    });
  }finally{mock.stop();await page.close();}
}
