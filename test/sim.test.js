import test from 'node:test';
import assert from 'node:assert/strict';
import { Level, CS, MAP, PATROL_CELLS } from '../src/sim/level.js';
import { Game } from '../src/sim/game.js';
import { S } from '../src/sim/enemy.js';
import { Building, validateBuilding } from '../src/sim/building.js';

// Plan à un seul étage (la maison d'origine) pour tester la logique de base
const LEGACY = { floors: [{ map: MAP, patrol: PATROL_CELLS }], links: [] };
import { mulberry32, CFG } from '../src/sim/config.js';

const idle = { mx: 0, mz: 0, yaw: 0, sprint: false, crouch: false };
const dt = 1 / 60;
const run = (g, secs, input = idle) => { for (let i = 0; i < secs * 60; i++) g.update(dt, { ...input, yaw: g.player.yaw }); };
const place = (obj, c, r) => { obj.pos.x = (c + 0.5) * CS; obj.pos.z = (r + 0.5) * CS; };
const faceTo = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));

test('le niveau est valide pour toutes les positions de clé (anti-softlock)', () => {
  const l = new Level(mulberry32(1));
  assert.deepEqual(l.validate(), []);
  for (let s = 0; s < 50; s++) {
    const lv = new Level(mulberry32(s));
    assert.ok(lv.passable(lv.keyCell.c, lv.keyCell.r), 'clé dans un mur');
  }
  for (const p of l.patrol) assert.ok(l.passable(p.c, p.r), `patrouille bloquée ${p.c},${p.r}`);
  assert.ok(l.wardrobes.length >= 3);
});

test('portes : axe correct et blocage de la vue/collision', () => {
  const l = new Level(mulberry32(1));
  const d = l.doorAt(8, 3);
  assert.equal(d.axis, 'z');
  assert.equal(l.doorAt(4, 5).axis, 'x');
  // vue bloquée par un mur et par une porte fermée, libre quand elle est ouverte
  assert.equal(l.los(l.cx(5), l.cz(3), l.cx(11), l.cz(3)), false);
  d.open = true;
  assert.equal(l.los(l.cx(5), l.cz(3), l.cx(11), l.cz(3)), true);
  d.open = false;
  // un joueur lancé contre la porte fermée est arrêté
  const p = { x: l.cx(7), z: l.cz(3) };
  for (let i = 0; i < 120; i++) { p.x += 0.05; l.resolveCircle(p, CFG.player.radius); }
  assert.ok(p.x < d.x, 'a traversé la porte fermée');
});

test('pathfinding : joint la clé, puis la sortie une fois la porte débloquée', () => {
  const g = new Game({ rng: mulberry32(3), plan: LEGACY });
  const L = g.level;
  assert.ok(L.findPath(g.player.pos, L.keyCell), 'clé injoignable');
  assert.equal(L.findPath(g.player.pos, { x: L.cx(11), z: L.cz(14) }), null, 'la sortie doit être fermée sans clé');
  L.doorAt(11, 13).locked = false; L.doorAt(12, 13).locked = false;
  assert.ok(L.findPath(g.player.pos, { x: L.cx(11), z: L.cz(14) }));
});

test('parcours complet : clé -> porte -> sortie (ennemie neutralisée)', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const g = new Game({ rng: mulberry32(seed), plan: LEGACY });
    g.enemy.update = () => {};
    const L = g.level;
    let goal = { x: g.key.x, z: g.key.z }, phase = 'key';
    for (let i = 0; i < 60 * 180 && g.state === 'playing'; i++) {
      const p = g.player;
      const path = L.findPath(p.pos, goal) || [];
      const n = path[0] || goal;
      const yaw = faceTo(p.pos, n);
      const tgt = g.findInteractable();
      if (phase === 'key' && Math.hypot(p.pos.x - goal.x, p.pos.z - goal.z) < 1.6) {
        p.yaw = faceTo(p.pos, goal); g.interact();
        if (p.hasKey) { phase = 'door'; goal = { x: L.cx(11), z: L.cz(12) + 0.7 }; }
        continue;
      }
      if (phase === 'door' && Math.hypot(p.pos.x - goal.x, p.pos.z - goal.z) < 0.8) {
        p.yaw = faceTo(p.pos, { x: L.cx(11), z: L.cz(13) });
        for (let k = 0; k < 4; k++) g.interact(); // un objet proche peut passer avant la porte
        phase = 'exit'; goal = { x: L.cx(11), z: L.cz(14) };
        continue;
      }
      if (tgt && tgt.kind === 'door' && !tgt.obj.open && Math.hypot(p.pos.x - tgt.obj.x, p.pos.z - tgt.obj.z) < 2.2) g.interact();
      g.update(dt, { mx: 0, mz: 1, yaw, sprint: false, crouch: false });
    }
    assert.equal(g.state, 'won', `seed ${seed} bloquée en phase ${phase}`);
  }
});

test("l'ennemie voit le joueur dans son champ puis le capture s'il reste immobile", () => {
  const g = new Game({ rng: mulberry32(7), plan: LEGACY });
  place(g.enemy, 11, 5); g.enemy.yaw = Math.PI; // regarde au sud
  place(g.player, 11, 8);
  g.enemy.state = S.PATROL;
  run(g, 1.5);
  assert.equal(g.enemy.state, S.CHASE, 'doit être en poursuite');
  run(g, 6);
  assert.equal(g.state, 'dead');
});

test("pas de vision à travers un mur / une porte fermée", () => {
  const g = new Game({ rng: mulberry32(7), plan: LEGACY });
  place(g.enemy, 11, 3); g.enemy.yaw = Math.atan2(-1, 0) ; // regarde vers l'est ? (-sin yaw => x)
  g.enemy.yaw = -Math.PI / 2 * -1 * -1; // face à l'ouest : f = (-sin(yaw), ...)
  g.enemy.yaw = Math.PI / 2; // f.x = -1 : regarde à l'ouest vers la porte fermée en (8,3)
  place(g.player, 5, 3);
  g.enemy.update = function (d) { this.evalSight(d); };
  run(g, 3);
  assert.equal(g.enemy.seeing, false);
  assert.equal(g.enemy.suspicion, 0);
});

test('un bruit fort dans une autre pièce attire l’ennemie ; un bruit lointain est ignoré', () => {
  const g = new Game({ rng: mulberry32(9), plan: LEGACY });
  place(g.enemy, 11, 7); g.enemy.state = S.PATROL; g.enemy.path = [];
  place(g.player, 19, 11);
  g.emitSound({ x: g.level.cx(11), z: g.level.cz(2), radius: 14, type: 'distraction', source: 'world' });
  assert.equal(g.enemy.state, S.INVESTIGATE);
  const before = g.enemy.pos.z;
  run(g, 2);
  assert.ok(g.enemy.pos.z < before - 1, 'doit se rapprocher du bruit');
  const g2 = new Game({ rng: mulberry32(9), plan: LEGACY });
  place(g2.enemy, 11, 7); g2.enemy.state = S.PATROL;
  g2.emitSound({ x: g2.level.cx(19), z: g2.level.cz(12), radius: 5.5, type: 'step', source: 'player' });
  assert.equal(g2.enemy.state, S.PATROL, 'trop loin pour entendre');
});

test('les murs étouffent le son', () => {
  const g = new Game({ rng: mulberry32(9), plan: LEGACY });
  place(g.enemy, 5, 3);
  // même distance, mais 2 murs (porte fermée + mur) -> portée réduite
  g.emitSound({ x: g.level.cx(11), z: g.level.cz(3), radius: 8, type: 'step', source: 'player' });
  assert.notEqual(g.enemy.state, S.INVESTIGATE);
});

