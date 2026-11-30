// Sérialisation de l'état d'une partie pour le réseau (serveur -> clients).
// Le serveur envoie ~20 instantanés/s ; les clients sont des miroirs qui ne simulent que leur propre déplacement.
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

export function makeSnapshot(g) {
  const e = g.enemy;
  return {
    gt: r2(g.t), st: g.state, pw: g.power, ob: g.objective,
    q: g.quests.map((q) => [q.progress, q.done ? 1 : 0]),
    it: g.items.filter((i) => i.taken).map((i) => i.id),
    dr: g.levels.map((L) => [...L.doors.values()].map((d) => (d.open ? 1 : 0) | (d.locked ? 2 : 0))),
    en: { f: e.floor, x: r2(e.pos.x), z: r2(e.pos.z), y: r3(e.yaw), s: e.state, su: r2(e.suspicion), sg: e.seeing ? 1 : 0, sp: r2(e.speedNow), pe: e.pending ? 1 : 0, sn: e.stunT > 0 ? 1 : 0 },
    ps: g.players.map((p) => ({
      x: r2(p.pos.x), z: r2(p.pos.z), y: r3(p.yaw), f: p.floor, sy: r2(p.stairY),
      d: p.down ? 1 : 0, h: p.hidden ? p.hidden.id : -1, fl: p.flashlight ? 1 : 0, ba: r3(p.battery),
      c: p.crouching ? 1 : 0, sr: p.sprinting ? 1 : 0, k: p.hasKey ? 1 : 0, rv: r2(p.reviveT), es: p.escaped ? 1 : 0,
      iv: [p.inv.bottles, p.inv.batteries, p.inv.medkits, p.inv.fuses, p.inv.ammo], g: p.hasGun ? 1 : 0, vx: r2(p.vel.x), vz: r2(p.vel.z),
    })),
  };
}

/** Applique un instantané à un Game en mode client. Le joueur local garde sa propre position (prédiction côté client). */
export function applySnapshot(g, s) {
  g.t = s.gt; g.state = s.st; g.power = !!s.pw; g.objective = s.ob;
  s.q.forEach((v, i) => { if (g.quests[i]) { g.quests[i].progress = v[0]; g.quests[i].done = !!v[1]; } });
  const taken = new Set(s.it);
  for (const it of g.items) it.taken = taken.has(it.id);
  s.dr.forEach((arr, f) => {
    let i = 0;
    for (const d of g.levels[f].doors.values()) { const v = arr[i++] | 0; d.open = !!(v & 1); d.locked = !!(v & 2); }
  });
  const e = g.enemy, E = s.en;
  e.floor = E.f; e.pos.x = E.x; e.pos.z = E.z; e.yaw = E.y; e.state = E.s; e.suspicion = E.su; e.seeing = !!E.sg; e.speedNow = E.sp; e.stunT = E.sn ? 1 : 0;
  s.ps.forEach((v, i) => {
    const p = g.players[i];
    if (!p) return;
    const mine = p === g.me;
    p.down = !!v.d; p.battery = v.ba; p.hasKey = !!v.k; p.reviveT = v.rv; p.escaped = !!v.es;
    [p.inv.bottles, p.inv.batteries, p.inv.medkits, p.inv.fuses, p.inv.ammo] = v.iv; p.hasGun = !!v.g;
    const wasHidden = p.hidden ? p.hidden.id : -1;
    p.hidden = v.h >= 0 ? g.levels[v.f].wardrobes.find((w) => w.id === v.h) || null : null;
    if (mine) {
      if (v.fl === 0 && p.flashlight && v.ba <= 0) p.flashlight = false;
      if (p.down) p.flashlight = false;
      // le serveur nous déplace seulement quand on se cache / sort d'une armoire, ou en cas d'écart important (téléportation)
      if (wasHidden !== v.h || Math.hypot(v.x - p.pos.x, v.z - p.pos.z) > 4 || v.f !== p.floor) {
        if (v.f === p.floor || wasHidden !== v.h) { p.pos.x = v.x; p.pos.z = v.z; p.yaw = v.y; p.floor = v.f; }
      }
    } else {
      p.pos.x = v.x; p.pos.z = v.z; p.yaw = v.y; p.floor = v.f; p.stairY = v.sy;
      p.flashlight = !!v.fl; p.crouching = !!v.c; p.sprinting = !!v.sr; p.vel.x = v.vx; p.vel.z = v.vz;
    }
  });
}
