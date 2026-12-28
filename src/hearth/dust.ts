import type { Game, Ink } from './game.ts';
import { clamp, circle, glint, glow, label, tau } from './ink.ts';

interface Point { x:number; y:number }
interface Jar extends Point { broken:number }
interface Mote extends Point { dx:number; dy:number; life:number }

const centre=300, floor=240, edge=226, minute=60*60, reach=25;
const charts=[
  { name:'The Coiled Wyrm', strokes:[
    [[-45,-53],[-81,-94],[-58,-150],[-11,-128],[34,-145],[85,-115],[111,-54],[96,-6],[50,36],[-28,45],[-57,85],[-27,123],[74,136],[133,93],[145,49],[160,111],[99,161],[10,185],[-101,144],[-122,66],[-65,-5],[15,-18],[46,-59],[7,-88],[-45,-53]],
    [[-81,-94],[-137,-81],[-159,-37],[-70,-27],[-45,-53]], [[-58,-150],[-93,-169],[-81,-94]], [[-101,-70],[-81,-94]],
    [[34,-145],[65,-177],[85,-115],[146,-105],[111,-54],[166,-29],[96,-6]],
  ]},
  { name:'The Moon Stag', strokes:[
    [[0,154],[-50,98],[-75,17],[-119,6],[-153,-34],[-72,-14],[-29,-43],[29,-43],[72,-14],[153,-34],[119,6],[75,17],[50,98],[0,154]],
    [[-75,17],[-29,31],[-19,88],[19,88],[29,31],[75,17]], [[-19,88],[0,108],[19,88]], [[-29,31],[0,4],[29,31]],
    ...[-1,1].flatMap(i=>[
      [[i*42,-35],[i*83,-72],[i*125,-90],[i*148,-132]], [[i*83,-72],[i*55,-122],[i*74,-170]], [[i*55,-122],[i*18,-157]],
      [[i*125,-90],[i*109,-151]],
    ]),
  ]},
  { name:'The Night Watcher', strokes:[
    [[0,-107],[-89,-161],[-112,-59],[-95,46],[-52,110],[0,126],[52,110],[95,46],[112,-59],[89,-161],[0,-107]],
    [[-52,110],[-58,159],[0,180],[58,159],[52,110]], [[-112,-59],[-169,39],[-157,92],[-95,46]], [[112,-59],[169,39],[157,92],[95,46]],
    [[-12,-32],[0,-3],[12,-32]],
    ...[-1,1].flatMap(i=>[
      [[0,-69],[i*47,-97],[i*84,-67],[i*69,-26],[i*25,-20],[0,-69]],
      [[i*43,-55],[i*48,-63],[i*54,-55],[i*43,-55]], [[i*95,46],[i*35,56],[0,28]], [[i*52,110],[i*30,92],[0,63]],
    ]),
  ]},
];

