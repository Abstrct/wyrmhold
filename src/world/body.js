// @ts-nocheck
/* The Beasts — bodies that move as one piece. A spine body is a tube rebuilt every frame
 * along a living centre-line (neck to tail, or a tentacle, or a serpent), with a belly and
 * a back; wings are bones with a membrane stretched between them and fold on the upstroke. */
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lerp, TAU } from './look.js';

// Animated cloth uses indexed triangles and contiguous Float32 positions.
// Sum area-weighted face normals in index order, then normalize each vertex.
// Avoid the per-corner BufferAttribute conversions in computeVertexNormals.
export function clothNormals(geo) {
  const p = geo.attributes.position.array, indices = geo.index.array;
  if (!geo.attributes.normal) geo.setAttribute('normal', new T.BufferAttribute(new Float32Array(p.length), 3));
  const normal = geo.attributes.normal;
  if (normal.usage !== T.DynamicDrawUsage) normal.setUsage(T.DynamicDrawUsage);
  const n = normal.array;
  n.fill(0);
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i], b = 3 * indices[i + 1], c = 3 * indices[i + 2];
    const x = p[c] - p[b], y = p[c + 1] - p[b + 1], z = p[c + 2] - p[b + 2];
    const u = p[a] - p[b], v = p[a + 1] - p[b + 1], w = p[a + 2] - p[b + 2];
    const nx = y * w - z * v, ny = z * u - x * w, nz = x * v - y * u;
    n[a] += nx; n[a + 1] += ny; n[a + 2] += nz;
    n[b] += nx; n[b + 1] += ny; n[b + 2] += nz;
    n[c] += nx; n[c + 1] += ny; n[c + 2] += nz;
  }
  for (let i = 0; i < n.length; i += 3) {
    const x = n[i], y = n[i + 1], z = n[i + 2];
    const k = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    n[i] = x * k; n[i + 1] = y * k; n[i + 2] = z * k;
  }
  normal.needsUpdate = true;
}

/* ---------------------------------------------------------- spine bodies */
/* A tube of `n` rings × `rs` sides. radius(k) → [rx, ry]; paint(k, θ) → [r,g,b] (θ = 0 at the
 * side, π/2 on top). update(points) re-lays it along points[0..n-1] (head first). */
export function SpineBody(n, rs, radius, paint, mat) {
  const { mesh, parts } = spineBundle(1, n, rs, radius, paint, mat);
  return { mesh, ...parts[0] };
}

