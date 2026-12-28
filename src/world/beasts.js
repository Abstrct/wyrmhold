// @ts-nocheck
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { M, G, rng, clamp, lerp, smooth, TAU, glowSprite } from './look.js';
import { prep, rgb, mixc, at, taperTube } from './land.js';
import { SpineBody, keys, onFrame, merged, clothNormals } from './body.js';
import { bird, behemoth, cometSprite, mothGalleon } from './skies.js';
import { kraken, siren, wight, treant, troll, ghoulArcher } from './wilds.js';
export { SpineBody, onFrame, keys } from './body.js';

/* ---------------------------------------------------------------- wings */
/* The skin stretches between the bones. UVs run along the digits, so the branching
 * capillaries and the little line of gold at the hem stay put through the stroke. */
let wingMap;
function wingSkin() {
  if (wingMap) return wingMap;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const pen = canvas.getContext('2d'), roll = rng(638);
  pen.fillStyle = '#fff'; pen.fillRect(0, 0, 512, 512);
  function vein(x, y, dx, dy, depth) {
    const endX = x + dx, endY = y + dy;
    pen.strokeStyle = 'rgba(29,15,61,' + (0.1 + depth * .08) + ')';
    pen.lineWidth = .55 + depth * .9;
    pen.beginPath(); pen.moveTo(x, y);
    pen.bezierCurveTo(x + dx * .36, y + dy * .13, x + dx * .72, y + dy * .77, endX, endY); pen.stroke();
    if (!depth) return;
    for (let i = 0; i < 3; i++) {
      const t = .28 + roll() * .7;
      vein(x + t * dx, y + t * dy, dx * (.23 + roll() * .37), dy * (.31 + roll() * .4) - 28, depth - 1);
    }
  }
  for (let i = 0; i < 7; i++) {
    const dir = i % 2 ? 1 : -1;
    vein(dir > 0 ? 0 : 512, 50 + i * 61, dir * (65 + roll() * 225), -50 - roll() * 90, 2);
  }
  for (let i = 0; i < 850; i++) {
    pen.fillStyle = i % 2 ? '#59354838' : '#55397316';
    pen.fillRect(roll() * 512, roll() * 512, roll() * 2, roll() * 4);
  }
  pen.fillStyle = '#342038'; pen.fillRect(0, 0, 512, 5);
  pen.fillStyle = '#563355aa'; pen.fillRect(0, 14, 512, 2);
  wingMap = new T.CanvasTexture(canvas); wingMap.colorSpace = T.SRGBColorSpace;
  wingMap.wrapS = T.RepeatWrapping; wingMap.repeat.x = 4;
  return wingMap;
}

