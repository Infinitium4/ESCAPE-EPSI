// Audio 100 % procédural (WebAudio) : aucun fichier à charger.
// - son spatialisé HRTF + réverbération de couloir (convolution)
// - occlusion : les murs et les étages étouffent les sons (filtre passe-bas + volume)
// - nappe de tension dynamique, battements de cœur, respiration, sons lointains aléatoires
// - bruits d'objets / de quêtes / de coéquipiers
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.volume = 0.8;
    this.tension = 0;
    this.nextBeat = 0;
    this.nextAmbient = 0;
    this.nextHum = 6;
    this.nextBreath = 0;
    this.muffle = 0; // 0 = normal, 1 = caché / à terre
  }

  /** À appeler depuis un geste utilisateur (clic). */
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain(); this.master.gain.value = this.volume;
    // filtre global (étouffe tout quand on est caché dans un casier ou à terre)
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 20000; this.lp.Q.value = 0.4;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 6;
    this.master.connect(this.lp); this.lp.connect(comp); comp.connect(ctx.destination);

    // bruit blanc réutilisable
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this.buildReverb();
    this.buildAmbience();
    this.buildTensionBed();
    this.buildEnemyVoice();
    this.nextAmbient = ctx.currentTime + 8 + Math.random() * 8;
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  noiseSrc(loop = false) {
    const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = loop; return s;
  }

  // ---------- réverbération : réponse impulsionnelle générée (couloir carrelé, ~2,3 s) ----------
  buildReverb() {
    const ctx = this.ctx, sr = ctx.sampleRate, len = Math.floor(sr * 2.3);
    const ir = ctx.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let lpState = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        lpState += (Math.random() * 2 - 1 - lpState) * (0.55 - 0.45 * t); // la queue devient plus sourde
        d[i] = lpState * Math.pow(1 - t, 2.6) * (i < sr * 0.012 ? i / (sr * 0.012) : 1);
      }
    }
    this.verb = ctx.createConvolver(); this.verb.buffer = ir;
    this.verbIn = ctx.createGain(); this.verbIn.gain.value = 1;
    const wet = ctx.createGain(); wet.gain.value = 0.5;
    this.verbIn.connect(this.verb); this.verb.connect(wet); wet.connect(this.master);
  }

  buildAmbience() {
    const ctx = this.ctx;
    const g = ctx.createGain(); g.gain.value = 0.05; g.connect(this.master);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 140; lp.connect(g);
    for (const f of [41, 43.5, 61]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(lp); o.start();
    }
    // vent dans les murs
    const w = this.noiseSrc(true);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 380; bp.Q.value = 0.7;
    const wg = ctx.createGain(); wg.gain.value = 0.02;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.11;
    const lg = ctx.createGain(); lg.gain.value = 0.015; lfo.connect(lg); lg.connect(wg.gain); lfo.start();
    w.connect(bp); bp.connect(wg); wg.connect(this.master); w.start();
    // ronflement électrique d'un bâtiment sous tension partielle (ventilation / transfo)
    const hum = ctx.createOscillator(); hum.type = 'sine'; hum.frequency.value = 100;
    this.humGain = ctx.createGain(); this.humGain.gain.value = 0.004;
    hum.connect(this.humGain); this.humGain.connect(this.master); hum.start();
  }

  /** Nappe musicale réactive : intervalle dissonant dont la brillance et le volume suivent la tension. */
  buildTensionBed() {
    const ctx = this.ctx;
    this.bedGain = ctx.createGain(); this.bedGain.gain.value = 0;
    this.bedLp = ctx.createBiquadFilter(); this.bedLp.type = 'lowpass'; this.bedLp.frequency.value = 200; this.bedLp.Q.value = 2;
    for (const [f, type] of [[55, 'sawtooth'], [58.3, 'sawtooth'], [82.4, 'triangle']]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.connect(this.bedLp); o.start();
    }
    this.bedLp.connect(this.bedGain); this.bedGain.connect(this.master);
    // stridence aiguë qui apparaît en poursuite
    this.shriek = ctx.createGain(); this.shriek.gain.value = 0;
    for (const f of [1760, 1865]) { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(this.shriek); o.start(); }
    this.shriek.connect(this.master);
  }

  buildEnemyVoice() {
    // respiration rauque continue, spatialisée sur l'ennemie, avec filtre d'occlusion
    const ctx = this.ctx;
    this.voicePanner = this.makePanner();
    this.voiceOcc = ctx.createBiquadFilter(); this.voiceOcc.type = 'lowpass'; this.voiceOcc.frequency.value = 12000;
    this.voiceOcc.connect(this.voicePanner);
    const n = this.noiseSrc(true);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 2.2;
    this.voiceGain = ctx.createGain(); this.voiceGain.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.45;
    const lg = ctx.createGain(); lg.gain.value = 0.5; lfo.connect(lg);
    this.breath = ctx.createGain(); this.breath.gain.value = 0.5; lg.connect(this.breath.gain); lfo.start();
    n.connect(bp); bp.connect(this.breath); this.breath.connect(this.voiceGain); this.voiceGain.connect(this.voiceOcc);
    n.start();
  }

  makePanner() {
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
    p.refDistance = 1.5; p.maxDistance = 60; p.rolloffFactor = 1.6;
    p.connect(this.master);
    const send = this.ctx.createGain(); send.gain.value = 0.45; // départ de réverbération
    p.connect(send); send.connect(this.verbIn);
    return p;
  }
  /**
   * Point d'entrée d'un son 3D. occ = nombre de murs (ou 2+ si étage différent) entre la source et nous :
   * chaque obstacle coupe les aigus et baisse le volume.
   */
  pannerAt(x, z, y = 1.2, occ = 0) {
    const p = this.makePanner();
    p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z;
    if (!occ) return p;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.value = Math.max(220, 3200 * Math.pow(0.5, occ)); f.Q.value = 0.5;
    const g = this.ctx.createGain(); g.gain.value = Math.pow(0.62, occ);
    f.connect(g); g.connect(p);
    return f;
  }

  /** Met à jour l'écouteur, la voix de l'ennemie, la nappe de tension, les sons aléatoires. */
  update(cam, enemy, dist, state, x = {}) {
    if (!this.ctx) return;
    const L = this.ctx.listener, t = this.ctx.currentTime;
    const f = { x: -Math.sin(cam.yaw), z: -Math.cos(cam.yaw) };
    if (L.positionX) {
      L.positionX.value = cam.x; L.positionY.value = 1.6; L.positionZ.value = cam.z;
      L.forwardX.value = f.x; L.forwardY.value = 0; L.forwardZ.value = f.z;
      L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    }
    const occ = x.occ || 0;
    if (this.voicePanner) {
      this.voicePanner.positionX.value = enemy.pos.x; this.voicePanner.positionY.value = 1.6; this.voicePanner.positionZ.value = enemy.pos.z;
      const same = x.sameFloor !== false;
      const near = same ? Math.max(0, 1 - dist / 14) : Math.max(0, 1 - (x.hdist ?? 40) / 20) * 0.35;
      const chase = same && state === 'poursuite' ? 1 : 0;
      this.voiceGain.gain.setTargetAtTime((0.1 + near * 0.5 + chase * 0.3) * Math.pow(0.7, occ), t, 0.2);
      this.voiceOcc.frequency.setTargetAtTime(Math.max(300, 9000 * Math.pow(0.45, occ)), t, 0.15);
    }
    // la berceuse : elle fredonne pendant sa ronde (on l'entend venir) ; elle se tait quand elle te voit
    {
      const same = x.sameFloor !== false;
      if (same && dist < 24 && !['poursuite', 'fuite', 'se soigne', 'capture'].includes(state) && t >= this.nextHum) { this.hum(); this.nextHum = t + 10 + Math.random() * 9; }
      if (state === 'poursuite') this.nextHum = Math.max(this.nextHum, t + 6);
    }
    // état du joueur : étouffement quand il est caché / à terre
    const mTarget = x.down ? 1 : x.hidden ? 0.75 : 0;
    this.muffle += (mTarget - this.muffle) * 0.08;
    this.lp.frequency.setTargetAtTime(20000 - this.muffle * 19000 + 400, t, 0.1);
    // tension -> nappe + battements de cœur
    const alive = x.sameFloor !== false;
    const target = alive ? (state === 'poursuite' ? 1 : Math.max(0, 1 - dist / 9) * 0.8) : 0;
    this.tension += (target - this.tension) * 0.03;
    const tn = this.tension;
    this.bedGain.gain.setTargetAtTime(tn * 0.07, t, 0.4);
    this.bedLp.frequency.setTargetAtTime(160 + tn * 900, t, 0.4);
    this.shriek.gain.setTargetAtTime(state === 'poursuite' && alive ? 0.012 : 0, t, 0.3);
    this.humGain.gain.setTargetAtTime(x.power ? 0.012 : 0.004, t, 1);
    if ((tn > 0.12 || x.down) && t >= this.nextBeat) {
      this.heartbeat(0.25 + Math.max(tn, x.down ? 0.7 : 0) * 0.5);
      this.nextBeat = t + 1.1 - Math.max(tn, x.down ? 0.5 : 0) * 0.55;
    }
    // essoufflement
    if (x.exhausted && t >= this.nextBreath) { this.pant(); this.nextBreath = t + 0.85; }
    // petits bruits lointains aléatoires : l'école n'est jamais silencieuse
    if (t >= this.nextAmbient) {
      this.ambientEvent(cam);
      this.nextAmbient = t + (tn > 0.3 ? 20 : 9) + Math.random() * 22;
    }
  }

  // --- briques de synthèse ---
  env(node, t, a, d, peak) {
    node.gain.cancelScheduledValues(t);
    node.gain.setValueAtTime(0.0001, t);
    node.gain.exponentialRampToValueAtTime(peak, t + a);
    node.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  burst(dest, { freq = 400, q = 1, type = 'lowpass', dur = 0.1, vol = 0.3, at = 0 }) {
    const ctx = this.ctx, t = ctx.currentTime + at;
    const s = this.noiseSrc(); const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); this.env(g, t, 0.005, dur, vol);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t, Math.random() * 1.5, dur + 0.05);
  }
  tone(dest, { f0 = 200, f1 = null, type = 'sine', dur = 0.2, vol = 0.2, at = 0, attack = 0.005 }) {
    const ctx = this.ctx, t = ctx.currentTime + at;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain(); this.env(g, t, attack, dur, vol);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + attack + 0.05);
  }

  heartbeat(vol) {
    const d = this.master;
    this.tone(d, { f0: 70, f1: 38, dur: 0.16, vol: vol * 0.9 });
    this.tone(d, { f0: 62, f1: 34, dur: 0.18, vol: vol * 0.6, at: 0.2 });
  }
  breathe() { if (this.ctx) this.burst(this.master, { freq: 500, q: 0.7, type: 'bandpass', dur: 0.6, vol: 0.05 }); }
  pant() { this.burst(this.master, { freq: 900, q: 0.9, type: 'bandpass', dur: 0.32, vol: 0.09 }); }

  // --- ambiance aléatoire (positionnée autour du joueur, étouffée par la distance) ---
  ambientEvent(cam) {
    const a = Math.random() * Math.PI * 2, r = 14 + Math.random() * 18;
    const x = cam.x + Math.cos(a) * r, z = cam.z + Math.sin(a) * r;
    const d = this.pannerAt(x, z, 1.4, 2);
    switch (Math.floor(Math.random() * 6)) {
      case 0: // claquement de porte
        this.tone(d, { f0: 110, f1: 40, dur: 0.25, vol: 0.9 }); this.burst(d, { freq: 600, dur: 0.18, vol: 0.7 }); break;
      case 1: // plancher / charpente qui craque
        this.tone(d, { f0: 60, f1: 130, type: 'sawtooth', dur: 1.1, vol: 0.18, attack: 0.3 }); this.burst(d, { freq: 800, q: 6, type: 'bandpass', dur: 0.9, vol: 0.2 }); break;
      case 2: // tuyaux qui cognent
        for (let i = 0; i < 3; i++) { this.tone(d, { f0: 140 - i * 12, f1: 90, dur: 0.12, vol: 0.5, at: i * 0.34 }); this.burst(d, { freq: 1500, q: 5, type: 'bandpass', dur: 0.08, vol: 0.2, at: i * 0.34 }); }
        break;
      case 3: // souffle dans une cage d'escalier
        this.burst(d, { freq: 500, q: 1.2, type: 'bandpass', dur: 2.2, vol: 0.5 }); break;
      case 4: // néon qui grésille
        for (let i = 0; i < 8; i++) this.burst(d, { freq: 6000, q: 1, type: 'highpass', dur: 0.03, vol: 0.12, at: i * (0.05 + Math.random() * 0.12) });
        break;
      default: // objet qui tombe
        this.tone(d, { f0: 260, f1: 90, dur: 0.14, vol: 0.5 }); this.burst(d, { freq: 2500, type: 'highpass', dur: 0.2, vol: 0.3, at: 0.05 });
        for (let i = 0; i < 3; i++) this.burst(d, { freq: 1800, type: 'bandpass', q: 3, dur: 0.04, vol: 0.2, at: 0.3 + i * (0.16 - i * 0.04) });
    }
  }

  // --- effets ---
  step(mode, surface = 'floor') { // pas du joueur (non spatial)
    if (!this.ctx) return;
    const v = mode === 'sprint' ? 0.16 : mode === 'crouch' ? 0.03 : 0.08;
    if (surface === 'stairs') { // marches : creux et plus sourd
      this.burst(this.master, { freq: 260, dur: 0.12, vol: v * 1.1 });
      this.tone(this.master, { f0: 150, f1: 70, dur: 0.14, vol: v * 1.2 });
      return;
    }
    this.burst(this.master, { freq: mode === 'sprint' ? 700 : 420, dur: mode === 'sprint' ? 0.09 : 0.07, vol: v });
    this.tone(this.master, { f0: 90, f1: 50, dur: 0.07, vol: v * 0.8 });
    if (mode !== 'crouch') this.burst(this.master, { freq: 5000, type: 'highpass', dur: 0.03, vol: v * 0.25, at: 0.02 }); // chuintement du lino
  }
  /** Pas d'un coéquipier : spatialisé, étouffé par les murs / les étages. */
  stepAt(x, z, mode, occ = 0) {
    if (!this.ctx) return;
    const d = this.pannerAt(x, z, 0.1, occ);
    const v = mode === 'sprint' ? 0.5 : mode === 'crouch' ? 0.12 : 0.3;
    this.burst(d, { freq: mode === 'sprint' ? 700 : 420, dur: 0.08, vol: v * 0.5 });
    this.tone(d, { f0: 90, f1: 50, dur: 0.08, vol: v });
  }
  enemyStep(x, z, run, occ = 0) {
    if (!this.ctx) return;
    const p = this.pannerAt(x, z, 0.1, occ);
    const v = run ? 0.9 : 0.6;
    this.burst(p, { freq: 300, dur: 0.12, vol: v * 0.5 });
    this.tone(p, { f0: 80, f1: 40, dur: 0.12, vol: v });
  }
  door(x, z, open, spatial = true, occ = 0) {
    if (!this.ctx) return;
    const d = spatial && x !== undefined ? this.pannerAt(x, z, 1.2, occ) : this.master;
    if (open) {
      this.tone(d, { f0: 95, f1: 190, type: 'sawtooth', dur: 0.55, vol: 0.05, attack: 0.1 });
      this.burst(d, { freq: 900, q: 4, type: 'bandpass', dur: 0.5, vol: 0.06, at: 0.02 });
    } else {
      this.tone(d, { f0: 120, f1: 45, dur: 0.18, vol: 0.5 });
      this.burst(d, { freq: 500, dur: 0.14, vol: 0.35 });
    }
  }
  glass(x, z, occ = 0) {
    if (!this.ctx) return;
    const d = this.pannerAt(x, z, 0.3, occ);
    this.burst(d, { freq: 3500, type: 'highpass', dur: 0.35, vol: 0.45 });
    for (let i = 0; i < 6; i++) this.tone(d, { f0: 2200 + Math.random() * 3000, dur: 0.12, vol: 0.06, at: i * 0.045 });
  }
  wardrobeCreak(x, z, occ = 0) {
    if (!this.ctx) return;
    const d = this.pannerAt(x, z, 1.2, occ);
    this.tone(d, { f0: 70, f1: 150, type: 'sawtooth', dur: 0.8, vol: 0.07, attack: 0.15 });
    this.burst(d, { freq: 700, q: 5, type: 'bandpass', dur: 0.7, vol: 0.08 });
  }
  pickup(kind = 'key') {
    if (!this.ctx) return;
    const M = this.master;
    switch (kind) {
      case 'fuse': // verre + petit claquement électrique
        this.tone(M, { f0: 1200, dur: 0.12, vol: 0.1 }); this.tone(M, { f0: 1800, dur: 0.18, vol: 0.08, at: 0.05 }); this.burst(M, { freq: 4000, type: 'highpass', dur: 0.04, vol: 0.2, at: 0.1 }); break;
      case 'usb': this.burst(M, { freq: 3000, type: 'highpass', dur: 0.03, vol: 0.3 }); this.tone(M, { f0: 1500, dur: 0.1, vol: 0.1, at: 0.05 }); this.tone(M, { f0: 2000, dur: 0.15, vol: 0.1, at: 0.12 }); break;
      case 'battery': this.tone(M, { f0: 200, f1: 120, dur: 0.12, vol: 0.3 }); this.burst(M, { freq: 1800, q: 4, type: 'bandpass', dur: 0.06, vol: 0.2 }); break;
      case 'bottle': this.tone(M, { f0: 2400, dur: 0.18, vol: 0.1 }); this.tone(M, { f0: 3100, dur: 0.14, vol: 0.06, at: 0.04 }); break;
      case 'medkit': this.burst(M, { freq: 1600, q: 1, type: 'bandpass', dur: 0.25, vol: 0.2 }); this.tone(M, { f0: 520, dur: 0.2, vol: 0.1, at: 0.15 }); this.tone(M, { f0: 780, dur: 0.3, vol: 0.1, at: 0.25 }); break;
      default: // trousseau de clés
        this.tone(M, { f0: 880, dur: 0.25, vol: 0.12 }); this.tone(M, { f0: 1320, dur: 0.35, vol: 0.1, at: 0.09 });
        for (let i = 0; i < 4; i++) this.burst(M, { freq: 5000, q: 6, type: 'bandpass', dur: 0.05, vol: 0.12, at: 0.04 * i });
    }
  }
  /** Fusible inséré dans la baie : craquement + montée de tension électrique. */
  fuseIn() {
    if (!this.ctx) return;
    this.burst(this.master, { freq: 3000, type: 'highpass', dur: 0.08, vol: 0.4 });
    this.tone(this.master, { f0: 60, f1: 160, type: 'sawtooth', dur: 0.6, vol: 0.12, attack: 0.05 });
    this.tone(this.master, { f0: 120, f1: 50, dur: 0.15, vol: 0.5, at: 0.05 });
  }
  /** Courant rétabli : relais, ronflement qui monte, néons qui s'allument par à-coups. */
  power() {
    if (!this.ctx) return;
    const M = this.master;
    this.tone(M, { f0: 40, f1: 110, type: 'sawtooth', dur: 2.2, vol: 0.2, attack: 0.4 });
    this.tone(M, { f0: 50, f1: 100, dur: 3, vol: 0.2, attack: 1 });
    for (let i = 0; i < 4; i++) { this.tone(M, { f0: 150, f1: 60, dur: 0.1, vol: 0.5, at: 0.3 + i * 0.35 }); this.burst(M, { freq: 2500, type: 'highpass', dur: 0.06, vol: 0.3, at: 0.3 + i * 0.35 }); }
    for (let i = 0; i < 14; i++) this.burst(M, { freq: 7000, type: 'highpass', dur: 0.03, vol: 0.12, at: 1.4 + i * (0.05 + Math.random() * 0.1) });
  }
  questDone() {
    if (!this.ctx) return;
    [523, 659, 784].forEach((f, i) => this.tone(this.master, { f0: f, dur: 0.6, vol: 0.07, at: i * 0.11, attack: 0.03 }));
  }
  unlock() {
    if (!this.ctx) return;
    this.burst(this.master, { freq: 2500, type: 'highpass', dur: 0.05, vol: 0.4 });
    this.burst(this.master, { freq: 2000, type: 'highpass', dur: 0.05, vol: 0.4, at: 0.12 });
    this.tone(this.master, { f0: 160, f1: 70, dur: 0.4, vol: 0.4, at: 0.2 });
  }
  locked() { if (this.ctx) { this.burst(this.master, { freq: 1800, q: 3, type: 'bandpass', dur: 0.05, vol: 0.25 }); this.burst(this.master, { freq: 1800, q: 3, type: 'bandpass', dur: 0.05, vol: 0.25, at: 0.09 }); } }
  click() { if (this.ctx) this.burst(this.master, { freq: 3000, type: 'highpass', dur: 0.02, vol: 0.25 }); }
  whoosh() { if (this.ctx) this.burst(this.master, { freq: 1200, q: 0.8, type: 'bandpass', dur: 0.25, vol: 0.12 }); }
  hideSound() { if (this.ctx) this.burst(this.master, { freq: 300, dur: 0.25, vol: 0.12 }); }
  scare() {
    if (!this.ctx) return;
    this.burst(this.master, { freq: 1800, q: 0.5, type: 'bandpass', dur: 0.9, vol: 0.8 });
    for (const f of [233, 247, 349, 466]) this.tone(this.master, { f0: f, f1: f * 0.9, type: 'sawtooth', dur: 1.1, vol: 0.18, attack: 0.02 });
  }
  /** Détonation à la 1re personne, selon l'arme : pistolet sec, fusil à pompe énorme et grave, M4 claquant et court. */
  gunshot(w = 'pistol') {
    if (!this.ctx) return;
    const m = this.master;
    if (w === 'shotgun') {
      this.burst(m, { freq: 1800, type: 'highpass', dur: 0.16, vol: 1.1 });
      this.burst(m, { freq: 380, dur: 0.45, vol: 1.2 });
      this.tone(m, { f0: 110, f1: 32, dur: 0.5, vol: 1.1 });
      this.burst(this.verbIn, { freq: 900, type: 'bandpass', q: 0.4, dur: 1.0, vol: 0.8 });
      // la pompe, juste après
      this.burst(m, { freq: 2600, q: 4, type: 'bandpass', dur: 0.05, vol: 0.35, at: 0.42 });
      this.burst(m, { freq: 1700, q: 4, type: 'bandpass', dur: 0.06, vol: 0.4, at: 0.6 });
    } else if (w === 'rifle') {
      this.burst(m, { freq: 3200, type: 'highpass', dur: 0.07, vol: 0.85 });
      this.burst(m, { freq: 800, dur: 0.12, vol: 0.7 });
      this.tone(m, { f0: 200, f1: 60, dur: 0.14, vol: 0.6 });
      this.burst(this.verbIn, { freq: 1800, type: 'bandpass', q: 0.5, dur: 0.35, vol: 0.3 });
    } else {
      this.burst(m, { freq: 2500, type: 'highpass', dur: 0.12, vol: 0.9 });
      this.burst(m, { freq: 600, dur: 0.25, vol: 0.9 });
      this.tone(m, { f0: 160, f1: 40, dur: 0.3, vol: 0.9 });
      this.burst(this.verbIn, { freq: 1500, type: 'bandpass', q: 0.5, dur: 0.5, vol: 0.5 });
    }
  }
  gunshotAt(x, z, occ = 0, w = 'pistol') {
    if (!this.ctx) return;
    const d = this.pannerAt(x, z, 1.3, occ), k = w === 'shotgun' ? 1.5 : w === 'rifle' ? 0.8 : 1.2;
    this.burst(d, { freq: 2000, type: 'highpass', dur: 0.12, vol: k });
    this.burst(d, { freq: w === 'shotgun' ? 350 : 500, dur: w === 'rifle' ? 0.15 : 0.3, vol: k });
    this.tone(d, { f0: w === 'shotgun' ? 110 : 150, f1: 40, dur: 0.35, vol: k });
  }
  /** Explosion : souffle, grondement qui roule dans les couloirs, débris. */
  explosion(x, z, occ = 0, near = 1) {
    if (!this.ctx) return;
    const d = this.pannerAt(x, z, 1.0, occ);
    this.burst(d, { freq: 1200, type: 'lowpass', dur: 0.4, vol: 2.2 });
    this.burst(d, { freq: 160, dur: 1.6, vol: 2.4 });
    this.tone(d, { f0: 70, f1: 22, dur: 1.8, vol: 1.6 });
    this.burst(this.verbIn, { freq: 400, type: 'lowpass', dur: 2.5, vol: 1.2 * near });
    this.burst(d, { freq: 3500, type: 'highpass', dur: 0.06, vol: 2.6 }); // claquement de l'onde de choc
    this.tone(d, { f0: 110, f1: 35, type: 'triangle', dur: 0.5, vol: 2.0, attack: 0.002 }); // coup dans la poitrine
    // débris et éclats de verre qui retombent
    for (let i = 0; i < 16; i++) this.burst(d, { freq: 1800 + Math.random() * 4500, q: 3, type: 'bandpass', dur: 0.03 + Math.random() * 0.05, vol: 0.12 + Math.random() * 0.25, at: 0.35 + Math.random() * 1.8 });
  }
  /** Elle hurle de douleur avant de s'enfuir : cri strident et dissonant, audible de loin. */
  scream(x, z, occ = 0) {
    if (!this.ctx) return;
    const d = this.pannerAt(x, z, 1.6, occ);
    for (const det of [0, 37, -23]) {
      this.tone(d, { f0: 620 + det, f1: 1350 + det, type: 'sawtooth', dur: 0.45, vol: 0.32, attack: 0.03 });
      this.tone(d, { f0: 1350 + det, f1: 480 + det, type: 'sawtooth', dur: 1.5, vol: 0.28, at: 0.42, attack: 0.02 });
    }
    this.burst(d, { freq: 2600, q: 2.5, type: 'bandpass', dur: 1.8, vol: 0.9 });
    this.tone(d, { f0: 150, f1: 85, type: 'square', dur: 1.6, vol: 0.18, at: 0.2 });
    this.burst(this.verbIn, { freq: 1800, q: 1.2, type: 'bandpass', dur: 2.2, vol: 0.5 });
  }
  /** Casier piégé : la porte métallique claque et se coince. */
  trapSlam(x, z, occ = 0) {
    if (!this.ctx) return;
    const d = this.pannerAt(x, z, 1.2, occ);
    this.burst(d, { freq: 300, dur: 0.25, vol: 1.6 });
    this.burst(d, { freq: 2200, q: 6, type: 'bandpass', dur: 0.6, vol: 0.5 });
    this.tone(d, { f0: 180, f1: 120, type: 'square', dur: 0.4, vol: 0.25 });
    this.burst(this.verbIn, { freq: 900, dur: 1.2, vol: 0.5 });
  }
  /** Berceuse fredonnée, spatialisée sur elle (passe par la même chaîne que sa respiration : murs, distance). */
  hum() {
    const ctx = this.ctx, t0 = ctx.currentTime + 0.05;
    const mel = [[329.6, 0.7], [392, 0.5], [370, 0.5], [329.6, 0.9], [246.9, 0.6], [293.7, 0.6], [329.6, 1.3]];
    const k = Math.random() < 0.5 ? 1 : 0.943; // parfois un demi-ton plus bas
    let at = 0;
    for (const [f, d] of mel) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(f * k, t0 + at);
      const vib = ctx.createOscillator(); vib.frequency.value = 5 + Math.random(); const vg = ctx.createGain(); vg.gain.value = f * 0.014;
      vib.connect(vg); vg.connect(o.frequency);
      const g = ctx.createGain(); this.env(g, t0 + at, 0.14, d, 0.22);
      o.connect(g); g.connect(this.voiceOcc);
      o.start(t0 + at); vib.start(t0 + at); o.stop(t0 + at + d + 0.4); vib.stop(t0 + at + d + 0.4);
      at += d * 0.92;
    }
  }
  /** Apparition qui s'évanouit : coup sec dissonant et chuchotement. */
  ghostSting() {
    if (!this.ctx) return;
    const m = this.master;
    this.tone(m, { f0: 466, f1: 440, type: 'sawtooth', dur: 0.9, vol: 0.12, attack: 0.01 });
    this.tone(m, { f0: 494, f1: 470, type: 'sawtooth', dur: 0.9, vol: 0.1, attack: 0.01 });
    this.burst(m, { freq: 3200, q: 1.5, type: 'bandpass', dur: 1.2, vol: 0.18, at: 0.1 });
    this.burst(this.verbIn, { freq: 900, q: 0.8, type: 'bandpass', dur: 1.6, vol: 0.35 });
  }
  /** Jumpscare : stridence aiguë, coup de grave et souffle saturé, en pleine face. */
  jumpscare() {
    if (!this.ctx) return;
    const m = this.master;
    this.burst(m, { freq: 140, dur: 0.35, vol: 1.6 });
    this.burst(m, { freq: 2400, q: 0.7, type: 'bandpass', dur: 0.8, vol: 1.0 });
    for (const [f, det] of [[880, 0], [932, 6], [1245, -9], [1661, 11]]) this.tone(m, { f0: f + det, f1: f * 0.82, type: 'sawtooth', dur: 0.9, vol: 0.16, attack: 0.004 });
    this.tone(m, { f0: 90, f1: 38, type: 'square', dur: 0.7, vol: 0.3 });
    this.burst(this.verbIn, { freq: 1600, q: 0.8, type: 'bandpass', dur: 1.8, vol: 0.6 });
  }
  /** Chuchotement juste derrière l'oreille (gauche ou droite) : souffles filtrés, syllabes sans sens. */
  whisper(side = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx, pan = ctx.createStereoPanner(); pan.pan.value = side * 0.85;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
    pan.connect(lp); lp.connect(this.master);
    for (let i = 0, at = 0; i < 7; i++) {
      const d = 0.08 + Math.random() * 0.16;
      this.burst(pan, { freq: 1800 + Math.random() * 2600, q: 2.5 + Math.random() * 3, type: 'bandpass', dur: d, vol: 0.22 + Math.random() * 0.12, at });
      at += d + 0.03 + Math.random() * 0.1;
    }
  }
  /** La Revenante se volatilise / réapparaît : aspiration inversée et grésillement. */
  blink(x, z, occ = 0, out = true) {
    if (!this.ctx) return;
    const d = this.pannerAt(x, z, 1.4, occ);
    this.tone(d, { f0: out ? 180 : 60, f1: out ? 50 : 220, type: 'sawtooth', dur: 0.6, vol: 0.2, attack: out ? 0.005 : 0.4 });
    this.burst(d, { freq: 4200, q: 4, type: 'bandpass', dur: 0.5, vol: 0.35 });
    this.burst(this.verbIn, { freq: 700, q: 0.7, type: 'bandpass', dur: 1.2, vol: 0.3 });
  }
  /** Relais de secours réarmé : gros claquement électrique puis bourdonnement. */
  relay(x, z, occ = 0) {
    if (!this.ctx) return;
    const d = this.pannerAt(x, z, 1.2, occ);
    this.burst(d, { freq: 400, dur: 0.18, vol: 1.4 });
    this.burst(d, { freq: 3500, q: 5, type: 'bandpass', dur: 0.4, vol: 0.5, at: 0.05 });
    this.tone(d, { f0: 50, f1: 50, type: 'square', dur: 1.8, vol: 0.12, at: 0.1, attack: 0.05 });
    this.tone(d, { f0: 100, f1: 100, type: 'sawtooth', dur: 1.8, vol: 0.06, at: 0.1, attack: 0.05 });
  }
  /** Survol / clic dans le menu : petit coup sourd (clic) ou frottement à peine audible (survol). */
  menuTick(click) {
    if (!this.ctx) return;
    const m = this.master;
    if (click) { this.tone(m, { f0: 120, f1: 55, dur: 0.18, vol: 0.25 }); this.burst(m, { freq: 900, q: 2, type: 'bandpass', dur: 0.08, vol: 0.12 }); }
    else this.burst(m, { freq: 2400, q: 3, type: 'bandpass', dur: 0.05, vol: 0.05 });
  }
  /** Alarme incendie : sonnerie stridente (plus faible sur un autre étage). */
  alarmBell(k = 1) {
    if (!this.ctx) return;
    this.tone(this.master, { f0: 960, type: 'square', dur: 0.22, vol: 0.05 * k });
    this.tone(this.master, { f0: 780, type: 'square', dur: 0.22, vol: 0.05 * k, at: 0.27 });
  }
  /** Fracas lointain (elle renverse quelque chose à l'autre bout de l'école). */
  distantCrash() {
    if (!this.ctx) return;
    this.burst(this.verbIn, { freq: 500, dur: 1.4, vol: 0.9 });
    this.tone(this.master, { f0: 90, f1: 45, type: 'triangle', dur: 0.8, vol: 0.3 });
    for (let i = 0; i < 5; i++) this.burst(this.verbIn, { freq: 2000 + Math.random() * 2500, q: 3, type: 'bandpass', dur: 0.05, vol: 0.2, at: 0.2 + Math.random() * 0.8 });
  }
  /** Acouphène après une explosion toute proche. */
  ringing(k = 1) {
    if (!this.ctx) return;
    this.tone(this.master, { f0: 3900, f1: 3700, type: 'sine', dur: 3.2 * k + 0.8, vol: 0.035 * k, attack: 0.05 });
  }
  /** Petits bruits mécaniques : changement d'arme, goupille, clic du détonateur, bip du C4. */
  weaponFoley(kind) {
    if (!this.ctx) return;
    const m = this.master;
    if (kind === 'switch') { this.burst(m, { freq: 1400, q: 2, type: 'bandpass', dur: 0.08, vol: 0.25 }); this.burst(m, { freq: 2200, q: 3, type: 'bandpass', dur: 0.05, vol: 0.2, at: 0.12 }); }
    else if (kind === 'pin') { this.tone(m, { f0: 2400, f1: 1800, type: 'triangle', dur: 0.12, vol: 0.12 }); this.burst(m, { freq: 3000, q: 4, type: 'bandpass', dur: 0.04, vol: 0.2, at: 0.05 }); }
    else if (kind === 'clink') { this.tone(m, { f0: 3200, f1: 2600, type: 'triangle', dur: 0.15, vol: 0.1 }); }
    else if (kind === 'beep') { this.tone(m, { f0: 1900, type: 'square', dur: 0.08, vol: 0.06 }); }
    else if (kind === 'plant') { this.burst(m, { freq: 500, dur: 0.12, vol: 0.3 }); this.tone(m, { f0: 1900, type: 'square', dur: 0.06, vol: 0.06, at: 0.2 }); this.tone(m, { f0: 1900, type: 'square', dur: 0.06, vol: 0.06, at: 0.35 }); }
  }
  enemyHurt() {
    if (!this.ctx) return;
    this.tone(this.master, { f0: 420, f1: 140, type: 'sawtooth', dur: 0.7, vol: 0.2, attack: 0.01 });
    this.burst(this.master, { freq: 900, q: 1.5, type: 'bandpass', dur: 0.6, vol: 0.3 });
  }
  win() {
    if (!this.ctx) return;
    [392, 494, 587, 784].forEach((f, i) => this.tone(this.master, { f0: f, dur: 0.9, vol: 0.12, at: i * 0.18, attack: 0.04 }));
  }
}