const dust:Game={
  goal:'Steer the golden beetle to uncover a lost star map in one minute. Leave the amber jars asleep.',
  help:[
    'Tap a destination or drag ahead. Hold the arrows or WASD to scuttle. Release the keys to brake.',
    'Long runs brush a wider path. Turn with a short stroke. Gold on the little map marks ground still buried.',
    'Each percent earns 10 points, then each sleeping jar earns one. Reveal 30%, 60% and 90% for stars.',
  ],
  controls:[
    {id:'left',label:'Left',codes:['ArrowLeft','KeyA']},{id:'up',label:'Up',codes:['ArrowUp','KeyW']},
    {id:'down',label:'Down',codes:['ArrowDown','KeyS']},{id:'right',label:'Right',codes:['ArrowRight','KeyD']},
  ],
  create(h) {
    const chart=charts[Math.floor(h.random()*charts.length)];
    const jars:Jar[]=[];
    for(const [n,r] of [[3,96],[5,181]]){
      const start=h.random()*tau;
      for(let i=0;i<n;i++){
        const a=start+(i+h.random()*.22)*tau/n, d=r+h.random()*26-13;
        jars.push({x:centre+Math.cos(a)*d,y:centre+Math.sin(a)*d,broken:0});
      }
    }

    // Sampling tile centres keeps the result independent of the browser's antialiasing.
    const side=96, stride=floor*2/side, start=centre-floor+stride/2;
    const buried=new Uint8Array(side*side);
    let total=0, cleared=0;
    for(let n=0;n<buried.length;n++){
      const x=start+n%side*stride, y=start+Math.floor(n/side)*stride;
      if(Math.hypot(x-centre,y-centre)<floor && jars.every(j=>Math.hypot(x-j.x,y-j.y)>17)){
        buried[n]=1;total++;
      }
    }
    const sky=layer(), sand=layer(), pot=layer(120);
    if(sky)paintSky(sky,chart,h.random);
    if(sand)paintDust(sand,h.random);
    if(pot){
      pot.setTransform(2,0,0,2,60,60);
      jar(pot,{x:0,y:0,broken:0},0,true);
    }
    const keys=new Set<string>(), motes:Mote[]=[];
    let x=centre,y=centre, heading=-Math.PI/2, speed=0, walk=0, tick=0, shock=0;
    let tip='', until=0, percent=0, sleeping=jars.length, steering=false, finish=false;
    let target:Point|undefined, pivot=false;
    const stars=()=>percent>=90?3:percent>=60?2:percent>=30?1:0;
    function sweep(radius:number) {
      const old=stars(), before=cleared;
      const left=Math.max(0,Math.ceil((x-radius-start)/stride));
      const top=Math.max(0,Math.ceil((y-radius-start)/stride));
      for(let j=top;j<side && start+j*stride<=y+radius;j++){
        for(let i=left;i<side && start+i*stride<=x+radius;i++){
          const n=j*side+i;
          if(buried[n] && (start+i*stride-x)**2+(start+j*stride-y)**2<=radius**2){
            buried[n]=0;cleared++;
          }
        }
      }
      if(sand){
        sand.globalCompositeOperation='destination-out';
        circle(sand,x,y,radius,'#000');
      }
      percent=cleared/total>=.997?100:Math.floor(cleared/total*100);
      if(stars()>old){
        h.sound('great');until=tick+135;
        tip=['','A constellation stirs beneath the dust.',chart.name+' takes shape.','Three stars! Sweep the last corners clean.'][stars()];
      }
      if(!h.reduced && before<cleared && speed>0){
        for(const sign of [-1,1]){
          const a=heading+sign*1.75,dx=Math.cos(a),dy=Math.sin(a);
          motes.push({x:x+dx*radius*.85,y:y+dy*radius*.85,dx:dx*.84,dy:dy*.84-.25,life:13+(tick%7)});
        }
      }
    }
    function aim(px:number,py:number) {
      const dx=px-centre,dy=py-centre;
      const scale=edge/Math.max(edge,Math.hypot(dx,dy));
      target={x:centre+dx*scale,y:centre+dy*scale};
    }
    function move(){
      const dx=Number(keys.has('right'))-Number(keys.has('left'));
      const dy=Number(keys.has('down'))-Number(keys.has('up'));
      const ux=target?target.x-x:dx,uy=target?target.y-y:dy;
      const distance=Math.hypot(ux,uy);
      if(pivot&&target&&distance<24){
        if(distance>2)heading=Math.atan2(uy,ux);
        speed=0;
        if(!steering)target=undefined;
        return;
      }
      pivot=false;
      // Slow for tight turns, so small corrections never turn into an orbit.
      let desired=0;
      if(distance>(target?2:0)){
        const delta=Math.atan2(uy,ux)-heading;
        const angle=Math.atan2(Math.sin(delta),Math.cos(delta));
        const turn=clamp(angle,-.26,.26);
        heading+=turn;
        desired=Math.max(0,Math.cos(angle-turn))*Math.min(3.25,target?distance*.26:4);
        if(Math.abs(angle)>1.5)speed*=.48;
      } else if(!steering) target=undefined;
      speed+=clamp(desired-speed,-.65,.18);
      if(speed<=.01){speed=0;return;}
      const ox=x,oy=y;
      x+=Math.cos(heading)*speed;y+=Math.sin(heading)*speed;
      const d=Math.hypot(x-centre,y-centre);
      if(d>edge){x=centre+(x-centre)*edge/d;y=centre+(y-centre)*edge/d;}
      const travel=Math.hypot(x-ox,y-oy);
      if(travel<.01){ speed=0; return; }
      walk+=travel*.35;
      for(const j of jars){
        if(!j.broken && Math.hypot(j.x-x,j.y-y)<reach){
          j.broken=tick;sleeping--;shock=27;speed=0;
          h.sound('miss');tip='A sleeper woke. Give the others a wider berth.';until=tick+100;
        }
      }
      sweep(14+4*speed);
    }
    return {
      input(e){
        if(finish)return;
        if(e.kind==='cancel'){target=undefined;steering=false;keys.clear();}
        if(e.kind==='press'){keys.add(e.key);target=undefined;steering=false;}
        if(e.kind==='release')keys.delete(e.key);
        if(e.kind==='down'){steering=true;keys.clear();pivot=Math.hypot(e.x-x,e.y-y)<24;aim(e.x,e.y);}
        if(e.kind==='move'&&steering)aim(e.x,e.y);
        if(e.kind==='up')steering=false;
      },
      step(){
        if(finish)return;
        tick++;
        if(shock>0)shock--;
        for(let i=motes.length-1;i>=0;i--){
          const m=motes[i];m.x+=m.dx;m.y+=m.dy;
          if(--m.life<=0)motes.splice(i,1);
        }
        if(shock<16)move();
        if(tick>=minute||percent===100){
          finish=true;
          h.sound(percent===100?'great':'step');
          tip=percent>=60?chart.name+' • '+sleeping+' of '+jars.length+' jars still sleeping.':
            'Make long sweeps to find '+chart.name.toLowerCase()+' beneath the dust.';
        }
      },
      read(){
        return {done:finish, score:percent*10+(percent?sleeping:0), stars:stars(),
          detail:percent+'% clear · '+sleeping+' jars',
          tip:finish||until>tick?tip:walk?'Gold on the little map marks the dust that remains.':'Tap a destination, drag ahead or hold the arrows to steer.',
          active:[...keys],echo:[x,y]};
      },
      draw(c){
        if(sky)c.drawImage(sky.canvas,0,0);
        if(sand)c.drawImage(sand.canvas,0,0);
        const hurry=minute-tick<=600;
        c.save();
        c.lineWidth=6; c.strokeStyle=hurry?'#ff855d':'#ffe593';c.lineCap='round';
        c.beginPath();c.arc(centre,centre,260,-tau/4,tau*(.75-tick/minute));c.stroke();
        c.restore();
        const vx=Math.cos(heading),vy=Math.sin(heading);
        for(const j of jars) {
          if (!j.broken && pot) c.drawImage(pot.canvas,j.x-30,j.y-30,60,60);
          else jar(c,j,tick,h.reduced);
          // An amber jar stirs only if the beetle is heading towards it.
          if(!finish&&!j.broken&&speed>0){
            const dx=j.x-x,dy=j.y-y;
            if(dx*dx+dy*dy<70*70 && dx*vx+dy*vy>0 && Math.abs(dx*vy-dy*vx)<reach){
              circle(c,j.x,j.y,reach,'#ff673328','#56212a',6);
              circle(c,j.x,j.y,reach,'transparent','#ffb87d',3);
            }
          }
        }
        if(target && !finish && Math.hypot(target.x-x,target.y-y)>20){
          circle(c,target.x,target.y,13,'#09233165','#ffedc1');
          glint(c,target.x,target.y,12);
        }
        if(!h.reduced){
          for(const m of motes)circle(c,m.x,m.y,m.life*.18,'#ffe29fac');
        }
        if(!finish){
          if(shock)glow(c,x,y,53,'#ff6046');
          beetle(c,x,y,heading,h.reduced?0:walk,speed);
        }
        label(c,Math.ceil((minute-tick)/60)+'s',60,40,36,hurry?'#ff947b':'#fff0c4',105);
        label(c,percent+'%',539,40,36,'#fff0c4',113);
        circle(c,540,540,52,'#192337','#9a5a37',5);
        circle(c,540,540,50,'#133b48','#ffeab3');
        if(sand)c.drawImage(sand.canvas,60,60,480,480,492,492,96,96);
        circle(c,540+(x-centre)*.2,540+(y-centre)*.2,4,'#bdffea','#10252f',1);
        c.save();c.translate(59,528);c.scale(.78,.78);
        if(pot)c.drawImage(pot.canvas,-30,-30,60,60);
        c.restore();
        label(c,sleeping+' / 8',59,568,32,'#ffcf83',105);
      },
    };
  },
};
export default dust;

