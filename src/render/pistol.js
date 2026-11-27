// Pistolet semi-auto détaillé (profil extrudé + chanfreins) : culasse gunmetal rainurée, carcasse polymère,
// guidon à point orange, viseur point rouge, liseré doré. Le canon pointe vers -Z (repère caméra).
import * as THREE from 'three';

function extrude(points, depth, bevel = 0.0025) {
  const s = new THREE.Shape();
  s.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) s.lineTo(points[i][0], points[i][1]);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, steps: 1 });
  g.translate(0, 0, -depth / 2);
  return g;
}

export function makePistol({ withHand = false } = {}) {
  const root = new THREE.Group(), g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x7d8691, roughness: 0.28, metalness: 0.95 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x20232a, roughness: 0.6, metalness: 0.4 });
  const poly = new THREE.MeshStandardMaterial({ color: 0x2e3138, roughness: 0.7, metalness: 0.05 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.3, metalness: 1, emissive: 0x2a1f08 });

  // culasse (profil de côté : +X = vers l'avant)
  const slide = new THREE.Mesh(extrude([[-0.035, 0.022], [-0.035, 0.066], [0.2, 0.066], [0.215, 0.058], [0.215, 0.022]], 0.03), steel);
  g.add(slide);
  // carcasse + pontet + poignée
  const frame = new THREE.Mesh(extrude([
    [-0.03, 0.022], [0.17, 0.022], [0.17, 0.004], [0.122, 0.004], [0.122, -0.034], [0.082, -0.034], [0.07, -0.012],
    [0.05, -0.012], [0.036, -0.118], [-0.026, -0.118], [-0.04, 0.0], [-0.04, 0.022],
  ], 0.026), poly);
  g.add(frame);
  // quadrillage de la poignée (bandes en relief)
  for (let i = 0; i < 6; i++) {
    const y = -0.015 - i * 0.016;
    const k = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.006, 0.03), dark);
    k.position.set(0.012 - i * 0.0055, y, 0); k.rotation.z = 0.2; g.add(k);
  }
  // rainures de rechargement à l'arrière de la culasse + à l'avant
  for (let i = 0; i < 6; i++) for (const x0 of [-0.028, 0.15]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.036, 0.034), dark);
    r.position.set(x0 + i * 0.009, 0.044, 0); g.add(r);
  }
  // liseré doré sur le côté + fenêtre d'éjection
  for (const side of [-1, 1]) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.0035, 0.0012), gold); line.position.set(0.085, 0.034, side * 0.0165); g.add(line);
    const port = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.016, 0.0015), dark); port.position.set(0.1, 0.052, side * 0.0165); g.add(port);
  }
  // bouche du canon
  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.03, 14), dark);
  muzzle.rotation.z = Math.PI / 2; muzzle.position.set(0.215, 0.041, 0); g.add(muzzle);
  const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.032, 10), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  bore.rotation.z = Math.PI / 2; bore.position.set(0.217, 0.041, 0); g.add(bore);
  // guidon (point orange) + viseur point rouge
  const front = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.012, 0.008), dark); front.position.set(0.2, 0.073, 0); g.add(front);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 8, 8), new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff6a00, emissiveIntensity: 2 }));
  dot.position.set(0.2, 0.078, 0); g.add(dot);
  const rdBase = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.008, 0.026), dark); rdBase.position.set(0.04, 0.07, 0); g.add(rdBase);
  const rdFrame = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.026, 0.026), dark); rdFrame.position.set(0.04, 0.087, 0); g.add(rdFrame);
  const rdGlass = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.02, 0.022), new THREE.MeshStandardMaterial({ color: 0x331111, transparent: true, opacity: 0.55, roughness: 0.05, metalness: 0.2 }));
  rdGlass.position.set(0.045, 0.088, 0); g.add(rdGlass);
  const rdDot = new THREE.Mesh(new THREE.SphereGeometry(0.0028, 8, 8), new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 3 }));
  rdDot.position.set(0.0495, 0.088, 0); g.add(rdDot);
  // gâchette, chien, bouton de libération
  const trig = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.026, 0.01), steel); trig.position.set(0.097, -0.012, 0); trig.rotation.z = 0.25; g.add(trig);
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.012, 0.024), dark); mag.position.set(0.0, -0.121, 0); g.add(mag);

  if (withHand) { // main droite (repère avant-gauche du pistolet : +X avant, +Z côté droit du tireur)
    const skin = new THREE.MeshStandardMaterial({ color: 0xb98c72, roughness: 0.8 });
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x2c3646, roughness: 0.95 });
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.095, 0.024), skin); palm.position.set(-0.003, -0.062, 0.027); palm.rotation.z = 0.12; g.add(palm);
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0105, 0.03, 4, 8), skin);
      f.rotation.x = Math.PI / 2; f.position.set(0.047, -0.03 - i * 0.021, 0.002); g.add(f);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0115, 0.045, 4, 8), skin);
    thumb.rotation.z = Math.PI / 2; thumb.position.set(0.03, -0.004, -0.02); g.add(thumb);
    const index = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, 0.045, 4, 8), skin);
    index.rotation.z = Math.PI / 2; index.position.set(0.085, 0.002, 0.022); g.add(index);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.043, 0.4, 14), sleeve);
    arm.rotation.z = Math.PI / 2 - 0.22; arm.position.set(-0.2, -0.085, 0.05); g.add(arm);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.039, 0.039, 0.028, 14), new THREE.MeshStandardMaterial({ color: 0x1b2230, roughness: 0.9 }));
    cuff.rotation.z = Math.PI / 2 - 0.22; cuff.position.set(-0.035, -0.06, 0.045); g.add(cuff);
  }
  g.rotation.y = Math.PI / 2; // +X (avant) -> -Z
  root.add(g);
  return root;
}
