/* The Hold. Pick clearings with room between them, then give the moving creatures
 * separate water and air lanes. The same camera, meshes and roots still do the picking. */
import * as T from 'three';
import { span, halfHeight } from './formation.js';

const { clamp } = T.MathUtils;
const TAU = Math.PI*2;

// Place the first clearings on the most open stretches of the rim. Measure both
// the actual spacing and how much of that spacing survives foreshortening.
export function clearings(isle, plots, homes, lair, az) {
  const R=isle.radius, used = plots.concat(lair,homes,[{...isle.lake,r:isle.lake.r+1.1}]), spots=[], candidates=[];
  for (let i=0; i<96; i++) {
    const a=i*TAU/96;
    const d=clamp(isle.edgeK(a)*.84,.74,.91)*R;
    const x=d*Math.cos(a), z=d*Math.sin(a);
    if (isle.streamDist(x,z)<3.3 || Math.hypot(x-isle.lake.x,z-isle.lake.z)<isle.lake.r+2.7) continue;
    candidates.push({x,z,r:2.05});
  }
  const ca=Math.cos(az), sa=Math.sin(az);
  for (let k=0;k<9;k++) {
    let pick, best=-Infinity;
    for (const p of candidates) {
      let room=Infinity;
      for (const q of used) {
        const x=p.x-q.x, z=p.z-q.z;
        const physical=Math.hypot(x,z), apparent=Math.hypot(x*ca-z*sa,.6*(x*sa+z*ca));
        room=Math.min(room,.35*physical+.65*apparent-(q.r||1.7));
      }
      if (room>best) { pick=p; best=room; }
    }
    if (!pick) break;
    spots.push(pick); used.push(pick);
    candidates.splice(candidates.indexOf(pick),1);
  }
  return spots;
}

// The tallest towers on the inner bend can hide the swimmers or a whole
// building on the far side. Limit the height over the shore, and further
// lower a roof only when its counterpart is in use at the opening angles.
const sightLines = {
  0: { height:3.6, behind:[5] },
  4: { height:1.95, behind:[8] },
  5: { height:2.05, behind:[7], shore:3.55 },
  6: { height:2.13, behind:[7,8] },
  7: { height:2.55, behind:[3,5,6] },
  8: { height:2.4, behind:[1,2,6] }
};
function resize(u,size) {
  u.b.obj.scale.setScalar(u.scale*size);
  u.mid=u.initialMid*size;
  u.rad=u.initialRad*size;
}

// Adding and losing creatures changes each orbit's spacing, never its speed.
// Interleave members on the same circle rather than launching them head-on.
export function spaceOrbits(units, lake, radius) {
  const lanes = [[],[],[]], fresh=[];
  const all=Object.values(units), occupied=new Set(all.map(u=>u.slot));
  for (const u of all) {
    const line=sightLines[u.slot];
    if (line) {
      const [,h,,mid]=span(u.type);
      const limit=line.behind.some(slot=>occupied.has(slot)) ? line.height : line.shore ?? Infinity;
      resize(u,Math.min(1,limit/((mid+h*.5)*u.scale)));
    }
    if (u.swim) lanes[0].push(u);
    else if (u.orbit) lanes[u.realm==='skies' ? 1 : 2].push(u);
  }
  lanes.forEach((lane, i) => {
    for (let j=0; j<lane.length; j++) {
      const u=lane[j], track=u.orbit||u.swim;
      track.goal=(i===2 ? 1.83 : .24)+TAU*j/lane.length;
      if (track.ph==null) {
        track.ph=track.goal;
        fresh.push(u);
      }
      if (i===0) {
        track.radius=lake.r*(lane.length<=2 ? .42 : .629);
        track.r ??= track.radius;
        const [w,h] = span(u.type);
        const limit = Math.min(1.28*lake.r, 2*track.radius*Math.sin(Math.PI/Math.max(2,lane.length))*(lane.length>3 ? .632 : .89));
        resize(u,Math.min(1,limit/(Math.max(w,h)*u.scale)));
      } else {
        const full=lane.length>5;
        track.r=radius*(i===1 ? .76 : .97);
        track.y=(i===1 ? (full?14.65:12.85) : 21.25)+1.15*Math.sin(track.goal*2.2);
        resize(u,full ? Math.min(1,9/(span(u.type)[0]*u.scale)) : 1);
      }
    }
  });
  return fresh;
}

