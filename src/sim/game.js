// État complet d'une partie (sans rendu, sans réseau). Solo, serveur (host) ou miroir client (client).
// Le rendu lit cet état et lui envoie des entrées ; le serveur Node fait tourner exactement ce même code.
import { CFG, DIFFICULTY } from './config.js';
import { Building } from './building.js';
import { WALL_H } from './level.js';
import { Enemy } from './enemy.js';

const fwd = (yaw) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });
const right = (yaw) => ({ x: Math.cos(yaw), z: -Math.sin(yaw) });
const NEUTRAL = { mx: 0, mz: 0, yaw: 0, sprint: false, crouch: false, use: false };

export function makePlayer(id, name, level, start) {
  const s = start || level.playerStart;
  return {
    id, name,
    pos: { x: level.cx(s.c), z: level.cz(s.r) },
    floor: 0,
    yaw: -Math.PI / 2,
    vel: { x: 0, z: 0 },
    stamina: CFG.player.stamina.max, staminaDelay: 0, exhausted: false,
    sprinting: false, crouching: false,
    flashlight: true, battery: 1,
    hidden: null, hasKey: false,
    down: false, reviveT: 0, escaped: false, holdE: false,
    inv: { bottles: CFG.player.startBottles, batteries: CFG.player.startBatteries, medkits: 0, fuses: 0, ammo: 0 },
    hasGun: false, gunT: 0,
    stepAcc: 0, stairY: 0, stairProgress: 0, noise: 0,
    message: null,
  };
}

export class Game {
  constructor({ rng = Math.random, difficulty = 'normal', plan, players = 1, names = [], mode = 'solo' } = {}) {
    this.rng = rng;
    this.mode = mode; // solo | host | client
    this.diff = DIFFICULTY[difficulty] || DIFFICULTY.normal;
    this.building = new Building(rng, plan);
    this.levels = this.building.levels;
    this.t = 0;
    this.state = 'playing'; // playing | won | dead
    this.events = []; // consommés par le rendu/audio (ou diffusés par le serveur) à chaque pas
    this.lastHeard = null;
    this.bottles = [];
    this.power = false;
    this.items = [];
    this.players = [];
    const sf = this.building.startFloor, sl = this.levels[sf];
    for (let i = 0; i < players; i++) {
      const p = makePlayer(i, names[i] || `Élève ${i + 1}`, sl, null);
      p.floor = sf;
      // les joueurs partent côte à côte dans le hall
      p.pos.x += (i % 2) * 1.1 - (i === 3 ? 1.1 : 0); p.pos.z += Math.floor(i / 2) * 1.1 - 0.5;
      this.players.push(p);
    }
    this.me = this.players[0];
    this.spawnItems();
    this.say('Un pistolet traîne dans le hall, derrière toi, vers la baie de brassage (côté ouest).');
    this.buildQuests();
    this.objective = this.currentObjective();
    this.enemy = new Enemy(this);
  }

  // ----- compat solo : "le joueur" = le joueur local -----
  get player() { return this.me; }
  get floor() { return this.me.floor; }
  set floor(v) { this.me.floor = v; }
  get level() { return this.levels[this.me.floor]; }
  levelOf(p) { return this.levels[p.floor]; }
  get activePlayers() { return this.players.filter((p) => !p.down && !p.escaped); }

  say(text, p = this.me) {
    if (!p) return;
    p.message = { text, t: this.t };
    this.events.push({ type: 'msg', pid: p.id, text });
  }

