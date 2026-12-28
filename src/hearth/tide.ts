import type { Game, Ink } from './game.ts';
import { circle, clamp, glint, glow, label, tau } from './ink.ts';

const voices=['Soar','Rise','Dip','Dive'];
const notes=['high crest','low crest','shallow trough','deep trough'];
const levels=[85,224,376,515];
const keys=['ArrowUp','ArrowLeft','ArrowRight','ArrowDown'];
const ids=voices.map(s=>s.toLowerCase());
const water=300, thread=312, shells=75;
const perfect=1000, grace=14;
type Response='perfect'|'late'|'miss';

const tide:Game={
  goal:'Mirror the golden wave. A high crest needs a deep dive. Touch the opposite height before the pearl reaches the golden thread.',
  help:[
    'The Siren answers from the left. Tap or drag anywhere to set her wave. Your choice holds until you change it.',
    'Use 1, 2, 3, 4 from top to bottom. Or use ↑ to soar, ← to rise, → to dip and ↓ to dive.',
    'Meet the thread together for a perfect answer and a double ripple. A late answer saves a pearl but breaks your perfect streak.',
    'Collect 7, 14 or 20 pearls for stars. Perfect answers count most, then your longest streak. Choose as the thread lights for a bonus.',
    'Missed a wave? The Siren sings back up to two for practice after your final verse.',
  ],
  controls:voices.map((label,i)=>({id:ids[i],label,codes:['Digit'+(i+1),keys[i]]})),
  create(h){
    // No repeated heights. Each verse answers its opening in reflection.
    let previous=-1;
    const verses=[4,5,6,7].map((length,verse)=>{
      const line:number[]=[];
      for(let n=0;n<length;n++){
        const value=previous<0?Math.floor(h.random()*4):(previous+1+Math.floor(h.random()*3))%4;
        const j=n-Math.ceil(length/2);
        previous=j>=0&&previous!==3-line[j]?3-line[j]:value;
        line.push(previous);
      }
      return {line,beats:[104,88,71,56][verse]};
    });
    let tick=0,verse=0,note=0,elapsed=0,rest=0,voice=-1,shine=0;
    let caught=0,clear=0,streak=0,longest=0,done=false;
    let change=-1,sung=-1,gilded=0,bonus=false;
    let result:Response|undefined;
    const pearls:Response[]=[];
    const reprise={line:[] as number[],beats:72};
    const practice=()=>verse===verses.length;
    const current=()=>practice()?reprise:verses[verse];
    const pitch=()=>current().line[note];
    const reply=()=>3-pitch();
    const count=()=>caught===1?'1 pearl':caught+' pearls';
    const length=()=>current().beats+(note===0?24:0);
    function choose(index:number){
      if(done||index<0||voice===index)return;
      voice=index;change=tick;shine=18;h.sound('pluck');
    }
    function judge(rank:Response){
      result=rank;sung=voice;
      bonus=!practice()&&rank==='perfect'&&tick-change<=16;
      h.sound(rank==='perfect'?'great':rank==='late'?'good':'miss');
      if(practice())return;
      pearls.push(rank);
      if(rank!=='miss')caught++;
      else if(reprise.line.length<2&&!reprise.line.includes(pitch()))reprise.line.push(pitch());
      if(rank==='perfect'){
        clear++;streak++;longest=Math.max(streak,longest);
      }else streak=0;
      if(bonus)gilded++;
    }
    function advance(){
      if(note+1===current().line.length){
        rest=practice()?30:72;
      }else{
        note++;elapsed=0;result=undefined;
      }
    }
    function tip(){
      if(done){
        if(clear===22)return gilded?'Your timing gilded '+gilded+' of 22 pearls.':'Wait for the thread to shine for a last-beat bonus.';
        return caught===22?'Choose a little earlier to turn a late pearl to gold.':'Sing below the high crests and above the deep troughs.';
      }
      if(rest){
        if(verse===3&&reprise.line.length&&change>=0)return 'The Siren echoes missed waves for practice. Your score is set.';
        return verse>=3?'The waters grow still.':'Breathe. The next verse comes a little faster.';
      }
      if(result==='miss')return 'For a '+notes[pitch()]+', try '+voices[reply()]+'.';
      if(verse>0 && !practice())return 'Mirror the '+notes[pitch()]+'. Meet it at the gold thread.';
      return voices[reply()]+' · Mirror the '+notes[pitch()]+(practice()?' for practice.':' by the gold thread.');
    }
    return {
      input(e){
        if(e.kind==='down'||e.kind==='move')choose(clamp(Math.floor(e.y/150),0,3));
        if(e.kind==='press')choose(ids.indexOf(e.key));
      },
      step(){
        if(done)return;
        tick++;
        if(shine)shine--;
        if(rest){
          if(!--rest){
            if(practice()||verse===3&&(!reprise.line.length||change<0))done=true;
            else {verse++;note=0;elapsed=0;result=undefined;}
          }
          return;
        }
        elapsed++;
        const delta=elapsed-length();
        if(!result&&delta>=0){
          if(delta===0&&voice===reply())judge('perfect');
          else if(delta===grace)judge(voice===reply()?'late':'miss');
        }
        if(delta===34)advance();
      },
      read(){
        return {
          // Even 22 bonus points can't overtake a longer perfect streak.
          done,score:clear*perfect+longest*25+gilded+(caught-clear),
          stars:caught>=20?3:caught>=14?2:caught>=7?1:0,
          tip:tip(),
          detail:done?clear+' perfect · '+longest+' streak':practice()?'Practice · '+(note+1)+'/'+reprise.line.length:'Verse '+(verse+1)+'/4 · '+count(),
          active:voice<0?[]:[ids[voice]],
          echo:[shells,voice<0?water:levels[voice]],
        };
      },
      draw(c){
        const t=h.reduced?0:tick;
        const p=clamp(elapsed/length(),0,1);
        const sourceY=levels[pitch()];
        const chosen=result?sung:voice;
        const myY=chosen<0?water:levels[chosen];
        const rightX=553-(553-thread)*p;
        const leftX=130+(thread-130)*p;
        const matched=result&&result!=='miss';
        const duration=elapsed-length()-(result==='late'?grace:0);
        const dissolve=matched&&!h.reduced?clamp(1-duration/15,0,1):1;
        const frost='#a2fff1',gold='#ffe29c';
        sea(c,t);
        c.save();
        if(duration>=-16&&duration<0&&!practice()){
          c.strokeStyle='#fff390';c.lineWidth=5;
          c.beginPath();c.moveTo(thread,47);c.lineTo(thread,548);c.stroke();
          glint(c,thread,sourceY,26,'#fff6cd');
        }
        if(!rest&&!done){
          if(result)c.globalAlpha=clamp((34-duration)/15,0,1);
          const waveY=water+(sourceY-water)*dissolve;
          const songY=water+(myY-water)*dissolve;
          if(chosen>=0)wave(c,leftX,songY,1,t,frost);
          wave(c,rightX,waveY,-1,t,gold);
          if(!matched){
            pearl(c,rightX,waveY,16,gold);
            if(chosen>=0)pearl(c,leftX,songY,14,frost);
          }
        }
        c.restore();
        c.save();
        c.translate(thread,water);
        const hit=matched&&duration<24;
        if(hit)glow(c,0,0,90,gold);
        glint(c,0,0,hit?28:15,gold);
        c.restore();
        if(voice>=0&&!result){
          c.save();c.globalAlpha=.7;
          c.beginPath();c.moveTo(119,myY);c.lineTo(leftX,myY);c.strokeStyle=frost;c.lineWidth=2;c.stroke();
          c.restore();
        }
        for(let i=0;i<4;i++) {
          const selected=i===voice;
          const guide=i===reply()&&!rest&&!result&&(verse===0||practice());
          shell(c,i,selected,guide,selected&&!h.reduced?shine:0);
        }
        if(result){
          const age=duration;
          if(matched){
            ripple(c,age,h.reduced);
            if(result==='perfect')ripple(c,age-8,h.reduced);
          }
          label(c,bonus?'Gilded! +1':result==='perfect'?'Perfect':result==='late'?'Saved!':'Try '+voices[reply()],thread,265,34,result==='miss'?'#ffb48d':gold,291);
        }
        if(rest&&!done)label(c,verse<3?'Verse '+(verse+2):verse===3&&change>=0&&reprise.line.length?'Practice':count(),thread,348,29);
        const flight=result==='late'?duration/(34-grace):duration/34;
        strand(c,pearls,current().line.length,note,elapsed/length(),
          matched&&!h.reduced&&!practice()&&!rest?flight:1);
      },
    };
  },
};
export default tide;


