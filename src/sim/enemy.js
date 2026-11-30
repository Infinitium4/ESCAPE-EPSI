// L'ennemie : machine à états lisible. Perception (vue/ouïe), décision et déplacement sont séparés.
import { CFG, VARIANTS } from './config.js';

export const S = {
  PATROL: 'patrouille',
  SUSPICIOUS: 'méfiante',
  INVESTIGATE: 'enquête',
  CHASE: 'poursuite',
  SEARCH: 'fouille',
  CHECK_HIDING: 'ouvre une armoire',
  CAPTURE: 'capture',
  FLEE: 'fuite', // trop blessée : elle hurle et court se mettre à l'abri
  REGEN: 'se soigne',
};

const angleDiff = (a, b) => {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
};
// Convention du jeu : avant = (-sin yaw, -cos yaw)
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
/** Mode imposteur : elle ne s'en prend pas à lui… sauf s'il a été démasqué. */
const ignores = (p) => p.impostor && !p.exposed;

export class Enemy {
  constructor(game) {
    this.g = game;
    this.floor = game.building.enemyFloor;
    const s = this.level.enemyStart;
    this.pos = { x: this.level.cx(s.c), z: this.level.cz(s.r) };
    this.yaw = 0;
    this.state = S.PATROL;
    this.stateT = 0;
    this.path = [];
    this.target = null;
    this.lastKnown = null;
    this.suspicion = 0;
    this.seeing = false;
    this.dist = 99;
    this.lastSeenT = -99;
    this.loseT = 0;
    this.waitT = 1;
    this.searchPoints = [];
    this.checkedWardrobes = new Set();
    this.hideTarget = null;
    this.openT = 0;
    this.stepAcc = 0;
    this.speedNow = 0;
    this.stuckT = 0;
    this.stuckRef = { x: this.pos.x, z: this.pos.z };
    this.patrolIdx = -1;
    this.sawLostT = 0;
    this.pending = null; // montée/descente d'escalier en cours
    this.awayT = 25 + this.g.rng() * 20; // délai avant de rejoindre l'étage du joueur
    this.focus = null; // le joueur qu'elle traque
    this.stunT = 0; this.hitCool = 0; this.stagger = 0; // stagger : impacts de M4 accumulés
    this.doorT = 0; // pause quand elle ouvre une porte fermée
    this.lit = null; // joueur dont la lampe l'éclaire (sans qu'elle le voie)
    this.sawHide = false; // l'a-t-elle vu entrer dans le casier qu'elle va ouvrir ?
    this.hp = CFG.enemy.hp; this.hurtT = 99; // points de vie, temps depuis la dernière blessure
    this.V = VARIANTS[game.variant] || VARIANTS.gardienne; // variante de la nuit
    this.blinkT = this.V.blink ? this.V.blink.every[0] : 0; this.beamT = 0; // Revenante : prochaine disparition, faisceau subi
  }

  /** Multiplicateurs : difficulté × variante × montée en tension (CFG.rage). */
  mul(k) { return this.D[k] * (this.V.mul[k] ?? 1) * (1 + (CFG.rage[k] || 0) * (this.g.rage || 0)); }
  /** Vitesse de ronde / enquête / fouille selon la variante. */
  spd(base) { return base * (this.V.mul.speed ?? 1); }

  /** Final : la porte d'entrée vient d'être déverrouillée. Elle rejoint le hall au plus vite. */
  finale(floor, x, z) {
    if (this.stunT > 0 || (this.state === S.CHASE && this.floor === floor)) return;
    if (this.floor === floor) {
      this.lastKnown = { x, z }; this.hideTarget = null; this.loseT = 0;
      this.setState(S.INVESTIGATE); this.setPath(this.lastKnown);
      return;
    }
    if (this.onPlayerFloor) return; // d'autres joueurs l'occupent là où elle est
    const fls = this.g.levels[floor].flights;
    if (!fls.length) return;
    const st = fls[Math.floor(this.g.rng() * fls.length)];
    this.pending = { t: CFG.rage.finaleDelay, floor, at: st.landing, chase: false };
    this.path = []; this.hideTarget = null;
    this.setState(S.PATROL);
  }

  /** Touchée par un tir : sonnée un instant (pas tuée), puis elle fonce sur le tireur. Immunité courte contre le tir en rafale. */
  shotBy(p, stun = CFG.gun.stun) {
    if (this.fleeing || this.stunT > 0 || this.hitCool > 0) return false;
    this.stunT = stun; this.hitCool = CFG.gun.immune + stun;
    this.focus = ignores(p) ? null : p; this.hideTarget = null; this.suspicion = 0.6;
    this.lastKnown = { x: p.pos.x, z: p.pos.z };
    this.setState(S.INVESTIGATE);
    this.setPath(this.lastKnown);
    this.g.events.push({ type: 'enemyStun', floor: this.floor });
    return true;
  }

