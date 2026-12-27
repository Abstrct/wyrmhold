// @ts-nocheck
import * as T from 'three';
import { M, G, rng, clamp, lerp, smooth, TAU, glowSprite, softDot } from './look.js';
import { rgb, mixc, at } from './land.js';
import { SpineBody, onFrame, V3, clothNormals } from './body.js';

/* a feather: the long flight feathers, their short coverts, the ruff and the
 * brows all use bent, keeled sections. Keep the entire fan indexed, with one
 * draw per joint. Coordinates in this section use +Z for the direction of flight. */
const skyInk = rgb(0x110e23), skyGold = rgb(0xf4b254), skyBronze = rgb(0x96502e), skyIvory = rgb(0xffedb6);
function skyTone(c, k) { return [c[0] * k, c[1] * k, c[2] * k]; }
function skyJoint(parent, x = 0, y = 0, z = 0) {
  const pivot = new T.Group();
  parent.add(pivot); pivot.position.set(x, y, z);
  return pivot;
}
class SkySurface {
  constructor(distant = false) { this.distant = distant; this.p = []; this.c = []; this.i = []; }
  point(x, y, z, c) {
    this.p.push(x, y, z); this.c.push(c[0], c[1], c[2]);
    return this.p.length / 3 - 1;
  }
  // Successive closed rings, counterclockwise when seen from the tip.
  rings(n, count, draw, caps = true) {
    const start = this.p.length / 3;
    for (let r = 0; r < count; r++) for (let j = 0; j < n; j++) {
      const a = start + r * n + j, b = start + r * n + (j + 1) % n;
      draw(r, j, TAU * j / n);
      if (r) this.i.push(a - n, b - n, a, a, b - n, b);
    }
    const end = start + n * (count - 1);
    if (caps) for (let j = 1; j < n - 1; j++) this.i.push(start, start + j + 1, start + j, end, end + j, end + j + 1);
  }
  profile(rows, paint, n = 16) {
    this.rings(n, rows.length, (i, j, a) => {
      const [z, y, w, h] = rows[i], s = Math.sin(a);
      this.point(w * Math.cos(a), y + h * s, z, typeof paint === 'function' ? paint(s, z, i, j) : paint);
    });
  }
  oval(center, radii, c, turn = 0, tilt = 0, n = 10) {
    if (this.distant) n = Math.max(5, Math.floor(n * .55));
    const [x, y, z] = center, [w, h, d] = radii, rows = Math.ceil(n * .5);
    const ct = Math.cos(turn), st = Math.sin(turn), ca = Math.cos(tilt), sa = Math.sin(tilt);
    this.rings(n, rows + 1, (r, j, a) => {
      const lat = (r / rows - 0.5) * 3.10;
      const dx = w * Math.cos(a) * Math.cos(lat), dy = h * Math.sin(a) * Math.cos(lat), dz = d * Math.sin(lat);
      this.point(x + ct * (ca * dx - sa * dy) + st * dz, y + sa * dx + ca * dy,
        z + ct * dz - st * (ca * dx - sa * dy), typeof c === 'function' ? c(dy / h, dz / d) : c);
    });
  }
  // Parallel transport avoids twisting tiny curved details such as the talons.
  sweep(path, c0, c1 = c0, n = 7) {
    if (this.distant) n = Math.max(4, Math.floor(n*.68));
    const points = path.map(p => V3(...p)), side = V3(), tangent = V3(), up = V3();
    this.rings(n, points.length, (i, j, a) => {
      if (!j) {
        tangent.subVectors(points[Math.min(i + 1, points.length - 1)], points[Math.max(0, i - 1)]).normalize();
        if (!i) side.set(1, 0, 0);
        side.addScaledVector(tangent, -tangent.dot(side));
        if (side.lengthSq() < 1e-6) side.crossVectors(tangent, V3(0, 1, 0));
        side.normalize(); up.crossVectors(tangent, side);
      }
      const p = points[i], x = Math.cos(a) * path[i][3], y = Math.sin(a) * (path[i][4] || path[i][3]);
      this.point(p.x + x * side.x + y * up.x, p.y + x * side.y + y * up.y, p.z + x * side.z + y * up.z,
        mixc(c0, c1, i / (points.length - 1)));
    });
  }
  // Rounded base, raised central shaft, narrow leading vane, curved trailing vane.
  plume(root, tip, normal, width, depth, base, end, arch = 0, band, fan = false) {
    const a = V3(...root), b = V3(...tip), dir = b.clone().sub(a).normalize();
    const axis = b.clone().sub(a), span = V3(...normal).cross(dir).normalize(), up = dir.cross(span), p = V3();
    const path = band ? [0, .25, .50, .62, .685, .715, .79, .89, .95, 1] : [0, .35, .64, .84, 1];
    // Keep all outlines in battle. Sample fewer cross-sections and replace
    // the shaft and vane bevels with a single ridge when seen at a distance.
    const rows = this.distant ? (band ? [0, 2, 4, 5, 6, 8, 9] : [0, 2, 4]) : null;
    this.rings(rows ? 4 : 8, rows ? rows.length : path.length, (i, j) => {
      if (rows) { i = rows[i]; j *= 2; }
      const t = path[i], u = [1, .13, 0, -.13, -1, -.45, 0, .45][j], h = [0, .85, 1, .85, 0, -.59, -.69, -.59][j];
      const w = (.54 + .46 * smooth(0, .37, t)) * (1 - .99 * smooth(fan ? .852 : .43, fan ? 1.137 : 1.02, t));
      const bend = Math.sin(t * Math.PI);
      p.copy(a).lerp(b, t).addScaledVector(axis, fan ? (.04*u-.075*Math.abs(u)) * t*t*t : 0).addScaledVector(span, width * (w * u + .14 * bend))
        .addScaledVector(up, arch * bend + w * depth * (h + (fan ? u * .47 : 0)));
      let color = mixc(base, end, t * .87 + .13);
      if (band) {
        if (i === 3 || i === 6) color = mixc(color, skyInk, .55);
        if (i === 4 || i === 5) color = mixc(color, band, j === 0 ? .33 : .9);
        if (i === 8) color = mixc(color, band, .33);
      }
      this.point(p.x, p.y, p.z, skyTone(color, [ .52, .97, 1.32, .83, .32, .81, 1.14, 1.04 ][j]));
    });
  }
  mesh(parent, material, shadows = true) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    if (!material.isMeshBasicMaterial) g.computeVertexNormals();
    const m = new T.Mesh(g, material);
    m.castShadow = m.receiveShadow = shadows;
    parent.add(m);
    return m;
  }
}
function skySilk(opts) {
  return M(null, { vc: true, flat: false, r: .62, m: .15, rim: .52, ...opts });
}
function skyLight() { return G(0xffffff, { vc: true }); }

/* ------------------------------------------------------- birds of the Skies */
function skyWing(o, arm, hand, palm, palette) {
  const { cover, mid, edge, bar, glint } = palette;
  const S = o.span, L = S * .46, D = S * (o.disc ? .44 : .39);
  const wrist = S * .15;
  const shoulderLine = k => .055 - .16 * Math.sin(k * Math.PI) + k * wrist;
  const arc = k => .11 * Math.sin(k * Math.PI);
  const leading = [];
  for (let i = 0; i <= 10; i++) {
    const k = i / 10;
    leading.push([k * L, arc(k), shoulderLine(k) - .14, .155 - k * .068, .24 - k * .10]);
  }
  arm.sweep(leading, mid, cover, 12);
  // Broad secondaries and an overlapping mantle on both sides of the arm.
  for (let i = 0; i <= 10; i++) {
    const k = i / 10, x = L * k, z = shoulderLine(k), y = arc(k);
    const reach = D * (1 - .16 * k + .08 * Math.sin(k * Math.PI) + .019*Math.sin(i*2.6));
    arm.plume([x, y, z - .05], [x + (.31 * k + .06) * L, -.065 + .05 * k, -reach], [0, 1, 0],
      .117 * L, .031, mid, edge, .035, bar, true);
    for (const side of [1, -1]) {
      arm.plume([x, y, z], [x + (.21 * k + .04) * L, side * .045, -.55 * reach + z * .34], [0, side, 0],
        L * .108, .041, cover, side > 0 ? mid : mixc(cover, glint, .275), .098,
        side > 0 ? mixc(glint, cover, .29 + .23*Math.cos(i*2.1)) : null, true);
    }
    arm.plume([x - .08, y + .014, z + .025], [x + .12, y + .044, z - .38 * D], [0, 1, 0],
      L * .103, .052, mid, cover, .113);
  }
  hand.sweep([[-.095, 0, -.115, .11, .155], [.18, .01, -.125, .12, .19],
    [.54, -.01, -.2, .075, .16], [.85, -.06, -.31, .015, .045]], cover, mid, 10);
  // The leading fingers are slotted, then the feathers merge into a broad fan.
  const extension = S - L;
  for (let i = 0; i <= 10; i++) {
    const k = i / 10, theta = k * 1.46;
    const primary = o.disc ? .92 : 1.145;
    const x = extension * (Math.cos(theta) * (1 + (primary-1)*Math.cos(k*Math.PI)) - .215*Math.exp(-i * 1.1) + .124 * Math.sin(theta));
    const z = -D * (1.16 * Math.sin(theta) + (o.disc ? -.045 : .194) - .163*Math.exp(-i));
    const y = Math.pow(1 - k, 2) * (o.quad ? .309 : .192) - .135;
    hand.plume([.17 * (1 - k), -.008, -.04 - .13 * k], [x, y, z], [0, 1, 0],
      L * (o.disc ? .122 : .119), .036, mid, edge, -.065, i < 2 ? glint : bar, !!o.disc || i > 4);
    for (const side of [1, -1]) {
      hand.plume([.02, .018 * side, -.115], [x * .65, .043 * side + .53 * y, z * .62 - .045], [0, side, 0],
        .107 * L, .048, cover, side > 0 ? mid : mixc(cover, glint, .23), .106,
        side > 0 ? mixc(glint, cover, .25 + .25 * Math.sin(i * 2.1)) : null, true);
    }
    if (i % 2 === 0) hand.plume([-.08, 0, -.1], [x * .46, .07, z * .43 - .015],
      [0, 1, 0], .102 * L, .056, mid, cover, .11);
  }
  // The alula defines the wrist even edge-on.
  for (let i = 0; i < 3; i++) {
    hand.plume([-.13, .016, -.08], [.48 + i * .15, .09 - .03 * i, .118 - i * .13], [0, 1, 0],
      .108, .064, mid, i === 0 ? glint : cover, .074);
  }
  palm.position.set(L, 0, shoulderLine(1));
}

