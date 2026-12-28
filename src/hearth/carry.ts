import type { Game, Ink } from './game.ts';
import { circle, clamp, glint, glow, label, tau } from './ink.ts';

const marks=[0,1,3,9];
const start=131, finish=551, floor=407;
const span=1200, warning=108, reach=30;
const push=[0,.056,.033,.018], drag=[0,.099,.04,.013], maxPace=[0,1.63,1.35,1.11];
interface Scar { x:number; first:number; period:number; burn:number }

// Signed ticks since the latest impact, negative during its warning.
function phase(spot:Scar,tick:number){
  return (tick-spot.first+warning+spot.period)%spot.period-warning;
}

// Velocity is reduced before each step. The brass leaf lands exactly where
// the wheel will stop, even for a great load at full tilt.
function stop(load:number,speed:number){
  const n=Math.floor(speed/drag[load]);
  return n*(speed-(n+1)*drag[load]/2);
}

const carry:Game={
  goal:'Choose your Stone Troll’s load. Push wildroot to the Dawn Cauldron before dusk. Brake to keep your wheel out of the fire.',
  controls:[
    {id:'brake',label:'Brake',codes:['ArrowLeft','KeyA']},
    {id:'load',label:'Load',codes:['Space','ArrowUp','KeyW']},
    {id:'push',label:'Push',codes:['ArrowRight','KeyD']},
  ],
  help:[
    'Tap a load or use Space to change it. Hold the right side to push, the left to brake. Use A and D or the arrows. Let go to coast.',
    'A gold leaf shows where the wheel will stop if you brake. The heavier the cart, the sooner you need to dig in your heels.',
    'Red cracks warn of falling fire. Let the flames die before the wheel rolls over them. A burn costs one sheaf.',
    'Three trips, the same storm each time. Deliver one, two or three sheaves for 1, 3 or 9 marks each trip. Earn stars at 3, 9 and 19.',
  ],
  create(h){
    // The first and last spans take the first volley. A light cart driven
    // hard can outrun the first, then slip behind the last. Heavier hauls
    // need to make use of the safe stones between the three scars.
    const wobble=()=>Math.floor(h.random()*13)-6;
    const scars=[245,365,476].map((x,i)=>({
      x:x+wobble(),first:[125,227,117][i]+wobble(),period:381+3*wobble(),burn:i===1?157:75,
    }));
    let x=start, speed=0, choice=1, load=1, trip=1, score=0, hauled=0;
    let clock=0, riding=false, done=false, age=0, time=span, pause=0, verdict='';
    let spill=0, spilledAt=0, invulnerable=0, grip='', brakes=false, forcing=false;
    const braking=()=>brakes||grip==='brake';
    const pushing=()=>!braking()&&(forcing||grip==='push');
    const eta=()=>Math.ceil(time/60);
    function select(n:number){
      load=choice=n;h.sound('pluck');
    }
    function settle(reason:string){
      verdict=reason;
      speed=0;grip='';forcing=brakes=false;
      pause=90;
    }
    function finishTrip(){
      score+=marks[load];hauled+=load;
      settle('Safe across!  +'+marks[load]);
      h.sound(load===3?'great':'good');
    }
    function startTrip(){
      trip++;x=start;age=0;time=span;load=choice;
      riding=false;verdict='';invulnerable=0;
    }
    function danger(){
      return scars.find(s=>s.x+reach>=x && s.x-x<157 && phase(s,age)<s.burn);
    }
    function hint(){
      if(done)return score===27?'Nine sheaves. Even a Stone Troll earns a nap.':
        !hauled?'Race the first flame with a single sheaf. Hold Push from the start.':
        score<9?'Try two sheaves. Brake before the first crack.':'Take three sheaves and follow the gold leaf.';
      if(pause)return verdict;
      if(!riding)return 'Tap a load or use Space to change it. Hold Push to set off.';
      if(spill)return 'You lost a sheaf. Keep going with the rest!';
      const threat=danger();
      if(threat && phase(threat,age)>=0)return 'Wait for the last flame to die before crossing.';
      if(threat)return 'Fire is coming. Brake early or race the flames.';
      return 'Hold right to push. Hold left to stop at the gold leaf.';
    }
    return {
      input(e){
        if(pause||done)return;
        if(e.kind==='down'||e.kind==='move'){
          if(!riding&&e.y<267){
            if(e.kind==='down')select(clamp(1+Math.floor(e.x/200),1,3));
            return;
          }
          if(e.kind==='down'||grip)grip=e.x<300?'brake':'push';
        }else if(e.kind==='up'||e.kind==='cancel')grip='';
        else if(e.key==='load'){
          if(!riding&&e.kind==='press')select(choice%3+1);
        }else if(e.key==='brake')brakes=e.kind==='press';
        else if(e.key==='push')forcing=e.kind==='press';
        if(!riding&&pushing()){riding=true;h.sound('step');}
      },
      step(){
        if(done)return;
        clock++;
        if(spill)spill--;
        if(pause){
          if(!--pause){
            if(trip===3)done=true;
            else startTrip();
          }
          return;
        }
        if(!--time){settle('Dusk fell too soon');h.sound('miss');return;}
        if(!riding)return;
        age++;
        if(invulnerable)invulnerable--;
        const force=braking()?-drag[load]:pushing()?push[load]:-.003;
        speed=clamp(speed+force,0,maxPace[load]);
        const last=x;
        x=Math.min(finish,x+speed);
        if(Math.floor(last/47)!==Math.floor(x/47))h.sound('step');
        for(const scar of scars){
          const f=phase(scar,age);
          if(f===-warning&&x<scar.x)h.sound('warn');
          if(f<0||f>=scar.burn||invulnerable||Math.abs(x-scar.x)>reach)continue;
          h.sound('miss');
          load--;speed=0;spill=50;spilledAt=x;invulnerable=91;
          if(!load)settle('The last sheaf burned');
          break;
        }
        if(x>=finish)finishTrip();
      },
      read(){
        return {
          score,stars:score>=19?3:score>=9?2:score>=3?1:0,done,
          detail:done?hauled+' of 9 sheaves':
            'Trip '+trip+'/3 · '+load+(load===1?' sheaf':' sheaves')+' · '+eta()+'s',
          echo:[x,floor-21],tip:hint(),
          active:braking()?['brake']:pushing()?['push']:[],
          disabled:pause?['brake','load','push']:riding?['load']:[],
        };
      },
      draw(c){
        const t=h.reduced?0:clock;
        const active=riding&&!pause&&!done;
        const stopAt=active?Math.min(finish,x+stop(load,speed)):x;
        const dangerAhead=active&&danger();
        landscape(c,t);
        bridge(c);
        cauldron(c,t);
        if(active)for(const scar of scars){
          const f=phase(scar,age);
          if(f<scar.burn&&scar.x+reach>=x)fire(c,scar,f,t);
        }
        if(active&&speed>.1&&!h.reduced)dust(c,x,t,braking());
        if(x===finish){
          deliver(c,load,t,h.reduced?90:90-pause);
        }else cart(c,x,load,t,h.reduced?0:speed,braking(),pushing(),h.reduced?0:spill);
        if(active)footing(c,x,stopAt,scars,age,invulnerable);
        if(spill&&!h.reduced){
          const f=1-spill/50;
          c.save();c.translate(spilledAt-60*f,floor-70-load*23-Math.sin(f*Math.PI)*100);
          c.rotate(-3*f);c.globalAlpha=1-f;sheaf(c);c.restore();
        }
        if(pause||done){
          label(c,verdict,300,112,43,x>=finish?'#f8f9b8':'#ffbd95');
          label(c,trip===3?'The day’s last crossing':'Next crossing soon',300,168,29);
        }else if(!riding){
          choose(c,choice);
        }else{
          const near=!!dangerAhead;
          const live=near&&phase(dangerAhead,age)>=0;
          label(c,spill?'A sheaf lost!':live?'Fire on the stones':near?'Falling fire!':'Clear stones',
            300,49,34,spill||live?'#ffb389':near?'#ffe396':'#dcffb1');
        }
        if(!pause&&!done){
          if(!riding)label(c,'Hold Push to set off  →',300,540,34);
          else{
            label(c,'←  Brake',132,547,35,braking()?'#ffdd77':'#f8ebd0');
            label(c,'Push  →',468,547,35,pushing()?'#ceff8b':'#f8ebd0');
            glint(c,300,547,18);
          }
          if(time<360)label(c,eta()+'s',300,491,29,'#ffcca2');
        }
      },
    };
  },
};
export default carry;


