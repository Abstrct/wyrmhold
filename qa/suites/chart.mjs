/* Put all 400 islands in view at once. No remote data needed. The ordinary
 * atlas suite covers data loading, this suite checks what the renderer does
 * with the resulting inventories and with later updates. */
import { expect } from '../lib/report.mjs';
import { awake, stage, frameTimes, sleep, ALLOW } from '../lib/game.mjs';
import { fullHold } from '../lib/garrison.mjs';
import { standardSky } from '../lib/world.mjs';
import { outlines } from '../lib/outline.mjs';

export default async function chart(t,ctx) {
  const page=await ctx.newPage({width:1280,height:800});
  try {
    await page.goto(ctx.app.url+'qa/blank.html');
    await page.eval(`
      const K=(await import('/src/world/wyrmkit.js')).default;
      document.body.style.margin='0';
      document.body.innerHTML='<main id="app"><div class="stage" style="position:relative"><canvas style="width:100vw;height:100vh;display:block"></canvas></div></main>';
      const canvas=document.querySelector('canvas');
      window.units=(n,count)=>Array.from({length:count},(_,i)=>{
        const type=1+(i+n)%22;
        return {type, id:'figure-'+n+'-'+i, realm:K.REALM[type], slot:i, plot:i, building:i===4, offline:i===6};
      });
      const isles=Array.from({length:400},(_,n)=>({
        id:'warden-'+n,planetId:'island-'+n,coven:'c',name:'Hold '+n,you:n===0,
        units:n===1 ? null : n===2 ? [] : units(n,n===0 ? 22 : 10)
      }));
      window.chart=canvas.__wyrmCtl=K.atlas(canvas,{isles,covens:['c'],colors:{c:0x78ffcf},
        onPick:i=>window.chart.select(i),onFigure:id=>window.chart.inspectUnit(id)});
      window.snap=()=>chart.census();
    `);
    await awake(page);
    await t.test('400 islands share their meshes and 3,992 distant markers', 'S1',async c=>{
      await page.eval('chart.frame(0,0,1,innerWidth,innerHeight)');
      await sleep(1300);
      const a=await page.eval(`({empty:snap().isles[2].units,unknown:snap().isles[1].units,markers:snap().markers,
        active:window.__wyrmStage.scene.children.filter(m=>m.isInstancedMesh && m.userData.type).reduce((a,m)=>a+m.count,0)})`);
      expect.same(a.empty,[],'confirmed empty');
      expect.eq(a.unknown,null,'uncharted');
      expect.eq(a.markers,3992,'all known units on the chart');
      expect.eq(a.active,3992,'actual count from instance buffers');
      const full=await stage(page);
      expect.lte(full.calls,100,'one batch per kind',full);
      expect.lte(full.triangles,1_600_000,'chart triangle ceiling',full);
      const times=await frameTimes(page,40);
      ctx.report.note(`400 isles and 3992 figures · ${full.calls} calls · ${full.triangles} triangles · ${times.mean.toFixed(1)} ms mean · ${times.p95.toFixed(1)} ms p95`);
      await page.screenshot(c.evidencePath('full-chart.png'));
      expect.noErrors(page.errors(ALLOW));
    });
    await t.test('an island retired before its first draw releases its last material only after linking', 'S1',async ()=>{
      // Reproduce the driver's busy interval even on fast GPUs. Keep
      // real creation, linking, material disposal and cleanup underneath.
      const observed=await page.eval(`
        const st=window.__wyrmStage;
        const T=await import('/qa/three.mjs');
        const probe=new T.Mesh(new T.PlaneGeometry(),new T.ShaderMaterial());
        probe.material.customProgramCacheKey=()=>'survey-link';
        st.prepare(probe);
        const link=st.renderer.properties.get(probe.material).currentProgram;
        const ready=link.isReady;
        const state=window.linkProbe={freed:0,held:0,geometry:0};
        probe.material.addEventListener('dispose',()=>state.freed++);
        probe.geometry.addEventListener('dispose',()=>state.geometry++);
        link.isReady=()=>{ state.held++; return false };
        try { st.retire(probe); } finally { link.isReady=ready; }
        return [state.freed, state.geometry, state.held>0];
      `);
      expect.same(observed,[0,1,true],'only the pending material waits');
      await page.waitFor("window.linkProbe.freed===1",{what:'release of the completed program'});
      expect.noErrors(page.errors(ALLOW));
    });
    await t.test('a held name cannot select the next island to use that label', 'S1',async ()=>{
      const result=await page.eval(`
        const {landmarks}=await import('/src/world/landmarks.js');
        const st=window.__wyrmStage, picked=[];
        const pins=landmarks(st,1,i=>picked.push(i));
        const centre=st.camera.position.clone().set(0,0,.5).unproject(st.camera);
        const show=i=>{pins.begin();pins.put(centre,'Isle '+i,'#fff',i);pins.end();};
        show(1);
        const name=[...document.querySelectorAll('.map-name')].at(-1);
        name.dispatchEvent(new PointerEvent('pointerdown'));
        show(2);
        name.dispatchEvent(new MouseEvent('click',{detail:1}));
        name.dispatchEvent(new PointerEvent('pointerdown'));
        name.dispatchEvent(new MouseEvent('click',{detail:1}));
        pins.dispose();
        return picked;
      `);
      expect.same(result,[2],'only the fresh press counts');
    });
    await t.test('selection trades the right tokens for real figures, handles destruction and changes of island', 'S1',async c=>{
      await page.eval('chart.select(0)');
      await page.waitFor('snap().markers===3970');
      const shown=await page.eval('snap().visible.sort()');
      expect.same(shown,await page.eval('units(0,22).map(u=>u.id).sort()'),'exact figure ids');
      await sleep(1700);
      await page.screenshot(c.evidencePath('all-figures.png'));
      await page.eval("chart.inspectUnit('figure-0-13')");
      await page.waitFor("snap().focus==='figure-0-13'");
      await page.eval('chart.setUnits(0,units(0,22).filter(u=>u.type!==14))');
      await page.waitFor('snap().focus===null && snap().visible.length===21');
      expect.ok(!await page.eval("snap().visible.includes('figure-0-13')"),'the missing mine retired');
      await page.eval("chart.setUnits(0,null,'another-island')");
      expect.eq(await page.eval('snap().visible.length'),0,'no old island figures');
      await page.eval("chart.setUnits(0,units(0,22),'island-0'); chart.select(1); chart.setUnits(1,units(1,6))");
      expect.same(await page.eval('snap().visible.sort()'), await page.eval('units(1,6).map(u=>u.id).sort()'),'late-arriving reading');
      await page.eval('chart.select(2)');
      expect.same(await page.eval('snap().visible'),[],'empty land is empty');
      await page.eval('chart.select(null);chart.setUnits(1,null)');
      await page.waitFor('snap().markers===3992');
      expect.noErrors(page.errors(ALLOW));
    });
    await t.test('a replacement island changes meadow on the map while its neighbours stay put', 'S1', async () => {
      const checks = await page.eval(`
        const ground = () => {
          const rows = [];
          for (const m of window.__wyrmStage.scene.children) {
            if (!m.isInstancedMesh || m.userData.type || !m.userData.picks) continue;
            if (m.userData.picks.length !== m.count || m.count > m.instanceMatrix.count) throw Error('stale terrain slots');
            m.userData.picks.forEach((id,i) => {
              if (rows[id]) throw Error('duplicate island');
              const p = m.instanceMatrix.array;
              rows[id] = [m.geometry.uuid, p[16*i+12], p[16*i+14]];
            });
          }
          return rows;
        };
        chart.select(null);
        const initial = ground(), same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
        const other = initial.findIndex(row=>row[0]!==initial[0][0]);
        chart.setUnits(0, units(0,22), 'island-'+other);
        const late = ground();
        chart.setUnits(0, units(0,22), 'island-0');
        return [late.filter(Boolean).length, late[0][0]===initial[other][0], same(late.slice(1),initial.slice(1)), same(initial,ground())];
      `);
      expect.same(checks, [400,true,true,true], 'only the new land changes');
      await page.waitFor('snap().markers===3992');
    });
    await t.test('clearing a filtered chart restores the original places without leaving ghost targets', 'S1',async c=>{
      await page.eval(`
        window.place=()=>{
          const st=window.__wyrmStage;
          const m=st.scene.children.find(m=>m.isInstancedMesh && !m.userData.type && m.userData.picks?.includes(0));
          const offset=m.userData.picks.indexOf(0)*16;
          return [12,14].map(delta=>m.instanceMatrix.array[offset+delta]);
        };
        chart.select(null);
      `);
      const original=await page.eval('place()');
      await page.eval('chart.filter([7])');
      await page.waitFor('snap().preview===7 && snap().markers===0');
      expect.eq(await page.eval('snap().visible.length'),10,'a lone hit gets detailed figures');
      expect.eq(await page.eval('snap().selected'),-1,'no automatic scouting');
      await page.eval('chart.filter([])');
      await page.waitFor('snap().preview===-1 && snap().markers===0');
      await sleep(950);
      await page.click(640,400);
      expect.eq(await page.eval('snap().selected'),-1,'nothing left under the pointer');
      expect.eq(await page.eval('snap().visible.length'),0,'no hidden hold');
      await page.eval('chart.filter([4,10,22]); chart.indicate(22)');
      await page.waitFor('snap().markers===30 && snap().indicated===22');
      await page.eval('chart.indicate(null); chart.filter(null)');
      await page.waitFor('snap().markers===3992');
      expect.same(await page.eval('place()'),original,'return to the original map positions');
      expect.noErrors(page.errors(ALLOW));
    });
    await t.test('a tap on a real figure focuses it and a second tap restores the island', 'S1',async c=>{
      await page.eval("chart.setUnits(2,[{id:'tapped',type:15,plot:0}]);chart.select(2)");
      await page.waitFor("!!window.__wyrmStage.scene.getObjectByName('figure tapped')");
      await sleep(1600);
      const touch=async()=>{
        const xy=await page.eval(`
          const st=window.__wyrmStage;
          const m=st.scene.getObjectByName('figure tapped');
          const projected=m.localToWorld(m.position.clone().set(0,1.32,0)).project(st.camera);
          return [(projected.x+1)*innerWidth*.5,(1-projected.y)*innerHeight*.5];
        `);
        await page.click(...xy);
      };
      await touch();
      await page.waitFor("snap().focus==='tapped'",{what:'tap on cauldron'});
      await sleep(1200);
      await page.screenshot(c.evidencePath('focus.png'));
      await touch();
      await page.waitFor("snap().focus===null && snap().selected===2",{what:'second tap steps back'});
      expect.noErrors(page.errors(ALLOW));
    });
    await t.test('a finger stays with its first figure even if the island moves or the slot changes', 'S1',async()=>{
      const press=async()=>{
        const [x,y]=await page.eval(`
          const st=window.__wyrmStage, m=st.scene.getObjectByName('figure tapped');
          const p=m.localToWorld(m.position.clone().set(0,1.32,0)).project(st.camera);
          return [(p.x+1)*innerWidth*.5,(1-p.y)*innerHeight*.5];
        `);
        await page.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        return ()=>page.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      };
      await page.eval("chart.setUnits(2,[{id:'tapped',type:15,plot:0}]);chart.select(2);chart.frame(0,0,1,innerWidth,innerHeight)");
      await sleep(1050);
      const first=await press();
      await page.eval("chart.frame(235,0,1,innerWidth,innerHeight)");
      await sleep(500);
      await first();
      expect.eq(await page.eval('snap().focus'),'tapped','the original island moved under the pointer');
      await page.eval('chart.inspectUnit(null);chart.frame(0,0,1,innerWidth,innerHeight)');
      await sleep(1050);
      const second=await press();
      await page.eval("chart.setUnits(2,[{id:'replaced',type:15,plot:0}])");
      await sleep(240);
      await second();
      expect.same(await page.eval('[snap().focus,snap().visible]'),[null,['replaced']],'a replacement cannot take the previous tap');
      expect.noErrors(page.errors(ALLOW));
    });
    await t.test('twelve terraces and a full warband stay distinct with a Wyrm in each realm', 'S1',async c=>{
      const {w}=standardSky();
      const realms={water:'deeps',land:'wilds',air:'skies',space:'starfall'};
      for (const name of Object.keys(realms)) {
        const island=fullHold(w,{name:'High'+name,wyrmRealm:name});
        const units=[...island.beasts,...island.hallows].map(({Struct:u})=>{
          const ambit=u.operatingAmbit;
          return {id:u.id,type:Number(u.type),slot:Number(u.slot),ambit,
            ...u.locationType==='fleet' ? { realm:realms[ambit] } : { plot:Number(u.slot)+(ambit==='water'?4:0) }};
        });
        await page.eval(`chart.setUnits(2,${JSON.stringify(units)},'${island.planetId}'); chart.select(2)`);
        await page.waitFor('snap().visible.length===33');
        await sleep(1600);
        await page.screenshot(c.evidencePath('full-'+name+'.png'));
        for (let pose=0;pose<3;pose++) {
          const a=await page.eval(`
            const st=window.__wyrmStage, group=st.scene.getObjectByName('charted island');
            const pairs=snap().visible.map(id=>[id,group.getObjectByName('figure '+id)]);
            return (${outlines.toString()})(st.camera,pairs,1440,900);
          `);
          expect.eq(a.figures.filter(f=>f.count>3).length,33,'figures in view for '+name);
          expect.same(a.overlaps,[],'shared silhouette pixels for '+name+' at pose '+pose);
          if(pose<2) await sleep(360);
        }
      }
      expect.noErrors(page.errors(ALLOW));
    });
    await t.test('repeated crossings release old islands and keep a single camera', 'S1',async ()=>{
      await page.eval('chart.select(null);chart.setUnits(2,[])');
      const samples=[];
      for(let loop=0;loop<4;loop++) {
        for (const id of [9,34,111,0]) {
          await page.eval('chart.select('+id+')');
          await page.waitFor('snap().selected==='+id+' && snap().markers==='+(id===0?3970:3982));
          await page.eval('window.__wyrmStage.renderFrame()');
        }
        const sample=await stage(page);
        sample.programs=await page.eval('window.__wyrmStage.renderer.info.programs.length');
        samples.push(sample);
        expect.ok(sample.finite,'finite camera');
      }
      const base=samples[0], last=samples.at(-1);
      expect.lte(last.geometries,base.geometries+5,'geometries retained',samples);
      expect.lte(last.textures,base.textures+2,'textures retained',samples);
      expect.lte(last.programs,base.programs+2,'linked styles retained',samples);
      expect.eq(await page.eval("document.querySelectorAll('canvas').length"),1,'one canvas');
      ctx.report.note('4, 8, 12 and 16 crossings · '+samples.map(s=>s.geometries+' geometries, '+s.textures+' textures').join(' → '));
      expect.noErrors(page.errors(ALLOW));
    });
    await t.test('lingering on a warden never uploads a second island or selects a stale occupant', 'S1',async()=>{
      await page.eval("chart.select(0);chart.setUnits(43,[{id:'first',type:15,plot:0}])");
      await sleep(800);
      // The renderer can upload an existing offscreen mesh as the scene
      // drifts. Check the scene and the upload path independently of culling.
      const observed=await page.eval(`
        const st=window.__wyrmStage, prepare=st.prepare;
        const meshes=()=>{
          const ids=[];
          st.scene.traverse(o=>{ if (o.geometry) ids.push(o.uuid) });
          return ids.join(',');
        };
        const before=meshes();
        let uploads=0;
        st.prepare=(...args)=>{ uploads++; return prepare.apply(st,args) };
        try {
          chart.indicate(43);
          await new Promise(resolve=>setTimeout(resolve,520));
          return [before===meshes(), uploads];
        } finally { st.prepare=prepare }
      `);
      expect.same(observed,[true,0],'no meshes added or prepared for rendering on hover');
      expect.eq(await page.eval('snap().selected'),0,'no change of island');
      await page.eval("chart.setUnits(43,[{id:'second',type:18,plot:0}]);chart.select(43)");
      expect.same(await page.eval("snap().visible"),['second'],'the new reading took precedence');
      await page.eval("chart.indicate(44);chart.indicate(null);chart.select(null)");
      await sleep(480);
      expect.eq(await page.eval('snap().visible.length'),0,'leaving the list cancels preparation');
      expect.noErrors(page.errors(ALLOW));
    });
    await t.test('identical artwork on a second isle gets the new owners, poses and picking ids', 'S1',async c=>{
      const result=await page.eval(`
        const crew=prefix=>[
          {type:1,realm:'skies',slot:0,id:prefix+'-wing'},
          {type:9,realm:'wilds',slot:1,id:prefix+'-first'},
          {type:9,realm:'wilds',slot:2,id:prefix+'-second'},
          {type:15,plot:1,id:prefix+'-brew'},
        ];
        const st=window.__wyrmStage;
        const inspect=id=>st.scene.getObjectByName('figure '+id);
        chart.setUnits(41,crew('east'));chart.select(41);chart.inspectUnit('east-first');
        const original=crew('east').map(u=>inspect(u.id).uuid);
        const west=crew('west');west[2].offline=true;west[3].building=true;
        chart.setUnits(42,west);chart.select(42);
        const moved=west.map(u=>original.includes(inspect(u.id).uuid));
        const old=crew('east').some(u=>!!inspect(u.id));
        const count=new Set(west.map(u=>inspect(u.id).uuid)).size;
        const focused=snap().focus;
        const tags=west.map(u=>inspect(u.id).userData.unit);
        chart.inspectUnit('west-first');
        chart.setUnits(42,west.slice(1),'changed-planet');
        return {moved,old,count,tags,focused,after:snap().focus,visible:snap().visible.sort()};
      `);
      expect.same(result.moved,[true,true,false,false],'a new state rebuilds the affected model');
      expect.eq(result.old,false,'no orphan from the first island');
      expect.eq(result.count,4,'two trolls have separate bodies');
      expect.same(result.tags,['west-wing','west-first','west-second','west-brew'],'new picking keys');
      expect.eq(result.focused,null,'a close-up does not follow a transferred model');
      expect.eq(result.after,null,'a new claim ends the prior inspection');
      expect.same(result.visible,['west-brew','west-first','west-second'],'a changed roster on the new planet');
      await sleep(850);
      await page.screenshot(c.evidencePath('owners.png'));
      expect.noErrors(page.errors(ALLOW));
    });
    await t.test('the Atlas resumes the selected island after losing the graphics context', 'S1',async c=>{
      await page.eval('chart.select(0)');
      await sleep(1100);
      const ok=await page.eval(`
        const st=window.__wyrmStage;
        window.restoreTest=st.renderer.getContext().getExtension('WEBGL_lose_context');
        if (!restoreTest) return false;
        restoreTest.loseContext();
        return true;
      `);
      if(!ok) { ctx.report.note('Context cycle unavailable on this driver.'); return; }
      await page.waitFor("!__wyrmStage.canvas.classList.contains('awake') && !!document.querySelector('.stage.no-world')");
      await sleep(260);
      await page.eval('restoreTest.restoreContext()');
      await page.waitFor("__wyrmStage.canvas.classList.contains('awake') && !document.querySelector('.stage.no-world')",{timeout:20000});
      expect.eq(await page.eval('snap().selected'),0,'restored the inspected island');
      await page.eval('chart.select(6)');
      await sleep(1250);
      expect.same(await page.eval('snap().visible.sort()'),await page.eval('units(6,10).map(u=>u.id).sort()'),'fresh inventory on the next visit');
      expect.ok((await stage(page)).finite,'a finite camera after restoration');
      await page.screenshot(c.evidencePath('restored-graphics.png'));
      expect.noErrors(page.errors(ALLOW));
    });
  } finally {
    await page.eval('window.chart?.dispose()').catch(()=>{});
    await page.close();
  }
}
