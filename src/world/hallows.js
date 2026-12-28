// @ts-nocheck
/* The Hallows. Each piece of metalwork, stone or foliage is batched per
 * pivot. Heights are relative to ground, except for the two sky wards. */
import * as T from 'three';
import { M, rng, makeNoise, clamp, lerp, smooth, TAU, glowSprite, U } from './look.js';
import { Batch, around, blend, p, shade, v } from './hallow-forms.js';

const { sin, cos, PI, atan2, abs, min, max, sqrt, pow, exp } = Math;
const gold = 0xefb862, gilt = 0xffdd88, bronze = 0xa15d32, copper = 0xd87f46;
const ink = 0x171931, enamel = 0x303467, iron = 0x43465b, ice = 0x88deff;
const stone = 0x766f89, ash = 0xb7acc1, oak = 0x82482f, teak = 0xb67542;
const metal = { r:.31, m:.56, rim:.72, grain:{scale:24,amt:.18}, exposed:true };
const rock = { r:.88, rim:.58, grain:{scale:7,amt:.4}, exposed:true };
const gem = { r:.19, m:.17, rim:.92 };
// Thin inclusions run up each shard. A hard change in the environment
// reflected by neighbouring faces keeps its cut legible in dim light.
function polish(mesh) {
  const mat = mesh.material, patch = mat.onBeforeCompile;
  mat.customProgramCacheKey = () => 'hallow-quartz';
  mat.onBeforeCompile = sh => {
    patch(sh);
    sh.vertexShader = 'varying vec3 vQuartz;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvQuartz=position;');
    sh.fragmentShader = 'varying vec3 vQuartz;\n' + sh.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 sight = normalize(vViewPosition);
      vec3 ref = reflect(-sight,normal);
      vec2 grain = vQuartz.xz*vec2(48.,34.) + vQuartz.y*vec2(2.,-4.);
      float streak = pow(max(0.,sin(grain.x+grain.y+sin(grain.x*.62))),12.);
      float edge = pow(1.-max(0.,dot(sight,normal)),2.);
      float glint = smoothstep(.29,.62,ref.y)*.8+pow(abs(ref.x),8.);
      outgoingLight = outgoingLight*(.53+glint*.35) + diffuseColor.rgb*(streak*.32+glint*.8)
        + vec3(.19,.87,.79)*(edge*.75+pow(glint*.59,5.));
      #include <opaque_fragment>`);
  };
}
const signs = [-1,1];

function halo(g,q,c,size,opacity=.36,k=1.35) {
  const h = glowSprite(c,size,opacity,k); h.position.copy(q); g.add(h);
  return h;
}
function lamp(g,q,c,k,r) {
  const l = new T.PointLight(c,k,r,2); l.position.copy(q); g.add(l);
  return l;
}
function loop(b,q,r,w,c,angle=0,squash=1,n=24) {
  const path = Array.from({length:n+1},(_,i) => p(angle,0,sin(i*TAU/n)*r,cos(i*TAU/n)*r*squash).add(q));
  b.sweep(path,w,c,7,0,1,p(angle,1,0));
}
function pendant(b,q,r,c,a=0) {
  b.stone(q,r,r*1.55,r*.82,bronze,0,a,4);
  b.stone(q.clone().add(p(a,r*.42,0)),r*.78,r*1.28,r*.79,c,shade(c,.52),a,4);
}

// A pointed, double-ended crystal with irregular lightning-bright facets.
function shard(b,q,h,w,dark,light,angle=0,tilt=0,n=7) {
  const rows = [[0,0],[.75,.22],[1,.57],[.84,.72],[0,1]];
  b.skin(rows.length,n,(j,t,i) => {
    const [rad,y] = rows[j], k = .5+.45*sin(i*7.6+j*2.8);
    const r = w*rad*(.95+.08*cos(i*7));
    const dy = h*(y+sin(i*5+j)*rad*.05);
    const z = cos(t)*r;
    const pt = p(angle,z*cos(tilt)+dy*sin(tilt),dy*cos(tilt)-z*sin(tilt),sin(t)*r).add(q);
    const col = blend(dark,light,[.16,.02+k*.27,.1+.46*k,.28+.45*k,.95][j]);
    return b.vertex(pt,col,shade(col,[.2,.45,.57,.68,1.15][j]));
  },true);
}