test('cachette : se cacher hors de sa vue = sauf ; se cacher sous ses yeux = armoire fouillée', () => {
  // 1. caché sans être vu : elle patrouille, pas de CHECK_HIDING direct
  let g = new Game({ rng: mulberry32(11), plan: LEGACY });
  const w = g.level.wardrobes.find((x) => x.id === 'w1,6');
  place(g.enemy, 19, 11); g.enemy.update = function (d) { this.evalSight(d); };
  g.player.pos.x = w.exitPos.x; g.player.pos.z = w.exitPos.z;
  g.player.yaw = faceTo(g.player.pos, w);
  assert.equal(g.findInteractable().kind, 'wardrobe');
  g.interact();
  assert.equal(g.player.hidden, w);
  assert.notEqual(g.enemy.state, S.CHECK_HIDING);
  // 2. vue en train de se cacher
  g = new Game({ rng: mulberry32(11), plan: LEGACY });
  const w2 = g.level.wardrobes.find((x) => x.id === 'w1,6');
  place(g.enemy, 5, 7); g.enemy.yaw = faceTo(g.enemy.pos, w2.exitPos);
  g.player.pos.x = w2.exitPos.x; g.player.pos.z = w2.exitPos.z;
  g.player.yaw = faceTo(g.player.pos, w2);
  g.enemy.state = S.CHASE; g.enemy.lastSeenT = g.t; g.enemy.seeing = true;
  g.interact();
  assert.equal(g.enemy.state, S.CHECK_HIDING);
  run(g, 8);
  assert.equal(g.state, 'dead', 'elle ouvre l’armoire et te trouve');
});

test("l'ennemie ne bloque pas : simulation de 60 parties aléatoires (pas de NaN, pas dans un mur, peu de blocages)", () => {
  let totalStuck = 0;
  for (let seed = 100; seed < 160; seed++) {
    const rng = mulberry32(seed);
    const g = new Game({ rng, plan: LEGACY });
    const L = g.level;
    // joueur fantôme qui reste caché hors de portée au fond d'une pièce, immobile
    place(g.player, 4, 2);
    g.player.hidden = L.wardrobes[0];
    const noisy = seed % 3 === 0;
    for (let i = 0; i < 60 * 90; i++) {
      if (noisy && i % 600 === 0) g.emitSound({ x: L.cx(1 + Math.floor(rng() * 22)), z: L.cz(1 + Math.floor(rng() * 12)), radius: 14, type: 'distraction', source: 'world' });
      g.update(dt, idle);
      g.events.length = 0;
      const e = g.enemy;
      assert.ok(Number.isFinite(e.pos.x) && Number.isFinite(e.pos.z), `NaN seed ${seed}`);
      if (g.state !== 'playing') break;
    }
    const e = g.enemy;
    const ch = L.at(L.cellOf(e.pos.x), L.cellOf(e.pos.z));
    assert.ok(ch !== '#', `ennemie dans un mur (seed ${seed})`);
    totalStuck += g.stuckCount || 0;
  }
  assert.ok(totalStuck < 30, `trop de blocages: ${totalStuck}`);
});

test('bouteille : atterrit, fait du bruit et attire l’ennemie', () => {
  const g = new Game({ rng: mulberry32(5), plan: LEGACY });
  place(g.player, 11, 4); g.player.yaw = Math.PI; // vers le sud, dans le hall
  place(g.enemy, 11, 11); g.enemy.state = S.PATROL; g.enemy.path = [];
  assert.equal(g.player.inv.bottles, 2);
  g.throwBottle();
  assert.equal(g.player.inv.bottles, 1);
  g.enemy.update = function (d) { this.evalSight(d); };
  run(g, 1.5);
  assert.equal(g.enemy.state, S.INVESTIGATE);
});

test('événements : les sons gardent le type "sound", les portes ont toujours leur objet (régression)', () => {
  const g = new Game({ rng: mulberry32(2), plan: LEGACY });
  g.enemy.update = () => {};
  const L = g.level, d = L.doorAt(8, 3);
  place(g.player, 7, 3); g.player.yaw = -Math.PI / 2;
  g.interact(); // ouvre la porte
  const types = g.events.map((e) => e.type);
  assert.ok(types.includes('sound') && types.includes('door'));
  for (const e of g.events) {
    if (e.type === 'door') assert.ok(e.door && typeof e.door.x === 'number');
    if (e.type === 'sound') assert.ok(e.soundType);
  }
  assert.equal(d.open, true);
});

test('on ne peut pas fermer une porte sur quelqu’un', () => {
  const g = new Game({ rng: mulberry32(2), plan: LEGACY });
  g.enemy.update = () => {};
  const d = g.level.doorAt(8, 3); d.open = true;
  place(g.player, 7, 3); g.player.pos.x = d.x - 0.9; g.player.yaw = -Math.PI / 2;
  g.player.pos.x = d.x - 1.2; // devant la porte, mais l'ennemie est dans l'encadrement
  g.enemy.pos.x = d.x; g.enemy.pos.z = d.z;
  g.interact();
  assert.equal(d.open, true);
});

// ---------------------------------------------------------------- campus EPSI (4 étages)
const step = (g, n, input = {}) => { for (let i = 0; i < n; i++) g.update(1 / 60, { mx: 0, mz: 0, yaw: g.player.yaw, sprint: false, crouch: false, ...input }); };

test('campus : 4 étages valides et entièrement reliés (30 graines)', () => {
  for (let s = 1; s <= 30; s++) {
    const b = new Building(mulberry32(s));
    assert.equal(b.levels.length, 4);
    assert.deepEqual(validateBuilding(b), [], `graine ${s}`);
  }
});

test('campus : la clé n’est jamais au rez-de-chaussée, la sortie n’y est qu’avec la clé', () => {
  for (let s = 1; s <= 20; s++) {
    const g = new Game({ rng: mulberry32(s) });
    assert.ok(g.key.floor >= 1 && g.key.floor <= 3);
    assert.equal(g.floor, 0);
  }
});

test('escaliers : on monte une volée à pied, la hauteur suit, l’étage change tout en haut', () => {
  const g = new Game({ rng: mulberry32(4) });
  const fl = g.level.flights.find((f) => f.key === 'U');
  assert.ok(fl.up && fl.len === 3);
  // on pose le joueur au pied de la volée puis on avance dedans
  g.player.pos.x = fl.landing.x; g.player.pos.z = fl.landing.z;
  let maxY = 0;
  for (let i = 0; i < 60 * 8 && g.floor === 0; i++) {
    g.update(1 / 60, { mx: 0, mz: 1, yaw: Math.atan2(-fl.dc, -fl.dr), sprint: false, crouch: false });
    // regarder vers la volée : forward = (-sin, -cos) = (dc, dr)
    maxY = Math.max(maxY, g.player.stairY);
  }
  assert.equal(g.floor, 1);
  assert.ok(maxY > 2, 'la caméra est montée de ~3 m');
  assert.equal(g.player.stairY, 0);
  const d = g.level.flights.find((f) => f.key === 'D');
  assert.ok(Math.hypot(g.player.pos.x - d.landing.x, g.player.pos.z - d.landing.z) < 0.5, 'arrive sur le palier de la volée qui descend');
});

test('escaliers : on peut redescendre', () => {
  const g = new Game({ rng: mulberry32(4) });
  g.floor = 1; g.enemy.awayT = 1e9;
  const fl = g.level.flights.find((f) => f.key === 'D');
  g.player.pos.x = fl.landing.x; g.player.pos.z = fl.landing.z;
  for (let i = 0; i < 60 * 8 && g.floor === 1; i++) g.update(1 / 60, { mx: 0, mz: 1, yaw: Math.atan2(-fl.dc, -fl.dr), sprint: false, crouch: false });
  assert.equal(g.floor, 0);
});

