// @ts-nocheck
import * as T from 'three';
import { M, G, rng, clamp, lerp, smooth, TAU, glowSprite } from './look.js';
import { rgb, mixc } from './land.js';
import { SpineBody, spineBundle, keys, onFrame, V3, clothNormals } from './body.js';

/* ---------------------------------------------------------- the Deeps */
/* Indexed surface patches. Parts that flex together share a single draw. Each ring on a
 * sweep is [x, y, z, radius, optional depth]. The first transverse axis is transported
 * along the curve so an elliptical section can turn through a vertical tangent. */
function tideCarving(distant = false) {
  const pos = [], col = [], glow = [], index = [], colors = new Map();
  function ink(c) {
    if (typeof c !== 'number') return c;
    if (!colors.has(c)) colors.set(c, rgb(c));
    return colors.get(c);
  }
  function grid(n, m, sample, color, light, closed = true, pointed = false) {
    const start = pos.length / 3, stride = n + (closed ? 0 : 1);
    for (let j = 0; j <= m; ++j) for (let i = 0; i < stride; ++i) {
      const u = i / n, v = j / m, p = sample(u, v, i, j);
      const c = ink(typeof color === 'function' ? color(u, v, p, i, j) : color);
      const g = ink(typeof light === 'function' ? light(u, v, p, i, j) : light);
      pos.push(p[0], p[1], p[2]); col.push(...c); glow.push(...(g || [0, 0, 0]));
      if (i < n && j < m) {
        const a = start + j * stride + i, b = i + 1 === stride ? a + 1 - stride : a + 1;
        // At a pointed hem the long diagonal must switch sides. Otherwise
        // one triangle spans the entire fold and can pierce its neighbour.
        if (pointed && i >= n/2) index.push(a, b, b + stride, a, b + stride, a + stride);
        else index.push(a, b, a + stride, b, b + stride, a + stride);
      }
    }
  }
  function ball(p, s, c, rot = [], g, n = 12) {
    if (distant) n = Math.max(5, Math.round(.5 * n));
    const q = new T.Quaternion().setFromEuler(new T.Euler(...rot)), vec = new T.Vector3();
    grid(n, Math.ceil(n * .65), (u, v) => {
      const a = TAU * u, b = Math.PI * (v - .5), r = Math.cos(b);
      vec.set(Math.sin(a) * r * s[0], Math.sin(b) * s[1], Math.cos(a) * r * s[2]).applyQuaternion(q);
      return [p[0] + vec.x, p[1] + vec.y, p[2] + vec.z];
    }, c, g);
  }
  function loft(rings, c, n = 20, g, adjust) {
    if (distant && n > 6) n = Math.max(5, Math.round(.55 * n));
    grid(n, rings.length - 1, (u, v, i, j) => {
      const [x, y, z, w, d = w] = rings[j], a = TAU * u, p = [x + Math.sin(a) * w, y, z + Math.cos(a) * d];
      return adjust ? adjust(a, v, p, j) : p;
    }, c, g);
  }
  function sweep(rings, c, n = 8, div = 2, g, guide) {
    if (distant) { n = Math.max(4, Math.round(.53 * n)); div = 1; }
    const curve = new T.CatmullRomCurve3(rings.map(a => V3(...a)), false, 'catmullrom', .46);
    const m = (rings.length - 1) * div, t = curve.getTangent(0), origin = new T.Vector3();
    const w = guide ? V3(...guide) : Math.abs(t.x) > .85 ? V3(0, 1, 0) : V3(1, 0, 0), d = new T.Vector3();
    grid(n, m, (u, v, i, j) => {
      if (i === 0) {
        curve.getPoint(v, origin); curve.getTangent(v, t);
        d.crossVectors(t, w);
        if (d.lengthSq() < 1e-7) d.crossVectors(t, Math.abs(t.z) > .85 ? V3(0, 1, 0) : V3(0, 0, 1));
        d.normalize(); w.crossVectors(d, t);
        const k = Math.min(rings.length - 2, Math.floor(j / div)), f = j / div - k, a = rings[k], b = rings[k + 1];
        w.multiplyScalar(Math.max(.0001, lerp(a[3], b[3], f)));
        d.multiplyScalar(Math.max(.0001, lerp(a[4] ?? a[3], b[4] ?? b[3], f)));
      }
      const cs = Math.cos(TAU * u), sn = Math.sin(TAU * u);
      return [origin.x + w.x * cs + d.x * sn, origin.y + w.y * cs + d.y * sn, origin.z + w.z * cs + d.z * sn];
    }, c, g);
  }
  function finish(parent, style, name, { grounded = false, instances = 0 } = {}) {
    if (grounded) for (let i = 1; i < pos.length; i += 3) pos[i] = Math.max(.005, pos[i]);
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    geo.setAttribute('aGlow', new T.Float32BufferAttribute(glow, 3));
    geo.setIndex(index); geo.computeVertexNormals();
    const material = M(null, { vc: true, glow: true, flat: false, ds: true, rim: .72, r: .64, ...style });
    const mesh = instances ? new T.InstancedMesh(geo, material, instances) : new T.Mesh(geo, material);
    mesh.name = name; mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh);
    return mesh;
  }
  return { grid, ball, loft, sweep, finish, distant };
}

function tidePivot(parent, x, y, z) {
  const p = new T.Group(); p.position.set(x, y, z); parent.add(p); return p;
}
function tideFade(a, b, low = 0, high = 1) {
  const ca = rgb(a), cb = rgb(b);
  return (u, v) => mixc(ca, cb, smooth(low, high, v));
}
const tideBronze = rgb(0x9c5227), tideGold = rgb(0xffdf83);
function tideGilt(u, v) {
  return mixc(tideBronze, tideGold, .52 + .26 * Math.sin(TAU * u + .3) + .2 * v);
}
function tideGem(part, p, size, stone, light) {
  const [x, y, z] = p, [w, h, d] = size;
  part.loft([[x, y - h * 1.26, z, 0], [x, y, z, w * 1.34, d], [x, y + h * 1.26, z, 0]], tideGilt, 4);
  part.loft([[x, y - h, z + d * .32, 0], [x, y, z + d * .32, w, d], [x, y + h, z + d * .32, 0]],
    (u, v) => mixc(rgb(0x131128), rgb(stone), .35 + .6 * v), 4, rgb(stone, light));
}

// The opening follows a peaked seam. The lining folds back inside the hem around the face.
function tideHood(part, dye, trim, lining, peak = 0) {
  const deep = rgb(lining), cloth = rgb(dye), thread = rgb(trim);
  const levels = [[.02, -.63, .014], [.37, -.538, .097], [.72, -.39, .147], [.96, -.18, .114],
    [1.04, .054, .071], [1.028, .244, .047], [1.016, .319, .021], [1.026, .358, .004],
    [.962, .391, 0], [.924, .362, 0], [.917, .265, 0], [.868, .012, 0], [.01, -.242, 0]];
  part.grid(part.distant ? 24 : 48, levels.length - 1, (u, v, i, j) => {
    const [rad, z, rise] = levels[j], a = u * TAU, top = Math.cos(a), t = Math.max(0, top);
    const fold = 1 + (.041 * Math.sin(a * 7 + v * 5) + .027 * Math.cos(a * 10 - v * 6)) * (1 - .75 * t);
    const r = rad * fold, spike = Math.pow(t, 10), front = smooth(-.18, .384, z);
    return [.476 * Math.sin(a) * r * (1 - .155 * t), .524 * top * r + rise + .108 * spike * front + peak * rise,
      z + front * (.125 * spike - .17 * Math.pow(1 - t, 2)) - .6 * peak * rise];
  }, (u, v, p, i, j) => {
    if (j === 7 || j === 8) return thread;
    if (j === 6) return mixc(cloth, deep, .737);
    if (j > 8) return deep;
    return mixc(deep, cloth, .48 + .32 * Math.sin(TAU * 7 * u + v * 5) + .18 * Math.cos(TAU * 10 * u - v * 6));
  });
}
// Dagged panels, aged along the seams, with free hems that follow the current.
function tideDrape(part, panels, point, dye, edge, glow) {
  const cloth = rgb(dye), piping = rgb(edge), shadow = rgb(0x080e22);
  for (let i = 0; i < panels; ++i) {
    part.grid(part.distant ? 4 : 6, part.distant ? 6 : 10, (u, v) => point(i, u, v), (u, v) => {
      const c = mixc(shadow, cloth, .58 + .28 * Math.sin(u * TAU + i + v * 3) + .11 * Math.cos(v * 14 + i));
      return u === 0 || u === 1 || v === 1 ? mixc(c, piping, .59) : c;
    }, glow ? (u, v) => rgb(glow, .43 * Math.pow(v, 5)) : null, false, true);
  }
}
function tideFlutter(mesh, start, length, force) {
  const pa = mesh.geometry.attributes.position, rest = pa.array.slice();
  const phases = [];
  for (let i = 0; i < pa.count; ++i) {
    const [x, y, z] = [pa.getX(i), pa.getY(i), pa.getZ(i)], w = smooth(start, start - length, y) * force;
    // A single continuous field passes through all layers. Measuring phase
    // from angle around the origin made nearby ends whip in opposite
    // directions whenever a point crossed the axis behind the robe.
    if (w > 0) phases.push([i, w, .83 * x + 1.53 * y - .47 * z]);
  }
  pa.setUsage(T.DynamicDrawUsage);
  return t => {
    for (const [i, w, a] of phases) {
      const k = i * 3;
      pa.setXYZ(i, rest[k] + w * Math.sin(t * 1.55 + a), rest[k + 1] + w * .41 * Math.sin(t * 2.09 + a * 1.43), rest[k + 2] + w * .77 * Math.cos(t * 1.69 + a));
    }
    pa.needsUpdate = true;
    clothNormals(mesh.geometry);
  };
}

// A flaked block with a broad broken plane, a chipped bevel and dry, dark undersides.
function tideRock(part, p, extent, stain, seed, n = 8, cant = 0) {
  const dice = rng(seed), edges = [];
  for (let i = 0; i < n; ++i) edges.push([.84 + .26 * dice(), .24 * (dice() - .5), .23 * (dice() - .5)]);
  const profile = [[0, -.88], [.634, -.862], [.98, -.448], [1, .373], [.781, .771], [.33, .912], [0, .933]];
  part.grid(n, 6, (u, v, i, j) => {
    const [rad, h] = profile[j], [f, tip, spin] = edges[i], a = TAU * u + spin + .043 * j;
    const r = rad * f, x = Math.sin(a) * r * extent[0], y = (h + tip * rad) * extent[1];
    return [p[0] + x * Math.cos(cant) - y * Math.sin(cant), p[1] + y * Math.cos(cant) + x * Math.sin(cant), p[2] + Math.cos(a) * r * extent[2]];
  }, stain);
}

