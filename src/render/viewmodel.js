// Pistolet en main : balancement à la marche, retard sur la souris, posture de course, animation de dégainer,
// recul (arme + culasse), flash de bouche, fumée, douilles éjectées. Rendu dans la scène « gunScene ».
import * as THREE from 'three';
import { makePistol } from './pistol.js';

function softTex(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
function flashTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'); x.translate(64, 64);
  const gr = x.createRadialGradient(0, 0, 0, 0, 0, 60); gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.3, 'rgba(255,190,80,.8)'); gr.addColorStop(1, 'rgba(255,120,20,0)');
  x.fillStyle = gr;
  for (let i = 0; i < 8; i++) { x.rotate(Math.PI / 4); x.beginPath(); x.moveTo(0, -5); x.lineTo(60, 0); x.lineTo(0, 5); x.fill(); }
  x.beginPath(); x.arc(0, 0, 22, 0, 7); x.fill();
  return new THREE.CanvasTexture(c);
}

export class ViewModel {
  constructor(renderer, aspect) {
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(60, aspect, 0.02, 5);
    this.scene.add(new THREE.AmbientLight(0x8a93b0, 0.9));
    const pm = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pm.fromScene(new RoomEnv(), 0.04).texture; this.scene.environmentIntensity = 1.0; pm.dispose();
    const key = new THREE.DirectionalLight(0xfff0dc, 2.2); key.position.set(-0.6, 1, 0.6); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x6a8cff, 1.1); rim.position.set(0.8, 0.2, -0.6); this.scene.add(rim);

