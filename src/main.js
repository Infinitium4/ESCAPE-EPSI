import * as THREE from 'three';
import { Game } from './sim/game.js';
import { S } from './sim/enemy.js';
import { CFG } from './sim/config.js';
import { World } from './render/world.js';
import { EnemyMesh } from './render/enemyMesh.js';
import { AudioEngine } from './render/audio.js';
import { Avatars } from './render/avatars.js';
import { Net } from './net.js';
import { initSkinMenu, skinPortrait } from './ui/skinMenu.js';
import { loadSkin, serializeSkin } from './render/skin.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { BodycamShader } from './render/bodycam.js';
import { ViewModel } from './render/viewmodel.js';
import { Fx } from './render/fx.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const STEP = 1 / 60;
const FLASH_I = 55; // intensité de la lampe torche

// ---------------------------------------------------------------- rendu
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x03050a);
scene.fog = new THREE.FogExp2(0x03050a, 0.05);
const ambient = new THREE.AmbientLight(0x2a2f48, 1.1);
const hemi = new THREE.HemisphereLight(0x39405e, 0x1a120d, 0.6);
scene.add(ambient, hemi);
const AMB0 = 1.1, HEMI0 = 0.6;

const camera = new THREE.PerspectiveCamera(74, 1, 0.05, 60);
camera.rotation.order = 'YXZ';
scene.add(camera);

const flash = new THREE.SpotLight(0xfff0d2, FLASH_I, 24, 0.55, 0.6, 1.0);
flash.castShadow = true;
flash.shadow.bias = -0.0004;
flash.shadow.camera.near = 0.2;
flash.shadow.camera.far = 24;
camera.add(flash); camera.add(flash.target);
flash.position.set(0.12, -0.1, 0); flash.target.position.set(0, 0, -6);

const world = new World();
scene.add(world.group);
const enemyMesh = new EnemyMesh();
scene.add(enemyMesh.group);
const audio = new AudioEngine();
const avatars = new Avatars(scene);

// ---------------------------------------------------------------- réglages / qualité
const settings = { cam: true, sens: 1, bob: true, quality: 'auto', difficulty: 'normal' };
const maxDpr = Math.min(window.devicePixelRatio || 1, 2);
let pixelRatio = Math.min(maxDpr, 1.5);
function applyQuality() {
  const q = settings.quality;
  if (q === 'low') { pixelRatio = Math.min(maxDpr, 0.75); flash.castShadow = false; }
  else if (q === 'med') { pixelRatio = Math.min(maxDpr, 1); flash.castShadow = true; flash.shadow.mapSize.set(512, 512); }
  else if (q === 'high') { pixelRatio = maxDpr; flash.castShadow = true; flash.shadow.mapSize.set(2048, 2048); }
  else { pixelRatio = Math.min(maxDpr, 1.5); flash.castShadow = true; flash.shadow.mapSize.set(1024, 1024); }
  if (flash.shadow.map) { flash.shadow.map.dispose(); flash.shadow.map = null; }
  resize();
}
function resize() {
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  vm?.resize(camera.aspect);
  if (typeof composer !== 'undefined') { composer.setPixelRatio(pixelRatio); composer.setSize(window.innerWidth, window.innerHeight); camPass.uniforms.uAspect.value = camera.aspect; }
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

// ---------------------------------------------------------------- pistolet : modèle en main + traînée du tir
// Le pistolet est rendu dans une 2e passe (scène + éclairage à lui) : la lampe torche collée à la caméra le brûlerait sinon.
const vm = new ViewModel(renderer, window.innerWidth / window.innerHeight);
const fx = new Fx(scene);
// post-traitement : scène -> pistolet (2e passe, profondeur vidée) -> look bodycam -> tone mapping/sRGB
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, { type: THREE.HalfFloatType, samples: 4 }));
const scenePass = new RenderPass(scene, camera);
const gunPass = new RenderPass(vm.scene, vm.cam); gunPass.clear = false; gunPass.clearDepth = true; gunPass.enabled = false;
const camPass = new ShaderPass(BodycamShader);
composer.addPass(scenePass); composer.addPass(gunPass); composer.addPass(camPass); composer.addPass(new OutputPass());
const tracers = [];
function addTracer(sx, sz, tx, tz) {
  const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(sx, 1.35, sz), new THREE.Vector3(tx, 1.3, tz)]);
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffe8a0, transparent: true, opacity: 0.9 }));
  scene.add(line); tracers.push({ line, t: 0 });
}
function updateTracers(dt) {
  for (let i = tracers.length - 1; i >= 0; i--) {
    const o = tracers[i]; o.t += dt; o.line.material.opacity = Math.max(0, 0.9 - o.t * 7);
    if (o.t > 0.14) { scene.remove(o.line); o.line.geometry.dispose(); o.line.material.dispose(); tracers.splice(i, 1); }
  }
}

