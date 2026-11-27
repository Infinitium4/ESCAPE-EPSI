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

export function wallTexture() {
  return tex(256, 384, (g, w, h) => {
    // papier peint rayé fané
    g.fillStyle = '#6e5b47'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) { g.fillStyle = 'rgba(40,28,20,0.35)'; g.fillRect(x, 0, 14, h); }
    for (let y = 8; y < h * 0.7; y += 48) for (let x = 16; x < w; x += 32) {
      g.fillStyle = 'rgba(190,160,110,0.18)';
      g.beginPath(); g.moveTo(x, y - 7); g.lineTo(x + 5, y); g.lineTo(x, y + 7); g.lineTo(x - 5, y); g.fill();
    }
    // lambris bois en bas
    const wy = h * 0.68;
    g.fillStyle = '#3a2a1e'; g.fillRect(0, wy, w, h - wy);
    for (let x = 0; x < w; x += 42) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, wy, 2, h - wy); }
    g.fillStyle = '#251a12'; g.fillRect(0, wy - 5, w, 7);
    // salissures : humidité en haut, crasse en bas
    let gr = g.createLinearGradient(0, 0, 0, h * 0.25);
    gr.addColorStop(0, 'rgba(10,8,5,0.55)'); gr.addColorStop(1, 'rgba(10,8,5,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h * 0.25);
    gr = g.createLinearGradient(0, h * 0.85, 0, h);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.5)');
    g.fillStyle = gr; g.fillRect(0, h * 0.85, w, h * 0.15);
    for (let i = 0; i < 5; i++) {
      const x = Math.random() * w, y = Math.random() * h * 0.6, r = 20 + Math.random() * 40;
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, 'rgba(20,12,6,0.28)'); rg.addColorStop(1, 'rgba(20,12,6,0)');
      g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    speckle(g, w, h, 1400);
  });
}

export function floorTexture(rx, ry) {
  return tex(256, 256, (g, w, h) => {
    g.fillStyle = '#2a1d14'; g.fillRect(0, 0, w, h);
    const ph = 32;
    for (let row = 0; row < h / ph; row++) {
      let x = -((row * 53) % 90);
      while (x < w) {
        const len = 90 + Math.random() * 80;
        const l = 22 + Math.random() * 10;
        g.fillStyle = `hsl(${24 + Math.random() * 8},${34 + Math.random() * 10}%,${l}%)`;
        g.fillRect(x + 1, row * ph + 1, len - 2, ph - 2);
        for (let k = 0; k < 6; k++) {
          g.strokeStyle = 'rgba(0,0,0,0.12)'; g.beginPath();
          const yy = row * ph + 4 + Math.random() * (ph - 8);
          g.moveTo(x + 2, yy); g.lineTo(x + len - 2, yy + (Math.random() - 0.5) * 3); g.stroke();
        }
        x += len;
      }
    }
    speckle(g, w, h, 900, 0.1);
  }, rx, ry);
}

export function ceilingTexture(rx, ry) {
  return tex(128, 128, (g, w, h) => {
    g.fillStyle = '#4a443e'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 500, 0.12);
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.strokeRect(0, 0, w, h);
  }, rx, ry);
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
