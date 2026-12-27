// @ts-nocheck
/* Indexed surfaces for the Hallows. Each batch shares a material and a pivot.
 * Angles run clockwise from the front (+Z). x is an offset along the tangent.
 * This lets us lay ribs, stones and inlays along the same measured outlines. */
import * as T from 'three';
import { M, lerp, TAU } from './look.js';
import { rgb } from './land.js';

const { sin, cos, min, abs } = Math;
export const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
export const p = (a, r, y, x = 0) => v(r * sin(a) + x * cos(a), y, r * cos(a) - x * sin(a));
export function around(n, fn, offset = 0) {
  for (let i = 0; i < n; i++) fn(i * TAU / n + offset, i);
}
const palette = new Map();
function dye(c) {
  if (typeof c !== 'number') return c;
  if (!palette.has(c)) palette.set(c, rgb(c));
  return palette.get(c);
}
export const shade = (c, k) => dye(c).map(x => x * k);
export const blend = (a, b, k) => dye(a).map((x, i) => lerp(x, dye(b)[i], k));

export class Batch {
  constructor(distant = false) { this.distant = distant; }
  pos = [];
  colors = [];
  glow = [];
  faces = [];

  vertex(q, color, light = 0) {
    this.pos.push(q.x, q.y, q.z);
    this.colors.push(...dye(color));
    this.glow.push(...dye(light));
    return this.pos.length / 3 - 1;
  }
  quad(a, b, c, d) { this.faces.push(a, b, d, b, c, d); }

  // Consecutive rows share normals, except at a hard edge (split).
  skin(rows, n, point, split = false, loop = true) {
    let last;
    for (let j = 0; j < rows; j++) {
      const row = [];
      for (let i = 0; i < n; i++) row.push(point(j, i * TAU / n, i));
      if (j) for (let i = 0; i < n - (loop ? 0 : 1); i++) {
        const k = (i + 1) % n;
        if (split) {
          const ids = [last[i], last[k], row[k], row[i]].map(idx => {
            const b = idx * 3;
            this.pos.push(this.pos[b], this.pos[b + 1], this.pos[b + 2]);
            this.colors.push(this.colors[b], this.colors[b + 1], this.colors[b + 2]);
            this.glow.push(this.glow[b], this.glow[b + 1], this.glow[b + 2]);
            return this.pos.length / 3 - 1;
          });
          this.quad(...ids);
        } else this.quad(last[i], last[k], row[k], row[i]);
      }
      last = row;
    }
  }