function skyBirdHead(o, head, featherMat, palette) {
  const face = new SkySurface(o.distant), eyes = new SkySurface(o.distant), bill = new SkySurface(o.distant);
  const { cover, mid, edge, glint } = palette;
  const owl = !!o.disc, gryphon = !!o.quad, cream = rgb(o.face), shadow = mixc(mid, skyInk, .45);
  const crown = owl ? rgb(o.head) : cream;
  const snow = mixc(cream, rgb(0xffffff), .46);
  const radius = owl ? .59 : gryphon ? .44 : .35;
  const iris = rgb(o.eye), pupilRim = rgb(0x3d315e);
  head.scale.setScalar(radius);
  face.profile([[-1.2, -.12, .34, .41], [-.85, -.07, .84, .84], [-.37, 0, .98, .97],
    [.1, 0, 1, .97], [.44, -.02, .9, .88], [.64, -.07, .77, .77],
    [.82, -.11, .5, .52], [.89, -.15, .14, .22]], (s) => mixc(cream, crown, smooth(-.76, .45, s)), 24);
  // Ruff feathers project past the back of the head, leaving an uneven cut at the throat.
  for (let j = 0; j < 18; j++) {
    const a = TAU * (j + .5) / 18, c = Math.cos(a), s = Math.sin(a), k = j % 3;
    const out = .99 + .093 * (1 - s) + k * .04;
    face.plume([.72*c, .71*s, .50], [out*c, out*s - .29, -.89 - .19*k - .28*s],
      [c,s,0], .32, .132, crown, owl ? mid : mixc(cream, cover, .24), .19);
  }
  for (const side of [-1, 1]) {
    // Goal is binocular overlap from head-on and a readable iris in profile.
    const turn = (owl ? .38 : .784) * side;
    const ex = side * (owl ? .436 : .679), ey = owl ? .036 : .073, ez = owl ? .829 : .598;
    const r = owl ? .279 : .237;
    const socket = (surface, dx, dy, dz, w, h, depth, color, tilt = 0) => {
      surface.oval([ex + dx * Math.cos(turn) + dz * Math.sin(turn), ey + dy, ez + dz * Math.cos(turn) - dx * Math.sin(turn)],
        [r * w, r * h, r * depth], color, turn, side * tilt, w >= .5 ? 20 : 9);
    };
    if (owl) {
      const disc = rgb(o.disc);
      socket(face, .028*side, -.051, -.157, 2.22, 2.36, .76, shadow);
      socket(face, .028*side, -.063, -.101, 2.08, 2.24, .668, disc);
      // Radiating flecks around the paired facial discs.
      for (let i = 0; i < 12; i++) {
        const a = -.99 + i * .209, c = Math.cos(a), s = Math.sin(a);
        const root = [( .44 + c * .25 ) * side, s * .31, .83 - .092 * c];
        face.plume(root, [( .44 + c * .715 ) * side, s * .73 - .07, .668 - .164 * c], [side*.4, 0, 1],
          .123, .06, disc, i % 3 ? cream : glint, .048);
      }
      for (let i = 0; i < 4; i++) {
        face.plume([side * (.36 + i*.092), .35, .21], [side * (1.24 - i*.045), 1.57 - .22*i, -.53 - .14*i],
          [side*.28, .28, 1], .246, .108, mid, i === 0 ? glint : edge, .23);
      }
    } else {
      // Harpy's dark tear stripe and gryphon's blue under-eye.
      face.plume([side * .39, .079, .75], [side*1.1, -.51, -.58], [side, 0, .29],
        .235, .144, shadow, gryphon ? mid : edge, .29);
      for (let i = 0; i < 3; i++) face.plume([side*.641, -.147 - .15*i, .584],
        [side*(1.244 - i*.075), -.37 - i*.308, -.95 + i*.196], [side, -.2, .45],
        .183, .105, cream, i === 0 ? glint : snow, .31);
      if (gryphon) {
        face.plume([side*.55, .37, .16], [side*.99, 1.39, -1.26], [side*.28,.52,1], .31, .135, cream, mid, .178);
        face.plume([side*.68, .45, .22], [side*.983, 1.24, -.95], [side*.28,.52,1], .175, .07, edge, glint, .24);
      }
    }
    socket(face, 0, 0, -.029, 1.52, 1.29, .56, owl ? cream : shadow, .24);
    socket(face, 0, 0, .018, 1.301, 1.18, .474, skyInk, .19);
    socket(eyes, 0, -.012, .094, .970, .871, .362,
      (y,z) => skyTone(iris, .39 + .85*smooth(.70,-.55,y) + .25*z), .15);
    socket(eyes, -.022 * side, -.008, .149, .546, .581, .255, (s,z)=>mixc(skyInk, pupilRim, smooth(.42,.86,s)*Math.max(0,z)));
    socket(eyes, -.058, .056, .21, .166, .166, .13, rgb(0xfffce9, 3));
    socket(eyes, .051, -.066, .205, .074, .074, .09, glint);
    // Swept eyebrows meet at the cere. The lower line casts a hard shadow across each socket.
    face.sweep([[.07*side, .041, .959, .035], [.31*side, .151, .975, .13],
      [.66*side, .301, .887, .127], [.93*side, .46, .60, .117], [1.19*side, .68, .12, .012]], owl ? glint : shadow, mid, 8);
    face.sweep([[.025*side, .184, .849, .056], [.33*side, .31, .923, .16],
      [.66*side, .494, .80, .175], [1.01*side, .654, .45, .128], [1.22*side, .85, -.23, .01]],
      snow, owl ? mid : cream, 10);
    if (!owl) bill.oval([.311*side, .063, 1.217], [.096, .039, .019], skyInk, side*1.151, side*.241);
  }
  if (owl) {
    bill.profile([[.64, -.23, .19, .28], [.91, -.17, .19, .26], [1.1, -.217, .159, .205],
      [1.2, -.32, .081, .135], [1.237, -.482, .016, .016]], s => mixc(skyBronze, skyGold, .56 + .42*s), 10);
    face.plume([0, .88, .22], [0, .027, 1.116], [0,1,1], .22, .097, crown, glint, .132);
  } else {
    // Both mandibles are solid. The tip curves back under the lower bill.
    const beak = gryphon ? skyGold : rgb(0x514056), base = gryphon ? skyBronze : skyInk;
    bill.profile([[.47, -.21, .43, .205], [.87, -.229, .398, .148], [1.22, -.271, .286, .148],
      [1.448, -.32, .106, .071]], s => s > .25 ? skyInk : base);
    bill.profile([[.44, -.025, .425, .22], [.77, .014, .458, .28], [1.13, -.005, .37, .244],
      [1.39, -.061, .286, .239], [1.55, -.208, .20, .253], [1.592, -.385, .136, .17],
      [1.551, -.545, .07, .091], [1.468, -.688, .014, .014]],
      (s,z,i) => s < -.5 && i < 4 ? skyInk : mixc(base, beak, (.68 + .29*s) * smooth(8, 4, i)));
    for (let j = -2; j <= 2; j++) {
      const k = Math.abs(j);
      face.plume([j*.145, .51, .59], [j*.45, (gryphon ? 1.17 : 1.95) - .32*k, -2.22 + .26*k],
        [j*.22,1,.34], .31, .151, gryphon ? cream : mid, k === 1 ? glint : gryphon ? cover : edge, .48);
    }
  }
  face.mesh(head, featherMat);
  bill.mesh(head, skySilk({ r:.32, m:.32 }));
  return eyes.mesh(head, skyLight(), false);
}
function skyBirdLeg(leg, o, p, hind) {
  const owl = !!o.disc, front = o.quad && !hind;
  const fur = rgb(o.back);
  if (hind) {
    leg.oval([0, -.112, -.02], [.253,.456,.393], fur, 0, 0, 14);
    leg.sweep([[0,-.292,.07,.183],[0,-.413,-.08,.185],[0,-.39,-.52,.114],
      [0,-.412,-.65,.097],[0,-.524,-.85,.112]], fur, rgb(o.belly), 10);
    leg.oval([0,-.53,-.883], [.143,.135,.21], rgb(o.belly));
    for (let j = -1; j <= 1; j++) leg.oval([j*.084,-.587,-1.01+.03*j*j],[.062,.084,.13],rgb(o.belly));
    return;
  }
  const z = front ? .73 : owl ? -.32 : .296, y = front ? -.60 : owl ? -.36 : -.49;
  const down = front ? rgb(o.head) : p.mid;
  leg.sweep([[0,.065,0,.16],[0,-.12,-.022,.194],[0,y*.53,z*.11,.136],
    [0,y*.73,z*.52,.069],[0,y,z,.096]], down, skyBronze, 10);
  for (let i = 0; i < 7; i++) {
    const a = TAU * i / 7, x = Math.cos(a), f = Math.sin(a);
    leg.plume([.101*x,.02,.101*f],[.174*x,y*.58-.093, .17*f-.061],[x,0,f],.112,.048,down,front ? p.cover : rgb(o.belly),.062);
  }
  leg.sweep([[0,y*.61,z*.276,.097],[0,y*.70,z*.48,.095],[0,y*.78,z*.62,.085],[0,y*.83,z*.713,.081],[0,y,z,.104]], skyGold, skyBronze);
  if (!owl) {
    leg.sweep([[0,y*.67,z*.431,.105],[0,y*.733,z*.546,.108],[0,y*.778,z*.604,.101]], p.edge, p.mid);
    leg.sweep([[0,y*.758,z*.58,.108],[0,y*.79,z*.64,.106]],skyBronze,skyGold);
  }
  for (let i = -1; i <= 1; i++) {
    const dx = .155*i, end = z + .263 - .05*i*i;
    leg.sweep([[0,y,z,.069],[dx*.61,y-.02,z+.086,.062],[dx,y-.068,end,.046]], skyBronze, skyGold);
    leg.sweep([[dx,y-.068,end,.047],[dx,y-.111,end+.043,.042],[dx,y-.192,end+.029,.028],
      [dx*.89,y-.256,end-.049,.004]], skyInk, p.edge);
  }
  leg.sweep([[0,y,z-.045,.053],[0,y-.045,z-.151,.053],[0,y-.135,z-.17,.036],[0,y-.207,z-.128,.004]], skyBronze, skyInk);
}
function bird(o) {
  const g = new T.Group(), body = skyJoint(g), head = skyJoint(body);
  head.name = 'Bird · head';
  const owl = !!o.disc, gryphon = !!o.quad;
  const p = {
    cover: rgb(o.cov), mid: rgb(o.wing0), edge: rgb(o.wing1),
    bar: rgb(gryphon ? 0x658fdd : owl ? o.ghost ? 0x7554bb : 0x817181 : 0xe65f38),
    glint: rgb(gryphon ? 0xaafcff : owl && o.ghost ? 0xd9bbff : 0xffc56c)
  };
  const mat = skySilk({ grain: {scale: 19, amt: .109}, e:o.glow || 0, ei:o.glowI * .21 || 0 });
  const torso = new SkySurface(o.distant), back = rgb(o.back), belly = rgb(o.belly), crown = rgb(o.head);
  const length = o.len, width = owl ? .56 : gryphon ? .50 : .391;
  const neck = o.neckUp + (gryphon ? .18 : .052);
  const stations = [[-.54, -.064, .12, .15], [-.46, -.047, .5, .57], [-.34, -.01, .78, .83], [-.22, 0, .8, .83],
    [-.122, .006, .866, .928], [0, 0, 1, 1.04], [.11, 0, 1.094, 1.16], [.20, .047, 1, 1.12],
    [.29, neck*.36, .823, .959], [.402, neck*.86, .72, .702], [.465, neck, .58, .51]];
  torso.profile(stations.map(([z,y,w,h])=>[length*z,y,width*w,width*h]),
    (s,z) => mixc(belly, gryphon && z > .41 ? crown : back, smooth(-.77, .18, s)), 24);
  for (let j = 0; j < 16; j++) {
    const a = TAU*(j+.5)/16, x = Math.cos(a), y = Math.sin(a);
    for (let i = 0; i < (gryphon ? 2 : 4); i++) {
      const k = .34 - i*.153, z = length*k, r = width * (1.04 - .12 * (i - 1)**2);
      const light = mixc(belly, p.cover, smooth(-.95, .15, y));
      const c = gryphon ? crown : i < 1 ? rgb(o.face) : light;
      torso.plume([x*r*.7, y*r*.73 + (i === 0 ? neck*.56 : .02), z],
        [x*r*1.16, y*r*1.24-.065, z-.23*length-.071*(j%2)],
        [x,y,0], .356*width, .124*width, c, mixc(c, back, i%2 ? .5 : .27), r*.333);
    }
  }
  if (!gryphon) {
    for (let j=0; j < 12; j++) {
      const a = TAU * j / 12, x = Math.cos(a), y = Math.sin(a);
      const base = mixc(belly, back, smooth(-.88,.12,y));
      torso.plume([x*width*.73, y*width*.73, -.145*length],
        [x*width*.638, y*width*.24-.059, -length*(.56 + .05*y*y)], [x,y,0], width*.32, .059,
        base, mixc(base, p.mid, .56), width*.355);
    }
  }
  if (gryphon) {
    for (const side of [-1,1]) {
      for (let j=0; j<4; j++) {
        const a = (.37 + .31*j), x = Math.cos(a)*side, y = Math.sin(a);
        torso.plume([x*.317,y*.316,.36],[x*.48,.48*y,-.73+.138*j],[x,y,0],.163,.074,
          p.mid,j===1 ? p.cover : p.edge,.178, j===0 ? skyGold : undefined);
      }
    }
  }
  torso.mesh(body, mat);
  const gaze = skyBirdHead(o, head, mat, p);
  head.position.set(0, neck, .442*length);
  const legs = [];
  const arm = new SkySurface(o.distant), hand = new SkySurface(o.distant), feet = new SkySurface(o.distant);
  skyBirdLeg(feet, o, p, false);
  const left = skyJoint(body, width * .64, .18, .135*length);
  const wrist = skyJoint(left);
  skyWing(o, arm, hand, wrist, p);
  const wingMat = skySilk({ r:.713, grain:{scale:19,amt:.108}, e:o.edge || 0, ei: gryphon ? .031 : owl ? .052 : .097 });
  arm.mesh(left, wingMat); hand.mesh(wrist, wingMat).name = 'Bird · primaries';
  const right = left.clone(); right.scale.x = -1;
  left.name = 'Bird · left wing'; right.name = 'Bird · right wing';
  right.position.x *= -1; body.add(right);
  const arms = [[left, wrist], [right, right.children[0]]];
  const foot = feet.mesh(body, skySilk());
  foot.position.set(.52*width, -.64*width, length * (gryphon ? .184 : -.116));
  legs.push(foot);
  if (gryphon) {
    const rear = new SkySurface(o.distant);
    skyBirdLeg(rear, o, p, true);
    const paw = rear.mesh(body, mat);
    paw.position.set(.46*width, -.076, -.33*length);
    legs.push(paw);
  }
  for (const leg of legs.slice()) {
    const mirror = leg.clone();
    mirror.position.x *= -1; body.add(mirror); legs.push(mirror);
  }
  const fan = new SkySurface(o.distant), tail = skyJoint(body, 0, -.041, -.39*length);
  let lion, tuft;
  if (gryphon) {
    lion = SpineBody(25, 9, k => [.102 - .056*k,.102 - .056*k],
      (k, a) => mixc(back, belly, .32 - .27*Math.sin(a)), mat);
    body.add(lion.mesh);
    lion.points = lion.frames.map(() => V3());
    for (let i = 0; i < 7; i++) {
      const x = Math.cos(TAU*i/7), y = Math.sin(TAU*i/7);
      fan.plume([0,0,.075], [.047*x,.146*y,-.377-.16*x*x], [x,y,0], .095, .066, back, p.edge, .096);
    }
    tuft = fan.mesh(body, mat);
  } else {
    for (let i = -5; i <= 5; i++) {
      const k = i/5, a = k * (owl ? .59 : .489);
      const l = (o.tailL || 1.49) * (1 - (owl ? .11 : .306) * k*k);
      fan.plume([k*.14,0,0],[Math.sin(a)*l,-.084*k*k,-Math.cos(a)*l],[0,1,0], .141,.044,p.mid,p.edge,.039,p.bar,true);
    }
    fan.mesh(tail, mat);
  }
  const storm = [];
  if (gryphon) {
    for (const [, joint] of arms) {
      const flash = new SkySurface(o.distant);
      const arc = [[0,.18,.015,.007],[.38,.188,.12,.014],[.316,.174,.23,.012],
        [.89,.19,.086,.013],[.81,.16,.195,.01],[1.7,.108,-.14,.002]];
      flash.sweep(arc, p.glint, rgb(0xf4ffff,3), 4);
      storm.push(flash.mesh(joint, skyLight(), false));
    }
  }
  const phase = o.phase ?? Math.random()*10;
  function update(t) {
    t += phase;
    const cycle = t*o.flap, stroke = Math.sin(cycle), recover = smooth(-.16,1,-Math.cos(cycle));
    body.position.y = .083*stroke;
    body.rotation.set(-.057*Math.cos(cycle), .047*Math.sin(t*.7), .073*Math.sin(t*.89));
    head.rotation.set(.044+.036*Math.cos(cycle), (owl ? .37 : .19)*Math.sin(t*.91), -.07*Math.sin(t*.86));
    const blink = (t - phase > .23) ? smooth(.062,.009,Math.abs(Math.sin(.687*t))) : 0;
    gaze.scale.y = 1-.973*blink;
    gaze.position.y = (owl ? .036 : .073)*blink;
    // The primary feathers yield under load just before recovery. This
    // rounds out the end of the downstroke without shrinking the wingspan.
    const flex = (gryphon ? 1 : .37) * smooth(.36, 1.079, .945 * stroke - .571 * Math.cos(cycle));
    for (const [a,w] of arms) {
      // The reflected shoulder is rotated in body space, while its wrist
      // already inherits the reflection. Mirror the shoulder rotations once.
      const side = a.scale.x;
      a.rotation.set(.04-.083*Math.cos(cycle), side*recover*.18,
        side * (.21 - stroke*(o.flapAmp || .642) + .065*flex), 'ZYX');
      w.rotation.set(.036 + .16*recover, -.06 + recover*.44, -.197 + .397*Math.cos(cycle) - .067*stroke + .223*flex, 'ZYX');
    }
    for (let i = 0; i < legs.length; i++) legs[i].rotation.set(.166*Math.sin(cycle-.6-i*.92), 0, .12*Math.sign(legs[i].position.x));
    tail.rotation.set(-.061+.134*Math.cos(cycle-.65), .13*Math.sin(t*1.45), .06*Math.sin(t*1.23));
    if (lion) {
      for (let j = 0; j < lion.points.length; j++) {
        const k = j / (lion.points.length-1);
        lion.points[j].set(.46*k*Math.sin(t*1.8-k*4), -.07+.63*k*k-.39*Math.sin(k*Math.PI)
          + .136*k*Math.sin(t*2-k*3), -length*.466-k*1.723);
      }
      lion.update(lion.points);
      onFrame(tuft,lion.frames[24]);
      for (let i = 0; i < storm.length; i++) {
        const pulse = Math.pow(Math.max(0, Math.sin(t*3.1+i*.81)), 13);
        storm[i].visible = pulse > .21;
        storm[i].material.color.setScalar(.27 + 2*pulse);
      }
    }
  }
  update(0);
  return { obj:g, update, flying:true };
}

