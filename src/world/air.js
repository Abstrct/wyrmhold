import * as T from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// The sky writes zero to the otherwise unused alpha of the scene target.
// Trees and buildings cover it, translucent cloud banks partially cover it.
// Never sample RGB for visibility. A bright window is still an occluder.
const shafts = {
  name: 'Sun shafts',
  uniforms: {
    tDiffuse: { value: null }, uSun: { value: new T.Vector2() },
    uAspect: { value: 1 }, uSteps: { value: 0 }
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }`,
  fragmentShader: `
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform vec2 uSun;
    uniform float uAspect;
    uniform int uSteps;
    void main() {
      vec2 ray = uSun - vUv;
      // A low view across the Hold can see rays from just above the frame.
      // Stop at the border instead of smearing the last row of pixels.
      vec2 edge = abs(step(vec2(0.), ray) - vUv) / max(abs(ray), vec2(.00001));
      float reach = min(.92, min(edge.x, edge.y));
      vec2 axis = ray * vec2(uAspect, 1.);
      float dist = length(axis);
      // A fixed pattern breaks up bands without moving grain in a still sky.
      float jitter = .24 + .52 * fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
      float light = 0.;
      for (int i = 0; i < uSteps; i++) {
        float t = (float(i) + jitter) / float(uSteps);
        float cover = texture2D(tDiffuse, vUv + ray * reach * t).a;
        light += (1. - smoothstep(.18, .98, cover)) * (1.2 - .4 * t);
      }
      // Broken high cloud trims the broad shafts where the sky is clear
      // between silhouettes. Widen the penumbra close to the sun.
      float angle = axis.x / max(.0001, dist);
      float gaps = .52 + .26 * sin(18. * angle) + .17 * sin(52. * angle) + .08 * sin(91. * angle);
      float beam = mix(.62, smoothstep(.13, .84, gaps), smoothstep(.04, .26, dist));
      float cone = mix(.08, 1., smoothstep(-.08, .24, ray.y));
      light *= cone * (.22 + 1.52 * beam) * exp(-2.45 * dist) * reach / float(uSteps);
      gl_FragColor = vec4(light, 0., 0., 1.);
    }`
};

export function sunShafts(md, sanitize) {
  if (!md.rays) return null;
  const pass = new ShaderPass(shafts);
  const target = new T.WebGLRenderTarget(1, 1, { format: T.RedFormat, depthBuffer: false });
  const sun = new T.Vector3();
  const strength = { value: 0 };
  // Composite in the existing first colour pass, with no extra full-size
  // buffer, depth resolve or scene draw. Leave other scenes' shaders alone.
  sanitize.material.defines.SUN_SHAFTS = 1;
  sanitize.uniforms.tShafts = { value: target.texture };
  sanitize.uniforms.uShaftTint = { value: new T.Color(md.sun) };
  sanitize.uniforms.uShaftStrength = strength;
  return {
    render(renderer, camera, source, detail) {
      strength.value = 0;
      if (!detail) return;
      sun.copy(md.sunV).transformDirection(camera.matrixWorldInverse);
      if (sun.z >= -.1) return;
      sun.applyMatrix4(camera.projectionMatrix);
      const off = Math.max(Math.abs(sun.x), Math.abs(sun.y));
      if (off >= 2.65) return;
      strength.value = md.rays * (1 - T.MathUtils.smoothstep(off, 1, 2.65));
      const { width, height } = source;
      const budget = detail > 1 ? 92000 : 32000;
      const scale = Math.min(.33, Math.sqrt(budget / (width * height)));
      target.setSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
      pass.uniforms.uSun.value.set(.5 + .5 * sun.x, .5 + .5 * sun.y);
      pass.uniforms.uAspect.value = width / height;
      pass.uniforms.uSteps.value = detail > 1 ? 24 : 16;
      pass.render(renderer, target, source);
    },
    dispose() { pass.dispose(); target.dispose(); }
  };
}
