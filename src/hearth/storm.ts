import type { Game, Ink } from './game.ts';
import { circle, clamp, glint, glow, label, tau } from './ink.ts';

const realms=['Starfall','Skies','Wilds','Deeps'];
const beasts=['Moth Galleon','Shade Owl','Stone Troll','Kraken'];
const colours=['#e2b5ff','#9edcff','#cbf97f','#95ffea'];
const ids=realms.map(v=>v.toLowerCase());
const ward=524;
const perch=(lane:number)=>86+lane*141;

type Raider={lane:number; x:number; born:number; speed:number; hp:number; flinch:number};
type Point={x:number; y:number};
type Flash = {
  from:Point;
  to:Point;
  age:number;
  text:string;
  kind:'miss'|'hit'|'chain'|'wound'|'breach';
};
type Aim = Point & {lane?:number; marked?:Raider};
const aimFor=(lane:number):Aim=>({x:ward,y:perch(lane),lane});

const storm:Game={
  goal:'Tap raiders before they reach the golden ward. Hold to keep calling lightning. A Stone Troll takes three strikes!',
  help:[
    'Guard all four realms for seven waves. Tap a beast or drag the storm. The wake behind a swift owl is longer.',
    'Keys 1 to 4 call lightning onto the leading beast in each realm, from Starfall down to the Deeps.',
    'A bolt forks when two beasts draw close. Time a twin strike for extra points. Missing breaks your streak.',
    'Turn back a third, two thirds or nine tenths of the host to earn stars.',
  ],
  controls:realms.map((label,i)=>({id:ids[i],label,codes:['Digit'+(i+1),'Key'+'ASDF'[i]]})),
  create(h){
    // Each formation marches on a fixed clock with a distinct speed per realm.
    // Successive ranks alternate so the shortest gap within a lane stays legible.
    const waves=Array.from({length:7},(_,i)=>{
      const army:Raider[]=[];
      let last=-1;
      for(let r=0;r<i+4;r++){
        const lane=(last+(r===0?1+Math.floor(h.random()*4):1+Math.floor(h.random()*3)))%4;
        const born=(i===0?0:40)+r*(65-6*i);
        const speed=[1.6,2.1,1.36,1.82][lane]*(1+i*.115);
        army.push({lane,born,speed,hp:lane===2?3:1,x:62,flinch:0});
        last=lane;
      }
      return army;
    });
    const total=waves.reduce((n,group)=>n+group.length,0);
    const flashes:Flash[]=[];
    let active:Raider[]=[];
    let wave=0,tick=0,time=0,rest=0,cool=0,score=0,turned=0,passed=0;
    let streak=0,best=0,through=0,pairs=0,done=false;
    let pending:Aim|undefined,holding:Aim|undefined;
    let echo:[number,number]=[ward,53];
    // Bobbing and wing beats are cosmetic. A stored tap must resolve the
    // same way after the player switches on reduced motion.
    const yOf=(b:Raider)=>perch(b.lane)+(h.reduced?0:Math.sin((time-b.born)*.062)*8);
    const centre=(b:Raider)=>({x:b.x,y:yOf(b)});
    function spawn(){
      for(const b of waves[wave])if(b.born===time)active.push(b);
    }
    spawn();

    function leading(lane?:number){
      let nearest:Raider|undefined;
      for(const b of active){
        if(lane!==undefined&&b.lane!==lane)continue;
        if(!nearest||b.x>nearest.x)nearest=b;
      }
      return nearest;
    }
    function target(a:Aim){
      if(a.lane!==undefined)return leading(a.lane);
      if(a.marked&&active.includes(a.marked))return a.marked;
      let distance=82,beast:Raider|undefined;
      for(const b of active){
        const d=Math.hypot(b.x-a.x,perch(b.lane)-a.y);
        if(d<distance){distance=d;beast=b;}
      }
      return beast;
    }
    function strike(b:Raider,from:Point,fork=false){
      const to=centre(b);
      if(fork){pairs++;score+=65;}
      if(--b.hp){
        b.flinch=16;
        flashes.push({from,to,age:0,text:fork?'Twin +65':'',kind:'wound'});
      }else{
        const bonus=Math.min(streak,10)*3;
        const points=100+bonus;
        score+=points;turned++;
        if(++streak>best)best=streak;
        flashes.push({from,to,age:0,text:fork?'Twin +'+(points+65):'+'+points,kind:fork?'chain':'hit'});
      }
      echo=[to.x,perch(b.lane)];
    }
    function call(a:Aim,repeat:boolean){
      const b=target(a);
      const source={x:ward,y:42};
      if(!b){
        if(repeat||!active.length)return;
        cool=20;streak=0;echo=[a.x,a.y];
        flashes.push({from:source,to:a,age:0,text:'',kind:'miss'});
        h.sound('miss');return;
      }
      const next=active.find(other=>other!==b&&Math.abs(other.x-b.x)<80&&Math.abs(other.lane-b.lane)===1);
      strike(b,source);
      if(next)strike(next,centre(b),true);
      active=active.filter(t=>t.hp>0);
      h.sound(next?'great':b.hp?'pluck':'good');cool=20;
    }
    function advice(){
      if(done)return through===0?'Every beast turned back. The Spire still sings.':'Hold on the Wilds to crack a troll’s stone skin.';
      if(rest)return passed?'The ward gave way. Watch the swift owls.':'The ward holds. +100';
      const b=leading();
      if(b)return realms[b.lane]+' · '+(b.hp>1?'Hold for '+b.hp+' strikes on the Stone Troll.':beasts[b.lane]+' approaches the ward.');
      return 'Time a strike as beasts in neighbouring realms draw level.';
    }

    return {
      input(e){
        if(done)return;
        const lane=ids.indexOf(e.key);
        if(e.kind==='up'||e.kind==='cancel'||e.kind==='release'){
          if(holding?.lane===(lane<0?undefined:lane))holding=undefined;
          if(e.kind==='cancel')pending=undefined;
        }else if(e.kind==='move'){
          if(holding&&holding.lane===undefined) {
            holding={x:e.x,y:e.y};
            if(pending)pending=holding;
          }
        }else if(e.kind==='down'||lane>=0){
          holding=lane<0?{x:e.x,y:e.y}:aimFor(lane);
          // Save a tap during recharge. A fast owl can move a full wing
          // length between the touch and the next available bolt.
          if(!rest)pending=lane<0?{...holding,marked:target(holding)}:holding;
        }
      },
      step(){
        if(done)return;
        tick++;
        for(let i=flashes.length-1;i>=0;i--)if(++flashes[i].age>=38)flashes.splice(i,1);
        if(cool)cool--;
        if(rest){
          if(!--rest){
            if(wave===6)done=true;
            else{wave++;time=0;passed=0;}
          }
          return;
        }
        if(!cool&&(pending||holding)){
          call((pending||holding)!,!pending);pending=undefined;
        }
        for(const b of active){
          if(b.flinch)b.flinch--;
          b.x+=b.speed;
          if(b.x>=ward){
            flashes.push({from:centre(b),to:centre(b),age:0,text:'Breach',kind:'breach'});
            streak=0;passed++;through++;h.sound('warn');
          }
        }
        active=active.filter(b=>b.x<ward);
        time++;spawn();
        if(!active.length&&time>waves[wave].at(-1)!.born){
          rest=76;pending=undefined;
          if(!passed){score+=100;h.sound('great');}
        }
      },
      read(){
        const part=turned/total;
        return {
          done,score,echo,stars:part>=.9?3:part>=2/3?2:part>=1/3?1:0,
          tip:advice(),
          detail:done?turned+'/'+total+' stopped · '+best+' streak':'Wave '+(wave+1)+'/7 · '+turned+' stopped',
          active:holding?.lane!==undefined?[ids[holding.lane]]:[],
        };
      },
      draw(c){
        const t=h.reduced?0:tick;
        ridge(c,t,cool,active);
        for(const b of active){
          const y=yOf(b),fade=b.x>ward-119;
          c.save();c.translate(b.x,y);
          const accent=fade?'#ff9177':colours[b.lane];
          glow(c,0,0,68,fade?'#ff7c5aee':accent+'bf');
          c.strokeStyle=accent;c.lineWidth=2;c.lineCap='round';
          for(let i=0;i<3;i++){
            c.globalAlpha=.38+.17*i;
            c.beginPath();c.moveTo(-25,i*11-12);
            c.quadraticCurveTo(-47,i*12-9,-36-b.speed*(14+i*4),(i-1)*15+Math.cos(t*.13+i)*5);
            c.stroke();
          }
          c.globalAlpha=1;
          c.save();
          if(b.flinch&&!h.reduced){
            const f=b.flinch/16;
            c.translate(-9*f*f,0);c.rotate(-.13*f*f);
          }
          beast(c,b.lane,h.reduced?0:t-b.born,accent);
          c.restore();
          if(b.lane===2)for(let i=-1;i<=1;i++)circle(c,i*20,45,7,i+1<b.hp?'#ffe08a':'#45314b','#251c28',3);
          c.restore();
        }
        for(const f of flashes)impact(c,f,h.reduced);
        // A quick tap is still armed after the finger lifts. Follow the
        // marked beast until recharge finishes, even on a moving target.
        if(pending&&cool){
          const marked=target(pending);
          const {x,y}=marked?centre(marked):pending;
          const d=marked?56+(h.reduced?0:cool*.45):0;
          c.save();c.translate(clamp(x+d,18,582),clamp(y,26,574));
          glow(c,0,0,39,'#fefaa1');
          cut(c,'M7 -22L-14 3H-3L-7 22L14 -5H3Z','#ffffb2',rim,3);
          c.restore();
        }
        if(holding&&holding.lane===undefined){
          const {x,y}=holding;
          glow(c,x,y,26,'#94f5ff');glint(c,x,y,13);
        }
        if(rest&&wave<6)label(c,passed?'Brace for wave '+(wave+2):'Ward held · +100',300,291,38);
        if(pairs)label(c,pairs+' twin '+(pairs===1?'bolt':'bolts'),430,577,24,'#ffdea4',196);
        if(streak>1)label(c,'Streak '+streak,111,577,24,'#ffdea4',180);
      },
    };
  },
};
export default storm;


