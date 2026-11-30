// Pistolet semi-auto détaillé : culasse acier brossé qui recule au tir, carcasse polymère picotée,
// canon + compensateur doré, mire tritium, gâchette dorée. Le canon pointe vers -Z (repère caméra).
// userData : slide (groupe qui recule), muzzle / eject (repères), pour l'animation côté viewmodel.
import * as THREE from 'three';

function noiseTex(size, fn, repeat = 1) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d'), img = x.createImageData(size, size);
  for (let i = 0; i < size * size; i++) { const v = fn(i % size, (i / size) | 0); img.data.set([v, v, v, 255], i * 4); }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  return t;
}
let TEX = null;
function textures() {
  if (TEX) return TEX;
  TEX = {
    stipple: noiseTex(128, () => 90 + Math.random() * 165, 3),            // poignée picotée
    brushed: noiseTex(128, (x) => 150 + ((Math.sin(x * 0.9) + Math.random()) * 40) | 0, 2), // acier brossé
  };
  return TEX;
}

function profile(path, depth, bevel) {
  const s = new THREE.Shape();
  path.forEach((p, i) => {
    if (p.length === 2) { if (i === 0) s.moveTo(p[0], p[1]); else s.lineTo(p[0], p[1]); }
    else s.quadraticCurveTo(p[0], p[1], p[2], p[3]);
  });
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 10 });
  g.translate(0, 0, -depth / 2);
  return g;
}
const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; };

export function makePistol({ withHand = false } = {}) {
  const T = textures();
  const root = new THREE.Group(), g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.5, metalness: 0.7, roughnessMap: T.brushed, bumpMap: T.stipple, bumpScale: 0.25 }); // phosphaté noir mat
  const blued = new THREE.MeshStandardMaterial({ color: 0x20242b, roughness: 0.4, metalness: 0.9 });
  const poly = new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.85, metalness: 0.05, bumpMap: T.stipple, bumpScale: 1.4 });
  const gold = new THREE.MeshStandardMaterial({ color: 0x30343b, roughness: 0.45, metalness: 0.8 }); // pièces d'acier sombre (gâchette, boutons)
  const black = new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.7 });
  const glow = (c) => new THREE.MeshStandardMaterial({ color: 0xe9e9e4, emissive: 0xe9e9e4, emissiveIntensity: 0.35 }); // points blancs de la mire

  // --- carcasse (fixe) : dessus de chargeur, pontet courbe, poignée inclinée, beavertail
  const frame = new THREE.Mesh(profile([
    [-0.05, 0.024], [0.0, 0.024], [0.145, 0.024], [0.145, 0.006], [0.098, 0.006],
    [0.098, -0.018, 0.088, -0.03], [0.07, -0.034], [0.05, -0.034, 0.047, -0.02], [0.047, -0.012],
    [0.040, -0.118], [-0.018, -0.118], [-0.03, -0.02], [-0.052, 0.016, -0.05, 0.024],
  ], 0.024, 0.0025), poly);
  g.add(frame);
  g.add(box(0.062, 0.008, 0.03, blued, 0.011, -0.122, 0)); // talon de chargeur
  const trig = new THREE.Mesh(profile([[0, 0.012], [0.008, 0.012], [0.006, -0.02], [-0.001, -0.02]], 0.008, 0.001), gold);
  trig.position.set(0.075, 0.0, 0); trig.rotation.z = 0.2; g.add(trig);
  g.add(box(0.012, 0.012, 0.004, gold, 0.03, -0.004, 0.0135)); // bouton de chargeur
  // rail bas
  g.add(box(0.04, 0.005, 0.02, blued, 0.1, 0.0025, 0));

  // --- culasse (mobile)
  const slideG = new THREE.Group();
  const slide = new THREE.Mesh(profile([
    [-0.048, 0.025], [-0.048, 0.052, -0.04, 0.059], [0.125, 0.059], [0.148, 0.059, 0.152, 0.048], [0.152, 0.025],
  ], 0.025, 0.0035), steel);
  slideG.add(slide);
  for (let i = 0; i < 7; i++) for (const x0 of [-0.04, 0.1]) { // rainures avant / arrière
    for (const s of [-1, 1]) slideG.add(box(0.0035, 0.03, 0.002, black, x0 + i * 0.0075, 0.043, s * 0.0132));
  }
  for (const s of [-1, 1]) {
    slideG.add(box(0.05, 0.015, 0.002, black, 0.058, 0.048, s * 0.0132)); // fenêtre d'éjection
  }
  // mire : guidon + hausse tritium
  slideG.add(box(0.006, 0.01, 0.006, black, 0.138, 0.066, 0));
  const dotF = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 8, 8), glow(0x55ff77)); dotF.position.set(0.138, 0.0715, 0); slideG.add(dotF);
  for (const s of [-1, 1]) {
    slideG.add(box(0.008, 0.009, 0.006, black, -0.04, 0.0645, s * 0.0085));
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.002, 8, 8), glow(0x55ff77)); d.position.set(-0.0365, 0.0655, s * 0.0085); slideG.add(d);
  }
  g.add(slideG);

  // --- canon + compensateur doré (dépasse de la culasse, fixe)
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.014, 20), blued);
  barrel.rotation.z = Math.PI / 2; barrel.position.set(0.154, 0.039, 0); g.add(barrel);
  const bore = new THREE.Mesh(new THREE.CircleGeometry(0.0065, 16), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  bore.rotation.y = Math.PI / 2; bore.position.set(0.1615, 0.039, 0); g.add(bore);

  const muzzle = new THREE.Object3D(); muzzle.position.set(0.165, 0.039, 0); g.add(muzzle);
  const eject = new THREE.Object3D(); eject.position.set(0.058, 0.05, 0.0135); g.add(eject);
  g.rotation.y = Math.PI / 2; // +X (avant) -> -Z

  if (withHand) addHand(g);
  root.add(g);
  root.userData = { slide: slideG, muzzle, eject, gun: g };
  return root;
}

