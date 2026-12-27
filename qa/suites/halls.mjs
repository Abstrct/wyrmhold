/* Walk the same roads a guest sees. No ledger mutations, clipboard writes or login. */
import { expect } from '../lib/report.mjs';
import { openGame, awake, ALLOW, sleep } from '../lib/game.mjs';

export default async function(t,ctx) {
  const p=await ctx.newPage();
  const visible=s=>'!!document.querySelector('+JSON.stringify(s)+')?.getClientRects().length';
  const enter=name=>p.waitFor('document.body.dataset.route==='+JSON.stringify(name),{what:'enter '+name,timeout:8000});
  try {
    for (const [width,height,mobile] of [[1440,900,false],[900,1440,false],[390,844,true],[844,320,true]]) {
      await t.test('Gate to challenge, challenge link and the whole coven at '+width+' × '+height,'S0',async c=>{
        const before=ctx.ledger.broadcasts;
        await openGame(p,ctx.app.url,'#/',{viewport:{width,height,mobile}});
        await p.waitFor(visible('.gate-brood'));
        await p.clickSel('.gate-brood');
        await enter('brood'); await awake(p);
        await p.eval("Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>window.copied=text}})");
        await p.clickSel('.bb-share');
        await p.waitFor('!!window.copied',{what:'share link',timeout:4000});
        expect.eq(await p.eval('window.copied'),ctx.app.url+'brood/?challenge=siren','fresh link');
        await p.waitFor("document.querySelector('.bb-copied')?.textContent.includes('first blow')",{what:'copy confirmation',timeout:4000});
        await p.clickSel('.bb-bar a:first-child'); await enter('gate');
        if(await p.eval(visible('.gate .nav-menu')))await p.clickSel('.gate .nav-menu');
        const nav='.gate .nav a[href$="/coven/"]';
        await p.waitFor(visible(nav),{what:'road to the Watch',timeout:4000});
        await sleep(150);
        await p.clickSel(nav);
        await enter('coven');
        for(const name of ['coven','rookery','muster','eyrie','oaths','pacts','coven']){
          if(await p.eval('document.body.dataset.route!=='+JSON.stringify(name))){
            if (await p.eval(visible('.hall-switch'))){
              const hit=await p.eval("const s=document.querySelector('.hall-switch'),r=s.getBoundingClientRect();return r.height>=44 && s.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))");
              expect.ok(hit,'native hall switch reachable at '+name);
              await p.eval("const s=document.querySelector('.hall-switch');s.value='/"+name+"';s.dispatchEvent(new Event('change'))");
            } else {
              const selector='.hall-roads a[href$="/'+name+'/"]';
              const hit=await p.eval("const a=document.querySelector("+JSON.stringify(selector)+"),r=a.getBoundingClientRect(),b=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return a.contains(b)?'OK':[r.x,r.y,b?.outerHTML.slice(0,130)]");
              if(hit!=='OK')await p.screenshot(c.evidencePath(name+'-obstructed.png'));
              expect.eq(hit,'OK','road to '+name);
              await p.clickSel(selector);
            }
          }
          try{ await enter(name); }
          catch(error){ await p.screenshot(c.evidencePath(name+'-missed.png')); throw error; }
          await p.waitFor(visible('.hall-content'),{what:'open '+name,timeout:4000});
          await sleep(160);
          const navState=await p.eval("const h=document.querySelector('.coven-hall');return [document.querySelector('.hall-roads [aria-current=page]')?.pathname,document.querySelector('.hall-switch')?.value,h.scrollWidth-h.clientWidth]");
          expect.eq(navState[0],'/'+name+'/','active road');
          expect.eq(navState[1],'/'+name,'active picker');
          expect.lte(navState[2],1,'width of '+name);
          if(name==='pacts')await p.screenshot(c.evidencePath('last-hall-'+width+'.png'));
        }
        const key='event-$m//r+/';
        const param=await p.eval("const nav=await import('/src/core/nav.ts');return new URL(nav.url('/rookery/"+key+"'),location.origin).searchParams.get('room')");
        expect.eq(param,key,'opaque letter IDs');
        expect.eq(ctx.ledger.broadcasts,before,'guest journey');
        expect.noErrors(p.errors(ALLOW),'console');
      });
    }
  } finally {await p.close();}
}