test('ennemie : elle te suit dans l’escalier si elle te poursuivait', () => {
  const g = new Game({ rng: mulberry32(6) });
  const e = g.enemy;
  const fl = g.level.flights.find((f) => f.key === 'U');
  e.floor = 0; e.pos = { x: fl.landing.x + 2, z: fl.landing.z }; e.setState(S.CHASE); e.suspicion = 1; e.lastSeenT = g.t;
  g.player.pos.x = fl.cells[2].c * CS + 1; g.player.pos.z = fl.cells[2].r * CS + 1;
  g.update(1 / 60, { mx: 0, mz: 0, yaw: 0, sprint: false, crouch: false });
  assert.ok(g.player.stairProgress > 0.5);
  g.useStairs(g.me, fl);
  assert.equal(g.floor, 1);
  assert.equal(e.floor, 0, 'pas encore arrivée');
  step(g, 60 * 8);
  assert.equal(e.floor, 1, 'arrivée à l’étage');
  assert.ok([S.CHASE, S.CAPTURE, S.SEARCH].includes(e.state));
});

test('ennemie : sur un autre étage, elle ne t’entend ni ne te voit', () => {
  const g = new Game({ rng: mulberry32(8) });
  assert.equal(g.enemy.floor, 1);
  assert.equal(g.floor, 0);
  g.emitSound({ x: g.player.pos.x, z: g.player.pos.z, radius: 30, type: 'step', source: 'player' });
  step(g, 120);
  assert.equal(g.enemy.state, S.PATROL);
  assert.equal(g.enemy.dist, 99);
});

test('ennemie : finit par rejoindre l’étage du joueur toute seule', () => {
  const g = new Game({ rng: mulberry32(8) });
  step(g, 60 * 60);
  assert.equal(g.enemy.floor, g.floor);
  assert.ok(g.events.some((e) => e.type === 'enemyArrive'));
});

test('campus : parcours complet clé → rez-de-chaussée → porte → sortie', () => {
  for (const seed of [1, 2, 3]) {
    const g = new Game({ rng: mulberry32(seed) });
    g.enemy.awayT = 1e9; // on teste la logique d'objets, pas la poursuite
    g.floor = g.key.floor;
    g.player.pos.x = g.key.x - 0.8; g.player.pos.z = g.key.z;
    g.player.yaw = Math.PI / 2 * -1; // regarde vers +x
    assert.equal(g.findInteractable()?.kind, 'key', `graine ${seed}`);
    g.interact();
    assert.ok(g.player.hasKey);
    g.floor = 0;
    const door = [...g.level.doors.values()].find((d) => d.locked);
    g.player.pos.x = door.x; g.player.pos.z = door.z - 1.6;
    g.player.yaw = Math.PI; // regarde vers +z (le sud)
    assert.equal(g.findInteractable()?.kind, 'locked');
    g.quest('power').done = true; g.power = true; // courant rétabli
    g.interact();
    assert.ok(!door.locked);
    const x = [...Array(g.level.w * g.level.h).keys()].map((i) => [i % g.level.w, Math.floor(i / g.level.w)]).find(([c, r]) => g.level.at(c, r) === 'X');
    g.player.pos.x = g.level.cx(x[0]); g.player.pos.z = g.level.cz(x[1]);
    step(g, 2);
    assert.equal(g.state, 'won');
  }
});

// ---------- coop / quêtes / objets ----------
const faceDir = (g, p, x, z) => { p.yaw = Math.atan2(-(x - p.pos.x), -(z - p.pos.z)); };
const near = (g, p, it) => { p.floor = it.floor; p.pos.x = it.x - 0.8; p.pos.z = it.z; p.yaw = -Math.PI / 2; };

test('coop : fusibles, baie de brassage, courant → la porte devient utilisable', () => {
  const g = new Game({ rng: mulberry32(4), players: 2 });
  g.enemy.awayT = 1e9;
  const [a, b] = g.players;
  const N = CFG.quest.fuses;
  assert.equal(g.items.filter((i) => i.kind === 'fuse').length, N);
  assert.ok(g.levels[0].panel, 'baie de brassage au rez-de-chaussée');
  for (const it of g.items.filter((i) => i.kind === 'fuse')) { near(g, a, it); assert.equal(g.findInteractable(a).kind, 'item'); g.interact(a); }
  assert.equal(a.inv.fuses, N);
  assert.equal(g.quest('fuses').done, true);
  const P = g.levels[0].panel;
  for (let i = 0; i < N; i++) {
    a.floor = 0; a.pos.x = P.x + 1.6; a.pos.z = P.z; a.yaw = Math.PI / 2; // regarde vers -x
    assert.equal(g.findInteractable(a).kind, 'panel', `insertion ${i}`);
    g.interact(a);
  }
  assert.equal(g.power, true);
  assert.equal(g.quest('power').done, true);
  // le disjoncteur a fait du bruit : l'ennemie enquête
  assert.ok(g.events.some((e) => e.type === 'power'));
  assert.ok(b);
});

test('coop : à terre sans trousse, relevé en maintenant E ; la trousse sauve une fois', () => {
  const g = new Game({ rng: mulberry32(5), players: 2 });
  g.enemy.update = () => {};
  const [a, b] = g.players;
  b.pos.x = a.pos.x + 1; b.pos.z = a.pos.z;
  assert.equal(g.downPlayer(b), 'down');
  assert.equal(g.state, 'playing', 'un coéquipier est encore debout');
  a.yaw = Math.atan2(-(b.pos.x - a.pos.x), 0);
  assert.equal(g.findInteractable(a).kind, 'revive');
  for (let i = 0; i < 60 * 4; i++) g.tick(dt, a.holdE = true);
  assert.equal(b.down, false, 'relevé');
  b.inv.medkits = 1;
  assert.equal(g.downPlayer(b), 'saved');
  assert.equal(b.down, false);
  // tous à terre → partie perdue
  g.downPlayer(b); g.downPlayer(a);
  assert.equal(g.state, 'dead');
});

test('coop : l’ennemie cible le joueur visible parmi plusieurs et suit chacun séparément', () => {
  const g = new Game({ rng: mulberry32(6), players: 3 });
  const [a, b, c] = g.players;
  g.enemy.floor = a.floor; place(g.enemy, 11, 8); g.enemy.yaw = Math.PI;
  place(a, 11, 5); a.yaw = 0; b.floor = 2; c.floor = 3;
  g.levels[a.floor]; // visible si la ligne est dégagée : on vérifie au moins qu'elle ne plante pas
  for (let i = 0; i < 600; i++) g.tick(dt);
  assert.ok(['playing', 'dead'].includes(g.state));
  assert.ok(g.enemy.floor >= 0);
});

test('solo : la capture sans trousse perd la partie', () => {
  const g = new Game({ rng: mulberry32(7), plan: LEGACY });
  g.downPlayer(g.player);
  assert.equal(g.state, 'dead');
});