// The same liquid moves from the brew kettle into the two bowls of the spring.
function pool(g,h,r,brew) {
  const m = new T.Mesh(new T.CircleGeometry(r,64), new T.ShaderMaterial({
    uniforms:{ time:U.uTime, brew:{value:brew ? 1 : 0} },
    vertexShader:`varying vec2 vUv;
      void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader:`varying vec2 vUv; uniform float time, brew;
      void main(){
        vec2 p=vUv*2.-1.;
        float r=length(p), t=time*1.5;
        float a=atan(p.y,p.x)+r*3.2-t*.62;
        float w=sin(3.*a+sin(7.*a+r*3.+t)*.34)+.32*sin(r*13.-t);
        float caustic=sin(r*27.-t*3.+sin(p.x*14.+t)+cos(p.y*16.+t));
        float v=mix(.5+.3*caustic+.15*w,.53+.36*w,brew);
        vec3 col=mix(mix(vec3(.006,.054,.273),vec3(.008,.176,.108),brew),
          mix(vec3(.103,.84,1.64),vec3(1.23,1.41,.239),brew),v);
        float threads=sin(17.*p.x+t+sin(13.*p.y-t*.7))+sin(22.*p.y+t+cos(11.*p.x+t*.7));
        col+=vec3(.047,.193,.201)*threads*.26;
        col+=vec3(.47,.73,.59)*smoothstep(.721,1.03,v+threads*.073);
        col*=1.-.65*smoothstep(.78,1.,r);
        gl_FragColor=vec4(col,1.);
      }`
  }));
  m.rotation.x = -PI/2; m.position.y = h; g.add(m);
}

function cauldron(g,ups,distant) {
  const b = new Batch(distant), fire = new Batch(distant), coals = new Batch(distant), r = rng(15);
  // The rolled lip folds back into a dark inner wall above the whirlpool.
  b.lathe([[0,.62,bronze],[.55,.62,copper],[.92,.8,bronze],[1.25,1.07,0x59353a],
    [1.4,1.4,0x693d42],[1.43,1.61,0x52323d],[1.39,1.78,0x326065],[1.24,2.02,ink],
    [1.23,2.15,0x327070],[1.31,2.24,bronze],[1.41,2.27,copper],[1.45,2.3,gold],
    [1.45,2.38,gilt],[1.41,2.43,gold],[1.25,2.43,bronze],[1.2,2.39,0x59ac88],
    [1.19,2.31,0x2a7960],[1.13,2.08,ink],[0,1.91]],ink,56);
  b.band(1.432,1.78,.078,.072,gold,56);
  b.band(1.299,2.12,.09,.066,copper,56);
  b.band(1.294,1.12,.09,.055,copper,56);
  around(24,(a,i)=>{
    b.sweep([p(a-.14,1.419,1.79),p(a,1.27,2.076),p(a+.14,1.419,1.79)],.022,gold,5);
    b.stone(p(a,1.346,1.87),.047,.058,.05,i%2 ? gilt : 0x83ffff,0,a,4);
    b.curve([p(a,.59,.643),p(a,1.093,.914),p(a,1.245,1.05),p(a,1.29,1.13)],6,
      k=>.015+.042*sin(PI*k),bronze,6);
  });
  around(6,(a,i)=>{
    const c = i%2 ? 0x72dfc2 : 0xffc347;
    for (const s of signs) {
      b.curve([p(a,1.412,1.64),p(a+s*.12,1.446,1.53),p(a+s*.32,1.42,1.32),
        p(a+s*.43,1.443,1.53),p(a+s*.31,1.438,1.6),p(a+s*.285,1.441,1.48)],
        16,k=>.024+.023*sin(PI*k),k=>blend(bronze,gilt,k),6);
    }
    b.stone(p(a,1.395,1.435),.245,.303,.131,gold,0,a,8);
    pendant(b,p(a,1.49,1.435),.149,c,a);
  });
  around(3,a=>{
    // Land the leg vertically in its socket so the flared foot seals it
    // from every angle, including the underside of a lifted cauldron.
    b.curve([p(a,.949,1.017),p(a,1.258,.972),p(a,1.374,.796),p(a,1.388,.519),
      p(a,1.388,.293),p(a,1.388,.139)],14,k=>.126+.083*cos(k*PI*.5)**4+.029*smooth(.73,.98,k),
      k=>blend(0x374b4e,bronze,cos(k*PI)**2),9);
    b.lathe([[0,.014],[.203,.014],[.239,.045,gold],[.247,.092,gilt],[.234,.132,bronze],
      [.196,.153],[.179,.202,gold],[.177,.229,gilt],[.124,.248],[.096,.236]],bronze,14,p(a,1.388,0));
    b.stone(p(a,1.42,.892),.188,.24,.179,gold,0,a);
    pendant(b,p(a,1.55,.91),.102,0xff8a39,a);
    b.band(.183,.42,.064,.11,gold,12,p(a,1.388,0));
  },PI/3);
  for(const s of signs) {
    const a = s*PI/2;
    b.sweep([p(a,1.744,2.99,-.1),p(a,1.744,2.99,.1)],.129,bronze,12);
    b.sweep([p(a,1.744,2.99,-.073),p(a,1.744,2.99,.073)],.136,gold,12);
    for(const m of signs) {
      b.curve([p(a,1.26,1.965,m*.28),p(a,1.58,2.23,m*.33),p(a,1.86,2.78,m*.36),
        p(a,1.77,2.95,m*.25),p(a,1.744,2.99,0)],18,
        k=>.09+.029*cos(k*PI*2),k=>blend(bronze,gold,k),9);
      b.stone(p(a,1.5,2.17,m*.317),.153,.16,.14,copper,0,a);
      b.sweep([p(a,1.654,2.353,m*.34),p(a,1.725,2.488,m*.35)],.12,gold,10);
    }
  }
  // Anchor each flame in the coal bed. The tips curl out around the
  // copper belly, where the high side of the kettle gives them more room.
  const gust = [[],[]], white = shade(0xffad36,2.06), red = shade(0xf13904,1.13);
  const rows = distant ? 5 : 9;
  around(13,(a,i)=>{
    coals.stone(p(a,.87,.181),.245,.166,.214,i%2 ? stone : iron,0,a,6);
    const root = .503+r()*.223, height = .313+.078*r()+.35*(root-.52);
    const phase = i*2.47;
    fire.skin(rows,distant ? 4 : 6,(j,theta)=>{
      const k = j/(rows-1), tip = k*k, w = .122*(1-tip)*(.76+.24*sin(6*k));
      const q = p(a,root+.16*k+.77*cos(theta)*w,.149+height*k,
        sin(theta)*w+.043*sin(6*k+phase));
      // Two relative poses make each tongue respond out of phase while
      // keeping the animation to a pair of weights and one draw call.
      for(let n=0;n<2;++n) {
        const b = phase+k*3.4+n*PI/2;
        const shift = p(a,.037*tip*cos(b),.065*k*sin(b),.087*tip*cos(b+.6));
        gust[n].push(shift.x,shift.y,shift.z);
      }
      return fire.vertex(q,blend(0xffb01c,0xc12102,k),blend(white,red,smooth(.24,.93,k)));
    });
  });
  coals.lathe([[.03,.03],[.84,.1],[.79,.19,bronze,0xff3412],[0,.32,copper,0xff9a19]],ink);
  b.mesh(g,metal).name = 'Cauldron · kettle';
  coals.mesh(g,rock).name = 'Cauldron · embers';
  const flames = fire.mesh(g,gem); flames.name = 'Cauldron · flames';
  flames.geometry.morphTargetsRelative = true;
  flames.geometry.morphAttributes.position = gust.map(path=>new T.Float32BufferAttribute(path,3));
  flames.updateMorphTargets();
  const ember = lamp(g,v(0,.51),0xff6931,1.7,4);
  lamp(g,v(0,2.8),0xabff92,1.45,5);
  pool(g,2.302,1.208,true);
  const haze = halo(g,v(0,2.59),0xa0ff88,3.6,.31);
  const bubbles = new T.InstancedMesh(new T.SphereGeometry(1,distant ? 6 : 10,distant ? 4 : 6),
    M(0x7cffaf,{e:0xaaff84,ei:.76,t:true,o:.77,r:.12,dw:false,flat:false}),18);
  bubbles.frustumCulled = false; g.add(bubbles);
  const m = new T.Matrix4();
  ups.push(t=>{
    flames.morphTargetInfluences[0] = .77*sin(t*10)+.23*sin(t*17);
    flames.morphTargetInfluences[1] = .77*cos(t*10)+.23*cos(t*17);
    ember.intensity = 1.48+.26*sin(t*13)+.21*sin(t*7);
    haze.material.opacity = .26+.086*sin(t*3);
    for(let j=0;j<bubbles.count;j++) {
      const k = (j*.616+t*(.35+.12*cos(j)))%1, a = j*2.37+k*1.3;
      const w = (.08+.04*sin(j*3.26))*(1-k*k);
      bubbles.setMatrixAt(j,m.makeScale(w,w,w).setPosition(p(a,.66+.22*cos(j),2.3+k*(1.39+.45*cos(j*5)))));
    }
    bubbles.instanceMatrix.needsUpdate = true;
  });
}

function lantern(g,ups,distant) {
  const b = new Batch(distant), pane = new Batch(distant), flame = new Batch(distant);
  const blue = 0x436cdf, aqua = 0x79eeff;
  const dome = [[.9,.787],[.91,.896,bronze],[.88,.954,gold],[.813,1.018],[.64,1.116,enamel],
    [.47,1.31,ink],[.27,1.482,enamel],[.15,1.52,gold],[.171,1.61,gilt],[.086,1.69],[0,1.74]];
  b.lathe(dome,bronze,8,v(),0,true);
  b.lathe([[0,-1.61],[.108,-1.481,gilt],[.129,-1.391],[.27,-1.322,gold],[.61,-1.21,enamel],
    [.747,-1.08,ink],[.788,-1.02],[.806,-.961,gilt],[.785,-.902],[.564,-.88],[0,-.894]],bronze,8,v(),0,true);
  const glass = [[.642,-.925,0x244ed8],[.763,-.59,0x1068c7],[.811,-.19,ice],
    [.786,.37,0x249cf5],[.743,.81,blue]];
  pane.lathe(glass,ice,8,v(),0,true);
  for(const [h,r] of [[-.886,.724],[.842,.912],[.713,.806]]) b.band(r,h,.098,.065,gold,8);
  around(8,(a,i)=>{
    // Mullions follow the glass exactly. Twin ogees meet at each pane's crown.
    b.curve(glass.map(([r,h])=>p(a,r+.012,h)),12,.047,gold,7);
    b.curve(dome.slice(1,8).map(([r,h])=>p(a,r,h+.007)),12,.029,gilt,6);
    b.curve([p(a,.76,-1.04),p(a,.574,-1.24),p(a,.19,-1.406)],8,.03,gold,6);
    for (const s of signs) {
      const k = a+s*PI/8;
      b.curve([p(a,.797,-.31),p(a+s*.062,.806,.186),p(k-s*.09,.749,.43),p(k,.707,.688)],
        14,.029,gold,6);
      b.curve([p(a,.806,-.175),p(a+s*.067,.776,-.451),p(k,.695,-.652)],
        10,.025,gold,6);
      b.curve([p(a,.89,.894),p(a,.995,1.058,s*.06),p(a,.935,1.132,s*.124),p(a,.862,1.08,s*.103)],10,
        x=>.032-.016*x,gilt,6);
      b.sweep([p(k,.781,1.006),p(k,.583,1.156,s*.106),p(k,.269,1.514)],.016,gold,5);
    }
    const mid = a+PI/8;
    pendant(b,p(mid,.718,.675),.092,aqua,mid);
    b.stone(p(mid,.615,1.132),.077,.103,.069,ice,0x225fea,mid,4);
    pendant(b,p(mid,.673,-.692),.095,blue,mid);
    const dy = i%2 ? .34 : .57;
    b.curve([p(a,.78,-1),p(mid,.67,-1.39),p(a+PI/4,.78,-1)],12,.013,gold,5);
    b.sweep([p(a,.77,-1),p(a,.77,-1-dy)],.016,gilt,5);
    b.stone(p(a,.77,-1-dy),.046,.061,.046,gold,0,a);
    b.stone(p(a,.77,-1.139-dy),.054,.122,.054,aqua,shade(blue,.36),a,5);
  });
  loop(b,v(0,1.749),.141,.039,gold,PI/2);
  loop(b,v(0,2.084),.283,.044,gold,0,.825);
  loop(b,v(0,-1.601),.094,.028,gold);
  b.stone(v(0,-1.875),.127,.271,.127,ice,shade(aqua,.33));
  b.stone(v(0,-2.159),.057,.067,.057,gold);
  b.mesh(g,metal).name = 'Lantern · housings';
  pane.mesh(g,{t:true,o:.41,r:.09,m:.14,dw:false,ds:true,e:0x1547ba,ei:.59}).name = 'Lantern · glass';
  flame.lathe([[0,-.703,aqua,blue],[.146,-.414,ice,0x4493ff],[.27,-.211,ice,0x9ffcff],
    [.289,-.04,ice,shade(ice,2)],[.221,.173,ice,0xffffff],[.106,.324,aqua,ice],[0,.66,aqua,blue]],ice,16);
  const orb = flame.mesh(g,gem); orb.name = 'Lantern · flame';
  const light = halo(g,v(),0x5edcff,3.4,.48);
  lamp(g,v(),0x7fd8ff,.68,10);
  ups.push(t=>{
    g.rotation.z = sin(t*.6)*.06;
    orb.scale.set(1+.06*sin(t*3.1),1+.1*sin(t*2.1),1+.06*sin(t*3.1));
    light.material.opacity = .35+.1*sin(t*2.2);
  });
}

function heart(g,ups,distant) {
  const base = new Batch(distant), quartz = new Batch(distant), rings = [];
  const green = 0x51ffd9;
  base.lathe([[0,0],[1.52,0],[1.55,.112,enamel],[1.43,.211],[1.19,.253,gold],[1,.365],
    [.827,.511,enamel],[.63,.779],[.626,.884,gold],[.785,.95],[.843,1.09,enamel],
    [.731,1.15,gold],[.38,1.14,ink,0x286965],[0,.946,ink,green]],ink,12,v(),0,true);
  base.band(1.526,.156,.083,.051,gold,12);
  base.band(.727,.762,.135,.094,gold,12);
  around(12,(a,i)=>{
    base.curve([p(a,1.45,.146),p(a,.89,.484),p(a,.683,.881),p(a,.793,1.092)],10,
      k=>.063+.047*cos(k*PI*2),i%2 ? gold : bronze,7);
    base.stone(p(a,1.26,.262),.09,.089,.153,green,shade(green,.29),a,5);
    if (i%2) shard(base,p(a,.65,1.05),.51,.104,0x15636f,green,a,.28,5);
  });
  const well = base.mesh(g,metal);
  well.scale.y = .89; well.name = 'Heart · well';
  shard(quartz,v(0,-1.58),3.15,.769,0x033d56,0x58ffdc,0,0,8);
  around(5,(a,i)=>{
    const h = 1.37+.47*sin(i*4);
    shard(quartz,p(a,.761,-1.08+.28*cos(i*3)),h,.204,0x095b65,0x87fff1,a,.277,5);
  });
  const core = quartz.mesh(g,gem);
  polish(core);
  core.name = 'Heart · crystal';
  // Allow for both faces of each jewel, the floating crystal at full
  // lift and the tips of the six shards rising above the well. Every
  // ring can pass through vertical without changing its spin.
  const y = 4.118;
  core.position.y = y;
  for(let i=0;i<3;i++) {
    const b = new Batch(distant), r = 1.888+.368*i;
    b.lathe([[r-.066,-.079],[r,-.094,gilt],[r+.04,-.07,gold],[r+.04,.07,bronze],
      [r,.094,gilt],[r-.066,.079],[r-.066,-.079]],bronze,80);
    b.lathe([[r+.042,-.05],[r+.047,0,i===1 ? enamel : 0x227769],[r+.042,.05]],ink,80);
    around(48,(a,j)=>{
      if(j%6===0) {
        b.stone(p(a,r,0),.157,.187,.135,gold,0,a,4);
        b.stone(p(a,r+.086,0),.092,.14,.083,i===1 ? 0xffad48 : green,shade(green,.4),a,4);
      } else b.sweep([p(a,r+.047,-.057),p(a,r+.047,j%3===0 ? .047 : .001)],.012,gilt,4);
    });
    const m = b.mesh(g,metal); m.name = 'Heart · ring '+(i+1); m.position.y = y; rings.push(m);
  }
  halo(g,v(0,y),green,4,.2);
  ups.push(t=>{
    core.rotation.y = t*.3; core.position.y = y+.097*sin(t*1.1);
    rings.forEach((r,i)=>{
      r.rotation.set([1.53,1.02,.55][i]+sin(t*(.45+i*.2))*.16,t*(.48-i*.39)+i*.96,t*.27+i,'YXZ');
    });
  });
}

// Veil Moon. Sample a single height field in 3D to avoid a seam down the
// meridian. Broad basins have central peaks and rays of pale ejecta.
function moon(g,ups,distant) {
  const random = rng(17), noise = makeNoise(17), surface = new Batch(distant), arc = new Batch(distant);
  const craters = [];
  for(let i=0;i<87;i++) {
    const a = random()*TAU, el = Math.asin(random()*2-1);
    craters.push({ q:p(a,cos(el),sin(el)), u:p(a+PI/2,1,0), size:.047+.199*random()**3 });
  }
  const rows = distant ? 34 : 88;
  surface.skin(rows+1,distant ? 52 : 152,(j,a)=>{
    const el = PI*(j/rows-.5), q = p(a,cos(el),sin(el));
    const {x,y,z} = q;
    const rough = noise(x*8+z*14,y*14+z*3,3);
    const maria = smooth(.34,.69,noise(4*x+z,3*y-z*2,4)+rough*.18);
    let radius = 1.016+.033*(rough-.5)-maria*.015, pit=0, crest=0, ray=0;
    for(const c of craters) {
      const d = c.q.distanceToSquared(q);
      if (d > c.size*c.size*(c.size>.165 ? 9 : 2.25)) continue;
      const t = sqrt(d)/c.size + (rough-.5)*.11;
      if (t < 1.5) {
        const wall = exp(-((t-1)**2)*49);
        const peak = c.size>.165 ? .48*exp(-t*t*22) : 0;
        const depression = smooth(1,.43,t)-peak;
        radius += (wall*.103-depression*.25)*c.size;
        pit = max(pit,depression);
        crest = max(crest,wall+peak);
      }
      if (t>1 && c.size>.165) {
        const a = atan2(c.u.dot(q),y-c.q.y);
        ray = max(ray,pow(abs(sin(a*9+sin(a*14))),5)*smooth(3,1,t));
      }
    }
    let color = blend(0xf4e7fd,0x52457c,maria*.937);
    color = shade(color,.71+rough*.49);
    color = blend(color,0x362754,pit*.87);
    color = blend(color,0xfff2e8,min(1,crest*.91+ray*.83));
    return surface.vertex(q.multiplyScalar(radius*1.15),color,shade(0x8974dd,.056+crest*.36));
  });
  const body = surface.mesh(g,{r:.93,rim:1.15,grain:{scale:37,amt:.49}});
  body.name = 'Moon · globe';
  // Refine the visible scar at each major impact without tessellating the
  // entire globe to the width of its rim. Match the physical depressions.
  {
    // Preserve the broad basins when the Moon is viewed from the Atlas.
    // Smaller scars are already painted into the coarse surface.
    const impacts = craters.sort((a,b)=>b.size-a.size).slice(0,32)
      .map(({q,size})=>new T.Vector4(q.x,q.y,q.z,1/(size*size)));
    const mat = body.material, compile = mat.onBeforeCompile;
    mat.customProgramCacheKey = () => 'veil-moon-'+impacts.length;
    mat.onBeforeCompile = sh => {
      compile(sh); sh.uniforms.uBasins = {value:impacts};
      sh.vertexShader = 'varying vec3 vMoon;\n'+sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvMoon=position;');
      sh.fragmentShader = 'varying vec3 vMoon; uniform vec4 uBasins['+impacts.length+'];\n'+sh.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        vec3 qMoon=normalize(vMoon);
        float fine=dot(sin(qMoon*98.),cos(qMoon.yzx*158.))*.023;
        float scar=0., shade=0.;
        for (int i=0; i<${impacts.length}; ++i) {
          vec4 c=uBasins[i]; vec3 d=qMoon-c.xyz;
          float t=dot(d,d)*c.w+fine;
          float ridge=1.-smoothstep(.04,.23,abs(1.-t));
          float pit=(1.-smoothstep(.66,.963,t))*smoothstep(.034,.59,t);
          float sun=clamp((d.x-d.y)*sqrt(c.w),-.56,.56);
          scar=max(scar,ridge*(.32+.4*sun));
          shade=max(shade,pit*(.34-.46*sun));
        }
        diffuseColor.rgb=mix(diffuseColor.rgb*(1.-shade),vec3(1.,.948,.958),scar);`);
    };
  }
  const veil = new T.Mesh(new T.SphereGeometry(1.375,distant ? 24 : 56,distant ? 14 : 34),new T.ShaderMaterial({
    depthWrite:false, transparent:true, blending:T.AdditiveBlending, uniforms:{time:U.uTime},
    vertexShader:`varying vec3 point; varying vec3 n; varying vec3 v;
      void main(){ point=position; n=normalMatrix*normal;
        vec4 mv=modelViewMatrix*vec4(point,1.); v=-mv.xyz; gl_Position=projectionMatrix*mv; }`,
    fragmentShader:`uniform float time; varying vec3 point; varying vec3 n; varying vec3 v;
      void main(){
        float f=1.-abs(dot(normalize(n),normalize(v)));
        float t=point.y*11.+time+sin(point.x*5.+time*.6)+sin(point.z*4.-time);
        float silk=.5+.5*sin(t+sin(t*3.));
        gl_FragColor=vec4(mix(vec3(.16,.14,.82),vec3(.55,.19,.85),silk), f*f*(.51+.28*silk));
      }`
  }));
  veil.name = 'Moon · veil'; g.add(veil);
  // A hammered crescent with two raised rails and an inset night-sky enamel.
  const sweep = k => -2.31+k*4.62;
  const crescent = (k,r=0,h=0)=>p(sweep(k),1.679+r*sin(k*PI),h*sin(k*PI));
  arc.skin(81,8,(j,a,i)=>{
    const k = j/80;
    return arc.vertex(crescent(k,.235*cos(a),-.129*sin(a)),[gilt,gold,bronze,gilt,gold,bronze,enamel,gold][i]);
  });
  if(!distant) for (const s of signs) {
    for(const side of signs) arc.sweep(Array.from({length:81},(_,i)=>crescent(i/80,s*.129,side*.109)),
      k=>.024*sin(k*PI),gold,6);
    for(let i=1;i<16;i++) {
      const k = i/16, w = sin(k*PI)*(i%4 ? .061 : .114);
      arc.stone(crescent(k,0,s*.129),w,w*.44,w*1.14,i%4 ? gilt : 0xc0a8ff,
        i%4 ? shade(gold,.12) : 0x9378fa,sweep(k),4);
    }
  }
  const orbit = Array.from({length:101},(_,j)=>p(j*TAU/100,2.058,0));
  arc.sweep(orbit,.016,gilt,6,shade(0xffb74e,.52),1,v(0,1));
  around(8,(a,i)=>{
    arc.stone(p(a,2.058,0),.081,.116,.094,gold,0,a,6);
    arc.stone(p(a,2.14,0),.044,.06,.081,0xda97ff,0x9f6cfa,a,5);
  });
  const crescentMesh = arc.mesh(g,metal); crescentMesh.name = 'Moon · crescent';
  const thread = new T.Group(); g.add(thread);
  const motes = [];
  around(5,()=>motes.push(halo(thread,v(),0xbb96ff,.49,.84,1.93)));
  ups.push(t=>{
    body.rotation.y = t*.25;
    crescentMesh.rotation.set(.66+.133*sin(t*.5),.18*sin(t*.41),.39+t*.104,'ZXY');
    thread.rotation.copy(crescentMesh.rotation);
    motes.forEach((l,j)=>l.position.copy(p(t*.6+j*TAU/5,2.058,0)));
  });
}

