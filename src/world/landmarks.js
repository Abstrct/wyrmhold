// @ts-nocheck
import { Vector3 } from 'three';

// Keep labels at a readable pixel size as the map zooms. Recycle a small
// number of labels, even with hundreds of distant isles on the chart.
export function landmarks(stage, limit, pick) {
  const root = document.createElement('div');
  root.className = 'sky-landmarks';
  root.setAttribute('aria-hidden','true');
  stage.canvas.parentElement?.appendChild(root);
  const labels = Array.from({length:limit}, () => {
    const el = document.createElement('span');
    el.hidden=true;
    if (pick) {
      el.className='map-name';
      // The layout can lend this node to a new island between touch
      // down and release. Never carry the tap to the new occupant.
      let pressed;
      el.onpointerdown=() => { pressed=el.index; };
      el.onpointercancel=() => { pressed=undefined; };
      el.onclick=e => {
        const same=pressed===el.index;
        pressed=undefined;
        if (!el.hidden && (same || e.detail===0)) pick(el.index);
      };
    }
    root.appendChild(el);
    return el;
  });
  const v = new Vector3(), placed = [], islands=[];
  let w,h,xMin,xMax,yMin,yMax,count=0;
  function begin(dx=0,dy=0,width,height) {
    w=stage.canvas.clientWidth; h=stage.canvas.clientHeight;
    width ||= w-2*Math.abs(dx); height ||= h-2*Math.abs(dy);
    xMin=Math.max(0,(w-width)*.5+dx); xMax=Math.min(w,(w+width)*.5+dx);
    yMin=Math.max(0,(h-height)*.5+dy); yMax=Math.min(h,(h+height)*.5+dy);
    stage.camera.updateMatrixWorld();
    placed.length=0;
    count=0;
  }
  // Protect the adjacent island, including the little flyers above it.
  // Reuse bounds instead of making hundreds of rectangles every frame.
  function avoid(pos,scale,index) {
    v.copy(pos).project(stage.camera);
    if(v.z>1 || v.z< -1 || Math.abs(v.x)>1.4 || Math.abs(v.y)>1.4) return;
    const a=islands[count] ||= {};
    count++;
    a.x=(v.x+1)*w*.5;
    a.y=(1-v.y)*h*.5;
    a.index=index;
    a.radius=h*4.8*scale/Math.max(1,pos.distanceTo(stage.camera.position));
  }
  function put(pos, caption, color, index, lift=0, below=false) {
    if(placed.length===limit) return;
    // A name may fit beneath a header even though its island is entirely
    // behind the header. Don't leave a seemingly orphaned target there.
    if(count && index!=null) {
      v.copy(pos).project(stage.camera);
      const x=(v.x+1)*w*.5, y=(1-v.y)*h*.5;
      if(x<xMin || x>xMax || y<yMin || y>yMax) return;
    }
    v.copy(pos);
    v.y+=lift;
    v.project(stage.camera);
    if(v.z>1 || v.z< -1) return;
    const at=(v.x+1)*w*.5, y=(1-v.y)*h*.5+(below ? 17 : -17);
    const radius=Math.min(74,caption.length*3.42+12);
    const x=Math.max(xMin+radius,Math.min(xMax-radius,at));
    if(Math.abs(x-at)>radius*.53) return;
    if(x-radius<xMin || x+radius>xMax || y-14<yMin || y+15>yMax) return;
    if(placed.some(e=>(index!=null && e.index===index) || (Math.abs(e.x-x)<radius+e.radius+5 && Math.abs(e.y-y)<32))) return;
    for(let i=0;i<count;i++) {
      const a=islands[i];
      if(index!==a.index && Math.abs(a.y-y)<15+a.radius && Math.abs(a.x-x)<radius+a.radius) return;
    }
    const el=labels[placed.length];
    el.index=index;
    el.x=x; el.y=y; el.radius=radius;
    el.hidden=false;
    if(el.caption!==caption) {
      el.caption=caption; el.textContent=caption;
    }
    if(el.tint!==color) { el.tint=color; el.style.setProperty('--tint',color); }
    el.style.transform='translate('+x.toFixed(1)+'px,'+y.toFixed(1)+'px) translate(-50%,-50%)';
    placed.push(el);
    return true;
  }
  function end(){
    for(let i=placed.length;i<labels.length;i++) labels[i].hidden=true;
  }
  return {begin,avoid,put,end,dispose(){root.remove();}};
}
