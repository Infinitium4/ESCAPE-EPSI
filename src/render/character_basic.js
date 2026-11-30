// Personnage d'un joueur, construit à partir de son apparence (src/sim/skins.js).
// Pieds en y = 0, regard vers -Z. Retourne { root, body, head } : body s'anime (marche, accroupi, à terre).
import * as THREE from 'three';
import { normSkin } from '../sim/skins.js';

const HS = [0.93, 1, 1.07], WS = [0.86, 1, 1.2];
const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;
const shade = (c, k) => { const col = new THREE.Color(c); col.multiplyScalar(k); return col; };

/** Motif du haut : texture enroulée autour du torse (u = 0.5 : devant). */
function topTexture(s) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const x = c.getContext('2d'), a = hex(s.topColor), b = hex(s.top2Color);
  x.fillStyle = a; x.fillRect(0, 0, 256, 128);
  x.fillStyle = b; x.strokeStyle = b;
  switch (s.pattern) {
    case 1: for (let y = 6; y < 128; y += 22) x.fillRect(0, y, 256, 9); break; // rayures
    case 2: { // logo : œil dans un triangle, devant
      x.lineWidth = 5; x.beginPath(); x.moveTo(128, 30); x.lineTo(158, 90); x.lineTo(98, 90); x.closePath(); x.stroke();
      x.beginPath(); x.ellipse(128, 70, 13, 8, 0, 0, Math.PI * 2); x.fill(); x.fillStyle = a; x.beginPath(); x.arc(128, 70, 4, 0, Math.PI * 2); x.fill();
      break;
    }
    case 3: { // numéro devant (petit) et dans le dos (grand)
      x.font = 'bold 34px Impact, Arial Black, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(String(s.number), 128, 52);
      x.font = 'bold 70px Impact, Arial Black, sans-serif';
      x.fillText(String(s.number), 0, 68); x.fillText(String(s.number), 256, 68);
      break;
    }
    case 4: x.fillRect(58, 0, 12, 128); x.fillRect(186, 0, 12, 128); x.fillRect(74, 0, 5, 128); x.fillRect(177, 0, 5, 128); break; // bandes sur les côtés
    case 5: for (let i = 0; i < 26; i++) { x.globalAlpha = 0.5 + Math.random() * 0.5; x.beginPath(); x.arc(Math.random() * 256, Math.random() * 128, 2 + Math.random() * 9, 0, Math.PI * 2); x.fill(); } x.globalAlpha = 1; break;
    default: break;
  }
  if (s.top === 2) { x.fillStyle = b; x.fillRect(126, 0, 4, 128); } // fermeture éclair de la veste
  if (s.top === 3) { x.fillStyle = b; for (let y = 20; y < 120; y += 22) { x.beginPath(); x.arc(128, y, 3, 0, Math.PI * 2); x.fill(); } } // boutons de chemise
  if (s.top === 1) { x.fillStyle = hex(shade(s.topColor, 0.75).getHex()); x.fillRect(100, 78, 56, 36); } // poche kangourou
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildBasicCharacter(skin) {
  const s = normSkin(skin);
  const mats = [];
  const std = (color, roughness = 0.85, extra = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness, ...extra }); mats.push(m); return m; };
  const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; return m; };
  const root = new THREE.Group(), body = new THREE.Group(), trunk = new THREE.Group();
  root.add(body); body.add(trunk);
  const hs = HS[s.height], ws = WS[s.build];
  trunk.scale.set(ws, hs, ws);

  const skinM = std(s.tone, 0.75), topM = std(s.topColor), top2M = std(s.top2Color), legsM = std(s.legsColor, 0.9), shoeM = std(s.shoes, 0.6);
  const hairM = std(s.hairColor, 0.95), hatM = std(s.hatColor, 0.8);

  // --- jambes et chaussures ---
  const legR = s.legs === 1 ? 0.085 : 0.075;
  for (const sx of [-1, 1]) {
    const x = sx * 0.095;
    if (s.legs === 2) { // short : haut de la jambe en tissu, bas en peau
      trunk.add(mesh(new THREE.CylinderGeometry(0.085, 0.08, 0.32, 10), legsM, x, 0.66));
      trunk.add(mesh(new THREE.CylinderGeometry(0.06, 0.055, 0.46, 10), skinM, x, 0.27));
    } else if (s.legs === 3) { // jupe : jambes en peau (collants foncés)
      trunk.add(mesh(new THREE.CylinderGeometry(0.062, 0.055, 0.78, 10), std(shade(s.legsColor, 0.35)), x, 0.43));
    } else {
      trunk.add(mesh(new THREE.CylinderGeometry(legR, legR * 0.9, 0.78, 10), legsM, x, 0.43));
      if (s.legs === 1) trunk.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 10), top2M, x, 0.08)); // revers du jogging
    }
    const shoe = mesh(new THREE.BoxGeometry(0.11, 0.08, 0.26), shoeM, x, 0.04, -0.03);
    trunk.add(shoe);
    trunk.add(mesh(new THREE.BoxGeometry(0.112, 0.02, 0.262), std(0xe8e6e0, 0.7), x, 0.01, -0.03)); // semelle
  }
  if (s.legs === 3) trunk.add(mesh(new THREE.CylinderGeometry(0.19, 0.27, 0.36, 14), legsM, 0, 0.66));

  // --- torse ---
  const torso = mesh(new THREE.CylinderGeometry(0.2, 0.175, 0.62, 16), new THREE.MeshStandardMaterial({ map: topTexture(s), roughness: 0.85 }), 0, 1.11);
  mats.push(torso.material);
  trunk.add(torso);
  trunk.add(mesh(new THREE.CylinderGeometry(0.185, 0.2, 0.08, 16), legsM, 0, 0.8)); // ceinture
  if (s.top === 5) trunk.add(mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.42, 16, 1, true), topM, 0, 0.6)); // blouse longue
  if (s.top === 5) trunk.children[trunk.children.length - 1].material.side = THREE.DoubleSide;
  if (s.top === 1) { // capuche baissée dans le dos
    const hood = mesh(new THREE.TorusGeometry(0.11, 0.045, 8, 14, Math.PI), topM, 0, 1.43, 0.11);
    hood.rotation.set(-0.3, 0, Math.PI); trunk.add(hood);
  }
  if (s.top === 2 || s.top === 3 || s.top === 5) { // col
    const col = mesh(new THREE.TorusGeometry(0.085, 0.022, 6, 14), s.top === 2 ? topM : top2M, 0, 1.43, 0);
    col.rotation.x = Math.PI / 2; trunk.add(col);
  }
  trunk.add(mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 10), skinM, 0, 1.47)); // cou

  // --- bras ---
  const short = s.top === 0, bare = s.top === 4;
  for (const sx of [-1, 1]) {
    const arm = new THREE.Group(); arm.position.set(sx * 0.255, 1.38, -0.01); arm.rotation.z = sx * 0.1;
    arm.add(mesh(new THREE.CylinderGeometry(0.058, 0.052, 0.3, 8), bare ? skinM : topM, 0, -0.15));
    arm.add(mesh(new THREE.CylinderGeometry(0.05, 0.044, 0.3, 8), bare || short ? skinM : topM, 0, -0.44));
    if (short) arm.add(mesh(new THREE.CylinderGeometry(0.062, 0.06, 0.06, 8), topM, 0, -0.27)); // manche courte
    arm.add(mesh(new THREE.SphereGeometry(0.05, 8, 6), skinM, 0, -0.62));
    trunk.add(arm);
  }

  // --- sac ---
  const bagM = std(s.bagColor, 0.75);
  if (s.bag === 1) {
    trunk.add(mesh(new THREE.BoxGeometry(0.3, 0.36, 0.14), bagM, 0, 1.12, 0.22));
    trunk.add(mesh(new THREE.BoxGeometry(0.24, 0.14, 0.05), std(shade(s.bagColor, 0.8)), 0, 1.0, 0.31));
    for (const sx of [-1, 1]) trunk.add(mesh(new THREE.BoxGeometry(0.04, 0.5, 0.02), bagM, sx * 0.11, 1.15, -0.17));
  } else if (s.bag === 2) {
    const strap = mesh(new THREE.BoxGeometry(0.04, 0.75, 0.02), bagM, 0, 1.12, -0.19); strap.rotation.z = 0.75; trunk.add(strap);
    trunk.add(mesh(new THREE.BoxGeometry(0.22, 0.17, 0.08), bagM, 0.2, 0.86, -0.04));
  }

  // --- tête (pas déformée par la carrure) ---
  const head = new THREE.Group(); head.position.y = 1.6 * hs; body.add(head);
  head.add(mesh(new THREE.SphereGeometry(0.13, 18, 14), skinM));
  for (const sx of [-1, 1]) {
    head.add(mesh(new THREE.SphereGeometry(0.016, 6, 5), std(0x0b0b0b, 0.3), sx * 0.045, 0.015, -0.118)); // yeux
    head.add(mesh(new THREE.SphereGeometry(0.03, 8, 6), skinM, sx * 0.128, 0, 0)); // oreilles
  }
  { const _m = mesh(new THREE.ConeGeometry(0.018, 0.04, 6), skinM, 0, -0.012, -0.135); _m.rotation.x = -Math.PI / 2; head.add(_m); } // nez

  const covered = [1, 2, 3, 4, 5].includes(s.hat); // la coiffe cache le dessus des cheveux
  const cap = (r, tl, rx = 0.32) => { // rx > 0 : le bord avant remonte (front dégagé), l'arrière descend sur la nuque
    const m = mesh(new THREE.SphereGeometry(r, 18, 10, 0, Math.PI * 2, 0, tl), hairM); m.rotation.x = rx; return m; };
  if (s.hair !== 8) {
    if (!covered || s.hair === 7) {
      if (s.hair === 0) head.add(cap(0.1325, Math.PI * 0.5));
      else if (s.hair === 6) { head.add(cap(0.1325, Math.PI * 0.48)); head.add(mesh(new THREE.BoxGeometry(0.035, 0.1, 0.26), hairM, 0, 0.13, 0.01)); }
      else if (s.hair === 7 && !covered) head.add(mesh(new THREE.SphereGeometry(0.19, 16, 12), hairM, 0, 0.06, 0.03));
      else head.add(cap(0.139, Math.PI * 0.5));
    }
    if (s.hair === 2) head.add(mesh(new THREE.BoxGeometry(0.25, 0.17, 0.08), hairM, 0, -0.04, 0.09));
    if (s.hair === 3) { head.add(mesh(new THREE.BoxGeometry(0.26, 0.42, 0.06), hairM, 0, -0.14, 0.1)); for (const sx of [-1, 1]) head.add(mesh(new THREE.BoxGeometry(0.04, 0.3, 0.1), hairM, sx * 0.12, -0.1, 0.01)); }
    if (s.hair === 4) { const p = mesh(new THREE.ConeGeometry(0.045, 0.3, 8), hairM, 0, -0.06, 0.19); p.rotation.x = -2.6; head.add(p); }
    if (s.hair === 5) head.add(mesh(new THREE.SphereGeometry(0.065, 10, 8), hairM, 0, 0.11, 0.08));
  }
  // barbe
  if (s.beard === 1) { const b = mesh(new THREE.SphereGeometry(0.1315, 16, 8, Math.PI * 0.6, Math.PI * 0.8, Math.PI * 0.55, Math.PI * 0.35), std(s.hairColor, 1, { transparent: true, opacity: 0.45 })); b.rotation.y = Math.PI / 2; head.add(b); }
  if (s.beard === 2) { const b = mesh(new THREE.SphereGeometry(0.137, 16, 8, Math.PI * 0.55, Math.PI * 0.9, Math.PI * 0.52, Math.PI * 0.42), hairM); b.rotation.y = Math.PI / 2; head.add(b); }
  if (s.beard === 3) head.add(mesh(new THREE.BoxGeometry(0.07, 0.014, 0.02), hairM, 0, -0.04, -0.126));
  if (s.beard === 4) head.add(mesh(new THREE.BoxGeometry(0.035, 0.05, 0.03), hairM, 0, -0.1, -0.11));

  // couvre-chef
  if (s.hat === 1 || s.hat === 2) {
    const g = new THREE.Group(); if (s.hat === 2) g.rotation.y = Math.PI;
    g.add(mesh(new THREE.SphereGeometry(0.142, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), hatM, 0, 0.02, 0));
    g.add(mesh(new THREE.BoxGeometry(0.2, 0.015, 0.14), hatM, 0, 0.03, -0.17));
    head.add(g);
  } else if (s.hat === 3) {
    const b = mesh(new THREE.SphereGeometry(0.146, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hatM, 0, 0.005, 0); b.scale.y = 1.15; head.add(b);
    { const _m = mesh(new THREE.TorusGeometry(0.14, 0.02, 6, 16), std(shade(s.hatColor, 0.8)), 0, 0.03, 0); _m.rotation.x = Math.PI / 2; head.add(_m); }
    head.add(mesh(new THREE.SphereGeometry(0.045, 8, 6), std(0xe8e6e0, 1), 0, 0.2, 0));
  } else if (s.hat === 4) {
    const h = mesh(new THREE.SphereGeometry(0.19, 16, 12, Math.PI * 0.2, Math.PI * 1.6, 0, Math.PI * 0.75), hatM, 0, 0.01, 0.02);
    h.rotation.y = -Math.PI / 2; h.material = hatM.clone(); h.material.side = THREE.DoubleSide; mats.push(h.material); head.add(h);
  } else if (s.hat === 5) {
    head.add(mesh(new THREE.CylinderGeometry(0.12, 0.145, 0.1, 16), hatM, 0, 0.1, 0));
    head.add(mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.012, 20), hatM, 0, 0.055, 0));
  } else if (s.hat === 6) {
    const band = mesh(new THREE.TorusGeometry(0.15, 0.015, 6, 18, Math.PI), hatM, 0, 0.0, 0); band.rotation.y = Math.PI / 2; head.add(band);
    for (const sx of [-1, 1]) { const cup = mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.045, 12), hatM, sx * 0.145, 0, 0); cup.rotation.z = Math.PI / 2; head.add(cup); }
  } else if (s.hat === 7) {
    { const _m = mesh(new THREE.TorusGeometry(0.133, 0.018, 6, 18), hatM, 0, 0.05, 0); _m.rotation.x = Math.PI / 2 - 0.15; head.add(_m); }
  } else if (s.hat === 8) {
    for (const sx of [-1, 1]) { const h = mesh(new THREE.ConeGeometry(0.03, 0.12, 8), hatM, sx * 0.07, 0.15, -0.02); h.rotation.z = -sx * 0.4; head.add(h); }
  }

  // visage
  const dark = std(0x080808, 0.3), white = std(s.face === 6 ? 0xf6f3ea : 0xe9e4d6, 0.5);
  if (s.face === 1 || s.face === 2) {
    for (const sx of [-1, 1]) {
      if (s.face === 1) head.add(mesh(new THREE.TorusGeometry(0.03, 0.006, 6, 14), dark, sx * 0.047, 0.015, -0.128));
      else head.add(mesh(new THREE.BoxGeometry(0.06, 0.035, 0.01), std(0x050505, 0.1, { metalness: 0.6 }), sx * 0.045, 0.015, -0.13));
    }
    head.add(mesh(new THREE.BoxGeometry(0.03, 0.006, 0.006), dark, 0, 0.02, -0.132));
  } else if (s.face === 3 || s.face === 6) { // masque blanc / crâne
    const m = mesh(new THREE.SphereGeometry(0.142, 16, 12, Math.PI * 0.62, Math.PI * 0.76, Math.PI * 0.16, Math.PI * 0.66), white);
    m.rotation.y = Math.PI / 2; /* calotte centrée sur -Z (le visage) */ m.scale.set(1, 1.05, 1.04); m.material = white.clone(); m.material.side = THREE.DoubleSide; mats.push(m.material); head.add(m);
    for (const sx of [-1, 1]) { const _m = mesh(new THREE.CircleGeometry(s.face === 6 ? 0.03 : 0.02, 10), new THREE.MeshBasicMaterial({ color: 0x050505 }), sx * 0.047, 0.02, -0.149); _m.rotation.y = Math.PI; head.add(_m); }
    if (s.face === 6) { // nez et dents du crâne
      { const _m = mesh(new THREE.CircleGeometry(0.014, 3), new THREE.MeshBasicMaterial({ color: 0x050505 }), 0, -0.025, -0.151); _m.rotation.y = Math.PI; head.add(_m); }
      for (let i = -2; i <= 2; i++) head.add(mesh(new THREE.BoxGeometry(0.008, 0.02, 0.004), dark, i * 0.016, -0.07, -0.138));
    }
  } else if (s.face === 4) { // masque à gaz
    const m = mesh(new THREE.SphereGeometry(0.147, 16, 10, Math.PI * 0.6, Math.PI * 0.8, Math.PI * 0.3, Math.PI * 0.55), std(0x2a2d2a, 0.7));
    m.rotation.y = Math.PI / 2; /* calotte centrée sur -Z (le visage) */ head.add(m);
    const f = mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.07, 10), std(0x55584f, 0.5), 0, -0.065, -0.15); f.rotation.x = Math.PI / 2; head.add(f);
    for (const sx of [-1, 1]) { const _m = mesh(new THREE.CircleGeometry(0.03, 12), std(0x1a2a2a, 0.1, { metalness: 0.5 }), sx * 0.047, 0.02, -0.14); _m.rotation.y = Math.PI; head.add(_m); }
  } else if (s.face === 5) { // bandana
    const b = mesh(new THREE.SphereGeometry(0.139, 16, 8, Math.PI * 0.55, Math.PI * 0.9, Math.PI * 0.5, Math.PI * 0.4), top2M);
    b.rotation.y = Math.PI / 2; head.add(b);
  } else if (s.face === 7) { // cache-œil
    { const _m = mesh(new THREE.CircleGeometry(0.028, 12), dark, 0.047, 0.018, -0.131); _m.rotation.y = Math.PI; head.add(_m); }
    const st = mesh(new THREE.TorusGeometry(0.134, 0.005, 4, 20), dark, 0, 0.03, 0); st.rotation.set(Math.PI / 2, 0.25, 0); head.add(st);
  }

  root.userData.dispose = () => { root.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); for (const m of mats) { if (m.map) m.map.dispose(); m.dispose(); } };
  return { root, body, head, skin: s };
}

