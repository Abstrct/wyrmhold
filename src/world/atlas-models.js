// @ts-nocheck
/* Two scales for the Atlas. Even at a few pixels across, a charted island
 * carries a tiny figure for each thing standing there. The model under the
 * lens is assembled from the same inventory, with the game's animated rigs. */
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { M, TAU, hashStr, rng, runeDisc } from './look.js';
import { isle, dressIsle, prep, rgb, mixc, atlasPine, CANOPIES, footprint } from './land.js';
import { canopySight } from './sight.js';

export function inventoryKey(units) {
  if (units == null) return '?';
  return units.map(u => [u.id,u.type,u.realm,u.plot,u.ambit,u.slot,+!!u.offline,+!!u.building].join(':')).join(',');
}

// Some slots belong to different realms. Never key a building by slot alone.
// Hallows take the higher ground, with an open shoreline in the foreground.
function district(u) {
  if (u.type >= 14) return u.type === 16 || u.type === 17 ? 'stars' : 'hill';
  return u.realm === 'starfall' ? 'stars' : u.realm === 'skies' ? 'air' : u.realm === 'deeps' ? 'pool' : 'field';
}
// Plant the terraces on a diagonal so that the layers are legible in the
// arriving warden's view. A little stagger breaks up the rows. The brook
// runs through the opening between the two flanks in the foreground.
export const chartAzimuth=.24;
// Use the same grass on the tiny map and beneath the player's feet. The
// planting is tied to the land, so a change of warden never changes season.
export const meadows = [
  { grass:0x397859, grass2:0xa5c765, waterTint:0x0a3948, canopies:[0,0,1,2], pineShare:.39, petals:[0xfff9e7,0xf9ba44,0xa1bdff] },
  { grass:0x9b6d37, grass2:0xe3bb5b, waterTint:0x133c47, canopies:[4,4,4,1], pineShare:.22, petals:[0xff9e42,0xf86b56,0xfff8ce] },
  { grass:0x307777, grass2:0x80bc96, waterTint:0x142b56, canopies:[0,0,3], pineShare:.81, petals:[0x9decff,0xe1e6ff,0xa499ff] },
  { grass:0x666192, grass2:0xd8a5ac, waterTint:0x1c2359, canopies:[3,3,2,4], pineShare:.27, petals:[0xbca8ff,0xfdd6f1,0xfffae3] },
  { grass:0x627d4e, grass2:0xc6be6a, waterTint:0x163e42, canopies:[2,2,2,1], pineShare:.18, petals:[0xff93bc,0xffc6cb,0xffeadf] },
  { grass:0x42775c, grass2:0x8daa5c, waterTint:0x102c46, canopies:[1,0,0,4], pineShare:.58, petals:[0xffc557,0xff6e5b,0xfadab6] }
];
function across([x,z]) {
  const c=Math.cos(chartAzimuth), s=Math.sin(chartAzimuth);
  return [x*c+z*s,z*c-x*s];
}
// Eight land sites and four water works can all be occupied together.
const hill = [
  [-3.44,-2.2],[3.32,-2.5],[-10.09,-2.67],[-7.2,-10.33],[0.05,-10.5],[9.81,-3.13],
  [7.22,-10.29],[12.66,0.65],[-12.83,1.97],[-3.76,-11.91],[3.76,-11.91],[-6.6,0.79]
].map(across);
const field = [[-3.08,6.78],[-8.94,7.47],[.22,12.11],[9.34,6.34],[-5.47,11.67],[4.24,11.14]].map(across);
const air = {stars: 17.7, air: 14.28};
const R = 15;
const wings = t=>t===1 || t===2 || t===4 ? 1.58 : t>=14 || t===3 ? .74 : 1;