function batWing(o, side) {
  const root = new T.Group(), sc = o.span / 5;
  root.name = side > 0 ? 'Wyrm · left wing' : 'Wyrm · right wing';
  const V = (x, y, z) => new T.Vector3(x * sc, y * sc, z * sc);
  const dark = rgb(0x171638), blue = rgb(0x434582), gold = rgb(o.bone || 0xefaf54), ivory = rgb(0xffe5a4);
  const shoulder = new T.Group(), elbow = new T.Group(), wrist = new T.Group();
  root.add(shoulder); shoulder.add(elbow); elbow.add(wrist);
  elbow.position.x = 1.55 * sc; wrist.position.x = 1.98 * sc;
  function tube(points, start, end, paint, n = 8) {
    return prep(taperTube(new T.CatmullRomCurve3(points), n, start * sc, end * sc, 7), paint);
  }
  function joint(anchor, length, width, outer) {
    const pieces = [
      tube([V(-.08, 0, 0), V(length * .35, .05, -.06), V(length, 0, 0)], width, width * .62,
        (y, x, z, ny) => mixc(dark, blue, .45 + ny * .4)),
      tube([V(0, .03, width * .6), V(length * .5, .09, width * .4), V(length, .035, width * .51)], width * .35, .025, gold),
      prep(new T.SphereGeometry(width * sc, 10, 7).scale(1.15, 1, .92).translate(length * sc, 0, 0), blue)
    ];
    // A layered leading edge over the joint, like the hardened thumb on a bat.
    for (let i = 0; i < 3; i++) {
      const x = length - i * width * 1.55;
      pieces.push(tube([V(x, width * .22, .02), V(x - .06, width * .84, .09), V(x - .16, width * 1.3, .21 - i * .035)], width * .76, .004, i === 0 ? gold : blue, 5));
    }
    if (outer) pieces.push(tube([V(length, 0, .02), V(length + .05, .12, .28), V(length + .04, .20, .37), V(length, .28, .4)], .097, .004, ivory));
    anchor.add(merged(pieces, o.boneMat));
  }
  joint(shoulder, 1.55, .205, false); joint(elbow, 1.98, .138, true);
  const nr = o.distant ? 6 : 10, ns = o.distant ? 5 : 10, spans = 4, lead = 6, cols = lead + ns * spans + 1;
  const fingers = [[-.04, 3.72], [.54, 3.84], [1.07, 3.68], [1.66, 3.15]].map(([base, length], i) => {
    const g = new T.Group(); wrist.add(g);
    const curve = new T.QuadraticBezierCurve3(V(0, 0, 0), V(length * .58, .15, .10), V(length, 0, 0));
    const bones = [
      prep(taperTube(curve, 10, (i ? .061 : .085) * sc, .02 * sc, 6), (y, x, z, ny) => mixc(dark, gold, clamp((i ? .45 : .69) + ny * .42 + x * .08, 0, 1))),
      tube([V(length - .06, 0, 0), V(length + .12, -.012, -.015), V(length + .24, -.07, -.12)], .036, .003, ivory, 5)
    ];
    g.add(merged(bones, o.boneMat));
    return { g, base, profile: curve.getSpacedPoints(nr), rail: Array.from({length:nr+1},() => V(0,0,0)) };
  });

  // Subdivide each panel radially. The skin bows out between digits under load.
  const p = new Float32Array(cols * (nr + 1) * 3), colors = [], uv = [], index = [];
  const darkFold = rgb(o.memIn), lilac = rgb(o.memOut), fire = rgb(0xe0803e);
  const nodes = [];
  for (let i = 0; i < cols; i++) {
    const w = (i - lead) / ns, panel = Math.max(0, Math.min(3, Math.floor(w)));
    const t = Math.max(0, w - panel), arch = Math.sin(t * Math.PI);
    const pinch = (panel === 0 ? .16 : .115) * arch;
    for (let j = 0; j <= nr; j++) {
      const r = j / nr, fold = Math.sin(r * Math.PI);
      const a = i * (nr + 1) + j;
      nodes.push({ i, j, r, pinch, arch, fold, t, panel });
      if (j && i) {
        const b = a - nr - 1;
        index.push(b - 1, b, a);
        if (i <= lead || j > 1) index.push(b - 1, a, a - 1);
      }
      let c = mixc(darkFold, lilac, i < lead ? .22 * r : r * (.22 + arch * .76));
      if (i >= lead && j >= nr - 2) c = mixc(c, fire, (j === nr ? .89 : j === nr - 1 ? .23 : .04) * (.52 + arch * .48));
      const pleat = (.84 + .16 * Math.cos(t * Math.PI * 5)) * (i === lead + ns * spans ? .52 : 1);
      colors.push(...c.map(v => v * pleat)); uv.push(i < lead ? i / lead / 4 : w / 4, r);
    }
  }
  // One texture spans a quarter of each sector in UV space. Repeat it per finger.
  const skin = new T.BufferGeometry();
  skin.setAttribute('position', new T.BufferAttribute(p, 3).setUsage(T.DynamicDrawUsage));
  skin.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  skin.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  skin.setIndex(index);
  const membrane = new T.Mesh(skin, o.memMat);
  membrane.name = side > 0 ? 'Wyrm · left membrane' : 'Wyrm · right membrane';
  membrane.castShadow = true; membrane.frustumCulled = false; root.add(membrane);
  const boneSpace = new T.Matrix4(), B = V(0,0,0);
  const W = V(0, 0, 0), E = V(0, 0, 0), A = V(0, 0, 0), up = V(0, 0, 0);
  const line = Array.from({ length: lead + 1 }, () => V(0, 0, 0));
  const arm = line.map(() => V(0, 0, 0)), inv = new T.Matrix4(), bend = lead / 2;
  function pose(flap, fold, sweep, spine, base, lag) {
    shoulder.rotation.set(0, .43 + sweep * .42 + fold * .59, flap * .8 + .18);
    elbow.rotation.set(0, -.99 - fold * .98, -.17 + flap * .32);
    wrist.rotation.set(0, .70 + fold * 1.02, -.13 + lag * .38);
    fingers.forEach(({ g, base }, i) => {
      g.rotation.y = base * (1 - fold * .36);
      g.rotation.z = -.08 + i * .016 + lag * (.12 + i * .035);
    });
    root.updateMatrixWorld(true); inv.copy(root.matrixWorld).invert();
    W.setFromMatrixPosition(wrist.matrixWorld).applyMatrix4(inv);
    E.setFromMatrixPosition(elbow.matrixWorld).applyMatrix4(inv);
    // A web between the arm and the back, followed by a fan from the
    // wrist. A triangle fan across the whole wing doubles back over the
    // elbow when the arm bends on recovery.
    for (let i = 1; i <= lead; i++) {
      if (i <= bend) arm[i].copy(E).multiplyScalar(i / bend);
      else arm[i].lerpVectors(E, W, (i - bend) / bend);
      // Anchor to the live back above the hip armour.
      const idx = base + Math.round(i * (spine.frames.length - 1) / (lead * 3));
      const f = spine.frames[idx], radius = spine.radius[idx];
      line[i].copy(f.p).addScaledVector(f.L, side * radius[0] * .49)
        .addScaledVector(f.U, radius[1] * .757).applyMatrix4(root.parent.matrixWorld).applyMatrix4(inv);
    }
    for (let i = 0; i < spans; i++) {
      const finger = fingers[spans - 1 - i];
      boneSpace.multiplyMatrices(inv, finger.g.matrixWorld);
      for (let j = 0; j <= nr; j++) finger.rail[j].copy(finger.profile[j]).applyMatrix4(boneSpace);
    }
    up.set(-Math.sin(flap), Math.cos(flap), 0);
    const camber = (.146 + .234 * Math.max(0, -flap)) * sc;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.i < lead) {
        A.lerpVectors(arm[n.i], line[n.i], n.r);
        A.y += n.fold * Math.min(1, n.i / bend) * camber;
      } else {
        // Read each boundary from the curved digit itself. A straight chord
        // between the wrist and the tip lets daylight through at mid-stroke.
        if (!n.panel) {
          B.lerpVectors(W, line[lead], n.r);
          B.y += n.fold * camber;
        }
        else B.copy(fingers[spans - n.panel].rail[n.j]);
        A.lerpVectors(B, fingers[spans - 1 - n.panel].rail[n.j], n.t);
        A.lerp(W, n.pinch);
        A.addScaledVector(up, n.fold * n.arch * (.18 - .08 * flap) * sc);
      }
      A.toArray(p, i * 3);
    }
    skin.attributes.position.needsUpdate = true; clothNormals(skin);
  }
  if (side < 0) root.scale.x = -1;
  return { root, pose };
}


