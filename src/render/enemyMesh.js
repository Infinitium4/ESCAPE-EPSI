// "La Gardienne" : silhouette originale. Grande (2 m), décharnée, voûtée, longs cheveux noirs qui cachent le visage,
// bras démesurés aux doigts trop longs, robe sombre déchirée. Animation volontairement "fausse" : à-coups de tête,
// démarche qui tangue, bras qui pendent avec retard ; en poursuite elle tend les bras vers toi.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import nonneUrl from '../assets/gardienne_nonne.glb?inline';
import { S } from '../sim/enemy.js';

// La nonne modélisée dans Blender (armature, 7 animations : Idle, Walk, HeadTurn, Spasm, Hunch, Joints, Crouch).
const nun = { scene: null, anims: [] };
const nunReady = new Promise((res) => {
  new GLTFLoader().load(nonneUrl, (g) => { nun.scene = g.scene; nun.anims = g.animations; res(true); }, undefined, (e) => { console.warn('nonne non chargée', e); res(false); });
});

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Tissu sale : bruit, taches, fils (texture canvas). */
function clothTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), R = rng(5);
  g.fillStyle = '#2a2628'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) { const v = R() * 40 | 0; g.fillStyle = `rgba(${v},${v},${v},${0.15 + R() * 0.2})`; g.fillRect(R() * 256, R() * 256, 1 + R() * 2, 3 + R() * 9); }
  for (let i = 0; i < 18; i++) { // taches
    const x = R() * 256, y = R() * 256, r = 10 + R() * 40, rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, `rgba(${30 + R() * 30 | 0},${18 + R() * 10 | 0},${14},0.5)`); rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Robe : révolution haute résolution, plis ondulés, ourlet déchiqueté. */
function dressGeometry() {
  const R = rng(17);
  const prof = [[0.05, 1.5], [0.17, 1.47], [0.21, 1.36], [0.19, 1.2], [0.17, 1.05], [0.2, 0.85], [0.27, 0.55], [0.34, 0.28], [0.4, 0.08], [0.42, 0.0]];
  const pts = [];
  for (let i = 0; i < prof.length - 1; i++) for (let k = 0; k < 4; k++) {
    const t = k / 4, [r0, y0] = prof[i], [r1, y1] = prof[i + 1];
    pts.push(new THREE.Vector2(r0 + (r1 - r0) * t, y0 + (y1 - y0) * t));
  }
  pts.push(new THREE.Vector2(...prof[prof.length - 1]));
  const geo = new THREE.LatheGeometry(pts, 56);
  const p = geo.attributes.position, v = new THREE.Vector3();
  const tears = Array.from({ length: 56 }, () => R());
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.z, v.x), low = 1 - Math.min(1, v.y / 1.0);
    // plis verticaux qui s'élargissent vers le bas
    const fold = Math.sin(a * 9 + v.y * 2) * 0.018 + Math.sin(a * 23 + 1.3) * 0.008;
    const s = 1 + fold * (0.3 + low * 1.8) / Math.max(0.1, Math.hypot(v.x, v.z));
    v.x *= s; v.z *= s;
    // ourlet déchiré : les lambeaux du bas remontent de façon irrégulière
    if (v.y < 0.12) {
      const seg = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 56) % 56;
      v.y += tears[seg] * 0.22 * (1 - v.y / 0.12);
    }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Cheveux : ~140 mèches fines et longues fusionnées en une seule géométrie (devant le visage aussi). */
