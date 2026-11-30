// Couche réseau du client : salon, envoi de la position (30 Hz), réception des instantanés du serveur.
import { Game } from './sim/game.js';
import { mulberry32 } from './sim/config.js';
import { applySnapshot } from './sim/netstate.js';

export class Net {
  constructor(handlers) {
    this.h = handlers; // { onLobby, onStart, onError, onClose, onEvents }
    this.ws = null; this.id = -1; this.host = false; this.game = null; this.repT = 0;
  }

  connect(url, name, skin) {
    return new Promise((resolve, reject) => {
      let ws;
      try { ws = new WebSocket(url); } catch (e) { reject(e); return; }
      this.ws = ws;
      const to = setTimeout(() => { reject(new Error('Serveur injoignable')); try { ws.close(); } catch (e) { /* rien */ } }, 6000);
      ws.onopen = () => { clearTimeout(to); // code d'accès éventuel du serveur : transmis dans le lien partagé (…/?code=XXX)
        const code = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('code') || undefined : undefined;
        ws.send(JSON.stringify({ t: 'hello', name, skin, code })); };
      ws.onerror = () => { clearTimeout(to); reject(new Error('Connexion impossible')); };
      ws.onclose = () => { this.h.onClose?.(); };
      ws.onmessage = (ev) => {
        let m; try { m = JSON.parse(ev.data); } catch { return; }
        if (m.t === 'welcome') { this.id = m.id; this.host = m.host; resolve(this); }
        else if (m.t === 'lobby') this.h.onLobby?.(m);
        else if (m.t === 'error') this.h.onError?.(m.msg);
        else if (m.t === 'start') {
          const g = new Game({ rng: mulberry32(m.seed), difficulty: m.diff, players: m.n, names: m.names, mode: 'client', scatter: !!m.sc, skins: m.skins || [], variant: m.va, objectives: m.ob || [] });
          g.me = g.players[m.you];
          // mode imposteur : on ne connaît que notre propre rôle
          g.impostorMode = !!m.imp; g.me.impostor = m.role === 'impostor';
          this.game = g; this.you = m.you;
          this.h.onStart?.(g, m);
        } else if (m.t === 'ab' && this.game) { // réponse à une capacité d'imposteur : recharge locale
          const k = { lure: 'lureT', trap: 'trapT' }[m.a];
          if (m.ok && k) this.game.me[k] = this.game.t + m.cd;
          else if (!m.ok) this.h.onAbilityFail?.(m.a);
        } else if (m.t === 'snap' && this.game) {
          const now = performance.now(); if (this.lastSnap) { const gap = now - this.lastSnap; this.snapGap = gap; this.snapWorst = Math.max(this.snapWorst || 0, gap); } this.lastSnap = now;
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
      // bouteille lancée (par nous ou un ami) : on l'anime localement, la casse arrive du serveur
      if (e.type === 'throw') g.bottles.push({ sx: e.sx, sz: e.sz, tx: e.tx, tz: e.tz, t: 0, dur: e.dur, floor: e.floor });
      // grenades : animées localement ; l'explosion (et la disparition) arrive du serveur
      if (e.type === 'grenadeThrow') g.grenades.push({ id: e.id, sx: e.sx, sz: e.sz, tx: e.tx, tz: e.tz, t: 0, dur: e.dur, fuse: e.fuse, floor: e.floor });
      if (e.type === 'explosion' && e.id) g.grenades = g.grenades.filter((n) => n.id !== e.id);
      g.events.push(e);
    }
  }

  start(diff, imp, variant) { this.send({ t: 'start', diff, imp: imp ? 1 : 0, va: variant }); }
  act(a, extra) { this.send({ t: 'act', a, ...extra }); }
  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }

  /** À appeler à chaque image : envoie notre position environ 30 fois par seconde. */
  report(dt) {
    const g = this.game; if (!g) return;
    this.repT += dt;
    if (this.repT < 1 / 30) return;
    this.repT = 0;
    const p = g.me;
    this.send({ t: 'rep', x: p.pos.x, z: p.pos.z, yaw: p.yaw, floor: p.floor, fk: p.lastFk, crouch: p.crouching ? 1 : 0, sprint: p.sprinting ? 1 : 0, flashlight: p.flashlight ? 1 : 0, stairY: p.stairY, use: p.holdE ? 1 : 0, breath: p.wantBreath ? 1 : 0 });
  }
  close() { try { this.ws?.close(); } catch (e) { /* rien */ } }
}
