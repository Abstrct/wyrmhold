import type { Game, Ink } from './game.ts';
import { clamp, glint, glow, circle, label, tau } from './ink.ts';

/** A spell lasts one beat. Neither a feather nor the lanterns can change
 * the course of the next arrow, so every warden sees the same eclipse. */
const rim = 189;
const cx = 300, cy = 284;
const shots = 12, lamps = 5;
const distance = (a: number, b: number) => Math.atan2(Math.sin(a-b), Math.cos(a-b));
const px = (angle: number, r=rim) => cx+r*Math.cos(angle);
const py = (angle: number, r=rim) => cy+r*Math.sin(angle);

const moon: Game = {
  goal: 'Keep the Ghoul Archer’s thorns from your isle. Hold the golden flower to guide your moon. Lift as it blooms to cast the veil.',
  help: [
    'Touch and hold the flower, or drag around the silver bough. Your crescent takes time to reach it. The curling petals show when to let go.',
    'Turn with A and D or the arrows, then press Space to cast. A wasted spell needs a breath to recover.',
    'Turn a thorn aside for 100. A cast at the heart of the bloom earns 50 more and rekindles a lantern. Turn aside 3, 7 or 10 for stars.',
    'Five lanterns keep the Hold alight. Each one left at dawn adds 100 if you turned at least one thorn.',
  ],
  controls: [
    { id:'back', label:'↶ Turn', codes:['KeyA','ArrowLeft'] },
    { id:'cast', label:'Cast', codes:['Space'] },
    { id:'forth', label:'Turn ↷', codes:['KeyD','ArrowRight'] },
  ],
  create(h) {
    // Give the first bloom a favourable drift. The last four arrows can
    // sweep between opposite sides, always leaving time to take the short arc.
    let at=-Math.PI/2;
    const path=Array.from({length:shots},(_,i)=>{
      if(i) at+=(h.random()<.5?-1:1)*(.96+Math.min(2.12,.8+i*.12)*h.random());
      return { angle:at, flight:i ? 183-i*6 : 217 };
    });
    let angle=-2.34, goal: number|null=null;
    let which=0, left=path[0].flight, clock=0, delay=0, rest=0, pulse=0, veil=0;
    let turned=0, perfect=0, light=lamps, verdict='', tip='', gap='', done=false;
    let impact: 'perfect'|'saved'|'lost'|''='';
    const record: string[]=[];
    const held = new Set<string>();
    const error = () => Math.abs(distance(angle,path[which].angle));
    const inReach = () => error()<.437;
    const early = () => 42 - Math.floor(which*.92);
    const ready = () => left <= early() && left >= -20;
    function settle(kind: typeof impact) {
      impact=kind;
      record.push(kind);
      delay=kind==='lost'?56:46;
      if(kind==='lost'){
        light=Math.max(0,light-1);
        verdict='A thorn slipped through';
        tip=gap || 'Reach the gold flower and lift when it opens.';
        h.sound('miss');
      } else {
        turned++;
        verdict='Turned aside!';
        tip='Watch the bough for the next flower.';
        if(kind==='perfect'){
          perfect++;
          verdict='Heart of the bloom!';
          if(light<lamps){light++;tip='A perfect veil. One lantern burns anew.';}
        }
        h.sound(kind==='perfect'?'great':'good');
      }
    }
    function cast(){
      if(done || delay || rest)return;
      veil=angle; pulse=30;
      if(ready()&&inReach()){
        rest=28;
        settle(Math.abs(left)<=11&&error()<.24?'perfect':'saved');
      }else{
        gap=inReach()?'Wait until the flower opens before you lift.':'Lead the moon all the way to the gold flower.';
        rest=53;
        h.sound('warn');
      }
    }
    return {
      input(e){
        if(done)return;
        if(e.kind==='down'||e.kind==='move'){
          if(Math.hypot(e.x-cx,e.y-cy)>22)goal=Math.atan2(e.y-cy,e.x-cx);
        }else if(e.kind==='cancel')goal=null;
        else if(e.kind==='up'){ goal=null;cast(); }
        else if(e.kind==='press'){
          if(e.key==='cast') cast();
          else {held.add(e.key);goal=null;}
        }else held.delete(e.key);
      },
      step(){
        if(done)return;
        clock++; if(pulse)pulse--; if(rest)rest--;
        const turn=Number(held.has('forth'))-Number(held.has('back'));
        if(goal!==null) angle+=clamp(distance(goal,angle),-.063,.063);
        else if(turn) angle+=turn*.046;
        else angle+=.0041;
        if(delay){
          if(--delay===0){
            if(which===shots-1){done=true;return;}
            which++;left=path[which].flight;verdict='';impact='';gap='';tip='';
          }
        }else {
          left--;
          if(left===early()) h.sound('pluck');
          if(left < -20)settle('lost');
        }
      },
      read(){
        const open=ready()&&inReach()&&!rest;
        let words=tip;
        if(done)words=turned===shots?'No thorn touched the hearths. The Archer lowers his bow.':
          light<lamps?'Cast at the centre of the bloom to rekindle dark lanterns.':'The Hold greets the dawn with every light ablaze.';
        else if(!delay)words=rest?gap:!inReach()?'Hold the gold flower. Your crescent will follow.':
          open?(goal!==null?'Lift your finger to cast the veil!':'Cast now!'):'Stay beside the flower until the petals open.';
        return {
          score:100*turned+50*perfect+(done&&turned?light*100:0),
          detail:done?turned+' turned · '+perfect+' perfect':'Thorn '+(which+1)+' of '+shots+' · '+light+' lit',
          stars:turned>=10?3:turned>=7?2:turned>=3?1:0, done, tip:words,
          active:open&&!delay?[...held,'cast']:[...held],disabled:rest||delay?['cast']:[],
          echo:[px(angle),py(angle)],
        };
      },
      draw(c){
        const t=h.reduced?0:clock;
        const aim=path[which].angle;
        const hit=impact==='lost', caught=impact==='saved'||impact==='perfect';
        const lightUp=ready()&&inReach()&&!rest;
        const sky=c.createRadialGradient(cx,cy,48,cx,cy,395);
        sky.addColorStop(0,'#18254e8a');sky.addColorStop(.66,'#16163066');sky.addColorStop(1,'#121323c0');
        c.fillStyle=sky;c.fillRect(0,0,600,600);
        for(let i=0;i<20;i++){
          const a=i*5.04;
          const dy=(i*117+t*.26)%566;
          glint(c,300+Math.cos(a)*269,dy,2+Math.cos(a+t*.02)*2,'#fff4c280');
        }
        orbit(c);
        haven(c,light,t,hit?delay:0);
        if(!delay&&!done){
          const r=rim+left*74/path[which].flight;
          // Thin feather fletching flies inward through the flower.
          c.save();c.translate(cx,cy);c.rotate(aim);
          const trail=c.createLinearGradient(rim,0,292,0);
          trail.addColorStop(0,'#ff5e4255');trail.addColorStop(1,'#ffc57221');
          c.fillStyle=trail;c.beginPath();c.moveTo(rim,0);c.lineTo(300,-24);c.lineTo(300,24);c.fill();
          c.restore();
          thorn(c,aim,r);
        }
        if(delay&&hit){
          const f=1-delay/56;
          if(f<.56)thorn(c,aim,rim-11-f*190);
          else spray(c,px(aim,75),py(aim,75),(f-.56)/.44,'#ff9265');
        }
        if(goal!==null&&Math.abs(distance(goal,angle))>.22){
          c.beginPath();
          c.arc(cx,cy,rim,angle,goal,distance(goal,angle)<0);
          c.lineWidth=5;c.strokeStyle='#b6f8ff9e';c.setLineDash([3,9]);c.stroke();c.setLineDash([]);
        }
        const nest=delay?0:clamp(1-error()/.44,0,1);
        if(!done&&!delay)flower(c,aim,left,early(),ready(),t,nest);
        crescent(c,angle,t,!!(rest&&!delay),nest);
        if(pulse&&!h.reduced){
          const f=1-pulse/30;
          c.save();c.globalAlpha=(1-f)*.9;
          for(let i=0;i<3;i++){
            const span=.18+f*(.8+i*.15);
            c.beginPath();c.arc(cx,cy,rim+(f*90+10)*(1-i*.12),veil-span,veil+span);
            c.lineWidth=7-i*2;c.strokeStyle=hit||!caught?'#e4ccff':'#c7ffff';c.stroke();
          }
          c.restore();
        }
        if(caught&&delay){
          // Hold a perfect catch for three frames, then turn the thorn to gold.
          // The next bloom still opens on the original beat.
          const gold=impact==='perfect', tint=gold?'#ffdc78':'#c3faff';
          const age=46-delay, rebound=age-(gold?3:0);
          if(h.reduced)glint(c,px(aim),py(aim),30,tint);
          else{
            if(rebound<0)thorn(c,aim,rim+12);
            else if(rebound<30)thorn(c,aim,rim+47+rebound*(2+.18*rebound),true,gold);
            spray(c,px(aim),py(aim),age/46,tint);
          }
        }
        // Keep the spell's cue away from the fingers steering the crescent.
        const text=done?light+' lanterns at dawn':verdict||(rest?'Gathering moonlight…':
          lightUp?(goal!==null?'Lift now!':'Cast now!'):inReach()?'Wait for the bloom':'Follow the flower');
        label(c,text,cx,545,31,hit?'#ffb59c':lightUp||caught?'#b2ffed':'#fff0b7');
        for(let i=0;i<shots;i++){
          const x=158+i*26;
          if(record[i]==='lost')circle(c,x,579,5,'#352845','#dc7975',2);
          else if(record[i])glint(c,x,579,9,record[i]==='perfect'?'#ffdc78':'#bfecff');
          else circle(c,x,579,i===which?6:4,i===which?'#efc35d':'#7e80a7','#302645',1);
        }
      },
    };
  },
};
export default moon;

