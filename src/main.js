import * as THREE from 'three';
import { Game } from './sim/game.js';
import { S } from './sim/enemy.js';
import { CFG, VARIANTS, OBJECTIVES, rollNight } from './sim/config.js';
import { World } from './render/world.js';
import { EnemyMesh } from './render/enemyMesh.js';
import { AudioEngine } from './render/audio.js';
import { Avatars } from './render/avatars.js';
import { Net } from './net.js';
import { ViewModel } from './render/viewmodel.js';
import { Post } from './render/post.js';
import { Dust } from './render/dust.js';
import { normSkin, randomSkin } from './sim/skins.js';
import { SkinEditor } from './render/skinEditor.js';
import { NOTES } from './sim/notes.js';
import { installSecret } from './secret.js';

const domCache = Object.create(null);
const $ = (id) => domCache[id] || (domCache[id] = document.getElementById(id)); // le HUD lit ~30 éléments par image
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const canvas = $('game');
const STEP = 1 / 60;
const FLASH_I = 95; // intensité de la lampe torche (candelas, décroissance physique)

// ---------------------------------------------------------------- rendu
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x03050a);
scene.fog = new THREE.FogExp2(0x020306, 0.06);
// très peu de lumière ambiante : on doit pouvoir deviner les volumes, pas les voir
const ambLight = new THREE.AmbientLight(0x1b2233, 0.22), hemiLight = new THREE.HemisphereLight(0x26304a, 0x0d0907, 0.16);
scene.add(ambLight, hemiLight);

const camera = new THREE.PerspectiveCamera(74, 1, 0.05, 60);
camera.rotation.order = 'YXZ';
scene.add(camera);

const flash = new THREE.SpotLight(0xfff1dc, FLASH_I, 28, 0.6, 0.9, 2.0);
// point chaud au centre du faisceau (le réflecteur) : la lumière n'est pas un disque uniforme
const hot = new THREE.SpotLight(0xfff6e6, FLASH_I * 0.7, 22, 0.2, 0.7, 2.0);
flash.castShadow = true;
flash.shadow.bias = -0.0004;
flash.shadow.camera.near = 0.2;
flash.shadow.camera.far = 24;
camera.add(flash); camera.add(flash.target);
camera.add(hot); hot.target = flash.target; hot.position.set(0.12, -0.1, 0);
flash.position.set(0.12, -0.1, 0); flash.target.position.set(0, 0, -6);

const world = new World();
scene.add(world.group);
const enemyMesh = new EnemyMesh();
scene.add(enemyMesh.group);
// apparition : une silhouette au bout du couloir, qui s'évanouit quand on la regarde (seulement pour soi)
const ghost = new EnemyMesh({ model: false }); ghost.group.visible = false; scene.add(ghost.group);
// pâleur spectrale (seulement l'apparition) : elle se détache à peine du noir, les yeux luisent
ghost.group.traverse((o) => { if (o.isMesh && o.material && o.material.emissive) { o.material = o.material.clone(); o.material.emissive.setHex(0x1c2026); o.material.emissiveIntensity = 1.6; } });
if (ghost.eyeMat) { ghost.eyeMat.color.setHex(0xff3020); }
let ghostT = 110 + Math.random() * 80, ghostOn = null;
const audio = new AudioEngine();
const dust = new Dust();
scene.add(dust.points);
const avatars = new Avatars(scene);

// ---------------------------------------------------------------- réglages / qualité
const settings = { sens: 1, bob: true, hud: true, scares: true, quality: 'auto', difficulty: 'normal' };
const maxDpr = Math.min(window.devicePixelRatio || 1, 2);
let pixelRatio = Math.min(maxDpr, 1.5);
function applyQuality() {
  const q = settings.quality;
  if (q === 'low') { pixelRatio = Math.min(maxDpr, 0.75); flash.castShadow = false; }
  else if (q === 'med') { pixelRatio = Math.min(maxDpr, 1); flash.castShadow = true; flash.shadow.mapSize.set(512, 512); }
  else if (q === 'high') { pixelRatio = maxDpr; flash.castShadow = true; flash.shadow.mapSize.set(2048, 2048); }
  else { pixelRatio = Math.min(maxDpr, 1.5); flash.castShadow = true; flash.shadow.mapSize.set(1024, 1024); }
  if (flash.shadow.map) { flash.shadow.map.dispose(); flash.shadow.map = null; }
  post.setQuality(q);
  document.body.classList.toggle('post', post.enabled); // grain/vignettage CSS seulement sans post-traitement
  resize();
}
function resize() {
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  vm.setAspect(camera.aspect);
  post.setSize(window.innerWidth, window.innerHeight, pixelRatio);
}
window.addEventListener('resize', resize);
let frameEma = 16, frameCount = 0;
function adaptResolution(frameMs) { // résolution dynamique : garde ~60 fps sur les machines modestes
  if (settings.quality !== 'auto') return;
  frameEma += (frameMs - frameEma) * 0.05;
  if (++frameCount % 90 !== 0) return;
  if (frameEma > 21 && pixelRatio > 0.55) { pixelRatio = Math.max(0.55, pixelRatio - 0.1); resize(); }
  else if (frameEma < 12.5 && pixelRatio < Math.min(maxDpr, 1.5)) { pixelRatio = Math.min(Math.min(maxDpr, 1.5), pixelRatio + 0.05); resize(); }
}

// ---------------------------------------------------------------- pistolet : arme en main + lueur des coups de feu
// L'arme est rendue dans une 2e passe (sa scène, son éclairage calé sur la lampe) : voir render/viewmodel.js.
const vm = new ViewModel(renderer);
let flashBoost = 0;
const post = new Post(renderer, scene, camera, vm.scene, vm.camera);
let nearDim = 1, lean = 0, flickerUntil = 0, alarmBellT = 0, blastT = 0, lagYaw = 0, lagPitch = 0, fov = 74, hurtT = 0, recoil = 0, camKick = 0, shake = 0;
// un coup de feu éclaire le couloir un instant (au tireur) ; traçante et impact sont gérés par world.fx
const shotLight = new THREE.PointLight(0xffb060, 0, 12, 2); scene.add(shotLight);
scene.add(world.fx.group);
let shotT = 0;
// flou de mouvement : vitesse angulaire de la caméra convertie en décalage d'écran (repris du look « bodycam » v3.3)
const blurVel = new THREE.Vector2(); let prevCamYaw = 0, prevCamPitch = 0;
const _mz = new THREE.Vector3(), _q = new THREE.Quaternion();
function shotFx(e) {
  const me = game.me, mine = e.pid === me.id;
  shotLight.position.set(e.sx, 1.4, e.sz); shotT = 0.07;
  const ends = e.imp && e.imp.length ? e.imp : [[e.tx, e.tz]];
  let sy, muzzle;
  if (mine) {
    // bouche du canon : un peu à droite, sous le regard, devant la caméra
    camera.getWorldQuaternion(_q);
    muzzle = _mz.set(0.1, -0.11, -0.6).applyQuaternion(_q).add(camera.position).clone();
    sy = camera.position.y;
  } else {
    const dx = e.tx - e.sx, dz = e.tz - e.sz, l = Math.hypot(dx, dz) || 1;
    sy = 1.5; muzzle = new THREE.Vector3(e.sx + dx / l * 0.55, 1.35, e.sz + dz / l * 0.55);
  }
  world.fx.shot({ w: e.w, sx: e.sx, sz: e.sz, sy, pitch: e.pt || 0, muzzle, ends, hit: e.hit, flat: mine && Math.abs(me.stairY || 0) > 0.05 });
}
function updateShotFx(dt) {
  shotT = Math.max(0, shotT - dt);
  shotLight.intensity = shotT > 0 ? 40 * (shotT / 0.07) : 0;
}

// ---------------------------------------------------------------- état
let game = null, net = null;
let mode = 'menu'; // menu | playing | paused | dead | won
let yaw = 0, pitch = 0, bobT = 0, eye = CFG.player.eye;
let fadeOn = false, floorFading = false;
let deadT = 0, lockedOnce = false, lockedAt = 0, mousePrev = 0, acc = 0, last = performance.now(), time = 0;
const keys = Object.create(null);
const input = { mx: 0, mz: 0, yaw: 0, sprint: false, crouch: false, use: false, breath: false };

function show(id, on) { $(id).classList.toggle('show', on); }

function startGame(existing) {
  settings.difficulty = $('optDiff').value;
  settings.quality = $('optQual').value;
  settings.sens = parseFloat($('optSens').value);
  settings.bob = $('optBob').checked;
  settings.hud = $('optHud').checked;
  settings.scares = $('optScare').checked;
  audio.setVolume(parseFloat($('optVol').value));
  applyQuality();
  if (!existing) { // solo : la nuit est tirée ici (variante choisie dans les options, ou au hasard)
    const night = rollNight(Math.random, settings.difficulty, $('optVariant').value);
    existing = new Game({ difficulty: settings.difficulty, variant: night.variant, objectives: night.objectives });
  }
  game = existing;
  enemyMesh.setVariant(game.variant); resetScares();
  menu = null; closePanels(); ghost.group.visible = false;
  camera.fov = fov; camera.updateProjectionMatrix();
  avatars.clear();
  world.build(game);
  yaw = game.me.yaw; pitch = 0; eye = CFG.player.eye; deadT = 0; acc = 0;
  $('redflash').style.opacity = 0;
  for (const id of ['start', 'lobby', 'pause', 'dead', 'won']) show(id, false);
  $('downed').style.display = 'none'; lastQ = ''; lastTeam = ''; banner('');
  $('hud').classList.add('on');
  mode = 'playing';
  audio.start();
  showNight(game);
}

