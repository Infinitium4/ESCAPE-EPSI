// Couche réseau du client : salon, envoi de la position (30 Hz), réception des instantanés du serveur.
import { Game } from './sim/game.js';
import { mulberry32 } from './sim/config.js';
import { applySnapshot } from './sim/netstate.js';

export class Net {
  constructor(handlers) {
    this.h = handlers; // { onLobby, onStart, onError, onClose, onEvents }
    this.ws = null; this.id = -1; this.host = false; this.game = null; this.repT = 0;
  }

  connect(url, name, skin = '') {
    return new Promise((resolve, reject) => {
      let ws;
      try { ws = new WebSocket(url); } catch (e) { reject(e); return; }
      this.ws = ws;
      const to = setTimeout(() => { reject(new Error('Serveur injoignable')); try { ws.close(); } catch (e) { /* rien */ } }, 6000);
      ws.onopen = () => { clearTimeout(to); ws.send(JSON.stringify({ t: 'hello', name, skin })); };
      ws.onerror = () => { clearTimeout(to); reject(new Error('Connexion impossible')); };
      ws.onclose = () => { this.h.onClose?.(); };
      ws.onmessage = (ev) => {
        let m; try { m = JSON.parse(ev.data); } catch { return; }
        if (m.t === 'welcome') { this.id = m.id; this.host = m.host; resolve(this); }
        else if (m.t === 'lobby') this.h.onLobby?.(m);
        else if (m.t === 'error') this.h.onError?.(m.msg);
        else if (m.t === 'start') {
          const g = new Game({ rng: mulberry32(m.seed), difficulty: m.diff, players: m.n, names: m.names, mode: 'client' });
          g.me = g.players[m.you];
          (m.skins || []).forEach((sk, i) => { if (g.players[i]) g.players[i].skin = sk; });
          this.game = g; this.you = m.you;
          this.h.onStart?.(g, m);
        } else if (m.t === 'snap' && this.game) {
          applySnapshot(this.game, m.s);
          this.pushEvents(m.ev);
        }
      };
    });
  }

  pushEvents(evs) {
    const g = this.game, me = g.me.id;
    for (const e of evs) {
      // nos propres pas / changements d'étage sont déjà simulés localement
      if (e.pid === me && (e.type === 'playerStep' || e.type === 'floor' || e.type === 'sound')) continue;
      if (e.type === 'msg') { if (e.pid === me) g.me.message = { text: e.text, t: g.t }; continue; }
      g.events.push(e);
    }
  }

  setSkin(skin) { this.send({ t: 'skin', skin }); }
  start(diff) { this.send({ t: 'start', diff }); }
  act(a) { this.send({ t: 'act', a }); }
  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }

  /** À appeler à chaque image : envoie notre position environ 30 fois par seconde. */
  report(dt) {
    const g = this.game; if (!g) return;
    this.repT += dt;
    if (this.repT < 1 / 30) return;
    this.repT = 0;
    const p = g.me;
    this.send({ t: 'rep', x: p.pos.x, z: p.pos.z, yaw: p.yaw, floor: p.floor, fk: p.lastFk, crouch: p.crouching ? 1 : 0, sprint: p.sprinting ? 1 : 0, flashlight: p.flashlight ? 1 : 0, stairY: p.stairY, use: p.holdE ? 1 : 0 });
  }
  close() { try { this.ws?.close(); } catch (e) { /* rien */ } }
}