function pearl(c:Ink,x:number,y:number,r:number,colour:string){
  const gleam=c.createRadialGradient(x-r*.35,y-r*.4,1,x,y,r);
  gleam.addColorStop(0,'#fff');gleam.addColorStop(.28,'#fffbe9');
  gleam.addColorStop(.68,colour);gleam.addColorStop(.92,'#ab714a');gleam.addColorStop(1,'#ffeebd');
  c.beginPath();c.arc(x,y,r,0,tau);
  c.strokeStyle='#173746';c.lineWidth=4;c.stroke();c.fillStyle=gleam;c.fill();
  glint(c,x-r*.5,y-r*.52,r*.48,'#fff');
}

function sea(c:Ink,t:number){
  c.save();
  const deep=c.createLinearGradient(0,0,0,600);
  deep.addColorStop(0,'#21192885');deep.addColorStop(.4,'#342f4333');
  deep.addColorStop(.5,'#09404e77');deep.addColorStop(1,'#011c38de');
  c.fillStyle=deep;c.fillRect(0,0,600,600);
  for(let i=0;i<4;i++){
    const y=levels[i];
    c.beginPath();c.moveTo(121,y);c.lineTo(600,y);
    c.strokeStyle='#fff0bd62';c.lineWidth=1.5;c.setLineDash([3,9]);c.stroke();
    c.setLineDash([]);
  }
  // The seam between sky and water is lit by reflected sun.
  for(let i=0;i<4;i++){
    c.beginPath();c.moveTo(0,water);
    for(let x=0;x<=600;x+=9)c.lineTo(x,water+i*3+Math.sin(x*.061+t*.04+i*4)*4);
    c.strokeStyle=i===0?'#ffefc7':'#8be8e3ac';c.lineWidth=i===0?3:1.5;c.stroke();
  }
  for(let i=0;i<24;i++){
    const k=(t*.004+(i*71%24)/24)%1;
    const x=140+(i*61)%460,y=565-242*k;
    c.globalAlpha=Math.sin(k*Math.PI)*.55;
    if(i%4===0)glint(c,x,y,7,'#fff9bc');
    else circle(c,x,y,2+i%4,'#0893974d','#9ce4e7',1.5);
  }
  c.globalAlpha=1;
  const light=c.createLinearGradient(thread-15,0,thread+15,0);
  light.addColorStop(0,'#e79b4500');light.addColorStop(.5,'#f5c16d96');light.addColorStop(1,'#e79b4500');
  c.fillStyle=light;c.fillRect(thread-15,0,30,600);
  c.fillStyle='#ffdf8a';c.fillRect(thread-1.5,29,3,541);
  for(const y of [30,...levels,570]){
    glint(c,thread,y,12,'#fff6c7');
    circle(c,thread,y,2.5,'#ffb73c');
  }
  c.restore();
}