function kraken(o = {}) {
  const g = new T.Group(), mantle = tidePivot(g, 0, 0, 0), skin = tideCarving(o.distant);
  const ink = rgb(0x311437), berry = rgb(o.color || 0x972b61), blush = rgb(0xe66a89);
  const light = o.eye || 0xffbd42, suckers = rgb(o.sucker || 0xf8bfb0);
  function hide(u, v, [x, y, z]) {
    const freckles = .14 * Math.cos(17 * y - 7 * x + 21 * z) * Math.sin(23 * x + 18 * z);
    const tone = clamp(.51 + freckles + .25 * Math.sin(5 * x + 2 * z + y * 4) + .15 * Math.cos(7 * y + z * 3) + .08 * Math.cos(x * 33 - z * 18 + y * 9), 0, 1);
    return mixc(mixc(ink, berry, tone), blush, Math.max(0, tone - .7));
  }
  // Posterior sac reclining over the nape, broad muscular collar and a fluted siphon.
  skin.loft([[0, .38, 0, .04], [0, .48, 0, .72], [0, .7, 0, 1.06], [0, 1.09, 0, 1.2, 1.08],
    [0, 1.42, .03, 1.23, 1.04], [0, 1.77, .07, 1.25, 1.05], [0, 2.04, .03, 1.17, .94], [0, 2.29, -.04, .9, .74],
    [0, 2.4, -.12, .55], [0, 2.48, -.2, .02]], hide, 48);
  skin.loft([[0, 1.73, -.32, .3], [0, 1.9, -.33, .85], [0, 2.13, -.38, 1.07, 1.15],
    [0, 2.37, -.49, 1.22, 1.28], [0, 2.7, -.62, 1.23, 1.29], [0, 3.02, -.73, 1.18, 1.22],
    [0, 3.32, -.83, 1.05, 1.09], [0, 3.55, -.92, .84, .86], [0, 3.74, -1, .56, .56], [0, 3.82, -1.05, .29], [0, 3.85, -1.08, 0]], hide, 56,
    null, (a, v, [x, y, z]) => [x * (1 + .036 * Math.cos(9 * a + v)), y, z + .045 * Math.cos(a * 9 + v)]);
  skin.sweep([[0, 1.36, .89, .26], [0, 1.1, 1.1, .26], [0, .83, 1.27, .25], [0, .77, 1.29, .28], [0, .74, 1.3, .19], [0, .76, 1.29, .001]],
    (u, v) => v > .78 ? ink : v > .56 ? blush : berry, 18, 1);
  const chips = rng(6182);
  for (let i = 0; i < 15; ++i) {
    const a = (i - 7) * TAU / 15, line = [], ridge = Math.cos(a);
    for (let j = 0; j <= 8; ++j) {
      const k = j / 8, angle = .05 + k * 1.76, r = Math.cos(angle) * 1.24, y = 2.51 + Math.sin(angle) * 1.34;
      const x = Math.sin(a) * r, z = ridge * r - .53 - .52 * Math.sin(angle);
      line.push([x, y, z, .002 + .115 * Math.sin(k * Math.PI)]);
      if (j < 7) {
        const rad = (.05 + chips() * .062) * (1 - k * .7), b = a + .15 + .12 * chips();
        skin.ball([Math.sin(b) * r, y, Math.cos(b) * r - .52 - .52 * Math.sin(angle)], [rad, rad, rad],
          chips() > .6 ? 0xfd9976 : 0xc1457a, [], null, 6);
      }
    }
    skin.sweep(line, tideFade(0xb03e74, 0x472050), 7, 1);
  }
  for (const s of [-1, 1]) {
    const side = points => points.map(([x, ...rest]) => [x * s, ...rest]);
    skin.sweep(side([[.36, 1.42, .78, .3], [.84, 1.58, .8, .47], [1.07, 1.84, .52, .46], [1.29, 2.15, .28, .27],
      [1.6, 2.42, .07, .13], [1.78, 2.78, -.12, 0]]), tideFade(0x84234f, 0xf49a7a), 16, 3);
    skin.sweep(side([[.124, 1.894, 1.046, .138], [.62, 2.041, 1.101, .202], [1.04, 2.3, .8, .21], [1.29, 2.64, .5, .17], [1.48, 3.13, .1, 0]]),
      tideFade(0x701f4d, 0xf2b443), 12, 4);
    skin.sweep(side([[.179, 1.774, 1.198, 0], [.58, 1.924, 1.259, .077], [.95, 2.151, 1.084, .061], [1.18, 2.43, .75, .034], [1.31, 2.67, .51, 0]]), tideGilt);
    const lean = [0, .443 * s, .354 * s];
    skin.ball([.66 * s, 1.7, 1.105], [.54, .337, .207], 0x3b122d, lean);
    skin.ball([.67 * s, 1.7, 1.129], [.442, .236, .2], 0x120b22, lean);
    skin.ball([.696 * s, 1.7, 1.19], [.354, .197, .16], tideFade(0xe74110, 0xffb31c), lean, rgb(light, .92), 20);
    skin.ball([.755 * s, 1.7, 1.309], [.201, .033, .034], 0x140b19, lean, null, 16);
    skin.ball([.714 * s, 1.761, 1.358], [.046, .039, .029], 0xffffff, lean, [2, 2, 2], 8);
    skin.sweep(side([[.231, 1.57, 1.175, .004], [.603, 1.4, 1.189, .074], [1.012, 1.491, 1.045, .111], [1.28, 1.73, .76, .048], [1.35, 1.91, .57, 0]]), tideFade(0xa63162, 0xc6476c), 10, 3);
    for (let j = 0; j < 6; ++j) {
      const angle = .05 + j * .187, r = .057 - j * .004;
      skin.ball([s * (1.016 + .422 * Math.sin(angle)), 1.605 + .833 * angle, .967 - .557 * angle], [r, r, r], 0xef815b, [], rgb(0xff6e2f, .29), 7);
    }
    for (let j = 0; j < 3; j++) {
      const k = j * .21;
      skin.sweep(side([[1.04, 1.44 + k, .41 - k * 2, .135], [1.27, 1.61 + k, .19 - k * 2, .16], [1.48, 1.95 + k, -.19 - k * 2, .1], [1.55, 2.22 + k, -.48 - k * 2, 0]]), tideFade(0x592454, 0xd47881), 9, 3);
      skin.sweep(side([[.18 + j * .21, 1.19, 1, .117], [.25 + j * .275, .95, 1.22, .121], [.42 + j * .3, .8, 1.37, .086], [.5 + j * .3, .95, 1.57, .05], [.43 + j * .3, 1.13, 1.6, 0]]), tideFade(0x6a164a, 0xf57478), 8, 4);
    }
  }
  tideGem(skin, [0, 2.051, 1.085], [.139, .262, .105], 0xff7042, 1.4);
  skin.finish(mantle, {r: .53, m: .17, grain:{scale: 13, amt: .56}},'Kraken · mantle');
  // A single cup with a raised lip and hollow centre. Each copy follows
  // the local frame of its arm, and the GPU moves its vertices and normals.
  const anchors = [], count = o.distant ? 27 : 51;
  const armMat = M(null, {vc: true, flat: false, r: .47, rim: .66});
  const taper = k => .019 + .512 * Math.pow(1 - k, 1.26);
  // Opposite pairs reserve separate lanes. These radii include the
  // siphon, cheek horns, rear fins and the overhang of the mantle.
  const guard = [1.98, 2.065, 2.135, 2.31];
  const lengths = [4.72, 7.07, 5.09, 6.28];
  const rises = [.76, 2.02, 1.36, 1.97];
  function makeArms(copies, name) {
    const { mesh, parts } = spineBundle(copies, count, o.distant ? 10 : 16, k => [taper(k), taper(k) * .91], (k, th) => {
      const h = Math.sin(th);
      if (o.distant && h < -.6 && Math.cos(k * 76) < -.18) return suckers;
      if (h < -.56) return mixc(berry, suckers, (1 - h) * .24);
      const band = Math.pow(Math.max(0, Math.sin(k * 77 + h * 2)), 6);
      return mixc(mixc(ink, berry, .26 + .51 * (1 - k) + .17 * h + .053 * Math.sin(th * 5 + k * 51)), blush, .027 + .273 * band + .45 * k * k);
    }, armMat);
    mesh.name = name;
    g.add(mesh);
    return parts.map(sb => ({ sb, geometry: mesh.geometry }));
  }
  // Construction turns skin translucent. Keep each arm separately sortable
  // then, and share the geometry in every solid pose, including slumber.
  const arms = o.building
    ? Array.from({length:8}, (_, i) => makeArms(1, `Kraken · arm ${i+1}`)[0])
    : makeArms(8, 'Kraken · arms');
  for (let i = 0; i < 8; ++i) {
    const arm = arms[i], { sb } = arm;
    arm.slot = Math.min(i, 7 - i);
    arm.angle = TAU * (i + .5) / 8;
    arm.path = Array.from({length: count}, () => new T.Vector3());
    if (o.distant) continue;
    for (let j = 8; j < count - 2; j += j < 22 ? 3 : j < 36 ? 2 : 1) for (const s of [-1, 1]) {
      const k = j / (count - 1), r = taper(k), cup = Math.min(r * .326, j < 22 ? .119 : j < 36 ? .077 : .041);
      anchors.push({frame: sb.frames[j], x: s * r * .34, y: -r * .694, scale: cup});
    }
  }
  let cupMesh;
  const matrix = new T.Matrix4(), size = new T.Vector3();
  if (anchors.length) {
    const cups = tideCarving();
    const rings = [[1.19, -.33], [1.03, .64], [.76, .7], [.41, .56], [.05, .48]];
    cups.grid(7, 4, (u, v, i, j) => {
      const [w, y] = rings[j], a = u * TAU;
      return [Math.cos(a) * w, -y, Math.sin(a) * w];
    }, (u, v) => v === 0 ? berry : v < .75 ? suckers : ink);
    cupMesh = cups.finish(g, {r: .53, rim: .32}, 'Kraken · suckers', {instances: anchors.length});
    cupMesh.frustumCulled = false;
    cupMesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  }
  const phase = o.phase ?? Math.random() * TAU;
  function update(t) {
    t += phase;
    const lift = .095 * Math.sin(t * 1.1);
    mantle.position.y = lift; mantle.rotation.z = .04 * Math.sin(t * .7);
    for (let i = 0; i < 8; ++i) {
      const {slot, path, angle, sb, geometry}=arms[i], wave = t * 1.16 + i * 1.8;
      let r = .623, y = .997 + lift, correction = 0;
      const step = lengths[slot] / (count - 1);
      for (let j = 0; j < count; ++j) {
        const k = j / (count - 1);
        // Spread at the collar, free sway toward the tip. A narrow base
        // protects each inner row of cups from the neighbouring arm.
        const a = angle + k * .197 * Math.sin(t * .74 + i + k * 4.05)
          + .083 * Math.sin(t * .65 + i * 3) * Math.sin(k * Math.PI) * smooth(.1,.48,k);
        const bend = -.73 + smooth(0, .42, k) * rises[slot] +
          Math.pow(k, 3.8) * (4.56 + 1.51 * Math.cos(wave)) + k * (slot === 0 ? .36 : .7) * Math.sin(7 * k + wave);
        path[j].set(Math.sin(a) * r, y, Math.cos(a) * r);
        // Measure the *inside surface*, including suction cups. The whole
        // arch yields to an approaching horn so the curled end stays round.
        if (k >= .4) {
          const limit = guard[slot] + sb.radius[j][0] * 1.08;
          const deficit = limit * smooth(.33, 1.04, y - lift) - r;
          correction = Math.max(correction, deficit);
        }
        r += Math.cos(bend) * step; y += Math.sin(bend) * step;
      }
      if (correction > 0) {
        const dx = Math.sin(angle) * correction * 1.04, dz = Math.cos(angle) * correction * 1.04;
        for (let j = 1; j < count; ++j) {
          const weight = smooth(.065, .641, j / (count - 1));
          path[j].x += dx * weight;
          path[j].z += dz * weight;
        }
      }
      sb.update(path);
      // A cached box from the first pose can reject a ray through a raised
      // tip. Bound the whole live tube using its centreline and widest ring.
      geometry.boundingBox = null;
      const sphere = geometry.boundingSphere;
      if (sphere) {
        let far = 0;
        for (const p of path) far = Math.max(far, p.distanceToSquared(sphere.center));
        sphere.radius = Math.max(sphere.radius, Math.sqrt(far) + taper(0) * 1.1);
      }
    }
    for (let i = 0; i < anchors.length; ++i) {
      const {frame: {p, L, U, F}, x, y, scale} = anchors[i];
      matrix.makeBasis(L, U, F).scale(size.setScalar(scale));
      matrix.setPosition(p.x + x * L.x + y * U.x, p.y + x * L.y + y * U.y, p.z + x * L.z + y * U.z);
      cupMesh.setMatrixAt(i, matrix);
    }
    if (cupMesh) cupMesh.instanceMatrix.needsUpdate = true;
  }
  update(0);
  return {obj: g, update, water: true};
}

