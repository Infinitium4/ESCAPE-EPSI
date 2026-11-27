import test from 'node:test';
import assert from 'node:assert/strict';
import { Level, CS } from '../src/sim/level.js';
import { Game } from '../src/sim/game.js';
import { S } from '../src/sim/enemy.js';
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
  const g = new Game({ rng: mulberry32(3) });
  const L = g.level;
  assert.ok(L.findPath(g.player.pos, L.keyCell), 'clé injoignable');
  assert.equal(L.findPath(g.player.pos, { x: L.cx(11), z: L.cz(14) }), null, 'la sortie doit être fermée sans clé');
  L.doorAt(11, 13).locked = false; L.doorAt(12, 13).locked = false;
  assert.ok(L.findPath(g.player.pos, { x: L.cx(11), z: L.cz(14) }));
});

test('parcours complet : clé -> porte -> sortie (ennemie neutralisée)', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const g = new Game({ rng: mulberry32(seed) });
    g.enemy.update = () => {};
    const L = g.level;
    let goal = L.keyCell, phase = 'key';
    for (let i = 0; i < 60 * 180 && g.state === 'playing'; i++) {
      const p = g.player;
      const path = L.findPath(p.pos, goal) || [];
      const n = path[0] || goal;
      const yaw = faceTo(p.pos, n);
      const tgt = g.findInteractable();
      if (phase === 'key' && Math.hypot(p.pos.x - goal.x, p.pos.z - goal.z) < 1.6) {
        p.yaw = faceTo(p.pos, goal); g.interact();
        if (p.hasKey) { phase = 'door'; goal = { x: L.cx(11), z: L.cz(12) }; }
        continue;
      }
      if (phase === 'door' && Math.hypot(p.pos.x - goal.x, p.pos.z - goal.z) < 0.5) {
        p.yaw = faceTo(p.pos, { x: L.cx(11), z: L.cz(13) });
        g.interact();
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
  const g = new Game({ rng: mulberry32(7) });
  place(g.enemy, 11, 5); g.enemy.yaw = Math.PI; // regarde au sud
  place(g.player, 11, 8);
  g.enemy.state = S.PATROL;
  run(g, 1.5);
  assert.equal(g.enemy.state, S.CHASE, 'doit être en poursuite');
  run(g, 6);
  assert.equal(g.state, 'dead');
});

test("pas de vision à travers un mur / une porte fermée", () => {
  const g = new Game({ rng: mulberry32(7) });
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
  const g = new Game({ rng: mulberry32(9) });
  place(g.enemy, 11, 7); g.enemy.state = S.PATROL; g.enemy.path = [];
  place(g.player, 19, 11);
  g.emitSound({ x: g.level.cx(11), z: g.level.cz(2), radius: 14, type: 'distraction', source: 'world' });
  assert.equal(g.enemy.state, S.INVESTIGATE);
  const before = g.enemy.pos.z;
  run(g, 2);
  assert.ok(g.enemy.pos.z < before - 1, 'doit se rapprocher du bruit');
  const g2 = new Game({ rng: mulberry32(9) });
  place(g2.enemy, 11, 7); g2.enemy.state = S.PATROL;
  g2.emitSound({ x: g2.level.cx(19), z: g2.level.cz(12), radius: 5.5, type: 'step', source: 'player' });
  assert.equal(g2.enemy.state, S.PATROL, 'trop loin pour entendre');
});

test('les murs étouffent le son', () => {
  const g = new Game({ rng: mulberry32(9) });
  place(g.enemy, 5, 3);
  // même distance, mais 2 murs (porte fermée + mur) -> portée réduite
  g.emitSound({ x: g.level.cx(11), z: g.level.cz(3), radius: 8, type: 'step', source: 'player' });
  assert.notEqual(g.enemy.state, S.INVESTIGATE);
});

test('cachette : se cacher hors de sa vue = sauf ; se cacher sous ses yeux = armoire fouillée', () => {
  // 1. caché sans être vu : elle patrouille, pas de CHECK_HIDING direct
  let g = new Game({ rng: mulberry32(11) });
  const w = g.level.wardrobes.find((x) => x.id === 'w1,6');
  place(g.enemy, 19, 11); g.enemy.update = function (d) { this.evalSight(d); };
  g.player.pos.x = w.exitPos.x; g.player.pos.z = w.exitPos.z;
  g.player.yaw = faceTo(g.player.pos, w);
  assert.equal(g.findInteractable().kind, 'wardrobe');
  g.interact();
  assert.equal(g.player.hidden, w);
  assert.notEqual(g.enemy.state, S.CHECK_HIDING);
  // 2. vue en train de se cacher
  g = new Game({ rng: mulberry32(11) });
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
    const g = new Game({ rng });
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
  const g = new Game({ rng: mulberry32(5) });
  place(g.player, 11, 4); g.player.yaw = Math.PI; // vers le sud, dans le hall
  place(g.enemy, 11, 11); g.enemy.state = S.PATROL; g.enemy.path = [];
  assert.equal(g.player.bottles, 2);
  g.throwBottle();
  assert.equal(g.player.bottles, 1);
  g.enemy.update = function (d) { this.evalSight(d); };
  run(g, 1.5);
  assert.equal(g.enemy.state, S.INVESTIGATE);
});

test('événements : les sons gardent le type "sound", les portes ont toujours leur objet (régression)', () => {
  const g = new Game({ rng: mulberry32(2) });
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
  const g = new Game({ rng: mulberry32(2) });
  g.enemy.update = () => {};
  const d = g.level.doorAt(8, 3); d.open = true;
  place(g.player, 7, 3); g.player.pos.x = d.x - 0.9; g.player.yaw = -Math.PI / 2;
  g.player.pos.x = d.x - 1.2; // devant la porte, mais l'ennemie est dans l'encadrement
  g.enemy.pos.x = d.x; g.enemy.pos.z = d.z;
  g.interact();
  assert.equal(d.open, true);
});