function wave(c:Ink,x:number,y:number,direction:number,t:number,colour:string){
  // Each crest rolls in on a broad foot of water and hooks back over itself.
  // The same curves upside down form the troughs.
  const depth=Math.abs(water-y);
  if(depth<5)return;
  c.save();c.translate(x,water);c.scale(direction,y<water?1:-1);
  const fill=c.createLinearGradient(0,-depth,0,0);
  fill.addColorStop(0,colour);fill.addColorStop(.17,direction===1?'#4cdad1e8':'#eda958e8');
  fill.addColorStop(.54,direction===1?'#197f9ad9':'#c57856df');
  fill.addColorStop(1,'#10445866');
  c.beginPath();c.moveTo(-160,0);
  c.bezierCurveTo(-84,-7,-69,-depth-8,-6,-depth);
  c.bezierCurveTo(12,-depth+1,29,-depth+8,32,-depth+23);
  c.bezierCurveTo(2,-depth+8,-12,-depth*.4,58,-8);
  c.lineTo(92,0);c.closePath();
  c.fillStyle=fill;c.fill();
  c.lineWidth=4;c.lineJoin='round';c.strokeStyle=colour;c.stroke();
  // Ribbons move independently inside the breaking wave.
  for(let i=0;i<4;i++){
    const a=(i*13+t)%54/54;
    c.globalAlpha=Math.sin(a*Math.PI)*.68;
    c.beginPath();c.moveTo(-118+103*a,0);
    c.quadraticCurveTo(-61+a*59,-depth*(.89-a*.33),-14-23*(1-a),-depth*(.76-a*.36));
    c.strokeStyle='#fffcd9';c.lineWidth=i%2===0?3:1.5;c.stroke();
  }
  for(let i=0;i<8;i++){
    const a=(t+7*i)%51/51;
    c.globalAlpha=.8*(1-a);
    const x1=a*(39+i*5);
    const y1=-depth+16+17*a-24*Math.sin(Math.PI*a+i*.065);
    circle(c,x1,y1,2+i%4,colour);
  }
  c.globalAlpha=1;
  c.beginPath();c.moveTo(-77,-depth*.46);
  c.bezierCurveTo(-62,-depth*.69,-28,-depth*.99,0,-depth);
  c.strokeStyle='#fffce1';c.lineWidth=3;c.stroke();
  c.restore();
}
function shell(c:Ink,index:number,selected:boolean,guide:boolean,shine:number){
  const x=shells,y=levels[index];
  const rim=selected?'#a8ffec':guide?'#ffe277':'#b9a476';
  c.save();c.translate(x,y);
  const pulse=1+.06*Math.sin(shine*Math.PI/18);
  c.scale(pulse,pulse);
  if(selected||guide)glow(c,0,0,76,selected?'#78f9da':'#ffe296');
  circle(c,0,0,43,selected?'#076869':'#142a3e',rim,selected||guide?5:2);
  c.strokeStyle=selected?'#71d4c9':'#416474';c.lineWidth=2;
  for(let i=-5;i<=5;i++){
    c.beginPath();c.moveTo(0,30);
    const a=i*.38;
    c.lineTo(Math.sin(a)*36,-Math.cos(a)*36);c.stroke();
  }
  c.save();c.scale(1,index>1?-1:1);
  c.lineCap='round';c.lineJoin='round';
  const double=index===0||index===3;
  for(const dy of double?[-14,6]:[-4]){
    c.beginPath();c.moveTo(-18,dy+8);c.lineTo(0,dy-6);c.lineTo(18,dy+8);
    c.lineWidth=10;c.strokeStyle='#0f2637';c.stroke();
    c.lineWidth=6;c.strokeStyle=guide?'#ffdf83':'#f2fbf4';c.stroke();
  }
  c.restore();
  if(guide) {
    glint(c,42,-25,15,'#fff5a3');glint(c,52,-36,7,'#fff5a3');
  }
  c.restore();
  label(c,voices[index],x,y+56,25,selected?'#abffec':'#fff4df',137);
}

