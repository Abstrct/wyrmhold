/* Run with node qa/rig-poses.mjs [sample count]. Inspect the posed geometry
 * from all sides, including parts hidden behind another when seen head on.
 * Uses the local art studio. No game session, ledger or saved data needed.
 */
import { startApp } from './lib/app.mjs';
import { launchChrome } from './lib/cdp.mjs';

async function studio() {
  const T = await import('/qa/three.mjs');
  const K = (await import('/src/world/wyrmkit.js')).default;
  const { BESTIARY } = await import('/src/world/beasts.js');
  const { rng, releaseModel } = await import('/src/world/look.js');
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'width:480px;height:480px';
  document.body.append(canvas);
  const circle = K.circle(canvas, {type:1});

  // Segment vs double-sided triangle. Exclude the continuation of the ray
  // beyond the edge. Joins and clearances have separate assertions below.
  const ray = new T.Ray(), hit = new T.Vector3();
  function crosses(a, b, face) {
    ray.origin.copy(a);
    ray.direction.subVectors(b, a);
    return ray.intersectTriangle(face.a, face.b, face.c, false, hit) &&
      hit.distanceToSquared(a) <= ray.direction.lengthSq();
  }
  function cuts(f, g) {
    return crosses(f.a, f.b, g) || crosses(f.b, f.c, g) || crosses(f.c, f.a, g);
  }
  function surface(mesh, free = () => true) {
    const {attributes:{position}, index} = mesh.geometry;
    const points = Array.from({length:position.count}, (_, i) =>
      mesh.getVertexPosition(i, new T.Vector3()).applyMatrix4(mesh.matrixWorld));
    const faces = [];
    for (let i = 0; i < (index?.count ?? points.length); i += 3) {
      const vertex = j => index ? index.getX(i+j) : i+j;
      const x = vertex(0), y = vertex(1), z = vertex(2);
      if (!free(x) || !free(y) || !free(z)) continue;
      const a = points[x], b = points[y], c = points[z];
      faces.push({a,b,c, box:new T.Box3().setFromPoints([a,b,c])});
    }
    if (!faces.length) throw Error('Missing surface on ' + mesh.name);
    return faces;
  }
  // Cull groups of triangles at once so dense rigs stay cheap to sample.
  function partition(faces) {
    const box = new T.Box3();
    for (const f of faces) box.union(f.box);
    if (faces.length < 12) return {box, faces};
    const {x,y,z} = box.getSize(new T.Vector3());
    const axis = x > y && x > z ? 'x' : y > z ? 'y' : 'z';
    faces.sort((a,b) => a.box.min[axis]-b.box.min[axis]);
    const mid = faces.length >> 1;
    return {box, left:partition(faces.slice(0,mid)), right:partition(faces.slice(mid))};
  }
  function sewn(a,b) {
    return [a.a,a.b,a.c].some(p =>
      p.distanceToSquared(b.a)<1e-10 || p.distanceToSquared(b.b)<1e-10 || p.distanceToSquared(b.c)<1e-10);
  }
  function intersects(face, tree, self=false) {
    if (!face.box.intersectsBox(tree.box)) return false;
    if (!tree.faces) return intersects(face, tree.left, self) || intersects(face, tree.right, self);
    return tree.faces.some(f => face.box.intersectsBox(f.box) && (!self || !sewn(face,f)) && (cuts(face,f) || cuts(f,face)));
  }

  // Rigid shells with a common centre must clear at every orientation.
  // Use the nearest point on each face, not just the nearest vertex. The
  // maximum radius of a triangle is always at one of its three corners.
  function shell(mesh,origin) {
    let inner=Infinity, outer=0;
    const p=new T.Vector3(), tri=new T.Triangle();
    for (const {a,b,c} of surface(mesh)) {
      const d=tri.set(a,b,c).closestPointToPoint(origin,p).distanceTo(origin);
      if (Number.isFinite(d)) inner=Math.min(inner,d);
      outer=Math.max(outer,a.distanceTo(origin),b.distanceTo(origin),c.distanceTo(origin));
    }
    if (!Number.isFinite(inner+outer)) throw Error('Missing envelope on '+mesh.name);
    return {mesh,inner,outer,start:mesh.position.clone()};
  }

  function lowest(mesh) {
    const instance = new T.Matrix4(), matrix = mesh.matrixWorld.clone(), p = new T.Vector3();
    let lo = Infinity;
    for (let k=0; k < (mesh.isInstancedMesh ? mesh.count : 1); ++k) {
      if (mesh.isInstancedMesh) {
        mesh.getMatrixAt(k, instance);
        matrix.multiplyMatrices(mesh.matrixWorld, instance);
      }
      for (let i=0; i<mesh.geometry.attributes.position.count; ++i) {
        lo = Math.min(lo, mesh.getVertexPosition(i,p).applyMatrix4(matrix).y);
      }
    }
    return lo;
  }

  // Compare each independent construction arm with its live slice of the
  // finished beast, then aim a ray at a moving triangle near the end.
  function checkArms(mesh, arms, first, fail) {
    const packed = mesh.geometry, point = new T.Vector3(), cast = new T.Raycaster();
    if (!packed.boundingSphere) packed.computeBoundingSphere();
    if (!packed.boundingBox) packed.computeBoundingBox();
    let vertices = 0, indices = 0;
    for (const arm of arms) {
      const part = arm.geometry, count = part.attributes.position.count;
      for (const name of first ? ['position','normal','color','aSkin'] : ['position','normal']) {
        const src = part.attributes[name], dst = packed.attributes[name].array;
        const start = vertices * src.itemSize;
        if (src.array.some((v,i) => v !== dst[start+i])) fail(arm.name+' mismatched '+name);
      }
      if (first && part.index.array.some((v,i) => v + vertices !== packed.index.array[indices+i]))
        fail(arm.name+' mismatched topology');
      for (let i=0; i<count; ++i) {
        point.fromBufferAttribute(part.attributes.position,i);
        if (!packed.boundingBox.containsPoint(point) || !packed.boundingSphere.containsPoint(point))
          fail(arm.name+' outside pick bounds');
      }
      const tri = new T.Triangle();
      const at = 3 * Math.floor(part.index.count * .27);
      tri.setFromAttributeAndIndices(part.attributes.position, ...part.index.array.subarray(at,at+3));
      tri.getNormal(cast.ray.direction).transformDirection(mesh.matrixWorld);
      tri.getMidpoint(cast.ray.origin).applyMatrix4(mesh.matrixWorld).addScaledVector(cast.ray.direction,.1);
      cast.ray.direction.negate();
      const hit = cast.intersectObject(mesh,false).some(h => h.faceIndex === (indices+at)/3);
      if (!hit) fail(arm.name+' missed the pick ray');
      vertices += count; indices += part.index.count;
    }
    if (vertices !== packed.attributes.position.count || indices !== packed.index.count) fail('wrong arm count');
  }

  window.checkPose = (id, distant, pose, count) => {
    const random = Math.random;
    let rig, split, min = Infinity, t = 0;
    const disposals = new Map();
    const fail = msg => {
      throw Error([id, distant ? 'fleet' : 'portrait', pose, t.toFixed(3)+'s', msg].join(' '));
    };
    try {
      Math.random = rng(10);
      const options = { distant, pose };
      if (id === 11) options.phase = 0;
      rig = id === 'ysolde' ? BESTIARY.ysolde() : K.beast(id,options);
      const dais = !distant && id <= 13 && pose !== 'perch';
      if (dais) {
        circle.show(id);
        const shown = window.__wyrmStage.studio.children[0];
        rig.obj.scale.copy(shown.scale);
        rig.obj.position.copy(shown.position);
        rig.obj.rotation.copy(shown.rotation);
      }
      const meshes = [];
      rig.obj.traverse(o => { if (o.isMesh) meshes.push(o); });
      if (id === 11) {
        split = K.beast(id,{...options,building:true});
        split.obj.scale.copy(rig.obj.scale);
        split.obj.position.copy(rig.obj.position);
        split.obj.traverse(o => { if (o.name.startsWith('Kraken · arm ')) meshes.push(o); });
        for (const m of meshes.filter(m => m.name.startsWith('Kraken · arm'))) {
          for (const r of [m.geometry,m.material]) if (!disposals.has(r)) {
            disposals.set(r,0);
            r.addEventListener('dispose',() => disposals.set(r,disposals.get(r)+1));
          }
        }
      }
      const find = name => {
        const found = meshes.filter(m => m.name === name);
        if (!found.length) fail('missing '+name);
        return found;
      };
      function clear(a,b,free) {
        for (const x of find(a)) {
          const tree = partition(surface(x, i => !free || free(x.geometry.attributes,i)));
          for (const y of find(b)) if (surface(y).some(f => intersects(f, tree))) fail(a+' crosses '+b);
        }
      }
      function joined(a,b) {
        const tree = partition(surface(find(a)[0]));
        if (!surface(find(b)[0]).some(f => intersects(f, tree))) fail(a+' detached from '+b);
      }
      function drape(name) {
        const faces = surface(find(name)[0]);
        const tree = partition(faces);
        if (faces.some(f => intersects(f,tree,true))) fail(name+' folds through itself');
      }
      const stationary = new Map();
      function avoid(moving,...obstacles) {
        const faces=surface(find(moving)[0]);
        for (const other of obstacles) {
          if (!stationary.has(other)) stationary.set(other,partition(surface(find(other)[0])));
          if (faces.some(f=>intersects(f,stationary.get(other)))) fail(moving+' crosses '+other);
        }
      }
      let shells;
      let tree;
      if (id===22) {
        for (const m of meshes) m.geometry.computeBoundingBox();
        const top=m=>m.geometry.boundingBox.max.y;
        const crown=meshes.reduce((a,b)=>top(a)>top(b) ? a : b);
        const trunk=meshes.find(m=>m.geometry.boundingBox.min.y<0 && top(m)>10);
        if (!trunk || crown===trunk) fail('missing roots or crown');
        const {aRind,position}=trunk.geometry.attributes;
        if (!distant && (aRind?.count!==position.count || !aRind.array.every(Number.isFinite)))
          fail('broken bark coordinates');
        tree={crown, trunk, origin:trunk.matrixWorld.clone(), rest:new T.Box3().setFromObject(trunk)};
      }
      for (let i=0; i<count; ++i) {
        t = i * 31.83 / count;
        rig.update(t);
        rig.obj.updateMatrixWorld(true);
        if (tree) {
          if (!i) tree.origin.copy(tree.trunk.matrixWorld);
          if (!tree.origin.equals(tree.trunk.matrixWorld)) fail('sway moved the roots');
          const canopy=new T.Box3().setFromObject(tree.crown);
          if (!canopy.intersectsBox(tree.rest) || canopy.max.y<=tree.rest.max.y || canopy.min.y<=0)
            fail('crown bounds no longer meet the branches above ground');
        }
        if (split) {
          split.update(t);
          split.obj.updateMatrixWorld(true);
        }
        if (i === 0 || i === count - 1) for (const m of meshes) {
          const {normal,aSkin} = m.geometry.attributes;
          if (aSkin || normal?.usage !== T.DynamicDrawUsage) continue;
          const reference = m.geometry.clone();
          reference.computeVertexNormals();
          if (normal.array.some((x,j) => x !== reference.attributes.normal.array[j])) fail(m.name+' wrong normal');
          reference.dispose();
        }
        if (dais) for (const mesh of meshes) {
          const y = lowest(mesh);
          if (!(y >= .466)) fail((mesh.name || mesh.type)+' below the brass at y='+y);
          min = Math.min(min, y);
        }
        if (id === 1) for (const side of ['left','right']) {
          const prefix = 'Wyrm · '+side+' ';
          clear(prefix+'membrane', prefix+'foreleg');
          clear(prefix+'membrane', prefix+'haunch');
        }
        if (id === 3) {
          clear('Comet · halo','Comet · wing');
          clear('Comet · halo','Comet · veins');
        }
        if (id === 4) {
          // Leave the stitched edge on its mast.
          clear('Galleon · pennant','Galleon · spars and rigging', (a,j) => a.position.getZ(j)<.07);
        }
        if ([5,6,7,'ysolde'].includes(id)) {
          const wings = find('Bird · primaries');
          if (wings.length !== 2) fail('missing flight feathers');
          const body = rig.obj.children[0].matrixWorld.clone().invert();
          const [a,b] = wings.map(m => body.clone().multiply(m.matrixWorld));
          a.premultiply(new T.Matrix4().makeScale(-1,1,1));
          if (a.elements.some((x,j) => Math.abs(x-b.elements[j])>1e-6)) fail('asymmetric wingbeat');
        }
        if (id === 10) {
          drape('Archer · split cloak');
          joined('Archer · rear arm','Archer · bracer');
          joined('Archer · drawing fingers','Archer · bracer');
          joined('Archer · extended arm','Archer · horn bow');
          for (const half of ['upper','lower']) {
            const string = 'Archer · '+half+' string';
            joined(string,'Archer · horn bow');
            joined(string,'Archer · seeking arrow');
          }
          clear('Archer · split cloak','Archer · quiver');
          clear('Archer · seeking arrow','Archer · horn bow');
          clear('Archer · seeking arrow','Archer · drawing fingers');
        }
        if (id === 11) {
          // The roots join the mantle. Keep the free curls off the horns and
          // the exposed length of each arm clear of its two neighbours.
          const arm = j => 'Kraken · arm '+(1+j%8);
          checkArms(find('Kraken · arms')[0],Array.from({length:8},(_, j) => find(arm(j))[0]),i===0,fail);
          for (let j=0; j<8; ++j) {
            clear(arm(j), 'Kraken · mantle', (a,k) => a.aSkin.getX(k)>.42);
            clear(arm(j), arm(j+1), (a,k) => a.aSkin.getX(k)>.19);
          }
        }
        if (id === 13) {
          drape('Wight · shroud');
          clear('Wight · shroud','Wight · storm lantern');
          // Include the cage but allow the handle through the closed fist.
          clear('Wight · storm lantern','Wight · watch coat', (a,j) => a.position.getY(j)<-.125);
        }
        if (id===14) {
          const fixed=['Delver · mine','Delver · timber','Delver · fittings','Delver · ore'];
          avoid('Delver · treadwheel',...fixed);
          avoid('Delver · scoop',...fixed);
          avoid('Delver · line','Delver · mine','Delver · timber','Delver · ore');
          // Omit the splice where the line comes off the top pulley.
          clear('Delver · fittings','Delver · line',(attr,j)=>attr.position.getY(j)<3.38);
          clear('Delver · treadwheel','Delver · line');
          clear('Delver · treadwheel','Delver · scoop');
          joined('Delver · line','Delver · scoop');
          const [line]=find('Delver · line'), [wheel]=find('Delver · treadwheel');
          // Arc length paid out is drum radius times wheel angle.
          if (Math.abs(line.scale.y-1.031-.19*wheel.rotation.z)>1e-5) fail('cable slip');
        }
        if (id===15) {
          avoid('Cauldron · flames','Cauldron · kettle');
          joined('Cauldron · flames','Cauldron · embers');
        }
        if (id===16) {
          clear('Lantern · flame','Lantern · glass');
          clear('Lantern · flame','Lantern · housings');
        }
        if (id===17 || id===21) {
          if (!shells) {
            const names=id===17 ? ['Moon · globe','Moon · veil','Moon · crescent'] :
              ['Heart · crystal','Heart · ring 1','Heart · ring 2','Heart · ring 3','Heart · well'];
            const origin=find(names[1])[0].position;
            shells=names.map(name=>shell(find(name)[0],origin));
          }
          const travel=s=>s.mesh.position.distanceTo(s.start);
          for (let j=1; j<shells.length; ++j) {
            const a=shells[j-1], b=shells[j];
            const gap=b.inner-a.outer-travel(a)-travel(b);
            if (!(gap>.02)) fail(a.mesh.name+' too close to '+b.mesh.name);
            min = Math.min(min, gap);
          }
        }
        if (id===18) {
          avoid('Vault · wheel','Vault · masonry');
          // Only the axle enters the timber.
          clear('Vault · wheel','Vault · door',(attr,j)=>attr.position.getZ(j)>-.1);
        }
        if (id===19) avoid('Spire · quartz','Spire · cage');
        if (id===20 && !distant) avoid('Spring · spray','Spring · basin','Spring · lip');
      }
      if (dais) return 'Lowest y on dais '+min.toFixed(3);
      if (shells) return 'Minimum radial clearance '+min.toFixed(3);
      return '';
    } finally {
      Math.random = random;
      if (rig) releaseModel(rig.obj);
      if (split) releaseModel(split.obj);
      if ([...disposals.values()].some(n => n !== 1)) fail('arm buffers or materials released incorrectly');
    }
  };
  window.cleanup = () => circle.dispose();
}

