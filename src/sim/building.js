// Un bâtiment = plusieurs étages (un Level par étage) reliés par des escaliers (cases 'S').
import { Level, DIRS4 } from './level.js';
import { FLOORS } from './maps.js';

export const EPSI_PLAN = { floors: FLOORS };

export class Building {
  constructor(rng = Math.random, plan = EPSI_PLAN) {
    this.plan = plan;
    this.levels = plan.floors.map((f) => new Level(rng, f.map, f.patrol, f.spots));
    this.names = plan.floors.map((f, i) => f.name || `Niveau ${i}`);
    const has = (ch) => plan.floors.findIndex((f) => f.map.some((row) => row.includes(ch)));
    this.startFloor = Math.max(0, has('P'));
    this.enemyFloor = Math.max(0, has('G'));
    this.exitFloor = Math.max(0, has('X'));
  }
  /** Volée jumelle : en haut d'une volée "monte" de l'étage f, on arrive en haut de la volée "descend" de f+1. */
  partner(floor, flight) {
    const to = floor + (flight.up ? 1 : -1);
    const L = this.levels[to];
    if (!L) return null;
    const f2 = L.flights.find((x) => x.key === flight.pair);
    return f2 ? { floor: to, flight: f2 } : null;
  }
  /** Étage où la clé est cachée : jamais le rez-de-chaussée si le bâtiment en a plusieurs. */
  pickKeyFloor(rng) {
    const ok = this.levels.map((L, i) => i).filter((i) => this.levels[i].keyCandidates.length && (this.levels.length === 1 || i !== this.exitFloor));
    return ok.length ? ok[Math.floor(rng() * ok.length)] : 0;
  }
}

/** Anti-softlock multi-étages : tout est atteignable depuis le départ, escaliers compris. */
export function validateBuilding(b) {
  const problems = [];
  const reach = (allowLocked) => {
    const seen = new Set();
    const q = [];
    const push = (f, c, r) => { const k = `${f},${c},${r}`; if (!seen.has(k)) { seen.add(k); q.push([f, c, r]); } };
    const s = b.levels[b.startFloor].playerStart;
    push(b.startFloor, s.c, s.r);
    while (q.length) {
      const [f, c, r] = q.shift();
      const L = b.levels[f];
      for (const [dc, dr] of DIRS4) {
        const nc = c + dc, nr = r + dr, ch = L.at(nc, nr);
        const fl = L.flightAt(nc, nr);
        if (fl) {
          const to = b.partner(f, fl);
          if (to) push(to.floor, to.flight.landing.c, to.flight.landing.r);
        } else if (ch === 'L' ? allowLocked : L.passable(nc, nr)) push(f, nc, nr);
      }
    }
    return seen;
  };
  const free = reach(false), all = reach(true);
  b.levels.forEach((L, f) => {
    const tag = `étage ${f}`;
    for (const k of L.keyCandidates) if (!free.has(`${f},${k.c},${k.r}`)) problems.push(`${tag}: clé inaccessible ${k.c},${k.r}`);
    for (const p of L.patrol) if (!free.has(`${f},${p.c},${p.r}`)) problems.push(`${tag}: patrouille inaccessible ${p.c},${p.r}`);
    for (const w of L.wardrobes) {
      if (!free.has(`${f},${L.cellOf(w.frontPos.x)},${L.cellOf(w.frontPos.z)}`)) problems.push(`${tag}: casier ${w.id} inaccessible`);
    }
    for (const fl of L.flights) {
      if (L.at(fl.landing.c, fl.landing.r) !== '.') problems.push(`${tag}: volée ${fl.key} sans palier`);
      else if (!free.has(`${f},${fl.landing.c},${fl.landing.r}`)) problems.push(`${tag}: volée ${fl.key} inaccessible`);
      if (!b.partner(f, fl)) problems.push(`${tag}: volée ${fl.key} sans correspondance`);
    }
    for (let r = 0; r < L.h; r++) for (let c = 0; c < L.w; c++) {
      if (L.at(c, r) === 'X' && !all.has(`${f},${c},${r}`)) problems.push(`${tag}: sortie ${c},${r} inaccessible`);
    }
  });
  const ef = b.levels[b.enemyFloor].enemyStart;
  if (!free.has(`${b.enemyFloor},${ef.c},${ef.r}`)) problems.push('départ ennemie isolé');
  if (!b.levels.some((L, f) => L.keyCandidates.length && (b.levels.length === 1 || f !== b.exitFloor))) problems.push('aucun emplacement de clé');
  let exit = false;
  b.levels.forEach((L, f) => { for (let r = 0; r < L.h; r++) for (let c = 0; c < L.w; c++) if (L.at(c, r) === 'X' && all.has(`${f},${c},${r}`)) exit = true; });
  if (!exit) problems.push('sortie inaccessible même avec la clé');
  return problems;
}
