// @ts-nocheck
/* The Land — sky-isles and what grows on them. An isle is a meadow on a lip of turf, a cliff
 * of banded stone, and a broken underside where alpha shows through in veins. Trees, grass,
 * stones and glowcaps are instanced and sway in one wind. */
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { M, G, mesh, rng, makeNoise, clamp, lerp, smooth, TAU, U, glowSprite, softDot, NOISE_GLSL, lightTier } from './look.js';

/* ---------------------------------------------------------- geometry kit */
// Measure once, in the frame in which the figure is planted. A transformed
// box around a tilted club can reach well below both boots. Keep actual
// points near the sole, one per small patch of ground, for contact shading.
export function footprint(root, depth=.08) {
  root.updateMatrixWorld(true);
  const p=new T.Vector3(), patches=new Map();
  let floor=Infinity;
  root.traverseVisible(m=>{
    if (!m.isMesh || m.isInstancedMesh || m.isSprite) return;
    const v=m.geometry.attributes.position;
    for (let i=0;i<v.count;i++) {
      p.fromBufferAttribute(v,i).applyMatrix4(m.matrixWorld);
      if (p.y>floor+depth) continue;
      if (p.y<floor) {
        if (p.y<floor-depth) patches.clear();
        floor=p.y;
      }
      const id=Math.round(p.x*8)+1024*Math.round(p.z*8);
      const prior=patches.get(id);
      if (!prior || prior.y>p.y) patches.set(id,p.clone());
    }
  });
  const sole=[];
  for (const q of patches.values()) if (q.y<=floor+depth) sole.push([q.x,q.z]);
  return { floor:Number.isFinite(floor) ? floor : 0, sole };
}

/* Bring a geometry to the shape every merged part shares: non-indexed, position + normal +
 * color + aGlow, no uv. `paint(y, x, z, nY) → [r,g,b]` colours each vertex. */
