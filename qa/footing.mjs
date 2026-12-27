/** Compare the actual ankle and terrain vertices in world coordinates.
 * No browser, GPU, ledger, snapshots or real canvas resources needed. */
import assert from 'node:assert/strict';
import * as T from 'three';
import { footprint, hamlet, isle } from '../src/world/land.js';
import { canopySight } from '../src/world/sight.js';
import { troll, treant, ghoulArcher } from '../src/world/wilds.js';

globalThis.window={innerWidth:1400};
globalThis.document={createElement:()=>({getContext:()=>({
  createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}), putImageData() {}
})})};

let samples=0, error=0;
const down=new T.Vector3(0,-1,0), ray=new T.Raycaster();
for(const [rings,segs,radius] of [[34,96,19],[30,80,15],[24,72,12]]) {
  const land=isle({rings,segs,radius,seed:rings*101,lake:true,spires:false,
    terraces:[{x:-2.5,z:-4,r:2.3,y:.63}]});
  // Sample each side of the diagonal, near spokes and the centre vertex.
  for(let n=0;n<180;n++){
    const a=n%4===0 ? n*2*Math.PI/segs : n*2.39996323;
    const r=land.edgeK(a)*radius*.98*((n*13)%180)/180;
    const x=r*Math.cos(a), z=r*Math.sin(a);
    ray.set(new T.Vector3(x,40,z),down);
    const hit=ray.intersectObject(land.top,false)[0];
    assert.ok(hit,'the meadow has a triangle at '+[x,z]);
    const delta=Math.abs(hit.point.y-land.groundAt(x,z));
    error=Math.max(error,delta);
    assert.ok(delta<.000025,'point above or below the mesh by '+delta);
    samples++;
  }
}
console.log(samples,'terrain raycasts, maximum deviation',error);

let poses=0, oldGap=0;
for(const distant of [true,false]) for(const build of [troll,treant,ghoulArcher]) {
  const model=build({distant,phase:0});
  const holder=new T.Group();
  holder.add(model.obj);
  holder.position.set(-8.22,0,11.3);
  holder.scale.setScalar(distant ? .77 : .61);
  let first;
  for (let n=0;n<96;n++) {
    model.update(n*.097);
    holder.rotation.y=n*.133;
    const {floor,sole}=footprint(holder);
    const box=new T.Box3().setFromObject(holder);
    const precise=new T.Box3().setFromObject(holder,true);
    oldGap=Math.max(oldGap,floor-box.min.y);
    assert.ok(sole.length>2,'at least three points on the sole');
    assert.ok(Math.abs(floor-precise.min.y)<.00001,build.name+' contact');
    assert.ok(Math.abs(floor-(first??=floor))<.0001,'the floor stays level during a breath');
    poses++;
  }
}
console.log(poses,'poses at two scales. Maximum lift with the old bounds:',oldGap.toFixed(4));

const meadow=isle({radius:19,seed:17,hills:1.09,lake:true,spires:false});
const homes=[{x:-8,z:7,ry:-.23},{x:0,z:5,ry:.32},{x:8,z:7,ry:1.4}];
const village=hamlet(meadow,homes,{clearView:true,seed:9});
meadow.group.add(village);
const clear=canopySight(meadow);
assert.equal(village.children.length,4,'shared walls, shingles, windows and smoke');
const batches=village.children.map(m=>m.geometry);
const initial=batches.map(g=>g.index.array.slice());
for(let n=0;n<18;n++){
  const i=n%3, house=meadow.cottages[i], centre=house.center;
  clear(centre.clone().add(new T.Vector3(0,0,6)),centre.clone().sub(new T.Vector3(0,0,6)),.4);
  assert.deepEqual(meadow.cottages.map(c=>c.hidden),homes.map((_,k)=>i===k));
  batches.forEach((g,part)=>{
    const lengths=meadow.cottages.map(c=>part===3 ? 14 : c.counts[part]);
    const start=lengths.slice(0,i).reduce((a,b)=>a+b,0);
    assert.equal(g.drawRange.count,initial[part].length-lengths[i]);
    for(let j=0;j<g.drawRange.count;j++) assert.equal(g.index.array[j],j<start ? j : j+lengths[i]);
  });
  clear(centre,null,0);
  batches.forEach((g,j)=>{
    assert.equal(g.drawRange.count,initial[j].length);
    assert.deepEqual(g.index.array,initial[j]);
  });
}
console.log('18 passes behind cottages. All 4 batches restored on release.');