  /** Blessure (balles, explosion). Renvoie true si elle s'enfuit (plus de PV, ou blessée pendant qu'elle se soigne). */
  damage(dmg, by, from) {
    if (!(dmg > 0)) return false;
    this.hp = Math.max(0, this.hp - dmg); this.hurtT = 0;
    if (this.state === S.FLEE) return true;
    if (this.hp > 0 && this.state !== S.REGEN) return false;
    this.startFlee(from);
    return true;
  }

  /** Appât de l'imposteur (ou casier piégé) : elle vient voir ce point, en changeant d'étage s'il le faut. */
  lureTo(floor, at) {
    if (this.fleeing) return;
    if (floor === this.floor) { this.hear({ x: at.x, z: at.z, radius: 999, type: 'distraction', source: 'world', floor, force: true }); return; }
    const fls = this.g.levels[floor].flights;
    if (!fls.length) return;
    // elle arrive par l'escalier le plus proche du bruit, puis va voir
    const st = fls.reduce((a, b) => (Math.hypot(a.landing.x - at.x, a.landing.z - at.z) < Math.hypot(b.landing.x - at.x, b.landing.z - at.z) ? a : b));
    this.pending = { t: 3, floor, at: st.landing, chase: false, goTo: { x: at.x, z: at.z } };
    this.path = []; this.hideTarget = null;
  }

  /** Événement « elle s'éloigne » : elle part vers l'étage le plus éloigné des survivants et y reste un moment. */
  wander() {
    const live = this.g.players.filter((p) => !p.down && !p.escaped && !ignores(p));
    const n = this.g.levels.length;
    if (n < 2) return false;
    let best = -1, bd = -1;
    for (let f = 0; f < n; f++) {
      if (f === this.floor) continue;
      const d = live.length ? Math.min(...live.map((p) => Math.abs(p.floor - f))) : 1;
      if (d > bd) { bd = d; best = f; }
    }
    const fls = this.g.levels[best].flights;
    if (!fls.length) return false;
    const st = fls[Math.floor(this.g.rng() * fls.length)];
    this.pending = { t: 2, floor: best, at: st.landing, chase: false, goTo: { x: st.landing.x, z: st.landing.z } };
    this.path = []; this.hideTarget = null; this.focus = null; this.suspicion = 0;
    this.awayT = 40; // elle ne revient pas tout de suite
    this.setState(S.PATROL);
    return true;
  }

  /** Casier piégé qui claque : elle sait qu'il y a quelqu'un dedans et vient l'ouvrir (retenir son souffle ne sauve pas). */
  checkWardrobe(w) {
    if (this.fleeing) return;
    this.hideTarget = w; this.openT = 0; this.sawHide = true;
    this.setState(S.CHECK_HIDING);
    this.setPath(w.frontPos);
  }

  /** Elle hurle et court vers l'endroit de l'étage le plus éloigné des joueurs (et de celui qui tire). */
  startFlee(from) {
    const L = this.level;
    this.stunT = 0; this.pending = null; this.hideTarget = null; this.focus = null; this.suspicion = 0; this.stagger = 0; this.doorT = 0;
    this.g.events.push({ type: 'enemyFlee', floor: this.floor, x: this.pos.x, z: this.pos.z });
    this.setState(S.FLEE);
    const threats = this.g.players.filter((p) => !p.down && !p.escaped && p.floor === this.floor).map((p) => p.pos);
    if (from) threats.push(from);
    const far = (pt) => (threats.length ? Math.min(...threats.map((t) => Math.hypot(t.x - pt.x, t.z - pt.z))) : Math.hypot(pt.x - this.pos.x, pt.z - this.pos.z));
    const cands = [...L.patrol, ...L.spots].map((pt) => ({ pt, d: far(pt) })).sort((a, b) => b.d - a.d);
    this.path = [];
    for (const { pt } of cands.slice(0, 6)) { this.setPath(pt); if (this.path.length) break; }
  }