function prep(geo, paint, glow) {
  // smooth normals are kept (flat-shaded materials ignore them and facet anyway)
  if (geo.index) { if (!geo.attributes.normal) geo.computeVertexNormals(); geo = geo.toNonIndexed(); }
  else if (!geo.attributes.normal) geo.computeVertexNormals();
  geo.deleteAttribute('uv'); if (geo.attributes.uv1) geo.deleteAttribute('uv1');
  var pa = geo.attributes.position, na = geo.attributes.normal, n = pa.count;
  var col = new Float32Array(n * 3), gl = new Float32Array(n * 3);
  for (var i = 0; i < n; i++) {
    var c = typeof paint === 'function' ? paint(pa.getY(i), pa.getX(i), pa.getZ(i), na.getY(i)) : paint;
    col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
    if (glow) { var g = typeof glow === 'function' ? glow(pa.getY(i), pa.getX(i), pa.getZ(i), na.getY(i)) : glow; if (g) { gl[i * 3] = g[0]; gl[i * 3 + 1] = g[1]; gl[i * 3 + 2] = g[2]; } }
  }
  geo.setAttribute('color', new T.BufferAttribute(col, 3));
  geo.setAttribute('aGlow', new T.BufferAttribute(gl, 3));
  return geo;
}
export { prep };
function rgb(hex, k) { var c = new T.Color(hex); k = k == null ? 1 : k; return [c.r * k, c.g * k, c.b * k]; }
function mixc(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
export { rgb, mixc };
function at(geo, x, y, z, rx, ry, rz, sx, sy, sz) {
  var m = new T.Matrix4().compose(new T.Vector3(x || 0, y || 0, z || 0), new T.Quaternion().setFromEuler(new T.Euler(rx || 0, ry || 0, rz || 0)), new T.Vector3(sx || 1, sy == null ? (sx || 1) : sy, sz == null ? (sx || 1) : sz));
  geo.applyMatrix4(m); return geo;
}
export { at };
function jiggle(geo, amt, seed) {
  var pa = geo.attributes.position, r = rng(seed || 5), map = {};
  for (var i = 0; i < pa.count; i++) {
    var k = pa.getX(i).toFixed(3) + ',' + pa.getY(i).toFixed(3) + ',' + pa.getZ(i).toFixed(3);
    if (!map[k]) map[k] = [(r() - 0.5) * amt, (r() - 0.5) * amt, (r() - 0.5) * amt];
    var d = map[k]; pa.setXYZ(i, pa.getX(i) + d[0], pa.getY(i) + d[1], pa.getZ(i) + d[2]);
  }
  return geo;
}
export { jiggle };

/* ----------------------------------------------------------------- the isle */
var PATH = rgb(0x8a6a4a);
var GRASS = { deep: rgb(0x24503a), mid: rgb(0x467f45), sun: rgb(0x8db35a), gold: rgb(0xc4b85e), heath: rgb(0x8a5a8a), soil: rgb(0x5e4130), sand: rgb(0xcdb58a) };
function meadowColors(o) {
  return o?.grass ? { ...GRASS, deep:rgb(o.grass,.7), mid:rgb(o.grass), sun:rgb(o.grass2 || o.grass,1.2) } : GRASS;
}

// Keep the shore above the same waterline as the lake mesh, including
// the irregular coves. Two low frequencies preserve room for swimmers.
function shoreScale(angle, phase) {
  return 1 + .074*Math.sin(angle*3+phase) + .045*Math.cos(angle*5-phase);
}
function bend(t, amount) {
  // Tangent to the spill at the rim, and straight under the lake.
  return amount * Math.sin(Math.PI*clamp((t-.26)/.74,0,1))**2;
}

export function isle(o) {
  o = o || {};
  var R = o.radius || 16, seed = o.seed || 7, noise = makeNoise(seed), noise2 = makeNoise(seed + 101), noise3 = makeNoise(seed + 202);
  var rings = o.rings || 34, segs = o.segs || 96, depth = o.depth || R * 1.3;
  var hills = o.hills == null ? 2.6 : o.hills;
  var lake = o.lake ? { x: Math.cos(o.lakeAngle || 0.6) * R * 0.4, z: Math.sin(o.lakeAngle || 0.6) * R * 0.4, r: R * (o.lakeSize || 0.26) } : null;
  var region = o.meadow, palette = meadowColors(region || o);

  function edgeK(a) {
    const c=Math.cos(a), s=Math.sin(a);
    let k=1+.36*(noise(c*1.3+7,s*1.3+7,3)-.5);
    // Leave a ledge under the outermost terraces even at a deep notch
    // in the rock. Taper back to the noisy rim on either side of a plot.
    if (o.plotMargin) for(const plot of o.terraces)
      k=Math.max(k,(plot.x*c+plot.z*s+o.plotMargin)/R);
    return k;
  }
  var stream = null;
  function lakeDist(x, z) {
    const dx=x-lake.x, dz=z-lake.z;
    return Math.hypot(dx,dz) / (o.shore==null ? 1 : shoreScale(Math.atan2(dz,dx),o.shore));
  }
  if (lake) {
    var la = Math.atan2(lake.z, lake.x), rimR = R * edgeK(la);
    stream = { ax: lake.x, az: lake.z, bx: Math.cos(la) * rimR * 1.02, bz: Math.sin(la) * rimR * 1.02, w: lake.r * 0.32, ang: la, rim: rimR };
  }
  function streamDist(x, z) {
    if (!stream) return 1e9;
    var vx = stream.bx - stream.ax, vz = stream.bz - stream.az, L2 = vx * vx + vz * vz;
    var t = clamp(((x - stream.ax) * vx + (z - stream.az) * vz) / L2, 0, 1);
    const b=o.bend ? bend(t,o.bend)/Math.sqrt(L2) : 0;
    return Math.hypot(x-stream.ax-vx*t+vz*b, z-stream.az-vz*t-vx*b);
  }
  function pathDist(x, z) {
    var best = 1e9;
    (o.paths || []).forEach(function (pl) {
      for (var i = 0; i < pl.length - 1; i++) {
        var ax = pl[i][0], az = pl[i][1], vx = pl[i + 1][0] - ax, vz = pl[i + 1][1] - az, L2 = vx * vx + vz * vz;
        var t = clamp(((x - ax) * vx + (z - az) * vz) / L2, 0, 1), d = Math.hypot(x - (ax + vx * t), z - (az + vz * t));
        if (d < best) best = d;
      }
    });
    return best;
  }
  function heightAt(x, z) {
    var d = Math.sqrt(x * x + z * z), a = Math.atan2(z, x), rr = d / (R * edgeK(a));
    var h = (noise(x * 0.07 + 3, z * 0.07 + 3, 4) - 0.42) * hills * 2;
    h += Math.max(0, noise(x * 0.035 + 9, z * 0.035 + 9, 2) - 0.48) * hills * 3.2;
    h *= 1 - Math.pow(clamp(rr, 0, 1), 4);
    h += 0.25 * (1 - rr * rr);
    // Level a terrace under each broad foundation and blend its lip back
    // into the hillside. The shore below always wins over a terrace.
    if (o.terraces) for (const pad of o.terraces) {
      const d2 = (x-pad.x)**2 + (z-pad.z)**2;
      if (d2 < pad.r**2) h = lerp(pad.y, h, smooth(.48, 1, d2/(pad.r**2)));
    }
    if (lake) {
      var ld = lakeDist(x, z) / lake.r;
      if (ld < 1.4) { var k = clamp((ld - 0.78) / 0.62, 0, 1); h = lerp(-1.05 + ld * 0.3, h, k * k); }
      // Leave depth for the fin or tentacle just below a broken wave.
      if (o.wakes && ld<.92) h -= .73*(1-smooth(.66,.92,ld));
      var sd = streamDist(x, z);
      if (sd < stream.w * 2.2) { var ks = smooth(stream.w * 0.6, stream.w * 2.2, sd); h = lerp(Math.min(h, -0.75), h, ks); }
    }
    return h;
  }

  function grassAt(x, y, z, rr) {
    var n1 = noise2(x * 0.11, z * 0.11, 3), n2 = noise3(x * 0.33 + 50, z * 0.33, 2);
    var c = mixc(palette.deep, palette.mid, smooth(0.25, 0.55, n1));
    c = mixc(c, palette.sun, smooth(0.5, 0.78, n1) * 0.85);
    c = mixc(c, palette.gold, smooth(0.62, 0.85, n2) * 0.45);
    if (n2 < 0.28) c = mixc(c, palette.heath, smooth(0.28, 0.16, n2) * 0.55);
    var shade = 0.82 + 0.18 * clamp((y + 1.2) / 3, 0, 1);
    c = [c[0] * shade, c[1] * shade, c[2] * shade];
    if (rr > 0.9) c = mixc(c, palette.soil, smooth(0.9, 1.0, rr) * 0.35);
    if (o.paths) { var pd = pathDist(x, z) + (n2 - 0.5) * 0.5; if (pd < 1.0) c = mixc(c, PATH, smooth(1.0, 0.45, pd) * 0.85); }
    if (lake) {
      var ld = lakeDist(x, z);
      if (ld < lake.r * 1.15) c = mixc(c, palette.sand, smooth(lake.r * 1.15, lake.r * 0.95, ld));
      var sdd = streamDist(x, z);
      if (sdd < stream.w * 1.3) c = mixc(c, palette.sand, smooth(stream.w * 1.3, stream.w * 0.8, sdd) * 0.8);
      if (o.wakes && ld<lake.r) c=mixc([.004,.029,.051],c,smooth(.9,1.,ld/lake.r));
    }
    return c;
  }
  /* the meadow: smooth-shaded, painted by noise, light and wear */
  var tp = [], tc = [], ti = [];
  tp.push(0, heightAt(0, 0), 0); var c0 = mixc(palette.mid, palette.sun, 0.4); tc.push(c0[0], c0[1], c0[2]);
  for (var r = 1; r <= rings; r++) {
    for (var s = 0; s < segs; s++) {
      var a = s / segs * TAU, ek = edgeK(a), rr = r / rings;
      var x = Math.cos(a) * rr * R * ek, z = Math.sin(a) * rr * R * ek, y = heightAt(x, z);
      var c = grassAt(x, y, z, rr);
      tp.push(x, y, z); tc.push(c[0], c[1], c[2]);
    }
  }
  for (s = 0; s < segs; s++) ti.push(0, 1 + (s + 1) % segs, 1 + s);
  for (r = 1; r < rings; r++) for (s = 0; s < segs; s++) {
    var s2 = (s + 1) % segs, i0 = 1 + (r - 1) * segs + s, i1 = 1 + (r - 1) * segs + s2, i2 = 1 + r * segs + s, i3 = 1 + r * segs + s2;
    ti.push(i0, i3, i2, i0, i1, i3);
  }
  var topGeo = new T.BufferGeometry();
  topGeo.setAttribute('position', new T.Float32BufferAttribute(tp, 3));
  topGeo.setAttribute('color', new T.Float32BufferAttribute(tc, 3));
  topGeo.setIndex(ti); topGeo.computeVertexNormals();
  var top = new T.Mesh(topGeo, M(null, { vc: true, flat: false, r: 0.95, rim: 0.6, exposed:true, grain: { scale: 0.55, amt: 0.2 } }));
  top.castShadow = true; top.receiveShadow = true;

  // Sample the triangle that actually reaches the screen. On a hillside
  // the continuous noise at a boot or doorstep can differ considerably
  // from the plane between the vertices. Use the two radial spokes as
  // axes, in ring units, so the query needs no raycast or grid search.
  const xyz=topGeo.attributes.position.array;
  function groundAt(x,z) {
    const s=(Math.floor(Math.atan2(z,x)*segs/TAU)+segs)%segs;
    const a=3+3*s, b=3+3*((s+1)%segs);
    const det=xyz[a]*xyz[b+2]-xyz[a+2]*xyz[b];
    const u=(x*xyz[b+2]-z*xyz[b])/det, v=(z*xyz[a]-x*xyz[a+2])/det;
    const ring=Math.floor(u+v), t=u+v-ring;
    if (ring<1) return (1-u-v)*xyz[1]+u*xyz[a+1]+v*xyz[b+1];
    if (ring>=rings) return heightAt(x,z);
    const stride=3*segs, row=(ring-1)*stride+1;
    const h0=xyz[row+a], h3=xyz[row+b+stride];
    // The diagonal on each quad runs from the inner left to outer right.
    if (v<t*(ring+1)) {
      const h2=xyz[row+a+stride];
      return (1-t)*h0+t*h2+v/(ring+1)*(h3-h2);
    }
    return (1-t)*h0+t*h3+(v-t*(ring+1))/ring*(xyz[row+b]-h0);
  }

  /* the stone: a turf lip, a banded cliff, and the broken underside with its veins */
  var prof = [];
  prof.push({ f: 1.0, y: null, kind: 'edge' });
  prof.push({ f: 1.03, y: -0.22, kind: 'turf' });
  prof.push({ f: 1.0, y: -0.75, kind: 'soil' });
  var cliffN = R > 7 ? 7 : 4;
  for (var k = 1; k <= cliffN; k++) prof.push({ f: 0.989 - 0.09 * Math.pow(k/cliffN,2), y: -0.75 - (k / cliffN) * depth * 0.225, kind: 'cliff' });
  var underN = o.under || 16;
  for (k = 1; k <= underN; k++) {
    var kk = k / underN;
    prof.push({ f: 0.88 * Math.pow(1 - kk, 1.2) + 0.015, y: -0.75 - depth * 0.225 - Math.pow(kk, 0.88) * depth * 0.775, kind: 'under', k: kk });
  }
  var rp = [], rc = [], ri = [];
  var strata = [rgb(0x9b7a63), rgb(0x7d5f5e), rgb(0xb3906e), rgb(0x6f566a), rgb(0x8c6d60)];
  var under0 = rgb(0x4a3a5a), under1 = rgb(0x1f1934), turf = mixc(palette.deep, palette.mid, 0.5), soil = rgb(0x4e3628);
  for (var p = 0; p < prof.length; p++) {
    var P = prof[p];
    for (s = 0; s < segs; s++) {
      a = s / segs * TAU; ek = edgeK(a);
      var jag = 1, yy;
      if (P.kind === 'edge') { x = Math.cos(a) * R * ek; z = Math.sin(a) * R * ek; yy = heightAt(x, z); }
      else {
        // Repeat the horizontal profile down each buttress, then fracture the ledges.
        if (P.kind === 'cliff') {
          const ridge = noise(Math.cos(a)*9,Math.sin(a)*9,2);
          jag += (ridge-.5)*.29 + .015*Math.cos(p*2.85 + ridge*4);
        }
        if (P.kind === 'under') jag = 1 + (noise(Math.cos(a) * 4 + P.k * 3, Math.sin(a) * 4 - P.k * 3, 3) - 0.5) * (0.8 * Math.sin(P.k * Math.PI) + 0.15) + (noise2(a * 9 + 5, P.k * 7, 2) - 0.5) * 0.35 * Math.sin(P.k * Math.PI);
        x = Math.cos(a) * R * ek * P.f * jag; z = Math.sin(a) * R * ek * P.f * jag;
        yy = P.y + (P.kind === 'under' ? (noise(a * 2.3, P.k * 5, 2) - 0.5) * 3.0 + (noise3(a * 11, P.k * 9, 2) - 0.5) * 1.6 : P.kind === 'cliff' ? (noise(a * 5, p*.36, 2) - 0.5) * Math.min(.81,depth*.076) : (noise(a * 3, p, 2) - 0.5) * 0.3);
        if (P.kind === 'turf') yy += heightAt(Math.cos(a) * R * ek * 0.98, Math.sin(a) * R * ek * 0.98) * 0.6;
      }
      var cc;
      if (P.kind === 'edge' || P.kind === 'turf') cc = turf;
      else if (P.kind === 'soil') cc = soil;
      else {
        var band = Math.floor(((yy * 0.7 + noise(a * 3.3, yy * 0.15, 3) * 3.4) % 5 + 5) % 5);
        cc = strata[band];
        var kd = P.kind === 'under' ? P.k : 0;
        cc = mixc(cc, under0, smooth(0.0, 0.35, kd) * 0.8);
        cc = mixc(cc, under1, smooth(0.3, 1.0, kd));
        if (P.kind === 'cliff') {
          const lichen = smooth(.33,.75,noise2(x*.18+13,z*.18,2));
          cc=mixc(cc,GRASS.deep,lichen*smooth(3+cliffN,2,p)*.92);
          cc=mixc(cc,under0,smooth(1,.86,jag)*.5);
        }

      }
      rp.push(x, yy, z); rc.push(cc[0], cc[1], cc[2]);
    }
  }
  for (p = 0; p < prof.length - 1; p++) for (s = 0; s < segs; s++) {
    s2 = (s + 1) % segs; i0 = p * segs + s; i1 = p * segs + s2; i2 = (p + 1) * segs + s; i3 = (p + 1) * segs + s2;
    ri.push(i0, i1, i2, i1, i3, i2);
  }
  var tipI = rp.length / 3; rp.push(0, -0.75 - depth * 1.02, 0); rc.push(under1[0], under1[1], under1[2]);
  for (s = 0; s < segs; s++) ri.push((prof.length - 1) * segs + s, (prof.length - 1) * segs + (s + 1) % segs, tipI);
  var rockGeo = new T.BufferGeometry();
  rockGeo.setAttribute('position', new T.Float32BufferAttribute(rp, 3));
  rockGeo.setAttribute('color', new T.Float32BufferAttribute(rc, 3));
  rockGeo.setIndex(ri);
  rockGeo = rockGeo.toNonIndexed(); rockGeo.computeVertexNormals();
  var stone = new T.Mesh(rockGeo, M(null, { vc: true, r: 0.9, rim: 1.1, exposed:true, veins: { i: 1.25, top: -0.75 - depth * 0.2, scale: 3.2 / Math.max(6, R) }, grain: { scale: 1.1, amt: 0.22 } }));
  stone.castShadow = true; stone.receiveShadow = true;

  var group = new T.Group(), land = new T.Group();
  land.add(top); land.add(stone); group.add(land);
  var out = { group: group, land: land, top: top, stone: stone, radius: R, heightAt: heightAt, lake: lake, stream: stream, depth: depth, edgeK: edgeK, updaters: [], streamDist: streamDist, pathDist: o.paths ? pathDist : null };

  if (o.spires !== false) group.add(spires(R, depth, seed, o.crystalColor));

  if (lake && !o.basinOnly) {
    var water = lakeWater(lake.r * 1.1, region?.waterTint || o.waterTint, o.wakes, o.shore, stream.ang);
    water.position.set(lake.x, -0.62, lake.z);
    group.add(water); out.water = water;
    // the stream to the lip, and the fall over it
    var sl = Math.hypot(stream.bx - stream.ax, stream.bz - stream.az);
    var ribbon = flowStrip(sl, stream.w * 1.25, o.bend, water);
    ribbon.renderOrder = -1; // behind the semi-transparent river mouth at every camera angle
    ribbon.position.set((stream.ax + stream.bx) / 2, -0.66, (stream.az + stream.bz) / 2);
    ribbon.rotation.y = -stream.ang;
    group.add(ribbon);
    var fall = waterfall(depth * 1.25, stream.w * 1.5);
    fall.obj.position.set(Math.cos(stream.ang) * stream.rim * 1.015, -0.66, Math.sin(stream.ang) * stream.rim * 1.015);
    fall.obj.rotation.y = -stream.ang + Math.PI / 2;
    group.add(fall.obj);
    out.fall = fall;
  }
  if (o.roots !== false) group.add(hangings(out, seed));
  // The warden's island may arrive after the sky has woken. Repaint
  // the existing ground in place. All relief, paths, actors, colliders
  // and the current camera remain where the player left them.
  out.setMeadow = function(next) {
    if (region===next) return false;
    region=next;
    palette=meadowColors(region || o);
    const {position, color}=topGeo.attributes;
    color.setXYZ(0,...mixc(palette.mid,palette.sun,.4));
    for (let i=1;i<position.count;i++) {
      const rr=Math.ceil(i/segs)/rings;
      color.setXYZ(i,...grassAt(position.getX(i),position.getY(i),position.getZ(i),rr));
    }
    color.needsUpdate=true;
    // The cliff is flat shaded. Only its upper lip is turf.
    const edge=rockGeo.attributes.color, tint=mixc(palette.deep,palette.mid,.5);
    for (let i=0;i<segs*12;i++)
      if (i<segs*6 || [0,1,3].includes(i%6)) edge.setXYZ(i,...tint);
    edge.needsUpdate=true;
    out.water?.material.uniforms.deep.value.setHex(region?.waterTint || o.waterTint || 0x0b2c48);
    out.tintGroves?.(region);
    return true;
  };
  out.update = function (t) { for (var i = 0; i < out.updaters.length; i++) out.updaters[i](t); };
  out.groundAt = groundAt;
  out.surface = function (x, z) { return new T.Vector3(x, groundAt(x, z), z); };
  return out;
}

/* Stalactites and crystal clusters on the underside. */
function spires(R, depth, seed, crystalColor) {
  var r = rng(seed * 3 + 1), parts = [], glowParts = [];
  var stoneTop = rgb(0x3a2e4e), stoneTip = rgb(0x171226);
  for (var i = 0; i < 9; i++) {
    var a = r() * TAU, d = R * (0.12 + r() * 0.42), len = depth * (0.25 + r() * 0.35);
    var y = -.75 - depth * (.15 + .58 * (1 - d / R));
    len += depth*.15;
    var g = new T.CylinderGeometry(R*.006, R*(.076+r()*.062),len,6,5);
    jiggle(g, 0.35, i + seed);
    at(g, Math.cos(a) * d, y - len / 2, Math.sin(a) * d, Math.PI + (r() - 0.5) * 0.25, r() * 3, (r() - 0.5) * 0.25);
    parts.push(prep(g, function (yy) { var k = clamp((y - yy) / len, 0, 1); return mixc(stoneTop, stoneTip, k); }));
  }
  var rock = new T.Mesh(mergeGeometries(parts), M(null, { vc: true, r: 0.9 }));
  rock.castShadow = true;
  var grp = new T.Group(); grp.add(rock);
  // crystals: gold and verdigris shards breaking out of the stone
  var colA = new T.Color(crystalColor || 0x5fd3b5), colB = new T.Color(0xffc76a);
  for (i = 0; i < 7; i++) {
    a = r() * TAU; var kk = 0.15 + r() * 0.5;
    var cr = crystal(r() < 0.6 ? colA.getHex() : colB.getHex(), 0.55 + r() * 0.8, i + seed);
    var rad = R * 0.93 * Math.pow(1 - kk, 1.35);
    cr.position.set(Math.cos(a) * rad * 0.92, -0.75 - depth * 0.26 - kk * depth * 0.7, Math.sin(a) * rad * 0.92);
    cr.lookAt(cr.position.clone().multiply(new T.Vector3(2, 1, 2)).add(new T.Vector3(0, -depth * 0.3, 0)));
    cr.rotateX(Math.PI / 2);
    grp.add(cr);
  }
  return grp;
}

/* Roots that hang from the underside and vines that spill over the lip. */
function hangings(I, seed) {
  var r = rng(seed * 7 + 3), R = I.radius, roots = [], vines = [];
  var rootC = rgb(0x4a3528), rootTip = rgb(0x2a1e1a), vineC = rgb(0x2f5e3a), vineTip = rgb(0x5f8f4a);
  for (var i = 0; i < 16; i++) {
    var a = r() * TAU, k = 0.1 + r() * 0.5, rad = R * 0.93 * Math.pow(1 - k, 1.35) * 0.96;
    var x = Math.cos(a) * rad, z = Math.sin(a) * rad, y = -0.75 - I.depth * 0.16 - k * I.depth * 0.62;
    var len = R * (0.22 + r() * 0.5), pts = [];
    for (var j = 0; j <= 6; j++) { var q = j / 6; pts.push(new T.Vector3(x + Math.cos(a) * q * 1.6 + Math.sin(q * 5 + i) * 0.4, y - q * len, z + Math.sin(a) * q * 1.6 + Math.cos(q * 4 + i) * 0.4)); }
    var g = taperTube(new T.CatmullRomCurve3(pts), 14, 0.16 + r() * 0.1, 0.02, 4);
    roots.push(prep(g, function (yy) { return mixc(rootC, rootTip, clamp((y - yy) / len, 0, 1)); }));
  }
  for (i = 0; i < 18; i++) {
    a = r() * TAU; var ek = I.edgeK(a);
    x = Math.cos(a) * R * ek * 1.02; z = Math.sin(a) * R * ek * 1.02; y = I.heightAt(x * 0.97, z * 0.97) - 0.1;
    len = Math.min(2.5 + r() * 5, R * (0.2 + r() * 0.3)); pts = [];
    for (j = 0; j <= 6; j++) { q = j / 6; var out = 0.25 + Math.sin(q * Math.PI) * 0.35; pts.push(new T.Vector3(x + Math.cos(a) * out, y - q * len, z + Math.sin(a) * out)); }
    g = taperTube(new T.CatmullRomCurve3(pts), 12, 0.09, 0.03, 4);
    vines.push(prep(g, function (yy) { return mixc(vineC, vineTip, clamp((y - yy) / len, 0, 1)); }));
    // a few leaves along it
    for (var l = 0; l < 4; l++) {
      var lp = pts[1 + l];
      var lg = at(new T.IcosahedronGeometry(0.22 + r() * 0.12, 0), lp.x + Math.cos(a) * 0.12, lp.y, lp.z + Math.sin(a) * 0.12, r(), r(), r(), 1, 0.6, 1);
      vines.push(prep(lg, mixc(vineC, vineTip, r())));
    }
  }
  var grp = new T.Group();
  var rm = new T.Mesh(mergeGeometries(roots), M(null, { vc: true, r: 1 })); rm.castShadow = true;
  var vm = new T.Mesh(mergeGeometries(vines), M(null, { vc: true, r: 0.9, sway: 0.15 })); vm.castShadow = true;
  grp.add(rm); grp.add(vm);
  return grp;
}

/* A tube along a curve that narrows from r0 to r1. */
export function taperTube(curve, segs, r0, r1, radial) {
  var g = new T.TubeGeometry(curve, segs, 1, radial || 5, false);
  var pa = g.attributes.position, frames = curve.computeFrenetFrames(segs, false), v = new T.Vector3(), c = new T.Vector3();
  var per = (radial || 5) + 1;
  for (var i = 0; i <= segs; i++) {
    var k = i / segs, rad = lerp(r0, r1, k);
    curve.getPointAt(k, c);
    for (var j = 0; j < per; j++) {
      var idx = i * per + j;
      v.set(pa.getX(idx), pa.getY(idx), pa.getZ(idx)).sub(c).multiplyScalar(rad).add(c);
      pa.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  return g;
}

/* ------------------------------------------------------------------ water */
function lakeWater(radius, tint, wakes, shore, outlet) {
  var mat = new T.ShaderMaterial({
    transparent: true, fog: true,
    uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, {
      deep: { value: new T.Color(tint || 0x0b2c48) }, shallow: { value: new T.Color(0x2a9aa8) }, foam: { value: new T.Color(0xeafcff) },
      skyC: { value: new T.Color(0xa898d8) },
      mouth: { value: new T.Vector2(Math.cos(outlet)/radius,Math.sin(outlet)/radius) }
    }]),
    vertexShader: 'varying vec2 vUv; varying vec2 localXZ; varying vec3 vW;\n#include <fog_pars_vertex>\nvoid main(){ vUv = uv; localXZ = vec2(position.x,-position.y); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}',
    fragmentShader: [
      'uniform vec3 deep; uniform vec3 shallow; uniform vec3 foam; uniform vec3 skyC; uniform float uTime;',
      'uniform vec2 mouth;',
      '#ifdef LAKE_SUN',
      'uniform vec3 lakeSun; uniform vec3 sunlight;',
      '#endif',
      '#ifdef MIRROR_LAKE',
      'uniform sampler2D lakeImage; uniform mat4 lakeView; uniform float reflection;',
      '#endif',
      'varying vec2 vUv; varying vec2 localXZ; varying vec3 vW;',
      '#include <fog_pars_fragment>',
      NOISE_GLSL,
      // Stagger each impact in time and space. Its two crests die away
      // inside the cell, so no neighbour lookups are needed.
      wakes ? `
        uniform float uShower;
        vec3 raindrop(vec2 p, float width) {
          vec2 cell = floor(p);
          float t = uTime*(.83+.42*h21(cell+4.1)) + h21(cell);
          float age = fract(t);
          vec2 seed = cell + floor(t)*vec2(.71,3.8);
          vec2 offset = fract(p)-.5 + (vec2(h21(seed),h21(seed+17.))-.5)*.44;
          float r = length(offset);
          float d = r - (.19+.06*h21(seed-8.))*age*(1.37-.37*age);
          float crest = 1.-smoothstep(0.,width,abs(d));
          crest += .38*(1.-smoothstep(0.,width,abs(d+.061)));
          crest *= smoothstep(0.,.1,age)*(1.-smoothstep(.2,.96,age));
          return vec3(offset/max(.02,r),1.)*crest;
        }
      ` : '',
      'void main(){',
      '  vec2 p = vUv - 0.5; float d = length(p) * 2.0;',
      '  vec2 q = localXZ * 0.68;',
      '  float w1 = fbm3(q + vec2(uTime * 0.12, uTime * 0.07)); float w2 = fbm3(q * 1.7 - vec2(uTime * 0.09, -uTime * 0.05));',
      // Two opposing bands of capillary waves break the old broad,
      // overexposed clouds into much smaller reflections.
      '  vec2 wave = sin(vec2(dot(localXZ,vec2(4.,19.)),dot(localXZ,vec2(12.,-8.))) + vec2(w1,w2)*18. + vec2(1.75,1.23)*uTime);',
      '  vec3 n = normalize(vec3((w1-.44)*.54+.041*wave.x, 1., (w2-.44)*.63+.075*wave.y));',
      wakes ? `
        float wet = 0.;
        if (uShower > .001) {
          float width = clamp(length(fwidth(localXZ))*.42,.012,.044);
          vec3 drops = raindrop(localXZ*.84+vec2(w1,w2)*.12,width);
          drops *= uShower*(.013/width);
          n = normalize(n + vec3(drops.x,0.,drops.y)*.34);
          wave += 1.7*drops.xy;
          wet = .8*drops.z + .23*drops.x - .4*drops.y;
        }
      ` : '',
      '  vec3 V = normalize(cameraPosition - vW);',
      '  float fres = pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 4.0);',
      '  vec3 c = mix(deep, shallow, smoothstep(0.15, 1.0, d) * 0.85);',
      '  c = mix(c, skyC * 0.9, fres * 0.55);',
      '#ifdef LAKE_SUN',
      '  float sun = dot(reflect(-V,n),lakeSun);',
      '  float spec = (.08+.32*fres)*smoothstep(.72,1.,sun)+.68*smoothstep(.992,1.,sun);',
      wakes ? '  spec *= (1.-.55*dawn.w)*(1.-.3*uShower);' : '',
      '  c += sunlight * spec;',
      '#endif',
      // The reflection thins out where the stream spills over the rim.
      '  float bank = abs(dot(localXZ,vec2(-mouth.y,mouth.x)));',
      '  float flow = smoothstep(.51,.88,dot(localXZ,mouth))*(1.-smoothstep(.10,.24,bank));',
      '#ifdef MIRROR_LAKE',
      // Keep the deep water colour at steep angles. Only the surface
      // reflects, so the foam, wakes and outlet still break up its image.
      '  if (reflection > 0.) {',
      '    vec4 clip = lakeView * vec4(vW,1.);',
      '    vec2 uvR = clip.xy / clip.w * .5 + .5;',
      '    vec2 ripple = (vec2(w1,w2)-.44)*vec2(.018,.061) + wave*vec2(.0013,.006);',
      '    vec3 lake = texture2D(lakeImage, uvR+ripple).rgb;',
      // Roll off HDR sun glints without dimming the reflected cottages.
      '    float peak = max(max(lake.r,lake.g),lake.b);',
      '    lake /= 1.+max(0.,peak-1.25)*(.19+.57*dawn.w+.12*uShower);',
      '    float glance = 1. - smoothstep(.06,.88,V.y);',
      '    vec3 shade = mix(vec3(.78,.86,.92),vec3(.26,.39,.57),glance);',
      '    vec3 surface = mix(c*shade,lake*vec3(.85,.92,.96),.18+.36*glance+.24*fres);',
      '    c = mix(c,surface,reflection*(1.-flow));',
      '  }',
      '#endif',
      '  float light = w1*w2*3.2 + dot(wave,vec2(.085,.045));',
      '  float flash = smoothstep(1.03,1.38,light) * smoothstep(.62,1.,wave.x);',
      '  float lace = min(abs(w1-.46+.035*wave.x),abs(w2-.49+.017*wave.y));',
      '  c += vec3(.09,.27,.23) * (1.-smoothstep(0.,.037,lace)) * smoothstep(.28,.94,d) * .42;',
      '  c += vec3(.12,.22,.24)*smoothstep(.57,1.3,light)+vec3(.91,.89,.81)*flash;',
      wakes ? `
        c += vec3(.16,.39,.5)*wet;
        if (dawn.w>0.) {
          float edge=length(vW.xz-dawn.xy)-dawn.z+(w1-.5)*.54;
          c += vec3(1.3,.72,.24)*dawn.w*exp(-edge*edge*2.)*(.5+.5*cos(edge*9.));
        }` : '',
      '  float opacity = 1.;',
      wakes ? [
        '  for (int i = 0; i < 6; ++i) {',
        '    if (i >= wakeCount) break;',
        '    vec3 ripple = wakeAt[i];',
        '    vec2 delta = (localXZ - ripple.xy)/ripple.z;',
        '    if (dot(delta,delta) > 6.25) continue;',
        '    float r = length(delta + (vec2(w1,w2)-.44)*.66+wave*.022);',
        '    float peak = pow(0.5+0.5*cos(15.*r-3.2*uTime+dot(ripple.xy,vec2(.5,1.8))), 6.);',
        '    float crest = smoothstep(.34,.64,w2+.09*sin(delta.x*3.2+uTime));',
        '    c *= .29+.71*smoothstep(.22,1.28,r);',
        // The opaque parts of a rig have already supplied their depth.
        // Let the submerged continuation show through near each wake.
        '    opacity=min(opacity,mix(.61,1.,smoothstep(.78,2.15,r)));',
        '    c += vec3(.22,.49,.54)*peak*(.23+.77*crest)*smoothstep(.37,.74,r)*(1.-smoothstep(.85,2.24,r));',
        '  }'
      ].join('\n') : '',
      '  float shore = smoothstep(0.81, 0.97, d + (w1 - 0.5) * 0.19);',
      // Leave a break in the shoreline. Let the moving stream show
      // through the channel before the lake surface ends.
      '  c = mix(c, foam, shore * (1.-flow) * (.15+.57*w2+.068*wave.x));',
      '  float a = (1.0-smoothstep(0.95, 1.0, d))*(1.-flow*smoothstep(.69,.99,d));',
      '  gl_FragColor = vec4(c, a*mix(opacity,1.,smoothstep(.54,.79,d)));',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '  #include <fog_fragment>',
      '}'
    ].join('\n')
  });
  mat.uniforms.uTime = U.uTime;
  if (wakes) {
    mat.uniforms.uShower = { value: 0 };
    mat.uniforms.dawn={value:new T.Vector4(0,0,0,0)};
    mat.fragmentShader='uniform vec4 dawn; uniform vec3 wakeAt[6]; uniform int wakeCount;\n'+mat.fragmentShader;
    mat.uniforms.wakeAt={value:Array.from({length:6},()=>new T.Vector3())};
    mat.uniforms.wakeCount={value:0};
  }
  var m = new T.Mesh(new T.CircleGeometry(radius, 64), mat);
  if (shore!=null) {
    const p=m.geometry.attributes.position;
    for (let i=1;i<p.count;i++) {
      const x=p.getX(i), y=p.getY(i), k=shoreScale(Math.atan2(-y,x),shore);
      p.setXY(i,x*k,y*k);
    }
  }
  m.rotation.x = -Math.PI / 2; m.receiveShadow = true;
  return m;
}
/* A flat run of moving water (a stream bed), length along x. */
function flowStrip(len, w, curve, lake) {
  var mat = new T.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { c: { value: new T.Color(0x3fc6d0) }, foam: { value: new T.Color(0xeafcff) } }]),
    vertexShader: 'varying vec2 vUv;\n#include <fog_pars_vertex>\nvoid main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}',
    fragmentShader: [
      'uniform vec3 c, deep, shallow, foam; uniform vec2 run; uniform float spill, uTime, uWet; varying vec2 vUv;',
      '#include <fog_pars_fragment>',
      NOISE_GLSL,
      'void main(){',
      // Keep the lake's wave phase through the outlet. The current takes
      // over as the bed shallows, narrowing into streaks at the lip.
      '  float reach = smoothstep(spill*.8,1.,vUv.x);',
      '  vec2 q = run*vUv.x + vec2(-run.y,run.x)*(vUv.y-.5)*.4*spill;',
      '  float eddy = fbm3(q*.68 + vec2(.12,.07)*uTime);',
      '  vec2 flow = vec2(vUv.x*8.-uTime*1.6,vUv.y*6.);',
      '  float f = mix(eddy,fbm3(flow),smoothstep(0.,.72,reach));',
      '  float rush = vn(flow*vec2(1.1,2.5)-vec2(uTime*1.5,0.));',
      '  vec3 bed = mix(deep,shallow,.32+.4*f);',
      '  vec3 col = mix(bed,c*.67,reach)*(.77+.57*f);',
      '  float foamLine = f + reach*(.24+.13*uWet)*rush;',
      '  col = mix(col,foam,smoothstep(.54,.85,foamLine)*(.12+.85*reach));',
      '  float bank = min(vUv.y,1.-vUv.y) + (eddy-.45)*.23;',
      '  float a = smoothstep(.0,.17,bank) * smoothstep(.0,.08,vUv.x) * .95;',
      '  gl_FragColor = vec4(col, a);',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '  #include <fog_fragment>',
      '}'
    ].join('\n')
  });
  mat.uniforms.uTime = U.uTime;
  mat.uniforms.uWet = U.uWet;
  const {deep, shallow, mouth} = lake.material.uniforms;
  mat.uniforms.deep = deep;
  mat.uniforms.shallow = shallow;
  mat.uniforms.run = {value:mouth.value.clone().setLength(len)};
  mat.uniforms.spill = {value:Math.min(.86,1/(len*mouth.value.length()))};
  var g = new T.PlaneGeometry(len, w, curve ? 24 : 1); g.rotateX(-Math.PI / 2);
  if (curve) {
    const p=g.attributes.position;
    for (let i=0;i<p.count;i++) p.setZ(i,p.getZ(i)+bend(g.attributes.uv.getX(i),curve));
  }
  return new T.Mesh(g, mat);
}

