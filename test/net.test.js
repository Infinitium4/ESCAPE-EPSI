import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server/server.js';
import { Net } from '../src/net.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await wait(20); } return false; };

test('réseau : 2 clients, salon → partie → déplacements répliqués, objet ramassé, étage changé', async () => {
  const srv = await createServer({ port: 0, quiet: true });
  const url = `ws://127.0.0.1:${srv.port}`;
  const lobbies = [];
  const mk = (name) => new Net({ onLobby: (m) => lobbies.push(m), onStart: () => {}, onError: (e) => { throw new Error(e); } });
  const A = mk(), B = mk();
  await A.connect(url, 'Alice'); await B.connect(url, 'Bob');
  assert.equal(A.host, true); assert.equal(B.host, false);
  assert.ok(await until(() => lobbies.some((l) => l.players.length === 2)));
  A.start('normal');
  assert.ok(await until(() => A.game && B.game), 'la partie démarre pour les deux');
  assert.equal(A.game.players.length, 2);
  assert.equal(B.game.me.id, 1);

  // Bob se déplace ; Alice le voit
  const gb = B.game, pb = gb.me;
  pb.pos.x += 3; pb.pos.z += 0.2; pb.yaw = 1.0;
  const bx = pb.pos.x;
  for (let i = 0; i < 6; i++) { B.report(0.04); await wait(25); }
  assert.ok(await until(() => Math.abs(A.game.players[1].pos.x - bx) < 0.05), 'position de Bob répliquée chez Alice');

  // Bob ramasse un objet proche (le serveur est autorité)
  const sg = srv.game;
  const it = sg.items.find((i) => i.kind === 'battery' && i.floor === sg.players[1].floor) || sg.items.find((i) => i.kind === 'bottle' && i.floor === 0) || sg.items.find((i) => i.floor === 0 && i.kind !== 'key');
  assert.ok(it, 'un objet au rez-de-chaussée');
  pb.pos.x = it.x - 0.8; pb.pos.z = it.z; pb.yaw = -Math.PI / 2; pb.floor = it.floor;
  const sb = sg.players[1];
  sb.inv.bottles = 0; sb.inv.batteries = 0; sb.inv.medkits = 0; // pas plein
  B.report(1); await wait(80);
  B.act('use');
  assert.ok(await until(() => B.game.items[it.id].taken && A.game.items[it.id].taken), 'objet ramassé répliqué chez les deux');

  // clé / étage : Bob monte l'escalier côté client, le serveur suit
  const L0 = sg.levels[0];
  const fl = L0.flights.find((f) => f.up);
  pb.floor = 0;
  pb.lastFk = fl.key;
  const to = sg.building.partner(0, fl);
  pb.floor = to.floor; pb.pos.x = to.flight.landing.x; pb.pos.z = to.flight.landing.z;
  B.report(1); await wait(100);
  assert.ok(await until(() => sg.players[1].floor === to.floor), 'le serveur applique le changement d’étage');
  assert.ok(await until(() => A.game.players[1].floor === to.floor));

  A.close(); B.close(); srv.close();
});