const outlines=new Map<string,Path2D>();
function paint(c:Ink,d:string,fill:string|CanvasGradient,stroke?:string,width=2){
  let path=outlines.get(d);
  if(!path){path=new Path2D(d);outlines.set(d,path);}
  c.fillStyle=fill;c.fill(path);
  if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke(path);}
}

function landscape(c:Ink,t:number){
  const veil=c.createLinearGradient(0,0,0,600);
  veil.addColorStop(0,'#38192461');veil.addColorStop(.4,'#26162824');
  veil.addColorStop(.65,'#ffe5a454');veil.addColorStop(.95,'#1c1425e6');
  c.fillStyle=veil;c.fillRect(0,0,600,600);
  for(let j=0;j<29;j++){
    const a=j*1.618;
    const y=(j*93+t*(.3+Math.sin(a)*.1))%432;
    const x=(j*256+t*.31+Math.sin(t*.03+j)*19)%635;
    c.save();c.translate(x,y);c.rotate(t*.025+Math.cos(a)*2);
    if(j%4===0){
      paint(c,'M-10 -2Q2 -10 9 2Q-1 9 -10 -2Z','#df6939','#ffd46a',1.3);
      paint(c,'M-9 -1Q-2 -3 12 4L2 -1Z','#ffc14f');
    }else glint(c,0,0,3.5+Math.sin(t*.05+a)*2,'#ffefb6c9');
    c.restore();
  }
}
function bridge(c:Ink){
  c.save();c.translate(0,floor);
  // Three runs of cut stone, with ivy creeping over the lintels.
  paint(c,'M0 -18H600V168Q514 -2 428 168L417 205H380Q310 -76 217 179H172Q93 2 0 161Z','#342333','#211828',6);
  for(let i=0;i<3;i++){
    c.save();c.translate(i*207+92,143);
    for(let j=0;j<13;j++){
      c.save();c.rotate((j-6)*.192);
      paint(c,'M-13 -128H13L9 -87H-8Z',j%2?'#715046':'#795c52','#362333',3);
      paint(c,'M-12 -126H11L6 -113 -6 -104 -9 -87Z','#927064');
      c.restore();
    }
    c.restore();
  }
  for(let i=-1;i<12;i++){
    c.save();c.translate(57*i+17,0);
    paint(c,'M-9 -13H46L51 5 50 32 5 35 -3 30 -7 8Z',i%2?'#936f54':'#805544','#3b2a32',3);
    paint(c,'M-5 4L45 8 15 12 10 18 2 13 1 28Z','#c98d5b');
    paint(c,'M7 30L23 25 32 15 40 16 46 8 47 31Z','#513541');
    paint(c,'M-14 -15L42 -18 51 1 -5 3Z','#dcac68','#714337',1.5);
    paint(c,'M-10 -14L42 -17 37 -14 2 -11 -3 -7Z','#ffdf8a');
    if(i%3===1){
      paint(c,'M-6 -6L22 -15 17 -5 29 0Q21 9 9 3Q19 23 8 37Q8 17 -4 16Q-17 27 -27 21L-12 2 -25 0Z','#48664a','#2e4034');
      paint(c,'M-18 -1L20 -13 5 -4 15 1 -7 1 -6 8Z','#b5be5e');
    }
    c.restore();
  }
  const shade=c.createLinearGradient(0,15,0,184);
  shade.addColorStop(0,'#17132922');shade.addColorStop(.65,'#141028a6');shade.addColorStop(1,'#110e22cd');
  c.fillStyle=shade;c.fillRect(0,15,600,180);
  c.restore();
}