/* A fall of water: an arcing sheet of streaks that thins into mist, with spray at the lip. */
export function waterfall(h, w) {
  var mat = new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide, fog: false,
    uniforms: { c: { value: new T.Color(0xd6fbff) }, deep: { value: new T.Color(0x4fb8d0) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'varying vec2 vUv; uniform vec3 c; uniform vec3 deep; uniform float uTime;',
      NOISE_GLSL,
      'void main(){',
      '  float y = 1.0 - vUv.y;',
      '  float streak = fbm(vec2(vUv.x * 14.0, y * 2.0 - uTime * 1.6));',
      '  float fine = vn(vec2(vUv.x * 60.0, y * 6.0 - uTime * 3.0));',
      '  float s = smoothstep(0.35, 0.75, streak * 0.75 + fine * 0.35);',
      '  float edge = smoothstep(0.0, 0.18 + y * 0.2, vUv.x) * (1.0 - smoothstep(0.82 - y * 0.2, 1.0, vUv.x));',
      '  float fade = 1.0 - smoothstep(.59,1.0,y);',
      '  vec3 col = mix(deep, c, s * 0.8 + 0.2) * 1.25;',
      '  float a = (0.31 + 0.64*s) * edge * fade;',
      '  gl_FragColor = vec4(col, a);',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}'
    ].join('\n')
  });
  mat.uniforms.uTime = U.uTime;
  // V is travel time, so a band of foam begins nearly level at the lip and
  // accelerates as it falls. Five smaller streams peel off the main sheet.
  const strips = [];
  for (let band=0;band<=5;band++) {
    const plane=new T.PlaneGeometry(1,1,band?3:14,26);
    const p=plane.attributes.position,uv=plane.attributes.uv;
    for(let j=0;j<p.count;j++) {
      const k=1-uv.getY(j),u=uv.getX(j)-.5;
      const dx=band?(band-3)*.156+u*.19:u;
      const shift=Math.sin(k*6+band*2.39)*k*.082;
      const x=(dx*(1+k*.84)+shift)*w;
      const z=k*(3.78+.297*Math.sin(18*dx)+(band?.41*band:0))-.025;
      p.setXYZ(j,x,-h*k*k*(1-band*.045),z);
    }
    strips.push(plane);
  }
  const g=mergeGeometries(strips);
  mat.forceSinglePass=true;
  var m = new T.Mesh(g, mat);
  m.renderOrder = 3;
  var grp = new T.Group(); grp.add(m);
  // mist where it thins, spray where it breaks over the lip
  var N = 70, pos = new Float32Array(N * 3), sd = new Float32Array(N), r = rng(31);
  for (let i = 0; i < N; i++) { pos[i * 3] = (r() - 0.5) * w * 2.2; pos[i * 3 + 1] = -r() * h * 0.6; pos[i * 3 + 2] = 1 + r() * 3; sd[i] = r() * 10; }
  var pg = new T.BufferGeometry(); pg.setAttribute('position', new T.BufferAttribute(pos, 3)); pg.setAttribute('seed', new T.BufferAttribute(sd, 1));
  var pm = new T.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { time: U.uTime, h: { value: h } },
    vertexShader: 'attribute float seed; uniform float time; uniform float h; varying float vA; void main(){ vec3 p = position; float k = fract(time * 0.12 + seed * 0.1); p.y = -k*k*h*.9; p.x *= 0.39+k*.91; p.z = (p.z+2.2)*k; vA = smoothstep(0.0, 0.2, k) * (1.0-smoothstep(.5,1.0,k)); vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_PointSize = (26.0+k*99.0)*length(modelMatrix[0].xyz)*(23.0 / -mv.z); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float a = 1.0 - smoothstep(0.0, 0.5, d); a = a * a * vA * 0.116; gl_FragColor = vec4(vec3(0.45, 0.76, 0.88), a); }'
  });
  var mist = new T.Points(pg, pm); mist.frustumCulled = false; grp.add(mist);
  var spray = glowSprite(0xb5f4ff, w * 1.76, 0.28, 1.04); spray.position.set(0, -0.2, 0.6); grp.add(spray);
  return { obj: grp, update: function () {} };
}

