// "La Gardienne" : silhouette originale, longue robe sombre, visage pâle, yeux qui rougissent en poursuite.
import * as THREE from 'three';
import { S } from '../sim/enemy.js';

export class EnemyMesh {
  constructor() {
    this.group = new THREE.Group();
    const cloth = new THREE.MeshStandardMaterial({ color: 0x38334a, roughness: 0.9, emissive: 0x0a0810 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xcfc3b2, roughness: 0.7 });
    const hair = new THREE.MeshStandardMaterial({ color: 0x2b2a2e, roughness: 1 });
    this.eyeMat = new THREE.MeshBasicMaterial({ color: 0x551008 });

    // robe : profil de révolution
    const pts = [[0.02, 1.55], [0.2, 1.5], [0.3, 1.2], [0.36, 0.7], [0.5, 0.15], [0.52, 0.0]].map(([r, y]) => new THREE.Vector2(r, y));
    const dress = new THREE.Mesh(new THREE.LatheGeometry(pts, 16), cloth);
    dress.castShadow = true; this.group.add(dress);

    this.head = new THREE.Group();
    this.head.position.y = 1.68;
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), skin);
    face.scale.set(0.9, 1.15, 0.95); face.castShadow = true;
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.175, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hair);
    hairCap.scale.set(0.95, 1.2, 1.0); hairCap.position.y = 0.02;
    const back = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 10), hair);
    back.position.set(0, -0.2, 0.1); back.rotation.x = -0.1;
    this.head.add(face, hairCap, back);
    this.eyes = [];
    for (const s of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), this.eyeMat);
      e.position.set(s * 0.055, 0.02, -0.14); this.head.add(e); this.eyes.push(e);
    }
    this.group.add(this.head);

    // bras fins, légèrement tendus vers l'avant (le modèle regarde vers -Z)
    this.arms = [];
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group(); pivot.position.set(s * 0.26, 1.42, 0);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.75, 6), skin);
      arm.position.y = -0.37; arm.castShadow = true;
      pivot.add(arm); pivot.rotation.x = -0.35; this.group.add(pivot); this.arms.push(pivot);
    }

    // petite lueur rouge : permet de la deviner dans le noir sans la montrer en entier
    this.glow = new THREE.PointLight(0xff3a1a, 0, 7, 2);
    this.glow.position.set(0, 1.7, -0.3);
    this.group.add(this.glow);
    this.t = 0;
  }

  update(dt, enemy, time) {
    this.group.position.set(enemy.pos.x, 0, enemy.pos.z);
    this.group.rotation.y = enemy.yaw;
    const moving = enemy.speedNow > 0.1;
    this.t += dt * (moving ? enemy.speedNow * 2.2 : 1);
    this.group.position.y = moving ? Math.abs(Math.sin(this.t)) * 0.04 : 0;
    this.group.rotation.z = moving ? Math.sin(this.t) * 0.03 : 0;
    this.arms.forEach((a, i) => { a.rotation.x = -0.35 + (moving ? Math.sin(this.t + i * Math.PI) * 0.35 : Math.sin(time + i) * 0.04); });
    // la tête se penche quand elle est méfiante / fouille
    const tilt = enemy.state === S.SUSPICIOUS || enemy.state === S.SEARCH ? 0.35 : 0;
    this.head.rotation.z += (Math.sin(time * 1.5) * 0.1 + tilt - this.head.rotation.z) * Math.min(1, dt * 4);
    const hot = enemy.state === S.CHASE || enemy.state === S.CAPTURE ? 1 : enemy.state === S.SUSPICIOUS ? 0.5 : 0.08 + enemy.suspicion * 0.4;
    this.eyeMat.color.setRGB(0.35 + hot * 0.65, 0.04 + hot * 0.05, 0.03);
    this.glow.intensity += (hot * 3.2 - this.glow.intensity) * Math.min(1, dt * 6);
  }
}