function plan(units) {
  const groups = { hill:[],field:[],stars:[],air:[],pool:[] };
  for (const u of units || []) {
    if (u.type >= 1 && u.type <= 22) groups[district(u)].push(u);
  }
  const sites = [];
  for (const [kind, members] of Object.entries(groups)) {
    members.sort((a,b) => (a.plot ?? a.slot ?? 0) - (b.plot ?? b.slot ?? 0) || a.type-b.type || a.id.localeCompare(b.id));
    const n = members.length;
    const sum=members.reduce((v,u)=>v+wings(u.type),0);
    const stride=sum ? Math.min(7.2,29/sum) : 0;
    let left=-sum*.5;
    members.forEach((u,i) => {
      const seed = hashStr(u.id);
      let x,y=0,z, size=1;
      if (kind === 'hill' || kind === 'field') {
        const plots = kind === 'hill' ? hill : field;
        // Split overloaded plots rather than hiding later arrivals inside the first one.
        [x,z] = plots[i % plots.length];
        const count = Math.ceil((n - i % plots.length)/plots.length);
        if (count > 1) {
          const a = TAU * Math.floor(i / plots.length) / count;
          x += 1.4*Math.cos(a); z += 1.4*Math.sin(a); size = .75/Math.sqrt(count);
        } else if (kind==='hill') {
          // The outer two shelves are narrower, clear of the flanking
          // troops even when occupied by a full-grown Worldroot.
          size = i>=7 ? .63 : n>9 ? .68 : n>6 ? .8 : n>3 ? .92 : 1;
        } else if (kind === 'field') size = (n>3 ? .81 : .91)*(u.type===1 ? .72 : u.type===8 && n>3 ? .9 : 1);
      } else if (kind === 'pool') {
        // The Siren needs room in front of the root joint for her long
        // neck, and almost as much behind it for the articulated fins.
        if (n>3 && n<=6) {
          const back=Math.ceil(n/2);
          const row=i<back ? i : i-back;
          [x,z]=across([(row-((i<back ? back : n-back)-1)/2)*(n===4 ? 2.47 : 2.14),i<back ? -1.49 : 1.47]);
        } else {
          const angle=(i/n)*TAU + (n>2 ? .65 : -.23);
          const d=n===1 ? 0 : n===2 ? 1.54 : 2.18;
          x=Math.cos(angle)*d; z=Math.sin(angle)*d;
        }
        size = Math.min(1,(u.type===11 && n>3 ? 1.15 : 1.27)/Math.sqrt(n))*(u.type===1 ? .63 : 1);
      } else {
        // More space for long bodies than for a lantern or a sprite.
        x = (left+wings(u.type)*.5)*stride;
        left += wings(u.type);
        y = air[kind] + (i%2)*1.4;
        // Keep the starfall and sky flocks on their own planes, clear
        // of the canopy even with the compressed perspective on a phone.
        z = (kind === 'air' ? -.68 : -4.6) - x*.18 + (seed%13)*.065;
        size = Math.min(1, stride/6.4);
      }
      sites.push({u,kind,x,y,z,size,phase: (seed%4096)/4096*TAU});
    });
  }
  return sites;
}

// Six painted reliefs, shared by every island on the map. A relief costs
// one instance. The pool, spill, trees and splinters in the cliff live in
// that same draw. The terraces stay bare unless a reading fills them.
const chartScale=2.6/R;
export function miniature(palette,i) {
  const gi=isle({grass:palette.grass,grass2:palette.grass2,radius:R,seed:60+i,
    rings:11,segs:28,under:7,hills:.94,depth:14,roots:false,spires:false,
    lake:true,lakeAngle:.56,lakeSize:.276,basinOnly:true});
  const pieces=[gi.top.geometry.toNonIndexed(),gi.stone.geometry];
  for (const g of pieces) {
    g.deleteAttribute('uv');
    g.setAttribute('aGlow',new T.BufferAttribute(new Float32Array(g.attributes.position.count*3),3));
  }
  const r=rng(37+i), lake=gi.lake, stream=gi.stream, plots=hill.concat(field);
  const dark=rgb(palette.waterTint), sea=rgb(0x329fc9), glint=rgb(0x8ce2e8);
  const L=Math.hypot(stream.bx-stream.ax,stream.bz-stream.az);
  const pool=new T.CircleGeometry(lake.r*1.08,20).rotateX(-Math.PI/2);
  pieces.push(prep(pool,(_,x,z)=>mixc(dark,sea,Math.hypot(x,z)/lake.r))
    .translate(lake.x,-.54,lake.z));
  pieces.push(prep(new T.PlaneGeometry(L,stream.w*1.8).rotateX(-Math.PI/2),sea)
    .rotateY(-stream.ang).translate((lake.x+stream.bx)*.5,-.56,(lake.z+stream.bz)*.5));
  const drop=new T.CylinderGeometry(stream.w*.92,.28,10,7).scale(.66,1,1);
  pieces.push(prep(drop,(y,x,z)=>mixc(dark,z>.3?glint:sea,(y+5)/10),rgb(0x1b537c,.47))
    .rotateY(-stream.ang).translate(stream.bx,-5.51,stream.bz));
  for (let j=0;j<7;j++) {
    const a=TAU*(j+r()*.58)/7, d=6+r()*4, h=3+r()*5;
    const tooth=new T.OctahedronGeometry(1).scale(1.4,h,1.55).rotateZ(r()*.36-.18);
    pieces.push(prep(tooth,rgb(0x393054),y=>y< -h*.95 ? rgb(0x5fb6eb,.63) : null)
      .translate(Math.cos(a)*d,-6,Math.sin(a)*d));
  }
  const canopies=palette.canopies;
  let pines=0, count=0;
  for (let trial=0; trial<128 && count<9; trial++) {
    const a=r()*TAU, d=(.52+r()*.4)*R*gi.edgeK(a);
    const x=Math.cos(a)*d, z=Math.sin(a)*d;
    if (gi.streamDist(x,z)<2.32 || Math.hypot(x-lake.x,z-lake.z)<lake.r+1.2) continue;
    if (plots.some(([tx,tz])=>(x-tx)**2+(z-tz)**2<6.5)) continue;
    const y=gi.heightAt(x,z)-.24, scale=(.69+r()*.47)*(z<0 ? 1 : .66);
    if (pines<2 && r()<palette.pineShare) {
      pieces.push(atlasPine(pines++).scale(scale,scale,scale).rotateY(a).translate(x,y,z));
    } else {
      const [lo,hi]=CANOPIES[canopies[Math.floor(r()*canopies.length)]].map(c=>rgb(c));
      pieces.push(prep(new T.CylinderGeometry(.16,.32,2.1,5).scale(scale,scale,scale),rgb(0x724338))
        .translate(x,y+scale,z));
      for (const side of [0,1]) {
        const size=scale*(side ? .91 : 1.36);
        const crown=new T.IcosahedronGeometry(size).scale(1,.9,1).rotateY(a);
        pieces.push(prep(crown,y=>mixc(lo,hi,.63+.45*y/size))
          .translate(x+side*scale*.93,y+(2.69-.43*side)*scale,z));
      }
    }
    count++;
  }
  const geo=mergeGeometries(pieces).scale(chartScale,chartScale,chartScale);
  return { geo, lake, heightAt:gi.heightAt, list:[] };
}