// One persistent mural and one erasing layer. Echo simulation also works without a DOM.
function layer(side=600){
  if(typeof document==='undefined')return;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=side;
  return canvas.getContext('2d');
}

function paintSky(c:Ink,chart:typeof charts[number],random:()=>number){
  c.translate(centre,centre);
  circle(c,0,9,271,'#110911a6');
  circle(c,0,3,270,'#251422','#170f18',4);
  circle(c,0,-2,266,'#453037','#ba7640',5);
  circle(c,0,0,255,'#123041','#f1bf6e');
  for(let i=0;i<120;i++){
    c.rotate(tau/120);
    if(i%5===0){
      c.save();c.translate(0,-249);c.rotate(Math.PI/4);
      c.fillStyle='#ddad64';c.fillRect(-6,-6,12,12); c.fillStyle='#83312b';c.fillRect(-4,-4,8,8);
      c.restore();
    } else {
      c.beginPath();c.moveTo(-5,-254);c.lineTo(4,-254);c.lineTo(7,-244);c.lineTo(-2,-244);c.closePath();
      c.fillStyle=i%2?'#497676':'#2b585d';c.fill();
      c.fillStyle='#f1d78a9c'; c.fillRect(-4,-254,8,1.5);
    }
  }
  const deep=c.createRadialGradient(-65,-55,0,0,0,floor);
  deep.addColorStop(0,'#276979');deep.addColorStop(.6,'#173d5a');deep.addColorStop(1,'#09142a');
  c.beginPath();c.arc(0,0,floor,0,tau);c.fillStyle=deep;c.fill();c.lineWidth=5;c.strokeStyle='#ce8e50';c.stroke();
  c.clip();
  // Tiny lapis tesserae set in rings around the heart of the vault.
  for(let r=12;r<floor+6;r+=12){
    const count=Math.round(tau*r/13);
    c.save();
    for(let i=0;i<count;i++){
      c.rotate(tau/count);
      c.fillStyle=random()>.6?'#08153142':'#a8eedd1c';
      c.fillRect(-5.6,r-6,11.2,10.8);
    }
    c.restore();
  }
  for(let i=0;i<24;i++){
    c.rotate(tau/24);
    c.beginPath();c.moveTo(-23,-199);c.lineTo(0,-230);c.lineTo(23,-199);
    c.strokeStyle='#d7c48988'; c.lineWidth=1.4;c.stroke();
    glint(c,0,-212,i%3?5:9,'#88d9be');
  }
  for(const r of [67,128,195,200,232])circle(c,0,0,r,'transparent','#96dfbf70',1.5);
  for(let i=0;i<320;i++){
    const x=random()*floor*2-floor,y=random()*floor*2-floor;
    if(i%9)circle(c,x,y,1+random()*.6,'#ffedcbb8');
    else glint(c,x,y,4+random()*5,'#89d5d8');
  }
  c.beginPath();
  for(const points of chart.strokes){
    points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));
  }
  c.lineJoin='round';
  c.lineWidth=7;c.strokeStyle='#172746';c.stroke();
  c.lineWidth=3.5;c.strokeStyle='#edb850';c.stroke();
  c.lineWidth=1.6;c.strokeStyle='#fff4c6';c.stroke();
  for(const points of chart.strokes){
    points.forEach(([x,y],i)=>{
      glow(c,x,y,18,'#f1ca6799');
      if(i%3===0)glint(c,x,y,13,'#fdf2b8');
      circle(c,x,y,i%3?3:5,'#fff9cd','#ffca63',1.7);
    });
  }
}

