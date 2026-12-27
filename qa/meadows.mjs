/** CPU check for terrain when an island's identity is learned late.
 * Run from the root with node qa/meadows.mjs. No browser or network. */
import assert from 'node:assert/strict';
import { isle, dressIsle } from '../src/world/land.js';
import { meadows } from '../src/world/atlas-models.js';

globalThis.window = {};
// Only the waterfall's spray texture needs a canvas. No pixels are drawn.
globalThis.document = { createElement: () => ({ getContext: () => ({
  createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}), putImageData() {},
}) }) };
function planted(meadow, radius, seed) {
  const large = radius > 12;
  const I = isle({ radius, seed, meadow, spires: false, lake: true, lakeSize: large ? .28 : .365,
    lakeAngle: large ? .5 : Math.PI, hills: large ? 1.09 : .46, rings: large ? 34 : 24, segs: large ? 96 : 72,
    paths: large ? [[[-1,1],[3,4],[-2,8]]] : null });
  dressIsle(I, { seasonal: true, meadow, trees: large ? 44 : 11, treeScale: large ? .85 : .54, seed: 5 });
  return I;
}
const copies = I => I.group.children.filter(k => k.isInstancedMesh);
let checked=0, worst=0;
for (const width of [390, 1280]) for (const [radius, seed] of [[19,17],[12,17],[12,44]]) {
  window.innerWidth=width;
  const chosen = planted(undefined, radius, seed);
  const terrain = chosen.top.geometry;
  const trees = copies(chosen);
  const poses = trees.map(m=>m.instanceMatrix.array.slice());
  for (const season of [...meadows, undefined]) {
    const fresh = planted(season, radius, seed);
    assert.ok(chosen.setMeadow(season));
    assert.equal(chosen.setMeadow(season), false);
    assert.equal(chosen.top.geometry, terrain);
    assert.equal(chosen.water.material.uniforms.deep.value.getHex(), fresh.water.material.uniforms.deep.value.getHex());
    for (const k of ['top','stone']) {
      const a = chosen[k].geometry.attributes, b = fresh[k].geometry.attributes;
      assert.deepEqual(a.position.array,b.position.array,k+' vertices shifted');
      for(let i=0;i<a.color.array.length;i++) worst=Math.max(worst,Math.abs(a.color.array[i]-b.color.array[i]));
    }
    const grown=copies(fresh);
    assert.equal(grown.length, trees.length);
    for (const [i,tree] of trees.entries()) {
      assert.deepEqual(tree.instanceMatrix.array,poses[i]);
      assert.deepEqual(tree.instanceMatrix.array,grown[i].instanceMatrix.array);
      assert.deepEqual(tree.instanceColor.array,grown[i].instanceColor.array);
      assert.equal(tree.geometry,grown[i].geometry);
    }
    checked++;
  }
}
assert.ok(worst<.00001,'late terrain differed by '+worst);
console.log(checked,'land changes, no displacement, maximum linear colour difference',worst);
