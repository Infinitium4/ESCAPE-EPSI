// Silhouettes des autres élèves (coop) : volumes simples habillés selon leur skin, lampe torche visible, nom au-dessus de la tête.
// Aucune lumière dynamique ajoutée (le nombre de lumières reste fixe) : le faisceau est un cône translucide.
import * as THREE from 'three';
import { SKIN, normSkin } from '../sim/skins.js';

function nameSprite(text, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.font = 'bold 34px Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(0, 10, 256, 44);
  // couleur du sweat éclaircie pour rester lisible (noir / gris foncé)
  const col = new THREE.Color(color); col.lerp(new THREE.Color(0xffffff), 0.35);
  x.fillStyle = `#${col.getHexString()}`; x.fillText(text, 128, 33);
  const t = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(1.2, 0.3, 1); s.renderOrder = 10;
  return s;
}

/** Couvre-chef / masque posé sur la tête (centre de la tête en (0, 1.62, 0), avant = -Z). */
function headwear(kind, top, std) {
  const g = new THREE.Group(); g.position.y = 1.62;
  if (kind === 1) { // casquette
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.158, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), std(top));
    crown.position.y = 0.02;
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.015, 0.14), std(top));
    brim.position.set(0, 0.03, -0.16);
    g.add(crown, brim);
  } else if (kind === 2) { // bonnet
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.162, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), std(top, 0.95));
    b.position.y = 0.0; b.scale.y = 1.15;
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), std(0xe8e6e0, 1));
    pom.position.y = 0.2;
    g.add(b, pom);
  } else if (kind === 3) { // capuche (ouverte devant)
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12, Math.PI * 0.2, Math.PI * 1.6, 0, Math.PI * 0.75), std(top));
    h.rotation.y = -Math.PI / 2; h.position.set(0, 0.01, 0.02); // ouverture vers l'avant (-Z)
    h.material.side = THREE.DoubleSide;
    g.add(h);
  } else if (kind === 4) { // masque blanc (style hockey), trous des yeux
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 12, Math.PI * 0.62, Math.PI * 0.76, Math.PI * 0.18, Math.PI * 0.62), std(0xe9e4d6, 0.5));
    m.rotation.y = Math.PI / 2 + Math.PI; m.scale.set(1, 1.08, 1.05);
    m.material.side = THREE.DoubleSide;
    g.add(m);
    for (const sx of [-0.05, 0.05]) {
      const eye = new THREE.Mesh(new THREE.CircleGeometry(0.022, 10), new THREE.MeshBasicMaterial({ color: 0x050505 }));
      eye.position.set(sx, 0.025, -0.165); eye.rotation.y = Math.PI;
      g.add(eye);
    }
  }
  return g;
}

export class Avatars {
  constructor(scene) {
    this.group = new THREE.Group(); scene.add(this.group);
    this.views = new Map();
    this.beamMat = new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending });
  }
  clear() { this.group.clear(); this.views.clear(); }

  make(p) {
    const sk = normSkin(p.skin, p.id), top = SKIN.tops[sk.top];
    const std = (color, roughness = 0.8) => new THREE.MeshStandardMaterial({ color, roughness });
    const g = new THREE.Group(), body = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.75, 10), std(top));
    torso.position.y = 1.05; body.add(torso);
    for (const sx of [-1, 1]) { // bras
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.055, 0.62, 8), std(top));
      arm.position.set(sx * 0.27, 1.07, -0.04); arm.rotation.z = sx * 0.12; body.add(arm);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), std(SKIN.tones[sk.tone]));
      hand.position.set(sx * 0.31, 0.74, -0.06); body.add(hand);
    }
    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.7, 10), std(SKIN.legs[sk.legs], 0.9));
    legs.position.y = 0.35; body.add(legs);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), std(SKIN.tones[sk.tone]));
    head.position.y = 1.62; body.add(head);
    body.add(headwear(sk.hat, top, std));
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.16, 8), new THREE.MeshStandardMaterial({ color: 0x222, emissive: 0xfff0c0, emissiveIntensity: 1.2 }));
    lamp.rotation.x = Math.PI / 2; lamp.position.set(0.18, 1.25, -0.25); body.add(lamp);
    const beam = new THREE.Mesh(new THREE.ConeGeometry(1.1, 5, 16, 1, true), this.beamMat);
    beam.rotation.x = -Math.PI / 2; beam.position.set(0.18, 1.25, -2.8); body.add(beam);
    g.add(body);
    const tag = nameSprite(p.name, top); tag.position.y = 2.05; g.add(tag);
    this.group.add(g);
    return { g, body, beam, lamp, tag, top, wx: p.pos.x, wz: p.pos.z, wy: p.yaw, tagName: p.name };
  }

  update(dt, game, time) {
    const me = game.me;
    for (const p of game.players) {
      if (p === me) continue;
      let v = this.views.get(p.id);
      if (!v) { v = this.make(p); this.views.set(p.id, v); }
      const tagName = p.exposed ? `☠ ${p.name}` : p.name; // démasqué : nom en rouge, visible de tous
      if (v.tagName !== tagName) { v.g.remove(v.tag); v.tag = nameSprite(tagName, p.exposed ? 0xd4382c : v.top); v.tag.position.y = 2.05; v.g.add(v.tag); v.tagName = tagName; }
      const show = p.floor === me.floor && !p.hidden && !p.escaped;
      v.g.visible = show;
      if (!show) { v.wx = p.pos.x; v.wz = p.pos.z; continue; }
      const k = Math.min(1, dt * 12);
      v.wx += (p.pos.x - v.wx) * k; v.wz += (p.pos.z - v.wz) * k;
      let d = p.yaw - v.wy; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      v.wy += d * k;
      v.g.position.set(v.wx, p.stairY || 0, v.wz);
      v.g.rotation.y = v.wy;
      const speed = Math.hypot(p.vel.x, p.vel.z);
      v.body.position.y = p.crouching ? -0.35 : Math.abs(Math.sin(time * 8)) * 0.03 * Math.min(1, speed / 2);
      v.body.scale.y = p.crouching ? 0.78 : 1;
      if (p.down) { v.body.rotation.z = Math.PI / 2; v.body.position.set(0.6, 0.3, 0); v.beam.visible = false; v.lamp.visible = false; }
      else { v.body.rotation.z = 0; v.body.position.x = 0; v.beam.visible = p.flashlight; v.lamp.visible = p.flashlight; }
      v.tag.material.opacity = p.down ? 0.7 : 1;
    }
  }
}