/** Carte d'ouverture : qui rôde cette nuit, et ce qu'il faudra en plus pour ouvrir la porte. */
function showNight(g) {
  const V = VARIANTS[g.variant] || VARIANTS.gardienne;
  $('nightName').textContent = V.name; $('nightTag').textContent = V.tag;
  $('nightObj').innerHTML = g.objectives.map((id) => `<li>${esc(OBJECTIVES[id].title)}</li>`).join('');
  const n = $('night'); n.classList.add('on');
  clearTimeout(showNight.t); showNight.t = setTimeout(() => n.classList.remove('on'), 7000);
}

// ---------------------------------------------------------------- coop (salon + réseau)
function defaultUrl() {
  if (location.protocol === 'http:' || location.protocol === 'https:') return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
  return 'ws://localhost:3000';
}
const savedName = (() => { try { return localStorage.getItem('lg-name') || ''; } catch (e) { return ''; } })();
$('netName').value = savedName;
$('netUrl').value = (location.protocol === 'http:' || location.protocol === 'https:') ? location.host : 'localhost:3000';
function normUrl(v) { v = v.trim(); if (!v) return defaultUrl(); if (!/^wss?:\/\//.test(v)) v = `ws://${v}`; return v; }

// ---- apparence : atelier de personnage, gardée dans le navigateur, envoyée au serveur ----
let skin = normSkin((() => { try { return JSON.parse(localStorage.getItem('lg-skin')); } catch (e) { return null; } })() || randomSkin());
const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;
new SkinEditor({ canvas: $('skinCanvas'), tabs: $('skinTabs'), body: $('skinBody'), panel: $('p-look'), randBtn: $('skinRand'), resetBtn: $('skinReset') }, skin, (s) => {
  skin = s;
  try { localStorage.setItem('lg-skin', JSON.stringify(s)); } catch (e) { /* rien */ }
});

function renderLobby(m) {
  const ul = $('lobbyList'); ul.innerHTML = '';
  m.players.forEach((pl) => {
    const li = document.createElement('li'), sw = document.createElement('i');
    sw.style.background = hex(normSkin(pl.skin, pl.id).topColor);
    li.append(sw, pl.name + (pl.id === net.id ? '  (toi)' : '')); if (pl.id === net.id) li.className = 'me'; ul.appendChild(li);
  });
  const first = m.players[0] && m.players[0].id === net.id;
  net.host = first;
  $('launchBtn').style.display = first ? '' : 'none';
  $('impRow').style.display = first ? '' : 'none';
  $('optImp').disabled = m.players.length < CFG.impostor.minPlayers;
  if ($('optImp').disabled) $('optImp').checked = false;
  $('lobbyInfo').textContent = first ? `Tu es l'hôte : lance la partie quand tout le monde est là (${m.players.length}/4).` : "L'hôte va lancer la partie…";
}
async function joinCoop() {
  $('netErr').textContent = '';
  const name = ($('netName').value.trim() || 'Élève').slice(0, 16);
  try { localStorage.setItem('lg-name', name); } catch (e) { /* rien */ }
  try {
    net = new Net({
      onLobby: (m) => { if (mode === 'dead' || mode === 'won' || mode === 'paused' || mode === 'playing') leaveToLobby(); renderLobby(m); },
      onStart: (g) => { settings.difficulty = 'normal'; startGame(g); lock(); showRole(g); },
      onAbilityFail: (a) => banner({ lure: 'Appât pas prêt', trap: 'Vise un casier libre' }[a] || '', 1200),
      onError: (msg) => { $('netErr').textContent = msg; show('lobby', false); show('start', true); },
      onClose: () => { if (net) { net = null; goMenu(); $('netErr').textContent = 'Connexion au serveur perdue.'; } },
    });
    await net.connect(normUrl($('netUrl').value), name, skin);
    show('start', false); show('lobby', true);
  } catch (e) { net = null; $('netErr').textContent = `${e.message}. Le serveur est-il lancé (npm run server) ?`; }
}
function leaveToLobby() {
  mode = 'menu'; game = null; $('hud').classList.remove('on'); $('redflash').style.opacity = 0;
  for (const id of ['pause', 'dead', 'won']) show(id, false);
  show('lobby', true); document.exitPointerLock?.();
  enterMenu();
}
/** Retour au menu principal (depuis la pause, la mort, la victoire ou une déconnexion). */
function goMenu() {
  if (net) { const n = net; net = null; n.close(); }
  mode = 'menu'; game = null; $('hud').classList.remove('on'); $('redflash').style.opacity = 0; $('downed').style.display = 'none';
  for (const id of ['lobby', 'pause', 'dead', 'won']) show(id, false);
  show('start', true); document.exitPointerLock?.();
  enterMenu();
}
document.querySelectorAll('.toMenu').forEach((b) => { b.onclick = goMenu; });

// ---------------------------------------------------------------- menu principal : panneaux + scène vivante
function closePanels() { $('start').classList.remove('wideopen'); document.querySelectorAll('.panel.open').forEach((p) => p.classList.remove('open')); document.querySelectorAll('.mi.active').forEach((b) => b.classList.remove('active')); }
document.querySelectorAll('.mi[data-panel]').forEach((b) => {
  b.onclick = () => {
    const p = $(b.dataset.panel), was = p.classList.contains('open');
    closePanels();
    if (!was) { p.classList.add('open'); b.classList.add('active'); $('start').classList.toggle('wideopen', p.classList.contains('wide')); }
    audio.menuTick?.(true);
  };
});
document.querySelectorAll('.panel .back').forEach((b) => { b.onclick = () => { closePanels(); audio.menuTick?.(true); }; });
document.querySelectorAll('.mi, .back, .btn').forEach((b) => b.addEventListener('mouseenter', () => audio.menuTick?.(false)));
// le son ne peut démarrer qu'après un geste de l'utilisateur
document.addEventListener('pointerdown', () => audio.start(), { once: true });
let menuMouse = { x: 0, y: 0 };
document.addEventListener('mousemove', (e) => { if (!game) { menuMouse.x = e.clientX / innerWidth - 0.5; menuMouse.y = e.clientY / innerHeight - 0.5; } });

/** Derrière le menu : un couloir de l'école, et elle, au bout. À chaque coupure de lumière, elle est plus près. */
let menu = null;
function enterMenu() {
  const g = new Game({ difficulty: 'normal' });
  world.build(g); avatars.clear(); ghost.group.visible = false;
  const L = g.level;
  let best = null;
  for (let r = 0; r < L.h; r++) for (let c = 0; c < L.w; c++) {
    if (L.at(c, r) !== '.' || !L.passable(c, r)) continue;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let n = 0;
      while (n < 9 && L.passable(c + dc * (n + 1), r + dr * (n + 1)) && !L.blocksSight(c + dc * (n + 1), r + dr * (n + 1)) && !L.flightAt(c + dc * (n + 1), r + dr * (n + 1))) n++;
      // un vrai couloir : murs des deux côtés au départ
      const walls = L.at(c + dr, r + dc) === '#' && L.at(c - dr, r - dc) === '#';
      const score = n + (walls ? 3 : 0);
      if (!best || score > best.score) best = { c, r, dc, dr, n, score };
    }
  }
  const x = L.cx(best.c), z = L.cz(best.r);
  menu = { g, x, z, dx: best.dc, dz: best.dr, yaw: Math.atan2(-best.dc, -best.dr), max: Math.min(8.5, best.n * 2 - 0.5), dist: 0, t: 0, jumpT: 4, black: 0, jumped: true,
    fake: { pos: { x: 0, z: 0 }, yaw: 0, state: 'patrouille', speedNow: 0, stunT: 0, suspicion: 0, floor: g.floor } };
  menu.dist = menu.max;
  // dans le menu : sa version pâle aux yeux rouges (celle des apparitions), qu'on distingue dans le noir
  enemyMesh.group.visible = false; ghost.group.visible = true;
}
function updateMenu(dt) {
  const m = menu; m.t += dt;
  // caméra : on respire, on tremble un peu, la souris fait tourner la tête
  camera.position.set(m.x, 1.6 + Math.sin(m.t * 1.4) * 0.012, m.z);
  camera.rotation.set(-0.03 - menuMouse.y * 0.06 + Math.sin(m.t * 0.7) * 0.006, m.yaw - menuMouse.x * 0.16, Math.sin(m.t * 0.5) * 0.008);
  if (camera.fov !== 70) { camera.fov = 70; camera.updateProjectionMatrix(); }
  // elle approche par à-coups, dans le noir
  m.jumpT -= dt;
  if (m.jumpT <= 0 && m.black <= 0) { m.black = 0.45; m.jumped = false; }
  let on = true;
  if (m.black > 0) {
    m.black -= dt; on = false;
    if (!m.jumped && m.black < 0.25) {
      m.jumped = true;
      const close = m.dist < 4.5;
      m.dist = close ? m.max : m.dist - 1.8 - Math.random() * 0.8;
      m.jumpT = close ? 5 : 3.5 + Math.random() * 3.5;
      if (audio.ctx) { if (close) audio.ghostSting(); else audio.heartbeat(0.5); }
    }
  }
  const f = 0.85 + (Math.random() < 0.04 ? -0.6 * Math.random() : 0); // grésille
  flash.visible = hot.visible = on;
  flash.intensity = FLASH_I * f; hot.intensity = FLASH_I * 0.7 * f;
  flash.distance = CFG.flashlight.range; hot.distance = CFG.flashlight.range * 0.8;
  flash.target.position.set(Math.sin(m.t * 0.9) * 0.25, Math.sin(m.t * 1.3) * 0.12, -6);
  m.fake.pos.x = m.x + m.dx * m.dist; m.fake.pos.z = m.z + m.dz * m.dist; m.fake.yaw = m.yaw + Math.PI;
  ghost.update(dt, m.fake, m.t);
  world.update(dt, m.g, m.t);
  dust.update(dt, camera, flash, on);
  audio.update({ x: m.x, z: m.z, yaw: m.yaw }, m.fake, m.dist, 'patrouille', { occ: 0, sameFloor: true, hdist: m.dist, power: false });
  const fear = Math.min(1, Math.max(0, (m.max - m.dist) / m.max) * 0.8 + 0.15);
  if (post.enabled) post.render(dt, { fear, gun: false });
  else renderer.render(scene, camera);
}
$('netBtn').onclick = joinCoop;
/** Mode imposteur : annonce du rôle (seulement à soi). */
function showRole(g) {
  if (!g.impostorMode) return;
  // une petite ligne grise, de même longueur pour les deux rôles : on ne devine rien en regardant l'écran du voisin
  const r = $('role');
  r.textContent = g.me.impostor ? 'rôle : imposteur · élimine-les sans te faire voir · [B] appât · [N] piéger un casier'
    : 'rôle : survivant · sors vivant · un imposteur est parmi vous';
  r.classList.add('on');
  clearTimeout(showRole.t); showRole.t = setTimeout(() => r.classList.remove('on'), 6000);
}
$('launchBtn').onclick = () => { settings.quality = $('optQual').value; settings.sens = parseFloat($('optSens').value); settings.bob = $('optBob').checked; audio.setVolume(parseFloat($('optVol').value)); applyQuality(); net.start($('optDiff').value, $('optImp').checked, $('optVariant').value); };
$('leaveBtn').onclick = () => { const n = net; net = null; n?.close(); show('lobby', false); show('start', true); enterMenu(); };

// unadjustedMovement : mouvement brut de la souris (évite les sauts de caméra de Chrome sous Windows) ; repli sans si refusé
function lock() {
  const plain = () => { try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* pas de pointer lock : on joue au clavier */ } };
  try { const p = canvas.requestPointerLock({ unadjustedMovement: true }); if (p && p.catch) p.catch(plain); } catch (e) { plain(); }
}
function pause() {
  if (mode !== 'playing') return;
  mode = 'paused'; $('pauseText').textContent = net ? 'La partie continue pour les autres : cache-toi vite !' : "L'école attend."; show('pause', true);
}
function resume() { show('pause', false); mode = 'playing'; last = performance.now(); lock(); }
const secret = installSecret({ game: () => game, net: () => net, lights: [ambLight, hemiLight], fog: scene.fog, onClose: () => { if (mode === 'paused') resume(); } });
function banner(t, ms = 3500) { const b = $('banner'); b.textContent = t; b.classList.toggle('on', !!t); clearTimeout(banner.t); if (t) banner.t = setTimeout(() => b.classList.remove('on'), ms); }