function cauldron(c:Ink,t:number){
  c.save();c.translate(570,floor-17);
  paint(c,'M-6 4L-5 -190 -9 -204 3 -218 11 -204 6 -190 8 4Z','#513039','#2b2031',3);
  paint(c,'M2 -213L9 -204 5 -190 6 -22 1 -30Z','#dea05f');
  paint(c,'M-47 -187L20 -189 14 -176 -55 -177Z','#8e5a3d','#3b2625');
  paint(c,'M-40 -180L-5 -180 -5 -104 -22 -118 -39 -106Z','#496c44','#f4bb5b',2.5);
  paint(c,'M-37 -142Q-31 -123 -20 -124Q-9 -125 -9 -142ZM-35 -147L-12 -147 -10 -144 -36 -144Z','#ffdf80');
  glint(c,-23,-157,11);
  glow(c,2,-40,55,'#ffb34ca9');
  for(let i=0;i<6;i++){
    const f=((i*31+t)%60)/60;
    circle(c,Math.sin(i*5)*19,-45-43*f,(1-f)*6,'#fff7aa');
  }
  paint(c,'M-23 -45C-35 -10 -21 -4 -14 -5L-14 4H-6L-5 -3H12L14 4H21L18 -6Q33 -12 23 -45Z','#342c41','#2a1825',3);
  paint(c,'M-21 -44Q-26 -14 -11 -14L-14 -30 5 -29 18 -43Z','#736479');
  paint(c,'M-28 -51L27 -51 28 -44 -27 -42Z','#d99e4b','#371e2b');
  paint(c,'M-21 -54Q-7 -61 22 -54L24 -51 -24 -51Z','#fff093');
  glint(c,0,-27,11);
  c.restore();
}