  // ----- objets & quêtes -----
  spawnItems() {
    const B = this.building, rng = this.rng;
    const all = [];
    B.levels.forEach((L, f) => L.spots.forEach((s) => all.push({ floor: f, ...s })));
    const take = (pred) => {
      const pool = all.filter(pred);
      if (!pool.length) return null;
      const s = pool[Math.floor(rng() * pool.length)];
      all.splice(all.indexOf(s), 1);
      return s;
    };
    const add = (kind, s) => { if (s) this.items.push({ id: this.items.length, kind, floor: s.floor, x: s.x, z: s.z, room: s.room, taken: false }); };
    const upper = (s) => B.levels.length === 1 || s.floor !== B.exitFloor;
    // pistolet : le premier est posé dans le hall, tout près du départ ; les autres sont dispersés
    add('pistol', take((s) => s.floor === B.startFloor && s.room === 'Hall') || take(() => true));
    for (let i = 1; i < this.players.length; i++) add('pistol', take(() => true));
    // clé : jamais au rez-de-chaussée ; 3 fusibles répartis ; 3 clés USB dans BDE / Mydil / Studio TV si elles existent
    const kf = B.pickKeyFloor(rng);
    add('key', take((s) => s.floor === kf));
    if (B.levels.some((L) => L.panel)) {
      for (let i = 0; i < CFG.quest.fuses; i++) add('fuse', take(upper));
      for (const room of ['BDE', 'Mydil', 'Studio TV']) add('usb', take((s) => s.room === room) || take(upper));
    }
    for (let i = 0; i < 5; i++) add('battery', take(() => true));
    for (let i = 0; i < 4; i++) add('bottle', take(() => true));
    for (let i = 0; i < 2; i++) add('medkit', take(() => true));
    for (let i = 0; i < 5; i++) add('ammo', take(() => true));
    const k = this.items.find((x) => x.kind === 'key');
    // un seul emplacement de repli si le plan n'a aucun point de clé (tests à un étage)
    this.key = k || { kind: 'key', floor: 0, x: 0, z: 0, taken: true };
  }

  buildQuests() {
    const n = CFG.quest.fuses;
    this.quests = [
      { id: 'fuses', title: `Retrouver les ${n} fusibles`, goal: n, progress: 0, optional: false, done: false },
      { id: 'power', title: 'Remettre le courant (baie de brassage, rez-de-chaussée)', goal: n, progress: 0, optional: false, done: false },
      { id: 'key', title: "Trouver la clé de l'entrée", goal: 1, progress: 0, optional: false, done: false },
      { id: 'exit', title: 'Sortir par la porte du hall', goal: 1, progress: 0, optional: false, done: false },
      { id: 'usb', title: 'Récupérer les 3 clés USB (BDE, Mydil, Studio TV)', goal: 3, progress: 0, optional: true, done: false, reward: '+2 piles et une trousse pour tout le monde' },
    ];
    // à un seul étage (tests / ancienne map) : pas de fusibles ni de baie
    if (!this.levels.some((L) => L.panel)) this.quests = this.quests.filter((q) => q.id === 'key' || q.id === 'exit');
    this.questsChanged = true;
  }
  quest(id) { return this.quests.find((q) => q.id === id); }
  bump(id, by = 1) {
    const q = this.quest(id);
    if (!q || q.done) return;
    q.progress = Math.min(q.goal, q.progress + by);
    this.questsChanged = true;
    if (q.progress >= q.goal) this.completeQuest(q);
    this.objective = this.currentObjective();
  }
  completeQuest(q) {
    q.done = true;
    this.events.push({ type: 'quest', id: q.id, title: q.title });
    if (q.id === 'power') this.restorePower();
    if (q.id === 'usb') for (const p of this.players) {
      p.inv.batteries = Math.min(CFG.items.maxBatteries, p.inv.batteries + 2);
      p.inv.medkits = Math.min(CFG.items.maxMedkits, p.inv.medkits + 1);
    }
  }
  currentObjective() {
    const open = this.quests.filter((q) => !q.optional && !q.done);
    const q = open[0];
    if (!q) return 'Va jusqu’à la sortie !';
    if (q.id === 'fuses') return `${q.title} (${q.progress}/${q.goal}) — ils sont cachés dans les salles des étages.`;
    if (q.id === 'power') return `Rapporte les fusibles à la baie de brassage du hall (${q.progress}/${q.goal}).`;
    if (q.id === 'key') return this.levels.length > 1 ? "Trouve la clé de l'entrée : elle est cachée dans un des étages." : "Trouve la clé de la porte d'entrée.";
    if (q.id === 'exit') return "Tu as tout ! Rejoins la porte d'entrée du hall et SORS.";
    return q.title;
  }
  restorePower() {
    this.power = true;
    this.events.push({ type: 'power' });
    // le bruit du disjoncteur résonne dans tout le bâtiment : elle vient voir
    const L = this.levels.find((l) => l.panel);
    const fl = this.levels.indexOf(L);
    this.emitSound({ x: L.panel.x, z: L.panel.z, radius: CFG.quest.powerNoise, type: 'distraction', source: 'world', floor: fl });
  }

