import type { Game, Ink } from './game.ts';
import { clamp, circle, glow, glint, label, tau } from './ink.ts';

const herbs = ['Root', 'Mint', 'Berry'];
const dyes = ['#ffc450', '#66ecad', '#d492ff'];
const places = ['left', 'middle', 'right'];
const station = (i: number) => 104 + i * 196;
type Batch = {
  recipe: number[];
  remaining: number;
  limit: number;
  served: boolean;
  spoilt: boolean;
  burst: number;
  points: number;
};
const waiting = (b: Batch) => !b.served && !b.spoilt;
const match = (b: Batch, v: number[]) => waiting(b) && v.every((u,i) => b.recipe[i] === u);

const simmer: Game = {
  goal: 'Read a kettle’s recipe from left to right. Tap the herbs in order, then the kettle to send Pip flying before it boils over.',
  help: [
    'Help Pip brew wildroot at the Dawn Cauldron. Start with any kettle. The gold arrow points to the one with least time left.',
    'Mix with 1, 2 and 3 or tap the shelf. Space pours a finished blend or empties a partial one. A wrong herb costs a little time.',
    'Serve three kettles each morning for three mornings. A fast, first-try draught earns a bonus. Serve two, five or eight to earn stars.',
  ],
  controls: [
    {id:'root', label:'Root', codes:['Digit1','KeyA']},
    {id:'mint', label:'Mint', codes:['Digit2','KeyS']},
    {id:'berry', label:'Berry', codes:['Digit3','KeyD']},
    {id:'pour', label:'Pour', codes:['Space','Enter']},
  ],
  create(h) {
    // Draw all recipes before a single action. Feeding the kettles in a different
    // order never changes tomorrow’s requests or the time they are given.
    function shuffled() {
      const a = [0,1,2];
      for (let i=2; i; i--) {
        const k = Math.floor(h.random() * (i+1));
        [a[i],a[k]]=[a[k],a[i]];
      }
      return a;
    }
    const mornings = Array.from({length:3}, (_,round) => {
      const heat = shuffled(), first = shuffled(), last = shuffled();
      return first.map((start,i): Batch => {
        const recipe = [start];
        for (let j=0; j<round; j++) recipe.push(Math.floor(h.random()*3));
        recipe.push(last[i]);
        const limit = (10 + heat[i]*5 - round*1.5) * 60;
        return {recipe, remaining:limit, limit, served:false, spoilt:false, burst:0, points:0};
      });
    });
    let tick=0, day=0, score=0, served=0, clean=0, mess=false, rest=0, done=false;
    let wait=0, blunder=0, flash=0, pick=-1, poured=-1, last=0;
    let tip='', answer='';
    let blend: number[]=[];
    let hover: [number, number]=[90,347];
    const flight=34;
    const slots=()=>mornings[day];
    function priority() {
      let target=-1;
      slots().forEach((b,i)=>{
        if(match(b, blend) && (target<0 || b.remaining<slots()[target].remaining))target=i;
      });
      return target;
    }
    function full() { return blend.length===2+day; }
    function warn(text:string) {
      mess=true;
      tip=text;wait=82;blunder=16;h.sound('miss');
    }
    function mix(u:number) {
      if (full()) { tip='The flask is full. Touch the glowing kettle or Pour.';wait=80;return; }
      pick=u;flash=17;
      if (!slots().some(b=>match(b,[...blend,u]))) {
        warn('Try '+herbs[slots()[priority()].recipe[blend.length]]+' next. Your other herbs are safe.');
        last=12;
        return;
      }
      blend.push(u);wait=0;
      h.sound(full()?'good':'pluck');
    }
    function pour(i:number) {
      if(i<0 || !waiting(slots()[i]))return;
      const b=slots()[i];
      if (!full()) {
        tip='For the '+places[i]+' kettle, mix '+b.recipe.map(u=>herbs[u]).join(' · ')+'.';
        wait=90;h.sound('step');
        return;
      }
      if(!match(b,blend)) {
        warn('That brew belongs at the '+places[priority()]+' kettle.');
        return;
      }
      poured=i;
      b.served=true;
      b.burst=flight+38;
      const nimble=Math.floor(b.remaining/b.limit*60);
      const points=300+nimble+(mess?0:30);
      score+=points;served++;
      if(!mess)clean++;
      b.points=points;
      tip='Pip brings the draught home!';wait=flight;
      blend=[]; mess=false; last=flight;h.sound('pluck');
    }
    function guidance() {
      if(done) {
        if(served===9)return clean===9?'Nine perfect draughts. Pip curls up by the warm coals.':'All nine fed! Follow the recipe marks for a clean bonus.';
        return 'Start with the shortest time. Pip can only carry one brew.';
      }
      if(rest) return answer;
      if(wait) return tip;
      const target=priority();
      if(target<0)return 'The last of the embers dance.';
      if(full())return 'Tap the '+places[target]+' kettle or Pour to send Pip.';
      if(blend.length>0)return 'Next for the '+places[target]+' kettle · '+herbs[slots()[target].recipe[blend.length]];
      return 'Mix '+slots()[target].recipe.map(u=>herbs[u]).join(' · ')+' for the '+places[target]+' kettle.';
    }
    return {
      input(e) {
        if(done||rest||last||!(e.kind==='down'||e.kind==='press'))return;
        if(e.kind==='down') {
          if(e.y<260) {pour(clamp(Math.floor(e.x/200),0,2));return;}
          if(e.y>=417) {mix(clamp(Math.floor(e.x/200),0,2));return;}
          if(e.x<128||e.x>521)return;
        }
        const u=herbs.findIndex(v=>v.toLowerCase()===e.key);
        if(u>=0){mix(u);return;}
        if(full())pour(priority());
        else if(blend.length){blend=[];wait=0;flash=0;h.sound('step');}
      },
      step() {
        if(done)return;
        tick++;
        if(wait)wait--;
        if(blunder)blunder--;
        if(flash)flash--;
        if(last)last--;
        for(const b of slots())if(b.burst)b.burst--;
        if(rest){
          if(!--rest) {
            if(day===2)done=true;
            else {day++;poured=-1;wait=0;mess=false;}
          }
          return;
        }
        for(const [i,b] of slots().entries()) {
          if(!waiting(b))continue;
          if(!--b.remaining) {
            b.spoilt=true;b.burst=38;
            if(match({...b,spoilt:false},blend)){blend=[];flash=0;mess=false;}
            tip='The '+places[i]+' kettle boiled over. Watch the clock.';
            wait=78;h.sound('miss');
          } else if (b.remaining===180)h.sound('warn');
        }
        const progress=poured<0?0:clamp(1-(slots()[poured].burst-38)/flight,0,1);
        if(poured>=0&&slots()[poured].burst===38)h.sound('great');
        const t=progress>0?Math.sin(progress*Math.PI):0;
        hover=[90+(station(poured)-90)*t,347-97*t];
        if(!last&&!slots().some(waiting)) {
          const count=slots().filter(b=>b.served).length;
          answer=count===3?'Every kettle sings!':'Pip served '+count+' of three.';
          rest=68;
        }
      },
      read(){
        return {
          done,score, stars:served>=8?3:served>=5?2:served>=2?1:0,echo:hover,
          detail: done? served+' served · '+clean+' clean':'Dawn '+(day+1)+'/3 · '+served+' served',
          tip:guidance(),
          active:full()?['pour']:flash?[herbs[pick].toLowerCase()]:[],
          labels:blend.length && !full()?{pour:'Empty'}:undefined,
          disabled: rest||last?['root','mint','berry','pour']:!blend.length?['pour']:[],
        };
      },
      draw(c){
        const time=h.reduced?0:tick;
        const selected=priority();
        const drape=c.createLinearGradient(0,0,0,600);
        drape.addColorStop(0,'#180d1cae');drape.addColorStop(.44,'#210c2057');drape.addColorStop(1,'#140d21ab');
        c.fillStyle=drape;c.fillRect(0,0,600,600);
        shelf(c,223,17);
        for (const [i,b] of slots().entries()) {
          const x=station(i);
          const lit=selected===i && !last;
          const ready=lit && full();
          c.save();c.translate(x,0);
          c.save();
          // Give the iron pot a little weight when the draught lands.
          if(!h.reduced&&b.served&&b.burst<=38&&b.burst>23){
            const f=(38-b.burst)/15;
            const dip=Math.sin(f*tau)*.12*(1-f);
            c.translate(0,223);c.scale(1+dip,1-dip);c.translate(0,-223);
          }
          kettle(c,b,lit,ready,time+i*41);
          c.restore();
          recipe(c,b,lit,blend);
          if(lit) {
            const yy=253+Math.sin(time*.09)*4;
            glow(c,0,yy,44,'#ffcc509f');
            path(c,'M -13 8 L 0 -6 L 13 8 L 0 3 Z',0,yy,'#ffe480','#703415',2);
          }
          if(b.burst&&b.burst<=38){
            const f=1-b.burst/38;
            c.globalAlpha=1-f*f;
            for(let k=0;k<15;k++) {
              const ang=k*4.9;
              glint(c,Math.cos(ang)*58*f,150+Math.sin(ang)*58*f-48*f,8*(1-f),b.served?'#fff8b5':'#adb4bc');
            }
            if(b.served)label(c,'+'+b.points,0,145-46*f,32,'#fff4aa');
          }
          c.restore();
        }
        const shake=blunder&&!h.reduced?Math.sin(blunder)*blunder/3:0;
        const y=340;
        c.save();c.translate(300+shake,y);
        const w=74+day*29;
        box(c,-w,-41,w*2,82,34,full()?'#124341ea':'#24111fed',full()?'#bafee4':'#c48958');
        for(let n=0;n<2+day;n++){
          const x=(n-(1+day)*.5)*58;
          circle(c,x,0,25,'#0e1025cd',full()?'#bafee4':'#9a7449',2);
          if(n<blend.length)herb(c,x,0,blend[n],.64);
          else if(n===blend.length)glint(c,x,0,9,'#eed9a0');
        }
        c.restore();
        label(c,rest?answer:full()?'Pour!':blend.length?'Tap to empty':'Your blend',300,y+60,24,full()?'#a5ffda':'#fff3db',321);
        const px=h.reduced?90:hover[0], py=h.reduced?347:hover[1]+Math.cos(time*.08)*6;
        pip(c,px,py,time,last>0);
        if(blend.length&&flash>8&&!blunder&&!h.reduced){
          const f=(17-flash)/9, source=station(pick);
          const dest=300+(blend.length-1-(1+day)*.5)*58;
          for(let n=0;n<4;n++){
            const p=Math.max(0,f-n*.09);
            glint(c,source+(dest-source)*p,453-113*p-23*Math.sin(p*Math.PI),14-n*3,dyes[pick]);
          }
        }
        if(!h.reduced&&poured>=0&&slots()[poured].burst>38){
          const f=1-(slots()[poured].burst-38)/flight;
          const x=300+(station(poured)-300)*f,y=328-203*f-104*Math.sin(f*Math.PI);
          glow(c,x,y,45,'#ffba49');circle(c,x,y,14,'#fff091','#b0743a',2);glint(c,x,y,11);
        }
        shelf(c,503,89);
        for(let i=0;i<3;i++) {
          const x=station(i),up=i===pick&&flash>0;
          const cy=500-(up&&!h.reduced?Math.sin(flash/17*Math.PI)*10:0);
          if(up)glow(c,x,cy,88,blunder?'#fa745e':dyes[i]);
          circle(c,x,cy,62,'#271929','#764327',6);
          circle(c,x,cy,56,'#382333',up?dyes[i]:'#bd8954',3);
          herb(c,x,cy,i,1.36);
          label(c,herbs[i],x,575,27);
        }
      },
    };
  },
};

