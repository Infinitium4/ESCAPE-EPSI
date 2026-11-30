// Effets d'armes : balles traçantes, impacts (trous, étincelles, poussière de plâtre), explosions.
// Tout est mutualisé (quelques draw calls, lumières pré-allouées) pour ne pas faire recompiler les shaders en plein combat.
import * as THREE from 'three';
import { CS, WALL_H } from '../sim/level.js';

const rnd = (a, b) => a + Math.random() * (b - a);

function canvasTex(size, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const radial = (x, cx, cy, r, stops) => { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; };

// --- textures procédurales ---
/** Impact de balle : trou noir, auréole brûlée, éclats de peinture qui laissent voir le plâtre, fissures. */
const holeTex = () => canvasTex(128, (x, s) => {
  const m = s / 2;
  x.fillStyle = radial(x, m, m, m, [[0, 'rgba(18,16,14,0.95)'], [0.4, 'rgba(35,31,28,0.7)'], [1, 'rgba(40,36,32,0)']]);
  x.fillRect(0, 0, s, s);
  for (let i = 0; i < 14; i++) { // éclats de peinture
    const a = Math.random() * Math.PI * 2, d = rnd(10, 26);
    x.fillStyle = `rgba(${200 + Math.random() * 30 | 0},${195 + Math.random() * 25 | 0},${180 + Math.random() * 20 | 0},${rnd(0.35, 0.7)})`;
    x.beginPath(); x.ellipse(m + Math.cos(a) * d, m + Math.sin(a) * d, rnd(3, 9), rnd(2, 5), a, 0, Math.PI * 2); x.fill();
  }
  x.strokeStyle = 'rgba(15,12,10,0.7)'; x.lineWidth = 1.2;
  for (let i = 0; i < 7; i++) { // fissures
    let a = Math.random() * Math.PI * 2, px = m, py = m;
    x.beginPath(); x.moveTo(px, py);
    for (let k = 0; k < 4; k++) { a += rnd(-0.5, 0.5); const l = rnd(6, 13); px += Math.cos(a) * l; py += Math.sin(a) * l; x.lineTo(px, py); }
    x.stroke();
  }
  x.fillStyle = radial(x, m, m, 14, [[0, 'rgba(0,0,0,1)'], [0.7, 'rgba(5,4,3,1)'], [1, 'rgba(10,8,6,0)']]);
  x.beginPath(); x.arc(m, m, 14, 0, Math.PI * 2); x.fill();
});

/** Trace de brûlure au sol : centre carbonisé, projections en étoile. */
const scorchTex = () => canvasTex(256, (x, s) => {
  const m = s / 2;
  x.fillStyle = radial(x, m, m, m, [[0, 'rgba(8,6,5,0.95)'], [0.3, 'rgba(14,11,9,0.85)'], [0.65, 'rgba(25,20,16,0.4)'], [1, 'rgba(30,25,20,0)']]);
  x.fillRect(0, 0, s, s);
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * Math.PI * 2, l = rnd(0.35, 0.95) * m, w = rnd(1.5, 6);
    const g = x.createLinearGradient(m, m, m + Math.cos(a) * l, m + Math.sin(a) * l);
    g.addColorStop(0, 'rgba(10,8,6,0.7)'); g.addColorStop(1, 'rgba(10,8,6,0)');
    x.strokeStyle = g; x.lineWidth = w; x.beginPath(); x.moveTo(m, m); x.lineTo(m + Math.cos(a) * l, m + Math.sin(a) * l); x.stroke();
  }
  for (let i = 0; i < 60; i++) { // grains de suie
    const a = Math.random() * Math.PI * 2, d = Math.random() * m * 0.9;
    x.fillStyle = `rgba(5,4,3,${rnd(0.2, 0.6)})`; x.beginPath(); x.arc(m + Math.cos(a) * d, m + Math.sin(a) * d, rnd(1, 4), 0, Math.PI * 2); x.fill();
  }
});

/** Éclaboussure de sang : flaque irrégulière, gouttes projetées autour, bord plus sombre. */
const bloodTex = () => canvasTex(128, (x, s) => {
  const m = s / 2;
  const blob = (cx, cy, r, a) => { x.fillStyle = radial(x, cx, cy, r, [[0, `rgba(95,4,8,${a})`], [0.75, `rgba(70,2,5,${a * 0.95})`], [1, 'rgba(50,0,3,0)']]); x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill(); };
  for (let i = 0; i < 7; i++) blob(m + rnd(-12, 12), m + rnd(-12, 12), rnd(14, 26), 0.95);
  for (let i = 0; i < 22; i++) { // projections
    const a = Math.random() * Math.PI * 2, d = rnd(26, 58);
    blob(m + Math.cos(a) * d, m + Math.sin(a) * d, rnd(1.5, 5), 0.9);
  }
  for (let i = 0; i < 6; i++) { // traînées
    const a = Math.random() * Math.PI * 2, l = rnd(20, 50);
    x.strokeStyle = 'rgba(80,3,6,0.8)'; x.lineWidth = rnd(1.5, 4); x.lineCap = 'round';
    x.beginPath(); x.moveTo(m, m); x.lineTo(m + Math.cos(a) * l, m + Math.sin(a) * l); x.stroke();
  }
});

/** Entaille dans le placo (rafale) : cratère arraché, plâtre blanc à vif, bords de carton déchirés, fissures. */
const gougeTex = () => canvasTex(128, (x, s) => {
  const m = s / 2;
  // ombre / suie autour de l'arrachement
  x.fillStyle = radial(x, m, m, m, [[0, 'rgba(25,22,19,0.85)'], [0.55, 'rgba(35,31,27,0.45)'], [1, 'rgba(40,36,32,0)']]);
  x.fillRect(0, 0, s, s);
  const shape = (rmin, rmax, sy) => { const pts = []; for (let i = 0; i <= 16; i++) { const a = i / 16 * Math.PI * 2, r = rnd(rmin, rmax); pts.push([m + Math.cos(a) * r, m + Math.sin(a) * r * sy]); } return pts; };
  const outer = shape(24, 42, 0.75);
  // carton déchiré (bord brun) puis plâtre à vif, gris (pas blanc pur : il doit se détacher du mur)
  x.fillStyle = 'rgba(120,98,70,0.95)';
  x.beginPath(); outer.forEach(([px, py]) => x.lineTo(px, py)); x.fill();
  x.fillStyle = 'rgba(176,170,158,0.97)';
  x.beginPath(); outer.forEach(([px, py]) => x.lineTo(m + (px - m) * 0.86, m + (py - m) * 0.86)); x.fill();
  // cavité profonde
  x.fillStyle = radial(x, m, m, 26, [[0, 'rgba(18,15,12,1)'], [0.6, 'rgba(55,50,44,0.95)'], [1, 'rgba(150,144,132,0)']]);
  x.beginPath(); x.arc(m, m, 26, 0, Math.PI * 2); x.fill();
  for (let i = 0; i < 3; i++) { x.fillStyle = 'rgba(3,2,2,1)'; x.beginPath(); x.arc(m + rnd(-10, 10), m + rnd(-7, 7), rnd(3.5, 6.5), 0, Math.PI * 2); x.fill(); }
  x.strokeStyle = 'rgba(20,16,12,0.85)'; x.lineWidth = 1.5;
  for (let i = 0; i < 10; i++) {
    let a = Math.random() * Math.PI * 2, px = m + Math.cos(a) * 32, py = m + Math.sin(a) * 25;
    x.beginPath(); x.moveTo(px, py);
    for (let k = 0; k < 3; k++) { a += rnd(-0.5, 0.5); px += Math.cos(a) * rnd(6, 12); py += Math.sin(a) * rnd(6, 12); x.lineTo(px, py); }
    x.stroke();
  }
});