  // ----- sons -----
  emitSound(s) {
    const floor = s.floor ?? this.me.floor;
    const ev = { ...s, floor, type: 'sound', soundType: s.type };
    this.events.push(ev);
    for (const p of this.players) if (p.floor === floor) p.noise = Math.max(p.noise, Math.min(1, s.radius / CFG.noise.sprint));
    if (this.mode !== 'client' && this.enemy.floor === floor) this.enemy.hear({ ...s, floor });
  }

  // ----- boucle -----
  /** Solo / client : applique l'entrée du joueur local puis avance le monde. */
  update(dt, input) {
    if (this.state !== 'playing') {
      if (this.state === 'dead') this.me.noise = 0;
      return;
    }
    this.updatePlayer(this.me, dt, input || NEUTRAL);
    this.tick(dt);
  }

  /** Avance le monde (ennemie, batteries, relève, fin de partie). Le serveur n'appelle que celle-ci. */
  tick(dt) {
    if (this.state !== 'playing') return;
    this.t += dt;
    if (this.mode !== 'client') {
      this.updateBottles(dt);
      this.enemy.update(dt);
      this.updateRevive(dt);
      this.updateEndConditions();
    }
    for (const p of this.players) {
      if (p.flashlight && !p.hidden && !p.down && this.mode !== 'client') {
        p.battery = Math.max(0, p.battery - CFG.flashlight.drain * dt);
        if (p.battery <= 0) p.flashlight = false;
      }
      p.noise = Math.max(0, p.noise - dt * 1.2);
    }
  }

  updatePlayer(p, dt, input) {
    const P = CFG.player, L = this.levelOf(p);
    if (p.down || p.escaped) { p.vel.x = p.vel.z = 0; p.sprinting = false; return; }
    p.holdE = !!input.use;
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
    // Escalier : on monte à pied une volée de marches ; tout en haut (ou en bas), on change d'étage
    const fl = L.flightAt(L.cellOf(p.pos.x), L.cellOf(p.pos.z));
    if (fl) {
      const prog = L.flightProgress(fl, p.pos.x, p.pos.z);
      p.stairProgress = prog;
      p.stairY = (fl.up ? 1 : -1) * prog * WALL_H;
      if (prog >= 0.9 && this.useStairs(p, fl)) return;
    } else { p.stairProgress = 0; p.stairY = 0; }
    const moved = Math.hypot(p.pos.x - ox, p.pos.z - oz);
    this.footsteps(p, moved, dt);
  }

  footsteps(p, moved, dt) {
    const P = CFG.player;
    p.stepAcc += moved;
    const mode = p.sprinting ? 'sprint' : p.crouching ? 'crouch' : 'walk';
    if (p.stepAcc >= P.stepDist[mode] && moved / dt > 0.4) {
      p.stepAcc = 0;
      this.events.push({ type: 'playerStep', mode, pid: p.id, x: p.pos.x, z: p.pos.z, floor: p.floor });
      this.emitSound({ x: p.pos.x, z: p.pos.z, radius: CFG.noise[mode], type: 'step', source: 'player', floor: p.floor, pid: p.id });
    }
  }

  /** Serveur : applique la position annoncée par le client (mouvement côté client, confiance entre amis). */
  applyReport(p, rep, dt) {
    if (p.down || p.escaped) return;
    const ox = p.pos.x, oz = p.pos.z;
    if (!p.hidden) {
      p.pos.x = rep.x; p.pos.z = rep.z; p.yaw = rep.yaw;
      p.crouching = !!rep.crouch; p.sprinting = !!rep.sprint;
      p.vel.x = (rep.x - ox) / Math.max(dt, 1e-3); p.vel.z = (rep.z - oz) / Math.max(dt, 1e-3);
      if (rep.floor !== p.floor && this.levels[rep.floor]) {
        const from = p.floor, fl = this.levels[from].flights.find((x) => x.key === rep.fk);
        p.floor = rep.floor; p.stairProgress = 0; p.stairY = 0;
        const to = fl ? this.building.partner(from, fl) : null;
        this.bottles.length = 0;
        if (to) this.enemy.onPlayerChangedFloor(p, from, to, { x: ox, z: oz });
        this.events.push({ type: 'floor', pid: p.id, floor: p.floor, from });
      }
    }
    p.stairY = rep.stairY || 0;
    p.holdE = !!rep.use;
    if (!p.hidden && !rep.flashlight !== !p.flashlight && p.battery > 0) { p.flashlight = !!rep.flashlight; }
    this.footsteps(p, Math.hypot(p.pos.x - ox, p.pos.z - oz), dt);
  }

