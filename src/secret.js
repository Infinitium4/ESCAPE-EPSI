// Menu caché. Il s'ouvre en tapant un code au clavier (n'importe où : menu, pause, en jeu).
// Le code n'est pas écrit en clair : on ne garde que son empreinte (FNV-1a 32 bits) et sa longueur.
// Presque tout est local. En ligne, les armes et les balles infinies passent par le serveur, qui revérifie le code ;
// invincible, invisible, figer et lampe infinie ne marchent qu'en solo (c'est le serveur qui décide).
import { SECRET_LEN, isSecret } from './sim/secretKey.js';

export function installSecret(ctx) {
  const state = { infAmmo: false, god: false, invis: false, freeze: false, noclip: false, stamina: false, battery: false, speed: 1, esp: false, bright: false };
  let buf = '', code = '', infSent = null, unlocked = false, panel = null, hud = null, open = false;
  const base = ctx.lights.map((l) => l.intensity), baseFog = ctx.fog?.density ?? 0;

  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.key.length !== 1) return;
    buf = (buf + e.key.toLowerCase()).slice(-32);
    if (buf.length >= SECRET_LEN && isSecret(buf.slice(-SECRET_LEN))) { code = buf.slice(-SECRET_LEN); buf = ''; unlocked = true; toggle(); }
  }, true);

  function toggle() {
    if (!unlocked) return;
    if (!panel) build();
    open = !open;
    panel.style.display = open ? 'block' : 'none';
    if (open) { document.exitPointerLock?.(); refresh(); } else ctx.onClose();
  }

  const SPEEDS = [1, 1.5, 2, 3];
  const ITEMS = [
    ['infAmmo', 'Balles infinies'],
    ['god', 'Invincible (solo)'],
    ['invis', 'Invisible pour elle (solo)'],
    ['freeze', 'La figer (solo)'],
    ['noclip', 'Traverser les murs'],
    ['stamina', 'Endurance infinie'],
    ['battery', 'Lampe infinie'],
    ['speed', 'Vitesse'],
    ['esp', 'Savoir où elle est'],
    ['bright', 'Tout éclairer'],
  ];
  const ACTIONS = [
    ['Donne-moi toutes les armes', giveAll],
    ['Aller à la sortie', toExit],
    ['Fermer', toggle],
  ];

  function build() {
    panel = document.createElement('div');
    panel.style.cssText = 'position:fixed;right:16px;top:16px;z-index:10000;display:none;min-width:260px;max-width:calc(100vw - 32px);font:13px/1.4 monospace;color:#ddd;background:rgba(8,8,10,.92);border:1px solid #444;padding:10px 12px;user-select:none';
    const btn = (label, fn) => { const b = document.createElement('button'); b.style.cssText = 'display:block;width:100%;text-align:left;margin:3px 0;padding:5px 8px;font:inherit;color:inherit;background:#1a1a1e;border:1px solid #333;cursor:pointer'; b.onclick = fn; b.textContent = label; panel.append(b); return b; };
    for (const [k, label] of ITEMS) {
      const b = btn('', () => { if (k === 'speed') state.speed = SPEEDS[(SPEEDS.indexOf(state.speed) + 1) % SPEEDS.length]; else state[k] = !state[k]; apply(); refresh(); });
      b.dataset.k = k; b.dataset.label = label;
    }
    for (const [label, fn] of ACTIONS) btn(label, fn);
    document.body.append(panel);
    hud = document.createElement('div');
    hud.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:9998;display:none;font:13px/1.3 monospace;color:#f66;background:rgba(0,0,0,.6);padding:3px 8px;pointer-events:none';
    document.body.append(hud);
  }

  function refresh() {
    for (const b of panel.querySelectorAll('button[data-k]')) {
      const k = b.dataset.k, v = state[k];
      b.textContent = `${b.dataset.label} : ${k === 'speed' ? `x${v}` : v ? 'OUI' : 'non'}`;
      b.style.borderColor = (k === 'speed' ? v !== 1 : v) ? '#7c3' : '#333';
    }
  }

  function apply() {
    ctx.lights.forEach((l, i) => { l.intensity = state.bright ? base[i] * 9 : base[i]; });
    if (ctx.fog) ctx.fog.density = state.bright ? baseFog * 0.25 : baseFog;
  }

  function giveAll() {
    const g = ctx.game(); if (!g?.me) return;
    const net = ctx.net();
    if (net) net.send({ t: 'adm', k: code, a: 'give' }); // en ligne : c'est le serveur qui gère l'inventaire
    else g.giveAll(g.me);
  }

  function toExit() {
    const g = ctx.game(); if (!g?.me) return;
    const ex = g.exitSpot(); if (!ex) return;
    const p = g.me, from = p.floor;
    p.hidden = null; p.pos.x = ex.x; p.pos.z = ex.z; p.vel.x = p.vel.z = 0;
    if (ex.floor !== from) { p.floor = ex.floor; p.stairY = 0; p.stairProgress = 0; g.events.push({ type: 'floor', pid: p.id, floor: p.floor, from }); }
    toggle();
  }

  const DIRS = ['devant', 'devant-gauche', 'à gauche', 'derrière-gauche', 'derrière', 'derrière-droite', 'à droite', 'devant-droite'];
  return {
    // appelée à chaque image
    frame(g, camYaw) {
      if (!unlocked || !g) return;
      g.cheat = state;
      if (g.me) {
        const net = ctx.net();
        if (!net) g.me.infAmmo = state.infAmmo;
        else if (infSent?.g !== g || infSent.on !== state.infAmmo) { net.send({ t: 'adm', k: code, a: 'inf', on: state.infAmmo }); infSent = { g, on: state.infAmmo }; }
      }
      if (!hud) return;
      const e = g.enemy, p = g.me;
      if (!state.esp || !e || !p) { hud.style.display = 'none'; return; }
      const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z;
      let a = Math.atan2(-dx, -dz) - camYaw; a = ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const dir = DIRS[Math.round(a / (Math.PI / 4)) % 8];
      const where = e.floor === p.floor ? `${Math.hypot(dx, dz).toFixed(0)} m, ${dir}` : `étage ${e.floor} (toi : ${p.floor})`;
      hud.textContent = `elle : ${where} · ${e.state}`;
      hud.style.display = 'block';
    },
    isOpen: () => open,
  };
}