  // Each row is [radius, height, optional colour, optional emitted light].
  lathe(rows, color, n = 32, center = v(), angle = 0, flat = false) {
    if (this.distant && n > 22) n = Math.floor(n/2);
    this.skin(rows.length, n, (j, a) => {
      const [r, h, c = color, light] = rows[j];
      return this.vertex(p(a + angle, r, h).add(center), c, light);
    }, flat);
  }
  band(r, h, depth, height, color, n = 40, center = v(), angle = 0) {
    const b = min(depth * .45, height * .22), y = h - height / 2, y2 = y + height;
    this.lathe([[r-depth,y,shade(color,.48)],[r-b,y],[r,y+b],[r,y2-b],
      [r-b,y2,shade(color,1.24)],[r-depth,y2],[r-depth,y]], color, n, center, angle);
  }
  stone(q, rx, ry, rz, c, light = 0, a = 0, n = 8) {
    if (this.distant) n = 4;
    this.skin(4, n, (j, ang) => {
      const w = [0,1,.84,0][j];
      return this.vertex(p(a, cos(ang)*rz*w, [-1,-.1,.38,1][j]*ry, sin(ang)*rx*w).add(q),
        shade(c, [.46,.85,1.15,1.45][j]), light);
    }, true);
  }
  // A sweep with a parallel transported frame. Radii, paint and light may
  // vary along the path. Use the optional ellipse for leaf blades or ribs.
  sweep(path, r, color, sides = 6, light = 0, ellipse = 1, axis) {
    if (this.distant) sides = min(4,sides);
    let forward = axis || v(0,0,1);
    const closed = path[0].distanceToSquared(path.at(-1)) < 1e-10;
    let right;
    this.skin(path.length, sides, (j, a, i) => {
      if (i === 0) {
        const dir = closed && (j === 0 || j === path.length - 1)
          ? path[1].clone().sub(path.at(-2)).normalize()
          : path[min(j+1, path.length-1)].clone().sub(path[Math.max(j-1,0)]).normalize();
        if (abs(dir.dot(forward)) > .999) forward = abs(dir.x) > .8 ? v(0,1,0) : v(1,0,0);
        right = dir.clone().cross(forward).normalize();
        forward = right.clone().cross(dir);
      }
      const k = j / (path.length - 1);
      const rad = typeof r === 'function' ? r(k,j) : r;
      return this.vertex(path[j].clone().addScaledVector(forward, cos(a)*rad).addScaledVector(right, sin(a)*rad*ellipse),
        typeof color === 'function' ? color(k,a,j,i) : color, typeof light === 'function' ? light(k,a,j,i) : light);
    });
  }
  curve(path, n, ...args) {
    this.sweep(new T.CatmullRomCurve3(path).getPoints(this.distant ? Math.max(3,Math.round(n*.47)) : n), ...args);
  }
  // A chamfered structural member, with end grain and an edge highlight.
  beam(start, end, width, depth, color, axis = v(0,0,1)) {
    const dir = end.clone().sub(start).normalize();
    const right = dir.clone().cross(abs(axis.dot(dir)) > .999 ? v(0,1,0) : axis).normalize();
    const front = right.clone().cross(dir);
    if (this.distant) {
      const idx = [];
      for (const q of [start,end]) for (const [x,z] of [[1,1],[1,-1],[-1,-1],[-1,1]]) {
        idx.push(this.vertex(q.clone().addScaledVector(right,width*.5*x).addScaledVector(front,depth*.5*z),color));
      }
      for(let i=0;i<4;i++) this.quad(idx[i],idx[(i+1)%4],idx[(i+1)%4+4],idx[i+4]);
      this.quad(...idx.slice(0,4).reverse()); this.quad(...idx.slice(4));
      return;
    }
    const b = min(width, depth, start.distanceTo(end)) * .12;
    const w = width/2, d = depth/2;
    const section = [[w-b,d],[w,d-b],[w,-d+b],[w-b,-d],[-w+b,-d],[-w,-d+b],[-w,d-b],[-w+b,d]];
    const ends = [start, start.clone().addScaledVector(dir,b), end.clone().addScaledVector(dir,-b), end];
    this.skin(4,8,(j,a,i) => {
      const [x,z] = section[i];
      const bevel = j === 0 || j === 3;
      return this.vertex(ends[j].clone().addScaledVector(right, x*(bevel ? .85 : 1)).addScaledVector(front, z*(bevel ? .85 : 1)),
        shade(color, bevel ? .74 : (i%2 ? .98 : 1.09)));
    }, true);
    for (const sign of [-1,1]) {
      const ctr = sign < 0 ? start : end;
      const center = this.vertex(ctr, shade(color,.8));
      const ids = section.map(([x,z]) => this.vertex(ctr.clone().addScaledVector(right,x*.85).addScaledVector(front,z*.85), color));
      ids.forEach((id,i) => this.faces.push(center,id,ids[(i+sign+8)%8]));
    }
  }
  box(center, width, height, depth, color, a = 0) {
    this.beam(center.clone().add(v(0,-height/2)),center.clone().add(v(0,height/2)),width,depth,color,p(a,1,0));
  }
  // Vertices are generated once at construction. No scene nodes per ornament.
  mesh(parent, options = {}) {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(this.pos,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(this.colors,3));
    geo.setAttribute('aGlow',new T.Float32BufferAttribute(this.glow,3));
    geo.setIndex(this.faces);
    geo.computeVertexNormals();
    const m = new T.Mesh(geo, M(null,{vc:true,glow:true,flat:this.distant,...options}));
    m.receiveShadow = m.castShadow = true;
    parent.add(m);
    return m;
  }
}
