import * as THREE from 'three';
import { Game } from './sim/game.js';
import { S } from './sim/enemy.js';
import { CFG } from './sim/config.js';
import { World } from './render/world.js';
import { EnemyMesh } from './render/enemyMesh.js';
import { AudioEngine } from './render/audio.js';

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
scene.background = new THREE.Color(0x040406);
scene.fog = new THREE.FogExp2(0x040406, 0.065);
scene.add(new THREE.AmbientLight(0x2a2f48, 1.1));
scene.add(new THREE.HemisphereLight(0x39405e, 0x1a120d, 0.6));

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

// ---------------------------------------------------------------- réglages / qualité
const settings = { sens: 1, bob: true, quality: 'auto', difficulty: 'normal' };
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

// ---------------------------------------------------------------- état
let game = null;
let mode = 'menu'; // menu | playing | paused | dead | won
let yaw = 0, pitch = 0, bobT = 0, eye = CFG.player.eye;
let deadT = 0, lockedOnce = false, acc = 0, last = performance.now(), time = 0;
const keys = Object.create(null);
const input = { mx: 0, mz: 0, yaw: 0, sprint: false, crouch: false };

function show(id, on) { $(id).classList.toggle('show', on); }

function startGame() {
  settings.difficulty = $('optDiff').value;
  settings.quality = $('optQual').value;
  settings.sens = parseFloat($('optSens').value);
  settings.bob = $('optBob').checked;
  audio.setVolume(parseFloat($('optVol').value));
  applyQuality();
  game = new Game({ difficulty: settings.difficulty });
  world.build(game);
  yaw = game.player.yaw; pitch = 0; eye = CFG.player.eye; deadT = 0; acc = 0;
  $('redflash').style.opacity = 0;
  for (const id of ['start', 'pause', 'dead', 'won']) show(id, false);
  $('hud').classList.add('on');
  mode = 'playing';
  audio.start();
}

function lock() { try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* pas de pointer lock : on joue au clavier */ } }
function pause() {
  if (mode !== 'playing') return;
  mode = 'paused'; show('pause', true);
}
function resume() { show('pause', false); mode = 'playing'; last = performance.now(); lock(); }

$('playBtn').onclick = () => { startGame(); lock(); };
$('retryBtn').onclick = () => { startGame(); lock(); };
$('againBtn').onclick = () => { startGame(); lock(); };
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
    if (e.code === 'KeyE') game.interact();
    else if (e.code === 'KeyF') game.toggleFlashlight();
    else if (e.code === 'KeyG') game.throwBottle();
    else if (e.code === 'F3') { const d = $('debug'); d.style.display = d.style.display === 'block' ? 'none' : 'block'; e.preventDefault(); }
  }
  if ((mode === 'dead' || mode === 'won') && e.code === 'KeyR') { startGame(); lock(); }
});
document.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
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
  input.yaw = yaw;
}