function paintDust(c:Ink,random:()=>number){
  c.save();
  c.beginPath();c.arc(centre,centre,floor,0,tau);c.clip();
  const wash=c.createRadialGradient(226,170,4,centre,centre,floor);
  wash.addColorStop(0,'#e2bb89');wash.addColorStop(.68,'#b98961');wash.addColorStop(.91,'#a47050');wash.addColorStop(1,'#714234');
  c.fillStyle=wash;c.fillRect(0,0,600,600);
  for(let i=0;i<180;i++){
    const x=random()*500+50,y=random()*500+50;
    glow(c,x,y,12+random()*80,i%2?'#fff2b53b':'#542c273e');
  }
  for(let i=0;i<5400;i++){
    const x=random()*500+50,y=random()*500+50,s=random()**4*3+.8;
    c.fillStyle=i%3?'#fff7c030':'#39202333';
    c.fillRect(x,y,s,s*.65);
  }
  for(let i=0;i<65;i++){
    const x=random()*500+50,y=random()*500+50;
    c.beginPath(); c.ellipse(x,y,2+random()*4,1+random()*3,random(),0,tau);
    c.fillStyle='#693e2c62';c.fill();
    c.fillStyle='#f2d6979c';c.fillRect(x-2,y-2,4,1.7);
  }
  c.restore();
}

