// Pistolet : le vrai modèle 3D (Glock CC0, voir gunModel.js) quand il est chargé, sinon un modèle procédural de secours.
// Repère interne : +X = vers l'avant ; le groupe racine est tourné pour que le canon pointe vers -Z (repère caméra).
import * as THREE from 'three';
import { makeGunParts } from './gunModel.js';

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
  const parts = makeGunParts();
  if (parts) {
    const slideG = new THREE.Group();
    g.add(parts.frame); slideG.add(parts.slide); g.add(slideG);
    root.userData = { slide: slideG, trigger: new THREE.Object3D(), real: true };
    if (withHand) g.add(makeHand());
    g.rotation.y = Math.PI / 2;
    root.add(g);
    return root;
  }
  const steel = new THREE.MeshStandardMaterial({ color: 0x4a4f57, roughness: 0.32, metalness: 0.85 }); // acier bronzé
  const dark = new THREE.MeshStandardMaterial({ color: 0x20232a, roughness: 0.6, metalness: 0.4 });
  const poly = new THREE.MeshStandardMaterial({ color: 0x3b3f46, roughness: 0.62, metalness: 0.05 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.3, metalness: 1, emissive: 0x2a1f08 });

  // culasse (profil de côté : +X = vers l'avant)
  const slideG = new THREE.Group(); g.add(slideG); // tout ce qui est monté sur la culasse recule au tir
  const slide = new THREE.Mesh(extrude([[-0.035, 0.022], [-0.035, 0.066], [0.2, 0.066], [0.215, 0.058], [0.215, 0.022]], 0.03), steel);
  slideG.add(slide);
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
    r.position.set(x0 + i * 0.009, 0.044, 0); slideG.add(r);
  }
  // liseré doré sur le côté + fenêtre d'éjection
  for (const side of [-1, 1]) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.0035, 0.0012), gold); line.position.set(0.085, 0.034, side * 0.0165); g.add(line);
    const port = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.016, 0.0015), dark); port.position.set(0.1, 0.052, side * 0.0165); slideG.add(port);
  }
  // bouche du canon
  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.03, 14), dark);
  muzzle.rotation.z = Math.PI / 2; muzzle.position.set(0.215, 0.041, 0); g.add(muzzle);
  const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.032, 10), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  bore.rotation.z = Math.PI / 2; bore.position.set(0.217, 0.041, 0); g.add(bore);
  // guidon (point orange) + viseur point rouge
  const front = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.012, 0.008), dark); front.position.set(0.2, 0.073, 0); slideG.add(front);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 8, 8), new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff6a00, emissiveIntensity: 2 }));
  dot.position.set(0.2, 0.078, 0); slideG.add(dot);
  // hausse arrière à cran (deux plots) avec points luminescents
  for (const side of [-1, 1]) {
    const rs = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.009), dark); rs.position.set(-0.02, 0.072, side * 0.0085); slideG.add(rs);
    const tri = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 6, 6), new THREE.MeshStandardMaterial({ color: 0x6aff8a, emissive: 0x2aff5a, emissiveIntensity: 1.5 }));
    tri.position.set(-0.025, 0.073, side * 0.0085); slideG.add(tri);
  }
  // gâchette, chien, bouton de libération
  const trig = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.026, 0.01), steel); trig.position.set(0.097, -0.012, 0); trig.rotation.z = 0.25; g.add(trig);
  root.userData = { slide: slideG, trigger: trig };
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.012, 0.024), dark); mag.position.set(0.0, -0.121, 0); g.add(mag);

  if (withHand) g.add(makeHand());
  g.rotation.y = Math.PI / 2; // +X (avant) -> -Z
  root.add(g);
  return root;
}

/** Tube lisse le long de points (doigts qui s'enroulent autour de la poignée). */
function tube(pts, r, mat) {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, r, 8, false), mat);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), mat); cap.position.copy(curve.getPoint(1)); m.add(cap);
  return m;
}