$('playBtn').onclick = () => { net?.close(); net = null; startGame(); lock(); };
$('retryBtn').onclick = () => { if (!net) { startGame(); lock(); } };
$('againBtn').onclick = () => { if (!net) { startGame(); lock(); } };
$('resumeBtn').onclick = resume;
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) { lockedOnce = true; lockedAt = performance.now(); }
  else if (lockedOnce && mode === 'playing') pause();
});
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

document.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys[e.code] = true;
  if (e.code === 'F3') { e.preventDefault(); dbg.on = !dbg.on; $('dbgHud').style.display = dbg.on ? 'block' : 'none'; }
  if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
  if (mode === 'playing' && game) {
    if (e.code === 'KeyE') { if (readingNote()) closeNote(); else if (net) net.act('use'); else game.interact(); }
    else if (e.code === 'KeyF') game.toggleFlashlight();
    else if (e.code === 'KeyG') { if (net) net.act('bottle'); else game.throwBottle(); }
    else if (e.code === 'KeyR') { if (net) net.act('battery'); else game.useBattery(); }
    else if (net && game.me.impostor && ABIL[e.code]) {
      const [a, k, label] = ABIL[e.code], left = (game.me[k] || 0) - game.t;
      if (left > 0) banner(`${label} : encore ${Math.ceil(left)} s`, 1200);
      else net.act(a, { x: game.me.pos.x, z: game.me.pos.z, yaw: game.me.yaw });
    }
    else if (/^Digit[1-5]$/.test(e.code)) selectWeapon(SLOTS[+e.code.slice(5) - 1]);
    else if (e.code === 'Tab') e.preventDefault(); // maintenir Tab : tout le HUD (voir hudFade)
    else if (e.code === 'F3') { const d = $('debug'); d.style.display = d.style.display === 'block' ? 'none' : 'block'; e.preventDefault(); }
  }
  if ((mode === 'dead' || mode === 'won') && e.code === 'KeyR' && !net) { startGame(); lock(); }
});
document.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouseHeld = false; });
// capacités de l'imposteur : touche -> [action, recharge, nom]
const ABIL = { KeyB: ['lure', 'lureT', 'Appât'], KeyN: ['trap', 'trapT', 'Piège'] };
// ---------------------------------------------------------------- armes : sélection, tir (maintenu = automatique pour le M4)
const SLOTS = ['pistol', 'shotgun', 'rifle', 'grenade', 'c4'];
let mouseHeld = false, netFireT = 0;
function selectWeapon(w) {
  if (!game || !w || !game.owns(game.me, w)) return;
  if (net) net.act('switch', { w }); else game.switchWeapon(game.me, w);
}
function cycleWeapon(dir) {
  if (!game) return;
  const owned = SLOTS.filter((w) => game.owns(game.me, w));
  if (!owned.length) return;
  const i = owned.indexOf(game.me.weapon);
  selectWeapon(owned[(i + dir + owned.length) % owned.length]);
}
function fireOnce() {
  if (net) { // le serveur fait foi ; on évite seulement d'inonder le réseau
    const W = CFG.weapons[game.me.weapon]; if (W && time < netFireT) return;
    netFireT = time + (W ? W.cooldown * 0.9 : 0.1);
    const me = game.me;
    net.act('shoot', { x: me.pos.x, z: me.pos.z, yaw: me.yaw, pt: camera.rotation.x });
  } else game.shoot(game.me, camera.rotation.x);
}
document.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || mode !== 'playing' || !game || document.pointerLockElement !== canvas) return;
  mouseHeld = true; fireOnce();
});
document.addEventListener('mouseup', (e) => { if (e.button === 0) mouseHeld = false; });
document.addEventListener('wheel', (e) => { if (mode === 'playing' && game && document.pointerLockElement === canvas) cycleWeapon(e.deltaY > 0 ? 1 : -1); }, { passive: true });
document.addEventListener('mousemove', (e) => {
  if (mode !== 'playing' || document.pointerLockElement !== canvas) return;
  // Chrome envoie parfois un mouvement énorme et faux (juste après la capture, ou quand une image rame) : on l'ignore
  // (un vrai geste rapide accélère progressivement ; un faux saut surgit de nulle part)
  const big = Math.max(Math.abs(e.movementX), Math.abs(e.movementY));
  if (performance.now() - lockedAt < 150 || (big > 200 && big > 6 * (mousePrev + 5))) { dbg.spikes++; mousePrev = 0; return; }
  mousePrev = big;
  const s = 0.0022 * settings.sens;
  yaw -= e.movementX * s;
  pitch = Math.max(-1.45, Math.min(1.45, pitch - e.movementY * s));
});

function gatherInput() {
  input.mz = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  input.mx = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  input.sprint = !!(keys.ShiftLeft || keys.ShiftRight);
  input.crouch = !!(keys.KeyC || keys.ControlLeft);
  input.use = !!keys.KeyE;
  input.breath = !!keys.Space;
  input.yaw = yaw;
}

