import type { Game, Ink } from './game.ts';
import { circle, glint, glow, label, tau } from './ink.ts';

const vigils=[
  { name:'Dusk', tell:'left curl', hint:'One flame leans left and dances against the others.' },
  { name:'Midnight', tell:'split flame', hint:'Two tongues of fire share the liar’s wick.' },
  { name:'Dawn', tell:'moon seal', hint:'Look below the glass for a crescent among the suns.' },
];
const span=15*60, cleanse=4*60, reveal=35;
const xAt=(n:number)=>110+n%3*190;
const yAt=(n:number)=>n<3?184:429;
const slots=[0,1,2,3,4,5];
interface Slip { watch:number; falseAt:number; mistake:number }

const flame:Game={
  goal:'Each group of lanterns hides one liar. Tap once to choose, twice to snuff the false flame.',
  help:[
    'One of six lamps lies. At dusk it curls left. At midnight it splits in two. At dawn its seal bears a crescent.',
    'Tap twice or choose with the arrows and press Space. A mistake costs a light and one second. Cleanse saves the group for four seconds.',
    'Every group saved earns 100 per true light left, plus one for snuffing the liar yourself. Keep 25, 60 or 100 lights for stars.',
  ],
  controls:[
    {id:'prev',label:'Prev',codes:['ArrowLeft','ArrowUp','KeyA']},
    {id:'next',label:'Next',codes:['ArrowRight','ArrowDown','KeyD']},
    {id:'snuff',label:'Snuff',codes:['Space','Enter']},
    {id:'cleanse',label:'Cleanse',codes:['KeyC']},
  ],
  create(h) {
    // Reuse the brass and glass between all six lamps. Only the wicks,
    // fire and drifting embers need repainting every frame.
    const lamps=new Map<number,HTMLCanvasElement>();
    function lamp(c:Ink,tell:number,time:number,out:boolean) {
      const pulse=Math.sin(time*.13)*(tell===0?-1:1);
      if(!out)glow(c,0,-6,115+pulse*6,'#fc802f8a');
      const key=Number(tell===2)+Number(out)*2;
      let tile=lamps.get(key);
      if (!tile) {
        tile=document.createElement('canvas');
        tile.width=320; tile.height=448;
        const layer=tile.getContext('2d')!;
        layer.setTransform(2,0,0,2,160,248);
        brassLamp(layer,tell===2,out);
        lamps.set(key,tile);
      }
      c.drawImage(tile,-80,-124,160,224);
      if(out)return;
      for(let i=0;i<6;i++){
        const dy=(i*31+time*.52)%82;
        circle(c,Math.sin(i*3.8+time*.03)*35,36-dy,1.8,'#ffe191ac');
      }
      c.save(); c.translate(0,33);c.scale(tell===0?-1:1,1+pulse*.055);
      fire(c,tell===1,time);
      c.restore();
    }
    // Compare like for like even if the last player reached a different number of groups.
    const deck=vigils.map(()=>h.random()).map(seed=>{
      const choices=[Math.floor(seed*6)];
      for(let i=1;i<=Math.ceil(span/reveal);i++){
        choices.push((choices[i-1]+1+Math.floor(h.random()*5))%6);
      }
      return choices;
    });
    let watch=0,group=0,tick=0,left=span,selected=-1,lights=0,banished=0;
    let wait=0,finish=false,miss=-1,slip:Slip|undefined;
    let phase:'seek'|'snuffed'|'washed'|'wrong'|'change'='seek';
    const dark=new Set<number>();
    const target=()=>deck[watch][group];
    const canCleanse=()=>left>=cleanse && phase==='seek';
    const stars=()=>lights>=100?3:lights>=60?2:lights>=25?1:0;
    function cleanSlate(){
      dark.clear();selected=miss=-1;
    }
    function nextVigil(){
      if(watch===2){
        finish=true;selected=-1;
        h.sound(stars()>=2?'great':'step');
        return;
      }
      cleanSlate();watch++;group=0;left=span;phase='change';wait=70;h.sound('warn');
    }
    function answer(wash:boolean){
      if(wash ? !canCleanse() : selected<0)return;
      if(!wash && selected!==target()){
        slip??={watch,falseAt:target(),mistake:selected};
        dark.add(selected);miss=selected;selected=-1;
        left=Math.max(0,left-60);wait=24;phase='wrong';h.sound('miss');
        return;
      }
      const before=stars();
      lights+=5-dark.size;
      if(wash)left-=cleanse;
      else banished++;
      phase=wash?'washed':'snuffed';wait=reveal;
      h.sound(stars()>before?'great':wash?'step':'good');
    }
    function hint(){
      if(finish) {
        if(slip)return 'First slip. You chose the cross. The star marks the '+vigils[slip.watch].tell+'.';
        if(!lights)return 'Find the odd flame. Tap it twice to snuff it.';
        return 'A faultless vigil. '+lights+' true lights are guiding the Hold home.';
      }
      if(phase==='wrong')return 'An honest light. One second lost. Keep looking.';
      if(phase==='washed')return 'The keeper cleanses the ward. Four seconds spent.';
      if(phase==='snuffed')return 'The liar is out. '+(5-dark.size)+' true lights saved.';
      if(selected>=0)return 'Tap again or choose Snuff. Touch another lamp to switch.';
      return watch===0 && group===0?'Find the left curl. Tap twice to snuff, or cleanse for 4s.':vigils[watch].hint;
    }
    return {
      input(e){
        if(finish)return;
        if(phase==='change'&&wait<55&&(e.kind==='press'||e.kind==='down')){
          phase='seek';wait=0;
        }
        if(wait)return;
        if(e.kind==='press'){
          if(e.key==='cleanse')answer(true);
          else if(e.key==='snuff')answer(false);
          else {
            const direction=e.key==='prev'?-1:1;
            if(selected<0)selected=direction>0?-1:0;
            do {selected=(selected+direction+6)%6;} while(dark.has(selected));
            h.sound('pluck');
          }
        } else if(e.kind==='down'){
          const hit=slots.find(i=>Math.abs(xAt(i)-e.x)<=90 && Math.abs(yAt(i)-e.y)<=117);
          if(hit===undefined||dark.has(hit))return;
          if(selected===hit)answer(false);
          else {selected=hit;h.sound('pluck');}
        }
      },
      step(){
        if(finish)return;
        tick++;
        if(wait){
          if(phase!=='change')left=Math.max(0,left-1);
          if(--wait)return;
          if(left<=0){nextVigil();return;}
          if(phase==='snuffed'||phase==='washed'){cleanSlate();group++;}
          phase='seek';return;
        }
        if(--left===0)nextVigil();
      },
      read(){
        const ready=phase==='change'&&wait<55;
        const disabled=wait&&!ready||finish?['prev','next','snuff','cleanse']:[
          ...(selected<0?['snuff']:[]),...(ready||canCleanse()?[]:['cleanse']),
        ];
        return {score:lights*100+banished,stars:stars(),done:finish,tip:hint(),
          detail:lights+' lights · '+banished+' snuffed', disabled,
          echo:selected<0?undefined:[xAt(selected),yAt(selected)]};
      },
      draw(c){
        const review=finish?slip:undefined;
        const stage=review?.watch??watch, liar=review?.falseAt??target();
        const tell=vigils[stage].tell;
        const theme=stage===0?'#ffe0a0':stage===1?'#c3dbff':'#ffbd96';
        const title=review?'First slip · '+tell:finish?(lights?'The ward is safe':'Dawn breaks'):
          phase==='change'?vigils[stage].name+' · '+tell:
          phase==='wrong'?'Honest flame!  −1s':phase==='washed'?'Cleansed  −4s':
          phase==='snuffed'?'Liar snuffed':'Find the '+tell;
        const time=h.reduced?0:tick;
        const tint=c.createLinearGradient(0,0,0,600);
        tint.addColorStop(0,'#0e1025ec');tint.addColorStop(.18,'#0d132834');
        tint.addColorStop(.78,'#0d13281e');tint.addColorStop(1,'#070917df');
        c.fillStyle=tint;c.fillRect(0,0,600,600);
        for(const y of [69,314]){
          c.beginPath();c.moveTo(0,y+3);c.quadraticCurveTo(300,y-9,600,y+3);
          c.strokeStyle='#271429';c.lineWidth=8;c.stroke();
          c.strokeStyle='#ca975c';c.lineWidth=2;c.stroke();
        }
        for(const i of slots){
          const x=xAt(i), y=yAt(i);
          c.save();c.translate(x,y);
          const right=review?i===liar:!finish&&(phase==='snuffed'||phase==='washed')&&i===liar;
          const wrong=review?review.mistake===i:phase==='wrong'&&miss===i;
          const chosen=i===selected&&phase==='seek'&&!finish;
          const out=!review&&(dark.has(i)||right);
          const accent=wrong?'#ff9384':right?'#bcffe3':'#ffebad';
          if(chosen||right||wrong)focus(c,accent);
          c.save();
          if(!h.reduced&&!review&&(wrong||right)){
            // Let the glass swing about the hook, leaving the seal legible.
            const f=1-wait/(wrong?24:reveal);
            c.translate(0,-112);c.rotate((wrong?-.12:.08)*Math.sin(f*tau)*(1-f));c.translate(0,112);
          }
          lamp(c,i===liar&&(review||!finish||!lights)?stage:-1,time,out);
          c.restore();
          if(right||wrong){
            c.save();
            if(review){c.translate(-57,-73);c.scale(.8,.8);}
            seal(c,wrong,accent);c.restore();
          }
          if(!review&&!h.reduced&&(right||phase==='washed')){
            const p=1-wait/reveal;
            if(right){
              // The last wisp of the liar's flame escapes through the crown.
              c.save();c.globalAlpha=Math.sin(p*Math.PI);
              c.beginPath();c.moveTo(0,-23-68*p);
              c.bezierCurveTo(-46,-59-49*p,32,-79-42*p,8,-85-40*p);
              c.lineCap='round';c.lineWidth=12;c.strokeStyle='#aaffde64';c.stroke();
              c.lineWidth=3;c.strokeStyle='#e5fff4';c.stroke();
              glint(c,8,-85-40*p,10,'#e5fff4');c.restore();
            }
            for(let k=0;k<12;k++){
              const a=tau*k/12,r=20+78*p;
              glint(c,Math.cos(a)*r,Math.sin(a)*r-p*24,10-9*p,'#dffff2');
            }
          }
          c.restore();
        }
        label(c,title,300,34,36,phase==='wrong'&&!finish?'#ffae92':theme,530);
        for(let i=0;i<3;i++){
          const x=239+i*61;
          if(i===stage)glow(c,x,571,31,theme+'8a');
          circle(c,x,571,13,i===stage?theme:'#161422',i<=stage?theme:'#947259',2);
          glint(c,x,571,10,i===stage?'#37252b':i<stage?theme:'#967057');
        }
        label(c,vigils[stage].name,102,572,30,theme,168);
        label(c,finish?lights+' lights':Math.ceil(left/60)+'s',500,572,31,
          left<=240&&!finish?'#ff9b7c':theme,175);
        c.fillStyle='#413039';c.fillRect(23,594,554,6);
        c.fillStyle=left<=240?'#fd8b69':theme;c.fillRect(23,594,554*left/span,6);
      },
    };
  },
};
export default flame;