/* ------------------------------------------------------------------ crystal */
export function crystal(color, s, seed) {
  const r = rng(seed || 3), pieces = [];
  const crystalColor = rgb(color), dark = mixc(rgb(0x130f3c), crystalColor, .074);
  // Each prism and its point share a ring. Unequal faces catch the light in long streaks.
  function point(height, width, a, tilt, distance) {
    const ring = [];
    const geo = new T.BufferGeometry(), pos = [], col = [];
    for (let i = 0; i < 6; i++) {
      const t = i * TAU / 6, x = width * Math.cos(t), z = width * Math.sin(t);
      ring.push([[x * .91, -.15, z * .91], [x, height * (.63 + r() * .11), z],
        [x * .89, height * (.775 + r() * .08), z * .89]]);
    }
    const apex = [width * .18, height, -width * .3];
    const add = (p, c) => { pos.push(...p); col.push(...c); };
    for (let j = 0; j < 6; j++) {
      const l = ring[j], b = ring[(j + 1) % 6];
      const bright = .39 + r() * .59;
      const glint = mixc(crystalColor, rgb(0xecfcff), j % 3 === 1 ? .65 : .28);
      const paint = [dark, mixc(dark, crystalColor, bright * .66), mixc(dark,glint,bright)];
      for (let k = 0; k < 2; k++) {
        add(l[k],paint[k]); add(l[k+1],paint[k+1]); add(b[k],paint[k]);
        add(l[k+1],paint[k+1]); add(b[k+1],paint[k+1]); add(b[k],paint[k]);
      }
      add(l[2],glint); add(apex,rgb(0xe3fcff)); add(b[2],paint[1]);
      add(b[0],dark); add([0,-.15,0],dark); add(l[0],dark);
    }
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    pieces.push(geo.rotateZ(-tilt).translate(distance,0,0).rotateY(a));
  }
  point(2.24,.33,0,.065,0);
  for (let i = 0; i < 6; i++) point(.82 + r() * 1.13, .136 + r() * .112, i * TAU / 6, .29 + r() * .45, .205);
  for (let i = 0; i < 7; i++) point(.33 + r() * .43, .105 + r() * .097, i * TAU / 7 + .42, .5 + r() * .7, .34);
  const mat = M(null, {vc:true, e:color, ei:.16, m:.12, r:.19, rim:1.12});
  const grp = new T.Group(), mesh = new T.Mesh(mergeGeometries(pieces), mat);
  const glint = glowSprite(color, 2.68, .33, 1.18);
  glint.position.y = 1.18;
  grp.add(mesh, glint); grp.scale.setScalar(s || 1);
  return grp;
}

/* ------------------------------------------------------------------ flora */
var FLORA = {};
// A bough tapers to a lifted tip, with a broad, drooping fringe on either side.
// The fold at its centre reflects the sun and the underside shades the next tier.
function frond(pos, x, y, z, angle, len, width, fall, lift, fringe = false) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const v = (a,b,h) => [x+c*a*len-s*b*width, y+h, z+s*a*len+c*b*width];
  const root = [x,y,z], rib = v(.53,0,lift - fall * .45), tip = v(1,0,-fall);
  for (const side of [-1,1]) {
    const lower = v(.36,side,-fall*.64), outer = v(.77,side*.64,-fall - lift*.27);
    const f = (a,b,d) => side < 0 ? pos.push(...a,...b,...d) : pos.push(...a,...d,...b);
    f(root,rib,lower); f(lower,rib,outer); f(outer,rib,tip);
    if (fringe) {
      f(lower,rib,v(.665,side*1.2,-fall - .042));
      f(outer,rib,v(.97,side*.79,-fall - .11));
    }
  }
}
function fronds(pos, paint) {
  const g = new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  return prep(g,paint);
}
export function atlasPine(v) { return pineGeo(v,true); }
function pineGeo(v, distant=false) {
  const r = rng(11 + v), parts = [], needles = [];
  const dark = rgb([0x0c3535,0x0f3832,0x103531][v]), pale = rgb([0x529d76,0x79af6a,0x98b864][v]);
  const height = 3.86 + .31 * v;
  parts.push(prep(new T.CylinderGeometry(.026,.152,height,6).translate(0,height/2,0),rgb(0x5e3a2b)));
  for (let i=0;i<10;i+=distant?3:1) {
    const k = i/10, y = .81 + (height-.82)*k, length = 1.22*(1-k*.85);
    const count = distant ? 5 : 10-Math.floor(i*.47);
    for (let j=0;j<count;j++) {
      const a = j*TAU/count + i*2.4 + r()*.16;
      const len = length * (.76 + .38*r());
      frond(needles,0,y+r()*.13,0,a,len,len*(distant?.64:.199+r()*.128),len*(.27+r()*.19), .12, !distant);
      if(!distant && j%2===0) frond(needles,0,y-.084,0,a+.33,len*.77,len*.26,len*.53,.095);
    }
  }
  if(!distant) for(let k=0;k<7;k++)frond(needles,0,height-.08,0,k*2.4,.258,.097,.18,.092);
  parts.push(prep(new T.ConeGeometry(.119,.52,7).translate(0,height-.036,0),mixc(dark,pale,.64)));
  parts.push(fronds(needles, (y,x,z,ny) => {
    const edge = Math.hypot(x,z)/Math.max(.24, 1.4-y*.27);
    const k = clamp(edge*.55+ny*.14+y*.068,0,1);
    return mixc(dark,pale,k*k);
  }));
  return mergeGeometries(parts);
}