// ---------------------------------------------------------------- événements sim -> audio/visuels
/** Murs entre nous et une source (ou 2+ si étage différent) — sert à étouffer les sons. */
function occOf(x, z, fl) {
  const me = game.me;
  if (fl === undefined || fl === me.floor) return game.level.wallRuns(me.pos.x, me.pos.z, x, z);
  return 2 + Math.abs(fl - me.floor);
}
/** Un son d'un autre étage n'est entendu que s'il vient de l'étage voisin et assez près (bruits de pas au plafond). */
function audible(x, z, fl, maxD = 30) {
  const me = game.me;
  if (fl !== undefined && Math.abs(fl - me.floor) > 1) return false;
  return Math.hypot(x - me.pos.x, z - me.pos.z) < maxD;
}
function handleEvents() {
  for (const e of game.events) {
    switch (e.type) {
      case 'playerStep':
        if (e.pid === game.me.id) audio.step(e.mode, game.me.stairProgress > 0 ? 'stairs' : 'floor');
        else if (audible(e.x, e.z, e.floor, 24)) audio.stepAt(e.x, e.z, e.mode, occOf(e.x, e.z, e.floor));
        break;
      case 'enemyStep': if (audible(e.x, e.z, e.floor, 26)) audio.enemyStep(e.x, e.z, e.run, occOf(e.x, e.z, e.floor)); break;
      case 'door': if (audible(e.door.x, e.door.z, e.floor, 36)) audio.door(e.door.x, e.door.z, e.open, true, occOf(e.door.x, e.door.z, e.floor)); break;
      case 'bottleBreak': if (audible(e.x, e.z, e.floor, 40)) audio.glass(e.x, e.z, occOf(e.x, e.z, e.floor)); break;
      case 'wardrobeOpen': world.openWardrobe(e.wardrobe.id); if (game.enemy.floor === game.me.floor) audio.wardrobeCreak(e.wardrobe.x, e.wardrobe.z, occOf(e.wardrobe.x, e.wardrobe.z)); break;
      case 'floor': {
        if (e.pid !== game.me.id) { if (e.floor === game.me.floor || e.from === game.me.floor) audio.step('walk'); break; }
        yaw = e.yaw ?? yaw; pitch = 0;
        $('fade').style.opacity = 1; floorFading = true;
        world.build(game);
        audio.step('walk'); audio.door(game.player.pos.x, game.player.pos.z, true);
        setTimeout(() => { $('fade').style.opacity = 0; floorFading = false; }, 260);
        break;
      }
      case 'enemyArrive': if (audible(e.x, e.z, e.floor, 60)) audio.door(e.x, e.z, true, true, occOf(e.x, e.z, e.floor)); break;
      case 'pickup': audio.pickup(e.kind); if (e.pid === game.me.id) banner(PICK[e.kind] || '', 1800); break;
      case 'unlock': audio.unlock(); break;
      case 'locked': audio.locked(); break;
      case 'click': audio.click(); break;
      case 'throw': audio.whoosh(); break;
      case 'shot': {
        if (e.pid === game.me.id) {
          const k = { shotgun: [0.11, 0.02], rifle: [0.016, 0.01], pistol: [0.045, 0.012] }[e.w] || [0.045, 0.012];
          vm.fire(e.w); flashBoost = e.w === 'shotgun' ? 0.09 : 0.06; recoil += k[0]; yaw += (Math.random() - 0.5) * k[1]; audio.gunshot(e.w);
          if (e.w === 'shotgun') shake = Math.max(shake, 0.25);
        } else if (audible(e.sx, e.sz, e.floor, 50)) audio.gunshotAt(e.sx, e.sz, occOf(e.sx, e.sz, e.floor), e.w);
        if (e.floor === game.me.floor) shotFx(e);
        break;
      }
      case 'dryfire': if (e.pid === game.me.id) { vm.dry(); audio.click(); } break;
      case 'weapon': if (e.pid === game.me.id) audio.weaponFoley('switch'); break;
      case 'grenadeThrow': if (e.pid === game.me.id) { vm.fire('grenade'); audio.weaponFoley('pin'); setTimeout(() => audio.whoosh(), 280); } break;
      case 'grenadeLand': if (e.floor === game.me.floor && audible(e.x, e.z, e.floor, 20)) audio.weaponFoley('clink'); break;
      case 'c4Plant': if (e.pid === game.me.id) { vm.fire('c4'); audio.weaponFoley('plant'); } break;
      case 'c4Detonate': if (e.pid === game.me.id) { vm.fire('c4', { detonate: true }); audio.click(); } break;
      case 'explosion': {
        const me = game.me, d = Math.hypot(e.x - me.pos.x, e.z - me.pos.z), same = e.floor === me.floor;
        if (same) { world.explode(e.x, e.z, e.r); shake = Math.max(shake, Math.max(0.15, 1.2 - d / 12)); if (d < 8) hurtT = Math.max(hurtT, 0.5 * (1 - d / 8)); if (d < 14 && world.fx.L && world.fx.L.los(me.pos.x, me.pos.z, e.x, e.z)) blastT = Math.max(blastT, 1 - d / 14); if (d < 6) audio.ringing?.(1 - d / 6); }
        else if (Math.abs(e.floor - me.floor) === 1) shake = Math.max(shake, 0.2);
        audio.explosion(e.x, e.z, occOf(e.x, e.z, e.floor), same ? 1 : 0.5);
        break;
      }
      case 'enemyHit':
        if (e.floor === game.me.floor) {
          audio.enemyHurt?.();
          if (e.w === 'blast') { const a = Math.random() * Math.PI * 2; world.fx.bloodSpray(new THREE.Vector3(e.x, 1.1, e.z), new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), 1.5); }
        }
        break;
      case 'enemyStun': if (e.floor === game.me.floor) audio.enemyHurt?.(); break;
      case 'enemyBlink': { // Revenante : disparition / réapparition
        if (e.floor !== game.me.floor) break;
        audio.blink(e.fx, e.fz, occOf(e.fx, e.fz, e.floor), true);
        setTimeout(() => audio.blink(e.x, e.z, occOf(e.x, e.z, e.floor), false), 350);
        enemyMesh.fadeIn = 0;
        if (e.why === 'light') { banner('Elle s\'est évanouie dans la lumière…', 2500); flickerUntil = time + 0.6; }
        break;
      }
      case 'relay': if (audible(e.x, e.z, e.floor, 80)) { audio.relay(e.x, e.z, occOf(e.x, e.z, e.floor)); if (e.floor === game.me.floor) flickerUntil = time + 1.2; } break;
      case 'enemyFlee': {
        const same = e.floor === game.me.floor;
        audio.scream(e.x, e.z, same ? occOf(e.x, e.z, e.floor) : 2 + Math.abs(e.floor - game.me.floor));
        if (same) { banner('Elle hurle… et s\'enfuit se soigner', 3500); shake = Math.max(shake, 0.3); }
        break;
      }
      case 'friendlyFire': if (e.pid === game.me.id) { banner('On t\'a tiré dessus !', 2500); } break;
      case 'hide': audio.hideSound(); if (e.pid === game.me.id) { yaw = game.me.yaw; pitch = 0; } break;
      case 'unhide': audio.hideSound(); if (e.pid === game.me.id) { yaw = game.me.yaw; if (scareT < 60 && Math.random() < 0.22) { forceScare = 'face'; scareT = 0.7; } } break;
      case 'fuseIn': audio.fuseIn?.(); break;
      case 'power': audio.power?.(); banner('LE COURANT EST REVENU — elle a entendu le bruit…', 5000); break;
      case 'quest': if (e.id !== 'power') { audio.questDone?.(); banner(`✔ ${e.title}`, 3500); } break;
      case 'medkit': audio.pickup('medkit'); break;
      case 'battery': audio.click(); break;
      case 'down': if (e.pid === game.me.id && game.players.length > 1) { audio.scare(); } break;
      case 'revived': if (e.pid === game.me.id) { $('downed').style.display = 'none'; banner('Tu es relevé !', 2500); } audio.pickup('medkit'); break;
      case 'escaped': if (e.pid === game.me.id) banner(game.state === 'playing' ? (game.impostorMode ? 'Sorti vivant !' : 'Tu es dehors ! Aide tes amis à sortir…') : '', 6000); break;
      case 'enemyGrab': if (e.pid === game.me.id) hurtT = 1; if (e.pid === game.me.id && e.res === 'saved') { audio.scare(); $('redflash').style.opacity = 1; setTimeout(() => { $('redflash').style.opacity = 0; }, 500); } break;
      case 'enemyState':
        if (e.state === S.CHASE && game.variant === 'coureuse' && game.enemy.floor === game.me.floor) audio.scream(game.enemy.pos.x, game.enemy.pos.z, occOf(game.enemy.pos.x, game.enemy.pos.z, game.enemy.floor)); // la Coureuse hurle en démarrant
        if (e.state === S.CHASE && audio.ctx) {
          audio.tone(audio.master, { f0: 233, f1: 196, type: 'sawtooth', dur: 0.7, vol: 0.12, attack: 0.02 });
          audio.burst(audio.master, { freq: 1500, q: 0.6, type: 'bandpass', dur: 0.5, vol: 0.25 });
        }
        break;
      case 'rage': banner(e.text, 4500); if (audio.ctx) { audio.tone(audio.master, { f0: 70, f1: 46, type: 'sawtooth', dur: 1.6, vol: 0.18, attack: 0.05 }); audio.burst(audio.master, { freq: 220, q: 0.7, dur: 1.2, vol: 0.2 }); } break;
      case 'gasp': if (e.pid === game.me.id) { audio.pant(); setTimeout(() => audio.pant(), 260); } break;
      case 'breathe': if (e.pid === game.me.id) audio.breathe?.(); break;
      case 'wardrobeMiss': if (e.pid === game.me.id) banner('…elle referme. Elle ne t\'a pas vu.', 2500); break;
      case 'finished': if (e.pid === game.me.id) { audio.scare(); banner('Achevé…', 3000); } lastTeam = ''; break;
      case 'exposed':
        if (e.pid === game.me.id) { banner('On t\'a vu ! Tu es démasqué', 4500); audio.scare(); }
        else banner(`${e.name} est l'imposteur !`, 5000);
        lastTeam = '';
        break;
      case 'trap':
        if (e.floor === game.me.floor) audio.trapSlam?.(e.x, e.z, occOf(e.x, e.z, e.floor));
        if (e.pid === game.me.id) { hurtT = 0.6; banner('Piégé ! La porte du casier est bloquée…', 3000); }
        break;
      case 'worldEvent': {
        const me = game.me;
        if (e.kind === 'hunt' && e.pid === me.id) banner('Elle t\'a flairé… CACHE-TOI', 5000);
        else banner(e.text, e.kind === 'alarmEnd' ? 2500 : 5500);
        if (e.kind === 'away') audio.distantCrash();
        else if (e.kind === 'supply') { audio.unlock?.(); }
        else if (e.kind === 'hunt') { audio.tone(audio.master, { f0: 70, f1: 46, type: 'sawtooth', dur: 1.4, vol: 0.16, attack: 0.05 }); }
        else if (e.kind === 'flicker') flickerUntil = time + 6;
        else if (e.kind === 'reveal' && e.floor === me.floor) audio.pickup?.('fuse');
        break;
      }
      case 'read': if (e.pid === game.me.id) openNote(e.n); break;
      case 'capture': onCapture(e); break;
      case 'win': onWin(e); break;
    }
  }
  game.events.length = 0;
}