function brass(c:Ink,width:number){
  const g=c.createLinearGradient(-width,0,width,0);
  g.addColorStop(0,'#693728'); g.addColorStop(.13,'#e4a14a'); g.addColorStop(.29,'#fff1a2');
  g.addColorStop(.42,'#d98c3c'); g.addColorStop(.72,'#a4502c'); g.addColorStop(.9,'#f1b85a');g.addColorStop(1,'#743824');
  return g;
}

function focus(c:Ink,color:string) {
  glow(c,0,0,137,color+'99');
  c.beginPath(); c.roundRect(-84,-104,168,208,56);
  c.fillStyle='#2114259c';c.fill();
  c.lineWidth=10; c.strokeStyle='#271828';c.stroke();
  c.lineWidth=5;c.strokeStyle=color;c.stroke();
  for(const x of [-84,84]){
    circle(c,x,0,10,'#28132a',color,3);
    glint(c,x,0,8,color);
  }
}

function seal(c:Ink,wrong:boolean,color:string){
  circle(c,0,-2,32,'#231426ec',color,3);
  if(wrong){
    c.beginPath();c.moveTo(-13,-15);c.lineTo(13,11);c.moveTo(-13,11);c.lineTo(13,-15);
    c.lineWidth=8;c.lineCap='round';c.strokeStyle=color;c.stroke();
  }else glint(c,0,-2,30,color);
}