function siren(o = {}) {
  const g = new T.Group(), head = tidePivot(g, 0, 0, 0), skull = tideCarving(o.distant);
  const count = o.distant ? 51 : 101, body = Array.from({length : count}, () => new T.Vector3());
  const back = rgb(0x0c244e), flank = rgb(o.color || 0x008895), belly = rgb(0xaff4cd), gleam = rgb(0x65ffd8);
  const gold = rgb(o.fin || 0xffc653), amber = rgb(0xc36422), dark = rgb(0x492129);
  const eye = o.eye || 0xffed81;
  const width = keys([[0, .365], [.08, .427], [.21, .352], [.35, .46], [.5, .42], [.67, .295], [.88, .149], [1, .083]]);
  const spine = SpineBody(count, o.distant ? 16 : 32, k => [width(k), width(k) * 1.14], (k, th) => {
    const h = Math.sin(th), band = Math.sin(k * 88 + 1.75 * Math.sin(th * 2) + .7 * Math.cos(k * 37));
    let c = mixc(flank, back, smooth(-.1, .77, h));
    c = mixc(c, back, .55 * smooth(.3, .85, band));
    c = mixc(c, gleam, .81 * smooth(.86, 1, Math.cos(k * 141 + th * 2)) * smooth(.32, .02, Math.abs(h - .13)));
    c = mixc(c, gold, smooth(.127, 0, Math.abs(h + .29 + .049 * band)));
    return mixc(c, belly, smooth(-.36, -.66, h));
  }, M(null, {vc: true, r: .39, m: .29, flat: false, rim: .86, scales:{u: 60, v: 16, amt: .55}}));
  g.add(spine.mesh);
  const glaze = (u, v) => mixc(flank, back, smooth(-.9, .72, Math.sin(TAU * u)) * .92);
  skull.sweep([[0, 0, -.31, .35, .31], [0, .03, -.16, .469, .52], [0, .025, .15, .526, .53],
    [0, .038, .43, .469, .395], [0, .04, .76, .357, .225], [0, .053, 1.064, .262, .144], [0, .059, 1.244, .206, .186],
    [0, .009, 1.362, .137, .143], [0, -.087, 1.43, .003, .003]], glaze, 28, 4);
  const jaw = tidePivot(head, 0, -.119, .255), chin = tideCarving(o.distant);
  chin.sweep([[0, -.01, -.11, .375, .315], [0, -.113, .115, .39, .216], [0, -.149, .55, .278, .117],
    [0, -.12, .876, .225, .085], [0, -.059, 1.025, .129, .079], [0, .015, 1.091, 0, 0]], (u, v) => mixc(belly, flank, .74 * smooth(-.78, .5, Math.sin(u * TAU))), 20, 3);
  chin.sweep([[0, .025, .04, .316, .138], [0, -.027, .424, .26, .066], [0, -.07, .834, .165, .054], [0, -.026, 1, .018, .015]], 0x482040, 18, 3);
  chin.sweep([[0, .061, 0, .14, .1], [0, .031, .39, .132, .075], [0, .009, .648, .089, .043], [0, .019, .836, .012]], tideFade(0x9b3251, 0xea6e6c), 12, 3);
  skull.sweep([[0, .396, -.073, .174], [0, .612, -.257, .137], [0, .962, -.58, .092], [0, 1.284, -.984, .003]], tideGilt, 10, 4);
  tideGem(skull, [0, .404, .439], [.092, .112, .073], 0x5fffd7, 1.9);
  // Fan folds dip between stiff swept-back rays. The rear fans ride the last frame.
  const tail = tidePivot(g, 0, 0, 0), flukes = tideCarving(o.distant);
  function fan(part, rays, point) {
    function fin(u, v) {
      const f = Math.sin(u * rays * Math.PI), k = v * (1 - .127 * f * f);
      const [x, y, z] = point(u, k);
      return [x, y, z + .064 * Math.cos(u * rays * TAU) * v];
    }
    part.grid(rays * (o.distant ? 2 : 6), o.distant ? 4 : 8, fin, (u, v) => {
      const band = Math.pow(Math.cos(u * rays * Math.PI), 4);
      if (v <= .125) return mixc(back, amber, v * 4);
      if (v === 1) return gold;
      if (v === .75) return mixc(dark, amber, Math.sqrt(band));
      if (v === .5 && band < .06) return back;
      return mixc(amber, gold, Math.min(1, v * .83 + band * .42));
    }, (u, v) => v === 1 ? rgb(0xff9b22, .36) : null, false);
    for (let j = 0; j <= rays; ++j) {
      const line = [];
      for (let k = 0; k < 5; ++k) line.push([...fin(j / rays, k * .274), [.028, .043, .034, .022, 0][k]]);
      part.sweep(line, tideFade(0xb06a35, 0xffef8b), 6, 2, rgb(0xff9933, .12));
    }
  }
  const feelers = [];
  for (const s of [-1, 1]) {
    const side = q => q.map(([x, ...rest]) => [s * x, ...rest]);
    const look = [0, 1.01 * s, .18 * s];
    skull.ball([.409 * s, .1, .57], [.247, .147, .118], 0x071536, look, null, 18);
    skull.ball([.458 * s, .123, .615], [.16, .095, .08], 0xffc738, look, rgb(eye, .83), 18);
    skull.ball([.523 * s, .128, .663], [.038, .091, .026], 0x140f28, look, null, 10);
    skull.ball([.523 * s, .162, .695], [.026, .023, .019], 0xf8f6de, [], [2, 2, 2], 8);
    skull.sweep(side([[.226, .107, .948, .006], [.368, .213, .714, .067], [.503, .326, .432, .109],
      [.613, .483, .181, .087], [.66, .646, .022, .002]]), tideFade(0x48d8ba, 0x01455e), 10, 4);
    skull.sweep(side([[.174, .132, .901, .008], [.312, .284, .656, .053], [.443, .416, .321, .103],
      [.578, .62, -.076, .112], [.761, .864, -.312, .084], [.913, 1.083, -.52, .001]]), tideGilt, 10, 3);
    skull.ball([.157 * s, .166, 1.236], [.051, .023, .076], 0x0b3246, [.3, .342 * s, -.322 * s]);
    skull.sweep(side([[.095, -.09, 1.336, .008], [.23, -.036, 1.147, .037], [.314, -.076, .88, .036],
      [.352, -.154, .645, .034], [.446, -.111, .376, .078], [.555, .01, .1, .1], [.851, .144, -.334, 0]]), tideGilt, 9, 3);
    for (let i = 0; i < 7; ++i) {
      const k = i / 7, z = 1.23 - .686 * k;
      skull.sweep(side([[.174 + .182 * k, -.042 - k * .044, z, .04], [.176 + .182 * k, -.11 - k * .052, z - .007, .029],
        [.158 + .18 * k, -.166 - k * .041 - (i === 1 ? .073 : 0), z - .04, 0]]), 0xffedbf, 7, 1);
      chin.sweep(side([[.132 + .156 * k, -.103 + .065 * k, z - .253, .031], [.122 + .158 * k, .012 + .025 * k, z - .288, 0]]), 0xffefc9, 6, 1);
    }
    for (let j = 0; j < 3; ++j) {
      const k = j * .156;
      skull.sweep(side([[.358, -.252, .514 - k, .036], [.51, -.09, .358 - k, .076], [.592, .076, .181 - k, .054], [.642, .278, -.049 - k, 0]]),
        j === 0 ? tideGilt : tideFade(0x61e8b2, 0x20619a), 8, 3);
    }
    if (!o.distant) for (let j = 0; j < 6; ++j) {
      const k = j / 5, r = .02 - .009 * k;
      skull.ball([s * (.386 - .114 * k), .018 + .047 * k, .71 + .359 * k], [r, r, r], 0x6afdda, [], rgb(0x12e6b8, .83), 6);
    }
    fan(skull, 8, (u, v) => {
      const a = 1.271 - u * 2.315, r = (1.323 - .23 * u + .121 * Math.sin(7 * u)) * v;
      return [s * (.246 + Math.cos(a) * r), Math.sin(a) * (r + .198), -.015 - v * (.48 + .382 * u) + .122 * Math.sin(u * 5)];
    });
    fan(flukes, 5, (u, v) => {
      const a = .123 + 1.195 * u, r = v * (1.62 - .591 * u);
      return [.052 * Math.cos(3 * u) * v, s * (Math.sin(a) * r + .007), .058 - .161 * u - Math.cos(a) * r];
    });
    const tip = tidePivot(head, s * .253, -.028, 1.079), whisker = tideCarving(o.distant);
    whisker.sweep(side([[0, 0, 0, .035], [.234, -.113, .073, .035], [.443, -.321, .055, .03], [.628, -.537, -.127, .023],
      [.816, -.599, -.422, .016], [.987, -.507, -.68, 0]]), tideFade(0xffd270, 0x64ffe2), 7, 4, rgb(0x66fdd2, .24));
    whisker.finish(tip, {},'Siren · barbel'); feelers.push(tip);
  }
  skull.finish(head, {r: .4, m: .22, grain:{scale: 9, amt: .21}},'Siren · gilded ruff');
  chin.finish(jaw, {r: .5},'Siren · jaw'); flukes.finish(tail, {r: .44, m: .12},'Siren · forked tail');
  const fin = tideCarving(o.distant);
  fin.grid(6, count - 1, (u, v) => [0, 0, 0], (u, v, p, i, j) => {
    if (i === 0) return back;
    if (i === 6) return gold;
    if (i === 5) return dark;
    return mixc(amber, gold, .37 * u + .58 * Math.pow(Math.cos(v * 20 * Math.PI), 2));
  }, null, false);
  const sail = fin.finish(g, {r: .47, m: .13},'Siren · sail'), fg = sail.geometry, pa = fg.attributes.position;
  sail.frustumCulled = false; pa.setUsage(T.DynamicDrawUsage);
  const phase = o.phase ?? Math.random() * TAU;
  function update(t) {
    t += phase;
    for (let j = 0; j < count; ++j) {
      const k = j / (count - 1);
      body[j].set(Math.sin(7.5 * k - t * 1.37) * (.286 + k), .525 * Math.sin(k * 4.8 - t * 1.24) + .15 - .59 * k + 1.23 * Math.exp(-k * 8.7), (.5 - k) * 7.51);
    }
    spine.update(body);
    const frames = spine.frames;
    onFrame(head, frames[0], 0, 0, .061); head.rotateX(.784 + .056 * Math.sin(t * 2.21));
    jaw.rotation.x = .277 + .149 * Math.sin(t * 2.24);
    onFrame(tail, frames[count - 1]); tail.rotateY(.25 * Math.sin(5.81 - t * 1.37));
    feelers.forEach((tip, i) => {tip.rotation.x = .23 * Math.sin(t * 2.38 + i * .4); tip.rotation.y = .11 * Math.sin(t * 2.12 + i);});
    for (let j = 0; j < count; ++j) {
      const k = j / (count - 1), {p, L, U, F}=frames[j];
      const h = spine.radius[j][1], top = (.216 + .468 * (1 - k) + .144 * Math.sin(14 * k)) * (.76 + .24 * Math.pow(Math.cos(k * 20 * Math.PI), 4)) * smooth(0, .1, k) * smooth(1, .88, k);
      for (let i = 0; i <= 6; ++i) {
        const u = i / 6, lift = h * (.945 + .19 * u) + top * u;
        const bow = top * (-.36 * u - .148 * u * u), flutter = .128 * Math.sin(k * 19 - t * 3) * u * top;
        pa.setXYZ(7 * j + i, p.x + U.x * lift + F.x * bow + L.x * flutter, p.y + U.y * lift + F.y * bow + L.y * flutter, p.z + U.z * lift + F.z * bow + L.z * flutter);
      }
    }
    pa.needsUpdate = true; clothNormals(fg);
  }
  update(0); return {obj: g, update, water: true};
}

