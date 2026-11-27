// Poussière en suspension autour du joueur : invisible dans le noir, elle scintille dans le faisceau de la lampe.
import * as THREE from 'three';

const N = 900, BOX = 9;

export class Dust {
  constructor() {
    const pos = new Float32Array(N * 3), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = Math.random() * BOX; pos[i * 3 + 1] = Math.random() * 3; pos[i * 3 + 2] = Math.random() * BOX;
      seed[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    this.uniforms = {
      time: { value: 0 }, origin: { value: new THREE.Vector3() },
      lightPos: { value: new THREE.Vector3() }, lightDir: { value: new THREE.Vector3(0, 0, -1) },
      lightOn: { value: 1 }, cosAngle: { value: Math.cos(0.6) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        uniform float time; uniform vec3 origin, lightPos, lightDir; uniform float lightOn, cosAngle;
        attribute float seed; varying float vA;
        void main() {
          // boîte qui suit le joueur (les grains "bouclent" autour de lui) + lente dérive
          vec3 p = position + vec3(sin(time * 0.13 + seed * 40.0), sin(time * 0.07 + seed * 17.0) * 0.6, cos(time * 0.11 + seed * 23.0)) * 0.35;
          p.xz = origin.xz + mod(p.xz - origin.xz + ${(BOX / 2).toFixed(1)}, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)};
          vec3 d = p - lightPos; float dist = length(d);
          float inCone = smoothstep(cosAngle, cosAngle + 0.12, dot(d / dist, lightDir));
          vA = lightOn * inCone * smoothstep(9.0, 0.6, dist) * (0.35 + 0.65 * fract(seed * 7.13 + time * 0.2));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vA *= smoothstep(0.7, 1.4, -mv.z); // rien collé à l'objectif
          gl_PointSize = clamp((0.6 + seed * 0.9) * (60.0 / -mv.z), 1.0, 4.5);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        varying float vA;
        void main() {
          float r = length(gl_PointCoord - 0.5);
          if (r > 0.5) discard;
          gl_FragColor = vec4(vec3(1.0, 0.95, 0.85), vA * smoothstep(0.5, 0.0, r) * 0.55);
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  update(dt, camera, flash, on) {
    const u = this.uniforms;
    u.time.value += dt;
    u.origin.value.copy(camera.position);
    flash.getWorldPosition(u.lightPos.value);
    const t = new THREE.Vector3(); flash.target.getWorldPosition(t);
    u.lightDir.value.copy(t).sub(u.lightPos.value).normalize();
    u.lightOn.value += ((on ? 1 : 0) - u.lightOn.value) * Math.min(1, dt * 10);
    u.cosAngle.value = Math.cos(flash.angle);
  }
}