function sheaf(c:Ink){
  paint(c,'M-29 -8Q-47 -20 -56 -11L-42 -5 -58 -2Q-49 9 -36 3L-46 17Q-32 18 -25 4Z','#81ae47','#2e4027',2);
  paint(c,'M-51 -11L-27 0 -43 11 -33 0 -52 -2 -37 -4Z','#d1ef77');
  paint(c,'M-36 2Q-27 -21 8 -9C28 1 36 -16 45 -9L33 -4Q43 -3 50 5Q41 1 25 5Q29 8 39 16L10 9Q-27 22 -36 2Z','#d97636','#4d2728',3);
  paint(c,'M-33 0Q-22 -15 9 -6L38 -8 8 -2 -18 0 9 4 27 2 12 8 -12 8Z','#ffbe4d');
  paint(c,'M-31 1Q-26 -8 -11 -7L4 -4 -13 -4 -16 -1Z','#ffec97');
  paint(c,'M-8 -12L-1 -12 6 11 -1 12ZM4 -11L12 -10 3 13 -4 12Z','#a54836','#591f2e',1.7);
  glint(c,0,0,8);
}
function choose(c:Ink,choice:number){
  label(c,'Choose your wildroot',300,43,35);
  for(let i=1;i<=3;i++){
    const lit=choice===i;
    c.save();c.translate(i*196-92,151);
    if(lit)glow(c,0,0,149,'#ffd86980');
    paint(c,'M-82 -60L-64 -76H65L82 -57 81 62 66 78 -64 78 -81 63Z',lit?'#374533ee':'#35222de3',lit?'#ffdf84':'#b88759',lit?5:3);
    paint(c,'M-73 -58L-59 -68H59L73 -56 72 -50 57 -63 -56 -63 -72 -48ZM-73 57L-58 69H58L73 55 73 50 56 64 -57 64 -73 48Z',lit?'#ffd179':'#986c52');
    label(c,i+(i===1?' sheaf':' sheaves'),0,-43,26,lit?'#e0f89a':'#f8e7cf',136);
    for(let j=0;j<i;j++){
      c.save();c.translate(0,(j-(i-1)/2)*17);c.scale(.82,.67);sheaf(c);c.restore();
    }
    label(c,marks[i]+(i===1?' mark':' marks'),0,44,27,lit?'#ffda7b':'#f8e7cf');
    if(lit){glint(c,0,78,19);glint(c,-80,0,9);glint(c,80,0,9);}
    c.restore();
  }
}


