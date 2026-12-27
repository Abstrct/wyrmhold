/* Place names, combat results and island captions in the same projection as the
 * models. Bodies have first claim on the available sky. The live combat log
 * and the rosters remain available even when there is no space for a label. */
import * as T from 'three';
import { span, halfHeight } from './formation.js';

const {clamp} = T.MathUtils;

export function unitTags(st, canvas, tooltip) {
  const box = document.createElement('div');
  box.className = 'unit-tags';
  box.setAttribute('aria-hidden','true');
  canvas.parentElement?.appendChild(box);
  const tip=tooltip && {el:tooltip};
  if (tip) box.appendChild(tooltip);

  const tags = new Map(), v = new T.Vector3(), list = [], placed = [], bodies = [], flags = [];
  let lit = [], gap, lastWidth = 0, dirty = true;
  let jewel, cue, cueId;
  document.fonts?.ready.then(() => { dirty=true; st.wake(); });
  let left=0, right=0, top=0, bottom=0;
  function measure(g) {
    g.w = g.el.offsetWidth;
    g.h = g.el.offsetHeight;
  }

  // Try a slot. Each element gets its own record, reused on subsequent frames.
  // Large shell flashes or transparent spell glows do not take room from a name.
  function place(item, x, y, owner, urgent=false, side=0) {
    const hw = item.w/2, hh = item.h/2;
    const cx = clamp(x,left+hw,right-hw);
    const pin=item===owner || item===tip || item===jewel, below=pin && !side && y>owner.y;
    const y0=y-hh-(below ? 4 : 0), y1=y+hh+(pin && !side && !below ? 4 : 0);
    if (right-left < item.w || y0<top || y1>bottom || Math.abs(cx-x)>hw*.74) return false;
    if (side && cx!==x) return false;
    if (pin && !side && Math.abs(cx-owner.x)>hw-7) return false;
    for (const q of placed) {
      if (Math.abs(q.cx-cx)<hw+q.w/2+5 && y0<q.y1+4 && y1>q.y0-4) return false;
    }
    for (const q of bodies) {
      if (q===owner || (urgent && !q.on)) continue;
      if (Math.abs(q.x-cx)<hw+q.rx+2 && y0<q.y+q.ry+2 && y1>q.y-q.ry-2) return false;
    }
    item.cx=cx; item.y0=y0; item.y1=y1;
    if (pin) {
      if ((item.side || 0)!==side) {
        item.side=side;
        if (side) item.el.dataset.beside=side<0?'left':'right';
        else delete item.el.dataset.beside;
      }
      const row=side ? Math.round(clamp(owner.y-y,5-hh,hh-5)) : 0;
      if (item.row!==row) {
        item.row=row;
        item.el.style.setProperty('--pin-y',row+'px');
      }
      // A name that had to slide in from the panel edge should still
      // point to its own beast, not to the next one in the rank.
      const offset=Math.round(clamp(owner.x-cx,10-hw,hw-10));
      if (item.offset!==offset) {
        item.el.style.setProperty('--pin-x',offset+'px');
        item.offset=offset;
      }
      if (item.below!==below) {
        item.el.classList.toggle('below',below);
        item.below=below;
      }
    }
    item.el.style.transform = 'translate('+(cx-hw).toFixed(1)+'px,'+(y-hh).toFixed(1)+'px)';
    placed.push(item);
    return true;
  }

  function label(g, item, attempts) {
    const margin=4+clamp(g.ry*.16,5,13);
    // While the camera turns, keep a champion's name on the same side.
    // If the whole edge is blocked, let it fade back in at the new edge
    // instead of jumping across the body in a single frame.
    const stay=item===g && g.on && g.was && !st.motion.matches;
    for (let i=0; i<attempts; i++) {
      const sign=i%2 ? 1 : -1;
      if (stay && (sign>0)!==g.below) continue;
      const edge=g.ry+item.h/2;
      const offset=edge+margin+Math.floor(i/2)*(item.h+4);
      if (place(item,g.x,g.y+sign*offset,g)) return true;
      // Let the four-pixel pointer approach the very edge of a
      // selected wing before giving up the space above its head.
      if (i<2 && g.on && place(item,g.x,g.y+sign*(edge+6),g)) return true;
    }
    if (stay) g.retry=performance.now()+100;
    return false;
  }

  // A guide can point to the Wyrm halfway between two tiers of flyers.
  // Keep the label beside its wing when the sky above and below is full.
  function objective(g) {
    const distance=g.rx+g.w*.5+8;
    const slot=(side,shift=0)=>{
      const x=g.x+side*distance;
      if (Math.abs(side)===1) return place(g,x,g.y+shift,g,false,side);
      const y=g.y+Math.sign(side)*(g.ry+g.h*.5+7);
      return place(g,g.x+shift,y,g);
    };
    if (g.was && g.seat && slot(g.seat,g.shift)) return true;
    // On small phones the two flight paths can leave less than a
    // label's width above a wingtip. Slide the arrow along its edge.
    for (const side of [-2,2,-1,1]) {
      const step=Math.abs(side)===1 ? 5 : Math.max(0,g.w/4-5);
      for (const offset of [0,-1,1,-2,2]) {
        const shift=offset*step;
        if (!slot(side,shift)) continue;
        g.seat=side; g.shift=shift;
        return true;
      }
    }
    g.seat=0;
    return label(g,g,4);
  }

  // The narrow spaces between wings can still fit a gold wayfinder.
  // Use the same collision checks as a name and make the mark tappable.
  function marker(g) {
    if (!jewel) {
      const el=document.createElement('span');
      el.className='unit-tag on quest-dot';
      box.appendChild(el);
      jewel={el,w:18,h:18};
    }
    for (const sign of [-1,1]) {
      if (place(jewel,g.x,g.y+sign*(g.ry+15),g)) return true;
    }
    for (const sign of [-1,1]) {
      if (place(jewel,g.x+sign*(g.rx+15),g.y,g,false,sign)) return true;
    }
    return false;
  }

  function frame(closeUp, pops, hovered, filtered=false, guide=null) {
    if (!canvas.classList.contains('awake')) return;
    const w = canvas.clientWidth, h = canvas.clientHeight, cam = st.camera;
    left = (gap ? (w-gap.w)*.5+gap.dx : 0)+4;
    right = (gap ? (w+gap.w)*.5+gap.dx : w)-4;
    top = (gap ? (h-gap.h)*.5+gap.dy : 0)+4;
    bottom = (gap ? (h+gap.h)*.5+gap.dy : h)-4;
    const focal = h*cam.projectionMatrix.elements[5]/2;
    cam.updateMatrixWorld();
    list.length = placed.length = bodies.length = 0;
    for (const [id,g] of tags) {
      const text=(id===hovered && tooltip && !tooltip.hidden && tooltip.dataset.brief) || g.label;
      if (text!==g.text) { g.el.textContent=g.text=text; g.w=0; }
      if (!g.w || w!==lastWidth || dirty) measure(g);
      g.rank = lit.indexOf(id);
      g.on = g.rank !== -1;
      g.was = g.show;
      g.show = g.inView = g.hasPop = false;
      if (!g.holder.visible) continue;
      const size = g.holder.scale.y * (g.holder.children[0]?.scale.y || 1);
      g.holder.getWorldPosition(v);
      v.y += g.mid*size;
      v.applyMatrix4(cam.matrixWorldInverse);
      g.d = -v.z;
      if (g.d<=.1) continue;
      v.applyMatrix4(cam.projectionMatrix);
      g.x = (v.x+1)*.5*w;
      g.y = (1-v.y)*.5*h;
      const ratio = size*focal/g.d;
      g.rx = g.halfW*ratio;
      g.ry = g.halfH*ratio;
      if (v.z>1 || g.x+g.rx<left || g.x-g.rx>right || g.y+g.ry<top || g.y-g.ry>bottom) continue;
      bodies.push(g);
      if (g.x<left || g.x>right || g.y<top || g.y>bottom) continue;
      g.inView=true;
      if (closeUp && !g.on) continue;
      if ((g.w>right-left && id!==guide) || Math.max(g.rx,g.ry)<3) continue;
      list.push(g);
    }

    for (const flag of flags) if (!flag.w || w!==lastWidth || dirty) measure(flag);
    if (pops) for (const q of pops) if (!q.w || w!==lastWidth || dirty) measure(q);
    const detail=tip && !tooltip.hidden && tags.get(hovered);
    if (detail && (tip.owner!==detail || !tip.w || w!==lastWidth || dirty)) {
      tooltip.classList.toggle('theirs',detail.el.classList.contains('theirs'));
      measure(tip);
      tip.owner=detail;
    }
    dirty=false;
    lastWidth=w;

    if (pops) for (const q of pops) {
      const g=tags.get(q.id);
      if (g) {
        g.hasPop=true;
        q.visible = g.inView;
        q.x=g.x; q.y=g.y; q.ry=g.ry;
      }
      // A fall may outlive its label. Keep it at the last visible spot.
      let show=false;
      if (q.visible) {
        const rise = st.motion.matches ? 0 : 12*q.k;
        const high = Math.max(top+q.h/2,q.y-q.ry-8-rise-q.h/2);
        const low = Math.min(bottom-q.h/2,q.y+q.ry+8+rise+q.h/2);
        const guard = g && g.rank===2;
        for (let j=0; j<6; j++) {
          const above = guard ? j%2===1 : j%2===0;
          const offset = Math.floor(j/2)*(q.h+5);
          const y = above ? high-offset : low+offset;
          if (Math.abs(y-q.y)<q.h*.5+q.ry*.7) continue;
          if (place(q,q.x,y,g,true)) { show=true; break; }
        }
      }
      q.el.style.opacity = !show ? '0' : st.motion.matches ? '1' : Math.min(1,q.k*10,(1-q.k)*4).toFixed(2);
    }

    // The stroke envelope keeps the eye on a stable line above an animated wing.
    // Give an existing name a little hysteresis when two flyers trade depth.
    let tipShown=false;
    cue=null;
    cueId=guide;
    const goal=guide && tags.get(guide);
    list.sort((a,b) => b.on-a.on || a.rank-b.rank || a.d-b.d+5*(b.was-a.was));
    for (const g of list) {
      if (!g.on && placed.length >= (filtered ? (w<720 ? 5 : 8) : (w<720 ? 3 : 5))) break;
      if (g.hasPop) continue;
      // The details replace this name. If there is no room, retain
      // the short name and keep the surrounding figures visible.
      if (g===detail && label(g,tip,4)) {
        if (g===goal) cue=tip;
        tipShown=true;
        continue;
      }
      if (g===goal) {
        g.show=objective(g);
        if (g.show) cue=g;
        else if (marker(g)) cue=jewel;
      } else if (!g.retry || !g.on || st.motion.matches || performance.now()>=g.retry) {
        g.retry=0;
        g.show=label(g,g,g.on ? 4 : filtered ? 2 : 1);
      }
    }
    if (jewel) jewel.el.style.visibility=cue===jewel ? 'visible' : 'hidden';
    if (tip) tooltip.style.visibility=tipShown ? 'visible' : 'hidden';

    for (const flag of flags) {
      v.copy(flag.position).project(cam);
      const x=(v.x+1)*w*.5, y=(1-v.y)*h*.5;
      flag.el.style.visibility = v.z<1 && v.z>-1 && place(flag,x,y) ? 'visible' : 'hidden';
    }
    for (const g of tags.values()) {
      g.el.classList.toggle('on',g.on);
      if (g.was!==g.show) g.el.style.visibility = g.show ? 'visible' : 'hidden';
      g.el.style.opacity = g.show ? (g.on ? '1' : '.94') : '0';
    }
  }
  return {
    frame,
    goalAt(ndc) {
      if (!cue || !tags.get(cueId)?.holder.visible) return null;
      const x=(ndc.x+1)*canvas.clientWidth/2, y=(1-ndc.y)*canvas.clientHeight/2;
      const margin=cue===jewel ? 10 : 0;
      return Math.abs(x-cue.cx)<=cue.w/2+margin && y>=cue.y0-margin && y<=cue.y1+margin ? cueId : null;
    },
    window(g) {
      if (gap?.w!==g?.w || gap?.h!==g?.h || gap?.dx!==g?.dx || gap?.dy!==g?.dy) st.wake();
      gap=g;
    },
    count() { return tags.size; },
    add(id, holder, label, cls, type) {
      if (!label) return;
      const el=document.createElement('span');
      el.className='unit-tag'+(cls?' '+cls:'');
      el.textContent=label;
      el.style.opacity='0';
      box.appendChild(el);
      const [width,height,x,mid]=span(type);
      const halfW=Math.max(width*.5+Math.abs(x),width*(type===2 ? .665 : .55));
      // The upper sail of a banking Moth needs room for the pointer.
      // A steep lake view projects the Siren's tail and the Kraken's
      // reaching arms onto the vertical axis. Allow for the cauldron's
      // rising sparks and the Ley Heart's hoop standing above the gem.
      const crest=type===4 ? .70 : type===11 ? .66 : type===15 ? .67 : type===21 ? .59 : .52;
      const halfH=type===12 ? width*.48 : Math.max(halfHeight(type),height*crest);
      tags.set(id, {el, holder, mid, halfW, halfH, label, text:label});
    },
    flag(position, title, sub, theirs) {
      let flag=flags.find(item=>item.theirs===theirs);
      if (!flag) {
        flag={theirs,el:document.createElement('span')};
        flags.push(flag);
        flag.el.className='isle-flag'+(theirs?' theirs':'');
        box.appendChild(flag.el);
      }
      flag.position=position;
      const {el}=flag;
      el.style.visibility='hidden';
      el.textContent=title;
      if (sub) {
        const name=document.createElement('small');
        name.textContent=sub;
        el.appendChild(name);
      }
      dirty=true;
    },
    remove(id,pops) {
      const g=tags.get(id);
      if (!g) return;
      if (tip?.owner===g) tip.owner=null;
      // In reduced motion the blow and fall happen in the same frame.
      // Save the victim's last anchor before removing the nameplate.
      if (pops) for (const q of pops) if (q.id===id && q.visible==null) {
        q.visible=g.inView; q.x=g.x; q.y=g.y; q.ry=g.ry;
      }
      g.el.remove(); tags.delete(id);
    },
    light(ids) { lit=ids; },
    dispose() { box.remove(); }
  };
}
