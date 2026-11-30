// Sérialisation de l'état d'une partie pour le réseau (serveur -> clients).
// Le serveur envoie ~20 instantanés/s ; les clients sont des miroirs qui ne simulent que leur propre déplacement.
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const WL = [null, 'pistol', 'shotgun', 'rifle', 'grenade', 'c4']; // arme en main <-> index

export function makeSnapshot(g) {
  const e = g.enemy;
  return {
    gt: r2(g.t), st: g.state, rg: g.rage, pw: g.power, ob: g.objective,
    q: g.quests.map((q) => [q.progress, q.done ? 1 : 0]),
    it: g.items.filter((i) => i.taken).map((i) => i.id),
    // objets lâchés par un joueur à terre : leur position a changé depuis le début de partie
    mv: g.items.filter((i) => i.moved).map((i) => [i.id, i.floor, r2(i.x), r2(i.z)]),
    ch: g.charges.map((c) => [c.id, c.floor, r2(c.x), r2(c.z), c.owner]),
    // objets apparus en cours de partie (ravitaillement) et alarme en cours
    ad: g.items.filter((i) => i.spawned).map((i) => [i.id, i.kind, i.floor, r2(i.x), r2(i.z)]),
    al: g.alarm ? [g.alarm.floor, r2(g.alarm.x), r2(g.alarm.z), r2(g.alarm.until - g.t)] : 0,
    dr: g.levels.map((L) => [...L.doors.values()].map((d) => (d.open ? 1 : 0) | (d.locked ? 2 : 0))),
    en: { f: e.floor, x: r2(e.pos.x), z: r2(e.pos.z), y: r3(e.yaw), s: e.state, su: r2(e.suspicion), sg: e.seeing ? 1 : 0, sp: r2(e.speedNow), pe: e.pending ? 1 : 0, hp: Math.round(e.hp) },
    ps: g.players.map((p) => ({
      x: r2(p.pos.x), z: r2(p.pos.z), y: r3(p.yaw), f: p.floor, sy: r2(p.stairY),
      d: p.dead ? 2 : p.down ? 1 : 0, h: p.hidden ? p.hidden.id : -1, fl: p.flashlight ? 1 : 0, ba: r3(p.battery),
      c: p.crouching ? 1 : 0, sr: p.sprinting ? 1 : 0, k: p.hasKey ? 1 : 0, rv: r2(p.reviveT), es: p.escaped ? 1 : 0, ex: p.exposed ? 1 : 0, gn: p.gone ? 1 : 0, br: r2(p.breath), hb: p.holdingBreath ? 1 : 0,
      iv: [p.inv.bottles, p.inv.batteries, p.inv.medkits, p.inv.fuses, p.inv.ammo, p.inv.shells, p.inv.rifle, p.inv.grenades, p.inv.c4],
      g: (p.hasGun ? 1 : 0) | (p.hasShotgun ? 2 : 0) | (p.hasRifle ? 4 : 0), w: Math.max(0, WL.indexOf(p.weapon)), vx: r2(p.vel.x), vz: r2(p.vel.z),
    })),
  };
}

/** Applique un instantané à un Game en mode client. Le joueur local garde sa propre position (prédiction côté client). */
export function applySnapshot(g, s) {
  g.t = s.gt; g.state = s.st; g.rage = s.rg | 0; g.power = !!s.pw; g.objective = s.ob;
  s.q.forEach((v, i) => { if (g.quests[i]) { g.quests[i].progress = v[0]; g.quests[i].done = !!v[1]; } });
  // charges de C4 posées (objets stables d'un instantané à l'autre)
  const prev = new Map(g.charges.map((c) => [c.id, c]));
  g.charges = (s.ch || []).map(([id, f, x, z, owner]) => Object.assign(prev.get(id) || { id }, { floor: f, x, z, owner }));
  for (const [id, kind, floor, x, z] of s.ad || []) if (!g.items[id]) g.items[id] = { id, kind, floor, x, z, room: '', taken: false, moved: true, spawned: true };
  g.alarm = s.al ? { floor: s.al[0], x: s.al[1], z: s.al[2], until: g.t + s.al[3] } : null;
  const taken = new Set(s.it);
  for (const it of g.items) it.taken = taken.has(it.id);
  for (const [id, f, x, z] of s.mv || []) { const it = g.items[id]; if (it) { it.floor = f; it.x = x; it.z = z; it.moved = true; } }
  s.dr.forEach((arr, f) => {
    let i = 0;
    for (const d of g.levels[f].doors.values()) { const v = arr[i++] | 0; d.open = !!(v & 1); d.locked = !!(v & 2); }
  });
  const e = g.enemy, E = s.en;
  e.floor = E.f; e.pos.x = E.x; e.pos.z = E.z; e.yaw = E.y; e.state = E.s; e.suspicion = E.su; e.seeing = !!E.sg; e.speedNow = E.sp; e.hp = E.hp ?? e.hp;
  s.ps.forEach((v, i) => {
    const p = g.players[i];
    if (!p) return;
    const mine = p === g.me;
    if (v.gn && !p.gone) { p.gone = true; p.name += ' (déco)'; }
    p.breath = v.br ?? p.breath; p.holdingBreath = !!v.hb;
    p.down = !!v.d; p.dead = v.d === 2; p.battery = v.ba; p.hasKey = !!v.k; p.reviveT = v.rv; p.escaped = !!v.es; if (v.ex) p.exposed = true;
    [p.inv.bottles, p.inv.batteries, p.inv.medkits, p.inv.fuses, p.inv.ammo, p.inv.shells = 0, p.inv.rifle = 0, p.inv.grenades = 0, p.inv.c4 = 0] = v.iv;
    p.hasGun = !!(v.g & 1); p.hasShotgun = !!(v.g & 2); p.hasRifle = !!(v.g & 4); p.weapon = WL[v.w] || null;
    p.charge = g.charges.find((c) => c.owner === p.id) || null;
    const wasHidden = p.hidden ? p.hidden.id : -1;
    p.hidden = v.h >= 0 ? g.levels[v.f].wardrobes.find((w) => w.id === v.h) || null : null;
    if (mine) {
      if (v.fl === 0 && p.flashlight && v.ba <= 0) p.flashlight = false;
      if (p.down) p.flashlight = false;
      // le serveur nous déplace seulement quand on se cache / sort d'une armoire, ou en cas d'écart important (téléportation)
      if (wasHidden !== v.h || Math.hypot(v.x - p.pos.x, v.z - p.pos.z) > 4 || v.f !== p.floor) {
        if (v.f === p.floor || wasHidden !== v.h) { if (wasHidden === v.h) g.corrections = (g.corrections || 0) + 1; p.pos.x = v.x; p.pos.z = v.z; p.yaw = v.y; p.floor = v.f; }
      }
    } else {
      p.pos.x = v.x; p.pos.z = v.z; p.yaw = v.y; p.floor = v.f; p.stairY = v.sy;
      p.flashlight = !!v.fl; p.crouching = !!v.c; p.sprinting = !!v.sr; p.vel.x = v.vx; p.vel.z = v.vz;
    }
  });
}
