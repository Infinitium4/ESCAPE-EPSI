// Arme en main (vue à la 1re personne). Rendue dans sa propre scène, éclairée comme le monde (lampe, noir, lueur rouge).
// Toutes les animations sont procédurales, à base de ressorts amortis : sortie/rangement et changement d'arme, respiration,
// balancement de marche, inertie du regard, pose de sprint, recul propre à chaque arme (culasse, pompe), flamme, fumée,
// douilles/cartouches éjectées, lancer de grenade, pose et déclenchement du C4.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { makePistol, makeHand, makeSupportHand } from './pistol.js';
import { modelsReady, makeModel, PACK } from './gunModel.js';

/** Ressort amorti critique-ish sur un vecteur (position ou angles). */
class Spring {
  constructor(k = 160, d = 18) { this.k = k; this.d = d; this.x = new THREE.Vector3(); this.v = new THREE.Vector3(); }
  impulse(x, y, z) { this.v.x += x; this.v.y += y; this.v.z += z; }
  step(dt) {
    // sous-pas pour rester stable avec un dt variable
    const n = Math.ceil(dt / (1 / 240)), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v.x += (-this.k * this.x.x - this.d * this.v.x) * h; this.x.x += this.v.x * h;
      this.v.y += (-this.k * this.x.y - this.d * this.v.y) * h; this.x.y += this.v.y * h;
      this.v.z += (-this.k * this.x.z - this.d * this.v.z) * h; this.x.z += this.v.z * h;
    }
    return this.x;
  }
}

function flashTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  rg.addColorStop(0, 'rgba(255,250,230,1)'); rg.addColorStop(0.18, 'rgba(255,210,120,0.95)'); rg.addColorStop(0.45, 'rgba(255,130,40,0.35)'); rg.addColorStop(1, 'rgba(255,80,0,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
  // pointes de la flamme (étoile irrégulière)
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + Math.random() * 0.4, len = 40 + Math.random() * 22;
    g.save(); g.translate(64, 64); g.rotate(a);
    const lg = g.createLinearGradient(0, 0, len, 0); lg.addColorStop(0, 'rgba(255,220,140,0.9)'); lg.addColorStop(1, 'rgba(255,120,20,0)');
    g.fillStyle = lg; g.beginPath(); g.moveTo(0, -5); g.lineTo(len, 0); g.lineTo(0, 5); g.fill(); g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function smokeTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  rg.addColorStop(0, 'rgba(200,200,205,0.55)'); rg.addColorStop(1, 'rgba(200,200,205,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const V = (a) => new THREE.Vector3(...a);
// Réglages par arme (repère caméra, mètres). grip = point du modèle tenu par la main droite ; fore = garde-main (main gauche).
const RIGS = {
  pistol: { base: [0.088, -0.092, -0.27], rp: [0.15, 0.25, 2.2], rr: [9, 4, 6], flash: 1, shell: 'brass' },
  rifle: {
    model: 'rifle', base: [0.075, -0.098, -0.13], rot: [0.0, 0.045, 0], grip: [0, -0.035, 0.078], gripTilt: 0.32,
    fore: [0, 0.03, -0.24], foreR: 0.034, muzzle: [0, 0.022, -0.536], port: [0.022, 0.004, -0.043],
    rp: [0.25, 0.12, 1.0], rr: [2.4, 2.2, 3], flash: 1.25, shell: 'brass',
  },
  shotgun: {
    model: 'shotgun', base: [0.08, -0.1, -0.1], rot: [0.0, 0.05, 0], grip: [0, -0.03, 0.39], gripTilt: 0.95,
    fore: [0, -0.011, -0.05], foreR: 0.026, muzzle: [0, 0.022, -0.365], port: [0.013, 0.024, 0.234], pump: 'Fore_Stock',
    rp: [0.35, 0.5, 4.6], rr: [15, 4, 8], flash: 1.9, shell: 'shell',
  },
  grenade: { base: [0.1, -0.082, -0.25], rp: [0, 0, 0], rr: [0, 0, 0], flash: 0 },
  c4: { base: [0.095, -0.085, -0.25], rp: [0, 0, 0], rr: [0, 0, 0], flash: 0 },
};
// bouche du canon et fenêtre d'éjection du pistolet (modèle procédural / vraie Glock)
const PISTOL_SPOTS = {
  proc: { muzzle: V([0, 0.041, -0.235]), port: V([0.02, 0.055, -0.13]) },
  real: { muzzle: V([0, 0.043, -0.15]), port: V([0.016, 0.06, -0.075]) },
};

/** Main droite (faite pour une poignée verticale) placée sur la poignée d'une arme, repère caméra. */
function rightHand(tilt = 0) {
  const w = new THREE.Group(), inner = new THREE.Group();
  inner.rotation.y = Math.PI / 2; // repère "pistolet" (+X avant) -> -Z avant
  inner.add(makeHand());
  w.add(inner); w.rotation.x = tilt;
  return w;
}

/** Détonateur du C4 (procédural) : boîtier, antenne, bouton rouge. */
function detonator() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.07, 0.022), new THREE.MeshStandardMaterial({ color: 0x2a2d2a, roughness: 0.7 }));
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.09, 6), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5 }));
  ant.position.set(0.01, 0.075, 0);
  const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.008, 12), new THREE.MeshStandardMaterial({ color: 0xaa1010, emissive: 0x550000, roughness: 0.4 }));
  btn.rotation.x = Math.PI / 2; btn.position.set(0, 0.018, -0.013);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.003, 6, 6), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
  led.position.set(-0.01, 0.03, -0.012);
  g.add(body, ant, btn, led);
  g.userData.button = btn; g.userData.led = led;
  return g;
}