function broadGeo(v, pal) {
  const rand = rng(41+v), parts=[], foliage=[];
  const lo=rgb(pal[0]), hi=rgb(pal[1]), deep=mixc(lo,rgb(0x121128),.56), bark=rgb(0x5b392a);
  const limb=(x,y,z) => new T.Vector3(x,y,z);
  const trunk=new T.CatmullRomCurve3([limb(0,-.1,0),limb(.13,.64,-.03),limb(-.04,1.52,.08),limb(.12,2.36,.17)]);
  parts.push(prep(taperTube(trunk,6,.235,.078,7),bark));
  for(let j=0;j<8;j++){
    const a=j*2.4+.21*v, r=j===7?.18:.67+rand()*.35, x=r*Math.cos(a), z=r*Math.sin(a), y=1.85+j*.181+rand()*.27;
    const b=new T.CatmullRomCurve3([trunk.getPointAt(.46+.055*j),limb(x*.68,y-.55,z*.72),limb(x,y,z)]);
    parts.push(prep(taperTube(b,3,.11,.025,5),bark));
    const pod=new T.IcosahedronGeometry(.58+rand()*.205,0).scale(1,.88,1);
    const paint=(yy,xx,zz,ny)=>mixc(deep,hi,clamp(.27 + (yy-y)*.52 + ny*.21 + (y-2)*.16,.03,1));
    parts.push(prep(pod.translate(x,y,z),paint));
    for(let k=0;k<20;k++){
      const th=k*2.4, incline=Math.acos(1-k/17), d=.375*Math.sin(incline);
      const cx=x+Math.cos(th)*d, cz=z+Math.sin(th)*d, cy=y+Math.cos(incline)*.39;
      frond(foliage,cx,cy,cz,th,.42+rand()*.25,.129+rand()*.15,.084+rand()*.15,.185);
    }
  }
  parts.push(fronds(foliage,(y,x,z,ny)=>mixc(lo,mixc(hi,rgb(0xffedbe),.12),clamp((y-1.55)*.39+ny*.28,.04,1))));
  return mergeGeometries(parts);
}
function bushGeo(v, pal) {
  const r = rng(71+v), leaves=[], lo=rgb(pal[0]), hi=rgb(pal[1]);
  for(let i=0;i<42;i++){
    const a=i*2.4, d=r()*.285, y=.18+r()*(.322-d*.32);
    frond(leaves, Math.cos(a)*d, y, Math.sin(a)*d, a,.25+r()*.38,.09+r()*.16,.14+r()*.13,.125);
  }
  const core = prep(new T.IcosahedronGeometry(.47,0).scale(1,.7,1).translate(0,.26,0),lo);
  return mergeGeometries([core,fronds(leaves,(y,x,z,ny)=>mixc(lo,hi,clamp(y*.84+ny*.21,.03,1)))]);
}

function grassGeo() {
  const pos = [], r = rng(5), base = rgb(0x5c863f), tip = rgb(0xb2cd75);
  for (let i=0;i<7;i++) {
    const a = r()*TAU, dx=Math.cos(a), dz=Math.sin(a), h=.18+r()*.25, lean=.09+r()*.14, d=r()*.29, w=.025;
    const p = (u,v,t) => [(d+u)*dx-v*dz,h*t,(d+u)*dz+v*dx];
    const l=p(0,-w,0), b=p(0,w,0), c=p(.28*lean,-w*.67,.62), q=p(.28*lean,w*.67,.62);
    pos.push(...l,...b,...c,...b,...q,...c,...c,...q,...p(lean,0,1));
  }
  const g=fronds(pos,y=>mixc(base,tip,smooth(.015,.44,y)));
  const na=g.attributes.normal;
  for(let i=0;i<na.count;i++) na.setXYZ(i,0,1,0);
  return g;
}

function grassMaterial() {
  const mat=M(null, {vc:true,r:1,ds:true,sway:1.2,rim:.22,flat:false,e:0x1c2c0e});
  // Each blade has one face and a sky-facing normal. The reverse side
  // transmits light too, so keep its normal up instead of pointing it
  // down into the ground whenever the camera passes behind the blade.
  const patch=mat.onBeforeCompile;
  mat.onBeforeCompile=shader=>{
    patch.call(mat,shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\nif (!gl_FrontFacing) normal = -normal;');
  };
  mat.customProgramCacheKey=()=>'wyrm-grass';
  return mat;
}
function flowerGeo() {
  const stem = new T.CylinderGeometry(.009,.015,.255,4,1,true).translate(0,.12,0);
  const parts = [prep(stem,rgb(0x66904a))];
  const leaves=[];
  for(let j=0;j<3;j++) frond(leaves,0,.096+j*.021,0,j*2.25,.12,.048,-.032,.047);
  parts.push(fronds(leaves,rgb(0x7ba84b)));
  for(let k=0;k<6;k++) {
    const pe=new T.CircleGeometry(.061,6).scale(.73,1,1).translate(0,.063,0);
    pe.rotateX(-1.12 + .13*(k%2));pe.rotateY(k*TAU/6);pe.translate(0,.248,0);
    parts.push(prep(pe,y=>mixc(rgb(0xefa899),[1,1,1],smooth(.245,.306,y))));
  }
  const eye=new T.IcosahedronGeometry(.032,0).translate(0,.27,0);
  parts.push(prep(eye,[1,.73,.28]));
  return mergeGeometries(parts);
}
function mushGeo() {
  const stem=taperTube(new T.CatmullRomCurve3([new T.Vector3(0,0,0),new T.Vector3(-.04,.15,0),new T.Vector3(0,.36,0)]),5,.044,.026,6);
  const cap = new T.LatheGeometry([[.003,.342],[.17,.28],[.207,.302],[.147,.4],[.081,.476],[0,.486]].map(v=>new T.Vector2(...v)),16);
  const na = cap.attributes.position;
  for(let i=0;i<na.count;i++) {
    const a=Math.atan2(na.getX(i),na.getZ(i)), w=Math.cos(8*a);
    na.setY(i,na.getY(i)+w*.012*smooth(.45,.29,na.getY(i)));
  }
  const white = rgb(0xd6fff6), teal = rgb(0x0a6b71);
  const g1=prep(stem,rgb(0xa4c9cb)), g2=prep(cap,(y,x,z,ny)=>mixc(white,teal,smooth(.27,.45,y)),y=>mixc([.08,.99,.75],[.01,.14,.23],smooth(.295,.46,y)));
  return mergeGeometries([g1,g2]);
}
function stoneGeo(v) {
  const g=new T.DodecahedronGeometry(.56,0);
  jiggle(g,.14,v+3); g.scale(1,.77,.92);
  const moss=rgb(0x538258),stone=rgb(0x968690),shade=rgb(0x463954);
  const rock=prep(g,(y,x,z,ny)=>ny>.4?mixc(stone,moss,smooth(.11,.32,y)):mixc(shade,stone,clamp(y+.26,0,1)));
  const scree = [rock];
  for(let i=0;i<3;i++){
    const a = i*2.4, r=.41+.11*i;
    scree.push(prep(new T.IcosahedronGeometry(.22-.041*i,0).scale(1,.81,1.31).translate(Math.sin(a)*r,.03,Math.cos(a)*r),i?stone:shade));
  }
  return mergeGeometries(scree);
}

function floraGeo(kind, v, pal) {
  var key = kind + v + (pal ? pal.join('') : '');
  if (FLORA[key]) return FLORA[key];
  var g = kind === 'pine' ? pineGeo(v) : kind === 'broad' ? broadGeo(v, pal) : kind === 'bush' ? bushGeo(v, pal) : kind === 'flower' ? flowerGeo() : kind === 'grass' ? grassGeo() : kind === 'mush' ? mushGeo() : stoneGeo(v);
  return (FLORA[key] = g);
}
export { floraGeo };
export var CANOPIES = [[0x2d5e3c, 0x7fae58], [0x3a5e2c, 0xa8b850], [0x8a3f6a, 0xffa8c8], [0x5a3a62, 0xd8a8d0], [0x7a4a24, 0xf0b860]];

function instanced(geo, mat, list, castShadow) {
  var im = new T.InstancedMesh(geo, mat, Math.max(1, list.length));
  var m4 = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), col = new T.Color();
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    e.set(it.rx || 0, it.ry || 0, it.rz || 0); q.setFromEuler(e);
    m4.compose(new T.Vector3(it.x, it.y, it.z), q, new T.Vector3(it.s, it.sy || it.s, it.s));
    im.setMatrixAt(i, m4);
    col.setRGB(it.c || 1, it.c || 1, it.c || 1); if (it.tint) col.multiply(it.tint);
    im.setColorAt(i, col);
  }
  im.count = list.length;
  im.castShadow = castShadow !== false; im.receiveShadow = true;
  im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
  return im;
}

/* Clothe an isle: groves where the noise gathers them, meadow grass everywhere else, stones,
 * bushes, flowers and a few glowcaps near the lip. */
