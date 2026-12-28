// @ts-nocheck
/* The Summoning Circle. Slate terraces inlaid with the points of a compass.
 * Eight lanterns rise from brass sockets on the far edge of the table. */
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { M, TAU, glowSprite, runeDisc, smooth } from './look.js';
import { prep, rgb, mixc } from './land.js';

export function summoningCircle(stage) {
  const root = new T.Group();
  stage.scene.add(root);
  const slate = rgb(0x353653), midnight = rgb(0x15192e), pearl = rgb(0x646888);
  const bronze = rgb(0x946134), pale = rgb(0xffde91), brass = rgb(0xd59b51);
  const stone = [], metal = [];
  const drum = (r1, r2, height, y, segments = 64) => new T.CylinderGeometry(r1, r2, height, segments).translate(0, y, 0);
  function band(r, y, width, color) {
    const t = new T.TorusGeometry(r, width, 6, 96).rotateX(Math.PI / 2);
    metal.push(prep(t.translate(0, y, 0), color));
  }
  stone.push(prep(drum(7.72, 8.1, 1.85, -1.22), midnight),
    prep(drum(7.58, 7.8, .31, -.16), slate),
    prep(drum(6.95, 7.14, .21, .08), midnight),
    prep(drum(6.55, 6.72, .23, .30), (y, x, z, ny) => ny > .5 ? midnight : slate));
  band(7.75, -.24, .064, bronze);
  band(6.98, .18, .048, bronze);
  band(6.54, .418, .075, brass);
  band(6.27, .42, .028, pale);
  band(4.36, .424, .023, brass);
  band(1.85, .424, .042, bronze);
  // A cut stone surround, with a gold clasp at the centre of every second slab.
  for (let i = 0; i < 48; i++) {
    const a = i * TAU / 48;
    const key = new T.BoxGeometry(.87, .22, .56).translate(0, -.05, 7.4).rotateY(a);
    stone.push(prep(key, i % 2 ? slate : mixc(midnight, slate, .62)));
    if (!(i % 2)) {
      metal.push(prep(new T.OctahedronGeometry(.18).scale(1, .46, 1.42).translate(0, .065, 7.4).rotateY(a), i % 6 ? bronze : pale));
    }
  }
  // Two tinted faces on each compass point meet at a raised, knife-thin ridge.
  for (let i = 0; i < 16; i++) {
    const l = i % 2 ? 3.19 : (i % 4 ? 3.91 : 4.31);
    const a = i * TAU / 16;
    const point = new T.BufferGeometry();
    point.setAttribute('position', new T.Float32BufferAttribute([
      -.32, .429, 1.85, 0, .429, l, 0, .448, 1.85,
      0, .448, 1.85, 0, .429, l, .32, .429, 1.85
    ], 3));
    point.rotateY(a);
    metal.push(prep(point, (y,x,z) => x * Math.cos(a) - z * Math.sin(a) < -.01 ? brass : bronze));
  }
  for (let i = 0; i < 8; i++) {
    const a = i * TAU / 8 + .29, x = Math.cos(a) * 8.03, z = Math.sin(a) * 8.03;
    stone.push(prep(drum(.81, 1.08, 2.56, -1.34, 8).translate(x, 0, z), slate));
    metal.push(prep(drum(.89, .83, .11, -.06, 8).translate(x, 0, z), bronze));
  }
  const floor = new T.Mesh(mergeGeometries(stone), M(null, { vc: true, r: .81, rim: .45, grain: { scale: 7.8, amt: .24 }, masonry: { h: .32, w: .76, amt: .46 } }));
  const trim = new T.Mesh(mergeGeometries(metal), M(null, { vc: true, m: .57, r: .34, rim: .68, flat: false, grain: {scale:12,amt:.12} }));
  floor.castShadow = floor.receiveShadow = trim.receiveShadow = true;
  root.add(floor, trim);

  // Faceted columns with collars, open claws and a glowing crystal suspended above the cap.
  const shafts = [];
  const shaft = [
    [.72,.8,.18,.08,slate],[.62,.7,.12,.22,brass],[.46,.58,.25,.41,slate],
    [.32,.42,1.74,1.36,midnight],[.50,.36,.14,2.29,bronze],[.55,.52,.09,2.40,brass],
    [.48,.47,.14,2.51,slate],[.63,.34,.21,2.68,bronze],[.64,.62,.06,2.80,pale]
  ].map(([a,b,h,y,c]) => prep(drum(a,b,h,y,8),c));
  for (let i = 0; i < 8; i++) {
    const a = i * TAU / 8;
    shaft.push(prep(new T.BoxGeometry(.058,1.7,.065).rotateX(-.057).translate(0,1.37,.375).rotateY(a), bronze));
    if (!(i % 2)) {
      shaft.push(prep(new T.OctahedronGeometry(.23).scale(.52,2.28,.58).rotateX(-.28).translate(0,3.01,.46).rotateY(a), (y) => mixc(bronze,pale,smooth(2.7,3.5,y))));
    }
  }
  const support = mergeGeometries(shaft);
  const lanternMat = M(null, {vc:true,r:.47,m:.27,rim:.84});
  for (let i = 0; i < 8; i++) {
    const a = i * TAU / 8 + .29, x = Math.cos(a), z = Math.sin(a);
    const base = new T.Mesh(support, lanternMat);
    base.position.set(x * 8.03, 0, z * 8.03);
    const hue = i % 2 ? 0x66ffe2 : 0xffac49;
    const gem = new T.Mesh(new T.OctahedronGeometry(.272).scale(1,1.93,1),
      M(hue, { e:hue, ei:1.35, r:.25, m:.23 }));
    gem.position.y = 3.32;
    const halo = glowSprite(hue, 1.93, .54, 1.34);
    gem.add(halo); base.add(gem); root.add(base);
    shafts.push({ base, gem, halo, x, z });
  }
  const disc = runeDisc(6.18, '#ffd587', .34, 1.75), inner = runeDisc(1.86, '#8adef3', .5, 1.45);
  disc.position.y = .481; inner.position.y = .478; root.add(disc, inner);
  function lanterns(t, close, flash) {
    const p = stage.camera.position;
    const distance = Math.max(.1, Math.hypot(p.x, p.z));
    for (let i = 0; i < shafts.length; i++) {
      const { base, gem, halo, x, z } = shafts[i];
      const facing = (p.x * x + p.z * z) / distance;
      // Let the front row and rear centre retract as the viewer moves. Even a low camera has a clear view.
      const h = smooth(.68, -.1, facing) * smooth(-.89, -.55, facing) * (1-smooth(.26,.87,close));
      base.scale.y = .06 + h * (i % 2 ? .84 : 1.03);
      gem.visible = h > .08;
      gem.scale.setScalar(smooth(.08,.28,h));
      gem.rotation.y = t * .43 + i;
      gem.position.y = 3.42 + .074 * Math.sin(t * 1.8 + i);
      const kindle=smooth(.35,.82,flash);
      halo.material.opacity = h * (.32 + .05 * Math.sin(i * 7 + t * 2) + .43*kindle);
      gem.material.emissiveIntensity = 1.35 + kindle*1.5;
    }
  }
  return { disc, inner, lanterns };
}
