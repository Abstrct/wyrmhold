// @ts-nocheck
import * as T from 'three';
import { glowSprite, lerp, smooth } from './look.js';

// The Cauldron, the light under the cottages and the crest running out
// across the lake share an origin and clock. No extra shadow-casting light.
export function dawnRite(stage, island, burst) {
  const amber=new T.Color(0xffb850);
  const glow=glowSprite(0xffb850,1,0,1.46);
  glow.visible=false;
  stage.scene.add(glow);
  const dawn=island.dawn.value;
  let age=Infinity, response=0;
  function start(origin) {
    if (stage.motion.matches) return;
    dawn.set(origin.x,origin.z,0,0);
    age=0;
    const p=glow.position.copy(origin);
    p.y+=2.5;
    burst(p,{color:0x83ffce,count:65,speed:3,up:true,grav:3,swirl:3,ring:1.2,life:1.25,size:.46});
    burst(p,{color:0xffcc61,count:108,speed:4,up:true,grav:-1.2,swirl:-1.2,ring:.4,life:2.4,size:.38});
    stage.wake();
  }
  function frame(dt, fill) {
    if (age===Infinity) return;
    age=stage.motion.matches ? 4 : age+dt;
    const strength=smooth(0,.28,age)*(1-smooth(.36,1.8,age));
    glow.visible=strength>.001;
    glow.scale.setScalar(2+strength*6);
    glow.material.opacity=strength*.53;
    fill.color.lerp(amber,strength*.36);
    fill.intensity+=strength*.55;
    dawn.z=Math.max(0,age-.26)*12;
    dawn.w=smooth(.22,.48,age)*(1-smooth(1.3,3.5,age));
    response=smooth(.3,.84,age)*(1-smooth(1.45,2.9,age));
    if (age>=3.5) age=Infinity;
  }
  // A perched Elder notices nearby beasts, then raises its head to the brew.
  function watch(wyrm,units,t,dt) {
    const p=wyrm.holder.position;
    let x=0, z=0, nearest=121;
    for (const id in units) {
      const u=units[id];
      if (u===wyrm || u.type>13 || !u.holder.visible) continue;
      const q=u.holder.position, d=p.distanceToSquared(q);
      if (d<nearest) { nearest=d; x=q.x-p.x; z=q.z-p.z; }
    }
    const look=response || (1-smooth(16,121,nearest))*smooth(.26,.86,Math.sin(t*.78));
    if (response) { x=dawn.x-p.x; z=dawn.y-p.z; }
    const relative=Math.atan2(x,z)-wyrm.holder.rotation.y;
    const want=stage.motion.matches ? 0 : look;
    const ease=stage.motion.matches ? 1 : 1-Math.exp(-dt*3.6);
    wyrm.glance=lerp(wyrm.glance||0,Math.sin(relative)*.29*want,ease);
    wyrm.lift=lerp(wyrm.lift||0,(.07+.11*response)*want,ease);
    wyrm.b.attend(wyrm.glance,wyrm.lift);
  }
  return {start,frame,watch};
}
