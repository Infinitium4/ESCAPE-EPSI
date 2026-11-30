// Look « caméra corporelle » réaliste : objectif grand-angle (distorsion en barillet), aberration chromatique,
// flou de mouvement directionnel (quand on tourne vite), étalonnage désaturé froid, grain de pellicule, vignettage.
// S'applique avant le tone mapping (OutputPass), donc sur l'image HDR.
export const BodycamShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAspect: { value: 16 / 9 }, uVel: { value: [0, 0] }, uStrength: { value: 1 }, uFlash: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uAspect, uStrength, uFlash; uniform vec2 uVel;
    varying vec2 vUv;
    float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    vec2 barrel(vec2 uv, float k){ vec2 c = uv - 0.5; c.x *= uAspect; float r2 = dot(c, c); c *= 1.0 + k * r2; c.x /= uAspect; return c + 0.5; }
    void main(){
      vec2 uv = barrel(vUv, 0.2 * uStrength);
      uv = (uv - 0.5) * (1.0 - 0.09 * uStrength) + 0.5;
      vec2 d = uv - 0.5;
      float r = length(d * vec2(uAspect, 1.0));
      vec2 ca = d * (0.0045 * uStrength) * (0.25 + r * 2.2);
      vec3 col = vec3(0.0);
      for (int i = 0; i < 7; i++) {
        float t = float(i) / 6.0 - 0.5;
        vec2 o = uVel * t;
        col.r += texture2D(tDiffuse, uv + o + ca).r;
        col.g += texture2D(tDiffuse, uv + o).g;
        col.b += texture2D(tDiffuse, uv + o - ca).b;
      }
      col /= 7.0;
      // étalonnage : désaturation, ombres froides, contraste doux
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, 0.62);
      col *= mix(vec3(0.9, 1.0, 1.08), vec3(1.0), smoothstep(0.0, 0.6, l));
      col = max((col - 0.16) * 1.1 + 0.16, 0.0);
      // lueur des hautes lumières (halation de l'objectif)
      col += max(l - 1.1, 0.0) * vec3(0.10, 0.11, 0.13);
      // grain
      float g = hash(vUv * vec2(1920.0, 1080.0) + fract(uTime) * 91.7) - 0.5;
      col += g * 0.05 * (1.15 - min(l, 1.0)) * uStrength;
      // vignettage de l'optique
      col *= 1.0 - smoothstep(0.42, 1.05, r) * 0.6 * uStrength;
      // éclair de bouche : sur-exposition de la caméra
      col += uFlash * vec3(0.5, 0.42, 0.3);
      gl_FragColor = vec4(col, 1.0);
    }`,
};
