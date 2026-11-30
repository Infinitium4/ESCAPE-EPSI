// Serveur coop de La Gardienne : sert le jeu (dist/index.html) + WebSocket. Il fait tourner la simulation (ennemie, objets, quêtes).
// Lancement :  npm run build && npm run server   (puis http://<ton-ip>:3000 pour tout le monde)
// Variables d'environnement : PORT (3000), HOST (0.0.0.0), ACCESS_CODE (facultatif : les joueurs ouvrent http://…/?code=XXX)
import http from 'node:http';
import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Game } from '../src/sim/game.js';
import { mulberry32, CFG, rollNight, VARIANTS } from '../src/sim/config.js';
import { makeSnapshot } from '../src/sim/netstate.js';
import { normSkin } from '../src/sim/skins.js';
import { isSecret } from '../src/sim/secretKey.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const MAX = 4;
const MSG_PER_S = 150; // au-delà, les messages d'un client sont ignorés (le client normal en envoie ~35/s)

/** La page (5 Mo, tout en un) est lue une fois et servie depuis la mémoire. Les versions brotli / gzip sont calculées
 *  en arrière-plan (quelques secondes de CPU, une seule fois) : en attendant, la page part non compressée. */
function loadPage(htmlPath, log) {
  let raw;
  try { raw = fs.readFileSync(htmlPath); } catch { return null; }
  const page = { raw, gz: null, br: null, etag: `"${crypto.createHash('sha1').update(raw).digest('base64url').slice(0, 20)}"` };
  zlib.gzip(raw, { level: 9 }, (e, b) => { if (!e) page.gz = b; });
  zlib.brotliCompress(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 10, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }, (e, b) => {
    if (e) return;
    page.br = b;
    log(`[http] page : ${(raw.length / 1e6).toFixed(1)} Mo, ${(b.length / 1e6).toFixed(1)} Mo en brotli`);
  });
  return page;
}

