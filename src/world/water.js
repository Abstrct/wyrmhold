// @ts-nocheck
import * as T from 'three';
import { U, smooth } from './look.js';

// The Gate and phones catch the sky and the sun on the existing waves.
// Only close views in the Hold need a second camera for scenery and beasts.
export function lightLake(stage, lake, overlays) {
  const { material, geometry } = lake;
  const { uniforms } = material;
  const { sunV, sun, lower, horizon } = stage.mood;
  material.defines.LAKE_SUN = 1;
  uniforms.lakeSun = { value: sunV };
  uniforms.sunlight = { value: new T.Color(sun) };
  uniforms.skyC.value.set(lower).lerp(new T.Color(horizon), .23);
  if (stage.light || !overlays) return;

  material.defines.MIRROR_LAKE = 1;
  uniforms.lakeImage = { value: null };
  uniforms.lakeView = { value: new T.Matrix4() };
  uniforms.reflection = { value: 0 };

  const mirror = new T.PerspectiveCamera();
  const local = new T.Matrix4(), point = new T.Vector4(), plane = new T.Vector4();
  const forward = new T.Vector3(), lastEye = new T.Vector3(), key = new T.Vector3();
  const hidden = [lake, ...overlays], visible = [];
  let target, captured = -Infinity;

  // The renderer can lose its context while the scene stays alive.
  // Recreate the buffer lazily when the lake next fills enough of the view.
  material.addEventListener('dispose', () => {
    target?.dispose();
    target = uniforms.lakeImage.value = null;
    captured = -Infinity;
  });

  // Called only after frustum culling. Shadows and poses are already current.
  lake.onBeforeRender = (renderer, scene, camera) => {
    if (camera !== stage.camera) return;
    uniforms.reflection.value = 0;
    const y = lake.matrixWorld.elements[13];
    if (stage.detail() < 2 || camera.position.y < y+.08) return;

    // Fit a small render target to the visible part of the projected rim.
    // A wide canvas or an off-centre lens shouldn't spend pixels on empty sky.
    local.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(lake.matrixWorld);
    const rim = geometry.attributes.position;
    let left=1, right=-1, bottom=1, top=-1, inFront=false;
    for (let i=1; i<rim.count; i+=4) {
      point.set(rim.getX(i),rim.getY(i),0,1).applyMatrix4(local);
      if (point.w>=camera.near) inFront=true;
      const w=Math.max(camera.near,point.w);
      left=Math.min(left,point.x/w); right=Math.max(right,point.x/w);
      bottom=Math.min(bottom,point.y/w); top=Math.max(top,point.y/w);
    }
    left=Math.max(left,-1); right=Math.min(right,1);
    bottom=Math.max(bottom,-1); top=Math.min(top,1);
    if (!inFront || right<=left || top<=bottom) return;
    const area=(right-left)*(top-bottom)*.25;
    if (area<=.022) return;
    uniforms.reflection.value=smooth(.022,.065,area);

    // Reproject the previous view between captures. The ripples keep moving
    // every frame. A fast pan or a still frame must see the new pose at once.
    const now=U.uTime.value;
    if (!stage.motion.matches && now-captured < .04 && lastEye.distanceToSquared(camera.position)<.16) return;
    const prior=renderer.getRenderTarget();
    if (!target) {
      target = new T.WebGLRenderTarget(432,288,{ type:prior?.texture.type ?? T.UnsignedByteType });
      uniforms.lakeImage.value = target.texture;
    }
    mirror.position.copy(camera.position);
    mirror.position.y=2*y-camera.position.y;
    camera.getWorldDirection(forward);
    forward.y*=-1;
    mirror.up.set(0,1,0).transformDirection(camera.matrixWorld);
    mirror.up.y*=-1;
    mirror.lookAt(forward.add(mirror.position));
    mirror.updateMatrixWorld();

    // Mirroring reverses the horizontal axis, including the HUD lens shift.
    // Leave some margin for ripple distortion and movement between captures.
    const projection=mirror.projectionMatrix.copy(camera.projectionMatrix);
    const p=projection.elements, width=(right-left)*.56, height=(top-bottom)*.56;
    p[0]/=width; p[8]=(-p[8]-(left+right)*.5)/width;
    p[5]/=height; p[9]=(p[9]+(bottom+top)*.5)/height;
    uniforms.lakeView.value.multiplyMatrices(projection,mirror.matrixWorldInverse);

    // Use the surface as an oblique near plane so neither the seabed nor
    // submerged limbs enter the image. This also works on custom shaders.
    plane.set(0,1,0,-y).applyMatrix4(local.copy(mirror.matrixWorld).transpose());
    point.set(Math.sign(plane.x),Math.sign(plane.y),1,1).applyMatrix4(local.copy(projection).invert());
    plane.multiplyScalar(2/plane.dot(point));
    p[2]=plane.x; p[6]=plane.y; p[10]=plane.z+1; p[14]=plane.w;
    mirror.projectionMatrixInverse.copy(projection).invert();

    const shadows=renderer.shadowMap.autoUpdate, update=scene.matrixWorldAutoUpdate;
    key.copy(U.uKeyView.value);
    try {
      hidden.forEach((mesh,i)=>{ visible[i]=mesh.visible; mesh.visible=false; });
      scene.matrixWorldAutoUpdate=renderer.shadowMap.autoUpdate=false;
      U.uKeyView.value.copy(key).transformDirection(camera.matrixWorld).transformDirection(mirror.matrixWorldInverse);
      renderer.setRenderTarget(target);
      renderer.state.buffers.depth.setMask(true);
      renderer.render(scene,mirror);
      captured=now;
      lastEye.copy(camera.position);
    } finally {
      hidden.forEach((mesh,i)=>{ mesh.visible=visible[i]; });
      scene.matrixWorldAutoUpdate=update;
      renderer.shadowMap.autoUpdate=shadows;
      U.uKeyView.value.copy(key);
      renderer.setRenderTarget(prior);
    }
  };
}
