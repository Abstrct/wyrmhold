// @ts-nocheck
import * as T from 'three';
import { U, TAU, rng, smooth } from './look.js';

// A passing sun shower over the Hold. Keep the rain in the island's volume
// and fade drops near the eye so looking up never fills the screen with lines.
function shower(stage, island, roll) {
  const count = stage.light ? 260 : 820;
  const positions = new Float32Array(count * 6);
  const ends = new Float32Array(count * 2);
  for (let i=0; i<count; i++) {
    const a = roll()*TAU, r = Math.sqrt(roll())*island.radius*1.06;
    const x = Math.cos(a)*r, z = Math.sin(a)*r, start = roll();
    positions.set([x,start,z,x,start,z],i*6);
    ends[i*2+1] = .21 + roll()*.38;
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(positions,3));
  geo.setAttribute('tail', new T.BufferAttribute(ends,1));
  geo.boundingSphere = new T.Sphere(new T.Vector3(0,9,0),island.radius*1.5);
  const material = new T.ShaderMaterial({
    transparent:true, depthWrite:false,
    uniforms:{time:U.uTime, breeze:U.uWind, amount:{value:0}},
    vertexShader:`
      attribute float tail;
      uniform float time, breeze, amount;
      varying float opacity;
      void main(){
        float y = 19.0 * fract(position.y - time*.705) - 1.0;
        vec3 p = vec3(position.x+(9.0-y-tail)*.16*breeze, y+tail, position.z);
        vec4 eye = modelViewMatrix*vec4(p,1.);
        opacity=amount*smoothstep(.0,1.25,y)*(1.-smoothstep(10.,18.,y))
            *smoothstep(2.5,10.,-eye.z)*(.34-.5*tail);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying float opacity;
      void main(){gl_FragColor=vec4(.61,.78,1.,opacity);}
    `
  });
  const rain = new T.LineSegments(geo, material);
  rain.visible=false;
  island.group.add(rain);
  return (amount, quality) => {
    rain.visible=amount>.01 && quality>0;
    if (!rain.visible) return;
    geo.setDrawRange(0, quality===2 ? count*2 : 384);
    material.uniforms.amount.value=amount;
  };
}

// Fireflies hover above the real terrain in a single batch. Unlike the
// airborne stardust their height and size stay tied to the meadow.
function fireflies(stage, island, roll) {
  const count = stage.light ? 52 : 114;
  const positions = [], phases = [];
  for (let i=0; i<count; i++) {
    const a = roll()*TAU, r = Math.sqrt(.1+.69*roll())*island.radius;
    const x = Math.cos(a)*r, z = Math.sin(a)*r;
    positions.push(x,Math.max(.3,island.groundAt(x,z))+.47+roll()*1.18,z);
    phases.push(roll()*TAU);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('phase',new T.Float32BufferAttribute(phases,1));
  geo.computeBoundingSphere();
  geo.boundingSphere.radius+=2;
  const material=new T.ShaderMaterial({
    transparent:true, depthWrite:false, blending:T.AdditiveBlending,
    uniforms:{time:U.uTime, breeze:U.uWind, density:{value:1}, pr:stage.pixelRatio},
    vertexShader:`
      uniform float time, breeze, density, pr;
      attribute float phase;
      varying float pulse;
      void main(){
        float t = phase + time*(.42+phase*.057);
        vec3 p = position + vec3(.81*sin(t)+breeze*.25,.27*cos(t*1.47),.59*cos(t*.68));
        vec4 eye=modelViewMatrix*vec4(p,1.);
        pulse = smoothstep(.33,1.,sin(t*2.7)) * density * smoothstep(2.,7.,-eye.z);
        gl_PointSize = clamp(280.0/max(1.,-eye.z),4.,17.)*pr;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying float pulse;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float d=dot(p,p);
        float core=1.-smoothstep(.003,.021,d);
        gl_FragColor=vec4(mix(vec3(1.45,.73,.07),vec3(3.2,2.7,.85),core),
                          (core+.55*exp(-18.*d))*pulse);
      }`
  });
  const swarm=new T.Points(geo,material);
  island.group.add(swarm);
  return (amount,quality)=>{
    swarm.visible=quality>0 && amount>.01;
    material.uniforms.density.value=amount;
    geo.setDrawRange(0,quality===2 ? count : Math.min(40,count));
  };
}

export function holdWeather(stage, island, seed, light, isClose) {
  const roll=rng(seed+211);
  const rain=shower(stage,island,roll), flies=fireflies(stage,island,roll);
  const offset=roll()*21;
  const sun=light.key.intensity, haze=stage.scene.fog.density;
  let veil=1;
  stage.add((t,dt)=>{
    const still=stage.motion.matches;
    const cycle=(t+offset)%141;
    const shower=still ? 0 : smooth(52,64,cycle)*(1-smooth(76,88,cycle));
    const soaked=still ? 0 : smooth(53,71,cycle)*(1-smooth(83,116,cycle));
    const dusk=.5+.5*Math.sin(t*.053+offset);
    veil+=((isClose() ? .27 : 1)-veil)*(still?1:1-Math.exp(-dt*5));
    // Drops stop with the rain. Runoff and wet stone take longer to dry.
    island.water.material.uniforms.uShower.value=stage.detail()>0 ? shower : 0;
    U.uWet.value=soaked;
    U.uWind.value=still ? .66 : .84+.27*Math.sin(t*.44)+.16*Math.cos(t*.81)+shower*.53;
    light.key.intensity=sun*(1-.24*shower-.095*dusk);
    stage.scene.fog.density=haze*(1+shower*.49);
    rain(shower*veil,stage.detail());
    flies((.43+.57*dusk)*(1-shower)*veil,stage.detail());
  });
}
