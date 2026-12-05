// audio.js — äänet Web Audio API:lla, ilman äänitiedostoja.
// Dieselmoottori: sahalaita + kanttiaalto alipäästösuodattimen läpi, nakutus amplitudimodulaatiolla.

'use strict';

class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  // Selaimet sallivat äänen vasta käyttäjän toiminnon jälkeen.
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.6;
    this.master.connect(ctx.destination);

    // Moottori
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 400;
    this.am = ctx.createGain();
    this.am.gain.value = 0.7;
    this.osc1 = ctx.createOscillator();
    this.osc1.type = 'sawtooth';
    this.osc2 = ctx.createOscillator();
    this.osc2.type = 'square';
    this.lfo = ctx.createOscillator();
    this.lfo.type = 'square';
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.3;
    const o2g = ctx.createGain();
    o2g.gain.value = 0.5;
    this.osc1.connect(this.am);
    this.osc2.connect(o2g).connect(this.am);
    this.lfo.connect(lfoDepth).connect(this.am.gain);
    this.am.connect(this.filter).connect(this.engineGain).connect(this.master);
    this.osc1.start();
    this.osc2.start();
    this.lfo.start();

    // Vinssin vinkuna
    this.winchGain = ctx.createGain();
    this.winchGain.gain.value = 0;
    this.winchOsc = ctx.createOscillator();
    this.winchOsc.type = 'triangle';
    this.winchOsc.frequency.value = 180;
    this.winchOsc.connect(this.winchGain).connect(this.master);
    this.winchOsc.start();

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 0.6, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.6, this.ctx.currentTime, 0.05);
  }

  // rpm 0..1, throttle 0..1, running = moottori käy
  engine(rpm, throttle, running, low) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = 34 + rpm * 70 + throttle * 10 + (low ? 8 : 0);
    this.osc1.frequency.setTargetAtTime(f, t, 0.06);
    this.osc2.frequency.setTargetAtTime(f * 0.5, t, 0.06);
    this.lfo.frequency.setTargetAtTime(f * 0.25, t, 0.06);
    this.filter.frequency.setTargetAtTime(260 + rpm * 700 + throttle * 500, t, 0.08);
    const g = running ? 0.09 + throttle * 0.11 : 0;
    this.engineGain.gain.setTargetAtTime(g, t, 0.1);
  }

  winch(on) {
    if (!this.ctx) return;
    this.winchGain.gain.setTargetAtTime(on ? 0.05 : 0, this.ctx.currentTime, 0.05);
  }

  beep(freq, dur, type = 'sine', vol = 0.2, when = 0, slideTo = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  coin(value) {
    const base = value >= 100 ? 1320 : value >= 25 ? 1175 : 988;
    this.beep(base, 0.08, 'square', 0.06);
    this.beep(base * 1.335, 0.14, 'square', 0.06, 0.06);
  }

  fuel() {
    this.beep(330, 0.35, 'triangle', 0.2, 0, 880);
  }

  click() {
    this.beep(660, 0.05, 'square', 0.05);
  }

  warn() {
    this.beep(520, 0.12, 'square', 0.07);
    this.beep(390, 0.16, 'square', 0.07, 0.14);
  }

  crash() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 700;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
  }
}