export default simmer;


// A handful of woodcut stamps, with all colour tied to a shape.
const stamps=new Map<string,Path2D>();
type Paint = string | CanvasGradient;
function path(c:Ink,shape:string,x:number,y:number,fill:Paint,stroke?:string,width=2) {
  let p=stamps.get(shape);
  if(!p){p=new Path2D(shape);stamps.set(shape,p);}
  c.save();c.translate(x,y);c.fillStyle=fill;c.fill(p);
  if(stroke){c.lineWidth=width;c.lineJoin='round';c.strokeStyle=stroke;c.stroke(p);}
  c.restore();
}
function box(c:Ink,x:number,y:number,w:number,h:number,r:number,fill:Paint,line:string) {
  c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=fill;c.fill();c.lineWidth=3;c.strokeStyle=line;c.stroke();
}
function herb(c:Ink,x:number,y:number,i:number,scale:number) {
  c.save();c.translate(x,y);c.scale(scale,scale);
  if(i===0){
    path(c,'M -4 -17 Q -16 -18 -14 -34 Q -2 -31 0 -18 Q -2 -35 13 -36 Q 16 -25 6 -19 Q 19 -28 27 -20 L 6 -12Z',0,0,'#99b936','#443a18',2);
    path(c,'M -7 -19 C 21 -26 24 -7 9 10 Q 0 20 9 31 L -4 21 Q -12 28 -17 31 Q -9 18 -17 5 C -29 -12 -17 -19 -7 -19Z',0,0,'#df711f','#743316',3);
    path(c,'M -15 5 Q -21 -17 0 -17 Q 11 -19 9 -7 Q -7 -1 -5 13 L -10 20Z',0,0,'#ffcc53');
    path(c,'M 6 -7 Q 16 -6 14 -11 M -18 -4 L -8 -6 M -10 8 L -4 6',0,0,'transparent','#884022',3);
    circle(c,-8,-11,4,'#fff5ab');
  }else if(i===1) {
    for(let n=0;n<3;n++) {
      c.save();c.translate(0,15);c.rotate((n-1)*.9);
      c.scale(.85,n===1?1:.76);
      path(c,'M 0 1 C -27 -14 -11 -34 0 -49 C 8 -40 27 -17 0 1Z',0,0,'#2eb795','#176452',3);
      path(c,'M 0 1 C -27 -14 -11 -34 0 -49 L -1 -11Z',0,0,'#a8f8b4');
      path(c,'M 0 2 L 0 -33 M 0 -18 L -9 -26 M 0 -9 L 9 -18',0,0,'transparent','#2b6f50',3);
      c.restore();
    }
    path(c,'M 1 11 L -6 30',0,0,'transparent','#a8f8b4',5);
  }else {
    path(c,'M 0 -15 Q -20 -12 -26 -31 Q -4 -31 0 -22 Q 6 -36 22 -31 Q 12 -14 0 -15Z',0,0,'#90bc71','#245739');
    for(const [u,v] of [[-12,-6],[12,-6],[0,14]]){
      circle(c,u,v,15,'#71388a','#411d5a',2);
      circle(c,u-2,v-4,11,'#c184f6');
      circle(c,u-5,v-8,4,'#ffedf5');
    }
  }
  c.restore();
}
function shelf(c:Ink,y:number,h:number) {
  const g=c.createLinearGradient(0,y,0,y+h);g.addColorStop(0,'#b37641');g.addColorStop(.25,'#7c4325');g.addColorStop(1,'#321623');
  c.fillStyle=g;c.fillRect(0,y,600,h);
  c.fillStyle='#d6955b';c.fillRect(0,y,600,2);
  c.fillStyle='#34151ec2';c.fillRect(0,y+h-5,600,5);
  for(let i=0;i<20;i++){
    c.beginPath();c.moveTo((i*117)%520,y+(i*13)%h);c.lineTo((i*117)%520+90,y+(i*13)%h-2);
    c.strokeStyle='#47201b87';c.lineWidth=2;c.stroke();
  }
}
function recipe(c:Ink,b:Batch,lit:boolean,blend:number[]) {
  const n=b.recipe.length;
  const rim=lit?'#ffe898':'#bf8d5e';
  box(c,-93,16,186,67,15,lit?'#4f2f27':'#21111df0',rim);
  if(!waiting(b)){
    label(c,b.served?'Served':'Boiled over',0,50,26,b.served?'#b1ffda':'#ff9886');return;
  }
  for(let i=0;i<n;i++){
    const x=(i-(n-1)*.5)*(n<4?52:43),filled=match(b,blend)&&i<blend.length;
    if(filled)circle(c,x,49,21,'#247056','#acffd5',2);
    herb(c,x,49,b.recipe[i],n===4?.61:.72);
    if(filled)path(c,'M -8 -2 L -2 5 L 10 -8',x+10,65,'transparent','#f4ffe5',4);
  }
}
function kettle(c:Ink,b:Batch,lit:boolean,ready:boolean,time:number) {
  const fire=waiting(b), urgent=b.remaining<220;
  if(fire) {
    glow(c,0,181,93,ready?'#70ffbe':lit?'#ffa21c':'#ff8222ad');
    for(let i=0;i<7;i++){
      c.save();c.translate((i-3)*16,222);
      c.scale(.72,.55+Math.sin(i*5+time*.16)*.15+(3-Math.abs(i-3))*.2);
      path(c,'M -10 0 Q -17 -15 -5 -28 Q -1 -18 2 -26 L 5 -47 Q 28 -10 10 0Z',0,0,urgent?'#ff5444':'#f9940b');
      path(c,'M -5 0 Q -7 -11 -1 -15 L 3 -9 L 6 -22 Q 14 -8 7 0Z',0,0,'#ffec6a');c.restore();
    }
  }
  const iron=c.createLinearGradient(-62,0,62,0);
  iron.addColorStop(0,'#482e31');iron.addColorStop(.2,'#9b5c37');iron.addColorStop(.4,'#513238');iron.addColorStop(.75,'#1e1621');iron.addColorStop(1,'#774333');
  for(const side of [-1,1]){
    circle(c,side*64,147,13,'#44221d','#e09f4b',5);
    c.save();c.scale(side,1);
    path(c,'M 35 198 L 48 196 Q 45 210 57 219 L 57 223 L 42 223 Z',0,0,'#4c2c2b','#24121c',3);
    path(c,'M 38 202 L 41 202 L 47 220 L 44 220 Z',0,0,fire?'#ffb645':'#c58351');
    c.restore();
    circle(c,side*41,199,9,'#552924','#321421',3);
  }
  path(c,'M -54 0 Q -88 77 0 79 Q 88 77 54 0Z',0,125,iron,lit?'#ffe69b':'#281221',4);
  const brew=b.served?'#88ffbf':b.spoilt?'#797177':ready?'#e4ffa6':urgent?'#fa8160':'#ef9d48';
  c.beginPath();c.ellipse(0,125,61,16,0,0,tau);c.fillStyle=brew;c.fill();c.lineWidth=6;c.strokeStyle='#dfa058';c.stroke();
  for(let n=0;n<5;n++) {
    const f=(time+n*33)%64/64;
    if(fire)circle(c,(n-2)*19+4*Math.sin(time*.04+n),126-32*f,2+(1-f)*5,brew,'#ffe9c5b0',1.5);
  }
  c.lineCap='round';
  c.beginPath();c.moveTo(-43,186);c.lineTo(43,186);c.lineWidth=8;c.strokeStyle='#140e1a';c.stroke();
  c.beginPath();c.moveTo(-43,186);c.lineTo(-43+86*(b.served?1:b.remaining/b.limit),186);c.lineWidth=5;c.strokeStyle=b.served?'#8effd3':urgent?'#ff7149':'#ffd87b';c.stroke();
  if(ready)glow(c,0,144,55,'#66ffe8');
  if(b.served)path(c,'M -14 1 L -4 10 L 14 -9',0,161,'transparent','#a3ffcd',6);
  else if(b.spoilt) label(c,'×',0,158,34,'#f68d7e');
  else label(c,ready?'Pour':(Math.ceil(b.remaining/60)+'s'),0,161,28,urgent?'#ffab84':'#fff6d3');
}
function pip(c:Ink,x:number,y:number,t:number,flying:boolean) {
  c.save();c.translate(x,y);c.scale(.87,.87);
  // A hatchling with a long tail, an amber eye and a pair of translucent wings.
  const rim='#1e2338';
  path(c,'M -4 25 C -10 52 -65 72 -77 22 Q -85 -6 -59 -14 C -82 19 -61 45 -30 22Z',0,0,'#39958b',rim,3);
  c.save();c.rotate(Math.cos(t*(flying?.36:.16))*.32-.24);
  path(c,'M -26 11 C -70 21 -57 -29 -75 -51 Q -15 -50 -6 4Z',0,0,'#efc579',rim,3);
  path(c,'M -19 -5 Q -50 -26 -67 -45 L -50 -16 L -57 -2Z',0,0,'#f18b4a');
  c.restore();
  path(c,'M -23 -25 Q 6 -15 30 22 C 27 53 -26 47 -45 29Z',0,0,'#409d8d',rim,3);
  path(c,'M 10 2 Q 37 23 15 36 Q 0 43 -5 12Z',0,0,'#ffdda2');
  for (const side of [-1,1])path(c,'M -8 13 Q -7 -15 -15 -28 Q 4 -25 9 15Z',10+side*18,-35,'#ebb868',rim,3);
  path(c,'M -11 -5 Q -44 -5 -54 -28 Q -26 -36 -28 -47 Q -3 -42 2 -14Z',0,0,'#3fada5',rim,3);
  path(c,'M -23 -3 Q -31 -41 13 -43 Q 40 -44 43 -22 Q 70 -15 43 7 Q -2 25 -23 -3Z',0,0,'#5dc6a8',rim,4);
  circle(c,17,-21,13,'#f6a940',rim,3);
  circle(c,20,-21,8,'#152234');circle(c,23,-24,3.5,'#fff8d8');
  circle(c,46,-13,2.7,rim);
  path(c,'M 21 -2 Q 35 7 51 -3',0,0,'transparent',rim,2);
  path(c,'M -16 6 L -27 29 L -18 27 L -8 11 Q 10 17 25 10 L 20 20 L -5 19Z',0,0,'#bd3843','#74272a');
  c.restore();
}