// ---------------------------------------------------------------- état
let game = null, net = null;
let mode = 'menu'; // menu | playing | paused | dead | won
let yaw = 0, pitch = 0, bobT = 0, eye = CFG.player.eye;
let fadeOn = false, floorFading = false;
let angVx = 0, angVy = 0, camKick = 0, stepDip = 0, flashBoost = 0, powerFlash = 0, redPulse = 0, fovNow = 74, lagX = 0, lagY = 0, prevCy = 0, prevCp = 0, breathT = 0;
let deadT = 0, lockedOnce = false, acc = 0, last = performance.now(), time = 0;
const keys = Object.create(null);
const input = { mx: 0, mz: 0, yaw: 0, sprint: false, crouch: false, use: false };

function show(id, on) { $(id).classList.toggle('show', on); }

function startGame(existing) {
  settings.difficulty = $('optDiff').value;
  settings.quality = $('optQual').value;
  settings.sens = parseFloat($('optSens').value);
  settings.bob = $('optBob').checked; settings.cam = $('optCam').checked;
  audio.setVolume(parseFloat($('optVol').value));
  applyQuality();
  game = existing || new Game({ difficulty: settings.difficulty });
  avatars.clear();
  world.build(game);
  yaw = game.me.yaw; pitch = 0; eye = CFG.player.eye; deadT = 0; acc = 0;
  $('redflash').style.opacity = 0;
  for (const id of ['start', 'lobby', 'pause', 'dead', 'won']) show(id, false);
  $('downed').style.display = 'none'; lastQ = ''; banner('');
  $('hud').classList.add('on');
  mode = 'playing';
  audio.start();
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

function renderLobby(m) {
  const ul = $('lobbyList'); ul.innerHTML = '';
  m.players.forEach((pl) => {
    const li = document.createElement('li'); li.className = pl.id === net.id ? 'me' : '';
    const img = document.createElement('img'); img.width = 120; img.height = 190; li.appendChild(img);
    const t = document.createElement('span'); t.textContent = pl.name + (pl.id === net.id ? '  (toi)' : ''); li.appendChild(t); ul.appendChild(li);
    skinPortrait(pl.skin || '').then((u) => { if (u) img.src = u; else img.remove(); });
  });
  const first = m.players[0] && m.players[0].id === net.id;
  net.host = first;
  $('launchBtn').style.display = first ? '' : 'none';
  $('lobbyInfo').textContent = first ? `Tu es l'hôte : lance la partie quand tout le monde est là (${m.players.length}/4).` : "L'hôte va lancer la partie…";
}
async function joinCoop() {
  $('netErr').textContent = '';
  const name = ($('netName').value.trim() || 'Élève').slice(0, 16);
  try { localStorage.setItem('lg-name', name); } catch (e) { /* rien */ }
  try {
    net = new Net({
      onLobby: (m) => { if (mode === 'dead' || mode === 'won' || mode === 'paused' || mode === 'playing') leaveToLobby(); renderLobby(m); },
      onStart: (g) => { settings.difficulty = 'normal'; startGame(g); lock(); },
      onError: (msg) => { $('netErr').textContent = msg; show('lobby', false); show('start', true); },
      onClose: () => { if (net) { net = null; game = null; mode = 'menu'; for (const id of ['lobby', 'pause', 'dead', 'won']) show(id, false); $('hud').classList.remove('on'); show('start', true); $('netErr').textContent = 'Connexion au serveur perdue.'; document.exitPointerLock?.(); } },
    });
    await net.connect(normUrl($('netUrl').value), name, serializeSkin(loadSkin()));
    show('start', false); show('lobby', true);
  } catch (e) { net = null; $('netErr').textContent = `${e.message}. Le serveur est-il lancé (npm run server) ?`; }
}
function leaveToLobby() {
  mode = 'menu'; game = null; $('hud').classList.remove('on'); $('redflash').style.opacity = 0;
  for (const id of ['pause', 'dead', 'won']) show(id, false);
  show('lobby', true); document.exitPointerLock?.();
}
$('netBtn').onclick = joinCoop;
let skinFrom = 'start';
const skinMenu = initSkinMenu($('skin'), () => {
  if (skinFrom === 'lobby' && net) { net.setSkin(serializeSkin(loadSkin())); show('lobby', true); } else show('start', true);
});
$('skinBtn').onclick = () => { skinFrom = 'start'; show('start', false); skinMenu.open(); };
$('lobbySkinBtn').onclick = () => { skinFrom = 'lobby'; show('lobby', false); skinMenu.open(); };
$('launchBtn').onclick = () => { settings.quality = $('optQual').value; settings.sens = parseFloat($('optSens').value); settings.bob = $('optBob').checked; audio.setVolume(parseFloat($('optVol').value)); applyQuality(); net.start($('optDiff').value); };
$('leaveBtn').onclick = () => { const n = net; net = null; n?.close(); show('lobby', false); show('start', true); };

function lock() { try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* pas de pointer lock : on joue au clavier */ } }
function pause() {
  if (mode !== 'playing') return;
  mode = 'paused'; $('pauseText').textContent = net ? 'La partie continue pour les autres : cache-toi vite !' : "L'école attend."; show('pause', true);
}
function resume() { show('pause', false); mode = 'playing'; last = performance.now(); lock(); }
function banner(t, ms = 3500) { const b = $('banner'); b.textContent = t; b.classList.toggle('on', !!t); clearTimeout(banner.t); if (t) banner.t = setTimeout(() => b.classList.remove('on'), ms); }