/* ----------------------------------------------- the Void Behemoth (Starfall) */
function behemoth(o = {}) {
  const g = new T.Group(), body = skyJoint(g);
  const hide = new SkySurface(o.distant), light = new SkySurface(o.distant), trim = new SkySurface(o.distant);
  const midnight = rgb(0x181b49), indigo = rgb(0x383777), cobalt = rgb(0x4561a2);
  const silver = rgb(0x96b8d6), pearl = rgb(o.glow || 0x61e2fd, 1.65), ice = rgb(0xa1eaf8);
  const skin = skySilk({r:.48,m:.24,grain:{scale:4,amt:.124}});
  const metal = skySilk({r:.33,m:.52});
  // Waterlines from flukes to chin. Width, seam height and depth above and
  // below the line are independently controlled to get the broad, flat snout.
  const rows = [
    [-4.68,.21,-.06,.134,.134],[-4.25,.239,-.06,.242,.214],[-3.72,.299,-.049,.408,.365],
    [-3.02,.39,-.034,.62,.52],[-2.42,.55,-.026,.76,.656],[-1.79,.812,-.034,.882,.873],
    [-1.19,1.113,-.043,1.062,1.037],[-.64,1.313,-.067,1.228,1.134],[0,1.461,-.083,1.39,1.244],
    [.54,1.525,-.124,1.45,1.288],[1.02,1.577,-.145,1.45,1.31],[1.31,1.594,-.17,1.42,1.30],
    [1.61,1.584,-.19,1.38,1.27],[1.92,1.549,-.17,1.33,1.23],[2.24,1.48,-.098,1.177,1.145],
    [2.6,1.39,.054,.925,1.079],[3.02,1.25,.193,.678,.989],[3.54,1.004,.274,.456,.863],
    [3.96,.724,.295,.317,.661],[4.21,.436,.297,.217,.421],[4.33,.232,.285,.152,.242],[4.389,.06,.27,.04,.07]
  ];
  function surface(i,a,pad=0) {
    const [z,w,y,t,b] = rows[i], s = Math.sin(a);
    return [(w+pad)*Math.cos(a),y+(s>0 ? t+pad : b+pad)*s,z];
  }
  hide.rings(96,rows.length,(i,j,a)=>{
    const [x,y,z] = surface(i,a), s = Math.sin(a);
    const pleat = s<0 ? smooth(-.09,-.43,s)*smooth(-3.02,.03,z) : 0;
    const groove = j%3 === 0 ? .91 : 0, rib = 1 - .046*groove*pleat;
    const dorsal = mixc(cobalt,midnight,smooth(-.18,.85,s));
    const c = mixc(dorsal,mixc(silver,indigo,.78*groove),pleat);
    const seam = (j===0 || j===48) && i>=12;
    const color = seam ? skyInk : s>.03 && s<.11 ? mixc(c,indigo,.48) : c;
    hide.point(x*rib*(seam ? .95 : 1), y*rib, z, color);
  });
  const random = rng(o.seed || 31);
  for (const side of [-1,1]) {
    const point = (i,a,d=0) => {
      const [x,y,z] = surface(i,a,d);
      return [side*x,y,z];
    };
    const mouth = [], jaw = [], lip = [];
    for (let i = 12; i < rows.length; i++) {
      const r = (i===12 || i===21) ? .032 : .069;
      mouth.push([...point(i,0,.007),r]);
      jaw.push([...point(i,-.121,.015),r*1.23]);
      lip.push([...point(i,.068,.016),r*.52]);
    }
    mouth.push([0,.27,4.421,.042]); lip.push([0,.316,4.408,.034]);
    jaw.push([0,.194,4.411,.052]);
    hide.sweep(mouth,skyInk,skyInk);
    hide.sweep(jaw,cobalt,silver);
    trim.sweep(lip,skyBronze,skyGold);
    // Deep orbit, hood, iris and glancing reflection sit outside the jaw hinge.
    const eye = (mesh,x,y,z,w,h,l,c,angle=.0) =>
      mesh.oval([side*x,y,z],[l,h,w],c,side*Math.PI*.5,side*angle,14);
    eye(hide,1.54,.025,1.639,.157,.259,.452,midnight,.17);
    eye(trim,1.594,.014,1.66,.134,.161,.285,skyGold,.17);
    eye(light,1.649,.022,1.653,.119,.133,.23,skyInk,.17);
    eye(light,1.709,.016,1.694,.085,.101,.136,rgb(o.eye || 0x83faff,2.4));
    eye(light,1.776,.026,1.699,.028,.082,.045,midnight);
    eye(light,1.793,.066,1.746,.025,.022,.026,rgb(0xffffff,3));
    hide.sweep([[1.552*side,.024,2.09,.014],[1.63*side,.207,1.84,.084],[1.649*side,.273,1.57,.12],
      [1.554*side,.408,1.18,.091],[1.398*side,.741,.539,.054],[1.201*side,.831,-.03,.012]], cobalt,midnight,10);
    trim.sweep([[1.625*side,.195,1.91,.012],[1.69*side,.285,1.645,.032],[1.61*side,.404,1.273,.051],
      [1.47*side,.694,.728,.037],[1.31*side,.883,.25,.008]],skyIvory,skyBronze);
    const comet = [], trail = [];
    for (let i=2; i<=11; i++) {
      const a=.06+ .252*Math.sin(i*.527-.53);
      comet.push([...point(i,a,.009),i===2 ? .005 : .017]);
      trail.push([...point(i,a+.046,.012),i===2 ? .005 : .012]);
      if (i%2===0) light.oval(point(i,a,.037),[.035,.04,.068],pearl,0,0,7);
    }
    trim.sweep(comet,skyBronze,skyGold,6);
    hide.sweep(trail,indigo,midnight,5);
    // Tubercles along the rostrum and the two raised spiracles at its crown.
    for (let j=14; j<20; j++) {
      const r=.091-(j-14)*.007;
      hide.oval(point(j,.394,.015), [r,r,r*1.25],indigo);
      light.oval(point(j,.394,r*.96), [r*.36,r*.4,r*.4],ice,0,0,6);
    }
    hide.oval([.16*side,1.17,1.841],[.181,.139,.351],indigo,side*.15);
    hide.oval([.161*side,1.279,1.808],[.076,.037,.193],skyInk,side*.15);
    // A ceremonial gilded arc crosses the brow like a chart of the heavens.
    const diadem = [];
    for (let j=0;j<=13;j++) {
      const a=.29+j*.098;
      diadem.push([...point(15,a,.023),.031 + .009*Math.cos(j*1.8)]);
      if (j%3===0) light.oval(point(15,a,.058),[.049,.049,.051],pearl,0,0,7);
    }
    trim.sweep(diadem,skyBronze,skyGold);
    for (let j=0; j<(o.distant ? 32 : 58); j++) {
      const i = 3+Math.floor(random()*13), a = random()*1.19+.15;
      const r = .012+.037*random()**3;
      const pos=point(i,a,.014);
      const k = random(), next = point(i+1,a,.014);
      for (let axis=0; axis<3; axis++) pos[axis] = lerp(pos[axis],next[axis],k);
      light.oval(pos,[r,r,r*1.39],skyTone(ice,.55+random()*1.27),0,0,5);
    }
  }
  trim.plume([0,.671,3.37],[0,1.253,2.01],[0,1,.44],.198,.134,skyGold,skyBronze,.118);
  light.oval([0,1.209,2.609],[.11,.081,.151],pearl);
  for (let j=0; j<6; j++) {
    const [z,,y,t]=rows[12-j];
    const size = j===0 ? 1.1 : .93-.076*j;
    hide.plume([0,y+t-.154,z],[0,y+t+size*.68,z-size*1.38],[0,1,.45],
      size*.143,size*.27,indigo,cobalt,.055,skyGold);
  }
  // Two quadrature bends carry the complete hide, ornament and lights in
  // one travelling wave. Only their weights change from frame to frame.
  const moving = [hide.mesh(body,skin),trim.mesh(body,metal),light.mesh(body,skyLight(),false)];
  function wave(z) {
    const f=clamp((1.32-z)/6,0,1);
    return [1.12*f*f, f*3.38];
  }
  for (const m of moving) {
    const geo = m.geometry, vertex = geo.attributes.position;
    geo.morphTargetsRelative = true;
    // For a vertical shear f(z), the corresponding normal moves by
    // -f'(z) * normal.y along z. This keeps highlights on the moving tail.
    if (geo.attributes.normal) geo.morphAttributes.normal = [];
    geo.morphAttributes.position = [Math.sin,Math.cos].map(fn => {
      const target = new T.BufferAttribute(new Float32Array(vertex.count*3),3);
      const normals = geo.attributes.normal && new T.BufferAttribute(new Float32Array(vertex.count*3),3);
      for (let i=0;i<vertex.count;i++) {
        const [h,a] = wave(vertex.getZ(i));
        target.setY(i,h*fn(-a));
        if (normals) {
          const f=a/3.38;
          const slope=1.12/6*(3.38*f*f*fn(-a+Math.PI*.5)-2*f*fn(-a));
          normals.setZ(i,-slope*geo.attributes.normal.getY(i));
        }
      }
      if (normals) geo.morphAttributes.normal.push(normals);
      return target;
    });
    m.updateMorphTargets();
  }
  // Sweep elliptic foils along the span. The flukes have a crescent notch,
  // while the pectorals have a pale, scalloped leading edge.
  function flipper(tail) {
    const foil = new SkySurface(o.distant), dots = new SkySurface(o.distant);
    const span = tail ? 2.66 : 3.324;
    const front = k => tail ? .22-.29*k-1.03*k*k : .334+.15*Math.sin(3*k)-1.642*k*k+.039*Math.cos(41*k);
    const back = k => tail ? -.689-.594*k-.347*Math.sin(k*Math.PI) : -.488-1.024*k-.11*Math.sin(4*k);
    const sections = o.distant ? 17 : 38, sides = 20;
    foil.rings(sides,sections+1,(i,j,a)=>{
      const k = i/sections, c = Math.cos(a), s = Math.sin(a);
      const z = lerp(front(k),back(k),.5-.5*c), depth=(tail ? .17 : .222)*(.98-.94*k);
      const y = (tail ? .15 : -.29)*Math.sin(k*Math.PI) + .23*k*k - depth*s;
      let col = mixc(indigo, cobalt, smooth(.235,.86,k));
      col = mixc(col, silver, smooth(.46,.95,k)*.68 + .18*(s>0));
      if (j===0 || j===10) col = skyGold;
      if (j===2 || j===18) col = midnight;
      if (j===7 || j===13) col = ice;
      foil.point(span*k,y,z,col);
    });
    for (let j=1; j<=6; j++) {
      const k=j*.149;
      const y=(tail ? .15 : -.29)*Math.sin(k*Math.PI)+.23*k*k;
      dots.oval([span*k,y,front(k)],[.061,.058,.063],pearl,0,0,6);
    }
    const joint = new T.Group();
    foil.mesh(joint,skin); dots.mesh(joint,skyLight(),false);
    return joint;
  }
  const fluke = skyJoint(body,0,-.06,-4.68), fin = flipper(true), arm = flipper(false);
  const left = arm, right = arm.clone(), other = fin.clone();
  left.position.set(1.224,-.416,.757);
  right.position.set(-1.224,-.416,.757); right.scale.x = other.scale.x = -1;
  fluke.add(fin,other); body.add(left,right);
  const phase = o.phase ?? Math.random()*10;
  function update(t) {
    t=(t+phase)*.837;
    body.rotation.set(-.071*Math.sin(t),.077*Math.cos(t*.69),.105*Math.sin(t*.816));
    for (const m of moving) {
      m.morphTargetInfluences[0]=Math.cos(t);
      m.morphTargetInfluences[1]=Math.sin(t);
    }
    fluke.position.y=-.06+1.12*Math.sin(t-3.38);
    fluke.rotation.x=.428*Math.sin(t-3.987);
    left.rotation.z=-.401+.271*Math.cos(t);
    right.rotation.z=.401-.271*Math.cos(t+.15);
    left.rotation.y=.14+.109*Math.sin(t); right.rotation.y=-left.rotation.y;
  }
  update(0);
  return {obj:g,update,flying:true};
}