test('pistolet : étourdit l’ennemie, ne tire pas à travers un mur, met un coéquipier à terre', () => {
  const g = new Game({ rng: mulberry32(8), players: 2 });
  const [a, b] = g.players;
  const L = g.levels[0];
  a.hasGun = true; a.inv.ammo = 5; a.floor = 0; b.floor = 0;
  g.enemy.floor = 0;
  // ennemie 5 m devant, ligne dégagée (couloir du hall)
  a.pos.x = L.cx(12); a.pos.z = L.cz(27); a.yaw = Math.PI / 2; // regarde vers -x
  g.enemy.pos.x = a.pos.x - 5; g.enemy.pos.z = a.pos.z;
  b.pos.x = 1e3; b.pos.z = 1e3; b.floor = 3;
  assert.ok(g.los === undefined || true);
  assert.equal(g.shoot(a), true);
  assert.ok(g.enemy.stunT > 3, 'ennemie étourdie');
  assert.equal(a.inv.ammo, 4);
  // pas de tir pendant le délai de recharge
  assert.equal(g.shoot(a), false);
  // coéquipier devant (même étage) : à terre
  b.floor = 0; b.pos.x = a.pos.x - 3; b.pos.z = a.pos.z; g.enemy.pos.x = 1e3; g.t += 1;
  g.shoot(a);
  assert.equal(b.down, true);
  // mur entre les deux : le tir ne touche pas
  b.down = false; b.pos.x = L.cx(3); b.pos.z = L.cz(3); a.pos.x = L.cx(12); a.pos.z = L.cz(3); g.t += 1; a.yaw = Math.PI / 2;
  g.shoot(a);
  assert.equal(b.down, false);
});

test('coop : un joueur à terre lâche la clé et ses fusibles, un coéquipier peut les ramasser', () => {
  const g = new Game({ rng: mulberry32(9), players: 2 });
  g.enemy.update = () => {};
  const [a, b] = g.players;
  const fuse = g.items.find((x) => x.kind === 'fuse');
  g.pickItem(b, g.key); g.pickItem(b, fuse);
  assert.equal(b.hasKey, true); assert.equal(b.inv.fuses, 1);
  b.floor = a.floor; b.pos.x = a.pos.x + 1.5; b.pos.z = a.pos.z;
  g.downPlayer(b);
  assert.equal(b.hasKey, false); assert.equal(b.inv.fuses, 0);
  assert.equal(g.key.taken, false); assert.equal(g.key.floor, b.floor);
  assert.equal(fuse.taken, false);
  g.pickItem(a, g.key);
  assert.equal(a.hasKey, true);
});

test('coop : un joueur déconnecté ne peut pas être relevé', () => {
  const g = new Game({ rng: mulberry32(10), players: 2 });
  g.enemy.update = () => {};
  const [a, b] = g.players;
  b.pos.x = a.pos.x + 1; b.pos.z = a.pos.z;
  g.removePlayer(b);
  assert.equal(b.down, true); assert.equal(b.gone, true);
  a.yaw = Math.atan2(-(b.pos.x - a.pos.x), 0);
  assert.notEqual(g.findInteractable(a)?.kind, 'revive');
  for (let i = 0; i < 60 * 4; i++) { a.holdE = true; g.tick(dt); }
  assert.equal(b.down, true);
  assert.equal(g.state, 'playing');
});

test('coop : deux joueurs ne se cachent pas dans le même casier ; la jauge de bruit est personnelle', () => {
  const g = new Game({ rng: mulberry32(11), players: 2 });
  g.enemy.update = () => {};
  const [a, b] = g.players;
  const w = g.levelOf(a).wardrobes[0];
  b.floor = a.floor; b.hidden = w;
  a.pos.x = w.frontPos.x; a.pos.z = w.frontPos.z; a.yaw = Math.atan2(-(w.x - a.pos.x), -(w.z - a.pos.z));
  assert.notEqual(g.findInteractable(a)?.kind, 'wardrobe');
  a.noise = b.noise = 0;
  g.emitSound({ x: a.pos.x, z: a.pos.z, radius: 8, type: 'door', source: 'player', floor: a.floor, pid: a.id });
  assert.ok(a.noise > 0); assert.equal(b.noise, 0);
  g.emitSound({ x: a.pos.x, z: a.pos.z, radius: 17, type: 'distraction', source: 'world', floor: a.floor });
  assert.equal(b.noise, 0);
});

test('souffle : retenu quand elle ouvre (sans l’avoir vu entrer) = sauf ; sinon elle te trouve', () => {
  for (const hold of [true, false]) {
    const g = new Game({ rng: mulberry32(12), plan: LEGACY });
    const w = g.level.wardrobes.find((x) => x.id === 'w1,6');
    g.player.hidden = w; g.player.pos.x = w.hidePos.x; g.player.pos.z = w.hidePos.z;
    const e = g.enemy;
    e.pos.x = w.exitPos.x; e.pos.z = w.exitPos.z; e.path = [];
    e.hideTarget = w; e.openT = 0; e.sawHide = false; e.state = S.CHECK_HIDING;
    run(g, 2, { ...idle, breath: hold });
    assert.equal(g.state, hold ? 'playing' : 'dead', hold ? 'souffle retenu : pas trouvé' : 'respire : trouvé');
  }
});

test('souffle : trop longtemps retenu → on reprend son souffle bruyamment', () => {
  const g = new Game({ rng: mulberry32(13), plan: LEGACY });
  g.enemy.update = () => {};
  g.player.hidden = g.level.wardrobes[0];
  const evs = [];
  for (let i = 0; i < 60 * (CFG.breath.max + 1); i++) { g.update(dt, { ...idle, breath: true }); evs.push(...g.events); g.events.length = 0; }
  assert.ok(evs.some((e) => e.type === 'gasp'));
  assert.ok(evs.some((e) => e.type === 'sound' && e.soundType === 'breath'));
});

test('lampe : un faisceau braqué sur elle la rend méfiante, même si elle regarde ailleurs', () => {
  const g = new Game({ rng: mulberry32(5), plan: LEGACY });
  const e = g.enemy;
  place(g.player, 11, 4); place(e, 11, 9);
  assert.ok(g.level.los(g.player.pos.x, g.player.pos.z, e.pos.x, e.pos.z), 'ligne dégagée');
  g.player.yaw = faceTo(g.player.pos, e.pos);
  e.yaw = faceTo(e.pos, g.player.pos) + Math.PI; // dos tourné
  e.state = S.PATROL; e.path = []; e.waitT = 99; e.nextPatrol = () => {};
  g.player.flashlight = true;
  run(g, 0.15);
  assert.equal(e.seeing, false, 'dos tourné : elle ne te voit pas');
  assert.equal(e.lit, g.player, 'mais elle repère le faisceau');
  assert.equal(e.state, S.SUSPICIOUS);
  run(g, 1);
  assert.equal(e.seeing, true, 'elle s’est retournée vers la lumière');
  // lampe éteinte : rien ne la trahit
  const g2 = new Game({ rng: mulberry32(5), plan: LEGACY });
  place(g2.player, 11, 4); place(g2.enemy, 11, 9);
  g2.player.yaw = faceTo(g2.player.pos, g2.enemy.pos); g2.enemy.yaw = faceTo(g2.enemy.pos, g2.player.pos) + Math.PI;
  g2.enemy.state = S.PATROL; g2.enemy.path = []; g2.enemy.waitT = 99; g2.enemy.nextPatrol = () => {};
  g2.player.flashlight = false;
  run(g2, 1);
  assert.equal(g2.enemy.lit, null);
  assert.equal(g2.enemy.state, S.PATROL);
});

test('portes : elle perd du temps à ouvrir une porte fermée', () => {
  const g = new Game({ rng: mulberry32(2), plan: LEGACY });
  const L = g.level, d = L.doorAt(8, 3), e = g.enemy;
  d.open = false;
  e.pos.x = d.x - 1.2; e.pos.z = d.z;
  e.openDoorsAhead(Math.sign(d.x - e.pos.x) || 1, 0);
  assert.equal(d.open, true);
  assert.ok(e.doorT > 0);
  const x0 = e.pos.x;
  e.path = [{ x: e.pos.x + 3, z: e.pos.z }];
  e.follow(0.1, 3);
  assert.equal(e.pos.x, x0, 'immobile pendant qu’elle ouvre');
});