export function dressIsle(I, o) {
  o = o || {};
  var r = rng(o.seed || 11), R = I.radius, avoid = o.avoid || [];
  var grove = makeNoise((o.seed || 11) + 5);
  var nTrees = o.trees == null ? 60 : o.trees;
  function free(x, z, pad) {
    if (I.lake && Math.hypot(x - I.lake.x, z - I.lake.z) < I.lake.r * 1.2 + pad) return false;
    if (I.stream && I.streamDist(x, z) < I.stream.w * 1.6 + pad) return false;
    if (I.pathDist && I.pathDist(x, z) < 0.9 + pad) return false;
    for (var i = 0; i < avoid.length; i++) if (Math.hypot(x - avoid[i].x, z - avoid[i].z) < (avoid[i].r || 2.5) + pad) return false;
    var a = Math.atan2(z, x), rr = Math.hypot(x, z) / (R * I.edgeK(a));
    return rr < 0.93;
  }
  var pines = [[], [], []], broads = {}, bushes = [], grass = [], stones = [], mush = [];
  var canopies = o.canopies || [0, 0, 1, 2, 3, 4];
  var tries = 0;
  for (var placed = 0; placed < nTrees && tries < nTrees * 30; tries++) {
    var a = r() * TAU, d = Math.sqrt(r()) * R * 0.9, x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (grove(x * 0.09 + 3, z * 0.09, 3) < 0.5 - r() * 0.12) continue;
    if (!free(x, z, 0.8)) continue;
    var y = I.groundAt(x, z) - 0.08, s = (0.6 + r() * 0.75) * (typeof o.treeScale==='function' ? o.treeScale(x,z) : o.treeScale || 1);
    if (r() < (o.pineShare == null ? 0.6 : o.pineShare)) pines[Math.floor(r() * 3)].push({ x: x, y: y, z: z, s: s, ry: r() * TAU, c: 0.85 + r() * 0.3 });
    else { var cp = canopies[Math.floor(r() * canopies.length)], v = Math.floor(r() * 2); (broads[cp + '_' + v] = broads[cp + '_' + v] || []).push({ x: x, y: y, z: z, s: s * 0.95, ry: r() * TAU, c: 0.85 + r() * 0.3 }); }
    placed++;
  }
  var nBush = o.bushes == null ? Math.round(nTrees * 0.6) : o.bushes;
  for (var i = 0, t2 = 0; i < nBush && t2 < nBush * 20; t2++) {
    a = r() * TAU; d = Math.sqrt(r()) * R * 0.9; x = Math.cos(a) * d; z = Math.sin(a) * d;
    if (!free(x, z, 0.3)) continue;
    bushes.push({ x: x, y: I.groundAt(x, z) - 0.05, z: z, s: 0.7 + r() * 0.8, ry: r() * TAU, c: 0.8 + r() * 0.35 }); i++;
  }
  var thin = lightTier() ? 0.5 : 1;
  var nGrass = Math.round((o.grass == null ? R * R * 5 : o.grass) * thin);
  for (i = 0, t2 = 0; i < nGrass && t2 < nGrass * 6; t2++) {
    a = r() * TAU; d = Math.sqrt(r()) * R * 0.95; x = Math.cos(a) * d; z = Math.sin(a) * d;
    if (I.lake && Math.hypot(x - I.lake.x, z - I.lake.z) < I.lake.r * 0.98) continue;
    if (Math.hypot(x, z) > R * I.edgeK(Math.atan2(z, x)) * 0.985) continue;
    if (I.pathDist && I.pathDist(x, z) < 0.55) continue;
    // Short, trodden grass under feet and foundations. Keep the random
    // sequence identical so thinning it never rearranges the whole meadow.
    const tuft={ x, y:I.groundAt(x,z)-.03, z, s:.7+r()*.9, ry:r()*TAU, c:.75+r()*.5 };
    // Leave reeds along the banks without sprouting through the stream.
    let trim=I.stream ? smooth(.56,1.14,I.streamDist(x,z)/I.stream.w) : 1;
    for (const p of avoid) {
      const radius=Math.min(2.5,p.r||2.5);
      const dist2=(x-p.x)**2+(z-p.z)**2;
      if (dist2<radius*radius) trim=Math.min(trim,smooth(.27,.97,dist2/(radius*radius)));
    }
    tuft.s*=trim;
    if (tuft.s>.18) grass.push(tuft);
    i++;
  }
  var nStone = o.rocks == null ? 16 : o.rocks;
  for (i = 0, t2 = 0; i < nStone && t2 < nStone * 20; t2++) {
    a = r() * TAU; d = Math.sqrt(r()) * R * 0.92; x = Math.cos(a) * d; z = Math.sin(a) * d;
    if (!free(x, z, 0)) continue;
    stones.push({ x: x, y: I.groundAt(x, z) - 0.1, z: z, s: 0.5 + r() * 1.3, ry: r() * TAU, rx: (r() - 0.5) * 0.3, c: 0.85 + r() * 0.25 }); i++;
  }
  // Small outcrops break the two straight banks below the Hold's lake.
  // Use the existing stone batch and keep every other plant in place.
  if (I.water?.material.uniforms.wakeAt) {
    const {ax,az,bx,bz,w,ang}=I.stream;
    const pebbles=rng((o.seed || 11)+801);
    for (const sign of [-1,1]) {
      for (let j=0; j<6; j++) {
        const t=.5+(j+pebbles())*.073;
        const edge=sign*w*(.53+pebbles()*.26);
        const x=lerp(ax,bx,t)-Math.sin(ang)*edge, z=lerp(az,bz,t)+Math.cos(ang)*edge;
        const s=.26+pebbles()*.56;
        stones.push({x,z,y:I.groundAt(x,z)-s*.07,s,sy:s*.79,ry:pebbles()*TAU,c:.85});
      }
    }
  }
  var nMush = o.glowcaps == null ? 10 : o.glowcaps;
  for (i = 0, t2 = 0; i < nMush && t2 < nMush * 30; t2++) {
    a = r() * TAU; d = R * (0.6 + r() * 0.3); x = Math.cos(a) * d; z = Math.sin(a) * d;
    if (!free(x, z, 0)) continue;
    var n0 = 2 + Math.floor(r() * 3);
    for (var j = 0; j < n0; j++) { var mx = x + (r() - 0.5) * 0.9, mz = z + (r() - 0.5) * 0.9; mush.push({ x: mx, y: I.groundAt(mx, mz) - 0.02, z: mz, s: 0.6 + r() * 0.9, ry: r() * TAU, c: 1 }); }
    i++;
  }
  var tree = M(null, { vc: true, r: 0.85, ds: true, sway: 0.35, rim: 1.1, grain: { scale: 2.2, amt: 0.18 } });
  pines.forEach(function (list, v) { if (list.length) I.group.add(instanced(floraGeo('pine', v), tree, list)); });
  // The same branches can carry leaves of different colours. Keep their
  // placement independent of when the current island's identity arrives.
  const groves=Object.keys(broads).map(k=>{
    const [hue,v]=k.split('_').map(Number);
    const shape=region=>floraGeo('broad',v,CANOPIES[region ? region.canopies[hue%region.canopies.length] : hue]);
    const trees=instanced(shape(o.meadow),tree,broads[k]);
    I.group.add(trees);
    return { trees, shape };
  });
  if (bushes.length) I.group.add(instanced(floraGeo('bush', 0, CANOPIES[0]), M(null, { vc: true, r: 0.9, ds: true, sway: 0.2 }), bushes));
  if (grass.length) I.group.add(instanced(floraGeo('grass'), grassMaterial(), grass, false));
  if (stones.length) I.group.add(instanced(floraGeo('stone', 0), M(null, { vc: true, r: 0.95 }), stones));
  if (mush.length) I.group.add(instanced(floraGeo('mush'), M(null, { vc: true, glow: true, r: 0.6 }), mush, false));
  // flowers: small five-petalled heads on stems, in clumps where the meadow is open
  var nF = Math.round((o.flowers == null ? R * R * 0.5 : o.flowers) * thin), fl = [], fcol = o.petals || [0xffe3f0, 0xffc76a, 0xc9a0ff, 0xffffff, 0xff8fb1, 0x9fd8ff];
  for (i = 0, t2 = 0; i < nF && t2 < nF * 12; t2++) {
    a = r() * TAU; d = Math.sqrt(r()) * R * 0.9; x = Math.cos(a) * d; z = Math.sin(a) * d;
    if (!free(x, z, 0.2) || grove(x * 0.2, z * 0.2, 2) < 0.42) continue;
    var petal = Math.floor(r() * fcol.length), tint = new T.Color(fcol[petal]), nn = 3 + Math.floor(r() * 4);
    for (j = 0; j < nn; j++) { var fx = x + (r() - 0.5) * 1.1, fz = z + (r() - 0.5) * 1.1; fl.push({ x: fx, y: I.groundAt(fx, fz) - 0.02, z: fz, s: 0.8 + r() * 0.6, ry: r() * TAU, rx: (r() - 0.5) * 0.3, c: 0.9 + r() * 0.2, tint, petal }); }
    i++;
  }
  const flowers=fl.length ? instanced(floraGeo('flower'), M(null, { vc: true, ds: true, r: 0.7, sway: 1.0, rim: 0.5, e: 0x2a2030, ei: 0.25 }), fl, false) : null;
  if (flowers) I.group.add(flowers);
  if (o.seasonal) {
    const petals=Uint8Array.from(fl,it=>it.petal);
    const brightness=Float64Array.from(fl,it=>it.c);
    const tint=new T.Color();
    I.tintGroves=region=>{
      for (const {trees,shape} of groves) {
        const next=shape(region);
        if (trees.geometry===next) continue;
        trees.geometry.dispose();
        trees.geometry=next;
      }
      if (!flowers) return;
      const hues=region?.petals || fcol;
      petals.forEach((p,i)=>flowers.setColorAt(i,tint.setHex(hues[p%hues.length]).multiplyScalar(brightness[i])));
      flowers.instanceColor.needsUpdate=true;
    };
    if (o.meadow) I.tintGroves(o.meadow);
  }
}

/* -------------------------------------------------------------- the keep */
/* The warden's keep: a ring of curtain wall with round towers, a tall keep with a flared
 * copper roof gone green, lit windows, gold finials and banners in the wind. */
export function keep(o) {
  o = o || {};
  var g = new T.Group(), r = rng(o.seed || 5);
  var stoneA = rgb(0xc8b8b0), stoneB = rgb(0x9a8a94), stoneC = rgb(0x6e6278);
  var stonePaint = function (yy, xx, zz, ny) { var n = Math.sin(xx * 3.1 + zz * 2.3) * Math.sin(yy * 4.2) * 0.5 + 0.5; var c = mixc(stoneB, stoneA, n * 0.7 + clamp(yy / 10, 0, 1) * 0.3); return ny > 0.7 ? mixc(c, stoneC, 0.15) : c; };
  var roofA = rgb(0x1c3047), roofB = rgb(0x378392);
  var parts = [], roofs = [], gold = [], windows = [];
  function tower(x, z, rad, hgt, roofH, flare) {
    const lead = rgb(0x36364f), ashlar = rgb(0x827785), gilt = rgb(0xcd9046);
    const sides = rad > 1 ? 20 : 14;
    function collar(y, h, top, bottom, color) {
      parts.push(prep(new T.CylinderGeometry(rad*top, rad*bottom, h, sides).translate(x,y,z), color));
    }
    collar(hgt/2,hgt,.94,1,stonePaint);
    collar(.2,.42,1.065,1.18,stoneC);
    collar(.48,.14,1,1.07,ashlar);
    // The heads of the corbels carry the wall walk. Leave a shadow line under each lip.
    collar(hgt-.34,.11,1.02,.95,ashlar);
    collar(hgt+.005,.16,1.13,1.03,stoneC);
    collar(hgt+.21,.34,1.13,1.14,stonePaint);
    collar(hgt+.41,.11,1.18,1.11,stoneA);
    for (let j=0; j<sides; j++) {
      const a = TAU * j / sides;
      const block=new T.BoxGeometry(rad*.225,.29,rad*.15);
      parts.push(prep(at(block,x+Math.cos(a)*rad*1.01,hgt-.16,z+Math.sin(a)*rad*1.01,0,-a,-.27),stonePaint));
      const merlon=new T.BoxGeometry(rad*.165,.255,rad*2.78/sides);
      parts.push(prep(at(merlon,x+Math.cos(a)*rad*1.093,hgt+.54,z+Math.sin(a)*rad*1.093,0,-a,0),stoneA));
    }
    // A narrow gallery separates the eaves from the battlements.
    collar(hgt+.60,.54,.865,.87,stonePaint);
    collar(hgt+.85,.09,1.17,.91,lead);
    collar(hgt+.91,.048,1.205,1.18,gilt);
    const top=hgt+.94, height=roofH-.59;
    const profile = [];
    for (let k=0;k<=10;k++) {
      const q=k/10;
      profile.push(new T.Vector2(Math.max(.018,rad*(1.2*Math.pow(1-q,1.22)-flare*Math.sin(q*Math.PI)*.4)), q*height));
    }
    const roof=new T.LatheGeometry(profile,sides).translate(x,top,z);
    roofs.push(prep(roof,y=>mixc(roofA,roofB,smooth(top,top+height,y))));
    if(rad>.7) for (let j=0; j<sides; j+=2) {
      const a=TAU*j/sides;
      const seam=profile.map(p=>new T.Vector3(x+Math.cos(a)*p.x,top+p.y,z+Math.sin(a)*p.x));
      gold.push(prep(taperTube(new T.CatmullRomCurve3(seam),8,.024,.012,4),gilt));
    }
    const tipY = top + height;
    gold.push(prep(new T.ConeGeometry(.058,.74,6).translate(x,tipY+.23,z),gilt),
      prep(new T.IcosahedronGeometry(.11,1).translate(x,tipY+.05,z),rgb(0xffdd85)));
    // Lancet windows sit proud of the tapered wall. Stone surrounds, recessed
    // black tracery and the slit of warm light all share the tower's angle.
    const rows = Math.max(1,Math.floor((hgt-1.1)/1.74)), around=sides/2;
    for (let y=0;y<rows;y++) for(let j=0;j<around;j++) {
      const a = TAU*(j+.5)/around, wy=hgt-1.08-y*1.58;
      const d=rad*(1-.06*wy/hgt);
      function local(geo, off=0, dy=0) {
        return geo.translate(0,0,d+off).rotateY(a).translate(x,wy+dy,z);
      }
      const w = Math.min(rad*.32,.283);
      parts.push(prep(local(new T.BoxGeometry(w,.572,.082)),lead),
        prep(local(new T.BoxGeometry(w+.117,.084,.156),0,-.303),ashlar),
        prep(local(new T.ConeGeometry(w*.77,.187,4),0,.347),stoneA));
      if((j+y)%3!==1) windows.push(local(new T.PlaneGeometry(w*.56,.392),.056).toNonIndexed());
    }
    return { x:x,z:z,top:tipY };
  }
  var main = tower(0, 0, 1.55, 8.5, 4.6, 0.25);
  tower(1.9, 1.2, 0.9, 5.6, 2.6, 0.2);
  tower(-1.7, 1.5, 0.8, 4.8, 2.3, 0.2);
  tower(-0.4, -1.9, 0.75, 6.4, 2.5, 0.2);
  // curtain wall: segments with merlons between five round towers
  var WR = o.wall || 4.6, nT = 5, towers = [];
  for (var i = 0; i < nT; i++) { var a = i / nT * TAU + 0.3; towers.push(tower(Math.cos(a) * WR, Math.sin(a) * WR, 0.62, 3.3, 1.6, 0.15)); }
  for (i = 0; i < nT; i++) {
    var A = towers[i], B = towers[(i + 1) % nT], mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, len = Math.hypot(B.x - A.x, B.z - A.z), ang = Math.atan2(B.z - A.z, B.x - A.x);
    var wall = new T.BoxGeometry(len, 2.3, 0.55); at(wall, mx, 1.15, mz, 0, -ang, 0); parts.push(prep(wall, stonePaint));
    var walk = new T.BoxGeometry(len, 0.18, 0.8); at(walk, mx, 2.35, mz, 0, -ang, 0); parts.push(prep(walk, stonePaint));
    var nm = Math.floor(len / 0.6);
    for (var m = 0; m < nm; m++) {
      var k = (m + 0.5) / nm - 0.5, merl = new T.BoxGeometry(0.32, 0.38, 0.22);
      at(merl, mx + Math.cos(ang) * k * len + Math.sin(ang) * 0.3, 2.62, mz + Math.sin(ang) * k * len - Math.cos(ang) * 0.3, 0, -ang, 0); parts.push(prep(merl, stonePaint));
    }
  }
  // the gate arch facing out
  const ga=.3+TAU/nT*.5, gateR=WR*Math.cos(Math.PI/nT)+.32;
  const iron=rgb(0x292439), doors=rgb(0x7e462d), trim=rgb(0xf0bb67);
  function gatePart(geo,dx,y,z,col) {
    parts.push(prep(geo.translate(dx,y,gateR+z).rotateY(Math.PI/2-ga),col));
  }
  // Sandstone voussoirs keyed into a pair of piers, above a timber gate.
  for(const s of [-1,1]) {
    gatePart(new T.BoxGeometry(.29,1.55,.5),s*.881,.72,.06,stonePaint);
    gatePart(new T.BoxGeometry(.39,.14,.55),s*.881,1.4,.069,stoneA);
    gatePart(new T.BoxGeometry(.45,.33,.61),s*.881,.19,.07,stoneC);
  }
  for(let i=0;i<13;i++){
    const a=(i+.5)*Math.PI/13;
    gatePart(new T.BoxGeometry(.32,.20,.46).rotateZ(a),.876*Math.cos(a),1.39+.876*Math.sin(a),.047,i===6?trim:i%2?stoneB:stoneA);
  }
  gatePart(new T.BoxGeometry(1.56,1.42,.19),0,.7,.025,iron);
  gatePart(new T.CircleGeometry(.76,20,0,Math.PI),0,1.38,.127,iron);
  for(let j=0;j<10;j++){
    const x=(j-4.5)*.14, h=1.34+Math.sqrt(.515-x*x);
    gatePart(new T.BoxGeometry(.127,h,.08),x,h/2,.146,doors);
  }
  for(const s of [-1,1]) {
    for(let j=0;j<3;j++) gatePart(new T.BoxGeometry(.61,.07,.064),s*.363,.35+j*.54,.206,iron);
    gatePart(new T.TorusGeometry(.078,.022,5,12),.144*s,.87,.245,trim);
  }
  for(let j=0;j<4;j++) gatePart(new T.BoxGeometry(1.86+j*.12,.135,.27),0,.11-j*.093,.39+j*.26,stoneB);
  var base = new T.CylinderGeometry(WR * 1.1, WR * 1.2, 0.8, 16); base.translate(0, -0.3, 0); parts.push(prep(base, stonePaint));

  var stoneM = new T.Mesh(mergeGeometries(parts), M(null, { vc: true, r: 0.88, rim: 1.0, grain: { scale: 2.6, amt: 0.16 }, masonry: { h: 0.27, w: 0.52, amt: 0.45 } }));
  var roofM = new T.Mesh(mergeGeometries(roofs), M(null, { vc: true, r: 0.55, m: 0.25, rim: 1.2, ds: true, grain: { scale: 3.5, amt: 0.14 }, masonry: { h: 0.16, w: 0.24, amt: 0.5 } }));
  var goldM = new T.Mesh(mergeGeometries(gold), M(null, { vc: true, r: 0.31, m: 0.85, grain:{scale:18, amt:.1}, e: 0x5a4010, ei: 0.4 }));
  [stoneM, roofM, goldM].forEach(function (m) { m.castShadow = true; m.receiveShadow = true; g.add(m); });
  var winM = new T.Mesh(mergeGeometries(windows), G(0xffb860, { i: 3.2, ds: true }));
  g.add(winM);
  // banners
  var bmat = new T.ShaderMaterial({
    side: T.DoubleSide, fog: true,
    uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { c: { value: new T.Color(0x8a2238) }, trim: { value: new T.Color(0xe8c872) } }]),
    vertexShader: 'uniform float uTime, breeze; varying vec2 vUv;\n#include <fog_pars_vertex>\nvoid main(){ vUv = uv; vec3 p = position; float k = uv.x; p.z += sin(uTime * 3.0 + k * 5.0 + position.y) * 0.25 * k * breeze; p.y += sin(uTime * 2.0 + k * 4.0) * 0.06 * k * breeze; vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}',
    fragmentShader: 'uniform vec3 c; uniform vec3 trim; varying vec2 vUv;\n#include <fog_pars_fragment>\nvoid main(){ vec3 col = c * (0.75 + 0.25 * vUv.y); if (vUv.y < 0.1 || vUv.y > 0.9) col = trim; float sig = 1.0 - smoothstep(0.1, 0.12, length(vUv - vec2(0.45, 0.5)) ); col = mix(col, trim * 1.2, sig); if (vUv.x > 0.85 && abs(vUv.y - 0.5) < (vUv.x - 0.85) * 3.3) discard; gl_FragColor = vec4(col, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n#include <fog_fragment>\n}'
  });
  bmat.uniforms.uTime = U.uTime;
  bmat.uniforms.breeze = U.uWind;
  [[main.x, main.z, main.top + 0.2, 1.9], [1.9, 1.2, 5.6 + 0.35 + 2.6 + 0.2, 1.2], [-0.4, -1.9, 6.4 + 0.35 + 2.5 + 0.2, 1.2]].forEach(function (b, i) {
    var pole = new T.Mesh(new T.CylinderGeometry(0.03, 0.03, 1.4, 4), M(0xe8c872, { m: 0.8, r: 0.3 })); pole.position.set(b[0], b[2] + 0.3, b[1]); g.add(pole);
    var fl = new T.Mesh(new T.PlaneGeometry(b[3], b[3] * 0.45, 12, 3).translate(b[3] / 2, 0, 0), bmat); fl.position.set(b[0], b[2] + 0.7, b[1]); fl.rotation.y = 0.6 + i; g.add(fl);
  });
  var beacon = glowSprite(0xffd27a, 6, 0.9, 2.2); beacon.position.set(0, main.top + 1.8, 0); g.add(beacon);
  g.userData.beacon = beacon; g.userData.top = main.top;
  return g;
}