/** Main droite qui tient la poignée (repère du pistolet : +X avant, +Y haut, +Z côté droit), poignet et manche. */
export function makeHand() {
  const h = new THREE.Group();
  // gant de travail sombre (cuir usé) : plus crédible dans la pénombre que des doigts nus
  const skin = new THREE.MeshStandardMaterial({ color: 0x2b2622, roughness: 0.82, metalness: 0.05 });
  const glove = new THREE.MeshStandardMaterial({ color: 0x8a6a56, roughness: 0.8 }); // poignet nu entre gant et manche
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x272d36, roughness: 1 });
  // paume : derrière et à droite de la poignée
  const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), skin);
  palm.scale.set(0.03, 0.045, 0.025); palm.position.set(-0.03, -0.034, 0.016); palm.rotation.z = 0.25; h.add(palm);
  // 3 doigts enroulés autour de l'avant de la poignée (majeur, annulaire, auriculaire)
  for (let i = 0; i < 3; i++) {
    const y = -0.018 - i * 0.017, x0 = 0.012 - i * 0.007, r = 0.0088 - i * 0.0006;
    h.add(tube([[x0 - 0.04, y, 0.024], [x0 - 0.005, y, 0.026], [x0 + 0.022, y - 0.003, 0.016], [x0 + 0.03, y - 0.005, -0.004], [x0 + 0.012, y - 0.006, -0.02]], r, skin));
  }
  // index allongé le long de la carcasse, prêt à tirer
  h.add(tube([[-0.01, 0.006, 0.022], [0.03, 0.008, 0.024], [0.06, 0.004, 0.02], [0.072, -0.002, 0.008]], 0.0085, skin));
  // pouce sur le côté gauche
  h.add(tube([[-0.04, -0.012, 0.0], [-0.018, 0.004, -0.02], [0.015, 0.012, -0.022], [0.04, 0.014, -0.018]], 0.0098, skin));
  // poignet + manche qui repartent vers l'arrière, le bas et la droite (épaule du tireur)
  const dir = new THREE.Vector3(-1, -0.42, 0.3).normalize(), up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(up, dir.clone().negate());
  const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.08, 14), skin); // le gant couvre le poignet
  wrist.quaternion.copy(q); wrist.position.set(-0.065, -0.05, 0.025); h.add(wrist);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.038, 0.035, 16), sleeve);
  cuff.quaternion.copy(q); cuff.position.set(-0.1, -0.067, 0.035); h.add(cuff);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.04, 0.42, 16), sleeve);
  arm.quaternion.copy(q); arm.position.copy(new THREE.Vector3(-0.1, -0.067, 0.035).addScaledVector(dir, 0.22)); h.add(arm);
  return h;
}

/**
 * Main gauche qui soutient le garde-main d'une arme longue (repère caméra : -Z = avant, garde-main le long de Z,
 * centré à l'origine, de rayon r). Paume dessous, doigts qui remontent sur le flanc droit, pouce à gauche, avant-bras vers l'arrière-gauche.
 */
export function makeSupportHand(r = 0.032) {
  const h = new THREE.Group();
  const glove = new THREE.MeshStandardMaterial({ color: 0x2b2622, roughness: 0.82, metalness: 0.05 });
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x272d36, roughness: 1 });
  const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), glove);
  palm.scale.set(0.03, 0.02, 0.048); palm.position.set(-0.008, -r - 0.012, 0.0); h.add(palm);
  const R = r + 0.008;
  for (let i = 0; i < 4; i++) { // doigts enroulés par-dessous puis sur le flanc droit
    const z = -0.03 + i * 0.019, pts = [];
    for (let k = 0; k <= 4; k++) { const a = -Math.PI / 2 - 0.25 + k * (Math.PI * 0.55 / 4); pts.push([Math.cos(a) * R + 0.004, Math.sin(a) * R, z]); }
    h.add(tube(pts, 0.0085 - i * 0.0006, glove));
  }
  h.add(tube([[-0.02, -r - 0.004, 0.03], [-R - 0.004, -0.006, 0.0], [-R, 0.006, -0.035]], 0.0095, glove)); // pouce
  const dir = new THREE.Vector3(-0.55, -0.55, 0.62).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.03, 0.07, 14), glove);
  wrist.quaternion.copy(q); wrist.position.set(-0.02, -r - 0.03, 0.035); h.add(wrist);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.42, 16), sleeve);
  arm.quaternion.copy(q); arm.position.copy(new THREE.Vector3(-0.02, -r - 0.03, 0.035).addScaledVector(dir, 0.24)); h.add(arm);
  return h;
}