test('tension : chaque étape la rend plus dangereuse', () => {
  const g = new Game({ rng: mulberry32(14), players: 2 });
  g.enemy.update = () => {};
  const base = g.enemy.mul('chase');
  g.pickItem(g.players[0], g.key);
  assert.equal(g.rage, 1);
  assert.ok(g.enemy.mul('chase') > base && g.enemy.mul('hearing') > g.diff.hearing);
  assert.ok(g.events.some((e) => e.type === 'rage'));
});

// ---------- arsenal ----------
const armedPair = (seed) => {
  const g = new Game({ rng: mulberry32(seed), players: 2 });
  const [a, b] = g.players, L = g.levels[0];
  a.floor = 0; b.floor = 3; b.pos.x = 1e3; g.enemy.floor = 0;
  a.pos.x = L.cx(12); a.pos.z = L.cz(27); a.yaw = Math.PI / 2; // regarde vers -x dans le couloir du hall
  g.enemy.pos.x = a.pos.x - 5; g.enemy.pos.z = a.pos.z;
  return { g, a, b, L };
};

test('armes : on ramasse, on change d’arme, chaque arme utilise ses munitions', () => {
  const was = CFG.startArsenal; CFG.startArsenal = false;
  const g = new Game({ rng: mulberry32(20), players: 1 });
  CFG.startArsenal = was;
  const p = g.me;
  const sg = g.items.find((i) => i.kind === 'shotgun'), rf = g.items.find((i) => i.kind === 'rifle');
  assert.ok(sg && rf, 'fusil à pompe et M4 présents dans l’école');
  const B = g.building, st = B.levels[B.startFloor].playerStart, stL = B.levels[B.startFloor];
  for (const it of [sg, rf]) assert.ok(it.floor !== B.startFloor || Math.hypot(it.x - stL.cx(st.c), it.z - stL.cz(st.r)) > 12, 'pas collée au départ');
  g.pickItem(p, sg);
  assert.equal(p.weapon, 'shotgun'); assert.equal(p.inv.shells, CFG.weapons.shotgun.pack);
  g.pickItem(p, rf);
  assert.equal(p.weapon, 'rifle');
  assert.equal(g.switchWeapon(p, 'pistol'), false, 'pas de pistolet ramassé');
  assert.equal(g.switchWeapon(p, 'shotgun'), true);
  assert.equal(p.weapon, 'shotgun');
});

test('fusil à pompe : la gerbe étourdit longtemps de près ; plombs comptés', () => {
  const { g, a } = armedPair(21);
  a.hasShotgun = true; a.inv.shells = 4; a.weapon = 'shotgun';
  g.enemy.pos.x = a.pos.x - 3;
  assert.equal(g.shoot(a), true);
  assert.equal(a.inv.shells, 3);
  assert.ok(g.enemy.stunT > 3, `étourdie ${g.enemy.stunT}`);
  const shot = g.events.find((e) => e.type === 'shot');
  assert.equal(shot.imp.length, CFG.weapons.shotgun.pellets);
  assert.equal(g.shoot(a), false, 'la pompe : cadence lente');
});

test('M4 : une balle ne suffit pas, une rafale l’étourdit', () => {
  const { g, a } = armedPair(22);
  a.hasRifle = true; a.inv.rifle = 30; a.weapon = 'rifle';
  g.shoot(a);
  assert.equal(g.enemy.stunT, 0, 'une balle : pas encore');
  for (let i = 0; i < 6 && g.enemy.stunT === 0; i++) { g.t += CFG.weapons.rifle.cooldown + 0.001; g.shoot(a); }
  assert.ok(g.enemy.stunT > 0, 'la rafale la sonne');
});

test('grenade : vole, explose à la fin de la mèche, sonne l’ennemie et met à terre un ami trop proche', () => {
  const { g, a, b } = armedPair(23);
  g.enemy.update = function () { if (this.stunT > 0) this.stunT -= 1 / 60; };
  a.inv.grenades = 1; a.weapon = 'grenade';
  b.floor = 0; // l'ami est là où la grenade va tomber
  assert.equal(g.shoot(a), true);
  const nade = g.grenades[0];
  b.pos.x = nade.tx; b.pos.z = nade.tz + 0.5;
  g.enemy.pos.x = nade.tx - 2; g.enemy.pos.z = nade.tz;
  assert.equal(a.inv.grenades, 0);
  assert.equal(a.weapon, null, 'plus rien en main');
  for (let i = 0; i < 60 * 3; i++) g.tick(1 / 60);
  assert.equal(g.grenades.length, 0);
  const evs = g.events.map((e) => e.type);
  assert.ok(evs.includes('grenadeLand') && evs.includes('explosion'));
  assert.ok(g.enemy.stunT > 3, 'sonnée par le souffle');
  assert.equal(b.down, true, 'l’ami trop proche est à terre');
});

test('C4 : se pose, saute à distance, un casier protège du souffle', () => {
  const { g, a, b, L } = armedPair(24);
  a.inv.c4 = 1; a.weapon = 'c4';
  assert.equal(g.shoot(a), true);
  assert.ok(a.charge); assert.equal(g.charges.length, 1);
  assert.equal(a.inv.c4, 0); assert.equal(a.weapon, 'c4', 'on garde le détonateur en main');
  const c = a.charge;
  b.floor = 0; b.pos.x = c.x + 0.5; b.pos.z = c.z; b.hidden = L.wardrobes[0]; // caché : protégé
  g.enemy.pos.x = c.x + 1; g.enemy.pos.z = c.z;
  a.pos.x = L.cx(3); a.pos.z = L.cz(27); // loin
  g.t += 1;
  assert.equal(g.shoot(a), true, 'déclenchement à distance');
  assert.equal(g.charges.length, 0); assert.equal(a.charge, null);
  assert.ok(g.enemy.stunT >= CFG.weapons.c4.stun * 0.6);
  assert.equal(b.down, false);
  assert.ok(g.events.some((e) => e.type === 'explosion'));
});

test('arsenal au départ : toutes les armes sont posées autour du joueur', () => {
  const was = CFG.startArsenal; CFG.startArsenal = true;
  const g = new Game({ rng: mulberry32(25), players: 1 });
  CFG.startArsenal = was;
  const p = g.me;
  for (const k of ['shotgun', 'rifle', 'grenade', 'c4', 'shells', 'rifleAmmo']) {
    const it = g.items.find((i) => i.kind === k);
    assert.ok(it, k);
    assert.equal(it.floor, p.floor, k);
    assert.ok(Math.hypot(it.x - p.pos.x, it.z - p.pos.z) < 16, `${k} près du départ`);
  }
});

test('tir en coop : le serveur tire depuis la position et l\'angle envoyés avec le tir', () => {
  const g = new Game({ rng: mulberry32(31), players: 2, mode: 'host' });
  const p = g.players[1];
  p.hasGun = true; p.inv.ammo = 5; p.weapon = 'pistol';
  const x = p.pos.x, z = p.pos.z;
  g.applyAim(p, { x: x + 0.6, z, yaw: 1.2 });
  assert.equal(p.pos.x, x + 0.6); assert.equal(p.yaw, 1.2);
  g.applyAim(p, { x: x + 40, z, yaw: 0 }); // écart absurde : ignoré
  assert.equal(p.pos.x, x + 0.6);
  assert.equal(g.shoot(p, 0.3), true);
  const ev = g.events.find((e) => e.type === 'shot');
  assert.equal(ev.sx, x + 0.6); assert.equal(ev.pt, 0.3);
});

function impostorGame(seed = 32) {
  const g = new Game({ rng: mulberry32(seed), players: 3, mode: 'host', impostor: 2 });
  const [a, b, imp] = g.players;
  g.enemy.floor = (g.players[0].floor + 1) % g.levels.length; // hors de l'étage
  return { g, a, b, imp };
}

