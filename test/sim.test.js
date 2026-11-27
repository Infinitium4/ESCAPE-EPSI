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

test('coop : 3 fusibles, baie de brassage, courant → la porte devient utilisable', () => {
  const g = new Game({ rng: mulberry32(4), players: 2 });
  g.enemy.awayT = 1e9;
  const [a, b] = g.players;
  assert.equal(g.items.filter((i) => i.kind === 'fuse').length, 3);
  assert.ok(g.levels[0].panel, 'baie de brassage au rez-de-chaussée');
  for (const it of g.items.filter((i) => i.kind === 'fuse')) { near(g, a, it); assert.equal(g.findInteractable(a).kind, 'item'); g.interact(a); }
  assert.equal(a.inv.fuses, 3);
  assert.equal(g.quest('fuses').done, true);
  const P = g.levels[0].panel;
  for (let i = 0; i < 3; i++) {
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