  useStairs(p, fl) {
    const to = this.building.partner(p.floor, fl);
    if (!to) return false;
    const from = p.floor;
    const oldPos = { x: p.pos.x, z: p.pos.z };
    const f2 = to.flight;
    p.floor = to.floor;
    p.pos.x = f2.landing.x; p.pos.z = f2.landing.z;
    p.vel.x = p.vel.z = 0;
    p.stairY = 0; p.stairProgress = 0;
    p.yaw = Math.atan2(f2.dc, f2.dr); // on repart en tournant le dos à la volée
    p.lastFk = fl.key;
    if (p === this.me) this.bottles.length = 0;
    this.events.push({ type: 'floor', pid: p.id, floor: to.floor, from, yaw: p.yaw, fk: fl.key });
    if (this.mode !== 'client') this.enemy.onPlayerChangedFloor(p, from, to, oldPos);
    return true;
  }

  updateEndConditions() {
    for (const p of this.players) {
      if (p.escaped || p.down) continue;
      const L = this.levelOf(p);
      if (L.at(L.cellOf(p.pos.x), L.cellOf(p.pos.z)) === 'X') {
        p.escaped = true;
        this.events.push({ type: 'escaped', pid: p.id });
        this.bump('exit');
      }
    }
    if (this.state !== 'playing') return;
    const alive = this.players.filter((p) => !p.down && !p.escaped);
    if (!alive.length) {
      this.state = this.players.some((p) => p.escaped) ? 'won' : 'dead';
      this.events.push({ type: this.state === 'won' ? 'win' : 'capture' });
    }
  }

  // ----- capture / relève -----
  /** L'ennemie t'attrape. La trousse te sauve une fois ; sinon tu es à terre (solo : partie perdue). */
  downPlayer(p) {
    if (p.down || p.escaped) return;
    if (p.inv.medkits > 0) {
      p.inv.medkits--;
      this.events.push({ type: 'medkit', pid: p.id });
      this.say('La trousse de secours te remet sur pied !', p);
      return 'saved';
    }
    p.down = true; p.hidden = null; p.flashlight = false; p.reviveT = 0;
    this.events.push({ type: 'down', pid: p.id, x: p.pos.x, z: p.pos.z });
    this.updateEndConditions();
    return 'down';
  }

  updateRevive(dt) {
    for (const d of this.players) {
      if (!d.down) continue;
      const helper = this.players.find((h) => h !== d && !h.down && !h.escaped && h.floor === d.floor && h.holdE
        && Math.hypot(h.pos.x - d.pos.x, h.pos.z - d.pos.z) < CFG.revive.reach);
      if (helper) {
        d.reviveT += dt;
        if (d.reviveT >= CFG.revive.time) {
          d.down = false; d.reviveT = 0; d.flashlight = d.battery > 0;
          this.events.push({ type: 'revived', pid: d.id, by: helper.id });
          this.say(`${helper.name} t'a relevé !`, d);
        }
      } else d.reviveT = Math.max(0, d.reviveT - dt * 0.5);
    }
  }