/* ------------------------------------------------------------- the hamlet */
/* Cottages with lit windows and smoking chimneys, set on the meadow. spots: [{ x, z, ry, s }] */
export function hamlet(I, spots, o) {
  o = o || {};
  var parts = [], roofParts = [], wins = [], chimneys = [], r = rng(o.seed || 13);
  const cottages=[];
  var plaster = rgb(0xe6d6bc), plaster2 = rgb(0xcbb89a), timber = rgb(0x4a3326), roofs = [rgb(0x2d6b62), rgb(0x8a4a3a), rgb(0x5a4a6a), rgb(0xb08a4a)];
  spots.forEach(function (p, i) {
    const first=[parts.length,roofParts.length,wins.length];
    var w = 1.4 + r() * 0.6, d = 1.1 + r() * 0.4, h = 0.9 + r() * 0.4, s = p.s || 1, roofC = roofs[Math.floor(r() * roofs.length)];
    const turn=p.ry ?? r()*TAU, cos=Math.cos(turn), sin=Math.sin(turn);
    const ground=(x,z)=>I.groundAt(p.x+s*(x*cos+z*sin),p.z+s*(z*cos-x*sin));
    (I.thresholds ||= []).push({
      x:p.x+s*((d*.5+.34)*sin-w*.215*cos),
      z:p.z+s*((d*.5+.34)*cos+w*.215*sin)
    });
    // A level sill over a retaining wall. Measure the low side as well
    // as the high side, including the front step and the four corners.
    let low=ground(0,0), high=low;
    for (const sign of [-1,1]) for (let j=-4;j<=4;j++) {
      const u=ground(sign*(w+.08)/2,j*(d+.09)/8);
      const v=ground(j*(w+.08)/8,sign*(d+.09)/2);
      low=Math.min(low,u,v); high=Math.max(high,u,v);
    }
    const y0=high-.105*s;
    var m = new T.Matrix4().compose(new T.Vector3(p.x, y0, p.z), new T.Quaternion().setFromEuler(new T.Euler(0, turn, 0)), new T.Vector3(s, s, s));
    const rise = .72 + r()*.29, pitch = Math.atan2(rise,w/2), chestnut = rgb(0x864529);
    const stone = rgb(0x79707a);
    function wood(geo,col=timber) { parts.push(prep(geo,col).applyMatrix4(m)); }
    function beam(X,Y,Z,x,y,z,a=0,col=timber) {
      wood(new T.BoxGeometry(X,Y,Z).rotateZ(a).translate(x,y,z),col);
    }
    const depth=Math.max(.36,(y0-low)/s+.15);
    beam(w+.056,depth+.145,d+.062,0,(.145-depth)/2,0,0,rgb(0x3e3744));
    // Stagger the joints on exposed walls. Reuse the cottage batch.
    const courses=Math.ceil((depth+.14)/.195);
    for (let j=0;j<courses;j++) {
      const cy=.14-(j+.5)*.195;
      for (const sign of [-1,1]) for (const side of [false,true]) {
        const run=side ? d+.04 : w+.09;
        const n=Math.round(run/.43)+(j%2);
        for (let b=0;b<n;b++) {
          const shift=run*((b+.5)/n-.5);
          const x=side ? sign*(w+.06)/2 : shift, z=side ? shift : sign*(d+.064)/2;
          if (y0+s*(cy+.22)<ground(x,z)) continue;
          const c=mixc(rgb(0x52495a),rgb(0xa09593),.46+.24*Math.sin(4.1*b+j+sign*3));
          beam(side ? .036 : run/n-.013,.18,side ? run/n-.013 : .044,x,cy,z,0,c);
        }
      }
    }
    beam(w,h-.09,d,0,h*.5+.05,0,0,mixc(plaster,plaster2,i%3*.35));
    beam(w+.09,.094,d+.11,0,h,0);
    beam(w+.105,.066,d+.111,0,.16,0);
    const gable = new T.Shape();
    gable.moveTo(-w/2,0); gable.lineTo(0,rise); gable.lineTo(w/2,0); gable.closePath();
    wood(new T.ExtrudeGeometry(gable,{depth:d,bevelEnabled:false}).translate(0,h,-d/2),plaster);
    for (const sign of [-1,1]) {
      const z=sign*d/2;
      for (const sx of [-1,1]) {
        beam(.094,h,.1,sx*w/2,h/2,z);
        beam(.053,rise*.6,.061,sx*w*.2,h+rise*.29,z);
        beam(.06,Math.hypot(w*.31,rise*.58),.07,sx*w*.156,h+rise*.3,z+.009*sign,sx*Math.atan2(w*.31,rise*.58));
      }
      beam(.09,rise,.082,0,h+rise/2,z);
      beam(.08,h,.07,0,h/2,z);
      const side = new T.BoxGeometry(Math.hypot(w/2,rise)+.264,.118,d+.368);
      side.translate(sign*(Math.hypot(w/2,rise)/2+.114),0,0).rotateZ(-sign*pitch).translate(0,h+rise+.048,0);
      roofParts.push(prep(side,y=>mixc(roofC,[.8,.5,.2],.096*smooth(h,h+rise,y))).applyMatrix4(m));
      for(const end of [-1,1]) {
        const run=w/2+.15;
        beam(Math.hypot(run,run*Math.tan(pitch)),.103,.088,sign*run*.5,h+rise-.037-run*Math.tan(pitch)*.5,end*(d*.5+.139),-sign*pitch);
      }
    }
    beam(.15,.098,d+.408,0,h+rise+.1,0,0,chestnut);
    const cx=w*.275;
    beam(.231,rise*.88,.25,cx,h+rise*.72,-.19,0,stone);
    beam(.298,.09,.302,cx,h+rise*1.16,-.19,0,chestnut);
    beam(.15,.025,.156,cx,h+rise*1.16+.046,-.19);
    chimneys.push(new T.Vector3(cx,h+rise*1.16+.058,-.19).applyMatrix4(m));
    const dx=-w*.215;
    beam(.405,.76,.099,dx,.452,d*.5);
    beam(.28,.65,.05,dx,.442,d*.5+.04,0,chestnut);
    for (let step=0;step<6;step++) {
      const z=d*.5+.135+step*.185, top=.14-step*.15;
      const bottom=(Math.min(ground(dx-.29,z+.14),ground(dx,z+.14),ground(dx+.29,z+.14))-y0)/s-.08;
      if (step && bottom>top-.10) break;
      const height=Math.max(.145,top-bottom);
      beam(.58,height,.3,dx,top-height*.5,z,0,stone);
    }
    wood(new T.IcosahedronGeometry(.029).translate(dx+.085,.427,d*.5+.085),rgb(0xe99232));
    for (const [x,z,a] of [[w*.22,d/2,0],[w/2,0,Math.PI/2],[-w/2,0,-Math.PI/2],[-w*.22,-d/2,Math.PI],[w*.22,-d/2,Math.PI]]) {
      const local=(geo,xx,yy,zz)=>geo.translate(xx,yy,zz).rotateY(a).translate(x,h*.525,z);
      wood(local(new T.BoxGeometry(.333,.411,.081),0,0,0));
      wins.push(local(new T.PlaneGeometry(.245,.315),0,0,.046).toNonIndexed().applyMatrix4(m));
      wood(local(new T.BoxGeometry(.027,.321,.026),0,0,.058));
      wood(local(new T.BoxGeometry(.254,.031,.026),0,.031,.058));
      wood(local(new T.BoxGeometry(.425,.049,.14),0,-.194,.031));
      for(const sx of [-1,1]) wood(local(new T.BoxGeometry(.103,.349,.063),sx*.211,0,.021),chestnut);
    }
    if (o.clearView) {
      const height=(h+rise*1.23+depth)*s*.5;
      cottages.push({
        center:new T.Vector3(p.x,y0-depth*s+height,p.z),width:s*Math.hypot(w+.36,d+.36)*.5,height,
        counts:[parts,roofParts,wins].map((list,n)=>list.slice(first[n]).reduce((sum,g)=>sum+g.attributes.position.count,0)),
        hidden:false,
        smoke:{center:chimneys[i].clone().add(new T.Vector3(.55,1.68,0)),width:.81,height:1.8,hidden:false}
      });
    }
  });
  var g = new T.Group();
  var houses = new T.Mesh(mergeGeometries(parts), M(null, { vc: true, r: 0.85, rim: 1.0, exposed:true, grain: { scale: 3.0, amt: 0.16 } })); houses.castShadow = true; houses.receiveShadow = true; g.add(houses);
  // roofs laid in rows of shingles
  var tiledRoofs = new T.Mesh(mergeGeometries(roofParts), M(null, { vc: true, r: 0.8, rim: 1.0, grain: { scale: 4.0, amt: 0.14 }, masonry: { h: 0.1, w: 0.2, amt: 0.55, all: true } })); tiledRoofs.castShadow = true; tiledRoofs.receiveShadow = true; g.add(tiledRoofs);
  wins.forEach(function (w) { w.deleteAttribute('uv'); });
  g.add(new T.Mesh(mergeGeometries(wins), G(0xffb860, { i: 2.6, ds: true })));
  // chimney smoke: soft puffs that rise, drift and thin
  var N = chimneys.length * 14, pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (var i = 0; i < N; i++) { var c = chimneys[Math.floor(i / 14)]; pos[i * 3] = c.x; pos[i * 3 + 1] = c.y; pos[i * 3 + 2] = c.z; seed[i] = (i % 14) / 14 + r() * 0.05; }
  var sg = new T.BufferGeometry(); sg.setAttribute('position', new T.BufferAttribute(pos, 3)); sg.setAttribute('seed', new T.BufferAttribute(seed, 1));
  var sm = new T.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { time: U.uTime, breeze:U.uWind, pr: { value: Math.min(window.devicePixelRatio || 1, 2) }, col: { value: new T.Color(o.smoke || 0xb8aec8) } },
    vertexShader: 'attribute float seed; uniform float time, breeze; uniform float pr; varying float vA; void main(){ float k = fract(time * 0.12 + seed); vec3 p = position + vec3(sin(time * 0.6 + seed * 9.0) * 0.4 * k + k * 1.2 * breeze, k * 4.0, cos(time * 0.5 + seed * 7.0) * 0.3 * k); vA = smoothstep(0.0, 0.1, k) * (1.0 - k); vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_PointSize = (14.0 + k * 60.0) * pr * (10.0 / -mv.z); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 col; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float a = (1.0 - smoothstep(0.1, 0.5, d)) * vA * 0.35; gl_FragColor = vec4(col, a); }'
  });
  var smoke = new T.Points(sg, sm); smoke.frustumCulled = false; g.add(smoke);
  if (o.clearView) {
    // A cottage, its roof, windows and chimney plume stay in four shared
    // batches. Rebuild only the index lists when a sight line changes.
    const batches=g.children.map(child=>child.geometry);
    for (const geo of batches) {
      const indices=new Uint16Array(geo.attributes.position.count);
      for (let i=0;i<indices.length;i++) indices[i]=i;
      geo.setIndex(new T.BufferAttribute(indices,1).setUsage(T.DynamicDrawUsage));
    }
    I.cottages=cottages;
    I.showCottages=()=>{
      batches.forEach((geo,part)=>{
        let first=0,n=0;
        for (const house of cottages) {
          const count=part===3 ? 14 : house.counts[part];
          if (!house.hidden && !(part===3 && house.smoke.hidden)) {
            for (let i=0;i<count;i++) geo.index.array[n++]=first+i;
          }
          first+=count;
        }
        geo.setDrawRange(0,n);
        geo.index.needsUpdate=true;
      });
    };
  }
  return g;
}