function hairGeometry() {
  const R = rng(31), parts = [];
  for (let i = 0; i < 140; i++) {
    const a = R() * Math.PI * 2;
    const front = Math.cos(a - Math.PI / 2) ; // -z local = face ; a = -PI/2 -> devant
    const len = 0.45 + R() * 0.45 + (front < -0.3 ? 0 : 0.15);
    const w = 0.012 + R() * 0.02;
    const g = new THREE.PlaneGeometry(w, len, 1, 6);
    // mèche qui tombe en s'écartant un peu du crâne, légère courbe
    const pos = g.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const y = pos.getY(k), t = (len / 2 - y) / len; // 0 en haut, 1 en bas
      pos.setZ(k, Math.sin(t * Math.PI * 0.8) * 0.03 + t * t * 0.05);
      pos.setX(k, pos.getX(k) + Math.sin(t * 5 + i) * 0.01);
    }
    g.translate(0, -len / 2, 0);
    const m = new THREE.Matrix4().makeRotationY(-a + Math.PI / 2);
    const r = 0.13 + R() * 0.02;
    m.premultiply(new THREE.Matrix4().makeTranslation(Math.cos(a) * r * 0.9, 0.08 + R() * 0.05, Math.sin(a) * r));
    g.applyMatrix4(m);
    parts.push(g);
  }
  const merged = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  return merged;
}

