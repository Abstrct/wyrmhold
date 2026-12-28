import type { Game, Ink } from './game.ts';
import { clamp, glint, glow, circle, label, tau } from './ink.ts';

interface Root { phase: number; pace: number; span: number; at: number | null }
const rounds = 6;
const day = 18 * 60; // each opening lasts eighteen seconds
const beam = 9;

const amber: Game = {
  goal: 'Still each root when its gap straddles the gold thread. On the last tap, dawnlight pours through to the amber below.',
  help: [
    'Tap anywhere or press Space to still the root between the gold leaves. Mint buds mean the light can pass.',
    'A thorn in the path? Unwind with R before your last tap. Only time is lost. Each of the six shafts has its own sunrise.',
    'A lit shaft earns 1,000. The tightest gap in your run decides the bonus, then time saved. Light one, three or five for stars.',
  ],
  controls: [{id:'unwind', label:'Unwind', codes:['KeyR','Backspace']}, {id:'still', label:'Still root', codes:['Space','ArrowDown']}],
  create(h) {
    let tick=0, index=0, locked=0, elapsed=0, flash=0, end=false, mark=0, rewinds=0, firstMiss=0;
    let clearance=1, spare=0, scorch=-1, last=0, lit=0, hint='';
    const history: boolean[]=[];
    const shafts=Array.from({length:rounds},(_,i)=>Array.from({length:4+Math.floor(i/2)},(): Root=>({
      phase: (h.random()<.5?0:Math.PI)+.72+h.random()*1.56,
      pace: (.019+h.random()*.008+i*.0018)*(h.random()<.5?1:-1),
      span: 98+h.random()*39, at:null,
    })));
    const roots=()=>shafts[index];
    const woodcuts=new Map<number,{tile:HTMLCanvasElement; color:string}>();
    function root(c:Ink,id:number,tone:string,focus:boolean,still:boolean) {
      const cached=woodcuts.get(id);
      const tile=cached?.tile ?? document.createElement('canvas');
      if (cached?.color!==tone) {
        if(!cached){tile.width=952;tile.height=192;}
        const brush=tile.getContext('2d')!;
        brush.save();
        brush.clearRect(0,0,952,192);
        brush.setTransform(2,0,0,2,918,96);
        bough(brush,id,tone,focus,still);
        brush.restore();
        woodcuts.set(id,{tile,color:tone});
      }
      c.drawImage(tile,-459,-48,476,96);
    }
    const gap=()=>65-index*4;
    const centre=(r:Root)=>r.at??(300+Math.sin(r.phase+elapsed*r.pace)*r.span);
    const y=(n:number)=>122+n*349/(roots().length-1);
    const room=(r:Root)=>gap()-beam-Math.abs(centre(r)-300);
    const blocked=()=>roots().some(r=>r.at!==null && room(r)<0);
    function fire() {
      flash=83;
      scorch=roots().findIndex(r=>r.at===null||room(r)<0);
      history.push(scorch<0);
      if(scorch<0) {
        lit++;
        clearance=Math.min(clearance,...roots().map(r=>room(r)/(gap()-beam)));
        spare+=day-elapsed;
        mark=lit*1000+Math.floor(clearance*90)*10+Math.min(9,Math.floor(spare/(day*rounds)*10));
        hint=['The first leaf opens.','The light runs deeper.','Half the boughs are gilded.','The sap sings.','Even the oldest roots stir.','Every leaf is gold!'][lit-1];
      } else {
        firstMiss ||= scorch+1;
        hint=elapsed>=day?'Dusk. The next shaft opens with a fresh sun.':'Root '+(scorch+1)+' caught the light. Unwind before the last tap.';
      }
    }
    return {
      input(e) {
        if(end||flash||!(e.kind==='down'||e.kind==='press'))return;
        if(e.key==='unwind') {
          if(!locked)return;
          for(const r of roots())r.at=null;
          locked=0; rewinds++; hint='A fresh path. The amber still waits.'; h.sound('step'); return;
        }
        const r=roots()[locked++];
        r.at=centre(r); last=tick;
        if(locked===roots().length){fire();return;}
        hint=blocked()?'A thorn blocks the sun. Unwind to free the roots.':'Through! Follow the gold leaves to the next root.';
        h.sound(room(r)<0?'warn':'pluck');
      },
      step() {
        if(end)return;
        tick++;
        if(flash) {
          if(--flash===62)h.sound(scorch<0?'great':'miss');
          if(flash)return;
          if(index===rounds-1) {
            end=true;
            hint=lit===rounds?'Six shafts alight. The Delver will tell this tale all winter.':
              firstMiss?'First snag at root '+firstMiss+'. Unwind when a red thorn appears.':'Try stilling the roots closer to the heart of the beam.';
          } else { index++; locked=elapsed=0; scorch=-1;hint=''; }
        } else if (++elapsed>=day)fire();
      },
      read() {
        const hasBad=blocked();
        return {score:mark,stars:lit>=5?3:lit>=3?2:lit?1:0,done:end,
          detail:end?lit+' of 6 lit · '+rewinds+' unwound':'Shaft '+(index+1)+' of 6 · '+Math.ceil((day-elapsed)/60)+'s',
          tip:hint||'Tap as the gap crosses the thread of sunlight.',
          disabled:flash?['still','unwind']:locked?[]:['unwind'],active:!flash&&hasBad?['unwind']:[],
          echo:locked?[roots()[locked-1].at!,y(locked-1)]:undefined};
      },
      draw(c) {
        const t=h.reduced?0:tick;
        const ok=flash>0&&scorch<0;
        const hit=flash>0&&scorch>=0;
        const level=flash?clamp((83-flash)/21,0,1):0;
        const veil=c.createRadialGradient(300,255,70,300,260,392);
        veil.addColorStop(0,'#13213155');veil.addColorStop(1,'#180d1de0');
        c.fillStyle=veil;c.fillRect(0,0,600,600);
        // Fireflies around the heartwood.
        for(let i=1;i<=32;i++){
          const x=(i*283+Math.sin(t*.013+i)*21)%600, yy=(i*79+600-t*.31%600)%600;
          c.globalAlpha=.50+Math.sin(t*.027+i)*.36;
          glint(c,x,yy,2+i%5,'#ffdf85');
        }
        c.globalAlpha=1;
        glow(c,300,38,105,'#ffba38ce');
        c.fillStyle='#ffd25329'; c.fillRect(291,52,18,481);
        c.setLineDash([6,8]); c.strokeStyle='#ffe58cb0'; c.lineWidth=2; c.beginPath();
        for(const x of [291,309]){c.moveTo(x,54);c.lineTo(x,531);}
        c.stroke(); c.setLineDash([]);
        c.fillStyle='#ffe593';c.fillRect(299,54,2,477);

        roots().forEach((r,i)=>{
          const cy=y(i),x=centre(r),still=r.at!==null, focus=i===locked&&!flash;
          const good=room(r)>=0;
          const tone=still?good?'#91ffd4':'#ff7556':focus?'#ffdb75':'#b78c63';
          for(const dir of [1,-1]){
            c.save();c.translate(x-dir*gap(),cy);c.scale(dir,1);
            root(c,i*5+dir,tone,focus,still);
            if(focus){
              const inside=good?'#e7ffc6':'#ffe083';
              // Two leaves point into the opening. The silhouette also marks the target in monochrome.
              glow(c,0,0,48,inside+'74'); leaf(c,3,0,-.31,27,inside,'#c5722c');
              glint(c,-2,0,10);
            }
            if(still){
              if(good) {
                leaf(c,-2,-9,-1.63,27,'#dbffac','#24987e');
                leaf(c,-2,-9,-.83,21,'#d0ff9c','#41b28c');
              } else {
                c.strokeStyle='#ffcfac';c.lineWidth=4;c.beginPath();c.moveTo(11,-9);c.lineTo(-7,9);c.moveTo(11,9);c.lineTo(-7,-9);c.stroke();
              }
              if(i===locked-1&&tick-last<16)glow(c,0,0,48, tone+'95');
            }
            c.restore();
          }
        });
        // Only open the acorn when the end of the beam actually reaches it.
        const open=ok&&level===1;
        const bloom=open?(h.reduced?1:1-Math.max(0,(flash-42)/20)**3):0;
        glow(c,300,531,64+76*bloom,open?'#ffce54':'#ffc050b5');
        c.save();c.translate(300,531);
        for(let i=0;i<8;i++){
          c.rotate(tau/8);leaf(c,12,0,-.24-.5*(1-bloom),29+11*bloom,open?'#fff6a1':'#df994a','#623326');
        }
        circle(c,0,0,23,'#652a1d','#ffdb74',3);
        const gem=c.createLinearGradient(-14,-15,15,16);
        gem.addColorStop(0,'#fffaca');gem.addColorStop(.42,'#ffa921');gem.addColorStop(1,'#842708');
        c.beginPath();c.moveTo(0,-22);c.lineTo(16,-5);c.lineTo(11,12);c.lineTo(0,21);c.lineTo(-12,11);c.lineTo(-16,-5);c.closePath();
        c.fillStyle=gem;c.fill();glint(c,-5,-6,12);c.restore();
        if(flash){
          const stop=hit?y(scorch):531, fy=55+level*(stop-55);
          c.fillStyle='#ffb42977';c.fillRect(286,52,28,fy-52);c.fillStyle='#fff5ba';c.fillRect(294,52,12,fy-52);
          glow(c,300,fy,74,hit?'#ff692f':'#ffe35b');glint(c,300,fy,30);
          if(level===1){
            const f=1-flash/62;
            if(!h.reduced)for(let n=0;n<23;n++){
              const a=n*7.91, d=(31+n*6)*f;
              glint(c,300+Math.cos(a)*d,fy+Math.sin(a)*d-f*45,(1-f)*9,hit?'#ff8a52':'#fff38e');
            }
            if(hit)circle(c,300,fy,12,'#3e1515','#ff8851',3);
            const color=hit?'#ffb591':'#fff5b6';
            label(c,hit?'Root '+(scorch+1):'Amber lit',134,539,32,color);
            label(c,hit?'Snagged':lit+' of '+rounds,466,539,32,color);
          }
        }
        c.save();c.translate(300,45);
        for(let i=0;i<16;i++){c.rotate(tau/16);glint(c,0,-30, i%2?6:12,'#ffd96b');}
        circle(c,0,0,21,'#ffb630','#fff2ba',3);glint(c,0,0,21,'#fffecc');c.restore();
        for(let i=0;i<6;i++){
          const x=97+i*30+(i>=3?256:0);
          circle(c,x,44,10,history[i]?'#ffce52':'#2c1b20',index===i?'#ffea94':'#a57c57',index===i?4:2);
          if(history[i])glint(c,x,44,9);else if(i<history.length)circle(c,x,44,4,'#e57956');
        }
        c.fillStyle='#543128'; c.fillRect(40,585,520,4);
        c.fillStyle=elapsed>day*.8?'#fb895d':'#ffe588'; c.fillRect(40,585,520*(1-elapsed/day),4);
      },
    };
  },
};
export default amber;

