// Textures 100 % procédurales (canvas) : aucun fichier externe, aucune licence à gérer.
import * as THREE from 'three';

function tex(w, h, paint, rx = 1, ry = 1) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  paint(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function speckle(g, w, h, n, a = 0.08) {
  for (let i = 0; i < n; i++) {
    const v = Math.random() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},${Math.random() * a})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}

const cache = new Map();
const memo = (key, fn) => { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); };
// PRNG déterministe : les textures (et fresques inventées) sont identiques d'une partie à l'autre
function rng32(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Mur de couloir d'école : peinture blanche + soubassement gris perforé. */
export function wallTexture() {
  return memo('wall', () => tex(256, 384, (g, w, h) => {
    g.fillStyle = '#aeb0ab'; g.fillRect(0, 0, w, h); // peinture blanc cassé, jaunie
    const wy = h * 0.60;
    g.fillStyle = '#7d8286'; g.fillRect(0, wy, w, h - wy);
    // tôle perforée : grille de petits trous
    for (let y = wy + 10; y < h - 14; y += 9) for (let x = ((y / 9) % 2) * 4.5; x < w; x += 9) {
      g.fillStyle = 'rgba(25,28,32,0.55)'; g.beginPath(); g.arc(x + 3, y, 1.9, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x + 2, y + 1.5, 2, 1);
    }
    g.fillStyle = '#5f6468'; g.fillRect(0, wy - 3, w, 5);            // moulure haute du soubassement
    g.fillStyle = '#3d4044'; g.fillRect(0, h - 12, w, 12);            // plinthe
    // salissures et traces
    let gr = g.createLinearGradient(0, 0, 0, h * 0.22);
    gr.addColorStop(0, 'rgba(20,24,30,0.45)'); gr.addColorStop(1, 'rgba(20,24,30,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h * 0.22);
    const R = rng32(7);
    for (let i = 0; i < 7; i++) {
      const x = R() * w, y = R() * h * 0.55, r = 14 + R() * 34;
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, 'rgba(40,44,48,0.22)'); rg.addColorStop(1, 'rgba(40,44,48,0)');
      g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 4; i++) { // coulures
      const x = R() * w; g.fillStyle = 'rgba(30,34,36,0.18)'; g.fillRect(x, 0, 1.5 + R() * 2, 30 + R() * 90);
    }
    speckle(g, w, h, 1200);
  }));
}

/** Sol en lino gris. */
export function floorTexture(rx, ry) {
  return memo(`floor${rx}x${ry}`, () => tex(256, 256, (g, w, h) => {
    g.fillStyle = '#6f7377'; g.fillRect(0, 0, w, h);
    const R = rng32(11);
    for (let i = 0; i < 60; i++) {
      const x = R() * w, y = R() * h, r = 12 + R() * 40, v = R() < 0.5 ? 255 : 0;
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, `rgba(${v},${v},${v},0.06)`); rg.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 18; i++) { // traces de semelles
      g.strokeStyle = 'rgba(20,20,24,0.10)'; g.lineWidth = 2 + R() * 2; g.beginPath();
      const x = R() * w, y = R() * h; g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 60, y + (R() - 0.5) * 60); g.stroke();
    }
    g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 2; g.strokeRect(0, 0, w, h); // joint de dalle
    speckle(g, w, h, 900, 0.1);
  }, rx, ry));
}

/** Plafond à dalles suspendues perforées. */
export function ceilingTexture(rx, ry) {
  return memo(`ceil${rx}x${ry}`, () => tex(128, 128, (g, w, h) => {
    g.fillStyle = '#8d9094'; g.fillRect(0, 0, w, h);
    const R = rng32(3);
    for (let i = 0; i < 260; i++) { g.fillStyle = 'rgba(30,32,36,0.28)'; g.fillRect(R() * w, R() * h, 1.5, 1.5); }
    g.strokeStyle = 'rgba(20,22,26,0.55)'; g.lineWidth = 2;
    g.strokeRect(0, 0, w, h); g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    speckle(g, w, h, 300, 0.1);
  }, rx, ry));
}

/** Façade vitrée de nuit : ciel bleu nuit, bâtiments en face, brise-soleil horizontal. */
export function glassTexture() {
  return memo('glass', () => tex(256, 384, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#0a1020'); gr.addColorStop(0.7, '#17233a'); gr.addColorStop(1, '#202c3e');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const R = rng32(21);
    for (let i = 0; i < 26; i++) { // fenêtres allumées des immeubles d'en face
      g.fillStyle = `rgba(255,${200 + R() * 40 | 0},${120 + R() * 60 | 0},${0.35 + R() * 0.4})`;
      g.fillRect(8 + R() * (w - 22), h * 0.4 + R() * h * 0.45, 5, 7);
    }
    g.fillStyle = 'rgba(8,10,16,0.55)'; // silhouette d'immeuble
    g.fillRect(0, h * 0.35, w * 0.45, h * 0.65); g.fillRect(w * 0.55, h * 0.5, w * 0.45, h * 0.5);
    for (let y = 18; y < h; y += 22) { // lames métalliques
      g.fillStyle = '#4b5159'; g.fillRect(0, y, w, 7);
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, y, w, 1.5);
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, y + 7, w, 3);
    }
    g.fillStyle = '#2a2e33'; g.fillRect(0, 0, 10, h); g.fillRect(w - 10, 0, 10, h); // montants
    g.fillRect(0, 0, w, 10); g.fillRect(0, h - 26, w, 26);
  }));
}