export class EnemyMesh {
  /** opts.model = false : garde la version procédurale (fantôme de l'imposteur) */
  constructor(opts = {}) {
    this.group = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial({ color: 0x55534d, roughness: 0.88, emissive: 0x050605 });
    const cloth = new THREE.MeshStandardMaterial({ map: clothTexture(), color: 0x6a6268, roughness: 1, side: THREE.DoubleSide });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x030303, roughness: 0.97, metalness: 0, side: THREE.DoubleSide });
    this.eyeMat = new THREE.MeshBasicMaterial({ color: 0x2a0806 });
    this.skinMat = skin; this.clothMat = cloth; this.hairMat = hairMat; this.variant = 'gardienne'; this.fadeIn = 1;
    const cast = (m) => { m.castShadow = true; return m; };

    // corps entier légèrement penché en avant (voûté)
    this.body = new THREE.Group(); this.group.add(this.body);
    this.body.scale.setScalar(1.18); // ~2,05 m

    this.dress = cast(new THREE.Mesh(dressGeometry(), cloth));
    this.body.add(this.dress);

    // buste : épaules osseuses, clavicules saillantes
    this.torso = new THREE.Group(); this.torso.position.y = 1.32; this.body.add(this.torso);
    for (const s of [-1, 1]) {
      const sh = cast(new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 10), skin)); sh.position.set(s * 0.2, 0.17, 0); sh.scale.set(1, 0.8, 0.9);
      const clav = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.16, 4, 8), skin)); clav.rotation.z = Math.PI / 2 + s * 0.25; clav.position.set(s * 0.1, 0.19, -0.06);
      this.torso.add(sh, clav);
    }
    // cou trop long
    this.neck = new THREE.Group(); this.neck.position.set(0, 0.2, 0.01); this.torso.add(this.neck);
    const neckM = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.2, 4, 10), skin)); neckM.position.y = 0.11; this.neck.add(neckM);
    // tête : crâne allongé, mâchoire, cheveux par-dessus
    this.head = new THREE.Group(); this.head.position.y = 0.26; this.neck.add(this.head);
    const skull = cast(new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 16), skin)); skull.scale.set(0.88, 1.22, 1.0); skull.position.y = 0.06;
    const jaw = cast(new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10), skin)); jaw.scale.set(0.9, 0.75, 0.95); jaw.position.set(0, -0.04, -0.03);
    const scalp = new THREE.Mesh(new THREE.SphereGeometry(0.128, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.6), hairMat); scalp.scale.set(0.92, 1.2, 1.04); scalp.position.y = 0.065;
    this.hair = cast(new THREE.Mesh(hairGeometry(), hairMat)); this.hair.position.y = 0.06;
    this.head.add(skull, jaw, scalp, this.hair);
    this.eyes = [];
    for (const s of [-1, 1]) { // deux points sombres, qui rougissent en poursuite, entrevus entre les mèches
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), this.eyeMat); e.position.set(s * 0.038, 0.06, -0.105); this.head.add(e); this.eyes.push(e);
    }

    // bras démesurés : épaule -> coude -> poignet -> doigts
    this.arms = [];
    const upper = new THREE.CapsuleGeometry(0.03, 0.36, 4, 8), fore = new THREE.CapsuleGeometry(0.024, 0.38, 4, 8);
    const finger = new THREE.CapsuleGeometry(0.006, 0.09, 2, 5);
    for (const s of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(s * 0.21, 0.15, 0); this.torso.add(sh);
      const u = cast(new THREE.Mesh(upper, skin)); u.position.y = -0.2; sh.add(u);
      const el = new THREE.Group(); el.position.y = -0.4; sh.add(el);
      const f = cast(new THREE.Mesh(fore, skin)); f.position.y = -0.21; el.add(f);
      const wr = new THREE.Group(); wr.position.y = -0.43; el.add(wr);
      const palm = cast(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.018), skin)); palm.position.y = -0.03; wr.add(palm);
      const fingers = [];
      for (let k = 0; k < 5; k++) {
        const base = new THREE.Group(); base.position.set((k - 2) * 0.012, -0.07, k === 0 ? -0.012 : 0); if (k === 0) base.rotation.z = s * 0.5;
        const a = cast(new THREE.Mesh(finger, skin)); a.position.y = -0.05; base.add(a);
        const j = new THREE.Group(); j.position.y = -0.1; base.add(j);
        const b = cast(new THREE.Mesh(finger, skin)); b.position.y = -0.045; b.scale.y = 0.8; j.add(b);
        wr.add(base); fingers.push({ base, j });
      }
      this.arms.push({ s, sh, el, wr, fingers, swing: 0 });
    }

    // lueur rouge très discrète : on la devine dans le noir, sans la voir en entier
    this.glow = new THREE.PointLight(0xff2a12, 0, 4, 2);
    this.glow.position.set(0, 1.85, -0.35);
    this.group.add(this.glow);
    this.t = 0; this.twitch = 0; this.twitchT = 1; this.twitchTarget = new THREE.Euler();
    if (opts.model !== false) nunReady.then((ok) => { if (ok) this.useModel(); });
  }

  /** Remplace la silhouette procédurale par la nonne Blender animée. */
  useModel() {
    const m = SkeletonUtils.clone(nun.scene);
    this.group.remove(this.body); this.group.add(m);
    m.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.frustumCulled = false; o.material = o.material.clone();
      if (o.material.name === 'Yeux') this.eyeMat = o.material;
      if (o.material.name === 'Tissu') o.material.emissive = new THREE.Color(0x07060a);
    });
    this.mixer = new THREE.AnimationMixer(m); this.clips = {};
    for (const c of nun.anims) this.clips[c.name] = this.mixer.clipAction(c);
    this.cur = null; this.joints = 6 + Math.random() * 8; this.jointsT = 0;
    this.model = m; this.mats = []; this.eyeMeshes = [];
    m.traverse((o) => { if (o.isMesh) { this.mats.push({ m: o.material, color: o.material.color.clone() }); if (o.material.name === 'Yeux') this.eyeMeshes.push(o); } });
    this.headBone = m.getObjectByName('head');
    this.play('Idle', 0);
    const v = this.variant; this.variant = null; this.blindfold = null; this.setVariant(v);
  }

  /** Bandeau cousu sur les yeux de la nonne (attaché à l'os de la tête, calé sur la position des yeux). */
  nunBlindfold() {
    const head = this.headBone, eyes = this.eyeMeshes;
    if (!head || !eyes.length) return null;
    this.group.updateMatrixWorld(true);
    const box = new THREE.Box3(); eyes.forEach((e) => box.expandByObject(e));
    if (box.isEmpty()) return null;
    const c = box.getCenter(new THREE.Vector3()), hp = head.getWorldPosition(new THREE.Vector3());
    const fwd = c.clone().sub(hp); fwd.y = 0; if (fwd.lengthSq() < 1e-8) return null; fwd.normalize();
    const size = box.getSize(new THREE.Vector3()), r = Math.max(0.085, Math.max(size.x, size.z) * 0.85);
    const mat = new THREE.MeshStandardMaterial({ color: 0x8c8274, roughness: 1, side: THREE.DoubleSide });
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.97, Math.max(0.045, size.y * 2.2), 28, 1, true), mat));
    const back = new THREE.Vector3(-fwd.x, 0, -fwd.z);
    for (const sx of [-1, 1]) { // deux pans qui pendent derrière
      const tail = new THREE.Mesh(new THREE.PlaneGeometry(0.035, 0.16), mat);
      tail.position.copy(back).multiplyScalar(r * 1.02).add(new THREE.Vector3(fwd.z * sx * 0.02, -0.07, -fwd.x * sx * 0.02));
      tail.lookAt(tail.position.clone().add(back)); g.add(tail);
    }
    const st = new THREE.MeshBasicMaterial({ color: 0x3a0a08 }), a0 = Math.atan2(fwd.x, fwd.z);
    for (let i = -2; i <= 2; i++) { // points de couture rouges sur le devant
      const a = a0 + i * 0.16 + (i < 0 ? -0.12 : i > 0 ? 0.12 : 0);
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.034, 0.004), st); m.position.set(Math.sin(a) * r * 1.01, 0, Math.cos(a) * r * 1.01); g.add(m);
    }
    // placé dans le repère du monde (centre un peu derrière les yeux, axe vertical), puis rattaché à l'os de la tête
    this.group.add(g);
    g.position.copy(this.group.worldToLocal(c.clone().addScaledVector(fwd, -r * 0.88)));
    g.quaternion.copy(this.group.getWorldQuaternion(new THREE.Quaternion()).invert());
    g.scale.divide(this.group.getWorldScale(new THREE.Vector3()));
    head.attach(g);
    return g;
  }

  play(name, fade = 0.3) {
    const a = this.clips[name]; if (!a || this.cur === a) return;
    a.reset().fadeIn(fade).play(); if (this.cur) this.cur.fadeOut(fade);
    this.cur = a; this.curName = name;
  }

  /** Apparence selon la variante de la nuit (nonne Blender, ou silhouette procédurale en secours). */
  setVariant(v) {
    if (this.variant === v) return;
    this.variant = v;
    const ghostly = v === 'revenante';
    if (this.blindfold) { this.blindfold.parent?.remove(this.blindfold); this.blindfold.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); this.blindfold = null; }
    if (this.model) {
      for (const { m, color } of this.mats) {
        m.transparent = ghostly; m.opacity = 1; m.depthWrite = !ghostly; m.needsUpdate = true;
        m.color.copy(color);
        if (ghostly) m.color.lerp(new THREE.Color(0xb8bcc4), 0.55);
        if (v === 'coureuse' && m.name === 'Tissu') m.color.multiply(new THREE.Color(0xa06060));
      }
      this.eyeMeshes.forEach((e) => { e.visible = v !== 'aveugle'; });
      if (v === 'aveugle') { try { this.blindfold = this.nunBlindfold(); } catch (e) { console.warn('bandeau', e); } }
      return;
    }
    for (const m of [this.skinMat, this.clothMat, this.hairMat]) { m.transparent = ghostly; m.opacity = 1; m.depthWrite = !ghostly; m.needsUpdate = true; }
    this.skinMat.color.setHex(ghostly ? 0x9aa0a8 : 0x55534d); this.skinMat.emissive.setHex(ghostly ? 0x1c2228 : 0x050605);
    this.clothMat.color.setHex(v === 'coureuse' ? 0x4a3434 : ghostly ? 0xa8a6ae : 0x6a6268);
    this.eyes.forEach((e) => { e.visible = v !== 'aveugle'; });
    if (v === 'aveugle') { // bandeau de tissu sale cousu sur les yeux, deux pans qui pendent derrière
      const mat = new THREE.MeshStandardMaterial({ color: 0x8c8274, roughness: 1, side: THREE.DoubleSide });
      const g = new THREE.Group(); g.position.y = 0.065;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.121, 0.117, 0.05, 28, 1, true), mat); band.scale.set(0.9, 1, 1.04); g.add(band);
      for (const sx of [-1, 1]) { const tail = new THREE.Mesh(new THREE.PlaneGeometry(0.035, 0.16), mat); tail.position.set(sx * 0.02, -0.07, 0.12); tail.rotation.set(-0.25, 0, sx * 0.18); g.add(tail); }
      for (let i = -2; i <= 2; i++) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.034, 0.004), new THREE.MeshBasicMaterial({ color: 0x3a0a08 })); st.position.set(i * 0.014 + (i < 0 ? -0.018 : 0.018), 0, -0.121); g.add(st); }
      this.head.add(g); this.blindfold = g;
    }
  }

  /** Revenante : translucide, elle « grésille » ; réapparition en fondu. */
  ghostFlicker(dt, time, mats) {
    this.fadeIn = Math.min(1, this.fadeIn + dt * 1.6);
    const fl = Math.random() < 0.04 ? 0.15 : 0.62 + Math.sin(time * 7.3) * 0.1 + Math.sin(time * 17.1) * 0.06;
    for (const m of mats) m.opacity = fl * this.fadeIn;
  }

  update(dt, enemy, time) {
    if (!this.mixer) { this.updateProc(dt, enemy, time); return; }
    this.group.position.set(enemy.pos.x, 0, enemy.pos.z); this.group.rotation.y = enemy.yaw;
    const moving = enemy.speedNow > 0.1, stun = enemy.stunT > 0, V = this.variant;
    if (V === 'revenante') this.ghostFlicker(dt, time, this.mats.map((o) => o.m));
    const sprint = V === 'coureuse' && enemy.state === S.CHASE && moving; // la Coureuse fonce, penchée en avant
    this.group.rotation.x = stun ? -0.1 : sprint ? this.group.rotation.x + (0.22 - this.group.rotation.x) * Math.min(1, dt * 5) : this.group.rotation.x * 0.85;
    let clip = 'Idle', ts = 1;
    if (stun) { clip = 'Spasm'; ts = 1.4; }
    else if (enemy.state === S.CAPTURE) { clip = 'Hunch'; ts = 1.2; }
    else if (moving) { clip = 'Walk'; ts = Math.max(0.6, Math.min(2.6, enemy.speedNow / 1.1)); }
    else if (enemy.state === S.SUSPICIOUS) clip = 'HeadTurn';
    else if (enemy.state === S.SEARCH) clip = 'Crouch';
    else { this.joints -= dt; if (this.joints < 0 && this.jointsT <= 0) { this.joints = 7 + Math.random() * 9; this.jointsT = 3; } if (this.jointsT > 0) { this.jointsT -= dt; clip = 'Joints'; } }
    this.play(clip, clip === 'Spasm' ? 0.08 : 0.35);
    if (this.cur) this.cur.timeScale = ts;
    this.mixer.update(dt);
    if (V === 'aveugle') { this.glow.intensity = 0; return; }
    const hot = enemy.state === S.CHASE || enemy.state === S.CAPTURE ? 1 : enemy.state === S.SUSPICIOUS ? 0.5 : 0.08 + enemy.suspicion * 0.4;
    if (this.eyeMat && this.eyeMat.emissive) this.eyeMat.emissive.setRGB(hot, hot * 0.05, hot * 0.03);
    this.glow.intensity += (hot * 1.4 - this.glow.intensity) * Math.min(1, dt * 6);
  }

  updateProc(dt, enemy, time) {
    this.group.position.set(enemy.pos.x, 0, enemy.pos.z);
    const V = this.variant, runner = V === 'coureuse';
    if (V === 'revenante') this.ghostFlicker(dt, time, [this.skinMat, this.clothMat, this.hairMat]);
    this.group.rotation.y = enemy.yaw;
    const moving = enemy.speedNow > 0.1, chase = enemy.state === S.CHASE || enemy.state === S.CAPTURE;
    const stunned = enemy.stunT > 0;
    this.t += dt * (moving ? enemy.speedNow * 2.0 : 0.6);
    const k = (v, target, rate) => v + (target - v) * Math.min(1, dt * rate);

    // posture : voûtée ; en poursuite elle se penche en avant ; étourdie elle se plie
    const lean = stunned ? 0.55 : chase ? (runner ? 0.62 : 0.32) : 0.14; // la Coureuse fonce, penchée très bas
    this.body.rotation.x = k(this.body.rotation.x, -lean, 4);
    // démarche qui tangue (pas de jambes visibles : la robe ondule et le corps roule)
    const sw = moving ? Math.sin(this.t) : 0;
    this.body.position.y = moving ? Math.abs(Math.sin(this.t)) * 0.035 : Math.sin(time * 0.9) * 0.008;
    this.body.rotation.z = k(this.body.rotation.z, sw * (chase ? 0.09 : 0.06), 8);
    this.torso.rotation.y = k(this.torso.rotation.y, sw * 0.12, 8);
    this.dress.rotation.y = Math.sin(this.t * 0.5) * 0.04;
    this.dress.scale.x = 1 + Math.sin(this.t * 2) * 0.015 * (moving ? 1 : 0.2);

    // tête : à-coups brusques (pas naturels), penchée quand elle cherche
    this.twitchT -= dt;
    if (this.twitchT <= 0) {
      this.twitchT = 0.4 + Math.random() * (chase ? 0.8 : 2.5);
      const search = enemy.state === S.SEARCH || enemy.state === S.SUSPICIOUS;
      this.twitchTarget.set((Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * (search ? 1.1 : 0.5), (Math.random() - 0.5) * 0.4 + (search ? 0.45 : 0.15));
    }
    const hr = chase ? 0 : 1;
    this.neck.rotation.x = k(this.neck.rotation.x, chase ? 0.5 : 0.25, 6); // tête projetée en avant
    this.head.rotation.x = k(this.head.rotation.x, this.twitchTarget.x * hr - (chase ? 0.35 : 0.1), 22);
    this.head.rotation.y = k(this.head.rotation.y, this.twitchTarget.y * hr, 22);
    this.head.rotation.z = k(this.head.rotation.z, this.twitchTarget.z * (chase ? 0.4 : 1), 22);
    this.hair.rotation.x = k(this.hair.rotation.x, -this.head.rotation.x * 0.5 + (moving ? 0.08 : 0), 5); // les mèches restent pendantes

    // bras : pendent et balancent avec retard ; en poursuite, tendus vers l'avant, doigts écartés
    for (const a of this.arms) {
      const phase = this.t + (a.s > 0 ? Math.PI : 0);
      const target = chase ? (runner ? 0.85 + Math.sin(phase * 2.6) * 0.25 : -1.25 + Math.sin(phase * 1.3) * 0.12) : moving ? Math.sin(phase) * 0.28 - 0.05 : Math.sin(time * 0.7 + a.s) * 0.04;
      a.swing = k(a.swing, target, chase ? 5 : 3);
      a.sh.rotation.x = a.swing;
      a.sh.rotation.z = k(a.sh.rotation.z, a.s * (chase ? 0.12 : 0.04), 4);
      a.el.rotation.x = k(a.el.rotation.x, chase ? -0.25 : -0.12 - Math.max(0, -a.swing) * 0.3, 5);
      a.wr.rotation.x = k(a.wr.rotation.x, chase ? -0.3 : 0.1, 5);
      const curl = chase ? 0.25 + Math.sin(time * 9 + a.s) * 0.1 : 0.55 + Math.sin(time * 1.3 + a.s) * 0.08;
      a.fingers.forEach((f, i) => { f.base.rotation.x = k(f.base.rotation.x, -curl * 0.6 - i * 0.02, 8); f.j.rotation.x = k(f.j.rotation.x, -curl, 8); });
    }

    if (V === 'aveugle') { this.glow.intensity = 0; return; }
    const hot = chase ? 1 : enemy.state === S.SUSPICIOUS ? 0.45 : 0.05 + enemy.suspicion * 0.3;
    this.eyeMat.color.setRGB(0.15 + hot * 0.85, 0.02 + hot * 0.04, 0.02);
    this.glow.intensity = k(this.glow.intensity, hot * 1.4, 6);
  }
}
