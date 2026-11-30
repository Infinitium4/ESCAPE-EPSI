// Serveur coop de La Gardienne : sert le jeu (dist/index.html) + WebSocket. Il fait tourner la simulation (ennemie, objets, quêtes).
// Lancement :  npm run build && npm run server   (puis http://<ton-ip>:3000 pour tout le monde)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Game } from '../src/sim/game.js';
import { mulberry32 } from '../src/sim/config.js';
import { makeSnapshot } from '../src/sim/netstate.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
const MAX = 4;

export function createServer({ port = PORT, htmlPath = path.join(ROOT, 'dist', 'index.html'), quiet = false } = {}) {
  const log = (...a) => { if (!quiet) console.log(...a); };
  const http_ = http.createServer((req, res) => {
    if (req.url === '/health') { res.end('ok'); return; }
    fs.readFile(htmlPath, (err, buf) => {
      if (err) { res.writeHead(404); res.end('Lance "npm run build" avant "npm run server".'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(buf);
    });
  });
  const wss = new WebSocketServer({ server: http_, maxPayload: 8192 });
  /** @type {{ws:any,id:number,name:string}[]} */
  let lobby = [];
  let game = null, timer = null, seed = 0, diff = 'normal';
  let evBuf = [];
  let snapAcc = 0, endT = 0;
  const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
  const all = (o) => { const s = JSON.stringify(o); for (const c of lobby) if (c.ws.readyState === 1) c.ws.send(s); };
  const lobbyMsg = () => ({ t: 'lobby', players: lobby.map((c) => ({ id: c.id, name: c.name, skin: c.skin })), started: !!game });

  function stop() {
    clearInterval(timer); timer = null; game = null; evBuf = []; endT = 0;
    for (const c of lobby) c.pid = -1;
  }
  function start(d) {
    seed = (Math.random() * 2 ** 31) | 0; diff = d || 'normal';
    game = new Game({ rng: mulberry32(seed), difficulty: diff, players: lobby.length, names: lobby.map((c) => c.name), mode: 'host' });
    lobby.forEach((c, i) => { c.pid = i; send(c.ws, { t: 'start', seed, diff, n: lobby.length, names: lobby.map((x) => x.name), skins: lobby.map((x) => x.skin), you: i }); });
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
        snapAcc = 0;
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
    log(`[partie] ${lobby.length} joueur(s), graine ${seed}, ${diff}`);
  }

  wss.on('connection', (ws) => {
    let me = null;
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.t === 'hello') {
        if (me) return;
        if (game) { send(ws, { t: 'error', msg: 'Une partie est déjà en cours.' }); return; }
        if (lobby.length >= MAX) { send(ws, { t: 'error', msg: 'Salon plein (4 joueurs max).' }); return; }
        const used = new Set(lobby.map((c) => c.id));
        let id = 0; while (used.has(id)) id++;
        me = { ws, id, name: String(m.name || `Élève ${id + 1}`).slice(0, 16), pid: -1, skin: typeof m.skin === 'string' && m.skin.length < 400 ? m.skin : '' };
        lobby.push(me);
        send(ws, { t: 'welcome', id, host: lobby[0].id === id });
        all(lobbyMsg());
        log(`[salon] ${me.name} rejoint (${lobby.length}/${MAX})`);
        return;
      }
      if (!me) return;
      if (m.t === 'skin' && !game) { me.skin = typeof m.skin === 'string' && m.skin.length < 400 ? m.skin : me.skin; all(lobbyMsg()); return; }
      if (m.t === 'start' && !game && lobby[0] === me) { start(m.diff); return; }
      if (!game || me.pid < 0) return;
      const p = game.players[me.pid];
      if (m.t === 'rep') {
        if (![m.x, m.z, m.yaw].every(Number.isFinite)) return;
        game.applyReport(p, m, 1 / 30);
      } else if (m.t === 'act' && game.state === 'playing') {
        if (m.a === 'use') game.interact(p);
        else if (m.a === 'bottle') game.throwBottle(p);
        else if (m.a === 'battery') game.useBattery(p);
        else if (m.a === 'flash') game.toggleFlashlight(p);
        else if (m.a === 'shoot') game.shoot(p);
      }
    });
    ws.on('close', () => {
      if (!me) return;
      lobby = lobby.filter((c) => c !== me);
      log(`[salon] ${me.name} part`);
      if (game) {
        // un joueur déconnecté en pleine partie est retiré de la partie (à terre définitivement)
        const p = game.players[me.pid];
        if (p) { p.down = true; p.escaped = false; p.name += ' (déco)'; game.updateEndConditions(); }
        if (!lobby.length) stop();
        else lobby.forEach((c) => c.ws.readyState === 1 && null);
      } else all(lobbyMsg());
    });
  });

  return new Promise((resolve) => http_.listen(port, () => {
    const addr = http_.address();
    resolve({ port: addr.port, close: () => { stop(); wss.close(); http_.close(); }, get game() { return game; } });
  }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const s = await createServer();
  const ifs = (await import('node:os')).networkInterfaces();
  const ips = Object.values(ifs).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  console.log(`\n  La Gardienne — serveur coop prêt\n  Toi        : http://localhost:${s.port}`);
  for (const ip of ips) console.log(`  Tes amis   : http://${ip}:${s.port}   (même réseau / Tailscale)`);
  console.log('  Hors réseau local : ngrok http ' + s.port + '\n');
}