const paths = new Map<string,Path2D>();
function paint(c:Ink, d:string, fill:string|CanvasGradient, stroke?:string, width=1.7) {
  let p=paths.get(d);
  if(!p){p=new Path2D(d);paths.set(d,p);}
  c.fillStyle=fill;c.fill(p);
  if(stroke){c.lineWidth=width;c.strokeStyle=stroke;c.stroke(p);}
}

function orbit(c: Ink){
  c.save();c.translate(cx,cy);
  for(const [offset,line,color] of [[0,14,'#10183983'],[0,4,'#e8dcad'],[-8,1,'#b5b8ed'],[8,1.4,'#d0bd91']] as const){
    c.beginPath();c.arc(0,0,rim+offset,0,tau);c.lineWidth=line;c.strokeStyle=color;c.stroke();
  }
  for(let n=0;n<24;n++){
    c.rotate(tau/24);
    if(n%3===0){
      paint(c,'M0 178L8 189 0 201 -8 189Z','#2e2d59','#fff0b1',2);
      glint(c,0,rim,7);
    }else{
      paint(c,'M-15 189Q-1 185 5 199Q-7 198 -15 189M12 188Q2 189 -4 180Q6 179 12 188','#e7d3a0');
    }
  }
  c.restore();
}
function flower(c:Ink,aim:number,left:number,span:number,open:boolean,t:number,nest:number) {
  const bloom=clamp((span+90-left)/90,0,1);
  c.save();c.translate(px(aim),py(aim));c.rotate(aim);
  glow(c,0,0,open?93:69,open?'#fff89edc':'#ef7128ba');
  const edge=42+nest*17;
  c.lineWidth=5;c.strokeStyle='#442335';
  c.beginPath();c.arc(0,0,edge,0,tau);c.stroke();
  c.strokeStyle=open?'#fdffb9':'#ffd157';
  c.beginPath();c.arc(0,0,edge,-Math.PI/2,-Math.PI/2+(open?tau:tau*bloom));c.stroke();
  c.rotate(t*.009);
  for(let i=0;i<8;i++){
    c.rotate(tau/8);c.save();c.translate(11+nest*17,0);c.scale(.45+.55*bloom,1+nest*.3);
    paint(c,'M0 0Q14 -18 31 0Q17 14 0 0','#f9a83b','#592235',2.5);
    paint(c,'M0 0Q14 -16 30 0L11 -2Z',open?'#fffed4':'#ffe894');
    c.restore();
  }
  circle(c,0,0,15,'#83352a','#ffe49d',3);glint(c,0,0,14);
  if(open){
    c.beginPath();c.arc(0,0,edge+Math.abs(left)/span*30,0,tau);
    c.strokeStyle=left>11?'#fff7bfc5':'#fbffff';c.lineWidth=5;c.stroke();
    for(let i=0;i<8;i++){c.rotate(tau/8);glint(c,edge+11,0,11);}
  }
  c.restore();
}
function crescent(c:Ink,angle:number,t:number,cooling:boolean,nest:number){
  c.save();c.translate(cx,cy);
  for(let i=0;i<3;i++){
    const color=['#77c8f780','#c9aff5cd','#c6fffbcc'][i];
    c.beginPath();
    for(let j=0;j<=23;j++){
      const a=angle-j*.027-i*.009;
      const r=rim+Math.sin(j*.28+t*.04+i*2)*(10-j*.32);
      const x=Math.cos(a)*r, y=Math.sin(a)*r;
      if(!j)c.moveTo(x,y);else c.lineTo(x,y);
    }
    c.strokeStyle=color;c.lineWidth=6-i*2;c.stroke();
  }
  c.restore();
  c.save();c.translate(px(angle),py(angle));
  c.scale(1-nest*.2,1-nest*.2);
  glow(c,0,0,63,cooling?'#7b72a999':'#79dff9cf');
  c.rotate(-.55+Math.sin(t*.03)*.11);
  const gold=c.createLinearGradient(0,-28,0,38);
  gold.addColorStop(0,'#fff8d1');gold.addColorStop(.64,cooling?'#b2b5dc':'#ccffff');gold.addColorStop(1,'#5799d5');
  paint(c,'M-14 -33C-41 -24 -47 16 -15 31C12 43 40 20 35 -7C28 13 9 18 -8 9C-23 0 -22 -18 -14 -33Z',gold,'#1c2854',4);
  paint(c,'M-14 -33C-37 -17 -33 23 -7 26C12 30 28 17 35 -7C28 13 9 18 -8 9C-23 0 -22 -18 -14 -33Z',cooling?'#c8b7da':'#ffffdc');
  glint(c,10,-12,10+nest*4,nest?'#ffefa7':'#96f7ff');
  glint(c,-31,2,7,'#fff');
  c.restore();
}
function thorn(c:Ink,angle:number,r:number,bounced=false,gold=false){
  c.save();c.translate(px(angle,r),py(angle,r));c.rotate(bounced?angle+Math.PI:angle);
  glow(c,0,0,36,gold?'#ffc041':'#ff433dde');
  paint(c,'M-12 0L17 -13 10 -3 39 -3 50 -11 68 -9 56 0 68 9 50 11 39 3 10 3 17 13Z',gold?'#f1a335':'#802436',gold?'#fffacc':'#ffd6a0',2.5);
  paint(c,'M-12 0L17 -13 9 0Z M37 0L52 -9 62 -8 54 0Z M39 0L52 9 62 8 54 0Z',gold?'#fffde5':'#ff6045');
  c.restore();
}
function spray(c:Ink,x:number,y:number,f:number,col:string){
  for(let i=0;i<23;i++){
    const a=i*2.38,r=(24+i*3)*Math.sin(f*2);
    glint(c,x+r*Math.cos(a),y+r*Math.sin(a)+f*f*42,(1-f)*13,col);
  }
}


