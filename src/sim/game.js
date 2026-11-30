// État complet d'une partie (sans rendu, sans réseau). Solo, serveur (host) ou miroir client (client).
// Le rendu lit cet état et lui envoie des entrées ; le serveur Node fait tourner exactement ce même code.
import { CFG, DIFFICULTY, VARIANTS, OBJECTIVES, DOOR_NEEDS } from './config.js';
import { Building } from './building.js';
import { WALL_H, CS } from './level.js';
const CS_HALF = CS / 2;
import { Enemy } from './enemy.js';
import { NOTES } from './notes.js';

const fwd = (yaw) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });
const right = (yaw) => ({ x: Math.cos(yaw), z: -Math.sin(yaw) });
const NEUTRAL = { mx: 0, mz: 0, yaw: 0, sprint: false, crouch: false, use: false, breath: false };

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
    inv: { bottles: CFG.player.startBottles, batteries: CFG.player.startBatteries, medkits: 0, fuses: 0, ammo: 0, shells: 0, rifle: 0, grenades: 0, c4: 0 },
    hasGun: false, hasShotgun: false, hasRifle: false, weapon: null, gunT: 0, charge: null,
    breath: CFG.breath.max, wantBreath: false, holdingBreath: false, breathLock: 0, breatheT: 0,
    stepAcc: 0, stairY: 0, stairProgress: 0, noise: 0,
    message: null,
  };
}

export class Game {
  constructor({ rng = Math.random, difficulty = 'normal', plan, players = 1, names = [], mode = 'solo', impostor = -1, scatter = false, skins = [], variant = 'gardienne', objectives = [] } = {}) {
    this.rng = rng;
    // la nuit : variante de l'ennemie et objectifs en plus (tirés hors graine, voir rollNight)
    this.variant = VARIANTS[variant] ? variant : 'gardienne';
    this.objectives = objectives.filter((k) => OBJECTIVES[k]);
    this.mode = mode; // solo | host | client
    this.diff = DIFFICULTY[difficulty] || DIFFICULTY.normal;
    this.building = new Building(rng, plan);
    this.levels = this.building.levels;
    this.t = 0;
    this.state = 'playing'; // playing | won | dead
    this.events = []; // consommés par le rendu/audio (ou diffusés par le serveur) à chaque pas
    this.lastHeard = null;
    this.bottles = [];
    this.grenades = []; // grenades en vol / au sol, mèche allumée
    this.charges = []; // charges de C4 posées
    this.power = false;
    this.items = [];
    this.rage = 0; // 0..3 : monte à chaque étape franchie (courant, clé, porte)
    this.nextEventT = CFG.events.first; this.lastEvent = null; this.alarm = null; // directeur d'événements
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
    // mode imposteur : seul le serveur sait qui c'est (un client n'apprend que son propre rôle)
    this.impostorMode = impostor >= 0;
    if (this.players[impostor]) this.players[impostor].impostor = true;
    this.players.forEach((p, i) => { p.skin = skins[i] || null; });
    this.scatter = scatter && players > 1;
    this.spawnItems();
    if (this.scatter) this.scatterPlayers();
    else this.say('Un pistolet traîne dans le hall, derrière toi, vers la baie de brassage (côté ouest).');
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
  /** Les joueurs qui doivent s'échapper (tous sauf l'imposteur). */
  get survivors() { return this.players.filter((p) => !p.impostor); }
  get impostor() { return this.players.find((p) => p.impostor) || null; }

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
    const st = B.levels[B.startFloor].playerStart, stL = B.levels[B.startFloor];
    const farFromStart = (s) => s.floor !== B.startFloor || Math.hypot(s.x - stL.cx(st.c), s.z - stL.cz(st.r)) > 12;
    // armes et munitions : n'importe quelle case libre de l'école (couloirs compris), espacées d'au moins 3 m
    const cells = this.floorCells().filter(farFromStart);
    const placed = [];
    const anywhere = () => {
      for (let tries = 0; tries < 40 && cells.length; tries++) {
        const i = Math.floor(rng() * cells.length), s = cells[i];
        if (placed.some((q) => q.floor === s.floor && Math.hypot(q.x - s.x, q.z - s.z) < 3)) continue;
        cells.splice(i, 1);
        // petit décalage dans la case : pas posé pile au centre
        const o = { floor: s.floor, x: s.x + (rng() - 0.5) * 0.9, z: s.z + (rng() - 0.5) * 0.9, room: '' };
        placed.push(o);
        return o;
      }
      return cells.length ? cells.splice(Math.floor(rng() * cells.length), 1)[0] : null;
    };
    // pistolet : le premier est posé dans le hall, tout près du départ ; les autres sont dispersés
    // en mode « chacun se réveille ailleurs », aucune arme n'est offerte au départ
    add('pistol', (this.scatter ? null : take((s) => s.floor === B.startFloor && s.room === 'Hall')) || anywhere());
    for (let i = 1; i < this.players.length; i++) add('pistol', anywhere());
    // clé : jamais au rez-de-chaussée ; 3 fusibles répartis ; 3 clés USB dans BDE / Mydil / Studio TV si elles existent
    const kf = B.pickKeyFloor(rng);
    add('key', take((s) => s.floor === kf));
    if (B.levels.some((L) => L.panel)) {
      for (let i = 0; i < CFG.quest.fuses; i++) add('fuse', take(upper));
      for (const room of ['BDE', 'Mydil', 'Studio TV']) add('usb', take((s) => s.room === room) || take(upper));
    }
    for (let i = 0; i < 6; i++) add('battery', take(() => true));
    for (let i = 0; i < 4; i++) add('bottle', take(() => true));
    for (let i = 0; i < 2; i++) add('medkit', take(() => true));
    for (let i = 0; i < 5; i++) add('ammo', anywhere());
    const heavy = ['shotgun', 'rifle', 'shells', 'shells', 'shells', 'rifleAmmo', 'rifleAmmo', 'rifleAmmo', 'grenade', 'grenade', 'grenade', 'c4', 'c4'];
    if (CFG.startArsenal) {
      // tout l'arsenal par terre, autour du point de départ
      const spots = this.spotsAround(B.startFloor, heavy.length);
      heavy.forEach((k, i) => add(k, spots[i]));
    } else {
      // armes et munitions : réparties au hasard dans toute l'école (jamais à côté du départ)
      for (const k of heavy) add(k, anywhere());
    }
    for (const id of this.objectives) { // objets des objectifs de la nuit, espacés entre eux
      const O = OBJECTIVES[id];
      for (let i = 0; i < O.n; i++) {
        const mine = this.items.filter((x) => x.kind === O.item);
        const ok = (s) => (O.where !== 'upper' || upper(s)) && mine.every((m) => m.floor !== s.floor || Math.hypot(m.x - s.x, m.z - s.z) > 14);
        add(O.item, take(ok) || take((s) => O.where !== 'upper' || upper(s)) || anywhere());
      }
    }
    this.placeNotes();
    const k = this.items.find((x) => x.kind === 'key');
    // un seul emplacement de repli si le plan n'a aucun point de clé (tests à un étage)
    this.key = k || { kind: 'key', floor: 0, x: 0, z: 0, taken: true };
  }