/** Main droite gantée (gant tactique noir en tissu), avant-bras et manche de veste. */
function addHand(g) {
  const T = textures();
  const skin = new THREE.MeshStandardMaterial({ color: 0x1a1b1f, roughness: 0.95, bumpMap: T.stipple, bumpScale: 0.9 });
  const pad = new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.6 });
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x23272a, roughness: 0.97, bumpMap: T.stipple, bumpScale: 0.5 });
  const strap = new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.9 });
  const cap = (r, l, mat = skin) => new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 5, 10), mat);
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 12), skin);
  palm.scale.set(0.8, 1.35, 0.58); palm.position.set(-0.012, -0.06, 0.03); g.add(palm);
  for (let i = 0; i < 4; i++) {
    const y = -0.035 - i * 0.0215, r = 0.0112 - i * 0.0007;
    const prox = cap(r, 0.03); prox.rotation.x = Math.PI / 2; prox.position.set(0.044, y, 0.02); g.add(prox);
    const mid = cap(r * 0.95, 0.02); mid.position.set(0.058, y, -0.002); mid.rotation.x = Math.PI / 2 + 0.6; g.add(mid);
  }
  const thumb = cap(0.0135, 0.04); thumb.rotation.z = Math.PI / 2 - 0.1; thumb.position.set(0.026, -0.008, -0.019); g.add(thumb);
  const index = cap(0.0105, 0.045); index.rotation.z = Math.PI / 2; index.position.set(0.088, 0.0, 0.02); g.add(index);
  const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 0.032), pad); knuckle.position.set(0.0, 0.002, 0.04); knuckle.rotation.z = -0.12; g.add(knuckle);
  const wrist = cap(0.029, 0.06, skin); wrist.rotation.z = Math.PI / 2 - 0.25; wrist.position.set(-0.06, -0.05, 0.04); g.add(wrist);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.022, 18), strap); band.rotation.z = Math.PI / 2 - 0.25; band.position.set(-0.092, -0.057, 0.042); g.add(band);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.05, 0.42, 18), sleeve);
  arm.rotation.z = Math.PI / 2 - 0.3; arm.position.set(-0.29, -0.1, 0.055); g.add(arm);
}
