// Silhouettes des autres élèves (coop) : volumes simples habillés selon leur skin, lampe torche visible, nom au-dessus de la tête.
// Aucune lumière dynamique ajoutée (le nombre de lumières reste fixe) : le faisceau est un cône translucide.
import * as THREE from 'three';
import { normSkin } from '../sim/skins.js';
import { buildCharacter } from './character.js';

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

export class Avatars {
  constructor(scene) {
    this.group = new THREE.Group(); scene.add(this.group);
    this.views = new Map();
  }
  clear() { this.group.clear(); this.views.clear(); }

  make(p) {
    const sk = normSkin(p.skin, p.id);
    const char = buildCharacter(sk), g = char.root, body = char.body;
    // lampe torche tenue en main droite, faisceau de la couleur choisie
    if (char.rigged) body.position.z = 0; // (squelette animé : pas de bascule manuelle)
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.16, 8), new THREE.MeshStandardMaterial({ color: 0x222, emissive: sk.lamp, emissiveIntensity: 1.2 }));
    lamp.rotation.x = Math.PI / 2; lamp.position.set(0.18, 1.25, -0.25); body.add(lamp);
    const beam = new THREE.Mesh(new THREE.ConeGeometry(1.1, 5, 16, 1, true), new THREE.MeshBasicMaterial({ color: sk.lamp, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending }));
    beam.rotation.x = -Math.PI / 2; beam.position.set(0.18, 1.25, -2.8); body.add(beam);
    const top = sk.topColor;
    const tag = nameSprite(p.name, top); tag.position.y = 2.05; g.add(tag);
    this.group.add(g);
    return { g, char, body, beam, lamp, tag, top, wx: p.pos.x, wz: p.pos.z, wy: p.yaw, tagName: p.name };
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
      const e = game.enemy, fear = !p.down && e.floor === p.floor && Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) < 7;
      if (v.char.rigged) {
        v.char.update(dt, { speed, crouching: p.crouching, sprinting: p.sprinting, down: p.down, fear });
        const ly = p.crouching ? 0.8 : 1.25;
        v.lamp.position.y = ly; v.beam.position.y = ly;
        v.beam.visible = !p.down && p.flashlight; v.lamp.visible = !p.down && p.flashlight;
      } else {
        v.body.position.y = p.crouching ? -0.35 : Math.abs(Math.sin(time * 8)) * 0.03 * Math.min(1, speed / 2);
        v.body.scale.y = p.crouching ? 0.78 : 1;
        if (p.down) { v.body.rotation.z = Math.PI / 2; v.body.position.set(0.6, 0.3, 0); v.beam.visible = false; v.lamp.visible = false; }
        else { v.body.rotation.z = 0; v.body.position.x = 0; v.beam.visible = p.flashlight; v.lamp.visible = p.flashlight; }
      }
      v.tag.material.opacity = p.down ? 0.7 : 1;
    }
  }
}
