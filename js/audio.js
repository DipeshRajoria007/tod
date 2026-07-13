// Procedural WebAudio: SFX synths + a light mariachi-flavored music loop.
// The AudioContext can only start after a user gesture, so everything routes
// through unlock() which Input calls on first click/keypress.
const AudioSys = {
  ctx: null, master: null, sfxBus: null, musicBus: null, lp: null,
  muted: false, started: false,
  lastPlayed: {},         // per-sfx throttle so 7 pellets don't stack 7 booms

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      // global lowpass: swept down during bullet time for the underwater feel
      this.lp = this.ctx.createBiquadFilter();
      this.lp.type = 'lowpass';
      this.lp.frequency.value = 20000;
      this.master.connect(this.lp).connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.8;
      this.sfxBus.connect(this.master);
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.30;
      this.musicBus.connect(this.master);
    }
    // covers Safari's 'interrupted' state as well as 'suspended'
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  },

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
    return this.muted;
  },

  // timescale hook: darken the mix in bullet time
  setTimescale(ts) {
    if (!this.lp) return;
    const f = ts < 0.9 ? 750 : 20000;
    this.lp.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.08);
  },

  throttled(name, ms) {
    const now = performance.now();
    if (this.lastPlayed[name] && now - this.lastPlayed[name] < ms) return true;
    this.lastPlayed[name] = now;
    return false;
  },

  env(gainNode, t0, peak, attack, decay) {
    const g = gainNode.gain;
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(peak, t0 + attack);
    g.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  },

  noiseBuffer() {
    if (this._noise) return this._noise;
    const len = this.ctx.sampleRate * 1;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this._noise = buf;
    return buf;
  },

  burst({ freq = 800, q = 1, peak = 0.3, attack = 0.002, decay = 0.12, type = 'bandpass' }) {
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain();
    this.env(g, t0, peak, attack, decay);
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start(t0); src.stop(t0 + attack + decay + 0.05);
  },

  tone({ freq = 440, endFreq = null, type = 'square', peak = 0.15, attack = 0.005, decay = 0.15, delay = 0 }) {
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), t0 + attack + decay);
    const g = this.ctx.createGain();
    this.env(g, t0, peak, attack, decay);
    o.connect(g).connect(this.sfxBus);
    o.start(t0); o.stop(t0 + attack + decay + 0.05);
  },

  sfx(name) {
    if (!this.ctx || this.muted) return;
    switch (name) {
      case 'pistol':
        if (this.throttled('pistol', 40)) return;
        this.burst({ freq: 1100, q: 0.8, peak: 0.22, decay: 0.09 });
        this.tone({ freq: 220, endFreq: 60, type: 'triangle', peak: 0.18, decay: 0.07 });
        break;
      case 'smg':
        if (this.throttled('smg', 35)) return;
        this.burst({ freq: 1500, q: 0.9, peak: 0.15, decay: 0.06 });
        this.tone({ freq: 260, endFreq: 80, type: 'triangle', peak: 0.12, decay: 0.05 });
        break;
      case 'shotgun':
        this.burst({ freq: 400, q: 0.6, peak: 0.5, decay: 0.28, type: 'lowpass' });
        this.burst({ freq: 2200, q: 0.7, peak: 0.2, decay: 0.09 });
        this.tone({ freq: 130, endFreq: 40, type: 'triangle', peak: 0.35, decay: 0.22 });
        break;
      case 'golden':
        this.burst({ freq: 900, q: 1.2, peak: 0.35, decay: 0.18 });
        this.tone({ freq: 1760, type: 'sine', peak: 0.12, decay: 0.5, attack: 0.001 });
        this.tone({ freq: 2637, type: 'sine', peak: 0.08, decay: 0.6, attack: 0.001, delay: 0.05 });
        break;
      case 'enemyShot':
        if (this.throttled('enemyShot', 55)) return;
        this.burst({ freq: 700, q: 1, peak: 0.13, decay: 0.09 });
        break;
      case 'boom':
        this.burst({ freq: 120, q: 0.4, peak: 0.7, decay: 0.6, type: 'lowpass', attack: 0.004 });
        this.burst({ freq: 3000, q: 0.4, peak: 0.2, decay: 0.2 });
        this.tone({ freq: 90, endFreq: 30, type: 'sine', peak: 0.5, decay: 0.5 });
        break;
      case 'dive':
        this.burst({ freq: 500, q: 2, peak: 0.16, decay: 0.3, attack: 0.03 });
        break;
      case 'hurt':
        if (this.throttled('hurt', 120)) return;
        this.tone({ freq: 180, endFreq: 90, type: 'sawtooth', peak: 0.22, decay: 0.16 });
        break;
      case 'enemyDie':
        if (this.throttled('enemyDie', 60)) return;
        this.burst({ freq: 600, q: 1.5, peak: 0.2, decay: 0.14 });
        this.tone({ freq: 300, endFreq: 70, type: 'sawtooth', peak: 0.1, decay: 0.18 });
        break;
      case 'pickup':
        this.tone({ freq: 660, type: 'square', peak: 0.12, decay: 0.07 });
        this.tone({ freq: 990, type: 'square', peak: 0.12, decay: 0.11, delay: 0.07 });
        break;
      case 'reload':
        this.burst({ freq: 2500, q: 3, peak: 0.12, decay: 0.05 });
        break;
      case 'dryfire':
        if (this.throttled('dryfire', 150)) return;
        this.burst({ freq: 3000, q: 4, peak: 0.08, decay: 0.03 });
        break;
      case 'combo': { // quick mariachi-ish trumpet blip, pitch rises with combo
        const n = Math.min(UIState.comboPitch || 0, 10);
        const base = 523 * Math.pow(1.0595, n);
        this.tone({ freq: base, type: 'square', peak: 0.1, decay: 0.12 });
        this.tone({ freq: base * 1.5, type: 'square', peak: 0.08, decay: 0.15, delay: 0.06 });
        break;
      }
      case 'bigCombo': // triumphant triad for named streaks
        [0, 4, 7, 12].forEach((st, i) =>
          this.tone({ freq: 523 * Math.pow(1.0595, st), type: 'square', peak: 0.1, decay: 0.22, delay: i * 0.055 }));
        break;
      case 'loco':
        [0, 3, 7, 10, 12].forEach((st, i) =>
          this.tone({ freq: 392 * Math.pow(1.0595, st), type: 'sawtooth', peak: 0.09, decay: 0.25, delay: i * 0.06 }));
        break;
      case 'rewind':
        this.burst({ freq: 300, q: 6, peak: 0.25, decay: 1.2, attack: 0.15 });
        this.tone({ freq: 200, endFreq: 1400, type: 'sine', peak: 0.12, decay: 1.1, attack: 0.2 });
        break;
      case 'wave':
        [0, 5, 12].forEach((st, i) =>
          this.tone({ freq: 330 * Math.pow(1.0595, st), type: 'square', peak: 0.11, decay: 0.3, delay: i * 0.09 }));
        break;
      case 'gameover':
        [12, 7, 3, 0].forEach((st, i) =>
          this.tone({ freq: 261 * Math.pow(1.0595, st), type: 'sawtooth', peak: 0.12, decay: 0.5, delay: i * 0.22 }));
        break;
      case 'bossRoar':
        this.tone({ freq: 80, endFreq: 45, type: 'sawtooth', peak: 0.35, decay: 0.9, attack: 0.05 });
        this.burst({ freq: 200, q: 1, peak: 0.3, decay: 0.7, type: 'lowpass' });
        break;
      case 'click':
        this.burst({ freq: 2000, q: 3, peak: 0.1, decay: 0.04 });
        break;
    }
  },

  // ---- music: an 8-bar Am-G-F-E vamp with bass, offbeat strums and a shaker ----
  musicOn: false, nextNoteT: 0, step: 0,

  startMusic() {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    this.nextNoteT = this.ctx.currentTime + 0.1;
    this.step = 0;
  },
  stopMusic() { this.musicOn = false; },

  // called every frame from Game.loop; schedules ~0.15s ahead
  updateMusic() {
    if (!this.ctx || !this.musicOn || this.muted) return;
    const spb = 60 / 96 / 2;   // 96 BPM, 8th-note steps
    // rAF stops in background tabs while ctx.currentTime keeps advancing;
    // re-anchor instead of scheduling thousands of catch-up notes at once
    if (this.nextNoteT < this.ctx.currentTime) {
      const missed = Math.ceil((this.ctx.currentTime - this.nextNoteT) / spb);
      this.step += missed;
      this.nextNoteT += missed * spb;
    }
    while (this.nextNoteT < this.ctx.currentTime + 0.15) {
      this.scheduleStep(this.step % 64, this.nextNoteT);
      this.step++;
      this.nextNoteT += spb;
    }
  },

  mtone(freq, t0, { type = 'triangle', peak = 0.1, decay = 0.3, attack = 0.01 } = {}) {
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.value = freq;
    const g = this.ctx.createGain();
    this.env(g, t0, peak, attack, decay);
    o.connect(g).connect(this.musicBus);
    o.start(t0); o.stop(t0 + attack + decay + 0.05);
  },
  mnoise(t0, { freq = 6000, peak = 0.05, decay = 0.05 } = {}) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = freq;
    const g = this.ctx.createGain();
    this.env(g, t0, peak, 0.002, decay);
    src.connect(f).connect(g).connect(this.musicBus);
    src.start(t0); src.stop(t0 + decay + 0.05);
  },

  scheduleStep(s, t) {
    // chord per 16 steps (2 bars each): Am, G, F, E
    const CHORDS = [[220, 261.6, 329.6], [196, 246.9, 293.7], [174.6, 220, 261.6], [164.8, 207.7, 246.9]];
    const chord = CHORDS[Math.floor(s / 16)];
    const beat = s % 8;
    if (beat === 0 || beat === 3 || beat === 6) {           // bass: root, syncopated
      this.mtone(chord[0] / 2, t, { type: 'triangle', peak: 0.16, decay: 0.22 });
    }
    if (beat === 2 || beat === 5 || beat === 7) {           // offbeat strums
      chord.forEach((f, i) => this.mtone(f, t + i * 0.008, { type: 'sawtooth', peak: 0.028, decay: 0.1 }));
    }
    if (s % 2 === 0) this.mnoise(t, { peak: s % 8 === 4 ? 0.05 : 0.025, decay: 0.04 }); // shaker
    // sparse lead over the last 2 chords of every other pass
    if (s >= 32 && s % 4 === 0 && (Math.floor(s / 64)) % 1 === 0) {
      const scale = [440, 523.3, 587.3, 659.3, 698.5, 784];
      const note = scale[(s * 7 + Math.floor(s / 16)) % scale.length];
      this.mtone(note, t, { type: 'square', peak: 0.03, decay: 0.25 });
    }
  },
};

// UI shares a tiny bit of state with audio (combo pitch climbing)
const UIState = { comboPitch: 0 };