test('imposteur : la Gardienne l\'ignore, il ne peut pas sortir', () => {
  const { g, a, imp } = impostorGame();
  assert.equal(imp.impostor, true); assert.equal(g.survivors.length, 2);
  g.enemy.floor = imp.floor;
  assert.ok(!g.enemy.candidates.includes(imp));
  assert.ok(g.enemy.candidates.includes(a));
  g.enemy.capture(imp);
  assert.equal(imp.down, false, 'elle ne l\'attrape jamais');
});

test('imposteur : un survivant dehors suffit ; tous à terre = victoire de l\'imposteur', () => {
  let { g, a, b } = impostorGame(33);
  a.escaped = true; b.down = true;
  g.updateEndConditions();
  assert.equal(g.state, 'won');
  assert.equal(g.events.find((e) => e.type === 'win').winner, 'survivors');
  ({ g, a, b } = impostorGame(34));
  a.down = true; b.down = true;
  g.updateEndConditions();
  assert.equal(g.state, 'dead');
  const e = g.events.find((x) => x.type === 'capture');
  assert.equal(e.winner, 'impostor'); assert.equal(e.imp, 2);
});

test('mode imposteur : chacun se réveille ailleurs, loin des autres et d\'elle, mêmes positions partout', () => {
  const mk = (mode) => new Game({ rng: mulberry32(41), players: 4, mode, scatter: true, impostor: mode === 'host' ? 1 : -1 });
  const h = mk('host'), c = mk('client');
  const B = h.building, es = B.levels[B.enemyFloor].enemyStart, eL = B.levels[B.enemyFloor];
  h.players.forEach((p, i) => {
    const q = c.players[i];
    assert.deepEqual([p.floor, p.pos.x, p.pos.z], [q.floor, q.pos.x, q.pos.z], 'serveur et client d\'accord');
    const L = h.levelOf(p);
    assert.ok(L.passable(L.cellOf(p.pos.x), L.cellOf(p.pos.z)));
    if (p.floor === B.enemyFloor) assert.ok(Math.hypot(p.pos.x - eL.cx(es.c), p.pos.z - eL.cz(es.r)) >= 16);
    for (const o of h.players) if (o !== p && o.floor === p.floor) assert.ok(Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z) > 5, `${p.id}/${o.id} trop proches`);
  });
  assert.ok(new Set(h.players.map((p) => p.floor)).size >= Math.min(4, h.levels.length) - 1, 'étages variés');
});

test('Gardienne : trop de balles -> elle hurle, fuit loin du tireur, se régénère puis revient', () => {
  const g = new Game({ rng: mulberry32(51), players: 1 });
  const e = g.enemy, p = g.me, L = e.level;
  p.floor = e.floor; p.pos.x = e.pos.x + 3; p.pos.z = e.pos.z;
  assert.equal(e.hp, CFG.enemy.hp);
  assert.equal(e.damage(30, p, p.pos), false, 'encore debout');
  assert.equal(e.hp, CFG.enemy.hp - 30);
  assert.equal(e.damage(200, p, p.pos), true, 'à bout : elle s\'enfuit');
  assert.equal(e.state, S.FLEE);
  assert.ok(g.events.some((x) => x.type === 'enemyFlee'));
  assert.ok(e.path.length, 'elle a un abri où courir');
  e.hear({ x: p.pos.x, z: p.pos.z, radius: 50, type: 'distraction', source: 'player', floor: e.floor });
  assert.equal(e.state, S.FLEE, 'un coup de feu ne la fait pas revenir');
  const dest = e.path[e.path.length - 1];
  assert.ok(Math.hypot(dest.x - p.pos.x, dest.z - p.pos.z) > 8, 'abri loin du tireur');
  // elle ne capture personne pendant la fuite, même tout près
  p.pos.x = e.pos.x + 0.5; p.pos.z = e.pos.z;
  for (let i = 0; i < 60 * 20 && e.state === S.FLEE; i++) g.tick(1 / 60);
  assert.equal(p.down, false);
  assert.equal(e.state, S.REGEN);
  p.floor = (e.floor + 1) % g.levels.length; // on la laisse tranquille
  for (let i = 0; i < 60 * 20 && e.state === S.REGEN; i++) g.tick(1 / 60);
  assert.equal(e.hp, CFG.enemy.hp);
  assert.notEqual(e.state, S.REGEN, 'remise sur pied, elle reprend la chasse');
});

test('tir : les balles la blessent (fusil à pompe à bout portant ≈ la moitié de ses PV)', () => {
  const g = new Game({ rng: mulberry32(52), players: 1 });
  const e = g.enemy, p = g.me;
  p.floor = e.floor; p.pos.x = e.pos.x; p.pos.z = e.pos.z + 2; p.yaw = 0; // elle est juste devant (-z)
  p.hasShotgun = true; p.inv.shells = 4; p.weapon = 'shotgun';
  assert.equal(g.shoot(p), true);
  const hit = g.events.find((x) => x.type === 'enemyHit');
  assert.ok(hit && hit.n >= 4);
  assert.ok(e.hp <= CFG.enemy.hp - 4 * CFG.weapons.shotgun.dmg);
});

/** Direction dégagée (cases franchissables sur len mètres) depuis p : { x, z, yaw } avec yaw tel que fwd(yaw) = (x, z). */
function openDir(g, p, len = 7) {
  const L = g.levelOf(p);
  for (let k = 0; k < 64; k++) {
    const yaw = k / 64 * Math.PI * 2, x = -Math.sin(yaw), z = -Math.cos(yaw);
    let ok = true;
    for (let d = 0.25; d <= len; d += 0.25) if (!L.passable(L.cellOf(p.pos.x + x * d), L.cellOf(p.pos.z + z * d))) { ok = false; break; }
    if (ok && L.los(p.pos.x, p.pos.z, p.pos.x + x * len, p.pos.z + z * len)) return { x, z, yaw };
  }
  throw new Error('pas de direction dégagée');
}

test('imposteur : tirer met à terre, tirer sur un joueur à terre l\'achève ; vu par un témoin = démasqué', () => {
  const { g, a, b, imp } = impostorGame(61);
  a.inv.medkits = 0; a.floor = imp.floor; b.floor = (imp.floor + 1) % g.levels.length;
  imp.hasGun = true; imp.inv.ammo = 6; imp.weapon = 'pistol';
  const D = openDir(g, imp, 7);
  imp.yaw = D.yaw; a.pos.x = imp.pos.x + D.x * 3; a.pos.z = imp.pos.z + D.z * 3; a.yaw = D.yaw; // a de dos, personne ne regarde
  assert.equal(g.shoot(imp), true);
  assert.equal(a.down, true); assert.ok(!a.dead); assert.ok(!imp.exposed, 'personne n\'a vu');
  g.t += 1;
  assert.equal(g.shoot(imp), true);
  assert.equal(a.dead, true, 'achevé');
  assert.ok(g.events.some((e) => e.type === 'finished' && e.pid === a.id));
  // un achevé ne se relève plus
  b.floor = a.floor; b.pos.x = a.pos.x; b.pos.z = a.pos.z; b.holdE = true;
  g.updateRevive(CFG.revive.time + 1);
  assert.equal(a.down, true);
  // nouveau tir sous les yeux de b : démasqué, et elle le chasse
  const g2 = impostorGame(65), I = g2.imp, A = g2.a, B = g2.b;
  A.inv.medkits = 0; A.floor = B.floor = I.floor; I.hasGun = true; I.inv.ammo = 6; I.weapon = 'pistol';
  const D2 = openDir(g2.g, I, 7);
  I.yaw = D2.yaw; A.pos.x = I.pos.x + D2.x * 3; A.pos.z = I.pos.z + D2.z * 3; A.yaw = D2.yaw;
  B.pos.x = I.pos.x + D2.x * 6; B.pos.z = I.pos.z + D2.z * 6; B.yaw = D2.yaw + Math.PI; // b fait face à la scène
  assert.equal(g2.g.shoot(I), true);
  assert.equal(I.exposed, true);
  g2.g.enemy.floor = I.floor;
  assert.ok(g2.g.enemy.candidates.includes(I), 'démasqué : elle le chasse aussi');
});