// Mana Spring. A raised tazza feeds six streams into a scalloped catch basin.
function spring(g,ups,distant) {
  const bath = new Batch(distant), trim = new Batch(distant), streams = new Batch(distant), drop = new Batch(distant);
  const jade = 0x44cace, marble = 0xc5bed0, foot = 0x373058;
  const profile = [[0,0],[1.885,0],[1.966,.071],[1.966,.19,stone],[1.847,.269,marble],
    [1.69,.281],[1.598,.36],[1.573,.5],[1.691,.637,stone],[1.759,.682,marble],
    [1.76,.772],[1.709,.812,marble],[1.516,.812,marble],[1.463,.75,stone],[1.404,.562],[0,.349]];
  const scallop = a=>.927+.052*cos(6*a);
  bath.skin(profile.length,distant ? 36 : 96,(j,a)=>{
    const [r,y,c=foot] = profile[j];
    return bath.vertex(p(a,r*scallop(a),y),c);
  });
  for(const [r,y] of [[1.916,.233],[1.741,.681],[1.638,.81]]) {
    trim.sweep(Array.from({length:97},(_,i)=>p(i*TAU/96,r*scallop(i*TAU/96),y)),.026,gold,6,0,1,v(0,1));
  }
  bath.lathe([[.492,.49],[.512,.774],[.452,.87,marble],[.312,.942],[.244,1.202],
    [.334,1.454,marble],[.492,1.51],[.758,1.746,marble],[.801,1.861],[.8,1.961,marble],
    [.651,1.97,marble],[.609,1.804],[0,1.73]],stone,24);
  trim.band(.833,1.917,.126,.094,gold);
  trim.band(.488,.909,.132,.082,gold);
  trim.band(.397,1.457,.092,.073,gold);
  around(12,(a,i)=>{
    trim.curve([p(a,.318,1.382),p(a,.576,1.543),p(a,.727,1.631),p(a,.81,1.882)],
      10,k=>.025+.032*sin(k*PI),gold,6);
    trim.sweep([p(a,.322,.891),p(a,.242,1.283),p(a,.351,1.457)],.033,gilt,6);
    if (i%2) {
      const center = p(a,1.419,0);
      bath.lathe([[.189,.112],[.222,.306,marble],[.166,.426],[.146,.964,ash],
        [.211,1.041,stone],[.244,1.169,marble],[.102,1.221]],foot,8,center,0,true);
      trim.band(.202,.414,.052,.072,gold,8,center);
      trim.band(.237,1.083,.084,.054,gold,8,center);
      trim.band(.202,1.205,.104,.068,bronze,8,center);
      shard(trim,p(a,1.419,1.169),.391,.119,0x186e8d,ice,a,0,6);
      for(const s of signs) {
        trim.curve([p(a,1.419,1.156,s*.091),p(a,1.419,1.285,s*.145),p(a,1.419,1.481,s*.064)],
          9,k=>.047*(1-k*.8),gold,6);
        trim.curve([p(a,1.357,.98,s*.115),p(a+s*.144,1.383,.887),p(a+s*.291,1.522,.806)],
          9,k=>.046-.023*k,gilt,6);
      }
      return;
    }
    pendant(trim,p(a,1.572,.495),.123,jade,a);
    // A lip projects just beyond the bowl at each outlet.
    trim.curve([p(a,.672,1.944),p(a,.811,1.947),p(a,.886,1.841)],7,k=>.082-.021*k,gold,7);
    streams.curve([p(a,.563,1.918),p(a,.779,2.011),p(a,.912,1.979),p(a,1.062,1.809),
      p(a,1.157,1.471),p(a,1.224,.733)],23,k=>.063-.023*sin(PI*k),
      (k,ang)=>blend(0x0a7cae,0x62eaff,.5+.42*cos(ang*2)),9,(k,ang)=>shade(jade,.32+.31*sin(3*ang)));
    if(!distant) for(let j=0;j<7;j++) {
      const phi = j*TAU/7, center = p(a,1.204,.753);
      drop.stone(p(phi,.096,.032*sin(phi*3)).add(center),.059,.072,.047,ice,shade(jade,.39),phi,5);
      const path = [p(phi,.049,.008),p(phi,.141,.08+.102*cos(phi)**2),p(phi,.193,.083)];
      streams.curve(path.map(q=>q.add(center)),6,k=>.023*(1-.65*k),ice,5,shade(ice,.4));
    }
  });
  bath.mesh(g,rock).name = 'Spring · basin';
  trim.mesh(g,metal).name = 'Spring · lip';
  pool(g,.739,1.431,false); pool(g,1.919,.689,false);
  const foam = distant ? null : drop.mesh(g,gem);
  const water = streams.mesh(g,{t:true,o:.835,r:.091,m:.18,ds:true,dw:false});
  water.castShadow = false;
  if (foam) foam.name = 'Spring · spray';
  const mat = water.material, compile = mat.onBeforeCompile;
  mat.customProgramCacheKey = () => 'spring-water';
  mat.onBeforeCompile = sh => {
    compile(sh);
    sh.vertexShader = 'varying vec3 vJet;\n'+sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvJet=position;');
    sh.fragmentShader = 'varying vec3 vJet; uniform float uTime;\n'+sh.fragmentShader.replace('#include <opaque_fragment>',`
      float fleck=sin(vJet.y*20.+uTime*9.+sin(vJet.x*30.+vJet.z*60.));
      outgoingLight+=vec3(.19,.6,.81)*smoothstep(.23,.93,fleck);
      #include <opaque_fragment>`);
    sh.uniforms.uTime = U.uTime;
  };
  // The column narrows to a thread and dissolves as it rises.
  const lift = new T.Mesh(new T.CylinderGeometry(.042,.251,2.247,distant ? 10 : 30,distant ? 12 : 38,true),
    new T.ShaderMaterial({
      transparent:true, depthWrite:false, blending:T.AdditiveBlending, side:T.DoubleSide,
      uniforms:{time:U.uTime},
      vertexShader:`varying vec2 st; uniform float time;
        void main(){st=uv;vec3 p=position;
          p.xz*=1.+.22*sin(uv.y*14.-time*3.);
          p.xz+=uv.y*.098*vec2(cos(uv.y*13.+time),sin(uv.y*13.+time));
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
      fragmentShader:`varying vec2 st; uniform float time;
        void main(){float wave=.5+.5*sin(st.x*25.133-st.y*15.+time*3.);
          float a=(.12+wave*wave*.76)*pow(1.-st.y,1.23);
          gl_FragColor=vec4(.09,1.06,1.71,a);}`
    }));
  lift.position.y = 3.025; g.add(lift);
  const h = halo(g,v(0,2.15),0x52dafe,2.3,.46);
  lamp(g,v(0,2.39),0x5cf7ff,1.52,6);
  ups.push(t=>{
    h.material.opacity = .39+.071*cos(t*2.8);
    if(!foam) return;
    foam.position.y = .018*sin(t*13);
    foam.rotation.y = .013*cos(t*17);
  });
}

// A lancet seen straight on has a shallow reveal, pointed jambs, a sill,
// and a frame one step forward of the glass. The same aperture holds the door.
function lancet(b,a,r,y,w,h,x=0,door=false) {
  const color = door ? 0x4e3035 : ice;
  const outline = [[-1,0],[-1,.68],[-.797,.797],[-.403,.913],[0,1],
    [.403,.913],[.797,.797],[1,.68],[1,0]];
  const project = (u,z,d=0)=>p(a,r+d,y+z*h,x+u*w);
  const ctr = b.vertex(project(0,.435),door ? oak : 0x65b7f3,door ? 0 : ice);
  const ids = outline.map(([u,z])=>b.vertex(project(u,z),door ? color : 0x132e76,door ? 0 : 0x1251b5));
  ids.forEach((id,i)=>b.faces.push(ctr,ids[(i+1)%ids.length],id));
  const frame = outline.map(([u,z])=>project(u,z,.016));
  b.sweep(frame,.27*w,iron,7);
  b.sweep(outline.map(([u,z])=>project(u,z,.055)),.093*w,gold,6);
  b.box(project(0,.011,.037),w*2.87,.091,.18,stone,a);
  if (door) {
    for(let i=-3;i<=3;i++) {
      const u = i*.251;
      b.beam(project(u,.033,.021),project(u,.95-.23*abs(u),.021),.059,.035,i%2 ? oak : 0x713c36,p(a,1,0));
    }
    for (const z of [.174,.61]) b.box(project(0,z,.057),1.871*w,.057,.03,bronze,a);
    loop(b,project(0,.438,.078),.063,.017,gold,a);
  } else {
    b.sweep([project(0,.04,.025),project(0,.937,.025)],.079*w,gold,5);
    for (const s of signs) b.sweep([project(s,.69,.035),project(0,.49,.035)],.068*w,gold,5);
  }
}
function spire(g,ups,distant) {
  const tower = new Batch(distant), brass = new Batch(distant), tip = new Batch(distant);
  const slate = 0x434467, offset = PI/8;
  // The exterior stair clears the dressed plinth. Four buttresses pass
  // through the cornices, each carrying its own lightning conductor.
  tower.lathe([[0,0],[1.406,0],[1.406,.183,stone],[1.268,.323],[1.198,.473,stone],
    [1.041,.473],[1.041,2.075,0x5d5877],[.912,2.428],[.912,4.029,0x706589],
    [.986,4.122],[1.049,4.245,stone],[1.196,4.389],[1.206,4.59],[1.103,4.66,ash],
    [.673,4.682,iron],[.504,4.76],[0,4.76]],slate,8,v(),offset,true);
  const courses = [[1.334,.272,.147],[1.186,.486,.116],[1.081,2.108,.137],
    [.973,2.392,.133],[.99,4.093,.131],[1.229,4.473,.151]];
  for(const [r,y,h] of courses) {
    tower.lathe([[r-.113,y-h],[r,y-h*.51,stone],[r,y+.029],[r-.036,y+h*.33,ash],[r-.143,y+h*.33]],
      slate,8,v(),offset,true);
    brass.band(r+.009,y,.053,.046,gold,8,v(),offset);
  }
  for (let i=0;i<3;i++) brass.box(v(0,.08+i*.083,1.711-.197*i),.973-i*.075,.16+i*.166,.39,i%2 ? ash : stone);
  around(8,(a,i)=>{
    const buttress = i%2===1;
    if (!buttress) {
      lancet(brass,a,.967,.536,.267,1.158,0,i===0);
      for (const s of signs) lancet(brass,a,.851,2.533,.114,1.023,s*.162);
      loop(brass,p(a,.857,3.68),.133,.03,gold,a);
      pendant(brass,p(a,.86,3.68),.079,ice,a);
      for(const s of signs) brass.curve([p(a,.906,3.096,s*.322),p(a,.887,3.659,s*.276),p(a,.901,3.951)],
        9,.036,ash,6);
      brass.box(p(a,1.036,4.654),.412,.203,.211,enamel,a);
      brass.stone(p(a,1.067,4.831),.171,.251,.164,gold,0,a,4);
      return;
    }
    // A Gothic pilaster breaks into a smaller pinnacle halfway up.
    const sections = [[.004,1.228,.55,.709],[.458,1.213,.48,.668],[.661,1.161,.403,.55],
      [1.889,1.098,.381,.465],[2.34,1.004,.335,.41],[3.431,.941,.303,.333],
      [3.547,.896,.244,.266],[4.199,.889,.244,.271]];
    tower.skin(sections.length,4,(j,u,k)=>{
      const [y,r,w,d] = sections[j];
      return tower.vertex(p(a,r+[.5,-.5,-.5,.5][k]*d,y,[.5,.5,-.5,-.5][k]*w),j%2 ? stone : slate);
    },true);
    for(const [y,r,w,d] of sections.filter((_,j)=>[1,3,5].includes(j))) {
      brass.box(p(a,r,y),w+.066,.125,d+.042,ash,a);
      brass.box(p(a,r,y+.041),w+.081,.041,d+.061,gold,a);
    }
    const route = sections.map(([y,r,w,d])=>p(a,r+d*.5+.011,y));
    brass.sweep(route,.046,gold,7);
    brass.lathe([[.171,1.983],[.193,2.079,gold],[.155,2.177],[.068,2.748,enamel],[0,2.949,gold]],ink,6,p(a,1.279,0),a);
    pendant(brass,p(a,1.385,1.279),.117,ice,a);
    // Paired scallops shoulder the parapet. Deep blue ceramic separates
    // the power lines from the stone.
    for(const s of signs) {
      brass.curve([p(a,.972,3.757,s*.082),p(a,1.012,4.124,s*.166),p(a,1.124,4.402,s*.223)],
        7,k=>.063+.032*k,gold,6);
    }
    brass.lathe([[.19,4.319],[.266,4.499,bronze],[.221,4.746],[.239,4.847,gold],
      [.159,4.954,enamel],[.083,5.112]],ink,8,p(a,1.044,0),a,true);
    const prong = [p(a,1.028,4.816),p(a,1.187,5.249),p(a,1.128,5.817),
      p(a,.794,6.245),p(a,.547,6.582)];
    brass.curve(prong,22,k=>.137*(1-k**2)+.013,k=>blend(enamel,0x5085ba,k),8,0,1.13,p(a,1,0));
    for(const s of signs) {
      const rail = prong.map((q,j)=>q.clone().add(p(a,.038*(1-j/5),0,s*.135*(1-j*j/16))));
      brass.curve(rail,22,k=>.042*(1-k*.75),gold,6);
    }
    brass.stone(p(a,1.151,5.783),.103,.193,.159,ice,shade(ice,.57),a,5);
  });
  // Base of the suspended storm stone.
  brass.lathe([[.522,4.61],[.609,4.704,gold],[.53,4.906,ink],[.618,4.952,gold],
    [.571,5.076,enamel],[.327,5.081,ice,0x335e9d],[0,5.145,ice,ice]],bronze,16);
  tower.mesh(g,{...rock,masonry:{h:.232,w:.438,amt:.28}});
  brass.mesh(g,metal).name = 'Spire · cage';
  shard(tip,v(0,-.838),1.789,.421,0x142ba8,0xb0ecff);
  const storm = tip.mesh(g,gem); storm.name = 'Spire · quartz'; polish(storm);
  const glow = halo(g,v(0,6.061),0x82c5ff,3.153,.5,1.79);
  // Each short fork is regenerated only on the next flash.
  const paths = new T.BufferGeometry(), positions = new T.BufferAttribute(new Float32Array(4*9*6),3);
  paths.setAttribute('position',positions);
  const sparks = new T.LineSegments(paths,new T.LineBasicMaterial({color:new T.Color(1.46,2.49,3.5)}));
  sparks.frustumCulled = false; g.add(sparks);
  let last = -1;
  ups.push(t=>{
    storm.position.y = 6.17+.123*sin(t*1.5);
    storm.rotation.y = t;
    const beat = Math.floor(t*13);
    if (beat===last) return;
    last = beat;
    const rand = rng(beat*173+11);
    sparks.visible = rand()>.61;
    glow.material.opacity = sparks.visible ? .81 : .36;
    if(!sparks.visible) return;
    around(4,(a,i)=>{
      let prev = p(a,.547,6.582);
      for(let j=1;j<=9;j++) {
        const next = p(a,.547-j*.058,6.582-j*.048+(rand()-.5)*.318,(rand()-.5)*.379);
        const idx = 2*(i*9+j-1);
        positions.setXYZ(idx,prev.x,prev.y,prev.z);
        positions.setXYZ(idx+1,next.x,next.y,next.z);
        prev = next;
      }
    },PI/4);
    positions.needsUpdate = true;
  });
}

// Field stone, with a fractured upper edge and a damp band around the foot.
// The same local frame works for a lintel, a piece of kerb or an upright.
function block(b,q,a,width,h,depth,c,random,weather=.12) {
  const pts = [[.36,.5],[.5,.32],[.5,-.36],[.37,-.5],[-.35,-.5],[-.5,-.34],[-.5,.35],[-.372,.5]];
  const bevel = min(.19*h,.11*width,.19*depth);
  const color = shade(c,.79+.37*random()), tilt = weather*(random()-.5);
  const rows = [0,bevel,h-bevel,h];
  b.skin(rows.length,8,(j,t,i)=>{
    const [x,z] = pts[i], end = j===0 || j===3;
    const k = end ? .78+random()*.13 : 1;
    const dy = tilt*x*width + (random()-.5)*weather*min(h,width,depth);
    return b.vertex(p(a,z*depth*k+(random()-.5)*depth*weather,rows[j]+dy,
      x*width*k+tilt*rows[j]).add(q),shade(color,[.52,.71,1,1.27][j]));
  },true);
  // Cap the broken crown with the same vertices as the top ring.
  const center = b.vertex(q.clone().add(p(a,0,h,tilt*h)),shade(color,1.221));
  const ring = b.faces.slice(-48);
  for(let i=0;i<8;i++) b.faces.push(center,ring[6*i+2],ring[6*i+4]);
}
function spiral(b,q,a,r,emission) {
  const path = Array.from({length:32},(_,i)=>{
    const t = i/31, w = r*(.09+t*.91);
    return p(a,0,w*sin(10.94*t),w*cos(10.94*t)).add(q);
  });
  b.sweep(path,r*.079,gold,5,emission);
}
function tuft(b,q,size,random) {
  // Fold each leaf down the rib. Individual tips catch the skylight.
  const count = b.distant ? 3 : 7;
  for(let i=0;i<count;i++) {
    const a = i*2.391+random()*.72, h = size*(.5+random()*.58);
    const mid = blend(0x357567,0x91a831,random());
    const root = b.vertex(q,0x223f43);
    const left = b.vertex(p(a,h*.24,h*.56,-h*.1).add(q),mid);
    const right = b.vertex(p(a,h*.24,h*.56,h*.1).add(q),mid);
    const ridge = b.vertex(p(a,h*.18,h*.49).add(q),shade(mid,.79));
    const end = b.vertex(p(a,h*(.49+random()*.35),h).add(q),blend(mid,0xd6ce56,.47));
    b.faces.push(root,left,ridge,root,ridge,right,left,end,ridge,end,right,ridge);
  }
}

// Barrow Vault. The grass mound stops short of the mouth. Several staggered
// courses return into the side of the passage under the great stone.
function barrow(g,ups,distant) {
  const random = rng(18), rockwork = new Batch(distant), door = new Batch(distant), grass = new Batch(distant);
  const n = distant ? 30 : 62;
  const mound = (a,k) => {
    const r = 2.334*(.947+.054*cos(a*4)+.013*sin(a*9))*k;
    const h = .55+1.47*sqrt(1-k*k) + .064*sin(a*5)*k+.055*sin(a*2)*k;
    const q = p(a,r,h);
    q.z = min(q.z,1.507); return q;
  };
  const rows = distant ? 9 : 21;
  grass.skin(rows+1,n,(j,a)=>{
    const k = 1-j/rows, q = mound(a,k);
    const color = blend(0x27473f,0x94ab55,(.36+random()*.48)*(1-k*.65));
    return grass.vertex(q,color);
  });
  // Rim stones are large enough to read the broken courses from the sky.
  for(let i=0;i<3;i++) {
    const sweep = TAU-.942;
    const count = i===2 ? 26 : 22;
    for(let j=0;j<count;j++) {
      const a = .471+(j+.5)*sweep/count;
      const r = 2.293-i*.076;
      const q = p(a,r,i*.344-.033);
      if(q.z>1.505) {
        const k = (q.z-1.505)*.43;
        q.z -= k; q.x -= Math.sign(q.x)*k*.55;
      }
      block(rockwork,q,a,r*sweep/count*1.124,.427-i*.037,.481,
        i===2 ? blend(0x758868,ash,random()) : (j%3 ? stone : iron),random,.13);
    }
  }
  // The wall continues inside the portal, sealing the mound behind the door.
  door.box(v(0,.896,1.641),1.589,1.812,.356,ink);
  for(let i=0;i<3;i++) {
    block(rockwork,v(0,i*.109-.032,2.971-i*.356),0,1.789-i*.129,.145,.472,ash,random,.014);
  }
  for(const s of signs) {
    block(rockwork,v(s*.814,-.034,1.873),0,.521,1.748,.812,stone,random,.057);
    block(rockwork,v(s*1.251,-.071,1.712),s*.451,.438,1.477,.482,iron,random);
    spiral(door,v(s*.813,.912,2.295),0,.166,shade(gold,.21));
    for(const t of signs) {
      const path = [v(s*.889,.91+t*.123,2.292),v(s*.744,.91+t*.268,2.291),
        v(s*.823,.91+t*.418,2.29),v(s*.831,.91+t*.571,2.29)];
      door.curve(path,9,k=>.022-.011*k,gold,5);
      door.stone(v(s*.831,.91+t*.571,2.287),.046,.077,.042,bronze,0,0,4);
    }
    door.box(v(s*.521,.886,1.878),.094,1.622,.139,bronze);
    for(let i=0;i<4;i++) {
      door.box(v(s*(.071+.123*i),.917,1.829),.116,1.459,.059,i%2 ? enamel : 0x24234a);
    }
    door.box(v(s*.052,.875,1.882),.043,1.612,.073,gold);
  }
  block(rockwork,v(0,1.646,1.823),0,2.479,.491,1.096,ash,random,.061);
  block(rockwork,v(0,2.076,1.765),0,1.946,.23,.941,stone,random,.056);
  for(const s of signs) for(const u of [.479,.854])
    spiral(door,v(s*u,1.926,2.39),0,.163,shade(gold,.157));
  // Only the spindle enters the door. The rim clears both stone jambs.
  const seal = new Batch(distant);
  for(const [r,w,c] of [[.511,.06,bronze],[.443,.039,gold],[.269,.034,gold]]) loop(seal,v(),r,w,c,0,1,36);
  around(8,(a,i)=>{
    const loc = (r,z=.025)=>v(sin(a)*r,cos(a)*r,z);
    seal.beam(loc(.083),loc(.476),.045,.063,gold);
    seal.stone(loc(.47,.069),.057,.053,.052,i%2 ? copper : 0xffcf76,i%2 ? 0 : 0xff9624,0,5);
  });
  pendant(seal,v(0,0,.036),.146,0xffb846);
  seal.sweep([v(0,0,-.154),v(0,0,.034)],.103,bronze,12);
  const lock = seal.mesh(g,metal); lock.position.set(0,.953,2.043);
  lock.name = 'Vault · wheel'; lock.scale.setScalar(.881);
  pendant(door,v(0,1.957,2.388),.185,0xffb145);
  // Uprights stand in a broken ring. Fallen stones leave a clear approach.
  for(let i=1;i<10;i++) {
    const a = i*TAU/10, h = 1.19+.81*random(), rad=2.738+random()*.187;
    const q = p(a,rad,-.064);
    block(rockwork,q,a,.511,h,.437,stone,random,.105);
    block(rockwork,q,a,.719,.338,.639,iron,random,.221);
    if(i%2) spiral(door,p(a,rad+.232,h*.664),a,.173,shade(gold,.416));
    else {
      const path = [p(a,rad+.239,h*.508),p(a,rad+.239,h*.646,.119),
        p(a,rad+.239,h*.831),p(a,rad+.239,h*.646,-.119),p(a,rad+.239,h*.508)];
      door.sweep(path,.021,gold,5);
    }
    pendant(door,p(a,rad+.213,h*.372),.086,0xffab49,a);
    for(let j=0;j<4;j++) tuft(grass,p(a+random()*.228-.114,rad+.349*random(),.013),.29,random);
  }
  // The crown stone holds the same seal as the gate.
  block(rockwork,v(0,1.769,-.176),0,.729,1.228,.521,iron,random,.077);
  for(const s of signs) {
    block(rockwork,v(s*.427,1.843,-.166),s*.33,.289,.654,.417,stone,random);
    rockwork.stone(v(s*.319,1.993,-.114),.296,.163,.353,iron,0,s*.91,7);
  }
  {
    // Ivy roots itself in the seams behind the lintel. The lock remains clear.
    for(const s of signs) for(let j=0;j<3;j+=distant ? 2 : 1) {
      const x = s*(.749+.194*j), drop = .52+random()*.814;
      const stem = new T.CatmullRomCurve3([v(x*.714,2.013,1.027),v(x*.799,2.315,1.693),
        v(x*.935,2.323,2.206),v(x,2.101,2.418),v(x+random()*.153,1.959,2.432),v(x+s*(random()-.5)*.239,2.17-drop,2.301)]);
      grass.sweep(stem.getPoints(distant ? 8 : 19),k=>.021-.018*k,0x384622,4);
      for(let k=2;k<23;k+=distant ? 3 : 1) {
        const q = stem.getPoint(k/22), side = k%2 ? 1 : -1;
        const c = blend(0x285f4a,0x91a63c,random());
        const w = (distant ? .146 : .107)+.049*random();
        const tip = grass.vertex(q.clone().add(v(w*side,-w*(1+random()),w*.411)),shade(c,.69));
        const top = grass.vertex(q,c);
        const left = grass.vertex(q.clone().add(v(w*side*1.009,-w*.42,w*.483)),shade(c,1.36));
        const right = grass.vertex(q.clone().add(v(-w*side*.12,-w*.892,w*.367)),shade(c,.82));
        const rib = grass.vertex(q.clone().add(v(w*side*.418,-w*.82,w*.628)),shade(c,1.045));
        grass.faces.push(top,left,rib,left,tip,rib,tip,right,rib,right,top,rib);
      }
    }
  }
  for(const a of [0,PI]) spiral(door,p(a,.271,2.592).add(v(0,0,-.176)),a,.234,shade(gold,.51));
  for(let j=0;j<(distant ? 48 : 160);j++) {
    const a = random()*TAU, q = mound(a,.18+random()*.762);
    q.y -= .037;
    tuft(grass,q,.102+random()*.192,random);
    if(j%6===0) door.stone(q.clone().add(v(0,.19)),.046,.073,.052,0xfab854,0xe18030);
  }
  rockwork.mesh(g,rock).name = 'Vault · masonry';
  door.mesh(g,metal).name = 'Vault · door';
  grass.mesh(g,{...rock,ds:true});
  const light = halo(g,v(0,.967,2.127),0xffb949,1.747,.32);
  ups.push(t=>{
    light.material.opacity = .29+sin(t*2)*.086;
    lock.rotation.z = sin(t*.491)*.167;
  });
}

// Root Delver. The overburden rests on two banks of bedrock and a true
// timber portal. Rails run unbroken through three sets of pit props.
function delver(g,ups,distant) {
  const random = rng(14), cliff = new Batch(distant), moss = new Batch(distant);
  const mill = new Batch(distant), fittings = new Batch(distant), wheel = new Batch(distant);
  const amber = 0xffae34, ore = new Batch(distant);
  function crag(x,z,w,h,d,y=0) {
    const q = v(x,y,z), a = random()*TAU, tilt = (random()-.5)*.45, n = 8;
    const colors = [ink,iron,0x68627d,0x89819a,0xa098ac,0x6e8550];
    cliff.skin(6,n,(j,t,i)=>{
      const k = [1.034,1,.967,.794,.659,.01][j]*(1+.103*sin(a+i*9));
      const dy = [0,.184,.598,.874,1,1.021][j]*h;
      const uneven = j===0 ? 0 : (.039*sin(t*3.44+j)+.013*sin(t*7.41))*h;
      const pt = v(w*(k*sin(t)+tilt*dy/h),dy+uneven,d*k*cos(t)).add(q);
      return cliff.vertex(pt,shade(colors[j],.711+.42*random()));
    },true);
    for(let i=0;i<4;i++) tuft(moss,v(x+w*tilt,y+h,z).add(p(random()*TAU,min(w,d)*.347,-.036)),.211,random);
  }
  crag(-.19,-1.157,1.99,2.789,1.065,-.094);
  crag(-1.398,-.121,.966,3.343,1.413,-.067);
  crag(1.426,-.236,.746,2.658,1.351,-.074);
  crag(-.321,.397,1.063,.973,.893,1.975);
  crag(-1.728,1.087,1.043,1.673,.726);
  crag(1.658,-1.219,.971,1.6,1.111);
  crag(-1.598,-1.329,.924,1.297,.929);
  // Broken talus, wildroot seams and shoots continue around the back.
  for(let i=0;i<48;i++) {
    const a = .592+random()*(TAU-1.184);
    if (a<1.594) continue;
    const q = p(a,2.109+random()*.32,.045);
    cliff.stone(q,.151+random()*.319,.157+random()*.31,.331,random()<.52 ? stone : iron,0,a,6);
    tuft(moss,q.clone().add(p(a,.295,0)),.265,random);
  }
  // A shelf of broken shale ties the individual outcrops to the floor.
  for(const [x,z,w,h,d] of [[-1.64,.05,.96,.566,1.533],[-.233,-1.384,1.728,.624,.897],
    [1.673,-.714,.844,.712,1.477],[-1.558,1.467,.707,.581,.497]]) {
    crag(x,z,w,h,d,-.086);
  }
  for(const [x,y,z] of [[-1.47,1.397,1.264],[-1.519,2.819,.176],[-2.017,.542,-1.489],
    [.866,1.686,-1.83],[1.83,1.008,-1.941],[-1.711,.16,1.697]]) {
    around(5,a=>{
      shard(ore,v(x,y,z),.634+random()*.634,.093+random()*.131,0xb44414,0xffdf6c,a,.41+random()*.51,5);
    });
  }
  for(const [a,r,h] of [[-1.441,2.021,2.413],[-.764,1.841,1.732],[2.929,1.742,2.387],[1.926,1.697,1.519]]) {
    const path = [p(a,r*.619,h),p(a+.085,r+.093,h*.655),p(a,r+.219,h*.381),
      p(a+.051,r+.474,.267),p(a-.043,r+.785,.076),p(a+.061,r+1.014,-.045)];
    mill.curve(path,16,k=>.169*(1-k)+.017,oak,7);
    ore.curve(path.map(q=>q.clone().add(p(a,.078,.045))),16,k=>.038*(1-k)+.009,copper,5,shade(amber,.721));
  }
  mill.box(v(0,.917,.153),1.834,2.138,.081,0x090613);
  for(const z of [.242,.741,1.256]) {
    for(const s of signs) {
      const color = z>1 ? teak : oak;
      mill.box(v(s*.823,.994,z),.249,2.028,.261,color);
      mill.beam(v(.811*s,1.313,z),v(.269*s,1.932,z),.141,.201,oak);
      if(z>1) {
        for(const h of [.213,1.612,1.827]) {
          fittings.box(v(s*.823,h,z),.282,.123,.287,iron);
          fittings.stone(v(s*.823,h,z+.152),.046,.045,.03,gold,0,0,6);
        }
      }
    }
    mill.box(v(0,2.044,z),2.259,.266,.306,z>1 ? teak : oak);
  }
  for(const s of signs) {
    for(let i=0;i<5;i++) mill.box(v(s*.952,.219+.377*i,.643),.172,.365,1.444,0x543533);
    mill.beam(v(1.249*s,2.056,1.289),v(0,2.521,1.289),.159,.466,0x643d2f);
    fittings.beam(v(1.231*s,2.108,1.509),v(0,2.564,1.509),.045,.046,bronze);
  }
  // Crossed picks beneath the gable and a pair of swinging pit lamps.
  for(const s of signs) {
    fittings.beam(v(.193*s,1.916,1.487),v(-.184*s,2.269,1.499),.049,.054,gold);
    fittings.curve([v(-.302*s,2.101,1.515),v(-.184*s,2.269,1.515),v(-.031*s,2.359,1.515)],
      7,k=>.013+.041*sin(PI*k),gilt,6);
    const x = .634*s;
    fittings.sweep([v(x,1.819,1.486),v(x,1.573,1.486)],.016,gold,5);
    fittings.lathe([[0,1.22],[.123,1.289],[.092,1.333,amber,0xffbb44],[.097,1.528,gilt,0xffbb44],
      [.143,1.574,bronze],[0,1.68,gold]],ink,6,v(x,0,1.489));
    halo(g,v(x,1.402,1.531),amber,.728,.73,2.03);
  }
  lamp(g,v(0,1.202,.986),0xff8d33,1.896,3.4);
  // The twin steel rails sit on wooden sleepers. Tread and flange run
  // separately, with each flange on the inside of its rail.
  for(let j=0;j<11;j++) {
    const z = .168+j*.352;
    mill.box(v(0,.024,z),1.136,.102,.164,j%2 ? oak : 0x654233);
    for(const s of signs) fittings.stone(v(s*.461,.07,z),.034,.021,.033,iron);
  }
  for (const s of signs) {
    fittings.beam(v(s*.352,.117,.021),v(s*.352,.117,3.791),.084,.103,0x8c8891);
    fittings.box(v(s*.352,.221,3.689),.136,.186,.133,iron);
  }
  const cart = 2.708, axle = .117+.084/2+.153;
  for(const z of [cart-.299,cart+.299]) {
    fittings.sweep([v(-.516,axle,z),v(.516,axle,z)],.066,iron,9);
    for(const s of signs) {
      const x = s*.352;
      for(const [offset,w,r,c] of [[-.069,.028,.192,iron],[0,.113,.153,0x363653],[.068,.025,.114,bronze],[.109,.072,.065,gold]]) {
        const a = v(x+s*(offset-w*.5),axle,z), b = v(x+s*(offset+w*.5),axle,z);
        const inset = v(.002*s,0);
        fittings.sweep([a,a.clone().add(inset),b.clone().sub(inset),b],(k,j)=>j===0||j===3 ? .0001 : r,c,16);
      }
    }
  }
  mill.box(v(0,.544,cart),1.027,.112,1.086,teak);
  for(const s of signs) mill.box(v(s*.186,.415,cart),.107,.161,1.024,oak);
  for(let i=0;i<4;i++) {
    const h = .576+i*.132, w = .846+.093*i;
    for(const s of signs) {
      mill.box(v(s*w*.5,h,cart),.091,.126,w+.108,i%2 ? teak : oak);
      mill.box(v(0,h,cart+s*w*.5),w-.064,.125,.104,i%2 ? oak : teak);
      if(i===3) {
        fittings.box(v(0,1.037,cart+s*.571),1.221,.071,.109,iron);
        fittings.box(v(s*.569,1.037,cart),.097,.071,1.106,iron);
      }
    }
  }
  for(const s of signs) for(const j of signs) {
    fittings.beam(v(s*.381,.488,cart+j*.463),v(s*.493,1.064,cart+j*.611),.09,.072,iron);
    fittings.beam(v(s*.451,.488,cart+j*.362),v(s*.609,1.064,cart+j*.477),.083,.067,iron);
    fittings.stone(v(s*.487,.977,cart+j*.636),.03,.034,.029,gold);
  }
  for(let i=0;i<12;i++) {
    const a = random()*TAU, q = v(0,.687,cart).add(p(a,random()*.341,0));
    shard(ore,q,.536+random()*.537,.091+.047*random(),0x813831,0xffd554,a,random()*.442,5);
  }
  // Treadwheel, rear brace, diagonal jib, tackle and hanging scoop.
  const wx=1.864, wy=1.398, wz=1.962;
  const jibRoot = v(wx+.423,3.438,.888), jibTip = v(.527,3.438,2.022);
  mill.box(v(wx,1.719,1.149),.263,3.463,.302,oak);
  mill.beam(v(wx,.174,.044),v(wx,2.849,1.167),.188,.211,teak);
  mill.beam(v(wx,2.657,1.182),v(.989,3.379,1.719),.143,.166,teak);
  mill.beam(jibRoot,jibTip,.212,.251,teak);
  for(const y of [.251,1.614,2.799,3.301]) fittings.box(v(wx,y,1.149),.289,.117,.323,bronze);
  for(const z of [0,-.241]) {
    loop(wheel,v(0,0,z),.801,.076,teak,0,1,36);
    loop(wheel,v(0,0,z),.698,.044,bronze,0,1,30);
  }
  around(12,(a,i)=>{
    const q = (r,z)=>v(sin(a)*r,cos(a)*r,z);
    if(i%2) wheel.beam(q(.073,-.079),q(.79,-.079),.071,.126,oak);
    wheel.beam(q(.778,-.286),q(.778,.024),.082,.111,teak);
    wheel.stone(q(.778,.071),.046,.046,.047,gold,0,0,5);
  });
  // The treadwheel runs outboard of the gable. A grooved drum sits
  // between its back rim and the bearing on the timber upright.
  function spindle(batch,center,axis,profile) {
    const tangent = axis.clone().cross(v(0,1));
    batch.skin(profile.length,distant ? 10 : 18,(j,a)=>{
      const [offset,r,color] = profile[j];
      const point = center.clone().addScaledVector(axis,offset).addScaledVector(tangent,r*sin(a));
      point.y += r*cos(a);
      return batch.vertex(point,color);
    });
  }
  const drumZ = 1.474, cable = 0xcaa975, wind = .19;
  spindle(fittings,v(wx,wy,1.294),v(0,0,1),[
    [0,.179,iron],[.021,.188,bronze],[.045,.155,gold],[.046,.126,iron]
  ]);
  wheel.sweep([v(0,0,1.317-wz),v(0,0,.069)],.115,iron,14);
  spindle(wheel,v(0,0,drumZ-wz),v(0,0,1),[
    [-.104,.106,bronze],[-.099,.222,gold],[-.069,.216,bronze],[-.058,.173,oak],
    [-.042,.17,cable],[.042,.17,cable],[.058,.173,oak],[.069,.216,bronze],
    [.099,.222,gold],[.104,.106,bronze]
  ]);
  wheel.stone(v(0,0,.073),.163,.161,.128,gold,0,0,9);
  const drive = wheel.mesh(g,metal); drive.position.set(wx,wy,wz); drive.name = 'Delver · treadwheel';

  // The rising cable leaves the drum tangent to its right side, runs
  // over two sheaves beside the jib, then drops vertically to the bail.
  const along = jibTip.clone().sub(jibRoot).normalize(), out = v(along.z,0,-along.x);
  const rise = v(wx+wind,jibRoot.y,drumZ), drop = rise.clone().addScaledVector(along,1.553);
  const radius = .172, lead = [v(wx+wind,wy,drumZ)];
  for(const s of signs) {
    const hub = (s < 0 ? rise : drop).clone().addScaledVector(along,-s*radius);
    spindle(fittings,hub,out,[
      [-.407,.054,iron],[-.069,.054,bronze],[-.059,.18,gold],[-.029,.18,iron],
      [-.022,.152,bronze],[.022,.152,bronze],[.029,.18,iron],[.059,.18,gold],
      [.064,.117,iron],[.069,.066,iron],[.091,.052,gilt],[.093,0,bronze]
    ]);
    const n = distant ? 4 : 8;
    for(let i=0; i<=n; ++i) {
      const a = PI/2*(i/n+(s>0 ? 1 : 0));
      const q = hub.clone().addScaledVector(along,-radius*cos(a));
      q.y += radius*sin(a); lead.push(q);
    }
  }
  // Match the downward tangent exactly at the telescoping section.
  drop.y -= .046;
  lead.push(drop);
  fittings.sweep(lead,.018,cable,8,0,1,out);
  const cord = new Batch(distant);
  cord.sweep([v(),v(0,-1)],.018,cable,8,0,1,out);
  const rope = cord.mesh(g,metal); rope.position.copy(drop); rope.name = 'Delver · line';
  const scoop = new Batch(distant);
  scoop.lathe([[0,-.469],[.174,-.461],[.173,-.389,copper],[.202,-.211],[.216,-.123,gold],
    [.169,-.134,ink],[.139,-.402],[0,-.399]],oak,10,v(),0,true);
  scoop.band(.197,-.417,.047,.06,iron,10);
  scoop.curve([v(-.173,-.166),v(),v(.173,-.166)],8,.016,bronze,6);
  const load = scoop.mesh(g,metal); load.name = 'Delver · scoop';
  cliff.mesh(g,{...rock,veins:{top:2.21,scale:1.193,i:.527}}).name = 'Delver · mine';
  moss.mesh(g,{...rock,ds:true});
  mill.mesh(g,{r:.74,grain:{scale:22,amt:.36},exposed:true}).name = 'Delver · timber';
  fittings.mesh(g,metal).name = 'Delver · fittings';
  ore.mesh(g,gem).name = 'Delver · ore';
  const glow = halo(g,v(0,1.207,cart),amber,1.69,.427);
  ups.push(t=>{
    const turn = sin(t*.702);
    drive.rotation.z = turn*2.368;
    rope.scale.y = 1.031+drive.rotation.z*wind;
    load.position.copy(rope.position); load.position.y -= rope.scale.y;
    glow.material.opacity = .33+.073*sin(t*3);
  });
}

// The Worldroot. One trunk forks into old, horizontal limbs, then into
// finer branches. Every crown, hanging fruit and root starts on that tree.
function worldroot(g,ups,distant) {
  const random = rng(22), bark = new Batch(distant), leaves = new Batch(distant);
  const resin = new Batch(distant), fruit = new Batch(distant), halos = [];
  const grain = [];
  const umber = 0x281b31, chestnut = 0xae6934, sap = 0xffb331;

  // Continue the fluting over each knuckle. Gold sap runs *in* the furrows,
  // following the same twisted frame used to loft the bark.
  function bough(pts,radii,sides,steps,seams=[]) {
    const m = distant ? Math.ceil(steps*.55) : steps, n = distant ? max(5,Math.floor(sides*.558)) : sides;
    const path = new T.CatmullRomCurve3(pts).getPoints(m);
    const angle = (pts[0].y*18.14+pts[1].x*17.31)%TAU, grooves = max(2,Math.floor(n/4));
    let normal = v(0,0,1), tangent;
    const goldLines = seams.map(()=>[]);
    bark.skin(m+1,n,(j,u)=>{
      const k = j/m, t = k*(radii.length-1), l = min(radii.length-2,Math.floor(t));
      const radius = lerp(radii[l],radii[l+1],t-l);
      if(u===0) {
        const dir = path[min(j+1,m)].clone().sub(path[max(0,j-1)]).normalize();
        if(abs(dir.dot(normal))>.999) normal = v(1,0);
        tangent = dir.clone().cross(normal).normalize();
        normal = tangent.clone().cross(dir);
      }
      const phase = angle+u+.391*sin(k*4+angle)+k*.64;
      const crest = sin(grooves*u+.399*sin(k*17+angle+u*3));
      const ridge = .167*crest+.073*sin(3*u-k*6+angle)+.064*cos(2*grooves*u+angle);
      const r = radius*(1+ridge);
      const q = path[j].clone().addScaledVector(normal,r*cos(phase)).addScaledVector(tangent,r*sin(phase));
      seams.forEach((a,i)=>{if(abs(u-TAU*Math.floor(a*n)/n)<.0001) goldLines[i].push(q);});
      const dye = blend(umber,chestnut,clamp(.371+ridge*1.841+.104*cos(k*38+u),.04,1));
      grain.push(cos(u),sin(u),k*2.75);
      return bark.vertex(q,dye);
    });
    for(const line of goldLines) {
      const width = min(.041,radii[0]*.061);
      resin.sweep(line,k=>width*(.069+.975*sin(PI*k)),gold,5,k=>shade(sap,.51+.55*sin(PI*k)));
    }
  }
  const trunk = [v(0,-.132),v(-.093,.693),v(-.234,1.641,.1),v(-.555,2.891,.163),
    v(-.173,4.379,.29),v(.233,5.139,.161),v(.36,6.375),v(.031,7.199,-.261),
    v(.315,8.513,-.443),v(.037,9.589,-.384),v(.826,10.749,-.427)];
  bough(trunk,[1.913,1.817,1.377,1.174,1.007,.962,.901,.717,.487,.329,.073],
    39,34,[.16,.291,.566,.85]);
  around(11,(angle,i)=>{
    const random = rng(i*321091+3331);
    const a = angle+random()*.261, len = 4.218+random()*1.421;
    const h = 1.371+random()*.813, w = .513+random()*.226;
    const q = [p(a-.467,.316,h+1.376).add(v(-.379,0,.153)),p(a-.314,1.161,h),p(a,1.667,.981),
      p(a+.071,2.396,.517),p(a-.06,3.147,.279),p(a+.079,len-.733,.114),p(a+.047,len,-.131)];
    bough(q,[w*.181,w*.806,w,w*.742,.331,.176,.038],11,14,i%3===0 ? [] : [.227]);
    if(!distant) {
      bough([q[3],p(a-.134,2.879,.327),p(a-.29,3.549,.132),p(a-.348,4.021,-.054)],
        [.252,.189,.096,.017],6,6);
      for(let j=0;j<3;j++) tuft(leaves,p(a+.29,2.058+1.217*random(),.04),.347+.387*random(),random);
    }
  });
  // Buttress limbs curl around the exposed amber heartwood.
  for(const s of signs) {
    bough([v(-.314,1.584,.813),v(.532*s-.236,2.464,1.096),v(.796*s-.233,3.341,1.016),
      v(.654*s-.174,4.119,.959),v(-.237,4.693,1.005),v(-.16,5.249,.784)],
      [.362,.274,.211,.282,.154,.093],10,15,[.241]);
    resin.curve([v(-.221,2.091,1.309),v(.391*s-.218,3.091,1.338),v(.458*s-.218,3.658,1.296),
      v(-.213,4.198,1.302)],13,k=>.047+.041*sin(k*PI),gold,6,shade(sap,.274));
  }
  shard(fruit,v(-.212,2.464,1.309),1.589,.356,0xb15113,0xffdf87,0,0,7);
  halo(g,v(-.213,3.367,1.59),sap,2.385,.33);

  // Each mass has a dark inner canopy and a ragged outer layer of small
  // folded leaves. Openings in the crown reveal forks and stray shoots.
  function spray(q,w,h,a) {
    const random = rng((q.x+q.z+q.y+a)*737651);
    const base = blend(0x214645,0x758c32,random()), tip = blend(0xbf701d,0xffd954,random());
    const n = distant ? 8 : 10, rows = distant ? 5 : 7;
    const edge = (u,el) => {
      const r = w*cos(el)*(1+.138*sin(3*u+a+el)+.079*cos(5*u-el*2+a));
      return p(u,r,h*sin(el)+.145*sin(3*u+a)*cos(el)).add(q);
    };
    leaves.skin(rows,n,(j,u)=>{
      const k = j/(rows-1), t = k-.08+.15*random();
      const col = blend(base,tip,smooth(.24,.98,t));
      const q0 = edge(u,(k-.5)*PI).lerp(q,distant ? .05 : .086+.038*random());
      return leaves.vertex(q0,shade(col,.436+.321*random()),shade(col,.076));
    });
    const count = distant ? 46 : 134;
    for(let i=0;i<count;i++) {
      const u = i*2.39997, el = Math.asin((i+.5)*1.914/count-.921);
      const root = edge(u,el).lerp(q,.13+random()*.141), dir = u+random()*1.39-.66;
      const s = w*(.336+.183*random());
      const c = blend(base,tip,smooth(-.771,1.101,el+.443*random()-.276));
      const color = shade(c,.568+.487*random());
      const y = s*(.036-.509*random()+el*.26);
      const ids = [
        leaves.vertex(root,shade(c,.456)),
        leaves.vertex(p(dir,s*.49,y*.443+s*.254,s*.319).add(root),shade(color,.886)),
        leaves.vertex(p(dir,s*1.105,y,s*.047).add(root),shade(color,1.253)),
        leaves.vertex(p(dir,s*.536,y*.466+s*.223,-s*.319).add(root),color)];
      if(distant) {
        // A diagonal fold catches the light even when the whole canopy
        // occupies only a few pixels of the chart.
        leaves.faces.push(ids[0],ids[1],ids[2],ids[0],ids[2],ids[3]);
      } else {
        const c0 = leaves.vertex(p(dir,s*.563,y*.525+s*.315,.011).add(root),shade(color,1.037));
        for(let j=0;j<4;j++) leaves.faces.push(ids[j],ids[(j+1)%4],c0);
      }
    }
  }
  function drupe(q) {
    const len = .783+random()*.971, end = q.clone().add(v(.033,-len,.023));
    fruit.curve([q,q.clone().add(v(.041,-len*.45,.019)),end],5,.016,bronze,5);
    fruit.stone(end,.113,.21,.114,sap,shade(0xffc330,1.31),0,6);
    fruit.stone(end.clone().add(v(0,.177)),.095,.087,.086,gold,0,0,6);
    halos.push(halo(g,end,sap,.946,.66,2));
  }
  for(let i=0;i<12;i++) {
    const random = rng(i*71137+7729);
    const tier = Math.floor(i/4), a = i*2.399+.419, y = 4.119+tier*1.926+.911*random();
    const len = 5.412-1.131*tier+.963*random(), w = .699-.107*tier;
    const rise = 2.02+random()*1.793;
    const root = tier===0 ? v(-.412,y-.784,.122) : v(.127,y-.337,-.136);
    const limb = [root,p(a+.168,1.252,y+.237),p(a+.014,2.126,y+.689),
      p(a-.083,len*.579,y+1.613),p(a+.052,len*.771,y+1.76),p(a,len,y+rise)];
    bough(limb,[w,w*.804,w*.676,w*.47,w*.284,.056],10,15,i%2 ? [] : [.336]);
    spray(limb[5],1.19+random()*.639,.851+random()*.427,a);
    drupe(limb[4]);
    for(const s of signs) {
      const angle = a+s*(.317+.354*random()), end = p(angle,len*(.746+.24*random()),y+rise+.483+random()*.814);
      const fork = [limb[2],limb[3].clone().add(p(angle,.417,.18,s*.413)),
        p(angle,len*.728,y+rise*.737),end];
      bough(fork,[w*.514,.219,.145,.042],7,9);
      spray(end,1.26+random()*.668,.717+random()*.461,a+s);
      if(!distant) {
        const twig = [fork[2],fork[2].clone().add(p(angle,.693,.073,s*.684)),
          fork[2].clone().add(p(angle,1.174,.473,s*.827)),end.clone().add(p(angle,.82,.228,s*.987))];
        bough(twig,[.117,.101,.058,.004],5,6);
        if(i%2 && s>0) drupe(twig[1]);
      }
    }
  }
  spray(v(.416,12.983,-.683),1.356,.896,2.2);
  for(let i=0;i<5;i++) spray(p(i*TAU/5,1.177,11.686+1.035*random()),1.589,1.126,i);
  const trunkMesh = bark.mesh(g,{r:.897,rim:.6,grain:{scale:4.2,amt:.288}});
  if(!distant) {
    // Branch-local coordinates follow the grain around bends. Integer
    // harmonics keep the furrows continuous at the back of every limb.
    trunkMesh.geometry.setAttribute('aRind',new T.Float32BufferAttribute(grain,3));
    const mat = trunkMesh.material, compile = mat.onBeforeCompile;
    mat.customProgramCacheKey = () => 'worldroot-rind';
    mat.onBeforeCompile = sh => {
      compile(sh);
      sh.vertexShader = 'attribute vec3 aRind; varying vec3 vRind;\n'+sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvRind=aRind;');
      sh.fragmentShader = 'varying vec3 vRind;\n'+sh.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        float a=atan(vRind.y,vRind.x), h=vRind.z;
        float grain=a*17.+sin(a*6.+h*6.)+sin(h*15.+a*2.)*.42+sin(h*29.+a*4.)*.127;
        float closeup=1.-smoothstep(.07,.35,length(fwidth(vRind.xy)));
        float line=.61*pow(max(0.,cos(grain)),6.)+.259*pow(max(0.,sin(3.*grain+h*6.)),4.);
        diffuseColor.rgb*=1.+closeup*(.154+.161*sin(grain)-line);`);
    };
  }
  resin.mesh(g,metal); fruit.mesh(g,gem);
  const cn = leaves.mesh(g,{r:.799,rim:.833,ds:true,sway:.121,grain:{scale:3.8,amt:.45}});
  halo(g,v(0,10.594),0xffe19d,13.27,.162);
  ups.push(t=>{
    cn.rotation.y = .017*sin(t*.32);
    halos.forEach((h,i)=>h.material.opacity=.571+.31*sin(t*1.438+i));
  });
}

const builders = {
  14:delver, 15:cauldron, 16:lantern, 17:moon, 18:barrow,
  19:spire, 20:spring, 21:heart, 22:worldroot
};

export function hallow(type, o) {
  const g = new T.Group(), ups = [];
  builders[type]?.(g,ups,!!o?.distant);
  g.scale.setScalar(o?.scale || 1);
  function update(t) { for (const tick of ups) tick(t); }
  update(0);
  return {obj:g,update};
}