// At chart scale a unit can be smaller than a single pixel. Use coloured,
// faceted pieces with distinct profiles. One instance batch per visible kind.
function token(type) {
  const pieces=[];
  const gold=0xffbf51, light=0xffed9e, oak=0x954b30, jade=0x43edba, deep=0x314566;
  function part(geo,c,x,y,z) {
    pieces.push(prep(geo.translate(x,y,z),rgb(c,c===light || c===jade ? 1.12 : 1)));
  }
  const gem=(c,y,w,h=w,d=w,x=0,z=0) => part(new T.OctahedronGeometry(1).scale(w,h,d),c,x,y,z);
  const drum=(c,y,a,b,h) => part(new T.CylinderGeometry(a,b,h,6),c,0,y,0);
  const box=(c,y,x,w,h,d,z=0) => part(new T.BoxGeometry(w,h,d),c,x,y,z);
  switch(type) {
    case 14: // stone well, hoist, rope and bucket
      drum(0x695269,.22,1,1.12,.56);
      drum(deep,.55,.93,.94,.13);
      for(const s of [-1,1]) {
        part(new T.BoxGeometry(.25,1.82,.28).rotateZ(.12*s),oak,.78*s,1.19,0);
        box(gold,.63,.85*s,.41,.28,.43);
      }
      box(oak,2.03,0,2.22,.24,.34);
      part(new T.CylinderGeometry(.36,.36,.45,7).rotateZ(Math.PI*.5),gold,0,1.96,0);
      box(light,1.61,0,.08,.79,.1,.33);
      part(new T.CylinderGeometry(.34,.28,.39,6),gold,0,1.05,.34);
      break;
    case 15:
      drum(0xc25720,.23,.85,.52,.44); drum(deep,.64,1,.8,.71);
      drum(gold,1,.97,.98,.13); drum(jade,1.1,.84,.84,.09);
      for(const s of [-1,1]) gem(gold,1.07,.16,.37,.18,s*1.05);
      gem(jade,1.46,.19,.25,.18,.3);
      break;
    case 16:
      gem(gold,0,.48,1,.48); drum(light,0,.36,.36,.76); gem(jade,-1.12,.16,.28);
      break;
    case 17:
      part(new T.IcosahedronGeometry(.78),0xeedcfe,0,0,0); gem(gold,.33,.17,.42,.17,.51,.44);
      break;
    case 18:
      drum(0x6d9a56,.32,.7,1.12,.64); drum(0x81ba81,.72,.3,.75,.31);
      box(0x776493,.36,0,1.01,.75,.61,.77); gem(gold,.36,.26,.29,.07,0,1.09);
      break;
    case 19:
      drum(0x65759e,1,.36,.67,2); drum(gold,2,.61,.45,.26);
      gem(0x66dfff,2.61,.39,.73); break;
    case 20:
      drum(0xc4b4ae,.24,.97,.84,.47); drum(jade,.51,.82,.82,.11);
      drum(gold,.94,.44,.19,.91); gem(jade,1.51,.22,.47); break;
    case 21:
      drum(0xd09948,.4,.25,.56,.82);
      part(new T.TorusGeometry(.84,.092,3,8).rotateY(-.22),gold,0,1.46,0);
      gem(jade,1.46,.56,.81); break;
    case 8: case 22:
      drum(oak,.85,.31,.48,1.7);
      for(const s of [-1,0,1]) gem(type===22 ? 0xffae42 : 0x71bc51,2-.44*Math.abs(s),.76,.86,.8,s*.53);
      if(type===8) gem(gold,2.91,.48,.63);
      break;
    case 9: case 10: case 13: {
      const hide=type===9 ? 0x98a4af : deep;
      gem(hide,1.02,type===9 ? .92 : .58,.81,.5);
      for (const s of [-1,1]) {
        if (type!==13) box(oak,.22,.29*s,.35,.56,.57);
        gem(hide,1,.24,.53,.31,.77*s);
      }
      gem(type===13 ? jade : light,1.84,.34,.45);
      if (type===10) part(new T.TorusGeometry(.84,.074,3,8,Math.PI).rotateZ(-Math.PI/2),gold,.84,1,0);
      if (type===13) gem(jade,.6,.17,.33,.16,-.77);
      if (type===9) for(const s of [-1,1]) gem(gold,1.89,.14,.38,.11,.36*s);
      break;
    }
    case 11: case 12:
      if (type===11) {
        gem(0xc94a8d,.67,.72,.99);
        for(let j=0;j<8;j++) gem(0xb35cb4,.11,.32,j%2?.4:.81,.32,Math.sin(j*.785)*.93,Math.cos(j*.785)*.93);
      } else {
        gem(jade,.42,.48,.67,.93);
        gem(0xe2eeff,1.18,.31,.44,.43,0,.37);
        for(const s of [-1,1]) gem(0xb886fc,.51,.31,.48,.55,s*.56,-.76);
      }
      break;
    default: {
      const c=[0,0x9c73ef,0x2f8fbc,0x6ff5f8,0xf0a16b,0xea7250,0x775198,0xf5ede6][type];
      gem(c,0,.51,.42,1.16);
      for (const s of [-1,1]) {
        part(new T.OctahedronGeometry(1).scale(1.11,.14,.57).rotateZ(.31*s),c,s,.24,0);
      }
      if (type===4) {
        box(gold,.69,0,.12,1.38,.18);
        gem(0xfbe4a9,.95,.57,.53,.11,.33);
      }
      if (type===1 || type===2) {
        gem(gold,.14,.24,.26,.75,0,-1.33);
        gem(c,.35,.49,.47,.68,0,1.03);
        for(const s of [-1,1]) {
          if (type===1) gem(gold,.77,.09,.41,.11,.29*s,1.01);
          else gem(c,.17,.57,.11,.33,.48*s,-1.94);
        }
      } else if (type===3) gem(light,0,.19,.15,1.09,0,-1.1);
      else if (type===7) gem(gold,.34,.26,.26,.48,0,1.14);
      else if (type===5 || type===6) gem(type===6 ? 0x573566 : gold,.49,.53,.58,.47,0,.51);
    }
  }
  return mergeGeometries(pieces);
}

