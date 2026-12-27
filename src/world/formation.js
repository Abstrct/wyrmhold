/* The battle is a moving miniature. The two front ranks meet on rune circles above the
 * pass. Behind each, the high realms fan out above a crescent of shore and lake slots.
 * All coordinates remain world positions for picking, bolts and an orbiting camera. */
import * as T from 'three';

// Width, height and centre offsets of the full stroke at the three-quarter battle angle.
// Include the tips of a raised wing, a trailing rudder, the lifted arm of a treant etc.
// A box measured on frame zero alone makes the different starting poses change the ranks.
const outlines = [
  [4, 4, 0, 1],
  [13,11.8,-.92,.8], [10.6,7.8,-1.2,.24], [6.1,4.4,-.4,0], [11.7,6.3,-.2,1.6],
  [5.4,5.8,.1,.1], [5.6,5.8,.18,0], [7.2,7.7,.18,.08], [6,7.6,-.2,2.8],
  [6.4,5,.8,1.65], [2.9,3.25,.25,1.42], [8,5.4,-.25,1.7], [10.4,4.6,-.2,.56],
  [3.2,5,.1,1.3], [7.6,5.86,.2,1.4], [3.4,4.5,0,1.3], [2.3,4.5,0,.1],
  [4.5,4.5,0,0], [6.9,4.5,.1,.83], [3.5,7.3,.1,3], [3.85,4.57,0,1.53],
  [5.6,6.7,0,2.8], [15,17.2,.2,6.3]
];

export const span = type => outlines[type] || outlines[0];
// At a steep angle the great tail and the Moth's raised sails reach
// farther vertically than they do in the shallower three-quarter view.
export const halfHeight = type => span(type)[1]*(type===2 ? .68 : type===4 ? .60 : .51);
export const battlefield = { spacing: 18, level: 8.2, angle: .41 };
const { spacing, angle, level } = battlefield;
const cos = Math.cos(angle), sin = Math.sin(angle);
const leadX = 8.45, leadY = 14.9, guardX = 4.7, guardY = 6.55;

// When looking along the line of battle the seals would project onto each
// other. Open them into a vertical pair as the camera comes around the side.
// Move the actual figures, so bolts, picking, captions and runes stay together.
export function sealOffsets(camera) {
  const right = new T.Vector3(), up = new T.Vector3(), forward = new T.Vector3();
  const ease = T.MathUtils.smoothstep;
  let centre, rise, dip, slope, across, under, parallax;
  let shore, eye, bank, inset, clearance=.215;
  function frame(gap) {
    // On a wide, shallow stage the bars are closer to a lifted wing.
    clearance = .055 + .16*ease(gap.w/gap.h,1.1,1.55);
  }
  function update() {
    right.set(1,0,0).applyQuaternion(camera.quaternion);
    up.set(0,1,0).applyQuaternion(camera.quaternion);
    forward.set(0,0,1).applyQuaternion(camera.quaternion);
    const side = -right.z, turn = ease(Math.abs(side),.35,.98);
    slope = Math.hypot(up.x,up.z);
    shore = (16+20*Math.abs(side))*up.y + 19*slope;
    eye = forward.dot(camera.position);
    bank = ease(1-right.x,.05,.44);
    inset = clearance*Math.max(ease(slope,.46,.84),ease(1-right.x,.018,.17));
    // Both single-side views orbit an off-centre target.
    centre = up.dot(camera.position) - level*up.y;
    const extra = Math.max(0,.795-slope) * turn * (1+1.5*Math.max(0,.5-slope)*(1-turn));
    rise = leadX*side*extra;
    dip = 2.25*(1-ease(slope,.18,.7))*turn;
    // The lower seal clears the nearer wing and swings out past the
    // shoreline at a low grazing angle. Keep its front edge above rock.
    const reach = 13 + 3*(1-ease(slope,.1,.4));
    across = (right.dot(camera.position)-Math.sign(side)*reach)*turn;
    const gap = 8.3 + 1.55*ease(slope,.56,.93);
    under = gap + dip + leadX*Math.abs(side)*(slope+extra) - (leadY-guardY)/cos*up.y;
    parallax = guardX*side*slope;
  }
  function apply(u) {
    const p = u.holder.position;
    if (u.place===u.lead) {
      p.addScaledVector(up,centre+u.face*rise-dip);
    } else if (u.place===u.guard) {
      p.addScaledVector(up,centre-Math.max(0,under+u.face*parallax));
      p.addScaledVector(right,across);
      if (p.y<3.3) {
        // From overhead we can lift along the sight line without losing
        // screen clearance. At the horizon lift vertically instead.
        const lift = 3.3-p.y, along = ease(slope,.1,.4);
        p.y += lift*(1-along);
        p.addScaledVector(forward,lift*along/Math.max(.4,slope));
      }
    } else return 1;
    // An orbit stacks all three seals vertically. Keep a margin between
    // the raised wing and the war bar even at the top of a wingbeat.
    if (inset) p.addScaledVector(up,(up.dot(camera.position)-up.dot(p))*inset);
    // From the far shore a reserve can mask a champion. Pull the seal
    // along the same sight line and scale with distance to keep its exact
    // outline, projection and hit area. The front view stays untouched.
    if (!bank) return 1-inset;
    const depth = p.dot(forward);
    const shift = bank*T.MathUtils.clamp((shore-depth)/Math.max(.01,eye-depth),0,.6);
    p.lerp(camera.position,shift);
    return (1-shift)*(1-inset);
  }
  return { update, apply, frame };
}