function cart(c:Ink,x:number,count:number,t:number,speed:number,brake:boolean,drive:boolean,spill:number){
  const stride=(x-start)*.098;
  const moving=Math.min(1,speed*2.6);
  const lean=brake?-1:drive?1:0;
  const bob=Math.abs(Math.sin(stride))*4*moving+Math.sin(t*.074)*1.5;
  c.save();c.translate(x,floor);
  c.fillStyle='#26182799';c.beginPath();c.ellipse(-42,0,82,10,0,0,tau);c.fill();
  c.save();c.translate(-82,-4);
  // Far leg, bent and bearing weight. Opposite stride on the near side.
  for(const side of [1,-1]){
    c.save();
    const hind=side<0;
    const swing=side*Math.sin(stride)*15*moving;
    const rise=brake?0:Math.max(0,-side*Math.cos(stride))*9*moving;
    c.translate(side*13+swing*(brake?.1:.75),-rise);
    c.rotate(side*.12);
    paint(c,'M-16 -42L5 -44 15 -28 11 -16 19 -9 21 -2 15 2H-12L-17 -4 -12 -18 -16 -30Z',hind?'#75736a':'#585667','#2e2534',3);
    paint(c,'M-13 -17L9 -21 11 -15 -13 -10ZM-11 -7L0 -13 12 -10 15 -5 -3 -1Z',hind?'#a9a18d':'#83786f');
    paint(c,'M3 0L4 -6 7 -8 10 -7 11 0ZM13 0L13 -6 17 -4 20 0Z','#c9b393','#4c3a3a',1.4);
    c.restore();
  }
  c.translate(lean*6,-bob+count*2+Math.sin(spill*.23)*spill*.17);
  // A cracked gneiss back, patched moss, and a broad leather belt.
  paint(c,'M-28 -25Q-43 -40 -36 -73Q-26 -111 10 -98Q35 -93 31 -58L23 -33 13 -27Z','#636675','#241e2a',4);
  paint(c,'M-32 -61Q-37 -91 -4 -95L24 -75 24 -53 2 -36 -18 -42Z','#919286');
  paint(c,'M-36 -62L-25 -79 -13 -75 -20 -67 -13 -56 -24 -40 -35 -44Z','#3b4055');
  paint(c,'M-37 -44Q-5 -33 26 -45L26 -32Q-2 -20 -35 -32Z','#814029','#35202c',3);
  paint(c,'M5 -40L17 -42 18 -31 7 -30Z','#ecaa52','#3a2031');
  paint(c,'M-33 -51L-24 -55 -20 -48 -24 -32 -32 -37ZM-31 -68L-26 -74 -24 -66 -30 -60Z','#ada18b');
  // Broad brow, rounded ears, two little tusks and amber eyes.
  c.save();c.translate(4+lean*2,-98+(brake?0:4));
  c.rotate(brake?-.18:drive?.095:0);
  paint(c,'M-29 4L-35 -6Q-30 -37 5 -36Q29 -35 32 -8L34 8Q41 38 11 38Q-20 42 -22 16Z','#797d79','#29212e',3.7);
  paint(c,'M-14 -22L8 -34Q31 -29 30 -14L23 2 -3 7 -18 -3Z','#a8a18a');
  paint(c,'M-19 1C-39 -22 -46 -6 -31 8Q-23 20 -18 9Z','#76756f','#27202c',3);
  paint(c,'M-35 -5Q-33 -12 -21 2L-24 8 -30 4Z','#443648');
  paint(c,'M-10 13Q7 7 32 11Q39 36 14 35L-4 31 -13 23Z','#565564');
  paint(c,'M-14 -6Q-8 -14 11 -6L20 -7 32 -13 31 4 19 3 8 6 -7 2Z','#3b2b33');
  if(t%239<231){
    circle(c,4,-1,4.6,'#ffcf53');circle(c,26,-4,4,'#ffcf53');
    circle(c,6,-1,2.6,'#2c1820');circle(c,28,-4,2.2,'#2c1820');
  }
  paint(c,'M-16 -5Q-9 -23 11 -8L8 -3Q-3 -9 -16 -5ZM18 -10Q25 -25 35 -15L33 -10 20 -6Z','#c4baa3','#40313c',2.1);
  paint(c,'M11 -10L23 -7Q41 11 20 12Q-3 11 11 -10Z','#9d9384','#402f37',2.4);
  paint(c,'M14 -8L21 -6 28 2 14 5 8 2Z','#d0bda3');
  paint(c,'M9 6L15 7 12 10ZM25 6L30 4 26 9Z','#4b3741');
  paint(c,'M-8 20Q13 9 32 17L26 22Q12 17 -8 20Z','#352335');
  paint(c,'M-7 18L-2 5 3 16ZM26 16L32 6 33 18Z','#ffdf9b','#392936',1.8);
  paint(c,'M-5 24L9 21 26 23 26 28 17 32 5 32Z','#99948a');
  paint(c,'M-31 -12Q-41 -23 -31 -27Q-27 -40 -18 -37Q-12 -46 0 -40Q11 -43 24 -32L14 -33 20 -25 11 -29 -2 -27 -12 -17 -13 -25 -24 -20 -20 -13Z','#5c843b','#344734',2);
  paint(c,'M-30 -25L-21 -35 -13 -34 -10 -40 2 -37 9 -40 19 -34 -5 -34 -2 -30 -17 -28Z','#a1c556');
  paint(c,'M-14 -34Q-26 -36 -31 -49Q-12 -51 -14 -34ZM-9 -34Q-14 -51 5 -54Q4 -39 -9 -34Z','#a9ce63','#344734',2);
  c.restore();
  // Anchor the fist to the cart as the shoulders dip.
  c.save();c.translate(-lean*6,bob-count*2);
  paint(c,'M-26 -79Q-5 -85 2 -66L21 -57 36 -64 47 -55 44 -43Q34 -38 25 -42L-6 -44 -16 -54 -28 -52 -37 -63Z','#777d80','#2e2334',3.6);
  paint(c,'M-34 -65L-25 -76 -11 -76 -4 -71 -20 -70 -24 -63ZM-8 -64L21 -55 15 -51 -5 -56ZM27 -53L36 -60 44 -55 34 -52Z','#abb0a0');
  paint(c,'M-30 -68L-25 -75 -22 -73 -8 -79 -2 -71 -17 -72 -19 -62Z','#759944');
  paint(c,'M5 -65L16 -63 10 -43 0 -44Z','#76382d','#402532',2);
  c.restore();c.restore();
  // The cart and the bound amber roots. Keep the contact patch of the
  // single wheel centred on x so touching flame with a leaf is harmless.
  c.save();c.translate(0,-Math.sin(2*stride)*1.5*moving);
  for(let i=0;i<count;i++){
    c.save();c.translate(4,-59-21*i);c.rotate((i%2?1:-1)*.077);c.scale(.67,.89);sheaf(c);c.restore();
  }
  paint(c,'M-46 -52L40 -52 31 -22 -29 -22 -36 -44 -46 -45Z','#854434','#271b29',3.5);
  paint(c,'M-38 -50H38L37 -44H-34ZM-34 -39H35L34 -36H-32ZM-30 -32H32L31 -27H-28Z','#d38744');
  for(const k of [-1,1]){
    c.save();c.scale(k,1);
    paint(c,'M18 -54L27 -54 22 -23 13 -23Z','#ca9056','#4e3034');
    circle(c,22,-49,2,'#3f2930');
    c.restore();
  }
  c.restore();
  c.save();c.translate(0,-21);c.rotate(x/21);
  circle(c,0,0,22,'#713523','#2e1b2a',4);
  circle(c,0,0,17,'#382531','#e59949',3);
  for(let i=0;i<4;i++){c.rotate(Math.PI/4);c.fillStyle='#b56d3a';c.fillRect(-2,-16,4,32);}
  circle(c,0,0,7,'#ffce73','#513039',2);circle(c,0,0,3,'#57322a');
  c.restore();c.restore();
}