  /** Fuite puis convalescence : elle ignore tout le monde ; une fois remise, elle reprend sa ronde. */
  updateFlee(dt) {
    const E = CFG.enemy;
    const near = this.g.players.filter((p) => !p.down && !p.escaped && p.floor === this.floor);
    this.dist = near.length ? Math.min(...near.map((p) => Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z))) : 99;
    this.seeing = false; this.suspicion = 0;
    if (this.state === S.FLEE) {
      this.follow(dt, E.fleeSpeed);
      if (!this.path.length || this.stateT > 15) { this.setState(S.REGEN); this.speedNow = 0; }
      return;
    }
    this.speedNow = 0;
    if (this.hurtT > 1.5) this.hp = Math.min(E.hp, this.hp + E.regen * dt);
    if (this.hp >= E.hp) { this.path = []; this.waitT = 0.5; this.setState(S.PATROL); }
  }

  /** Souffle d'une explosion : sonnée longtemps, même pendant son immunité aux balles ; elle vient ensuite voir le point d'impact. */
  blast(stun, at) {
    if (this.fleeing) return;
    this.stunT = Math.max(this.stunT, stun); this.hitCool = CFG.gun.immune + this.stunT;
    this.hideTarget = null; this.pending = null; this.suspicion = 0.6;
    this.lastKnown = { x: at.x, z: at.z };
    this.setState(S.INVESTIGATE);
    this.setPath(this.lastKnown);
    this.g.events.push({ type: 'enemyStun', floor: this.floor });
  }

  get D() { return this.g.diff; }
  /** Niveau où elle se trouve (pas forcément celui du joueur). */
  get level() { return this.g.levels[this.floor]; }
  /** Joueurs encore "en jeu" sur l'étage où elle se trouve. */
  get candidates() { return this.g.players.filter((p) => !p.down && !p.escaped && !ignores(p) && p.floor === this.floor); } // elle ignore l'imposteur (tant qu'il n'est pas démasqué)
  get onPlayerFloor() { return this.candidates.length > 0; }
  get focusPos() { return (this.focus || this.g.players.find((p) => !p.down && !p.escaped && !ignores(p)) || this.g.me).pos; }

  setState(s) {
    if (this.state === s) return;
    this.state = s;
    this.stateT = 0;
    this.g.events.push({ type: 'enemyState', state: s });
  }

  setPath(target) {
    this.target = { x: target.x, z: target.z };
    this.path = this.level.findPath(this.pos, target) || [];
    return this.path.length > 0;
  }

  // ---------- Perception ----------
  sees(p) {
    const E = CFG.enemy;
    const dx = p.pos.x - this.pos.x, dz = p.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    let range = E.vision * this.mul('vision');
    if (p.crouching) range *= E.crouchVisMul;
    if (!p.flashlight) range *= E.darkVisMul;
    if (this.V.blind) range = this.V.blind * (p.crouching ? 0.6 : 1); // l'Aveugle : elle « sent » tout près, dans toutes les directions
    if (p === this.g.me && this.g.cheat?.invis) return { visible: false, dist, near: false, range };
    const near = dist < E.senseRadius;
    let visible = false;
    if (!p.hidden && dist <= Math.max(range, E.senseRadius)) {
      const inCone = this.V.blind ? true : Math.abs(angleDiff(yawTo(dx, dz), this.yaw)) < E.fov / 2;
      if ((inCone || near) && this.level.los(this.pos.x, this.pos.z, p.pos.x, p.pos.z)) visible = true;
    }
    return { visible, dist, near, range };
  }

  evalSight(dt) {
    const E = CFG.enemy;
    let best = null;
    for (const p of this.candidates) {
      const r = this.sees(p);
      if (r.visible && (!best || r.dist < best.dist)) best = { ...r, p };
    }
    this.lit = best ? null : this.litBy();
    if (best) {
      this.focus = best.p;
      this.dist = best.dist;
    } else {
      // pas de joueur en vue : on garde la distance au joueur suivi (pour l'ambiance sonore)
      const f = this.focus && !this.focus.down && this.focus.floor === this.floor ? this.focus : null;
      this.dist = f ? Math.hypot(f.pos.x - this.pos.x, f.pos.z - this.pos.z) : 99;
    }
    this.seeing = !!best;
    if (best) {
      const react = best.near ? 0.2 : E.react.min + (E.react.max - E.react.min) * Math.min(1, best.dist / best.range);
      this.suspicion = Math.min(1, this.suspicion + dt / react);
      this.lastKnown = { x: best.p.pos.x, z: best.p.pos.z };
      this.lastSeenT = this.g.t;
    } else if (this.lit) {
      // un faisceau braqué sur elle : elle devient méfiante et regarde d'où il vient (sans jamais lancer la poursuite seule)
      if (this.suspicion < E.lightCap) this.suspicion = Math.min(E.lightCap, this.suspicion + dt / E.lightNotice);
      this.lastKnown = { x: this.lit.pos.x, z: this.lit.pos.z };
    } else {
      this.suspicion = Math.max(0, this.suspicion - dt * E.suspicionDecay);
    }
    return this.seeing;
  }

  /** Joueur dont la lampe allumée est braquée sur elle (ligne dégagée), même hors de sa propre vision. */
  litBy(range = CFG.enemy.lightRange) {
    const E = CFG.enemy;
    if (this.V.blind) return null; // l'Aveugle ne voit pas la lumière
    for (const p of this.candidates) {
      if (!p.flashlight || p.hidden) continue;
      const dx = this.pos.x - p.pos.x, dz = this.pos.z - p.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.5 || d > range) continue;
      const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
      if ((dx * fx + dz * fz) / d < Math.cos(E.lightCone)) continue;
      if (this.level.los(p.pos.x, p.pos.z, this.pos.x, this.pos.z)) return p;
    }
    return null;
  }

  /** Appelée à chaque son émis. L'ennemie ne sait jamais où est le joueur "par magie". */
  get fleeing() { return this.state === S.FLEE || this.state === S.REGEN; }

  hear(s) {
    if (this.fleeing) return; // elle ne pense qu'à se mettre à l'abri
    if (s.floor !== this.floor) return;
    if (s.source === 'enemy' || this.state === S.CAPTURE) return;
    const dx = s.x - this.pos.x, dz = s.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const runs = this.level.wallRuns(this.pos.x, this.pos.z, s.x, s.z);
    let eff = s.force ? Infinity : s.radius * this.mul('hearing') * Math.pow(CFG.enemy.wallMuffle, runs); // force : appât, elle l'entend toujours
    if (s.source === 'player' && this.g.alarm) eff *= CFG.events.alarmHearing; // l'alarme couvre les pas
    if (dist > eff) return;
    this.g.lastHeard = { x: s.x, z: s.z, type: s.type, t: this.g.t, dist, eff };
    if (this.state === S.CHASE) {
      if (this.seeing || this.g.t - this.lastSeenT < 1.0) return; // elle te voit déjà
      this.lastKnown = { x: s.x, z: s.z };
      this.loseT = 0;
      this.setPath(this.lastKnown);
      return;
    }
    if (this.state === S.CHECK_HIDING && s.type !== 'distraction') return;
    // elle entend respirer dans un casier : elle va l'ouvrir (retiens ton souffle quand elle ouvre !)
    if (s.type === 'breath' && s.wardrobe && this.miss && this.miss.id === s.wardrobe.id && this.g.t - this.miss.t < 4) return; // elle vient d'y regarder
    if (s.type === 'breath' && s.wardrobe) {
      this.hideTarget = s.wardrobe; this.openT = 0; this.sawHide = false;
      this.setState(S.CHECK_HIDING);
      this.setPath(s.wardrobe.frontPos);
      return;
    }
    this.lastKnown = { x: s.x, z: s.z };
    this.hideTarget = null;
    this.setState(S.INVESTIGATE);
    this.setPath(this.lastKnown);
  }

  /** Le joueur vient de se cacher : si elle le voyait, elle sait dans quelle armoire. */
  onPlayerHid(p, wardrobe) {
    if (p.floor !== this.floor) return;
    const tracking = (this.seeing && this.focus === p) || (this.state === S.CHASE && this.g.t - this.lastSeenT < 0.8);
    if (!tracking) return;
    this.hideTarget = wardrobe;
    this.openT = 0; this.sawHide = true;
    this.suspicion = 0;
    this.setState(S.CHECK_HIDING);
    this.setPath(wardrobe.frontPos);
  }

  // ---------- Mouvement ----------
  turnToward(yaw, dt) {
    const d = angleDiff(yaw, this.yaw);
    const step = CFG.enemy.turnRate * dt;
    this.yaw += Math.abs(d) <= step ? d : Math.sign(d) * step;
  }

  follow(dt, speed) {
    const L = this.level, r = CFG.enemy.radius;
    while (this.path.length > 1 && L.walkableLine(this.pos, this.path[1], r)) this.path.shift();
    if (this.doorT > 0) { this.doorT -= dt; this.speedNow = 0; return; } // elle ouvre une porte
    const n = this.path[0];
    if (!n) { this.speedNow = 0; return; }
    const dx = n.x - this.pos.x, dz = n.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.3) { this.path.shift(); return; }
    this.turnToward(yawTo(dx, dz), dt);
    const step = Math.min(speed * dt, d);
    this.pos.x += (dx / d) * step;
    this.pos.z += (dz / d) * step;
    L.resolveCircle(this.pos, r);
    this.speedNow = speed;
    this.openDoorsAhead(dx / d, dz / d);
    this.stepAcc += step;
    if (this.stepAcc > 1.1) {
      this.stepAcc = 0;
      this.g.events.push({ type: 'enemyStep', x: this.pos.x, z: this.pos.z, run: speed > 3, floor: this.floor });
    }
    this.checkStuck(dt);
  }

  openDoorsAhead(dirx, dirz) {
    for (const d of this.level.doors.values()) {
      if (d.open || d.locked) continue;
      const dx = d.x - this.pos.x, dz = d.z - this.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.7 && (dx * dirx + dz * dirz) / (dist || 1) > 0.2) {
        d.open = true;
        this.doorT = CFG.enemy.doorPause;
        this.g.events.push({ type: 'door', door: { id: d.id, x: d.x, z: d.z }, floor: this.floor, open: true, by: 'enemy' });
        this.g.emitSound({ x: d.x, z: d.z, radius: CFG.noise.doorOpen + 1, type: 'door', source: 'enemy', floor: this.floor });
      }
    }
  }

  checkStuck(dt) {
    this.stuckT += dt;
    if (this.stuckT < 1.2) return;
    const moved = Math.hypot(this.pos.x - this.stuckRef.x, this.pos.z - this.stuckRef.z);
    this.stuckRef = { x: this.pos.x, z: this.pos.z };
    this.stuckT = 0;
    if (moved < 0.15 && this.path.length && this.target) {
      this.g.stuckCount = (this.g.stuckCount || 0) + 1;
      if (!this.setPath(this.target)) this.path = [];
    }
  }

  // ---------- Décision ----------
  /** Le joueur vient de changer d'étage : elle le suit si elle le traquait. */
  onPlayerChangedFloor(p, from, to, oldPos) {
    if (this.fleeing) return; // en fuite : elle ne suit personne dans les escaliers
    if (this.floor !== from) {
      this.awayT = Math.min(this.awayT, 20 + this.g.rng() * 20);
      return;
    }
    // d'autres joueurs restent sur cet étage : elle ne les abandonne pas pour suivre celui qui part
    if (this.candidates.some((o) => o !== p)) return;
    this.pending = null;
    this.path = [];
    const dist = Math.hypot(oldPos.x - this.pos.x, oldPos.z - this.pos.z);
    const chasing = (this.state === S.CHASE || this.seeing || this.g.t - this.lastSeenT < 2) && (!this.focus || this.focus === p);
    const aware = chasing || ((this.state === S.INVESTIGATE || this.state === S.SUSPICIOUS || this.state === S.SEARCH) && dist < 14);
    if (!aware) return;
    const land = to.flight.landing;
    // temps pour rejoindre l'escalier (à vol d'oiseau) + montée
    const delay = chasing ? 1.2 + dist / (CFG.enemy.chase * this.mul('chase')) : 4 + dist / CFG.enemy.investigate;
    this.pending = { t: delay, floor: to.floor, at: land, chase: chasing };
    this.hideTarget = null;
    this.suspicion = 0;
    this.setState(S.PATROL);
  }

  /** Elle n'est pas sur l'étage du joueur : on ne simule que son déplacement entre étages. */
  updateAway(dt) {
    this.dist = 99; this.seeing = false; this.speedNow = 0;
    this.suspicion = Math.max(0, this.suspicion - dt);
    if (this.pending) {
      this.pending.t -= dt;
      if (this.pending.t > 0) return;
      const pd = this.pending;
      this.pending = null;
      this.floor = pd.floor;
      this.pos = { x: pd.at.x, z: pd.at.z };
      this.path = [];
      this.stuckRef = { x: this.pos.x, z: this.pos.z };
      this.awayT = (25 + this.g.rng() * 25) * (this.V.away ?? 1);
      if (pd.goTo) { // attirée par un bruit précis (appât, casier piégé)
        this.g.events.push({ type: 'enemyArrive', x: this.pos.x, z: this.pos.z, floor: this.floor });
        this.lastKnown = { x: pd.goTo.x, z: pd.goTo.z }; this.suspicion = 0.5;
        this.setState(S.INVESTIGATE); this.setPath(this.lastKnown);
        return;
      }
      if (this.onPlayerFloor) {
        this.g.events.push({ type: 'enemyArrive', x: this.pos.x, z: this.pos.z, floor: this.floor });
        const fp = this.candidates[0].pos;
        this.focus = this.candidates[0];
        this.lastKnown = { x: fp.x, z: fp.z };
        this.loseT = 0; this.suspicion = pd.chase ? 1 : 0.4;
        if (pd.chase) { this.setState(S.CHASE); this.setPath(fp); }
        else { this.setState(S.INVESTIGATE); this.setPath(this.lastKnown); }
      } else this.setState(S.PATROL);
      return;
    }
    this.awayT -= dt;
    if (this.awayT > 0) return;
    // Elle monte/descend toute seule vers l'étage du joueur, par un escalier au hasard
    const live = this.g.players.filter((q) => !q.down && !q.escaped && !ignores(q));
    if (!live.length) { this.awayT = 10; return; }
    const tp = live[Math.floor(this.g.rng() * live.length)];
    const targetFloor = tp.floor;
    // elle arrive par l'escalier le plus éloigné des joueurs de cet étage (jamais sur le palier où tu te tiens)
    const opts = this.g.levels[targetFloor].flights;
    const here = live.filter((q) => q.floor === targetFloor);
    const away = (fl) => Math.min(...here.map((q) => Math.hypot(q.pos.x - fl.landing.x, q.pos.z - fl.landing.z)));
    const sorted = [...opts].sort((a, b) => away(b) - away(a));
    const st = sorted.length > 1 && this.g.rng() < 0.25 && away(sorted[1]) > 10 ? sorted[1] : sorted[0];
    if (!st) { this.awayT = 30; return; }
    const land = st.landing;
    this.floor = targetFloor;
    this.pos = { x: land.x, z: land.z };
    this.path = [];
    this.awayT = (25 + this.g.rng() * 25) * (this.V.away ?? 1);
    this.g.events.push({ type: 'enemyArrive', x: this.pos.x, z: this.pos.z, floor: this.floor });
    const p = tp;
    this.lastKnown = { x: p.pos.x + (this.g.rng() - 0.5) * 10, z: p.pos.z + (this.g.rng() - 0.5) * 10 };
    this.setState(S.INVESTIGATE);
    if (!this.setPath(this.lastKnown)) this.nextPatrol();
  }

  update(dt) {
    if (this.hitCool > 0) this.hitCool -= dt;
    if (this.stagger > 0) this.stagger = Math.max(0, this.stagger - dt * CFG.weapons.rifle.staggerDecay);
    this.hurtT += dt;
    if (this.state === S.FLEE || this.state === S.REGEN) { this.stateT += dt; this.updateFlee(dt); return; }
    if (this.hurtT > CFG.enemy.passiveDelay) this.hp = Math.min(CFG.enemy.hp, this.hp + CFG.enemy.passiveRegen * dt);
    if (this.stunT > 0) { this.stunT -= dt; this.speedNow = 0; return; }
    if (this.g.cheat?.freeze) { this.speedNow = 0; return; }
    if (!this.onPlayerFloor || (this.pending && this.pending.goTo)) { this.updateAway(dt); return; }
    const g = this.g, E = CFG.enemy;
    this.stateT += dt;
    this.speedNow = 0;
    const visible = this.evalSight(dt);
    if (this.V.blink && this.updateBlink(dt, visible)) return;

    // Transitions globales liées à la vue
    if (this.suspicion >= 1 && this.state !== S.CHASE) {
      this.hideTarget = null;
      this.loseT = 0;
      this.setState(S.CHASE);
    } else if ((visible || this.lit) && [S.PATROL, S.INVESTIGATE, S.SEARCH].includes(this.state) && this.suspicion > 0.05) {
      this.sawLostT = 0;
      this.setState(S.SUSPICIOUS);
    }

    switch (this.state) {
      case S.PATROL: {
        if (this.path.length) this.follow(dt, this.spd(E.patrol));
        else {
          this.waitT -= dt;
          this.yaw += Math.sin(g.t * 0.9) * 0.6 * dt;
          if (this.waitT <= 0) this.nextPatrol();
        }
        break;
      }
      case S.SUSPICIOUS: {
        if (this.lastKnown) this.turnToward(yawTo(this.lastKnown.x - this.pos.x, this.lastKnown.z - this.pos.z), dt);
        if (!visible) {
          this.sawLostT += dt;
          if (this.sawLostT > 1.0) { this.setState(S.INVESTIGATE); this.setPath(this.lastKnown); }
        } else this.sawLostT = 0;
        break;
      }
      case S.INVESTIGATE: {
        if (this.path.length) this.follow(dt, this.spd(E.investigate));
        else this.beginSearch(this.lastKnown || this.pos, 2);
        break;
      }
      case S.CHASE: {
        if (visible) {
          this.loseT = 0;
          this.repathT = (this.repathT || 0) - dt;
          if (this.repathT <= 0 || !this.path.length) { this.setPath(this.focusPos); this.repathT = 0.3; }
        } else this.loseT += dt;
        this.follow(dt, E.chase * this.mul('chase'));
        if (visible && this.dist < E.captureDist && this.focus) { this.capture(this.focus); break; }
        if (!visible && this.loseT > E.loseTime * this.D.lose * (this.V.mul.lose ?? 1)) this.beginSearch(this.lastKnown || this.pos, 2);
        break;
      }
      case S.SEARCH: this.updateSearch(dt); break;
      case S.CHECK_HIDING: this.updateCheckHiding(dt); break;
    }
  }

  // ---------- Revenante ----------
  /** Disparitions : un faisceau tenu sur elle la fait s'évanouir (loin de vous) ; sinon, de temps en temps,
   *  elle se volatilise et réapparaît près de l'un de vous, là où personne ne regarde. Renvoie true si elle a bougé. */
  updateBlink(dt, visible) {
    const B = this.V.blink;
    const beam = this.litBy(B.lightRange);
    this.beamT = beam ? this.beamT + dt : Math.max(0, this.beamT - dt * 2);
    if (this.beamT >= B.lightTime) {
      this.beamT = 0;
      const far = this.blinkSpot((d) => d, 14, 999);
      if (!far) return false;
      this.teleport(far, 'light');
      this.focus = null; this.suspicion = 0; this.lastKnown = null; this.hideTarget = null;
      this.setState(S.PATROL); this.waitT = 2.5;
      this.blinkT = Math.max(this.blinkT, 12);
      return true;
    }
    this.blinkT -= dt;
    if (this.blinkT > 0 || visible || ![S.PATROL, S.INVESTIGATE, S.SEARCH].includes(this.state)) return false;
    this.blinkT = B.every[0] + this.g.rng() * (B.every[1] - B.every[0]);
    const who = this.candidates[Math.floor(this.g.rng() * this.candidates.length)];
    if (!who) return false;
    const spot = this.blinkSpot((d) => -Math.abs(d - (B.min + B.max) / 2) + this.g.rng() * 4, B.min, B.max, who);
    if (!spot) return false;
    this.teleport(spot, 'stalk');
    this.focus = who; this.hideTarget = null;
    this.lastKnown = { x: who.pos.x + (this.g.rng() - 0.5) * 6, z: who.pos.z + (this.g.rng() - 0.5) * 6 };
    this.suspicion = Math.max(this.suspicion, 0.35);
    this.setState(S.INVESTIGATE);
    if (!this.setPath(this.lastKnown)) this.nextPatrol();
    return true;
  }

  /** Case de l'étage hors de la vue de tous les joueurs présents, entre min et max mètres (du joueur ciblé, ou du plus proche). */
  blinkSpot(score, min, max, who = null) {
    const L = this.level, cands = this.g.players.filter((p) => !p.down && !p.escaped && p.floor === this.floor);
    let best = null, bs = -Infinity;
    for (const pt of [...L.patrol, ...L.spots]) {
      const ds = (who ? [who] : cands).map((p) => Math.hypot(p.pos.x - pt.x, p.pos.z - pt.z));
      const d = Math.min(...ds);
      if (!(d >= min && d <= max)) continue;
      if (cands.some((p) => Math.hypot(p.pos.x - pt.x, p.pos.z - pt.z) < 20 && L.los(p.pos.x, p.pos.z, pt.x, pt.z))) continue;
      const sc = score(d);
      if (sc > bs) { bs = sc; best = pt; }
    }
    return best;
  }

  teleport(pt, why) {
    const from = { x: this.pos.x, z: this.pos.z };
    this.pos = { x: pt.x, z: pt.z }; this.path = []; this.stuckRef = { x: pt.x, z: pt.z };
    this.g.events.push({ type: 'enemyBlink', why, floor: this.floor, fx: from.x, fz: from.z, x: pt.x, z: pt.z });
  }

  nextPatrol() {
    const pts = this.level.patrol;
    for (let tries = 0; tries < 6; tries++) {
      const i = Math.floor(this.g.rng() * pts.length);
      if (i === this.patrolIdx) continue;
      this.patrolIdx = i;
      if (this.setPath(pts[i])) break;
    }
    this.waitT = 1.5 + this.g.rng() * 2;
  }

  beginSearch(center, n) {
    const L = this.level;
    this.searchPoints = [{ x: center.x, z: center.z }];
    const cc = L.cellOf(center.x), cr = L.cellOf(center.z);
    for (let i = 0; i < n; i++) {
      const c = cc + Math.floor(this.g.rng() * 7) - 3, r = cr + Math.floor(this.g.rng() * 7) - 3;
      if (L.passable(c, r)) this.searchPoints.push({ x: L.cx(c), z: L.cz(r) });
    }
    this.checkedWardrobes.clear();
    this.setState(S.SEARCH);
    this.setPath(this.searchPoints.shift());
    this.waitT = 1.8;
  }

  updateSearch(dt) {
    if (this.path.length) { this.follow(dt, this.spd(CFG.enemy.search)); return; }
    this.waitT -= dt;
    this.yaw += Math.sin(this.g.t * 2.2) * 1.4 * dt; // regarde autour d'elle
    if (this.waitT > 0) return;
    // À chaque point : chance d'ouvrir une armoire proche (ne rend PAS les cachettes sûres à 100 %)
    const w = this.nearestWardrobe(this.pos, 5);
    if (w && !this.checkedWardrobes.has(w.id) && this.g.rng() < CFG.enemy.checkHideChance) {
      this.checkedWardrobes.add(w.id);
      this.hideTarget = w; this.openT = 0; this.sawHide = false;
      this.setState(S.CHECK_HIDING);
      this.setPath(w.frontPos);
      return;
    }
    const next = this.searchPoints.shift();
    if (next) { this.setPath(next); this.waitT = 1.8; }
    else { this.suspicion = 0; this.setState(S.PATROL); this.waitT = 1; this.path = []; }
  }

  nearestWardrobe(pos, maxD) {
    let best = null, bd = maxD;
    for (const w of this.level.wardrobes) {
      const d = Math.hypot(w.x - pos.x, w.z - pos.z);
      if (d < bd) { bd = d; best = w; }
    }
    return best;
  }

  updateCheckHiding(dt) {
    const w = this.hideTarget;
    if (!w) { this.setState(S.SEARCH); return; }
    if (this.path.length) { this.follow(dt, this.spd(CFG.enemy.investigate + 0.3)); return; }
    // Dernier pas, tout droit, jusqu'à se tenir devant l'armoire
    const ex = w.exitPos.x - this.pos.x, ez = w.exitPos.z - this.pos.z, ed = Math.hypot(ex, ez);
    if (ed > 0.3 && this.openT === 0) {
      const step = Math.min((CFG.enemy.investigate + 0.3) * dt, ed);
      this.pos.x += (ex / ed) * step; this.pos.z += (ez / ed) * step;
      this.level.resolveCircle(this.pos, CFG.enemy.radius);
      this.turnToward(yawTo(ex, ez), dt);
      this.speedNow = CFG.enemy.investigate;
      return;
    }
    this.turnToward(yawTo(w.x - this.pos.x, w.z - this.pos.z), dt);
    if (this.openT === 0) this.g.events.push({ type: 'wardrobeOpen', wardrobe: w });
    this.openT += dt;
    if (this.openT >= CFG.enemy.wardrobeOpenTime) {
      const victim = this.g.players.find((q) => q.hidden === w && !ignores(q));
      if (victim && victim.holdingBreath && !this.sawHide) {
        // souffle retenu : elle ne remarque rien et referme
        this.g.events.push({ type: 'wardrobeMiss', pid: victim.id });
        this.miss = { id: w.id, t: this.g.t };
        this.checkedWardrobes.add(w.id);
        this.hideTarget = null; this.waitT = 1.2; this.setState(S.SEARCH);
      } else if (victim) this.capture(victim);
      else { this.hideTarget = null; this.waitT = 1; this.setState(S.SEARCH); }
    }
  }

  /** Elle attrape p : trousse de secours = il se relève et elle est sonnée ; sinon il est à terre (solo : perdu). */
  capture(p) {
    if (ignores(p) || (p === this.g.me && this.g.cheat?.god)) { this.focus = null; return; }
    const r = this.g.downPlayer(p);
    this.g.events.push({ type: 'enemyGrab', pid: p.id, res: r });
    this.path = []; this.suspicion = 0; this.focus = null; this.hideTarget = null;
    if (r === 'saved') {
      // elle recule un peu, hébétée ; le joueur sort de l'armoire s'il y était
      if (p.hidden) { p.pos.x = p.hidden.exitPos.x; p.pos.z = p.hidden.exitPos.z; p.hidden = null; }
      this.stunT = 2.5;
      this.setState(S.SEARCH);
      this.searchPoints = []; this.waitT = 2;
    } else {
      this.setState(S.SEARCH);
      this.searchPoints = []; this.waitT = 3;
    }
  }
}
