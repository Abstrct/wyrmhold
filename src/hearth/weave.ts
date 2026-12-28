import type { Game, Ink } from './game.ts';
import { circle, clamp, glint, glow, label, tau } from './ink.ts';

interface Point { x:number; y:number }
const hues=['#b6ffdf','#ffc89b','#cbbaff','#9de7ff','#ffbcec'];
const names=['Ivy','Ember','Violet','Rain','Rose'];
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const duration=16*60;

const weave:Game={
  goal:'Tap each shining knot in turn, then the matching rune. The wisp trails your finger. Keep its silk clear of the red briars.',
  help:[
    'The Ley Heart lends you a wisp. Tap ahead, drag or steer with the arrow keys. The brightest knot is next.',
    'Each knot holds the strand while you turn. A briar snaps the silk back to the last knot. You can still finish the line.',
    'Mend one, three or five lines for stars. Each earns 1,000 points, 200 for unbroken silk and up to 100 for speed.',
  ],
  controls:['Left','Up','Down','Right'].map((s,i)=>({id:s.toLowerCase(),label:s,codes:['Arrow'+s,'Key'+'AWSD'[i]]})),
  create(h) {
    // Between any two knots the straight path is always safe. The far
    // socket and the next opening are tempting shortcuts past the bend.
    const rows=Array.from({length:5},(_,i)=>{
      const n=i+1, start=h.random()<.5?1:-1;
      const knots=Array.from({length:n+2},(_,j)=>({
        x:57+486*j/(n+1),
        y:j===0||j===n+1 ? 263+Math.round(h.random()*75) :
          300+start*(j%2===1?1:-1)*(78+h.random()*68),
      }));
      return knots;
    });
    let round=0, next=1, tick=0, elapsed=0, flash=0, snapped=0, stun=0;
    let score=0, mended=0, perfect=0, done=false, won=false, snag='', tip='';
    const held=new Set<string>();
    let wisp={...rows[0][0]}, target=wisp;
    const history:boolean[]=[];
    const knots=()=>rows[round];
    function finish(earned:boolean) {
      won=earned;
      history.push(won);
      if (won) {
        mended++; if (!snapped) perfect++;
        score+=1000+(snapped?0:200)+Math.floor(100*(duration-elapsed)/duration);
        tip=!snapped?'The silk sings. A perfect strand!':'Mended. The old stones begin to hum.';
      } else tip='Frost took this thread. The wisp will bring another.';
      h.sound(won?'great':'miss'); flash=68;
    }
    function step() {
      if (done) return;
      tick++;
      if (flash) {
        if (--flash) return;
        if(round===4) {
          done=true;
          tip=perfect===5?'Five silken paths. Even the roses sing.':snag||'Tap the bright knots one by one to lead the wisp.';
          return;
        }
        round++; elapsed=snapped=0; next=1; won=false; tip='';
        wisp={...knots()[0]}; target=wisp;
        return;
      }
      if (++elapsed>=duration) {finish(false);return;}
      if(stun){if(!--stun){wisp={...knots()[next-1]};target=wisp;tip='';}return;}
      const arrow=(a:string,b:string)=>Number(held.has(a))-Number(held.has(b));
      const vx=arrow('right','left'), vy=arrow('down','up');
      if (held.size) target={x:wisp.x+6*vx,y:wisp.y+6*vy};
      const speed=Math.min(1,5.35/(distance(wisp,target)||1));
      wisp={x:clamp(wisp.x+(target.x-wisp.x)*speed,26,574),y:clamp(wisp.y+(target.y-wisp.y)*speed,72,527)};
      if (held.size) target=wisp;
      const row=knots();
      for(let i=1;i<row.length-1;i++){
        const p=row[i];
        if(Math.abs(wisp.x-p.x)>21 || Math.abs(wisp.y-p.y)<84)continue;
        stun=24; snapped++;
        snag||='First tear on '+names[round]+'. Wait for a knot to glow before turning.';
        tip='A briar! The last knot still holds.'; h.sound('miss'); return;
      }
      if (distance(wisp,row[next])<40) {
        const p=row[next++];
        if(distance(p,target)<42)target=p;
        wisp={...p};
        if (next===row.length)finish(true);
        else { tip='';h.sound('good'); }
      }
    }
    return {
      input(e) {
        if(e.kind==='release')held.delete(e.key);
        if (done||flash||stun) return;
        if(e.kind==='press')held.add(e.key);
        if(e.kind==='cancel')target=wisp;
        if(e.kind==='down'||e.kind==='move'){
          const touch={x:e.x,y:e.y}, p=knots()[next];
          target=distance(touch,p)<50?p:touch;
        }
      },
      step,
      read(){
        return {done, stars:mended===5?3:mended>=3?2:mended?1:0, score, active:[...held],echo:[wisp.x,wisp.y],
          detail:done?mended+' mended · '+perfect+' perfect':'Strand '+(round+1)+' of 5 · '+Math.ceil((duration-elapsed)/60)+'s',
          tip:tip||(next===knots().length-1?'Touch the matching rune on the right.':'Tap the shining knot. Wait for the silk to catch.')};
      },
      draw(c){
        const row=knots(), col=hues[round], time=h.reduced?0:tick;
        const shade=c.createLinearGradient(0,0,0,600);
        shade.addColorStop(0,'#0c071bee'); shade.addColorStop(.4,'#170e2b8c'); shade.addColorStop(1,'#090721cf');
        c.fillStyle=shade;c.fillRect(0,0,600,600);
        for(let i=0;i<42;i++){
          const y=(i*187+600-(time*.35)%600)%600;
          glint(c,((i*107)+Math.sin(time*.03+i)*6)%600,y,(i%5)+1,col+'ad');
        }
        for(let i=1;i<row.length-1;i++){
          const {x,y}=row[i];
          for(const dir of [-1,1]){
            c.save();c.translate(x,y+dir*84); c.scale(1,dir);
            spire(c,dir===-1?y-142:458-y,i+dir);c.restore();
          }
        }
        const visible=Math.min(next,row.length-1);
        // A torn end springs to its anchor during the existing recovery.
        const anchor=row[next-1];
        const pull=stun&&!h.reduced?1-(stun/24)**3:0;
        const x=wisp.x+(anchor.x-wisp.x)*pull, y=wisp.y+(anchor.y-wisp.y)*pull;
        if (!won&&!stun) {
          c.beginPath(); c.moveTo(x,y);c.lineTo(row[visible].x,row[visible].y);
          c.strokeStyle=col+'9c'; c.lineWidth=3; c.setLineDash([2,11]);c.lineCap='round';c.stroke();c.setLineDash([]);
        }
        // Send a bead of light back along the exact curves of the mended silk.
        const pulse=won&&flash&&!h.reduced?(flash-20)/48*visible:-1;
        let bead:Point|undefined;
        c.beginPath(); c.moveTo(row[0].x,row[0].y);
        for(let j=1;j<=visible;j++){
          const a=row[j-1], b=j===next?{x,y}:row[j];
          const sag=Math.min(distance(a,b)/6,10+Math.sin(time*.08+j)*5);
          c.quadraticCurveTo((a.x+b.x)*.5,(a.y+b.y)*.5+sag,b.x,b.y);
          if(pulse>j-1&&pulse<=j){
            const f=pulse-j+1;
            bead={x:a.x+(b.x-a.x)*f, y:a.y+(b.y-a.y)*f+2*f*(1-f)*sag};
          }
        }
        c.lineJoin='round';
        for(const [width,tint] of [[20,col+'32'],[8,stun?'#fe776a':col],[2,'#fffde5']] as const) {
          c.lineWidth=width; c.strokeStyle=tint; c.stroke();
        }
        if(bead){
          glow(c,bead.x,bead.y,48,col);glint(c,bead.x,bead.y,24,'#fffad5');
        }
        for (let i=0;i<row.length;i++){
          const {x,y}=row[i], active=i===next && !flash;
          const size=i===0||i===row.length-1?33:21;
          c.save();c.translate(x,y);
          if (active) {
            glow(c,0,0,76,'#ffd57aab');
            circle(c,0,0,size+14+Math.sin(time*.1)*3,'transparent','#fff9bc',3);
            for(let n=0;n<4;n++){ c.rotate(tau/4);glint(c,0,size+15,10); }
          }
          circle(c,0,0,size+3,'#161029',i<next?col:'#cead78',3);
          circle(c,0,0,size-3,i<next?col:'#312040','#ac916d',1);
          rune(c,round,size*.72,i<next?'#421d49':active?'#fff1a5':col);
          c.restore();
        }
        if(stun)glow(c,x,y,85,'#ff543ccf');
        else if(!won){
          glow(c,x,y,54,col);glint(c,x,y,26,'white');circle(c,x,y,10,'#fff');
          for(const dir of [-1,1]){
            c.save();c.translate(x,y);c.scale(dir,1);c.rotate(Math.sin(time*.17)*.29);
            c.beginPath();c.ellipse(15,-10,14,5,-.7,0,tau);c.fillStyle=col;c.fill();c.restore();
          }
        }
        const message=stun?'Torn silk':flash?(won?'The line holds':'Frostbound'):names[round]+' silk';
        label(c,message,300,33,28,stun?'#ffae95':col);
        for(let i=0;i<5;i++){
          const x=228+i*36;
          circle(c,x,558,9,history[i]?hues[i]:'#170c23',round===i?'#fff9c5':'#ac926a',round===i?4:2);
          if(history[i]===false)glint(c,x,558,5,'#ff7156');
        }
        c.fillStyle='#361e42';c.fillRect(55,579,490,5);
        c.fillStyle=elapsed>duration*.75?'#ff8f81':col;c.fillRect(55,579,490*(1-elapsed/duration),5);
      },
    };
  },
};
export default weave;

