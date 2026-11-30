// Atelier de personnage (menu « Apparence ») : aperçu 3D qui tourne (glisser pour le faire pivoter) + options par onglets.
import * as THREE from 'three';
import { OPT, PALETTE, DEFAULT_SKIN, normSkin, randomSkin } from '../sim/skins.js';
import { buildCharacter, studentsReady } from './character.js';

const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;

// onglets : [titre, focus caméra ('tete' | 'corps'), lignes]
// ligne : ['choix', libellé, clé, liste] | ['couleur', libellé, clé, palette] | ['nombre', libellé, clé, min, max, visible?]
const TABS = [
  ['Corps', 'corps', [['couleur', 'Peau', 'tone', PALETTE.tone], ['choix', 'Taille', 'height', OPT.height], ['choix', 'Carrure', 'build', OPT.build]]],
  ['Tête', 'tete', [['choix', 'Coiffure', 'hair', OPT.hair], ['couleur', 'Couleur des cheveux', 'hairColor', PALETTE.hair], ['choix', 'Barbe', 'beard', OPT.beard], ['choix', 'Visage', 'face', OPT.face]]],
  ['Couvre-chef', 'tete', [['choix', 'Couvre-chef', 'hat', OPT.hat], ['couleur', 'Couleur', 'hatColor', PALETTE.cloth]]],
  ['Haut', 'buste', [['choix', 'Vêtement', 'top', OPT.top], ['couleur', 'Couleur', 'topColor', PALETTE.cloth], ['choix', 'Motif', 'pattern', OPT.pattern],
    ['couleur', 'Couleur du motif', 'top2Color', PALETTE.cloth], ['nombre', 'Numéro', 'number', 0, 99, (s) => s.pattern === 3]]],
  ['Bas', 'corps', [['choix', 'Bas', 'legs', OPT.legs], ['couleur', 'Couleur', 'legsColor', PALETTE.cloth], ['couleur', 'Chaussures', 'shoes', PALETTE.cloth]]],
  ['Accessoires', 'corps', [['choix', 'Sac', 'bag', OPT.bag], ['couleur', 'Couleur du sac', 'bagColor', PALETTE.cloth], ['couleur', 'Lampe torche', 'lamp', PALETTE.lamp]]],
];
const FOCUS = { corps: { y: 1.0, d: 3.9, ty: 0.95 }, buste: { y: 1.25, d: 1.9, ty: 1.15 }, tete: { y: 1.62, d: 0.95, ty: 1.6 } };