/* --------------------------------------------------------- the Comet Sprite */
function cometSprite(o = {}) {
  const g = new T.Group(), body = skyJoint(g), halo = skyJoint(body,0,0,-1.062);
  const nucleus = new SkySurface(o.distant), filigree = new SkySurface(o.distant), shine = new SkySurface(o.distant);
  const navy = rgb(0x1d214f), opal = rgb(o.color || 0x8ff6ff,1.19), turquoise = rgb(0x1399ba);
  const blue = rgb(0x4866da), white = rgb(0xe7fffc,1.81);
  const mercury = skySilk({r:.24,m:.53});
  nucleus.oval([0,0,0],[.494,.526,.452], (s,z) =>
    mixc(mixc(navy,turquoise,smooth(-.5,.96,s)),skyInk,smooth(.28,.95,z)),0,0,24);
  for (const side of [-1,1]) {
    const eye = (x,y,z,w,h,d,c) => shine.oval([x*side,y,z],[w,h,d],c,.384*side,.19*side,14);
    eye(.18,-.027,.393,.086,.144,.049,skyInk);
    eye(.18,-.027,.423,.067,.121,.031,rgb(0x39d9ff,1.2));
    eye(.173,-.014,.446,.034,.082,.023,white);
    eye(.268,-.14,.357,.028,.022,.02,skyGold);
    filigree.sweep([[.025*side,.154,.422,.012],[.163*side,.187,.405,.039],[.343*side,.274,.258,.047],
      [.513*side,.411,.117,.033],[.66*side,.646,-.097,.004]], skyGold,skyIvory);
    for (let j=0; j<4; j++) {
      const y=.37-.227*j;
      const x=.41-.037*Math.abs(j-1.5);
      nucleus.plume([x*side,y,.112],[(.49+.064*Math.cos(j))*side,y*1.61,-.38-.13*j],
        [side,y,.33],.162,.091,blue,turquoise,.095,skyIvory);
    }
  }
  for (let j=0;j<4;j++) {
    const a = j*Math.PI*.5;
    const x=Math.cos(a),y=Math.sin(a);
    shine.plume([0,.19,.428],[x*.093,.19+y*.142,.392-y*.053],[0,0,1],.032,.019,white,opal);
    const s=y>0 ? .985 : .768;
    nucleus.plume([x*.19,y*.17,.057],[x*s,y*s,-.096],[0,0,1],.168,.117,navy,turquoise,.154,skyIvory);
    shine.oval([x*.515,y*.515,.244],[.044,.044,.056],opal);
  }
  for (let j=0; j<8; j++) {
    const x=Math.cos(j*TAU/8), y=Math.sin(j*TAU/8);
    filigree.plume([0,0,-.382],[.52*x,.52*y,-.213],[0,0,-1],.061,.042,skyBronze,skyGold,.145);
  }
  shine.oval([0,0,-.441],[.158,.158,.08],opal);
  nucleus.mesh(body,skySilk({m:.34,r:.258,e:0x101b49,ei:.63}));
  filigree.mesh(body,mercury);
  shine.mesh(body,skyLight(),false);
  const crown = new SkySurface(o.distant);
  for (let j=0; j<8; j++) {
    const arc=[];
    for (let i=0; i<=9; i++) {
      const a=(j+i/9)*TAU/8, x=Math.cos(a), y=Math.sin(a);
      arc.push([x*.735,y*.735,.062*Math.sin(3*a),i ? .016 : .031]);
      if (!i) crown.plume([x*.648,y*.648,.062*Math.sin(3*a)],[x*.869,y*.869,.062*Math.sin(3*a)],[0,0,1],.058,.049,skyGold,skyIvory);
    }
    crown.sweep(arc,skyGold,skyBronze,6);
  }
  crown.mesh(halo,mercury).name='Comet · halo';
  const glow = glowSprite(0x62eeff,2.69,.43,1.53);
  halo.add(glow);

  // Translucent fore and hind wings with a raised leading vein. The short
  // cross veins follow the same cambered surface as the glass between them.
  const pairs = [];
  for (let k=0; k<2; k++) {
    const pivot = skyJoint(body,.289,k ? -.146 : .106,-.125);
    const wing = new SkySurface(), veins = new SkySurface(o.distant);
    const length = k ? .988 : 1.304;
    function point(u,v) {
      const w = Math.sin(Math.PI*u)**.786*(.216+.184*u);
      return [length*u, (k ? -.704 : .84)*u + (k ? -.123 : -.089)*Math.sin(Math.PI*u) + w*v,
        -.46*u+.13*Math.sin(Math.PI*u)-w*v*v*.36];
    }
    const n = o.distant ? 12 : 21;
    for (let j=0; j<=n; j++) for (let i=0; i<7; i++) {
      const u=j/n,v=(i-3)/3;
      const c=mixc(blue,opal,smooth(.13,1,u));
      const q=wing.point(...point(u,v),skyTone(c,.252+.553*v*v+.218*Math.sin(4*u)**2));
      if (i && j) wing.i.push(q-8,q-1,q,q-8,q,q-7);
    }
    for (let v of [-1,-.46,.32,1]) {
      const arc=[];
      for (let j=0; j<=12; j++) arc.push([...point(j/12,v),.011+(v===1 ? .005 : -.005)]);
      veins.sweep(arc,turquoise,opal,5);
    }
    for(let i=1; i<=5; i++) {
      const u = i*.119+.118;
      veins.sweep([[...point(u,-1),.003],[...point(u+.094,-.46),.008],[...point(u+.134,.32),.004],
        [...point(u+.112,1),.003]],blue,opal,4);
    }
    wing.mesh(pivot,G(0xffffff,{vc:true,t:true,o:.63,ds:true,add:true}),false).name='Comet · wing';
    veins.mesh(pivot,skyLight(),false).name='Comet · veins';
    const mirror=pivot.clone(); mirror.scale.x=-1; mirror.position.x*=-1; body.add(mirror);
    pairs.push([pivot,mirror]);
  }

  // Remember the orbit analytically. Each sample trails by the same elapsed
  // time at 30 or 120 Hz, and each thread follows the turning nucleus.
  const count=62, threads=3;
  const stream = new SkySurface(), dust = new T.BufferGeometry();
  const sparks = new T.BufferAttribute(new Float32Array(3*count),3).setUsage(T.DynamicDrawUsage);
  dust.setAttribute('position',sparks);
  for (let j=0; j<threads; j++) for (let i=0; i<count; i++) {
    const u=i/(count-1), c=mixc(opal, j===2 ? skyGold : rgb(j ? 0xe881ff : 0xff509e,1.92), smooth(.02,.5,u));
    for (let k=0;k<3;k++) {
      const q=stream.point(0,0,0,skyTone(c,(k===1 ? .791 : .041)*(1-u)**1.53));
      if (i && k) stream.i.push(q-4,q-1,q,q-4,q,q-3);
    }
  }
  const train=stream.mesh(g,G(0xffffff,{t:true,add:true,ds:true,vc:true}),false);
  const pos=train.geometry.attributes.position.setUsage(T.DynamicDrawUsage);
  const mote = new T.Points(dust,new T.PointsMaterial({map:softDot(),color:new T.Color(.78,1.34,1.94),
    size:.093,transparent:true,blending:T.AdditiveBlending,depthWrite:false}));
  g.add(mote);
  train.frustumCulled=mote.frustumCulled=false;
  const axis = new T.Vector3();
  const phase = o.phase ?? Math.random()*10;
  function update(t) {
    t+=phase;
    body.position.set(Math.cos(t*1.57)*.69,Math.sin(2.3*t)*.52,1.07+.21*Math.sin(t));
    body.rotation.set(.188*Math.sin(2.3*t),-.525*Math.sin(t*1.57),.217*Math.cos(t*1.57));
    halo.rotation.z=t*.646;
    glow.material.opacity=.266+.061*Math.sin(5.5*t);
    for(let k=0;k<2;k++) {
      const move=.174+.441*Math.sin(14*t-.97*k);
      pairs[k][0].rotation.y=move;
      pairs[k][1].rotation.y=-move;
    }
    // Keep the halo behind the folded wings. The train leaves the
    // rotating nucleus along its own axis and threads the ring before
    // it bends into the path traced by the sprite.
    axis.set(0,0,-1).applyQuaternion(body.quaternion);
    for (let i=0;i<count;i++) {
      const u=i/(count-1), time=t-1.84*u, depth=.372+4.21*u, drift=smooth(.184,.477,u);
      const x=lerp(body.position.x+depth*axis.x,.69*Math.cos(time*1.57),drift);
      const y=lerp(body.position.y+depth*axis.y,.52*Math.sin(time*2.3),drift);
      const z=body.position.z + depth*lerp(axis.z,-1,drift);
      const alpha=t*2.71-8.1*u;
      sparks.setXYZ(i,x+.41*Math.sin(alpha+i*21)*u,y+.574*Math.cos(alpha+i*15)*u,z);
      for (let j=0;j<threads;j++) {
        const a=alpha+j*TAU/3, radius=(j ? .36 : .087)*(1-.71*u)*smooth(0,.13,u);
        const width=(j ? .079 : .288)*(1-u);
        for(let k=0; k<3; k++) {
          pos.setXYZ((j*count+i)*3+k,x+radius*Math.cos(a)+width*(k-1)*Math.sin(a+.42),
            y+radius*Math.sin(a)+width*(k-1)*Math.cos(a+.42),z);
        }
      }
    }
    pos.needsUpdate=sparks.needsUpdate=true;
  }
  update(0);
  return {obj:g,update,flying:true};
}