// Bake doorway and lantern pools into the meadow once. The whole village
// shares a single interpolated attribute, without one dynamic light per post.
function lamplight(I, posts) {
  const {geometry,material} = I.top;
  const points = [...(I.thresholds || []), ...posts.map(p=>({x:p.x+.47,z:p.z}))];
  for (const p of points) p.y=I.groundAt(p.x,p.z);
  const pos = geometry.attributes.position, power = new Float32Array(pos.count);
  for (let i=0;i<pos.count;i++) {
    const x=pos.getX(i), z=pos.getZ(i);
    for (const p of points) {
      const d2=(p.x-x)**2+(p.z-z)**2+(p.y-pos.getY(i))**2;
      power[i]+=Math.max(0,1-d2/3.8)**3;
    }
  }
  geometry.setAttribute('lamplight',new T.BufferAttribute(power,1));
  const patch=material.onBeforeCompile, key=material.customProgramCacheKey();
  material.customProgramCacheKey=()=>key+'-lamplit';
  material.onBeforeCompile=function(sh) {
    patch.call(this,sh);
    sh.uniforms.dawn=I.dawn;
    sh.uniforms.clock=U.uTime;
    sh.vertexShader='attribute float lamplight; varying float lightPool;\n'+sh.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\nlightPool=lamplight;');
    sh.fragmentShader='uniform vec4 dawn; uniform float clock; varying float lightPool;\n'+sh.fragmentShader.replace(
      '#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      float pool = lightPool * (.93+.07*sin(clock*3.4+vGrainP.z*1.6));
      pool*=smoothstep(.52,.91,inverseTransformDirection(normal,viewMatrix).y);
      totalEmissiveRadiance += vec3(.68,.265,.055)*pool;
      if (dawn.w>0.) {
        float r=length(vGrainP.xz-dawn.xy)-dawn.z;
        totalEmissiveRadiance += vec3(1.15,.54,.10)*dawn.w*exp(-r*r*.94);
      }
      // Shallow puddles linger in the hollows after a shower.
      if (uWet>.02) {
        float low=1.-smoothstep(.73,1.45,vGrainP.y);
        float puddle=low*smoothstep(.61,.72,gn3(vGrainP*1.48))*uWet;
        roughnessFactor=mix(roughnessFactor,.16,puddle);
        diffuseColor.rgb=mix(diffuseColor.rgb,uHorizon*.42,.35*puddle);
      }
    `);
  };
}

/* Lantern posts along a path. */
export function lanterns(I, pts, o) {
  I.dawn=I.water?.material.uniforms.dawn || {value:new T.Vector4(0,0,0,0)};
  lamplight(I,pts);
  o = o || {};
  var parts = [], g = new T.Group();
  pts.forEach(function (p) {
    var y0 = I.groundAt(p.x, p.z);
    const iron=rgb(0x2d2231), brass=rgb(0xba7c39);
    function piece(geo,color,glow) {parts.push(prep(geo.translate(p.x,y0,p.z),color,glow));}
    function band(x,y,rt,rb,h,col) { piece(new T.CylinderGeometry(rt,rb,h,8).translate(x,y,0),col); }
    band(0,.79,.045,.058,1.72,iron);
    band(0,.024,.104,.162,.24,iron);
    band(0,.19,.061,.122,.11,brass);
    band(0,1.6,.069,.075,.068,brass);
    band(0,1.77,.002,.084,.28,brass);
    const pts=[[0,1.29],[.11,1.52],[.32,1.644],[.486,1.659],[.535,1.555],[.477,1.52]];
    piece(taperTube(new T.CatmullRomCurve3(pts.map(([x,y])=>new T.Vector3(x,y,0))),12,.039,.017,6),iron);
    const lx=.47;
    piece(new T.TorusGeometry(.06,.014,6,12).translate(lx,1.48,0),brass);
    band(lx,1.39,.04,.188,.125,brass);
    band(lx,1.31,.183,.176,.033,iron);
    band(lx,1.035,.13,.051,.078,brass);
    band(lx,.975,.051,.003,.088,iron);
    piece(new T.CylinderGeometry(.128,.09,.246,8).translate(lx,1.184,0),rgb(0xffc969),rgb(o.color || 0xff9825,2.1));
    for(let j=0;j<8;j++) {
      piece(new T.BoxGeometry(.018,.257,.028).rotateZ(-.171).translate(.112,1.184,0).rotateY(j*TAU/8).translate(lx,0,0),iron);
    }
    var gl=glowSprite(o.color || 0xffad3d,.94,.53,1.75);
    gl.position.set(p.x+lx,y0+1.19,p.z); g.add(gl);
  });
  var m = new T.Mesh(mergeGeometries(parts), M(null, { vc: true, glow: true, r: 0.40, m: 0.62, grain:{scale:20, amt:.13} })); m.castShadow = true; g.add(m);
  return g;
}

/* A wheeling flock of swallows. Each bird banks tangent to its orbit. */
export function flock(n, o = {}) {
  const birds = [], r = rng(o.seed || 51);
  const geo = new T.BufferGeometry(), verts = [], weights = [], faces = [];
  for(const sign of [-1,1]) {
    const offset = weights.length;
    for (const [x,y,z,w] of [
      [0,0,.39], [.086,0,.22], [.39,.04,.26,.32], [.56,.064,.207,.59],
      [.94,0,-.155,1], [.48,0,-.032,.52], [.08,0,-.074], [.163,.04,-.585], [0,0,-.247],
      [0,-.077,.106], [0,.056,.106]
    ]) {
      verts.push(sign*x,y,z);
      weights.push(w || 0);
    }
    for(const index of [1,2,6, 2,5,6, 2,3,5, 3,4,5, 6,7,8, 8,6,9, 9,6,1, 9,1,0, 8,6,10, 10,6,1, 10,1,0]) faces.push(index+offset);
  }
  geo.setAttribute('position',new T.Float32BufferAttribute(verts,3));
  geo.setAttribute('wing',new T.Float32BufferAttribute(weights,1));
  geo.setIndex(faces);
  const mat = new T.ShaderMaterial({
    side:T.DoubleSide,fog:true,
    uniforms:T.UniformsUtils.merge([T.UniformsLib.fog, {col:{value:new T.Color(o.color || 0x241a30)}}]),
    vertexShader:`attribute float wing;
      attribute float phase;
      uniform float uTime;
      #include <fog_pars_vertex>
      void main(){
        vec3 p = position;
        float beat = sin(uTime * 10.3 + phase - wing * .65);
        p.y += wing * (.08 + beat * .58);
        p.x *= 1.0 - .21 * wing * beat * beat;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p,1.);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:`uniform vec3 col;
      #include <fog_pars_fragment>
      void main(){
        gl_FragColor = vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`
  });
  mat.uniforms.uTime=U.uTime;
  const group=new T.InstancedMesh(geo,mat,n);
  group.instanceMatrix.setUsage(T.DynamicDrawUsage);
  group.frustumCulled=false;
  const bird=new T.Object3D(), phase=[];
  bird.scale.setScalar(o.size || .6);
  for(let i=0;i<n;i++) {
    phase.push(r()*TAU);
    birds.push({a:r()*TAU,rad:2+r()*5,h:(r()-.5)*3,sp:.6+r()*.5});
  }
  geo.setAttribute('phase',new T.InstancedBufferAttribute(new Float32Array(phase),1));
  let scatter=0;
  group.userData.update = function (t, dt, units) {
    const R=o.radius||40, x=Math.cos(t*.05)*R, y=(o.y||16)+Math.sin(t*.13)*4, z=Math.sin(t*.07)*R*.7;
    // The flock fans out as a large flyer passes, then regroups slowly.
    if (units) {
      let threat=0;
      for (const id in units) {
        const u=units[id];
        if (!u.orbit || !u.holder.visible || u.rad<2) continue;
        const p=u.holder.position;
        const d2=(p.x-x)**2 + (p.z-z)**2 + (p.y-y)**2;
        threat=Math.max(threat,1-smooth(64,484,d2));
      }
      scatter=lerp(scatter,threat,1-Math.exp(-dt*(threat>scatter ? 5 : .65)));
    }
    for(let i=0;i<n;i++) {
      const b=birds[i], a=b.a+t*b.sp, spread=b.rad*(1+scatter*.83);
      bird.position.set(x+Math.cos(a)*spread, y+b.h+Math.sin(t*.8+b.a)*.6+scatter*(4+b.h), z+Math.sin(a)*spread);
      const vx=-Math.sin(a)*b.rad*b.sp-.05*R*Math.sin(t*.05);
      const vz= Math.cos(a)*b.rad*b.sp+.049*R*Math.cos(t*.07);
      bird.rotation.set(-.1*Math.cos(t*.8+b.a),Math.atan2(vx,vz),-.35*b.sp+.2*Math.sin(a),'YXZ');
      bird.updateMatrix();
      group.setMatrixAt(i,bird.matrix);
    }
    group.instanceMatrix.needsUpdate=true;
  };
  group.userData.update(0);
  return group;
}