// Withdraw the distant figures with their terrain as the lens closes in.
// The maps share one uniform, without thousands of CPU matrix rewrites.
export function chartMaterial(settings,amount) {
  const mat=M(null,settings), patch=mat.onBeforeCompile, key=mat.customProgramCacheKey();
  mat.customProgramCacheKey=()=>key+'-chart';
  mat.onBeforeCompile=shader=>{
    patch.call(mat,shader);
    shader.uniforms.uChart=amount;
    shader.vertexShader='uniform float uChart;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\ntransformed*=uChart;');
  };
  return mat;
}

export function chartFigures(st, isles, meshes, amount) {
  const batches=new Map(), matrix=new T.Matrix4(), v=new T.Vector3(), q=new T.Quaternion();
  const up=new T.Vector3(0,1,0), scale=new T.Vector3();
  const white=new T.Color(), asleep=new T.Color(0x79718a), brewing=new T.Color(0x98c6ff);
  const material=chartMaterial({vc:true,r:.72,rim:.78},amount);
  let dirty=true;
  function batch(type,count) {
    let b=batches.get(type);
    if (!b && !count) return;
    if (!b || b.instanceMatrix.count<count) {
      const geo=b?.geometry || token(type);
      if (b) {
        st.scene.remove(b); meshes.splice(meshes.indexOf(b),1); b.dispose();
      }
      b=new T.InstancedMesh(geo,material,Math.max(4,T.MathUtils.ceilPowerOfTwo(count)));
      b.instanceMatrix.setUsage(T.DynamicDrawUsage);
      b.userData.picks=[]; b.userData.above=[]; b.userData.type=type;
      st.scene.add(b); meshes.push(b); batches.set(type,b);
    }
    b.count=count; b.visible=count>0; b.boundingSphere=null;
    b.userData.picks.length=b.userData.above.length=count;
    return b;
  }
  function rebuild(selected) {
    const byType=Array.from({length:23},()=>[]);
    for (const s of isles) {
      if (s.idx===selected || s.excluded || s.covered) continue;
      for (const site of s.plan) byType[site.u.type].push([s,site]);
    }
    byType.forEach((list,type)=>{
      const b=batch(type,list.length);
      if (!list.length) return;
      list.forEach(([s,site],i)=>{
        const {x,z,y,kind,size,u}=site;
        const pond=kind==='pool';
        const localX=(x+(pond?s.shape.lake.x:0))*chartScale, localZ=(z+(pond?s.shape.lake.z:0))*chartScale;
        const altitude=(y || (pond?-.46:s.shape.heightAt(x,z)-.18))*chartScale*s.chartSize;
        v.set(localX*s.chartSize,altitude,localZ*s.chartSize).applyAxisAngle(up,s.ry).add(s.p);
        const sc=(u.type>=14 ? .47 : .33)*s.chartSize*size;
        matrix.compose(v,q.setFromAxisAngle(up,s.ry),scale.setScalar(sc));
        b.setMatrixAt(i,matrix);
        b.setColorAt(i,u.offline?asleep:u.building?brewing:white);
        b.userData.picks[i]=s.idx;
        b.userData.above[i]=altitude;
      });
      b.instanceColor.needsUpdate=true;
    });
    dirty=false;
  }
  return {
    load(s,units) {
      const key=inventoryKey(units);
      if (s.key===key) return false;
      s.key=key; s.units=units; s.plan=plan(units); dirty=true;
      return true;
    },
    changed() { dirty=true; },
    update(selected) {
      if (dirty) rebuild(selected);
      for (const b of batches.values()) {
        const {picks,above}=b.userData;
        for (let i=0;i<b.count;i++) b.instanceMatrix.array[16*i+13]=isles[picks[i]].y+above[i];
        if (b.count && amount.value>0) b.instanceMatrix.needsUpdate=true;
      }
    }
  };
}