function haven(c:Ink,lit:number,t:number,hurt:number){
  c.save();c.translate(cx,cy);
  glow(c,0,-20,165,'#91d6ff60');
  const rock=c.createLinearGradient(0,-5,0,88);
  rock.addColorStop(0,'#836578');rock.addColorStop(.28,'#453353');rock.addColorStop(1,'#161b3a');
  paint(c,'M-130 -3L-120 15 -114 16 -97 45 -91 36 -81 48 -69 48 -57 78 -49 56 -30 71 -21 102 -10 87 -3 108 11 76 25 65 42 77 53 48 69 57 86 33 103 38 126 -6Z',rock,'#1e1b36',4);
  paint(c,'M-124 1L-96 41 -104 14 -87 11 -63 39 -77 9 -39 18 -32 47 -47 36 -57 73 -60 41 -92 32 -113 15ZM-33 22L-19 93 -14 43 -8 58 0 17ZM7 25L8 64 29 41 46 64 49 32 66 54 62 19 108 9 104 35 126 -6Z','#726185');
  paint(c,'M-68 22L-57 57 -58 19ZM-100 7L-84 42 -77 46 -87 16ZM-19 29L-12 72 -5 23ZM17 26L2 75 27 28ZM39 20L42 53 56 17ZM66 9L64 47 76 27 91 31 104 4Z','#292746');
  paint(c,'M-129 3Q-142 -11 -109 -17Q-99 -29 -75 -24Q-53 -38 -19 -24Q43 -44 79 -26Q117 -24 121 -11Q141 -6 123 4Q15 35 -129 3Z','#256066','#183347',4);
  paint(c,'M-123 -6Q-101 -27 -55 -19Q-29 -28 63 -23Q110 -23 124 -4L97 4Q-48 18 -123 -6','#92ba88');
  // Slivers of moonlit water spilling out of the hanging gardens.
  const stream=c.createLinearGradient(0,9,0,126);
  stream.addColorStop(0,'#effff9');stream.addColorStop(.35,'#92d5f5b8');stream.addColorStop(1,'#7dbad300');
  for(const [x,y,k] of [[-77,5,.65],[23,11,1],[88,4,.43]]){
    c.save();c.translate(x,y);c.scale(k,k);
    paint(c,'M-18 -7Q0 -12 24 -7Q17 -4 11 3L19 128H-13L-9 -2Z',stream);
    for(let i=0;i<8;i++){
      const drop=(i*37+t*1.8)%114;
      c.fillStyle='#cdfff9';c.globalAlpha=1-drop/114;c.fillRect((i*9)%21-8,drop,2,16);
    }
    c.restore();
  }
  // The moon chapel and its small outlying watchtowers.
  for(const [x,y,k] of [[-67,-13,.56],[35,-12,.87],[77,-8,.51],[-30,-15,.79],[7,-13,1.05],[-47,-5,.5],[52,-3,.6]]){
    c.save();c.translate(x,y);c.scale(k,k);
    paint(c,'M-16 1L-15 -44H14L17 1Z','#a2838a','#3e345c',3);
    paint(c,'M-15 -44L-3 -42 -5 0 -16 1Z','#e7bd95');
    paint(c,'M13 -3L8 -32 -12 -39 15 -42Z','#524263');
    paint(c,'M-22 -40Q-5 -55 0 -88Q4 -57 22 -40Q0 -35 -22 -40Z','#424d87','#211b43',3);
    paint(c,'M-19 -41Q-4 -54 0 -88L-3 -40Z','#8ba0c0');
    paint(c,'M0 -84L1 -47 23 -40 3 -39 -18 -40 -4 -44Z','#cca073');
    if(k>1){
      paint(c,'M1 -93Q14 -98 25 -91Q19 -91 23 -84Q8 -90 1 -85Z','#b75165','#edc280');
      glint(c,0,-95,12);
    }else circle(c,0,-87,4,'#fde099');
    for(let i=0;i<2;i++){
      c.save();c.translate(i*14-9,0);
      glow(c,0,-19,17,'#ffa242d4');
      paint(c,'M-3 -12L-3 -23Q0 -31 3 -23L3 -12Z','#ffed96','#82523c',1.4);
      c.restore();
    }
    c.restore();
  }
  for(let j=0;j<17;j++){
    const x=j*14-112;
    const y=2-x*x*.00078;
    const top=y-(1-Math.cos(j*15))*17;
    const cedar=j%3===0;
    c.save();c.translate(x,top);
    if(cedar){
      paint(c,'M0 -30L-8 -7 -5 -8 -12 9 -7 8 -19 24 16 24 6 5 11 6 4 -9 7 -7Z','#173c48');
      paint(c,'M0 -30L-8 -7 -5 -8 -12 9 -7 8 -16 21 1 10 -1 -1Z','#388079');
    }else{
      c.fillStyle='#302741';c.fillRect(-2,0,4,y-top+5);
      circle(c,0,0,12,'#543770');circle(c,-4,-5,10,'#865087');
      circle(c,-7,-8,6,'#d18bad');circle(c,4,-11,4,'#ac76b8');
    }
    c.restore();
  }
  // Keep the five warm lanterns on a clear silhouette even at phone size.
  paint(c,'M-105 -4Q0 32 105 -4L95 12Q0 43 -95 12Z','#282741','#d7b382',2.5);
  for(let i=0;i<lamps;i++){
    const x=i*47-94, y=28-x*x*.0017;
    const on=i<lit;
    c.save();c.translate(x,y);
    if(on)glow(c,0,0,43+Math.sin(t*.07+i*2.5)*3,'#ffab35e8');
    paint(c,'M0 -24L16 -10 12 10 5 16 0 24 -6 16 -12 10 -16 -10Z','#4d3043',on?'#ffc779':'#918eb7',2.4);
    paint(c,'M-11 -8L0 -13 11 -8 9 8 0 13 -9 8Z',on?'#ff9d26':'#29264a');
    if(on){
      paint(c,'M0 -13Q-10 4 -3 10Q2 15 6 6Q7 0 0 -13Z','#fff7c7');
      glint(c,-3,2,9,'#fff');
    }
    c.restore();
  }
  if(hurt>0 && hurt<29)glow(c,0,0,148,'#ee653980');
  c.restore();
}
