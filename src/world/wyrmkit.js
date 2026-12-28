// @ts-nocheck
/* WyrmKit — the living world of Wyrmhodl.
 * Procedural sky-isles, beasts and rites, drawn with three.js. The look (light, sky, cloud,
 * post) lives in look.js, the land in land.js, the great beasts in beasts.js; this file holds
 * the bestiary index and the scenes. Every scene returns a small controller the page drives. */
import * as T from 'three';
import { holdWeather } from './weather.js';
import { dawnRite } from './dawn.js';
import { TAU, rng, hashStr, makeNoise, clamp, lerp, smooth, M, G, mesh, glowSprite, softDot, runeDisc, runeTexture, Stage, mood, sky, cloudSea, cloudscape, cloudBank, lights, motes, U, MOODS, seaShadow, shootingStars, nameplate, holdTextureHooks, lightTier, releaseModel } from './look.js';
import { isle, dressIsle, crystal, keep, waterfall, prep, rgb, mixc, at, taperTube, hamlet, lanterns, footprint, flock as birdFlock } from './land.js';
import { wyrm, SpineBody, onFrame, keys, BESTIARY } from './beasts.js';
import { canopySight } from './sight.js';
import { lightLake } from './water.js';
import { clearings, spaceOrbits, laneAngle, flightClearance, inRealm } from './flight.js';
import { unitTags } from './unit-labels.js';
import { battlefield, muster, span, march, sealOffsets } from './formation.js';
import { landmarks } from './landmarks.js';
import { chartPosition, chartFigures, chartMaterial, detailedIsland, chartAzimuth, meadows, miniature, frameIslands, compareIslands, crossing, scoutModels } from './atlas-models.js';
import { summoningCircle } from './circle.js';
import { hallow } from './hallows.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';

  var K = {};
  K.rng = rng; K.hashStr = hashStr; K.makeNoise = makeNoise;
  K.C = {
    night: 0x0b0e1a, gold: 0xe8c872, verdigris: 0x5fd3b5, ember: 0xff7a4d,
    violet: 0x8b6cff, rose: 0xff8fb1, moss: 0x4f7f4a, stone: 0x6b6478, ice: 0x9fd8ff
  };
  K.glowSprite = glowSprite; K.runeDisc = runeDisc; K.crystal = crystal; K.Stage = Stage; K.sky = sky; K.cloudSea = cloudSea;
  K.lights = lights; K.motes = motes; K.isle = isle; K.dressIsle = dressIsle;


  /* ---------------------------------------------------- the bestiary index */
  // type id (the chain's struct type) -> how its beast is shaped
  var BEASTS = {
    1: wyrm
  };

  // The Hold looks along the same bearing as the open book. Keep the
  // long-bodied flyers in profile through the downstroke, and frame the
  // smaller faces between both wings. Only the book poses the wings.
  const flightPortrait = {
    1: { angle: 1.23, phase: 19.05, drift: .055, lead: .91, bank: -.10 },
    5: { angle: .27, phase: 1.06 },
    6: { angle: .20, phase: 1.89 },
    7: { angle: 1.44, phase: 2.15, drift: .041, lead: .71, bank: .06 }
  };

  function beast(type, o) {
    type = +type;
    var b = BESTIARY[type] ? BESTIARY[type](o) : BEASTS[type] ? BEASTS[type](o) : hallow(type, o);
    return sane(b, type);
  }
  /* A mesh with a NaN in it is never drawn, but it poisons everything that measures it: the seat on
   * the ground, the camera's target, the name tag. Such a part is dropped and said once, so the rest
   * of the beast still stands and the screen can never go black over it. */
  function sane(b, type) {
    var bad = [];
    b.obj.traverse(function (m) {
      var pa = m.geometry && m.geometry.attributes && m.geometry.attributes.position;
      if (!pa) return;
      var a = pa.array;
      for (var i = 0; i < a.length; i++) if (a[i] !== a[i] || a[i] === Infinity || a[i] === -Infinity) { bad.push(m); return; }
    });
    if (bad.length) {
      console.error('[wyrmhold] beast ' + type + ': ' + bad.length + ' part(s) with a broken shape were left out');
      bad.forEach(function (m) { if (m.parent) m.parent.remove(m); });
    }
    return b;
  }
  K.sane = sane;
  K.beast = beast;
  K.dragon = wyrm;

  // realm ambit for each beast type (matches the chain's operating ambit)
  K.REALM = { 1: 'skies', 2: 'starfall', 3: 'starfall', 4: 'starfall', 5: 'skies', 6: 'skies', 7: 'skies', 8: 'wilds', 9: 'wilds', 10: 'wilds', 11: 'deeps', 12: 'deeps', 13: 'deeps', 14: 'wilds', 15: 'wilds', 16: 'starfall', 17: 'starfall', 18: 'wilds', 19: 'wilds', 20: 'wilds', 21: 'wilds', 22: 'wilds' };
  // how big each looks beside its kin
  var SCALE = { 1: 0.8, 2: 0.75, 3: 0.8, 4: 0.7, 5: 0.6, 6: 0.6, 7: 0.6, 8: 0.6, 9: 0.55, 10: 0.7, 11: 0.45, 12: 0.5, 13: 0.55, 14: 0.7, 15: 0.7, 16: 0.7, 17: 0.8, 18: 0.7, 19: 0.6, 20: 0.7, 21: 0.6, 22: 0.45 };

  /* ------------------------------------------------------------ particles */
  function Bursts(stage) {
    // Most impacts need two simultaneous sprays. Keep up to four in the
    // scene, hidden between uses, so stage disposal owns their GPU buffers.
    const list = [], idle = [];
    function spray(capacity) {
      const pos = new Float32Array(capacity*3), sz = new Float32Array(capacity);
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos,3).setUsage(T.DynamicDrawUsage));
      g.setAttribute('sz', new T.BufferAttribute(sz,1).setUsage(T.DynamicDrawUsage));
      const mat = new T.ShaderMaterial({
        transparent:true, depthWrite:false, blending:T.AdditiveBlending,
        uniforms:{ color:{value:new T.Color()}, size:{value:1}, fade:{value:1}, pr:stage.pixelRatio },
        vertexShader:`
          attribute float sz;
          uniform float size, pr;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = size * sz * pr * 10.0 / max(.5, -mv.z);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader:`
          uniform vec3 color;
          uniform float fade;
          void main() {
            float a = 1.0 - smoothstep(0., .5, length(gl_PointCoord - .5));
            a = a*a*fade;
            gl_FragColor = vec4(color * a, a);
          }`
      });
      const pts = new T.Points(g,mat);
      pts.frustumCulled = false;
      stage.scene.add(pts);
      return {pts, pos, sz, vel:new Float32Array(capacity*3), o:new T.Vector3()};
    }
    stage.add(function (t, dt) {
      for (var i = list.length - 1; i >= 0; i--) {
        var b = list[i]; b.age = stage.motion.matches ? b.life : b.age + dt;
        var k = b.age / b.life;
        if (k >= 1) {
          list.splice(i,1);
          b.pts.visible = false;
          if (idle.length < 4 && b.sz.length <= 320) idle.push(b);
          else { stage.scene.remove(b.pts); releaseModel(b.pts); }
          continue;
        }
        var p = b.pos, drag = Math.exp(-dt * (b.drag || 0.6));
        if (b.swirl) { var c = Math.cos(dt * b.swirl), s = Math.sin(dt * b.swirl); }
        for (var j = 0; j < b.n; j++) {
          b.vel[j * 3 + 1] += b.grav * dt;
          b.vel[j * 3] *= drag; b.vel[j * 3 + 2] *= drag;
          p[j * 3] += b.vel[j * 3] * dt; p[j * 3 + 1] += b.vel[j * 3 + 1] * dt; p[j * 3 + 2] += b.vel[j * 3 + 2] * dt;
          if (b.swirl) { var x = p[j * 3] - b.o.x, z = p[j * 3 + 2] - b.o.z; p[j * 3] = b.o.x + x * c - z * s; p[j * 3 + 2] = b.o.z + x * s + z * c; }
        }
        b.pts.geometry.attributes.position.needsUpdate = true;
        b.pts.material.uniforms.fade.value = 1 - k * k;
      }
    });
    return function burst(origin, o) {
      if (stage.motion.matches) return;
      o = o || {};
      const n = Math.ceil((o.count || 80) * (.5 + .25*stage.detail()));
      const group = n<=320 && idle.length ? idle.pop() : spray(Math.max(320,n));
      const {pts,pos,vel,sz} = group, sp = o.speed || 6;
      for (var i = 0; i < n; i++) {
        var a = Math.random() * TAU, u = o.up ? Math.random() * 0.4 + 0.6 : Math.random() * 2 - 1, r = Math.sqrt(1 - u * u);
        var rad = o.ring ? (o.ring * (0.8 + Math.random() * 0.4)) : 0;
        pos[i * 3] = origin.x + Math.cos(a) * rad; pos[i * 3 + 1] = origin.y; pos[i * 3 + 2] = origin.z + Math.sin(a) * rad;
        var s = sp * (0.4 + Math.random() * 0.6);
        vel[i * 3] = Math.cos(a) * r * s * (o.spread == null ? 1 : o.spread); vel[i * 3 + 1] = u * s; vel[i * 3 + 2] = Math.sin(a) * r * s * (o.spread == null ? 1 : o.spread);
        sz[i] = 0.5 + Math.random();
      }
      pts.visible = true;
      pts.geometry.setDrawRange(0,n);
      pts.geometry.attributes.position.needsUpdate = pts.geometry.attributes.sz.needsUpdate = true;
      const uniforms = pts.material.uniforms;
      uniforms.color.value.set(o.color || 0xffe08a).multiplyScalar(o.i || 2.6);
      uniforms.size.value = (o.size || .6)*40;
      uniforms.fade.value = 1;
      group.o.copy(origin);
      Object.assign(group,{n, age:0, life:o.life || 1.6, grav:o.grav ?? -4, swirl:o.swirl || 0, drag:o.drag});
      list.push(group);
    };
  }
  K.Bursts = Bursts;

  /* -------------------------------------------------------------- orbit cam */
  function Orbit(stage, o) {
    o = o || {};
    var cam = stage.camera, canvas = stage.canvas;
    var cur = { az: o.az ?? 0.7, el: o.el ?? 0.35, dist: o.dist || 50, target: (o.target || new T.Vector3()).clone() };
    var goal = { az: cur.az, el: cur.el, dist: cur.dist, target: cur.target.clone() };
    var drag = false, px = 0, py = 0, moved = 0, idle = 0, life = 0;
    // where the view began (the way back to the whole scene), whether it has strayed from there since, and how
    // much further back the screen asks the eye to stand when its panels leave only a narrow gap of sky
    var home0 = { az: goal.az, el: goal.el, dist: goal.dist, target: goal.target.clone() }, strayed = false, fitK = 1, fitGoal = 1;
    function stray(v) { if (v === strayed) return; strayed = v; if (o.onMoved) o.onMoved(v); }
    // each scene opens a little further out, higher and turned, and settles in slowly
    var still = stage.motion;
    var intro = o.intro !== false && !still.matches;
    if (intro) { cur.dist *= 1.3; cur.el = Math.min(1.2, cur.el + 0.14); cur.az -= 0.24; }
    // one finger (or the mouse) turns the view; two fingers pinch to zoom; a tap picks
    var pts = new Map(), pinch = null, pinched = false;
    // where the page scrolls under the sky (an upright phone, touch-action pan-y), an upright swipe belongs to the
    // page: the camera only takes a finger that sets off sideways, and then only turns (it never tips into a bush)
    var pageY = false, claimed = false, sx = 0, sy = 0, consumed = false;
    var span = function () { var a = Array.from(pts.values()); return Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1; };
    function atPointer(e) {
      const r = canvas.getBoundingClientRect();
      return new T.Vector2(((e.clientX-r.left)/r.width)*2-1,1-((e.clientY-r.top)/r.height)*2);
    }
    function down(e) {
      consumed = false;
      intro = false;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { canvas.setPointerCapture(e.pointerId); } catch (x) { }
      if (pts.size === 1) {
        // A flyer may move out from under a stationary fingertip. Remember
        // what the player touched, but do nothing until a tap is confirmed.
        if (o.onPress) pts.get(e.pointerId).press=o.onPress(atPointer(e));
        drag = true; pinched = false; px = e.clientX; py = e.clientY; moved = 0;
        pageY = e.pointerType === 'touch' && /pan-y/.test(getComputedStyle(canvas).touchAction || ''); claimed = !pageY; sx = sy = 0;
      }
      else if (pts.size === 2) { o.onControl?.(); pinch = { span: span(), dist: goal.dist }; pinched = true; idle = 0; }
    }
    function move(e) {
      var p = pts.get(e.pointerId); if (!p) return;
      stage.wake();
      p.x = e.clientX; p.y = e.clientY;
      if (pinch && pts.size >= 2) { goal.dist = clamp(pinch.dist * pinch.span / span(), o.min || 10, o.max || 200); idle = 0; stray(true); return; }
      if (!drag) return;
      var dx = e.clientX - px, dy = e.clientY - py; px = e.clientX; py = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (pageY) {
        sx += dx; sy += dy;
        if (!claimed) { if (Math.abs(sx) + Math.abs(sy) < 10) return; if (Math.abs(sy) >= Math.abs(sx)) { drag = false; return; } claimed = true; dx = sx; }
        dy = 0;
      }
      if (moved>6) o.onControl?.();
      goal.az -= dx * 0.006; goal.el = clamp(goal.el + dy * 0.004, o.minEl == null ? 0.02 : o.minEl, o.maxEl || 1.35);
      idle = 0;
      if (moved > 6) stray(true);
    }
    function up(e) {
      const point=pts.get(e.pointerId);
      if (!point) return;
      pts.delete(e.pointerId);
      if (pts.size >= 2) { pinch = { span: span(), dist: goal.dist }; return; }
      pinch = null;
      // one finger stays after a pinch: it carries on turning from where it is, without a jump
      if (pts.size === 1) { var r0 = pts.values().next().value; px = r0.x; py = r0.y; return; }
      drag = false;
      // Some touches deliver their final movement only on release.
      const last=Math.abs(e.clientX-point.x)+Math.abs(e.clientY-point.y);
      if (e.type === 'pointerup' && !pinched && moved+last < 6 && o.onTap) {
        consumed = e.pointerType === 'touch';
        o.onTap(atPointer(e),point.press);
      }
    }
    // Selection on pointerup can put a button under the finger. Suppress
    // the synthetic click on that button only when we consumed this tap.
    function touchEnd(e) {
      if (!consumed) return;
      consumed = false;
      if (e.cancelable) e.preventDefault();
    }
    // Firefox often counts a mouse wheel in lines (3 a notch) where Chrome counts ~100 px: read both as pixels,
    // and cap one event so a page-sized jump can't flip the factor below zero.
    function wheel(e) {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      o.onControl?.();
      stage.wake();
      intro = false;
      var dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
      goal.dist = clamp(goal.dist * Math.exp(clamp(dy, -400, 400) * 0.0012), o.min || 10, o.max || 200); idle = 0; stray(true);
    }
    function keyTurn(e) {
      const key=e.detail;
      o.onControl?.();
      if (key==='ArrowLeft' || key==='ArrowRight') goal.az+=key==='ArrowLeft' ? .16 : -.16;
      else if (key==='ArrowUp' || key==='ArrowDown') goal.el=clamp(goal.el+(key==='ArrowUp' ? .09 : -.09),o.minEl ?? .02, o.maxEl || 1.35);
      else if (key==='+' || key==='=' || key==='-') goal.dist=clamp(goal.dist*(key==='-' ? 1.16 : 1/1.16),o.min || 10,o.max || 200);
      else return;
      intro=false; idle=0; stray(true); stage.wake();
    }
    canvas.addEventListener('wyrm-orbit',keyTurn);
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('lostpointercapture', up);
    canvas.addEventListener('touchend', touchEnd, { passive: false });
    canvas.addEventListener('wheel', wheel, { passive: false });
    canvas.style.touchAction = 'none';
    stage.add(function (t, dt) {
      idle += dt; life += dt;
      if (!still.matches && !drag && !strayed && o.auto && idle > 2.5) {
        goal.az += dt * (typeof o.auto === 'function' ? o.auto(idle-2.5) : o.auto);
      }
      // Let a gesture take over immediately during the opening move. A direct drag needs
      // less easing than a cinematic move to a different beast.
      var speed = drag ? 18 : (o.ease || 5) * (intro ? 0.45 + 0.55 * smooth(0, 2, life) : 1);
      var k = still.matches ? 1 : 1 - Math.exp(-dt * speed);
      cur.az = lerp(cur.az, goal.az, k); cur.el = lerp(cur.el, goal.el, k); cur.dist = lerp(cur.dist, goal.dist, k);
      cur.target.lerp(goal.target, k);
      fitK = lerp(fitK, fitGoal, k);
      var ce = Math.cos(cur.el), d = cur.dist * fitK;
      cam.position.set(cur.target.x + Math.sin(cur.az) * ce * d, cur.target.y + Math.sin(cur.el) * d, cur.target.z + Math.cos(cur.az) * ce * d);
      cam.lookAt(cur.target);
    });
    return {
      goal: goal,
      // a target that is not a number would carry the camera off into nothing for good: refuse it
      // (`quiet` moves are the scene's own, such as following a flyer: they do not count as the view straying)
      to: function (target, dist, el, az, quiet) {
        if (target && isFinite(target.x) && isFinite(target.y) && isFinite(target.z)) goal.target.copy(target);
        else if (target) console.error('[wyrmhold] the camera was asked to look at nowhere', target);
        if (dist && isFinite(dist)) goal.dist = dist;
        if (el != null && isFinite(el)) goal.el = el;
        if (az != null && isFinite(az)) goal.az = az;
        idle = 0; if (!quiet) stray(true);
        stage.wake();
      },
      /** Back to the opening view, taking the shortest turn. */
      home: function () {
        goal.target.copy(home0.target); goal.dist = home0.dist; goal.el = home0.el;
        goal.az = home0.az + Math.round((goal.az - home0.az) / TAU) * TAU;
        idle = 0; stray(false); stage.wake();
      },
      /** Stand further back by k (≥ 1) when the open sky between the panels is narrow. */
      fit: function (k, snap = false) {
        if (!isFinite(k) || k <= 0) return;
        k = clamp(k, 0.5, o.maxFit ?? 2);
        if (snap) fitK = k;
        if (fitGoal !== k) { fitGoal = k; stage.wake(); }
      },
      /** Carry the eye along with something that moves (where it is and where it is going alike), so a slow frame
       * rate never leaves it behind. */
      shift: function (d) {
        if (d && isFinite(d.x) && isFinite(d.y) && isFinite(d.z)) {
          cur.target.add(d); goal.target.add(d);
          // Follow callbacks run after the orbit update. Translate this
          // frame's eye too, without waiting another frame to catch up.
          cam.position.add(d);
        }
      },
      cut: function (distanceFactor=1) {
        cur.az=goal.az; cur.el=goal.el; cur.dist=goal.dist*distanceFactor;
        cur.target.copy(goal.target); fitK=fitGoal;
      },
      /** The eye has arrived where it was sent. */
      settled: function () { return cur.target.distanceTo(goal.target) < 0.3 && Math.abs(cur.dist - goal.dist) < 0.3 && Math.abs(fitK - fitGoal) < 0.01; },
      strayed: function () { return strayed; },
      dispose: function () { pts.clear(); canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up); canvas.removeEventListener('lostpointercapture', up); canvas.removeEventListener('touchend', touchEnd); canvas.removeEventListener('wheel', wheel); canvas.removeEventListener('wyrm-orbit',keyTurn); }
    };
  }
  K.Orbit = Orbit;

  function picker(stage, roots) {
    var rc = new T.Raycaster();
    return function (ndc) {
      rc.setFromCamera(ndc, stage.camera);
      var hits = rc.intersectObjects(roots(), true);
      for (var i = 0; i < hits.length; i++) {
        var o = hits[i].object;
        if (o.isInstancedMesh && o.userData.picks && hits[i].instanceId != null) return o.userData.picks[hits[i].instanceId];
        while (o) { if (o.userData && o.userData.pick != null) return o.userData.pick; o = o.parent; }
      }
      return null;
    };
  }

  /* What can be touched should say so: while the mouse moves (at most once a frame) find what is under
   * it, show a pointer, and tell the scene so it can mark the thing. */
  function hoverable(stage, pick, onHover) {
    var canvas = stage.canvas, ndc = new T.Vector2(), pending = 0, last = null, inside = false;
    function run() {
      pending = 0;
      var id = inside ? pick(ndc) : null;
      if (id === undefined) id = null;
      if (id !== last) { last = id; stage.wake(); canvas.style.cursor = id != null ? 'pointer' : ''; if (onHover) onHover(id); }
    }
    function mv(e) {
      if (e.pointerType === 'touch' || e.buttons) return;
      var r = canvas.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); inside = true;
      if (!pending) pending = requestAnimationFrame(run);
    }
    function lv() { inside = false; cancelAnimationFrame(pending); run(); }
    canvas.addEventListener('pointermove', mv); canvas.addEventListener('pointerleave', lv);
    return function () { cancelAnimationFrame(pending); canvas.removeEventListener('pointermove', mv); canvas.removeEventListener('pointerleave', lv); canvas.style.cursor = ''; };
  }

  /* The open sky between a screen's panels is rarely the middle of the canvas: the lens shifts the picture by
   * (dx, dy) pixels so what the camera looks at sits in that gap (a view offset, so picking and tags agree).
   * A scrolling HUD already eases its own travel. Follow it in the same
   * frame so a second interpolation can't drag the actors under a panel. */
  function Lens(st) {
    var cam = st.camera, cur = { x: 0, y: 0 }, goal = { x: 0, y: 0 }, lw = 0, lh = 0;
    st.add(function (t, dt) {
      var w = st.canvas.clientWidth || 1, h = st.canvas.clientHeight || 1;
      if (cur.x === goal.x && cur.y === goal.y && w === lw && h === lh) return;
      var k = !lw || w !== lw || h !== lh || w <= 720 || st.motion.matches ? 1 : 1 - Math.exp(-dt * 7);
      cur.x += (goal.x - cur.x) * k; cur.y += (goal.y - cur.y) * k;
      if (Math.abs(goal.x - cur.x) < 0.5 && Math.abs(goal.y - cur.y) < 0.5) { cur.x = goal.x; cur.y = goal.y; }
      lw = w; lh = h; cam.filmOffset = 0;
      if (cur.x === 0 && cur.y === 0) cam.clearViewOffset(); else cam.setViewOffset(w, h, -cur.x, -cur.y, w, h);
    });
    return { set: function (dx, dy, snap=false) {
      if (snap) lw=0;
      goal.x = isFinite(dx) ? Math.round(dx) : 0; goal.y = isFinite(dy) ? Math.round(dy) : 0;
      if (cur.x !== goal.x || cur.y !== goal.y) st.wake();
    } };
  }
  K.Lens = Lens;

  /* A small thing that flies is hard to touch: when a tap misses every body, take the nearest flyer whose
   * middle is within a finger's reach of it on screen. */
  function nearPick(st, list, ndc) {
    var w = st.canvas.clientWidth || 1, h = st.canvas.clientHeight || 1, reach = lightTier() ? 34 : 20, best = null, bd = reach, v = new T.Vector3();
    st.camera.updateMatrixWorld();
    for (var i = 0; i < list.length; i++) {
      v.copy(list[i].at).project(st.camera);
      if (v.z > 1) continue;
      var d = Math.hypot((v.x - ndc.x) * w / 2, (v.y - ndc.y) * h / 2);
      if (d < bd) { bd = d; best = list[i].id; }
    }
    return best;
  }

  /* The ward: only its edge and a slow drift of hexes show, and it flares when struck. */
  function wardDome(radius, color) {
    var mat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, fog: false,
      uniforms: { time: U.uTime, c: { value: new T.Color(color || 0x8fe8ff) }, power: { value: 0.5 }, flash: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying float vD; void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: [
        'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying float vD; uniform float time; uniform vec3 c; uniform float power; uniform float flash;',
        'void main(){ float f = pow(max(1.0 - abs(dot(vN, vV)), 0.0), 4.0);',
        ' vec2 q = vec2(atan(vP.z, vP.x + 1e-4) * 9.0, vP.y * 0.9);',
        ' vec2 g = abs(fract(q + vec2(0.5 * floor(q.y), 0.0)) - 0.5);',
        ' float hex = smoothstep(0.44, 0.5, max(g.x * 1.2, g.y));',
        ' float sweep = smoothstep(0.85, 1.0, sin(vP.y * 0.25 - time * 0.8) * 0.5 + 0.5);',
        ' float a = (f * 0.45 + hex * (0.04 + sweep * 0.18) * (0.4 + f)) * power + flash * (f + hex * 0.5);',
        ' float base = smoothstep(0.0, 4.0, vP.y + 2.0) * smoothstep(4.0, 14.0, vD);',
        ' gl_FragColor = vec4(c * a * base * 1.4, a * base);',
        '}'
      ].join('\n')
    });
    var m = new T.Mesh(new T.SphereGeometry(radius, 64, 32, 0, TAU, 0, Math.PI * 0.6), mat);
    m.renderOrder = 5;
    return { obj: m, mat: mat };
  }

  /* Small isles drifting at a distance, each a little world. */
  function farIsles(st, list) {
    var out = [];
    list.forEach(function (d, i) {
      var fi = isle({ radius: d.r, seed: d.seed || 30 + i, rings: 14, segs: 44, under: 10, hills: 1.1, lake: false, roots: d.r > 4 });
      dressIsle(fi, { trees: Math.round(d.r * d.r * 0.9), rocks: 3, glowcaps: 2, bushes: Math.round(d.r * 1.5), grass: Math.round(d.r * d.r * 2), flowers: Math.round(d.r * d.r), seed: 40 + i });
      fi.group.position.set(d.x, d.y, d.z); fi.group.rotation.y = i * 1.7;
      st.scene.add(fi.group); out.push({ g: fi.group, y: d.y, ph: i * 1.3 });
    });
    st.add(function (t) { for (var i = 0; i < out.length; i++) out[i].g.position.y = out[i].y + Math.sin(t * 0.25 + out[i].ph) * 0.8; });
    return out;
  }

  /* Alpha rain: the first light falling, as it did when the sky broke. */
  function alphaRain(st, o) {
    o = o || {};
    var RN = o.count || 1800, rpos = new Float32Array(RN * 3), rvel = new Float32Array(RN), rr = rng(808);
    for (var q = 0; q < RN; q++) { rpos[q * 3] = (rr() - 0.5) * 160; rpos[q * 3 + 1] = rr() * 100 - 25; rpos[q * 3 + 2] = (rr() - 0.5) * 160; rvel[q] = 7 + rr() * 11; }
    var rgeo = new T.BufferGeometry(); rgeo.setAttribute('position', new T.BufferAttribute(rpos, 3)); rgeo.setAttribute('vel', new T.BufferAttribute(rvel, 1));
    var rmat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      uniforms: { color: { value: new T.Color(0xffd98a).multiplyScalar(3.4) }, level: { value: 0 }, pr: st.pixelRatio },
      vertexShader: 'attribute float vel; uniform float pr; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = clamp((7.0 + vel * 0.5) * pr * (60.0 / -mv.z), 2.0, 64.0); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 color; uniform float level; void main(){ vec2 p = gl_PointCoord - 0.5; float core = 1.0 - smoothstep(0.0, 0.5, length(p * vec2(4.0, 0.62))); float head = 1.0 - smoothstep(0.0, 0.22, length((p - vec2(0.0, 0.32)) * vec2(2.2, 1.6))); float a = (core * 0.7 + head) * level; gl_FragColor = vec4(mix(color, vec3(3.0, 2.8, 2.4), head * 0.5) * a, a); }'
    });
    var rain = new T.Points(rgeo, rmat); rain.frustumCulled = false; st.scene.add(rain);
    var on = 0, lvl = 0;
    st.add(function (t, dt) {
      lvl = st.motion.matches ? on : lvl + (on - lvl) * Math.min(1, dt * 1.2);
      rmat.uniforms.level.value = lvl;
      if (lvl > 0.01 && !st.motion.matches) {
        for (var q = 0; q < RN; q++) { rpos[q * 3 + 1] -= rvel[q] * dt; rpos[q * 3] += Math.sin(t + q) * dt * 0.6; if (rpos[q * 3 + 1] < -35) rpos[q * 3 + 1] = 75; }
        rgeo.attributes.position.needsUpdate = true;
      }
    });
    return { set: function (v) { on = v ? 1 : 0; st.wake(); }, level: function () { return lvl; } };
  }

  /* ============================================================== SCENES */

  /* ---- The Gate: title vista ---- */
  K.gate = function (canvas, o) {
    o = o || {};
    var md = mood('gate');
    var st = Stage(canvas, { mood: md, fov: 36 });
    sky(st, md); cloudSea(st, md); lights(st, md, { span: 34 });
    cloudscape(st, { seed: 7, mid: 16, midR0: 150, midR1: 520, midY: 0, midYR: 22, midS: 34, midSR: 50, extra: [
      { x: -46, y: -36, z: -40, w: 52, h: 26, v: 2, a: 0.95, s: 0.1 }, { x: 40, y: -40, z: 20, w: 46, h: 24, v: 5, a: 0.95, s: 0.2 }
    ] });
    var paths = [[[-1.2, -1.0], [0.8, 1.2], [2.2, 2.7]], [[-1.0, -2.0], [2.0, -3.8], [4.7, -5.3]], [[-2.4, 0.9], [-5.8, 3.4], [-8.8, 5.8]]];
    var I = isle({ radius: 17, seed: 7, lake: true, lakeAngle: 0.9, paths: paths });
    lightLake(st, I.water);
    var kx = -4.5, kz = -3.5;
    var homes = [{ x: -6.6, z: 1.9, ry: 0.5 }, { x: -9.4, z: 3.9, ry: -0.7 }, { x: -4.6, z: 4.6, ry: 1.3 }, { x: -10.6, z: 7.6, ry: 2.4 }, { x: -7.4, z: 7.2, ry: -0.2, s: 0.9 }];
    dressIsle(I, { trees: 66, seed: 4, avoid: [{ x: kx, z: kz, r: 6.6 }, { x: 6, z: -6, r: 2.5 }].concat(homes.map(function (h) { return { x: h.x, z: h.z, r: 1.7 }; })) });
    st.scene.add(I.group); st.add(I.update);
    I.group.add(hamlet(I, homes, { seed: 3 }));
    I.group.add(lanterns(I, [{ x: 0.3, z: 0.4 }, { x: 1.7, z: 2.0 }, { x: 0.6, z: -3.0 }, { x: 3.3, z: -4.5 }, { x: -4.2, z: 2.4 }, { x: -7.2, z: 4.6 }]));
    var birds = birdFlock(16, { radius: 42, y: 17, size: 0.55, seed: 8 }); st.scene.add(birds); st.add(birds.userData.update);
    var whale = BESTIARY[2]({distant:true}); whale.obj.scale.setScalar(4.2); st.scene.add(whale.obj);
    st.add(function (t) { var wa = 1.25 + t * 0.004; whale.obj.position.set(Math.cos(wa) * 420, 58 + Math.sin(t * 0.1) * 8, Math.sin(wa) * 420 - 900); whale.obj.rotation.y = -wa; whale.update(t * 0.5); });
    seaShadow(st, 0, 0, 46);
    var kp = keep(); kp.position.set(kx, I.heightAt(kx, kz) - 0.1, kz); kp.scale.setScalar(0.92); kp.rotation.y = 0.4; st.scene.add(kp);
    var hc = hallow(20, {}); hc.obj.position.copy(I.surface(6, -6)); st.scene.add(hc.obj); st.add(hc.update);
    farIsles(st, [
      { r: 5, x: -70, y: 6, z: -60 }, { r: 3.4, x: -44, y: 22, z: -95 }, { r: 6.5, x: 80, y: -4, z: -90 }, { r: 3, x: 58, y: 18, z: -40 },
      { r: 4.2, x: -95, y: -10, z: 20 }, { r: 2.6, x: 30, y: 30, z: -130 }, { r: 5.5, x: 110, y: 10, z: 30 }, { r: 3.8, x: -20, y: -16, z: -150 }
    ]);
    motes(st, { count: 320, box: 60, h: 26, y: -4 });
    var wy = wyrm({ span: 5.4, flap: 1.5 });
    wy.obj.scale.setScalar(1.25);
    st.scene.add(wy.obj);
    var flock = [];
    for (var i = 0; i < 6; i++) { var h = BESTIARY[5]({distant:true}); h.obj.scale.setScalar(0.32); st.scene.add(h.obj); flock.push(h); }
    var px = 0, py = 0;
    function pm(e) { var r = canvas.getBoundingClientRect(); px = ((e.clientX - r.left) / r.width - 0.5); py = ((e.clientY - r.top) / r.height - 0.5); }
    window.addEventListener('pointermove', pm);
    var look = new T.Vector3(0, 3, 0), aim = new T.Vector3(), right = new T.Vector3(), dir = new T.Vector3(), prevW = new T.Vector3();
    var rain = alphaRain(st);
    kp.userData.beacon.scale.setScalar(3.6);
    // on first sight the camera glides in from high and far, settling into its slow orbit
    var intro0 = -1;
    st.add(function (t, dt) {
      if (intro0 < 0) intro0 = t;
      var ik = st.motion.matches ? 1 : Math.min(1, (t - intro0) / 4.5), ie = 1 - Math.pow(1 - ik, 3);
      // Leave the beacon clear of the letterbox and room for the wings on a phone.
      const wide = smooth(.5, 1.45, st.camera.aspect);
      const far = 91 - 22 * wide + (1 - ie) * 46;
      var a = .4 + Math.sin(t * .035) * .26 - (1 - ie) * .24;
      var lift = rain.level();
      st.camera.position.set(Math.sin(a) * far + px * 5, 7 + (1 - ie) * 22 - py * 4 + lift * 3, Math.cos(a) * far);
      look.y = 2.5 + lift * 4;
      right.set(Math.cos(a), 0, -Math.sin(a));
      aim.copy(look).addScaledVector(right, -1.8 - 10 * wide);
      st.camera.lookAt(aim);
      wy.update(t);
      var wa = -t * 0.16;
      prevW.copy(wy.obj.position);
      // a lap in five is a low pass that swings out toward the watcher
      var lap = (t * 0.16) / TAU, camAng = Math.PI / 2 - a, near = Math.pow(Math.max(0, Math.cos(wa - camAng + 0.35)), 10) * Math.max(0, Math.cos((lap + 1.13) * Math.PI));
      var wr = 30 + near * 26;
      wy.obj.position.set(Math.cos(wa) * wr, 10 + Math.sin(t * 0.45) * 3.5 - near * 4, Math.sin(wa) * wr);
      if (prevW.lengthSq() > 0) { dir.subVectors(wy.obj.position, prevW); if (dir.lengthSq() < 1e-6) dir.set(Math.sin(wa), 0, -Math.cos(wa)); }
      else dir.set(Math.sin(wa), Math.cos(t * 0.45) * 0.05, -Math.cos(wa));
      wy.obj.lookAt(wy.obj.position.clone().add(dir));
      wy.obj.rotateZ(0.32 + near * 0.2);
      for (var i = 0; i < flock.length; i++) {
        flock[i].update(t);
        var fa = t * 0.12 + i * 0.22;
        flock[i].obj.position.set(Math.cos(fa) * 52 + i * 1.6, 20 + Math.sin(t + i) * 1.2 + (i % 2) * 1.5, Math.sin(fa) * 52 - 12);
        flock[i].obj.lookAt(Math.cos(fa + 0.1) * 52 + i * 1.6, 20, Math.sin(fa + 0.1) * 52 - 12);
      }
      var b = kp.userData.beacon; b.material.opacity = 0.65 + 0.3 * Math.sin(t * 2);
    });
    return {
      rain: function (on) { rain.set(on); },
      dispose: function () { window.removeEventListener('pointermove', pm); st.dispose(); }
    };
  };

  // Keep a given island's grass, lake, leaves and flowers recognisable
  // across the chart, the Hold and war. Allegiance still colours the flags.
  const meadowOf=id=>id ? meadows[hashStr(id)%meadows.length] : undefined;

  /* ---- The Hold: your isle, your hallows, your warband ---- */
  K.hold = function (canvas, o) {
    o = o || {};
    var md = mood('hold');
    var st = Stage(canvas, { mood: md, fov: 38 });
    sky(st, md); cloudSea(st, md);
    const daylightRig = lights(st, md, { span: 40 });
    var fill = daylightRig.fill;
    var restingFill = fill.position.clone(), fillColor = fill.color.clone(), closeColor = new T.Color(0xffe0c4);
    var eye = new T.Vector3(), keyBlend = 0;
    cloudscape(st, { seed: 19, mid: 16, midR0: 90, midR1: 420, midY: 2, midYR: 30, extra: [
      { x: -46, y: -28, z: 26, w: 64, h: 32, v: 1, a: 0.95, s: 0.15 }, { x: 52, y: -32, z: -20, w: 72, h: 36, v: 4, a: 0.95, s: 0.1 }
    ] });
    var R = 19;
    var plots = [];
    for (var i = 0; i < 9; i++) {
      const a = 2.18 + i*.413, d = R * (i%2 ? .643 : .36);
      // The inner bend makes room for the mill, the shore and full-size vaults.
      if (i===0) plots.push({ x:-3.33, z:4.65, r:3 });
      else if (i===4) plots.push({ x:-2.45, z:-3.47, r:3 });
      else if (i===6) plots.push({ x:.35, z:-7.46, r:3 });
      else plots.push({ x:Math.cos(a)*d, z:Math.sin(a)*d, r:3 });
    }
    const meadow=meadowOf(o.planetId);
    const homes = [{ x: 2.0, z: 9.0, ry: 0.4 }, { x: 4.8, z: 11.6, ry: -0.3 }, { x: -0.6, z: 1.4, ry: 1.0 }];
    const terraces = [
      ...homes.map(p => ({ ...p, r:2.24, y:.6 })),
      ...plots.map(p => ({ ...p, r:3.9, y:.45 }))
    ];
    var I = isle({ meadow, radius: R, seed: o.seed || 17, lake: true, wakes:true, lakeAngle: 0.5, lakeSize: 0.28, hills:1.09, terraces, paths: [plots.map(function (p) { return [p.x, p.z]; })] });
    const wakes = I.water.material.uniforms;
    // Spread the first works around the outer arc. Slots stay tied to
    // their plots even when a neighbour falls or is being rebuilt.
    plots = [1,5,7,3,8,0,4,2,6].map(i => plots[i]);
    // the Elder Wyrm's lair: the stretch of rim with the most room, its body lying along the edge
    var lair = (function () {
      var best = null, WL = 4.4, WT = 2.0;
      for (var la = 0; la < TAU; la += 0.04) for (var ld = R * 0.6; ld <= R * 0.8; ld += R * 0.05) {
        var cx = Math.cos(la) * ld, cz = Math.sin(la) * ld, tx = -Math.sin(la), tz = Math.cos(la), clear = 99, ok = true;
        [[0, 0], [WL, 0], [-WL, 0], [WL * 0.5, 1], [-WL * 0.5, 1], [WL * 0.5, -1], [-WL * 0.5, -1]].forEach(function (q) {
          var px = cx + tx * q[0] + Math.cos(la) * q[1] * 1.2, pz = cz + tz * q[0] + Math.sin(la) * q[1] * 1.2;
          if (Math.hypot(px, pz) > R * I.edgeK(Math.atan2(pz, px)) * 0.86) ok = false;
          if (I.lake) clear = Math.min(clear, Math.hypot(px - I.lake.x, pz - I.lake.z) - I.lake.r * 1.15);
          plots.forEach(function (pl) { clear = Math.min(clear, Math.hypot(px - pl.x, pz - pl.z) - pl.r - 0.6); });
          homes.forEach(function (h) { clear = Math.min(clear, Math.hypot(px - h.x, pz - h.z) - 1.8); });
        });
        if (ok && (!best || clear > best.clear)) best = { x: cx, z: cz, a: la, tx: tx, tz: tz, clear: clear, half: WL, w: WT };
      }
      return best;
    })();
    var lairAvoid = lair ? [-1, -0.33, 0.33, 1].map(function (k) { return { x: lair.x + lair.tx * lair.half * k, z: lair.z + lair.tz * lair.half * k, r: 2.6 }; }) : [];
    const tallH=canvas.clientWidth/Math.max(1,canvas.clientHeight)<.9;
    const az0 = tallH && lair ? Math.atan2(-lair.x,-lair.z) : .9;
    const wildSpots = clearings(I,plots,homes,lairAvoid,az0);
    dressIsle(I, {meadow, seasonal:true, trees:44, treeScale:.85, seed:5,
      avoid:plots.concat(wildSpots,lairAvoid,homes.map(h=>({x:h.x,z:h.z,r:1.8})))});
    I.group.add(hamlet(I, homes, { seed: 9, clearView:true }));
    const sight = canopySight(I), clearingsInView = [];
    const steer = flightClearance(st);
    st.scene.add(I.group); st.add(I.update);
    I.group.add(lanterns(I, plots.filter(function (_, k) { return k % 2 === 0; }).map(function (p) { return { x: p.x * 0.86 + 1.2, z: p.z * 0.86 }; })));
    seaShadow(st, 0, 0, 52);
    var holdBirds = birdFlock(12, { radius: 34, y: 24, size: 0.5, seed: 21 }); st.scene.add(holdBirds);
    // worn circles where hallows may rise: a paving of flagstones with grass in the joints, a rune
    // stone at the heart, and a few leaning menhirs around the rim
    var ringParts = [], rr = rng(77);
    plots.forEach(function (p, k) {
      var y0 = I.heightAt(p.x, p.z);
      var heart = new T.CylinderGeometry(0.62, 0.7, 0.16, 7); heart.translate(p.x, y0 + 0.02, p.z);
      ringParts.push(prep(heart, rgb(0x5e574f)));
      [[6, 1.25, 0.5], [11, 2.05, 0.46]].forEach(function (ring) {
        for (var q = 0; q < ring[0]; q++) {
          var qa = (q + rr() * 0.3) / ring[0] * TAU + k, rad = ring[2] * (0.85 + rr() * 0.3), fx = p.x + Math.cos(qa) * ring[1], fz = p.z + Math.sin(qa) * ring[1];
          var flag = new T.CylinderGeometry(rad, rad * 1.05, 0.12, 5 + Math.floor(rr() * 3)); flag.rotateY(rr() * TAU); flag.scale(1, 1, 0.75 + rr() * 0.4); flag.rotateY(qa);
          flag.translate(fx, I.heightAt(fx, fz) - 0.035, fz);
          var tone = 0.27 + rr() * 0.11, moss = 0.15 + rr() * 0.4;
          ringParts.push(prep(flag, mixc([tone * 1.04, tone * 0.98, tone * 0.9], [0.2, 0.3, 0.18], moss)));
        }
      });
      for (var q = 0; q < 5; q++) {
        var qa = q / 5 * TAU + k * 0.7 + rr() * 0.4, sh = 0.7 + rr() * 0.6, mx = p.x + Math.cos(qa) * 2.75, mz = p.z + Math.sin(qa) * 2.75;
        var men = new T.CylinderGeometry(0.1 + rr() * 0.05, 0.2 + rr() * 0.06, sh, 5, 2); men.translate(0, sh / 2, 0);
        men.rotateZ((rr() - 0.5) * 0.25); men.rotateX((rr() - 0.5) * 0.25); men.rotateY(rr() * TAU);
        men.translate(mx, I.heightAt(mx, mz) - 0.08, mz);
        ringParts.push(prep(men, function (yy) { var t = clamp((yy - I.heightAt(mx, mz)) / sh, 0, 1); return mixc([0.2, 0.27, 0.18], [0.42, 0.4, 0.39], smooth(0.05, 0.5, t)); }));
      }
    });
    var rings = new T.Mesh(mergeGeo(ringParts), M(null, { vc: true, r: 0.95, exposed:true, grain: { scale: 5.0, amt: 0.14 } })); rings.receiveShadow = true; rings.castShadow = true; st.scene.add(rings);
    motes(st, { count: 260, box: 54, h: 24, y: -2 });
    const horizon=farIsles(st, [{ r: 4, x: -80, y: 4, z: -70 }, { r: 3, x: 70, y: 16, z: -90 }, { r: 5.5, x: 95, y: -6, z: 40 }, { r: 3.2, x: -60, y: 20, z: 80 }]);
    var dome = wardDome(R * 1.35); dome.obj.position.y = -2; st.scene.add(dome.obj);
    var burst = Bursts(st);
    // a tall phone screen sees a narrow slice of the isle, and its panels cover the near rim: open with
    // the Wyrm's lair on the far rim, high in the window, so the beast a new warden is asked to touch is
    // in view from the first moment
    // (and holds that view: a phone does not drift the Wyrm out of its narrow window; a drag still turns it)
    const overviewDistance = 93;
    // Rock gently through the clear opening angle. A continuous orbit
    // would eventually put one tower directly behind another.
    const sail = seconds => .005*Math.sin(seconds/20);
    var orbit = Orbit(st, {
      dist: overviewDistance, el: 0.65, az: az0, target: new T.Vector3(0, 10.5, 0),
      min: 8, max: 165, auto: tallH ? 0 : sail, onMoved: o.onView,
      onPress(ndc) { return units[pick(ndc)]?.holder; },
      onTap(ndc, pressed) {
        const id=pressed?.userData.pick ?? null;
        if (pressed && (!pressed.visible || units[id]?.holder!==pressed)) return;
        o.onPick?.(id);
      }
    });
    var lens = Lens(st);

    var units = {}, roots = [];
    let dirty = true;
    // Reuse the vacancy after a dismissal. A monotonically increasing counter
    // eventually wraps onto a living unit when a status change replaces a rig.
    function freeSlot(kind, length, preferred=0) {
      const used = new Set(Object.values(units).map(u => u[kind]));
      for (let n=0; n<length; n++) {
        const slot = (preferred+n)%length;
        if (!used.has(slot)) return slot;
      }
      return -1;
    }
    function onRim(info) {
      if (info.meadow!=null) return wildSpots[info.meadow];
      // Leave the first four places for the land rank. Alternate the
      // remaining sites to keep offshore works clear of the nearest tree.
      const preferred=info.type>=14 ? 4+2*((info.u.plot || 0)%3) : 0;
      const slot=freeSlot('meadow',wildSpots.length,preferred);
      if (slot<0) {
        const [extra]=clearings(I,plots,homes,lairAvoid.concat(wildSpots),az0);
        wildSpots.push(extra);
      }
      info.meadow=slot<0 ? wildSpots.length-1 : slot;
      return wildSpots[info.meadow];
    }
    var selRing = runeDisc(2.2, '#e8c872', 0.95, 2.4); selRing.visible = false; st.scene.add(selRing);
    // Keep the inscription in front of the transparent cloud bank.
    selRing.renderOrder=3;
    // The same texture, cut to its outer inscriptions. Don't light up the
    // swimmer's face or tail through the reflection.
    const swimRing = new T.Mesh(new T.RingGeometry(1.46,2.2,64),selRing.material);
    swimRing.rotation.x=-Math.PI/2;
    swimRing.renderOrder=3;
    swimRing.visible=false;
    st.scene.add(swimRing);
    let portrait=0;
    // The Whole isle button returns to the wide view while the selected beast's card stays open.
    var selected = null, closeUp = false, quest = null;
    holdWeather(st, I, o.seed || 17, daylightRig, () => closeUp);
    let realmView=null, realmAngle=null;
    // Vertical FOV is fixed. Back up on a tall display until the island fits across
    // its narrow edge, keeping a tighter framing for an individual creature.
    var panelFit = 1, windowFit = 1, skyWindow;
    // Before the first panel measurement, or in a standalone view,
    // clear the silhouettes within the whole canvas.
    const fullSky = {};
    function fitHold() {
      var aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
      var fit = closeUp ? Math.min(1.4, 0.61 / aspect) : Math.min(1.9, 0.81 / aspect);
      // Spend the spare width on modelling detail, leaving room for a full
      // wing beat above and below. Narrow gaps keep the normal lens.
      const base=Math.max(panelFit, fit, closeUp ? 1 : windowFit);
      if (closeUp && skyWindow) {
        const { w,h,ch }=skyWindow;
        const margin=clamp((Math.min(w,h*1.12)/ch-.48)*3.2,0,1);
        orbit.fit(base * (1-.285*margin));
      } else orbit.fit(base);
    }
    // an empty circle glows faintly with runes, so it reads as a place where a hallow may rise
    var plotGlows = plots.map(function (p, k) { var d = runeDisc(2.0, '#e8c872', 0.25, 1.5); d.position.set(p.x, I.heightAt(p.x, p.z) + 0.14, p.z); st.scene.add(d); return d; });
    st.add(function (t) {
      var occ = {}; for (var id in units) if (units[id].slot != null) occ[units[id].slot] = 1;
      for (var k = 0; k < plotGlows.length; k++) { var d = plotGlows[k]; d.visible = !occ[k]; d.rotation.z = k + t * 0.04; d.material.opacity = 0.16 + 0.1 * Math.sin(t * 1.1 + k * 1.7); }
    });

    // set a ground creature down: its lowest point rests on the highest ground beneath its footprint
    var _box = new T.Box3();
    function seat(holder) {
      holder.position.y = 0; holder.updateMatrixWorld(true);
      _box.setFromObject(holder);
      var top = -Infinity;
      for (var gx = 0; gx <= 4; gx++) for (var gz = 0; gz <= 4; gz++) {
        var sx = lerp(_box.min.x, _box.max.x, gx / 4), sz = lerp(_box.min.z, _box.max.z, gz / 4);
        if (Math.hypot(sx, sz) < R * I.edgeK(Math.atan2(sz, sx)) * 0.97) top = Math.max(top, I.heightAt(sx, sz));
      }
      if (top === -Infinity) top = I.heightAt(holder.position.x, holder.position.z);
      holder.position.y = top - _box.min.y - 0.04;
      // a shape that could not be measured stands on the ground rather than nowhere
      if (!isFinite(holder.position.y)) holder.position.y = I.heightAt(holder.position.x, holder.position.z);
    }
    // a unit's own copy of a shared material: clone() drops the shader patch (rim, grain, scales), so carry it over
    function ownCopy(src) {
      var c = src.clone(); c.onBeforeCompile = src.onBeforeCompile; c.customProgramCacheKey = src.customProgramCacheKey; c.userData.own = true;
      // clone() deep-copies uniforms: point the shared ones (the clock) back at the globals, or the copy freezes
      if (src.uniforms) for (var k in src.uniforms) for (var g in U) if (src.uniforms[k] === U[g]) c.uniforms[k] = U[g];
      return c;
    }
    // one key for "is this the same unit as before": placeUnit and sync must agree, or every bell rebuilds everything
    function unitKey(u) { var t = +u.type; return [t, u.realm || K.REALM[t], !!u.offline, !!u.building, u.label || '', u.plot].join('|'); }
    function placeUnit(u) {
      var type = +u.type, realm = u.realm || K.REALM[type];
      const prior = units[u.id];
      var perch = type === 1 && realm === 'wilds' && lair;
      // Keep a creature's wingbeat continuous when a status change
      // replaces its rig, without synchronising every member of a flock.
      var b = beast(type, { distant: true, building:u.building, phase:rng(hashStr(u.id))()*TAU, pose: perch ? 'perch' : 'fly' });
      var holder = new T.Group(); holder.add(b.obj);
      holder.userData.pick = u.id;
      b.obj.scale.multiplyScalar(SCALE[type] || 0.6);
      var info = { u: u, b: b, holder: holder, realm: realm, type: type, meadow:prior?.meadow };
      if (type >= 14) {
        // Three specializes every lit shader by the number of lights.
        // If a hallow moves out of sight during an inspection, substitute
        // unlit lamps for its lights to keep that count constant.
        holder.traverse(m => {
          if (!m.isPointLight) return;
          const placeholder = new T.PointLight(0, 0);
          placeholder.visible = false;
          st.scene.add(placeholder);
          (info.placeholders ||= []).push(placeholder);
        });
        if (type === 16 || type === 17) {
          info.orbit = { s:.072 };
        } else {
          // A fully built coast and inland can outnumber the nine paved
          // sites. Reserve a clearing for each extra work, just like a beast.
          const slot=prior ? prior.slot ?? -1 : freeSlot('slot',plots.length,u.plot || 0);
          const p=slot<0 ? onRim(info) : plots[slot];
          if (slot>=0) info.slot=slot;
          const width=slot<0 ? 2.8 : 4.5;
          b.obj.scale.multiplyScalar(Math.min(1.15,width/(Math.max(...span(type))*b.obj.scale.y)));
          holder.position.copy(I.surface(p.x, p.z)); holder.rotation.y = Math.atan2(-p.x, -p.z) + Math.PI;
        }
      } else if (perch) {
        // the Wyrm lies along the rim in its lair, head to the wind
        // The tail extends further than the head. Bring the shoulders toward
        // the open end of the lair so the tail clears the rear works.
        holder.position.set(lair.x+1.24*lair.tx, 0, lair.z+1.24*lair.tz);
        holder.rotation.y = Math.atan2(lair.tx, lair.tz);
        seat(holder);
      } else if (realm === 'wilds') {
        var ws = onRim(info);
        holder.position.set(ws.x, 0, ws.z); holder.rotation.y = Math.atan2(ws.x, ws.z);
        const {floor,sole}=footprint(holder);
        let ground=-Infinity;
        for (const [x,z] of sole) ground=Math.max(ground,I.groundAt(x,z));
        holder.position.y=(Number.isFinite(ground) ? ground : I.heightAt(ws.x,ws.z))-floor-.04;
      } else if (realm === 'deeps') {
        info.swim = { s:.176 };
      } else {
        info.orbit = { s:realm === 'skies' ? .162 : .072 };
      }
      if (u.offline) holder.traverse(function (m) { if (m.material && m.material.color) { m.material = ownCopy(m.material); m.material.color.multiplyScalar(0.35); if (m.material.emissive) m.material.emissiveIntensity *= 0.2; } });
      if (u.building) {
        holder.traverse(function (m) { if (m.material && !m.isSprite) { m.material = ownCopy(m.material); m.material.transparent = true; m.material.opacity = 0.32; m.material.depthWrite = false; } });
        info.rune = runeDisc(2.6 / (SCALE[type] || 0.6), '#e8c872', 0.9, 2.4); info.rune.position.y = 0.2; b.obj.add(info.rune);
      }
      if (u.quest) quest = u.id;
      info.key = unitKey(u);
      st.scene.add(holder);
      units[u.id] = info; roots.push(holder);
      // its middle and its size: the camera looks at the body, not the feet, and stands back as far as it is big
      holder.updateMatrixWorld(true);
      var bb = new T.Box3().setFromObject(holder), bs = bb.getBoundingSphere(new T.Sphere());
      info.mid = isFinite(bs.center.y) ? bs.center.y - holder.position.y : 0.6;
      info.rad = isFinite(bs.radius) && bs.radius > 0 ? Math.min(bs.radius, 8) : 1.5;
      info.scale=b.obj.scale.y;
      info.emphasis=prior?.emphasis ?? 1;
      info.appear=prior?.appear ?? 1;
      info.initialMid=info.mid;
      info.initialRad=info.rad;
      if (prior && (info.orbit || info.swim)) {
        // Changing clothes (a veil, a building rune, a slumber) doesn't
        // change the path, current bank or camera target.
        for (const key of ['orbit','swim','bank','turn','glide','guideOffset','welcome']) info[key]=prior[key];
        holder.position.copy(prior.holder.position);
        holder.quaternion.copy(prior.holder.quaternion);
      }
      dirty=true;
      tags.add(u.id, holder, u.label, '', type);
      return info;
    }
    function releaseUnit(id) {
      const u=units[id];
      if (u.placeholders) st.scene.remove(...u.placeholders);
      st.scene.remove(u.holder); roots.splice(roots.indexOf(u.holder), 1);
      tags.remove(id); dirty=true; st.wake();
      st.retire(u.holder);
    }
    var tags = unitTags(st, canvas, o.tooltip);
    (o.units || []).forEach(placeUnit);

    function worldPos(info) { var v = new T.Vector3(); info.holder.getWorldPosition(v); return v; }
    // where the body is now, altitude and all (a flyer is wherever its circle has carried it this frame)
    function centerOf(info) { var v = worldPos(info); v.y += (info.mid || 0) * info.holder.scale.y; return v; }
    const rangeFor = u => clamp(u.rad*6.45,10.5,30);
    function portraitCenter(u) {
      const v=centerOf(u);
      // Aim between wing beats. A resting box puts the head of the Wyrm
      // well below the centre of the window during the downstroke.
      if (u.orbit) {
        if (u.type===1) v.y-=rangeFor(u)*.045;
        if (u.type===7) v.y-=rangeFor(u)*.017;
      }
      return v;
    }
    // the camera keeps a roaming flyer (or a swimmer) in the middle of the view while it is the chosen one: it is
    // carried along with it frame by frame, and eases in only for the first approach
    var follow = null, followAt = null, heading = null, tracking = null;
    var _tv = new T.Vector3();
    var pickBody = picker(st, function () { return roots.filter(root=>root.visible); });
    // On a small screen the ground ranks also need a fingertip's margin.
    var pick = function (ndc) {
      var id = pickBody(ndc);
      if (id != null) return id;
      if (quest && !selected && tags.goalAt(ndc)===quest) return quest;
      var near = [], touch = lightTier();
      for (var k in units) if (units[k].holder.visible && (touch || units[k].orbit || units[k].swim)) near.push({ id: k, at: centerOf(units[k]) });
      return nearPick(st, near, ndc);
    };
    var hoverRing = runeDisc(2.0, '#f6e7bf', 0.55, 1.6); hoverRing.visible = false; st.scene.add(hoverRing);
    hoverRing.renderOrder=3;
    const hoverWater = new T.Mesh(new T.RingGeometry(1.38,2,48),hoverRing.material);
    hoverWater.rotation.x=-Math.PI/2;
    hoverWater.visible=false;
    hoverWater.renderOrder=3;
    st.scene.add(hoverWater);
    lightLake(st, I.water, [dome.obj, selRing, hoverRing, swimRing, hoverWater]);
    var hovered = null;
    var unhover = hoverable(st, pick, function (id) { hovered = id; if (o.onHover) o.onHover(id); });
    const dawn=dawnRite(st,I,burst);
    let sceneTime=0;
    function move(u,t,dt) {
      const id=u.u.id;
      // With just one realm in view, the small figures can take more
      // space. Ease back to the portrait scale as the eye flies in.
      const target=realmView && !closeUp ? u.prominence : 1;
      if (u.emphasis!==target) {
        const k=st.motion.matches ? 1 : 1-Math.exp(-dt*8);
        u.emphasis=lerp(u.emphasis,target,k);
        if (Math.abs(u.emphasis-target)<.001) u.emphasis=target;
      }
      u.holder.scale.setScalar(u.emphasis*(u.spawn ?? 1));
      if (u.orbit) {
        var a = laneAngle(u.orbit,t,dt,st.motion.matches);
        // The first encounter is a shallow banking circle over the lake.
        // Hold this course through the first close-up. Unwinding the
        // phase offset while tracking can spin the camera half a turn.
        const guide = quest === id && !selected && !orbit.strayed();
        if (guide) {
          const turn=Math.PI/2-orbit.goal.az+Math.sin(t*.53)*.56;
          u.guideOffset=Math.atan2(Math.sin(turn-a),Math.cos(turn-a));
          u.welcome=1;
        } else if (u.welcome && follow !== id) {
          u.welcome=st.motion.matches ? 0 : u.welcome * Math.exp(-dt*.74);
        }
        let radius=u.orbit.r, height=u.orbit.y;
        if (u.welcome>.001) {
          a+=u.guideOffset*u.welcome;
          radius=lerp(radius,6.8,u.welcome);
          height=lerp(height,24.5,u.welcome);
        }
        u.holder.position.set(Math.cos(a)*radius,height+Math.sin(t*.7+u.orbit.ph)*.8,Math.sin(a)*radius);
        if (u.b.flying) {
          var a2 = a + .05;
          u.holder.lookAt(Math.cos(a2) * radius, u.holder.position.y, Math.sin(a2) * radius);
        }
      }
      if (u.rune) u.rune.rotation.z = t * 0.8;
      if (u.swim) {
        var sa = laneAngle(u.swim,t,dt,st.motion.matches);
        // The lowest row of arms parts the water. Leave the Siren's
        // barbel at the surface and the Wight's lantern clear of it.
        const draft=(u.type===11 ? -.17 : u.type===12 ? .105 : .21)+.05*Math.sin(t*1.4+u.swim.ph);
        u.holder.position.set(I.lake.x + Math.cos(sa) * u.swim.r, I.water.position.y+draft*u.holder.scale.y, I.lake.z + Math.sin(sa) * u.swim.r);
        u.holder.rotation.y = -sa;
      }
    }
    function prepareLanes() {
      if (!dirty) return;
      const fresh=spaceOrbits(units,I.lake,R);
      for (const id in units) {
        const u=units[id], [w,h]=span(u.type);
        const length=Math.max(w,h)*u.b.obj.scale.y;
        u.prominence=u.orbit ? clamp(6.9/length,1,1.72)
          : u.realm==='wilds' && u.type<14 ? clamp(6.5/length,1,1.56) : 1;
      }
      dirty=false;
      // A camera may be requested before the first frame, even when a
      // player opens a link straight to a moving creature.
      for (const u of fresh) move(u,sceneTime,0);
    }
    st.add(function (t, dt) {
      sceneTime=t;
      prepareLanes();
      wakes.wakeCount.value=0;
      for (const id in units) {
        const u=units[id];
        u.b.update(t);
        move(u,t,dt);
      }
      holdBirds.userData.update(t, dt, units);
      const flash = dome.mat.uniforms.flash;
      flash.value *= Math.pow(0.95, dt * 60);
      if (flash.value > .001) st.wake();
      else flash.value = 0;
      // The soft fill rises toward the eye in a close-up, so a beast backlit by the
      // sunset still has a face. Reuse the existing light to avoid new shader variants.
      portrait=lerp(portrait,Number(closeUp),st.motion.matches ? 1 : 1-Math.exp(-dt*6));
      keyBlend = lerp(keyBlend, closeUp ? 1 : .63, st.motion.matches ? 1 : 1 - Math.exp(-dt * 5));
      st.camera.getWorldDirection(eye).multiplyScalar(-60);
      eye.y += 28;
      fill.position.copy(restingFill).lerp(eye, keyBlend);
      fill.color.copy(fillColor).lerp(closeColor, keyBlend);
      // When the camera orbits into the sun's own light, the two sources
      // combine on pale feathers. Ease off the fill and reserve bloom for
      // the brightest glints, keeping the darker eye markings intact.
      const alignment=md.sunV.dot(fill.position)/fill.position.length();
      const daylight=clamp((alignment+.22)/1.13,0,1);
      fill.intensity = lerp(md.fillI,2.55,keyBlend)*(1-.68*daylight*daylight*portrait);
      dawn.frame(dt,fill);
      for (const id in units) {
        const u=units[id];
        if (u.b.attend && !u.orbit && u.holder.visible) dawn.watch(u,units,t,dt);
      }
      st.bloom.threshold=md.bloomT+.46*portrait;
      st.bloom.strength=md.bloom*(1-.44*portrait);
      const highlighted = selected || quest;
      const watchingRealm=realmView && realmAngle && realmAngle.az===orbit.goal.az &&
        realmAngle.el===orbit.goal.el && realmAngle.dist===orbit.goal.dist;
      if (!skyWindow && (fullSky.w!==canvas.clientWidth || fullSky.h!==canvas.clientHeight)) {
        fullSky.w=canvas.clientWidth;
        fullSky.ch=fullSky.h=canvas.clientHeight;
        fitHold();
      }
      const opening=skyWindow || (fullSky.w && fullSky.h ? fullSky : null);
      const protect=steer(units,units[highlighted],closeUp,dt,!closeUp && orbit.strayed() && !watchingRealm ? null : opening,realmView);
      // The follow camera can make a distant treetop look like part of a
      // moving crest. Leave the decorative layer out for the whole portrait
      // so it never pops in and out on a turn.
      for (const island of horizon) island.g.visible=!protect;
      holdBirds.visible=!protect;
      const hu=hovered && units[hovered];
      const hovering=!!hu && hu.holder.visible && hovered!==highlighted;
      hoverRing.visible=hovering && !hu.swim;
      hoverWater.visible=hovering && !!hu.swim;
      if (hovering) {
        const ring=hu.swim ? hoverWater : hoverRing;
        ring.scale.setScalar(clamp(hu.rad*.43,.5,1.12)*hu.holder.scale.y);
        ring.position.copy(hu.holder.position);
        ring.position.y=hu.swim ? I.water.position.y+.035 : hu.holder.position.y+(hu.orbit ? -1.6 : .15);
        ring.rotation.z=-t*.8;
        ring.material.opacity=hu.swim ? .3 : .45+.15*Math.sin(t*4);
      }
      clearingsInView.length=0;
      for (const id in units) {
        const info = units[id];
        // Ranks newly revealed by the chips take shape when the camera
        // clears the previous realm. Reserve their full space throughout.
        if (info.holder.visible && info.appear<1) {
          info.appear=st.motion.matches ? 1 : Math.min(1,info.appear+dt/.64);
          info.holder.scale.multiplyScalar(Math.max(.001,smooth(.33,1,info.appear)));
          if (info.appear<=.33) info.holder.visible=false;
        }
        // In a realm view each ground figure should be easy to find.
        // Trim only the branches crossing those particular sight lines.
        if (realmView && !closeUp && info.holder.visible && !info.orbit && !info.swim) {
          const sample=info.sight ||= {center:new T.Vector3()};
          const size=info.holder.scale.y;
          sample.center.copy(info.holder.position);
          sample.center.y+=info.mid*size;
          sample.radius=Math.min(2.15,info.rad*.44*size);
          clearingsInView.push(sample);
        }
        if (info.placeholders) for (const m of info.placeholders) m.visible = !info.holder.visible;
        if (info.swim && info.holder.visible && wakes.wakeCount.value<wakes.wakeAt.value.length) {
          const p=info.holder.position;
          // Keep the first wave outside the torso as the subject grows.
          wakes.wakeAt.value[wakes.wakeCount.value++].set(p.x-I.lake.x,p.z-I.lake.z,clamp(info.rad*.54,.6,1.39));
        }
      }
      const subject=protect && units[selected];
      sight(st.camera.position, subject ? centerOf(subject) : null, subject ? subject.rad*.58 : 0, clearingsInView);
      const chosen=units[highlighted]?.holder.visible && units[highlighted];
      swimRing.visible=!!chosen?.swim;
      selRing.visible=!!chosen && !chosen.swim;
      if (chosen) {
        const p=worldPos(chosen), ring=chosen.swim ? swimRing : selRing;
        // The overview beacon becomes a finer inscription as we
        // approach. Keep a swimmer's outer band inside the shoreline.
        const beacon=chosen.swim ? .34 : selected ? .7 : .72+.25*Math.sin(t*4);
        const quiet=chosen.swim || chosen.orbit ? 0 : chosen.type>=14 ? .19 : .28;
        const wide=selected ? clamp(chosen.rad*.48,.61,1.32) : 1.4;
        const fine=clamp(chosen.rad*(chosen.swim ? .4 : chosen.orbit ? .27 : .31),.44,1.32);
        const size=lerp(wide,fine,portrait);
        ring.material.opacity=lerp(beacon,quiet,portrait);
        if (ring.material.opacity<.005) ring.visible=false;
        ring.scale.setScalar(chosen.swim ? Math.min(size,(I.lake.r-chosen.swim.r)*.44) : size);
        ring.position.set(p.x,chosen.swim ? I.water.position.y+.03 : p.y+(chosen.orbit ? -1.8 : .15),p.z);
        ring.rotation.z = t*.5;
      }
      if (follow && units[follow]) {
        const u = units[follow], fc = portraitCenter(u);
        if (followAt) orbit.shift(fc.clone().sub(followAt));
        followAt = fc;
        // Keep a three-quarter view as the creature turns. A manual drag
        // releases its heading, leaving the camera at the player's angle.
        if (tracking === orbit.goal.az) {
          const dir=u.holder.getWorldDirection(_tv);
          const yaw=Math.atan2(dir.x,dir.z);
          orbit.goal.az += Math.atan2(Math.sin(yaw-heading),Math.cos(yaw-heading));
          heading=yaw;
          tracking=orbit.goal.az;
        } else tracking=null;
      }
      else followAt = null;
    });

    // Only the chosen one and the thing under the pointer need labels during a close-up.
    st.add(function () { tags.light([selected || quest, hovered]); tags.frame(closeUp,null,hovered,!!realmView, selected ? null : quest); });
    var ctl = {
      setWard: function (v) {
        const power = dome.mat.uniforms.power;
        v = clamp(v, 0, 1.4);
        if (power.value !== v) { power.value = v; st.wake(); }
      },
      // centre the view on the open space between the screen's panels: shift the lens by (dx, dy) pixels, and
      // stand back by `fit` when that space is narrow
      frame: function (dx, dy, fit, gap) {
        tags.window(gap);
        skyWindow = gap;
        lens.set(dx, dy || 0);
        // Frame the full flight corridor with extra depth for the near shore.
        windowFit = gap ? Math.max(1,
          (46 * gap.ch / (.689 * gap.w) + 17) / overviewDistance,
          (48 * gap.ch / (.689 * gap.h) + 12) / overviewDistance) : 1;
        panelFit = fit || 1;
        fitHold();
      },
      select: function (id) {
        st.wake();
        selected = id && units[id] ? id : null;
        if (selected && !inRealm(units[selected],realmView)) realmView=null;
        closeUp = selRing.visible = !!selected;
        fitHold();
        follow = null; followAt = null;
        if (!selected) return;
        prepareLanes();
        var u = units[selected], near = rangeFor(u);
        u.appear=1;
        // A profile where the creature looks back into the open sky.
        var facing;
        if (!u.orbit || u.b.flying) {
          var dir = u.holder.getWorldDirection(_tv);
          heading = Math.atan2(dir.x, dir.z);
          facing = heading + (u.orbit ? flightPortrait[u.type]?.angle ?? .78 : u.swim ? .70 : .39);
          facing += Math.round((orbit.goal.az - facing) / TAU) * TAU;
        }
        var center = portraitCenter(u);
        if (!u.orbit && !u.swim) center.y=u.holder.position.y+u.mid;
        orbit.to(center, near, u.orbit ? .2 : u.swim ? .555 : .48, facing);
        tracking = facing;
        if (u.orbit || u.swim) { follow = selected; followAt = center; }
      },
      focus: function (realm) {
        // Start from the clear angle, even when changing realm directly
        // from a creature's portrait. Hallows include works in orbit.
        const map = {
          starfall:[0,21.25,0,84,.32],
          skies:[0,14,0,73,.36],
          wilds:[0,2.6,0,74,.74],
          deeps:[I.lake.x,-.3,I.lake.z,28,.74],
          hallows:[0,10.5,0,overviewDistance,.65]
        };
        const view=map[realm];
        realmView=view ? realm : null;
        closeUp=false; fitHold(); follow=null;
        orbit.home();
        if (view) {
          const [x,y,z,dist,el]=view;
          const az=orbit.goal.az+(realm==='wilds' ? (tallH ? .35 : -.6) : 0);
          orbit.to(new T.Vector3(x,y,z),dist,el,az);
          realmAngle={...orbit.goal};
        }
      },
      /** The whole isle again, as it opened (and no longer following anything). */
      home: function () { realmView=null; closeUp = false; follow = null; fitHold(); orbit.home(); },
      setIsle(id) { if (I.setMeadow(meadowOf(id))) st.wake(); },
      sync: function (list, quiet) {
        var want = {}, prior = selected, wasClose = closeUp;
        const oldQuest = quest;
        quest = null;
        list.forEach(function (u) { want[u.id] = u; if (u.quest) quest = u.id; });
        if (quest !== oldQuest) st.wake();
        Object.keys(units).forEach(function (id) {
          var w = want[id], cur = units[id];
          var key = w ? unitKey(w) : null;
          if (!w) ctl.remove(id, quiet);
          else if (key !== cur.key) {
            if (+w.type===cur.type && (w.realm||K.REALM[cur.type])===cur.realm && w.plot===cur.u.plot) {
              // Keep the roster entry in place. Its order determines its
              // lane, and the player may be following this exact creature.
              releaseUnit(id);
              placeUnit(w);
            } else {
              ctl.remove(id, true);
              ctl.add(w, true);
              // The new realm has to make room in the sky or lake.
              // Reserve the full silhouette while it comes into view.
              units[id].appear=0;
            }
          }
        });
        list.forEach(function (u) { if (!units[u.id]) ctl.add(u, quiet); });
        prepareLanes();
        // An upgrade or a change of realm can replace the model behind the open card.
        if (prior && !selected && units[prior]) {
          if (wasClose) ctl.select(prior);
          else { selected = prior; selRing.visible = true; }
        }
      },
      has: function (id) { return !!units[id]; },
      /** For the proving ground: where a unit stands, and what the scene holds. */
      where: function (id) { return units[id] ? worldPos(units[id]).toArray() : null; },
      census: function () {
        const ids=Object.keys(units);
        const settled=orbit.settled() && (closeUp || ids.every(id=>units[id].appear===1 || !inRealm(units[id],realmView)));
        return { units: ids, roots: roots.length, tags: tags.count(), selected: selected, follow: follow, strayed: orbit.strayed(), settled, ward: dome.mat.uniforms.power.value };
      },
      add: function (u, quiet) {
        var info = placeUnit(u);
        st.wake();
        if (quiet || st.motion.matches) return u.id;
        const disc = runeDisc(3.5, '#e8c872', 1, 2.6);
        st.scene.add(disc);
        let t0;
        info.spawn=.01;
        var f = st.add(function () {
          // Wait until every newcomer has a real lane. The summoning
          // circle travels with its swimmer or flyer as it takes shape.
          const done=st.motion.matches || units[u.id]!==info;
          const p=info.holder.position;
          if (!done && t0==null) {
            t0=performance.now();
            burst(p, { color: 0xe8c872, count: 160, speed: 7, up: true, grav: -3, swirl: 2, ring: 1.5 });
            burst(p, { color: 0x9ff4ff, count: 80, speed: 3, up: true, grav: 2 });
          }
          disc.position.set(p.x,p.y+.2,p.z);
          disc.visible=info.holder.visible;
          var k = done ? 1 : (performance.now() - t0) / 1600;
          disc.rotation.z = 4.8 * k; disc.scale.setScalar(1 + k * 0.6); disc.material.opacity = 1 - k;
          // The seal writes itself before the beast rises into its lane.
          info.spawn=.01+.99*smooth(.055,.61,k);
          if (k >= 1) { st.scene.remove(disc); releaseModel(disc); st.remove(f); }
        });
        return u.id;
      },
      remove: function (id, quiet) {
        var u = units[id]; if (!u) return;
        var p = worldPos(u);
        if (!quiet) burst(p, { color: 0xff7a4d, count: 120, speed: 6 });
        releaseUnit(id); delete units[id];
        if (selected === id) ctl.select(null);
      },
      rite: function (kind) {
        var find = function (type) { for (var id in units) if (units[id].type === type) return worldPos(units[id]); return new T.Vector3(0, 2, 0); };
        if (kind === 'delve') { var p = find(14); burst(p.add(new T.Vector3(0, 1, 0)), { color: 0xffc85a, count: 140, speed: 6, up: true, grav: -6 }); }
        else if (kind === 'brew') dawn.start(find(15));
        else if (kind === 'tithe') { burst(new T.Vector3(0, 4, 0), { color: 0xe8c872, count: 260, speed: 10, up: true, grav: 6, spread: 0.15, life: 2.6, size: 0.8 }); }
        else if (kind === 'ward') { dome.mat.uniforms.flash.value = 1.2; st.wake(); }
        else if (kind === 'seek') { burst(new T.Vector3(0, 6, 0), { color: 0xc9a0ff, count: 220, speed: 12, grav: 0, life: 2 }); }
      },
      dispose: function () { unhover(); orbit.dispose(); tags.dispose(); st.dispose(); }
    };
    return ctl;
  };

  function mergeGeo(list) { return list.length === 1 ? list[0] : mergeGeometriesSafe(list); }
  function mergeGeometriesSafe(list) { return BufferGeometryUtils.mergeGeometries(list); }

  /* ---- The Summoning Circle: one beast on the dais ---- */
  K.circle = function (canvas, o) {
    o = o || {};
    var md = mood('circle');
    var st = Stage(canvas, { mood: md, fov: 38, portrait:true });
    sky(st, md); cloudSea(st, md, { near: 120, far: 900 });
    var lighting = lights(st, md, { span: 20 });
    // A soft warm light travels with the viewer. The beast stays legible against the
    // moonlit clouds and the braziers can glow without seven extra lights per fragment.
    lighting.fill.color.set(0xffddbb); lighting.fill.intensity = 2.84;
    lighting.hemi.intensity = 1.38;
    cloudscape(st, { seed: 23, mid: 10, midR0: 70, midR1: 260, midY: 4, midYR: 18, midS: 26, midSR: 40 });
    const { disc, inner, lanterns } = summoningCircle(st);
    var I = isle({ radius: 10, seed: 3, rings: 16, segs: 48, under: 12, hills: 0.4, depth: 13 }); I.group.position.y = -1.6;
    dressIsle(I, { trees: 0, bushes: 10, grass: 160, rocks: 4, flowers: 60, glowcaps: 6, seed: 9, avoid: [{ x: 0, z: 0, r: 8.4 }] });
    st.scene.add(I.group); st.add(I.update);
    motes(st, { count: 180, box: 28, h: 16, y: 0, color: 0xc9a0ff });
    shootingStars(st, { seed: 13, every: 7 });
    var burst = Bursts(st);
    // a tall phone screen sees less across: stand further back so the whole beast fits
    var tallC = canvas.clientWidth / Math.max(1, canvas.clientHeight) < 0.9;
    const az = .9;
    let gaze=false, approach=0, focus=0, fitFace=1, head=null, adjusting=0;
    const centre=new T.Vector3(), eyeAim=new T.Vector3(), pupil=new T.Vector3();
    const poseCamera=new T.Camera();
    function meet(on, immediate=false) {
      gaze = !!(on && head);
      if (immediate || still.matches) approach=+gaze;
      o.onGaze?.(gaze);
      st.wake();
    }
    function steerCamera() {
      adjusting=.24;
      if (gaze) meet(false);
    }
    var orbit = Orbit(st, { dist: 31, el: 0.29, az, target: new T.Vector3(0, 3.6, 0), min: 10, max: 70, maxFit: 3, onMoved: o.onView, onControl: steerCamera });
    orbit.fit(tallC ? 44 / 31 : 1);
    var lens = Lens(st);
    var cur = null, currentType, modelScale, reveal = 1, holder = new T.Group(); st.scene.add(holder);
    var still = st.motion;
    st.studio = holder;
    var pillar = new T.Mesh(new T.CylinderGeometry(2.4, 2.4, 40, 32, 1, true), new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
      uniforms: { level: { value: 0 }, time: U.uTime },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float level; uniform float time; varying vec2 vUv; void main(){ float streak = 0.55 + 0.45 * sin(vUv.x * 60.0 + time * 4.0) * sin(vUv.x * 23.0 - time * 3.0); float fade = pow(max(0.,1.0 - vUv.y), 1.6) * smoothstep(0.0, 0.04, vUv.y); float a = level * fade * streak * 0.55; gl_FragColor = vec4(vec3(1.6, 1.25, 0.6) * a, a); }'
    }));
    // The far cloud bank draws at 2. The column is only metres away.
    pillar.renderOrder = 3;
    pillar.position.y = 20;
    st.scene.add(pillar);
    var wave = new T.Mesh(new T.RingGeometry(0.92, 1.0, 96), new T.MeshBasicMaterial({ color: new T.Color(1.8, 1.4, 0.7), transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
    wave.rotation.x = -Math.PI / 2; wave.position.y = 0.52; st.scene.add(wave);
    var waveK = 1;
    var flash = 0;
    // Scale, base height, turn toward the viewer and contact shadow width.
    // Each pose is chosen for the silhouette through the portrait window. A
    // parent carries the turn so the creature keeps its independent motion.
    const pose = {
      1: [.89, 4.89, az - flightPortrait[1].angle, 8],
      2: [1.04, 4.2, .23, 8],
      3: [1.99, 4.24, -.18, 4.2],
      4: [1.06, 3.94, .09, 6.8],
      5: [1.64, 4.91, az - flightPortrait[5].angle, 6],
      6: [1.79, 4.91, az - flightPortrait[6].angle, 5.8],
      7: [1.54, 5.12, az - flightPortrait[7].angle, 6],
      8: [1.14, .465, .39, 7],
      9: [1.79, .465, .34, 8.4],
      10:[2.38, .465, .19, 4],
      11:[1.26, 2.47, .32, 7],
      12:[1.23, 3.33, .08, 6],
      13:[1.64, 2.09, .27, 4],
      14:[1.55, .49, .46, 9],
      15:[1.89, .45, .27, 7],
      16:[1.46, 4.14, .1, 3.4],
      17:[1.65, 4.1, .42, 6],
      18:[1.54, .46, .52, 9.7],
      19:[1.12, .45, .21, 6],
      20:[1.66, .45, .33, 8.7],
      21:[1.25, .45, .29, 5],
      22:[.51, .46, .44, 7]
    };
    const shade = new T.Mesh(new T.PlaneGeometry(1,1), new T.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { strength: { value: .65 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'varying vec2 vUv; uniform float strength; void main(){ float r=length(vUv-0.5); gl_FragColor=vec4(.023,.011,.08,strength*(1.0-smoothstep(.05,.5,r))); }'
    }));
    shade.rotation.x=-Math.PI/2; shade.position.y=.496; shade.renderOrder=2;
    st.scene.add(shade);
    let yaw=0, flight, opened;
    function show(type) {
      if (+type === currentType) return;
      flight = flightPortrait[+type];
      opened = null;
      var next = beast(type, flight && { phase: flight.phase });
      if (cur) { holder.remove(cur.obj); st.retire(cur.obj); }
      cur = next; currentType = +type; reveal = 1;
      head = cur.obj.getObjectByName('Wyrm · head');
      meet(false,true);
      pillar.visible=wave.visible=false;
      waveK=1; flash=0;
      const [scale, base, turn, width] = pose[currentType] || [1, .45, 0, 5];
      modelScale=scale;
      shade.scale.set(width, width, 1);
      shade.material.uniforms.strength.value = base < 1 ? .84 : .42;
      holder.rotation.y=yaw=turn;
      cur.obj.scale.setScalar(modelScale);
      cur.obj.position.y=base;
      if (flight) {
        // Balance the long tail over the dais and lift the far wing clear
        // of the Elder's swept horns on the opening beat.
        cur.obj.position.z = flight.lead ?? 0;
        cur.obj.rotation.z = flight.bank ?? 0;
      }
      holder.add(cur.obj);
      st.wake();
    }
    show(o.type || 1);
    st.add(function (t, dt) {
      // Paging through the book should also catch the raised wings when
      // the clock is paused for reduced motion.
      const age = flight ? t - (opened ??= t) : t;
      if (cur) cur.update(age);
      adjusting=Math.max(0,adjusting-dt);
      if (reveal < 1) {
        reveal = still.matches ? 1 : Math.min(1, reveal + dt / 1.2);
        // A beat for the circle to kindle, then a quick rise and settle.
        // Leave the camera under the player's control throughout.
        const rise=smooth(.075,.64,reveal);
        const settle=smooth(.56,1,reveal);
        cur.obj.scale.setScalar(modelScale * (.02 + rise*1.015 - settle*.035));
      }
      // Keep the portrait in a small arc while idle. Once the player turns the camera,
      // hold the pose so they can inspect a detail without chasing a spinning model.
      if (!still.matches && !orbit.strayed()) holder.rotation.y = yaw + (flight?.drift ?? .091) * Math.sin(age * .38);
      // The orbit provides the wide pose every frame. Blend toward a
      // second pose in the animated skull's coordinates, without accumulating
      // motion or changing the player's saved orbit.
      const cam=st.camera;
      approach = still.matches ? +gaze : clamp(approach + (gaze ? dt/1.04 : -dt/.42),0,1);
      const close=smooth(0,1,approach);
      if (head && close>0) {
        head.updateWorldMatrix(true,false);
        centre.set(0,.15,.29).applyMatrix4(head.matrixWorld);
        eyeAim.set(3.52,.85,3.95).applyMatrix4(head.matrixWorld);
        poseCamera.position.lerpVectors(centre,eyeAim,fitFace*.61);
        poseCamera.lookAt(centre);
        cam.position.lerp(poseCamera.position,close);
        cam.quaternion.slerp(poseCamera.quaternion,close);
      }
      cam.updateMatrixWorld();
      if (head) {
        pupil.set(.467,.151,.536);
        head.localToWorld(pupil);
      } else pupil.copy(cur.obj.position);
      const distance=-pupil.applyMatrix4(cam.matrixWorldInverse).z;
      const steady=!adjusting && orbit.settled() && reveal>=1 && !still.matches;
      focus=lerp(focus,steady ? .44+.56*close : 0,1-Math.exp(-dt*8));
      st.focus(distance+lerp(4.4,1.18,close),still.matches ? 0 : focus);
      const eye=cam.position;
      lighting.fill.position.set(eye.x - eye.z * .55, eye.y + 14, eye.z + eye.x * .55);
      lighting.fill.color.set(0xffddbb).lerp(lighting.hemi.color,close*.36);
      lighting.fill.intensity=2.84+.54*close;
      disc.rotation.z = t * 0.1; inner.rotation.z = -t * 0.25;
      flash = Math.max(0, flash - dt * 0.6);
      lanterns(t,close,flash);
      pillar.visible = flash > 0;
      pillar.material.uniforms.level.value = flash;
      disc.material.opacity = .34 + flash * .66;
      waveK = still.matches ? 1 : Math.min(1, waveK + dt * 0.9);
      if (flash > 0) st.wake();
      wave.visible = waveK < 1;
      const crest=smooth(.08,1,waveK);
      wave.scale.setScalar(1 + crest * 9);
      wave.material.opacity = (1 - crest) * .84;
    });
    return {
      show: show,
      /** Centre the dais in the open sky between the panels, standing back by `fit` when that sky is narrow. */
      frame: function (dx, dy, fit, face) {
        fitFace=face || Math.max(1,1.65/st.camera.aspect);
        lens.set(dx, dy || 0);
        var aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
        // Start the approach outside the full wingspan, including after
        // the player turns the phone or opens a shorter trial window.
        orbit.fit(Math.max(fit || 1, 0.66 / aspect), !!flight);
      },
      home: function () { meet(false); orbit.home(); },
      gaze: function (on) {
        if (on) { reveal=1; cur.obj.scale.setScalar(modelScale); flash=0; waveK=1; }
        meet(on);
      },
      summon: function (type) {
        meet(false,true);
        if (type) show(type);
        flash = 1.0; waveK = 0; st.wake();
        if (still.matches) { waveK = 1; flash = 0.25; return; }
        reveal = 0;
        burst(new T.Vector3(0, 0.6, 0), { color: 0xe8c872, count: 180, speed: 9, up: true, grav: -2, swirl: 3, ring: 3, i: 1.6, size: 0.45 });
        burst(new T.Vector3(0, 3, 0), { color: 0x5fd3b5, count: 90, speed: 5, grav: 1, i: 1.5, size: 0.4 });
      },
      dispose: function () { orbit.dispose(); st.dispose(); }
    };
  };
  /* ---- The Sky Atlas: every warden's isle ---- */
  K.atlas = function (canvas, o) {
    o = o || {};
    var md = mood('atlas');
    var st = Stage(canvas, { mood: md, fov: 42, keepStyles: true });
    sky(st, md); cloudSea(st, md, { near: 500, far: 2600, scale: 0.005, y: -240 });
    const sunlight=lights(st, md, { span: 60 });
    // Shadow texels belong to the inspected isle, not to a sixty-unit
    // square of empty sky at the origin.
    const sun=sunlight.key, shade=sun.shadow;
    shade.mapSize.setScalar(st.light ? 512 : 1024);
    shade.normalBias=.006;
    shade.bias=-.00028;
    sunlight.fill.intensity=1.96;
    st.bloom.threshold=.99;
    cloudscape(st, { seed: 31, y: -240, far: 40, farR: 2200, mid: 22, midR0: 160, midR1: 900, midY: 20, midYR: 140, midS: 60, midSR: 110 });
    var covens = o.covens || [];
    var cols = o.colors || {};
    var burst = Bursts(st);
    var hubs = {};
    covens.forEach(function (c, i) {
      var a = i / covens.length * TAU + 0.3, d = i === 0 ? 0 : 300;
      var pos = new T.Vector3(Math.cos(a) * d, (i % 2) * 24 - 12, Math.sin(a) * d);
      var col = cols[c] || 0xe8c872;
      var cr = crystal(col, 4.5, i + 7); cr.position.copy(pos); st.scene.add(cr);
      // a beacon for the coven, but soft enough that its crystal still reads up close
      var gl = glowSprite(col, 30, 0.32, 1.5); gl.position.copy(pos).add(new T.Vector3(0, 5, 0)); st.scene.add(gl);
      cr.traverse(function (m) { if (m.isSprite) m.material.opacity *= 0.5; });
      var ring = runeDisc(12, '#' + new T.Color(col).getHexString(), 0.55, 2.2); ring.position.copy(pos); st.scene.add(ring);
      hubs[c] = { pos: pos, cr: cr, ring: ring, gl: gl };
    });
    const shapes = meadows.map(miniature);
    var isles = [], perCoven = {}, linePos = [], lineCol = [];
    (o.isles || []).forEach(function (w) { perCoven[w.coven] = (perCoven[w.coven] || 0) + 1; });
    (o.isles || []).forEach(function (w, idx) {
      var h = hashStr(w.id), r = rng(h);
      var hub = hubs[w.coven] || { pos: new T.Vector3() };
      var spread = 30 + Math.sqrt(perCoven[w.coven] || 1) * 7;
      var p = chartPosition(hub.pos, spread, r, isles);
      var scale = 0.8 + r() * 0.5;
      var sh = shapes[hashStr(w.planetId || w.id) % shapes.length];
      var c = cols[w.coven] || 0xe8c872;
      var rec = { p, w, planetId:w.planetId, scale, ry: r() * TAU, ph: r() * 10, shape: sh, slot: sh.list.length, idx: idx, color: new T.Color(c).lerp(new T.Color(0xffb866), 0.55), ore: 0 };
      rec.anchor=p;
      sh.list.push(rec); isles.push(rec);
      linePos.push(p.x, p.y - 1, p.z, hub.pos.x, hub.pos.y, hub.pos.z);
      var lc = new T.Color(c);
      const density=Math.min(1,Math.sqrt(10/perCoven[w.coven]));
      lineCol.push(lc.r*density,lc.g*density,lc.b*density,0,0,0);
    });
    const chartAmount={value:1};
    var landM = chartMaterial({vc:true,glow:true,r:.9,rim:1.3},chartAmount), meshes = [];
    // An island can be replaced while the chart is open. Keep one slot
    // available per warden in every meadow, sending just the used ranges.
    const terrain=[];
    function plant(sh) {
      if (!sh.list.length || sh.mesh) return;
      var im = new T.InstancedMesh(sh.geo, landM, isles.length);
      im.count=sh.list.length;
      im.instanceMatrix.setUsage(T.DynamicDrawUsage);
      im.userData.picks = sh.list.map(function (r) { return r.idx; });
      im.castShadow = false; im.receiveShadow = false;
      st.scene.add(im); meshes.push(im); terrain.push(im); sh.mesh = im;
    }
    shapes.forEach(plant);
    // Only height changes. Bake the rotation and scale of each distant island once.
    var m4 = new T.Matrix4(), q4 = new T.Quaternion(), up = new T.Vector3(0, 1, 0), sv = new T.Vector3();
    let selected = -1, ride = null, focused = null, detail=null, ridingWyrm=null, preview=false;
    let indicated=null;
    const figures=chartFigures(st,isles,meshes,chartAmount);
    const scouting=scoutModels(st,beast);
    function place(s) {
      s.s = s.w.you ? 1.92 : s.scale*1.24;
      s.chartSize=s.s*(1+Math.min(.52,7/(perCoven[s.w.coven]||1)));
      m4.compose(s.p, q4.setFromAxisAngle(up, s.ry), sv.setScalar(s.idx===selected || s.excluded || s.covered ? .0001 : s.chartSize));
      s.shape.mesh.setMatrixAt(s.slot, m4);
      s.shape.mesh.boundingSphere = null;
      figures.changed();
    }
    function replant(s) {
      const next=shapes[hashStr(s.planetId || s.w.id)%shapes.length], old=s.shape;
      if (next===old) return;
      // Move the final resident into the gap. Its position in the sky,
      // list index and selection remain unchanged.
      const last=old.list.pop();
      old.mesh.userData.picks.pop();
      old.mesh.count=old.list.length;
      if (last!==s) {
        last.slot=s.slot;
        old.list[last.slot]=last;
        old.mesh.userData.picks[last.slot]=last.idx;
        place(last);
      }
      s.shape=next;
      s.slot=next.list.length;
      next.list.push(s);
      plant(next);
      next.mesh.count=next.list.length;
      next.mesh.userData.picks[s.slot]=s.idx;
      place(s);
    }
    isles.forEach(s=>{place(s); figures.load(s,s.w.units ?? null);});
    // beacons above every isle, one draw
    var bn = isles.length, bpos = new Float32Array(bn * 3), bcol = new Float32Array(bn * 3), bsz = new Float32Array(bn);
    var homeColor = new T.Color(0xffe7a0), oreColor = new T.Color(0xffa040);
    function paintBeacons() {
      for (var i = 0; i < bn; i++) {
        var s = isles[i], rich = !s.w.you && s.ore > 0;
        var c = s.w.you ? homeColor : rich ? oreColor : s.color;
        var k = rich ? 1.25 + Math.min(1.5, Math.log10(1 + s.ore) * 0.9) : 1;
        bcol[i * 3] = c.r; bcol[i * 3 + 1] = c.g; bcol[i * 3 + 2] = c.b;
        bsz[i] = i===selected || s.excluded ? 0 : (s.w.you ? 10 : rich ? 6 : 3) * k * s.chartSize;
      }
    }
    paintBeacons();
    var bgeo = new T.BufferGeometry(); bgeo.setAttribute('position', new T.BufferAttribute(bpos, 3)); bgeo.setAttribute('color', new T.BufferAttribute(bcol, 3)); bgeo.setAttribute('sz', new T.BufferAttribute(bsz, 1));
    var bmat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      uniforms: { time: U.uTime, pr: st.pixelRatio, amount: chartAmount },
      vertexShader: `attribute vec3 color; attribute float sz; uniform float pr; uniform float time;
        varying vec3 vC;
        void main(){
          vC = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = min(sz * pr * 176.0 / -mv.z * (0.9 + 0.1 * sin(time * 2.0 + position.x)), 48.0 * pr);
          // A nominal zero size may be clamped to a bright single pixel.
          gl_Position = sz>0. ? projectionMatrix * mv : vec4(2.,2.,2.,1.);
        }`,
      fragmentShader: 'uniform float amount; varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5); float halo = exp(-d * d * 16.0) * 0.42 * (1.0 - smoothstep(0.3, 0.5, d)); float core = exp(-d * d * 170.0) * 1.9; vec3 c = vC * halo * 1.6 + mix(vC, vec3(1.0, 0.96, 0.86), 0.5) * core * 2.0; gl_FragColor = vec4(c, (halo + core)*amount); }'
    });
    var beacons = new T.Points(bgeo, bmat); beacons.frustumCulled = false; st.scene.add(beacons);
    var lg = new T.BufferGeometry();
    lg.setAttribute('position', new T.Float32BufferAttribute(linePos, 3));
    lg.setAttribute('color', new T.Float32BufferAttribute(lineCol, 3));
    var leys = new T.LineSegments(lg, new T.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.38, blending: T.AdditiveBlending, depthWrite: false }));
    st.scene.add(leys);
    motes(st, { count: 900, box: 620, h: 110, y: -55, color: 0xc9b8ff, size: 16 });
    shootingStars(st, { seed: 41, every: 5, dist: 2400, len: 260 });
    var sel = runeDisc(5, '#e8c872', .36, 1.25); sel.visible = false; st.scene.add(sel);
    var beam = new T.Mesh(new T.CylinderGeometry(0.45, 0.45, 120, 24, 1, true), G(0xe8c872, { t: true, o: 0.12, add: true, ds: true, i: 2 })); beam.visible = false; st.scene.add(beam);
    // A unit is a small target at chart scale. Pick the island beneath it
    // without raycasting several thousand tiny wing and rooftop meshes.
    const marker=new T.Vector3();
    function pick(ndc) {
      const w=canvas.clientWidth, h=canvas.clientHeight;
      let best=Infinity, idx=null;
      for (const s of isles) {
        if (s.idx!==selected && (chartAmount.value<.5 || s.excluded || s.covered)) continue;
        marker.copy(s.p); marker.y=s.y ?? s.p.y;
        const depth=marker.distanceTo(st.camera.position);
        marker.project(st.camera);
        if (marker.z< -1 || marker.z>1) continue;
        const d=.5*Math.hypot((marker.x-ndc.x)*w,(marker.y-ndc.y)*h);
        const hit=Math.max(st.light ? 22 : 12, 3.65*s.chartSize*h/depth);
        if (d<hit && d<best) { idx=s.idx; best=d; }
      }
      return idx;
    }
    // Resolve a moving silhouette when the fingertip lands. A new survey
    // or a switch of islands can invalidate that target before release.
    function press(ndc) {
      if (ride) return {ride};
      const id=!preview && o.onFigure && detail?.pick(ndc,st.camera,canvas.clientWidth,canvas.clientHeight,st.light);
      return {id, i:id ? null : pick(ndc), selected, preview, focused, detail};
    }
    function tap(ndc,hit) {
      if (hit?.ride && hit.ride===ride) { skipRide(); return; }
      if (!hit || hit.selected!==selected || hit.detail!==detail || hit.preview!==preview || hit.focused!==focused) return;
      const {id,i}=hit;
      if (preview) { if (i===selected) o.onPick?.(selected); return; }
      if (id && !detail.figure(id)) return;
      if (id || focused) { o.onFigure?.(id && id!==focused ? id : null); return; }
      if (i!=null && i!==selected && o.onPick) o.onPick(i);
    }
    const hoverTarget=ndc=>{
      if (ride) return null;
      if (preview) return pick(ndc);
      const id=detail?.pick(ndc,st.camera,canvas.clientWidth,canvas.clientHeight,false);
      return id ?? pick(ndc);
    };
    var unhover = hoverable(st, hoverTarget, function (hit) {
      if (typeof hit==='string') o.onHover?.(selected,hit);
      else o.onHover?.(hit);
    });
    var orbit = Orbit(st, { dist: 185, el: 0.59, az: 0.3, target: new T.Vector3(0, 0, 0), min: 1.12, max: 1200, ease:6.75, onMoved: o.onView, onPress:press, onTap: tap, onControl:skipRide });
    var lens = Lens(st);
    // The camera sees one detailed province. The chart keeps all others
    // instanced and trades the province back for its tokens on departure.
    let mapDx=0, mapDy=0, rich=[], mapFit=1, gapW=0, gapH=0;
    const point=new T.Vector3(), keyLight=new T.Vector3();
    function leaveIsland() {
      if (!detail) return;
      st.scene.remove(detail.group); st.retire(detail.group,true); detail=null;
    }
    function inspectIsland(s, replace=false) {
      if (replace || !detail) {
        const next=detailedIsland(st,s,beast,detail,scouting);
        leaveIsland();
        detail=next;
        st.scene.add(detail.group);
        st.prepare(detail.group);
      }
      detail.group.scale.setScalar(s.s*2.6/15);
      detail.group.position.copy(s.p);
      detail.group.position.y=s.y ?? s.p.y;
      const extent=4.75*s.s;
      Object.assign(shade.camera,{left:-extent,right:extent,top:extent,bottom:-extent,near:.1,far:extent*6});
      shade.camera.updateProjectionMatrix();
    }
    function followIsland() {
      if (selected<0 || ride || !detail) return;
      const model=detail.figure(focused);
      if (model) {
        model.holder.localToWorld(point.copy(model.center));
      } else {
        point.copy(detail.group.position);
        point.y+=(mobileInspection() ? .78 : .4)*isles[selected].s;
      }
      orbit.goal.target.copy(point);
    }
    function aim() {
      if (!detail || ride) return;
      const model=detail.figure(focused);
      if (!model) focused=null;
      followIsland();
      const size=isles[selected].s;
      // Distance fits the interval between the HUD leaves, including a
      // short landscape viewport or a phone's shallow strip of sky.
      const radius=model ? model.extent*detail.group.scale.x*.5 : 3.23*size;
      const baseDistance=radius*3.31;
      const fit=inspectionFit();
      const turn=model && model.type===1 ? -.045 : .54;
      orbit.to(point,baseDistance*fit,model ? .36 : .56,model ? turn : chartAzimuth,preview);
      lastFit=fit;
    }
    function mobileInspection() {
      return gapW>0 && gapW<=720 && gapH<canvas.clientHeight*.6;
    }
    function inspectionFit() {
      const {clientWidth:w,clientHeight:h}=canvas;
      const span=Math.max(84,Math.min(gapW || w,gapH || h));
      const fit=mobileInspection() && !focused && !ride ? .894 : 1;
      return Math.max(1,Math.min(8,h/span*fit));
    }
    let lastFit=1, filtered=null, comparing=false;
    function frameMap() {
      const narrow=canvas.clientWidth/canvas.clientHeight < .9;
      orbit.fit(mapFit);
      if (ride) {
        // Keep both wing tips inside the sky if the device turns mid-flight.
        orbit.goal.dist=passage.distance*inspectionFit();
        orbit.cut();
        return;
      }
      if (selected>=0) {
        const fit=inspectionFit();
        if (fit!==lastFit) orbit.goal.dist=clamp(orbit.goal.dist*fit/lastFit,1.12,700);
        lastFit=fit;
        return;
      }
      if (orbit.strayed()) return;
      const home = isles[you];
      const region = home?.w.coven || covens[0];
      const group = filtered?.length ? filtered : isles.filter(s=>s.w.coven===region);
      if (group.length) {
        const h=canvas.clientHeight;
        frameIslands(orbit.goal,group,h,gapW || canvas.clientWidth,gapH || h);
        // On a huge unfiltered map start close to home. A filter always
        // frames its full results, even if they span several covens.
        if (!filtered && group.length>42 && home) {
          orbit.goal.target.lerp(home.p,narrow ? .81 : .57);
          orbit.goal.dist=Math.min(orbit.goal.dist,narrow ? 310 : 235);
        }
      } else orbit.goal.target.set(0,-8,0);
    }
    let endRide, passage;
    // Only the cinematic is skipped. The ledger has already confirmed
    // the journey. A turn or zoom should control the destination camera.
    function skipRide() {
      if (!ride) return;
      stopRide(); aim();
      orbit.cut(1.28);
      chartAmount.value=0;
    }
    function stopRide() {
      if (ridingWyrm) { st.scene.remove(ridingWyrm.obj); st.retire(ridingWyrm.obj); }
      if (passage) {
        for (const s of passage.cover) { s.covered=false; place(s); }
        passage=null;
      }
      ride=null; ridingWyrm=null;
      sunlight.fill.intensity=1.96;
      endRide?.(); endRide=null;
    }
    // A change in stores can reorder a comparison while its island is
    // under the lens, or in the middle of a crossing. Keep those world
    // coordinates until the next selection, then apply the newest order.
    let deferredMap=null;
    function arrange(indices) {
      filtered=indices ? indices.map(i=>isles[i]).filter(Boolean) : null;
      const active=filtered && new Set(filtered);
      const groups=filtered && new Set(filtered.map(s=>s.w.coven));
      comparing=!!groups && groups.size>1;
      for (const key in hubs) hubs[key].excluded=comparing || (!!groups && !groups.has(key));
      for (const s of isles) s.p=s.anchor;
      if (comparing) compareIslands(filtered,new T.Vector3(0,28,0));
      const lines=lg.attributes.position;
      for (const s of isles) {
        s.excluded=!!active && !active.has(s);
        const i=s.idx*2;
        if (comparing || s.excluded) lines.copyAt(i,lines,i+1);
        else lines.setXYZ(i,s.p.x,s.p.y-1,s.p.z);
        place(s);
      }
      lines.needsUpdate=true;
      paintBeacons(); bgeo.attributes.sz.needsUpdate=true;
    }
    function inFrame(position) {
      const w=canvas.clientWidth, h=canvas.clientHeight;
      const p=marker.copy(position).project(st.camera);
      return p.z>=-1 && p.z<=1 && Math.abs(p.x*w-2*mapDx)<(gapW||w) && Math.abs(p.y*h+2*mapDy)<(gapH||h);
    }
    let approach=0, arrival=1;
    function select(i) {
      approach=0;
      stopRide();
      deferredMap?.();
      deferredMap=null;
      const prior=selected;
      // A single search hit deserves the full model, even before the
      // player elects to scout it. Only a tap requests the full profile.
      preview=i==null && filtered?.length===1;
      selected=preview ? filtered[0].idx : i==null || !isles[i] ? -1 : i;
      if (prior>=0) place(isles[prior]);
      focused=null;
      sel.visible=beam.visible=selected>=0;
      // Leave searches and live refreshes quiet. A deliberate visit lights
      // the destination once, using its existing seal below the island.
      arrival=!preview && prior!==selected && canvas.classList.contains('awake') ? 0 : 1;
      if (selected>=0) {
        const s=isles[selected];
        place(s); inspectIsland(s,prior!==selected); aim();
      } else { leaveIsland(); orbit.home(); }
      scouting.cancel();
      paintBeacons(); bgeo.attributes.sz.needsUpdate=true;
      frameMap();
      // A shared link or a choice made during loading has no preceding
      // view to fly away from. Put the destination in the first frame.
      if (!canvas.classList.contains('awake')) {
        orbit.cut();
        chartAmount.value=selected>=0 ? 0 : 1;
      } else if (prior!==selected && selected>=0) {
        // Keep a pin under the eye as it grows. For a list choice behind
        // the camera or in another coven, begin the approach at the isle.
        // A straight pan in world space can spend most of a second with
        // neither destination in view.
        if (prior>=0 || !inFrame(isles[selected].p)) {
          approach=1.54;
          orbit.cut(approach);
          chartAmount.value=0;
        }
      } else if (selected<0 && (prior>=0
          ? isles[prior].p.distanceTo(orbit.goal.target)>orbit.goal.dist*.62
          : !inFrame(orbit.goal.target))) {
        // Changing a coven filter can move every visible pin at once.
        approach=prior>=0 ? .8 : 1.14;
        orbit.cut(approach);
        chartAmount.value=1;
      }
    }
    const pins = landmarks(st,10,i=>{
      if (preview || i!==selected) o.onPick?.(i);
      else if (focused && o.onFigure) o.onFigure(null);
      else aim();
    });
    function label(i) {
      const s = isles[i];
      if (!s || (s.excluded && i!==selected)) return;
      const home = s.w.you, title = home ? 'Your Hold' : s.w.name || s.w.id;
      const store = !home && s.ore > 0 ? ' · '+s.ore+' root' : '';
      const tint=home ? '#fff2c4' : store ? '#ffc686' : '#ddedff';
      const bob=s.y-s.p.y;
      const above=pins.put(s.p,title+store,tint,i,bob+(i===selected ? 4.13*s.s : 4.65*s.chartSize));
      if (!above && i!==selected) pins.put(s.p,title+store,tint,i,bob-3.46*s.chartSize,true);
    }
    st.add(function (t,dt) {
      approach=0;
      arrival=st.motion.matches ? 1 : Math.min(1,arrival+dt/1.85);
      const salute=smooth(.15,.39,arrival)*(1-smooth(.42,1,arrival));
      sel.material.opacity=.36;
      const chosen=isles[selected];
      const distance=chosen ? st.camera.position.distanceTo(chosen.p)/(chosen.s*lastFit) : Infinity;
      const desired=ride || !chosen ? 1 : smooth(13,28,distance);
      const blend=st.motion.matches ? 1 : 1-Math.exp(-12*dt);
      chartAmount.value=lerp(chartAmount.value,desired,blend);
      if (Math.abs(desired-chartAmount.value)<.01) chartAmount.value=desired;
      const amount=chartAmount.value;
      beacons.visible=leys.visible=amount>0 && !ride;
      leys.material.opacity=.31*amount;
      for (var i = 0; i < bn; i++) {
        var s = isles[i], y = s.p.y + Math.sin(t * 0.5 + s.ph) * 0.8;
        s.y = y;
        s.shape.mesh.instanceMatrix.array[s.slot * 16 + 13] = y;
        bpos[i * 3] = s.p.x; bpos[i * 3 + 1] = y + 4.15 * s.chartSize; bpos[i * 3 + 2] = s.p.z;
      }
      for (const m of terrain) if (m.count && amount>0) {
        const poses=m.instanceMatrix;
        poses.clearUpdateRanges();
        poses.addUpdateRange(0,m.count*16);
        poses.needsUpdate=true;
      }
      figures.update(selected);
      bgeo.attributes.position.needsUpdate = true;
      for (const m of meshes) m.visible=amount>0 && m.count>0;
      for (const c in hubs) {
        const hub=hubs[c];
        hub.cr.rotation.y=t*.2; hub.ring.rotation.z=t*.05;
        hub.cr.scale.setScalar(4.5*amount); hub.ring.scale.setScalar(amount); hub.gl.material.opacity=.32*amount;
        hub.cr.visible=hub.ring.visible=hub.gl.visible=amount>0 && !ride && !hub.excluded;
      }
      st.bloom.strength=focused ? .17 : selected>=0 ? .26 : md.bloom;
      if (ride) ride();
      if (selected>=0) {
        const site=isles[selected];
        detail.group.position.y=site.y;
        detail.update(t);
        detail.clearSight(focused,st.camera.position);
        followIsland();
        // Light the rider from the camera side even when the destination
        // is hundreds of lengths behind its wings.
        keyLight.copy(st.camera.position).sub(ridingWyrm?.obj.position || detail.group.position).normalize();
        sunlight.fill.position.copy(keyLight).addScaledVector(up,ride ? .28 : .52);
        if (!ride) sunlight.fill.position.x-=.43;
        sun.target.position.copy(detail.group.position);
        sun.position.copy(sun.target.position).addScaledVector(md.sunV,12*site.s);
        sel.visible=!focused && !ride;
        beam.visible=!focused && !ride && amount>.5;
        sel.position.set(site.p.x,site.y-.9*site.s,site.p.z);
        sel.scale.setScalar((.7+salute*.235)*site.s);
        sel.material.opacity+=salute*.25;
        sel.rotation.z=t*.23+smooth(.1,1,arrival)*TAU/7;
        beam.position.set(site.p.x,site.y+66+3*site.s,site.p.z);
      }
      pins.begin(mapDx,mapDy,gapW,gapH);
      if (!ride) {
        if(selected>=0) {
          if (!focused) {
            // The name is already on the card immediately beneath a
            // phone's narrow aperture. Keep the uppermost wings clear.
            if (!mobileInspection() || preview) label(selected);
          }
          else if (o.titleFor) {
            const m=detail.figure(focused);
            if (m) pins.put(point,o.titleFor(m.type),'#ffe3a5',selected,m.extent*detail.group.scale.x*.43);
          }
        }
        else {
          for (const s of isles) if (!s.excluded) pins.avoid(s.p,s.chartSize,s.idx);
          const hit=isles[indicated];
          sel.visible=!!hit && !hit.excluded;
          if (sel.visible) {
            sel.position.set(hit.p.x,hit.y-hit.chartSize*.74,hit.p.z);
            sel.scale.setScalar(hit.chartSize*.8);
            sel.rotation.z=t*.3;
            label(indicated);
          }
          label(you);
          const shown=filtered || rich;
          for (const s of shown) if (s.idx!==you) label(s.idx);
          if (!filtered && isles.length<=40) for (const s of isles) label(s.idx);
        }
      }
      pins.end();
    });
    var you = isles.findIndex(function (s) { return s.w.you; });
    frameMap();
    return {
      indicate(i,touch=false) {
        if (i===indicated && !touch) return;
        scouting.start(i===selected ? null : isles[i],touch);
        indicated=i; st.wake();
      },
      filter(indices) {
        if (selected>=0 && !preview) { deferredMap=()=>arrange(indices); return; }
        arrange(indices);
        orbit.home();
        select(null);
        st.wake();
      },
      // The warden can arrive after the Atlas. Reuse the live sky, its camera and its shaders.
      setHome: function (id) {
        var next = isles.findIndex(function (s) { return s.w.id === id; });
        if (next === you) return;
        st.wake();
        if (you >= 0) { isles[you].w.you = false; place(isles[you]); }
        you = next;
        frameMap();
        if (you >= 0) { isles[you].w.you = true; place(isles[you]); }
        if (selected>=0) { inspectIsland(isles[selected]); aim(); }
        paintBeacons(); bgeo.attributes.color.needsUpdate = true; bgeo.attributes.sz.needsUpdate = true;
      },
      // Isles holding unbrewed wildroot burn amber — brighter, and larger, the richer the prize.
      glowRich: function (ores) {
        if (isles.every((s,i) => s.ore === (ores[i] || 0))) return;
        st.wake();
        for (var i = 0; i < isles.length; i++) isles[i].ore = ores[i] || 0;
        rich=isles.filter(s=>s.ore>0).sort((a,b)=>b.ore-a.ore).slice(0,40);
        paintBeacons(); bgeo.attributes.color.needsUpdate = true; bgeo.attributes.sz.needsUpdate = true;
      },
      frame: function (dx,dy,fit,w,h) {
        if (gapW !== w || gapH !== h) st.wake();
        mapDx=dx; mapDy=dy||0; mapFit=fit||1;
        gapW=w||0; gapH=h||0; lens.set(dx,mapDy,!!approach); frameMap();
        // A card can change both the centre and the width of the opening
        // during a cut. Apply both to the first view of the new island.
        if (approach || !canvas.classList.contains('awake')) orbit.cut(approach || 1);
      },
      home: function () {
        if (preview) orbit.home();
        if (selected>=0 && o.onPick) o.onPick(null); else select(null);
      },
      select,
      inspectUnit: function (id) {
        if (!detail) return;
        skipRide(); focused=id; aim();
      },
      setUnits: function (i,units,planetId) {
        const s=isles[i];
        if (!s) return;
        const changed=planetId && s.planetId!==planetId;
        if (changed) { s.planetId=planetId; replant(s); }
        if (!figures.load(s,units) && !changed) return;
        st.wake();
        if (selected!==i) return;
        if (changed) {
          inspectIsland(s,true); focused=null; aim();
        } else {
          detail.read();
          if (focused && !detail.figure(focused)) aim();
        }
      },
      census: function () {
        return {
          isles:isles.map(s=>({id:s.w.id,planetId:s.planetId,units:s.units})),
          selected:preview ? -1 : selected, preview:preview ? selected : -1, indicated,
          focus:focused, riding:!!ride, visible:detail?.visible() || [],
          shown:filtered?.map(s=>s.idx) ?? null,
          markers:meshes.filter(m=>m.userData.type).reduce((n,m)=>n+m.count,0)
        };
      },
      ride: async function (i, from) {
        const origin=from ? isles.find(s=>s.planetId===from) : isles[you];
        const destination=isles[i];
        if (!destination || selected!==i || ride) return;
        focused=null;
        if (!origin || origin===destination || st.motion.matches) { aim(); return; }
        passage=crossing(origin,destination,isles);
        const {a,b,mid,route,az,elevation,distance}=passage;
        for (const s of passage.cover) { s.covered=true; place(s); }
        const wy=wyrm({span:5.2,phase:0,flap:2.65});
        ridingWyrm=wy;
        sunlight.fill.intensity=2.72;
        wy.obj.name='riding Wyrm';
        wy.obj.position.copy(a);
        st.scene.add(wy.obj);
        // Glide along a high arc with the camera riding alongside. Moving
        // the eye and its destination by the same delta keeps the rider in
        // frame even for distant covens or on a slower phone.
        const position=a.clone(), delta=a.clone(), ahead=a.clone();
        // Cut directly to take-off. Panning all the way back across the
        // chart can put several hundred lengths of empty sky on screen.
        const start=performance.now();
        ride = function () {
          // A confirmed move must finish visually even on a struggling
          // phone or after the page comes back from the background.
          const elapsed=performance.now()-start;
          const k=st.motion.matches ? 1 : smooth(410,4620,elapsed);
          route.getPoint(k,position);
          orbit.shift(delta.copy(position).sub(wy.obj.position));
          wy.obj.position.copy(position);
          // The tangent remains defined at the end of the curve.
          ahead.copy(mid).sub(a).lerp(delta.copy(b).sub(mid),k);
          wy.obj.lookAt(ahead.add(position));
          wy.obj.rotateZ(.22*Math.sin(k*TAU));
          wy.obj.scale.setScalar(.9-.63*smooth(.84,1,k));
          wy.update(elapsed*.001-.6);
          if (k >= 1) {
            if (!st.motion.matches) {
              arrival=.16;
              burst(b, { color: 0xe8c872, count: 120, speed: 4 });
            }
            stopRide(); aim();
          }
        };
        orbit.to(a,distance*inspectionFit(),elevation,az-Math.round((az-chartAzimuth)/TAU)*TAU);
        orbit.cut();
        return new Promise(resolve=>{endRide=resolve;});
      },
      dispose: function () { scouting.cancel(); stopRide(); pins.dispose(); unhover(); orbit.dispose(); st.dispose(); }
    };
  };


  /* ---- The Skirmish: two warbands across the gulf ---- */
  K.skirmish = function (canvas, o) {
    o = o || {};
    var md = mood('skirmish', {
      seaLit:0xcd747d, seaShade:0x332148, seaDeep:0x1c1333, mottle:.42,
      fogD:.00165, fillI:2.4, hemiI:1.78
    });
    var st = Stage(canvas, { mood: md, fov: 38 });
    sky(st, md); cloudSea(st, md, { scale:.0105 }); lights(st, md, { span: 46 });
    cloudscape(st, { seed: 41, mid: 14, midR0: 90, midR1: 400, midY: 0, midYR: 26, extra: [{ x: 0, y: -30, z: -30, w: 80, h: 40, v: 3, a: 0.95, s: 0.15 }, { x: -6, y: -34, z: 34, w: 70, h: 34, v: 7, a: 0.95, s: 0.2 }] });
    motes(st, { count: 320, box: 110, h: 40, y: -6, color: 0xff9a5a, size: 5, i: 2.6 });
    var burst = Bursts(st);
    const {spacing: sep, level: aim, angle: pitch} = battlefield;
    const sides = {ours:{x:-sep}, theirs:{x:sep}};
    const tags = unitTags(st, canvas, o.tooltip);
    const units = {}, roots = [];
    ['ours', 'theirs'].forEach(function (side, si) {
      const meadow=meadowOf(o[side+'Isle']);
      var I = isle({ meadow, radius: 12, seed: si ? 44 : 17, lake: true, lakeAngle: si ? .001 : Math.PI, hills:.46, lakeSize: .365, rings: 24, segs: 72, under: 13, crystalColor: si ? 0xff7a8a : K.C.verdigris });
      dressIsle(I, { meadow, seasonal:true, trees: 11, treeScale:.54, seed: si ? 8 : 9, avoid: [{ x: si ? -2 : 2, z: 1, r: 8.9 }], canopies: si ? [4, 4, 2, 0] : [0, 1, 3, 0] });
      I.group.position.x = sides[side].x;
      st.scene.add(I.group); st.add(I.update);
      seaShadow(st, sides[side].x, 0, 34);
      sides[side].isle = I;
      deploy(side,o[side] || [],o[side+'Name'],o[side+'Abroad'],si && o.hasFoe===false);
    });
    function deploy(side, roster, name, abroad, empty=false) {
      const si=side==='theirs';
      sides[side].travel = sides[side].destination = Number(!!abroad);
      // say whose isle is whose; an empty far side says where to find a foe
      tags.flag(new T.Vector3(sides[side].x, empty ? 6.4 : -7, 0),
        si ? (empty ? 'No foe chosen' : 'Their hold') : 'Your hold',
        empty ? 'Pick one in the Sky Atlas' : name, si);
      const ranks = roster.map(function (u) {
        const ph=rng(hashStr(u.id))()*TAU;
        const type = +u.type, b = beast(type, { distant:true, phase:ph });
        const holder = new T.Group();
        const realm = u.realm || K.REALM[type];
        holder.add(b.obj);
        holder.userData.pick = u.id;
        st.scene.add(holder); roots.push(holder);
        return units[u.id] = {
          type, b, holder, realm, side, roams:u.roams !== false, label:u.label, depth:1,
          ph,
          base:new T.Vector3(), size:1, bobK:0, hit:0
        };
      });
      muster(ranks, sides[side].isle, si ? -1 : 1);
      ranks.forEach(function (u, i) {
        const start = march(u, sides[side].travel);
        u.holder.position.copy(start.p);
        u.holder.rotation.y = u.face * .9;
        u.holder.scale.setScalar(start.size);
        tags.add(u.holder.userData.pick, u.holder, roster[i].label, si ? 'theirs' : '', u.type);
      });
    }
    var pickBody = picker(st, function () { return roots; });
    // Small ranks on a touch screen benefit from the same aim assist as flyers.
    var pick = function (ndc) {
      var id = pickBody(ndc);
      if (id != null) return units[id]?.dying == null ? id : null;
      var near = [], touch = lightTier();
      for (var k in units) if (units[k].dying == null && (touch || units[k].realm === 'skies' || units[k].realm === 'starfall' || sides[units[k].side].travel)) near.push({ id: k, at: centerOf(k) });
      return nearPick(st, near, ndc);
    };
    var hoverRing = runeDisc(2.2, '#f6e7bf', 0.55, 1.6); hoverRing.visible = false; st.scene.add(hoverRing);
    var hovered = null;
    var unhover = hoverable(st, pick, function (id) { hovered = id; if (o.onHover) o.onHover(id); });
    // Keep the two warbands side by side, including in the short window above a phone's
    // forecast. On tall screens start farther back so the orbit's zoom range stays useful.
    const wideDist = () => canvas.clientWidth < canvas.clientHeight ? 128 : 82;
    var view = 'all', portrait = wideDist() === 128;
    var orbit = Orbit(st, { dist:wideDist(), el:pitch, az:0, target:new T.Vector3(0,aim,0), min:23, max:190, onMoved:o.onView,
      onPress(ndc) { return engaged ? null : units[pick(ndc)]; },
      onTap(ndc, u) {
        if (engaged || u===null || u?.dying!=null) return;
        const id=u?.holder.userData.pick ?? null;
        if (!u || units[id]===u) o.onPick?.(id);
      } });
    var lens = Lens(st);
    // a heavy blow shakes the eye a little (never under reduced motion)
    var quake = 0, still = st.motion;
    // Match the Atlas arrival seal. Keep the crown below the winning
    // island so even a full front rank remains legible.
    const crown = runeDisc(18.5, '#e8c872', 0, 1.86);
    crown.visible = false;
    crown.position.set(-sep,-1.25,0);
    st.scene.add(crown);
    let laurels = 0;
    st.add(function (t, dt) {
      if (laurels > 0) {
        laurels = still.matches ? 0 : Math.max(0,laurels-dt/2.5);
        const age = 1-laurels;
        crown.visible = laurels > 0;
        crown.scale.setScalar(.59+.41*smooth(0,.27,age)+.08*age);
        crown.rotation.z = .52*smooth(0,1,age);
        crown.material.opacity = .7*smooth(0,.18,age)*(1-smooth(.42,1,age));
      }
      if (quake <= 0) return;
      if (still.matches) { quake=0; return; }
      const a = quake*quake * (st.light ? .093 : .17);
      st.camera.position.x += Math.sin(t*48)*a;
      st.camera.position.y += Math.cos(t*35)*a*.66;
      quake = Math.max(0, quake - dt * 2.4);
    });
    const seals = sealOffsets(st.camera);
    var marks = {};
    function mark(key, color) {
      var d = runeDisc(2.4, color, 0.95, 2.4); d.visible = false; st.scene.add(d);
      var glow = glowSprite(color, 6, 0.34, 1.7);
      glow.scale.y = 8; glow.visible = false; st.scene.add(glow);
      marks[key] = { d: d, glow: glow, id: null };
    }
    mark('a', '#e8c872'); mark('t', '#ff7a4d'); mark('g', '#b49bff');
    var bolts = [], shocks = [];
    const cues = [];
    let engaged = false;
    // A dotted line between the two marks is a preview. A real blow
    // replaces it with the solid bolt and impact below.
    const route = new T.InstancedMesh(new T.OctahedronGeometry(1),
      new T.MeshBasicMaterial({transparent:true, opacity:.94, depthWrite:false, fog:false}), 21);
    route.frustumCulled=false;
    route.instanceMatrix.setUsage(T.DynamicDrawUsage);
    route.renderOrder=4;
    st.scene.add(route);
    const amber=new T.Color(0xffec99).multiplyScalar(1.65);
    const fire=new T.Color(0xff7249).multiplyScalar(1.47);
    const guidePoint=new T.Matrix4(), lerpPoint=new T.Vector3();
    for(let j=0;j<route.count;j++) route.setColorAt(j,amber.clone().lerp(fire,j/(route.count-1)));
    const previewStart=new T.Vector3(), previewEnd=new T.Vector3();
    function showMarks(t) {
      const a=units[marks.a.id], b=units[marks.t.id];
      route.visible=!!(a && b && !engaged && !bolts.length && a.dying==null && b.dying==null);
      if (!route.visible) return;
      if (a.phase < .7 || b.phase < .7) { route.visible = false; return; }
      const start=anchor(a, previewStart), end=anchor(b, previewEnd);
      const length=start.distanceTo(end);
      const height=Math.min(7,length*.14), size=clamp(length/21,.74,1);
      for(let j=0;j<route.count;j++) {
        const u=(j+1)/(route.count+1);
        lerpPoint.lerpVectors(start,end,u);
        lerpPoint.y+=height*4*u*(1-u);
        const pulse=still.matches?0:Math.pow(Math.max(0,Math.cos(u*TAU-t*3.2)),7);
        const r=size*(.17+.184*pulse);
        guidePoint.makeScale(r,r,r).setPosition(lerpPoint);
        route.setMatrixAt(j,guidePoint);
      }
      route.instanceMatrix.needsUpdate=true;
    }

    // words that rise from a beast when a blow lands: "−2", "Turned aside", "Falls!"
    const popBox = document.createElement('div'), pops = [];
    popBox.className = 'sk-pops';
    popBox.setAttribute('aria-hidden','true');
    canvas.parentElement?.appendChild(popBox);
    function pop(id,text,kind) {
      if (!units[id]) return;
      st.wake();
      // A fatal blow often reports damage and the fall together. Read them as
      // a single line instead of stacking two messages over the same head.
      const existing = pops.find(q => q.id === id && q.k < .22);
      if (existing) {
        existing.el.textContent += ' · '+text;
        if (kind==='fell') existing.el.className='sk-pop fell';
        existing.w = existing.k = 0;
        existing.lastRead = null;
        return;
      }
      const el = document.createElement('span');
      el.className = 'sk-pop '+(kind || 'hit');
      if (id===marks.g.id && units[id].label) {
        el.dataset.guard = (units[id].side==='ours' ? 'Your ' : 'Their ') + units[id].label;
      }
      el.textContent = text;
      popBox.appendChild(el);
      pops.push({el,id,k:0});
    }
    // The regular animation step is capped at 50ms. A still caption is
    // read in real time, even at low frame rates. Start at its first draw.
    function step(item,dt,now) {
      if (!still.matches) return dt;
      const delta=(now-(item.lastRead ?? now))*.001;
      item.lastRead=now;
      return delta;
    }
    function framePops(dt,now) {
      for (let i=pops.length-1; i>=0; i--) {
        const q=pops[i];
        q.k+=step(q,dt,now)/1.9;
        if (q.k>=1) { q.el.remove(); pops.splice(i,1); }
      }
    }
    // an impact: a ring of force that races outward and a flash that swells and dies
    var ringMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, fog: false,
      uniforms: { uK: { value: 0 }, color: { value: new T.Color(0xffc04a) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uK; uniform vec3 color; varying vec2 vUv; void main(){ float d = length(vUv - 0.5) * 2.0; float r = 0.15 + uK * 0.85; float x = (d - r) / (0.05 + 0.1 * uK); float band = exp(-x * x); float a = clamp(band * (1.0 - uK) * 1.6, 0.0, 2.0); gl_FragColor = vec4(color * a * 2.0, min(a, 1.0)); }'
    });
    function shock(p, color) {
      var m = ringMat.clone(); m.uniforms.color.value = new T.Color(color);
      var ring = new T.Mesh(new T.PlaneGeometry(1, 1), m); ring.position.copy(p); ring.frustumCulled = false; st.scene.add(ring);
      var fl = glowSprite(color, 2, 1, 3); fl.position.copy(p); st.scene.add(fl);
      shocks.push({ ring: ring, fl: fl, k: 0 });
    }
    st.add(function (t, dt) {
      const now = still.matches && (pops.length || cues.length) ? performance.now() : 0;
      framePops(dt,now);
      if (still.matches && (pops.length || shocks.length || bolts.length || cues.length)) st.wake();
      for (let i=cues.length-1; i>=0; i--) {
        const cue=cues[i];
        cue.delay-=step(cue,dt,now);
        if (cue.delay<=0 || (still.matches && !cue.readTime)) { cues.splice(i,1); cue.done(); }
      }
      for (const side in sides) {
        const party = sides[side], d = party.destination - party.travel;
        party.travel = still.matches ? party.destination : party.travel + clamp(d, -dt/2.6, dt/2.6);
      }
      for (var si = shocks.length - 1; si >= 0; si--) {
        var sh = shocks[si]; sh.k += dt / 0.7;
        if (sh.k >= 1) { st.scene.remove(sh.ring, sh.fl); releaseModel(sh.ring); releaseModel(sh.fl); shocks.splice(si, 1); continue; }
        sh.ring.quaternion.copy(st.camera.quaternion); sh.ring.scale.setScalar(16); sh.ring.material.uniforms.uK.value = 1 - Math.pow(1 - sh.k, 2.2);
        var fk = Math.min(1, sh.k * 3.5); sh.fl.scale.setScalar(2 + fk * 9); sh.fl.material.opacity = (1 - sh.k) * (1 - sh.k);
      }
      seals.update();
      for (var id in units) {
        var u = units[id];
        u.b.update(t);
        if (u.dying != null) {
          u.dying += dt;
          // Let a champion tumble below the seal. A lower guard has
          // less room before the riders below, so vanishes closer in.
          const high = u.place===u.lead;
          const drop = high ? 6*(1-smooth(.4,1.15,u.dying)) : 1.5*(1-smooth(.18,.56,u.dying));
          u.holder.rotation.z += dt*3;
          u.holder.position.y -= dt*drop*u.depth;
          u.holder.scale.multiplyScalar(Math.pow(high ? .97 : .951,dt*60));
          if (still.matches || u.dying >= 1.6) { st.scene.remove(u.holder); st.retire(u.holder); roots.splice(roots.indexOf(u.holder), 1); delete units[id]; }
          continue;
        }
        // Take the stage from any starting point, including a new order mid-flight.
        // Scale around the body's centre, keeping the selected silhouette clear of its rank.
        const lead = marks.a.id === id || marks.t.id === id;
        const line = march(u,sides[u.side].travel);
        const spot = lead ? u.lead : marks.g.id === id ? u.guard : line;
        if (u.dest !== spot) {
          u.phase = !u.dest || still.matches ? 1 : 0;
          u.fromSize = u.size;
          u.fromFloat = u.bobK;
          u.dest = spot;
        }
        u.phase = still.matches ? 1 : Math.min(1,u.phase + dt/.42);
        const k = smooth(0,1,u.phase);
        // Keep following the moving file until the figure disappears,
        // including when another mark interrupts the exchange.
        if (k>=.5) u.place=spot;
        u.base.copy(u.place.p);
        if (k < 1) {
          // A new mark is summoned onto a seal. Exchange at the point of
          // disappearance instead of dragging bodies straight through one another.
          const arrive = k >= .5;
          const scale = arrive ? smooth(.5,1,k) : 1-smooth(0,.5,k);
          u.size = Math.max(.001,(arrive ? spot.size : u.fromSize)*scale);
          u.bobK = arrive ? Number(spot.float) : u.fromFloat;
        } else {
          u.size = spot.size; u.bobK = Number(spot.float);
        }
        const recoil=still.matches ? 0 : Math.min(1.6,u.hit)**2;
        const shake=Math.sin(t*34+u.ph)*recoil*.17;
        const push=recoil*(u.side==='ours' ? -.18 : .18);
        const wave = Math.sin(t*1.1+u.ph) * (u.place===u.lead ? .32 : .15)*u.bobK;
        u.hit = Math.max(0,u.hit-dt*1.5);
        u.holder.position.set(u.base.x + shake + push,u.base.y + wave,u.base.z - shake*.35);
        u.depth = seals.apply(u);
        const squeeze=1-.052*recoil, scale=u.size*u.depth;
        u.holder.scale.set(scale*squeeze,scale/Math.sqrt(squeeze),scale/Math.sqrt(squeeze));
      }
      for (var k in marks) {
        var m = marks[k];
        if (m.id && units[m.id] && units[m.id].dying == null) {
          const u = units[m.id], p = u.holder.position;
          const bounds = span(u.type);
          const foot = p.y + (bounds[3] - bounds[1]*.43)*u.holder.scale.y;
          m.d.visible = m.glow.visible = true;
          m.d.position.set(p.x, foot, p.z);
          m.d.scale.setScalar((k === 'g' ? .85 : 1.57) * smooth(.06, .8, u.size/u.dest.size) * u.depth);
          m.d.rotation.z = t * (k === 'a' ? 0.6 : -0.6);
          m.glow.position.set(p.x, foot + .6*u.depth, p.z);
          m.glow.scale.set(6*u.depth, 8*u.depth, 1);
        } else { m.d.visible = m.glow.visible = false; }
      }
      showMarks(t);
      for (var i = bolts.length - 1; i >= 0; i--) {
        var b = bolts[i]; b.k += dt / b.dur;
        var e = Math.min(1, b.k);
        var p0 = b.a, p1 = b.c, p2 = b.b;
        if (!b.miss && units[b.to]) anchor(units[b.to],p2);
        const q = b.s.position.copy(p0).multiplyScalar((1-e)*(1-e))
          .addScaledVector(p1,2*e*(1-e)).addScaledVector(p2,e*e);
        b.core.position.copy(q);
        for (var j = b.trail.length - 1; j > 0; j--) b.trail[j].copy(b.trail[j - 1]);
        b.trail[0].copy(q);
        var arr = b.tg.attributes.position.array;
        for (j = 0; j < b.trail.length; j++) { arr[j * 3] = b.trail[j].x; arr[j * 3 + 1] = b.trail[j].y; arr[j * 3 + 2] = b.trail[j].z; }
        b.tg.attributes.position.needsUpdate = true;
        if (b.k >= 1) {
          st.scene.remove(b.s, b.core, b.tp);
          releaseModel(b.s); releaseModel(b.core); releaseModel(b.tp);
          if (b.miss) burst(p2, { color: 0xbfd8ff, count: 30, speed: 3 });
          else { burst(p2, { color: b.color, count: 160, speed: 9 }); burst(p2, { color: 0xffffff, count: 40, speed: 4, life: 0.6 }); shock(p2, b.color); if (units[b.to]) units[b.to].hit = 1.2; }
          bolts.splice(i, 1);
          if (b.done) b.done();
        }
      }
    });
    function anchor(u,v) {
      const [, , x, y] = span(u.type);
      v.copy(u.holder.position);
      v.x += x*u.face*u.holder.scale.x;
      v.y += y*u.holder.scale.y;
      return v;
    }
    function centerOf(id) { return units[id] ? anchor(units[id],new T.Vector3()) : null; }
    // A pair of marks already names both ends of a strike. Keep that path legible.
    st.add(function (t) {
      const hu=hovered && units[hovered];
      const active=[marks.a.id,marks.t.id,marks.g.id];
      hoverRing.visible=!!hu && hu.dying==null && !active.includes(hovered);
      if (hoverRing.visible) {
        const [w,h,,mid]=span(hu.type), p=hu.holder.position;
        // Reserve ranks can be much smaller than the two leaders. Keep
        // the hover mark under this body, clear of its neighbours.
        const y=hu.dest.float ? p.y+(mid-h*.43)*hu.size : hu.realm==='deeps' ? .04 : p.y+.1;
        hoverRing.position.set(p.x,y,p.z);
        hoverRing.scale.setScalar(clamp(Math.max(w,h*.62)*hu.size*.3,.23,1.1));
        hoverRing.rotation.z=-t*.8;
        hoverRing.material.opacity=.45+.15*Math.sin(t*4);
      }
      active.push(hovered);
      tags.light(active);
      tags.frame(!!(marks.a.id && marks.t.id),pops,hovered);
    });
    var ctl = {
      where: function (id) { return units[id] ? units[id].holder.position.toArray() : null; },
      census: function () { return { units: Object.keys(units), roots: roots.length, engaged, oursFocus: marks.a.id, theirsFocus: marks.t.id, guard: marks.g.id, settled: orbit.settled() }; },
      // A late read can fill a previously empty island. Keep the other
      // side, the current camera and the warmed terrain intact.
      setIsle(side, id) { if (sides[side].isle.setMeadow(meadowOf(id))) st.wake(); },
      arrive(side, roster, name, abroad) {
        if (!sides[side] || Object.values(units).some(u=>u.side===side)) return false;
        deploy(side, roster, name, abroad);
        st.wake();
        return true;
      },
      /** Centre the gulf in the open sky between the panels, standing back by `fit` when that sky is narrow. */
      frame: function (dx, dy, fit, gap) {
        lens.set(dx, dy || 0); orbit.fit(fit || 1);
        if (gap) { tags.window(gap); seals.frame(gap); }
        if ((wideDist() === 128) !== portrait) {
          portrait = !portrait;
          ctl.view(view);
        }
      },
      mark: function (key, id) {
        if (!marks[key] || marks[key].next === id) return;
        marks[key].next = id;
        if (!engaged) { marks[key].id = id; st.wake(); }
      },
      // The roster can choose its next strike while a blow is in the air.
      // Keep the participants on their seals through impact and recoil.
      engage: function (a, t, g) {
        const held = engaged;
        engaged = !!(a && t);
        if (!engaged) {
          const changed = Object.values(marks).some(m => m.id !== m.next);
          for (const key in marks) marks[key].id = marks[key].next;
          if (held || changed) st.wake();
          return changed;
        }
        const move = marks.a.id!==a || marks.t.id!==t || marks.g.id!==g;
        marks.a.id=a; marks.t.id=t; marks.g.id=g;
        if (!held || move) st.wake();
        return move;
      },
      // Use the bolt's own clock. A background tab or a slow device
      // cannot run the fall or the answer ahead of the impact.
      // A still result needs reading time, even when the travel and recoil are skipped.
      after: function (delay, done, readTime=0) {
        if (still.matches) delay=readTime;
        if (delay<=0) done();
        else { cues.push({delay,done,readTime}); st.wake(); }
      },
      realm: function (id, realm) {
        const u = units[id];
        if (!u || u.dying != null || u.realm === realm) return;
        u.realm = realm;
        const party = Object.values(units).filter(v => v.side === u.side && v.dying == null);
        muster(party, sides[u.side].isle, u.face);
        st.wake();
      },
      /** Send a side's warband over the other isle, or bring it home; it flies there. */
      abroad: function (side, on) {
        if (!sides[side] || sides[side].destination === Number(!!on)) return;
        sides[side].destination = Number(!!on);
        st.wake();
      },
      strike: function (from, to, opt) {
        opt = opt || {};
        st.wake();
        var a = centerOf(from), b = centerOf(to); if (still.matches || !a || !b) { if (opt.done) opt.done(); return; }
        if (opt.miss) b = b.clone().add(new T.Vector3((Math.random() - 0.5) * 6, 4 + Math.random() * 4, (Math.random() - 0.5) * 6));
        var c = a.clone().lerp(b, 0.5).add(new T.Vector3(0, opt.guided ? 12 : 4, (Math.random() - 0.5) * 8));
        var color = opt.color || 0xffc04a;
        var s = glowSprite(color, 3.6, 1, 2.6), core = new T.Mesh(new T.SphereGeometry(0.3, 10, 8), G(0xffffff, { i: 4 }));
        var tg = new T.BufferGeometry(), N = 28, trail = [];
        for (var i = 0; i < N; i++) trail.push(a.clone());
        tg.setAttribute('position', new T.BufferAttribute(new Float32Array(N * 3), 3));
        var tp = new T.Points(tg, new T.PointsMaterial({ map: softDot(), color: new T.Color(color).multiplyScalar(2.4), size: 1.1, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
        tp.frustumCulled = false;
        st.scene.add(s); st.scene.add(core); st.scene.add(tp);
        burst(a, { color: color, count: 40, speed: 3 });
        bolts.push({ s: s, core: core, tp: tp, tg: tg, trail: trail, a: a, b: b, c: c, k: 0, dur: opt.dur || 0.9, color: color, miss: opt.miss, to: to, done: opt.done });
      },
      fell: function (id) {
        if (!units[id] || units[id].dying != null) return false;
        units[id].dying = 0;
        tags.remove(id,pops);
        burst(centerOf(id), { color: 0xff5a3a, count: 220, speed: 10, life: 2 });
        st.wake();
        return !still.matches;
      },
      // The plunder receipt is the only victory signal. Keep the battlefield
      // readable while the home standard catches the returning light.
      victory: function () {
        if (still.matches) return;
        laurels=1;
        const at=sides.ours.isle.group.position.clone();
        burst(at,{color:0xffdf89, count:190, speed:7, up:true, ring:13, grav:1.8, life:2.2, size:1.02});
        burst(at,{color:0x71ffd4, count:65, speed:4, up:true, ring:11, grav:1.4, life:1.8, size:.76});
        st.wake();
      },
      /** Words over a beast: kind is hit, miss, guard, back, fell or heal. */
      pop: function (id, text, kind) { pop(id, text, kind); },
      /** Shake a beast as a blow lands on it. */
      jolt: function (id, k) { if (units[id]) units[id].hit = k || 1.2; },
      /** Shake the eye: 0.5 for a heavy blow, 1 for a fall. */
      shake: function (k) { if (!still.matches) quake = Math.max(quake, k || 0.5); },
      has: function (id) { return !!units[id] && units[id].dying == null; },
      view: function (which) {
        if (view !== which || orbit.strayed()) st.wake();
        view = which;
        const side = sides[view];
        const d = wideDist();
        orbit.home();
        // Keep the opponent in the open sky when looking towards one rank.
        orbit.to(new T.Vector3(side ? side.x*.49 : 0, aim, 0), side ? d * .72 : d, pitch, Math.round(orbit.goal.az/TAU)*TAU, true);
      },
      dispose: function () { unhover(); orbit.dispose(); tags.dispose(); popBox.remove(); st.dispose(); }
    };
    return ctl;
  };

  /* ---- The Leyweave: mana river from wellspring to hold ---- */
  K.leyweave = function (canvas, o) {
    o = o || {};
    var md = mood('leyweave');
    var st = Stage(canvas, { mood: md, fov: 38 });
    sky(st, md); cloudSea(st, md, { near: 160, far: 1100 }); lights(st, md, { span: 60 });
    cloudscape(st, { seed: 51, mid: 12, midR0: 110, midR1: 420, midY: 2, midYR: 24 });
    shootingStars(st, { seed: 51, every: 6 });
    var nodes = [
      { x:-32, y:4, kind:'well', label:'Well\u00adspring', c:'#ffe5a0' },
      { x:0, y:0, kind:'shrine', label:'Ley shrine', c:'#83ffda' },
      { x:32, y:2, kind:'hold', label:'Hold', c:'#d7beff' }
    ];
    nodes.forEach(function (n, i) {
      var I = isle({ radius: n.kind === 'well' ? 8 : 5.5, seed: 70 + i, rings: 16, segs: 52, under: 11, hills: 1 });
      dressIsle(I, { trees: n.kind === 'hold' ? 9 : 6, treeScale:.75, rocks: 4, glowcaps: 6, seed: 80 + i, avoid: [{ x: 0, z: 0, r: 3.5 }] });
      I.group.position.set(n.x, n.y, 0); st.scene.add(I.group);
      seaShadow(st, n.x, 0, n.kind === 'well' ? 24 : 17);
      const shrine=n.kind==='shrine';
      const top = n.kind === 'well' ? hallow(21,{scale:1.39}) : shrine ? hallow(16,{scale:1.57}) : hallow(15,{scale:1.85});
      if(shrine) {
        const seal=runeDisc(3.25,'#83ffda',.74,1.56);
        seal.position.set(n.x,n.y+.49,0);
        st.scene.add(seal); st.add(t=>{seal.rotation.z=t*.31;});
      }
      top.obj.position.set(n.x,n.y + I.heightAt(0,0)+(shrine?4.72:0),0); st.scene.add(top.obj); st.add(top.update);
      n.top = new T.Vector3(n.x, n.y + (shrine?4.72:4), 0);
    });
    var flows = [];
    for (var i = 0; i < nodes.length - 1; i++) {
      var a = nodes[i].top, b = nodes[i + 1].top, c = a.clone().lerp(b, 0.5).add(new T.Vector3(0, 9, 0));
      var curve = new T.QuadraticBezierCurve3(a, c, b);
      var tmat = new T.ShaderMaterial({
        transparent: true, depthWrite: false, blending: T.AdditiveBlending,
        uniforms: { time: U.uTime, c1: { value: new T.Color(i === 0 ? 0xe8c872 : 0x5fd3b5) }, c2: { value: new T.Color(0x9ff4ff) }, rate: { value: 1 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'varying vec2 vUv; uniform float time; uniform vec3 c1; uniform vec3 c2; uniform float rate; void main(){ float pulse = pow(0.5 + 0.5 * sin(vUv.x * 40.0 - time * 6.0 * rate), 4.0); float core = pow(max(1.0 - abs(vUv.y - 0.5) * 2.0, 0.0), 2.0); vec3 col = mix(c1, c2, pulse * 0.5) * (0.6 + pulse * 1.4) * 1.8; float a = core * (0.25 + pulse * 0.5); gl_FragColor = vec4(col * a, a); }'
      });
      var tube = new T.Mesh(new T.TubeGeometry(curve, 64, 0.22, 8, false), tmat);
      st.scene.add(tube);
      var N = 70, pos = new Float32Array(N * 3), g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3));
      var pts = new T.Points(g, new T.PointsMaterial({ map: softDot(), color: new T.Color(i === 0 ? 0xe8c872 : 0x7affe0).multiplyScalar(2.4), size: 1.1, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
      pts.frustumCulled = false;
      st.scene.add(pts);
      flows.push({ curve: curve, g: g, pos: pos, n: N, speed: 0.12, mat: tmat });
    }
    motes(st, { count: 300, box: 130, h: 44, y: -10, color: 0x9fe8ff });
    const orbit=Orbit(st, { dist:92, el:.21, az:0, target:new T.Vector3(0,6,0), min:40, max:200, auto:0, intro:false });
    const labels=landmarks(st,nodes.length);
    let lastAspect=0;
    st.add(()=>{
      const aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight);
      if(lastAspect!==aspect) {
        // Fit all three islands between the shores, even in portrait.
        orbit.fit(Math.max(.72, Math.min(2,1.44/aspect)));
        lastAspect=aspect;
      }
      labels.begin();
      for (const n of nodes) labels.put(n.top,n.label,n.c,null,-13,true);
      labels.end();
    });
    var rate = 1, burst = Bursts(st), riverPoint = new T.Vector3();
    st.add(function (t, dt) {
      for (var f = 0; f < flows.length; f++) {
        var fl = flows[f];
        fl.mat.uniforms.rate.value = rate;
        for (var i = 0; i < fl.n; i++) {
          var k = ((i / fl.n) + t * fl.speed * rate) % 1;
          var p = fl.curve.getPoint(k, riverPoint);
          fl.pos[i * 3] = p.x + Math.sin(t * 3 + i) * 0.25; fl.pos[i * 3 + 1] = p.y + Math.cos(t * 2 + i) * 0.25; fl.pos[i * 3 + 2] = p.z;
        }
        fl.g.attributes.position.needsUpdate = true;
      }
    });
    return {
      setRate: function (r) {
        r = clamp(r, 0.05, 4);
        if (rate !== r) { rate = r; st.wake(); }
      },
      tithe: function () { burst(nodes[nodes.length - 1].top.clone(), { color: 0xe8c872, count: 200, speed: 8, up: true, grav: 2 }); burst(nodes[0].top.clone(), { color: 0xe8c872, count: 260, speed: 10, ring: 2, grav: 0 }); },
      dispose: function () { labels.dispose(); orbit.dispose(); st.dispose(); }
    };
  };

  /* ---- A small living portrait (a guide, a card): one beast in its own little sky ---- */
  K.portrait = function (canvas, o) {
    o = o || {};
    var size = o.size || 96;
    var renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
    var releaseHooks = holdTextureHooks(renderer);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(size, size, false);
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    var scene = new T.Scene();
    var cam = new T.PerspectiveCamera(32, 1, 0.1, 100);
    cam.position.set(0, 0.6 + (o.lift || 0) * (o.dist || 6.2) * 0.3, o.dist || 6.2); cam.lookAt(0, 0.35, -(o.lookZ || 0));
    scene.add(new T.HemisphereLight(0xc9b8ff, 0x1a1030, 1.6));
    var key = new T.DirectionalLight(0xffe7c4, 2.4); key.position.set(2, 3, 4); scene.add(key);
    var rim = new T.DirectionalLight(0x9fd8ff, 2.0); rim.position.set(-3, 1, -3); scene.add(rim);
    var b = (o.type || 6) === 6 && o.tint != null ? BESTIARY.ysolde() : beast(o.type || 6);
    if (b.ysolde) { cam.position.set(0, 0.45, 4.6); cam.lookAt(0, 0.2, 0); }
    b.obj.scale.setScalar(o.scale || 1.05);
    if (o.tint != null && !b.ysolde) b.obj.traverse(function (m) {
      if (m.material && m.material.color && !m.isSprite) { var mat = m.material.clone(); mat.color.lerp(new T.Color(o.tint), 0.55); mat.opacity = 1; mat.transparent = false; m.material = mat; }
    });
    scene.add(b.obj);
    var halo = glowSprite(0xe8c872, 5, 0.35, 1); halo.position.set(0, 0.4, -1); scene.add(halo);
    // Reading the rest of the book shouldn't draw an offscreen Wyrm. A portrait also has
    // no gameplay to keep up with, so under reduced motion a single frame is enough.
    var raf = 0, t0 = performance.now(), last = -Infinity, visible = true, alive = true;
    var still = matchMedia('(prefers-reduced-motion: reduce)');
    function loop(now) {
      raf = 0;
      if (!alive || !visible) return;
      if (!still.matches) raf = requestAnimationFrame(loop);
      if (now - last < 32) return;
      last = now;
      var t = (now - t0) / 1000;
      b.update(t * 0.6);
      b.obj.rotation.y = (o.turn || 0) + Math.sin(t * 0.5) * 0.35;
      halo.material.opacity = 0.25 + 0.12 * Math.sin(t * 1.7);
      renderer.render(scene, cam);
    }
    function wake() { if (!raf && alive && visible) raf = requestAnimationFrame(loop); }
    var observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(function (entries) {
      visible = entries[entries.length - 1].isIntersecting;
      if (visible) wake();
    });
    if (observer) observer.observe(canvas); else wake();
    still.addEventListener('change', wake);
    return { dispose: function () {
      alive = false;
      cancelAnimationFrame(raf); observer?.disconnect();
      still.removeEventListener('change', wake);
      releaseModel(scene); releaseHooks(); renderer.dispose();
      setTimeout(function () { if (!canvas.isConnected) renderer.forceContextLoss(); }, 2500);
    } };
  };

  /* -------------------------------------------------- mount helper for pages */
  K.mount = function (kind, canvas, opts, cb) {
    var tries = 0;
    (function go() {
      if (!canvas || !canvas.isConnected || !(canvas.parentElement && canvas.parentElement.clientWidth)) {
        if (tries++ < 120) return setTimeout(go, 50);
      }
      try { var c = K[kind](canvas, opts); if (cb) cb(c); }
      catch (e) { console.error('WyrmKit mount failed', kind, e); }
    })();
  };

export default K;