// For a given depth, lift the figure into its row in the opening view.
function rank(u, x, y, z, width, height) {
  const [w, h, dx, dy] = span(u.type);
  const size = Math.min(width / w, height / h);
  const p = new T.Vector3(x - dx*size*u.face, level + (y-level+sin*z-dy*size)/cos, z);
  return { p, size, float: true };
}

function split(list, rows, place) {
  let start = 0;
  for (let row = 0; row < rows; row++) {
    const n = Math.ceil((list.length - start) / (rows-row));
    for (let i = 0; i < n; i++) place(list[start++], row, (i+.5)/n-.5, n);
  }
}

export function muster(list, island, face) {
  const homeX = -spacing * face;
  const flight = [], land = [], water = [], riding = [];
  for (const u of list) {
    u.face = face;
    if (u.roams) { u.file={ p:new T.Vector3() }; riding.push(u); }
    if (u.realm === 'deeps') water.push(u);
    else if (u.realm === 'wilds') land.push(u);
    else flight.push(u);
    // Leave the lower position free for a defender stepping in to parry.
    const wyrm = u.type === 1;
    const bird = u.type===5 || u.type===6;
    const slight = [3,10,13,16].includes(u.type);
    u.lead ||= rank(u, -face*leadX, leadY, 4, wyrm ? 14.2 : 11.6, wyrm ? 11.6 : bird ? 11.45 : slight ? 7.4 : 8.85);
    u.guard ||= rank(u, -face*guardX, guardY, 4, 4, 3.9);
  }

  // The arc follows the curve of the lake. Back rows are a little taller, front rows
  // spread across the near rim. Deep-water tails stay inside the shore at either end.
  land.sort((a, b) => Number(a.roams) - Number(b.roams) || span(b.type)[1] - span(a.type)[1]);
  const rows = Math.max(1, Math.ceil(land.length/4));
  split(land, rows, (u, row, f, n) => {
    const [w, h, dx] = span(u.type);
    const middle = rows === 1 || (rows > 2 && row > 0 && row < rows-1);
    const across = middle ? 9.7 : row === rows-1 ? 9.45 : 11.2;
    const high = rows<3 ? 3.72 : Math.min(2.38, 12.8*sin/(rows-1)*(rows>4 ? .9 : 1));
    const size = Math.min(across/n*.82/w, high/h);
    const z = (rows === 1 ? 2 : (row/(rows-1)-.5)*12.8);
    const x = face * ((middle ? 4.63 : row === rows-1 ? 4.96 : 3.95) + f*across - dx*size);
    const p = island.surface(x, z);
    p.x += homeX;
    u.home = {p, size, float:false};
  });
  const lake = island.lake;
  const banks = Math.max(1,Math.ceil(water.length / 3));
  split(water, banks, (u, row, f, n) => {
    const [w,h] = span(u.type);
    const size = Math.min(lake.r*1.5/n/w, (banks > 1 ? 1.63 : 3.1)/h);
    const p = new T.Vector3(homeX + lake.x + f*lake.r*1.7, -.44,
      lake.z + (banks === 1 ? 0 : (row/(banks-1)-.5)*lake.r*1.02));
    u.home = {p, size, float:false};
  });

  flight.sort((a,b) => Number(a.realm === 'skies')-Number(b.realm === 'skies'));
  const tiers = Math.max(1, Math.ceil(flight.length/4));
  split(flight, tiers, (u, row, f, n) => {
    const across = Math.min(14.8, n * 5.7);
    const x = -face * (24.86 + f*across - (row%2)*.6);
    const y = (tiers === 1 ? 12.1 : 18.4 - row*9.45/(tiers-1)) - (f*f*6 - .32);
    const z = -3.5 - f*f*3 + row*1.25;
    u.home = rank(u, x,y,z, across/n*.91, Math.min(4.7, 12.5/tiers)*.86);
  });

  // Riders form a shallow chevron across the pass, instead of filing away from the eye.
  // Preserve the near-to-far order in a charge so the wings do not cross on the way out.
  // Swimmers leave the same bank level with one another, regardless of
  // how high each head rises. If a bank spans two rows, its leading
  // member gets the forward opening so it never cuts across the next.
  const altitude = u => u.home.p.y*cos - u.home.p.z*sin +
    (u.realm==='deeps' ? .4 : span(u.type)[3]*u.home.size);
  riding.sort((a,b) => altitude(b)-altitude(a) || face*(b.home.p.x-a.home.p.x));
  const ranks = Math.max(1,Math.ceil(riding.length/5));
  const files = [];
  split(riding, ranks, (u,row,f,n) => {
    (files[row] ||= []).push({u,f,n});
  });
  files.forEach((file,row) => {
    const members=file.map(p=>p.u).sort((a,b)=>face*(a.home.p.x-b.home.p.x));
    file.forEach(({f,n},i)=>{
      const u=members[i];
      const x = (f*10.15 + .12) * face;
      const y = 3.62 - row * (ranks === 1 ? 0 : 6.05/(ranks-1));
      u.away = rank(u,x,y,1+row*2+Math.abs(f)*2,Math.min(3.7,9.53/n),Math.min(3.3,7.4/ranks));
      u.away.rowHeight = y;
      u.away.splay = f*face*(u.home.float ? 6 : 2.4);
    });
  });
}