/* ---------------------------------------------------------- the Moth Galleon */
/* Two painted silks follow shaped, cambered wings. Draw markings in span and
 * chord coordinates so the veins and eyespots stay fixed as the wings beat. */
const skySilks = [];
function skyMothSilk(hind) {
  if (skySilks[hind]) return skySilks[hind];
  const canvas = document.createElement('canvas');
  canvas.width=768; canvas.height=384;
  const ink = canvas.getContext('2d');
  const fill = ink.createLinearGradient(0,0,728,220);
  for (const [t,c] of [[0,'#211738'],[.23,'#473357'],[.53,'#b489af'],[.76,'#d2b4e3'],[1,'#754477']]) fill.addColorStop(t,c);
  ink.fillStyle=fill; ink.fillRect(0,0,768,384);
  function stroke(path,width,color) {
    ink.lineWidth=width; ink.strokeStyle=color; ink.stroke(path);
  }
  const rand=rng(hind ? 101 : 29);
  for (let i=0; i<11; i++) {
    const y = 12+37*i, a = 192+(y-192)*.63;
    const path = new Path2D();
    path.moveTo(0,192);
    path.bezierCurveTo(180,135,320,a,456,a);
    path.bezierCurveTo(544,a,625,y+24,794,y);
    stroke(path,6,'rgba(44,18,65,.51)');
    stroke(path,1.8,'rgba(255,227,176,.70)');
  }
  const edge = new Path2D();
  edge.moveTo(0,0); edge.lineTo(768,0); edge.lineTo(768,384);
  for (let i=8;i>0;i--) edge.quadraticCurveTo(96*i-48,308+rand()*27,96*(i-1),384);
  edge.closePath();
  ink.strokeStyle='#21162e'; ink.lineWidth=71; ink.strokeRect(0,0,768,384);
  stroke(edge,41,'#49264d'); stroke(edge,16,'#db865a'); stroke(edge,5,'#ffe5a9');
  const band = new Path2D();
  band.moveTo(0,65); band.bezierCurveTo(201,38,344,106,512,52);
  band.quadraticCurveTo(643,12,784,160);
  stroke(band,40,'#502453'); stroke(band,22,'#8f4a64'); stroke(band,9,'#e6a859');
  function ellipse(x,y,w,h,c) {
    ink.fillStyle=c; ink.beginPath(); ink.ellipse(x,y,w,h,0,0,TAU); ink.fill();
  }
  for (let i=0;i<1850;i++) {
    const x=rand()*768,y=rand()*384;
    ellipse(x,y,rand()*3+.5,rand()*1.5+.5, i%3 ? 'rgba(251,234,197,.26)' : 'rgba(38,7,36,.23)');
  }
  for(let j=0; j<7; j++) {
    const x=144+j*88, y=305-21*Math.sin(j*.49);
    ellipse(x,y,17,24,'#412549'); ellipse(x,y-3,10,14,'#f0b475'); ellipse(x,y-7,7,9,'#ffeec3');
  }
  const x=hind ? 401 : 493, y=hind ? 176 : 157;
  ink.translate(x,y); ink.rotate(-.18); ink.scale(hind ? .98 : .84,1);
  for(const [size,color] of [[101,'#452247'],[94,'#f3d091'],[88,'#af4651'],[81,'#da7555'],
    [71,'#f7b861'],[63,'#ffdc88'],[56,'#442749'],[48,'#201534']]) ellipse(0,0,size,size,color);
  ellipse(-9,-12,30,30,'#91cedc'); ellipse(1,-19,22,21,'#251942'); ellipse(-18,-20,7,7,'#fffceb');
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  texture.anisotropy=4;
  skySilks[hind]=texture;
  return texture;
}
function skyMothWing(hind, distant) {
  const group = new T.Group(), edge = new SkySurface(distant), glass = new SkySurface(), uv = [];
  const length = hind ? 3.64 : 4.496;
  const segments = distant ? 22 : 37, strips = distant ? 5 : 10;
  function point(u,v) {
    const shape=Math.sin(Math.PI*u)**.66;
    const front=hind ? .22+.36*shape-1.12*u : .095+1.58*u+1.055*shape;
    const chord=hind ? 2.315*shape+.145 : .109+shape*(1.65+1.12*u);
    const fall=hind ? 2.48*smooth(.68,1,u) : 0;
    const scallop=.087*v**4*shape*Math.cos(41*u);
    const x=u*length-.28*fall+.246*(.5-v)*smooth(.674,.927,u);
    const z=front-v*chord+scallop-fall;
    return [x,.22*shape+.198*shape*Math.sin(v*Math.PI)+.088*scallop-.17*v*u+.12*u*u-.111*(hind ? 0 : 1)*Math.sin(u*2.64),z];
  }
  const spar=[],bead=[];
  for (let j=0;j<=segments;j++) {
    const u=j/segments;
    if (j%2===0 || !distant || j===segments) {
      spar.push([...point(u,0),lerp(.078,.014,u)]);
      bead.push([...point(u,1),lerp(.028,.013,u)]);
    }
    for (let i=0;i<=strips;i++) {
      const v=i/strips;
      const q=glass.point(...point(u,v),[1,1,1]);
      uv.push(u,1-v);
      if (j && i) glass.i.push(q-strips-2,q-1,q,q-strips-2,q,q-strips-1);
    }
  }
  edge.sweep(spar,skyBronze,skyGold);
  edge.sweep(bead,skyGold,skyIvory,5);
  edge.mesh(group,skySilk({m:.45,r:.35}));
  const map=skyMothSilk(hind);
  const wing=glass.mesh(group,new T.MeshStandardMaterial({map,emissiveMap:map,emissive:0xffffff,emissiveIntensity:.29,
    roughness:.67,side:T.DoubleSide}));
  wing.geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  return group;
}