// Fit a set of isles in the open part of the screen. Calculate distances in
// the orbit's resting orientation and keep depth in the perspective fit so
// the near edge stays out from under the list. Only runs on UI changes.
export function frameIslands(goal, islands, h, width, height) {
  if (!islands.length || !width || !height) return;
  const {az,el}=goal;
  const x=new T.Vector3(Math.cos(az),0,-Math.sin(az));
  const z=new T.Vector3(Math.sin(az)*Math.cos(el),Math.sin(el),Math.cos(az)*Math.cos(el));
  const y=new T.Vector3().crossVectors(z,x);
  const box=new T.Box3(), center=new T.Vector3(), p=new T.Vector3();
  for (const s of islands) {
    box.expandByPoint(p.set(s.p.dot(x),s.p.dot(y),s.p.dot(z)));
  }
  box.getCenter(center);
  goal.target.copy(x).multiplyScalar(center.x).addScaledVector(y,center.y).addScaledVector(z,center.z);
  let distance=48;
  for (const s of islands) {
    p.copy(s.p).sub(goal.target);
    const across=(Math.abs(p.dot(x))+s.chartSize*3.5)/width;
    const tall=(Math.abs(p.dot(y))+s.chartSize*4.7)/height;
    distance=Math.max(distance, p.dot(z)+2.78*h*Math.max(across,tall));
  }
  goal.dist=Math.min(distance,1200);
}

// A shortlist spanning several distant covens is displayed together.
// Preserve its order on the page, with enough space for the name and
// silhouette above each plot. This never mutates a place on the sky map.
export function compareIslands(islands, origin) {
  const cols=Math.ceil(Math.sqrt(islands.length*1.1));
  const rows=Math.ceil(islands.length/cols);
  const across=new T.Vector3(.955,0,-.296), up=new T.Vector3(-.165,.831,-.532);
  const eye=new T.Vector3().crossVectors(across,up);
  islands.forEach((s,i)=>{
    const row=Math.floor(i/cols);
    const width=Math.min(cols,islands.length-row*cols);
    const dx=(i%cols-(width-1)*.5)*26;
    const dy=((rows-1)*.5-row)*25;
    s.p=origin.clone().addScaledVector(across,dx+Math.sin(s.ph)*2.2)
      .addScaledVector(up,dy+Math.cos(s.ph)*2).addScaledVector(eye,Math.cos(s.ph*2)*6);
  });
}

// Local proportions at a 15-unit radius. Avoid rescaling a creature from
// a single random animation pose (particularly a bird with folded wings).
const sizeOf = [0, .68,.59,.8,.64,.64,.6,.57,.60,.77,.91,.42,.53,.83,
  .79,.92,.71,.79,.8,.78,.75,.69,.31];

function modelFor(site, build) {
  const {u,kind,size,phase}=site;
  // Site timing is stable across ledger refreshes and camera changes.
  const rig=build(u.type,{distant:true,building:u.building,phase:0,pose:u.type===1 && (kind==='field' || kind==='pool') ? 'perch' : 'fly'});
  const holder=new T.Group();
  holder.add(rig.obj);
  rig.obj.scale.multiplyScalar(sizeOf[u.type]*size);
  // A halo that fills one pane at full scale can otherwise blow out an
  // entire miniature. The actual fire and stained glass remain luminous.
  rig.obj.traverse(m=>{
    // Lamps have physical power and falloff in full-scale world units.
    // Use the baked fire and glass glow for miniatures instead of turning
    // every island into a new point-light shader variant.
    if (m.isLight) m.visible=false;
    if (m.isSprite) m.material.color.multiplyScalar(u.type===16 ? .26 : .54);
    if (m.material?.transparent) m.renderOrder=Math.max(3,m.renderOrder);
  });
  // Builders own their materials. Edit them in place so custom shaders
  // and uniform clocks survive slumber and construction.
  if (u.offline || u.building) {
    const seen=new Set();
    rig.obj.traverse(m=>{
      if (!m.material || seen.has(m.material)) return;
      seen.add(m.material);
      const a=m.material;
      if (a.color) a.color.multiplyScalar(u.offline ? .36 : .84);
      if (a.emissive) a.emissiveIntensity*=.2;
      if (u.building || m.isSprite) {
        a.transparent=true; a.opacity*=.45; a.depthWrite=false;
        // Distant transparent clouds draw first, even through the open
        // arch of a half-built hallow.
        m.renderOrder=4;
      }
    });
    if (u.building) {
      const glow=runeDisc(1.86*size,'#ffc476',.75,2);
      glow.position.y=(kind==='stars' || kind==='air') ? -1.37*size : .11;
      holder.add(glow);
    }
  }
  rig.update(phase);
  const contact=kind==='field' ? footprint(rig.obj,.09*size) : null;
  const box = new T.Box3(), ext = new T.Box3(), center=new T.Vector3(), radius=new T.Vector3();
  if (kind==='field' || kind==='hill') {
    rig.obj.updateMatrixWorld(true);
    rig.obj.traverseVisible(m=>{
      // Exclude particle instances, e.g. a cauldron bubble's unscaled
      // unit sphere has a lower bound below all three actual feet.
      if (m.isMesh && !m.isSprite && !m.isInstancedMesh) {
        m.geometry.computeBoundingBox();
        box.union(ext.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld));
      }
    });
    if (contact && !box.isEmpty()) box.min.y=contact.floor;
    box.getCenter(center);
    box.getSize(radius);
  }
  const extent = radius.length() || (u.type===1 ? 10 : u.type===2 || u.type===4 ? 7 : 5)*size;
  if (u.type===4) center.y=.69*size;
  if (u.type===11) center.y=.75*size;
  if (u.type===12) center.y=.58*size;
  return {holder,rig,feet:contact?.floor || 0,center,extent,sole:contact?.sole || [],type:u.type};
}