// Identical tubes with independent paths and frames can share one draw.
// Each segment writes into its own slice of the same two GPU attributes.
export function spineBundle(copies, n, rs, radius, paint, mat) {
  var per = rs + 1, count = n * per, hc = count, tc = count + 1;
  const stride = count + 2; // rings plus two end caps
  var col = new Float32Array(copies * stride * 3), idx = [];
  for (var i = 0; i < n; i++) for (var j = 0; j <= rs; j++) {
    var c = paint(i / (n - 1), j / rs * TAU), o = (i * per + j) * 3;
    col[o] = c[0]; col[o + 1] = c[1]; col[o + 2] = c[2];
  }
  for (i = 0; i < n - 1; i++) for (j = 0; j < rs; j++) {
    var a = i * per + j, b = a + 1, cc = a + per, d = cc + 1;
    idx.push(a, cc, b, b, cc, d);
  }
  // caps: a rounded nose and tail, so a body seen end-on is never a hollow ring
  for (j = 0; j < rs; j++) { idx.push(hc, j, j + 1); idx.push(tc, (n - 1) * per + j + 1, (n - 1) * per + j); }
  [[hc, 0], [tc, 1]].forEach(function (q) { var c = paint(q[1], Math.PI / 2); col[q[0] * 3] = c[0]; col[q[0] * 3 + 1] = c[1]; col[q[0] * 3 + 2] = c[2]; });
  // skin coordinates (along the body, around it) stay fixed as the body bends, so scales ride with it
  var skin = new Float32Array(copies * stride * 2);
  for (i = 0; i < n; i++) for (j = 0; j <= rs; j++) { skin[(i * per + j) * 2] = i / (n - 1); skin[(i * per + j) * 2 + 1] = j / rs; }
  skin[tc * 2] = 1;
  const indices = idx.length;
  for (let part = 1; part < copies; ++part) {
    const start = stride * part;
    col.copyWithin(3 * start, 0, 3 * stride);
    skin.copyWithin(2 * start, 0, 2 * stride);
    for (let j = 0; j < indices; ++j) idx.push(start + idx[j]);
  }
  var geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(new Float32Array(col.length), 3).setUsage(T.DynamicDrawUsage));
  geo.setAttribute('normal', new T.BufferAttribute(new Float32Array(col.length), 3).setUsage(T.DynamicDrawUsage));
  geo.setAttribute('color', new T.BufferAttribute(col, 3));
  geo.setAttribute('aSkin', new T.BufferAttribute(skin, 2));
  geo.setIndex(idx);
  var m = new T.Mesh(geo, mat);
  m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
  var R = [], csRing = [], snRing = [];
  for (i = 0; i < n; i++) R.push(radius(i / (n - 1)));
  for (j = 0; j <= rs; j++) { csRing.push(Math.cos(j / rs * TAU)); snRing.push(Math.sin(j / rs * TAU)); }
  var F = new T.Vector3(), L = new T.Vector3(), Up = new T.Vector3(), ref = new T.Vector3(0, 1, 0), prevL = new T.Vector3();
  // Adjacent rings define the tangent along the skin. Cross it with the
  // tangent around the ring for a smooth normal, including across the UV
  // seam and at the two tapered end caps. No per-frame triangle walk.
  const along = new T.Vector3(), across = new T.Vector3(), from = new T.Vector3();
  function lightSkin(pos, normals, frames) {
    for (let i = 0; i < n; ++i) {
      const start = i * per;
      for (let j = 0; j < rs; ++j) {
        const v = start + j;
        const prev = i === 0 ? hc : v - per, next = i === n - 1 ? tc : v + per;
        const left = j === 0 ? start + rs - 1 : v - 1;
        along.fromArray(pos, 3 * next).sub(from.fromArray(pos, 3 * prev));
        across.fromArray(pos, 3 * (v + 1)).sub(from.fromArray(pos, 3 * left));
        along.cross(across).normalize().toArray(normals, 3 * v);
      }
      from.fromArray(normals, 3 * start).toArray(normals, 3 * (start + rs));
    }
    frames[0].F.toArray(normals, 3 * hc);
    from.copy(frames[n - 1].F).negate().toArray(normals, 3 * tc);
    geo.attributes.normal.needsUpdate = true;
  }
  function update(P, twist, pos, normals, frames) {
    for (var i = 0; i < n; i++) {
      var a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)];
      F.subVectors(a, b).normalize();
      if (i === 0) { L.crossVectors(ref, F); if (L.lengthSq() < 1e-6) L.set(1, 0, 0); L.normalize(); }
      else { L.copy(prevL).addScaledVector(F, -prevL.dot(F)).normalize(); }
      prevL.copy(L);
      Up.crossVectors(F, L).normalize();
      var fr = frames[i]; fr.p.copy(P[i]); fr.F.copy(F); fr.L.copy(L); fr.U.copy(Up);
      var rx = R[i][0], ry = R[i][1], tw = twist ? twist(i / (n - 1)) : 0;
      var ct = tw ? Math.cos(tw) : 1, st = tw ? Math.sin(tw) : 0;
      for (var j = 0; j <= rs; j++) {
        var cs = csRing[j] * ct - snRing[j] * st, sn = snRing[j] * ct + csRing[j] * st;
        var yy = sn * ry * (sn < 0 ? 0.86 : 1) + (sn > 0.92 ? (sn - 0.92) * ry * 1.2 : 0);
        var o = (i * per + j) * 3;
        pos[o] = P[i].x + L.x * cs * rx + Up.x * yy;
        pos[o + 1] = P[i].y + L.y * cs * rx + Up.y * yy;
        pos[o + 2] = P[i].z + L.z * cs * rx + Up.z * yy;
      }
    }
    var f0 = frames[0], f1 = frames[n - 1], k0 = (R[0][0] + R[0][1]) * 0.32, k1 = (R[n - 1][0] + R[n - 1][1]) * 0.32;
    pos[hc * 3] = f0.p.x + f0.F.x * k0; pos[hc * 3 + 1] = f0.p.y + f0.F.y * k0; pos[hc * 3 + 2] = f0.p.z + f0.F.z * k0;
    pos[tc * 3] = f1.p.x - f1.F.x * k1; pos[tc * 3 + 1] = f1.p.y - f1.F.y * k1; pos[tc * 3 + 2] = f1.p.z - f1.F.z * k1;
    geo.attributes.position.needsUpdate = true;
    lightSkin(pos, normals, frames);
  }
  const parts = Array.from({ length: copies }, (_, i) => {
    const start = 3 * stride * i, end = start + 3 * stride;
    const pos = geo.attributes.position.array.subarray(start, end);
    const normals = geo.attributes.normal.array.subarray(start, end);
    const frames = Array.from({ length: n }, () => ({
      p: new T.Vector3(), F: new T.Vector3(), L: new T.Vector3(), U: new T.Vector3()
    }));
    return { frames, radius: R, update: (P, twist) => update(P, twist, pos, normals, frames) };
  });
  return { mesh: m, parts };
}
/* Place an object on a spine frame (forward +z, up +y), offset in the frame's own axes. */
var _m4 = new T.Matrix4();
export function onFrame(obj, fr, ox, oy, oz) {
  _m4.makeBasis(fr.L, fr.U, fr.F);
  obj.quaternion.setFromRotationMatrix(_m4);
  obj.position.copy(fr.p).addScaledVector(fr.L, ox || 0).addScaledVector(fr.U, oy || 0).addScaledVector(fr.F, oz || 0);
}
function keys(points) {
  // piecewise smooth interpolation through [k, value] pairs
  return function (k) {
    for (var i = 0; i < points.length - 1; i++) {
      var a = points[i], b = points[i + 1];
      if (k <= b[0]) { var t = (k - a[0]) / (b[0] - a[0]); t = t * t * (3 - 2 * t); return lerp(a[1], b[1], t); }
    }
    return points[points.length - 1][1];
  };
}
export { keys };

var V3 = function (x, y, z) { return new T.Vector3(x, y, z); };
function merged(parts, mat, shadow) {
  var m = new T.Mesh(mergeGeometries(parts), mat);
  m.castShadow = shadow !== false; m.receiveShadow = true;
  return m;
}
export { merged, V3 };