const samples = Number(process.argv[2] ?? 64);
if (!Number.isSafeInteger(samples) || samples < 1) throw Error('Expected a positive sample count');
const app = await startApp();
let browser;
try {
  browser = await launchChrome({gpu:true});
  const page = await browser.newPage({width:640,height:640});
  await page.goto(app.url+'qa/blank.html');
  await page.eval('('+studio.toString()+')()');
  const check = (id,distant,pose='fly') =>
    page.eval('window.checkPose('+JSON.stringify(id)+','+distant+',"'+pose+'",'+samples+')');
  // The Worldroot's overlapping canopy is wind-driven in the shader.
  // Its render and bounds are covered by the assets suite.
  for (let id=1; id<=22; ++id) {
    const result = await check(id,false);
    if (![2,8,9,12,20].includes(id)) await check(id,true);
    if (id===1) for (const distant of [false,true]) await check(id,distant,'perch');
    console.log(('Rig '+id+' passed. '+result).trim());
  }
  await check('ysolde',false);
  await page.eval('window.cleanup()');
  const errors = page.errors([/vite/]);
  if (errors.length) throw Error(errors[0].text);
  console.log('All pose checks passed at',samples,'samples per rig.');
} finally {
  await browser?.close();
  await app.stop();
}
process.exit(0);