function wight(o = {}) {
  const g = new T.Group(), body = tidePivot(g, 0, 0, 0), head = tidePivot(body, 0, 2.655, .16);
  const ghost = o.glow || 0x39efcd, cloth = o.color || 0x166778, night = 0x0b162b, brass = 0xca9049, copper = 0x7e4932, bone = 0xa2cfb9;
  const coat = tideCarving(o.distant), mask = tideCarving(o.distant), hems = tideCarving(o.distant);
  coat.loft([[0, .241, -.489, .005], [0, .72, -.27, .364, .274], [0, 1.28, -.094, .424, .31], [0, 1.7, 0, .384, .28],
    [0, 2.151, 0, .69, .408], [0, 2.32, -.08, .573, .384], [0, 2.554, 0, .04]], tideFade(0x133644, night), 28);
  const panels = o.distant ? 10 : 15;
  // Cut the robe from a continuous pleated surface. Its panels only
  // separate below the waist. Keep the gauze inside the outer layer,
  // hanging down through the gaps instead of passing through the cloth.
  function train(i, u, v, gauze) {
    const cut = gauze ? -.713 - .186 * Math.sin(1.285 * i)
      : -.105 + .17 * Math.sin(i * 5.175) - .415 * Math.sin(u * Math.PI);
    const y = lerp(2.061, .076, v) + smooth(.43, 1, v) * cut;
    const fall = (2.061 - y) / 2.48;
    const w = gauze ? .089 : .5 - .164 * smooth(.20, .88, fall);
    const k = i + .5 + (u * 2 - 1) * w;
    const a = k * TAU / panels + .385 * fall * fall;
    const pleat = 1 + .063 * Math.sin(k * TAU + fall * 4) + .054 * Math.cos(k * 12 * Math.PI / panels + fall);
    const radial = (.677 - .17 * Math.sin(fall * Math.PI) + .283 * fall * fall) * (gauze ? .73 : pleat);
    return [Math.sin(a) * radial, y, Math.cos(a) * radial * .698 - .593 * fall * fall];
  }
  tideDrape(hems, panels, (i,u,v) => train(i,u,v,false), cloth, 0x57ae9b, ghost);
  for (let i = 0; i < panels; i += o.distant ? 2 : 1) {
    hems.grid(2, 10, (u, v) => train(i,u,v,true),
      tideFade(0x072030, 0x289684), tideFade(0x001719, 0x145b5c), false);
  }
  const cloak = hems.finish(body, {r: .77, rim: .81, grain:{scale: 11, amt: .3}},'Wight · shroud');
  const drift = tideFlutter(cloak, 1.24, 1.984, .19);
  tideHood(mask, cloth, brass, night, .42);
  mask.ball([0, -.023, .079], [.421, .491, .298], 0x041022, [], null, 22);
  mask.loft([[0, -.487, .28, .02], [0, -.372, .305, .152, .119], [0, -.156, .258, .261, .193],
    [0, -.05, .279, .28, .125], [0, .087, .294, .033, .102]], tideFade(0x112533, 0x58766e), 10);
  // A battered bronze breathing grille and a crown of diverging coral tines.
  for (const s of [-1, 1]) {
    const side = q => q.map(([x, ...rest]) => [s * x, ...rest]);
    mask.ball([s * .159, .037, .365], [.142, .049, .044], 0xc3fff2, [0, .26 * s, .239 * s], rgb(o.eye || ghost, 3.35), 14);
    mask.sweep(side([[.015, .067, .416, .015], [.155, .139, .4, .05], [.299, .171, .34, .062], [.412, .283, .241, .013]]), tideGilt);
    mask.sweep(side([[.019, -.154, .435, .033], [.177, -.071, .422, .052], [.312, 0, .341, .052], [.429, .184, .246, .023]]), tideGilt);
    mask.sweep(side([[.073, -.41, .34, .009], [.295, -.234, .316, .068], [.365, .053, .297, .044], [.438, .304, .286, .031]]), tideFade(copper, brass));
    mask.sweep(side([[.017, .27, .412, .019], [.251, .365, .407, .073], [.446, .386, .24, .079],
      [.641, .572, .093, .054], [.725, .78, .031, .001]]), tideGilt, 9, 3);
    mask.sweep(side([[.486, .429, .201, .044], [.537, .628, .183, .034], [.501, .749, .179, 0]]), tideGilt);
    mask.sweep(side([[.363, .349, .272, .039], [.583, .288, .133, .051], [.804, .437, .047, 0]]), tideFade(copper, brass));
    for (let i = 0; i < 3; ++i) {
      const x = .031 + .064 * i, z = .455 - .018 * i * i;
      mask.sweep(side([[x * .624, -.414 + i * .041, z - .063, .011], [x, -.252, z, .018], [x, -.163 + i * .027, z + .009, .013]]), tideGilt, 6);
    }
    mask.sweep(side([[.042, .34, .482, .009], [.115, .558, .423, .05], [.181, .744, .301, .032], [.156, .916, .24, .001]]), tideGilt);
  }
  tideGem(mask, [0, .413, .473], [.083, .167, .061], ghost, 1.61);
  mask.finish(head, {m: .18, r: .51, grain:{scale: 17, amt: .33}},'Wight · drowned crown');
  for (let band = 0; band < 4; band++) {
    const k = band * .094;
    coat.loft([[0, 1.818 + k, -.043, .478, .451], [0, 2.045 + k, -.041, .73, .557], [0, 2.158 + k, -.038, .702, .515], [0, 2.294 + k, -.045, .446, .361]],
      (u, v) => v === 0 ? rgb(brass) : mixc(rgb(0x0c2137), rgb(0x32636b), v), 30, null,
      (a, v, [x, y, z]) => [x, y + .167 * Math.sin(a) ** 2 + .042 * Math.cos(3 * a + .4 * band) - .083 * Math.cos(a), z - .025 * band]);
  }
  // The wrist projects beyond the cuff. Hang the lamp from the curled
  // fingers so the swinging rim clears the armour and the forearm.
  const lampHand = [1.353, 2.31, 1.227];
  const lantern = tidePivot(body, lampHand[0], lampHand[1] - .045, lampHand[2]), lamp = tideCarving(o.distant);
  const hoop = (y, r, w, c) => lamp.loft([[0, y - w, 0, r - w], [0, y - w * .6, 0, r], [0, y + w * .6, 0, r], [0, y + w, 0, r - w]], c, 16);
  lamp.loft([[0, -1.18, 0, 0], [0, -1.045, 0, .12], [0, -.977, 0, .234], [0, -.869, 0, .23],
    [0, -.841, 0, .071], [0, -.374, 0, .071], [0, -.328, 0, .267], [0, -.235, 0, .147], [0, -.193, 0, .1], [0, -.135, 0, .087], [0, -.121, 0, .001]],
    tideFade(0x102436, 0x996638), 12);
  for (const h of [-.96, -.898, -.341])hoop(h, .271, .018, tideGilt);
  hoop(-.17, .129, .024, tideGilt);
  lamp.sweep([[-.144, -.232, 0, .02], [-.204, -.113, 0, .02], [-.146, -.014, 0, .02], [0, 0, 0, .021], [.146, -.014, 0, .02], [.204, -.113, 0, .02], [.144, -.232, 0, .02]], tideGilt, 6, 3);
  for (let i = 0; i < 8; ++i) {
    const a = i * TAU / 8, x = Math.sin(a), z = Math.cos(a);
    lamp.sweep([[x * .198, -.959, z * .198, .023], [x * .289, -.736, z * .289, .014], [x * .266, -.472, z * .266, .014], [x * .216, -.317, z * .216, .019]], tideGilt, 6, 3);
    lamp.ball([x * .262, -.899, z * .262], [.024, .036, .024], brass, [], null, 6);
  }
  lamp.ball([0, -.637, 0], [.174, .298, .174], tideFade(0x087f8e, 0xdbffda), [], rgb(ghost, 2.63), 16);
  lamp.finish(lantern, {r: .34, m: .45},'Wight · storm lantern');
  const flame = glowSprite(ghost, 1.51, .61, 1.45); flame.position.y = -.63; lantern.add(flame);
  for (const s of [-1, 1]) {
    const side = q => q.map(([x, ...rest]) => [x * s, ...rest]);
    const right = s > 0;
    coat.sweep(side([[.404, 2.187, 0, .207], [.682, 2.041, .081, .177], [.917, 1.757, .254, .158],
      right ? [1.043, 1.953, .485, .191] : [1.01, 1.477, .464, .232],
      right ? [1.164, 2.169, .712, .198] : [1.071, 1.327, .712, .263]]), tideFade(cloth, night), 14, 3);
    const cuff = right ? [1.164, 2.169, .712] : [-1.07, 1.321, .713];
    const rim = right ? .221 : .298;
    coat.ball(cuff, [rim, rim, .125], tideFade(0x6f381d, brass), [right ? -.841 : .562, 0, 0]);
    const inner = cuff.slice();
    inner[1] += right ? .059 : -.049; inner[2] += .067;
    coat.ball(inner, [rim * .84, rim * .84, .116], tideFade(0x091324, 0x173545), [right ? -.841 : .562, 0, 0]);
    const hand = right ? lampHand : [-1.109, 1.226, .906];
    if (right) {
      coat.sweep([[1.164,2.169,.712,.106],[1.213,2.242,.843,.088],
        [1.29,2.301,1.083,.076],[1.353,2.31,1.227,.081]], tideFade(0x305257, bone), 10, 2);
      coat.sweep([[1.28,2.29,1.041,.084],[1.295,2.303,1.082,.096],
        [1.307,2.309,1.113,.085]], tideGilt, 12, 1);
    }
    coat.ball(hand, [.145, .117, .165], bone);
    for (let j = 0; j < 4; j++) {
      const k = (j - 1.5) * .058, x = hand[0] + k, y = hand[1], z = hand[2];
      coat.sweep([[x, y, z + .048, .026], [x + k * .275, y + .009, z + .132, .027],
        [x + k * .56, y - .082, z + (right ? .082 : .23), .022], [x + k * .667, y - (right ? .106 : .189), z + (right ? .002 : .277), .02],
        [x + k * .61, y - (right ? .087 : .249), z + (right ? -.063 : .239), 0]], tideFade(bone, 0x53697a), 6, 2);
    }
    coat.sweep([[hand[0] - s * .051, hand[1], hand[2] - .062, .034], [hand[0] - s * .143, hand[1] - .051, hand[2], .032],
      [hand[0] - s * .168, hand[1] - .129, hand[2] + .052, 0]], bone);
    for (let j = 0; j < 3; ++j) {
      const x = .606 + .126 * j, y = 2.222 - .101 * j;
      coat.loft([[x * s, y - .117, .056, .36, .471], [x * s, y - .099, .056, .384, .475],
        [x * s, y - .06, .056, .38, .478], [x * s, y + .073, .056, .292, .389], [x * s, y + .125, .056, .143, .17], [x * s, y + .154, .029, 0]],
        (u, v) => v < .3 ? tideGilt(u, v) : mixc(rgb(0x163141), rgb(0x477778), v), 16, null,
        (a, v, [x, y, z]) => [x, y - s * .365 * x + .219 + .065 * Math.sin(a * 3) * (1 - v), z]);
    }
    coat.sweep(side([[.49, 2.273, .047, .096], [.786, 2.385, .011, .061], [1.033, 2.622, -.123, .001]]), tideFade(0x1e4956, brass));
    coat.sweep(side([[.087, 1.642, .412, .006], [.358, 1.817, .453, .023], [.56, 2.117, .492, .027], [.628, 2.167, .398, .009]]), tideGilt);
    tideGem(coat, [s * .591, 2.127, .488], [.067, .089, .05], 0x2aa992, .4);
    for (let i = 0; i < 12; ++i) {
      const k = i / 11;
      coat.ball([s * k * .593, 1.517 + .555 * k * k, .45 + .048 * k], [.025, .029, .024], tideGilt, [], null, 6);
    }
  }
  tideGem(coat, [0, 1.616, .44], [.111, .192, .093], ghost, .86);
  coat.finish(body, {r: .62, m: .115, grain:{scale: 13, amt: .32}},'Wight · watch coat');
  const wisps = [];
  if (!o.distant) for (let i = 0; i < 5; ++i) {const w = glowSprite(ghost, .323, .45, 1.23); body.add(w); wisps.push(w);}
  const phase = o.phase ?? Math.random() * TAU;
  function update(t) {
    t += phase;
    body.position.y = .237 + .177 * Math.sin(t * 1.21);
    body.rotation.y = .216 * Math.sin(t * .47);
    head.rotation.y = .178 * Math.sin(t * .83 + .1);
    head.rotation.x = .057 + .037 * Math.cos(t * 1.19);
    lantern.rotation.z = .143 * Math.sin(t * 1.6);
    lantern.rotation.x = .11 * Math.cos(t * 1.334);
    drift(t);
    flame.material.opacity = .52 + .142 * Math.sin(t * 7);
    wisps.forEach((w, i) => {
      const a = t * .79 + i * 1.315, k = (t * .181 + i * .208) % 1;
      w.position.set(Math.cos(a) * 1.407, -.254 + k * 2.79, Math.sin(a) * 1.129);
      w.material.opacity = .57 * Math.sin(k * Math.PI);
    });
  }
  update(0); return {obj: g, update};
}

/* ---------------------------------------------------------- the Wilds */