export class ViewModel {
  constructor(renderer) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(54, 1, 0.01, 5);
    // éclairage : très peu d'ambiance, la lampe (côté gauche, devant) fait l'essentiel, lueur rouge si elle approche
    this.ambient = new THREE.HemisphereLight(0x3a4560, 0x0a0806, 0.35); this.scene.add(this.ambient);
    this.key = new THREE.DirectionalLight(0xfff0dc, 1.6); this.key.position.set(-0.5, 0.35, 0.6); this.scene.add(this.key);
    this.fill = new THREE.DirectionalLight(0x6a8cff, 0.25); this.fill.position.set(0.8, 0.3, -0.5); this.scene.add(this.fill);
    this.danger = new THREE.PointLight(0xff2a12, 0, 2, 2); this.danger.position.set(0.1, 0.1, -1.0); this.scene.add(this.danger);
    this.muzzleLight = new THREE.PointLight(0xffa040, 0, 1.6, 2); this.scene.add(this.muzzleLight);
    { const pm = new THREE.PMREMGenerator(renderer); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); }
    this.scene.environmentIntensity = 0.25;

    this.root = new THREE.Group(); this.scene.add(this.root); // position animée

    // flamme de bouche : 2 plans croisés + une vue de face, en additif
    const fm = new THREE.MeshBasicMaterial({ map: flashTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, opacity: 0 });
    this.flashMat = fm;
    this.flash = new THREE.Group();
    const side = new THREE.PlaneGeometry(0.2, 0.09);
    for (const r of [0, Math.PI / 2]) { const m = new THREE.Mesh(side, fm); m.rotation.set(0, Math.PI / 2, r); m.position.z = -0.06; this.flash.add(m); }
    this.flash.add(new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.13), fm));

    this.smokeTex = smokeTexture();
    this.puffs = []; this.shells = [];
    this.shellGeo = { brass: new THREE.CylinderGeometry(0.0045, 0.0045, 0.019, 8), shell: new THREE.CylinderGeometry(0.0085, 0.0085, 0.045, 10) };
    this.shellMat = { brass: new THREE.MeshStandardMaterial({ color: 0xc89a40, metalness: 1, roughness: 0.3 }), shell: new THREE.MeshStandardMaterial({ color: 0x8a1712, roughness: 0.5 }) };

    this.recoilPos = new Spring(220, 20); this.recoilRot = new Spring(170, 16);
    this.sway = new Spring(90, 14);
    this.show = 0; this.showTarget = 0; // 0 rangé … 1 en main
    this.sprint = 0; this.crouch = 0; this.flashT = 0; this.slideT = 0; this.trigT = 0;
    this.pumpT = 0; this.pumpDelay = 0; this.throwT = 0; this.plantT = 0;
    this.bob = 0; this.time = 0;
    this.lastYaw = null; this.lastPitch = null;
    this.rigs = {}; this.cur = null; this.rig = null;
    modelsReady.then(() => { // les vrais modèles remplacent les modèles de secours dès qu'ils sont chargés
      for (const k of Object.keys(this.rigs)) this.rigs[k] = null;
      if (this.cur) this.setRig(this.cur, true);
    });
  }

  /** Construit (une fois) l'arme w en main : modèle, mains, points d'ancrage (bouche, éjection), pièces mobiles. */
  buildRig(w) {
    const C = RIGS[w], g = new THREE.Group(), rig = { w, cfg: C, group: g };
    const anchor = (v) => { const o = new THREE.Object3D(); o.position.copy(v); return o; };
    if (w === 'pistol') {
      const m = makePistol({ withHand: true });
      m.rotation.set(0.02, 0.09, -0.05); // convergence vers le centre de l'écran, légère inclinaison
      g.add(m);
      const sp = m.userData.real ? PISTOL_SPOTS.real : PISTOL_SPOTS.proc;
      rig.slide = m.userData.slide; rig.trigger = m.userData.trigger;
      rig.muzzle = anchor(sp.muzzle); rig.port = anchor(sp.port); m.add(rig.muzzle, rig.port);
    } else if (C.model) {
      const gun = makeModel(C.model);
      if (!gun) return null; // modèle pas encore chargé
      const grip = V(C.grip);
      gun.position.copy(grip).negate(); // la poignée à l'origine du rig
      const body = new THREE.Group(); body.rotation.set(...C.rot); g.add(body);
      body.add(gun, rightHand(C.gripTilt));
      const fore = V(C.fore).sub(grip);
      rig.support = makeSupportHand(C.foreR); rig.support.position.copy(fore); rig.supportZ = fore.z; body.add(rig.support);
      rig.muzzle = anchor(V(C.muzzle).sub(grip)); rig.port = anchor(V(C.port).sub(grip)); body.add(rig.muzzle, rig.port);
      if (C.pump) { rig.pump = gun.userData.model.getObjectByName(C.pump); if (rig.pump) rig.pumpZ = rig.pump.position.z; }
    } else if (w === 'grenade') {
      g.add(rightHand(0.1));
      const n = makeModel('grenade');
      rig.item = n || new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 10), new THREE.MeshStandardMaterial({ color: 0x3a4a2a, roughness: 0.6 }));
      rig.item.position.set(0.0, -0.06, -0.035); rig.item.rotation.set(0.2, 0.6, 0.15);
      g.add(rig.item);
    } else if (w === 'c4') {
      g.add(rightHand(0.15));
      const c = makeModel('c4');
      rig.item = c || new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.035, 0.12), new THREE.MeshStandardMaterial({ color: 0xb8a77a, roughness: 0.8 }));
      rig.item.scale.multiplyScalar(0.6); rig.item.position.set(0.005, -0.035, -0.05); rig.item.rotation.set(0.25, 0.35, -0.2);
      rig.det = detonator(); rig.det.position.set(0.0, -0.015, -0.035); rig.det.rotation.set(0.25, 0.3, -0.1);
      g.add(rig.item, rig.det);
    }
    return rig;
  }

  setRig(w, force = false) {
    if (!force && this.cur === w && this.rig) return;
    if (this.rig) this.root.remove(this.rig.group);
    this.cur = w; this.rig = null;
    if (!w) return;
    if (!this.rigs[w]) this.rigs[w] = this.buildRig(w);
    this.rig = this.rigs[w];
    if (!this.rig) return;
    this.root.add(this.rig.group);
    if (this.rig.muzzle) this.rig.muzzle.add(this.flash);
    this.slideT = this.pumpT = this.throwT = this.plantT = 0;
  }

  setAspect(a) { this.camera.aspect = a; this.camera.updateProjectionMatrix(); }
  get visible() { return this.show > 0.01; }

  /** Coup tiré (ou grenade lancée / C4 posé ou déclenché). */
  fire(w = this.cur, extra = {}) {
    if (w === 'grenade') { this.throwT = 1; return; }
    if (w === 'c4') { if (extra.detonate) { this.trigT = 1; this.recoilRot.impulse(2, 0, 0); } else this.plantT = 1; return; }
    const C = RIGS[w] || RIGS.pistol, r = () => Math.random() - 0.5;
    this.recoilPos.impulse(r() * C.rp[0], C.rp[1], C.rp[2]);               // recule vers l'épaule, remonte un peu
    this.recoilRot.impulse(C.rr[0] * (0.85 + Math.random() * 0.3), r() * C.rr[1], r() * C.rr[2]); // canon qui se relève, petite torsion
    this.flashT = w === 'rifle' ? 0.04 : 0.055; this.slideT = 1; this.trigT = 1;
    this.flash.rotation.z = Math.random() * Math.PI;
    this.flash.scale.setScalar(C.flash * (0.8 + Math.random() * 0.5));
    if (w === 'shotgun') { this.pumpDelay = 0.28; this.pumpT = 0; } // la cartouche sort au moment de la pompe
    else this.spawnShell(C.shell);
    this.spawnSmoke(w === 'shotgun' ? 7 : w === 'rifle' ? 2 : 3);
    this.heat = Math.min(3, (this.heat || 0) + (w === 'shotgun' ? 1.2 : w === 'rifle' ? 0.22 : 0.5)); // canon chaud : il fume après
  }
  /** Clic à vide : la gâchette part, rien d'autre. */
  dry() { this.trigT = 1; this.recoilRot.impulse(1.2, 0, 0); }

  spawnShell(kind = 'brass') {
    if (!this.rig || !this.rig.port) return;
    const m = new THREE.Mesh(this.shellGeo[kind], this.shellMat[kind]);
    const p = new THREE.Vector3(); this.rig.port.getWorldPosition(p);
    m.position.copy(p); m.rotation.set(Math.random() * 3, 0, Math.PI / 2);
    this.scene.add(m);
    const big = kind === 'shell';
    this.shells.push({ m, v: new THREE.Vector3((big ? 0.7 : 0.9) + Math.random() * 0.4, (big ? 0.6 : 0.9) + Math.random() * 0.4, 0.15), spin: new THREE.Vector3(big ? 9 : 20, 4, big ? 7 : 14), t: 0 });
  }
  spawnSmoke(n = 2, wisp = false) {
    if (!this.rig || !this.rig.muzzle) return;
    for (let i = 0; i < n; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, transparent: true, depthWrite: false, opacity: 0 }));
      this.rig.muzzle.getWorldPosition(sp.position);
      sp.scale.setScalar(wisp ? 0.015 : 0.03);
      sp.material.rotation = Math.random() * 6.28;
      this.scene.add(sp);
      const life = wisp ? 1.1 : 1.4 + Math.random() * 0.8;
      this.puffs.push({ sp, t: 0, life, a: wisp ? 0.16 : 0.45, grow: wisp ? 0.09 : 0.2 + Math.random() * 0.12,
        v: wisp ? new THREE.Vector3((Math.random() - 0.5) * 0.02, 0.05 + Math.random() * 0.03, (Math.random() - 0.5) * 0.02)
          : new THREE.Vector3((Math.random() - 0.5) * 0.08, 0.05 + Math.random() * 0.06, -0.1 - i * 0.04 - Math.random() * 0.05) });
    }
  }

  /**
   * @param s { weapon, hidden, down, ammo, speed, sprinting, crouching, bobT, yaw, pitch, light, battery, danger, planted, stock }
   */
  update(dt, s) {
    this.time += dt;
    // changement d'arme : on range l'ancienne, on sort la nouvelle ; rangée aussi quand on se cache ou qu'on tombe
    const want = s.weapon && !s.hidden && !s.down ? s.weapon : null;
    if (want !== this.cur) { this.showTarget = 0; if (this.show < 0.04) this.setRig(want); }
    else this.showTarget = want && this.rig ? 1 : 0;
    // inertie du regard : l'arme "traîne" derrière la caméra (mémorisé même quand l'arme est rangée)
    if (this.lastYaw === null) { this.lastYaw = s.yaw; this.lastPitch = s.pitch; }
    let dy = s.yaw - this.lastYaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
    let dp = s.pitch - this.lastPitch;
    this.lastYaw = s.yaw; this.lastPitch = s.pitch;
    if (Math.abs(dy) > 0.35 || Math.abs(dp) > 0.35) dy = dp = 0; // téléportation de la vue (escalier, casier) : pas de secousse
    this.show += (this.showTarget - this.show) * Math.min(1, dt * (this.showTarget ? 5.5 : 11));
    if (this.show < 0.01 && !this.showTarget) { this.root.visible = false; if (want !== this.cur) this.setRig(want); return; }
    this.root.visible = true;
    const rig = this.rig, C = rig ? rig.cfg : RIGS.pistol, B = C.base;
    const heavy = rig && (rig.w === 'rifle' || rig.w === 'shotgun') ? 1 : 0;

    const k = (v, t, r) => v + (t - v) * Math.min(1, dt * r);
    this.sprint = k(this.sprint, s.sprinting ? 1 : 0, 7);
    this.crouch = k(this.crouch, s.crouching ? 1 : 0, 6);

    this.sway.impulse(dy * 9, dp * 9, 0);
    const sw = this.sway.step(dt);
    sw.x = THREE.MathUtils.clamp(sw.x, -0.25, 0.25); sw.y = THREE.MathUtils.clamp(sw.y, -0.2, 0.2);

    // balancement de marche en "8", synchronisé avec le pas de la caméra ; respiration au repos (plus lourd avec une arme longue)
    const mv = Math.min(1, s.speed / 2.6) * (1 - this.crouch * 0.5);
    this.bob = k(this.bob, mv, 8);
    const bk = 1 + heavy * 0.4;
    const bx = Math.cos(s.bobT) * 0.011 * this.bob * bk, by = -Math.abs(Math.sin(s.bobT)) * 0.012 * this.bob * bk;
    const br = Math.sin(this.time * 1.7) * 0.0018 * bk, brx = Math.sin(this.time * 0.9) * 0.0012;

    const rp = this.recoilPos.step(dt), rr = this.recoilRot.step(dt);
    const hide = 1 - this.show;

    // lancer de grenade : bras qui part en arrière puis fouette vers l'avant ; pose du C4 : la main descend vers le sol
    this.throwT = Math.max(0, this.throwT - dt * 1.8);
    const th = this.throwT > 0 ? 1 - this.throwT : 0; // 0 -> 1 pendant le geste
    const wind = th > 0 ? (th < 0.35 ? th / 0.35 : Math.max(0, 1 - (th - 0.35) / 0.2)) : 0;
    const flick = th > 0.35 ? Math.sin(Math.min(1, (th - 0.35) / 0.45) * Math.PI) : 0;
    this.plantT = Math.max(0, this.plantT - dt * 1.6);
    const pl = Math.sin(this.plantT * Math.PI);

    this.root.position.set(
      B[0] + bx + brx - sw.x * 0.06 - this.sprint * 0.03 + rp.x * 0.01 + wind * 0.04,
      B[1] + by + br - sw.y * 0.05 - this.sprint * 0.03 - this.crouch * 0.008 - hide * 0.32 + rp.y * 0.01 + wind * 0.06 + flick * 0.03 - pl * 0.18,
      B[2] + this.sprint * 0.04 + rp.z * 0.012 + wind * 0.08 - flick * 0.16 - pl * 0.08,
    );
    this.root.rotation.set(
      sw.y * 0.5 - this.sprint * (0.32 + heavy * 0.15) + rr.x * 0.02 + hide * -0.9 + wind * 0.7 - flick * 0.9 - pl * 0.6,
      sw.x * 0.6 + this.sprint * (0.45 + heavy * 0.25) + rr.y * 0.01,
      -sw.x * 0.4 + this.sprint * 0.25 + Math.cos(s.bobT) * 0.02 * this.bob + rr.z * 0.01 + hide * 0.5,
    );

    if (rig) {
      // culasse du pistolet : recule d'un coup, revient ; reste ouverte quand le chargeur est vide
      this.slideT = Math.max(0, this.slideT - dt * 14);
      this.trigT = Math.max(0, this.trigT - dt * 10);
      if (rig.slide) rig.slide.position.x = -Math.max(Math.sin(this.slideT * Math.PI), (s.ammo <= 0 ? 1 : 0) * 0.75) * 0.035;
      if (rig.trigger) rig.trigger.rotation.z = 0.25 - this.trigT * 0.35;
      // pompe du fusil : la main gauche tire la pompe vers soi puis la renvoie, la cartouche vide sort
      if (this.pumpDelay > 0) { this.pumpDelay -= dt; if (this.pumpDelay <= 0) { this.pumpT = 1; this.spawnShell('shell'); } }
      this.pumpT = Math.max(0, this.pumpT - dt * 2.6);
      const pump = Math.sin(this.pumpT * Math.PI) * 0.085;
      if (rig.pump) rig.pump.position.z = rig.pumpZ + pump / PACK.shotgun.scale; // nœud dans le repère natif (avant mise à l'échelle)
      if (rig.support) rig.support.position.z = rig.supportZ + pump;
      // grenade : disparaît de la main au lâcher, réapparaît s'il en reste
      if (rig.item && rig.w === 'grenade') rig.item.visible = !(th > 0.5) && s.stock > 0;
      // C4 : la charge tant qu'elle n'est pas posée, puis le détonateur (LED qui clignote)
      if (rig.w === 'c4') {
        rig.item.visible = !s.planted && s.stock > 0 && this.plantT < 0.5;
        rig.det.visible = s.planted;
        rig.det.userData.button.position.z = -0.013 + this.trigT * 0.004;
        rig.det.userData.led.visible = s.planted && Math.sin(this.time * 8) > 0;
      }
    }

    // flamme + lumière de bouche
    this.flashT = Math.max(0, this.flashT - dt);
    this.flashMat.opacity = this.flashT > 0 ? 1 : 0;
    if (rig && rig.muzzle) rig.muzzle.getWorldPosition(this.muzzleLight.position);
    this.muzzleLight.intensity = this.flashT > 0 ? 6 * (C.flash || 1) : 0;

    // éclairage cohérent avec le monde
    const lit = s.light ? 0.25 + 0.75 * s.battery : 0;
    this.key.intensity = 2.6 * lit + (this.flashT > 0 ? 3 : 0);
    this.ambient.intensity = 0.12 + lit * 0.25;
    this.scene.environmentIntensity = 0.06 + lit * 0.22;
    this.danger.intensity = k(this.danger.intensity, s.danger * 1.2, 4);

    // douilles (gravité, rotation) et fumée
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const o = this.shells[i]; o.t += dt;
      o.v.y -= 6 * dt;
      o.m.position.addScaledVector(o.v, dt);
      o.m.rotation.x += o.spin.x * dt; o.m.rotation.z += o.spin.z * dt;
      if (o.t > 0.7) { this.scene.remove(o.m); this.shells.splice(i, 1); }
    }
    // canon chaud : un filet de fumée s'en échappe quelques secondes après les tirs
    if (this.heat > 0) {
      this.heat = Math.max(0, this.heat - dt * 0.6);
      this.wispT = (this.wispT || 0) - dt;
      if (this.heat > 0.15 && this.wispT <= 0) { this.wispT = 0.07; this.spawnSmoke(1, true); }
    }
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const o = this.puffs[i]; o.t += dt;
      o.sp.position.addScaledVector(o.v, dt); o.v.multiplyScalar(1 - dt * 1.2); o.v.y += dt * 0.03;
      o.sp.scale.setScalar(0.03 + o.t * o.grow);
      o.sp.material.rotation += dt * 0.4;
      const k = o.t / o.life;
      o.sp.material.opacity = Math.max(0, o.a * Math.min(1, o.t * 12) * (1 - k) ** 1.4);
      if (o.t > o.life) { this.scene.remove(o.sp); o.sp.material.dispose(); this.puffs.splice(i, 1); }
    }
  }
}