/* ---------------------------------------------------------- the Elder Wyrm */
export function wyrm(o) {
  o = o || {};
  var g = new T.Group(), body = new T.Group(); g.add(body);
  // The Elder wears the indigo scales, gold ridge and amber eyes of the Gate's painting.
  var back = rgb(o.back || 0x17173d), flank = rgb(o.color || 0x4c519a), belly = rgb(o.belly || 0xffcb93), stripe = rgb(o.stripe || 0xca8940);
  var N = 61, RS = o.distant ? 12 : 20;
  var rad = keys([[0, 0.38], [0.07, 0.42], [0.17, 0.6], [0.26, 0.92], [0.34, 0.98], [0.42, 0.78], [0.5, 0.55], [0.68, 0.3], [0.88, 0.12], [1, 0.035]]);
  var spineBody = SpineBody(N, RS, function (k) { var r = rad(k); return [r, r * 0.9]; }, function (k, th) {
    var s = Math.sin(th);
    var c = s < -0.35 ? mixc(flank, belly, smooth(-0.35, -0.7, s)) : mixc(flank, back, smooth(0.1, 0.95, s));
    var band = .95 + .05 * Math.sin(k * 70);
    if (s > -.6 && s < -.18) c = mixc(c, stripe, .43 * (1 - Math.abs(Math.cos(k * 46)) * .5));
    if (s > 0.6 && Math.sin(k * 35 + 1) > 0.2 && k > 0.45) c = mixc(c, stripe, 0.4);
    if (s < -0.6) { var plate = .78 + .22 * Math.cos(k * 176); c = [c[0] * plate, c[1] * plate, c[2] * plate]; }
    return [c[0] * band, c[1] * band, c[2] * band];
  }, M(null, { vc: true, flat: false, r: 0.43, m: 0.095, rim: 0.8, grain: { scale: 7, amt: 0.12 }, scales: { u: 54, v: 18, amt: 0.63 } }));
  body.add(spineBody.mesh);

  /* The muzzle and jaw use a series of sections along the nose. Keep the lips together
   * at the cheek and give the front of the nose a sharp, hooked profile. */
  var head = new T.Group(); body.add(head);
  head.name = 'Wyrm · head';
  var hParts = [], eyes = [], horn = rgb(o.horn || 0xd4903a), hornTip = rgb(0xffedaa);
  const blueSteel = rgb(0x555589), goldEdge = rgb(0xb58856);
  var ink = rgb(0x09071b), steel = rgb(0x8c90d9), bronze = rgb(0x996038);
  function profile(sections, paint) {
    var pos = [], idx = [], n = o.distant ? 10 : 20;
    sections.forEach(function (q, i) {
      for (var j = 0; j < n; j++) {
        var a = TAU * j / n;
        pos.push(q[2] * Math.cos(a), q[1] + q[3] * Math.sin(a), q[0]);
        if (i) {
          var u = (i - 1) * n + j, v = (i - 1) * n + (j + 1) % n;
          idx.push(u, v, u + n, v, v + n, u + n);
        }
      }
    });
    var last = (sections.length - 1) * n;
    for (var j = 1; j < n - 1; j++) idx.push(0, j + 1, j, last, last + j, last + j + 1);
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
    hParts.push(prep(geo, paint));
  }
  profile([[-0.26, 0.07, 0.24, 0.22], [0.08, 0.07, 0.45, 0.36], [0.36, 0.11, 0.46, 0.33],
    [0.66, 0.095, 0.36, 0.235], [0.98, 0.05, 0.275, 0.185], [1.26, 0.028, 0.225, 0.17],
    [1.41, -0.028, 0.155, 0.125], [1.51, -0.18, 0.022, 0.03]], function (y, x, z, ny) {
    if (ny < -.72) return ink;
    return mixc(flank, back, smooth(0.02, 0.41, y) * 0.77 + 0.2 * smooth(1.1, 1.5, z));
  });
  profile([[0.05, -0.16, 0.32, 0.14], [0.52, -0.17, 0.33, 0.125], [0.93, -0.198, 0.238, 0.09],
    [1.26, -0.212, 0.18, 0.074], [1.43, -0.205, 0.065, 0.036]], function (y, x, z, ny) {
    return ny > 0.36 ? ink : mixc(back, belly, smooth(-0.12, -0.3, y) * 0.55);
  });
  // A raised ridge down each blade catches the light. All the scales, brows and
  // horns are baked into a single mesh, so extra detail costs no extra draws.
  function blade(a, b, normal, width, height, ridge, edge) {
    var A = new T.Vector3().fromArray(a), B = new T.Vector3().fromArray(b);
    var dir = B.clone().sub(A).normalize();
    var side = new T.Vector3().fromArray(normal).cross(dir).normalize();
    // Bow the plates along their length and round the bevels. In the eye
    // portrait a single flat triangular facet can cover hundreds of pixels.
    const up=dir.clone().cross(side), p=A.clone();
    const positions=[], colors=[], index=[];
    const steps=o.distant ? 4 : 8;
    const rings=o.distant ? [[.34,1]] : [[.2,.79],[.36,1],[.69,.57]];
    positions.push(A.x,A.y,A.z);
    colors.push(...back);
    let last=0;
    for (const [t,r] of rings) {
      const start=positions.length/3;
      for (let j=0; j<steps; j++) {
        const x=Math.cos(j*TAU/steps), y=Math.sin(j*TAU/steps);
        const bevel=1/(.74+.26*(Math.abs(x)+Math.abs(y)));
        p.lerpVectors(A,B,t).addScaledVector(side,r*width*x*bevel)
          .addScaledVector(up,height*(r*y*bevel+.11*Math.sin(t*Math.PI)));
        positions.push(p.x,p.y,p.z);
        const tint=mixc(back,y>=0 ? ridge : ink,Math.abs(y));
        colors.push(...mixc(tint,edge,smooth(.37,1,t)*(.65+.35*y)));
        const k=(j+1)%steps;
        if (last) index.push(last+j,last+k,start+j, start+j,last+k,start+k);
        else index.push(0,start+k,start+j);
      }
      last=start;
    }
    const tip=positions.length/3;
    positions.push(B.x,B.y,B.z);
    colors.push(...edge);
    for (let j=0;j<steps;j++) index.push(last+j,last+(j+1)%steps,tip);
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    geo.setAttribute('aGlow',new T.Float32BufferAttribute(new Float32Array(positions.length),3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    hParts.push(geo.toNonIndexed());
  }
  for (var i = 0; i < 4; i++) {
    var z = 1.34 - i * 0.325, y = 0.15 + i * 0.076;
    blade([0, y, z], [0, y + 0.22 + i * 0.052, z - 0.5], [0, 1, 0], 0.08 + i * 0.027, 0.095, steel, horn);
  }
  [-1, 1].forEach(function (s) {
    var out = [s, 0.24, 0];
    var hc = new T.CatmullRomCurve3([new T.Vector3(0.21 * s, 0.24, 0.1), new T.Vector3(0.39 * s, 0.48, -0.36), new T.Vector3(0.56 * s, 0.63, -0.91), new T.Vector3(0.51 * s, 0.99, -1.43)]);
    hParts.push(prep(taperTube(hc, 14, 0.165, 0.01, 7), function (y, x, z, ny) {
      var c = mixc(bronze, hornTip, smooth(-0.28, -1.4, z));
      return mixc(c, back, smooth(-0.8, 0.1, z) * (ny > 0.48 ? 0.25 : 0.9));
    }));
    blade([0.14 * s, 0.24, 0.64], [0.36 * s, 0.67, -0.46], [s, 1, 0], 0.125, 0.112, steel, hornTip);
    blade([0.27 * s, 0.22, 0.5], [0.68 * s, 0.43, -0.65], out, 0.125, 0.115, horn, hornTip);
    // Deep-set amber eyes under the swept brow, with a slit pupil and a pin of reflected light.
    function detail(parts, color, x, y, z, w, h, l, tilt, turn) {
      var geo = new T.IcosahedronGeometry(1, o.distant ? 0 : 1).scale(w, h, l).rotateX(tilt).rotateY(-turn * s).translate(x * s, y, z);
      parts.push(prep(geo, color));
    }
    detail(hParts, ink, 0.386, 0.149, 0.517, 0.067, 0.108, 0.228, 0.36, 0.35);
    const irisGold = rgb(o.eye || 0xffae19, 1.85), irisEdge = rgb(0xe1490a, 1.22);
    detail(eyes, (y, x, z) => mixc(irisGold, irisEdge, smooth(.035, .119, Math.hypot((y - .15) * 1.4, z - .53))), .433, .15, .525, .036, .063, .135, .35, .35);
    detail(eyes, ink, .467, .151, .536, .009, .054, .016, -.125, .35);
    detail(eyes, rgb(0xffefae, 2), 0.471, 0.182, 0.508, 0.012, 0.014, 0.015, 0, 0.35);
    blade([0.28 * s, 0.122, 0.79], [0.57 * s, 0.485, -0.12], out, 0.101, 0.103, horn, hornTip);
    blade([0.265 * s, 0.033, 0.8], [0.64 * s, 0.13, -0.33], out, 0.087, 0.098, steel, horn);
    for (var k = 0; k < 5; k++) {
      blade([(0.39 - k * 0.034) * s, 0.185 - k * 0.08, 0.33 + k * 0.1],
        [(0.7 - k * 0.037) * s, 0.31 - k * 0.164, -0.98 + k * 0.244],
        out, 0.115, 0.105, k % 2 ? flank : steel, k % 2 ? hornTip : horn);
    }
    // Nasal plates taper into the hooked beak above the tooth line.
    for (k = 0; k < 3; k++) {
      var x = 0.185 + k * 0.053;
      blade([x * s, 0.006, 1.22 - k * 0.165], [(x + 0.095) * s, 0.24 + k * 0.035, 0.915 - k * 0.17],
        out, 0.064, 0.055, flank, steel);
    }
    detail(hParts, ink, 0.201, 0.043, 1.283, 0.04, 0.052, 0.092, 0.5, 0.37);
    detail(hParts, rgb(0xe65a19), 0.23, 0.032, 1.293, 0.008, 0.013, 0.058, 0.5, 0.37);
    // One continuous enamel rim beds the teeth in the lip. bony plates overlap it,
    // shrinking toward the nose on both jaws, on either side of the dark gape.
    const V = (x, y, z) => new T.Vector3(s * x, y, z);
    function ridgeLine(points, start, end, color, count = 9) {
      hParts.push(prep(taperTube(new T.CatmullRomCurve3(points), count, start, end, 6), color));
    }
    const ochre = rgb(0xb97437), teeth = rgb(0xffdfac);
    ridgeLine([V(.203, -.079, .40), V(.287, -.039, .59), V(.25, -.043, .94), V(.184, -.046, 1.23), V(.061, -.085, 1.43)], .045, .031, back);
    ridgeLine([V(.19, -.133, .4), V(.262, -.192, .63), V(.213, -.19, .99), V(.148, -.198, 1.26), V(.04, -.199, 1.4)], .046, .021, mixc(back,bronze,.35));
    for (let j = 0; j < 9; j++) {
      const z = .633 + j * .086, x = .325 - .0155 * j - .024 * Math.max(0, j - 6);
      const r = .059 - j * .0019;
      detail(hParts, j % 3 ? back : mixc(back, blueSteel, .19), x - .022, -.026, z, .057, r, .064, .05, .23);
      // A continuous margin with small overlapping scutes along the jaw.
      const jaw=x-.059;
      blade([jaw*s,-.19,z+.06], [(jaw+.022)*s,-.253,z-.104], [s,-.57,0],
        .045,.027,back,mixc(blueSteel,bronze,.32));
      const len = [ .092,.125,.103,.079,.115,.089,.084,.164,.09 ][j];
      const jx = x - .003;
      ridgeLine([V(jx, -.035, z), V(jx + .001, -.063 - len * .35, z), V(jx - .008, -.065 - len, z - .023)], j === 7 ? .034 : .025, .001, teeth, 4);
      if (j % 3 === 0) ridgeLine([V(jx - .048, -.216, z + .04), V(jx - .045, -.163, z + .04), V(jx - .04, -.133, z + .055)], .022, .002, hornTip, 3);
      if (!o.distant) {
        detail(hParts, ink, x + .032, -.033, z, .005, .009, .008, 0, .2);
        detail(hParts, ink, x + .028, -.016, z + .02, .006, .006, .008, 0, .2);
      }
    }
    // The lid rims bow away from the iris, then disappear into the swept cheek.
    ridgeLine([V(.295, .09, .76), V(.412, .078, .608), V(.465, .087, .47), V(.47, .171, .302)], .015, .006, ochre);
    ridgeLine([V(.275, .112, .774), V(.42, .168, .643), V(.47, .235, .498), V(.49, .287, .362), V(.43, .29, .225)], .018, .041, blueSteel);
    ridgeLine([V(.136, .065, 1.364), V(.195, .104, 1.296), V(.221, .095, 1.224), V(.215, .04, 1.165)], .019, .012, blueSteel);
    // Rows of smaller, overlapping cheek shields tuck the quills into the jaw.
    for (let j = 0; j < 6; j++) {
      const z = 1.287 - j * .103, x = .219 + j * .025;
      blade([x * s, .008, z], [(x + .035) * s, .089, z - .12], out, .041, .024, blueSteel, goldEdge);
    }
    for (let j = 0; j < 4; j++) {
      const z = .69 - j * .12, x = .324 + .046 * j;
      blade([x * s, -.155, z], [(x + .11) * s, -.211, z - .298], out, .071, .05, blueSteel, bronze);
    }
    // The primary horn has a ridged leading edge like an ibex. A shadow at each
    // growth ring breaks the specular highlight into arcs.
    for (let j = 0; j < (o.distant ? 4 : 9); j++) {
      const f = .12 + j * .083, center = hc.getPointAt(f), tangent = hc.getTangentAt(f);
      const radius = .165 - .155 * f;
      const rib = new T.TorusGeometry(radius * .961, radius * .151, 5, 12);
      rib.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), tangent));
      rib.translate(center.x, center.y, center.z);
      hParts.push(prep(rib, (y,x,z,ny) => mixc(mixc(ink, bronze, f), hornTip, clamp((ny + .05) * (.43 + f * .5), 0, 1))));
    }

  });
  head.scale.setScalar(1.45);
  var headMesh = new T.Mesh(mergeGeometries(hParts), M(null, { vc: true, flat: false, r: 0.54, m: 0.08, rim: 0.74, grain: { scale: 32, amt: .165 } }));
  headMesh.castShadow = true; head.add(headMesh);
  const iris = new T.Mesh(mergeGeometries(eyes).translate(0, -.15, 0), G(0xffffff, { vc: true }));
  iris.position.y = .15; head.add(iris);
  var breath = glowSprite(o.breath || 0xffb24a, 0.62, 0.21, 1.3); breath.position.set(0, -0.16, 1.56); head.add(breath);

  // Overlapping keratin at the crest and the flanks. One matrix per segment follows
  // the body's existing reference frame, with the last feathers swept into a tail fan.
  const spineM = M(null, { vc: true, flat: false, r: .37, m: .21, rim: .83, grain: { scale: 22, amt: .11 } });
  const ridge = [];
  function spur(parts, path, r0, color, xScale = 1) {
    const c = new T.CatmullRomCurve3(path.map(p => new T.Vector3(...p)));
    const m = taperTube(c, 6, r0, .004, 6);
    if (xScale !== 1) m.scale(xScale, 1, 1);
    parts.push(prep(m, color));
  }
  function barb(y, x, z, ny) {
    return mixc(mixc(ink, bronze, .42 + ny * .25), hornTip, smooth(.2, .9, y));
  }
  spur(ridge, [[0, -.24, .1], [0, .2, -.06], [0, .56, -.42], [0, .89, -.54]], .28, barb, .42);
  for (const s of [-1, 1]) {
    spur(ridge, [[s * .24, -.18, .12], [s * .34, .045, -.09], [s * .47, .22, -.51]], .14, (y, x, z) => mixc(back, steel, smooth(.1, -.63, z)));
  }
  const spines = [], crestPose = new T.Object3D();
  for (let i = 0; i < 22; i++) {
    const k = .045 + i / 22 * .865;
    const sz = (.22 + .69 * Math.pow(1 - k, 1.12)) * (.9 + .095 * Math.sin(i * 2.4));
    spines.push({ size: sz, index: Math.round(k * (N - 1)) });
  }
  const crest = new T.InstancedMesh(mergeGeometries(ridge), spineM, spines.length);
  crest.castShadow = true;
  crest.instanceMatrix.setUsage(T.DynamicDrawUsage);
  crest.boundingSphere = new T.Sphere(new T.Vector3(), 8);
  body.add(crest);
  const fins = [];
  for (const s of [-1, 1]) {
    for (let j = 0; j < 3; j++) {
      const length = 1.23 - j * .37;
      const fin = taperTube(new T.CatmullRomCurve3([
        new T.Vector3(0, 0, .8 - j * .38), new T.Vector3(.17 * s, .08, .24 - j * .2),
        new T.Vector3(s * (.51 - .10 * j), .04, .8 - j * .38 - length)
      ]), 9, .155, .003, 6).scale(1, .29, 1);
      fins.push(prep(fin, (y, x, z, ny) => mixc(ny > 0 ? flank : back, horn, smooth(.23, .47, Math.abs(x)))));
    }
  }
  spur(fins, [[0, 0, .5], [0, .1, -.05], [0, .08, -.88]], .13, (y, x, z) => mixc(bronze, hornTip, smooth(0, -.73, z)));
  const spade = new T.Mesh(mergeGeometries(fins), spineM); body.add(spade);

  // A narrow wrist beyond a full shoulder, a folded hock behind the haunch.
  // In flight the toes curl around the palm. A perched wyrm spreads them to bear weight.
  const legM = M(null, { vc: true, flat: false, r: .52, m: .105, rim: .74, grain: { scale: 14, amt: .14 } });
  const perched = o.pose === 'perch';
  function leg(front, s) {
    const parts = [], V = (x, y, z) => new T.Vector3(s * x, y, z);
    const mass = (p, w, h, l, angle, color) => parts.push(prep(new T.SphereGeometry(1, o.distant ? 6 : 10, o.distant ? 4 : 7).scale(w, h, l).rotateX(angle).translate(p.x, p.y, p.z), color));
    const muscle = (a, b, c, r, end, color, n = 6) => {
      parts.push(prep(taperTube(new T.CatmullRomCurve3([a, b, c]), n, r, end, 6), color));
    };
    const enamel = (y,x,z,ny) => mixc(back, flank, clamp(ny * .4 + Math.abs(x) * .8, 0, 1));
    const shoulder = front ? V(.18, -.05, .03) : V(.16, -.09, .02);
    const joint = front ? V(.33, -.65, -.26) : V(.39, -.55, .22);
    const heel = front ? V(.3, -.85, .06) : V(.31, -.74, -.48);
    const pad = perched ? V(.41, front ? -1.49 : -.98, front ? .37 : -.36)
      : front ? V(.21, -1.14, .43) : V(.28, -.89, -.94);
    mass(shoulder, front ? .37 : .40, .58, .46, front ? .39 : -.34, enamel);
    muscle(shoulder, V(.32, -.34, front ? -.16 : .17), joint, .36, .178, enamel);
    mass(joint, .19, .205, .22, 0, back);
    muscle(joint, heel, pad, .18, .108, enamel, 10);
    // Elbow spike and three pauldrons of larger scales.
    const e = front ? joint : heel;
    muscle(e, e.clone().add(V(.1, .06, -.19)), e.clone().add(V(.18, .25, -.44)), .126, .006, bronze);
    for (let j = 0; j < 3; j++) {
      // The tucked hip pitches up on the downstroke. Sweep its armour
      // back along the haunch to clear the trailing edge of the wing.
      const y = (front ? .228 : .105) - .162 * j;
      muscle(V(.33, y, .21), V(.51, y + .05, -.01), V(.61 - .03*j, y + (front ? .105 : .015), (front ? -.564 : -.481) + j * .12), .16 - .014*j, .009,
        (y, x, z, ny) => mixc(mixc(back, steel, .38 + .36 * ny), horn, smooth(-.24, -.49, z)));
    }
    for (let j = 0; j < 4; j++) {
      const base = heel.clone().lerp(pad, j / 4);
      mass(base, .136 - j * .007, .13 - j * .013, .15 - j * .009, 0, j === 2 ? bronze : enamel);
    }
    mass(pad, .16, .11, .17, 0, back);
    for (let j = -1; j <= 1; j++) {
      const dz = !front && !perched ? -1 : 1;
      const toe = pad.clone().add(V(j * .166, perched ? -.02 : -.147, dz * (.24 - .078 * Math.abs(j))));
      const knuckle = pad.clone().add(V(j * .117, .034, dz * .158));
      muscle(pad, knuckle, toe, .085, .067, (y,x,z,ny) => mixc(back, bronze, .47 + .4 * ny));
      const middle = toe.clone().add(V(j * .026, perched ? -.05 : -.1, dz * .072));
      const nail = toe.clone().add(V(j * .023, perched ? -.095 : -.192, dz * (perched ? .12 : -.034)));
      muscle(toe, middle, nail, .066, .002, (y) => mixc(hornTip, bronze, smooth(nail.y, toe.y, y)));
    }
    muscle(pad, pad.clone().add(V(-.15, -.03, -.10)), pad.clone().add(V(-.18, -.14, -.12)), .075, .004, horn);
    const limb = merged(parts, legM);
    limb.name = 'Wyrm · ' + (s > 0 ? 'left ' : 'right ') + (front ? 'foreleg' : 'haunch');
    return limb;
  }
  const legs = [[leg(true, 1), .275, 1], [leg(true, -1), .275, -1], [leg(false, 1), .475, 1], [leg(false, -1), .475, -1]];
  legs.forEach(l => body.add(l[0]));


  /* wings */
  var memM = M(null, { vc: true, ds: true, r: .53, e: o.wing || 0x4c215b, ei: .14, rim: .48, flat: false });
  memM.map = wingSkin();
  // The membrane thins toward the edges. Use the authored veins for
  // roughness too, so the reflected sheen folds with the fingers.
  memM.roughnessMap = memM.map;
  var wingOpts = { distant: o.distant, span: o.span || 5.2, bone: o.bone, boneMat: M(null, { vc: true, r: .4, m: .32, flat: false }), memMat: memM, memIn: o.wingIn || 0x1b1642, memOut: o.wing || 0x8751ab };
  var wl = batWing(wingOpts, 1), wr = batWing(wingOpts, -1);
  body.add(wl.root); body.add(wr.root);

  var P = []; for (i = 0; i < N; i++) P.push(new T.Vector3());
  var ctrl = [new T.Vector3(), new T.Vector3(), new T.Vector3(), new T.Vector3(), new T.Vector3(), new T.Vector3(), new T.Vector3(), new T.Vector3()];
  var curve = new T.CatmullRomCurve3(ctrl, false, 'centripetal');
  var phase = o.phase != null ? o.phase : Math.random() * 10, rate = o.flap || 1.9;
  var pose = o.pose || 'fly';
  function update(t) {
    t += phase;
    var cyc = t * rate, f = Math.sin(cyc);
    var down = f; // −1 top of the stroke, +1 bottom
    var flap = perched ? 1.05 + Math.sin(t * 0.8) * 0.05 : (-down * 0.62 + .19);
    var fold = pose === 'perch' ? 0.9 : clamp(Math.cos(cyc) * 0.4 + 0.05, 0, 0.5);
    var bob = pose === 'perch' ? 0 : down * 0.22;
    var sw = Math.sin(t * 0.7), sw2 = Math.sin(t * 1.3);
    ctrl[0].set(sw * 0.15, 1.15 + bob * 0.4 + Math.sin(t * 0.9) * 0.12, 3.0);
    ctrl[1].set(sw * 0.1, 1.0 + bob * 0.6, 2.3);
    ctrl[2].set(sw * 0.05, 0.55 + bob, 1.45);
    ctrl[3].set(0, 0.22 + bob, 0.45);
    ctrl[4].set(-sw2 * 0.15, 0.05 + bob * 0.8, -0.95);
    ctrl[5].set(Math.sin(t * 1.5 - 1) * 0.55, -0.1 + bob * 0.4 + Math.sin(t * 1.1 - 1) * 0.15, -2.7);
    ctrl[6].set(Math.sin(t * 1.5 - 2.2) * 0.9, -0.15 + Math.sin(t * 1.1 - 2) * 0.25, -4.6);
    ctrl[7].set(Math.sin(t * 1.5 - 3.4) * 1.2, -0.05 + Math.sin(t * 1.1 - 3) * 0.35, -6.6);
    curve.updateArcLengths();
    for (var i = 0; i < N; i++) curve.getPointAt(i / (N - 1), P[i]);
    spineBody.update(P);
    var fr = spineBody.frames;
    onFrame(head, fr[0], 0, 0, -0.05);
    head.rotateX(0.205 + Math.sin(t * 0.9) * 0.06); head.rotateY(Math.sin(t * 0.45) * 0.2);
    for (var c = 0; c < spines.length; c++) {
      var ki = spines[c].index, r = spineBody.radius[ki];
      onFrame(crestPose, fr[ki], 0, r[1] * 0.92, 0);
      crestPose.scale.setScalar(spines[c].size);
      crestPose.updateMatrix();
      crest.setMatrixAt(c, crestPose.matrix);
    }
    crest.instanceMatrix.needsUpdate = true;
    var last = fr[N - 1]; onFrame(spade, last, 0, 0, -0.3);
    legs.forEach(function (l, idx) {
      const ki = Math.round(l[1] * (N - 1)), r = spineBody.radius[ki];
      onFrame(l[0], fr[ki], l[2] * r[0] * .59, -r[1] * .48, 0);
      if (!perched) l[0].rotateX(.11 * Math.sin(cyc - idx * .3) + (idx < 2 ? -.06 : .28) + (idx % 2 ? -.09 : .09));
    });
    var ks = Math.round(0.29 * (N - 1)), rs = spineBody.radius[ks];
    onFrame(wl.root, fr[ks], rs[0] * 0.55, rs[1] * 0.55, 0);
    onFrame(wr.root, fr[ks], -rs[0] * 0.55, rs[1] * 0.55, 0);
    wr.root.scale.x = -1;
    wl.pose(flap, fold, Math.sin(cyc + 0.6) * 0.2, spineBody, ks, perched ? -.1 : Math.cos(cyc));
    wr.pose(flap, fold, Math.sin(cyc + 0.6) * 0.2, spineBody, ks, perched ? -.1 : Math.cos(cyc));
    const blink = Math.max(0, Math.sin(t * 1.05 + .94));
    iris.scale.y = Math.max(.008, 1 - Math.pow(blink, 365));
    breath.material.opacity = 0.13 + 0.11 * (0.5 + 0.5 * Math.sin(t * 2.3));
  }
  update(0);
  // The spine resets this pose on every frame.
  function attend(yaw,lift) {
    head.rotateY(yaw);
    head.rotateX(-lift);
    breath.material.opacity+=lift*.44;
  }
  return { obj:g, update, attend, flying:pose!=='perch' };
}