function dust(c:Ink,x:number,t:number,braking:boolean){
  for(let i=0;i<9;i++){
    const f=(i*11+t)%29/29;
    const px=x-(braking?103:12)-f*28;
    circle(c,px,floor-2-f*(25+Math.cos(i)*13),2+f*6,braking?'#ffe89285':'#f7dec15e');
    if(braking&&i%2===0)glint(c,x-12-40*f,floor-4-18*Math.sin(f*Math.PI),8*(1-f),'#ffdc76');
  }
}

// Back the cart off the hearthstone, then pitch the sheaves into the
// cauldron one by one. The score is already settled at the threshold.
function deliver(c:Ink,load:number,t:number,elapsed:number){
  const back=clamp(elapsed/19,0,1);
  const x=finish-46*(1-(1-back)**2);
  const passed=Math.max(0,elapsed-18);
  const left=Math.max(0,load-Math.ceil(passed/21));
  cart(c,x,left,t,back<1?1:0,back<1,false,0);
  if(passed>0&&passed<=21*load){
    const f=((passed-1)%21)/20;
    c.save();
    c.translate(x+4+(566-x)*f,floor-66-left*21*(1-f)-Math.sin(Math.PI*f)*91);
    c.rotate(f*2.03);c.scale(.67-.42*f,.89-.62*f);sheaf(c);c.restore();
  }
  // The splash belongs to each sheaf landing, after the cart has backed away.
  for(let i=1;i<=load;i++){
    const f=(passed-i*21)/Math.min(22,72-i*21);
    if(f<0||f>=1)continue;
    glow(c,570,floor-75,99-48*f,'#ffe975cb');
    for(let k=0;k<11;k++){
      const x=570+(k-6)*9*f;
      const y=floor-71-(38+(k*29)%55)*4*f*(1-f);
      glint(c,x,y,(1-f)*12,'#fff3a7');
    }
  }
  if(passed>=21*load)glow(c,570,floor-75,58,'#ffe975ab');
}

