/* Optional WebKit harness for journey suites. Requires a local Playwright
 * installation with WebKit. No app dependency and no browser download. */
import { setTimeout as sleep } from 'node:timers/promises';
import { Script } from 'node:vm';

export async function launchWebKit({ headed = false, mobile = false } = {}) {
  const { webkit } = await import(process.env.QA_PLAYWRIGHT_PATH || 'playwright');
  const geometryOnly = process.env.QA_GEOMETRY_ONLY === '1';
  const timed = process.env.QA_TIMER_FRAMES === '1', still = process.env.QA_STILL_SKY === '1';
  const trace = process.env.QA_WEBKIT_TRACE ? (msg)=>console.log('[WebKit]',msg) : ()=>{};
  async function bounded(action,label) {
    let timer;
    try{
      const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('WebKit timed out on '+label)),12000);});
      return await Promise.race([action,timeout]);
    }finally{ clearTimeout(timer); }
  }
  const browser = await webkit.launch({ headless: !headed });
  return {
    kind: 'webkit', version: 'WebKit/' + browser.version() + (mobile ? ' touch' : '') + (timed ? ' timer frames' : '') + (still ? ' still sky' : '') + (geometryOnly ? ' geometry only' : ''),
    close: () => browser.close(),
    async newPage(){
      let ctx, page, failures, size = { width: 1280, height: 800 };
      const view = {
        kind: 'webkit', geometryOnly,
        async recycle() {
          if (ctx) await bounded(ctx.close(),'context close');
          ctx = await browser.newContext({isMobile: mobile,hasTouch:mobile,viewport:size});
          if (process.env.QA_NO_AUDIO === '1') await ctx.addInitScript(() => {
            window.AudioContext = window.webkitAudioContext = undefined;
          });
          // A sleeping host can leave WebKit's display link entirely idle
          // (including on about:blank). These explicit, reported fallbacks
          // exercise WebKit layout/input only, never timing or frame rate.
          if (timed) await ctx.addInitScript(() => {
            window.requestAnimationFrame = fn => window.setTimeout(()=>fn(performance.now()),16);
            window.cancelAnimationFrame = id => clearTimeout(id);
          });
          if (still) await ctx.addInitScript(() => {
            const get = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function(type,...args) {
              return type.includes('webgl') ? null : get.call(this,type,...args);
            };
          });
          page = await ctx.newPage();
          failures = [];
          page.on('crash',()=>{failures.push({kind:'crash',text:'WebKit content process exited'});trace('content process exited');});
          page.on('pageerror', e => failures.push({kind:'exception',text:e.message}));
          page.on('console', m => {
            if (['error','assert'].includes(m.type())) {
              const where=m.location().url;
              failures.push({kind:'console',text:m.text()+(where?' @ '+where.split('?')[0]:'')});
            }
          });
        },
        async setViewport(width,height){ size={width,height}; await bounded(page.setViewportSize(size),'viewport'); },
        async goto(url){ failures=[]; await page.goto(url,{waitUntil:'load',timeout:60000}); },
        async eval(source){
          let body='(async()=>('+source+'\n))()';
          try { new Script(body); } catch { body='(async()=>{'+source+'\n})()'; }
          trace(source.slice(0,65));
          return bounded(page.evaluate(body),source.slice(0,100));
        },
        async waitFor(source,{timeout=30000,what=source,every=120}={}){
          const end=Date.now()+timeout;
          let value;
          while(Date.now()<end){
            try { value=await view.eval(source); if(value)return value; } catch(e){value=e.message;}
            await sleep(every);
          }
          throw new Error('Waiting for '+what+' · '+JSON.stringify(value)?.slice(0,160)+' · '+JSON.stringify(failures.slice(-2)));
        },
        async clickSel(selector,{text,index=0}={}){
          trace('press '+selector+' #'+index);
          const hit = page.locator(selector, text ? {hasText:text} : {}).nth(index);
          if (!timed) return hit[mobile?'tap':'click']({timeout:6500});
          await hit.waitFor({state:'visible',timeout:7000});
          const {x,y} = await bounded(hit.evaluate(el=>{
            el.scrollIntoView({block:'center',behavior:'instant'});
            const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
            if (!el.contains(document.elementFromPoint(x,y))) throw Error('Obstructed: '+el.outerHTML.slice(0,130));
            return {x,y};
          }),'tap position');
          trace('hit '+x+' '+y);
          await bounded(mobile?page.touchscreen.tap(x,y):page.mouse.click(x,y),selector);
        },
        async type(s){ await bounded(page.keyboard.insertText(s),'insert text'); },
        async screenshot(path){
          if(!geometryOnly) return page.screenshot({path,timeout:15000});
          trace('geometry '+path);
          const overflow=await bounded(page.evaluate(()=>{
            const s=document.querySelector('#app .screen');
            return s ? s.scrollWidth-s.clientWidth : Infinity;
          }),'viewport geometry');
          if(overflow>1)throw Error('Viewport overflow '+overflow+' px');
        },
        errors(allow=[]){
          const expected=still ? [...allow,/^(?:THREE.WebGLRenderer: |\[wyrmhold\] the world would not wake Error: )THREE.WebGLRenderer: Error creating WebGL context\.(?: @ |$)/] : allow;
          return failures.filter(e=>!expected.some(re=>re.test(e.text)));
        },
        close:()=>bounded(ctx.close(),'context close'),
      };
      await view.recycle();
      return view;
    }
  };
}