$('playBtn').onclick = () => { net?.close(); net = null; startGame(); lock(); };
$('retryBtn').onclick = () => { if (!net) { startGame(); lock(); } };
$('againBtn').onclick = () => { if (!net) { startGame(); lock(); } };
$('resumeBtn').onclick = resume;
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) lockedOnce = true;
  else if (lockedOnce && mode === 'playing') pause();
});
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

document.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys[e.code] = true;
  if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
  if (mode === 'playing' && game) {
    if (e.code === 'KeyE') { if (net) net.act('use'); else game.interact(); }
    else if (e.code === 'KeyF') game.toggleFlashlight();
    else if (e.code === 'KeyG') { if (net) net.act('bottle'); else game.throwBottle(); }
    else if (e.code === 'KeyR') { if (net) net.act('battery'); else game.useBattery(); }
    else if (e.code === 'Tab') { $('quests').style.display = $('quests').style.display === 'none' ? '' : 'none'; e.preventDefault(); }
    else if (e.code === 'F3') { const d = $('debug'); d.style.display = d.style.display === 'block' ? 'none' : 'block'; e.preventDefault(); }
  }
  if ((mode === 'dead' || mode === 'won') && e.code === 'KeyR' && !net) { startGame(); lock(); }
});
document.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
document.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || mode !== 'playing' || !game || document.pointerLockElement !== canvas) return;
  if (net) net.act('shoot'); else game.shoot();
});
document.addEventListener('mousemove', (e) => {
  if (mode !== 'playing' || document.pointerLockElement !== canvas) return;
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
        if (e.pid === game.me.id) stepDip = e.mode === 'sprint' ? 0.03 : e.mode === 'crouch' ? 0.008 : 0.016;
        if (e.pid === game.me.id) audio.step(e.mode, game.me.stairProgress > 0 ? 'stairs' : 'floor');
        else if (audible(e.x, e.z, e.floor, 24)) audio.stepAt(e.x, e.z, e.mode, occOf(e.x, e.z, e.floor));
        break;
      case 'enemyStep': if (audible(e.x, e.z, e.floor, 26)) audio.enemyStep(e.x, e.z, e.run, occOf(e.x, e.z, e.floor)); break;
      case 'door': if (audible(e.door.x, e.door.z, e.floor, 36)) audio.door(e.door.x, e.door.z, e.open, true, occOf(e.door.x, e.door.z, e.floor)); break;
      case 'bottleBreak': if (audible(e.x, e.z, e.floor, 40)) audio.glass(e.x, e.z, occOf(e.x, e.z, e.floor)); if (e.floor === game.me.floor) fx.glass(e.x, e.z); break;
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
      case 'pickup': audio.pickup(e.kind); { const it = game.items[e.id]; if (it && it.floor === game.me.floor) fx.sparkle(it.x, 1.0, it.z); } if (e.pid === game.me.id) banner(PICK[e.kind] || '', 1800); break;
      case 'unlock': audio.unlock(); break;
      case 'locked': audio.locked(); break;
      case 'click': audio.click(); break;
      case 'throw': audio.whoosh(); break;
      case 'shot': {
        if (e.pid === game.me.id) { vm.fire(); flashBoost = 1; camKick += 0.05; fx.kick(0.5); audio.gunshot(); }
        else if (audible(e.sx, e.sz, e.floor, 50)) audio.gunshotAt(e.sx, e.sz, occOf(e.sx, e.sz, e.floor));
        if (e.floor === game.me.floor) {
          addTracer(e.sx, e.sz, e.tx, e.tz);
          if (e.hit === 'enemy' || e.hit === 'player') fx.blood(e.tx, 1.3, e.tz); else fx.sparks(e.tx, 1.2, e.tz);
        }
        break;
      }
      case 'dryfire': if (e.pid === game.me.id) audio.click(); break;
      case 'enemyHit': case 'enemyStun': if (e.floor === game.me.floor) { audio.enemyHurt?.(); fx.kick(0.4); } break;
      case 'friendlyFire': if (e.pid === game.me.id) { fx.kick(1); redPulse = 1; banner('On t\'a tiré dessus !', 2500); } break;
      case 'hide': audio.hideSound(); if (e.pid === game.me.id) { yaw = game.me.yaw; pitch = 0; } break;
      case 'unhide': audio.hideSound(); if (e.pid === game.me.id) yaw = game.me.yaw; break;
      case 'fuseIn': audio.fuseIn?.(); if (e.floor === game.me.floor) { fx.sparks(e.x + 1, 1.5, e.z); fx.sparks(e.x + 1, 1.3, e.z + 0.3); fx.kick(0.35); } break;
      case 'power': audio.power?.(); fx.kick(0.8); powerFlash = 1; banner('LE COURANT EST REVENU — elle a entendu le bruit…', 5000); break;
      case 'quest': if (e.id !== 'power') { audio.questDone?.(); banner(`✔ ${e.title}`, 3500); } break;
      case 'medkit': audio.pickup('medkit'); break;
      case 'battery': audio.click(); break;
      case 'down': if (e.pid === game.me.id) { fx.kick(1); camKick -= 0.2; if (game.players.length > 1) audio.scare(); } break;
      case 'revived': if (e.pid === game.me.id) { $('downed').style.display = 'none'; banner('Tu es relevé !', 2500); } audio.pickup('medkit'); break;
      case 'escaped': if (e.pid === game.me.id) banner(game.state === 'playing' ? 'Tu es dehors ! Aide tes amis à sortir…' : '', 6000); break;
      case 'enemyGrab': if (e.pid === game.me.id) fx.kick(1); if (e.pid === game.me.id && e.res === 'saved') { audio.scare(); $('redflash').style.opacity = 1; setTimeout(() => { $('redflash').style.opacity = 0; }, 500); } break;
      case 'enemyState':
        if (e.state === S.CHASE && audio.ctx) {
          audio.tone(audio.master, { f0: 233, f1: 196, type: 'sawtooth', dur: 0.7, vol: 0.12, attack: 0.02 });
          audio.burst(audio.master, { freq: 1500, q: 0.6, type: 'bandpass', dur: 0.5, vol: 0.25 });
        }
        break;
      case 'capture': onCapture(); break;
      case 'win': onWin(); break;
    }
  }
  game.events.length = 0;
}

