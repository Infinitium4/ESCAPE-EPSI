// État complet d'une partie (sans rendu). Le rendu lit cet état et lui envoie des entrées.
import { CFG, DIFFICULTY } from './config.js';
import { Level } from './level.js';
import { Enemy } from './enemy.js';

const fwd = (yaw) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });
const right = (yaw) => ({ x: Math.cos(yaw), z: -Math.sin(yaw) });

export class Game {
  constructor({ rng = Math.random, difficulty = 'normal' } = {}) {
    this.rng = rng;
    this.diff = DIFFICULTY[difficulty] || DIFFICULTY.normal;
    this.level = new Level(rng);
    this.t = 0;
    this.state = 'playing'; // playing | won | dead
    this.events = []; // consommés par le rendu/audio à chaque frame
    this.message = null; // { text, t }
    this.lastHeard = null;
    this.bottles = [];
    this.objective = "Trouve la clé de la porte d'entrée.";
    this.key = { ...this.level.keyCell, taken: false };
    const s = this.level.playerStart;
    this.player = {
      pos: { x: this.level.cx(s.c), z: this.level.cz(s.r) },
      yaw: -Math.PI / 2, // regarde vers l'est, vers la porte de la pièce
      vel: { x: 0, z: 0 },
      stamina: CFG.player.stamina.max,
      staminaDelay: 0,
      exhausted: false,
      sprinting: false,
      crouching: false,
      flashlight: true,
      hidden: null,
      hasKey: false,
      bottles: CFG.player.startBottles,
      stepAcc: 0,
      noise: 0,
    };
    this.enemy = new Enemy(this);
  }

  say(text) { this.message = { text, t: this.t }; }

  emitSound(s) {
    this.events.push({ ...s, type: 'sound', soundType: s.type });
    this.player.noise = Math.max(this.player.noise, Math.min(1, s.radius / CFG.noise.sprint));
    this.enemy.hear(s);
  }

  // ---------- boucle ----------
  update(dt, input) {
    if (this.state !== 'playing') {
      if (this.state === 'dead') this.player.noise = 0;
      return;
    }
    this.t += dt;
    this.updatePlayer(dt, input);
    this.updateBottles(dt);
    this.enemy.update(dt);
    this.updateEndConditions();
    this.player.noise = Math.max(0, this.player.noise - dt * 1.2);
  }

  updatePlayer(dt, input) {
    const p = this.player, P = CFG.player, L = this.level;
    if (p.hidden) { p.vel.x = p.vel.z = 0; p.sprinting = false; return; }
    p.crouching = !!input.crouch;
    const f = fwd(input.yaw), r = right(input.yaw);
    p.yaw = input.yaw;
    let wx = f.x * input.mz + r.x * input.mx, wz = f.z * input.mz + r.z * input.mx;
    const len = Math.hypot(wx, wz);
    if (len > 1) { wx /= len; wz /= len; }
    const moving = len > 0.01;

    // Endurance : on ne peut pas courir à bout de souffle
    const wantSprint = input.sprint && moving && !p.crouching && input.mz > 0;
    if (p.exhausted && p.stamina >= P.stamina.minToSprint) p.exhausted = false;
    p.sprinting = wantSprint && !p.exhausted && p.stamina > 0;
    if (p.sprinting) {
      p.stamina = Math.max(0, p.stamina - P.stamina.drain * dt);
      p.staminaDelay = P.stamina.regenDelay;
      if (p.stamina <= 0) { p.exhausted = true; p.sprinting = false; }
    } else {
      p.staminaDelay = Math.max(0, p.staminaDelay - dt);
      if (p.staminaDelay === 0) p.stamina = Math.min(P.stamina.max, p.stamina + P.stamina.regen * dt);
    }

    const speed = p.sprinting ? P.sprint : p.crouching ? P.crouch : P.walk;
    const k = Math.min(1, P.accel * dt);
    p.vel.x += (wx * speed - p.vel.x) * k;
    p.vel.z += (wz * speed - p.vel.z) * k;
    const ox = p.pos.x, oz = p.pos.z;
    p.pos.x += p.vel.x * dt;
    p.pos.z += p.vel.z * dt;
    L.resolveCircle(p.pos, P.radius);
    const moved = Math.hypot(p.pos.x - ox, p.pos.z - oz);

    // Pas : bruit émis tous les X mètres, selon l'allure
    p.stepAcc += moved;
    const mode = p.sprinting ? 'sprint' : p.crouching ? 'crouch' : 'walk';
    if (p.stepAcc >= P.stepDist[mode] && moved / dt > 0.4) {
      p.stepAcc = 0;
      this.events.push({ type: 'playerStep', mode });
      this.emitSound({ x: p.pos.x, z: p.pos.z, radius: CFG.noise[mode], type: 'step', source: 'player' });
    }
  }