function brassLamp(c:Ink,moon:boolean,out:boolean){
  const gold=brass(c,62);
  c.lineJoin='round';c.lineCap='round';
  // The wire loop and two curved side handles sit behind blown glass.
  c.beginPath();c.moveTo(0,-119);c.lineTo(0,-99);
  c.lineWidth=7;c.strokeStyle='#281822';c.stroke();
  c.lineWidth=3;c.strokeStyle='#f6bf74';c.stroke();
  circle(c,0,-93,11,'#201830','#472026',7);
  circle(c,0,-93,11,'#0000','#e9b35f',3);
  for(const side of [-1,1]){
    c.save();c.scale(side,1);
    c.beginPath();c.moveTo(44,-53);c.bezierCurveTo(88,-51,51,43,42,52);
    c.lineWidth=10;c.strokeStyle='#2f1624';c.stroke();
    c.lineWidth=5;c.strokeStyle='#ac592f';c.stroke();
    c.lineWidth=2;c.strokeStyle='#ffce74';c.stroke();
    c.restore();
  }
  c.beginPath();c.moveTo(-46,-59);c.quadraticCurveTo(-64,0,-39,53);
  c.quadraticCurveTo(0,66,39,53);c.quadraticCurveTo(64,0,46,-59);c.closePath();
  const shade=c.createRadialGradient(0,10,6,0,1,71);
  shade.addColorStop(0,out?'#252336':'#f6ad44');shade.addColorStop(.57,out?'#1b1c31':'#af3e18');
  shade.addColorStop(.83,out?'#112231':'#58242a');shade.addColorStop(1,'#190e20');
  c.strokeStyle='#341828';c.lineWidth=8;c.stroke(); c.fillStyle=shade;c.fill();
  c.strokeStyle=gold;c.lineWidth=2.5;c.stroke();
  c.save();
  c.clip();
  if(!out)glow(c,0,0,63,'#ffce4580');
  c.beginPath();c.moveTo(-41,-32);c.quadraticCurveTo(-48,-13,-40,12);
  c.moveTo(44,-14);c.quadraticCurveTo(44,7,38,20);
  c.strokeStyle='#fffad658';c.lineWidth=4;c.stroke();
  c.restore();
  c.beginPath();c.moveTo(-14,44);c.lineTo(-9,35);c.lineTo(9,35);c.lineTo(14,44);
  c.lineWidth=3;c.strokeStyle='#3f1e26';c.stroke();c.fillStyle=gold;c.fill();
  c.beginPath();c.moveTo(0,35);c.lineTo(1,28);c.lineWidth=3;c.stroke();
  // A patinated pagoda roof over two gilt collars.
  c.beginPath();c.moveTo(-64,-54);c.quadraticCurveTo(-35,-56,0,-89);
  c.quadraticCurveTo(36,-56,64,-54);c.quadraticCurveTo(0,-38,-64,-54);
  c.lineWidth=7;c.strokeStyle='#281723';c.stroke();c.fillStyle='#195258';c.fill();
  c.strokeStyle=gold;c.lineWidth=3;c.stroke();
  c.beginPath();c.moveTo(-31,-54);c.lineTo(0,-87);c.lineTo(30,-54);
  c.fillStyle='#852f23';c.fill();c.lineWidth=2;c.stroke();
  circle(c,0,-77,8,'#f7b957','#602a25');
  glint(c,0,-65,9);
  for(const side of [-1,1]){
    circle(c,side*59,-53,6,'#ffc779','#50222d');
    glint(c,side*24,-60,5,'#ffcc72');
  }
  c.beginPath();c.roundRect(-47,43,94,17,7);c.strokeStyle='#301521';c.lineWidth=6;c.stroke();c.fillStyle=gold;c.fill();
  c.beginPath();c.moveTo(-43,55);c.quadraticCurveTo(0,66,43,55);
  c.lineWidth=2;c.strokeStyle='#ffdb82';c.stroke();
  circle(c,0,67,25,'#163445','#38182a',7);
  circle(c,0,67,25,'#163445','#ffc875',3);
  c.save();c.translate(0,67);
  if(moon){
    c.beginPath();c.moveTo(9,-17);
    c.bezierCurveTo(-22,-27,-31,22,4,19);c.quadraticCurveTo(16,17,19,7);
    c.bezierCurveTo(-3,15,-11,-9,9,-17);
    c.fillStyle='#fff2ab';c.fill();
  } else {
    c.beginPath();
    for(let i=0;i<10;i++){
      c.rotate(tau/10);c.moveTo(0,-13);c.lineTo(0,-18);
    }
    c.strokeStyle=out?'#8a7980':'#ffe49b';c.lineWidth=3.5;c.stroke();
    circle(c,0,0,9,out?'#8a7980':'#fff3b9');
  }
  c.restore();
}

/** The profile stays legible at a standstill, including with reduced motion. */
function fire(c:Ink,fork:boolean,time:number) {
  const bend=2.7*Math.sin(time*.12);
  for(let i=0;i<3;i++){
    c.save(); c.scale([1,.79,.48][i],[1,.79,.49][i]);
    c.beginPath();c.moveTo(0,1);
    if(fork){
      c.bezierCurveTo(-47,-5,-23,-50,-32,-75);
      c.quadraticCurveTo(-5,-62,0,-26);
      c.quadraticCurveTo(7,-61,32,-75);
      c.bezierCurveTo(23,-50,47,-5,0,1);
    }else {
      c.bezierCurveTo(-34,0,-38,-38,-11,-56);
      c.quadraticCurveTo(2,-66,30+bend,-74);
      c.bezierCurveTo(4,-43,36,-38,23,-13);c.quadraticCurveTo(16,0,0,1);
    }
    c.fillStyle=['#ff922a','#ffe06a','#fffcd8'][i];c.fill();c.restore();
  }
}