/* ============================================================ the bestiary */
export var BESTIARY = {
  2: function (opts) { return behemoth({ distant: !!opts?.distant, phase: opts?.phase }); },
  3: function (opts) { return cometSprite({ distant: !!opts?.distant, phase: opts?.phase, color: 0x8ff6ff }); },
  4: function (opts) { return mothGalleon({ distant: !!opts?.distant, phase: opts?.phase }); },
  5: function (opts) { return bird({ distant: !!opts?.distant, phase: opts?.phase, len: 2.5, neckUp: 0.3, back: 0x5a2a2a, belly: 0xd8b8a0, head: 0xe9d0bc, face: 0xf0dccc, wing0: 0x8a2f2f, wing1: 0x2a0e10, cov: 0xb04a3a, eye: 0xff8a3a, span: 2.9, flap: 4.2, edge: 0x5a1010 }); },
  6: function (opts) { return bird({ distant: !!opts?.distant, phase: opts?.phase, back: 0x2a2148, belly: 0x5a4a86, head: 0x3a2d5c, face: 0x7a6aa8, wing0: 0x3a2d6a, wing1: 0x120c28, cov: 0x5a4a96, eye: 0xd8b8ff, span: 3.0, flap: 2.6, disc: 0x8a7ab8, len: 1.9, neckUp: 0.12, ghost: 0.9, glow: 0x3a2a9a, glowI: 0.5, edge: 0x6b4cff, tailL: 0.7 }); },
  7: function (opts) { return bird({ distant: !!opts?.distant, phase: opts?.phase, neckUp: 0.35, back: 0xb08a4a, belly: 0xe6cf98, head: 0xf5f2e8, face: 0xf5f2e8, wing0: 0x4c6ea8, wing1: 0x1a2a52, cov: 0x8aa8d8, eye: 0x9ff4ff, span: 3.8, flap: 2.4, quad: true, edge: 0x58c8ff, len: 2.8 }); },
  8: treant,
  9: troll,
  10: ghoulArcher,
  11: kraken,
  12: siren,
  13: wight,
  ysolde: function (opts) { var b = bird({ distant: !!opts?.distant, phase: opts?.phase, back: 0x8a8498, belly: 0xe2dcea, head: 0x9a94a8, face: 0xf0ecf6, wing0: 0x8a8498, wing1: 0x3a3448, cov: 0xb8b2c8, beakC: 0xd6b25a, eye: 0xffd27a, eyeR: 0.075, eyeSep: 0.14, eyeI: 2, span: 2.6, flap: 1.6, flapAmp: 0.45, tufts: true, disc: 0xf2eef8, headS: 1.6, beakL: 0.4, rad: [[0, 0.2], [0.06, 0.36], [0.14, 0.42], [0.24, 0.42], [0.42, 0.56], [0.65, 0.52], [0.86, 0.32], [1, 0.14]], len: 1.8, neckUp: 0.12, tailL: 0.6, glow: 0x2a2440, glowI: 0.6 }); b.ysolde = true; return b; }
};
