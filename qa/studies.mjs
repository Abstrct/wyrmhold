/* Art review. Render the real rig in isolation with neutral studio lights.
 * node qa/studies.mjs                         # every model at two angles
 * node qa/studies.mjs 1,3,8 35,120 0.5 1.6    # IDs, angles, pose time, zoom
 * node qa/studies.mjs --pairs                 # close and distant in two lights
 * Always uses a blank local page, no account or live game connection.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startApp } from './lib/app.mjs';
import { launchChrome } from './lib/cdp.mjs';
import { TYPES } from './lib/world.mjs';

const catalogue = [...TYPES.map(type => String(type.id)), 'ysolde'];
const pairs=process.argv.includes('--pairs');
const [models, turns='34,123', time='.75', scale='1'] = process.argv.slice(2).filter(x=>x!=='--pairs');
const ids = models ? models.split(',') : catalogue;
const angles = turns.split(',').map(Number);
const seconds = Number(time), zoom = Number(scale);
if (!ids.every(i => catalogue.includes(i)) || !angles.every(Number.isFinite) ||
    !Number.isFinite(seconds) || !Number.isFinite(zoom) || zoom <= 0) {
  throw new Error('Expected comma-separated rune IDs or ysolde, degrees, pose time and positive zoom.');
}
const folder = resolve('qa/reports/studies');
mkdirSync(folder, {recursive:true});

// Runs inside the blank page. Lights stay relative to the eye at every angle.
async function studio() {
  const T = await import('/qa/three.mjs');
  const K = (await import('/src/world/wyrmkit.js')).default;
  const L = await import('/src/world/look.js');
  const { BESTIARY } = await import('/src/world/beasts.js');
  const renderer = new T.WebGLRenderer({antialias:true, preserveDrawingBuffer:true});
  renderer.setSize(720,720);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(23,1,.01,300);
  scene.background = new T.Color(0x1d243e);
  const ambient = new T.HemisphereLight(0xfff1ed,0xa192b9,1.3);
  scene.add(ambient);
  const lights = [[-5,6,5,0xffe6c0,3.1], [3,3,-4,0x99cdff,4], [2,1,2,0xb8caff,.65]]
    .map(([x,y,z,color,power]) => {
      const light = new T.DirectionalLight(color,power);
      scene.add(light);
      return { light, offset:new T.Vector3(x,y,z) };
    });
  let model;
  window.pose = (id,t,distant=false) => {
    if (model) { scene.remove(model.obj); L.releaseModel(model.obj); }
    const random = Math.random;
    let seed = 10;
    try {
      Math.random = () => (seed = (Math.imul(seed,1664525)+1013904223)>>>0) / 4294967296;
      const options = { distant, phase: 0 };
      model = id === 'ysolde' ? BESTIARY.ysolde(options) : K.beast(id,options);
      model.update(t);
      scene.add(model.obj);
      model.obj.updateMatrixWorld(true);
    } finally { Math.random = random; }
  };
  window.capture = (angle,zoom,target,left,top) => {
    const a = T.MathUtils.degToRad(angle), e = T.MathUtils.degToRad(13);
    const dir = new T.Vector3(Math.sin(a)*Math.cos(e), Math.sin(e), Math.cos(a)*Math.cos(e));
    camera.position.copy(dir);
    camera.lookAt(0,0,0);
    // Measure the posed surface in view space. Sprites and lighting should
    // never shrink the subject. Include every instance of repeated details.
    const view = new T.Matrix4().makeRotationFromQuaternion(camera.quaternion.clone().invert());
    const transform = new T.Matrix4(), instance = new T.Matrix4();
    const box = new T.Box3(), v = new T.Vector3();
    function visit(sample) {
      model.obj.traverseVisible(m => {
        if (!m.isMesh || m.isSprite) return;
        const pos = m.geometry.attributes.position;
        for (let n=0; n<(m.isInstancedMesh ? m.count : 1); n++) {
          transform.multiplyMatrices(view,m.matrixWorld);
          if (m.isInstancedMesh) { m.getMatrixAt(n,instance); transform.multiply(instance); }
          for (let i=0; i<pos.count; i++) sample(v.fromBufferAttribute(pos,i).applyMatrix4(transform));
        }
      });
    }
    visit(p => box.expandByPoint(p));
    const center = box.getCenter(new T.Vector3());
    const pad = 1.12/Math.tan(T.MathUtils.degToRad(camera.fov/2));
    let distance = 0;
    visit(p => {
      const extent = Math.max(Math.abs(p.x-center.x), Math.abs(p.y-center.y));
      distance = Math.max(distance,p.z-center.z+pad*extent);
    });
    if (!Number.isFinite(distance) || !distance) throw new Error('Cannot frame the model');
    center.applyQuaternion(camera.quaternion);
    camera.position.copy(center).addScaledVector(dir,distance/zoom);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    for (const {light,offset} of lights) light.position.copy(offset).applyQuaternion(camera.quaternion);
    L.U.uKeyView.value.copy(lights[0].light.position).normalize().transformDirection(camera.matrixWorldInverse);
    renderer.render(scene,camera);
    if (target) { target.drawImage(renderer.domElement,left,top,360,360); return; }
    return renderer.domElement.toDataURL();
  };
  // Render the exact same pose in both meshes. Compare a harsh, warm
  // sidelight with a softer cool key. No live scene or print compositing.
  window.compare=(id,angle,t,zoom)=>{
    const plate=document.createElement('canvas');
    plate.width=plate.height=720;
    const ctx=plate.getContext('2d');
    ctx.imageSmoothingQuality='high';
    for (const distant of [false,true]) {
      window.pose(id,t,distant);
      for (const soft of [false,true]) {
        ambient.intensity=soft?1.68:.72;
        lights[0].light.intensity=soft?1.75:5.6;
        lights[0].light.color.setHex(soft?0xadd5ff:0xffc591);
        lights[1].light.intensity=soft?2.1:3.8;
        lights[2].light.intensity=soft ? .93 : .28;
        window.capture(angle,zoom,ctx,distant?360:0,soft?360:0);
      }
    }
    return plate.toDataURL();
  };
}

const app = await startApp();
let browser;
try {
  browser = await launchChrome({gpu:true});
  const page = await browser.newPage({width:920,height:780});
  await page.goto(app.url+'qa/blank.html');
  await page.eval('('+studio.toString()+')()');
  for (const id of ids) {
    if (!pairs) await page.eval('window.pose('+JSON.stringify(id)+','+seconds+')');
    for (const a of angles) {
      const data = await page.eval(pairs ? `window.compare(${JSON.stringify(id)},${a},${seconds},${zoom})` : 'window.capture('+a+','+zoom+')');
      const file = resolve(folder,(pairs?'pairs-':'')+id+'-'+a+'.png');
      writeFileSync(file,Buffer.from(data.split(',')[1],'base64'));
      console.log(file);
    }
  }
  const errors = page.errors([/vite/]);
  if (errors.length) throw new Error(errors[0].text);
} finally {
  await browser?.close();
  await app.stop();
}
process.exit(0);