/** Fin d'une partie en mode imposteur : chacun gagne ou perd selon son camp, et on révèle l'imposteur. */
function impostorEnd(e) {
  // chacun pour soi : un survivant gagne s'il est sorti ; l'imposteur gagne si personne n'est sorti
  const me = game.me, out = game.players.filter((o) => !o.impostor && o.escaped).length, tot = game.players.filter((o) => !o.impostor).length;
  const iWin = me.impostor ? e.winner === 'impostor' : me.escaped;
  const who = e.imp === me.id ? 'C\'était toi.' : `L'imposteur était ${esc(e.impName || '?')}.`;
  mode = iWin ? 'won' : 'dead'; deadT = iWin ? 0 : 1.2;
  if (iWin) {
    audio.win();
    $('wonTitle').textContent = me.impostor ? 'Personne n\'est sorti.' : 'Sorti vivant.';
    $('wonText').innerHTML = (me.impostor ? 'Tu les as tous gardés à l\'intérieur. ' : `${out}/${tot} survivant(s) dehors. `) + who;
    $('wonTime').textContent = '';
    $('againBtn').style.display = 'none';
    setTimeout(() => { if (mode === 'won') { document.exitPointerLock?.(); show('won', true); } }, 900);
  } else {
    $('deadTitle').textContent = me.impostor ? 'Ils se sont échappés.' : 'Tu n\'es pas sorti.';
    $('deadText').innerHTML = (me.impostor ? `${out}/${tot} survivant(s) ont passé la porte. ` : out ? `${out}/${tot} survivant(s) dehors, mais pas toi. ` : 'Personne n\'est sorti. ') + who + ' Retour au salon dans quelques secondes…';
    $('retryBtn').style.display = 'none';
    audio.scare();
  }
}
function onCapture(e) {
  if (e && e.winner) { impostorEnd(e); return; }
  $('deadTitle').textContent = 'Elle t\'a trouvé';
  mode = 'dead'; deadT = 0;
  $('deadText').textContent = net ? 'Toute l\'équipe est à terre. Retour au salon dans quelques secondes…' : 'Cache-toi hors de sa vue, joue avec le bruit, ferme les portes derrière toi.';
  $('retryBtn').style.display = net ? 'none' : '';
  audio.scare();
  $('redflash').style.opacity = 1;
}
function onWin(e) {
  if (e && e.winner) { impostorEnd(e); return; }
  $('wonTitle').textContent = 'Dehors.'; $('wonText').textContent = `L'air froid de la nuit. Tu as échappé à ${(VARIANTS[game.variant] || VARIANTS.gardienne).name}.`;
  mode = 'won'; deadT = 0;
  audio.win();
  const s = Math.round(game.t);
  const left = game.players.filter((o) => !o.escaped).length;
  $('wonTime').textContent = `Temps : ${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s.` + (left ? ` ${left} élève(s) n'ont pas pu sortir.` : game.players.length > 1 ? ' Toute l\'équipe est dehors !' : '');
  $('againBtn').style.display = net ? 'none' : '';
  setTimeout(() => { if (mode === 'won') { document.exitPointerLock?.(); show('won', true); } }, 900);
}

// ---------------------------------------------------------------- HUD
const PICK = { pistol: 'Pistolet ! Clic gauche pour tirer — le bruit va l\'attirer', ammo: 'Munitions récupérées',
  shotgun: 'Fusil à pompe ! [2] — dévastateur de près, mais il réveille tout le bâtiment', rifle: 'M4 ! [3] — maintiens le clic, il faut plusieurs balles pour la sonner',
  shells: 'Cartouches récupérées', rifleAmmo: 'Chargeur de M4 récupéré', grenade: 'Grenade ! [4] — clic pour la lancer, elle explose 2 s après', c4: 'C4 ! [5] — clic pour poser, re-clic pour faire sauter', key: "Clé de l'entrée récupérée", fuse: 'Fusible récupéré', badge: 'Le badge de la surveillante. Sa photo est grattée au couteau.', code: 'Un fragment du code', photo: 'Une photo d\'elle… elle sait que tu l\'as prise', relay: 'Relais réarmé — tout le bâtiment l\'a entendu', usb: 'Clé USB récupérée', battery: 'Pile récupérée (R pour l\'utiliser)', bottle: 'Bouteille récupérée', medkit: 'Trousse de secours récupérée' };
let lastQ = '';
const bars = $('noiseBars');
for (let i = 0; i < 6; i++) bars.appendChild(document.createElement('span'));
let lastObj = '', lastPrompt = '', lastTeam = '', lastBar = '';
function updateGhost(dt) {
  const me = game.me;
  if (ghostOn) {
    ghostOn.t += dt;
    const dx = ghostOn.fake.pos.x - me.pos.x, dz = ghostOn.fake.pos.z - me.pos.z, d = Math.hypot(dx, dz);
    let rel = Math.atan2(-dx, -dz) - yaw; while (rel > Math.PI) rel -= 2 * Math.PI; while (rel < -Math.PI) rel += 2 * Math.PI;
    if (Math.abs(rel) < 0.06 && flash.visible) ghostOn.seen += dt;
    if (ghostOn.t > 2.6 || d < 5.5 || ghostOn.seen > 0.35 || me.floor !== ghostOn.floor || mode !== 'playing') {
      ghost.group.visible = false;
      if (ghostOn.seen > 0.35 || d < 5.5) { audio.ghostSting(); hurtT = Math.max(hurtT, 0.25); shake = Math.max(shake, 0.15); }
      ghostOn = null;
    } else ghost.update(dt, ghostOn.fake, time);
    return;
  }
  if (mode !== 'playing' || me.hidden || me.down || !flash.visible) return;
  ghostT -= dt;
  if (ghostT > 0) return;
  ghostT = 12; // réessaie bientôt si l'endroit ne s'y prête pas
  const en = game.enemy, L = game.level;
  if (en.floor === me.floor && en.dist < 25) return; // pas quand la vraie est là
  // un peu sur le côté du regard : on l'aperçoit du coin de l'œil, elle s'évanouit quand on la fixe
  const sgn = Math.random() < 0.5 ? -1 : 1;
  let spot = null;
  for (const side of [0.18, -0.18, 0.11, -0.11, 0.07, -0.07]) {
    const gy = yaw + side * sgn, fx = -Math.sin(gy), fz = -Math.cos(gy);
    for (let d = 12; d >= 8 && !spot; d -= 1) {
      const x = me.pos.x + fx * d, z = me.pos.z + fz * d;
      if (L.passable(L.cellOf(x), L.cellOf(z)) && L.los(me.pos.x, me.pos.z, x, z)) spot = { x, z };
    }
    if (spot) break;
  }
  if (spot) {
    const { x, z } = spot;
    ghostOn = { t: 0, seen: 0, floor: me.floor, fake: { pos: { x, z }, yaw: yaw + Math.PI, state: 'patrouille', speedNow: 0, stunT: 0, suspicion: 0, floor: me.floor } };
    ghost.update(0.016, ghostOn.fake, time); ghost.group.visible = true;
    ghostT = 150 + Math.random() * 120;
  }
}

// ---- jumpscares : rares, scénarisés, jamais quand la vraie est tout près (seulement pour soi) ----
let scareT = 90, scare = null, lastScare = '', forceScare = null;
function resetScares() { scareT = 75 + Math.random() * 45; scare = null; lastScare = ''; forceScare = null; }
/** Point à d mètres derrière le joueur (légèrement décalé de « side » radians). */
function behindMe(d, side = 0) { const me = game.me, a = yaw + Math.PI + side; return { x: me.pos.x - Math.sin(a) * d, z: me.pos.z - Math.cos(a) * d }; }
function startScare(kind) {
  const me = game.me, L = game.level, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  switch (kind) {
    case 'face': { // la lampe meurt… quand elle revient, elle est là, et elle se jette sur toi
      if (!flash.visible || me.hidden) return false;
      let d = 2.6;
      for (; d > 1.4; d -= 0.2) if (L.passable(L.cellOf(me.pos.x + fx * d), L.cellOf(me.pos.z + fz * d)) && L.los(me.pos.x, me.pos.z, me.pos.x + fx * d, me.pos.z + fz * d)) break;
      if (d <= 1.4) return false;
      audio.click(); scare = { kind, t: 0, dark: 1, d };
      return true;
    }
    case 'slam': { // une porte claque juste derrière toi
      if (me.hidden) return false;
      let best = null, bd = 12;
      for (const dr of L.doors.values()) {
        const dx = dr.x - me.pos.x, dz = dr.z - me.pos.z, dd = Math.hypot(dx, dz);
        if (dd > 2 && dd < bd && (dx * fx + dz * fz) / dd < -0.2) { bd = dd; best = dr; }
      }
      if (!best) return false;
      const occ = occOf(best.x, best.z, me.floor);
      audio.door(best.x, best.z, false, true, occ); audio.trapSlam(best.x, best.z, occ);
      shake = Math.max(shake, 0.25); setTimeout(() => audio.heartbeat(0.7), 500);
      return true;
    }
    case 'locker': { // un casier s'ouvre en grand, tout seul, devant toi
      if (me.hidden) return false;
      const w = L.wardrobes.find((o) => {
        const dx = o.x - me.pos.x, dz = o.z - me.pos.z, dd = Math.hypot(dx, dz);
        return dd > 2.5 && dd < 10 && (dx * fx + dz * fz) / dd > 0.5 && !game.players.some((p) => p.hidden === o) && L.los(me.pos.x, me.pos.z, o.exitPos.x, o.exitPos.z);
      });
      if (!w) return false;
      world.openWardrobe(w.id); audio.trapSlam(w.x, w.z, occOf(w.x, w.z, me.floor)); shake = Math.max(shake, 0.15);
      return true;
    }
    case 'whisper': audio.whisper(Math.random() < 0.5 ? -1 : 1); setTimeout(() => audio.heartbeat(0.6), 900); return true;
    case 'steps': scare = { kind, t: 0, n: 0, side: (Math.random() - 0.5) * 0.6 }; return true; // quelqu'un court vers toi par-derrière… puis plus rien
    case 'knock': { // dans le casier : trois coups contre la porte
      if (!me.hidden || !audio.ctx) return false;
      for (let i = 0; i < 3; i++) audio.burst(audio.master, { freq: 260, dur: 0.12, vol: 1.1, at: 0.6 + i * 0.38 });
      setTimeout(() => { shake = Math.max(shake, 0.2); }, 650);
      return true;
    }
    default: return false;
  }
}
function updateScares(dt) {
  const me = game.me, en = game.enemy;
  if (scare) {
    const s = scare; s.t += dt;
    if (mode !== 'playing' || me.down) { if (s.kind === 'face') ghost.group.visible = false; scare = null; return; }
    if (s.kind === 'steps') {
      if (s.t > 0.4 + s.n * 0.27 && s.n < 6) { const p = behindMe(8 - s.n * 1.1, s.side); audio.enemyStep(p.x, p.z, true, 0); s.n++; }
      if (s.t > 2.8) { scare = null; if (Math.random() < 0.5) audio.whisper(s.side > 0 ? 1 : -1); }
      return;
    }
    // 'face'
    if (s.t > 0.9 && s.dark === 1) s.dark = 2; // la lampe grésille avant de revenir
    if (s.t > 1.5 && s.dark) { // la lumière revient : elle est là
      s.dark = 0; s.on = 0;
      audio.jumpscare(); shake = Math.max(shake, 0.6); hurtT = Math.max(hurtT, 0.55); flashBoost = 0.05;
      ghost.group.visible = true;
    }
    if (!s.dark) {
      s.on += dt;
      const k = Math.min(1, s.on / 0.22), d = s.d - (s.d - 0.7) * k * k; // elle se jette sur toi
      const fake = { pos: { x: me.pos.x - Math.sin(yaw) * d, z: me.pos.z - Math.cos(yaw) * d }, yaw: yaw + Math.PI, state: S.CHASE, speedNow: 3, stunT: 0, suspicion: 1, floor: me.floor };
      ghost.update(dt, fake, time); ghost.group.position.y = eye - 2.15;
      if (s.on > 0.42) { ghost.group.visible = false; scare = null; }
    }
    return;
  }
  if (!settings.scares || mode !== 'playing' || me.down || me.escaped || readingNote() || ghostOn) return;
  scareT -= dt;
  if (scareT > 0) return;
  if (en.floor === me.floor && (en.dist < 14 || en.state === S.CHASE)) { scareT = 8; return; } // pas quand la vraie est là
  let kind = forceScare; forceScare = null;
  if (!kind) {
    const W = (me.hidden ? [['knock', 3], ['whisper', 2]] : [['face', 2], ['slam', 3], ['locker', 2], ['whisper', 2], ['steps', 3]]).filter(([k]) => k !== lastScare);
    let r = Math.random() * W.reduce((a, [, w]) => a + w, 0); kind = W[0][0];
    for (const [k, w] of W) if ((r -= w) <= 0) { kind = k; break; }
  }
  if (startScare(kind)) { lastScare = kind; scareT = 100 + Math.random() * 100; } else scareT = 5;
}