function treant(o = {}) {
  const g = new T.Group(), trunk = tidePivot(g, 0, 0, 0), limbs = [], wood = tideCarving(o.distant);
  const tree = tidePivot(trunk, 0, 3.61, -.427), boughs = tideCarving(o.distant), leaves = tideCarving(o.distant);
  const bark = rgb(0x7f4126), groove = rgb(0x361f22), sun = rgb(0xe59c55), moss = rgb(0x468044), shade = rgb(o.leaf || 0x073539);
  const amber = o.eye || 0xffb33b, random = rng(322);
  function grain(u, v, [x, y, z]) {
    const split = Math.sin(7 * u * TAU + v * 6.49), knot = .16 * Math.cos(6 * x - 3 * y + 4 * z);
    const c = mixc(groove, bark, .45 + .33 * split + knot);
    return mixc(c, sun, .34 * smooth(.63, .99, split));
  }
  function frond(part, x, y, z, size, a, drop, c) {
    const sx = Math.sin(a), sz = Math.cos(a);
    part.grid(2, 2, (u, v) => {
      const w = Math.sin(v * Math.PI) * (u - .5) * size * .69;
      return [x + v * sx * size + w * sz, y + size * (drop * v + .23 * Math.sin(v * Math.PI)) - Math.abs(w) * .47, z + v * sz * size - w * sx];
    }, (u, v) => mixc(shade, c, .28 + .7 * v), null, false);
  }
  function spray(part, x, y, z, size, count) {
    for (let i = 0; i < count; ++i) {
      const tint = random() < .15 ? rgb(0xd5c250) : mixc(moss, rgb(0x99d670), random());
      frond(part, x, y, z, size * (.43 + .64 * random()), TAU * i / count + random() * .361, .68 * random() - .26, tint);
    }
  }
  const radius = y => .816 + .326 * Math.pow(1 - y / 4.12, 4) + .139 * Math.cos(y * 1.991 + .53);
  const core = [];
  for (let i = 0; i < 20; ++i) {
    const y = .143 + .215 * i;
    core.push([0, y, -.056 * y, radius(y), radius(y) * .821]);
  }
  core.push([0, 4.287, -.22, .528, .528], [0, 4.414, -.22, .028]);
  wood.loft(core, grain, 52, null, (a, v, [x, y, z]) => {
    const ridge = 1 + .109 * Math.cos(a * 11 + v * 5) + .048 * Math.cos(a * 7 - v * 4);
    return [x * ridge, y, z * ridge];
  });
  for (let j = 0; j < 13; ++j) {
    const a = j * TAU / 13, r = 1.325 + random() * 1.023, line = [];
    for (let i = 0; i <= 12; ++i) {
      const k = i / 12, y = .016 + Math.pow(k, 1.42) * 4.067;
      const bend = a - .755 * k + .165 * Math.sin(j * 3.645 + 6 * k);
      const d = radius(y) * (.865 + .096 * Math.cos(4 * k + j)) + (r - 1) * Math.pow(1 - k, 9), w = (.038 + .19 * Math.sin(Math.PI * k) ** .54) * (.88 + .195 * Math.sin(2 * j + k * 14));
      line.push([d * Math.sin(bend), y, d * Math.cos(bend) * .84 - y * .056, w * (1 + .713 * (1 - k))]);
      if (i === 2) spray(wood, line[i][0], y + .178, line[i][2], .422, 5);
    }
    wood.sweep(line, grain, 8, 2);
    const x = Math.sin(a), z = Math.cos(a);
    wood.sweep([[.53 * x, 1.31, .41 * z, .214], [1.014 * x, .466, 1.03 * z, .242], [r * x, .137, r * z, .122],
      [x * (r + .124) + .44 * z, .076, z * (r + .124) - .44 * x, .021], [x * (r + .19) + .61 * z, .041, z * (r + .19) - .61 * x, .002]], tideFade(0x794125, 0x4d2821), 8, 3);
  }
  for (let j = 0; j < 8; ++j) {
    const a = j * 2.41, line = [], ribbon = [];
    for (let i = 0; i <= 9; ++i) {
      const k = i / 9, angle = a + 1.284 * k + .193 * Math.sin(j + 6 * k), h = .21 + 3.304 * k, r = radius(h) + .08;
      const x = r * Math.sin(angle), z = r * Math.cos(angle) * .879 - h * .056;
      const w = .134 * Math.sin(k * Math.PI);
      line.push([x, h, z, w]); ribbon.push([x * 1.068, h, z * 1.068, w * .6]);
      if (i === 2) spray(wood, x, h + .086, z, .348, 6);
    }
    wood.sweep(line, tideFade(0x683323, 0x476434), 8, 2);
    wood.sweep(ribbon, tideFade(0x789433, 0x25452c), 6, 2);
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; ++i) {
      const y = 1.098 + i * .135, a = side * (1.106 + i * .277), r = radius(y);
      wood.ball([Math.sin(a) * r, y, Math.cos(a) * r * .891], [.194 + .051 * Math.sin(i), .069, .176], tideFade(0xe6c08b, 0x9e3c25), [0, .25, .162 * side], null, 9);
    }
  }
  // Deep dark cuts separate the shifting brows, long nose, cheeks and the carved roots of the beard.
  wood.loft([[0, 1.635, .651, .064, .093], [0, 2.05, .527, .672, .441], [0, 2.3, .454, .815, .519],
    [0, 2.824, .387, .881, .517], [0, 3.331, .3, .815, .531], [0, 3.668, .226, .411, .293], [0, 3.851, .032, .01]], grain, 28);
  wood.sweep([[0, 3.431, .674, .116], [0, 3.09, .838, .109], [0, 2.684, .973, .142], [0, 2.467, 1.095, .184],
    [0, 2.369, 1.087, .164], [0, 2.28, .946, 0]], tideFade(0x5a301c, 0xd4863d), 11, 2);
  wood.sweep([[-.427, 2.115, .868, .017], [-.219, 2.179, .983, .036], [.003, 2.166, 1.051, .055], [.182, 2.207, 1.023, .034], [.411, 2.142, .867, .004]],
    0x773216, 6, 2, rgb(0xff7a18, .96));
  for (const s of [-1, 1]) {
    const side = q => q.map(([x, ...rest]) => [s * x, ...rest]);
    wood.ball([.357 * s, 2.754, .861], [.326, .188, .113], 0x24141b, [0, .299 * s, .255 * s], null, 16);
    wood.ball([.337 * s, 2.758, .922], [.179, .077, .073], 0xffb644, [0, .288 * s, .232 * s], rgb(amber, 2.28), 16);
    wood.sweep(side([[.019, 2.807, .932, .054], [.246, 2.941, .952, .141], [.565, 3.065, .827, .174], [.883, 3.21, .569, .169],
      [1.012, 3.44, .342, .132], [1.155, 3.701, .304, 0]]), grain, 12, 3);
    wood.sweep(side([[.076, 2.944, 1.027, 0], [.393, 3.086, 1.01, .067], [.712, 3.232, .774, .087], [.914, 3.489, .527, 0]]), tideFade(0xb6763e, 0x5d893c));
    wood.sweep(side([[.123, 2.673, .949, .012], [.369, 2.597, .949, .073], [.59, 2.664, .839, .098], [.89, 2.939, .656, .113], [1.126, 3.237, .629, 0]]), grain);
    wood.sweep(side([[.047, 2.328, 1.073, .018], [.191, 2.342, 1.112, .09], [.34, 2.255, 1.126, .091], [.441, 2.176, 1.001, .061], [.539, 2.097, .942, 0]]), tideFade(0x95542d, 0x472423));
    for (let i = 0; i < 5; ++i) {
      const k = i / 4, x = .083 + .604 * k, end = .754 + .715 * k + .1 * Math.sin(i * 3.58 + s);
      wood.sweep(side([[x, 2.066 + .521 * k, 1.011 - .289 * k, .134], [x * 1.014, 1.931 + .336 * k, 1.069 - .133 * k, .141],
        [x * .87, 1.598 + .463 * k, 1.149 - .163 * k, .109], [x * .658, end + .186, 1.027, .058], [x * .394, end, 1.193, 0]]), i % 3 === 2 ? tideFade(0x674728, 0x6f9f45) : grain, 9, 3);
      if (i === 0 || i === 3)wood.sweep(side([[x, 1.849 + .321 * k, 1.181 - .151 * k, .009], [x * .934, 1.537 + .487 * k, 1.252 - .152 * k, .023],
        [x * .675, end + .229, 1.097, 0]]), tideGilt, 6, 2, rgb(0xff7011, .33));
    }
    spray(wood, s * .641, 3.176, .716, .303, 9);
    wood.sweep(side([[.498, 2.555, .111, .274], [1.042, 2.813, .113, .491], [1.431, 3.014, .081, .366], [1.821, 3.128, .016, 0]]), grain, 12, 3);
    const arm = tidePivot(trunk, .94 * s, 2.827, .136), limb = tideCarving(o.distant); limbs.push(arm);
    const path = side([[0, 0, 0, .382], [.576, .406, -.105, .331], [.947, .937, -.075, .315], [.811, 1.374, .072, .351],
      [.588, 1.827, .218, .302], [.394, 2.221, .326, .231], [.134, 2.384, .413, .278], [-.159, 2.442, .488, .164]]);
    limb.sweep(path, grain, 16, 3);
    for (let j = 0; j < 6; ++j) {
      const a = j * TAU / 6, line = path.map(([x, y, z, w], i) => [x + Math.sin(a + i * .36) * w * .765, y, z + Math.cos(a + i * .36) * w * .772, .061 + .038 * Math.sin(i * 2.32)]);
      limb.sweep(line, grain, 7, 2);
    }
    for (const h of [1.363, 1.639]) {
      const x = .821 - (h - 1.35) * .503, z = .064 + (h - 1.35) * .337;
      limb.sweep(side([[x + .064, h - .103, z - .039, .326], [x + .031, h - .064, z - .022, .404], [x + .021, h - .041, z - .014, .419], [x - .026, h + .043, z + .013, .418], [x - .044, h + .065, z + .022, .404],
        [x - .059, h + .097, z + .041, .322]]), tideGilt, 12, 1);
    }
    for (let f = 0; f < 4; ++f) {
      const d = (f - 1.5) * .202;
      limb.sweep(side([[.274, 2.153, .315 + d * .6, .124], [.146, 2.394, .398 + d, .132], [ .078, 2.627, .401 + d * 1.876, .112],
        [ .091 - .154 * Math.abs(d), 2.935, .427 + d * 2.064, .082], [-.065, 3.159 - .286 * Math.abs(d), .425 + d * 2.07, 0]]), grain, 8, 3);
    }
    limb.sweep(side([[.215, 2.257, .426, .159], [.017, 2.338, .743, .154], [-.244, 2.474, .994, .109], [-.393, 2.718, 1.048, .009]]), grain, 9, 3);
    spray(limb, s * .979, 1.059, .118, .544, 9);
    limb.finish(arm, {r: .87, grain:{scale: 6, amt: .41}},'Treant · throwing limb');
  }
  for (let j = 0; j < 8; ++j) {
    const a = j * TAU / 8, x = Math.sin(a), z = Math.cos(a);
    wood.ball([.668 * x, 3.759 + .142 * Math.sin(a * 3), .617 * z - .158], [.386, .214, .317], tideFade(0x214537, 0x829f36), [0, a, 0], null, 9);
    spray(wood, .716 * x, 3.907 + .119 * Math.sin(a * 3), .624 * z - .158, .407, 8);
  }
  for (const s of [-1, 1]) {
    wood.sweep([[.225 * s, 3.289, .29, .176], [.644 * s, 3.732, .266, .152], [.879 * s, 4.001, .229, .127],
      [1.026 * s, 4.361, .231, .059], [1.007 * s, 4.547, .168, 0]], grain, 9, 3);
    wood.sweep([[.799 * s, 3.909, .228, .093], [.736 * s, 4.169, .308, .074], [.581 * s, 4.342, .156, 0]], grain);
    spray(wood, .885 * s, 4.049, .229, .251, 5);
  }
  wood.finish(trunk, {r: .916, grain:{scale: 5, amt: .53}},'Treant · heartwood', {grounded: true});
  // Bend the trunk from the root line. Rigid rotation tipped half the
  // roots below the stone floor and lifted the other half clear of it.
  trunk.matrixAutoUpdate = false;
  const stone = tidePivot(trunk, 0, 5.814, .523), rock = tideCarving(o.distant);
  tideRock(rock, [0, 0, 0], [1.085, 1.067, 1.081], (u, v) => v > .614 ? mixc(moss, shade, .47 * Math.cos(u * 19) + .5) : mixc(rgb(0x393446), rgb(0x888a93), v), 353, 11, -.106);
  for (let i = 0; i < 9; ++i) {
    const a = i * 2.4, r = .66 * random();
    spray(rock, r * Math.sin(a), .988 - .119 * r, r * Math.cos(a), .318, 6);
  }
  // An inlaid seal on the flaked block of the siege stone.
  rock.ball([0, .032, .921], [.604, .614, .136], 0x384055, [], null, 12);
  for (const s of [-1, 1]) {
    const side = q => q.map(([x, ...rest]) => [x * s, ...rest]);
    rock.sweep(side([[.025, -.474, 1.016, 0], [.349, -.216, 1.029, .031], [.451, .126, .998, .035], [.303, .376, 1.019, .028], [.194, .427, 1.022, 0]]),
      0x75412f, 5, 2, rgb(0xff842c, .574));
    rock.sweep(side([[.008, -.37, 1.045, .012], [.103, -.104, 1.066, .051], [.292, .105, 1.063, 0]]), tideGilt, 6, 1, rgb(0xff7624, .41));
  }
  tideGem(rock, [0, .056, 1.052], [.118, .324, .078], 0xffaf42, 1.173);
  rock.finish(stone, {flat: true, r: .914, grain:{scale: 6, amt: .56}},'Treant · siege stone');
  // Slabs of foliage follow branching limbs. Individual sprays break their outer edges.
  for (let i = 0; i < 16; ++i) {
    const a = i * 2.399, r = .756 + 1.691 * random(), x = Math.sin(a) * r, z = Math.cos(a) * r * .436 - .98, y = .451 - .252 * r + 1.018 * random();
    const w = .52 + .584 * random(), h = .311 + .194 * random();
    boughs.sweep([[0, -.926, .073, .269], [x * .45, -.294, z * .352, .189], [x * .831, y - .452, z * .863, .112], [x, y, z, .036]], grain, 8, 2);
    const fall = i % 5 === 1, base = fall ? rgb(0xa14229) : shade, tip = fall ? rgb(0xf3973c) : rgb(0x5a9d51);
    leaves.grid(o.distant ? 9 : 16, 6, (u, v) => {
      const b = TAU * u, t = w * Math.sin(Math.PI * v) ** .55 * (1 + .121 * Math.cos(5 * b + i));
      return [x + t * Math.sin(b), y + h * (v * 2 - 1) + .087 * Math.sin(b * 5) * t, z + t * Math.cos(b) * .797];
    }, (u, v) => mixc(base, tip, .71 * v + .245 * Math.abs(Math.sin(TAU * 5 * u))));
    const leafSeed = rng(590 + i), n = o.distant ? 4 : 14;
    for (let j = 0; j < n; ++j) {
      const b = 2.4 * j, t = .291 + .692 * leafSeed();
      const px = x + Math.sin(b) * t * w, py = y + h * Math.sqrt(Math.max(0, 1 - t * t)) * .78, pz = z + Math.cos(b) * w * t * .758;
      for (let f = 0; f < 5; ++f)frond(leaves, px, py, pz, .264 + .284 * leafSeed(), b + (f - 2) * .734, .96 * leafSeed() - .477, tip);
    }
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; ++i) {
      const x = s * (1.65 + .343 * i), y = -.252 + .279 * i, z = -.37 - .37 * i;
      boughs.sweep([[s * .262, -1.189, .19, .315], [s * 1.106, -.477, -.387, .169], [x * .885, y - .288, z, .114],
        [x, y, z, .092], [x * 1.099, y + .456, z - .115, 0]], grain, 8, 2);
      spray(leaves, x, y, z, .542, 10);
      const end = y - .636 - .364 * Math.sin(i * 3 + s);
      boughs.sweep([[x, y, z, .035], [x + .071, y - .47, z, .026], [x, end, z - .135, .01]], tideFade(0x6b933e, 0x24673a), 5, 2);
      for (let b = 0; b < 6; ++b) {
        const h = lerp(y, end, b / 6);
        frond(leaves, x + .051, h, z - .066, .283, b % 2 ? 1.48 : -1.45, -.557, moss);
      }
    }
  }
  boughs.finish(tree, {r: .94, grain:{scale: 4, amt: .36}},'Treant · boughs');
  leaves.finish(tree, {flat: true, r: .91, rim: .62, grain:{scale: 7, amt: .37}},'Treant · canopy');
  const phase = o.phase ?? Math.random() * TAU;
  function update(t) {
    t += phase;
    const raise = Math.sin(t * .886) * .039;
    trunk.matrix.makeShear(0, 0, -.022 * Math.sin(t * .77), 0, 0, 0);
    trunk.matrixWorldNeedsUpdate = true;
    tree.rotation.y = .054 * Math.sin(t * .644); tree.rotation.x = .031 * Math.sin(t * .762);
    limbs[0].rotation.z = raise; limbs[1].rotation.z = -raise;
    stone.position.y = 5.814 + .049 * Math.sin(t * .886);
    stone.rotation.y = .12 * Math.cos(t * .886);
  }
  update(0); return {obj: g, update};
}