/** Barbe, couvre-chef et accessoires de visage, construits autour d'une tête centrée en (0,0,0), regard vers -Z. */
export function addHeadgear(head, s, { std, mesh, hairM, hatM, top2M, mats }) {
  // barbe
  if (s.beard === 1) { const b = mesh(new THREE.SphereGeometry(0.1315, 16, 8, Math.PI * 0.6, Math.PI * 0.8, Math.PI * 0.55, Math.PI * 0.35), std(s.hairColor, 1, { transparent: true, opacity: 0.45 })); b.rotation.y = Math.PI / 2; head.add(b); }
  if (s.beard === 2) { const b = mesh(new THREE.SphereGeometry(0.137, 16, 8, Math.PI * 0.55, Math.PI * 0.9, Math.PI * 0.52, Math.PI * 0.42), hairM); b.rotation.y = Math.PI / 2; head.add(b); }
  if (s.beard === 3) head.add(mesh(new THREE.BoxGeometry(0.07, 0.014, 0.02), hairM, 0, -0.04, -0.126));
  if (s.beard === 4) head.add(mesh(new THREE.BoxGeometry(0.035, 0.05, 0.03), hairM, 0, -0.1, -0.11));

  // couvre-chef
  if (s.hat === 1 || s.hat === 2) {
    const g = new THREE.Group(); if (s.hat === 2) g.rotation.y = Math.PI;
    g.add(mesh(new THREE.SphereGeometry(0.142, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), hatM, 0, 0.02, 0));
    g.add(mesh(new THREE.BoxGeometry(0.2, 0.015, 0.14), hatM, 0, 0.03, -0.17));
    head.add(g);
  } else if (s.hat === 3) {
    const b = mesh(new THREE.SphereGeometry(0.146, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hatM, 0, 0.005, 0); b.scale.y = 1.15; head.add(b);
    { const _m = mesh(new THREE.TorusGeometry(0.14, 0.02, 6, 16), std(shade(s.hatColor, 0.8)), 0, 0.03, 0); _m.rotation.x = Math.PI / 2; head.add(_m); }
    head.add(mesh(new THREE.SphereGeometry(0.045, 8, 6), std(0xe8e6e0, 1), 0, 0.2, 0));
  } else if (s.hat === 4) {
    const h = mesh(new THREE.SphereGeometry(0.19, 16, 12, Math.PI * 0.2, Math.PI * 1.6, 0, Math.PI * 0.75), hatM, 0, 0.01, 0.02);
    h.rotation.y = -Math.PI / 2; h.material = hatM.clone(); h.material.side = THREE.DoubleSide; mats.push(h.material); head.add(h);
  } else if (s.hat === 5) {
    head.add(mesh(new THREE.CylinderGeometry(0.12, 0.145, 0.1, 16), hatM, 0, 0.1, 0));
    head.add(mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.012, 20), hatM, 0, 0.055, 0));
  } else if (s.hat === 6) {
    const band = mesh(new THREE.TorusGeometry(0.15, 0.015, 6, 18, Math.PI), hatM, 0, 0.0, 0); band.rotation.y = Math.PI / 2; head.add(band);
    for (const sx of [-1, 1]) { const cup = mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.045, 12), hatM, sx * 0.145, 0, 0); cup.rotation.z = Math.PI / 2; head.add(cup); }
  } else if (s.hat === 7) {
    { const _m = mesh(new THREE.TorusGeometry(0.133, 0.018, 6, 18), hatM, 0, 0.05, 0); _m.rotation.x = Math.PI / 2 - 0.15; head.add(_m); }
  } else if (s.hat === 8) {
    for (const sx of [-1, 1]) { const h = mesh(new THREE.ConeGeometry(0.03, 0.12, 8), hatM, sx * 0.07, 0.15, -0.02); h.rotation.z = -sx * 0.4; head.add(h); }
  }

  // visage
  const dark = std(0x080808, 0.3), white = std(s.face === 6 ? 0xf6f3ea : 0xe9e4d6, 0.5);
  if (s.face === 1 || s.face === 2) {
    for (const sx of [-1, 1]) {
      if (s.face === 1) head.add(mesh(new THREE.TorusGeometry(0.03, 0.006, 6, 14), dark, sx * 0.047, 0.015, -0.128));
      else head.add(mesh(new THREE.BoxGeometry(0.06, 0.035, 0.01), std(0x050505, 0.1, { metalness: 0.6 }), sx * 0.045, 0.015, -0.13));
    }
    head.add(mesh(new THREE.BoxGeometry(0.03, 0.006, 0.006), dark, 0, 0.02, -0.132));
  } else if (s.face === 3 || s.face === 6) { // masque blanc / crâne
    const m = mesh(new THREE.SphereGeometry(0.142, 16, 12, Math.PI * 0.62, Math.PI * 0.76, Math.PI * 0.16, Math.PI * 0.66), white);
    m.rotation.y = Math.PI / 2; /* calotte centrée sur -Z (le visage) */ m.scale.set(1, 1.05, 1.04); m.material = white.clone(); m.material.side = THREE.DoubleSide; mats.push(m.material); head.add(m);
    for (const sx of [-1, 1]) { const _m = mesh(new THREE.CircleGeometry(s.face === 6 ? 0.03 : 0.02, 10), new THREE.MeshBasicMaterial({ color: 0x050505 }), sx * 0.047, 0.02, -0.149); _m.rotation.y = Math.PI; head.add(_m); }
    if (s.face === 6) { // nez et dents du crâne
      { const _m = mesh(new THREE.CircleGeometry(0.014, 3), new THREE.MeshBasicMaterial({ color: 0x050505 }), 0, -0.025, -0.151); _m.rotation.y = Math.PI; head.add(_m); }
      for (let i = -2; i <= 2; i++) head.add(mesh(new THREE.BoxGeometry(0.008, 0.02, 0.004), dark, i * 0.016, -0.07, -0.138));
    }
  } else if (s.face === 4) { // masque à gaz
    const m = mesh(new THREE.SphereGeometry(0.147, 16, 10, Math.PI * 0.6, Math.PI * 0.8, Math.PI * 0.3, Math.PI * 0.55), std(0x2a2d2a, 0.7));
    m.rotation.y = Math.PI / 2; /* calotte centrée sur -Z (le visage) */ head.add(m);
    const f = mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.07, 10), std(0x55584f, 0.5), 0, -0.065, -0.15); f.rotation.x = Math.PI / 2; head.add(f);
    for (const sx of [-1, 1]) { const _m = mesh(new THREE.CircleGeometry(0.03, 12), std(0x1a2a2a, 0.1, { metalness: 0.5 }), sx * 0.047, 0.02, -0.14); _m.rotation.y = Math.PI; head.add(_m); }
  } else if (s.face === 5) { // bandana
    const b = mesh(new THREE.SphereGeometry(0.139, 16, 8, Math.PI * 0.55, Math.PI * 0.9, Math.PI * 0.5, Math.PI * 0.4), top2M);
    b.rotation.y = Math.PI / 2; head.add(b);
  } else if (s.face === 7) { // cache-œil
    { const _m = mesh(new THREE.CircleGeometry(0.028, 12), dark, 0.047, 0.018, -0.131); _m.rotation.y = Math.PI; head.add(_m); }
    const st = mesh(new THREE.TorusGeometry(0.134, 0.005, 4, 20), dark, 0, 0.03, 0); st.rotation.set(Math.PI / 2, 0.25, 0); head.add(st);
  }

}
