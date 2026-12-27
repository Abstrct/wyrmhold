/* Project solid triangles into the same pixel grid for each subject. Return
 * overlaps regardless of depth so even perfectly occluded figures count.
 * Send this function into a browser with page.eval. It has no runtime cost
 * or imports in the game. Materials with negligible opacity, sky, sprites,
 * and particles are omitted. Use screenshots to judge transparent effects. */
// An optional observer receives the current subject and its linear pixel
// indices for overlay checks. Treat the array as read-only.
export function outlines(camera, subjects, width, height, onPixels) {
  camera.updateMatrixWorld();
  const vp=camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse);
  const local=vp.clone(), world=vp.clone(), inst=vp.clone();
  const v=camera.position.clone(), seen=new Uint32Array(width*height);
  const coverage=[], overlaps=[];
  let xy=new Float32Array(0);
  for (const [name,root] of subjects) {
    const pixels=[], token=coverage.length+1;
    let x0=width, x1=0, y0=height, y1=0;
    function raster(a,b,c) {
      let ax=xy[a], ay=xy[a+1], bx=xy[b], by=xy[b+1], cx=xy[c], cy=xy[c+1];
      if (ay>by) { const x=ax, y=ay; ax=bx; ay=by; bx=x; by=y; }
      if (by>cy) { const x=cx, y=cy; cx=bx; cy=by; bx=x; by=y; }
      if (ay>by) { const x=ax, y=ay; ax=bx; ay=by; bx=x; by=y; }
      const lo=Math.max(0,Math.ceil(ay)),hi=Math.min(height,Math.ceil(cy));
      for(let y=lo;y<hi;++y) {
        const s=ax+(cx-ax)*(y-ay)/(cy-ay);
        const t=y<by ? ax+(bx-ax)*(y-ay)/(by-ay) : bx+(cx-bx)*(y-by)/(cy-by);
        const start=Math.max(0,Math.ceil(Math.min(s,t))),end=Math.min(width,Math.ceil(Math.max(s,t)));
        for(let x=start;x<end;++x) {
          const at=y*width+x;
          if (seen[at]===token) continue;
          seen[at]=token; pixels.push(at);
          x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,y); y1=Math.max(y1,y);
        }
      }
    }
    root.traverseVisible(m=>{
      if (!m.isMesh || m.isSprite || m.material?.opacity<.22 || m.material?.visible===false) return;
      const {attributes:{position},index}=m.geometry;
      for (let j=0;j<(m.isInstancedMesh ? m.count : 1);++j) {
        world.copy(m.matrixWorld);
        if(m.isInstancedMesh) {m.getMatrixAt(j,inst); world.multiply(inst);}
        local.multiplyMatrices(vp,world);
        if (xy.length<position.count*2) xy=new Float32Array(position.count*2);
        for(let i=0;i<position.count;++i) {
          m.getVertexPosition(i,v).applyMatrix4(local);
          xy[2*i]=(v.x+1)*width*.5-.5;
          xy[2*i+1]=v.z>1 || v.z< -1 ? NaN : (1-v.y)*height*.5-.5;
        }
        const n=index ? index.count : position.count;
        for(let i=0;i<n;i+=3) {
          if(index) raster(2*index.getX(i),2*index.getX(i+1),2*index.getX(i+2));
          else raster(2*i,2*i+2,2*i+4);
        }
      }
    });
    for (const item of coverage) {
      let hits=0;
      for(const index of item.pixels) if (seen[index]===token) hits++;
      if (hits) overlaps.push([item.name,name,hits,Math.round(100*hits/Math.min(item.pixels.length,pixels.length))]);
    }
    onPixels?.(name,pixels);
    coverage.push({name,pixels,bounds:[x0,y0,x1,y1]});
  }
  return {overlaps,figures:coverage.map(({name,pixels,bounds})=>({name,count:pixels.length,bounds}))};
}
