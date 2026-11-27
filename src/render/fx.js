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
    this.tex = { hole: holeTex(), scorch: scorchTex(), blood: bloodTex(), fire: fireTex(), smoke: smokeTex(), glow: glowTex(), ring: ringTex() };

    const decalMat = (map, off, roughness = 0.95) => new THREE.MeshStandardMaterial({
      map, transparent: true, depthWrite: false, roughness, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: off, polygonOffsetUnits: off,
    });
    const plane = new THREE.PlaneGeometry(1, 1);
    // traces persistantes par étage : trous de balles, brûlures, sang (le sang frais brille sous la lampe)
    this.decals = {
      hole: { mesh: new THREE.InstancedMesh(plane, decalMat(this.tex.hole, -4), 320), cap: 320 },
      scorch: { mesh: new THREE.InstancedMesh(plane, decalMat(this.tex.scorch, -2), 24), cap: 24 },
      blood: { mesh: new THREE.InstancedMesh(plane, decalMat(this.tex.blood, -3, 0.35), 260), cap: 260 },
    };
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
    this.group.add(this.impactLight, ...this.blastLights);
    this.impactT = 0;

    this.pending = []; // impacts qui attendent l'arrivée de la balle
    this.blasts = [];
    this.timeScale = 1; // ralenti (débogage)
  }

  /** Nouvel étage affiché : on efface l'éphémère et on remet les traces de cet étage. */
  setFloor(L, floor) {
    this.L = L; this.floor = floor; this.bleedPos = null;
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

  addMark(k, pos, normal, size) {
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.random() * Math.PI * 2));
    const m = new THREE.Matrix4().compose(pos.clone().addScaledVector(normal, 0.004), q, new THREE.Vector3(size, size, 1));
    if (!this.marks.has(this.floor)) this.marks.set(this.floor, []);
    const list = this.marks.get(this.floor);
    list.push({ m, k });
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
      if (surf) this.pending.push({ t: muzzle.distanceTo(P) / speed, P, normal, surf, dir: new THREE.Vector3(dx, (P.y - muzzle.y) / Math.max(0.1, d), dz).normalize(), small: pellets });
      if (!first) first = P;
    }
    return first;
  }

  impact({ P, normal, surf, dir, small }) {
    const n = small ? 0.45 : 1;
    if (surf === 'body') { this.bloodSpray(P, dir, n); return; }
    if (surf !== 'prop') this.addMark('hole', P, normal, small ? rnd(0.08, 0.1) : rnd(0.12, 0.15));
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
    // au sol, un peu plus loin dans l'axe du tir
    const k = Math.random() < n ? 2 : 1;
    for (let i = 0; i < k; i++) {
      const d = rnd(0.3, 1.3);
      this.addMark('blood', new THREE.Vector3(P.x + dir.x * d + rnd(-0.3, 0.3), 0.007, P.z + dir.z * d + rnd(-0.3, 0.3)), new THREE.Vector3(0, 1, 0), rnd(0.35, 0.8) * (n < 1 ? 0.7 : 1));
    }
    // sur le mur juste derrière
    const h = Math.hypot(dir.x, dir.z) || 1, w = castWall(this.L, P.x, P.z, dir.x / h, dir.z / h, 1.8);
    if (w && w.wall) this.addMark('blood', new THREE.Vector3(P.x + dir.x / h * w.d, THREE.MathUtils.clamp(P.y + rnd(-0.3, 0.2), 0.3, 2.2), P.z + dir.z / h * w.d), new THREE.Vector3(w.nx, 0, w.nz), rnd(0.4, 0.75));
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

    const light = this.blastLights.reduce((a, b) => (a.userData.t > b.userData.t ? a : b));
    light.position.set(x, 1.1, z); light.userData.t = 0;
    this.blasts.push({ g, flash, fire, smoke, ring, t: 0, r });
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

    this.sparks.update(dt, L);
    this.glow.update(dt, L);
    this.dust.update(dt, L);
    this.tracers.update(dt, camera);
  }
}