function plant(land, site, model) {
  const {u,kind,x,y,z,phase,size}=site, {holder,rig,feet}=model;
  const airborne = kind==='air' || kind==='stars', swims=kind==='pool';
  const tx = x + (swims ? land.lake.x : 0), tz = z + (swims ? land.lake.z : 0);
  const waterline=(u.type===11 ? -.165 : u.type===13 ? .24 : u.type===1 ? .12 : .28)*size;
  const height = airborne ? y : swims ? land.water.position.y+waterline : land.groundAt(x,z)-feet-.045;
  const facing = u.type===1 || u.type===2 || u.type===4 ? (x<=0 ? 1.05 : -.81) :
    (airborne ? .43 : .23) - x*.046 + .12*Math.sin(phase);
  holder.position.set(tx,height,tz);
  holder.rotation.y=facing;
  return (t)=>{
    if (!u.offline) rig.update(t+phase);
    if (airborne) {
      holder.position.x=tx+size*Math.sin(t*.51+phase)*.65;
      holder.position.y=height+Math.cos(t*.78+phase)*.43;
      holder.rotation.y=facing+Math.sin(t*.44+phase)*.24;
    } else if (swims) {
      holder.position.y=height+Math.sin(t*.84+phase)*.054*size;
      holder.rotation.y=facing+Math.sin(t*.27+phase)*(u.type===12 ? .16 : .47);
    }
  };
}

// A single local map follows the surface, including sloped terrain.
// Repaint only on inventory or visibility changes. No extra draw calls,
// and no decals hovering in the air after a figure has gone.
function groundShadows(top) {
  const size=256, span=R*2.4, scale=size/span;
  const ink=new Uint8Array(size*size*4);
  const map=new T.DataTexture(ink,size,size);
  map.minFilter=map.magFilter=T.LinearFilter;
  const p=top.geometry.attributes.position;
  const uv=new T.BufferAttribute(new Float32Array(p.count*2),2);
  for (let i=0;i<p.count;i++) uv.setXY(i,.5+p.getX(i)/span,.5+p.getZ(i)/span);
  top.geometry.setAttribute('uv',uv);
  top.material.map=map;
  top.material.addEventListener('dispose',()=>map.dispose());
  function stamp(x,z,r,strength) {
    const u=x*scale+size*.5-.5, v=z*scale+size*.5-.5, rad=r*scale;
    const endX=Math.min(size,u+rad), endY=Math.min(size,v+rad);
    for (let y=Math.max(0,Math.ceil(v-rad));y<endY;y++) {
      for (let x=Math.max(0,Math.ceil(u-rad));x<endX;x++) {
        const d=((x-u)**2+(y-v)**2)/(rad*rad);
        if (d>=1) continue;
        const a=255*strength*(1-d)**2, i=4*(y*size+x);
        if (255-a<ink[i]) {
          ink[i]=ink[i+1]=255-a;
          ink[i+2]=255-.86*a;
        }
      }
    }
  }
  return models=>{
    ink.fill(255);
    for (const m of models.values()) {
      if (!m.pad || !m.holder.visible) continue;
      const {x,z,kind,size}=m.pad, a=m.holder.rotation.y;
      const radius=Math.min(2.6,Math.max(.98,m.extent*.36));
      stamp(x,z,radius,kind==='hill' ? .8 : .56);
      for (const [sx,sz] of m.sole)
        stamp(x+sx*Math.cos(a)+sz*Math.sin(a),z+sz*Math.cos(a)-sx*Math.sin(a),.37*size,.94);
    }
    map.needsUpdate=true;
  };
}