// ---------------------------------------------------------------- événements sim -> audio/visuels
function handleEvents() {
  for (const e of game.events) {
    switch (e.type) {
      case 'playerStep': audio.step(e.mode); break;
      case 'enemyStep': audio.enemyStep(e.x, e.z, e.run); break;
      case 'door': audio.door(e.door.x, e.door.z, e.open); break;
      case 'bottleBreak': audio.glass(e.x, e.z); break;
      case 'wardrobeOpen': world.openWardrobe(e.wardrobe.id); audio.wardrobeCreak(e.wardrobe.x, e.wardrobe.z); break;
      case 'pickup': audio.pickup(); break;
      case 'unlock': audio.unlock(); break;
      case 'locked': audio.locked(); break;
      case 'click': audio.click(); break;
      case 'throw': audio.whoosh(); break;
      case 'hide': audio.hideSound(); yaw = game.player.yaw; pitch = 0; break;
      case 'unhide': audio.hideSound(); yaw = game.player.yaw; break;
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
  audio.scare();
  $('redflash').style.opacity = 1;
}
function onWin() {
  mode = 'won'; deadT = 0;
  audio.win();
  const s = Math.round(game.t);
  $('wonTime').textContent = `Temps : ${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s.`;
  setTimeout(() => { if (mode === 'won') { document.exitPointerLock?.(); show('won', true); } }, 900);
}

// ---------------------------------------------------------------- HUD
const bars = $('noiseBars');
for (let i = 0; i < 6; i++) bars.appendChild(document.createElement('span'));
let lastObj = '', lastPrompt = '';
function updateHud() {
  const p = game.player, en = game.enemy;
  const tgt = mode === 'playing' ? game.findInteractable() : null;
  const pt = tgt ? tgt.label : '';
  if (pt !== lastPrompt) { $('promptText').textContent = pt; lastPrompt = pt; }
  $('prompt').classList.toggle('on', !!tgt);
  $('cross').classList.toggle('act', !!tgt);
  const m = game.message;
  const showMsg = m && game.t - m.t < 3.2;
  if (showMsg) $('msg').textContent = m.text;
  $('msg').classList.toggle('on', !!showMsg);
  if (game.objective !== lastObj) { $('objText').textContent = game.objective; lastObj = game.objective; }
  $('slotKey').classList.toggle('has', p.hasKey);
  $('bottleCount').textContent = p.bottles;
  $('slotBottle').classList.toggle('has', p.bottles > 0);
  const st = $('stamina');
  st.classList.toggle('on', p.stamina < CFG.player.stamina.max - 0.5);
  st.classList.toggle('low', p.exhausted);
  $('staminaBar').style.width = `${(p.stamina / CFG.player.stamina.max) * 100}%`;
  const lvl = Math.ceil(p.noise * 6);
  [...bars.children].forEach((b, i) => { b.className = i < lvl ? (i >= 4 ? 'on hot' : 'on') : ''; });
  const aw = en.state === S.CHASE ? 1 : en.suspicion;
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
  const p = game.player;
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
    const ty = Math.atan2(-(en.pos.x - p.pos.x), -(en.pos.z - p.pos.z));
    let d = ty - yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    yaw += d * Math.min(1, dt * 8); cy = yaw; pitch += (0.12 - pitch) * Math.min(1, dt * 6); cp = pitch;
  }
  const targetEye = p.hidden ? 1.35 : p.crouching ? CFG.player.eyeCrouch : CFG.player.eye;
  eye += (targetEye - eye) * Math.min(1, dt * 10);
  let bob = 0, sway = 0;
  const sp = Math.hypot(p.vel.x, p.vel.z);
  if (settings.bob && sp > 0.3 && mode === 'playing') {
    bobT += dt * (3 + sp * 1.6);
    bob = Math.sin(bobT * 2) * 0.018 * Math.min(1, sp / 2.6);
    sway = Math.cos(bobT) * 0.004 * Math.min(1, sp / 2.6);
  }
  camera.position.set(p.pos.x, eye + bob, p.pos.z);
  camera.rotation.set(cp, cy, sway);
}

// ---------------------------------------------------------------- boucle
function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!game) { renderer.render(scene, camera); return; }
  time += rawDt;
  if (mode === 'playing') {
    acc += rawDt;
    while (acc >= STEP) {
      gatherInput();
      game.update(STEP, input);
      handleEvents();
      acc -= STEP;
      if (mode !== 'playing') break;
    }
  } else if (mode === 'dead') {
    deadT += rawDt;
    game.update(0, input); handleEvents();
    if (deadT > 1.7 && !$('dead').classList.contains('show')) { document.exitPointerLock?.(); show('dead', true); }
  }
  updateCamera(rawDt);
  world.update(rawDt, game, time);
  enemyMesh.update(rawDt, game.enemy, time);

  // lampe torche : vacille quand l'ennemie est proche
  flash.visible = game.player.flashlight;
  const prox = Math.max(0, 1 - game.enemy.dist / 8);
  let f = 1;
  if (prox > 0 && Math.random() < 0.08 * prox) f = 0.15 + Math.random() * 0.4;
  flash.intensity = FLASH_I * f;

  audio.update({ x: camera.position.x, z: camera.position.z, yaw: camera.rotation.y }, game.enemy, game.enemy.dist, game.enemy.state);
  updateHud();
  renderer.render(scene, camera);
  adaptResolution(rawDt * 1000);
}

resize();
applyQuality();
requestAnimationFrame(frame);

// Accès pour les tests automatisés / le débogage
window.__dbg = { start: startGame, look(y, p = 0) { yaw = y; pitch = p; }, get game() { return game; }, get mode() { return mode; }, camera, renderer, keys };