export function laneAngle(track, t, dt, still) {
  const d=track.goal-track.ph;
  const blend=still ? 1 : 1-Math.exp(-dt*1.9);
  track.ph+=Math.atan2(Math.sin(d),Math.cos(d))*blend;
  if (track.radius!=null) track.r+=(track.radius-track.r)*blend;
  return t*track.s+track.ph;
}

export function inRealm(u, filter) {
  return !filter || (filter==='hallows' ? u.type>=14 : u.type<14 && u.realm===filter);
}

// Fly around the projections of neighbours and the edges of the visible sky.
// Keep the normal uncorrected orbit as the destination, so a passing bank
// leaves the creature on course and changing the camera never teleports it.
export function flightClearance(stage) {
  const v=new T.Vector3(), aerial=[], roofs=[];
  function project(u, camera) {
    const s=u.screen ||= {};
    const size=u.b.obj.scale.y*u.holder.scale.y;
    const [w,,,mid]=span(u.type);
    v.copy(u.holder.position);
    v.y+=mid*size;
    v.applyMatrix4(camera.matrixWorldInverse);
    s.depth=-v.z;
    if (s.depth<.1) return false;
    s.x=v.x/s.depth;
    s.y=v.y/s.depth;
    s.w=Math.max(w*(u.type===2 ? .665 : .55)*size, u.rune ? 2.85 : 0)/s.depth;
    s.h=halfHeight(u.type)*size/s.depth;
    return true;
  }
  const right=new T.Vector3(), up=new T.Vector3();
  function separate(a, b) {
    const width=a.w+b.w+.009;
    const height=a.h+b.h+.008;
    const x=(a.x-b.x)/width;
    if (Math.abs(x)>=1) return;
    const y=(a.y-b.y)/height;
    if (Math.abs(y)>=1) return;
    // A rounded box protects wingtips and tall crests.
    const distance=x**4+y**4;
    if (distance>=1) return;
    const push=.5*(1/Math.sqrt(Math.sqrt(Math.max(.000001,distance)))-1);
    const dx=x*width*push, dy=y*height*push;
    a.x+=dx;
    a.y+=dy;
    b.x-=dx;
    b.y-=dy;
  }

  let returnToSky=1, seenSky=false;
  return function steer(units, chosen, close, dt, gap, filter) {
    // On reset the lens is still right against the selected beast. Trying
    // to fit the whole flock into that view can send it across the isle in
    // a single frame. Give the camera a head start, then ease the flock in.
    if (close || !gap) {
      if (seenSky) returnToSky=0;
    } else {
      seenSky=true;
      returnToSky=stage.motion.matches ? 1 : Math.min(1,returnToSky+dt/1.1);
      if (returnToSky<.23) close=true;
    }
    const returning=gap && returnToSky<1;
    const cam=stage.camera;
    cam.updateMatrixWorld();
    right.setFromMatrixColumn(cam.matrixWorld,0);
    up.setFromMatrixColumn(cam.matrixWorld,1);
    aerial.length=roofs.length=0;
    // Keep a continuous flight path above the roofs. A tall crest
    // must leave some headroom at the sides too, especially when
    // the Wyrm lands and there are two ranks of flyers on a phone.
    let horizon=0;
    const release=close || !gap ? 2.2 : .5+1.7*returnToSky**2;
    const ease=stage.motion.matches ? 0 : Math.exp(-dt*release);
    for (const key in units) {
      const u=units[key];
      u.holder.visible=inRealm(u,filter);
      if (!u.holder.visible) {
        // The track still advances out of view. Re-enter on that track,
        // rather than crossing the island from the previous camera.
        u.bank?.setScalar(0);
        u.appear=0;
        u.turn=u.glide=null;
        continue;
      }
      if (u.orbit) {
        u.bank ||= new T.Vector3();
        u.bank.multiplyScalar(ease);
        u.holder.position.add(u.bank);
      }
      if (!project(u,cam)) continue;
      const s=u.screen;
      if (u.orbit && gap && !close) {
        s.fromX=s.x; s.fromY=s.y;
        aerial.push(u);
      } else {
        s.top=s.y+s.h;
        horizon=Math.max(horizon,s.top);
        roofs.push(s);
      }
    }
    if (gap && aerial.length) {
      const focal=gap.ch*cam.projectionMatrix.elements[5]/2;
      const across=(gap.w/2-7)/focal, high=(gap.h/2-8)/focal;
      if (filter==='skies' || filter==='starfall') horizon=-high;
      const ridge=Math.max(-high,horizon-.027);
      let count=0;
      for (const roof of roofs) if (roof.top>ridge) roofs[count++]=roof;
      roofs.length=count;
      for (let j=0;j<10;j++) {
        for(let i=0;i<aerial.length;i++) {
          const a=aerial[i].screen;
          for (let k=0;k<i;k++) separate(a,aerial[k].screen);
        }
        // Last, keep every hull clear of both panel edges. The forward
        // pass above may have nudged an earlier mover to make way.
        for (const u of aerial) {
          const a=u.screen;
          a.x=clamp(a.x,-across+a.w,across-a.w);
          // Blend down to the lower roofline as a wing clears the
          // tall one. A hard step here would make the flock lurch.
          let floor=ridge;
          for (const roof of roofs) {
            const edge=Math.max(0,Math.abs(roof.x-a.x)-a.w-roof.w-.005);
            floor=Math.max(floor,roof.top-edge*.75);
          }
          a.y=clamp(a.y,Math.min(a.h+floor+.003,high-a.h),high-a.h);
        }
      }
      for (const u of aerial) {
        const s=u.screen;
        v.copy(right).multiplyScalar((s.x-s.fromX)*s.depth);
        v.addScaledVector(up,(s.y-s.fromY)*s.depth);
        if (returning) v.clampLength(0,dt*10/(1.1-returnToSky));
        u.bank.add(v);
        u.holder.position.add(v);
      }
    }
    // A free lane can open on the other side of a neighbour within one
    // frame. Smooth both position and velocity without feeding any lag
    // back into the clearance solver. Spawn in place, even on the first
    // frame of reduced motion.
    const blend=stage.motion.matches ? 1 : 1-Math.exp(-dt*6);
    for (const key in units) {
      const u=units[key];
      if (!u.orbit || !u.holder.visible) continue;
      u.turn ||= u.holder.position.clone();
      u.glide ||= u.holder.position.clone();
      u.turn.lerp(u.holder.position,blend);
      u.glide.lerp(u.turn,blend);
      u.holder.position.copy(u.glide);
      if ((close || returning) && chosen) project(u,cam);
    }
    // When inspecting a unit, let the eye pass through another one that
    // strays into the lens. Returning to the whole isle restores every one.
    if ((!close && !returning) || !chosen?.holder.visible || !chosen.screen || chosen.screen.depth<.1) return false;
    const a=chosen.screen;
    roofs.length=0;
    const scale=gap ? gap.ch*cam.projectionMatrix.elements[5] : 0;
    for (const key in units) {
      const u=units[key], b=u.screen;
      if (u===chosen || !u.holder.visible) continue;
      // A following camera turns through the entire flock or shoal.
      // Avoid a blinking neighbour or an orphan wake in the portrait.
      // The tracks keep advancing, ready to return in the wide shot.
      if (close && ((chosen.orbit && u.orbit) || (chosen.swim && u.swim))) { u.holder.visible=false; continue; }
      if (b.depth<.1) { u.holder.visible=false; continue; }
      // Include high effects such as the spring's column of light. A rounded
      // rectangle better protects a broad foundation than an ellipse here.
      const x=(a.x-b.x)/(a.w+b.w), y=(a.y-b.y)/(a.h+b.h);
      const pad = chosen.type===20 || u.type===20 ? 1.52 : 1.13;
      // A stray wing outside the portrait need not eclipse its subject
      // to become distracting. Keep the distant flock, clear a flyby
      // that would fill the foreground or break through a panel edge.
      const margin=u.cleared ? 1.13 : 1;
      const foreground=u.orbit && scale && b.depth<a.depth*1.22*margin &&
        (b.w*margin>a.w*.82 || (Math.abs(b.x)+b.w)*scale*margin>gap.w ||
         (Math.abs(b.y)+b.h)*scale*margin>gap.h);
      u.cleared = !!foreground || x**4 + (y/pad)**4 < (u.cleared ? 2.15 : 1.45);
      if (close && !u.cleared && scale) {
        // A portrait is framed by the gap. Omit neighbours cut in two by
        // the card or roster, and keep a clear line between any remaining
        // silhouettes. Stable roster order avoids alternating on a tie.
        u.cleared=(Math.abs(b.x)+.75*b.w)*scale>gap.w ||
                  (Math.abs(b.y)+.75*b.h)*scale>gap.h;
        if (!u.cleared) {
          for (const p of roofs) {
            if (Math.abs(b.x-p.x)<(b.w+p.w)*margin &&
                Math.abs(b.y-p.y)<(b.h+p.h)*margin) {
              u.cleared=true;
              break;
            }
          }
          if (!u.cleared) roofs.push(b);
        }
      }
      u.holder.visible = !u.cleared;
    }
    return true;
  };
}
