// Niveau défini en ASCII (1 caractère = 1 case de 2 m). Pure logique, aucune dépendance 3D.
//  #  mur          .  sol          d  porte          L  porte d'entrée verrouillée (2 cases)
//  T  table        W  armoire (cachette)     k  emplacement possible de la clé (1 tiré au sort)
//  P  départ joueur    G  départ ennemie     X  sortie
export const CS = 2; // taille d'une case en mètres
export const WALL_H = 3;
export const FLIGHT_KEYS = { U: { up: true, pair: 'D' }, D: { up: false, pair: 'U' }, A: { up: true, pair: 'B' }, B: { up: false, pair: 'A' } };

export const MAP = [
  '########################',
  '#.......#......#.......#',
  '#...k...#......#......W#',
  '#..T....d......d.......#',
  '#.......#......#.......#',
  '####d####......####d####',
  '#W......#......#.......#',
  '#.......d..G...d....T..#',
  '#.......#......#...k...#',
  '####d####......####d####',
  '#W......#......#.......#',
  '#.......d......d....T..#',
  '#....P..#......#...k...#',
  '#########' + '##LL##' + '#########',
  '#########' + '##XX##' + '#########',
  '########################',
];

// Points de patrouille (colonne, ligne) : centres de pièces et du hall.
export const PATROL_CELLS = [
  [4, 2], [4, 7], [4, 11], [19, 2], [19, 7], [19, 11], [11, 2], [11, 7], [11, 12],
];