    this.root = new THREE.Group(); this.scene.add(this.root);
    this.model = makePistol({ withHand: true });
    this.model.scale.setScalar(0.9);
    this.root.add(this.model);
    const { muzzle, eject } = this.model.userData;
    this.muzzle = muzzle; this.eject = eject; this.slide = this.model.userData.slide;
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex(), color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false }));
    this.flash.scale.setScalar(0.34); this.root.add(this.flash);
    this.smokeTex = softTex('rgba(190,190,200,.55)', 'rgba(190,190,200,0)');
    this.smoke = [];
    for (let i = 0; i < 8; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, transparent: true, opacity: 0, depthWrite: false })); s.visible = false; this.scene.add(s); this.smoke.push({ s, t: 9, v: new THREE.Vector3() }); }
    this.casings = [];
    const cg = new THREE.CylinderGeometry(0.0045, 0.0045, 0.019, 8), cm = new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 1, roughness: 0.3 });
    for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(cg, cm); m.visible = false; this.scene.add(m); this.casings.push({ m, t: 9, v: new THREE.Vector3(), w: new THREE.Vector3() }); }

    this.t = 0; this.draw = 0; this.had = false; this.recoil = 0; this.recoilV = 0; this.slideBack = 0;
    this.sway = new THREE.Vector2(); this.prevYaw = 0; this.prevPitch = 0; this.bob = 0; this.sprint = 0; this.flashT = 0; this.v = new THREE.Vector3();
    this.root.visible = false;
  }
  resize(aspect) { this.cam.aspect = aspect; this.cam.updateProjectionMatrix(); }

  fire() {
    this.recoilV += 6.5; this.slideBack = 1; this.flashT = 0.06;
    this.flash.material.rotation = Math.random() * 6;
    this.root.updateMatrixWorld(true);
    this.muzzle.getWorldPosition(this.v);
    const sm = this.smoke.find((o) => o.t > 2) || this.smoke[0];
    sm.t = 0; sm.s.position.copy(this.v); sm.v.set((Math.random() - 0.5) * 0.04, 0.05, -0.05); sm.s.visible = true;
    const cs = this.casings.find((o) => o.t > 2) || this.casings[0];
    this.eject.getWorldPosition(cs.m.position); cs.t = 0; cs.m.visible = true;
    cs.v.set(0.9 + Math.random() * 0.5, 0.9 + Math.random() * 0.5, 0.25 + Math.random() * 0.3); cs.w.set(Math.random() * 12, Math.random() * 12, Math.random() * 12);
  }

  /** st : { visible, yaw, pitch, speed, sprinting, crouching, dt } */
  update(dt, st) {
    this.t += dt;
    const show = st.visible;
    if (show && !this.had) this.draw = 0;           // dégaine : l'arme remonte du bas de l'écran
    this.had = show; this.root.visible = show;
    this.draw = Math.min(1, this.draw + dt * 2.4);
    if (!show) return;
    // retard sur la rotation de la caméra (inertie de l'arme)
    let dy = st.yaw - this.prevYaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
    const dp = st.pitch - this.prevPitch; this.prevYaw = st.yaw; this.prevPitch = st.pitch;
    this.sway.x += (-dy * 1.6 - this.sway.x) * Math.min(1, dt * 9); this.sway.y += (dp * 1.4 - this.sway.y) * Math.min(1, dt * 9);
    this.sway.x = Math.max(-0.12, Math.min(0.12, this.sway.x)); this.sway.y = Math.max(-0.1, Math.min(0.1, this.sway.y));
    this.sprint += ((st.sprinting ? 1 : 0) - this.sprint) * Math.min(1, dt * 7);
    this.bob += dt * (st.speed > 0.3 ? 5.2 + st.speed * 1.6 : 1.3);
    const m = Math.min(1, st.speed / 2.6);
    // ressort de recul
    this.recoilV += (-this.recoil * 120 - this.recoilV * 14) * dt; this.recoil += this.recoilV * dt;
    this.slideBack = Math.max(0, this.slideBack - dt * 9);
    const e = 1 - Math.pow(1 - this.draw, 3), r = this.recoil;
    const idle = Math.sin(this.t * 1.4) * 0.0015;
    this.root.position.set(
      0.06 + this.sway.x * 0.5 + Math.cos(this.bob) * 0.009 * m - this.sprint * 0.05,
      -0.15 + idle + this.sway.y * 0.5 + Math.abs(Math.sin(this.bob)) * 0.012 * m - (1 - e) * 0.3 - this.sprint * 0.07 - (st.crouching ? 0.01 : 0),
      -0.38 + r * 0.02 + this.sprint * 0.03,
    );
    this.root.rotation.set(
      r * 0.04 + 0.12 + this.sway.y + this.sprint * 0.35 + (1 - e) * 0.6,
      0.1 + this.sway.x + this.sprint * 0.55,
      Math.sin(this.bob) * 0.012 * m + this.sprint * -0.18,
    );
    this.slide.position.x = -this.slideBack * 0.032;
    // flash de bouche
    this.flashT = Math.max(0, this.flashT - dt);
    this.root.updateMatrixWorld(true);
    this.flash.position.copy(this.root.worldToLocal(this.muzzle.getWorldPosition(this.v).clone())).add(new THREE.Vector3(0, 0, -0.03));
    this.flash.material.opacity = this.flashT > 0 ? 1 : 0;
    // fumée et douilles (repère caméra, simples trajectoires)
    for (const o of this.smoke) {
      if (o.t > 2) { o.s.visible = false; continue; }
      o.t += dt; o.s.position.addScaledVector(o.v, dt); o.s.material.opacity = Math.max(0, 0.5 * (1 - o.t / 1.4)); o.s.scale.setScalar(0.06 + o.t * 0.18);
    }
    for (const c of this.casings) {
      if (c.t > 1.2) { c.m.visible = false; continue; }
      c.t += dt; c.v.y -= 5 * dt; c.m.position.addScaledVector(c.v, dt); c.m.rotation.x += c.w.x * dt; c.m.rotation.y += c.w.y * dt; c.m.rotation.z += c.w.z * dt;
    }
  }
  render(renderer) { renderer.clearDepth(); renderer.render(this.scene, this.cam); }
}
import { RoomEnvironment as RoomEnv } from 'three/examples/jsm/environments/RoomEnvironment.js';
