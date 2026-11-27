// Construit la scène 3D à partir du Level (logique) et anime portes, armoires, clé, bouteilles.
import * as THREE from 'three';
import { CS, WALL_H } from '../sim/level.js';
import { wallTexture, floorTexture, ceilingTexture, woodTexture } from './textures.js';

const DOOR_W = 1.9, DOOR_H = 2.6, DOOR_T = 0.11;

export class World {
  constructor() {
    this.group = new THREE.Group();
    this.doorViews = new Map();
    this.wardrobeViews = new Map();
    this.lights = [];
    this.keyView = null;
    this.bottleViews = new Map();
    this.shared = null;
  }

  mats() {
    if (this.shared) return this.shared;
    const wood = woodTexture();
    this.shared = {
      wall: new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 0.95, metalness: 0 }),
      wood: new THREE.MeshStandardMaterial({ map: wood, roughness: 0.8 }),
      darkWood: new THREE.MeshStandardMaterial({ color: 0x2e1f15, map: wood, roughness: 0.7 }),
      metal: new THREE.MeshStandardMaterial({ color: 0xb59a52, roughness: 0.35, metalness: 0.9 }),
      glass: new THREE.MeshStandardMaterial({ color: 0x7fb08a, roughness: 0.1, transparent: true, opacity: 0.75 }),
      lamp: new THREE.MeshStandardMaterial({ color: 0xffe0a0, emissive: 0xffc070, emissiveIntensity: 1.5 }),
      exit: new THREE.MeshBasicMaterial({ color: 0xcfe6ff }),
    };
    return this.shared;
  }

  build(game) {
    const L = game.level, M = this.mats();
    this.group.clear();
    this.doorViews.clear(); this.wardrobeViews.clear(); this.lights.length = 0; this.bottleViews.clear();

    // --- sol & plafond ---
    const W = L.w * CS, H = L.h * CS;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: floorTexture(L.w, L.h), roughness: 0.75 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(W / 2, 0, H / 2); floor.receiveShadow = true;
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: ceilingTexture(L.w, L.h), roughness: 1 }));
    ceil.rotation.x = Math.PI / 2; ceil.position.set(W / 2, WALL_H, H / 2); ceil.receiveShadow = true;
    this.group.add(floor, ceil);

    // --- murs : un seul InstancedMesh, seulement ceux visibles ---
    const cells = [];
    for (let r = 0; r < L.h; r++) for (let c = 0; c < L.w; c++) {
      if (L.at(c, r) !== '#') continue;
      const exposed = [[0, 1], [1, 0], [0, -1], [-1, 0]].some(([dc, dr]) => {
        const nc = c + dc, nr = r + dr;
        return nc >= 0 && nr >= 0 && nc < L.w && nr < L.h && L.at(nc, nr) !== '#';
      });
      if (exposed) cells.push([c, r]);
    }
    const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(CS, WALL_H, CS), M.wall, cells.length);
    const m4 = new THREE.Matrix4();
    cells.forEach(([c, r], i) => { m4.makeTranslation(L.cx(c), WALL_H / 2, L.cz(r)); walls.setMatrixAt(i, m4); });
    walls.castShadow = true; walls.receiveShadow = true;
    this.group.add(walls);

    // --- portes ---
    for (const d of L.doors.values()) this.addDoor(L, d);
    // --- mobilier ---
    for (let r = 0; r < L.h; r++) for (let c = 0; c < L.w; c++) if (L.at(c, r) === 'T') this.addTable(L.cx(c), L.cz(r));
    for (const w of L.wardrobes) this.addWardrobe(w);

    // --- sortie (lueur de nuit derrière la porte) ---
    for (let c = 0; c < L.w; c++) if (L.at(c, 14) === 'X') {
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(CS, WALL_H), M.exit);
      glow.position.set(L.cx(c), WALL_H / 2, 15 * CS - 0.05); glow.rotation.y = Math.PI;
      this.group.add(glow);
    }
    const exitLight = new THREE.PointLight(0x9cc4ff, 6, 12, 1.6);
    exitLight.position.set(L.cx(11) + 1, 1.8, L.cz(14)); this.group.add(exitLight);

    // --- clé ---
    this.keyView = this.makeKey(); this.keyView.position.set(game.key.x, 0.9, game.key.z);
    const kl = new THREE.PointLight(0xffd27a, 1.8, 4.5, 2); kl.position.y = 0.3; this.keyView.add(kl);
    this.keyView.visible = !game.key.taken;
    this.group.add(this.keyView);

    // --- lumières d'ambiance (sans ombres) ---
    const spots = [[4, 2], [19, 7], [4, 11], [11, 7], [19, 2], [19, 11], [11, 12]];
    for (const [c, r] of spots) {
      const l = new THREE.PointLight(0xffb870, 16, 12, 2);
      l.position.set(L.cx(c), WALL_H - 0.35, L.cz(r));
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), M.lamp);
      bulb.position.copy(l.position); bulb.position.y += 0.15;
      this.group.add(l, bulb);
      this.lights.push({ l, base: 14 + Math.random() * 4, ph: Math.random() * 100, bulb, dead: Math.random() < 0.25 });
    }
  }

  addTable(x, z) {
    const M = this.mats(), g = new THREE.Group();
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.09, 1.4), M.wood);
    top.position.y = 0.85; top.castShadow = top.receiveShadow = true; g.add(top);
    for (const [dx, dz] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.85, 0.1), M.darkWood);
      leg.position.set(dx, 0.42, dz); leg.castShadow = true; g.add(leg);
    }
    // un napperon et une bougie éteinte pour que la table ait l'air habitée
    const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.01, 0.7), new THREE.MeshStandardMaterial({ color: 0x6b2a2a, roughness: 1 }));
    cloth.position.y = 0.9; g.add(cloth);
    g.position.set(x, 0, z);
    this.group.add(g);
  }

  addWardrobe(w) {
    const M = this.mats(), g = new THREE.Group();
    const bw = 1.6, bh = 2.3, bd = 0.8;
    const body = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), M.darkWood);
    body.position.y = bh / 2; body.castShadow = body.receiveShadow = true; g.add(body);
    // deux battants avec charnières sur les côtés, façade vers +z local
    const leaves = [];
    for (const s of [-1, 1]) {
      const hinge = new THREE.Group();
      hinge.position.set(s * (bw / 2 - 0.02), bh / 2, bd / 2 + 0.02);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(bw / 2 - 0.06, bh - 0.18, 0.05), M.wood);
      leaf.position.x = -s * (bw / 4 - 0.03); leaf.castShadow = true;
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), M.metal);
      knob.position.set(-s * (bw / 2 - 0.2), 0, 0.05);
      hinge.add(leaf, knob); g.add(hinge);
      leaves.push({ hinge, s });
    }
    const cx = (w.box.x0 + w.box.x1) / 2, cz = (w.box.z0 + w.box.z1) / 2;
    g.position.set(cx, 0, cz);
    g.rotation.y = Math.atan2(w.front.x, w.front.z);
    this.group.add(g);
    this.wardrobeViews.set(w.id, { leaves, openT: 0, target: 0, group: g });
  }

  addDoor(L, d) {
    const M = this.mats();
    const hinge = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.BoxGeometry(DOOR_W, DOOR_H, DOOR_T), M.wood);
    panel.castShadow = panel.receiveShadow = true;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), M.metal);
    let baseRot, swing;
    if (d.axis === 'z') { // panneau le long de Z, charnière au nord
      hinge.position.set(d.x, 0, d.z - CS / 2 + 0.05);
      panel.rotation.y = Math.PI / 2; panel.position.set(0, DOOR_H / 2, DOOR_W / 2);
      knob.position.set(0.09, 1.05, DOOR_W - 0.2); swing = Math.PI * 0.52; baseRot = 0;
    } else {
      const westHinge = d.locked ? L.at(d.c - 1, d.r) === '#' : true;
      if (westHinge) {
        hinge.position.set(d.x - CS / 2 + 0.05, 0, d.z);
        panel.position.set(DOOR_W / 2, DOOR_H / 2, 0); knob.position.set(DOOR_W - 0.2, 1.05, 0.09);
        swing = -Math.PI * 0.52;
      } else {
        hinge.position.set(d.x + CS / 2 - 0.05, 0, d.z);
        panel.position.set(-DOOR_W / 2, DOOR_H / 2, 0); knob.position.set(-DOOR_W + 0.2, 1.05, 0.09);
        swing = Math.PI * 0.52;
      }
      baseRot = 0;
    }
    hinge.add(panel, knob);
    hinge.rotation.y = baseRot;
    this.group.add(hinge);
    this.doorViews.set(d.id, { hinge, swing, angle: d.open ? swing : 0 });
  }

  makeKey() {
    const M = this.mats(), g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.022, 8, 16), M.metal);
    ring.position.y = 0.16; g.add(ring);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.24, 0.03), M.metal); g.add(shaft);
    for (const y of [-0.08, -0.03]) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 0.03), M.metal); t.position.set(0.05, y, 0); g.add(t); }
    g.scale.setScalar(1.6);
    return g;
  }

  openWardrobe(id) { const v = this.wardrobeViews.get(id); if (v) { v.target = 1; v.hold = 2.2; } }

  update(dt, game, time) {
    // portes : angle lissé vers l'état logique
    for (const d of game.level.doors.values()) {
      const v = this.doorViews.get(d.id); if (!v) continue;
      const target = d.open ? v.swing : 0;
      v.angle += (target - v.angle) * Math.min(1, dt * 5);
      v.hinge.rotation.y = v.angle;
    }
    // armoires
    for (const [id, v] of this.wardrobeViews) {
      // caché dedans : on retire la caisse et les battants pour voir dehors par les "fentes" (overlay CSS)
      const inside = game.player.hidden && game.player.hidden.id === id;
      v.group.visible = !inside;
      if (v.hold > 0) { v.hold -= dt; if (v.hold <= 0) v.target = 0; }
      v.openT += (v.target - v.openT) * Math.min(1, dt * 6);
      for (const l of v.leaves) l.hinge.rotation.y = l.s * v.openT * 1.7;
    }
    // clé qui tourne
    if (this.keyView) {
      this.keyView.visible = !game.key.taken;
      this.keyView.rotation.y = time * 1.5;
      this.keyView.position.y = 0.95 + Math.sin(time * 2) * 0.05;
    }
    // lumières qui vacillent (certaines ampoules sont mourantes)
    for (const o of this.lights) {
      let f = 1 + Math.sin(time * 9 + o.ph) * 0.04 + Math.sin(time * 23 + o.ph * 2) * 0.03;
      if (o.dead && Math.sin(time * 1.7 + o.ph) > 0.82 && Math.random() < 0.6) f *= 0.15;
      o.l.intensity = o.base * f;
      o.bulb.scale.setScalar(f < 0.5 ? 0.8 : 1);
    }
    // bouteilles en vol
    const live = new Set();
    game.bottles.forEach((b) => {
      let m = this.bottleViews.get(b);
      if (!m) {
        const bm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.22, 8), this.shared.glass);
        this.group.add(bm); this.bottleViews.set(b, bm); m = bm;
      }
      live.add(b);
      const t = Math.min(1, b.t / b.dur);
      m.position.set(b.sx + (b.tx - b.sx) * t, 1.4 * (1 - t) + 4 * t * (1 - t) * 1.2 + 0.1, b.sz + (b.tz - b.sz) * t);
      m.rotation.x = time * 12; m.rotation.z = time * 7;
    });
    for (const [b, m] of this.bottleViews) if (!live.has(b)) { this.group.remove(m); this.bottleViews.delete(b); }
  }
}
