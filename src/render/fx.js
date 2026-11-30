// Effets d'ambiance : poussière dans la lampe, particules (étincelles, éclats de verre, poussière d'impact, scintillement d'objet),
// éclairs d'orage derrière les vitres, secousse de caméra.
import * as THREE from 'three';

function dotTex() {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const x = c.getContext('2d'), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}
export class Fx {
  constructor(scene) {
    this.scene = scene;
    // poussière en suspension autour de la caméra (boîte qui suit le joueur)
    const N = 240, pos = new Float32Array(N * 3);
    this.dustV = [];
    for (let i = 0; i < N; i++) { pos.set([(Math.random() - 0.5) * 12, Math.random() * 3, (Math.random() - 0.5) * 12], i * 3); this.dustV.push(new THREE.Vector3((Math.random() - 0.5) * 0.05, (Math.random() - 0.3) * 0.04, (Math.random() - 0.5) * 0.05)); }
    this.dustGeo = new THREE.BufferGeometry(); this.dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(this.dustGeo, new THREE.PointsMaterial({ map: dotTex(), alphaTest: 0.01, color: 0xcfd8ff, size: 0.045, transparent: true, opacity: 0.4, depthWrite: false, sizeAttenuation: true, blending: THREE.AdditiveBlending }));
    this.dust.frustumCulled = false; scene.add(this.dust);
    // particules : pool de 500 points
    this.P = []; const M = 500;
    this.pGeo = new THREE.BufferGeometry();
    this.pPos = new Float32Array(M * 3); this.pCol = new Float32Array(M * 3);
    this.pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3)); this.pGeo.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    for (let i = 0; i < M; i++) this.P.push({ life: 0, max: 1, v: new THREE.Vector3(), g: 0, c: new THREE.Color(), x: 0, y: -99, z: 0 });
    this.pts = new THREE.Points(this.pGeo, new THREE.PointsMaterial({ map: dotTex(), size: 0.09, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.pts.frustumCulled = false; scene.add(this.pts);
    this.shake = 0; this.shakeT = 0; this.lightning = 0; this.nextBolt = 20 + Math.random() * 30; this.boltQueue = [];
  }

  burst(x, y, z, { n = 20, color = 0xffc060, speed = 2, up = 1, gravity = 6, life = 0.6, spread = 1 } = {}) {
    const c = new THREE.Color(color);
    for (const p of this.P) {
      if (n <= 0) break;
      if (p.life > 0) continue;
      n--;
      p.x = x; p.y = y; p.z = z; p.life = p.max = life * (0.6 + Math.random() * 0.8); p.g = gravity; p.c.copy(c);
      const a = Math.random() * 6.283, s = speed * (0.3 + Math.random() * 0.9) * spread;
      p.v.set(Math.cos(a) * s, up * (0.3 + Math.random()) * speed * 0.8, Math.sin(a) * s);
    }
  }
  sparks(x, y, z) { this.burst(x, y, z, { n: 26, color: 0xffd070, speed: 2.8, gravity: 7, life: 0.55 }); }
  glass(x, z) { this.burst(x, 0.3, z, { n: 40, color: 0xbfe4ff, speed: 2.4, gravity: 8, life: 0.9 }); }
  dustPuff(x, y, z) { this.burst(x, y, z, { n: 14, color: 0x6a6a72, speed: 0.9, up: 0.3, gravity: -0.3, life: 0.9 }); }
  blood(x, y, z) { this.burst(x, y, z, { n: 22, color: 0x8a0f0f, speed: 1.8, gravity: 6, life: 0.7 }); }
  sparkle(x, y, z, color = 0xffe08a) { this.burst(x, y, z, { n: 18, color, speed: 1.1, up: 1.6, gravity: -1.2, life: 0.9 }); }

  kick(a) { this.shake = Math.max(this.shake, a); }

  /** Appelée à chaque image. thunder() est appelé pour faire gronder le tonnerre. */
  update(dt, camPos, thunder) {
    // poussière : boîte autour de la caméra
    const a = this.dustGeo.attributes.position.array;
    for (let i = 0; i < this.dustV.length; i++) {
      const v = this.dustV[i];
      for (let k = 0; k < 3; k++) {
        a[i * 3 + k] += v.getComponent(k) * dt + Math.sin(performance.now() * 0.0004 + i + k) * 0.0005;
        const c = k === 0 ? camPos.x : k === 1 ? 1.5 : camPos.z, half = k === 1 ? 1.6 : 6;
        if (a[i * 3 + k] > c + half) a[i * 3 + k] -= half * 2; else if (a[i * 3 + k] < c - half) a[i * 3 + k] += half * 2;
      }
    }
    this.dustGeo.attributes.position.needsUpdate = true;
    // particules
    for (let i = 0; i < this.P.length; i++) {
      const p = this.P[i];
      if (p.life <= 0) { this.pPos[i * 3 + 1] = -99; continue; }
      p.life -= dt; p.v.y -= p.g * dt; p.x += p.v.x * dt; p.y += p.v.y * dt; p.z += p.v.z * dt;
      if (p.y < 0.02 && p.g > 0) { p.y = 0.02; p.v.multiplyScalar(0.3); }
      const f = Math.max(0, p.life / p.max);
      this.pPos[i * 3] = p.x; this.pPos[i * 3 + 1] = p.y; this.pPos[i * 3 + 2] = p.z;
      this.pCol[i * 3] = p.c.r * f; this.pCol[i * 3 + 1] = p.c.g * f; this.pCol[i * 3 + 2] = p.c.b * f;
    }
    this.pGeo.attributes.position.needsUpdate = true; this.pGeo.attributes.color.needsUpdate = true;
    this.shake = Math.max(0, this.shake - dt * 1.8); this.shakeT += dt * 38;
    // orage : éclair, puis tonnerre quelques secondes plus tard
    this.nextBolt -= dt;
    if (this.nextBolt <= 0) { this.nextBolt = 25 + Math.random() * 45; this.lightning = 1; this.boltQueue.push({ t: 0.6 + Math.random() * 3, near: Math.random() }); if (Math.random() < 0.5) this.boltQueue.push({ t: 0.25, flash: true }); }
    this.lightning = Math.max(0, this.lightning - dt * 3.2);
    for (let i = this.boltQueue.length - 1; i >= 0; i--) {
      const b = this.boltQueue[i]; b.t -= dt;
      if (b.t <= 0) { if (b.flash) this.lightning = 0.8; else thunder?.(b.near); this.boltQueue.splice(i, 1); }
    }
  }
  /** Décalage de caméra (rotation x, y) lié à la secousse. */
  shakeOffset() {
    const s = this.shake * this.shake;
    return { x: Math.sin(this.shakeT * 1.3) * 0.03 * s, y: Math.cos(this.shakeT * 1.7) * 0.03 * s, z: Math.sin(this.shakeT) * 0.02 * s };
  }
}