  // ----- interactions -----
  /** Cherche l'objet visé par le joueur p (même logique pour le texte à l'écran et l'action). */
  findInteractable(p = this.me) {
    const L = this.levelOf(p), R = CFG.player.interactRange;
    if (p.down) return null;
    if (p.hidden) return { kind: 'unhide', label: 'Sortir du casier' };
    const f = fwd(p.yaw);
    const cands = [];
    const consider = (kind, obj, x, z, label, losTarget) => {
      const dx = x - p.pos.x, dz = z - p.pos.z, d = Math.hypot(dx, dz);
      if (d > R || d < 0.4) return;
      if ((dx * f.x + dz * f.z) / d < 0.78) return;
      const t = losTarget || { x, z };
      if (!L.los(p.pos.x, p.pos.z, t.x, t.z)) return;
      cands.push({ kind, obj, label, d });
    };
    const LABEL = { key: "Prendre la clé de l'entrée", fuse: 'Prendre un fusible', usb: 'Prendre la clé USB', battery: 'Prendre une pile', bottle: 'Prendre une bouteille', medkit: 'Prendre une trousse de secours', pistol: 'Prendre le pistolet', ammo: 'Prendre des munitions' };
    const FULL = { ammo: ['ammo', CFG.gun.ammoMax], battery: ['batteries', CFG.items.maxBatteries], bottle: ['bottles', CFG.items.maxBottles], medkit: ['medkits', CFG.items.maxMedkits] };
    for (const it of this.items) if (!it.taken && it.floor === p.floor && !(FULL[it.kind] && p.inv[FULL[it.kind][0]] >= FULL[it.kind][1])) consider(it.kind === 'key' ? 'key' : 'item', it, it.x, it.z, LABEL[it.kind] || 'Prendre');
    if (L.panel) {
      const q = this.quest('power');
      const near = { x: L.panel.x, z: L.panel.z + 0.0 };
      if (q && !q.done) consider('panel', L.panel, L.panel.x, L.panel.z, p.inv.fuses > 0 ? `Insérer un fusible (${q.progress}/${q.goal})` : `Baie de brassage — il manque des fusibles (${q.progress}/${q.goal})`, near);
      else if (q) consider('panelDone', L.panel, L.panel.x, L.panel.z, 'Baie de brassage : le courant est rétabli');
    }
    for (const d of L.doors.values()) {
      const dx = d.x - p.pos.x, dz = d.z - p.pos.z, dd = Math.hypot(dx, dz) || 1;
      const near = { x: d.x - (dx / dd) * 1.05, z: d.z - (dz / dd) * 1.05 };
      if (d.locked) {
        const label = !this.power && this.quest('power') ? "La porte est hors tension — rétablis le courant" : p.hasKey ? 'Déverrouiller la porte (clé)' : "Verrouillée — il faut la clé de l'entrée";
        consider('locked', d, d.x, d.z, label, near);
      } else consider('door', d, d.x, d.z, d.open ? 'Fermer la porte' : 'Ouvrir la porte', near);
    }
    for (const w of L.wardrobes) consider('wardrobe', w, w.x, w.z, 'Se cacher dans le casier');
    for (const o of this.players) {
      if (o === p || !o.down || o.floor !== p.floor) continue;
      consider('revive', o, o.pos.x, o.pos.z, `Maintiens E pour relever ${o.name}`, { x: o.pos.x, z: o.pos.z });
    }
    cands.sort((a, b) => a.d - b.d);
    return cands[0] || null;
  }