// When the player lingers on a warden, use spare time to sculpt a few
// of its figures. No reads or GPU uploads. Key by the actual placement
// object so a changed survey can never inherit a stale model.
export function scoutModels(st,build) {
  let pending=0, timer=0, candidate, queue, budget;
  const ready=new Map();
  function cancel() {
    if (pending) cancelIdleCallback(pending);
    clearTimeout(timer);
    pending=0; candidate=queue=null;
    for (const m of ready.values()) st.retire(m.holder);
    ready.clear();
  }
  function next(idle) {
    pending=0;
    if (document.hidden || !st.canvas.isConnected || !st.canvas.classList.contains('awake')) return cancel();
    if (idle.timeRemaining()>5) {
      const site=queue.shift();
      ready.set(site,modelFor(site,build));
    }
    if (queue.length && --budget>0) pending=requestIdleCallback(next);
  }
  return {
    start(isle,touch=false) {
      if (isle===candidate || !window.requestIdleCallback || navigator.connection?.saveData) return;
      cancel();
      if (!isle?.plan.length) return;
      candidate=isle;
      queue=isle.plan.slice(0,st.light?8:16);
      budget=36;
      timer=setTimeout(()=>{pending=requestIdleCallback(next)},touch ? 20 : 110);
    },
    take(site) {
      const model=ready.get(site);
      ready.delete(site);
      return model;
    },
    cancel
  };
}

// One selected island. Static terrain survives every inventory refresh. Only
// re-create rigs whose type, status or layout size actually changed.
export function detailedIsland(st,s,build,previous,scouting) {
  const seed=hashStr(s.planetId || s.w.id), random=rng(seed);
  const palette=meadows[seed%meadows.length];
  const terraces=hill.concat(field).map(([x,z],i)=>({
    x,z,r:i<hill.length ? i>=9 ? 2.07 : 2.77 : 1.97,
    y:.16+Math.max(0,-z*.073)
  }));
  const land=isle({radius:R,seed,rings:30,segs:80,hills:.76,depth:14,
    lake:true,lakeAngle:.522+random()*.076,lakeSize:.276,terraces,wakes:true,plotMargin:1.21,
    grass:palette.grass, grass2:palette.grass2, waterTint:palette.waterTint,
    shore:random()*TAU, bend:(random()-.5)*2.5,
    paths:[hill.slice(0,4),[hill[1],hill[4],hill[3]]],
    crystalColor:s.color.getHex()});
  const group=land.group;
  // The waterfall catches moonlight here. White daylight spray bleaches
  // the shoreline to a solid stripe when it is only a few pixels wide.
  land.fall.obj.traverse(o=>{
    const u=o.material?.uniforms;
    if (u?.deep && u?.c) {
      u.c.value.setHex(0x94d4ff);
      u.deep.value.setHex(0x306599);
    }
  });
  group.name='charted island';
  group.userData.pick=s.idx;
  // Reserve the plots before scouting completes. The island's skyline
  // stays put when a warden's reading arrives, a beast leaves or a rite lands.
  dressIsle(land,{trees:41,treeScale:(x,z)=>Math.max(.23,Math.min(.61,.37-.03*(x*Math.sin(chartAzimuth)+z*Math.cos(chartAzimuth)))),
    rocks:20,flowers:72,grass:275,bushes:18,glowcaps:10,
    pineShare:palette.pineShare,canopies:palette.canopies,petals:palette.petals,avoid:terraces,seed:seed+41});
  const clearTrees=canopySight(land);
  const shade=groundShadows(land.top);
  let shadeChanged=false;
  const water=land.water.material.uniforms;
  const models=new Map();
  const ticks=[];
  const pos=new T.Vector3(), other=new T.Vector3(), view=new T.Vector3();
  let key;
  function read(from) {
    if (s.key===key) return;
    key=s.key;
    const keep=new Set(s.plan.map(p=>p.u.id));
    for (const [id,m] of models) if (!keep.has(id)) {
      group.remove(m.holder); st.retire(m.holder); models.delete(id);
    }
    ticks.length=0;
    water.wakeCount.value=0;
    for (const site of s.plan) {
      const u=site.u;
      const signature=[u.type,site.kind,site.size,!!u.offline,!!u.building].join('/');
      let m=models.get(u.id);
      if (m?.signature!==signature) {
        if (m) { group.remove(m.holder); st.retire(m.holder); }
        // Reuse just the artwork on a direct switch. Matching includes
        // size, pose, construction and sleep. No inventory, location,
        // tick function or picking identity is shared between owners.
        m=from?.take(signature) || scouting?.take(site) || modelFor(site,build);
        m.holder.name='figure '+u.id;
        m.holder.userData.unit=u.id;
        m.holder.visible=true;
        if (u.offline) m.rig.update(site.phase);
        m.signature=signature;
        models.set(u.id,m);
        group.add(m.holder);
      }
      ticks.push(plant(land,site,m));
      m.wake=site.kind==='pool' ? new T.Vector3(site.x,site.z,site.size*(u.type===11 ? 1 : .74)) : null;
      m.pad=site.kind==='hill' || site.kind==='field' ? site : null;
    }
    shadeChanged=true;
  }
  read(previous);
  previous=null;
  return {
    group, read,
    take(signature) {
      for (const [id,m] of models) if (m.signature===signature) {
        models.delete(id);
        return m;
      }
    },
    figure:id=>models.get(id),
    pick(ndc,camera,w,h,touch) {
      // Test the projected center of each moving figure. A touch may land
      // just beyond a wing tip. The closest visible body wins ties.
      let nearest=null, best=Infinity;
      for (const [id,m] of models) {
        if (!m.holder.visible) continue;
        m.holder.localToWorld(pos.copy(m.center));
        const dist=pos.distanceTo(camera.position);
        pos.project(camera);
        if (pos.z>1 || pos.z< -1) continue;
        const d=Math.hypot((pos.x-ndc.x)*w,(pos.y-ndc.y)*h)*.5;
        const radius=Math.max(touch?20:10, .39*group.scale.x*m.extent*h/dist);
        if (d<radius && d<best) { best=d; nearest=id; }
      }
      return nearest;
    },
    // In a close-up keep both the foreground and the projected silhouette
    // behind the selected figure clear. Leave the rest of the scene intact.
    clearSight(id,eye) {
      const target=models.get(id);
      let distance;
      if (target) {
        target.holder.localToWorld(pos.copy(target.center));
        distance=Math.max(.001,view.copy(eye).sub(pos).length());
        view.normalize();
      }
      clearTrees(eye,target ? pos : null,target ? target.extent*group.scale.x*.39 : 0);
      water.wakeCount.value=0;
      for (const m of models.values()) {
        const wasVisible=m.holder.visible;
        if (!target || m===target) m.holder.visible=true;
        else {
          m.holder.localToWorld(other.copy(m.center));
          other.sub(pos);
          const depth=other.dot(view);
          const scale=Math.max(.1,1-depth/distance);
          const clearance=(target.extent*.38*scale+m.extent*.39)*group.scale.x;
          // Small hysteresis keeps a bobbing neighbour from flickering.
          m.holder.visible=other.addScaledVector(view,-depth).length()>clearance*(m.holder.visible?1:1.12);
        }
        if (m.pad && m.holder.visible!==wasVisible) shadeChanged=true;
        if (m.wake && m.holder.visible && water.wakeCount.value<water.wakeAt.value.length)
          water.wakeAt.value[water.wakeCount.value++].copy(m.wake);
      }
      if (shadeChanged) { shade(models); shadeChanged=false; }
    },
    visible:()=>Array.from(models.values()).filter(m=>m.holder.visible).map(m=>m.holder.userData.unit),
    update(t) { land.update(t); for(const tick of ticks) tick(t); }
  };
}