/** Flaque de sang : bord net et brillant, centre plus sombre. */
const poolTex = () => canvasTex(256, (x, s) => {
  const m = s / 2;
  x.fillStyle = 'rgba(62,2,5,0.96)';
  x.beginPath();
  for (let i = 0; i <= 28; i++) { const a = i / 28 * Math.PI * 2, r = m * rnd(0.72, 0.94); x.lineTo(m + Math.cos(a) * r, m + Math.sin(a) * r); }
  x.fill();
  x.fillStyle = radial(x, m * 0.9, m * 0.9, m * 0.8, [[0, 'rgba(35,0,2,0.9)'], [1, 'rgba(35,0,2,0)']]);
  x.fillRect(0, 0, s, s);
  for (let i = 0; i < 6; i++) { const a = Math.random() * Math.PI * 2, d = m * rnd(0.6, 0.85); x.fillStyle = 'rgba(62,2,5,0.95)'; x.beginPath(); x.arc(m + Math.cos(a) * d, m + Math.sin(a) * d, rnd(10, 22), 0, Math.PI * 2); x.fill(); }
});

/** Empreinte de chaussure ensanglantée (semelle crantée, talon séparé). +Y = pointe du pied. */
const footTex = () => canvasTex(64, (x, s) => {
  x.fillStyle = 'rgba(90,4,8,0.95)';
  x.beginPath(); x.ellipse(32, 22, 11, 16, 0, 0, Math.PI * 2); x.fill(); // avant du pied
  x.beginPath(); x.ellipse(32, 50, 8, 9, 0, 0, Math.PI * 2); x.fill(); // talon
  x.globalCompositeOperation = 'destination-out'; // crans de la semelle
  for (let y = 10; y < 36; y += 5) x.fillRect(22, y, 20, 1.6);
  for (let y = 44; y < 58; y += 4) x.fillRect(25, y, 14, 1.4);
}, true);

/** Boule de feu irrégulière : plusieurs lobes superposés. */
const fireTex = () => canvasTex(128, (x, s) => {
  const m = s / 2;
  x.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 9; i++) {
    const a = Math.random() * Math.PI * 2, d = rnd(0, 18), r = rnd(22, 40);
    x.fillStyle = radial(x, m + Math.cos(a) * d, m + Math.sin(a) * d, r, [[0, 'rgba(255,240,200,0.55)'], [0.4, 'rgba(255,170,70,0.35)'], [1, 'rgba(200,60,10,0)']]);
    x.fillRect(0, 0, s, s);
  }
});

/** Fumée : nuage grumeleux, bords doux. */
const smokeTex = () => canvasTex(128, (x, s) => {
  const m = s / 2;
  for (let i = 0; i < 14; i++) {
    const a = Math.random() * Math.PI * 2, d = rnd(0, 26), r = rnd(16, 34), v = 150 + Math.random() * 50 | 0;
    x.fillStyle = radial(x, m + Math.cos(a) * d, m + Math.sin(a) * d, r, [[0, `rgba(${v},${v},${v},0.32)`], [1, `rgba(${v},${v},${v},0)`]]);
    x.fillRect(0, 0, s, s);
  }
});