export const DIRS4 = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // N E S O

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Level {
  constructor(rng = Math.random, map = MAP, patrolCells = PATROL_CELLS, spots = null) {
    this.h = map.length;
    this.w = map[0].length;
    this.cells = new Array(this.w * this.h).fill('#');
    this.doors = new Map();
    this.wardrobes = [];
    this.keyCandidates = [];
    this.playerStart = { c: 1, r: 1 };
    this.enemyStart = { c: 1, r: 1 };
    this.statics = new Map(); // index de case -> boîtes de collision fixes
    this.panel = null; // baie de brassage (tableau électrique)
    this.glass = new Set(); // index des murs-vitres (logique = mur)
    this.flights = []; // volées d'escalier (U/D = cage ouest, A/B = cage est)
    this.lamps = []; // néons au plafond (purement décoratif / éclairage)

    for (let r = 0; r < this.h; r++) {
      for (let c = 0; c < this.w; c++) {
        let ch = map[r][c];
        if (ch === 'k') { this.keyCandidates.push({ c, r }); ch = '.'; }
        else if (ch === 'P') { this.playerStart = { c, r }; ch = '.'; }
        else if (ch === 'G') { this.enemyStart = { c, r }; ch = '.'; }
        else if (ch === 'g') { this.glass.add(r * this.w + c); ch = '#'; }
        this.cells[r * this.w + c] = ch;
      }
    }

    for (let r = 0; r < this.h; r++) {
      for (let c = 0; c < this.w; c++) {
        const ch = this.at(c, r);
        if (ch === 'd' || ch === 'L') {
          // Le panneau s'étend le long de l'axe où il n'y a pas de mur.
          const wallsNS = this.at(c, r - 1) === '#' && this.at(c, r + 1) === '#';
          this.doors.set(`${c},${r}`, {
            id: `${c},${r}`, c, r, open: false, locked: ch === 'L',
            axis: wallsNS ? 'z' : 'x', // 'z' = panneau fin en X, étendu en Z (mur N/S)
            x: this.cx(c), z: this.cz(r),
          });
        } else if (ch === 'T') {
          this.addStatic(c, r, { x0: this.cx(c) - 0.7, x1: this.cx(c) + 0.7, z0: this.cz(r) - 0.7, z1: this.cz(r) + 0.7 });
        } else if (ch === 'W') {
          this.makeWardrobe(c, r);
        } else if (ch === 'Z') {
          this.addStatic(c, r, { x0: this.cx(c) - 0.9, x1: this.cx(c) + 0.9, z0: this.cz(r) - 0.9, z1: this.cz(r) + 0.9 });
          this.panel = { c, r, x: this.cx(c), z: this.cz(r) };
        } else if (ch === 'p') {
          this.addStatic(c, r, { x0: this.cx(c) - 0.32, x1: this.cx(c) + 0.32, z0: this.cz(r) - 0.32, z1: this.cz(r) + 0.32 });
        }
      }
    }

    this.patrol = patrolCells.map(([c, r]) => ({ c, r, x: this.cx(c), z: this.cz(r) }));
    this.spots = (spots && spots.length ? spots : this.keyCandidates.map((k) => ({ c: k.c, r: k.r, room: '' }))).map((k) => ({ ...k, x: this.cx(k.c), z: this.cz(k.r) }));
    this.buildFlights();
    // néons : une grille régulière de positions dans les cases libres
    for (let r = 2; r < this.h; r += 4) for (let c = 3; c < this.w; c += 5) {
      if (this.at(c, r) === '.') this.lamps.push({ c, r, x: this.cx(c), z: this.cz(r) });
    }
    const k = this.keyCandidates[Math.floor(rng() * this.keyCandidates.length)] || this.playerStart;
    this.keyCell = { c: k.c, r: k.r, x: this.cx(k.c), z: this.cz(k.r) };
  }

  /** Regroupe les cases U/D/A/B en volées : une suite de cases, un bout côté palier (near), l'autre au fond (far). */
  buildFlights() {
    const seen = new Set();
    for (let r = 0; r < this.h; r++) for (let c = 0; c < this.w; c++) {
      const ch = this.at(c, r);
      if (!FLIGHT_KEYS[ch] || seen.has(`${c},${r}`)) continue;
      const cells = [], q = [[c, r]];
      seen.add(`${c},${r}`);
      while (q.length) {
        const [cc, rr] = q.pop(); cells.push({ c: cc, r: rr });
        for (const [dc, dr] of DIRS4) {
          const k = `${cc + dc},${rr + dr}`;
          if (this.at(cc + dc, rr + dr) === ch && !seen.has(k)) { seen.add(k); q.push([cc + dc, rr + dr]); }
        }
      }
      // bout côté palier = celui qui touche une case libre
      const touches = (e) => DIRS4.some(([dc, dr]) => this.at(e.c + dc, e.r + dr) === '.');
      cells.sort((a, b) => (a.c - b.c) || (a.r - b.r));
      let near = cells.find(touches) || cells[0];
      if (cells.length > 1 && touches(cells[0]) && touches(cells[cells.length - 1])) near = cells[0];
      const far = cells[0] === near ? cells[cells.length - 1] : cells[0];
      const dc = Math.sign(far.c - near.c), dr = Math.sign(far.r - near.r);
      cells.sort((a, b) => Math.abs(a.c - near.c) + Math.abs(a.r - near.r) - Math.abs(b.c - near.c) - Math.abs(b.r - near.r));
      const lc = near.c - dc, lr = near.r - dr;
      this.flights.push({
        key: ch, up: FLIGHT_KEYS[ch].up, pair: FLIGHT_KEYS[ch].pair, cells, near, far, dc, dr, len: cells.length,
        landing: { c: lc, r: lr, x: this.cx(lc), z: this.cz(lr) },
        nearEdge: { x: this.cx(near.c) - dc * CS / 2, z: this.cz(near.r) - dr * CS / 2 },
      });
    }
  }
  flightAt(c, r) { return this.flights.find((f) => f.cells.some((e) => e.c === c && e.r === r)) || null; }
  /** Avancement (0 = palier, 1 = tout en haut/en bas) du joueur sur une volée. */
  flightProgress(f, x, z) {
    const along = ((x - f.nearEdge.x) * f.dc + (z - f.nearEdge.z) * f.dr) / (f.len * CS);
    return clamp(along, 0, 1);
  }

  // --- coordonnées ---
  cx(c) { return (c + 0.5) * CS; }
  cz(r) { return (r + 0.5) * CS; }
  cellOf(v) { return Math.floor(v / CS); }
  at(c, r) {
    if (c < 0 || r < 0 || c >= this.w || r >= this.h) return '#';
    return this.cells[r * this.w + c];
  }

  addStatic(c, r, box) {
    const i = r * this.w + c;
    if (!this.statics.has(i)) this.statics.set(i, []);
    this.statics.get(i).push(box);
  }

  makeWardrobe(c, r) {
    // La façade regarde vers une case libre dont l'opposée est un mur.
    let front = null;
    for (const [dc, dr] of DIRS4) {
      const free = this.at(c + dc, r + dr) === '.';
      const back = this.at(c - dc, r - dr) === '#';
      if (free && back) { front = { dc, dr }; break; }
    }
    const cx = this.cx(c), cz = this.cz(r);
    if (!front) { // repli : armoire contre aucun mur, façade vers la 1re case libre
      for (const [dc, dr] of DIRS4) if (this.at(c + dc, r + dr) === '.') { front = { dc, dr }; break; }
      if (!front) front = { dc: 0, dr: 1 };
    }
    const depth = 0.8, half = 0.8;
    let box;
    if (front.dc !== 0) { // façade E/O
      const wallX = cx - front.dc * 1; // x du mur côté dos
      const x0 = front.dc > 0 ? wallX : wallX - depth;
      box = { x0, x1: x0 + depth, z0: cz - half, z1: cz + half };
    } else {
      const wallZ = cz - front.dr * 1;
      const z0 = front.dr > 0 ? wallZ : wallZ - depth;
      box = { x0: cx - half, x1: cx + half, z0, z1: z0 + depth };
    }
    this.addStatic(c, r, box);
    const fx = front.dc, fz = front.dr;
    this.wardrobes.push({
      id: `w${c},${r}`, c, r, x: cx, z: cz, front: { x: fx, z: fz }, box,
      // position de la caméra dans l'armoire et position de sortie devant
      hidePos: { x: (box.x0 + box.x1) / 2, z: (box.z0 + box.z1) / 2 },
      exitPos: { x: cx + fx * 0.75, z: cz + fz * 0.75 },
      // centre de la case devant l'armoire (cible de pathfinding de l'ennemie)
      frontPos: { x: cx + fx * CS, z: cz + fz * CS },
    });
  }

  // --- règles de passage ---
  /** Case franchissable par l'ennemie / le pathfinding. */
  passable(c, r) {
    const ch = this.at(c, r);
    if (ch === '#' || ch === 'T' || ch === 'W' || ch === 'p' || ch === 'Z' || FLIGHT_KEYS[ch]) return false;
    if (ch === 'L') return !this.doors.get(`${c},${r}`).locked;
    return true;
  }
  doorAt(c, r) { return this.doors.get(`${c},${r}`); }
  /** La case bloque la vue (mur ou porte fermée). */
  blocksSight(c, r) {
    const ch = this.at(c, r);
    if (ch === '#') return true;
    if (ch === 'd' || ch === 'L') return !this.doorAt(c, r).open;
    return false;
  }

  // --- collisions cercle vs boîtes ---
  collidersAt(c, r) {
    const ch = this.at(c, r);
    if (ch === '#') {
      if (c < 0 || r < 0 || c >= this.w || r >= this.h) return [{ x0: c * CS, x1: (c + 1) * CS, z0: r * CS, z1: (r + 1) * CS }];
      return [{ x0: c * CS, x1: (c + 1) * CS, z0: r * CS, z1: (r + 1) * CS }];
    }
    const out = this.statics.get(r * this.w + c) || [];
    if (ch === 'd' || ch === 'L') {
      const d = this.doorAt(c, r);
      if (!d.open) {
        const t = 0.16;
        const box = d.axis === 'z'
          ? { x0: d.x - t, x1: d.x + t, z0: r * CS, z1: (r + 1) * CS }
          : { x0: c * CS, x1: (c + 1) * CS, z0: d.z - t, z1: d.z + t };
        return out.length ? [...out, box] : [box];
      }
    }
    return out;
  }

  /** Repousse le cercle (p, rad) hors des obstacles. Modifie p. */
  resolveCircle(p, rad) {
    for (let iter = 0; iter < 3; iter++) {
      const c0 = this.cellOf(p.x), r0 = this.cellOf(p.z);
      let moved = false;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          for (const b of this.collidersAt(c0 + dc, r0 + dr)) {
            const nx = clamp(p.x, b.x0, b.x1), nz = clamp(p.z, b.z0, b.z1);
            const dx = p.x - nx, dz = p.z - nz;
            const d2 = dx * dx + dz * dz;
            if (d2 >= rad * rad) continue;
            moved = true;
            if (d2 > 1e-9) {
              const d = Math.sqrt(d2), k = (rad - d) / d;
              p.x += dx * k; p.z += dz * k;
            } else { // centre dans la boîte : sortir par le côté le plus proche
              const l = p.x - b.x0, rr = b.x1 - p.x, t = p.z - b.z0, bt = b.z1 - p.z;
              const m = Math.min(l, rr, t, bt);
              if (m === l) p.x = b.x0 - rad; else if (m === rr) p.x = b.x1 + rad;
              else if (m === t) p.z = b.z0 - rad; else p.z = b.z1 + rad;
            }
          }
        }
      }
      if (!moved) break;
    }
  }

  // --- visibilité / son ---
  /** Ligne de vue dégagée (murs et portes fermées bloquent). */
  los(ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az;
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.25));
    for (let i = 1; i < n; i++) {
      const x = ax + (dx * i) / n, z = az + (dz * i) / n;
      if (this.blocksSight(this.cellOf(x), this.cellOf(z))) return false;
    }
    return true;
  }
  /** Nombre de "murs" (suites de cases bloquantes) entre deux points : sert à étouffer le son. */
  wallRuns(ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az;
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.25));
    let runs = 0, inside = false;
    for (let i = 1; i < n; i++) {
      const x = ax + (dx * i) / n, z = az + (dz * i) / n;
      const b = this.blocksSight(this.cellOf(x), this.cellOf(z));
      if (b && !inside) runs++;
      inside = b;
    }
    return runs;
  }

  // --- navigation ---
  nearestPassable(c, r, maxR = 3) {
    if (this.passable(c, r)) return { c, r };
    for (let k = 1; k <= maxR; k++) {
      for (let dr = -k; dr <= k; dr++) {
        for (let dc = -k; dc <= k; dc++) {
          if (Math.max(Math.abs(dc), Math.abs(dr)) !== k) continue;
          if (this.passable(c + dc, r + dr)) return { c: c + dc, r: r + dr };
        }
      }
    }
    return null;
  }

  /** A* 4-voisins. Retourne les centres de cases à suivre (sans la case de départ), ou null. */
  findPath(from, to) {
    const sc = this.cellOf(from.x), sr = this.cellOf(from.z);
    let tc = this.cellOf(to.x), tr = this.cellOf(to.z);
    const snap = this.nearestPassable(tc, tr);
    if (!snap) return null;
    tc = snap.c; tr = snap.r;
    if (sc === tc && sr === tr) return [{ x: this.cx(tc), z: this.cz(tr) }];
    const W = this.w, N = W * this.h;
    const start = sr * W + sc, goal = tr * W + tc;
    const g = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const open = [start];
    g[start] = 0;
    const heur = (i) => Math.abs((i % W) - tc) + Math.abs(Math.floor(i / W) - tr);
    while (open.length) {
      let bi = 0, bf = Infinity;
      for (let k = 0; k < open.length; k++) {
        const f = g[open[k]] + heur(open[k]);
        if (f < bf) { bf = f; bi = k; }
      }
      const cur = open[bi];
      open[bi] = open[open.length - 1]; open.pop();
      if (cur === goal) {
        const path = [];
        for (let i = cur; i !== start; i = came[i]) path.push({ x: this.cx(i % W), z: this.cz(Math.floor(i / W)) });
        return path.reverse();
      }
      closed[cur] = 1;
      const cc = cur % W, cr = Math.floor(cur / W);
      for (const [dc, dr] of DIRS4) {
        const nc = cc + dc, nr = cr + dr;
        if (!this.passable(nc, nr)) continue;
        const ni = nr * W + nc;
        if (closed[ni]) continue;
        const ng = g[cur] + 1;
        if (ng < g[ni]) {
          if (g[ni] === Infinity) open.push(ni);
          g[ni] = ng; came[ni] = cur;
        }
      }
    }
    return null;
  }

  /** Segment praticable pour un cercle de rayon rad (sert au lissage de chemin). */
  walkableLine(a, b, rad) {
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) return true;
    const nx = -dz / len, nz = dx / len;
    const n = Math.max(1, Math.ceil(len / 0.3));
    for (let i = 0; i <= n; i++) {
      for (const off of [0, rad, -rad]) {
        const x = a.x + (dx * i) / n + nx * off, z = a.z + (dz * i) / n + nz * off;
        const c = this.cellOf(x), r = this.cellOf(z);
        if (!this.passable(c, r)) return false;
        const d = this.doorAt(c, r);
        if (d && !d.open) return false; // ne jamais couper à travers une porte fermée
      }
    }
    return true;
  }

  /** Validation anti-softlock. Retourne la liste des problèmes (vide = OK). */
  validate() {
    const problems = [];
    const reach = (allowLocked) => {
      const seen = new Set();
      const q = [[this.playerStart.c, this.playerStart.r]];
      seen.add(`${q[0][0]},${q[0][1]}`);
      while (q.length) {
        const [c, r] = q.shift();
        for (const [dc, dr] of DIRS4) {
          const nc = c + dc, nr = r + dr, k = `${nc},${nr}`;
          if (seen.has(k)) continue;
          const ch = this.at(nc, nr);
          const ok = ch === 'L' ? allowLocked : this.passable(nc, nr);
          if (ok) { seen.add(k); q.push([nc, nr]); }
        }
      }
      return seen;
    };
    const free = reach(false), all = reach(true);
    for (const k of this.keyCandidates) if (!free.has(`${k.c},${k.r}`)) problems.push(`clé inaccessible en ${k.c},${k.r}`);
    if (!free.has(`${this.enemyStart.c},${this.enemyStart.r}`)) problems.push('départ ennemie isolé');
    for (const p of this.patrol) if (!free.has(`${p.c},${p.r}`)) problems.push(`patrouille inaccessible ${p.c},${p.r}`);
    for (const w of this.wardrobes) {
      const fc = this.cellOf(w.frontPos.x), fr = this.cellOf(w.frontPos.z);
      if (!free.has(`${fc},${fr}`)) problems.push(`armoire ${w.id} inaccessible`);
    }
    let exit = false;
    for (let r = 0; r < this.h; r++) for (let c = 0; c < this.w; c++) if (this.at(c, r) === 'X' && all.has(`${c},${r}`)) exit = true;
    if (!exit) problems.push('sortie inaccessible même avec la clé');
    if (this.keyCandidates.length === 0) problems.push('aucun emplacement de clé');
    return problems;
  }
}