function fire(c:Ink,{x,burn}:Scar,f:number,t:number){
  c.save();c.translate(x,floor);
  const hot=f>=0;
  const swell=hot?Math.min(1,(burn-f)/20):1+f/warning;
  glow(c,0,-7,43+swell*28,hot?'#ff4f32df':'#f62835df');
  paint(c,'M-32 3L-11 -18 4 -11 22 -21 30 -2 24 15 9 12 -3 23 -13 2Z','#4a1a27','#e14221',3);
  paint(c,'M-30 4L-16 -3 -19 -8 1 -5 14 -20 11 -8 26 -3 12 0 18 10 1 1 -4 18 -10 -1Z',hot?'#ffee60':'#ff7550');
  if(!hot){
    const y=-349+305*swell*swell;
    c.save();c.translate(0,y);
    glow(c,0,0,57,'#ff411ee6');
    paint(c,'M-27 -8L-15 -71 -9 -54 0 -135 17 -49 25 -62 25 8Z','#ff6237b3');
    paint(c,'M-19 -3L-8 -61 1 -26 12 -76 21 8Z','#ffe862c4');
    c.save();c.rotate(t*.07);
    paint(c,'M-21 -4L-10 -23 17 -14 24 9 6 23 -14 16Z','#84212e','#ffdd58',4);
    paint(c,'M-20 -4L-10 -19 0 -9 -8 10ZM17 -14L5 -5 9 19 19 6Z','#d94726');
    c.restore();c.restore();
  }else for(let i=-1;i<=1;i++){
    c.save();c.translate(i*17,2);c.scale(.73,(1-Math.abs(i)*.28)*swell*(1+Math.sin(t*.24+i*9)*.12));
    paint(c,'M-18 0Q-36 -20 -17 -56L-11 -39Q8 -68 -4 -98Q25 -80 15 -43L23 -55Q38 -10 16 0Z','#df2e1e','#fe7d29',4);
    paint(c,'M-11 0Q-22 -27 -7 -42L-5 -29Q10 -54 3 -72Q29 -13 12 0Z','#ffb127');
    paint(c,'M-4 0Q-12 -19 3 -34L10 -17 7 0Z','#fff694');
    c.restore();
  }
  if(hot)for(let i=0;i<12;i++){
    const p=(t+i*9)%47/47;
    glint(c,Math.sin(i*3.13+p*8)*31,-97*p,8*(1-p)*swell,'#ffd46a');
  }
  c.restore();
}
function footing(c:Ink,x:number,end:number,scars:Scar[],age:number,immune:number){
  // The crimson bands and wheel marker share the same coordinate space
  // below the road. The player can see exact margins even behind the cart.
  c.save();c.translate(0,floor+45);
  c.fillStyle='#21192bea';c.fillRect(start-14,-6,finish-start+28,12);
  c.fillStyle='#dfb86e';c.fillRect(start-12,-2,finish-start+24,4);
  for(const spot of scars){
    const f=phase(spot,age);
    if(f>=spot.burn||spot.x+reach<x)continue;
    const hot=f>=0;
    c.save();c.translate(spot.x,0);
    c.fillStyle=hot?'#ff533b':'#ffc25d';c.fillRect(-reach,-8,reach*2,16);
    for(let i=-reach;i<=reach;i+=10){
      c.fillStyle=hot?'#721e27':'#7f482a';
      c.fillRect(i-1,-7,3,i%reach===0?18:11);
    }
    if(!hot)label(c,'!',0,1,33,'#ffdf9e');
    else{
      c.fillStyle='#ffe388';c.fillRect(-reach,9,reach*2*(1-f/spot.burn),4);
    }
    c.restore();
  }
  c.save();c.translate(x,0);
  circle(c,0,0,12,immune?'#9addf4':'#d7f488','#212230',4);
  paint(c,'M0 -19L-8 -28H8Z','#f1ffe4','#142433',2);
  c.restore();
  if(end-x>3){
    c.save();c.translate(end,0);
    paint(c,'M-3 2Q-21 -14 13 -32Q24 -7 1 1V13H-2Z','#ffd45d','#4c2528',3);
    paint(c,'M-3 3L11 -24 2 -3Z','#8e3d2c');
    c.restore();
  }
  c.restore();
}