// Smooth max(0, distance) at the join. A hard ceiling makes the wing
// stop instantly at the arch, most visibly on the way back up.
function excess(distance, margin) {
  if (distance <= -margin) return 0;
  if (distance >= margin) return distance;
  return (distance+margin)**2/(4*margin);
}

// A rider keeps its moving place even while challenging another champion.
// If the player changes marks mid-charge, return to that place in the file.
export function march(u, progress) {
  if (!u.roams) return u.home;
  const {file,home,away} = u;
  const {smoothstep,lerp} = T.MathUtils;
  const k=smoothstep(progress,0,1), mid=4*k*(1-k);
  file.p.lerpVectors(home.p,away.p,k);
  file.p.x+=mid*away.splay;
  file.size=lerp(home.size,away.size,k)*(1-.5*Math.sqrt(mid));
  file.float=lerp(Number(home.float),1,k);
  if (mid>0) {
    // Bow under the seals in rows. Keep the raised wings in their
    // own projected lane even when two shoreside files start abreast.
    const x=Math.abs(file.p.x), margin=mid*1.35;
    const under=(1-smoothstep(x,12,18))*smoothstep(k,0,.27);
    const lane=away.rowHeight + (3.1+away.rowHeight*.12)*smoothstep(x,7,12);
    const ceiling=level + (lane-level + sin*file.p.z - span(u.type)[3]*file.size)/cos;
    const rise=file.p.y + mid*1.8;
    const y=rise - under*excess(rise-ceiling,margin);
    // Low ranks clear the lip of the island by moving toward the
    // camera along the same sightline, never down through the grass.
    const lift=home.float ? 0 : excess(file.p.y + mid*.75 - y,margin);
    file.p.y=y+lift;
    file.p.z+=lift*cos/sin;
  }
  // Once the file clears the shore, tuck a reserve Wyrm's raised
  // wingtips under the guard. Keep the departure arc unchanged.
  file.p.y -= .66*smoothstep(k,.84,1);
  return file;
}