function jar(c:Ink,j:Jar,tick:number,reduced:boolean){
  c.save();c.translate(j.x,j.y);
  if(j.broken){
    const age=tick-j.broken;
    if(!reduced&&age<27)glow(c,0,0,70-age*2,'#ff946b');
    for(let n=0;n<6;n++){
      c.rotate(2.16);
      const r=10+n+(reduced?0:Math.max(0,36-age)*.38);
      c.beginPath();c.moveTo(-4,-r);c.lineTo(-7,6-r);c.lineTo(4,9-r);c.lineTo(3,-r);c.closePath();
      c.fillStyle=n%2?'#be673e':'#9b4926';c.fill();c.strokeStyle='#3d1b1c';c.lineWidth=1;c.stroke();
      if(!reduced&&age<36)glint(c,0,-age*1.45,9-age/4,'#ffe084');
    }
  } else {
    c.beginPath();c.ellipse(1,14,21,10,0,0,tau);c.fillStyle='#2c0d1cb3';c.fill();
    const amber=c.createRadialGradient(-6,2,3,0,0,21);
    amber.addColorStop(0,'#ffdf6c');amber.addColorStop(.42,'#ff8029');amber.addColorStop(.75,'#ba3216');amber.addColorStop(1,'#541425');
    c.beginPath();c.moveTo(-11,-14);
    c.bezierCurveTo(-10,-6,-28,-3,-13,16);
    c.quadraticCurveTo(0,25,13,16);
    c.bezierCurveTo(28,-3,10,-6,11,-14);c.closePath();
    c.strokeStyle='#451724';c.lineWidth=4;c.stroke();c.fillStyle=amber;c.fill();
    c.beginPath();c.moveTo(-13,12);c.quadraticCurveTo(0,21,13,12);
    c.lineWidth=3;c.strokeStyle='#ffd777';c.stroke();
    c.beginPath();c.ellipse(0,-13,14,7,0,0,tau);c.fillStyle='#df8342';c.fill();
    c.lineWidth=3;c.strokeStyle='#521a20';c.stroke();
    c.beginPath();c.ellipse(0,-16,12,5,0,0,tau);c.fillStyle='#763126';c.fill();
    c.strokeStyle='#ffe394';c.lineWidth=2;c.stroke();
    c.beginPath();c.moveTo(-16,-5);c.quadraticCurveTo(0,0,16,-5);
    c.strokeStyle='#832420';c.lineWidth=2.4;c.stroke();
    c.beginPath();c.moveTo(0,-7);c.lineTo(7,2);c.lineTo(0,12);c.lineTo(-7,2);c.closePath();
    c.fillStyle='#80222a';c.fill();c.lineWidth=1.6;c.strokeStyle='#ffcf5b';c.stroke();
    glint(c,0,2,6,'#ffea94');glint(c,-12,-3,6);
  }
  c.restore();
}