export function createServer({ port = PORT, host = HOST, htmlPath = path.join(ROOT, 'dist', 'index.html'), quiet = false, accessCode = process.env.ACCESS_CODE || '' } = {}) {
  const log = (...a) => { if (!quiet) console.log(new Date().toISOString(), ...a); };
  let page = loadPage(htmlPath, log);
  const http_ = http.createServer((req, res) => {
    const url = (req.url || '/').split('?')[0];
    if (url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, players: lobby.length, playing: !!game }));
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return; }
    if (url !== '/' && url !== '/index.html') { res.writeHead(url === '/favicon.ico' ? 204 : 404); res.end(); return; }
    if (!page) page = loadPage(htmlPath, log); // build fait après le lancement du serveur
    if (!page) { res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Lance "npm run build" avant "npm run server".'); return; }
    const headers = {
      'Content-Type': 'text/html; charset=utf-8', ETag: page.etag, Vary: 'Accept-Encoding',
      'Cache-Control': 'no-cache', // revalidation par ETag : 304 sans retélécharger les 5 Mo, mais une nouvelle version passe tout de suite
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    };
    if (req.headers['if-none-match'] === page.etag) { res.writeHead(304, headers); res.end(); return; }
    const ae = String(req.headers['accept-encoding'] || '');
    const [body, enc] = page.br && /\bbr\b/.test(ae) ? [page.br, 'br'] : page.gz && /\bgzip\b/.test(ae) ? [page.gz, 'gzip'] : [page.raw, null];
    if (enc) headers['Content-Encoding'] = enc;
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  // compression des messages (les instantanés JSON se compressent ~5x) ; niveau rapide, petits messages non compressés
  const wss = new WebSocketServer({
    server: http_, maxPayload: 8192,
    perMessageDeflate: { zlibDeflateOptions: { level: 3 }, threshold: 512, concurrencyLimit: 8 },
  });
  // connexions mortes (Wi-Fi coupé, onglet tué, proxy) : ping toutes les 15 s, coupure sans réponse
  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.alive === false) { ws.terminate(); continue; }
      ws.alive = false; ws.ping();
    }
  }, 15000);
  /** @type {{ws:any,id:number,name:string}[]} */
  let lobby = [];
  let game = null, timer = null, seed = 0, diff = 'normal', imp = -1;
  let evBuf = [];
  let snapAcc = 0, endT = 0;
  const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
  const all = (o) => { const s = JSON.stringify(o); for (const c of lobby) if (c.ws.readyState === 1) c.ws.send(s); };
  const lobbyMsg = () => ({ t: 'lobby', players: lobby.map((c) => ({ id: c.id, name: c.name, skin: c.skin })), started: !!game });

  function stop() {
    clearInterval(timer); timer = null; game = null; evBuf = []; endT = 0;
    for (const c of lobby) c.pid = -1;
  }
  function start(d, impMode, variant) {
    seed = (Math.random() * 2 ** 31) | 0; diff = d || 'normal';
    const night = rollNight(Math.random, diff, variant); // variante de l'ennemie + objectifs de la nuit
    // imposteur tiré au sort côté serveur (Math.random, pas la graine partagée : les clients ne peuvent pas le deviner)
    imp = impMode && lobby.length >= CFG.impostor.minPlayers ? Math.floor(Math.random() * lobby.length) : -1;
    const skins = lobby.map((c) => c.skin), scatter = imp >= 0; // mode imposteur : chacun se réveille ailleurs dans l'école
    game = new Game({ rng: mulberry32(seed), difficulty: diff, players: lobby.length, names: lobby.map((c) => c.name), mode: 'host', impostor: imp, scatter, skins, variant: night.variant, objectives: night.objectives });
    // chacun n'apprend que son propre rôle
    lobby.forEach((c, i) => { c.pid = i; send(c.ws, { t: 'start', seed, diff, n: lobby.length, names: lobby.map((x) => x.name), you: i, skins, sc: scatter ? 1 : 0, imp: imp >= 0 ? 1 : 0, role: imp < 0 ? '' : i === imp ? 'impostor' : 'survivor', va: night.variant, ob: night.objectives }); });
    let last = process.hrtime.bigint();
    timer = setInterval(() => {
      const now = process.hrtime.bigint();
      const dt = Math.min(0.1, Number(now - last) / 1e9);
      last = now;
      if (game.state === 'playing') {
        // pas fixe 1/60 pour une simulation stable
        let acc = dt;
        const STEP = 1 / 60;
        while (acc > 1e-6) { const s = Math.min(STEP, acc); game.tick(s); acc -= s; }
      }
      evBuf.push(...game.events); game.events.length = 0;
      snapAcc += dt;
      if (snapAcc >= 0.05) {
        snapAcc = Math.min(snapAcc - 0.05, 0.05); // garde le reste : 20 instantanés/s réguliers
        const slim = evBuf.map((e) => (e.type === 'door' ? { ...e, door: { id: e.door.id, x: e.door.x, z: e.door.z } } : e));
        all({ t: 'snap', s: makeSnapshot(game), ev: slim });
        evBuf = [];
      }
      // partie finie : retour au salon après quelques secondes
      if (game && game.state !== 'playing') {
        endT += dt;
        if (endT > 8) { stop(); all(lobbyMsg()); }
      }
    }, 1000 / 60);
    log(`[partie] ${lobby.length} joueur(s), graine ${seed}, ${diff}, ${night.variant} [${night.objectives.join(', ')}]${imp >= 0 ? ', mode imposteur' : ''}`);
  }

  wss.on('connection', (ws) => {
    let me = null, rateT = 0, rateN = 0;
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('message', (raw) => {
      const now = Date.now();
      if (now - rateT > 1000) { rateT = now; rateN = 0; }
      if (++rateN > MSG_PER_S) { if (rateN > MSG_PER_S * 5) ws.terminate(); return; }
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (m.t === 'hello') {
        if (me) return;
        if (accessCode && m.code !== accessCode) { send(ws, { t: 'error', msg: 'Code d\'accès invalide : ouvre le lien complet donné par l\'hôte (…/?code=…).' }); return; }
        if (game) { send(ws, { t: 'error', msg: 'Une partie est déjà en cours.' }); return; }
        if (lobby.length >= MAX) { send(ws, { t: 'error', msg: 'Salon plein (4 joueurs max).' }); return; }
        const used = new Set(lobby.map((c) => c.id));
        let id = 0; while (used.has(id)) id++;
        me = { ws, id, name: String(m.name || `Élève ${id + 1}`).slice(0, 16), pid: -1, skin: normSkin(m.skin, id) };
        lobby.push(me);
        send(ws, { t: 'welcome', id, host: lobby[0].id === id });
        all(lobbyMsg());
        log(`[salon] ${me.name} rejoint (${lobby.length}/${MAX})`);
        return;
      }
      if (!me) return;
      if (m.t === 'start' && !game && lobby[0] === me) { start(m.diff, !!m.imp, VARIANTS[m.va] ? m.va : 'hasard'); return; }
      if (!game || me.pid < 0) return;
      const p = game.players[me.pid];
      if (m.t === 'rep') {
        if (![m.x, m.z, m.yaw].every(Number.isFinite) || !Number.isInteger(m.floor)) return;
        game.applyReport(p, m, 1 / 30);
      } else if (m.t === 'act' && game.state === 'playing') {
        if (m.a === 'use') game.interact(p);
        else if (m.a === 'bottle') game.throwBottle(p);
        else if (m.a === 'battery') game.useBattery(p);
        else if (m.a === 'flash') game.toggleFlashlight(p);
        else if (m.a === 'shoot') { game.applyAim(p, m); game.shoot(p, Number(m.pt) || 0); }
        else if (m.a === 'lure' || m.a === 'trap') { // capacités de l'imposteur : réponse privée
          game.applyAim(p, m);
          const ok = m.a === 'lure' ? game.lure(p) : game.trapWardrobe(p);
          const I = CFG.impostor;
          send(ws, { t: 'ab', a: m.a, ok, cd: m.a === 'lure' ? I.lureCooldown : I.trapCooldown });
        }
        else if (m.a === 'switch' && typeof m.w === 'string') game.switchWeapon(p, m.w);
      } else if (m.t === 'adm' && isSecret(m.k)) { // menu caché : seulement avec le bon code
        if (m.a === 'give') game.giveAll(p);
        else if (m.a === 'inf') p.infAmmo = !!m.on;
        log(`[menu] ${me.name} : ${m.a}${m.a === 'inf' ? (m.on ? ' oui' : ' non') : ''}`);
      }
    });
    ws.on('close', () => {
      if (!me) return;
      lobby = lobby.filter((c) => c !== me);
      log(`[salon] ${me.name} part`);
      if (game) {
        // un joueur déconnecté en pleine partie est retiré de la partie (à terre définitivement)
        game.removePlayer(game.players[me.pid]);
        if (!lobby.length) stop();
      } else all(lobbyMsg());
    });
  });

  return new Promise((resolve) => http_.listen(port, host, () => {
    const addr = http_.address();
    const close = () => {
      clearInterval(beat); stop();
      for (const ws of wss.clients) ws.close(1001, 'Serveur arrêté');
      wss.close(); http_.close();
    };
    resolve({ port: addr.port, close, get game() { return game; } });
  }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const s = await createServer();
  // arrêt propre (docker stop, systemctl stop, Ctrl+C) : les joueurs voient « connexion perdue » au lieu d'un gel
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { console.log(`\n${sig} : arrêt du serveur`); s.close(); setTimeout(() => process.exit(0), 300).unref(); });
  const ifs = (await import('node:os')).networkInterfaces();
  const ips = Object.values(ifs).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  const q = process.env.ACCESS_CODE ? `/?code=${encodeURIComponent(process.env.ACCESS_CODE)}` : '';
  console.log(`\n  La Gardienne — serveur coop prêt\n  Toi        : http://localhost:${s.port}${q}`);
  for (const ip of ips) console.log(`  Tes amis   : http://${ip}:${s.port}${q}   (même réseau / Tailscale / IP publique de la VM)`);
}
