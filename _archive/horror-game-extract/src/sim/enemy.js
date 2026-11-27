// L'ennemie : machine à états lisible. Perception (vue/ouïe), décision et déplacement sont séparés.
import { CFG } from './config.js';

export const S = {
  PATROL: 'patrouille',
  SUSPICIOUS: 'méfiante',
  INVESTIGATE: 'enquête',
  CHASE: 'poursuite',
  SEARCH: 'fouille',
  CHECK_HIDING: 'ouvre une armoire',
  CAPTURE: 'capture',
};

const angleDiff = (a, b) => {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
};
// Convention du jeu : avant = (-sin yaw, -cos yaw)
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);

export class Enemy {
  constructor(game) {
    this.g = game;
    this.level = game.level;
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
  }

  get D() { return this.g.diff; }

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
  evalSight(dt) {
    const p = this.g.player, E = CFG.enemy;
    const dx = p.pos.x - this.pos.x, dz = p.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    this.dist = dist;
    let visible = false;
    let range = E.vision * this.D.vision;
    if (p.crouching) range *= E.crouchVisMul;
    if (!p.flashlight) range *= E.darkVisMul;
    const near = dist < E.senseRadius;
    if (!p.hidden && dist <= Math.max(range, E.senseRadius)) {
      const inCone = Math.abs(angleDiff(yawTo(dx, dz), this.yaw)) < E.fov / 2;
      if ((inCone || near) && this.level.los(this.pos.x, this.pos.z, p.pos.x, p.pos.z)) visible = true;
    }
    this.seeing = visible;
    if (visible) {
      const react = near ? 0.2 : E.react.min + (E.react.max - E.react.min) * Math.min(1, dist / range);
      this.suspicion = Math.min(1, this.suspicion + dt / react);
      this.lastKnown = { x: p.pos.x, z: p.pos.z };
      this.lastSeenT = this.g.t;
    } else {
      this.suspicion = Math.max(0, this.suspicion - dt * E.suspicionDecay);
    }
    return visible;
  }

  /** Appelée à chaque son émis. L'ennemie ne sait jamais où est le joueur "par magie". */
  hear(s) {
    if (s.source === 'enemy' || this.state === S.CAPTURE) return;
    const dx = s.x - this.pos.x, dz = s.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const runs = this.level.wallRuns(this.pos.x, this.pos.z, s.x, s.z);
    const eff = s.radius * this.D.hearing * Math.pow(CFG.enemy.wallMuffle, runs);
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
    this.lastKnown = { x: s.x, z: s.z };
    this.hideTarget = null;
    this.setState(S.INVESTIGATE);
    this.setPath(this.lastKnown);
  }

  /** Le joueur vient de se cacher : si elle le voyait, elle sait dans quelle armoire. */
  onPlayerHid(wardrobe) {
    const tracking = this.seeing || (this.state === S.CHASE && this.g.t - this.lastSeenT < 0.8);
    if (!tracking) return;
    this.hideTarget = wardrobe;
    this.openT = 0;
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
      this.g.events.push({ type: 'enemyStep', x: this.pos.x, z: this.pos.z, run: speed > 3 });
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
        this.g.events.push({ type: 'door', door: d, open: true, by: 'enemy' });
        this.g.emitSound({ x: d.x, z: d.z, radius: CFG.noise.doorOpen + 1, type: 'door', source: 'enemy' });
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
  update(dt) {
    if (this.state === S.CAPTURE) return;
    const g = this.g, p = g.player, E = CFG.enemy;
    this.stateT += dt;
    this.speedNow = 0;
    const visible = this.evalSight(dt);

    // Transitions globales liées à la vue
    if (this.suspicion >= 1 && this.state !== S.CHASE) {
      this.hideTarget = null;
      this.loseT = 0;
      this.setState(S.CHASE);
    } else if (visible && [S.PATROL, S.INVESTIGATE, S.SEARCH].includes(this.state) && this.suspicion > 0.05) {
      this.sawLostT = 0;
      this.setState(S.SUSPICIOUS);
    }

    switch (this.state) {
      case S.PATROL: {
        if (this.path.length) this.follow(dt, E.patrol);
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
        if (this.path.length) this.follow(dt, E.investigate);
        else this.beginSearch(this.lastKnown || this.pos, 2);
        break;
      }
      case S.CHASE: {
        if (visible) {
          this.loseT = 0;
          this.repathT = (this.repathT || 0) - dt;
          if (this.repathT <= 0 || !this.path.length) { this.setPath(p.pos); this.repathT = 0.3; }
        } else this.loseT += dt;
        this.follow(dt, E.chase * this.D.chase);
        if (visible && this.dist < E.captureDist) { this.capture(); break; }
        if (!visible && this.loseT > E.loseTime * this.D.lose) this.beginSearch(this.lastKnown || this.pos, 2);
        break;
      }
      case S.SEARCH: this.updateSearch(dt); break;
      case S.CHECK_HIDING: this.updateCheckHiding(dt); break;
    }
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
    if (this.path.length) { this.follow(dt, CFG.enemy.search); return; }
    this.waitT -= dt;
    this.yaw += Math.sin(this.g.t * 2.2) * 1.4 * dt; // regarde autour d'elle
    if (this.waitT > 0) return;
    // À chaque point : chance d'ouvrir une armoire proche (ne rend PAS les cachettes sûres à 100 %)
    const w = this.nearestWardrobe(this.pos, 5);
    if (w && !this.checkedWardrobes.has(w.id) && this.g.rng() < CFG.enemy.checkHideChance) {
      this.checkedWardrobes.add(w.id);
      this.hideTarget = w; this.openT = 0;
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
    if (this.path.length) { this.follow(dt, CFG.enemy.investigate + 0.3); return; }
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
      if (this.g.player.hidden === w) this.capture();
      else { this.hideTarget = null; this.waitT = 1; this.setState(S.SEARCH); }
    }
  }

  capture() {
    this.setState(S.CAPTURE);
    this.g.state = 'dead';
    this.g.events.push({ type: 'capture' });
  }
}