export class SkinEditor {
  /** @param panel élément qui doit être ouvert pour que l'aperçu tourne ; onChange(skin) à chaque modification */
  constructor({ canvas, tabs, body, panel, randBtn, resetBtn }, skin, onChange) {
    this.skin = normSkin(skin); this.onChange = onChange; this.panel = panel;
    this.tabsEl = tabs; this.bodyEl = body; this.tab = 0;
    // aperçu : petit rendu WebGL séparé, fond transparent
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(32, 1, 0.05, 30);
    this.scene.add(new THREE.HemisphereLight(0x9aa6c0, 0x1a1210, 0.9));
    const key = new THREE.SpotLight(0xffe6c8, 55, 12, 0.7, 0.6, 1.6); key.position.set(-1.6, 3, -2.6); key.castShadow = true; this.scene.add(key, key.target);
    const rim = new THREE.PointLight(0xc21d14, 5, 6, 1.6); rim.position.set(1.2, 1.8, 1.6); this.scene.add(rim);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(0.9, 40), new THREE.MeshStandardMaterial({ color: 0x120d0c, roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; this.scene.add(floor);
    this.pivot = new THREE.Group(); this.scene.add(this.pivot);
    this.rot = -0.5; this.vel = 0.25; this.drag = null; this.camY = 1; this.camD = 3; this.camTY = 0.9;
    canvas.addEventListener('pointerdown', (e) => { this.drag = e.clientX; this.vel = 0; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => { if (this.drag !== null) { const d = (e.clientX - this.drag) * 0.012; this.rot += d; this.vel = d * 30; this.drag = e.clientX; } });
    canvas.addEventListener('pointerup', () => { this.drag = null; });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = Math.max(0.6, Math.min(1.5, (this.zoom || 1) + Math.sign(e.deltaY) * 0.08)); }, { passive: false });
    randBtn.onclick = () => this.set(randomSkin());
    resetBtn.onclick = () => this.set({ ...DEFAULT_SKIN });
    this.rebuild(); this.renderTabs(); this.renderBody();
    studentsReady.then(() => this.rebuild()); // le modèle 3D réaliste remplace le personnage simple dès qu'il est chargé
    this.last = performance.now();
    const loop = (now) => { requestAnimationFrame(loop); this.frame(Math.min(0.05, (now - this.last) / 1000)); this.last = now; };
    requestAnimationFrame(loop);
  }

  set(s) { this.skin = normSkin(s); this.rebuild(); this.renderBody(); this.onChange(this.skin); }
  update(k, v) { this.skin = normSkin({ ...this.skin, [k]: v }); this.rebuild(); this.onChange(this.skin); }

  rebuild() {
    if (this.char) { this.pivot.remove(this.char.root); this.char.root.userData.dispose(); }
    this.char = buildCharacter(this.skin);
    this.char.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.pivot.add(this.char.root);
  }

  renderTabs() {
    this.tabsEl.innerHTML = '';
    TABS.forEach(([title], i) => {
      const b = document.createElement('button'); b.textContent = title; b.className = i === this.tab ? 'on' : '';
      b.onclick = () => { this.tab = i; this.renderTabs(); this.renderBody(); };
      this.tabsEl.append(b);
    });
  }

  renderBody() {
    const el = this.bodyEl; el.innerHTML = '';
    for (const row of TABS[this.tab][2]) {
      const [kind, label, key] = row;
      if (kind === 'nombre' && row[5] && !row[5](this.skin)) continue;
      const wrap = document.createElement('div'); wrap.className = 'arow';
      const lab = document.createElement('div'); lab.className = 'alabel'; lab.textContent = label; wrap.append(lab);
      const box = document.createElement('div'); box.className = 'abox'; wrap.append(box);
      if (kind === 'choix') {
        row[3].forEach((name, i) => {
          const b = document.createElement('button'); b.className = `chip${this.skin[key] === i ? ' on' : ''}`; b.textContent = name;
          b.onclick = () => { this.update(key, i); this.renderBody(); };
          box.append(b);
        });
      } else if (kind === 'couleur') {
        row[3].forEach((c) => {
          const b = document.createElement('button'); b.className = `sw${this.skin[key] === c ? ' on' : ''}`; b.style.background = hex(c); b.title = hex(c);
          b.onclick = () => { this.update(key, c); this.renderBody(); };
          box.append(b);
        });
        const pick = document.createElement('input'); pick.type = 'color'; pick.value = hex(this.skin[key]); pick.title = 'Couleur libre';
        pick.oninput = () => { this.update(key, parseInt(pick.value.slice(1), 16)); box.querySelectorAll('.sw.on').forEach((x) => x.classList.remove('on')); };
        box.append(pick);
      } else if (kind === 'nombre') {
        const n = document.createElement('input'); n.type = 'number'; n.min = row[3]; n.max = row[4]; n.value = this.skin[key];
        n.oninput = () => { const v = Math.max(row[3], Math.min(row[4], parseInt(n.value, 10) || 0)); this.update(key, v); };
        box.append(n);
      }
      el.append(wrap);
    }
  }

  frame(dt) {
    if (!this.panel.classList.contains('open')) return;
    const c = this.renderer.domElement, w = c.clientWidth, h = c.clientHeight;
    if (w && h && (c.width !== Math.floor(w * this.renderer.getPixelRatio()) || c.height !== Math.floor(h * this.renderer.getPixelRatio()))) {
      this.renderer.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    }
    if (this.drag === null) { this.vel += (0.25 - this.vel) * Math.min(1, dt * 1.5); this.rot += this.vel * dt; }
    this.pivot.rotation.y = this.rot;
    // respiration et petits mouvements de tête
    const t = performance.now() / 1000;
    if (this.char && this.char.rigged) this.char.update(dt, {});
    else if (this.char) { this.char.body.scale.y = 1 + Math.sin(t * 2) * 0.006; this.char.head.rotation.y = Math.sin(t * 0.6) * 0.15; }
    const f = FOCUS[TABS[this.tab][1]], z = this.zoom || 1, k = Math.min(1, dt * 5);
    this.camY += (f.y - this.camY) * k; this.camD += (f.d * z - this.camD) * k; this.camTY += (f.ty - this.camTY) * k;
    this.cam.position.set(0, this.camY + 0.15, -this.camD); this.cam.lookAt(0, this.camTY, 0);
    this.renderer.render(this.scene, this.cam);
  }
}