function mothGalleon(o = {}) {
  const g=new T.Group(),body=skyJoint(g);
  const oak=new SkySurface(o.distant), gilt=new SkySurface(o.distant), lit=new SkySurface(o.distant);
  const dark=rgb(0x24192a), wood=rgb(0x603933), plank=rgb(0x985c42), honey=rgb(0xffad4b,1.89);
  const windowLight = rgb(0xffb85b,1.23);
  const brass=rgb(0xd29245), jade=rgb(0x3c7c81), night=rgb(0x203959), red=rgb(0xad2c47);
  function block(s,c,x,y,z,w,h,d,turn=0) {
    const ct=Math.cos(turn),st=Math.sin(turn);
    const q=[[1,-1],[1,1],[-1,1],[-1,-1]];
    s.rings(4,2,(i,j)=>{
      const [u,v]=q[j], a=u*w/2,b=(i-.5)*d;
      s.point(x+ct*a+st*b,y+v*h/2,z+ct*b-st*a,c);
    });
  }
  function beam(s,c,a,b,r,e=r,n=6) { s.sweep([[...a,r],[...b,e]],c,c,n); }
  function lantern(x,y,z,r) {
    const base=[x,y-r*1.42,z],cap=[x,y+r*1.42,z];
    lit.oval([x,y,z],[r,r*1.41,r],honey,0,0,8);
    gilt.sweep([[...base,r*.83],[x,y-r*.99,z,r]],skyBronze,skyGold);
    gilt.sweep([[x,y+r*.91,z,r*1.16],[...cap,r*.52],[x,y+r*1.74,z,r*.15]],brass,skyIvory);
    for (let j=0;j<4;j++) {
      const a=TAU*(j+.5)/4,dx=r*.93*Math.cos(a),dz=r*.93*Math.sin(a);
      beam(gilt,brass,[x+dx,y-r,z+dz],[x+dx,y+r,z+dz],r*.098);
    }
  }
  // Hull stations run from the high, square stern to the stem. The upper
  // wale and the rail share the deck sheer and close cleanly at the prow.
  const stations=[
    [-2.73,.681,.89,-.21],[-2.51,.823,.725,-.43],[-2.18,.924,.558,-.729],[-1.78,1.016,.424,-.918],
    [-1.27,1.057,.338,-1.066],[-.76,1.093,.29,-1.154],[-.23,1.109,.267,-1.184],[.29,1.096,.284,-1.174],
    [.804,1.069,.324,-1.121],[1.291,1.01,.38,-1.023],[1.746,.864,.46,-.883],[2.16,.672,.596,-.636],
    [2.529,.414,.775,-.382],[2.813,.196,1.021,.065],[3.048,.026,1.284,.898]
  ];
  const section=[[1,.916],[.96,1],[0,1],[-.96,1],[-1,.916],[-1.012,.716],[-.946,.526],[-.834,.33],
    [-.688,.204],[-.476,.101],[-.204,.028],[0,0],[.204,.028],[.476,.101],[.688,.204],[.834,.33],[.946,.526],[1.012,.716]];
  oak.rings(section.length,stations.length,(i,j)=>{
    const [z,w,y,b]=stations[i], [x,h]=section[j];
    oak.point(x*w,lerp(b,y,h),z,j<4 ? plank : j===4 || j===0 || j===5 || j===17 ? dark : j%2 ? wood : dark);
  });
  // A brass capstan, belaying pins and a deck hatch under the yard.
  oak.sweep([[0,.351,1.669,.278],[0,.462,1.669,.251],[0,.58,1.669,.154],[0,.719,1.669,.181]],wood,dark,10);
  gilt.sweep([[0,.682,1.669,.224],[0,.739,1.669,.218],[0,.82,1.669,.059]],skyBronze,skyGold,10);
  for (let i=0;i<3;i++) {
    const x=.386*Math.cos(i*Math.PI/3), z=.386*Math.sin(i*Math.PI/3);
    beam(oak,wood,[x,.673,1.669+z],[-x,.673,1.669-z],.028);
  }
  block(oak,dark,0,.381,-.81,.722,.102,.652);
  for (let i=-3;i<=3;i++) {
    block(gilt,brass,.099*i,.436,-.81,.021,.013,.638);
    block(oak,plank,0,.446,-.81+.097*i,.722,.026,.031);
  }
  for (const side of [-1,1]) {
    block(oak,wood,.352*side,.447,-.81,.05,.084,.724);
    block(oak,wood,0,.447,-.81+.34*side,.761,.082,.052);
  }
  const bottom=stations.map(([z,,y,b])=>[0,b+.05,z,.112]);
  oak.sweep(bottom,dark,wood);
  for (const side of [-1,1]) {
    // Individual gunwale stanchions, recessed lower strakes and lit ports.
    for(const [x,h,offset,r] of [[.956,1,.035,.047],[.944,1,.221,.031],[1.008,.701,0,.034],[.843,.33,0,.031],[.482,.098,0,.023]]) {
      const path=stations.map(([z,w,y,b])=>[side*x*w,lerp(b,y,h)+offset,z,r]);
      gilt.sweep(path,brass,h>.6 ? skyGold : skyBronze,6);
    }
    for (let i=0;i<stations.length;i++) {
      const [z,w,y,b]=stations[i],x=side*w*.951;
      beam(gilt,brass,[x,y,z],[x,y+.226,z],.023);
      if (i<3 || i>11) continue;
      const p=side*w*1.016, py=lerp(b,y,.829);
      const turn=side*(Math.PI*.5+Math.atan((stations[i+1][1]-stations[i-1][1])*.9));
      const size=.092+(i%2)*.013;
      gilt.oval([p,py,z],[size*1.17,size*1.17,.046],brass,turn,0,10);
      lit.oval([p+.037*side,py,z],[size*.789,size*.801,.035],honey,turn,0,9);
      if (!o.distant) {
        beam(oak,wood,[side*w,lerp(b,y,.681),z],[side*w*.839,lerp(b,y,.35),z],.042,.033);
      }
    }
    for (let j=1;j<=4;j++) {
      const stripe=stations.slice(2,13).map(([z,w,y])=>[w*side*.166*j,y+.003,z,.012]);
      oak.sweep(stripe,wood,wood,4);
    }
  }
  // The cabin has windows on all sides and a flared copper roof above the
  // gallery. Each lantern has metal caps and four cage bars.
  block(oak,dark,0,.973,-2.084,1.402,1.019,1.224);
  for (let j=0;j<2;j++) {
    const z=j ? -2.71 : -1.45;
    block(gilt,brass,0,1.39,z,1.53,.044,.106);
    block(gilt,brass,0,.93,z,1.53,.051,.116);
    for (let i=-2;i<=2;i++) {
      const x=i*.248;
      block(lit,windowLight,x,1.164,z,.173,.286,.046);
      block(oak,wood,x,1.161,z,.027,.323,.068);
    }
    block(oak,dark,0,1.16,z,1.43,.027,.082);
  }
  for (const side of [-1,1]) {
    for(let i=0;i<3;i++) block(lit,windowLight,side*.711,1.157,-1.744-.327*i,.052,.28,.204);
    block(gilt,brass,side*.722,.942,-2.079,.12,.054,1.309);
    block(gilt,brass,side*.722,1.381,-2.079,.12,.054,1.309);
    for (let j=0;j<2;j++) {
      const z= j ? -2.691 : -1.49;
      beam(gilt,brass,[side*.713,.663,z],[side*.713,1.431,z],.071,.06);
    }
    lantern(side*.764,1.684,-2.721,.115);
  }
  // Hipped roof, ridge cap, stern balcony and braces.
  for (let j=0;j<3;j++) {
    const w=.873-j*.157, d=.841-j*.131;
    const y=1.48+j*.13;
    const corners=[[1,-.77],[.77,-1],[-.77,-1],[-1,-.77],[-1,.77],[-.77,1],[.77,1],[1,.77]];
    oak.rings(8,3,(r,i)=>{
      const [x,z]=corners[i], shrink=r===2 ? .196 : 0;
      oak.point(x*(w-shrink),y+[0,.044,.178][r],z*(d-shrink)-2.09,[dark,night,jade][r]);
    });
    for (let sd of [-1,1]) {
      beam(gilt,brass,[w*sd,y+.014,-2.09-.77*d],[w*sd,y+.014,-2.09+.77*d],.015);
    }
  }
  block(gilt,brass,0,1.912,-2.09,.743,.048,.664);
  block(oak,wood,0,.711,-2.742,1.557,.156,.517);
  for(let j=-3;j<=3;j++) beam(gilt,skyGold,[j*.23,.715,-2.974],[j*.23,1.033,-2.974],.026);
  beam(gilt,brass,[-.793,1.036,-2.974],[.793,1.036,-2.974],.04);
  for (const side of [-1,1]) {
    gilt.sweep([[side*.28,.22,-2.592,.042],[side*.43,.39,-2.777,.075],[side*.61,.69,-2.924,.041]],skyBronze,skyGold);
    gilt.sweep([[side*.7,.031,2.037,.045],[side*.43,.379,2.643,.047],[side*.141,.996,3.015,.058],
      [side*.117,1.376,3.36,.047],[side*.319,1.73,3.728,.039],[side*.673,1.844,3.874,.009]],brass,skyGold);
    for (let j=0;j<3;j++) gilt.plume([side*.113,1.154,3.057],[side*(.683+.092*j),1.617-.204*j,2.503],
      [side,1,.76],.134,.055,brass,skyGold,.065);
  }
  oak.sweep([[0,.89,2.417,.147],[0,1.098,3.064,.121],[0,1.248,3.513,.084],[0,1.284,4.022,.063]],dark,plank,9);
  lantern(0,1.529,3.914,.173);
  const bowGlow = glowSprite(0xffbb5a,1.28,.61,1.6);
  bowGlow.position.set(0,1.532,3.914); body.add(bowGlow);

  // A reefed lower sail clears the deck. The yard, shrouds, stays and
  // ratlines all terminate on wood, keeping the negative spaces open.
  const canvas = new SkySurface();
  function sail(z, h, width, depth, mast, insignia, cleat) {
    const columns = 22, rows = 14;
    function point(u,v) {
      const x = width*u*(1+.116*v);
      return [x,h-v*depth+.134*v*u*u-.078*(1-u*u),
        z+.086+(.068+.121*(1-u*u)+.038*Math.cos(12*u))*Math.sin(Math.PI*v)+.165*v];
    }
    for(let j=0;j<=rows;j++) for (let i=0;i<=columns;i++) {
      const u=i/columns*2-1,v=j/rows;
      let c=mixc(mast,night,.34*v+.159*Math.cos(u*12));
      if (i===0 || i===columns || j===rows-1) c=skyGold;
      if (i===1 || i===columns-1 || j===rows) c=dark;
      const idx=canvas.point(...point(u,v),c);
      if(i && j) canvas.i.push(idx-columns-2,idx,idx-1,idx-columns-2,idx-columns-1,idx);
    }
    beam(oak,wood,[-width-.19,h,z],[width+.19,h,z],.052,.052,8);
    for(const side of [-1,1]) {
      beam(gilt,skyGold,[(width+.112)*side,h,z],[(width+.242)*side,h,z],.071,.01);
      beam(oak,plank,[side*width,h,z],[0,h+.316,z],.016);
      const end=point(side,1);
      const anchor = [side*cleat[0],cleat[1],cleat[2]];
      beam(oak,plank,end,anchor,.015);
      gilt.oval(anchor,[.042,.047,.043],brass,0,0,6);
      // Attachment rings bridge the gap to the yard.
      for (let i=1; i<=3; i++) {
        const u=side*(i-.13)/3;
        beam(oak,plank,[width*u,h,z],point(u,0),.014);
      }
    }
    if (insignia) {
      const cx=h-depth*.491-.076, surfaceZ=z+.451;
      for (let j=0;j<8;j++) {
        const x=Math.sin(j*TAU/8),y=Math.cos(j*TAU/8),k=j%2 ? .57 : 1;
        gilt.plume([0,cx,surfaceZ],[x*k*.437,cx+y*k*.39,surfaceZ-.086*k],[0,0,1],.084,.016,skyIvory,skyGold,.026);
      }
      lit.oval([0,cx,surfaceZ+.031],[.078,.112,.036],honey);
    }
  }
  beam(oak,wood,[0,.196,.183],[0,4.247,.183],.126,.052,10);
  // Each sheet leads to the next yard or a cleat. Running the high
  // sheets to deck level would take them through the lower sail.
  sail(.183,2.685,.919,.996,night,true,[.917,.515,-.381]);
  sail(.183,3.511,.605,.618,jade,false,[1.027,2.685,.183]);
  beam(oak,wood,[0,1.78,-2.083],[0,2.766,-2.083],.076,.039,8);
  sail(-2.083,2.584,.576,.512,jade,false,[.745,1.591,-1.613]);
  for (const side of [-1,1]) {
    const root=side*.972;
    for (let j=0;j<3;j++) beam(oak,plank,[root,.419,-1.131+j*.48],[0,3.184,.183],.016);
    if (!o.distant) for (let i=1;i<13;i++) {
      const k=i/16, x=(1-k)*root, y=lerp(.419,3.184,k);
      beam(oak,wood,[x,y,lerp(-1.131,.183,k)],[x,y,lerp(-.171,.183,k)],.011);
    }
    beam(oak,plank,[side*.676,1.41,-2.72],[0,2.721,-2.083],.017);
    beam(oak,plank,[side*.483,.857,2.63],[0,3.917,.183],.017);
  }
  beam(oak,plank,[0,3.902,.183],[0,1.279,3.832],.017);
  beam(oak,wood,[0,3.754,.183],[0,2.721,-2.083],.018);
  lantern(0,4.295,.183,.099);
  lantern(0,2.803,-2.083,.077);
  const pennant=new SkySurface();
  for(let i=0;i<=21;i++) for(let j=0;j<5;j++) {
    const u=i/21,v=j/4;
    const idx=pennant.point(0,4.105-.269*v-.062*u,.143-1.442*u+.28*(1-Math.abs(2*v-1))*u**4,
      j===4 || j===0 || i===2 ? brass : red);
    if(i && j) pennant.i.push(idx-6,idx-1,idx,idx-6,idx,idx-5);
  }
  const cloth=skySilk({ds:true,r:.81});
  const flag=pennant.mesh(body,cloth);
  flag.name='Galleon · pennant';
  const pp=flag.geometry.attributes.position.setUsage(T.DynamicDrawUsage);
  canvas.mesh(body,cloth).name='Galleon · sails';
  const wings = [];
  for (let k=0;k<2;k++) {
    const left=skyMothWing(k,o.distant), right=left.clone();
    const z=k ? -.787 : .712, y=k ? .538 : .629;
    left.position.set(1.024,y,z); right.position.set(-1.024,y,z);
    right.scale.x=-1;
    body.add(left,right);
    wings.push([left,right]);
    for (const side of [-1,1]) {
      beam(oak,wood,[side*.871,.186,z],[side*1.074,y,z],.165,.126,8);
      gilt.oval([side*1.046,y,z],[.185,.186,.319],brass);
      lit.oval([side*1.086,y+.136,z+.093],[.102,.084,.127],honey);
    }
  }
  oak.mesh(body,skySilk({grain:{scale:8,amt:.258},r:.772})).name='Galleon · spars and rigging';
  gilt.mesh(body,skySilk({m:.512,r:.363}));
  lit.mesh(body,skyLight(),false);
  const phase = o.phase ?? Math.random()*10;
  function update(t) {
    t+=phase;
    for (let i=0;i<2;i++) {
      const angle=.489+.351*Math.sin(1.356*t-.593*i);
      for (const wing of wings[i]) {
        const side=wing.scale.x;
        wing.rotation.set(.116*Math.cos(t*1.356-i*.59),side*(i ? .212 : -.051),side*angle,'ZYX');
      }
    }
    body.rotation.set(.037*Math.sin(t),.061*Math.cos(.66*t),.064*Math.sin(.748*t));
    body.position.y=.158*Math.sin(t*.91);
    bowGlow.material.opacity=.534+.093*Math.sin(t*5.3);
    for (let i=0;i<pp.count;i++) {
      const z=pp.getZ(i)-.143;
      pp.setX(i,.176*z*Math.sin(4.123*t+z*4.7));
    }
    pp.needsUpdate=true;
    clothNormals(flag.geometry);
  }
  update(0);
  return {obj:g,update,flying:true};
}

export { bird, behemoth, cometSprite, mothGalleon };