// ---- notes à lire ----
let noteOpenAt = null;
function openNote(n) {
  const N = NOTES[n]; if (!N) return;
  $('noteTitle').textContent = N.title; $('noteText').textContent = N.text;
  $('note').classList.add('on'); noteOpenAt = { x: game.me.pos.x, z: game.me.pos.z };
  audio.pickup?.('usb');
}
function readingNote() { return $('note').classList.contains('on'); }
function closeNote() { $('note').classList.remove('on'); noteOpenAt = null; }

// ---- HUD discret : chaque bloc réapparaît quand son contenu change, puis s'efface ----
const hudSeen = {};
function hudFade(id, sig, keep = 5) {
  const el = $(id); if (!el) return;
  el.classList.add('hud-fade');
  const h = hudSeen[id] || (hudSeen[id] = { sig: null, t: -99 });
  if (sig !== h.sig) { h.sig = sig; h.t = time; }
  const show = !settings.hud || keys.Tab || mode !== 'playing' || time - h.t < keep;
  el.classList.toggle('idle', !show);
}

/** Flèche vers le prochain objectif (ou l'escalier qui y mène). */
function updateGuide(p) {
  const el = $('guide');
  const gd = mode === 'playing' && !p.hidden ? game.guide(p) : null;
  el.classList.toggle('off', !gd);
  if (!gd) return;
  const dx = gd.x - p.pos.x, dz = gd.z - p.pos.z, d = Math.hypot(dx, dz);
  let rel = Math.atan2(-dx, -dz) - yaw; while (rel > Math.PI) rel -= 2 * Math.PI; while (rel < -Math.PI) rel += 2 * Math.PI;
  $('guideArrow').style.transform = `rotate(${(-rel * 180 / Math.PI).toFixed(0)}deg)`;
  const t = gd.stairs ? `Escalier ${gd.stairs === 'up' ? '↑ monter' : '↓ descendre'} · ${Math.round(d)} m  →  ${gd.final.label}` : `${gd.label} · ${Math.round(d)} m`;
  if ($('guideText').textContent !== t) $('guideText').textContent = t;
}

function updateHud() {
  const p = game.me, en = game.enemy;
  updateGuide(p);
  const tgt = mode === 'playing' ? game.findInteractable(p) : null;
  const pt = tgt ? tgt.label : '';
  if (pt !== lastPrompt) { $('promptText').textContent = pt; lastPrompt = pt; }
  $('prompt').classList.toggle('on', !!tgt);
  $('cross').classList.toggle('act', !!tgt);
  const m = p.message;
  const showMsg = m && game.t - m.t < 3.2;
  if (showMsg) $('msg').textContent = m.text;
  $('msg').classList.toggle('on', !!showMsg);
  if (game.objective !== lastObj) { $('objText').textContent = game.objective; lastObj = game.objective; }
  const qs = game.quests.map((q) => `<div class="${q.done ? 'done' : ''} ${q.optional ? 'opt' : ''}">${q.done ? '✔' : '▫'} ${q.title}${q.goal > 1 && !q.done ? ` (${q.progress}/${q.goal})` : ''}${q.optional && !q.done ? ' — optionnel' : ''}</div>`).join('');
  if (qs !== lastQ) { $('quests').innerHTML = `<b>Quêtes</b>${qs}`; lastQ = qs; }
  if (game.players.length > 1) {
    const tm = game.players.filter((o) => o !== p).map((o) => `<div class="${o.dead ? 'dead' : o.down ? 'down' : o.escaped ? 'out' : ''}">${esc(o.name)} · ${o.escaped ? 'dehors' : o.dead ? 'MORT' : o.down ? 'À TERRE' : game.impostorMode ? '…' : game.building.names[o.floor]}${o.exposed ? ' · IMPOSTEUR' : ''}</div>`).join('');
    if (tm !== lastTeam) { $('team').innerHTML = tm; lastTeam = tm; }
  }
  const fn = game.building.names[p.floor];
  if ($('floorLabel').textContent !== fn) $('floorLabel').textContent = fn;
  $('slotKey').classList.toggle('has', p.hasKey);
  $('bottleCount').textContent = p.inv.bottles; $('slotBottle').classList.toggle('has', p.inv.bottles > 0);
  $('fuseCount').textContent = p.inv.fuses; $('slotFuse').classList.toggle('has', p.inv.fuses > 0);
  $('batCount').textContent = p.inv.batteries; $('slotBat').classList.toggle('has', p.inv.batteries > 0);
  $('medCount').textContent = p.inv.medkits; $('slotMed').classList.toggle('has', p.inv.medkits > 0);
  { // arme en main + munitions ; barre des armes possédées (1-5)
    const W = p.weapon && CFG.weapons[p.weapon], n = W ? p.inv[W.ammo] : 0;
    $('slotGun').style.display = W ? '' : 'none';
    if (W) { $('gunName').textContent = W.name; $('ammoCount').textContent = p.weapon === 'c4' && p.charge ? 'posé' : n; $('slotGun').classList.toggle('has', n > 0 || !!p.charge); }
    const bar = SLOTS.map((w, i) => (game.owns(p, w) ? `<span class="${w === p.weapon ? 'cur' : ''}">${i + 1} ${CFG.weapons[w].name}${w === 'grenade' || w === 'c4' ? ` ×${p.inv[CFG.weapons[w].ammo]}` : ''}</span>` : '')).join('');
    if (bar !== lastBar) { $('weapons').innerHTML = bar; lastBar = bar; }
  }
  $('batteryBar').style.width = `${p.battery * 100}%`;
  $('battery').classList.toggle('low', p.battery < CFG.flashlight.low);
  { // imposteur : capacités et « on te voit »
    const ih = $('impHud'), on = game.impostorMode && p.impostor && !p.down && mode === 'playing';
    ih.classList.toggle('on', on);
    if (on) {
      const cd = (k) => Math.ceil((p[k] || 0) - game.t);
      const lure = cd('lureT') > 0 ? `[B] ${cd('lureT')} s` : '[B] appât';
      const it = game.findInteractable(p), trap = cd('trapT') > 0 ? `[N] ${cd('trapT')} s` : it && it.kind === 'wardrobe' ? '[N] piéger ce casier' : '[N] piège';
      // quelqu'un te regarde : l'action serait vue (et tu serais démasqué)
      const seen = p.exposed ? 'DÉMASQUÉ' : game.witnesses(p).length ? '● on te voit' : '○ personne ne te voit';
      const t = `${lure}   ${trap}\n${seen}`;
      if (ih.textContent !== t) ih.textContent = t;
      ih.classList.toggle('seen', !p.exposed && game.witnesses(p).length > 0);
    }
  }
  if (p.down && game.players.length > 1 && game.state === 'playing') {
    $('downed').style.display = 'flex';
    $('downedTitle').textContent = p.dead ? 'MORT' : 'À TERRE';
    $('downedText').textContent = p.dead ? 'On t\'a achevé. Tu ne peux plus être relevé — regarde la suite en silence.' : 'Un coéquipier peut te relever (il maintient E près de toi).';
    $('reviveFill').style.width = `${Math.min(100, (p.reviveT / CFG.revive.time) * 100)}%`;
  } else if ($('downed').style.display !== 'none') $('downed').style.display = 'none';
  const st = $('stamina');
  st.classList.toggle('on', p.stamina < CFG.player.stamina.max - 0.5);
  st.classList.toggle('low', p.exhausted);
  $('staminaBar').style.width = `${(p.stamina / CFG.player.stamina.max) * 100}%`;
  const lvl = Math.ceil(p.noise * 6);
  [...bars.children].forEach((b, i) => { b.className = i < lvl ? (i >= 4 ? 'on hot' : 'on') : ''; });
  const aw = en.floor !== p.floor ? 0 : en.state === S.CHASE ? 1 : en.suspicion;
  $('aware').classList.toggle('on', aw > 0.03);
  $('awareBar').style.width = `${aw * 100}%`;
  $('hideview').style.opacity = p.hidden ? 1 : 0;
  if (p.hidden) {
    $('breathBar').style.width = `${(p.breath / CFG.breath.max) * 100}%`;
    $('breathHint').classList.toggle('hold', p.holdingBreath);
    $('breathHint').classList.toggle('low', p.breath < CFG.breath.max * 0.3 || p.breathLock > 0);
  }
  { // HUD discret
    const W = p.weapon && CFG.weapons[p.weapon];
    hudFade('obj', game.objective, 8);
    hudFade('quests', lastQ, settings.hud ? 0 : 99); // la liste complète : seulement avec Tab
    hudFade('inv', [p.hasKey, p.inv.bottles, p.inv.fuses, p.inv.batteries, p.inv.medkits, p.weapon, W ? p.inv[W.ammo] : 0].join(), 5);
    hudFade('weapons', lastBar, 4);
    hudFade('battery', p.battery < CFG.flashlight.low ? time : Math.round(p.battery * 10) + (p.flashlight ? 'on' : 'off'), 3);
    hudFade('noise', p.noise > 0.08 ? time : 0, 1.5);
    hudFade('team', lastTeam, 6);
    // la note se referme si on s'éloigne
    if (noteOpenAt && Math.hypot(p.pos.x - noteOpenAt.x, p.pos.z - noteOpenAt.z) > 1.2) closeNote();
  }
  const d = $('debug');
  if (d.style.display === 'block') {
    d.textContent = `état: ${en.state}\nsuspicion: ${en.suspicion.toFixed(2)}\nvoit: ${en.seeing}\ndist: ${en.dist.toFixed(1)} m\n` +
      `ouïe: ${game.lastHeard ? game.lastHeard.type + ' ' + game.lastHeard.dist.toFixed(1) + '/' + game.lastHeard.eff.toFixed(1) : '-'}\n` +
      `pixelRatio: ${pixelRatio.toFixed(2)}  frame: ${frameEma.toFixed(1)} ms\nblocages ennemie: ${game.stuckCount || 0}`;
  }
}