function onCapture() {
  mode = 'dead'; deadT = 0;
  $('deadText').textContent = net ? 'Toute l\'équipe est à terre. Retour au salon dans quelques secondes…' : 'Cache-toi hors de sa vue, joue avec le bruit, ferme les portes derrière toi.';
  $('retryBtn').style.display = net ? 'none' : '';
  audio.scare();
  $('redflash').style.opacity = 1;
}
function onWin() {
  mode = 'won'; deadT = 0;
  audio.win();
  const s = Math.round(game.t);
  const left = game.players.filter((o) => !o.escaped).length;
  $('wonTime').textContent = `Temps : ${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s.` + (left ? ` ${left} élève(s) n'ont pas pu sortir.` : game.players.length > 1 ? ' Toute l\'équipe est dehors !' : '');
  $('againBtn').style.display = net ? 'none' : '';
  setTimeout(() => { if (mode === 'won') { document.exitPointerLock?.(); show('won', true); } }, 900);
}

// ---------------------------------------------------------------- HUD
const PICK = { pistol: 'Pistolet ! Clic gauche pour tirer — le bruit va l\'attirer', ammo: 'Munitions récupérées', key: "Clé de l'entrée récupérée", fuse: 'Fusible récupéré', usb: 'Clé USB récupérée', battery: 'Pile récupérée (R pour l\'utiliser)', bottle: 'Bouteille récupérée', medkit: 'Trousse de secours récupérée' };
let lastQ = '';
const prevInv = {};
const bars = $('noiseBars');
for (let i = 0; i < 6; i++) bars.appendChild(document.createElement('span'));
let lastObj = '', lastPrompt = '';
function updateHud() {
  const p = game.me, en = game.enemy;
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
    $('team').innerHTML = game.players.filter((o) => o !== p).map((o) => `<div class="${o.down ? 'down' : o.escaped ? 'out' : ''}">${o.name} · ${o.escaped ? 'dehors' : o.down ? 'À TERRE' : game.building.names[o.floor]}</div>`).join('');
  }
  const fn = game.building.names[p.floor];
  if ($('floorLabel').textContent !== fn) $('floorLabel').textContent = fn;
  $('slotKey').classList.toggle('has', p.hasKey);
  for (const [id, v] of [['slotBottle', p.inv.bottles], ['slotFuse', p.inv.fuses], ['slotBat', p.inv.batteries], ['slotMed', p.inv.medkits], ['slotGun', p.inv.ammo], ['slotKey', p.hasKey ? 1 : 0]]) {
    if (prevInv[id] !== undefined && prevInv[id] !== v) { const el = $(id); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    prevInv[id] = v;
  }
  $('bottleCount').textContent = p.inv.bottles; $('slotBottle').classList.toggle('has', p.inv.bottles > 0);
  $('fuseCount').textContent = p.inv.fuses; $('slotFuse').classList.toggle('has', p.inv.fuses > 0);
  $('batCount').textContent = p.inv.batteries; $('slotBat').classList.toggle('has', p.inv.batteries > 0);
  $('medCount').textContent = p.inv.medkits; $('slotMed').classList.toggle('has', p.inv.medkits > 0);
  $('slotGun').style.display = p.hasGun ? '' : 'none'; $('ammoCount').textContent = p.inv.ammo; $('slotGun').classList.toggle('has', p.inv.ammo > 0);
  $('batteryBar').style.width = `${p.battery * 100}%`;
  $('battery').classList.toggle('low', p.battery < CFG.flashlight.low);
  if (p.down && game.players.length > 1 && game.state === 'playing') {
    $('downed').style.display = 'flex';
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
  let cy = yaw, cp = pitch;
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
  // inspiration / expiration, pas qui font plonger la tête, roulis en marchant de côté, secousse (proximité d'elle, impacts)
  breathT += dt * (p.exhausted ? 5 : 1.5);
  const breath = Math.sin(breathT) * (p.exhausted ? 0.012 : 0.0025);
  stepDip += (0 - stepDip) * Math.min(1, dt * 9); camKick += (0 - camKick) * Math.min(1, dt * 8);
  const en = game.enemy, near = en.floor === p.floor ? Math.max(0, 1 - en.dist / 7) : 0;
  const chaseShake = en.floor === p.floor && en.state === S.CHASE ? 0.15 + near * 0.3 : near * 0.12;
  fx.kick(chaseShake * 0.25);
  const so = fx.shakeOffset();
  const side = (p.vel.x * Math.cos(cy) - p.vel.z * Math.sin(cy));
  const roll = sway + (mode === 'playing' ? -side * 0.004 : 0) + so.z + (p.down ? 0.5 : 0);
  camera.position.set(p.pos.x, eye + bob + p.stairY - stepDip + breath, p.pos.z);
  camera.rotation.set(cp + camKick + so.x + breath * 0.8, cy + so.y, roll);
  // champ de vision : s'élargit en courant, se resserre à terre
  const fovT = p.sprinting ? 82 : p.down ? 62 : p.crouching ? 71 : 74;
  fovNow += (fovT - fovNow) * Math.min(1, dt * 6);
  if (Math.abs(camera.fov - fovNow) > 0.05) { camera.fov = fovNow; camera.updateProjectionMatrix(); }
  // lampe torche : légère inertie derrière le regard (la lumière « traîne » quand on tourne vite)
  let dy2 = cy - prevCy; while (dy2 > Math.PI) dy2 -= 2 * Math.PI; while (dy2 < -Math.PI) dy2 += 2 * Math.PI;
  lagX += (Math.max(-3, Math.min(3, dy2 * 40)) - lagX) * Math.min(1, dt * 8) - lagX * Math.min(1, dt * 3);
  lagY += (Math.max(-3, Math.min(3, -(cp - prevCp) * 40)) - lagY) * Math.min(1, dt * 8) - lagY * Math.min(1, dt * 3);
  angVx = dy2 * 0.5; angVy = -(cp - prevCp) * 0.5;
  prevCy = cy; prevCp = cp;
  flash.target.position.set(lagX * 0.5, -lagY * 0.5, -6);
}

// ---------------------------------------------------------------- boucle
function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!game) { composer.render(rawDt); return; }
  time += rawDt;
  if (mode === 'playing') {
    acc += rawDt;
    while (acc >= STEP) {
      gatherInput();
      game.update(STEP, input);
      if (net) net.report(STEP);
      handleEvents();
      acc -= STEP;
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
  { // fondu au noir en haut / en bas de la volée
    const sp = game.me.stairProgress;
    if (sp > 0.02) { $('fade').style.opacity = Math.max(0, Math.min(1, (sp - 0.62) / 0.3)); fadeOn = true; }
    else if (fadeOn) { fadeOn = false; if (!floorFading) $('fade').style.opacity = 0; }
  }
  const me = game.me;
  updateTracers(rawDt);
  if (net) game.enemy.dist = game.enemy.floor === me.floor ? Math.hypot(game.enemy.pos.x - me.pos.x, game.enemy.pos.z - me.pos.z) : 99;
  world.update(rawDt, game, time);
  avatars.update(rawDt, game, time);
  enemyMesh.update(rawDt, game.enemy, time);
  enemyMesh.group.visible = game.enemy.floor === me.floor;

  // lampe torche : vacille quand l'ennemie est proche
  flash.visible = me.flashlight && !me.down;
  const prox = Math.max(0, 1 - game.enemy.dist / 8);
  let f = 1;
  if (prox > 0 && Math.random() < 0.08 * prox) f = 0.15 + Math.random() * 0.4;
  if (me.battery < CFG.flashlight.low) { // pile faible : la lampe tousse
    const k = 1 - me.battery / CFG.flashlight.low;
    if (Math.random() < 0.03 + k * 0.25) f *= 0.1 + Math.random() * 0.5;
    f *= 0.55 + 0.45 * (me.battery / CFG.flashlight.low);
  }
  flashBoost = Math.max(0, flashBoost - rawDt * 10);
  flash.intensity = FLASH_I * (f + flashBoost * 1.6);
  // dernier effet : éclairs d'orage derrière les vitres, retour du courant, pulsations
  fx.update(rawDt, camera.position, (near) => audio.thunder?.(near));
  powerFlash = Math.max(0, powerFlash - rawDt * 1.2); redPulse = Math.max(0, redPulse - rawDt * 2);
  ambient.intensity = AMB0 + fx.lightning * 5 + powerFlash * 2.2; hemi.intensity = HEMI0 + fx.lightning * 3;
  scene.fog.density = 0.05 - fx.lightning * 0.012;
  {
    const tn = audio.tension || 0, beat = Math.pow(Math.max(0, Math.sin(time * (2.2 + tn * 3.5))), 6);
    $('vignette').style.opacity = String(0.9 + tn * 0.1 + beat * tn * 0.25);
    $('grain').style.opacity = String(0.09 + tn * 0.16);
    if (mode === 'playing' && !me.down) $('redflash').style.opacity = String(Math.min(1, tn * 0.22 + beat * tn * 0.2 + redPulse));
  }
  vm.update(rawDt, { visible: me.hasGun && !me.hidden && !me.down && mode === 'playing', yaw: camera.rotation.y, pitch: camera.rotation.x, speed: Math.hypot(me.vel.x, me.vel.z), sprinting: me.sprinting, crouching: me.crouching });

  {
    const en = game.enemy, same = en.floor === me.floor;
    audio.update({ x: camera.position.x, z: camera.position.z, yaw: camera.rotation.y }, en, same ? en.dist : 99, same ? en.state : 'patrouille', {
      occ: same ? occOf(en.pos.x, en.pos.z) : 2 + Math.abs(en.floor - me.floor), sameFloor: same, hdist: Math.hypot(en.pos.x - me.pos.x, en.pos.z - me.pos.z),
      down: me.down, hidden: !!me.hidden, exhausted: me.exhausted && mode === 'playing', power: game.power,
    });
  }
  updateHud();
  gunPass.enabled = vm.root.visible;
  camPass.enabled = settings.cam;
  camPass.uniforms.uTime.value = time;
  camPass.uniforms.uVel.value = [Math.max(-0.03, Math.min(0.03, angVx)), Math.max(-0.03, Math.min(0.03, angVy))];
  camPass.uniforms.uFlash.value = flashBoost * 0.35;
  composer.render(rawDt);
  adaptResolution(rawDt * 1000);
}

resize();
applyQuality();
requestAnimationFrame(frame);

// Accès pour les tests automatisés / le débogage
window.__dbg = { start: startGame, get net() { return net; }, join: joinCoop, look(y, p = 0) { yaw = y; pitch = p; }, get game() { return game; }, get mode() { return mode; }, camera, renderer, keys };