  /** Chacun se réveille seul, ailleurs dans l'école : étages différents si possible, loin des autres et d'elle.
   *  Déterministe (graine partagée) : le serveur et les clients obtiennent les mêmes positions. */
  /** Notes punaisées sur des murs, réparties sur les étages (jamais ramassées : on les lit). */
  placeNotes() {
    const rng = this.rng, cells = this.floorCells(), out = [];
    const order = NOTES.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    for (const n of order) {
      for (let tries = 0; tries < 60; tries++) {
        const c = cells[Math.floor(rng() * cells.length)];
        if (!c || out.some((o) => o.floor === c.floor && Math.hypot(o.x - c.x, o.z - c.z) < 10)) continue;
        if (this.items.some((it) => it.floor === c.floor && Math.hypot(it.x - c.x, it.z - c.z) < 1.5)) continue;
        const L = this.levels[c.floor], cc = L.cellOf(c.x), cr = L.cellOf(c.z);
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dc, dr]) => L.at(cc + dc, cr + dr) === '#');
        if (!dirs.length) continue;
        const [dc, dr] = dirs[Math.floor(rng() * dirs.length)];
        // sur la face du mur, un peu en retrait dans la case (normale = vers la pièce)
        const wx = L.cx(cc) + dc * (CS_HALF - 0.06), wz = L.cz(cr) + dr * (CS_HALF - 0.06);
        out.push({ floor: c.floor, x: wx, z: wz });
        this.items.push({ id: this.items.length, kind: 'note', n, floor: c.floor, x: wx, z: wz, nx: -dc, nz: -dr, room: '', taken: false });
        break;
      }
    }
  }

  /** Toutes les cases de sol libres (hors escaliers), en coordonnées monde. */
  floorCells() {
    // seulement ce qu'on atteint depuis le départ sans clé (rien derrière la porte d'entrée verrouillée, ni dehors)
    const B = this.building, seen = new Set(), q = [], out = [];
    const push = (f, c, r) => { const k = `${f},${c},${r}`; if (!seen.has(k)) { seen.add(k); q.push([f, c, r]); } };
    const s0 = B.levels[B.startFloor].playerStart;
    push(B.startFloor, s0.c, s0.r);
    while (q.length) {
      const [f, c, r] = q.shift(), L = this.levels[f];
      if (L.at(c, r) === '.' && !L.flightAt(c, r)) out.push({ floor: f, x: L.cx(c), z: L.cz(r) });
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc, nr = r + dr, fl = L.flightAt(nc, nr);
        if (fl) { const to = B.partner(f, fl); if (to) push(to.floor, to.flight.landing.c, to.flight.landing.r); }
        else if (L.passable(nc, nr)) push(f, nc, nr);
      }
    }
    return out;
  }

  scatterPlayers() {
    const B = this.building, rng = this.rng;
    const es = B.levels[B.enemyFloor].enemyStart, eL = B.levels[B.enemyFloor];
    const ex = eL.cx(es.c), ez = eL.cz(es.r);
    // nom de la salle la plus proche (pour le message de réveil)
    const roomNear = (f, x, z) => { let best = null, bd = 6; for (const s of B.levels[f].spots) { const d = Math.hypot(s.x - x, s.z - z); if (s.room && d < bd) { bd = d; best = s.room; } } return best; };
    const spots = this.floorCells().filter((s) => !(s.floor === B.enemyFloor && Math.hypot(s.x - ex, s.z - ez) < 16)
      && !this.items.some((it) => it.floor === s.floor && Math.hypot(it.x - s.x, it.z - s.z) < 1.2))
      .map((s) => ({ ...s, room: roomNear(s.floor, s.x, s.z) }));
    // ordre des étages mélangé, puis on répartit les joueurs dessus à tour de rôle
    const floors = B.levels.map((_, f) => f);
    for (let i = floors.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [floors[i], floors[j]] = [floors[j], floors[i]]; }
    const used = [];
    this.players.forEach((p, i) => {
      const f = floors[i % floors.length];
      // le plus loin possible des autres : 12 m, sinon on relâche (jamais deux joueurs au même endroit)
      let alt = [];
      for (const min of [12, 8, 5, 2]) {
        const far = (s) => used.every((u) => u.floor !== s.floor || Math.hypot(u.x - s.x, u.z - s.z) > min);
        alt = spots.filter((s) => s.floor === f && far(s));
        if (!alt.length) alt = spots.filter(far);
        if (alt.length) break;
      }
      const s = alt.length ? alt[Math.floor(rng() * alt.length)] : null;
      if (!s) return; // plan trop petit : on reste au départ commun
      used.push(s);
      p.floor = s.floor; p.pos.x = s.x; p.pos.z = s.z; p.yaw = rng() * Math.PI * 2;
      this.say(`Tu te réveilles seul${s.room ? ` (${s.room})` : ''}… La sortie est au rez-de-chaussée. Sors vivant.`, p);
    });
  }

  // ---------- guidage ----------
  /** Prochaine chose à faire pour p, avec sa position ; si c'est à un autre étage, l'escalier à prendre. null = rien à guider. */
  guide(p = this.me) {
    if (p.down || p.escaped) return null;
    const B = this.building, q = (id) => this.quest(id);
    const cost = (o) => Math.hypot(o.x - p.pos.x, o.z - p.pos.z) + Math.abs(o.floor - p.floor) * 40;
    const nearest = (list) => list.reduce((a, b) => (!a || cost(b) < cost(a) ? b : a), null);
    const loose = (k) => this.items.filter((i) => i.kind === k && !i.taken);
    const holder = (pred) => this.players.find((o) => o !== p && !o.escaped && !o.dead && pred(o));
    const at = (label, floor, x, z) => ({ label, floor, x, z });
    const panelF = this.levels.findIndex((L) => L.panel);
    const panel = panelF >= 0 ? at('Baie de brassage', panelF, this.levels[panelF].panel.x, this.levels[panelF].panel.z) : null;
    let tgt = null;
    const power = q('power');
    if (power && !power.done) {
      if (p.inv.fuses > 0) tgt = panel;
      else {
        const f = nearest(loose('fuse'));
        const h = !f && holder((o) => o.inv.fuses > 0);
        tgt = f ? at('Fusible', f.floor, f.x, f.z) : h ? at(`${h.name} a un fusible`, h.floor, h.pos.x, h.pos.z) : panel;
      }
    } else if (this.missingExtras().length) {
      const xq = this.missingExtras(), kinds = new Set(xq.map((x) => OBJECTIVES[x.id].item));
      const it = nearest(this.items.filter((i) => kinds.has(i.kind) && !i.taken));
      const NAME = { badge: 'Badge', code: 'Fragment du code', relay: 'Relais de secours', photo: 'Photo' };
      tgt = it ? at(NAME[it.kind] || 'Objectif', it.floor, it.x, it.z) : null;
    } else if (q('key') && !q('key').done && !p.hasKey) {
      const k = loose('key')[0], h = !k && holder((o) => o.hasKey);
      tgt = k ? at("Clé de l'entrée", k.floor, k.x, k.z) : h ? at(`${h.name} a la clé`, h.floor, h.pos.x, h.pos.z) : null;
    } else {
      const ex = this.exitSpot();
      if (ex) tgt = at('Sortie', ex.floor, ex.x, ex.z);
    }
    if (!tgt) return null;
    if (tgt.floor === p.floor) return tgt;
    // autre étage : l'escalier le plus proche qui va dans le bon sens
    const up = tgt.floor > p.floor, L = this.levelOf(p);
    const fl = L.flights.filter((f) => f.up === up && B.partner(p.floor, f))
      .map((f) => ({ f, x: f.cells.reduce((s, c) => s + L.cx(c.c), 0) / f.cells.length, z: f.cells.reduce((s, c) => s + L.cz(c.r), 0) / f.cells.length }))
      .reduce((a, b) => (!a || Math.hypot(b.x - p.pos.x, b.z - p.pos.z) < Math.hypot(a.x - p.pos.x, a.z - p.pos.z) ? b : a), null);
    if (!fl) return tgt;
    return { label: `${tgt.label} · ${B.names[tgt.floor]}`, floor: p.floor, x: fl.x, z: fl.z, stairs: up ? 'up' : 'down', final: tgt };
  }

  /** Centre des cases de sortie (devant la porte d'entrée). */
  exitSpot() {
    if (this._exit !== undefined) return this._exit;
    const f = this.building.exitFloor, L = this.levels[f];
    let n = 0, x = 0, z = 0;
    for (let r = 0; r < L.h; r++) for (let c = 0; c < L.w; c++) if (L.at(c, r) === 'X') { n++; x += L.cx(c); z += L.cz(r); }
    this._exit = n ? { floor: f, x: x / n, z: z / n } : null;
    return this._exit;
  }

  // ---------- directeur d'événements ----------
  /** Toutes les ~1 min 15, il se passe quelque chose : aide (ravitaillement, indice, elle s'éloigne, alarme) ou menace (elle flaire quelqu'un, lampes). */
  updateDirector(dt) {
    if (this.alarm && this.t > this.alarm.until) { this.alarm = null; this.events.push({ type: 'worldEvent', kind: 'alarmEnd', text: "L'alarme s'est tue." }); }
    this.nextEventT -= dt;
    if (this.nextEventT > 0) return;
    const E = CFG.events;
    this.nextEventT = E.min + this.rng() * (E.max - E.min);
    const W = [['supply', 3], ['reveal', 3], ['away', 2], ['alarm', 2], ['hunt', 2], ['flicker', 1]].filter(([k]) => k !== this.lastEvent);
    let r = this.rng() * W.reduce((s, [, w]) => s + w, 0), kind = W[0][0];
    for (const [k, w] of W) { if ((r -= w) <= 0) { kind = k; break; } }
    if (this.triggerEvent(kind)) this.lastEvent = kind;
  }

  /** Déclenche un événement (aussi utilisé par les tests). Renvoie false s'il n'a pas pu avoir lieu. */
  triggerEvent(kind) {
    const live = this.players.filter((p) => !p.down && !p.escaped && !p.gone);
    const surv = live.filter((p) => !p.impostor);
    if (!live.length) return false;
    const pick = (list) => list[Math.floor(this.rng() * list.length)];
    const names = this.building.names, e = this.enemy;
    const ev = (o) => this.events.push({ type: 'worldEvent', kind, ...o });
    const roomNear = (f, x, z) => { let best = null, bd = 8; for (const s of this.levels[f].spots) { const d = Math.hypot(s.x - x, s.z - z); if (s.room && d < bd) { bd = d; best = s.room; } } return best; };
    switch (kind) {
      case 'supply': { // caisse de secours : pile, munitions, trousse, à quelques salles d'un joueur
        const who = pick(surv.length ? surv : live);
        const cells = this.floorCells().filter((c) => c.floor === who.floor);
        const ok = cells.filter((c) => { const d = Math.hypot(c.x - who.pos.x, c.z - who.pos.z); return d > 8 && d < 30; });
        const c = pick(ok.length ? ok : cells);
        if (!c) return false;
        ['battery', 'ammo', 'medkit'].forEach((k, i) => {
          const a = i * 2.1;
          this.items.push({ id: this.items.length, kind: k, floor: c.floor, x: c.x + Math.cos(a) * 0.4, z: c.z + Math.sin(a) * 0.4, room: '', taken: false, moved: true, spawned: true });
        });
        const room = roomNear(c.floor, c.x, c.z);
        ev({ floor: c.floor, x: c.x, z: c.z, text: `Un casier de secours s'est ouvert · ${names[c.floor]}${room ? ` (${room})` : ''} : pile, munitions, trousse.` });
        return true;
      }
      case 'reveal': { // indice : où est la prochaine pièce manquante
        const want = this.quest('power') && !this.quest('power').done ? 'fuse' : 'key';
        const it = pick(this.items.filter((i) => i.kind === want && !i.taken));
        if (!it) return false;
        const room = roomNear(it.floor, it.x, it.z);
        ev({ floor: it.floor, x: it.x, z: it.z, text: `${want === 'fuse' ? 'Un grésillement électrique… un fusible' : 'Un tintement de clés… la clé'} est au ${names[it.floor]}${room ? `, près de ${room}` : ''}.` });
        return true;
      }
      case 'away': { // elle part à l'autre bout de l'école
        if (e.fleeing || !e.wander()) return false;
        ev({ floor: e.pending ? e.pending.floor : e.floor, text: 'Un fracas, très loin… elle s\'éloigne. Profites-en.' });
        return true;
      }
      case 'alarm': { // alarme incendie : elle y court, et le vacarme couvre vos pas
        const f = Math.floor(this.rng() * this.levels.length), cells = this.floorCells().filter((c) => c.floor === f), c = pick(cells);
        if (!c) return false;
        this.alarm = { floor: f, x: c.x, z: c.z, until: this.t + CFG.events.alarm };
        if (!e.fleeing) e.lureTo(f, c);
        ev({ floor: f, x: c.x, z: c.z, text: `ALARME INCENDIE · ${names[f]} — elle y va, et le vacarme couvre vos pas.` });
        return true;
      }
      case 'hunt': { // elle flaire un survivant
        if (e.fleeing || !surv.length) return false;
        const who = pick(surv);
        e.lureTo(who.floor, who.pos);
        if (e.floor === who.floor) e.suspicion = Math.max(e.suspicion, 0.6);
        this.say('Elle t\'a flairé… elle arrive. Cache-toi !', who);
        ev({ pid: who.id, floor: who.floor, text: 'Elle a flairé l\'un de vous…' });
        return true;
      }
      case 'flicker': // toutes les lampes grésillent quelques secondes
        ev({ until: this.t + 6, text: 'Les lampes grésillent…' });
        return true;
      default: return false;
    }
  }

  /** n emplacements libres autour du départ (cases praticables, hors escaliers et portes), du plus proche au plus loin. */
  spotsAround(floor, n) {
    const L = this.levels[floor], s = L.playerStart, out = [];
    const cells = [];
    for (let r = 0; r < L.h; r++) for (let c = 0; c < L.w; c++) {
      if (L.at(c, r) !== '.' && L.at(c, r) !== 'P') continue;
      if (!L.passable(c, r) || L.flightAt(c, r)) continue;
      const d = Math.hypot(c - s.c, r - s.r);
      if (d >= 1 && d < 7) cells.push({ c, r, d });
    }
    cells.sort((a, b) => a.d - b.d);
    for (let i = 0; i < n; i++) {
      const cell = cells[Math.floor(i / 2) % Math.max(1, cells.length)];
      if (!cell) { out.push(null); continue; }
      const off = i % 2 ? 0.45 : -0.45; // deux objets par case
      out.push({ floor, x: L.cx(cell.c) + off, z: L.cz(cell.r) + off * 0.5, room: 'Hall' });
    }
    return out;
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
    // objectifs de la nuit : avant la clé (la porte ne s'ouvre pas sans eux)
    const extra = this.objectives.map((id) => ({ id, title: OBJECTIVES[id].title, goal: OBJECTIVES[id].n, progress: 0, optional: false, done: false, extra: true }));
    this.quests.splice(this.quests.findIndex((q) => q.id === 'key'), 0, ...extra);
    this.questsChanged = true;
  }
  quest(id) { return this.quests.find((q) => q.id === id); }
  /** Objectifs de la nuit pas encore remplis (la porte reste fermée tant qu'il en reste). */
  missingExtras() { return this.quests.filter((q) => q.extra && !q.done); }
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
    if (q.id === 'power') this.raiseRage('Le courant est revenu. Elle est furieuse — elle court plus vite.');
    if (q.id === 'key') this.raiseRage('Tu as la clé. Elle le sait : elle entend encore mieux.');
    if (q.extra && OBJECTIVES[q.id].rage) this.raiseRage('Tu as toutes ses photos. Elle hurle quelque part dans l\'école…');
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
    if (q.extra) return `${q.title}${q.goal > 1 ? ` (${q.progress}/${q.goal})` : ''} — ${OBJECTIVES[q.id].hint}`;
    return q.title;
  }
  /** Montée en tension : l'ennemie devient plus rapide et plus attentive (voir CFG.rage). */
  raiseRage(text) {
    this.rage = Math.min(3, this.rage + 1);
    this.events.push({ type: 'rage', level: this.rage, text });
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
    // jauge de bruit du HUD : seulement le joueur qui a fait le bruit (pas l'ennemie, ni une bouteille qui casse)
    if (s.source === 'player') {
      const p = this.players.find((q) => q.id === (s.pid ?? this.me.id));
      if (p) p.noise = Math.max(p.noise, Math.min(1, s.radius / CFG.noise.sprint));
    }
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
    if (this.mode === 'client') {
      this.advanceBottlesVisual(dt);
      for (const g of this.grenades) g.t += dt;
      if (this.grenades.length) this.grenades = this.grenades.filter((g) => g.t < g.fuse + 0.5);
    }
    else {
      this.updateBottles(dt);
      this.updateGrenades(dt);
      this.enemy.update(dt);
      this.updateRevive(dt);
      for (const p of this.players) this.updateBreath(p, dt);
      this.updateDirector(dt);
      this.updateEndConditions();
    }
    for (const p of this.players) {
      if (p.flashlight && !p.hidden && !p.down && this.mode !== 'client' && !(p === this.me && this.cheat?.battery)) {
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
    p.wantBreath = !!input.breath;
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

    const C = p === this.me ? this.cheat : null; // menu caché (client seulement ; le serveur n'en a pas)
    if (C?.stamina) { p.stamina = P.stamina.max; p.exhausted = false; }
    const speed = (p.sprinting ? P.sprint : p.crouching ? P.crouch : P.walk) * (C?.speed || 1);
    const k = Math.min(1, P.accel * dt);
    p.vel.x += (wx * speed - p.vel.x) * k;
    p.vel.z += (wz * speed - p.vel.z) * k;
    const ox = p.pos.x, oz = p.pos.z;
    p.pos.x += p.vel.x * dt;
    p.pos.z += p.vel.z * dt;
    if (!C?.noclip) L.resolveCircle(p.pos, P.radius);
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
        if (to) this.enemy.onPlayerChangedFloor(p, from, to, { x: ox, z: oz });
        this.events.push({ type: 'floor', pid: p.id, floor: p.floor, from });
      }
    }
    p.stairY = rep.stairY || 0;
    p.holdE = !!rep.use;
    p.wantBreath = !!rep.breath;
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
    this.events.push({ type: 'floor', pid: p.id, floor: to.floor, from, yaw: p.yaw, fk: fl.key });
    if (this.mode !== 'client') this.enemy.onPlayerChangedFloor(p, from, to, oldPos);
    return true;
  }

  updateEndConditions() {
    for (const p of this.players) {
      if (p.escaped || p.down) continue;
      const L = this.levelOf(p);
      if (L.at(L.cellOf(p.pos.x), L.cellOf(p.pos.z)) === 'X') {
        if (p.impostor) { // l'imposteur ne sort pas : il doit garder les autres à l'intérieur
          if (!p.exitMsgT || this.t - p.exitMsgT > 6) { p.exitMsgT = this.t; this.say('Tu es l\'imposteur : ne sors pas, empêche-les de sortir.', p); }
          continue;
        }
        p.escaped = true;
        this.events.push({ type: 'escaped', pid: p.id });
        this.bump('exit');
      }
    }
    if (this.state !== 'playing') return;
    if (this.impostorMode) {
      // fin quand plus aucun survivant n'est debout à l'intérieur : un seul évadé suffit aux survivants
      const surv = this.survivors;
      if (surv.some((p) => !p.down && !p.escaped)) return;
      const winner = surv.some((p) => p.escaped) ? 'survivors' : 'impostor';
      this.state = winner === 'survivors' ? 'won' : 'dead';
      const imp = this.impostor;
      this.events.push({ type: this.state === 'won' ? 'win' : 'capture', winner, imp: imp ? imp.id : -1, impName: imp ? imp.name : '' });
      return;
    }
    const alive = this.players.filter((p) => !p.down && !p.escaped);
    if (!alive.length) {
      this.state = this.players.some((p) => p.escaped) ? 'won' : 'dead';
      this.events.push({ type: this.state === 'won' ? 'win' : 'capture' });
    }
  }

  // ----- souffle (dans un casier) -----
  /** Espace maintenu dans un casier : on retient son souffle. Si elle ouvre sans t'avoir vu entrer, elle ne te trouve pas.
   *  Sans retenir son souffle, elle t'entend respirer quand elle passe tout près. Trop longtemps : on reprend son souffle bruyamment. */
  updateBreath(p, dt) {
    const B = CFG.breath;
    p.breathLock = Math.max(0, p.breathLock - dt);
    if (!p.hidden || p.down) {
      p.holdingBreath = false; p.breatheT = 0;
      p.breath = Math.min(B.max, p.breath + B.regen * 2 * dt);
      return;
    }
    const w = p.hidden;
    p.holdingBreath = p.wantBreath && p.breathLock === 0 && p.breath > 0;
    if (p.holdingBreath) {
      p.breath = Math.max(0, p.breath - dt);
      if (p.breath === 0) {
        p.holdingBreath = false; p.breathLock = B.gaspLock;
        this.events.push({ type: 'gasp', pid: p.id, floor: p.floor, x: w.x, z: w.z });
        this.say('Tu reprends ton souffle… trop fort !', p);
        this.emitSound({ x: w.x, z: w.z, radius: B.gaspNoise, type: 'breath', source: 'player', floor: p.floor, pid: p.id, wardrobe: w });
      }
      return;
    }
    p.breath = Math.min(B.max, p.breath + B.regen * dt);
    const e = this.enemy;
    if (e.floor === p.floor && Math.hypot(e.pos.x - w.x, e.pos.z - w.z) < B.breatheNear) {
      p.breatheT += dt;
      if (p.breatheT >= B.breatheEvery) {
        p.breatheT = 0;
        this.events.push({ type: 'breathe', pid: p.id });
        this.emitSound({ x: w.x, z: w.z, radius: B.breatheNoise, type: 'breath', source: 'player', floor: p.floor, pid: p.id, wardrobe: w });
      }
    } else p.breatheT = 0;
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
    if (p.hidden) { p.pos.x = p.hidden.exitPos.x; p.pos.z = p.hidden.exitPos.z; }
    p.down = true; p.hidden = null; p.flashlight = false; p.reviveT = 0;
    this.dropLoot(p);
    this.events.push({ type: 'down', pid: p.id, x: p.pos.x, z: p.pos.z });
    this.updateEndConditions();
    return 'down';
  }

  /** Un joueur à terre lâche la clé et ses fusibles : un coéquipier peut les ramasser (sinon la partie serait bloquée). */
  dropLoot(p) {
    if (this.players.length < 2) return;
    const drop = (it, k) => {
      const a = k * 2.1;
      Object.assign(it, { taken: false, moved: true, floor: p.floor, x: p.pos.x + Math.cos(a) * 0.35, z: p.pos.z + Math.sin(a) * 0.35 });
    };
    let k = 0;
    if (p.hasKey && this.key && this.items.includes(this.key)) { drop(this.key, k++); p.hasKey = false; }
    for (; p.inv.fuses > 0; p.inv.fuses--) {
      const f = this.items.find((x) => x.kind === 'fuse' && x.taken && !x.used && !x.dropping);
      if (!f) break;
      f.dropping = true; drop(f, k++);
    }
    for (const it of this.items) delete it.dropping;
    if (k) for (const o of this.players) if (o !== p && !o.gone) this.say(`${p.name} est à terre : ses objets sont tombés au sol.`, o);
  }

  /** Serveur : un joueur s'est déconnecté. Il reste à terre définitivement, ses objets de quête tombent au sol. */
  removePlayer(p) {
    if (!p || p.gone) return;
    p.gone = true; p.escaped = false; p.name += ' (déco)';
    if (!p.down) { p.down = true; p.hidden = null; p.flashlight = false; p.reviveT = 0; this.dropLoot(p); }
    this.events.push({ type: 'down', pid: p.id, x: p.pos.x, z: p.pos.z });
    this.updateEndConditions();
  }

  updateRevive(dt) {
    for (const d of this.players) {
      if (!d.down || d.gone || d.dead) continue;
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
    if (p.down || p.escaped) return null;
    if (p.hidden) return this.t < (p.trappedT || 0) ? { kind: 'stuck', label: 'La porte est bloquée…' } : { kind: 'unhide', label: 'Sortir du casier' };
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
    const W = CFG.weapons;
    const LABEL = { note: 'Lire la note', key: "Prendre la clé de l'entrée", fuse: 'Prendre un fusible', usb: 'Prendre la clé USB', battery: 'Prendre une pile', bottle: 'Prendre une bouteille', medkit: 'Prendre une trousse de secours', pistol: 'Prendre le pistolet', ammo: 'Prendre des munitions (pistolet)',
      badge: 'Prendre le badge de la surveillante', code: 'Prendre le fragment de code', relay: 'Réarmer le relais (bruyant !)', photo: 'Prendre la photo',
      shotgun: 'Prendre le fusil à pompe', rifle: 'Prendre le M4', shells: 'Prendre des cartouches', rifleAmmo: 'Prendre un chargeur de M4', grenade: 'Prendre une grenade', c4: 'Prendre une charge de C4' };
    const FULL = { ammo: ['ammo', W.pistol.max], shells: ['shells', W.shotgun.max], rifleAmmo: ['rifle', W.rifle.max], grenade: ['grenades', W.grenade.max], c4: ['c4', W.c4.max],
      battery: ['batteries', CFG.items.maxBatteries], bottle: ['bottles', CFG.items.maxBottles], medkit: ['medkits', CFG.items.maxMedkits] };
    for (const it of this.items) if (!it.taken && it.floor === p.floor && !(FULL[it.kind] && p.inv[FULL[it.kind][0]] >= FULL[it.kind][1])) consider(it.kind === 'key' ? 'key' : it.kind === 'note' ? 'note' : 'item', it, it.x, it.z, LABEL[it.kind] || 'Prendre');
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
        const miss = this.missingExtras()[0];
        const label = !this.power && this.quest('power') ? "La porte est hors tension — rétablis le courant" : miss ? `La porte refuse de s'ouvrir — il manque ${DOOR_NEEDS[miss.id]}` : p.hasKey ? 'Déverrouiller la porte (clé)' : "Verrouillée — il faut la clé de l'entrée";
        consider('locked', d, d.x, d.z, label, near);
      } else consider('door', d, d.x, d.z, d.open ? 'Fermer la porte' : 'Ouvrir la porte', near);
    }
    for (const w of L.wardrobes) if (!this.players.some((o) => o.hidden === w)) consider('wardrobe', w, w.x, w.z, 'Se cacher dans le casier');
    for (const o of this.players) {
      if (o === p || !o.down || o.gone || o.floor !== p.floor) continue;
      consider('revive', o, o.pos.x, o.pos.z, `Maintiens E pour relever ${o.name}`, { x: o.pos.x, z: o.pos.z });
    }
    cands.sort((a, b) => a.d - b.d);
    return cands[0] || null;
  }

  interact(p = this.me) {
    if (this.state !== 'playing' || p.down || p.escaped) return;
    const tgt = this.findInteractable(p);
    if (!tgt) return;
    const L = this.levelOf(p), fl = p.floor;
    switch (tgt.kind) {
      case 'item': case 'key': this.pickItem(p, tgt.obj); break;
      case 'note': this.events.push({ type: 'read', pid: p.id, n: tgt.obj.n }); break; // on la lit, elle reste au mur
      case 'panel': {
        if (p.inv.fuses <= 0) { this.say('Il te faut un fusible.', p); this.events.push({ type: 'locked', pid: p.id }); break; }
        p.inv.fuses--;
        { const f = this.items.find((x) => x.kind === 'fuse' && x.taken && !x.used); if (f) f.used = true; }
        this.events.push({ type: 'fuseIn', pid: p.id, x: L.panel.x, z: L.panel.z, floor: fl });
        this.bump('power');
        this.emitSound({ x: L.panel.x, z: L.panel.z, radius: CFG.noise.unlock, type: 'door', source: 'player', floor: fl, pid: p.id });
        break;
      }
      case 'door': {
        const d = tgt.obj;
        if (d.open) {
          // Impossible de fermer la porte sur quelqu'un
          const near = (o) => Math.hypot(o.x - d.x, o.z - d.z) < 1.3;
          if (this.players.some((o) => o.floor === fl && near(o.pos)) || (this.enemy.floor === fl && near(this.enemy.pos))) { this.say('Quelque chose bloque la porte.', p); break; }
          d.open = false;
          this.emitSound({ x: d.x, z: d.z, radius: CFG.noise.doorClose, type: 'door', source: 'player', floor: fl, pid: p.id });
        } else {
          d.open = true;
          this.emitSound({ x: d.x, z: d.z, radius: CFG.noise.doorOpen, type: 'door', source: 'player', floor: fl, pid: p.id });
        }
        this.events.push({ type: 'door', door: { id: d.id, x: d.x, z: d.z }, floor: fl, open: d.open, by: 'player' });
        break;
      }
      case 'locked': {
        const need = this.quest('power') && !this.power, miss = this.missingExtras()[0];
        if (p.hasKey && !need && !miss) {
          for (const d of L.doors.values()) if (d.locked) { d.locked = false; d.open = true; this.events.push({ type: 'door', door: { id: d.id, x: d.x, z: d.z }, floor: fl, open: true, by: 'player' }); }
          p.hasKey = false;
          this.objective = 'La porte est ouverte. COURS !';
          this.emitSound({ x: tgt.obj.x, z: tgt.obj.z, radius: CFG.noise.unlock, type: 'door', source: 'player', floor: fl, pid: p.id });
          this.events.push({ type: 'unlock' });
          // final : elle sait que vous vous enfuyez et fonce vers le hall
          this.raiseRage('La porte est ouverte… elle arrive. COURS !');
          if (this.mode !== 'client') this.enemy.finale(fl, tgt.obj.x, tgt.obj.z);
        } else {
          this.say(need ? "La porte électrique est hors tension. Remets le courant (baie de brassage)." : miss ? `La porte refuse de s'ouvrir : il manque ${DOOR_NEEDS[miss.id]}.` : "La porte d'entrée est verrouillée. Trouve la clé.", p);
          this.events.push({ type: 'locked', pid: p.id });
          this.emitSound({ x: tgt.obj.x, z: tgt.obj.z, radius: CFG.noise.locked, type: 'door', source: 'player', floor: fl, pid: p.id });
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
        this.emitSound({ x: w.x, z: w.z, radius: CFG.noise.wardrobe, type: 'door', source: 'player', floor: fl, pid: p.id });
        if (w.trap && !p.impostor) { this.springTrap(p, w, fl); break; }
        this.enemy.onPlayerHid(p, w);
        break;
      }
      case 'unhide': {
        if (this.t < (p.trappedT || 0)) break; // casier piégé : porte bloquée
        const w = p.hidden;
        p.hidden = null; p.holdingBreath = false;
        p.pos.x = w.exitPos.x; p.pos.z = w.exitPos.z;
        this.events.push({ type: 'unhide', pid: p.id, wardrobe: w.id, floor: fl, x: p.pos.x, z: p.pos.z, yaw: p.yaw });
        this.emitSound({ x: w.x, z: w.z, radius: CFG.noise.wardrobe, type: 'door', source: 'player', floor: fl, pid: p.id });
        break;
      }
      default: break; // revive : géré en continu par updateRevive (touche maintenue)
    }
  }

  pickItem(p, it) {
    const I = CFG.items, W = CFG.weapons;
    const full = (k, max) => { if (p.inv[k] >= max) { this.say('Tu ne peux plus en porter.', p); return true; } return false; };
    switch (it.kind) {
      case 'key': p.hasKey = true; this.bump('key'); break;
      case 'fuse': p.inv.fuses++; this.bump('fuses'); break;
      case 'usb': this.bump('usb'); break;
      case 'badge': case 'code': case 'relay': case 'photo': {
        const id = this.objectives.find((o) => OBJECTIVES[o].item === it.kind), O = OBJECTIVES[id];
        if (O && O.noise) this.emitSound({ x: it.x, z: it.z, radius: O.noise, type: 'distraction', source: 'world', floor: p.floor });
        if (it.kind === 'relay') this.events.push({ type: 'relay', x: it.x, z: it.z, floor: p.floor });
        if (id) this.bump(id);
        break;
      }
      case 'battery': if (full('batteries', I.maxBatteries)) return; p.inv.batteries++; break;
      case 'bottle': if (full('bottles', I.maxBottles)) return; p.inv.bottles++; break;
      case 'medkit': if (full('medkits', I.maxMedkits)) return; p.inv.medkits++; break;
      case 'pistol': p.hasGun = true; this.addAmmo(p, 'pistol'); if (!p.weapon) this.setWeapon(p, 'pistol'); break;
      case 'shotgun': p.hasShotgun = true; this.addAmmo(p, 'shotgun'); this.setWeapon(p, 'shotgun'); break;
      case 'rifle': p.hasRifle = true; this.addAmmo(p, 'rifle'); this.setWeapon(p, 'rifle'); break;
      case 'ammo': if (full('ammo', W.pistol.max)) return; this.addAmmo(p, 'pistol'); break;
      case 'shells': if (full('shells', W.shotgun.max)) return; this.addAmmo(p, 'shotgun'); break;
      case 'rifleAmmo': if (full('rifle', W.rifle.max)) return; this.addAmmo(p, 'rifle'); break;
      case 'grenade': if (full('grenades', W.grenade.max)) return; this.addAmmo(p, 'grenade'); if (!p.weapon) this.setWeapon(p, 'grenade'); break;
      case 'c4': if (full('c4', W.c4.max)) return; this.addAmmo(p, 'c4'); if (!p.weapon) this.setWeapon(p, 'c4'); break;
      default: break;
    }
    it.taken = true;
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

  // ---------- armes ----------
  addAmmo(p, w) { const W = CFG.weapons[w]; p.inv[W.ammo] = Math.min(W.max, p.inv[W.ammo] + W.pack); }

  /** L'arme w est-elle utilisable par p (possédée, ou explosif en stock / charge posée) ? */
  owns(p, w) {
    switch (w) {
      case 'pistol': return p.hasGun;
      case 'shotgun': return p.hasShotgun;
      case 'rifle': return p.hasRifle;
      case 'grenade': return p.inv.grenades > 0;
      case 'c4': return p.inv.c4 > 0 || !!p.charge;
      default: return false;
    }
  }

  setWeapon(p, w) {
    if (p.weapon === w) return;
    p.weapon = w;
    p.gunT = Math.max(p.gunT, this.t + 0.35); // le temps de sortir l'arme
    this.events.push({ type: 'weapon', pid: p.id, w });
  }

  /** Changer d'arme (touches 1-5 / molette). */
  /** Menu caché : toutes les armes et de quoi tirer (solo, ou serveur après vérification du code). */
  giveAll(p) {
    p.hasGun = p.hasShotgun = p.hasRifle = true;
    Object.assign(p.inv, { ammo: 99, shells: 40, rifle: 300, grenades: 9, c4: 5, medkits: Math.max(p.inv.medkits, 5), batteries: Math.max(p.inv.batteries, 5), bottles: Math.max(p.inv.bottles, 9) });
    p.battery = 1;
  }

  switchWeapon(p, w) {
    if (this.state !== 'playing' || p.down || p.hidden || !CFG.weapons[w] || !this.owns(p, w)) return false;
    this.setWeapon(p, w);
    return true;
  }

  /** Arme suivante possédée (quand on n'a plus de grenade / C4). */
  fallbackWeapon(p) {
    const order = ['rifle', 'shotgun', 'pistol', 'grenade', 'c4'];
    const w = order.find((k) => this.owns(p, k)) || null;
    if (w) this.setWeapon(p, w); else p.weapon = null;
  }

  /** Rayon de tir depuis p dans la direction yaw : première cible touchée (ennemie / joueur) ou premier mur. */
  hitscan(p, yaw, range, radius) {
    const L = this.levelOf(p), f = fwd(yaw);
    let best = null;
    const test = (kind, obj, pos) => {
      const dx = pos.x - p.pos.x, dz = pos.z - p.pos.z;
      const along = dx * f.x + dz * f.z, perp = Math.abs(dx * f.z - dz * f.x);
      if (along < 0.3 || along > range || perp > radius) return;
      if (!L.los(p.pos.x, p.pos.z, pos.x, pos.z)) return;
      if (!best || along < best.along) best = { kind, obj, along, pos };
    };
    if (this.enemy.floor === p.floor) test('enemy', this.enemy, this.enemy.pos);
    // mode imposteur : on peut aussi tirer sur un joueur à terre (l'achever)
    for (const o of this.players) if (o !== p && o.floor === p.floor && !o.escaped && !o.hidden && !o.gone && (!o.down || (this.impostorMode && !o.dead))) test('player', o, o.pos);
    if (best) return { ...best, tx: best.pos.x, tz: best.pos.z };
    let tx = p.pos.x + f.x * 8, tz = p.pos.z + f.z * 8;
    for (let d = 0.5; d <= range; d += 0.5) {
      const nx = p.pos.x + f.x * d, nz = p.pos.z + f.z * d;
      if (!L.passable(L.cellOf(nx), L.cellOf(nz)) || L.blocksSight(L.cellOf(nx), L.cellOf(nz))) break;
      tx = nx; tz = nz;
    }
    return { kind: null, tx, tz };
  }

  /** Clic gauche : tire avec l'arme en main (ou lance la grenade / pose ou déclenche le C4). */
  shoot(p = this.me, pt = 0) {
    if (this.state !== 'playing' || p.hidden || p.down || p.escaped) return false;
    if (!p.weapon && p.hasGun) p.weapon = 'pistol';
    const w = p.weapon;
    if (!w || !this.owns(p, w) || this.t < p.gunT) return false;
    const W = CFG.weapons[w];
    p.gunT = this.t + W.cooldown;
    if (w === 'grenade') return this.throwGrenade(p);
    if (w === 'c4') return this.useC4(p);
    if (p.inv[W.ammo] <= 0) { this.events.push({ type: 'dryfire', pid: p.id, w }); return false; }
    if (!p.infAmmo) p.inv[W.ammo]--; // infAmmo : menu caché
    const rays = W.pellets || 1;
    let enemyHits = 0, first = null;
    const victims = new Set(), imp = [];
    for (let i = 0; i < rays; i++) {
      // dispersion : gerbe de plombs pour le fusil à pompe, léger écart en rafale pour le M4
      const spread = W.spread ? (this.rng() + this.rng() - 1) * W.spread : 0;
      const h = this.hitscan(p, p.yaw + spread, W.range, W.radius);
      if (!first) first = h;
      if (rays > 1) imp.push([Math.round(h.tx * 100) / 100, Math.round(h.tz * 100) / 100]);
      if (h.kind === 'enemy') enemyHits++;
      else if (h.kind === 'player') victims.add(h.obj);
    }
    const hit = enemyHits ? 'enemy' : victims.size ? 'player' : null;
    this.events.push({ type: 'shot', pid: p.id, w, floor: p.floor, sx: p.pos.x, sz: p.pos.z, tx: first.tx, tz: first.tz, pt: Math.round((Number.isFinite(pt) ? Math.max(-1.5, Math.min(1.5, pt)) : 0) * 1000) / 1000, hit, imp: imp.length ? imp : undefined });
    if (enemyHits) {
      const e = this.enemy;
      this.events.push({ type: 'enemyHit', floor: p.floor, x: e.pos.x, z: e.pos.z, w, n: enemyHits });
      if (e.damage(W.dmg * enemyHits, p, { x: p.pos.x, z: p.pos.z })) { /* elle s'enfuit : pas d'étourdissement */ }
      else if (w === 'shotgun') e.shotBy(p, Math.max(1.5, W.stun * Math.min(1, enemyHits / W.fullHits)));
      else if (w === 'rifle') {
        // le M4 ne l'arrête pas d'une balle : il faut la toucher plusieurs fois de suite
        e.stagger += W.stagger * enemyHits;
        if (e.stagger >= 1) { e.stagger = 0; e.shotBy(p, W.stun); }
      } else e.shotBy(p, W.stun);
    }
    let finished = false;
    for (const o of victims) {
      if (o.down) { // déjà à terre : achevé, plus relevable
        o.dead = true; o.reviveT = 0; finished = true;
        this.events.push({ type: 'finished', pid: o.id, floor: o.floor, x: o.pos.x, z: o.pos.z });
        this.say('On t\'a achevé. Tu ne peux plus être relevé…', o);
      } else {
        this.events.push({ type: 'friendlyFire', by: p.id, pid: o.id });
        this.downPlayer(o);
      }
    }
    // l'imposteur qui tire sur quelqu'un sous les yeux d'un survivant est démasqué
    if (victims.size && p.impostor) this.sneaky(p, finished ? 'achever quelqu\'un' : 'tirer sur quelqu\'un');
    if (finished) this.updateEndConditions();
    // la détonation s'entend de très loin : elle vient voir (après l'étourdissement)
    this.emitSound({ x: p.pos.x, z: p.pos.z, radius: W.noise, type: 'distraction', source: 'player', floor: p.floor, pid: p.id });
    return true;
  }

  /** Serveur : le client envoie sa position et son angle exacts au moment du tir (sinon l'hôte tire depuis la dernière position reçue, en retard quand on marche). */
  applyAim(p, a) {
    if (!a || p.down || p.escaped || p.hidden || ![a.x, a.z, a.yaw].every(Number.isFinite)) return;
    if (Math.hypot(a.x - p.pos.x, a.z - p.pos.z) > 2.5) return; // écart absurde : on garde la position connue
    const L = this.levelOf(p);
    if (!L.passable(L.cellOf(a.x), L.cellOf(a.z))) return;
    p.pos.x = a.x; p.pos.z = a.z; p.yaw = a.yaw;
  }

  // ---------- imposteur ----------
  /** Survivants qui voient p en ce moment (debout, face à lui, ligne de vue ; dans le noir il faut être tout près). */
  witnesses(p) {
    const I = CFG.impostor, L = this.levelOf(p), out = [];
    if (p.hidden || p.down || p.escaped) return out;
    for (const o of this.players) {
      if (o === p || o.impostor || o.down || o.escaped || o.gone || o.floor !== p.floor) continue;
      const dx = p.pos.x - o.pos.x, dz = p.pos.z - o.pos.z, d = Math.hypot(dx, dz);
      // lampe éteinte des deux côtés : on ne distingue rien au-delà de quelques mètres
      const range = p.flashlight || o.flashlight ? I.witnessRange : I.witnessDark;
      if (d > range) continue;
      const f = fwd(o.yaw);
      if (d > 0.8 && (dx * f.x + dz * f.z) / d < I.witnessCone) continue;
      if (!L.los(o.pos.x, o.pos.z, p.pos.x, p.pos.z)) continue;
      out.push(o);
    }
    return out;
  }

  /** Vu en train d'agir : tout le monde apprend qui est l'imposteur, et la Gardienne ne l'ignore plus. */
  expose(p, witness, what) {
    if (p.exposed) return;
    p.exposed = true;
    this.events.push({ type: 'exposed', pid: p.id, name: p.name, by: witness.id, byName: witness.name, what });
    for (const o of this.players) if (o !== p) this.say(o === witness ? `Tu as vu ${p.name} ${what} ! C'est l'imposteur.` : `${witness.name} a vu ${p.name} ${what} : c'est l'imposteur !`, o);
    this.say('On t\'a vu… Tu es démasqué. Elle ne t\'ignore plus.', p);
  }

  /** Une action louche : démasqué si un survivant regarde. */
  sneaky(p, what) {
    const w = this.witnesses(p);
    if (w.length) this.expose(p, w[0], what);
  }

  /** Appât : un bruit qu'elle seule entend là où il vise (sur son étage), ou elle monte/descend jusqu'à lui. */
  lure(p) {
    const I = CFG.impostor;
    if (!this.impostorMode || !p.impostor || this.state !== 'playing' || p.down || p.escaped) return false;
    if (this.t < (p.lureT || 0)) return false;
    p.lureT = this.t + I.lureCooldown;
    const at = this.throwTarget(p, I.lureRange), e = this.enemy;
    if (this.mode === 'client') return true;
    if (e.floor === p.floor) e.lureTo(p.floor, at);
    else e.lureTo(p.floor, at);
    return true;
  }

  /** Piège le casier visé : le prochain survivant qui s'y cache reste coincé, la porte claque et elle accourt. */
  trapWardrobe(p) {
    const I = CFG.impostor;
    if (!this.impostorMode || !p.impostor || this.state !== 'playing' || p.down || p.escaped || p.hidden) return false;
    if (this.t < (p.trapT || 0)) return false;
    const tgt = this.findInteractable(p);
    if (!tgt || tgt.kind !== 'wardrobe' || tgt.obj.trap) return false;
    const mine = this.levels.flatMap((L) => L.wardrobes).filter((w) => w.trap);
    if (mine.length >= I.maxTraps) mine[0].trap = false; // le plus ancien saute
    tgt.obj.trap = true;
    p.trapT = this.t + I.trapCooldown;
    this.sneaky(p, 'piéger un casier');
    return true;
  }

  springTrap(p, w, fl) {
    const I = CFG.impostor;
    w.trap = false;
    p.trappedT = this.t + I.trapLock;
    this.events.push({ type: 'trap', pid: p.id, floor: fl, x: w.x, z: w.z });
    this.say('Le casier était piégé ! La porte est bloquée…', p);
    // gros bruit : elle sait exactement où chercher
    this.emitSound({ x: w.x, z: w.z, radius: I.trapNoise, type: 'distraction', source: 'world', floor: fl });
    if (this.mode === 'client') return;
    if (this.enemy.floor === fl) this.enemy.checkWardrobe(w);
    else this.enemy.lureTo(fl, w.frontPos);
  }

  // ---------- explosifs ----------
  /** Point d'arrivée d'un objet lancé droit devant (s'arrête au premier mur / porte fermée). */
  throwTarget(p, range) {
    const L = this.levelOf(p), f = fwd(p.yaw), step = 0.3;
    let x = p.pos.x, z = p.pos.z;
    for (let d = 0; d < range; d += step) {
      const nx = p.pos.x + f.x * (d + step), nz = p.pos.z + f.z * (d + step);
      if (!L.passable(L.cellOf(nx), L.cellOf(nz)) || L.blocksSight(L.cellOf(nx), L.cellOf(nz))) break;
      x = nx; z = nz;
    }
    return { x, z };
  }

  throwGrenade(p) {
    const W = CFG.weapons.grenade;
    if (p.inv.grenades <= 0) return false;
    if (!p.infAmmo) p.inv.grenades--;
    const t = this.throwTarget(p, W.throwRange);
    const dist = Math.hypot(t.x - p.pos.x, t.z - p.pos.z);
    const g = { id: (this.nadeId = (this.nadeId || 0) + 1), sx: p.pos.x, sz: p.pos.z, tx: t.x, tz: t.z, t: 0, dur: 0.25 + dist / W.speed, fuse: W.fuse, floor: p.floor, owner: p.id, landed: false };
    this.grenades.push(g);
    this.events.push({ type: 'grenadeThrow', pid: p.id, id: g.id, floor: g.floor, sx: g.sx, sz: g.sz, tx: g.tx, tz: g.tz, dur: g.dur, fuse: g.fuse });
    this.emitSound({ x: p.pos.x, z: p.pos.z, radius: CFG.noise.throwSelf, type: 'step', source: 'player', floor: p.floor, pid: p.id });
    if (p.inv.grenades <= 0) this.fallbackWeapon(p);
    return true;
  }

  updateGrenades(dt) {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.t += dt;
      if (!g.landed && g.t >= g.dur) {
        g.landed = true;
        this.events.push({ type: 'grenadeLand', id: g.id, floor: g.floor, x: g.tx, z: g.tz });
        this.emitSound({ x: g.tx, z: g.tz, radius: 4, type: 'step', source: 'world', floor: g.floor });
      }
      if (g.t >= g.fuse) {
        this.grenades.splice(i, 1);
        this.explode(g.floor, g.tx, g.tz, CFG.weapons.grenade, g.owner, g.id);
      }
    }
  }

  /** C4 : 1er clic = poser la charge devant soi ; clic suivant = la faire sauter (de n'importe où). */
  useC4(p) {
    const W = CFG.weapons.c4;
    if (p.charge) {
      const c = p.charge;
      p.charge = null;
      this.charges = this.charges.filter((x) => x !== c);
      this.events.push({ type: 'c4Detonate', pid: p.id, id: c.id });
      this.explode(c.floor, c.x, c.z, W, p.id, null);
      if (!this.owns(p, 'c4')) this.fallbackWeapon(p);
      return true;
    }
    if (p.inv.c4 <= 0) return false;
    const t = this.throwTarget(p, 0.8);
    if (!p.infAmmo) p.inv.c4--;
    const c = { id: (this.chargeId = (this.chargeId || 0) + 1), floor: p.floor, x: t.x, z: t.z, owner: p.id };
    this.charges.push(c);
    p.charge = c;
    this.events.push({ type: 'c4Plant', pid: p.id, id: c.id, floor: c.floor, x: c.x, z: c.z });
    this.say('Charge posée. Clic gauche pour la faire sauter (de loin !).', p);
    this.emitSound({ x: c.x, z: c.z, radius: 2, type: 'step', source: 'player', floor: c.floor, pid: p.id });
    return true;
  }

  /** Explosion : l'ennemie est sonnée longtemps si elle est dans le souffle, les joueurs trop proches tombent, les portes s'ouvrent. */
  explode(floor, x, z, W, owner, id) {
    const L = this.levels[floor];
    this.events.push({ type: 'explosion', floor, x, z, r: W.blast, id });
    this.emitSound({ x, z, radius: W.noise, type: 'distraction', source: 'world', floor });
    const e = this.enemy;
    if (e.floor === floor) {
      const d = Math.hypot(e.pos.x - x, e.pos.z - z);
      if (d < W.blast && L.los(x, z, e.pos.x, e.pos.z)) {
        const close = d < W.blast * 0.5;
        this.events.push({ type: 'enemyHit', floor, x: e.pos.x, z: e.pos.z, w: 'blast', n: 6 });
        if (!e.damage(W.dmg * (close ? 1 : 0.55), null, { x, z })) e.blast(W.stun * (close ? 1 : 0.6), { x, z });
      }
    }
    for (const o of this.players) {
      if (o.floor !== floor || o.down || o.escaped || o.hidden) continue; // un casier protège du souffle
      const d = Math.hypot(o.pos.x - x, o.pos.z - z);
      if (d < W.lethal && L.los(x, z, o.pos.x, o.pos.z)) {
        if (o.id !== owner) this.events.push({ type: 'friendlyFire', by: owner, pid: o.id });
        this.downPlayer(o);
      }
    }
    for (const d of L.doors.values()) {
      if (d.open || d.locked || Math.hypot(d.x - x, d.z - z) > 2.6) continue;
      d.open = true;
      this.events.push({ type: 'door', door: { id: d.id, x: d.x, z: d.z }, floor, open: true, by: 'blast' });
    }
  }

  // ---------- bouteille (diversion) ----------
  throwBottle(p = this.me) {
    const L = this.levelOf(p);
    if (this.state !== 'playing' || p.hidden || p.down || p.escaped || p.inv.bottles <= 0) return false;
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
    this.emitSound({ x: p.pos.x, z: p.pos.z, radius: CFG.noise.throwSelf, type: 'step', source: 'player', floor: p.floor, pid: p.id });
    return true;
  }

  /** Client : les bouteilles lancées (reçues du serveur) volent à l'écran ; le bruit et la casse viennent du serveur. */
  advanceBottlesVisual(dt) {
    for (let i = this.bottles.length - 1; i >= 0; i--) {
      const b = this.bottles[i];
      b.t += dt;
      if (b.t >= b.dur) this.bottles.splice(i, 1);
    }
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