  updateEndConditions() {
    const p = this.player, L = this.level;
    if (L.at(L.cellOf(p.pos.x), L.cellOf(p.pos.z)) === 'X' && this.state === 'playing') {
      this.state = 'won';
      this.events.push({ type: 'win' });
    }
  }

  // ---------- interactions ----------
  /** Cherche l'objet visé (même logique pour le texte à l'écran et l'action). */
  findInteractable() {
    const p = this.player, L = this.level, R = CFG.player.interactRange;
    if (p.hidden) return { kind: 'unhide', label: "Sortir de l'armoire" };
    const f = fwd(p.yaw);
    const cands = [];
    const consider = (kind, obj, x, z, label, losTarget) => {
      const dx = x - p.pos.x, dz = z - p.pos.z, d = Math.hypot(dx, dz);
      if (d > R || d < 0.5) return;
      if ((dx * f.x + dz * f.z) / d < 0.78) return;
      const t = losTarget || { x, z };
      if (!L.los(p.pos.x, p.pos.z, t.x, t.z)) return;
      cands.push({ kind, obj, label, d });
    };
    if (!this.key.taken) consider('key', this.key, this.key.x, this.key.z, 'Prendre la clé');
    for (const d of L.doors.values()) {
      // On vise la face proche de la porte, sinon la porte fermée se bloquerait elle-même
      const dx = d.x - p.pos.x, dz = d.z - p.pos.z, dd = Math.hypot(dx, dz) || 1;
      const near = { x: d.x - (dx / dd) * 1.05, z: d.z - (dz / dd) * 1.05 };
      if (d.locked) {
        consider('locked', d, d.x, d.z, p.hasKey ? 'Déverrouiller la porte (clé)' : "Verrouillée — il faut la clé de l'entrée", near);
      } else {
        consider('door', d, d.x, d.z, d.open ? 'Fermer la porte' : 'Ouvrir la porte', near);
      }
    }
    for (const w of L.wardrobes) consider('wardrobe', w, w.x, w.z, "Se cacher dans l'armoire");
    cands.sort((a, b) => a.d - b.d);
    return cands[0] || null;
  }

