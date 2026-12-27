/* node qa/render-profile.mjs [output directory]
 * A local art bench. One instance of each model, no accounts or data services.
 * Compare the same machine with other GPU work paused. The narrow viewport
 * exercises phone settings on the host GPU, not a physical phone.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { startApp } from './lib/app.mjs';
import { launchChrome } from './lib/cdp.mjs';

async function openStudio() {
  const K = (await import('/src/world/wyrmkit.js')).default;
  const viewport = document.createElement('meta');
  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);
  document.body.style.margin = '0';
  document.body.innerHTML = '<main id="app"><div class="stage" style="position:relative"><canvas style="width:100vw;height:100vh;display:block"></canvas></div></main>';
  await new Promise(requestAnimationFrame);
  const canvas = document.querySelector('canvas');
  const units = Array.from({length:22}, (_,i) => ({
    id:'model-'+(i+1), type:i+1, realm:K.REALM[i+1], slot:i, plot:i
  }));
  const start = performance.now();
  window.hold = K.hold(canvas, {units,seed:17});
  const stage = window.__wyrmStage, r = stage.renderer, gl = r.getContext();
  const hdr = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
  const report = window.profile = {
    buildMs:performance.now()-start, phoneTier:stage.light, viewport:[innerWidth,innerHeight,devicePixelRatio],
    samples:Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER,hdr?gl.RGBA16F:gl.RGBA8,gl.SAMPLES) || []),
    frames:[]
  };
  const link = gl.linkProgram, draw = r.render, compose = stage.composer.render;
  const pixel = new Uint8Array(4);
  window.syncGPU = () => gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
  let links=0, before=0, post=0, drawStart=0;
  gl.linkProgram = function(p) { links++; return link.call(this,p); };
  r.render = function(scene,camera) {
    if (scene !== stage.scene) return draw.call(this,scene,camera);
    window.sceneTarget = r.getRenderTarget();
    before = links;
    drawStart = performance.now();
    return draw.call(this,scene,camera);
  };
  stage.composer.render = function(...args) {
    post = links;
    compose.apply(this,args);
    const frame = report.frames.length, submitMs = performance.now() - drawStart;
    // Only stall for readback at the two endpoints. Warm-up and motion
    // proceed as usual between them.
    if (frame === 0 || frame === 40) window.syncGPU();
    report.frames.push({
      frame, startMs:drawStart-start, submitMs, linkedBefore:before,
      sceneLinks:post-before, postLinks:links-post,
      syncMs:frame===0 || frame===40 ? performance.now()-drawStart : undefined
    });
    if (frame === 40) {
      gl.linkProgram = link;
      r.render = draw;
      stage.composer.render = compose;
    }
  };
}

async function measure() {
  const stage = window.__wyrmStage, report = window.profile, r = stage.renderer, gl = r.getContext();
  const {canvas,composer,bloom,scene,camera} = stage;
  const rt = window.sceneTarget, sync = window.syncGPU;
  report.buffer = [canvas.width,canvas.height,rt.samples];
  report.bloom = bloom.enabled ? bloom.resolution.toArray() : null;
  const direct = r.renderBufferDirect;
  const groups = report.draws = {};
  r.renderBufferDirect = function(cam,world,geo,mat,obj,group) {
    let owner=obj;
    while (owner && !owner.userData.pick) owner=owner.parent;
    const key = owner?.userData.pick ?? 'environment';
    const part = groups[key] ||= { calls:0, shadows:0, triangles:0 };
    const before = r.info.render.triangles;
    direct.call(this,cam,world,geo,mat,obj,group);
    part.calls++;
    if (mat.isMeshDepthMaterial || mat.isMeshDistanceMaterial) part.shadows++;
    part.triangles += r.info.render.triangles-before;
  };
  stage.renderFrame();
  r.renderBufferDirect = direct;

  // Use the same still image for every trial. Submit several copies before
  // reading a pixel so the fixed readback penalty is shared across frames.
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), pending=[];
  const trials = report.trials = { frame:[], post:[], postWithoutBloom:[] };
  const enabled = bloom.enabled;
  for (let i=0; i<9; i++) {
    const order = Object.keys(trials);
    if (i%2) order.reverse();
    for (const name of order) {
      const render = name==='frame' ? stage.renderFrame : () => composer.render();
      bloom.enabled = enabled && name!=='postWithoutBloom';
      render(); sync();
      const query = ext && gl.createQuery();
      if (query) gl.beginQuery(ext.TIME_ELAPSED_EXT,query);
      const start=performance.now(), n=8;
      for (let j=0; j<n; j++) render();
      if (query) gl.endQuery(ext.TIME_ELAPSED_EXT);
      sync();
      const sample = {wallMs:(performance.now()-start)/n};
      if (query) pending.push({query,sample,n});
      trials[name].push(sample);
    }
  }
  bloom.enabled = enabled;
  for (let i=0; pending.length && i<40; i++) {
    if (gl.getQueryParameter(pending.at(-1).query,gl.QUERY_RESULT_AVAILABLE)) break;
    await new Promise(requestAnimationFrame);
  }
  const disjoint = ext && gl.getParameter(ext.GPU_DISJOINT_EXT);
  for (const {query,sample,n} of pending) {
    if (!disjoint && gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE))
      sample.gpuMs = gl.getQueryParameter(query,gl.QUERY_RESULT)/n/1e6;
    gl.deleteQuery(query);
  }

  window.showSamples = n => {
    const target = rt.clone();
    target.samples=n;
    r.setRenderTarget(target);
    r.render(scene,camera);
    r.setRenderTarget(null);
    const source = composer.passes[0].uniforms.tDiffuse;
    source.value=target.texture;
    composer.render();
    source.value=rt.texture;
    sync();
    target.dispose();
  };
  return report;
}

const dir = process.argv[2] || 'qa/reports/render-profile';
mkdirSync(dir,{recursive:true});
const app = await startApp();
let browser;
try {
  browser = await launchChrome({gpu:true,extraArgs:['--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  const page = await browser.newPage();
  for (const [name,width,height,scale] of [['phone',390,844,3],['laptop',1440,900,1]]) {
    await page.setViewport(width,height,{mobile:name==='phone',scale});
    await page.emulateMedia({'prefers-reduced-motion':'no-preference'});
    await page.goto(app.url+'qa/blank.html');
    await page.eval('('+openStudio+')()');
    await page.waitFor('window.profile.frames.length===41');
    await page.emulateMedia({'prefers-reduced-motion':'reduce'});
    await page.eval('for(let i=0;i<8;i++) await new Promise(requestAnimationFrame)');
    const report = await page.eval('('+measure+')()');
    writeFileSync(dir+'/'+name+'.json',JSON.stringify(report,null,2));
    for (const n of [0,...report.samples.filter(x=>x<=4)]) {
      await page.eval('window.showSamples('+n+')');
      await page.screenshot(dir+'/'+name+'-'+n+'x.png');
    }
    console.log(name, 'first and later frame',report.frames[0],report.frames[40]);
    for (const [label,samples] of Object.entries(report.trials)) {
      const median = k => {
        const values = samples.map(s=>s[k]).filter(Number.isFinite).sort((a,b)=>a-b);
        return values[Math.floor(values.length/2)]?.toFixed(2);
      };
      console.log(label,median('wallMs'),'ms wall,',median('gpuMs') ?? 'unavailable','ms GPU');
    }
    await page.eval('window.hold.dispose()');
    const errors = page.errors([/vite/]);
    if (errors.length) throw Error(errors[0].text);
  }
} finally {
  await browser?.close();
  await app.stop();
}
process.exit(0);