function leaf(c: Ink,x:number,y:number,a:number,s:number,col:string,dark:string){
  c.save();c.translate(x,y);c.rotate(a);
  c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(s*.4,-s*.54,s,0);c.quadraticCurveTo(s*.5,s*.4,0,0);
  c.fillStyle=col;c.fill();c.beginPath();c.moveTo(0,0);c.lineTo(s,0);c.quadraticCurveTo(s*.5,s*.4,0,0);c.fillStyle=dark;c.fill();c.restore();
}

/** Paint at 2× once per change of state. Fingers of amber follow each
 * fork as the roots twist towards the spring. The outermost tip stays
 * exactly on the line used for scoring. */
function bough(c:Ink,seed:number,col:string,focus:boolean,still:boolean) {
  const bend=(d:number)=>Math.sin(d*.029+seed*4)*7+Math.sin(d*.065-seed)*3;
  const ring=(d:number)=>Math.min(1,d/48);
  const curve=(d:number)=>ring(d)*bend(d);
  const girth=(d:number)=>Math.min(22,2+Math.pow(d,.65)*1.58)*(1+.11*Math.sin(seed+d*.073));
  const tone=focus?'#ffd88d':still?col:'#cc9760';
  // Tapering rootlets curl from the edge of each open seam.
  for(let j=0;j<6;j++){
    const d=52+j*65+(Math.abs(seed)*13+j*17)%25, y=curve(d);
    const sign=(j+seed)%2?1:-1;
    c.save();c.translate(-d,y);c.scale(1,sign);
    const l=j?33+((seed+22)*23+j*19)%35:35;
    c.beginPath();c.moveTo(-21,-1);c.bezierCurveTo(-6,37,l-14,9,l,24);
    c.bezierCurveTo(l-15,4,l-18,29,9,0);
    c.closePath();c.fillStyle='#583127';c.fill();c.lineWidth=1.8;c.strokeStyle=tone;c.stroke();
    if(j%2){
      leaf(c,l-16,18,.74,22,'#cebc67','#737037');
      leaf(c,l-13,17,-.52,18,'#8fa15b','#506239');
    }
    c.restore();
  }
  c.beginPath();c.moveTo(0,0);
  for (let d=2;d<=458;d+=3)c.lineTo(-d,curve(d)-girth(d));
  for (let d=458;d>0;d-=3)c.lineTo(-d,curve(d)+girth(d));
  c.closePath();
  const wood=c.createLinearGradient(0,-27,0,28);
  wood.addColorStop(0,focus?'#ffd17a':'#ce9153');
  wood.addColorStop(.32,focus?'#ca7132':'#86432a');
  wood.addColorStop(.61,'#502321');wood.addColorStop(1,'#180e1a');
  c.fillStyle=wood;c.fill();c.lineWidth=focus?3:1.5;c.strokeStyle=tone;c.stroke();
  c.save();c.clip();
  // Alternating bands of bark wind around the trunk. Amber beads
  // gather in the hollows without obscuring the moving gap.
  for (let j=0;j<10;j++){
    const seam=j===2||j===7;
    const grain=(d:number)=>curve(d)+girth(d)*((j-4.5)*.21+Math.sin(d*.034+seed*2+j*.61)*.23);
    c.beginPath();
    for(let d=2;d<465;d+=4)c.lineTo(-d,grain(d));
    c.lineWidth=seam?5:1+j%3;c.strokeStyle=j%2||seam?'#1d0d18a6':'#ffc36d65';c.stroke();
    if (seam){
      for(let i=0;i<5;i++){
        const at=12+i*93+((seed+3)*13+j*15+i*5)%36;
        c.beginPath();c.moveTo(-at,grain(at));
        for(let d=at+2;d<at+53;d+=2)c.lineTo(-d,grain(d)-Math.sin((d-at)*Math.PI/53)*2.8);
        for(let d=at+53;d>at;d-=2)c.lineTo(-d,grain(d)+.6);
        c.fillStyle=focus?'#fff4a1':still?col:'#ef813ca6';c.fill();
        if (i%2)glint(c,-at-29,grain(at+29),focus?7:4,'#ffe589');
      }
    }
  }
  c.restore();
  for(let j=0;j<3;j++){
    const d=56+j*126+((seed+2)*37+j*13)%44,y=curve(d)-girth(d)*.75;
    for(let i=0;i<6;i++){
      const r=7+(seed+j*11+i*3+2)%6;
      circle(c,-d-i*5,y+Math.sin(i*2+seed)*3,r,['#525126','#756c2c','#958338'][i%3]);
      leaf(c,-d-i*5,y-3,Math.sin(i*4+seed)-.8,r+7,focus?'#ffcb67':'#b2ae51','#515b2e');
    }
  }
  glint(c,-5,curve(5),focus?12:6,tone);
}