/** Fresque INVENTÉE (formes anguleuses colorées + gros traits noirs), pas une copie des vraies fresques. */
export function muralTexture(seed) {
  return memo(`mural${seed}`, () => tex(512, 288, (g, w, h) => {
    const R = rng32(seed * 977 + 13);
    const pals = [['#27b3c1', '#ef4f8a', '#f6c515', '#e8402a', '#f1f1ee'], ['#f2a1c0', '#2f6f9f', '#f4d35e', '#6bbf8a', '#fff6e8'], ['#e8402a', '#1d8f86', '#ffc233', '#8a5cc2', '#f4f0e6']];
    const pal = pals[seed % pals.length];
    g.fillStyle = pal[seed % 2 ? 4 : 0]; g.fillRect(0, 0, w, h);
    g.lineJoin = 'round';
    for (let i = 0; i < 46; i++) {
      const cx = R() * w, cy = R() * h, n = 3 + (R() * 3 | 0), r = 20 + R() * 70;
      g.beginPath();
      for (let k = 0; k < n; k++) { const a = (k / n) * 6.283 + R(), rr = r * (0.5 + R()); g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.8); }
      g.closePath(); g.fillStyle = pal[(R() * pal.length) | 0]; g.fill();
      g.lineWidth = 3 + R() * 5; g.strokeStyle = '#0c0c10'; g.stroke();
    }
    for (let i = 0; i < 16; i++) { // zigzags noirs
      g.beginPath(); let x = R() * w, y = R() * h; g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (R() - 0.5) * 90; y += (R() - 0.5) * 60; g.lineTo(x, y); }
      g.lineWidth = 3 + R() * 4; g.strokeStyle = '#0c0c10'; g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 500, 0.1);
  }));
}

/** Panneau "sortie de secours" (vert, bonhomme qui court). */
export function exitSignTexture() {
  return memo('exitSign', () => tex(128, 64, (g, w, h) => {
    g.fillStyle = '#0a8a3c'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#d8ffe6'; g.lineWidth = 3; g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(34, 18, 6, 0, 7); g.fill();                         // tête
    g.lineWidth = 5; g.lineCap = 'round'; g.strokeStyle = '#fff';
    g.beginPath(); g.moveTo(34, 26); g.lineTo(28, 42); g.lineTo(18, 50); g.moveTo(34, 28); g.lineTo(44, 36); g.moveTo(28, 42); g.lineTo(36, 54); g.stroke();
    g.beginPath(); g.moveTo(66, 32); g.lineTo(112, 32); g.moveTo(98, 20); g.lineTo(112, 32); g.lineTo(98, 44); g.stroke(); // flèche
  }));
}

/** Plaque de porte (nom de la salle), comme les plaques de l'école. */
export function plaqueTexture(text) {
  return memo(`plaque${text}`, () => tex(256, 80, (g, w, h) => {
    g.fillStyle = '#d6dadc'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#6a7076'; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4);
    g.fillStyle = '#1d2024'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let fs = 38; g.font = `bold ${fs}px sans-serif`;
    while (g.measureText(text).width > w - 24 && fs > 14) { fs -= 2; g.font = `bold ${fs}px sans-serif`; }
    g.fillText(text, w / 2, h / 2 + 2);
  }));
}

/** Plaque d'escalier : "↑ NIVEAU n" / "↓ NIVEAU n". */
export function stairLabelTexture(text) {
  return memo(`stair${text}`, () => tex(256, 64, (g, w, h) => {
    g.fillStyle = '#16181c'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#8a9099'; g.lineWidth = 3; g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = '#e9edf0'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 2);
  }));
}

export function woodTexture() {
  return tex(128, 256, (g, w, h) => {
    g.fillStyle = '#4b3220'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) {
      g.fillStyle = `hsl(25,${35 + Math.random() * 10}%,${19 + Math.random() * 6}%)`;
      g.fillRect(x + 1, 0, 30, h);
      g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(x, 0, 2, h);
    }
    for (let i = 0; i < 40; i++) {
      g.strokeStyle = 'rgba(0,0,0,0.12)'; g.beginPath();
      const x = Math.random() * w; g.moveTo(x, 0); g.lineTo(x + (Math.random() - 0.5) * 6, h); g.stroke();
    }
    speckle(g, w, h, 300);
  });
}

export function noiseTexture() {
  return tex(64, 64, (g, w, h) => { g.fillStyle = '#888'; g.fillRect(0, 0, w, h); speckle(g, w, h, 600, 0.4); });
}