function troll(o = {}) {
  const g = new T.Group(), body = tidePivot(g, 0, 0, 0), head = tidePivot(body, 0, 2.771, .851), arms = [];
  const chest = tideCarving(o.distant), skull = tideCarving(o.distant), gear = tideCarving(o.distant);
  const stone = rgb(o.color || 0x7a8599), dark = rgb(0x282841), warm = rgb(0x998a83), moss = rgb(0x539039);
  const brass = 0xd09547, iron = 0x27304b, leather = 0x5f3026, ember = 0xff7117, seed = rng(2994);
  function granite(u, v, p) {
    const cut = .17 * Math.sin(17.33 * p[0] + 13.54 * p[1] + p[2] * 10.63), tone = clamp(.213 + .63 * v + cut, 0, 1);
    return mixc(dark, stone, tone);
  }
  function slab(part, p, size, a = 0, overgrown = false) {
    const cut = seed() * 41, k = seed(), sprouts = rng(Math.floor(cut * 1913));
    tideRock(part, p, size, (u, v, pt) => {
      const c = mixc(granite(u, v, pt), warm, k * .14);
      if (overgrown && v > .562) return mixc(c, moss, .668 + .281 * Math.sin(cut + u * 17));
      return c;
    }, Math.floor(10713 * seed()), o.distant ? 6 : 9, a);
    if (overgrown && !o.distant) {
      for (let i = 0; i < 4; ++i) {
        const b = i * 2.41, y = p[1] + size[1] * .722, x = p[0] + .314 * size[0] * Math.sin(b) - Math.sin(a) * size[1] * .708;
        const z = p[2] + .37 * size[2] * Math.cos(b), r = (.083 + .091 * sprouts()) * Math.min(1, size[1] * 2.49);
        part.ball([x, y, z], [r, r * .644, r * .87], tideFade(0x284d3e, 0xa8bb57), [], null, 6);
        part.sweep([[x, y, z, .046], [x + .071, y + .183 * sprouts() + .103, z + .048, 0]], 0x92af59, 4, 1);
      }
    }
  }
  function fissure(part, line, r) {
    part.sweep(line.map((p, i) => [...p, i === 0 || i === line.length - 1 ? 0 : r]), 0x813f19, 4, 1, rgb(ember, 1.34));
  }
  // A deep chest and a forward weight shift over bent legs and the supporting knuckles.
  chest.loft([[0, 1.03, -.198, .568, .421], [0, 1.277, -.19, .963, .673], [0, 1.646, -.116, 1.016, .711],
    [0, 1.899, -.077, 1.143, .799], [0, 2.251, -.09, 1.324, .927], [0, 2.696, -.138, 1.558, .982],
    [0, 3.048, -.279, 1.393, .879], [0, 3.354, -.399, 1.006, .804], [0, 3.622, -.457, .241, .527]], granite, 16);
  slab(chest, [0, 3.158, -.557], [1.042, .743, .899], 0, true);
  for (let j = 0; j < 4; ++j) {
    slab(chest, [0, 3.393 - .352 * j, -1.183 + .055 * j], [.574 - .076 * j, .408, .347], .054 * j, true);
  }
  for (const s of [-1, 1]) {
    const side = q => q.map(([x, ...rest]) => [s * x, ...rest]);
    const z = s > 0 ? .249 : -.148;
    slab(chest, [.598 * s, 1.072, z - .109], [.438, .582, .462], -.223 * s);
    slab(chest, [.761 * s, .793, z + .013], [.478, .389, .458], .114 * s);
    slab(chest, [.764 * s, .534, z - .194], [.434, .396, .462], -.132 * s);
    slab(chest, [.823 * s, .228, z + .008], [.553, .254, .674]);
    for (let j = 0; j < 4; ++j) {
      const x = (.503 + .209 * j) * s, d = z + .543 - .048 * j;
      slab(chest, [x, .165, d], [.147, .157, .269], -.087 * s);
      chest.ball([x, .167, d + .201], [.094, .081, .103], tideFade(0x463634, 0x9d896d), [.421, 0, 0], null, 7);
    }
    slab(chest, [s * .651, 2.592, .478], [.867, .591, .523], -.144 * s);
    slab(chest, [s * 1.073, 2.946, -.631], [.682, .549, .691], .068 * s, true);
    for (let j = 0; j < 3; ++j) {
      const x = .404 + .374 * j;
      chest.sweep(side([[x, 3.039, -.728, .247], [x + .135, 3.357 - .061 * j, -.778, .166], [x + .326, 3.925 - .117 * j, -1.098, 0]]),
        tideFade(0x414259, 0xb2b593), 6, 1);
    }
    gear.sweep(side([[.122, 1.788, .821, .139, .075], [.579, 2.151, .987, .147, .087], [1.024, 2.571, 1.018, .164, .09],
      [1.364, 2.866, .761, .171, .107], [1.343, 3.053, -.079, .177], [1.203, 2.94, -.794, .162], [.706, 2.2, -.987, .131], [.041, 1.923, -.886, .125]]),
      tideFade(leather, 0x381e22), 10, 3, null, [.75 * s, -.687, 0]);
    for (let j = 0; j < 5; ++j) {
      const k = j / 4;
      gear.ball([s * (.325 + .805 * k), 1.961 + .719 * k, .967 + .141 * Math.sin(k * 3.142)], [.037, .039, .036], brass, [], null, 6);
    }
  }
  for (const s of [-1, 1]) {
    const x = 1.157 * s;
    gear.ball([x, 2.72, 1.019], [.156, .16, .066], brass, [0, s * .527, 0], null, 10);
    gear.ball([x + s * .029, 2.72, 1.057], [.112, .117, .056], iron, [0, s * .527, 0], null, 9);
    gear.ball([x + s * .053, 2.723, 1.103], [.063, .061, .041], brass, [], null, 7);
  }
  // Oxide-red tassets overlap under a beaten bronze belt.
  const plates = 13;
  for (let j = 0; j < plates; ++j) {
    const a = j / plates * TAU;
    gear.grid(6, 5, (u, v) => {
      const f = a + (u - .5) * .53, r = 1.027 + .41 * v ** 1.44, y = 1.725 - v * (.622 + .137 * Math.sin(u * Math.PI) + .094 * Math.cos(5 * a));
      return [Math.sin(f) * r, y, Math.cos(f) * r * .786 - .098];
    }, (u, v) => u === 0 || v === 1 ? brass : v < .35 ? iron : j % 2 ? 0x6e3225 : 0x8a3e24, null, false);
  }
  gear.loft([[0, 1.569, -.077, 1.127, .835], [0, 1.608, -.077, 1.172, .881], [0, 1.677, -.077, 1.148, .872],
    [0, 1.862, -.077, 1.171, .891], [0, 1.914, -.077, 1.192, .904], [0, 1.976, -.077, 1.003, .736]], (u, v) => v > .23 && v < .74 ? iron : tideGilt(u, v), 22);
  tideGem(gear, [0, 1.763, .878], [.201, .242, .122], ember, .827);
  gear.ball([0, 1.902, -.997], [.204, .144, .137], tideGilt, [], null, 8);
  chest.finish(body, {flat: true, r: .916, grain:{scale: 5, amt: .537}},'Troll · basalt', {grounded: true});
  gear.finish(body, {r: .587, m: .241, grain:{scale: 7, amt: .263}},'Troll · belt');
  // Heavy jaw with a broken lip, broad nose, sharp cheek planes and two worn, upturned tusks.
  slab(skull, [0, .122, -.102], [.714, .724, .666], 0, true);
  slab(skull, [0, -.381, .291], [.572, .344, .544], -.034);
  skull.ball([0, -.262, .674], [.431, .146, .135], 0x180f21, [0, 0, .058]);
  slab(skull, [0, -.516, .562], [.446, .214, .349], .021);
  slab(skull, [0, -.072, .547], [.269, .239, .256], -.042);
  skull.sweep([[0, .368, .416, .159], [0, .094, .589, .141], [0, -.068, .777, .095], [0, -.159, .766, .019]], granite, 8, 2);
  for (const s of [-1, 1]) {
    const side = q => q.map(([x, ...rest]) => [s * x, ...rest]);
    skull.ball([s * .282, .137, .57], [.283, .191, .13], 0x181629, [0, .276 * s, .37 * s]);
    skull.ball([s * .286, .13, .659], [.14, .066, .072], 0xffca4a, [0, .276 * s, .341 * s], rgb(o.eye || 0xff9c17, 2.12), 16);
    slab(skull, [s * .337, .337, .526], [.391, .161, .206], .316 * s, true);
    slab(skull, [s * .489, -.028, .409], [.244, .207, .283], .484 * s);
    slab(skull, [s * .178, -.103, .711], [.144, .133, .159]);
    skull.ball([s * .137, -.143, .863], [.063, .046, .029], 0x211b28, [.3, s * .531, s * .381]);
    skull.sweep(side([[.357, -.435, .709, .118], [.427, -.316, .831, .101], [.471, -.151, .883, .078],
      [.446, s > 0 ? .04 : -.022, .847, .031], [.405, s > 0 ? .14 : .041, .779, 0]]), tideFade(0x836049, 0xffefbf), 10, 2);
    skull.sweep(side([[.54, .127, .018, .217], [.731, .254, .079, .163], [.946, .413, -.121, 0]]), granite, 7, 2);
    for (let j = 0; j < 3; ++j) {
      const x = .064 + .094 * j;
      skull.sweep(side([[x, -.393, .798, .047], [x, -.328, .814, .043], [x, -.268 - .026 * Math.sin(j * 3.984 + s), .798, .009]]), 0xe3cd96, 6, 1);
    }
  }
  fissure(skull, [[-.501, .534, .326], [-.382, .451, .566], [-.344, .39, .748], [-.243, .304, .753], [-.221, .268, .639]], .016);
  skull.finish(head, {r: .785, grain:{scale: 8, amt: .373}},'Troll · jaw');
  for (const s of [-1, 1]) {
    const side = q => q.map(([x, ...rest]) => [s * x, ...rest]);
    const arm = tidePivot(body, 1.356 * s, 2.668, .003), part = tideCarving(o.distant); arms.push(arm);
    slab(part, [.115 * s, .006, 0], [.741, .661, .756], .118 * s, true);
    slab(part, [.241 * s, .368, -.109], [.74, .487, .731], -.257 * s, true);
    slab(part, [.444 * s, -.614, -.054], [.448, .696, .507], .368 * s);
    slab(part, [.53 * s, -1.081, .12], [.475, .429, .514], .126 * s);
    slab(part, [.494 * s, -1.424, .321], [.549, .637, .606], -.103 * s);
    slab(part, [.41 * s, -2.095, .661], [.56, .418, .499], -.184 * s);
    for (let j = 0; j < 4; ++j) {
      const k = j - 1.5;
      slab(part, [(.446 + k * .221) * s, -2.25 - .026 * Math.cos(k), .921], [.152, .254, .223], .084 * s);
    }
    slab(part, [.078 * s, -2.102, 1.042], [.182, .31, .184], -.321 * s);
    for (let i = 0; i < 4; ++i) {
      const x = .129 + .172 * i;
      part.sweep(side([[x, .427, .024, .184], [x + .09, .722 - i * .068, .019, .144], [x + .217 + i * .063, 1.177 - i * .106, -.098, 0]]), tideFade(0x38384d, 0xa6b9ba), 6, 1);
    }
    part.loft([[.416 * s, -1.971, .535, .421, .476], [.422 * s, -1.913, .532, .544, .563], [.423 * s, -1.848, .515, .557, .587],
      [.461 * s, -1.622, .38, .599, .639], [.462 * s, -1.558, .357, .607, .65], [.467 * s, -1.533, .339, .521, .526]],
      (u, v) => v < .31 || v > .694 ? tideGilt(u, v) : iron, 13, null, (a, v, [x, y, z]) => [x, y + .182 * Math.cos(a), z]);
    tideGem(part, [.446 * s, -1.584, 1.083], [.089, .114, .075], ember, .76);
    part.finish(arm, {flat: true, r: .855, grain:{scale: 6, amt: .455}},'Troll · fist');
  }
  const grip = tidePivot(arms[1], .413, -2.124, .718), mace = tideCarving(o.distant);
  grip.rotation.x = 1.016; grip.scale.set(1.079, 1.124, 1.079);
  mace.loft([[0, -.759, 0, 0], [0, -.678, 0, .191], [0, -.551, 0, .183], [0, -.505, 0, .103], [0, 1.046, 0, .142], [0, 1.243, 0, .234]], tideFade(0x633722, 0x382028), 10);
  mace.loft([[0, .94, 0, .122], [0, 1.17, 0, .344], [0, 1.526, 0, .407], [0, 1.834, 0, .334], [0, 1.927, 0, .226], [0, 2.047, 0, .002]], tideFade(0x51342c, 0x24273b), 10);
  for (const [y, r] of [[-.631, .206], [.453, .147], [.967, .216], [1.183, .36], [1.824, .36], [1.939, .248]]) {
    mace.loft([[0, y - .057, 0, r * .85], [0, y - .029, 0, r], [0, y + .029, 0, r], [0, y + .057, 0, r * .882]], tideGilt, 12);
  }
  for (let j = 0; j < 12; ++j) {
    const a = j * TAU / 12, x = Math.sin(a), z = Math.cos(a), y = 1.369 + .27 * (j % 2);
    mace.sweep([[x * .297, y, z * .297, .144], [x * .428, y, z * .428, .116], [x * .767, y + .13, z * .767, 0]], tideFade(0x74778b, 0xf4cd88), 5, 1);
  }
  mace.finish(grip, {r: .497, m: .262, grain:{scale: 5, amt: .261}},'Troll · war club');
  const phase = o.phase ?? Math.random() * TAU;
  function update(t) {
    t += phase;
    const breath = .015 * Math.sin(t * 1.456);
    body.scale.set(1 + breath, 1, 1 + breath);
    body.rotation.y = .129 * Math.sin(t * .441);
    head.rotation.y = .218 * Math.sin(t * .873); head.rotation.z = .052 * Math.cos(t * .633);
    arms[0].rotation.x = .041 + .044 * Math.sin(t * .87);
    arms[1].rotation.x = -.398 + .14 * Math.sin(t * .91);
    grip.rotation.z = -.442 + .123 * Math.cos(t * 1.137);
  }
  update(0); return {obj: g, update};
}