// Try a sequence of deterministic alternatives when two markers would share
// the same pocket of sky. Island positions never depend on which data arrived first.
export function chartPosition(hub,spread,random,placed) {
  let chosen, best=-1;
  for(let i=0;i<18;i++) {
    const a=random()*TAU, d=26+Math.sqrt(random())*spread;
    const p=new T.Vector3(Math.cos(a)*d,(random()-.5)*(18+spread*.35),Math.sin(a)*d).add(hub);
    let clearance=Infinity;
    for (const s of placed) {
      const dx=p.x-s.p.x, dy=p.y-s.p.y,dz=p.z-s.p.z;
      const projected=(dx*.955-dz*.296)**2 + (dy*.831 - (.296*dx+.955*dz)*.556)**2;
      clearance=Math.min(clearance,projected, .42*(dx*dx+dy*dy+dz*dz));
      if (clearance<best) break;
    }
    if (clearance>best) { best=clearance; chosen=p; }
    if (best>620) break;
  }
  return chosen;
}

// Frame a crossing from the clearer side. Test the entire strip swept
// between rider and camera once at takeoff, including the widest view
// after a rotation. A stray foreground island can otherwise fill the
// entire screen for a frame as the camera passes through it.
export function crossing(origin,destination,isles) {
  const a=origin.p.clone(), b=destination.p.clone();
  // Start above the highest row of miniatures. They read as game
  // pieces across the map, but look enormous at the rider's scale.
  a.y+=3.9*origin.chartSize+12;
  b.y+=4.3*destination.s+3;
  const d=b.clone().sub(a), mid=a.clone().lerp(b,.5);
  mid.y=Math.max(a.y,b.y)+Math.max(26,.2*Math.hypot(d.x,d.z));
  const route=new T.QuadraticBezierCurve3(a,mid,b);
  const steps=Math.ceil(Math.max(mid.distanceTo(a),mid.distanceTo(b)));
  const samples=route.getPoints(steps);
  const elevation=.24, distance=23;
  const v=new T.Vector3(), eye=new T.Vector3();
  let best;
  for (const angle of [1.2,-1.2,1.48,-1.48]) {
    const az=Math.atan2(d.x,d.z)+angle;
    eye.setFromSphericalCoords(1,Math.PI/2-elevation,az);
    const cover=[];
    for (const isle of isles) {
      if (isle===origin || isle===destination || isle.excluded) continue;
      // Bound the island and its flyers, half a wing span, the island's
      // bob and the gap between trajectory samples (at most two units).
      const reach=4.45*isle.chartSize+8;
      for (const p of samples) {
        v.copy(isle.p).sub(p);
        const depth=T.MathUtils.clamp(v.dot(eye),0,8*distance);
        if (v.addScaledVector(eye,-depth).lengthSq()<reach*reach) {
          cover.push(isle); break;
        }
      }
    }
    if (!best || cover.length<best.cover.length) best={a,b,mid,route,az,elevation,distance,cover};
    if (!cover.length) break;
  }
  return best;
}
