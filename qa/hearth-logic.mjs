/* Run with Node 24. Check actual daily puzzles and recordings with no wallet
 * or browser. Aim using public clues and the shared sequence of dawns. */
import assert from 'node:assert/strict';
import { earned, games, gameOf, rememberCard, returnCard } from '../src/hearth/catalogue.ts';
import { session, record, recall, save, seed } from '../src/hearth/play.ts';

const player='1-1', unit={status:3,typeId:14};
const home={playerId:player,structs:new Map([['3-4',unit]])};
assert.equal(earned(null,player,14),false);
assert.equal(earned(home,player,14),true); // a sleeping Root Delver counts
assert.equal(earned(home,player,19),false);
assert.equal(earned({...home,restored:true},player,14),false);
assert.equal(earned(home,'1-2',14),false);
for(const status of [0,1,2,11,39,259]) {
  assert.equal(earned({...home,structs:new Map([['3-4',{...unit,status}]])},player,14),false);
}
rememberCard(player,'3-4');
assert.equal(returnCard('1-2'),undefined);
rememberCard(player,'3-4');
assert.equal(returnCard(player),'3-4');
assert.equal(returnCard(player),undefined);
assert.deepEqual(games.map(x=>x.type),[14,17,9,15,19,12,21,18,16]);
assert.equal(new Set(games.map(x=>x.slug)).size,9);

const data=new Map();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:k=>data.get(k)??null, setItem:(k,v)=>data.set(k,v), removeItem:k=>data.delete(k),
}});
const art={portrait(){},sound(){},reduced:false};
const day='2026-12-27', tomorrow='2026-12-28';
function execute(game,slug,date,strategy,tape) {
  const play=session(game,slug,date,{...art,reduced:!!tape},tape);
  const send=(kind,key='',x=0,y=0)=>play.input({kind,key,x,y});
  const button=id=>{ send('press',id);send('release',id); };
  const tap=(x,y)=>{send('down','',x,y);send('up','',x,y);};
  const random=seed('aim',date);
  let tick=0, prior='', pick=0;
  // Plan a route through the Ley Heart from today's knots.
  const rng=seed(slug,date), paths=[];
  for(let n=1;n<=5;n++) {
    const sign=rng()<.5?1:-1;
    rng();
    const path=Array.from({length:n},(_,j)=>[57+486*(j+1)/(n+1),300+sign*(j%2?-1:1)*(78+rng()*68)]);
    path.push([543,263+rng()*75]); paths.push(path);
  }
  const liar=Math.floor(seed(slug,date)()*6);
  const sun=seed(slug,date);
  let at=0;
  const taps=Array.from({length:4},()=>{
    const phi=(sun()<.5?0:Math.PI)+.72+sun()*1.56;
    const speed=(.019+sun()*.008)*(sun()<.5?1:-1);
    const span=98+sun()*39;
    do { at++; } while(Math.abs(Math.sin(phi+at*speed)*span)>10 && at<1000);
    return at;
  });
  while(tick<12000) {
    const {score,stars,done,tip,detail}=play.run.read();
    if(done)break;
    assert.ok(Number.isSafeInteger(score)&&score>=0&&Number.isInteger(stars)&&stars>=0&&stars<=3,slug);
    if(strategy==='active') {
      if(slug==='amber'&&taps.includes(tick))button('still');
      if(slug==='moon'&&tick===211)button('cast');
      if(slug==='carry'&&tip.startsWith('Tap a load')&&tick%10===0){send('release','push');send('press','push');}
      if(slug==='simmer'&&tick%9===0){
        if(tip.startsWith('Mix '))button(tip.split(' ')[1].toLowerCase());
        if(tip.startsWith('Next for '))button(tip.split(' · ')[1].toLowerCase());
        if(tip.startsWith('Tap the '))button('pour');
      }
      if((slug==='storm'||slug==='tide')&&tick%20===0){
        const id=slug==='tide' && tip.startsWith('Mirror the ')
          ? ['dive','dip','rise','soar'][['high crest','low crest','shallow trough','deep trough'].findIndex(s=>tip.includes(s))]
          :tip.split(' · ')[0].toLowerCase();
        if(game.controls.some(b=>b.id===id))button(id);
      }
      if(slug==='weave') {
        const n=Number(detail.split(' ')[1])-1;
        if(prior!==String(n)){pick=0;prior=String(n);}
        if(tick%65===0&&pick<paths[n].length) tap(...paths[n][pick++]);
      }
      if(slug==='dust'&&tick%40===0)tap(90+random()*420,90+random()*420);
      if(slug==='flame'&&tick===1)for(let i=0;i<2;i++)tap(110+liar%3*190,liar<3?184:429);
    } else if(strategy==='drag') {
      if(!tick)send('down','',240,120);
      for(let i=0;i<3;i++)send('move','',random()*600,random()*600);
      if(tick===510)send('cancel');
      if(tick===511)send('down','',45,150);
    }
    play.step(); tick++;
  }
  const result=play.run.read();
  assert.equal(result.done,true,slug+' needs a bounded ending');
  return {result,tick,tape:play.tape()};
}
for(const {slug,type} of games) {
  assert.equal(gameOf(type).slug,slug);
  const game=(await import('../src/hearth/'+slug+'.ts')).default;
  assert.ok(game.controls.length<=4 && game.controls.length>0);
  const keys=game.controls.flatMap(b=>b.codes);
  assert.equal(new Set(keys).size,keys.length);
  assert.notEqual(seed(slug,day)(),seed(slug,tomorrow)());
  const tests=slug==='dust'?['active','idle','drag']:['active','idle'];
  for(const strategy of tests) {
    const play=execute(game,slug,day,strategy);
    assert.ok(play.tape);
    if(strategy==='idle')assert.equal(play.tape.length,0);
    const replay=execute(game,slug,day,'echo',play.tape);
    assert.deepEqual(replay.result,play.result,slug+' replay');
    assert.equal(replay.tick,play.tick);
    if(strategy!=='active')continue;
    const {result,tape}=play;
    console.log(slug,result.score,result.detail,play.tick+' ticks');
    assert.ok(result.score>0,slug+' responds to input');
    if(['simmer','storm','tide','weave'].includes(slug))assert.equal(result.stars,3,slug);
    const saved=save(player,slug,day,result,tape);
    assert.ok(saved.won&&saved.stored&&saved.kept);
    assert.equal(record('1-2',slug,day).today,undefined);
    assert.deepEqual(recall(player,slug,saved.book,game),tape);
    assert.equal(save(player,slug,day,{score:0,stars:0},[]).won,false);
    assert.equal(record(player,slug,day).attempts,2);
    assert.equal(record(player,slug,tomorrow).today,undefined);
    assert.equal(record(player,slug,tomorrow).best,result.score);
    save(player,slug,tomorrow,{score:1,stars:0},[]);
    save(player,slug,day,result,tape);
    assert.equal(record(player,slug,tomorrow).today.score,1);
  }
}
globalThis.localStorage.getItem=()=>'{';
assert.equal(record(player,'amber',day).today,undefined);
globalThis.localStorage.setItem=()=>{ throw Error('no space'); };
assert.equal(save(player,'amber',day,{score:42,stars:1},[]).stored,false);
console.log('Hearth Games · nine endings, daily scores, unlock rules and echoes passed.');
