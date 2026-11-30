// Écran « Personnaliser mon élève » : aperçu 3D (renderer dédié, glisser pour tourner) + réglages.
import * as THREE from 'three';
import { modelsReady } from '../render/models.js';
import { makeStudent, studentsReady, ANIMS } from '../render/students.js';
import { parseSkin, HAIR, TOPS, BOTTOMS, BAGS, SLIDERS, COLOR_FIELDS, SWATCH, PRESETS, randomSkin, loadSkin, saveSkin, sanitize } from '../render/skin.js';

const ANIM_LABEL = { Idle: 'Repos', Walk: 'Marche', Run: 'Course', Crouch: 'Accroupi', Fear: 'Peur', Startle: 'Sursaut', PanicRun: 'Course paniquée', Fall: 'Chute', HeadTurn: 'Tourne la tête', LookAround: 'Regarde autour', Talk: 'Parle', SitChair: 'Assis', WallLean: 'Appuyé au mur', WalkPhone: 'Marche + téléphone' };

export function initSkinMenu(root, onClose) {
  let skin = loadSkin(), stu = null, raf = 0, yaw = Math.PI + 0.5, drag = null, last = 0;
  const el = (t, c, h) => { const e = document.createElement(t); if (c) e.className = c; if (h) e.innerHTML = h; return e; };
  root.innerHTML = '';
  const title = el('h2', '', 'Mon élève');
  const wrap = el('div', 'skinwrap');
  const left = el('div', 'skinprev'); const cv = el('canvas'); cv.width = 320; cv.height = 440; left.appendChild(cv);
  const animSel = el('select'); ANIMS.forEach((a) => animSel.appendChild(new Option(ANIM_LABEL[a] || a, a))); left.appendChild(animSel);
  const right = el('div', 'skinctl');
  wrap.append(left, right); root.append(title, wrap);
  const hint = el('p', 'tiny', 'Visible par tes coéquipiers en coop. Enregistré sur cet appareil.'); root.appendChild(hint);
  const bar = el('div', 'row'); const ok = el('button', 'btn', 'Valider'); const rnd = el('button', 'btn small', 'Aléatoire'); bar.append(ok, rnd); root.appendChild(bar);

  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setSize(320, 440, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x403830, 1.3));
  const key = new THREE.DirectionalLight(0xfff1dd, 2.4); key.position.set(1.5, 2.5, 2.5); scene.add(key);
  const rim = new THREE.DirectionalLight(0x88aaff, 1.2); rim.position.set(-2, 2, -2); scene.add(rim);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.7, 40), new THREE.MeshBasicMaterial({ color: 0x15171c })); disc.rotation.x = -Math.PI / 2; disc.position.y = -0.005; scene.add(disc);
  const cam = new THREE.PerspectiveCamera(30, 320 / 440, 0.1, 20); cam.position.set(0, 1.0, 4.3); cam.lookAt(0, 0.9, 0);
  const pivot = new THREE.Group(); scene.add(pivot);

  function rebuild() { if (stu) pivot.remove(stu.root); stu = makeStudent(skin); stu.play(animSel.value, 0); stu.setPhone(animSel.value === 'WalkPhone'); pivot.add(stu.root); }
  function apply() { skin = sanitize(skin); stu?.setSkin(skin); saveSkin(skin); }
  function select(label, key2, list) {
    const w = el('label', '', label + ' '); const s = el('select');
    list.forEach(([v, t]) => s.appendChild(new Option(t, v))); s.value = skin[key2];
    s.onchange = () => { skin[key2] = s.value; apply(); }; w.appendChild(s); s.dataset.k = key2; return w;
  }
  function colorRow(k, label) {
    const w = el('div', 'swrow', `<span>${label}</span>`);
    SWATCH[k].forEach((c) => { const b = el('button', 'sw'); b.style.background = c; b.onclick = () => { skin[k] = c; apply(); sync(); }; w.appendChild(b); });
    const inp = el('input'); inp.type = 'color'; inp.dataset.k = k; inp.oninput = () => { skin[k] = inp.value; apply(); }; w.appendChild(inp); return w;
  }
  function build() {
    right.innerHTML = '';
    const pre = el('div', 'swrow', '<span>Styles</span>');
    PRESETS.forEach((p) => { const b = el('button', 'btn small', p.name); b.style.margin = '3px'; b.onclick = () => { skin = { ...p.skin }; apply(); sync(); }; pre.appendChild(b); });
    right.appendChild(pre);
    right.append(select('Cheveux', 'hair', HAIR), select('Haut', 'top', TOPS), select('Bas', 'bot', BOTTOMS), select('Sac', 'bag', BAGS));
    const gl = el('label', '', '<input type="checkbox" data-k="gl"> Lunettes'); gl.firstChild.onchange = (e) => { skin.gl = e.target.checked ? 1 : 0; apply(); }; right.appendChild(gl);
    COLOR_FIELDS.forEach(([k, l]) => right.appendChild(colorRow(k, l)));
    SLIDERS.forEach(([k, l]) => { const w = el('label', '', l + ' '); const i = el('input'); i.type = 'range'; i.min = 0; i.max = 1; i.step = 0.01; i.dataset.k = k; i.oninput = () => { skin[k] = +i.value; apply(); }; w.appendChild(i); right.appendChild(w); });
    sync();
  }
  function sync() {
    right.querySelectorAll('[data-k]').forEach((n) => { const v = skin[n.dataset.k]; if (n.type === 'checkbox') n.checked = !!v; else n.value = v; });
  }
  animSel.onchange = () => { if (stu) { stu.play(animSel.value, 0.2); stu.setPhone(animSel.value === 'WalkPhone'); } };
  rnd.onclick = () => { skin = randomSkin(); apply(); sync(); };
  ok.onclick = () => { api.close(); onClose?.(); };
  cv.onpointerdown = (e) => { drag = e.clientX; cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = (e) => { if (drag !== null) { yaw += (e.clientX - drag) * 0.01; drag = e.clientX; } };
  cv.onpointerup = () => { drag = null; };
  function loop(t) {
    raf = requestAnimationFrame(loop); const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t;
    if (drag === null) yaw += dt * 0.35;
    pivot.rotation.y = yaw; stu?.update ? stu.mixer.update(dt) : 0;
    renderer.render(scene, cam);
  }
  const api = {
    async open() { root.classList.add('show'); await modelsReady; if (!studentsReady()) { hint.textContent = 'Modèle des élèves indisponible.'; return; } build(); rebuild(); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); },
    close() { root.classList.remove('show'); cancelAnimationFrame(raf); },
    get skin() { return skin; },
  };
  return api;
}

// Portraits statiques pour le salon : un seul renderer, une image par joueur.
let _pr = null;
export async function skinPortrait(skinStr, w = 240, h = 380) {
  await modelsReady; if (!studentsReady()) return '';
  if (!_pr) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setSize(w, h, false); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
    const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight(0xdfe8ff, 0x403830, 1.4));
    const k = new THREE.DirectionalLight(0xfff1dd, 2.4); k.position.set(1.5, 2.5, 2.5); sc.add(k);
    const cam = new THREE.PerspectiveCamera(28, w / h, 0.1, 20); cam.position.set(0, 1.0, -4.6); cam.lookAt(0, 0.88, 0);
    _pr = { r, sc, cam };
  }
  const s = makeStudent(parseSkin(skinStr)); s.root.rotation.y = 0.45; s.mixer.update(0.01); _pr.sc.add(s.root);
  _pr.r.render(_pr.sc, _pr.cam); const url = _pr.r.domElement.toDataURL('image/png'); _pr.sc.remove(s.root);
  return url;
}