// Woodcut shapes, reused while the sky, wings and wakes move.
const cuts=new Map<string,Path2D>();
function cut(c:Ink,s:string,fill:string,line?:string,w=2.4){
  let p=cuts.get(s);
  if(!p){p=new Path2D(s);cuts.set(s,p);}
  c.lineJoin='round';c.fillStyle=fill;c.fill(p);
  if(line){c.lineWidth=w;c.strokeStyle=line;c.stroke(p);}
}
const none='transparent',rim='#110e24';

function ridge(c:Ink,t:number,cool:number,active:Raider[]){
  c.save();
  const sky=c.createLinearGradient(0,0,0,600);
  sky.addColorStop(0,'#24173b78');sky.addColorStop(.45,'#121b3538');
  sky.addColorStop(.81,'#14182f76');sky.addColorStop(1,'#062c3ad9');
  c.fillStyle=sky;c.fillRect(0,0,600,600);
  for(let i=0;i<4;i++){
    const y=perch(i);
    c.save();c.translate(0,y-59);
    const stroke=colours[i];
    const line=c.createLinearGradient(0,0,ward,0);
    line.addColorStop(0,stroke+'b5');line.addColorStop(.5,stroke+'45');line.addColorStop(1,stroke+'8e');
    c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(137,12,262,2);c.quadraticCurveTo(399,-9,ward,1);
    c.lineWidth=1.5;c.strokeStyle=line;c.stroke();
    for(let j=0;j<11;j++){
      const x=154+((j*93+Math.floor(t*.45))%360);
      glint(c,x,3*Math.sin(x*.01)-1,2+2*Math.cos(x*.4),stroke);
    }
    c.restore();
  }
  // A bank of distant trees at the waterline.
  for(let i=0;i<32;i++) {
    c.save();c.translate(i*17,449+3*Math.sin(i*.4));c.scale(.65,.24+(i*7%13)*.055);
    cut(c,'M -14 0 L -5 -16 L -11 -14 L -4 -24 L -8 -22 L 0 -38 L 8 -22 L 4 -24 L 11 -14 L 5 -16 L 14 0Z','#090f21a8');
    c.restore();
  }
  for(let i=0;i<4;i++){
    const y=552+i*16;
    c.beginPath();c.moveTo(0,y);
    for(let x=0;x<=600;x+=8)c.lineTo(x,y+Math.sin(x*.061+i+t*.022)*4);
    c.lineWidth=2;c.strokeStyle='#a2f5ff5b';c.stroke();c.lineTo(600,605);c.lineTo(0,605);c.fillStyle='#07253c65';c.fill();
  }
  c.fillStyle='#2219356e';c.fillRect(ward,0,76,600);
  c.fillStyle='#ffb34e45';c.fillRect(ward-4,0,12,600);
  c.fillStyle='#ffd785';c.fillRect(ward,0,3,600);
  for(let i=0;i<4;i++) {
    c.save();c.translate(ward+1,perch(i));
    // Pin the name to the ward at the exact strike height. Yield that
    // space when a raider is about to cross the lettering.
    let approach=0;
    for(const b of active) if(b.lane===i) approach=Math.max(approach,b.x);
    c.save();
    c.globalAlpha=clamp((ward-approach-152)/65,0,1);
    cut(c,'M -8 -15 L -114 -15 L -99 0 L -114 15 L -8 15 L -18 0Z','#110e249e',colours[i]+'82',1.5);
    label(c,realms[i],-60,1,25,colours[i],80);
    c.restore();
    cut(c,'M -10 0 L 0 -17 L 10 0 L 0 17Z','#442039','#ffc76a');
    glint(c,0,0,8,colours[i]);
    c.restore();
  }
  c.save();c.translate(ward,42);
  glow(c,0,0,60,cool?'#ffbe6080':'#c5eeff');
  cut(c,'M 0 -32 L 9 -12 L 25 0 L 9 12 L 0 32 L -9 12 L -25 0 L -9 -12Z','#362541','#e9b16d',3);
  cut(c,'M 7 -23 L -13 4 L -3 3 L -8 24 L 14 -6 L 3 -4Z',cool?'#967456':'#fbffcf');
  if(cool){
    c.beginPath();c.arc(0,0,33,-tau/4,tau*(.75-cool/20));
    c.strokeStyle='#acfaff';c.lineWidth=4;c.stroke();
  }
  c.restore();
  c.restore();
}