  interact(p = this.me) {
    if (this.state !== 'playing' || p.down) return;
    const tgt = this.findInteractable(p);
    if (!tgt) return;
    const L = this.levelOf(p), fl = p.floor;
    switch (tgt.kind) {
      case 'item': case 'key': this.pickItem(p, tgt.obj); break;
      case 'panel': {
        if (p.inv.fuses <= 0) { this.say('Il te faut un fusible.', p); this.events.push({ type: 'locked', pid: p.id }); break; }
        p.inv.fuses--;
        this.events.push({ type: 'fuseIn', pid: p.id, x: L.panel.x, z: L.panel.z, floor: fl });
        this.bump('power');
        this.emitSound({ x: L.panel.x, z: L.panel.z, radius: CFG.noise.unlock, type: 'door', source: 'player', floor: fl });
        break;
      }
      case 'door': {
        const d = tgt.obj;
        if (d.open) {
          // Impossible de fermer la porte sur quelqu'un
          const near = (o) => Math.hypot(o.x - d.x, o.z - d.z) < 1.3;
          if (this.players.some((o) => o.floor === fl && near(o.pos)) || (this.enemy.floor === fl && near(this.enemy.pos))) { this.say('Quelque chose bloque la porte.', p); break; }
          d.open = false;
          this.emitSound({ x: d.x, z: d.z, radius: CFG.noise.doorClose, type: 'door', source: 'player', floor: fl });
        } else {
          d.open = true;
          this.emitSound({ x: d.x, z: d.z, radius: CFG.noise.doorOpen, type: 'door', source: 'player', floor: fl });
        }
        this.events.push({ type: 'door', door: { id: d.id, x: d.x, z: d.z }, floor: fl, open: d.open, by: 'player' });
        break;
      }
      case 'locked': {
        const need = this.quest('power') && !this.power;
        if (p.hasKey && !need) {
          for (const d of L.doors.values()) if (d.locked) { d.locked = false; d.open = true; this.events.push({ type: 'door', door: { id: d.id, x: d.x, z: d.z }, floor: fl, open: true, by: 'player' }); }
          p.hasKey = false;
          this.bump('key', 0);
          this.objective = 'La porte est ouverte. COURS !';
          this.emitSound({ x: tgt.obj.x, z: tgt.obj.z, radius: CFG.noise.unlock, type: 'door', source: 'player', floor: fl });
          this.events.push({ type: 'unlock' });
        } else {
          this.say(need ? "La porte électrique est hors tension. Remets le courant (baie de brassage)." : "La porte d'entrée est verrouillée. Trouve la clé.", p);
          this.events.push({ type: 'locked', pid: p.id });
          this.emitSound({ x: tgt.obj.x, z: tgt.obj.z, radius: CFG.noise.locked, type: 'door', source: 'player', floor: fl });
        }
        break;
      }
      case 'wardrobe': {
        const w = tgt.obj;
        p.hidden = w; p.flashlight = false;
        p.pos.x = w.hidePos.x; p.pos.z = w.hidePos.z;
        p.yaw = Math.atan2(-w.front.x, -w.front.z);
        p.vel.x = p.vel.z = 0;
        this.events.push({ type: 'hide', pid: p.id, wardrobe: w.id, floor: fl, x: p.pos.x, z: p.pos.z, yaw: p.yaw });
        this.emitSound({ x: w.x, z: w.z, radius: CFG.noise.wardrobe, type: 'door', source: 'player', floor: fl });
        this.enemy.onPlayerHid(p, w);
        break;
      }
      case 'unhide': {
        const w = p.hidden;
        p.hidden = null;
        p.pos.x = w.exitPos.x; p.pos.z = w.exitPos.z;
        this.events.push({ type: 'unhide', pid: p.id, wardrobe: w.id, floor: fl, x: p.pos.x, z: p.pos.z, yaw: p.yaw });
        this.emitSound({ x: w.x, z: w.z, radius: CFG.noise.wardrobe, type: 'door', source: 'player', floor: fl });
        break;
      }
      default: break; // revive : géré en continu par updateRevive (touche maintenue)
    }
  }

  pickItem(p, it) {
    const I = CFG.items;
    const full = (k, max) => { if (p.inv[k] >= max) { this.say('Tu ne peux plus en porter.', p); return true; } return false; };
    switch (it.kind) {
      case 'key': p.hasKey = true; this.bump('key'); break;
      case 'fuse': p.inv.fuses++; this.bump('fuses'); break;
      case 'usb': this.bump('usb'); break;
      case 'battery': if (full('batteries', I.maxBatteries)) return; p.inv.batteries++; break;
      case 'bottle': if (full('bottles', I.maxBottles)) return; p.inv.bottles++; break;
      case 'medkit': if (full('medkits', I.maxMedkits)) return; p.inv.medkits++; break;
      case 'pistol': p.hasGun = true; p.inv.ammo = Math.min(CFG.gun.ammoMax, p.inv.ammo + CFG.gun.pack); break;
      case 'ammo': if (full('ammo', CFG.gun.ammoMax)) return; p.inv.ammo = Math.min(CFG.gun.ammoMax, p.inv.ammo + CFG.gun.pack); break;
      default: break;
    }
    it.taken = true;
    if (it.kind === 'key') this.objective = this.currentObjective();
    this.events.push({ type: 'pickup', pid: p.id, kind: it.kind, id: it.id });
    this.objective = this.currentObjective();
  }

  useBattery(p = this.me) {
    if (this.state !== 'playing' || p.down || p.inv.batteries <= 0 || p.battery > 0.85) return false;
    p.inv.batteries--;
    p.battery = Math.min(1, p.battery + CFG.flashlight.batteryGain);
    this.events.push({ type: 'battery', pid: p.id });
    return true;
  }

  toggleFlashlight(p = this.me) {
    if (p.hidden || p.down || this.state !== 'playing') return;
    if (!p.flashlight && p.battery <= 0) { this.say('Plus de batterie ! (R pour mettre une pile)', p); return; }
    p.flashlight = !p.flashlight;
    this.events.push({ type: 'click', pid: p.id });
  }

