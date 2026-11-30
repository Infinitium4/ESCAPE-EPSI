// Construit la scène 3D à partir du Level (logique) et anime portes, armoires, clé, bouteilles.
import * as THREE from 'three';
import { makePistol } from './pistol.js';
import { makeModel, modelsReady } from './gunModel.js';
import { Fx } from './fx.js';
import { CS, WALL_H } from '../sim/level.js';
import { mulberry32 } from '../sim/config.js';
const RISE = WALL_H;
import { wallTexture, floorTexture, ceilingTexture, woodTexture, glassTexture, muralTexture, exitSignTexture, stairLabelTexture, plaqueTexture } from './textures.js';

const DOOR_W = 1.9, DOOR_H = 2.6, DOOR_T = 0.11;
// armes et munitions : posées à plat sur le sol, sans halo ni rotation (on les trouve à la lampe)
const GROUND = new Set(['pistol', 'shotgun', 'rifle', 'grenade', 'c4', 'ammo', 'shells', 'rifleAmmo', 'note']);

// --- décor qui raconte : notes punaisées, graffitis ---
const GRAFFITI = ['ELLE ENTEND TOUT', 'NE COURS PAS', 'CACHE-TOI', 'ELLE EST LÀ', 'SORTEZ', 'PAS UN BRUIT', "ELLE N'EST JAMAIS PARTIE",
  'IIII IIII IIII II', 'RETIENS TON SOUFFLE', 'ÉTEINS TA LAMPE', 'QUI EST L’AUTRE ?', 'ON VOUS REGARDE', '→ SORTIE ?', 'AIDEZ-NOUS'];
/** Texte peint au mur : peinture rouge qui coule, marqueur noir ou craie. Le canevas s'adapte à la longueur. */
function graffitiTexture(text, style) {
  const c = document.createElement('canvas'), x = c.getContext('2d');
  const font = style === 2 ? 'bold 64px "Comic Sans MS", cursive' : 'bold 72px Impact, "Arial Black", sans-serif';
  x.font = font;
  const w = Math.ceil(x.measureText(text).width) + 60;
  c.width = Math.min(1024, w); c.height = 160;
  x.font = font; x.textBaseline = 'middle'; x.textAlign = 'center';
  const col = ['rgba(130,8,10,0.92)', 'rgba(15,14,14,0.9)', 'rgba(225,222,210,0.8)'][style];
  x.save(); x.translate(c.width / 2, 70); x.rotate((Math.random() - 0.5) * 0.08); x.scale(Math.min(1, (c.width - 40) / (w - 40)), 1);
  x.fillStyle = col; x.fillText(text, 0, 0);
  x.restore();
  if (style === 0) { // coulures
    x.fillStyle = col;
    for (let i = 0; i < 14; i++) { const px = 30 + Math.random() * (c.width - 60), len = 10 + Math.random() * 60; x.fillRect(px, 85 + Math.random() * 15, 2 + Math.random() * 3, len); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return { t, aspect: c.width / c.height };
}
let paperTex = null;
function noteTexture() {
  if (paperTex) return paperTex;
  const c = document.createElement('canvas'); c.width = 96; c.height = 128;
  const x = c.getContext('2d');
  // papier jauni, taché, bords sombres : il doit se détacher d'un mur blanc sous la lampe
  x.fillStyle = '#a8955f'; x.fillRect(0, 0, 96, 128);
  x.fillStyle = '#bfa970'; x.fillRect(3, 3, 90, 122);
  const g = x.createLinearGradient(0, 0, 96, 128); g.addColorStop(0, 'rgba(90,70,30,0.1)'); g.addColorStop(1, 'rgba(50,35,15,0.4)');
  x.fillStyle = g; x.fillRect(0, 0, 96, 128);
  x.fillStyle = 'rgba(90,60,20,0.35)'; x.beginPath(); x.arc(70, 95, 14, 0, Math.PI * 2); x.fill(); // tache
  x.strokeStyle = 'rgba(15,15,35,0.95)'; x.lineWidth = 2;
  for (let y = 24; y < 116; y += 9) { x.beginPath(); x.moveTo(10, y); const end = 50 + Math.random() * 36; for (let px = 10; px < end; px += 5) x.lineTo(px, y + (Math.random() - 0.5) * 3); x.stroke(); }
  x.fillStyle = '#a01818'; x.beginPath(); x.arc(48, 8, 5, 0, Math.PI * 2); x.fill(); // punaise
  paperTex = new THREE.CanvasTexture(c); paperTex.colorSpace = THREE.SRGBColorSpace;
  return paperTex;
}

const std2 = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.4 });
export class World {
  constructor() {
    this.group = new THREE.Group();
    this.doorViews = new Map();
    this.wardrobeViews = new Map();
    this.lights = [];
    this.keyView = null;
    this.bottleViews = new Map();
    this.shared = null;
    this.fx = new Fx(); // à ajouter à la scène à part (survit aux changements d'étage)
    // les modèles 3D des armes arrivent un peu après le lancement : on remplace alors les modèles de secours au sol
    modelsReady.then(() => {
      if (!this.itemViews) return;
      for (const [id, o] of [...this.itemViews]) if (GROUND.has(o.it.kind)) { this.group.remove(o.v); this.itemViews.delete(id); this.addItemView(o.it); }
    });
  }