  interact() {
    if (this.state !== 'playing') return;
    const tgt = this.findInteractable();
    if (!tgt) return;
    const p = this.player, L = this.level;
    switch (tgt.kind) {
      case 'key':
        this.key.taken = true; p.hasKey = true;
        this.objective = "Tu as la clé ! Rejoins la porte d'entrée au bout du hall.";
        this.events.push({ type: 'pickup' });
        break;
      case 'door': {
        const d = tgt.obj;
        if (d.open) {
          // Impossible de fermer la porte sur quelqu'un
          const near = (o) => Math.hypot(o.x - d.x, o.z - d.z) < 1.3;
          if (near(p.pos) || near(this.enemy.pos)) { this.say('Quelque chose bloque la porte.'); break; }
          d.open = false;
          this.emitSound({ x: d.x, z: d.z, radius: CFG.noise.doorClose, type: 'door', source: 'player' });
        } else {
          d.open = true;
          this.emitSound({ x: d.x, z: d.z, radius: CFG.noise.doorOpen, type: 'door', source: 'player' });
        }
        this.events.push({ type: 'door', door: d, open: d.open, by: 'player' });
        break;
      }
      case 'locked':
        if (p.hasKey) {
          for (const d of L.doors.values()) if (d.locked) { d.locked = false; d.open = true; this.events.push({ type: 'door', door: d, open: true, by: 'player' }); }
          p.hasKey = false;
          this.objective = 'La porte est ouverte. COURS !';
          this.emitSound({ x: tgt.obj.x, z: tgt.obj.z, radius: CFG.noise.unlock, type: 'door', source: 'player' });
          this.events.push({ type: 'unlock' });
        } else {
          this.say("La porte d'entrée est verrouillée. Trouve la clé.");
          this.events.push({ type: 'locked' });
          this.emitSound({ x: tgt.obj.x, z: tgt.obj.z, radius: CFG.noise.locked, type: 'door', source: 'player' });
        }
        break;
      case 'wardrobe': {
        const w = tgt.obj;
        p.hidden = w; p.flashlight = false;
        p.pos.x = w.hidePos.x; p.pos.z = w.hidePos.z;
        p.yaw = Math.atan2(-w.front.x, -w.front.z);
        p.vel.x = p.vel.z = 0;
        this.events.push({ type: 'hide', wardrobe: w });
        this.emitSound({ x: w.x, z: w.z, radius: CFG.noise.wardrobe, type: 'door', source: 'player' });
        this.enemy.onPlayerHid(w);
        break;
      }
      case 'unhide': {
        const w = p.hidden;
        p.hidden = null;
        p.pos.x = w.exitPos.x; p.pos.z = w.exitPos.z;
        this.events.push({ type: 'unhide', wardrobe: w });
        this.emitSound({ x: w.x, z: w.z, radius: CFG.noise.wardrobe, type: 'door', source: 'player' });
        break;
      }
    }
  }

  toggleFlashlight() {
    if (this.player.hidden || this.state !== 'playing') return;
    this.player.flashlight = !this.player.flashlight;
    this.events.push({ type: 'click' });
  }

  // ---------- bouteille (diversion) ----------
  throwBottle() {
    const p = this.player, L = this.level;
    if (this.state !== 'playing' || p.hidden || p.bottles <= 0) return false;
    p.bottles--;
    const f = fwd(p.yaw);
    let x = p.pos.x, z = p.pos.z;
    const step = 0.3;
    for (let d = 0; d < CFG.bottle.range; d += step) {
      const nx = p.pos.x + f.x * (d + step), nz = p.pos.z + f.z * (d + step);
      if (!L.passable(L.cellOf(nx), L.cellOf(nz)) || L.blocksSight(L.cellOf(nx), L.cellOf(nz))) break;
      x = nx; z = nz;
    }
    const dist = Math.hypot(x - p.pos.x, z - p.pos.z);
    this.bottles.push({ sx: p.pos.x, sz: p.pos.z, tx: x, tz: z, t: 0, dur: 0.3 + dist / CFG.bottle.speed });
    this.events.push({ type: 'throw' });
    this.emitSound({ x: p.pos.x, z: p.pos.z, radius: CFG.noise.throwSelf, type: 'step', source: 'player' });
    return true;
  }

  updateBottles(dt) {
    for (let i = this.bottles.length - 1; i >= 0; i--) {
      const b = this.bottles[i];
      b.t += dt;
      if (b.t >= b.dur) {
        this.bottles.splice(i, 1);
        this.events.push({ type: 'bottleBreak', x: b.tx, z: b.tz });
        this.emitSound({ x: b.tx, z: b.tz, radius: CFG.noise.bottle, type: 'distraction', source: 'world' });
      }
    }
  }
}