function ripple(c:Ink,age:number,reduced:boolean){
  if(age<0||age>=26)return;
  const f=age/26;
  c.save();c.globalAlpha=1-f;
  const width=reduced?94:34+165*f;
  c.beginPath();c.ellipse(thread,water,width,width*.21,0,0,tau);
  c.strokeStyle='#fff5c4';c.lineWidth=3;c.stroke();
  for(let i=0;i<10;i++){
    const a=tau*i/10;
    pearl(c,thread+Math.cos(a)*width,water+Math.sin(a)*width*.21,5,'#f9fff6');
  }
  c.restore();
}
function strand(c:Ink,pearls:Response[],length:number,note:number,fraction:number,flight:number){
  // A short string of shells marks the current verse. The longer string
  // below holds every pearl actually caught on this run.
  const start=thread-21*(length-1);
  c.beginPath();c.moveTo(start,30);c.lineTo(start+42*(length-1),30);
  c.strokeStyle='#edc786';c.lineWidth=2;c.stroke();
  for(let i=0;i<length;i++){
    const px=start+i*42;
    if(i===note){
      glow(c,px,30,27,'#a4f8e8');
      c.beginPath();c.arc(px,30,16,-tau/4,tau*(Math.min(1,fraction)-.25));
      c.lineWidth=4;c.strokeStyle='#fff9ca';c.stroke();
    }
    circle(c,px,30,9,i<=note?'#ffe2a4':'#183645','#d4b582',2);
  }
  c.beginPath();c.moveTo(133,553);c.quadraticCurveTo(361,604,595,551);c.strokeStyle='#e4b576';c.lineWidth=2;c.stroke();
  for(let i=0;i<22;i++){
    const x=143+21*i,y=578-Math.pow(i-10.5,2)*.21;
    if(pearls[i]&&pearls[i]!=='miss'){
      const color=pearls[i]==='perfect'?'#ffcf70':'#a7e2fa';
      if(i===pearls.length-1&&flight<1){
        // String the pearl during the breath between notes.
        if(flight<.75){
          const f=clamp((flight-.15)/.6,0,1);
          circle(c,x,y,7,'#193344','#c6aa79',1.8);
          for(let n=2;n>=0;n--){
            const u=Math.max(0,f-.08*n);
            const px=thread+(x-thread)*u, py=water+(y-water)*u*u;
            if(n)glint(c,px,py,10-n*3,color);
            else{glow(c,px,py,31,color);pearl(c,px,py,15-6*f,color);}
          }
          continue;
        }
        glow(c,x,y,24,color);glint(c,x,y,8+(1-flight)*72,color);
      }
      pearl(c,x,y,9,color);
    }
    else circle(c,x,y,7,pearls[i]==='miss'?'#9d4147':'#193344','#c6aa79',1.8);
  }
}