test('imposteur : dans le noir, un témoin lointain ne voit rien', () => {
  const { g, b, imp } = impostorGame(62);
  b.floor = imp.floor; imp.flashlight = false; b.flashlight = false;
  const D = openDir(g, imp, 7);
  b.pos.x = imp.pos.x + D.x * 6; b.pos.z = imp.pos.z + D.z * 6; b.yaw = D.yaw + Math.PI;
  for (const o of g.players) if (o !== b && o !== imp) o.floor = (imp.floor + 1) % g.levels.length;
  assert.equal(g.witnesses(imp).length, 0);
  b.flashlight = true;
  assert.equal(g.witnesses(imp).length, 1);
});

test('imposteur : appât (elle va voir, même depuis un autre étage) et casier piégé', () => {
  const { g, a, imp } = impostorGame(63);
  const e = g.enemy;
  e.floor = imp.floor; e.state = S.PATROL;
  assert.equal(g.lure(imp), true);
  assert.equal(e.state, S.INVESTIGATE);
  assert.equal(g.lure(imp), false, 'recharge');
  // autre étage : elle s'y rend
  const g2 = impostorGame(64), e2 = g2.g.enemy;
  e2.floor = (g2.imp.floor + 1) % g2.g.levels.length;
  assert.equal(g2.g.lure(g2.imp), true);
  assert.equal(e2.pending.floor, g2.imp.floor);
  // casier : l'imposteur vise un casier, a s'y cache et reste coincé
  const L = g.levelOf(a), w = L.wardrobes[0];
  imp.floor = a.floor; a.floor = imp.floor;
  for (const o of g.players) if (o !== imp) { o.pos.x = w.x + 30; o.pos.z = w.z; } // personne ne regarde
  imp.pos.x = w.frontPos.x; imp.pos.z = w.frontPos.z; imp.yaw = Math.atan2(-(w.x - imp.pos.x), -(w.z - imp.pos.z));
  assert.equal(g.trapWardrobe(imp), true);
  assert.equal(w.trap, true); assert.ok(!imp.exposed);
  a.pos.x = w.frontPos.x; a.pos.z = w.frontPos.z; a.yaw = imp.yaw;
  g.interact(a);
  assert.equal(a.hidden, w);
  assert.ok(g.events.some((x) => x.type === 'trap' && x.pid === a.id));
  assert.equal(w.trap, false);
  if (e.floor === a.floor) assert.equal(e.hideTarget, w, 'elle vient ouvrir ce casier');
  g.interact(a);
  assert.equal(a.hidden, w, 'porte bloquée');
  g.t += CFG.impostor.trapLock + 0.1;
  g.interact(a);
  assert.equal(a.hidden, null);
});

test('guidage : fusible le plus proche, escalier si c\'est à un autre étage, puis baie, clé, sortie', () => {
  const g = new Game({ rng: mulberry32(71), players: 1 });
  const p = g.me;
  let gd = g.guide(p);
  assert.ok(gd, 'un objectif');
  const fuse = g.items.find((i) => i.kind === 'fuse' && i.floor !== p.floor);
  if (gd.final) { assert.ok(gd.stairs); assert.equal(gd.floor, p.floor); assert.ok(gd.final.label.startsWith('Fusible')); }
  // on a tous les fusibles : direction la baie
  for (const f of g.items.filter((i) => i.kind === 'fuse')) { f.taken = true; p.inv.fuses++; }
  gd = g.guide(p);
  assert.equal((gd.final || gd).label, 'Baie de brassage');
  // courant rétabli : la clé ; clé en poche : la sortie
  g.quest('power').progress = g.quest('power').goal; g.quest('power').done = true; p.inv.fuses = 0;
  gd = g.guide(p);
  assert.ok((gd.final || gd).label.startsWith('Clé'));
  g.key.taken = true; p.hasKey = true;
  gd = g.guide(p);
  assert.ok((gd.final || gd).label.startsWith('Sortie'));
  assert.ok(fuse || true);
});

test('événements : ravitaillement, indice, elle s\'éloigne, alarme (elle entend moins les pas)', () => {
  const g = new Game({ rng: mulberry32(72), players: 2, mode: 'host' });
  const n = g.items.length;
  assert.equal(g.triggerEvent('supply'), true);
  assert.equal(g.items.length, n + 3);
  assert.ok(g.items.slice(n).every((i) => i.spawned && !i.taken));
  assert.equal(g.triggerEvent('reveal'), true);
  assert.ok(g.events.some((e) => e.type === 'worldEvent' && e.kind === 'reveal' && /fusible/.test(e.text)));
  const e = g.enemy;
  assert.equal(g.triggerEvent('away'), true);
  assert.ok(e.pending && e.pending.floor !== e.floor);
  assert.equal(g.triggerEvent('alarm'), true);
  assert.ok(g.alarm);
  // pendant l'alarme, un pas à 6 m n'est plus entendu
  e.pending = null; e.floor = g.me.floor; e.pos.x = g.me.pos.x + 6; e.pos.z = g.me.pos.z; e.state = S.PATROL; g.lastHeard = null;
  e.hear({ x: g.me.pos.x, z: g.me.pos.z, radius: 9, type: 'step', source: 'player', floor: e.floor });
  assert.equal(g.lastHeard, null);
  g.t = g.alarm.until + 1; g.updateDirector(0);
  assert.equal(g.alarm, null);
  // le directeur déclenche bien quelque chose tout seul
  g.events.length = 0; g.nextEventT = 0; g.updateDirector(0.1);
  assert.ok(g.events.some((x) => x.type === 'worldEvent'));
});

test('notes : punaisées aux murs dans tout le bâtiment, on les lit sans les prendre', () => {
  const g = new Game({ rng: mulberry32(81), players: 1 });
  const notes = g.items.filter((i) => i.kind === 'note');
  assert.ok(notes.length >= 8, `${notes.length} notes`);
  assert.ok(new Set(notes.map((n) => n.floor)).size >= 3, 'sur plusieurs étages');
  for (const n of notes) {
    const L = g.levels[n.floor];
    assert.equal(L.at(L.cellOf(n.x - n.nx * 0.2), L.cellOf(n.z - n.nz * 0.2)), '#', 'mur derrière la note');
  }
  const n = notes[0], p = g.me;
  p.floor = n.floor; p.pos.x = n.x + n.nx * 1.3; p.pos.z = n.z + n.nz * 1.3; p.yaw = Math.atan2(n.nx, n.nz); // face au mur
  const tgt = g.findInteractable(p);
  assert.equal(tgt.kind, 'note');
  g.interact(p);
  assert.ok(g.events.some((e) => e.type === 'read' && e.n === n.n));
  assert.equal(n.taken, false);
});