function beetle(c:Ink,x:number,y:number,heading:number,walk:number,speed:number) {
  c.save();c.translate(x,y);
  glow(c,0,0,46,'#071226');
  c.rotate(heading+tau/4);c.lineJoin=c.lineCap='round';
  circle(c,0,2,23,'#12091fc7');
  // The leading edge spans the width of the actual sweep. Give it a
  // dark rim so the heading survives both gold sand and the starlit map.
  const radius=14+4*speed;
  c.beginPath();c.moveTo(-radius,-16);c.quadraticCurveTo(0,-48,radius,-16);
  c.moveTo(-6,-32);c.lineTo(0,-39);c.lineTo(6,-32);
  c.lineWidth=7;c.strokeStyle='#182238';c.stroke();
  c.lineWidth=3.5;c.strokeStyle='#96ffea';c.stroke();
  for(const side of [-1,1]){
    c.save();c.scale(side,1);
    for(let i=0;i<3;i++){
      const y=(i-1)*12,step=4*Math.sin(walk+i*3)*side;
      c.beginPath();c.moveTo(9,y*.58);c.lineTo(20,y+step);c.lineTo(23,y*1.55+step);
      c.lineWidth=5;c.strokeStyle='#302136';c.stroke();c.lineWidth=2.5;c.strokeStyle='#ffd45e';c.stroke();
    }
    c.beginPath();c.moveTo(5,-15);c.quadraticCurveTo(4,-24,13,-25);c.stroke();
    circle(c,13,-25,2.6,'#ffe276','#272034',1);
    c.restore();
  }
  circle(c,0,-14,9,'#183137','#ffdf86',2);
  for(const side of [-1,1])circle(c,side*6,-17,3,'#a6ffe8');
  const gilt=c.createLinearGradient(-18,0,18,0);
  gilt.addColorStop(0,'#c76f2a');gilt.addColorStop(.26,'#fff69b');gilt.addColorStop(.65,'#f9bc32');gilt.addColorStop(1,'#8c3e12');
  c.beginPath();c.ellipse(0,3,16,19,0,0,tau);c.fillStyle=gilt;c.fill();c.strokeStyle='#342230';c.lineWidth=3;c.stroke();
  c.beginPath();c.moveTo(-15,-2);c.quadraticCurveTo(0,11,15,-2);
  c.moveTo(0,3);c.lineTo(0,20);c.lineWidth=3;c.stroke();
  for(const side of [-1,1]){
    c.beginPath();c.moveTo(side*12,2);c.quadraticCurveTo(side*8,4,side*5,15);
    c.strokeStyle='#9b551e';c.lineWidth=1.6;c.stroke();
    glint(c,side*10,9,4,'#fff6ae');
  }
  circle(c,0,-4,9,'#064b54','#ffdf78',2);
  circle(c,-1,-5,6,'#20bc9c');
  glint(c,-2,-7,9,'#ffffef');
  c.restore();
}
