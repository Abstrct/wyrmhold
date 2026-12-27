/** Follow a rider through dense regions and across distant covens.
 * Run node qa/crossings.mjs. No server or browser required. */
import assert from 'node:assert/strict';
import * as T from 'three';
import { chartPosition, compareIslands, crossing } from '../src/world/atlas-models.js';
import { rng } from '../src/world/look.js';

const rand=rng(2067), count=400, n=96;
const direction=new T.Vector3(), rider=new T.Vector3(), nearest=new T.Vector3();
let covered=0, min=Infinity, turns=0, worst=0;
for (const layout of ['packed','neighbours','comparison']) {
  const isles=[];
  for (let i=0;i<count;i++) {
    const region=layout==='packed' ? 0 : i%5;
    const angle=region*2*Math.PI/5+.3, d=region===0 ? 0 : 300;
    const hub=new T.Vector3(Math.cos(angle)*d,(region%2)*24-12,Math.sin(angle)*d);
    const p=chartPosition(hub,layout==='packed'?170:92,rand,isles);
    const s=i ? .992+rand()*.62 : 1.92;
    isles.push({p,s,chartSize:s*1.09,ph:rand()*10});
  }
  if (layout==='comparison') compareIslands(isles,new T.Vector3(0,28,0));
  for (let j=1;j<=n;j++) {
    const start=isles[0],end=isles[(j*107)%count];
    const trip=crossing(start,end,isles);
    assert.ok(trip.a.y>start.p.y+3.31*start.chartSize+5);
    assert.ok(trip.b.y>end.p.y+3.31*end.s+3);
    const hidden=new Set(trip.cover);
    assert.ok(!hidden.has(start) && !hidden.has(end));
    covered+=hidden.size;
    worst=Math.max(worst,hidden.size);
    if (Math.abs(trip.az-Math.atan2(end.p.x-start.p.x,end.p.z-start.p.z)-1.2)>.01) turns++;
    direction.setFromSphericalCoords(1,Math.PI/2-trip.elevation,trip.az);
    // Different sample points and a different distance calculation from
    // the planner. Check the sightline including the farthest camera.
    const eye=new T.Vector3();
    const line=new T.Line3(rider,eye);
    for (let t=0;t<=130;t++){
      trip.route.getPoint(t/130,rider);
      eye.copy(rider).addScaledVector(direction,trip.distance*8);
      for (const s of isles) {
        if (s===start || s===end || hidden.has(s)) continue;
        line.closestPointToPoint(s.p,true,nearest);
        const gap=s.p.distanceTo(nearest)-s.chartSize*4.45-.8;
        min=Math.min(min,gap);
      }
    }
  }
}
assert.ok(min>5.8 && turns>0 && covered>0 && worst<count*.15);
console.log(3*n,'crossings,',turns,'camera changes,',covered,'sightline obstructions culled, max',worst,'of',count,'at once. Minimum room for a wing:',min.toFixed(3));
