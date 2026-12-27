import { expect } from '../lib/report.mjs';
import { openGame, sleep, ALLOW } from '../lib/game.mjs';

export default async function(t,ctx){
  const page=await ctx.newPage();
  const {ledger,sky:{me,w,foe,fill,guilds:{hearth,mire}}}=ctx;
  const route=ledger.route, target=fill[0].pid;
  const g=w.guilds.get(hearth.id).chain;
  g.joinInfusionMinimumBypassByInvite='member';
  let bits='33554431', petitions=[], names=[], incomplete=false, scans=0;
  ledger.route=function(method,path,q,body,res){
    const reply=data=>{res.writeHead(200,{'content-type':'application/json','access-control-allow-origin':'*'});res.end(JSON.stringify(data));};
    if(path.startsWith('/structs/address/'))return reply({playerId:me.pid,address:path.split('/').pop(),permissions:bits});
    if(path.includes('/guild_rank_permission/object/'))return reply({guild_rank_permission_records:[{objectId:path.split('/').pop(),guildId:path.split('/').pop(),permissions:'512',rank:'5'}]});
    if(path.includes('/permission/object/'))return reply({permissionRecords:names});
    if(path==='/structs/player' && q.get('pagination.limit')==='1000'){
      const last=q.has('pagination.key');
      if(!last)scans++;
      if(incomplete&&last)return reply({Player:[]});
      const rows=[...w.players.values()].map(r=>r.Player);
      if(scans%2)rows.reverse();
      return reply({Player:last?rows.slice(5):rows.slice(0,5),pagination:{next_key:last?null:'eA=='}});
    }
    if(path.endsWith('/guild_membership_application'))return reply({GuildMembershipApplication:petitions});
    return route.call(this,method,path,q,body,res);
  };
  const wait=css=>page.waitFor('!!document.querySelector('+JSON.stringify(css)+')',{what:css});
  const find=async id=>{
    await page.eval(`const i=document.querySelector('.st-sheet input[type=search]');i.value=${JSON.stringify(id)}; i.form.requestSubmit()`);
    await wait('.st-target');
  };
  const review=async()=>{
    await page.eval("document.querySelector('.st-rank').value='3'");
    await page.clickSel('.st-target button',{text:'Review rank'});
    await wait('.veil [role=dialog]');
  };
  try{
    await t.test('Oath Book shows exact gains, cancels safely and checks authority again after simulation','S0',async c=>{
      await openGame(page,ctx.app.url,'#/oaths/'+target,{sworn:true,playerId:me.pid,viewport:{width:1350,height:850}});
      await wait('.st-target .st-rank');
      await sleep(360);
      await page.screenshot(c.evidencePath('book.png'));
      await review();
      const receipt=await page.eval("document.querySelector('.veil').innerText");
      expect.ok(receipt.includes(me.pid) && receipt.includes(target) && receipt.includes('Gain membership'),'signer, target and rank gains',receipt);
      await page.clickSel('.veil [data-dismiss]');
      expect.eq(ledger.broadcasts,0,'cancel stays local');
      for(const [width,height] of [[390,844],[844,320],[320,560],[768,1024]]){
        await page.setViewport(width,height,{mobile:true});await sleep(260);
        await page.screenshot(c.evidencePath('book-'+width+'.png'));
        expect.lte(await page.eval("const b=document.querySelector('.coven-hall');return b.scrollWidth-b.clientWidth"),1,'book width '+width);
      }
      await review();
      ledger.onSimulate=()=>{bits='1';};
      await page.clickSel('.veil button:not([data-dismiss])');
      await page.waitFor("(await import('/src/wallet/queue.ts')).txq.jobs.some(j=>j.source==='oaths'&&j.status==='failed')",{what:'seal refused'});
      expect.eq(bits,'1','reached simulation');
      expect.eq(ledger.broadcasts,0,'no stale grant');
      bits='33554431';ledger.onSimulate=null;
      await page.eval("const {txq}=await import('/src/wallet/queue.ts');txq.retry(txq.jobs.find(j=>j.source==='oaths').id)");
      await sleep(450);expect.eq(ledger.broadcasts,0,'no plain retries');
      await find(foe.pid);
      await page.clickSel('.st-target button',{text:'Review invitation'});
      await wait('.veil [role=dialog]');
      await page.screenshot(c.evidencePath('invite.png'));
      await page.clickSel('.veil button:not([data-dismiss])');
      await page.waitFor("(await import('/src/wallet/queue.ts')).txq.jobs.some(j=>j.source==='oaths'&&j.status==='success')",{timeout:30000,what:'test invitation'});
      expect.eq(ledger.broadcasts,1,'one local invitation');
      expect.noErrors(page.errors(ALLOW),'console');
    });
    await t.test('incoming invitations show the new rank and shrine, and a vanished letter cannot move you','S0', async c=>{
      const before=ledger.broadcasts;
      const letter={guildId:mire.id,playerId:me.pid,substationId:mire.subId,joinType:'invite',registrationStatus:'proposed',proposer:foe.pid};
      petitions=[letter,{...letter,playerId:target,guildId:hearth.id}];
      await openGame(page,ctx.app.url,'#/oaths',{sworn:true,playerId:me.pid,viewport:{width:390,height:844,mobile:true}});
      const link='.st-incoming a[href*="seal='+mire.id+'"]';
      await wait(link);
      expect.eq(await page.eval("document.querySelectorAll('.st-incoming a').length"),1,'only my invitation');
      await page.clickSel(link);
      await wait('.st-target button');
      await page.clickSel('.st-target button',{text:'Decline'});
      await wait('.veil [role=dialog]');
      expect.ok(await page.eval("document.querySelector('.veil').innerText.includes('stay intact')"),'decline clearly explained');
      await page.clickSel('.veil [data-dismiss]');
      await page.clickSel('.st-target button',{text:'Review invitation'});
      await wait('.veil [role=dialog]');
      const receipt=await page.eval("document.querySelector('.veil').innerText");
      expect.ok([mire.id,mire.subId,hearth.id,hearth.subId,'rank 101'].every(s=>receipt.includes(s)),'origin, destination, rank and both shrines',receipt);
      await page.screenshot(c.evidencePath('change-oath.png'));
      petitions=[];
      await page.clickSel('.veil button:not([data-dismiss])');
      await page.waitFor("(await import('/src/wallet/queue.ts')).txq.jobs.some(j=>j.source==='oaths'&&j.status==='failed')",{what:'withdrawn invitation refused',timeout:10000});
      expect.eq(ledger.broadcasts,before,'no unintended change');
      expect.noErrors(page.errors(ALLOW),'console');
    });
    await t.test('a personal duty is distinct from a rule covering every member','S0',async c=>{
      const before=ledger.broadcasts;
      w.players.get(me.pid).Player.guildRank='6';
      w.players.get(fill[0].pid).Player.guildRank='8';
      w.players.get(fill[3].pid).Player.guildRank='7';
      w.players.get(fill[1].pid).Player.guildRank='8';
      w.players.get(ctx.sky.fresh.pid).Player.guildRank='6';
      names=[{permissionId:hearth.id+'@'+fill[3].pid,value:'512'}];
      await openGame(page,ctx.app.url,'#/oaths/'+target,{sworn:true,playerId:me.pid,viewport:{width:844,height:390,mobile:true}});
      await wait('.st-duty button');
      await page.clickSel('.st-duty button',{text:'Entrust'});
      await wait('.veil [role=dialog]');
      expect.ok(await page.eval("document.querySelector('.veil').innerText.includes('personal grant')"),'named grant');
      await page.clickSel('.veil [data-dismiss]');
      expect.eq(scans,0,'single grant skips the rank roll');
      await page.clickSel('.st-duty summary');
      await page.eval("document.querySelector('.st-duty .st-rank').value='8'");
      await page.clickSel('.st-duty button',{text:'Review rule'});
      await wait('.veil [role=dialog]');
      const receipt=await page.eval("document.querySelector('.veil').innerText");
      expect.ok(receipt.includes('all current and future')&&receipt.includes('rank 8 inclusive'),'rank rule',receipt);
      expect.ok(receipt.includes('Gain this duty · 2 wardens')&&receipt.includes('Newling')&&receipt.includes('Wynyn'),'rank plus warden without an isle',receipt);
      expect.ok(!receipt.includes('Corvane')&&!receipt.includes('Brannoc'),'named grant and visiting warden excluded',receipt);
      await sleep(380);
      await page.screenshot(c.evidencePath('rule.png'));
      await page.clickSel('.veil button:not([data-dismiss])');
      await page.waitFor("(await import('/src/wallet/queue.ts')).txq.jobs.some(j=>j.source==='oaths'&&j.status==='success')",{what:'rule sealed',timeout:12000});
      expect.eq(ledger.broadcasts,before+1,'one rule');
      expect.eq(scans,3,'one roster pass at review and one at each signing check');
      expect.noErrors(page.errors(ALLOW),'console');
    });
    await t.test('a missing member roll or a new personal grant stops a rank rule before signing','S0',async c=>{
      const before=ledger.broadcasts;
      const other=fill[6].pid;
      w.players.get(other).Player.guildRank='5';
      names=[];
      await openGame(page,ctx.app.url,'#/oaths/'+target,{sworn:true,playerId:me.pid,viewport:{width:390,height:844,mobile:true}});
      await wait('.st-duty summary');
      await page.clickSel('.st-duty summary');
      incomplete=true;
      await page.clickSel('.st-duty button',{text:'Remove rule'});
      await page.waitFor("document.querySelector('.st-check').textContent.includes('incomplete')",{timeout:6000,what:'incomplete roll warning'});
      expect.ok(!await page.eval("!!document.querySelector('.veil [role=dialog]')"),'no incomplete review');
      incomplete=false;
      await page.clickSel('.st-duty button',{text:'Remove rule'});
      await wait('.veil [role=dialog]');
      const receipt=await page.eval("document.querySelector('.veil').innerText");
      expect.ok(receipt.includes('Lose this duty · 1 warden')&&receipt.includes('Maelis'),'one effective withdrawal',receipt);
      await sleep(380);
      await page.screenshot(c.evidencePath('withdraw-rule.png'));
      ledger.onSimulate=()=>{names=[{permissionId:hearth.id+'@'+other,value:'512'}];};
      await page.clickSel('.veil button:not([data-dismiss])');
      await page.waitFor("(await import('/src/wallet/queue.ts')).txq.jobs.some(j=>j.source==='oaths'&&j.status==='failed')",{what:'review changed',timeout:12000});
      expect.eq(names.length,1,'simulated before membership impact changed');
      expect.eq(ledger.broadcasts,before,'no stale rule broadcast');
      expect.noErrors(page.errors(ALLOW),'console');
    });
  }finally{ledger.route=route;ledger.onSimulate=null;await page.close();}
}