function ghoulArcher(o = {}) {
  const g = new T.Group(), body = tidePivot(g, 0, 0, 0), head = tidePivot(body, .018, 2.371, .153);
  const ivory = o.color || 0xd5d2ab, ash = 0x716e69, bone = tideFade(ash, ivory), night = 0x140f25;
  const cloak = 0x512949, lining = 0x230f2d, wine = 0x973546, leather = 0x53302b, brass = 0xdca257, pale = o.eye || 0xa2ff65;
  const clothes = tideCarving(o.distant), face = tideCarving(o.distant), rags = tideCarving(o.distant);
  // The archer stands side-on to the shot. The shoulder line turns independently of the skull.
  clothes.sweep([[0, .924, -.01, .241, .183], [0, 1.144, .015, .268, .188], [0, 1.407, .011, .263, .232],
    [0, 1.672, .014, .23, .17], [0, 1.862, .046, .37, .226], [0, 1.965, .046, .384, .201], [0, 2.047, .094, .139, .133]],
    tideFade(lining, cloak), 16, 2, null, [.57, 0, .82]);
  for (const s of [-1, 1]) {
    const x = .223 * s, z = .341 * s;
    clothes.sweep([[x * .59, 1.137, z * .343, .143], [x * .794, .857, z * .616, .124], [x, .584, z + .054, .118],
      [x * 1.068, .427, z + .031, .114], [x * 1.103, .139, z - .097, .082]], tideFade(0x4b3342, night), 10, 2);
    clothes.loft([[x * 1.204, .022, z + .053, .081, .163], [x * 1.194, .033, z + .057, .118, .212], [x * 1.172, .079, z + .068, .127, .218],
      [x * 1.149, .123, z + .043, .121, .193], [x * 1.098, .165, z - .011, .107, .144], [x * 1.086, .221, z - .05, .111, .116],
      [x * 1.042, .343, z - .012, .137], [x, .529, z + .049, .154], [x, .566, z + .057, .122]], tideFade(0x251e29, 0x67352a), 12);
    clothes.loft([[x * 1.184, .004, z + .049, .113, .212], [x * 1.184, .029, z + .049, .124, .225], [x * 1.184, .057, z + .049, .121, .229]], 0x211626, 12);
    for (let k = 0; k < 3; ++k) {
      const y = .483 - .121 * k, r = .172 - .013 * k;
      clothes.loft([[x * (1 + k * .029), y - .026, z + .035 - .036 * k, r * .909], [x * (1 + k * .029), y - .015, z + .035 - .036 * k, r], [x * (1 + k * .029), y + .017, z + .035 - .036 * k, r], [x * (1 + k * .029), y + .024, z + .035 - .036 * k, r * .9]],
        k === 0 ? tideGilt : leather, 10);
    }
    clothes.ball([x, .534, z + .133], [.126, .119, .066], tideFade(0x452f32, brass), [.36, 0, 0]);
  }
  // The skirts open below the belt. Neighbouring panels share their edges
  // above the split so their seams stay closed as the lower points flutter.
  tideDrape(rags, 9, (i, u, v) => {
    const split = smooth(.49, 1, v);
    const a = (i + u + (.5 - u) * .11 * split) * TAU / 9 + .163 * v;
    const y = 1.33 - .507 * v - split * (.089 * Math.sin(i * 2.431) + .178 * Math.sin(u * Math.PI) + .031 * u);
    const r = .281 + .342 * v + .026 * v * Math.sin(u * TAU);
    return [Math.sin(a) * r - .031 * v, y, Math.cos(a) * r - .01 + v * .074 * Math.sin(a) + v * .059];
  }, 0x743039, 0xb5733e);
  tideDrape(rags, 8, (i, u, v) => {
    const y = 1.923 - 1.261 * v - smooth(.53, 1, v) *
      (.151 * Math.sin(i * 1.382) + .206 * Math.sin(u * Math.PI) + .049 * u);
    const fall = 1.923 - y, width = .219 + .358 * fall;
    const k = (i + u + (.5 - u) * .17 * smooth(.367, 1.23, fall)) / 4 - 1;
    const fluting = (.035 * Math.sin(u * TAU) + .041 * Math.sin(k * 6 + fall * 4)) * smooth(.275, 1.29, fall);
    return [k * width + .027 * Math.sin(fall * 3.1), y,
      -.265 - .571 * fall + .104 * k * k + fluting + .074 * fall * Math.sin(4.28 * fall - .282) * smooth(.47, 1.16, fall)];
  }, cloak, 0xba7352);
  const cape = rags.finish(body, {r: .82, grain:{scale: 13, amt: .393}},'Archer · split cloak');
  const flutter = tideFlutter(cape, 1.182, .941, .08);
  clothes.loft([[0, 1.224, 0, .301], [0, 1.247, 0, .351, .356], [0, 1.267, 0, .351, .355], [0, 1.371, 0, .314, .322], [0, 1.395, 0, .319, .323], [0, 1.413, 0, .254]],
    (u, v) => v > .28 && v < .76 ? leather : tideGilt(u, v), 14);
  clothes.sweep([[-.244, 1.33, .112, .063], [-.218, 1.551, .108, .055], [-.179, 1.729, .172, .071],
    [-.066, 1.922, .323, .066], [.081, 2.009, .316, .043]], leather, 8, 3);
  tideGem(clothes, [-.109, 1.315, .317], [.075, .092, .04], 0xc85236, .365);
  for (let j = 0; j < 3; ++j) {
    const y = 1.897 + .067 * j;
    clothes.loft([[0, y - .14, .03, .188, .273], [0, y - .034, .04, .346, .396], [0, y + .027, .058, .32, .386], [0, y + .096, .07, .211, .265]],
      (u, v) => v < .316 ? rgb(0x9a6440) : mixc(rgb(lining), rgb(wine), v), 22, null,
      (a, v, [x, y, z]) => [x, y + .058 * Math.sin(2 * a - .361 * j), z]);
  }
  clothes.loft([[0, 1.312, .012, .291, .317], [0, 1.397, .01, .294, .293], [0, 1.473, .013, .247, .239], [0, 1.526, .013, .203, .176]],
    tideFade(leather, 0x391833), 14);
  for (let i = 0; i < 8; ++i) {
    const a = i * TAU / 8;
    clothes.ball([.335 * Math.sin(a), 1.312, .344 * Math.cos(a)], [.021, .021, .021], brass, [], null, 6);
  }
  // Mount the case on a pair of leather loops. The folded cape runs
  // beneath them and the bottom of the quiver rides clear of the hem.
  clothes.sweep([[.056,1.492,-.434,.048],[.096,1.476,-.572,.051],
    [.144,1.497,-.66,.046]], leather, 9, 2);
  clothes.sweep([[.131,1.94,-.174,.047],[.243,1.993,-.31,.063],
    [.353,1.96,-.405,.06],[.375,1.953,-.459,.046]], leather, 9, 2);
  clothes.finish(body, {r: .71, grain:{scale: 13, amt: .368}},'Archer · harness');
  // Skull in a lined hood, including an open nasal cavity, raised orbital rims and two tooth rows.
  head.scale.setScalar(.725); tideHood(face, cloak, brass, lining, .251);
  face.ball([0, -.044, .203], [.407, .479, .173], night);
  face.loft([[0, -.233, .224, .109], [0, -.122, .242, .241, .133], [0, -.036, .201, .294, .201],
    [0, .114, .167, .316, .263], [0, .254, .138, .254, .224], [0, .33, .126, .123, .109], [0, .354, .115, .015]], bone, 20);
  face.loft([[0, -.39, .297, .053], [0, -.356, .341, .131, .091], [0, -.298, .341, .168, .094],
    [0, -.263, .303, .175, .079]], tideFade(0x786450, 0xd8cca6), 12);
  face.ball([0, -.196, .361], [.168, .107, .068], 0x261828);
  face.ball([0, -.142, .351], [.183, .074, .079], ivory);
  for (const s of [-1, 1]) {
    const side = q => q.map(([x, ...rest]) => [s * x, ...rest]);
    face.ball([s * .157, .041, .384], [.151, .116, .072], 0x171328, [0, .274 * s, .221 * s], null, 16);
    face.ball([s * .146, .03, .438], [.081, .046, .029], 0xb7f787, [0, .238 * s, .252 * s], rgb(pale, 2.73), 14);
    face.sweep(side([[.008, .104, .436, .031], [.093, .115, .459, .045], [.225, .181, .398, .077], [.302, .146, .298, .056], [.332, .04, .225, 0]]),
      tideFade(0xb19d79, 0xe9e5c8), 8, 2);
    face.sweep(side([[.059, -.05, .399, .023], [.167, -.088, .398, .041], [.281, -.026, .347, .054], [.321, .042, .251, .015]]), bone, 9, 3);
    face.sweep(side([[.298, .001, .29, .048], [.269, -.119, .245, .043], [.194, -.279, .25, .052], [.089, -.324, .368, .051]]), bone, 8, 2);
    face.ball([s * .034, -.079, .422], [.032, .061, .034], 0x271d25, [0, 0, .327 * s]);
    for (let i = 0; i < 4; ++i) {
      const x = s * (.021 + .039 * i), z = .426 - .004 * i * i;
      face.ball([x, -.185 + i * .003, z], [.021, .042, .028], ivory, [], null, 7);
      face.ball([x, -.26 + i * .002, z], [.02, .036, .024], bone, [], null, 7);
    }
    face.sweep(side([[.039, .331, .428, .013], [.193, .343, .397, .029], [.333, .234, .345, .023], [.44, .051, .207, .009]]), tideGilt);
  }
  tideGem(face, [0, .378, .444], [.067, .116, .046], 0x8bc651, .53);
  face.finish(head, {r: .694, grain:{scale: 21, amt: .316}},'Archer · hollow gaze');
  // A diagonal case with a rolled mouth and a fan of fletchings.
  const quiver = tidePivot(body, .283, 1.84, -.555), casework = tideCarving(o.distant);
  quiver.rotation.set(.4, .042, -.462);
  casework.loft([[0, -.683, 0, .009], [0, -.639, 0, .113], [0, -.586, 0, .136], [0, .331, 0, .17],
    [0, .397, 0, .182], [0, .446, 0, .179], [0, .455, 0, .151], [0, .396, 0, .132], [0, .343, 0, .004]], (u, v) => v > .84 ? night : v < .199 || v > .601 ? tideGilt(u, v) : leather, 14);
  for (const y of [-.41, .143, .311]) {
    const r = .158 + .04 * y;
    casework.loft([[0, y - .024, 0, r], [0, y - .018, 0, r + .012], [0, y + .018, 0, r + .012], [0, y + .024, 0, r]], y === .311 ? tideGilt : ironShade, 14);
  }
  for (let j = 0; j < 7; ++j) {
    const a = j * 2.4, x = .103 * Math.sin(a), z = .103 * Math.cos(a), h = .809 + .145 * Math.sin(j * 1.416);
    // Build vanes on the shaft's own line, even on the two shortest arrows.
    const dx = x * .712 / (h - .347), dz = z * .587 / (h - .347);
    casework.sweep([[x, .347, z, .013], [x * 1.712, h, z * 1.587, .013]], 0xd6b377, 5, 1);
    for (let f = 0; f < 3; ++f) {
      const d = a + f * TAU / 3;
      casework.grid(1, 3, (u, v) => {
        const w = u * (.017 + .029 * Math.sin(.84 * v * Math.PI)), y = h - .172 + .153 * v;
        return [x + dx * (y - .347) + Math.sin(d) * w, y, z + dz * (y - .347) + Math.cos(d) * w];
      }, tideFade(0x6b182a, 0xf8c677), null, false);
    }
  }
  casework.finish(quiver, {r: .618},'Archer · quiver');
  const bowX = -.255, bowZ = 1.296, gripY = 2.021, stringX = -.336, arrowY = 2.156;
  const bow = tidePivot(body, bowX, gripY, bowZ), bowArm = tideCarving(o.distant), yew = tideCarving(o.distant);
  function ironShade(u, v) {return mixc(rgb(0x271c37), rgb(0x805441), v);}
  // One forearm profile all the way to the palm. Fold the cuffs back over
  // the bone along the same tangent so no gaps open at the bevels.
  bowArm.sweep([[.259,1.886,.201,.142], [.28,1.905,.299,.161], [.288,1.907,.369,.166],
    [.296,1.912,.451,.157], [.272,1.923,.503,.125], [.249,1.936,.545,.123], [.219,1.951,.586,.091],
    [.163,1.977,.705,.086], [.109,1.997,.779,.084], [.084,2.004,.816,.109], [.055,2.012,.869,.115],
    [.004,2.013,.943,.105], [-.085,2.017,1.076,.09], [-.116,2.017,1.122,.093], [-.134,2.022,1.163,.088],
    [-.147,2.024,1.192,.062], [-.174,2.026,1.271,.048]], (u,v) => {
      const i = v * 16;
      if (i <= 3) return ironShade(u, v * 4);
      if (i < 6 || i > 8 && i <= 10 || i >= 13 && i < 15) return tideGilt(u, v);
      return i > 10 && i < 13 ? leather : bone(u, v);
    }, 12, 2);
  // Curl the fingers around a waisted leather grip. The thumb crosses
  // the far side, below the shelf that carries the shaft.
  bowArm.ball([-.171, 2.023, 1.268], [.046, .094, .069], bone);
  for (let f = 0; f < 4; ++f) {
    const y = 2.081 - f * .041, x = bowX - (y - gripY) * .103;
    bowArm.sweep([[x + .102, y, 1.281, .02], [x + .069, y, 1.329, .021],
      [x + .015, y, 1.358, .02], [x - .033, y, 1.345, .017], [x - .047, y, 1.317, .013], [x - .05, y, 1.307, 0]], bone, 7, 2);
  }
  bowArm.sweep([[-.173, 2.012, 1.235, .026], [-.238, 2.057, 1.224, .024],
    [-.294, 2.082, 1.24, .02], [-.313, 2.073, 1.29, .013], [-.312, 2.068, 1.303, 0]], bone, 7, 2);
  bowArm.ball([.319, 1.92, .353], [.155, .151, .151], ironShade);
  bowArm.ball([.444, 1.924, .399], [.033, .101, .083], tideGilt);
  bowArm.ball([.47, 1.924, .402], [.024, .066, .057], 0x703132);
  bowArm.finish(body, {r: .6},'Archer · extended arm');
  bow.rotation.z = .103;
  const tips = [], strings = [];
  for (const s of [-1, 1]) {
    const line = [[0, 0, 0, .031, .033], [0, .104 * s, .001, .033, .035], [0, .192 * s, .007, .048, .059], [0, .332 * s, .073, .056, .071], [0, .537 * s, .058, .046, .056],
      [0, .832 * s, -.133, .035, .041], [0, .992 * s, -.323, .024, .028], [0, 1.135 * s, -.353, .017, .027], [0, 1.266 * s, -.26, .002, .002]];
    yew.sweep(line, (u, v) => v < .205 ? leather : v > .741 ? tideGilt(u, v) : mixc(rgb(0x411e2b), rgb(0xa34732), .55 + .34 * Math.cos(u * TAU)), 10, 4);
    for (const d of [-1, 1]) {
      yew.sweep(line.map(([x, y, z, w], j) => [d * w * .731, y, z + w * .628, j === 8 || j < 2 ? 0 : .0097]), tideGilt, 6, 4);
    }
    yew.sweep([[0, .248 * s, .038, .047], [0, .327 * s, .131, .039], [0, .459 * s, .186, .02], [0, .568 * s, .151, .001]], tideGilt, 7, 3);
    tideGem(yew, [0, .326 * s, .13], [.048, .086, .046], pale, 1.065);
    yew.sweep([[0, .841 * s, -.145, .023], [0, .991 * s, -.188, .038], [0, 1.173 * s, -.072, 0]], tideGilt);
    const tip = V3(0, 1.135 * s, -.353); tips.push(tip);
    const string = new T.Mesh(new T.CylinderGeometry(.0041, .0041, 1, 5), G(0xece4b1, {i: 1.12}));
    string.name = s < 0 ? 'Archer · lower string' : 'Archer · upper string';
    strings.push(string); body.add(string);
  }
  const turns = o.distant ? 2 : 6;
  const wrap = Array.from({length:2*turns+1}, (_,i) => [0,.103*(i/turns-1),0,i%2 ? .043 : .038]);
  yew.loft(wrap, (u,v) => v === 0 || v === 1 ? tideGilt(u,v) : leather, 12);
  yew.sweep([[0,.107,0,.019],[-.046,.117,0,.009],[-.068,.121,.004,.006],[-.084,.128,.007,.003],
    [-.087,.134,.007,0]], tideGilt, 7, 2);
  yew.finish(bow, {r: .473, m: .26},'Archer · horn bow');
  const nock = tidePivot(body, stringX, arrowY, .369), shaft = tideCarving(o.distant);
  shaft.sweep([[0, 0, 0, .012], [0, 0, 1.32, .015]], 0xd4c19e, 6, 1);
  shaft.sweep([[0, 0, 1.193, .021], [0, 0, 1.311, .041], [0, 0, 1.376, .012]], tideGilt, 7, 1);
  shaft.sweep([[0, 0, 1.239, .011, .011], [0, 0, 1.303, .074, .028], [0, 0, 1.468, .001, .001]], pale, 4, 1, rgb(pale, 1.542));
  for (let i = 0; i < 3; ++i) {
    const a = i * TAU / 3;
    shaft.grid(1, 3, (u, v) => [Math.sin(a) * u * .036, Math.cos(a) * u * .036, .125 + .176 * v - .03 * u], tideFade(0x87766a, 0xf5ba72), null, false);
  }
  shaft.finish(nock, {r: .446},'Archer · seeking arrow');
  const spark = glowSprite(pale, .428, .561, 1.422); spark.position.z = 1.37; nock.add(spark);
  const hand = tideCarving(o.distant);
  hand.ball([-.102, -.031, -.024], [.055, .113, .071], bone);
  // Index above the nock, middle and ring below. The little finger curls
  // towards the palm, away from the taut lower string.
  for (let i = 0; i < 4; ++i) {
    const y = [.053, -.048, -.092, -.132][i], dx = i === 3 ? -.043 : i ? .011 : -.002;
    const z = Math.abs(y) * (i === 0 ? .54 : .42) - (i === 3 ? .036 : 0);
    hand.sweep([[-.103, y, -.034, .021], [dx - .056, y, z + .026, .021],
      [dx - .012, y, z + .049, .018], [dx + .031, y, z + .023, .014],
      [dx + .027, y, z - .007, .013], [dx + .003, y, z - .012, .012],
      [dx - .009, y, z - .011, 0]], bone, 7, 2);
  }
  hand.sweep([[-.091, -.056, -.018, .029], [-.07, .002, .031, .023], [-.039, .026, .071, .012], [-.031, .026, .075, 0]], bone, 7, 2);
  hand.finish(nock, {r: .69},'Archer · drawing fingers');
  const upper = tideCarving(o.distant), fore = tideCarving(o.distant);
  upper.loft([[0, -.5, 0, .086], [0, -.392, 0, .151], [0, -.13, 0, .14], [0, -.066, 0, .145], [0, .112, 0, .101], [0, .393, 0, .071], [0, .5, 0, .088]],
    (u, v) => v < .407 ? ironShade(u, v) : v < .556 ? brass : bone(u, v), 12);
  fore.loft([[0, -.5, 0, .081], [0, -.331, 0, .077], [0, -.262, 0, .097], [0, .156, 0, .083], [0, .274, 0, .089], [0, .322, 0, .085], [0, .353, 0, .056], [0, .5, 0, .042]],
    (u,v) => v < .25 || v > .75 ? bone(u,v) : v < .4 || v > .54 ? tideGilt(u,v) : leather, 10);
  fore.ball([0, -.471, 0], [.09, .171, .09], bone);
  fore.ball([0, .482, 0], [.057, .118, .057], bone);
  upper.ball([0, .448, 0], [.101, .237, .101], tideFade(0x78452c, brass));
  upper.ball([0, -.425, 0], [.15, .307, .157], leather);
  const sleeve = upper.finish(body, {},'Archer · rear arm'), bracer = fore.finish(body, {},'Archer · bracer');
  const up = V3(0, 1, 0), shoulder = V3(-.241, 1.948, -.205), elbow = new T.Vector3(), wrist = new T.Vector3();
  const end = new T.Vector3(), direction = new T.Vector3(), phase = o.phase ?? Math.random() * TAU;
  function span(mesh, a, b) {
    mesh.position.lerpVectors(a, b, .5);
    direction.subVectors(b, a); mesh.scale.y = direction.length();
    mesh.quaternion.setFromUnitVectors(up, direction.normalize());
  }
  function update(t) {
    t += phase;
    const draw = .5 + .5 * Math.sin(t * 1.17);
    body.rotation.y = .198 + .124 * Math.sin(t * .61);
    head.rotation.y = .083 + .046 * Math.sin(1.383 * t); head.rotation.z = -.086 + .023 * Math.sin(t * .73);
    nock.position.z = .498 - .182 * draw;
    bow.scale.z = .864 + .286 * draw;
    for (let i = 0; i < 2; ++i) {
      end.copy(tips[i]).multiply(bow.scale).applyQuaternion(bow.quaternion).add(bow.position);
      span(strings[i], end, nock.position);
    }
    elbow.set(-.669 + .023 * draw, 2.104 + .069 * draw, -.043 - .146 * draw);
    wrist.copy(nock.position).addScaledVector(up, -.05);
    wrist.x -= .124; wrist.z -= .036;
    span(sleeve, shoulder, elbow); span(bracer, elbow, wrist);
    spark.material.opacity = .413 + .315 * draw + .057 * Math.sin(t * 6.415);
    flutter(t);
  }
  update(0); return {obj: g, update};
}

export { kraken, siren, wight, treant, troll, ghoulArcher };