  mats() {
    if (this.shared) return this.shared;
    const wood = woodTexture();
    const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
    this.shared = {
      // relief : la texture sert aussi de carte de bosses (trous de la tôle, coulures, salissures accrochent la lampe)
      wall: new THREE.MeshStandardMaterial({ map: wallTexture(), bumpMap: wallTexture(), bumpScale: 2.2, roughness: 0.9, metalness: 0 }),
      glassWall: new THREE.MeshBasicMaterial({ map: glassTexture(), color: 0x8d9bb8 }),
      wood: new THREE.MeshStandardMaterial({ map: wood, roughness: 0.8 }),
      darkWood: new THREE.MeshStandardMaterial({ color: 0x2e1f15, map: wood, roughness: 0.7 }),
      metal: new THREE.MeshStandardMaterial({ color: 0xb59a52, roughness: 0.35, metalness: 0.9 }),
      steel: std(0x9aa0a6, { roughness: 0.4, metalness: 0.8 }),
      doorGrey: std(0x5f656b, { roughness: 0.6 }),
      doorPane: new THREE.MeshStandardMaterial({ color: 0x9db4c8, roughness: 0.2, emissive: 0x1a2a3a, emissiveIntensity: 0.6 }),
      locker: std(0x6b727a, { roughness: 0.45, metalness: 0.6 }),
      lockerDark: std(0x2d3136, { roughness: 0.8 }),
      laminate: std(0xd9dcdc, { roughness: 0.5 }),
      stairStep: std(0x6f7378, { roughness: 0.75 }),
      nosing: std(0x1b1d20, { roughness: 0.8 }),
      stairVoid: new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 1 }),
      warn: std(0xd9b21a, { roughness: 0.7 }),
      glass: new THREE.MeshStandardMaterial({ color: 0x7fb08a, roughness: 0.1, transparent: true, opacity: 0.75 }),
      lampOff: std(0x3a3d42, { roughness: 0.9 }),
      lampOn: new THREE.MeshStandardMaterial({ color: 0xdfe8ff, emissive: 0xcfe0ff, emissiveIntensity: 2.2 }),
      exit: new THREE.MeshBasicMaterial({ color: 0xcfe6ff }),
      sign: new THREE.MeshBasicMaterial({ map: exitSignTexture() }),
    };
    this.chairColors = [0xe0752c, 0x4faa4a, 0xd9d9d6, 0x3f6fb5].map((c) => std(c, { roughness: 0.7 }));
    // poteaux peints (couleurs de l'école), ternis, peinture écaillée
    const chips = wallTexture();
    this.pillarColors = [0x2f7a80, 0xa8622e, 0x5f4b80, 0x75797e].map((c) => std(c, { roughness: 0.75, bumpMap: chips, bumpScale: 1.2 }));
    return this.shared;
  }

  /** Libère la géométrie, les matériaux et les textures de l'étage précédent (sauf les ressources partagées). */
  disposeFloor() {
    const keepMat = new Set([...Object.values(this.shared || {}), ...(this.tileMats || [])]);
    const keepTex = new Set([this.haloTex]);
    for (const m of keepMat) for (const k of ['map', 'emissiveMap']) if (m[k]) keepTex.add(m[k]);
    const geos = new Set(), mats = new Set();
    this.group.traverse((o) => {
      if (o.geometry && !o.isSprite) geos.add(o.geometry); // la géométrie des sprites est partagée par three.js
      if (o.material) for (const m of [].concat(o.material)) if (!keepMat.has(m)) mats.add(m);
      if (o.isLight && o.shadow && o.shadow.map) o.shadow.map.dispose();
    });
    for (const g of geos) if (g !== this.bottleGeo) g.dispose();
    for (const m of mats) {
      for (const k of ['map', 'emissiveMap']) if (m[k] && !keepTex.has(m[k])) m[k].dispose();
      m.dispose();
    }
    this.group.clear();
  }

  addItemView(it) {
    const ground = GROUND.has(it.kind);
    const v = ground ? this.makeGroundItem(it.kind, it.id) : this.makeItem(it.kind);
    if (!ground) v.add(this.makeHalo(it.kind));
    v.position.set(it.x, ground ? 0 : 0.9, it.z);
    if (it.kind === 'note') { // feuille punaisée sur la face du mur, un peu de travers
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.35), new THREE.MeshStandardMaterial({ map: noteTexture(), roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.position.set(it.nx * 0.065, 1.45 + (it.id % 3) * 0.06, it.nz * 0.065);
      m.rotation.y = Math.atan2(it.nx, it.nz); m.rotation.z = ((it.id * 37) % 11 - 5) * 0.02;
      v.add(m);
    }
    this.group.add(v); this.itemViews.set(it.id, { v, it, ground });
  }

  /** Graffitis : même tirage pour tout le monde (graine = étage), sur des faces de murs qui donnent sur un couloir ou une salle. */
  addGraffiti(L, floor) {
    const rng = mulberry32(9137 + floor * 101), faces = [];
    for (let r = 0; r < L.h; r++) for (let c = 0; c < L.w; c++) {
      if (L.at(c, r) !== '.' || !L.passable(c, r)) continue;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (L.at(c + dc, r + dr) === '#' && L.at(c - dc, r - dr) === '.') faces.push({ c, r, dc, dr });
    }
    const used = [];
    for (let i = 0; i < 6 && faces.length; i++) {
      const f = faces.splice(Math.floor(rng() * faces.length), 1)[0];
      const x = L.cx(f.c) + f.dc * (CS / 2 - 0.005), z = L.cz(f.r) + f.dr * (CS / 2 - 0.005);
      if (used.some((u) => Math.hypot(u.x - x, u.z - z) < 8)) { i--; continue; }
      used.push({ x, z });
      const text = GRAFFITI[Math.floor(rng() * GRAFFITI.length)], style = Math.floor(rng() * 3);
      const { t, aspect } = graffitiTexture(text, style);
      const h = Math.min(0.45 + rng() * 0.3, 1.85 / aspect); // jamais plus large que le pan de mur
      const m = new THREE.Mesh(new THREE.PlaneGeometry(h * aspect, h), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: style === 0 ? 0.5 : 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
      m.position.set(x, 1.1 + rng() * 0.7, z);
      m.rotation.y = Math.atan2(-f.dc, -f.dr);
      this.group.add(m);
    }
  }

  /** Arme ou munitions couchée sur le sol, orientée au hasard (déterministe), posée exactement au ras du sol. */
  makeGroundItem(kind, id) {
    const outer = new THREE.Group(), g = new THREE.Group(); outer.add(g);
    if (kind === 'note') return outer; // posée au mur dans addItemView
    if (kind === 'pistol') {
      const m = makePistol(); m.scale.setScalar(1.3); m.rotation.x = Math.PI / 2; g.add(m); // couché sur le flanc
    } else if (kind === 'shotgun' || kind === 'rifle' || kind === 'grenade' || kind === 'c4') {
      const m = makeModel(kind);
      if (m) {
        m.scale.setScalar({ shotgun: 1, rifle: 1, grenade: 1.5, c4: 1.2 }[kind]);
        if (kind !== 'c4') m.rotation.z = Math.PI / 2; // fusils sur le flanc, grenade roulée
        g.add(m);
      } else g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.08), new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.6 })));
    } else { const m = this.makeItem(kind); m.scale.multiplyScalar(0.75); g.add(m); } // boîtes de munitions
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.rotation.y = id * 2.399 + 0.7;
    outer.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g);
    g.position.y = -box.min.y + 0.004;
    return outer;
  }

  build(game) {
    const L = game.level, M = this.mats();
    const meta = (game.building.plan.floors[game.floor]) || {};
    this.disposeFloor();
    this.doorViews.clear(); this.wardrobeViews.clear(); this.bottleViews.clear();
    this.nadeViews = new Map(); this.chargeViews = new Map();
    this.fx.setFloor(L, game.floor);
    this.tubes = []; this.pool = []; this.signPos = []; this.poolT = 99;

    // --- sol & plafond : une dalle par case (trémie sous les volées qui descendent, ouverture au-dessus de celles qui montent) ---
    if (!this.tileMats) this.tileMats = [
      // lino ciré : reflets de la lampe et des néons (rugosité variable via la texture)
      new THREE.MeshStandardMaterial({ map: floorTexture(1, 1), roughnessMap: floorTexture(1, 1), roughness: 0.55, metalness: 0.05, bumpMap: floorTexture(1, 1), bumpScale: 0.8 }),
      new THREE.MeshStandardMaterial({ map: ceilingTexture(1, 1), bumpMap: ceilingTexture(1, 1), bumpScale: 1.5, roughness: 1 }),
    ];
    const flightKind = new Map();
    for (const fl of L.flights) for (const e of fl.cells) flightKind.set(`${e.c},${e.r}`, fl.up);
    const floorCells = [], ceilCells = [];
    for (let r = 0; r < L.h; r++) for (let c = 0; c < L.w; c++) {
      if (L.at(c, r) === '#') continue;
      const fk = flightKind.get(`${c},${r}`);
      if (fk !== false) floorCells.push([c, r]);   // pas de sol sous une volée qui descend
      if (fk !== true) ceilCells.push([c, r]);     // pas de plafond au-dessus d'une volée qui monte
    }
    const tile = new THREE.PlaneGeometry(CS, CS), m4 = new THREE.Matrix4(), rx = new THREE.Matrix4();
    const floorMesh = new THREE.InstancedMesh(tile, this.tileMats[0], floorCells.length);
    rx.makeRotationX(-Math.PI / 2);
    floorCells.forEach(([c, r], i) => { m4.makeTranslation(L.cx(c), 0, L.cz(r)); m4.multiply(rx); floorMesh.setMatrixAt(i, m4); });
    floorMesh.receiveShadow = true;
    const ceilMesh = new THREE.InstancedMesh(tile, this.tileMats[1], ceilCells.length);
    rx.makeRotationX(Math.PI / 2);
    ceilCells.forEach(([c, r], i) => { m4.makeTranslation(L.cx(c), WALL_H, L.cz(r)); m4.multiply(rx); ceilMesh.setMatrixAt(i, m4); });
    ceilMesh.receiveShadow = true;
    this.group.add(floorMesh, ceilMesh);

    // --- murs pleins et façades vitrées : deux InstancedMesh, seulement les cases visibles ---
    const solid = [], glass = [];
    for (let r = 0; r < L.h; r++) for (let c = 0; c < L.w; c++) {
      if (L.at(c, r) !== '#') continue;
      const exposed = [[0, 1], [1, 0], [0, -1], [-1, 0]].some(([dc, dr]) => {
        const nc = c + dc, nr = r + dr;
        return nc >= 0 && nr >= 0 && nc < L.w && nr < L.h && L.at(nc, nr) !== '#';
      });
      if (exposed) (L.glass.has(r * L.w + c) ? glass : solid).push([c, r]);
    }
    const geo = new THREE.BoxGeometry(CS, WALL_H, CS);
    const walls = new THREE.InstancedMesh(geo, M.wall, solid.length);
    solid.forEach(([c, r], i) => { m4.makeTranslation(L.cx(c), WALL_H / 2, L.cz(r)); walls.setMatrixAt(i, m4); });
    walls.castShadow = true; walls.receiveShadow = true;
    const panes = new THREE.InstancedMesh(geo, M.glassWall, glass.length);
    glass.forEach(([c, r], i) => { m4.makeTranslation(L.cx(c), WALL_H / 2, L.cz(r)); panes.setMatrixAt(i, m4); });
    this.group.add(walls, panes);

    // --- portes, mobilier, poteaux ---
    for (const d of L.doors.values()) this.addDoor(L, d);
    for (let r = 0; r < L.h; r++) for (let c = 0; c < L.w; c++) {
      const ch = L.at(c, r);
      if (ch === 'T') this.addTable(L.cx(c), L.cz(r), c * 7 + r);
      else if (ch === 'p') this.addPillar(L.cx(c), L.cz(r), c + r);
    }
    for (const w of L.wardrobes) this.addLocker(w);
    for (const fl of L.flights) this.addFlight(game, L, fl);
    for (const lb of meta.labels || []) {
      const tex = plaqueTexture(lb.text);
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.3), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.16 }));
      pl.position.set(lb.x, 1.95, lb.z); pl.rotation.y = lb.rot; this.group.add(pl);
    }

    // --- sortie : lueur de nuit derrière la porte d'entrée ---
    const exits = [];
    for (let r = 0; r < L.h; r++) for (let c = 0; c < L.w; c++) if (L.at(c, r) === 'X') exits.push([c, r]);
    for (const [c, r] of exits) {
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(CS, WALL_H), M.exit);
      glow.position.set(L.cx(c), WALL_H / 2, (r + 1) * CS - 0.05); glow.rotation.y = Math.PI;
      this.group.add(glow);
    }
    // les lumières ont un nombre FIXE par étage (évite de recompiler les shaders à chaque changement)
    this.exitLight = new THREE.PointLight(0x9cc4ff, exits.length ? 6 : 0, 12, 1.6);
    if (exits.length) {
      const ex = exits.reduce((a, [c]) => a + L.cx(c), 0) / exits.length, ez = exits[0][1] * CS - 1;
      this.exitLight.position.set(ex, 1.8, ez);
    }
    this.group.add(this.exitLight);

    // --- objets à ramasser (clé, fusibles, clés USB, piles, bouteilles, trousses) + baie de brassage ---
    this.itemViews = new Map();
    for (const it of game.items) if (it.floor === game.floor) this.addItemView(it);
    this.addGraffiti(L, game.floor);
    this.itemLight = new THREE.PointLight(0xffd27a, 0, 5, 2); this.group.add(this.itemLight);
    this.panelView = null; this.leds = [];
    if (L.panel) this.addPanel(L.panel);

    // --- néons : tous visibles au plafond, mais seuls quelques-uns fonctionnent (école de nuit) ---
    let seed = 1234 + game.floor * 77;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const tubeGeo = new THREE.BoxGeometry(1.3, 0.05, 0.14);
    for (const lp of L.lamps) {
      const v = rnd();
      const mode = v < 0.12 ? 'on' : v < 0.3 ? 'flicker' : 'dead'; // école de nuit : la plupart des néons sont morts
      const mat = mode === 'dead' ? M.lampOff : M.lampOn.clone();
      const mesh = new THREE.Mesh(tubeGeo, mat);
      mesh.position.set(lp.x, WALL_H - 0.04, lp.z);
      this.group.add(mesh);
      this.tubes.push({ x: lp.x, z: lp.z, mode, mat, ph: rnd() * 100, dim: 0.45 + rnd() * 0.4 });
    }
    for (let i = 0; i < 6; i++) { // pool de 6 lumières : se place sur les néons vivants les plus proches du joueur
      const l = new THREE.PointLight(0xcfdcff, 0, 11, 2);
      l.position.set(0, WALL_H - 0.3, 0);
      this.group.add(l); this.pool.push({ l, tube: null, cur: 0 });
    }
    // --- signalisation verte, fresques inventées ---
    for (const sg of meta.signs || []) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.35), M.sign);
      m.position.set(sg.x, 2.5, sg.z); m.rotation.y = sg.rot; this.group.add(m);
      this.signPos.push(m.position);
    }
    for (let i = 0; i < 2; i++) {
      const gl = new THREE.PointLight(0x3dff88, 0, 8, 2); this.group.add(gl);
      this.signLights = this.signLights || []; this.signLights[i] = gl;
    }
    this.signLights.length = 2;
    for (const mu of meta.murals || []) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(mu.w, mu.h), new THREE.MeshStandardMaterial({ map: muralTexture(mu.seed), roughness: 0.9 }));
      m.position.set(mu.x, mu.y, mu.z); m.rotation.y = mu.rot; this.group.add(m);
    }
  }

  addTable(x, z, k) {
    const M = this.mats(), g = new THREE.Group();
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 1.1), M.laminate);
    top.position.y = 0.76; top.castShadow = top.receiveShadow = true; g.add(top);
    for (const [dx, dz] of [[-0.62, -0.46], [0.62, -0.46], [-0.62, 0.46], [0.62, 0.46]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.74, 0.05), M.steel);
      leg.position.set(dx, 0.37, dz); leg.castShadow = true; g.add(leg);
    }
    // deux chaises colorées, légèrement de travers
    for (let i = 0; i < 2; i++) {
      const col = this.chairColors[(k + i * 3) % this.chairColors.length];
      const ch = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.42), col); seat.position.y = 0.45;
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.4, 0.04), col); back.position.set(0, 0.68, -0.2);
      const l1 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.45, 0.04), M.steel); l1.position.set(-0.17, 0.22, 0.17);
      const l2 = l1.clone(); l2.position.x = 0.17;
      ch.add(seat, back, l1, l2);
      ch.position.set(i ? 0.35 : -0.3, 0, i ? 0.75 : -0.75);
      ch.rotation.y = (i ? Math.PI : 0) + (((k * 13 + i * 7) % 9) - 4) * 0.09;
      ch.traverse((o) => { o.castShadow = true; });
      g.add(ch);
    }
    g.position.set(x, 0, z);
    g.rotation.y = (k % 2) * Math.PI;
    this.group.add(g);
  }

  addPillar(x, z, k) {
    const M = this.mats();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, WALL_H, 16), this.pillarColors[k % this.pillarColors.length]);
    m.position.set(x, WALL_H / 2, z); m.castShadow = m.receiveShadow = true;
    this.group.add(m);
  }

  addLocker(w) {
    const M = this.mats(), g = new THREE.Group();
    const bw = 1.6, bh = 2.3, bd = 0.8;
    const body = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), M.lockerDark);
    body.position.y = bh / 2; body.castShadow = body.receiveShadow = true; g.add(body);
    // deux portes métalliques à grilles d'aération, charnières sur les côtés, façade vers +z local
    const leaves = [];
    for (const s of [-1, 1]) {
      const hinge = new THREE.Group();
      hinge.position.set(s * (bw / 2 - 0.02), bh / 2, bd / 2 + 0.02);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(bw / 2 - 0.06, bh - 0.12, 0.05), M.locker);
      leaf.position.x = -s * (bw / 4 - 0.03); leaf.castShadow = true;
      for (let i = 0; i < 5; i++) { // fentes d'aération
        const v = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.025, 0.012), M.lockerDark);
        v.position.set(0, 0.8 - i * 0.07, 0.03); leaf.add(v);
      }
      const knob = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.04), M.steel);
      knob.position.set(-s * (bw / 2 - 0.2), -0.1, 0.05);
      hinge.add(leaf, knob); g.add(hinge);
      leaves.push({ hinge, s });
    }
    const cx = (w.box.x0 + w.box.x1) / 2, cz = (w.box.z0 + w.box.z1) / 2;
    g.position.set(cx, 0, cz);
    g.rotation.y = Math.atan2(w.front.x, w.front.z);
    this.group.add(g);
    this.wardrobeViews.set(w.id, { leaves, openT: 0, target: 0, group: g });
  }

  /** Une vraie volée de marches : 15 marches qui montent (ou descendent) de 3 m sur 6 m, avec rampes et cage fermée. */
  addFlight(game, L, fl) {
    const M = this.mats();
    const to = game.building.partner(game.floor, fl);
    const sgn = fl.up ? 1 : -1, N = 15, run = (fl.len * CS) / N, rise = RISE / N;
    const g = new THREE.Group();
    g.position.set(fl.nearEdge.x, 0, fl.nearEdge.z);
    g.rotation.y = Math.atan2(fl.dc, fl.dr); // +z local = sens de la montée
    for (let i = 1; i <= N; i++) {
      const top = sgn * rise * i;
      let h, y;
      if (fl.up) { h = top; y = top / 2; }
      else { h = RISE - rise * i; if (h < 0.02) continue; y = (-RISE + top) / 2; }
      const stp = new THREE.Mesh(new THREE.BoxGeometry(1.96, h, run), M.stairStep);
      stp.position.set(0, y, (i - 0.5) * run); stp.castShadow = stp.receiveShadow = true; g.add(stp);
      const nose = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.025, 0.06), M.nosing);
      nose.position.set(0, top + 0.005, (i - 1) * run + 0.03); g.add(nose);
    }
    // main courante des deux côtés (suit la pente)
    const slope = Math.atan2(RISE, fl.len * CS), length = Math.hypot(fl.len * CS, RISE);
    for (const sx of [-0.9, 0.9]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, length), M.steel);
      rail.position.set(sx, sgn * RISE / 2 + 0.95, (fl.len * CS) / 2);
      rail.rotation.x = fl.up ? -slope : slope;
      g.add(rail);
    }
    this.group.add(g);
    // cage fermée : prolonge les murs voisins en dessous du sol (descente) ou au-dessus du plafond (montée)
    const wallGeo = new THREE.BoxGeometry(CS, RISE, CS);
    const mine = new Set(fl.cells.map((e) => `${e.c},${e.r}`));
    const done = new Set();
    for (const e of fl.cells) for (const [dc, dr] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      const nc = e.c + dc, nr = e.r + dr, k = `${nc},${nr}`;
      if (mine.has(k) || done.has(k) || L.at(nc, nr) !== '#') continue;
      done.add(k);
      const w = new THREE.Mesh(wallGeo, M.wall);
      w.position.set(L.cx(nc), fl.up ? WALL_H + RISE / 2 : -RISE / 2, L.cz(nr));
      this.group.add(w);
    }
    if (fl.up) { // plafond de la cage tout en haut
      for (const e of fl.cells) {
        const cap = new THREE.Mesh(new THREE.PlaneGeometry(CS, CS), M.stairVoid);
        cap.rotation.x = Math.PI / 2; cap.position.set(L.cx(e.c), WALL_H + RISE, L.cz(e.r)); this.group.add(cap);
      }
    } else {
      for (const e of fl.cells) {
        const bot = new THREE.Mesh(new THREE.PlaneGeometry(CS, CS), M.stairVoid);
        bot.rotation.x = -Math.PI / 2; bot.position.set(L.cx(e.c), -RISE + 0.01, L.cz(e.r)); this.group.add(bot);
      }
    }
    // panneau du niveau d'arrivée sur le mur du fond
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.35), new THREE.MeshBasicMaterial({ map: stairLabelTexture(`${fl.up ? '↑' : '↓'} NIVEAU ${to ? to.floor : '?'}`), color: 0x9aa0a8 }));
    lab.position.set(L.cx(fl.far.c) + fl.dc * (CS / 2 - 0.03), fl.up ? 2.1 : 1.2, L.cz(fl.far.r) + fl.dr * (CS / 2 - 0.03));
    lab.rotation.y = Math.atan2(-fl.dc, -fl.dr);
    this.group.add(lab);
  }

  addDoor(L, d) {
    const M = this.mats();
    const hinge = new THREE.Group();
    const entrance = d.locked;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(DOOR_W, DOOR_H, DOOR_T), entrance ? M.steel : M.doorGrey);
    panel.castShadow = panel.receiveShadow = true;
    const pane = new THREE.Mesh(new THREE.BoxGeometry(entrance ? 1.2 : 0.3, entrance ? 1.9 : 0.95, DOOR_T + 0.012), M.doorPane);
    pane.position.set(entrance ? 0 : DOOR_W * 0.22, entrance ? 0 : 0.35, 0);
    panel.add(pane);
    const knob = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.05), M.steel);
    let baseRot, swing;
    if (d.axis === 'z') { // panneau le long de Z, charnière au nord
      hinge.position.set(d.x, 0, d.z - CS / 2 + 0.05);
      panel.rotation.y = Math.PI / 2; panel.position.set(0, DOOR_H / 2, DOOR_W / 2);
      knob.rotation.y = Math.PI / 2; knob.position.set(0.09, 1.05, DOOR_W - 0.2); swing = Math.PI * 0.52; baseRot = 0;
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

  addPanel(P) {
    const M = this.mats(), g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.3, 1.6), std2(0x2d3238));
    body.position.set(0.35, 1.15, 0); body.castShadow = body.receiveShadow = true; g.add(body);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2.1, 1.45), std2(0x4a525c));
    door.position.set(0.72, 1.15, 0); g.add(door);
    this.leds = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2a1a, emissiveIntensity: 1.6 });
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.12), m);
      led.position.set(0.76, 1.7, -0.4 + i * 0.4); g.add(led); this.leds.push(m);
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.1), M.metal);
      slot.position.set(0.76, 1.3, -0.4 + i * 0.4); g.add(slot);
    }
    const lamp = new THREE.PointLight(0xff3322, 1.6, 5, 2); lamp.position.set(1.3, 1.7, 0); g.add(lamp);
    this.panelLamp = lamp;
    g.position.set(2.0, 0, P.z);
    this.group.add(g);
  }

  /** Halo lumineux additif : on repère les objets de loin dans le noir (pistolet / clé / fusible plus voyants). */
  makeHalo(kind) {
    if (!this.haloTex) {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
      this.haloTex = new THREE.CanvasTexture(c);
    }
    const col = { pistol: 0xffb04a, shotgun: 0xffb04a, rifle: 0xffb04a, key: 0xffd27a, fuse: 0xff9a3a, usb: 0x4aa8ff, battery: 0x4aff7a, medkit: 0xff5a5a, ammo: 0xffc84a, shells: 0xff6a3a, rifleAmmo: 0xffc84a, grenade: 0xff4a2a, c4: 0xff4a2a, bottle: 0xaad4ff, badge: 0x7ad0ff, code: 0xffe2a0, photo: 0xc8b8ff, relay: 0xff3a30 }[kind] || 0xffffff;
    const big = ['pistol', 'shotgun', 'rifle', 'key', 'fuse', 'usb', 'grenade', 'c4', 'badge', 'code', 'photo', 'relay'].includes(kind);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.haloTex, color: col, transparent: true, opacity: big ? 0.9 : 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    sp.scale.setScalar(big ? 1.5 : 0.8);
    return sp;
  }

  makeItem(kind) {
    const M = this.mats(), g = new THREE.Group();
    const mat = (c, e = 0) => new THREE.MeshStandardMaterial({ color: c, emissive: e || 0x000000, emissiveIntensity: e ? 1.3 : 0, roughness: 0.5, metalness: 0.3 });
    if (kind === 'key') return this.makeKey();
    if (kind === 'fuse') {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 10), mat(0xffb347, 0x8a4a00)); g.add(t);
      for (const y of [-0.11, 0.11]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.04, 10), M.metal); c.position.y = y; g.add(c); }
      g.rotation.z = 0.5; g.scale.setScalar(1.7);
    } else if (kind === 'usb') {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 0.2), mat(0x20262e, 0x0a2a5a)); g.add(b);
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 0.07), M.metal); c.position.z = 0.13; g.add(c);
      g.scale.setScalar(1.7);
    } else if (kind === 'battery') {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.17, 10), mat(0x2b9a4a, 0x0b4a1c)); g.add(b);
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.03, 8), M.metal); c.position.y = 0.1; g.add(c);
      g.scale.setScalar(1.7);
    } else if (kind === 'bottle') {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.24, 10), this.shared.glass); g.add(b);
      const n = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.03, 0.08, 8), this.shared.glass); n.position.y = 0.15; g.add(n);
      g.scale.setScalar(1.4);
    } else if (kind === 'pistol') {
      const m = makePistol(); m.scale.setScalar(2.4); m.rotation.z = 0.35; g.add(m);
    } else if (kind === 'shotgun' || kind === 'rifle' || kind === 'grenade' || kind === 'c4') {
      const m = makeModel(kind);
      if (m) {
        const sc = { shotgun: 0.85, rifle: 0.9, grenade: 2.2, c4: 1.6 }[kind];
        m.scale.setScalar(sc);
        if (kind === 'shotgun' || kind === 'rifle') { m.rotation.set(0, Math.PI / 2, 0.25); m.position.y = -0.1; }
        g.add(m);
      } else g.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.08), mat(0x333333)));
    } else if (kind === 'shells' || kind === 'rifleAmmo') { // boîte de cartouches rouge / chargeurs
      const red = kind === 'shells';
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.1), mat(red ? 0x8a2418 : 0x2e3a24, red ? 0x3a0a04 : 0x10180a)); g.add(b);
      if (red) for (let i = 0; i < 4; i++) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.06, 8), mat(0xb02a1a)); c.position.set(-0.05 + i * 0.033, 0.07, 0); g.add(c); }
      else for (let i = 0; i < 2; i++) { const m2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.07), mat(0x1c1c1c)); m2.position.set(-0.03 + i * 0.06, 0.08, 0); m2.rotation.z = 0.15; g.add(m2); }
      g.scale.setScalar(1.6);
    } else if (kind === 'ammo') {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.1), mat(0xb08a2e, 0x4a3708)); g.add(b);
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.015, 0.11), mat(0x333333)); t.position.y = 0.045; g.add(t);
      g.scale.setScalar(1.7);
    } else if (kind === 'badge') { // badge plastifié + pince
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.085, 0.006), mat(0xe8eef4, 0x1a3040)); g.add(b);
      const ph = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.045, 0.008), mat(0x3a3a40)); ph.position.set(-0.035, 0, 0); g.add(ph);
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.014, 0.008), mat(0x2a6ab0, 0x0a2040)); st.position.y = 0.032; g.add(st);
      const clip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.01), M.metal); clip.position.y = 0.055; g.add(clip);
      g.rotation.set(0.2, 0.4, 0.1); g.scale.setScalar(1.8);
    } else if (kind === 'code') { // bout de papier plié, chiffres rouges griffonnés
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.003, 0.09), mat(0xe6dcc2, 0x2a2618)); g.add(p);
      for (let i = 0; i < 3; i++) { const d = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.004, 0.034), mat(0x9a1a12, 0x300604)); d.position.set(-0.04 + i * 0.04, 0.002, 0); d.rotation.y = (i - 1) * 0.3; g.add(d); }
      g.rotation.set(0.9, 0.3, 0.2); g.scale.setScalar(1.8);
    } else if (kind === 'photo') { // photo jaunie : cadre blanc, image sombre
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.003), mat(0xd8d2c0, 0x1a1810)); g.add(f);
      const im = new THREE.Mesh(new THREE.PlaneGeometry(0.084, 0.084), new THREE.MeshBasicMaterial({ color: 0x24201c })); im.position.set(0, 0.01, 0.0025); g.add(im);
      const fig = new THREE.Mesh(new THREE.PlaneGeometry(0.018, 0.05), new THREE.MeshBasicMaterial({ color: 0x8a8478 })); fig.position.set(0.012, 0.004, 0.003); g.add(fig);
      g.rotation.set(0.1, 0.6, -0.15); g.scale.setScalar(1.9);
    } else if (kind === 'relay') { // boîtier électrique avec levier et voyant rouge
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.32, 0.12), mat(0x5a6068)); g.add(b);
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), mat(0xff2a1a, 0xff2a1a)); led.position.set(0.08, 0.11, 0.062); g.add(led);
      const lev = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.12, 0.025), mat(0xc0201a, 0x400806)); lev.position.set(-0.04, -0.03, 0.08); lev.rotation.z = 0.5; g.add(lev);
      const warn = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.06), mat(0xe8c020, 0x403008)); warn.position.set(0, -0.11, 0.061); g.add(warn);
      g.scale.setScalar(1.3);
    } else { // trousse
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.12), mat(0xe9e9e4, 0x333333)); g.add(b);
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.04, 0.125), mat(0xc0201a, 0x550a08)); g.add(h);
      const v = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.1, 0.125), mat(0xc0201a, 0x550a08)); g.add(v);
      g.scale.setScalar(1.5);
    }
    return g;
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
      const inside = game.me.hidden && game.me.hidden.id === id;
      v.group.visible = !inside;
      if (v.hold > 0) { v.hold -= dt; if (v.hold <= 0) v.target = 0; }
      v.openT += (v.target - v.openT) * Math.min(1, dt * 6);
      for (const l of v.leaves) l.hinge.rotation.y = l.s * v.openT * 1.7;
    }
    // objets qui tournent ; une lueur dorée sur l'objet de quête le plus proche
    {
      const p = game.me.pos;
      let best = null, bd = 7;
      // objets lâchés par un coéquipier à terre : ils peuvent apparaître sur cet étage en cours de partie
      for (const it of game.items) if (it.moved && !it.taken && it.floor === game.floor && !this.itemViews.has(it.id)) this.addItemView(it);
      for (const { v, it, ground } of this.itemViews.values()) {
        v.visible = !it.taken && it.floor === game.floor;
        if (!v.visible) continue;
        v.position.x = it.x; v.position.z = it.z;
        if (ground) continue; // au sol : immobile, pas de lueur
        v.rotation.y = time * 1.5 + it.id;
        v.position.y = 0.95 + Math.sin(time * 2 + it.id) * 0.05;
        const d = Math.hypot(it.x - p.x, it.z - p.z);
        if (d < bd) { bd = d; best = it; }
      }
      if (best) { this.itemLight.position.set(best.x, 1.1, best.z); this.itemLight.intensity = 1.8; } else this.itemLight.intensity = 0;
    }
    // baie de brassage : les DEL passent au vert à chaque fusible inséré ; courant rétabli = tout vert
    if (this.leds && this.leds.length) {
      const q = game.quest('power'), n = q ? q.progress : 0;
      this.leds.forEach((m, i) => { const on = i < n || game.power; m.color.setHex(on ? 0x002200 : 0x220000); m.emissive.setHex(on ? 0x22ff55 : 0xff2a1a); m.emissiveIntensity = on ? 1.8 : 1.2 + Math.sin(time * 3 + i) * 0.5; });
      if (this.panelLamp) { this.panelLamp.color.setHex(game.power ? 0x33ff77 : 0xff3322); }
    }
    // néons : le pool de 6 lumières suit les néons vivants les plus proches du joueur
    this.poolT += dt;
    if (this.poolT > 0.3) {
      this.poolT = 0;
      const p = game.me.pos;
      const alive = this.tubes.filter((t) => t.mode !== 'dead').map((t) => ({ t, d: Math.hypot(t.x - p.x, t.z - p.z) })).sort((a, b) => a.d - b.d).slice(0, this.pool.length);
      this.pool.forEach((o, i) => { o.tube = alive[i] ? alive[i].t : null; if (o.tube) o.l.position.set(o.tube.x, WALL_H - 0.3, o.tube.z); });
      const near = this.signPos.map((sp) => ({ sp, d: Math.hypot(sp.x - p.x, sp.z - p.z) })).sort((a, b) => a.d - b.d);
      (this.signLights || []).forEach((gl, i) => { if (near[i]) { gl.position.set(near[i].sp.x, 2.2, near[i].sp.z); gl.intensity = 2.6; } else gl.intensity = 0; });
    }
    for (const t of this.tubes) {
      if (t.mode === 'dead') continue;
      let f = 1;
      if (t.mode === 'flicker') {
        const w = Math.sin(time * 1.3 + t.ph);
        f = w > 0.55 ? (Math.random() < 0.5 ? 0.05 : 1) : w > 0.3 ? t.dim : 1;
      } else f = 1 + Math.sin(time * 40 + t.ph) * 0.03;
      t.f = f * (t.mode === 'on' ? 0.8 : 1);
      t.mat.emissiveIntensity = 2.2 * t.f;
    }
    for (const o of this.pool) {
      const target = o.tube ? 8 * (o.tube.f ?? 1) : 0;
      o.cur += (target - o.cur) * Math.min(1, dt * 12);
      o.l.intensity = o.cur;
    }
    // bouteilles en vol
    const live = new Set();
    game.bottles.forEach((b) => {
      if (b.floor !== game.me.floor) return;
      let m = this.bottleViews.get(b);
      if (!m) {
        this.bottleGeo = this.bottleGeo || new THREE.CylinderGeometry(0.04, 0.05, 0.22, 8);
        const bm = new THREE.Mesh(this.bottleGeo, this.shared.glass);
        this.group.add(bm); this.bottleViews.set(b, bm); m = bm;
      }
      live.add(b);
      const t = Math.min(1, b.t / b.dur);
      m.position.set(b.sx + (b.tx - b.sx) * t, 1.4 * (1 - t) + 4 * t * (1 - t) * 1.2 + 0.1, b.sz + (b.tz - b.sz) * t);
      m.rotation.x = time * 12; m.rotation.z = time * 7;
    });
    for (const [b, m] of this.bottleViews) if (!live.has(b)) { this.group.remove(m); this.bottleViews.delete(b); }

    // grenades : vol en cloche puis au sol (rebond), mèche qui grésille
    const liveN = new Set();
    for (const n of game.grenades) {
      if (n.floor !== game.me.floor) continue;
      let v = this.nadeViews.get(n.id);
      if (!v) {
        v = makeModel('grenade') || new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), new THREE.MeshStandardMaterial({ color: 0x3a4a2a }));
        this.group.add(v); this.nadeViews.set(n.id, v);
      }
      liveN.add(n.id);
      const t = Math.min(1, n.t / n.dur), hop = n.t > n.dur ? Math.max(0, Math.sin(Math.min(1, (n.t - n.dur) / 0.25) * Math.PI) * 0.12) : 0;
      v.position.set(n.sx + (n.tx - n.sx) * t, 1.3 * (1 - t) + 4 * t * (1 - t) * 1.0 + 0.03 + hop, n.sz + (n.tz - n.sz) * t);
      if (n.t < n.dur) { v.rotation.x = time * 14; v.rotation.z = time * 9; } else v.rotation.set(Math.PI / 2, 0, n.id);
    }
    for (const [id, v] of this.nadeViews) if (!liveN.has(id)) { this.group.remove(v); this.nadeViews.delete(id); }

    // charges de C4 posées : posées au sol, une LED rouge qui clignote
    const liveC = new Set();
    for (const c of game.charges) {
      if (c.floor !== game.me.floor) continue;
      let v = this.chargeViews.get(c.id);
      if (!v) {
        v = new THREE.Group();
        const m = makeModel('c4') || new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.2), new THREE.MeshStandardMaterial({ color: 0xb8a77a }));
        v.add(m);
        const led = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 6), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
        led.position.set(0, 0.06, 0); v.add(led); v.userData.led = led;
        const glow = new THREE.PointLight(0xff2020, 0, 1.6, 2); glow.position.set(0, 0.12, 0); v.add(glow); v.userData.glow = glow;
        v.rotation.y = c.id * 1.3;
        this.group.add(v); this.chargeViews.set(c.id, v);
      }
      liveC.add(c.id);
      v.position.set(c.x, 0.01, c.z);
      const on = Math.sin(time * 6 + c.id) > 0.6;
      v.userData.led.visible = on; v.userData.glow.intensity = on ? 0.6 : 0;
    }
    for (const [id, v] of this.chargeViews) if (!liveC.has(id)) { this.group.remove(v); this.chargeViews.delete(id); }
  }

  /** Effet visuel d'une explosion sur l'étage affiché. */
  explode(x, z, r) { this.fx.explode(x, z, r); }
}