// ---------------------------------------------------------------- caméra
function updateCamera(dt) {
  const p = game.me;
  // recul : la vue saute vers le haut puis revient en grande partie (on garde ~30 % de relèvement)
  if (recoil > 0) { const r = Math.min(recoil, dt * 0.9); recoil -= r; camKick += r; pitch = Math.min(1.45, pitch + r * 0.3); }
  camKick = Math.max(0, camKick - camKick * Math.min(1, dt * 9));
  let cy = yaw, cp = pitch + camKick * 0.7;
  if (p.hidden) { // on peut regarder un peu à travers les fentes de l'armoire
    const base = p.yaw;
    let off = ((yaw - base + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    off = Math.max(-0.7, Math.min(0.7, off));
    yaw = base + off; cy = yaw;
    pitch = Math.max(-0.45, Math.min(0.45, pitch)); cp = pitch;
  }
  if (mode === 'dead') { // elle te fait face
    const en = game.enemy;
    if (en.floor !== p.floor) { /* pas de face-à-face sans elle */ } else {
    const ty = Math.atan2(-(en.pos.x - p.pos.x), -(en.pos.z - p.pos.z));
    let d = ty - yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    yaw += d * Math.min(1, dt * 8); cy = yaw; pitch += (0.12 - pitch) * Math.min(1, dt * 6); cp = pitch; }
  }
  const targetEye = p.down ? 0.35 : p.hidden ? 1.35 : p.crouching ? CFG.player.eyeCrouch : CFG.player.eye;
  eye += (targetEye - eye) * Math.min(1, dt * 10);
  let bob = 0, sway = 0;
  const sp = Math.hypot(p.vel.x, p.vel.z);
  if (settings.bob && sp > 0.3 && mode === 'playing') {
    bobT += dt * (3 + sp * 1.6);
    bob = Math.sin(bobT * 2) * 0.018 * Math.min(1, sp / 2.6);
    sway = Math.cos(bobT) * 0.004 * Math.min(1, sp / 2.6);
  }
  // respiration au repos, plus marquée à bout de souffle
  const breathe = Math.sin(time * (p.exhausted ? 5 : 1.6)) * (p.exhausted ? 0.012 : 0.004);
  // secousse (explosion, fusil à pompe)
  shake = Math.max(0, shake - dt * 1.6);
  const sk = shake * shake * 0.06;
  camera.position.set(p.pos.x + (Math.random() - 0.5) * sk, eye + bob + breathe + p.stairY + (Math.random() - 0.5) * sk, p.pos.z + (Math.random() - 0.5) * sk);
  // pas chassé : la tête penche légèrement du côté où l'on va
  lean += ((mode === 'playing' && !p.hidden && !p.down ? -(input.mx || 0) * (p.sprinting ? 0.03 : 0.02) : 0) - lean) * Math.min(1, dt * 6);
  camera.rotation.set(cp, cy, sway + lean);
  // champ de vision : s'élargit en courant
  const tf = p.sprinting ? 82 : 74;
  if (Math.abs(fov - tf) > 0.05) { fov += (tf - fov) * Math.min(1, dt * 5); camera.fov = fov; camera.updateProjectionMatrix(); }
  // la lampe suit le regard avec un peu d'inertie et se balance avec la marche
  let dy = cy - lagYaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
  lagYaw += dy * Math.min(1, dt * 11); lagPitch += (cp - lagPitch) * Math.min(1, dt * 11);
  let oy = lagYaw - cy; while (oy > Math.PI) oy -= 2 * Math.PI; while (oy < -Math.PI) oy += 2 * Math.PI;
  const op = lagPitch - cp;
  flash.target.position.set(Math.sin(oy) * -6 + sway * 40 + Math.cos(bobT) * 0.05, Math.sin(op) * 6 + bob * 4, -6);
}

// ---------------------------------------------------------------- diagnostic (F3)
const dbg = { on: false, spikes: 0, n: 0, sum: 0, worst: 0, hitches: 0, jumps: 0, ejumps: 0, lastJump: 0, t: 0, p: null, e: null, text: '' };
{ const d = document.createElement('div'); d.id = 'dbgHud'; d.style.cssText = 'position:fixed;left:8px;top:8px;z-index:9999;display:none;font:12px/1.35 monospace;color:#9f9;background:rgba(0,0,0,.72);padding:6px 9px;white-space:pre;pointer-events:none'; document.body.append(d); }
function updateDbg(rawMs) {
  renderer.info.autoReset = false; dbg.calls = renderer.info.render.calls; dbg.tris = renderer.info.render.triangles; renderer.info.reset();
  dbg.n++; dbg.sum += rawMs; dbg.worst = Math.max(dbg.worst, rawMs); if (rawMs > 50) dbg.hitches++;
  if (game && game.me) {
    const me = game.me, en = game.enemy;
    if (dbg.p && dbg.p.f === me.floor) { const d = Math.hypot(me.pos.x - dbg.p.x, me.pos.z - dbg.p.z); if (d > 0.8 && !me.stairProgress) { dbg.jumps++; dbg.lastJump = d; } }
    dbg.p = { x: me.pos.x, z: me.pos.z, f: me.floor };
    if (en) { if (dbg.e && dbg.e.f === en.floor && Math.hypot(en.pos.x - dbg.e.x, en.pos.z - dbg.e.z) > 1.2) dbg.ejumps++; dbg.e = { x: en.pos.x, z: en.pos.z, f: en.floor }; }
  }
  dbg.t += rawMs;
  if (dbg.t < 1000) return;
  dbg.text = `FPS ${(1000 * dbg.n / dbg.t).toFixed(0)}   pire image ${dbg.worst.toFixed(0)} ms   saccades(>50ms)/s ${dbg.hitches}
moi : sauts de position ${dbg.jumps} (dernier ${dbg.lastJump.toFixed(1)} m)   corrections serveur ${game?.corrections || 0}   sauts souris ignorés ${dbg.spikes}
elle : sauts ${dbg.ejumps}   variante ${game?.variant || '-'}
${net ? `réseau : snap toutes les ${(net.snapGap || 0).toFixed(0)} ms (pire ${(net.snapWorst || 0).toFixed(0)} ms)` : 'solo'}
rendu : ${dbg.calls} appels, ${(dbg.tris / 1000).toFixed(0)}k triangles, pixelRatio ${renderer.getPixelRatio().toFixed(2)}`;
  if (dbg.on) $('dbgHud').textContent = dbg.text;
  dbg.n = 0; dbg.sum = 0; dbg.worst = 0; dbg.hitches = 0; dbg.t = 0; if (net) net.snapWorst = 0;
}

// En ligne, sa position n'arrive que 20 fois/s : on lisse l'affichage (sinon elle saccade).
// La vue hérite de l'ennemie (état, animation…) et ne remplace que la position et l'angle.
let eView = null;
function enemyView(dt) {
  const e = game.enemy;
  if (!eView || Object.getPrototypeOf(eView) !== e || eView.floor !== e.floor || Math.hypot(e.pos.x - eView.pos.x, e.pos.z - eView.pos.z) > 3) {
    eView = Object.create(e); eView.pos = { x: e.pos.x, z: e.pos.z }; eView.yaw = e.yaw; eView.floor = e.floor;
    return eView;
  }
  const k = Math.min(1, dt * 12);
  eView.pos.x += (e.pos.x - eView.pos.x) * k; eView.pos.z += (e.pos.z - eView.pos.z) * k;
  let d = e.yaw - eView.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
  eView.yaw += d * k;
  return eView;
}

// ---------------------------------------------------------------- boucle
function frame(now) {
  updateDbg(now - last);
  requestAnimationFrame(frame);
  const rawDt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!game) { if (menu) updateMenu(rawDt); else renderer.render(scene, camera); return; }
  time += rawDt;
  if (mode === 'playing') {
    acc += rawDt;
    while (acc >= STEP) {
      gatherInput();
      game.update(STEP, input);
      if (net) net.report(STEP);
      handleEvents();
      acc -= STEP;
      if (mouseHeld && game.me.weapon && CFG.weapons[game.me.weapon].auto && document.pointerLockElement === canvas) fireOnce();
      if (mode !== 'playing') break;
    }
  } else if (mode === 'paused' && net) {
    handleEvents();
  } else if (mode === 'dead') {
    deadT += rawDt;
    game.update(0, input); handleEvents();
    if (deadT > 1.7 && !$('dead').classList.contains('show')) { document.exitPointerLock?.(); show('dead', true); }
  }
  updateCamera(rawDt);
  secret.frame(game, camera.rotation.y);
  { // fondu au noir en haut / en bas de la volée
    const sp = game.me.stairProgress;
    if (sp > 0.02) { $('fade').style.opacity = Math.max(0, Math.min(1, (sp - 0.62) / 0.3)); fadeOn = true; }
    else if (fadeOn) { fadeOn = false; if (!floorFading) $('fade').style.opacity = 0; }
  }
  const me = game.me;
  updateShotFx(rawDt);
  vm.update(rawDt, {
    weapon: mode === 'playing' || mode === 'paused' ? me.weapon : null, hidden: !!me.hidden, down: me.down,
    ammo: me.weapon && CFG.weapons[me.weapon] ? me.inv[CFG.weapons[me.weapon].ammo] : 0,
    planted: !!me.charge, stock: me.weapon === 'grenade' ? me.inv.grenades : me.inv.c4,
    speed: Math.hypot(me.vel.x, me.vel.z), sprinting: me.sprinting, crouching: me.crouching, bobT,
    yaw: camera.rotation.y, pitch: camera.rotation.x, light: flash.visible, battery: me.battery,
    danger: game.enemy.floor === me.floor ? Math.max(0, 1 - game.enemy.dist / 6) * (game.enemy.state === S.CHASE ? 1 : 0.4) : 0,
  });
  if (net) game.enemy.dist = game.enemy.floor === me.floor ? Math.hypot(game.enemy.pos.x - me.pos.x, game.enemy.pos.z - me.pos.z) : 99;
  world.update(rawDt, game, time);
  updateGhost(rawDt);
  updateScares(rawDt);
  world.fx.flashOn = flash.visible;
  world.fx.trackPlayers(game, rawDt);
  world.fx.update(rawDt, camera, renderer);
  { // blessée, elle laisse une traînée de sang
    const en = game.enemy, lim = CFG.enemy.hp * CFG.enemy.bleedBelow, hp = en.hp ?? CFG.enemy.hp;
    world.fx.bleed(en.pos.x, en.pos.z, en.floor === me.floor && hp < lim ? 1 - hp / lim : 0);
  }
  avatars.update(rawDt, game, time);
  enemyMesh.update(rawDt, net ? enemyView(rawDt) : game.enemy, time);
  enemyMesh.group.visible = game.enemy.floor === me.floor;

  // lampe torche : vacille quand l'ennemie est proche
  flash.visible = me.flashlight && !me.down;
  const prox = Math.max(0, 1 - game.enemy.dist / 8);
  let f = 1;
  if (prox > 0 && Math.random() < 0.08 * prox) f = 0.15 + Math.random() * 0.4;
  if (flashBoost > 0) { flashBoost -= rawDt; f = 2.5; } // éclair du coup de feu
  flash.intensity = FLASH_I * f;
  hot.visible = flash.visible; hot.intensity = FLASH_I * 0.7 * f * (0.4 + 0.6 * me.battery);
  flash.intensity *= 0.55 + 0.45 * me.battery; // pile faible : faisceau plus jaune et plus faible
  { // adaptation de l'œil : face à un mur tout proche, le faisceau ne brûle plus toute l'image
    const L = game.level, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    let d = 0.3;
    for (; d < 4; d += 0.2) { const c = L.cellOf(me.pos.x + fx * d), r = L.cellOf(me.pos.z + fz * d); if (!L.passable(c, r) || L.blocksSight(c, r)) break; }
    const k = Math.max(0.28, Math.min(1, Math.pow(d / 3.6, 1.3)) * (1 - Math.abs(pitch) * 0.25) + Math.abs(pitch) * 0.25);
    nearDim += (k - nearDim) * Math.min(1, rawDt * 6);
    flash.intensity *= nearDim; hot.intensity *= nearDim;
  }
  // portée limitée, qui raccourcit avec la pile ; sous 15 % la lampe grésille et s'éteint par à-coups
  flash.distance = CFG.flashlight.range * (0.55 + 0.45 * me.battery); hot.distance = flash.distance * 0.8;
  if (me.battery < 0.15 && Math.random() < (0.15 - me.battery) * 1.2) { flash.intensity *= 0.05; hot.intensity *= 0.05; }
  if (time < flickerUntil && Math.random() < 0.35) { flash.intensity *= Math.random() * 0.2; hot.intensity *= 0.1; } // événement « les lampes grésillent »
  if (scare && scare.dark) { flash.intensity = scare.dark === 2 && Math.random() < 0.3 ? flash.intensity * 0.15 : 0; hot.intensity = 0; } // jumpscare : la lampe meurt
  // alarme incendie en cours : sonnerie (atténuée si elle sonne à un autre étage)
  if (game.alarm && mode === 'playing') { alarmBellT -= rawDt; if (alarmBellT <= 0) { alarmBellT = 0.55; audio.alarmBell(game.alarm.floor === me.floor ? 1 : 0.35); } }
  flash.color.setRGB(1, 0.94 - (1 - me.battery) * 0.1, 0.86 - (1 - me.battery) * 0.25);

  {
    const en = game.enemy, same = en.floor === me.floor;
    audio.update({ x: camera.position.x, z: camera.position.z, yaw: camera.rotation.y }, en, same ? en.dist : 99, same ? en.state : 'patrouille', {
      occ: same ? occOf(en.pos.x, en.pos.z) : 2 + Math.abs(en.floor - me.floor), sameFloor: same, hdist: Math.hypot(en.pos.x - me.pos.x, en.pos.z - me.pos.z),
      down: me.down, hidden: !!me.hidden, exhausted: me.exhausted && mode === 'playing', power: game.power,
    });
  }
  updateHud();
  dust.update(rawDt, camera, flash, flash.visible);
  const en2 = game.enemy;
  const near = en2.floor === me.floor ? Math.max(0, 1 - en2.dist / 10) : 0;
  const fear = Math.min(1, near * (en2.state === S.CHASE ? 1 : 0.55) + (me.down ? 0.6 : 0));
  hurtT = Math.max(0, hurtT - rawDt * 2.5);
  blastT = Math.max(0, blastT - rawDt * 0.9);
  {
    let dyw = camera.rotation.y - prevCamYaw; while (dyw > Math.PI) dyw -= 2 * Math.PI; while (dyw < -Math.PI) dyw += 2 * Math.PI;
    const dpt = camera.rotation.x - prevCamPitch;
    prevCamYaw = camera.rotation.y; prevCamPitch = camera.rotation.x;
    const vf = THREE.MathUtils.degToRad(camera.fov), hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
    blurVel.set(-dyw / hf * 0.6, dpt / vf * 0.6); // ~60 % du déplacement de l'image pendant la frame
    if (blurVel.length() < 0.002) blurVel.set(0, 0); else if (blurVel.length() > 0.035) blurVel.setLength(0.035);
  }
  if (post.enabled) {
    post.render(rawDt, { fear, hurt: Math.max(hurtT, mode === 'dead' ? 0.6 : 0), blast: blastT, gun: vm.visible, vel: blurVel, flash: flashBoost > 0 ? Math.min(1, flashBoost / 0.06) : 0 });
  } else {
    renderer.autoClear = false;
    renderer.clear();
    renderer.render(scene, camera);
    if (vm.visible) { renderer.clearDepth(); renderer.render(vm.scene, vm.camera); }
  }
  adaptResolution(rawDt * 1000);
}

resize();
applyQuality();
enterMenu();
requestAnimationFrame(frame);

// Accès pour les tests automatisés / le débogage
window.__dbg = { start: startGame, get net() { return net; }, join: joinCoop, look(y, p = 0) { yaw = y; pitch = p; }, get game() { return game; }, get mode() { return mode; }, camera, renderer, keys, flash, post, scene, vm, fx: world.fx, ghost() { ghostT = 0; }, get ghostOn() { return ghostOn; } };