function beast(c:Ink,lane:number,t:number,r:string){
  // One distinct silhouette and movement for each of the four realms.
  const flap=Math.sin(t*.17);
  c.lineCap='round';
  if(lane===0){
    for(const side of [-1,1]){
      c.save();c.translate(-4,0);c.scale(side,1);c.rotate(.23*flap);
      cut(c,'M 3 7 C -6 -16 6 -44 44 -46 C 42 -27 36 -17 25 -14 Q 47 -8 42 5 Q 33 16 3 7Z','#432852',r,3);
      cut(c,'M 0 3 Q 5 -20 38 -41 Q 30 -22 18 -16 L 2 0 Q 13 -7 37 1',none,'#b178b9',2);
      circle(c,23,-28,8,'#c87694',rim,2);circle(c,23,-28,4,'#ffe2b4');c.restore();
    }
    cut(c,'M -45 -7 L -27 4 L 23 2 L 42 -13 L 29 19 Q -2 35 -32 20Z','#392135',r,3);
    cut(c,'M -31 10 Q -6 22 30 8 M -3 4 L -3 -41 L 17 -36 L -3 -29',none,'#edb476',3);
    for(let k=-1;k<=1;k++)circle(c,k*15,12,4,'#ffdf8b',rim);
    circle(c,39,-7,7,'#fff4bb',rim);glow(c,39,-7,20,'#ffbb71bc');
  }else if(lane===1){
    for(const side of [-1,1]){
      c.save();c.scale(side,1);c.rotate(.37*flap);
      cut(c,'M 5 18 Q 18 -27 53 -29 L 45 -8 L 41 -13 L 37 3 L 32 -1 L 28 11 L 23 5 L 15 19Z','#2e2d58',r,3);
      cut(c,'M 15 5 Q 36 -21 48 -24 M 22 6 L 27 -5 M 33 -6 L 36 -15',none,'#6c79ac');c.restore();
    }
    cut(c,'M -22 8 Q -24 32 -12 37 L 0 32 L 12 37 Q 23 33 21 7Z','#413769',r,3);
    cut(c,'M -4 23 L 1 27 L 6 23 M 0 14 L 4 18 L 9 14',none,'#a3c4e9');
    cut(c,'M -26 -29 L -10 -21 Q 0 -27 10 -21 L 25 -31 L 20 -10 Q 31 13 3 18 Q -23 16 -22 -8Z','#251f43',r,3);
    cut(c,'M 4 -9 Q 22 -26 21 -4 Q 18 8 5 12 Q -15 6 -15 -6 Q -14 -23 4 -9Z','#8474b5');
    for(const x of [-6,13]){
      circle(c,x,-5,8,'#ffe389',rim,2.5);circle(c,x+2,-5,4,rim);
    }
    cut(c,'M 0 3 L 5 12 L 11 3Z','#ff913c',rim,2);
  }else if(lane===2){
    for(const side of [-1,1]){
      c.save();c.translate(side*18,13);c.rotate(side*.36*flap);
      cut(c,'M -12 2 L 7 0 L 14 13 L 19 22 L -12 21Z','#544557',r);c.restore();
    }
    cut(c,'M -46 4 L -40 -14 L -18 -26 L 8 -24 L 23 -13 L 39 -8 L 43 16 L 34 25 L 20 23 L 14 16 L -22 19 L -32 26 L -47 21Z','#334249',r,3);
    cut(c,'M -44 -2 L -21 -11 L -9 4 L -15 21 L -36 29 L -49 20Z','#615962',rim);
    cut(c,'M -41 -1 L -23 -7 L -14 5 L -30 7 L -42 17Z M -10 0 L 8 4 L 1 17 L -7 13Z','#938577');
    cut(c,'M -14 -27 L -3 -37 L 22 -34 L 33 -23 L 34 0 L 25 11 L 1 7 L -10 -4Z','#746776',rim,3);
    cut(c,'M -11 -18 L 28 -22 L 30 -11 L -6 -5Z',rim);
    for(const x of [4,23])circle(c,x,-14,4.2,'#ffb44c');
    cut(c,'M 5 -1 L 14 1 L 28 0 M -33 12 L -35 19 M -23 11 L -24 17',none,rim);
    cut(c,'M -42 -10 L -32 -28 L -16 -26 L -8 -41 L 2 -36 L 14 -45 L 36 -31 L 21 -25 L 16 -29 L 0 -21 L -15 -23 L -32 -9Z','#688143',r,2);
    cut(c,'M 0 -34 L 23 -49 L 17 -34 L 1 -26Z M -31 -18 L -34 -40 L -20 -28Z','#edd08d',rim);
  }else{
    for(let i=0;i<8;i++){
      c.save();c.translate((i-4)*4,9);c.scale(i<4?-1:1,1);c.rotate(i%4*.6-.8+Math.sin(t*.14+i)*.22);
      cut(c,'M 0 -7 C 19 0 19 31 34 15 Q 38 35 17 26 Q 8 21 -4 9Z','#544083',r,2);
      circle(c,19,19,2,'#f3e2d3');c.restore();
    }
    cut(c,'M -20 10 C -37 -14 -29 -47 -6 -46 C 14 -45 33 -29 25 -6 Q 11 19 -20 10Z','#412b5f',r,3);
    cut(c,'M -20 -9 Q -29 -43 -3 -41 Q 11 -39 19 -26 Q -3 -30 -20 -9Z','#8771b4');
    cut(c,'M -15 -9 L 20 -15 L 23 -4 L 15 4 L 0 4 L -11 0Z',rim);
    circle(c,6,-7,10,'#f2a455',rim);circle(c,9,-7,6,rim);circle(c,12,-10,2,'#fffbd4');
  }
}

