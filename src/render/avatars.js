// Silhouettes des autres élèves (coop) : volumes simples, lampe torche visible, nom au-dessus de la tête.
// Aucune lumière dynamique ajoutée (le nombre de lumières reste fixe) : le faisceau est un cône translucide.
import * as THREE from 'three';

const COLORS = [0x2f6fb5, 0xd9622b, 0x3e9b57, 0x8a55b8];

function nameSprite(text, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.font = 'bold 34px Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(0, 10, 256, 44);
  x.fillStyle = '#' + color.toString(16).padStart(6, '0'); x.fillText(text, 128, 33);
  const t = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(1.2, 0.3, 1); s.renderOrder = 10;
  return s;
}

export class Avatars {
  constructor(scene) {
    this.group = new THREE.Group(); scene.add(this.group);
    this.views = new Map();
    this.beamMat = new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending });
  }
  clear() { this.group.clear(); this.views.clear(); }

  make(p) {
    const col = COLORS[p.id % COLORS.length];
    const g = new THREE.Group(), body = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.75, 10), new THREE.MeshStandardMaterial({ color: col, roughness: 0.8 }));
    torso.position.y = 1.05; body.add(torso);
    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.7, 10), new THREE.MeshStandardMaterial({ color: 0x23252c, roughness: 0.9 }));
    legs.position.y = 0.35; body.add(legs);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), new THREE.MeshStandardMaterial({ color: 0xc9a48a, roughness: 0.8 }));
    head.position.y = 1.62; body.add(head);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.16, 8), new THREE.MeshStandardMaterial({ color: 0x222, emissive: 0xfff0c0, emissiveIntensity: 1.2 }));
    lamp.rotation.x = Math.PI / 2; lamp.position.set(0.18, 1.25, -0.25); body.add(lamp);
    const beam = new THREE.Mesh(new THREE.ConeGeometry(1.1, 5, 16, 1, true), this.beamMat);
    beam.rotation.x = -Math.PI / 2; beam.position.set(0.18, 1.25, -2.8); body.add(beam);
    g.add(body);
    const tag = nameSprite(p.name, col); tag.position.y = 2.05; g.add(tag);
    this.group.add(g);
    return { g, body, beam, lamp, tag, wx: p.pos.x, wz: p.pos.z, wy: p.yaw, tagName: p.name };
  }

  update(dt, game, time) {
    const me = game.me;
    for (const p of game.players) {
      if (p === me) continue;
      let v = this.views.get(p.id);
      if (!v) { v = this.make(p); this.views.set(p.id, v); }
      if (v.tagName !== p.name) { v.g.remove(v.tag); v.tag = nameSprite(p.name, COLORS[p.id % 4]); v.tag.position.y = 2.05; v.g.add(v.tag); v.tagName = p.name; }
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
