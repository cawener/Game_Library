// audio.js — äänet Web Audio API:lla, ilman äänitiedostoja.
//
// Dieselmoottori (Toyota 3B, 4-sylinterinen nelitahti):
// - perusääni: sytytystaajuus = kierrokset / 30 Hz, harmonisilla rikas aaltomuoto
//   resonoivan alipäästösuodattimen läpi (pakoputken "murina")
// - kampiakselin jyrinä: siniaalto puolella sytytystaajuudella
// - dieselnakutus: kaistanpäästetty kohina, jota sytytystahti sykkii
// - imuilma: matala kohina, voimistuu kaasulla
// Vaihteisto: neljä vaihdetta (4H) tai kaksi (4L), kierrokset putoavat vaihtaessa.

'use strict';

const IDLE_RPM = 750;
const MAX_RPM = 3600;
const GEARS_H = [0.22, 0.45, 0.72, 1.0]; // vaihteen huippunopeus osuutena ajonopeudesta
const GEARS_L = [0.55, 1.0];

class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.rpm = IDLE_RPM;
    this.gear = 0;
    this.shiftT = 0;
    this.lastT = 0;
    this.started = false;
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
    // Kevyt kompressori pitää äänet tasaisina
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);

    // Valkoinen kohina (silmukka) ja ruskea kohina
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    this.brown = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    const b = this.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      d[i] = Math.random() * 2 - 1;
      last = (last + 0.02 * d[i]) / 1.02;
      b[i] = last * 3.5;
    }
    const loop = (buf) => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.start();
      return s;
    };

    // --- Moottori ---
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineGain.connect(this.master);

    // Pakoputken pulssit: harmoniset vaimenevat hitaasti -> karhea diesel
    const n = 24;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let k = 1; k < n; k++) {
      imag[k] = (1 / Math.pow(k, 0.85)) * (k % 2 ? 1 : 0.7);
      real[k] = k === 2 || k === 4 ? 0.35 : 0;
    }
    const wave = ctx.createPeriodicWave(real, imag);
    this.osc = ctx.createOscillator();
    this.osc.setPeriodicWave(wave);
    this.exhaust = ctx.createBiquadFilter();
    this.exhaust.type = 'lowpass';
    this.exhaust.Q.value = 6;
    this.exhaust.frequency.value = 300;
    this.oscGain = ctx.createGain();
    this.oscGain.gain.value = 0.55;
    this.osc.connect(this.exhaust).connect(this.oscGain).connect(this.engineGain);

    // Kampiakselin jyrinä
    this.sub = ctx.createOscillator();
    this.sub.type = 'sine';
    const subGain = ctx.createGain();
    subGain.gain.value = 0.5;
    this.sub.connect(subGain).connect(this.engineGain);

    // Dieselnakutus: kohina, jota sytytystahti sykkii
    this.knockFilter = ctx.createBiquadFilter();
    this.knockFilter.type = 'bandpass';
    this.knockFilter.frequency.value = 2200;
    this.knockFilter.Q.value = 1.2;
    this.knockAm = ctx.createGain();
    this.knockAm.gain.value = 0;
    this.knockLevel = ctx.createGain();
    this.knockLevel.gain.value = 0.0;
    this.pulse = ctx.createOscillator();
    this.pulse.type = 'sawtooth';
    const pulseDepth = ctx.createGain();
    pulseDepth.gain.value = 0.5;
    this.pulse.connect(pulseDepth).connect(this.knockAm.gain);
    loop(this.noise).connect(this.knockFilter).connect(this.knockAm).connect(this.knockLevel).connect(this.engineGain);

    // Imuilma
    this.intakeFilter = ctx.createBiquadFilter();
    this.intakeFilter.type = 'lowpass';
    this.intakeFilter.frequency.value = 500;
    this.intakeGain = ctx.createGain();
    this.intakeGain.gain.value = 0;
    loop(this.brown).connect(this.intakeFilter).connect(this.intakeGain).connect(this.engineGain);

    this.osc.start();
    this.sub.start();
    this.pulse.start();

    // --- Rengasääni: sora / kivikko ---
    this.roadFilter = ctx.createBiquadFilter();
    this.roadFilter.type = 'bandpass';
    this.roadFilter.frequency.value = 700;
    this.roadFilter.Q.value = 0.8;
    this.roadGain = ctx.createGain();
    this.roadGain.gain.value = 0;
    loop(this.noise).connect(this.roadFilter).connect(this.roadGain).connect(this.master);

    // --- Vinssi: sähkömoottorin ulina + rattaiden räksytys ---
    this.winchGain = ctx.createGain();
    this.winchGain.gain.value = 0;
    this.winchOsc = ctx.createOscillator();
    this.winchOsc.type = 'sawtooth';
    this.winchOsc.frequency.value = 220;
    const wf = ctx.createBiquadFilter();
    wf.type = 'lowpass';
    wf.frequency.value = 900;
    const wAm = ctx.createGain();
    const wLfo = ctx.createOscillator();
    wLfo.frequency.value = 28;
    const wDepth = ctx.createGain();
    wDepth.gain.value = 0.4;
    wLfo.connect(wDepth).connect(wAm.gain);
    this.winchOsc.connect(wf).connect(wAm).connect(this.winchGain).connect(this.master);
    this.winchOsc.start();
    wLfo.start();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.6, this.ctx.currentTime, 0.05);
  }

  // Uusi ajo: käynnistysmoottori pyörittää ja diesel syttyy.
  start() {
    if (!this.ctx) return;
    this.rpm = IDLE_RPM;
    this.gear = 0;
    this.started = true;
    for (let i = 0; i < 6; i++) {
      this.thump(0.18, 180, i * 0.11);
    }
    this.beep(95, 0.7, 'sawtooth', 0.06, 0, 140);
  }

  // speed 0..1 (pyörien nopeus suhteessa huippunopeuteen), throttle 0..1
  engine(speed, throttle, running, low) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const dt = Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;

    // Vaihteen valinta hystereesillä
    const gears = low ? GEARS_L : GEARS_H;
    if (this.gear >= gears.length) this.gear = gears.length - 1;
    const prev = this.gear;
    while (this.gear < gears.length - 1 && speed > gears[this.gear] * 0.96) this.gear++;
    while (this.gear > 0 && speed < gears[this.gear - 1] * 0.7) this.gear--;
    if (this.gear !== prev) this.shiftT = 0.18;
    this.shiftT = Math.max(0, this.shiftT - dt);

    const lo = this.gear ? gears[this.gear - 1] * 0.6 : 0;
    const inGear = Math.min(1.08, Math.max(0, (speed - lo) / (gears[this.gear] - lo)));
    let target = IDLE_RPM + (MAX_RPM - IDLE_RPM) * inGear;
    if (throttle && speed < 0.05) target = Math.max(target, 1500); // kytkin luistaa lähdössä
    if (!running) target = 0;
    // Kierrokset nousevat ja laskevat moottorin hitaudella
    const rate = target > this.rpm ? (throttle ? 6 : 3) : 4;
    this.rpm += (target - this.rpm) * Math.min(1, rate * dt);
    const shifting = this.shiftT > 0;
    const load = shifting ? 0.15 : throttle;

    const fire = Math.max(1, this.rpm / 30);
    const r01 = Math.max(0, (this.rpm - IDLE_RPM) / (MAX_RPM - IDLE_RPM));
    this.osc.frequency.setTargetAtTime(fire, t, 0.03);
    this.sub.frequency.setTargetAtTime(fire / 2, t, 0.03);
    this.pulse.frequency.setTargetAtTime(fire, t, 0.03);
    this.exhaust.frequency.setTargetAtTime(180 + r01 * 650 + load * 450, t, 0.05);
    this.knockLevel.gain.setTargetAtTime(running ? 0.12 + load * 0.25 * (1 - r01 * 0.5) : 0, t, 0.05);
    this.knockFilter.frequency.setTargetAtTime(1800 + r01 * 1400, t, 0.1);
    this.intakeGain.gain.setTargetAtTime(running ? 0.05 + load * (0.15 + r01 * 0.3) : 0, t, 0.08);
    this.intakeFilter.frequency.setTargetAtTime(300 + r01 * 900, t, 0.1);
    const g = running && this.started ? 0.16 + load * 0.12 + r01 * 0.06 : 0;
    this.engineGain.gain.setTargetAtTime(g, t, running ? 0.06 : 0.35);
  }

  // Renkaiden ääni alustan mukaan.
  road(speed, rocky, airborne) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const v = Math.min(1, Math.abs(speed) / 18);
    const g = airborne ? 0 : rocky ? 0.04 + v * 0.25 : v * 0.1;
    this.roadGain.gain.setTargetAtTime(g, t, 0.08);
    this.roadFilter.frequency.setTargetAtTime(rocky ? 1300 + v * 800 : 450 + v * 500, t, 0.1);
    // Kivikossa satunnaisia kolahduksia
    if (rocky && !airborne && Math.random() < 0.02 + v * 0.08) this.thump(0.08 + Math.random() * 0.1, 260 + Math.random() * 300);
  }

  // Alastulo / kolahdus: kohinapurske + matala tömähdys.
  thump(vol, freq = 90, when = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq * 4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5, 0.25);
    this.beep(freq, 0.16, 'sine', vol * 1.2, when, freq * 0.5);
  }

  land(intensity) {
    const v = Math.min(1, intensity);
    this.thump(0.2 + v * 0.5, 70);
    if (v > 0.4) this.beep(1200, 0.06, 'square', 0.03, 0.03, 700); // jousien kilahdus
  }

  winch(on) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.winchGain.gain.setTargetAtTime(on ? 0.06 : 0, t, 0.05);
    this.winchOsc.frequency.setTargetAtTime(on ? 210 : 150, t, 0.3);
  }

  beep(freq, dur, type = 'sine', vol = 0.2, when = 0, slideTo = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  coin(value) {
    const base = value >= 100 ? 1320 : value >= 25 ? 1175 : 988;
    this.beep(base, 0.08, 'square', 0.05);
    this.beep(base * 1.335, 0.14, 'square', 0.05, 0.06);
    this.beep(base * 2, 0.2, 'sine', 0.04, 0.06);
  }

  // Vaihe vaihtuu: lyhyt fanfaari.
  stage() {
    [523, 659, 784, 1047].forEach((f, i) => this.beep(f, i === 3 ? 0.4 : 0.14, 'square', 0.06, i * 0.1));
    this.beep(262, 0.6, 'triangle', 0.1, 0.3);
  }

  fuel() {
    this.beep(330, 0.35, 'triangle', 0.2, 0, 880);
    // Lorina tankkiin
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 900;
    f.Q.value = 3;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, 0, 0.6);
  }

  click() {
    this.beep(660, 0.05, 'square', 0.05);
  }

  warn() {
    this.beep(520, 0.12, 'square', 0.07);
    this.beep(390, 0.16, 'square', 0.07, 0.14);
  }

  // Moottori sammuu (polttoaine loppu): yskähdyksiä
  sputter() {
    for (let i = 0; i < 4; i++) this.thump(0.15, 60 + i * 10, i * 0.22 + Math.random() * 0.08);
  }

  crash() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.6, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, 0, 0.9);
    this.thump(0.5, 55);
    // Lasinsirpaleet
    for (let i = 0; i < 6; i++) this.beep(2500 + Math.random() * 2500, 0.08, 'triangle', 0.03, 0.05 + i * 0.05);
  }
}