function bolt(c:Ink,from:Point,to:Point,salt:number,width:number){
  c.beginPath();c.moveTo(from.x,from.y);
  const span=Math.hypot(to.x-from.x,to.y-from.y),steps=Math.max(Math.floor(span/18),3);
  for(let i=1;i<steps;i++){
    const t=i/steps;
    c.lineTo(from.x+(to.x-from.x)*t+Math.sin(salt+i*41)*11,from.y+(to.y-from.y)*t+Math.cos(salt+i*13)*14);
  }
  c.lineTo(to.x,to.y);
  c.strokeStyle='#80cdff8a';c.lineWidth=width*3;c.stroke();
  c.strokeStyle='#f2fff8';c.lineWidth=width;c.stroke();
}
function impact(c:Ink,f:Flash,reduced:boolean){
  const {x,y}=f.to;
  const red=f.kind==='miss'||f.kind==='breach';
  const p=f.age/38;
  c.save();c.lineJoin='round';c.globalAlpha=1-p*p;
  if(!reduced&&f.age<11&&f.kind!=='breach')bolt(c,f.from,f.to,Math.floor(f.age/4),red?1:3);
  glow(c,x,y,75*(1-p),red?'#ff755a':'#b3ebff');
  for(let i=0;i<10;i++) {
    const r=14+(reduced?0:p*52);
    glint(c,x+Math.sin(i*2.4)*r,y+Math.cos(i*2.4)*r,(1-p)*10,red?'#ffc08b':'#fff5c4');
  }
  if(f.text)label(c,f.text,clamp(x,73,531),y-(reduced?15:36*p),f.kind==='chain'?29:26,red?'#ffae8a':'#fff5c4');
  c.restore();
}