function spire(c:Ink,length:number,i:number) {
  // Keep the scarlet tip at the collision edge. A short briar must still
  // end before the title or the row of silk markers.
  const tall=Math.max(32,length);
  if(length<tall)c.scale(1,length/tall);
  const rock=c.createLinearGradient(0,0,0,tall);
  rock.addColorStop(0,'#ba4151');rock.addColorStop(.25,'#554063');rock.addColorStop(1,'#23162e');
  c.beginPath();c.moveTo(0,0);c.lineTo(19,22);
  for(let j=26;j<tall;j+=22)c.lineTo(18+Math.sin(i+j)*4,j);
  c.lineTo(21,tall);c.lineTo(-19,tall);
  for(let j=tall-14;j>22;j-=29)c.lineTo(-19+Math.sin(i-j)*4,j);
  c.lineTo(-17,22);c.closePath();
  c.fillStyle=rock;c.fill();c.strokeStyle='#ba848b';c.lineWidth=2;c.stroke();
  c.save();c.clip();
  for(let j=0;j<tall;j+=38){
    const sign=(j/38)%2?1:-1;
    c.beginPath();c.moveTo(-21*sign,j-22);c.lineTo(24*sign,j+25);c.lineTo(-21*sign,j+62);c.closePath();
    c.fillStyle=j%3?'#130f25ab':'#94508378';c.fill();
    c.beginPath();c.moveTo(22*sign,j);c.lineTo(3*sign,j+6);c.lineTo(-15*sign,j+36);
    c.lineTo(20*sign,j+12);c.fillStyle='#d88db574';c.fill();
  }
  c.restore();
  for(let j=14;j<tall-24;j+=37){
    const dir=Math.sin(j+i)>0?1:-1;
    c.save();c.translate(0,j);c.scale(dir,1);c.lineJoin='round';
    c.beginPath();c.moveTo(-20,21);c.quadraticCurveTo(-19,4,20,0);
    c.lineWidth=7;c.strokeStyle='#4e1627';c.stroke();c.lineWidth=2;c.strokeStyle='#fb8b78';c.stroke();
    c.beginPath();c.moveTo(-4,7);c.quadraticCurveTo(-17,8,-20,-9);c.quadraticCurveTo(-17,-3,-4,2);
    c.fillStyle='#db585c';c.fill();
    c.beginPath();c.moveTo(8,3);c.quadraticCurveTo(27,-12,26,-19);c.quadraticCurveTo(32,3,8,8);
    c.fillStyle='#ffa383';c.fill();glint(c,-15,14,6,'#ffb68f');c.restore();
  }
  glint(c,0,5,14,'#ffb4a3');
}

function rune(c:Ink,index:number,r:number,col:string) {
  c.beginPath();
  const count=index+3;
  for(let i=0;i<=count;i++){
    const a=i*tau/count;
    c.lineTo(Math.sin(a)*r,-Math.cos(a)*r);
  }
  c.strokeStyle=col;c.lineWidth=3;c.stroke();glint(c,0,0,r*.5,col);
}
