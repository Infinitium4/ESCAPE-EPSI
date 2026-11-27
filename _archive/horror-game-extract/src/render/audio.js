// Audio 100 % procédural (WebAudio) : pas de fichier à charger, son spatialisé (HRTF).
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.volume = 0.8;
    this.tension = 0;
    this.nextBeat = 0;
  }

  /** À appeler depuis un geste utilisateur (clic). */
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain(); this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 6;
    this.master.connect(comp); comp.connect(ctx.destination);

    // bruit blanc réutilisable
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this.buildAmbience();
    this.buildEnemyVoice();
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  noiseSrc(loop = false) {
    const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = loop; return s;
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
  }

  buildEnemyVoice() {
    // respiration rauque continue, spatialisée sur l'ennemie
    const ctx = this.ctx;
    this.voicePanner = this.makePanner();
    const n = this.noiseSrc(true);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 2.2;
    this.voiceGain = ctx.createGain(); this.voiceGain.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.45;
    const lg = ctx.createGain(); lg.gain.value = 0.5; lfo.connect(lg);
    this.breath = ctx.createGain(); this.breath.gain.value = 0.5; lg.connect(this.breath.gain); lfo.start();
    n.connect(bp); bp.connect(this.breath); this.breath.connect(this.voiceGain); this.voiceGain.connect(this.voicePanner);
    n.start();
  }

  makePanner() {
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
    p.refDistance = 1.5; p.maxDistance = 60; p.rolloffFactor = 1.6;
    p.connect(this.master);
    return p;
  }
  pannerAt(x, z, y = 1.2) {
    const p = this.makePanner();
    p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z;
    return p;
  }

  /** Met à jour l'écouteur (caméra), la voix de l'ennemie et le cœur qui bat. */
  update(cam, enemy, dist, state) {
    if (!this.ctx) return;
    const L = this.ctx.listener, t = this.ctx.currentTime;
    const f = { x: -Math.sin(cam.yaw), z: -Math.cos(cam.yaw) };
    if (L.positionX) {
      L.positionX.value = cam.x; L.positionY.value = 1.6; L.positionZ.value = cam.z;
      L.forwardX.value = f.x; L.forwardY.value = 0; L.forwardZ.value = f.z;
      L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    }
    if (this.voicePanner) {
      this.voicePanner.positionX.value = enemy.pos.x; this.voicePanner.positionY.value = 1.6; this.voicePanner.positionZ.value = enemy.pos.z;
      const near = Math.max(0, 1 - dist / 14);
      const chase = state === 'poursuite' ? 1 : 0;
      this.voiceGain.gain.setTargetAtTime(0.1 + near * 0.5 + chase * 0.3, t, 0.2);
    }
    // tension -> battements de cœur
    const target = state === 'poursuite' ? 1 : Math.max(0, 1 - dist / 9) * 0.8;
    this.tension += (target - this.tension) * 0.03;
    if (this.tension > 0.12 && t >= this.nextBeat) {
      this.heartbeat(0.25 + this.tension * 0.5);
      this.nextBeat = t + 1.1 - this.tension * 0.55;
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

  // --- effets ---
  step(mode) { // pas du joueur (non spatial)
    if (!this.ctx) return;
    const v = mode === 'sprint' ? 0.16 : mode === 'crouch' ? 0.03 : 0.08;
    this.burst(this.master, { freq: mode === 'sprint' ? 700 : 420, dur: mode === 'sprint' ? 0.09 : 0.07, vol: v });
    this.tone(this.master, { f0: 90, f1: 50, dur: 0.07, vol: v * 0.8 });
  }
  enemyStep(x, z, run) {
    if (!this.ctx) return;
    const p = this.pannerAt(x, z, 0.1);
    const v = run ? 0.9 : 0.6;
    this.burst(p, { freq: 300, dur: 0.12, vol: v * 0.5 });
    this.tone(p, { f0: 80, f1: 40, dur: 0.12, vol: v });
  }
  door(x, z, open, spatial = true) {
    if (!this.ctx) return;
    const d = spatial && x !== undefined ? this.pannerAt(x, z, 1.2) : this.master;
    if (open) {
      this.tone(d, { f0: 95, f1: 190, type: 'sawtooth', dur: 0.55, vol: 0.05, attack: 0.1 });
      this.burst(d, { freq: 900, q: 4, type: 'bandpass', dur: 0.5, vol: 0.06, at: 0.02 });
    } else {
      this.tone(d, { f0: 120, f1: 45, dur: 0.18, vol: 0.5 });
      this.burst(d, { freq: 500, dur: 0.14, vol: 0.35 });
    }
  }
  glass(x, z) {
    if (!this.ctx) return;
    const d = this.pannerAt(x, z, 0.3);
    this.burst(d, { freq: 3500, type: 'highpass', dur: 0.35, vol: 0.45 });
    for (let i = 0; i < 6; i++) this.tone(d, { f0: 2200 + Math.random() * 3000, dur: 0.12, vol: 0.06, at: i * 0.045 });
  }
  wardrobeCreak(x, z) {
    if (!this.ctx) return;
    const d = this.pannerAt(x, z, 1.2);
    this.tone(d, { f0: 70, f1: 150, type: 'sawtooth', dur: 0.8, vol: 0.07, attack: 0.15 });
    this.burst(d, { freq: 700, q: 5, type: 'bandpass', dur: 0.7, vol: 0.08 });
  }
  pickup() {
    if (!this.ctx) return;
    this.tone(this.master, { f0: 880, dur: 0.25, vol: 0.12 });
    this.tone(this.master, { f0: 1320, dur: 0.35, vol: 0.1, at: 0.09 });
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
  win() {
    if (!this.ctx) return;
    [392, 494, 587, 784].forEach((f, i) => this.tone(this.master, { f0: f, dur: 0.9, vol: 0.12, at: i * 0.18, attack: 0.04 }));
  }
}
