// Post-traitement "caméra de survie" : bloom discret, étalonnage froid, grain de pellicule, vignettage,
// aberration chromatique et distorsion qui montent quand elle est proche, flou de bord en panique.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const LensShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    fear: { value: 0 }, // 0..1 : proximité de l'ennemie
    hurt: { value: 0 }, // 0..1 : flash rouge (capture, trousse)
    blast: { value: 0 }, // 0..1 : souffle d'une explosion proche (éblouissement, image qui tremble)
    grain: { value: 0.025 },
    vel: { value: new THREE.Vector2() }, // flou de mouvement directionnel quand on tourne vite (en UV)
    flash: { value: 0 }, // 0..1 : éclair de bouche, sur-exposition de la caméra
    res: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float time, fear, hurt, blast, grain, flash; uniform vec2 res, vel;
    varying vec2 vUv;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      // légère distorsion en barillet (objectif grand angle), plus forte quand on panique
      vec2 uv = 0.5 + c * (1.0 + r2 * (0.06 + fear * 0.1));
      // aberration chromatique sur les bords
      float ca = (0.0012 + fear * 0.006 + blast * 0.02) * (0.3 + r2 * 3.0);
      vec2 dir = normalize(c + 1e-5) * ca;
      vec3 col;
      if (dot(vel, vel) > 1e-7) { // flou de mouvement : on tourne vite la tête (caméra corporelle)
        col = vec3(0.0);
        for (int i = 0; i < 7; i++) {
          vec2 o = vel * (float(i) / 6.0 - 0.5);
          col.r += texture2D(tDiffuse, uv + o + dir).r;
          col.g += texture2D(tDiffuse, uv + o).g;
          col.b += texture2D(tDiffuse, uv + o - dir).b;
        }
        col /= 7.0;
      } else {
        col.r = texture2D(tDiffuse, uv + dir).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, uv - dir).b;
      }
      if (blast > 0.01) { // flou radial (onde de choc)
        vec3 acc = col;
        for (int i = 1; i <= 6; i++) acc += texture2D(tDiffuse, 0.5 + (uv - 0.5) * (1.0 - float(i) * 0.012 * blast)).rgb;
        col = mix(col, acc / 7.0, min(1.0, blast * 1.5));
      }
      // étalonnage : ombres froides (bleu-vert), hautes lumières légèrement chaudes, saturation réduite
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(l), col, 0.78);
      col += vec3(-0.010, 0.004, 0.018) * (1.0 - smoothstep(0.0, 0.35, l));
      col *= mix(vec3(0.94, 1.0, 1.06), vec3(1.05, 1.0, 0.92), smoothstep(0.2, 0.9, l));
      // vignettage (plus serré quand elle est proche)
      float vig = smoothstep(0.85, 0.18 - fear * 0.08, length(c * vec2(1.0, 0.85)) * (1.0 + fear * 0.25));
      col *= mix(0.12, 1.0, vig);
      // pulsation rouge
      col = mix(col, col * vec3(1.4, 0.25, 0.2) + vec3(0.12, 0.0, 0.0), hurt * (0.4 + r2 * 1.8));
      // éblouissement blanc-orangé
      col = mix(col, vec3(1.0, 0.92, 0.8), blast * blast * 0.45);
      // éclair de bouche : la caméra sur-expose une fraction de seconde
      col += flash * vec3(0.5, 0.42, 0.3) * (1.0 - r2);
      // grain animé (plus visible dans les ombres)
      float n = hash(vUv * res + fract(time * 13.7) * 100.0) - 0.5;
      col += n * grain * (1.3 - l);
      // lignes de balayage très légères
      col *= 1.0 - 0.025 * sin(vUv.y * res.y * 1.4);
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
};

export class Post {
  constructor(renderer, scene, camera, gunScene, gunCam) {
    this.renderer = renderer;
    this.composer = new EffectComposer(renderer);
    const main = new RenderPass(scene, camera);
    this.composer.addPass(main);
    // l'arme est rendue par-dessus (sa propre scène et son éclairage), sans effacer la couleur
    this.gunPass = new RenderPass(gunScene, gunCam);
    this.gunPass.clear = false; this.gunPass.clearDepth = true;
    this.composer.addPass(this.gunPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.35, 2.2);
    this.composer.addPass(this.bloom);
    this.lens = new ShaderPass(LensShader);
    this.composer.addPass(this.lens);
    this.composer.addPass(new OutputPass());
    this.enabled = true;
  }

  setSize(w, h, pr) {
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.lens.uniforms.res.value.set(w * pr, h * pr);
  }

  setQuality(q) {
    this.enabled = q !== 'low';
    this.bloom.enabled = q !== 'med';
  }

  render(dt, { fear = 0, hurt = 0, blast = 0, gun = false, vel = null, flash = 0 } = {}) {
    const u = this.lens.uniforms;
    u.time.value += dt;
    u.fear.value += (fear - u.fear.value) * Math.min(1, dt * 3);
    u.hurt.value = hurt;
    u.blast.value = blast;
    u.flash.value = flash;
    if (vel) u.vel.value.copy(vel); else u.vel.value.set(0, 0);
    this.gunPass.enabled = gun;
    this.composer.render(dt);
  }
}