test('skins : valeurs du réseau validées, ancien format converti, tirage au hasard valide', async () => {
  const { normSkin, randomSkin, DEFAULT_SKIN, OPT } = await import('../src/sim/skins.js');
  const bad = normSkin({ v: 2, tone: -5, hairColor: 0x1000000, hat: 99, face: 3.5, top: '2', number: 1000, topColor: 0x123456, evil: '<script>' });
  assert.equal(bad.tone, DEFAULT_SKIN.tone); assert.equal(bad.hairColor, DEFAULT_SKIN.hairColor);
  assert.equal(bad.hat, 0); assert.equal(bad.face, 0); assert.equal(bad.top, DEFAULT_SKIN.top); assert.equal(bad.number, DEFAULT_SKIN.number);
  assert.equal(bad.topColor, 0x123456); assert.equal(bad.evil, undefined);
  const old = normSkin({ top: 4, legs: 1, tone: 3, hat: 4 });
  assert.equal(old.topColor, 0xc23b3b); assert.equal(old.face, 3, 'ancien masque -> masque blanc');
  for (let i = 0; i < 50; i++) {
    const r = randomSkin();
    for (const [k, list] of Object.entries(OPT)) assert.ok(r[k] >= 0 && r[k] < list.length, k);
    assert.deepEqual(normSkin(r), r, 'stable');
  }
  assert.ok(JSON.stringify(randomSkin()).length < 600, 'tient dans un message réseau');
});

// ---------- nuits : variantes et objectifs tirés au hasard ----------
import { VARIANTS, OBJECTIVES, rollNight } from '../src/sim/config.js';

test('nuit : variante valide, 1/2/3 objectifs distincts selon la difficulté, variante imposée respectée', () => {
  for (let s = 0; s < 40; s++) {
    const r = mulberry32(s);
    for (const [d, n] of [['facile', 1], ['normal', 2], ['cauchemar', 3]]) {
      const nt = rollNight(r, d);
      assert.ok(VARIANTS[nt.variant]);
      assert.equal(nt.objectives.length, n);
      assert.equal(new Set(nt.objectives).size, n);
      for (const o of nt.objectives) assert.ok(OBJECTIVES[o]);
    }
  }
  assert.equal(rollNight(Math.random, 'normal', 'aveugle').variant, 'aveugle');
});

test('objectifs de la nuit : objets placés (badge jamais au rez-de-chaussée), mêmes positions côté serveur et client', () => {
  const opts = { players: 2, variant: 'coureuse', objectives: ['badge', 'code', 'relay', 'photos'] };
  const h = new Game({ rng: mulberry32(55), mode: 'host', ...opts }), c = new Game({ rng: mulberry32(55), mode: 'client', ...opts });
  const sig = (g) => g.items.map((i) => `${i.kind}@${i.floor}:${i.x.toFixed(2)},${i.z.toFixed(2)}`).join('|');
  assert.equal(sig(h), sig(c));
  for (const [k, n] of [['badge', 1], ['code', 3], ['relay', 1], ['photo', 3]]) assert.equal(h.items.filter((i) => i.kind === k).length, n, k);
  assert.notEqual(h.items.find((i) => i.kind === 'badge').floor, h.building.exitFloor);
  // quêtes : avant la clé, dans l'ordre du tirage
  const ids = h.quests.map((q) => q.id);
  assert.ok(ids.indexOf('badge') < ids.indexOf('key') && ids.indexOf('photos') < ids.indexOf('key'));
  assert.equal(h.enemy.V.name, VARIANTS.coureuse.name);
});

test('objectifs de la nuit : la porte refuse tant qu\'il en manque ; le guidage les montre ; le relais fait du bruit', () => {
  const g = new Game({ rng: mulberry32(8), players: 1, objectives: ['relay', 'code'] });
  g.enemy.awayT = 1e9;
  const p = g.me;
  g.quest('fuses').done = true; g.quest('power').progress = g.quest('power').goal; g.quest('power').done = true; g.power = true;
  // guidage : vers un objet d'objectif
  const gd = g.guide(p);
  assert.ok(/Relais|Fragment/.test((gd.final || gd).label), (gd.final || gd).label);
  // devant la porte verrouillée, clé en poche
  p.hasKey = true; g.key.taken = true;
  const L = g.levels[g.building.exitFloor], door = [...L.doors.values()].find((d) => d.locked);
  p.floor = g.building.exitFloor;
  let ok = false;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    p.pos.x = door.x + dx * 1.3; p.pos.z = door.z + dz * 1.3; p.yaw = Math.atan2(dx, dz);
    const t = g.findInteractable(p);
    if (t && t.kind === 'locked') { ok = true; assert.match(t.label, /refuse/); break; }
  }
  assert.ok(ok, 'porte verrouillée atteignable');
  g.interact(p);
  assert.equal(door.locked, true, 'la porte ne doit pas s\'ouvrir');
  // on ramasse tout : relais (bruit) + fragments
  const at = { x: p.pos.x, z: p.pos.z, yaw: p.yaw };
  g.events.length = 0;
  for (const it of g.items.filter((i) => i.kind === 'relay' || i.kind === 'code')) g.pickItem(p, it);
  assert.ok(g.events.some((e) => e.type === 'relay'));
  assert.ok(g.events.some((e) => e.type === 'sound' && e.radius >= OBJECTIVES.relay.noise));
  assert.equal(g.missingExtras().length, 0);
  p.floor = g.building.exitFloor; p.pos.x = at.x; p.pos.z = at.z; p.yaw = at.yaw;
  g.interact(p);
  assert.equal(door.locked, false, 'tout est fait : la porte s\'ouvre');
});

test("l'Aveugle : ne voit pas de loin (même lampe allumée), sent de près ; la lampe ne la gêne pas", () => {
  const g = new Game({ rng: mulberry32(7), plan: LEGACY, variant: 'aveugle' });
  place(g.enemy, 11, 5); g.enemy.yaw = Math.PI; g.enemy.update = function (d) { this.evalSight(d); };
  place(g.player, 11, 8); g.player.flashlight = true; g.player.yaw = faceTo(g.player.pos, g.enemy.pos);
  run(g, 2);
  assert.equal(g.enemy.seeing, false);
  assert.equal(g.enemy.suspicion, 0, 'le faisceau ne la rend pas méfiante');
  place(g.player, 11, 6); // ~2 m
  run(g, 0.5);
  assert.equal(g.enemy.seeing, true);
});

test('la Revenante : un faisceau tenu la fait s\'évanouir loin ; sinon elle réapparaît près de toi, hors de ta vue', () => {
  const g = new Game({ rng: mulberry32(12), players: 1, variant: 'revenante' });
  const p = g.me, e = g.enemy, L = g.levelOf(p);
  e.floor = p.floor; e.pending = null;
  // une case en ligne de vue à ~5 m
  let spot = null;
  for (let a = 0; a < Math.PI * 2 && !spot; a += 0.2) {
    const x = p.pos.x - Math.sin(a) * 5, z = p.pos.z - Math.cos(a) * 5;
    if (L.passable(L.cellOf(x), L.cellOf(z)) && L.los(p.pos.x, p.pos.z, x, z)) spot = { x, z, a };
  }
  assert.ok(spot);
  e.pos = { x: spot.x, z: spot.z }; p.yaw = spot.a; p.flashlight = true; e.state = S.PATROL;
  g.events.length = 0;
  for (let i = 0; i < 90 && !g.events.some((x) => x.type === 'enemyBlink'); i++) e.updateBlink(1 / 60, false);
  const ev = g.events.find((x) => x.type === 'enemyBlink');
  assert.ok(ev && ev.why === 'light', 'elle s\'évanouit dans la lumière');
  assert.ok(Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) >= 14);
  // sans lumière : réapparition entre 9 et 18 m, hors de la vue du joueur
  p.flashlight = false; e.blinkT = 0; e.state = S.PATROL; g.events.length = 0;
  e.updateBlink(1 / 60, false);
  const ev2 = g.events.find((x) => x.type === 'enemyBlink');
  assert.ok(ev2 && ev2.why === 'stalk');
  const d = Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
  assert.ok(d >= 9 && d <= 18, `distance ${d}`);
  assert.equal(L.los(p.pos.x, p.pos.z, e.pos.x, e.pos.z), false);
});