  // ---------- pistolet : coup hitscan, étourdit l'ennemie, met un coéquipier à terre ----------
  shoot(p = this.me) {
    if (this.state !== 'playing' || p.hidden || p.down || p.escaped || !p.hasGun || this.t < p.gunT) return false;
    const G = CFG.gun, L = this.levelOf(p);
    p.gunT = this.t + G.cooldown;
    if (p.inv.ammo <= 0) { this.events.push({ type: 'dryfire', pid: p.id }); return false; }
    p.inv.ammo--;
    const f = fwd(p.yaw);
    let best = null;
    const test = (kind, obj, pos) => {
      const dx = pos.x - p.pos.x, dz = pos.z - p.pos.z;
      const along = dx * f.x + dz * f.z, perp = Math.abs(dx * f.z - dz * f.x);
      if (along < 0.3 || along > G.range || perp > G.radius) return;
      if (!L.los(p.pos.x, p.pos.z, pos.x, pos.z)) return;
      if (!best || along < best.along) best = { kind, obj, along, pos };
    };
    if (this.enemy.floor === p.floor) test('enemy', this.enemy, this.enemy.pos);
    for (const o of this.players) if (o !== p && o.floor === p.floor && !o.down && !o.escaped && !o.hidden) test('player', o, o.pos);
    // trajectoire jusqu'à la cible ou au premier mur
    let tx = p.pos.x + f.x * 8, tz = p.pos.z + f.z * 8;
    if (best) { tx = best.pos.x; tz = best.pos.z; }
    else for (let d = 0.5; d <= 20; d += 0.5) {
      const nx = p.pos.x + f.x * d, nz = p.pos.z + f.z * d;
      if (!L.passable(L.cellOf(nx), L.cellOf(nz)) || L.blocksSight(L.cellOf(nx), L.cellOf(nz))) break;
      tx = nx; tz = nz;
    }
    this.events.push({ type: 'shot', pid: p.id, floor: p.floor, sx: p.pos.x, sz: p.pos.z, tx, tz, hit: best ? best.kind : null });
    if (best && best.kind === 'enemy') {
      this.enemy.shotBy(p);
      this.events.push({ type: 'enemyHit', floor: p.floor, x: tx, z: tz });
    } else if (best && best.kind === 'player') {
      this.events.push({ type: 'friendlyFire', by: p.id, pid: best.obj.id });
      this.downPlayer(best.obj);
    }
    // la détonation s'entend de très loin : elle vient voir (après l'étourdissement)
    this.emitSound({ x: p.pos.x, z: p.pos.z, radius: G.noise, type: 'distraction', source: 'player', floor: p.floor, pid: p.id });
    return true;
  }

  // ---------- bouteille (diversion) ----------
  throwBottle(p = this.me) {
    const L = this.levelOf(p);
    if (this.state !== 'playing' || p.hidden || p.down || p.inv.bottles <= 0) return false;
    p.inv.bottles--;
    const f = fwd(p.yaw);
    let x = p.pos.x, z = p.pos.z;
    const step = 0.3;
    for (let d = 0; d < CFG.bottle.range; d += step) {
      const nx = p.pos.x + f.x * (d + step), nz = p.pos.z + f.z * (d + step);
      if (!L.passable(L.cellOf(nx), L.cellOf(nz)) || L.blocksSight(L.cellOf(nx), L.cellOf(nz))) break;
      x = nx; z = nz;
    }
    const dist = Math.hypot(x - p.pos.x, z - p.pos.z);
    const b = { sx: p.pos.x, sz: p.pos.z, tx: x, tz: z, t: 0, dur: 0.3 + dist / CFG.bottle.speed, floor: p.floor };
    this.bottles.push(b);
    this.events.push({ type: 'throw', pid: p.id, floor: p.floor, sx: b.sx, sz: b.sz, tx: x, tz: z, dur: b.dur });
    this.emitSound({ x: p.pos.x, z: p.pos.z, radius: CFG.noise.throwSelf, type: 'step', source: 'player', floor: p.floor });
    return true;
  }

  updateBottles(dt) {
    for (let i = this.bottles.length - 1; i >= 0; i--) {
      const b = this.bottles[i];
      b.t += dt;
      if (b.t >= b.dur) {
        this.bottles.splice(i, 1);
        this.events.push({ type: 'bottleBreak', x: b.tx, z: b.tz, floor: b.floor });
        this.emitSound({ x: b.tx, z: b.tz, radius: CFG.noise.bottle, type: 'distraction', source: 'world', floor: b.floor });
      }
    }
  }
}