const glowTex = () => canvasTex(64, (x, s) => { x.fillStyle = radial(x, s / 2, s / 2, s / 2, [[0, 'rgba(255,255,255,1)'], [0.2, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']]); x.fillRect(0, 0, s, s); });
const ringTex = () => canvasTex(128, (x, s) => { x.fillStyle = radial(x, s / 2, s / 2, s / 2, [[0, 'rgba(255,255,255,0)'], [0.72, 'rgba(255,255,255,0)'], [0.86, 'rgba(255,255,255,0.8)'], [1, 'rgba(255,255,255,0)']]); x.fillRect(0, 0, s, s); });

/** Rebond / arrêt contre murs, sol et plafond. Renvoie true si la particule a touché le sol. */
function collide(L, p, v, px, pz, bounce) {
  let ground = false;
  if (p.y < 0.01) { p.y = 0.01; if (v.y < 0) { v.y = -v.y * bounce; v.x *= 0.6; v.z *= 0.6; ground = true; } }
  if (p.y > WALL_H - 0.02) { p.y = WALL_H - 0.02; if (v.y > 0) v.y = -v.y * 0.3; }
  if (L && L.at(Math.floor(p.x / CS), Math.floor(p.z / CS)) === '#') {
    if (Math.floor(p.x / CS) !== Math.floor(px / CS)) { p.x = px; v.x = -v.x * bounce; }
    if (Math.floor(p.z / CS) !== Math.floor(pz / CS)) { p.z = pz; v.z = -v.z * bounce; }
  }
  return ground;
}

// --- particules ponctuelles (poussière, débris, braises) ---
class Particles {
  constructor(n, additive) {
    this.n = n; this.next = 0;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.alpha = new Float32Array(n);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('tint', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.p = Array.from({ length: n }, () => ({ life: 0, max: 1, v: new THREE.Vector3(), q: new THREE.Vector3(), s0: 0, s1: 0, a0: 0, c: [1, 1, 1], g: 0, drag: 0, bounce: 0.3, flicker: 0 }));
    this.uScale = { value: 600 };
    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: this.uScale }, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: /* glsl */`
        uniform float uScale; attribute vec3 tint; attribute float size, alpha; varying vec3 vC; varying float vA;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vC = tint; vA = alpha * smoothstep(0.12, 0.45, -mv.z);
          gl_PointSize = clamp(size * uScale / -mv.z, 0.0, 90.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vC; varying float vA;
        void main() {
          float r = length(gl_PointCoord - 0.5);
          if (r > 0.5 || vA < 0.003) discard;
          gl_FragColor = vec4(vC, vA * smoothstep(0.5, 0.1, r));
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  spawn(x, y, z, vx, vy, vz, o) {
    const i = this.next; this.next = (i + 1) % this.n;
    const p = this.p[i];
    p.q.set(x, y, z); p.v.set(vx, vy, vz);
    p.life = p.max = o.life; p.s0 = o.size; p.s1 = o.size1 ?? o.size; p.a0 = o.alpha ?? 1; p.c = o.color;
    p.g = o.grav ?? 0; p.drag = o.drag ?? 0; p.bounce = o.bounce ?? 0.3; p.flicker = o.flicker ?? 0; p.delay = o.delay ?? 0;
  }

  update(dt, L) {
    for (let i = 0; i < this.n; i++) {
      const p = this.p[i];
      if (p.life <= 0) { this.alpha[i] = 0; continue; }
      if (p.delay > 0) { p.delay -= dt; this.alpha[i] = 0; continue; }
      p.life -= dt;
      const px = p.q.x, pz = p.q.z;
      p.v.y -= p.g * dt; p.v.multiplyScalar(Math.max(0, 1 - p.drag * dt));
      p.q.addScaledVector(p.v, dt);
      collide(L, p.q, p.v, px, pz, p.bounce);
      const k = Math.max(0, p.life / p.max), u = 1 - k;
      this.pos[i * 3] = p.q.x; this.pos[i * 3 + 1] = p.q.y; this.pos[i * 3 + 2] = p.q.z;
      const f = p.flicker ? 1 - p.flicker * Math.random() : 1;
      this.col[i * 3] = p.c[0] * f; this.col[i * 3 + 1] = p.c[1] * f; this.col[i * 3 + 2] = p.c[2] * f;
      this.size[i] = p.s0 + (p.s1 - p.s0) * u;
      this.alpha[i] = p.a0 * Math.min(1, k * 2.5) * Math.min(1, u * 12 + 0.3);
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.tint.needsUpdate = a.size.needsUpdate = a.alpha.needsUpdate = true;
  }

  clear() { for (const p of this.p) p.life = 0; }
}

// --- étincelles : petits traits incandescents qui suivent leur vitesse ---
class Sparks {
  constructor(n) {
    this.n = n; this.next = 0;
    this.pos = new Float32Array(n * 6); this.col = new Float32Array(n * 6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.p = Array.from({ length: n }, () => ({ life: 0, max: 1, v: new THREE.Vector3(), q: new THREE.Vector3(), heat: 1 }));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.lines.frustumCulled = false;
  }
  spawn(x, y, z, vx, vy, vz, life, heat = 1) {
    const i = this.next; this.next = (i + 1) % this.n;
    const p = this.p[i]; p.q.set(x, y, z); p.v.set(vx, vy, vz); p.life = p.max = life; p.heat = heat;
  }
  update(dt, L) {
    for (let i = 0; i < this.n; i++) {
      const p = this.p[i], o = i * 6;
      if (p.life <= 0) { this.col.fill(0, o, o + 6); continue; }
      p.life -= dt;
      const px = p.q.x, pz = p.q.z;
      p.v.y -= 9.8 * dt; p.v.multiplyScalar(1 - 0.8 * dt);
      p.q.addScaledVector(p.v, dt);
      collide(L, p.q, p.v, px, pz, 0.35);
      const k = Math.max(0, p.life / p.max), h = p.heat * k * k;
      const tl = Math.min(0.025, 0.25 / (p.v.length() + 1e-3));
      this.pos[o] = p.q.x; this.pos[o + 1] = p.q.y; this.pos[o + 2] = p.q.z;
      this.pos[o + 3] = p.q.x - p.v.x * tl; this.pos[o + 4] = p.q.y - p.v.y * tl; this.pos[o + 5] = p.q.z - p.v.z * tl;
      // jaune-blanc chaud qui vire à l'orange puis s'éteint
      this.col[o] = 4 * h; this.col[o + 1] = (1.2 + 1.8 * k) * h; this.col[o + 2] = (0.2 + 0.9 * k * k) * h;
      this.col[o + 3] = this.col[o] * 0.15; this.col[o + 4] = this.col[o + 1] * 0.1; this.col[o + 5] = 0;
    }
    const a = this.lines.geometry.attributes; a.position.needsUpdate = a.color.needsUpdate = true;
  }
  clear() { for (const p of this.p) p.life = 0; }
}

// --- fumée : sprites réutilisés, éclairés à la main (lampe torche = la caméra, feux proches) ---
class Smoke {
  constructor(n, tex) {
    this.group = new THREE.Group();
    this.list = Array.from({ length: n }, () => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
      sp.visible = false; this.group.add(sp);
      return { sp, life: 0, max: 1, v: new THREE.Vector3(), s0: 0, s1: 0, a: 0, c: [1, 1, 1], drag: 0, rise: 0, spin: 0, delay: 0 };
    });
    this.next = 0;
    this._f = new THREE.Vector3(); this._d = new THREE.Vector3();
  }
  spawn(x, y, z, vx, vy, vz, o) {
    const p = this.list[this.next]; this.next = (this.next + 1) % this.list.length;
    p.sp.position.set(x, y, z); p.v.set(vx, vy, vz);
    p.life = p.max = o.life; p.s0 = o.size; p.s1 = o.size1; p.a = o.alpha; p.c = o.color;
    p.drag = o.drag ?? 1.5; p.rise = o.rise ?? 0.1; p.spin = rnd(-0.4, 0.4); p.delay = o.delay || 0; p.hot = o.hot || 0;
    p.sp.material.rotation = Math.random() * Math.PI * 2;
    p.sp.visible = false;
  }
  update(dt, camera, flashOn, fires) {
    camera.getWorldDirection(this._f);
    for (const p of this.list) {
      if (p.life <= 0) { if (p.sp.visible) p.sp.visible = false; continue; }
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.life -= dt;
      const sp = p.sp, k = 1 - p.life / p.max;
      p.v.multiplyScalar(Math.max(0, 1 - p.drag * dt)); p.v.y += p.rise * dt;
      sp.position.addScaledVector(p.v, dt);
      // sous le plafond, la fumée s'étale au lieu de monter
      if (sp.position.y > WALL_H - 0.35) { sp.position.y = WALL_H - 0.35; p.v.y = 0; p.v.x *= 1.02; p.v.z *= 1.02; }
      sp.scale.setScalar(p.s0 + (p.s1 - p.s0) * Math.sqrt(k));
      sp.material.rotation += p.spin * dt;
      // lumière : faisceau de la lampe (centre de l'écran) + feux voisins ; sinon presque noire
      const d = this._d.subVectors(sp.position, camera.position), dist = d.length();
      const cone = flashOn ? Math.max(0, (d.dot(this._f) / Math.max(dist, 0.01) - 0.8) / 0.2) * Math.max(0, 1 - dist / 16) : 0;
      let fire = p.hot * Math.max(0, 1 - k * 4);
      for (const f of fires) { const fd = Math.hypot(sp.position.x - f.x, sp.position.z - f.z); if (fd < 4) fire += f.glow * (1 - fd / 4) * 0.6; }
      const l = Math.min(0.7, 0.12 + cone * 0.6);
      sp.material.color.setRGB(p.c[0] * l + fire, p.c[1] * l + fire * 0.45, p.c[2] * l + fire * 0.12);
      // collée à l'objectif, elle s'efface (sinon l'écran devient un mur blanc)
      const nearCam = Math.min(1, Math.max(0, (dist - sp.scale.x * 0.35 - 0.3) / 1.2));
      sp.material.opacity = p.a * Math.min(1, (p.max - p.life) * 5) * (1 - k) ** 1.3 * nearCam;
      sp.visible = true;
    }
  }
  clear() { for (const p of this.list) { p.life = 0; p.sp.visible = false; } }
}

// --- traçantes : bandes face caméra, tête lumineuse et traînée qui s'estompe ---
class Tracers {
  constructor(n) {
    this.n = n; this.list = [];
    this.pos = new Float32Array(n * 12); this.uv = new Float32Array(n * 8); this.alpha = new Float32Array(n * 4);
    const idx = [];
    for (let i = 0; i < n; i++) { const b = i * 4; idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: /* glsl */`attribute float alpha; varying vec2 vUv; varying float vA;
        void main() { vUv = uv; vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`varying vec2 vUv; varying float vA;
        void main() {
          float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
          float core = pow(across, 6.0), halo = pow(across, 1.5);
          float along = pow(vUv.x, 1.6); // la tête (x = 1) brille, la queue s'efface
          vec3 c = vec3(4.0, 3.0, 1.8) * core + vec3(1.0, 0.55, 0.2) * halo * 0.6;
          gl_FragColor = vec4(c * along * vA, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this._a = new THREE.Vector3(); this._b = new THREE.Vector3(); this._s = new THREE.Vector3(); this._v = new THREE.Vector3();
  }
  /** kind 'streak' : projectile qui avance ; 'beam' : faisceau pâle sur toute la trajectoire qui s'éteint vite. */
  add(S, E, o) {
    if (this.list.length >= this.n) this.list.shift();
    this.list.push({ S: S.clone(), E: E.clone(), len: S.distanceTo(E), t: 0, ...o });
  }
  update(dt, camera) {
    let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const tr = this.list[i]; tr.t += dt;
      let h, tl, al;
      if (tr.kind === 'beam') {
        h = tr.len; tl = 0; al = tr.alpha * Math.max(0, 1 - tr.t / tr.life);
        if (tr.t > tr.life) { this.list.splice(i, 1); continue; }
      } else {
        const d = tr.t * tr.speed;
        h = Math.min(tr.len, d); tl = Math.max(0, d - tr.streak);
        if (tl >= tr.len) { this.list.splice(i, 1); continue; }
        al = tr.alpha;
      }
      const dir = this._v.subVectors(tr.E, tr.S).normalize();
      const A = this._a.copy(tr.S).addScaledVector(dir, tl), B = this._b.copy(tr.S).addScaledVector(dir, h);
      // largeur perpendiculaire à la direction et au regard
      const mid = this._s.addVectors(A, B).multiplyScalar(0.5).sub(camera.position);
      const side = mid.cross(dir).normalize().multiplyScalar(tr.width);
      const o = n * 12;
      this.pos.set([A.x - side.x, A.y - side.y, A.z - side.z, A.x + side.x, A.y + side.y, A.z + side.z,
        B.x - side.x, B.y - side.y, B.z - side.z, B.x + side.x, B.y + side.y, B.z + side.z], o);
      const u0 = tr.kind === 'beam' ? 0.5 : 0;
      this.uv.set([u0, 0, u0, 1, 1, 0, 1, 1], n * 8);
      this.alpha.fill(al, n * 4, n * 4 + 4);
      n++;
    }
    this.mesh.geometry.setDrawRange(0, n * 6);
    const a = this.mesh.geometry.attributes; a.position.needsUpdate = a.uv.needsUpdate = a.alpha.needsUpdate = true;
  }
  clear() { this.list.length = 0; }
}

/** Premier mur (ou obstacle) sur le rayon horizontal, par parcours de grille (DDA) : distance et normale de la face. */
function castWall(L, sx, sz, dx, dz, maxD) {
  let c = Math.floor(sx / CS), r = Math.floor(sz / CS);
  const stepC = Math.sign(dx), stepR = Math.sign(dz);
  const dC = dx ? Math.abs(CS / dx) : Infinity, dR = dz ? Math.abs(CS / dz) : Infinity;
  let tC = dx > 0 ? ((c + 1) * CS - sx) / dx : dx < 0 ? (c * CS - sx) / dx : Infinity;
  let tR = dz > 0 ? ((r + 1) * CS - sz) / dz : dz < 0 ? (r * CS - sz) / dz : Infinity;
  for (let k = 0; k < 64; k++) {
    let d, nx = 0, nz = 0;
    if (tC < tR) { c += stepC; d = tC; tC += dC; nx = -stepC; } else { r += stepR; d = tR; tR += dR; nz = -stepR; }
    if (d > maxD) return null;
    const ch = L.at(c, r);
    if (ch === '#') return { d, nx, nz, wall: true };
    if (!L.passable(c, r) || L.blocksSight(c, r)) return { d: d + CS * 0.35, nx, nz, wall: false };
  }
  return null;
}

const RANGE = { pistol: 30, shotgun: 13, rifle: 35 };

export class Fx {
  constructor() {
    this.group = new THREE.Group();
    this.L = null; this.floor = 0;
    this.marks = new Map(); // étage -> [{ m: Matrix4, k: 'hole'|'scorch' }]
    this.tex = { hole: holeTex(), gouge: gougeTex(), scorch: scorchTex(), blood: bloodTex(), pool: poolTex(), foot: footTex(), fire: fireTex(), smoke: smokeTex(), glow: glowTex(), ring: ringTex() };

    const decalMat = (map, off, roughness = 0.95) => new THREE.MeshStandardMaterial({
      map, transparent: true, depthWrite: false, roughness, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: off, polygonOffsetUnits: off,
    });
    const plane = new THREE.PlaneGeometry(1, 1);
    // traces persistantes par étage : trous de balles, brûlures, sang (le sang frais brille sous la lampe)
    this.decals = {
      hole: { mesh: new THREE.InstancedMesh(plane, decalMat(this.tex.hole, -4), 320), cap: 320 },
      scorch: { mesh: new THREE.InstancedMesh(plane, decalMat(this.tex.scorch, -2), 24), cap: 24 },
      gouge: { mesh: new THREE.InstancedMesh(plane, decalMat(this.tex.gouge, -5), 200), cap: 200 },
      burn: { mesh: new THREE.InstancedMesh(plane, decalMat(this.tex.scorch, -2), 40), cap: 40 }, // murs brûlés
      blood: { mesh: new THREE.InstancedMesh(plane, decalMat(this.tex.blood, -3, 0.35), 320), cap: 320 },
      // empreintes : trois intensités (la semelle se vide à chaque pas)
      fp1: { mesh: new THREE.InstancedMesh(plane, decalMat(this.tex.foot, -6, 0.4), 140), cap: 140 },
      fp2: { mesh: new THREE.InstancedMesh(plane, decalMat(this.tex.foot, -6, 0.4), 140), cap: 140 },
      fp3: { mesh: new THREE.InstancedMesh(plane, decalMat(this.tex.foot, -6, 0.4), 140), cap: 140 },
    };
    this.decals.fp2.mesh.material.opacity = 0.6; this.decals.fp3.mesh.material.opacity = 0.3;
    // flaques sous les corps : elles grandissent (matrices recalculées à chaque image)
    this.poolMesh = new THREE.InstancedMesh(plane, decalMat(this.tex.pool, -1, 0.12), 16);
    this.poolMesh.count = 0; this.poolMesh.frustumCulled = false; this.poolMesh.renderOrder = 1; this.group.add(this.poolMesh);
    this.pools = []; this.feet = new Map(); this.fires = [];
    this.smoke = new Smoke(240, this.tex.smoke);
    this.group.add(this.smoke.group);
    for (const { mesh } of Object.values(this.decals)) { mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = 1; this.group.add(mesh); }
    this.bleedAcc = 0; this.bleedPos = null;

    this.sparks = new Sparks(400);
    this.glow = new Particles(500, true);   // braises, éclats chauds
    this.dust = new Particles(700, false);  // poussière de plâtre, débris, nuage au sol
    this.tracers = new Tracers(48);
    this.group.add(this.sparks.lines, this.glow.points, this.dust.points, this.tracers.mesh);

    // lumières pré-allouées (en ajouter une en cours de partie ferait recompiler tous les matériaux)
    this.impactLight = new THREE.PointLight(0xffb070, 0, 3.5, 2);
    this.blastLights = [0, 1].map(() => { const l = new THREE.PointLight(0xffa050, 0, 22, 2); l.userData = { t: 99 }; return l; });
    this.fireLight = new THREE.PointLight(0xff7a30, 0, 8, 2); // feux qui couvent (un seul, sur le plus vif)
    this.group.add(this.impactLight, ...this.blastLights, this.fireLight);
    this.flashOn = true; // lampe du joueur local (éclaire la fumée)
    this.impactT = 0;

    this.pending = []; // impacts qui attendent l'arrivée de la balle
    this.blasts = [];
    this.timeScale = 1; // ralenti (débogage)
  }

  /** Nouvel étage affiché : on efface l'éphémère et on remet les traces de cet étage. */
  setFloor(L, floor) {
    this.L = L; this.floor = floor; this.bleedPos = null;
    this.smoke.clear(); this.feet.clear();
    for (const f of this.fires) this.group.remove(f.g);
    this.fires.length = 0;
    this.sparks.clear(); this.glow.clear(); this.dust.clear(); this.tracers.clear(); this.pending.length = 0;
    for (const b of this.blasts) this.disposeBlast(b);
    this.blasts.length = 0;
    for (const l of this.blastLights) { l.intensity = 0; l.userData.t = 99; }
    this.refreshMarks();
  }

  refreshMarks() {
    const list = this.marks.get(this.floor) || [];
    const n = {};
    for (const k in this.decals) n[k] = 0;
    for (const mk of list) {
      const d = this.decals[mk.k];
      if (d && n[mk.k] < d.cap) d.mesh.setMatrixAt(n[mk.k]++, mk.m);
    }
    for (const k in this.decals) { this.decals[k].mesh.count = n[k]; this.decals[k].mesh.instanceMatrix.needsUpdate = true; }
  }

  addMark(k, pos, normal, size, angle = Math.random() * Math.PI * 2, stretch = 1) {
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angle));
    const m = new THREE.Matrix4().compose(pos.clone().addScaledVector(normal, 0.004), q, new THREE.Vector3(size * stretch, size, 1));
    if (!this.marks.has(this.floor)) this.marks.set(this.floor, []);
    const list = this.marks.get(this.floor);
    list.push({ m, k, x: pos.x, z: pos.z, size, floorMark: normal.y > 0.9 });
    const cap = this.decals[k].cap;
    const same = list.filter((x) => x.k === k);
    if (same.length > cap) list.splice(list.indexOf(same[0]), 1);
    this.refreshMarks();
  }

  /**
   * Un coup de feu sur l'étage affiché.
   * muzzle : départ 3D de la traçante ; sy / pitch : hauteur et inclinaison du tir (0 pour un autre joueur) ;
   * ends : points d'arrivée [x, z] (un par plomb) ; hit : la cible du premier rayon (balle unique).
   */
  shot({ w, sx, sz, sy, pitch, muzzle, ends, hit, flat }) {
    if (!this.L) return null;
    const range = RANGE[w] || 30, tanP = Math.tan(pitch || 0), pellets = ends.length > 1;
    let first = null;
    { // fumée de poudre à la bouche du canon, qui traîne dans le couloir
      const f0 = ends[0], fl = Math.hypot(f0[0] - sx, f0[1] - sz) || 1, fx = (f0[0] - sx) / fl, fz = (f0[1] - sz) / fl;
      const n = w === 'shotgun' ? 5 : w === 'rifle' ? 2 : 3;
      for (let i = 0; i < n; i++) {
        this.smoke.spawn(muzzle.x + fx * rnd(0.2, 0.6), muzzle.y + rnd(-0.05, 0.05), muzzle.z + fz * rnd(0.2, 0.6), fx * rnd(0.4, 1.4), rnd(0.05, 0.2), fz * rnd(0.4, 1.4),
          { life: rnd(2.5, 4.5), size: 0.15, size1: rnd(0.9, 1.6), alpha: w === 'shotgun' ? 0.32 : 0.22, color: [0.75, 0.74, 0.72], drag: 1.4, rise: 0.06, hot: 0.4 });
      }
    }
    for (const [tx, tz] of ends) {
      let dx = tx - sx, dz = tz - sz;
      const td = Math.hypot(dx, dz) || 1; dx /= td; dz /= td;
      const wall = castWall(this.L, sx, sz, dx, dz, range + 0.5);
      const body = pellets ? (!wall || td < wall.d - 0.7) && td < range - 0.6 : !!hit;
      let d, surf = null, normal = null;
      if (body) { d = td; surf = 'body'; }
      else if (wall) { d = wall.d; surf = wall.wall ? 'wall' : 'prop'; normal = new THREE.Vector3(wall.nx, 0, wall.nz); }
      else d = range;
      let y = sy + tanP * d;
      // sol / plafond avant le mur
      if (!flat && surf !== 'body') {
        if (y < 0.01 && tanP < 0) { d = (sy - 0.01) / -tanP; y = 0.01; surf = 'floor'; normal = new THREE.Vector3(0, 1, 0); }
        else if (y > WALL_H - 0.01 && tanP > 0) { d = (WALL_H - 0.01 - sy) / tanP; y = WALL_H - 0.01; surf = 'ceil'; normal = new THREE.Vector3(0, -1, 0); }
      }
      if (surf === 'body') y = THREE.MathUtils.clamp(y, 0.7, 1.7);
      y = THREE.MathUtils.clamp(y, 0.01, WALL_H - 0.01);
      const P = new THREE.Vector3(sx + dx * d, y, sz + dz * d);
      const speed = w === 'shotgun' ? 140 : w === 'rifle' ? 230 : 190;
      this.tracers.add(muzzle, P, { kind: 'streak', speed, streak: w === 'shotgun' ? 2 : 4, width: w === 'shotgun' ? 0.02 : 0.034, alpha: w === 'shotgun' ? 0.7 : 1.3 });
      if (!pellets || Math.random() < 0.35) this.tracers.add(muzzle, P, { kind: 'beam', life: 0.14, width: 0.014, alpha: pellets ? 0.35 : 0.7 });
      if (surf) this.pending.push({ t: muzzle.distanceTo(P) / speed, P, normal, surf, dir: new THREE.Vector3(dx, (P.y - muzzle.y) / Math.max(0.1, d), dz).normalize(), small: pellets, w });
      if (!first) first = P;
    }
    return first;
  }

  impact({ P, normal, surf, dir, small, w }) {
    const n = small ? 0.45 : 1;
    if (surf === 'body') { this.bloodSpray(P, dir, n); return; }
    if (surf !== 'prop') {
      this.addMark('hole', P, normal, small ? rnd(0.08, 0.1) : rnd(0.12, 0.15));
      // M4 / plombs dans le placo : de vraies entailles, morceaux arrachés (étirées dans le sens de la balle)
      if (surf === 'wall' && (w === 'rifle' ? Math.random() < 0.55 : small ? Math.random() < 0.3 : Math.random() < 0.25)) {
        this.addMark('gouge', P.clone().addScaledVector(normal, 0.001), normal, rnd(0.16, 0.3), rnd(-0.4, 0.4) + (Math.random() < 0.5 ? 0 : Math.PI), rnd(1.2, 1.9));
      }
    }
    if (surf === 'wall' || surf === 'ceil') { // nuage de poussière de placo qui reste en suspension
      const N0 = normal;
      for (let i = 0; i < (small ? 1 : 2); i++) {
        this.smoke.spawn(P.x + N0.x * 0.1, P.y, P.z + N0.z * 0.1, N0.x * rnd(0.6, 1.4) + rnd(-0.2, 0.2), rnd(-0.1, 0.2), N0.z * rnd(0.6, 1.4) + rnd(-0.2, 0.2),
          { life: rnd(3, 5), size: 0.15, size1: rnd(0.9, 1.5), alpha: 0.6, color: [0.95, 0.93, 0.88], drag: 2.2, rise: -0.02 });
      }
      // morceaux de placo qui tombent
      for (let i = 0; i < 4 * n; i++) {
        const v = N0.clone().multiplyScalar(rnd(0.8, 2.5)).add(new THREE.Vector3(rnd(-0.8, 0.8), rnd(-0.2, 1.2), rnd(-0.8, 0.8)));
        this.dust.spawn(P.x, P.y, P.z, v.x, v.y, v.z, { life: rnd(0.8, 1.6), size: rnd(0.02, 0.04), color: [0.85, 0.83, 0.78], alpha: 1, grav: 9.8, bounce: 0.15 });
      }
    }
    const N = normal || dir.clone().negate();
    // rebond : réflexion de la balle + dispersion
    const refl = dir.clone().addScaledVector(N, -2 * dir.dot(N));
    for (let i = 0; i < 9 * n; i++) {
      const v = refl.clone().multiplyScalar(rnd(2, 7)).add(new THREE.Vector3(rnd(-2, 2), rnd(-1, 2.5), rnd(-2, 2))).addScaledVector(N, rnd(0.5, 2));
      this.sparks.spawn(P.x + N.x * 0.02, P.y + N.y * 0.02, P.z + N.z * 0.02, v.x, v.y, v.z, rnd(0.15, 0.45));
    }
    // point chaud dans le trou, éclats de plâtre, petit nuage de poussière
    this.glow.spawn(P.x + N.x * 0.01, P.y + N.y * 0.01, P.z + N.z * 0.01, 0, 0, 0, { life: 0.35, size: 0.06, color: [3, 1.4, 0.4], alpha: 1 });
    for (let i = 0; i < 6 * n; i++) {
      const v = N.clone().multiplyScalar(rnd(1, 3)).add(new THREE.Vector3(rnd(-1, 1), rnd(-0.5, 1.5), rnd(-1, 1)));
      this.dust.spawn(P.x, P.y, P.z, v.x, v.y, v.z, { life: rnd(0.6, 1.2), size: rnd(0.012, 0.025), color: [0.55, 0.53, 0.5], alpha: 1, grav: 9.8, bounce: 0.2 });
    }
    for (let i = 0; i < 3 * n + 1; i++) {
      const v = N.clone().multiplyScalar(rnd(0.3, 0.9)).add(new THREE.Vector3(rnd(-0.2, 0.2), rnd(0, 0.3), rnd(-0.2, 0.2)));
      this.dust.spawn(P.x, P.y, P.z, v.x, v.y, v.z, { life: rnd(0.8, 1.5), size: 0.05, size1: rnd(0.3, 0.5), color: [0.42, 0.41, 0.39], alpha: 0.4, drag: 2.5, grav: -0.1 });
    }
    this.impactLight.position.copy(P).addScaledVector(N, 0.15);
    this.impactT = 0.06;
  }

  /** Balle dans un corps : gerbe de sang dans le sens du tir (sortie) et un peu vers le tireur, éclaboussures au sol et au mur derrière. */
  bloodSpray(P, dir, n = 1) {
    for (let i = 0; i < 26 * n; i++) {
      const back = Math.random() < 0.25 ? -0.6 : 1; // la plupart sort de l'autre côté
      this.dust.spawn(P.x, P.y, P.z, dir.x * back * rnd(1.5, 5) + rnd(-0.8, 0.8), rnd(-0.5, 1.8), dir.z * back * rnd(1.5, 5) + rnd(-0.8, 0.8),
        { life: rnd(0.5, 1.0), size: rnd(0.03, 0.075), color: [0.75, 0.03, 0.04], alpha: 1, grav: 9.8, drag: 0.8, bounce: 0 });
    }
    // brume rouge à l'impact
    for (let i = 0; i < 3; i++) this.dust.spawn(P.x, P.y, P.z, dir.x * rnd(0.4, 1.2) + rnd(-0.3, 0.3), rnd(0, 0.4), dir.z * rnd(0.4, 1.2) + rnd(-0.3, 0.3),
      { life: rnd(0.5, 0.9), size: 0.15, size1: rnd(0.6, 0.9), color: [0.55, 0.02, 0.04], alpha: 0.6, drag: 3 });
    if (!this.L) return;
    // au sol, un peu plus loin dans l'axe du tir, et des gouttes tout autour
    const k = n < 1 ? 1 + (Math.random() < 0.6) : 3;
    for (let i = 0; i < k; i++) {
      const d = rnd(0.3, 1.6);
      this.addMark('blood', new THREE.Vector3(P.x + dir.x * d + rnd(-0.35, 0.35), 0.007, P.z + dir.z * d + rnd(-0.35, 0.35)), new THREE.Vector3(0, 1, 0), rnd(0.5, 1.1) * (n < 1 ? 0.7 : 1));
    }
    for (let i = 0; i < 3 * n; i++) this.addMark('blood', new THREE.Vector3(P.x + rnd(-0.8, 0.8), 0.007, P.z + rnd(-0.8, 0.8)), new THREE.Vector3(0, 1, 0), rnd(0.1, 0.22));
    // sur le mur juste derrière
    const h = Math.hypot(dir.x, dir.z) || 1, w = castWall(this.L, P.x, P.z, dir.x / h, dir.z / h, 1.8);
    if (w && w.wall) for (let i = 0; i < (n < 1 ? 1 : 2); i++) this.addMark('blood', new THREE.Vector3(P.x + dir.x / h * w.d, THREE.MathUtils.clamp(P.y + rnd(-0.4, 0.3), 0.3, 2.2), P.z + dir.z / h * w.d).addScaledVector(new THREE.Vector3(-w.nz, 0, w.nx), rnd(-0.3, 0.3)), new THREE.Vector3(w.nx, 0, w.nz), rnd(0.5, 1.0));
  }

  /** Blessée, elle laisse une traînée de gouttes là où elle passe (appelé à chaque image). */
  bleed(x, z, amount) {
    if (amount <= 0 || !this.L) { this.bleedPos = null; return; }
    if (!this.bleedPos) { this.bleedPos = { x, z }; return; }
    this.bleedAcc += Math.hypot(x - this.bleedPos.x, z - this.bleedPos.z);
    this.bleedPos.x = x; this.bleedPos.z = z;
    const step = 1.1 - amount * 0.6; // plus elle est blessée, plus les gouttes sont rapprochées
    if (this.bleedAcc < step) return;
    this.bleedAcc = 0;
    this.addMark('blood', new THREE.Vector3(x + rnd(-0.25, 0.25), 0.007, z + rnd(-0.25, 0.25)), new THREE.Vector3(0, 1, 0), rnd(0.12, 0.25) + amount * 0.2);
  }

  /** Sang au sol sous un point (flaque d'un corps ou grosse éclaboussure) : on y marche et on garde du sang sous les semelles. */
  inBlood(x, z) {
    for (const q of this.pools) if (q.floor === this.floor && Math.hypot(q.x - x, q.z - z) < q.size * 0.42) return true;
    for (const mk of this.marks.get(this.floor) || []) if (mk.k === 'blood' && mk.floorMark && mk.size > 0.45 && Math.hypot(mk.x - x, mk.z - z) < mk.size * 0.32) return true;
    return false;
  }

  /** À chaque image : flaques sous les joueurs à terre (elles grandissent), empreintes de ceux qui ont marché dans le sang. */
  trackPlayers(game, dt) {
    for (const p of game.players) {
      let pool = this.pools.find((q) => q.pid === p.id && q.active);
      if (p.down && !p.escaped) {
        if (!pool) {
          // le corps est couché sur le côté (voir avatars) : la flaque se forme sous le torse
          const off = p === game.me ? 0 : 0.5;
          pool = { pid: p.id, floor: p.floor, x: p.pos.x + Math.cos(p.yaw) * off, z: p.pos.z - Math.sin(p.yaw) * off, size: 0.25, angle: Math.random() * Math.PI * 2, active: true };
          this.pools.push(pool);
          if (this.pools.length > 24) this.pools.shift();
        }
        pool.size = Math.min(p.dead ? 2.6 : 1.7, pool.size + dt * (p.dead ? 0.14 : 0.07));
      } else if (pool) pool.active = false; // relevé : la flaque reste, elle ne grandit plus
    }
    for (const p of game.players) {
      if (p.floor !== this.floor || p.down || p.hidden || p.escaped) { this.feet.delete(p.id); continue; }
      let st = this.feet.get(p.id);
      if (!st) { st = { x: p.pos.x, z: p.pos.z, acc: 0, steps: 0, side: 1 }; this.feet.set(p.id, st); continue; }
      const dx = p.pos.x - st.x, dz = p.pos.z - st.z, d = Math.hypot(dx, dz);
      st.x = p.pos.x; st.z = p.pos.z;
      if (d > 1.5) continue; // téléportation (casier, escalier)
      if (this.inBlood(p.pos.x, p.pos.z)) st.steps = 12;
      if (st.steps <= 0 || d < 1e-4) continue;
      st.acc += d;
      if (st.acc < 0.68) continue;
      st.acc = 0; st.side = -st.side;
      const yaw = Math.atan2(-dx, -dz), px = -Math.cos(yaw) * 0.11 * st.side, pz = Math.sin(yaw) * 0.11 * st.side;
      const k = st.steps > 8 ? 'fp1' : st.steps > 4 ? 'fp2' : 'fp3';
      this.addMark(k, new THREE.Vector3(p.pos.x + px, 0.008, p.pos.z + pz), new THREE.Vector3(0, 1, 0), 0.3, yaw + rnd(-0.08, 0.08));
      st.steps--;
    }
    // matrices des flaques de cet étage
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0));
    let n = 0;
    for (const pool of this.pools) {
      if (pool.floor !== this.floor || n >= 16) continue;
      q.copy(up).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), pool.angle));
      m.compose(new THREE.Vector3(pool.x, 0.005, pool.z), q, new THREE.Vector3(pool.size, pool.size, 1));
      this.poolMesh.setMatrixAt(n++, m);
    }
    this.poolMesh.count = n; this.poolMesh.instanceMatrix.needsUpdate = true;
  }

  /** Explosion (grenade, C4) au sol en (x, z), rayon d'effet r. */
  explode(x, z, r) {
    const O = new THREE.Vector3(x, 0.25, z);
    const g = new THREE.Group(); g.position.copy(O); this.group.add(g);
    const sprite = (map, additive, color) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
      s.material.rotation = Math.random() * Math.PI * 2;
      g.add(s); return s;
    };
    // éclair aveuglant
    const flash = sprite(this.tex.glow, true, new THREE.Color(4, 3.2, 2.2)); flash.position.y = 0.6;
    // boule de feu : lobes qui gonflent, montent et refroidissent
    const fire = [];
    for (let i = 0; i < 12; i++) {
      const s = sprite(this.tex.fire, true, new THREE.Color(1, 1, 1));
      const a = Math.random() * Math.PI * 2, e = Math.random() * 0.9;
      s.userData = { v: new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e) * 0.8 + 0.3, Math.sin(a) * Math.cos(e)).multiplyScalar(rnd(2.5, 6)), s: rnd(0.7, 1.3) * r * 0.32, life: rnd(0.55, 0.95), spin: rnd(-2, 2) };
      s.position.set(rnd(-0.2, 0.2), rnd(0.1, 0.5), rnd(-0.2, 0.2));
      fire.push(s);
    }
    // fumée : d'abord éclairée par le feu, puis grise ; elle s'étale sous le plafond
    const smoke = [];
    for (let i = 0; i < 18; i++) {
      const s = sprite(this.tex.smoke, false, new THREE.Color(0.6, 0.35, 0.15));
      const a = Math.random() * Math.PI * 2, sp = rnd(0.6, 2.8);
      s.userData = { v: new THREE.Vector3(Math.cos(a) * sp, rnd(0.4, 1.4), Math.sin(a) * sp), s: rnd(1.2, 2.2), delay: rnd(0.04, 0.25), life: rnd(8, 12), spin: rnd(-0.25, 0.25) };
      s.position.set(rnd(-0.3, 0.3), rnd(0.2, 0.9), rnd(-0.3, 0.3));
      s.visible = false;
      smoke.push(s);
    }
    // onde de choc au sol
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.tex.ring, color: new THREE.Color(2.5, 1.6, 0.9), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = -0.2; g.add(ring);

    // gerbe d'étincelles, débris, braises, poussière soulevée
    for (let i = 0; i < 140; i++) {
      const a = Math.random() * Math.PI * 2, e = Math.acos(Math.random()) * 0.9, sp = rnd(5, 19);
      this.sparks.spawn(x, 0.3, z, Math.cos(a) * Math.sin(e) * sp, Math.cos(e) * sp * 0.8 + 1, Math.sin(a) * Math.sin(e) * sp, rnd(0.5, 1.6), rnd(0.8, 1.5));
    }
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * Math.PI * 2, sp = rnd(3, 10);
      this.dust.spawn(x, 0.3, z, Math.cos(a) * sp, rnd(2, 8), Math.sin(a) * sp, { life: rnd(1.2, 2.5), size: rnd(0.02, 0.06), color: [0.06, 0.055, 0.05], alpha: 1, grav: 9.8, drag: 0.4, bounce: 0.25 });
    }
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, sp = rnd(0.3, 2.5);
      this.glow.spawn(x + rnd(-0.6, 0.6), rnd(0.3, 1.5), z + rnd(-0.6, 0.6), Math.cos(a) * sp, rnd(0.3, 1.8), Math.sin(a) * sp,
        { life: rnd(1.5, 4), size: rnd(0.02, 0.04), color: [3, 1.1, 0.25], alpha: 1, drag: 1.2, grav: -0.25, flicker: 0.7 });
    }
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, sp = rnd(5, 11);
      this.dust.spawn(x, 0.15, z, Math.cos(a) * sp, rnd(0, 0.6), Math.sin(a) * sp, { life: rnd(1.5, 2.6), size: 0.3, size1: rnd(1.2, 1.9), color: [0.2, 0.19, 0.18], alpha: 0.35, drag: 3 });
    }
    this.addMark('scorch', new THREE.Vector3(x, 0.006, z), new THREE.Vector3(0, 1, 0), r * 0.6);
    // murs proches : grandes brûlures noires, et des petits feux qui couvent à leur pied
    const fireAt = [{ x, z }];
    if (this.L) {
      for (let i = 0; i < 16; i++) {
        const a = i / 16 * Math.PI * 2 + rnd(-0.1, 0.1), dx = Math.cos(a), dz = Math.sin(a);
        const w = castWall(this.L, x, z, dx, dz, r * 0.75);
        if (!w || !w.wall) continue;
        const near = 1 - w.d / (r * 0.75);
        const P = new THREE.Vector3(x + dx * w.d, rnd(0.9, 1.4), z + dz * w.d);
        this.addMark('burn', P, new THREE.Vector3(w.nx, 0, w.nz), (1.6 + near * 1.6) * rnd(0.85, 1.15));
        if (near > 0.45 && fireAt.length < 5 && Math.random() < 0.6) fireAt.push({ x: P.x + w.nx * 0.15, z: P.z + w.nz * 0.15 });
      }
    }
    for (const f of fireAt) this.addFire(f.x, f.z, rnd(7, 13));
    // fumée noire épaisse qui envahit le couloir et reste longtemps
    for (let i = 0; i < 34; i++) {
      const a = Math.random() * Math.PI * 2, sp = rnd(0.5, 3.5);
      this.smoke.spawn(x + rnd(-0.5, 0.5), rnd(0.3, 1.6), z + rnd(-0.5, 0.5), Math.cos(a) * sp, rnd(0.3, 1.5), Math.sin(a) * sp,
        { life: rnd(14, 24), size: 0.8, size1: rnd(3, 5), alpha: rnd(0.55, 0.8), color: [0.16, 0.15, 0.14], drag: 0.9, rise: 0.12, delay: rnd(0.05, 0.6), hot: 1.2 });
    }

    const light = this.blastLights.reduce((a, b) => (a.userData.t > b.userData.t ? a : b));
    light.position.set(x, 1.1, z); light.userData.t = 0;
    this.blasts.push({ g, flash, fire, smoke, ring, t: 0, r });
  }

  /** Petit feu qui couve après une explosion : flammes vacillantes, fumée noire qui monte, braises. */
  addFire(x, z, life) {
    const g = new THREE.Group(); g.position.set(x, 0, z); this.group.add(g);
    const flames = [0, 1, 2].map((i) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.fire, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(2.2, 1.1, 0.35) }));
      s.position.set(rnd(-0.15, 0.15), 0.2 + i * 0.12, rnd(-0.15, 0.15)); g.add(s); return s;
    });
    this.fires.push({ g, flames, x, z, t: 0, life, smokeT: 0, glow: 1 });
  }

  disposeBlast(b) {
    this.group.remove(b.g);
    b.g.traverse((o) => { if (o.material) o.material.dispose(); });
    b.ring.geometry.dispose();
  }

  update(dt, camera, renderer) {
    dt *= this.timeScale;
    const L = this.L;
    if (renderer) {
      const s = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
      this.glow.uScale.value = this.dust.uScale.value = s;
    }
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i]; p.t -= dt;
      if (p.t <= 0) { this.impact(p); this.pending.splice(i, 1); }
    }
    this.impactT = Math.max(0, this.impactT - dt);
    this.impactLight.intensity = this.impactT > 0 ? 9 * (this.impactT / 0.06) : 0;

    for (const l of this.blastLights) {
      const t = (l.userData.t += dt);
      // flash énorme puis lueur orange vacillante des débris qui brûlent
      const main = t < 0.5 ? 230 * Math.exp(-t * 11) : 0;
      const embers = t < 3 ? 6 * (1 - t / 3) * (0.6 + 0.4 * Math.random()) : 0;
      l.intensity = main + embers;
      l.color.setRGB(1, 0.55 + 0.35 * Math.exp(-t * 6), 0.25 + 0.5 * Math.exp(-t * 10));
    }

    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const b = this.blasts[i]; b.t += dt; const t = b.t;
      b.flash.scale.setScalar(b.r * (0.8 + Math.min(1, t / 0.05) * 1.4));
      b.flash.material.opacity = Math.max(0, 1 - t / 0.16);
      b.flash.visible = t < 0.16;
      for (const s of b.fire) {
        const u = s.userData, k = t / u.life;
        if (k >= 1) { s.visible = false; continue; }
        s.position.addScaledVector(u.v, dt); u.v.multiplyScalar(1 - dt * 4.5); u.v.y += dt * 1.5;
        s.scale.setScalar(u.s * (0.35 + 0.65 * Math.min(1, t / 0.2)) * (1 + k * 0.5));
        s.material.rotation += u.spin * dt;
        // blanc-jaune -> orange -> rouge sombre
        s.material.color.setRGB(2.6 - 1.4 * k, 2 * (1 - k) ** 1.5 + 0.1, 1.4 * (1 - k) ** 3);
        s.material.opacity = (1 - k) ** 1.3;
      }
      for (const s of b.smoke) {
        const u = s.userData;
        if (t < u.delay) continue;
        const ts = t - u.delay, k = ts / u.life;
        if (k >= 1) { s.visible = false; continue; }
        s.visible = true;
        s.position.addScaledVector(u.v, dt); u.v.multiplyScalar(1 - dt * 1.2); u.v.y += dt * 0.15;
        if (s.position.y > WALL_H - 0.6 - b.g.position.y) { s.position.y = WALL_H - 0.6 - b.g.position.y; u.v.y = 0; }
        s.scale.setScalar(u.s * (0.6 + Math.sqrt(ts) * 1.1));
        s.material.rotation += u.spin * dt;
        const lit = Math.exp(-ts * 3); // éclairée par la boule de feu au début
        s.material.color.setRGB(0.15 + 0.5 * lit, 0.14 + 0.25 * lit, 0.13 + 0.08 * lit);
        s.material.opacity = Math.min(1, ts * 6) * 0.85 * (1 - k) ** 1.4;
      }
      const rk = Math.min(1, t / 0.35);
      b.ring.scale.setScalar(0.5 + rk * b.r * 1.5); b.ring.material.opacity = (1 - rk) ** 2;
      b.ring.visible = rk < 1;
      if (t > 12.5) { this.disposeBlast(b); this.blasts.splice(i, 1); }
    }

    // feux qui couvent
    let best = null;
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i]; f.t += dt;
      const k = f.t / f.life, fade = k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25;
      f.glow = fade * (0.7 + 0.3 * Math.random());
      f.flames.forEach((s, j) => {
        s.scale.set(rnd(0.45, 0.6) * fade * (1 - j * 0.2), rnd(0.7, 1.0) * fade * (1 - j * 0.15), 1);
        s.material.opacity = Math.min(1, fade * rnd(0.7, 1));
        s.material.rotation = rnd(-0.2, 0.2);
      });
      f.smokeT -= dt;
      if (f.smokeT <= 0 && fade > 0.1) {
        f.smokeT = rnd(0.25, 0.45);
        this.smoke.spawn(f.x + rnd(-0.1, 0.1), 0.6, f.z + rnd(-0.1, 0.1), rnd(-0.15, 0.15), rnd(0.6, 1.0), rnd(-0.15, 0.15),
          { life: rnd(6, 9), size: 0.25, size1: rnd(1.6, 2.6), alpha: 0.5 * fade, color: [0.1, 0.095, 0.09], drag: 0.6, rise: 0.25, hot: 0.5 });
        if (Math.random() < 0.6) this.glow.spawn(f.x, 0.4, f.z, rnd(-0.3, 0.3), rnd(0.6, 1.4), rnd(-0.3, 0.3), { life: rnd(1, 2), size: 0.025, color: [3, 1.1, 0.25], alpha: 1, drag: 1, grav: -0.2, flicker: 0.7 });
      }
      if (!best || f.glow > best.glow) best = f;
      if (f.t > f.life) { this.group.remove(f.g); f.flames.forEach((s) => s.material.dispose()); this.fires.splice(i, 1); }
    }
    this.fireLight.intensity = best ? 6 * best.glow : 0;
    if (best) this.fireLight.position.set(best.x, 0.6, best.z);
    this.smoke.update(dt, camera, this.flashOn, this.fires);

    this.sparks.update(dt, L);
    this.glow.update(dt, L);
    this.dust.update(dt, L);
    this.tracers.update(dt, camera);
  }
}
