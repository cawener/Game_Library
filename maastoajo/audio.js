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
const DIESEL_BASE_RPM = 1000; // äänipuskurin kierrosluku

// Alustojen rengasäänet: jyrinä (tread), kahina (swish).
const ROAD_SURFACES = {
  grass: { tread: 0.09, treadLp: 220, swish0: 0.008, swish: 0.03, swishF: 2600, swishQ: 0.7 },
  mud: { tread: 0.13, treadLp: 160, swish0: 0.02, swish: 0.06, swishF: 450, swishQ: 2.5 },
  sand: { tread: 0.05, treadLp: 200, swish0: 0.02, swish: 0.07, swishF: 1700, swishQ: 0.5 },
  snow: { tread: 0.06, treadLp: 240, swish0: 0.015, swish: 0.05, swishF: 1200, swishQ: 0.9 },
  rock: { tread: 0.1, treadLp: 320, swish0: 0.03, swish: 0.2, swishF: 1300, swishQ: 0.8 },
};

// Lasketaan 6 moottorisykliä (kukin 4 sytytystä) toistettavaksi silmukaksi.
function makeDieselBuffers(ctx) {
  const sr = ctx.sampleRate;
  const cycle = 120 / DIESEL_BASE_RPM;
  const cycles = 6;
  const len = Math.round(cycle * cycles * sr);
  const exhBuf = ctx.createBuffer(1, len, sr);
  const knkBuf = ctx.createBuffer(1, len, sr);
  const e = exhBuf.getChannelData(0);
  const k = knkBuf.getChannelData(0);
  const cylAmp = [1, 0.86, 0.95, 0.8]; // sytytysjärjestys 1-3-4-2, pienet erot
  const pulseLen = Math.round(0.07 * sr);
  const knockLen = Math.round(0.012 * sr);
  for (let c = 0; c < cycles; c++) {
    for (let cyl = 0; cyl < 4; cyl++) {
      const jitter = (Math.random() - 0.5) * 0.04 * (cycle / 4);
      const t0 = Math.round(((c * 4 + cyl) * cycle) / 4 * sr + jitter * sr);
      const amp = cylAmp[cyl] * (0.9 + Math.random() * 0.2);
      for (let i = 0; i < pulseLen; i++) {
        const tt = i / sr;
        const att = Math.min(1, tt / 0.0015);
        const v =
          Math.exp(-tt / 0.014) * Math.sin(2 * Math.PI * 62 * tt) +
          0.7 * Math.exp(-tt / 0.009) * Math.sin(2 * Math.PI * 128 * tt + 0.6) +
          0.45 * Math.exp(-tt / 0.005) * Math.sin(2 * Math.PI * 290 * tt + 1.1) +
          0.2 * Math.exp(-tt / 0.003) * (Math.random() * 2 - 1);
        e[(t0 + i) % len] += amp * att * v;
      }
      // Nakutus: terävä kohinapurske juuri sytytyksen alussa
      const ka = amp * (0.7 + Math.random() * 0.6);
      for (let i = 0; i < knockLen; i++) {
        const tt = i / sr;
        k[(t0 + i + Math.round(0.0008 * sr)) % len] += ka * Math.exp(-tt / 0.0022) * (Math.random() * 2 - 1);
      }
    }
  }
  // Nakutuksen resonanssi (kaksinapainen kaistanpäästö ~2,3 kHz, kahdesti silmukan yli)
  const f0 = 2300;
  const q = 3;
  const w = (2 * Math.PI * f0) / sr;
  const alpha = Math.sin(w) / (2 * q);
  const b0 = alpha, a0 = 1 + alpha, a1 = -2 * Math.cos(w), a2 = 1 - alpha;
  const out = new Float32Array(len);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < len; i++) {
      const x = k[i];
      const y = (b0 * x - b0 * x2 - a1 * y1 - a2 * y2) / a0;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      if (pass === 1) out[i] = y + k[i] * 0.25;
    }
  }
  k.set(out);
  for (const d of [e, k]) {
    let peak = 0;
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
    for (let i = 0; i < len; i++) d[i] *= 0.9 / (peak || 1);
  }
  return [exhBuf, knkBuf];
}

class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.rpm = IDLE_RPM;
    this.gear = 0;
    this.shiftT = 0;
    this.lastT = 0;
    this.started = false;
    this.mode = 'diesel'; // 'diesel' | 'electric'
    this.volEngine = 1;
    this.volFx = 1;
    this.eSpeed = 0;
  }

  // Voimakkuudet 0..1 erikseen moottorille ja tehosteille.
  setVolumes(engine, fx) {
    this.volEngine = engine;
    this.volFx = fx;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engineBus.gain.setTargetAtTime(engine * engine, t, 0.03);
    this.fxBus.gain.setTargetAtTime(fx * fx, t, 0.03);
  }

  setMode(mode) {
    this.mode = mode === 'electric' ? 'electric' : 'diesel';
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.mode === 'electric') this.engineGain.gain.setTargetAtTime(0, t, 0.05);
    else this.eGain.gain.setTargetAtTime(0, t, 0.05);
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
    // Erilliset kanavat: moottori ja tehosteet
    this.engineBus = ctx.createGain();
    this.engineBus.gain.value = this.volEngine ** 2;
    this.engineBus.connect(this.master);
    this.fxBus = ctx.createGain();
    this.fxBus.gain.value = this.volFx ** 2;
    this.fxBus.connect(this.master);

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
    this.engineGain.connect(this.engineBus);

    // Pakoputken pulssit ja nakutus valmiiksi lasketusta "moottorisyklistä":
    // neljä sytytystä kahden kampiakselin kierroksen aikana, sylinterien välillä
    // pieniä eroja. Kierrosluku = toistonopeus.
    const [exh, knock] = makeDieselBuffers(ctx);
    this.exhSrc = loop(exh);
    this.knockSrc = ctx.createBufferSource();
    this.knockSrc.buffer = knock;
    this.knockSrc.loop = true;
    this.exhaust = ctx.createBiquadFilter();
    this.exhaust.type = 'lowpass';
    this.exhaust.Q.value = 0.7;
    this.exhaust.frequency.value = 600;
    this.exhGain = ctx.createGain();
    this.exhGain.gain.value = 0.9;
    this.exhSrc.connect(this.exhaust).connect(this.exhGain).connect(this.engineGain);
    this.knockLevel = ctx.createGain();
    this.knockLevel.gain.value = 0;
    const knockHp = ctx.createBiquadFilter();
    knockHp.type = 'highpass';
    knockHp.frequency.value = 900;
    this.knockSrc.connect(knockHp).connect(this.knockLevel).connect(this.engineGain);
    // Molemmat käynnistetään samaan aikaan, jotta nakutus osuu sytytyksiin.
    this.knockSrc.start();

    // Imuilma
    this.intakeFilter = ctx.createBiquadFilter();
    this.intakeFilter.type = 'lowpass';
    this.intakeFilter.frequency.value = 500;
    this.intakeGain = ctx.createGain();
    this.intakeGain.gain.value = 0;
    loop(this.brown).connect(this.intakeFilter).connect(this.intakeGain).connect(this.engineGain);


    // --- Renkaat ---
    // Kahina / hiekan ja lumen suhina: suodatettu kohina alustan mukaan
    this.roadFilter = ctx.createBiquadFilter();
    this.roadFilter.type = 'bandpass';
    this.roadFilter.frequency.value = 700;
    this.roadFilter.Q.value = 0.8;
    this.roadGain = ctx.createGain();
    this.roadGain.gain.value = 0;
    loop(this.noise).connect(this.roadFilter).connect(this.roadGain).connect(this.fxBus);
    // Nappularenkaan rytmikäs jyrinä: matala kohina, jota nappuloiden tahti sykkii
    this.treadFilter = ctx.createBiquadFilter();
    this.treadFilter.type = 'lowpass';
    this.treadFilter.frequency.value = 260;
    this.treadAm = ctx.createGain();
    this.treadAm.gain.value = 0.5;
    this.treadOsc = ctx.createOscillator();
    this.treadOsc.type = 'square';
    this.treadOsc.frequency.value = 20;
    const treadDepth = ctx.createGain();
    treadDepth.gain.value = 0.5;
    this.treadOsc.connect(treadDepth).connect(this.treadAm.gain);
    this.treadGain = ctx.createGain();
    this.treadGain.gain.value = 0;
    loop(this.brown).connect(this.treadFilter).connect(this.treadAm).connect(this.treadGain).connect(this.fxBus);
    this.treadOsc.start();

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
    this.winchOsc.connect(wf).connect(wAm).connect(this.winchGain).connect(this.fxBus);
    this.winchOsc.start();
    wLfo.start();

    this.buildElectric(loop);
  }

  // --- Sähkömoottori ---
  // Moottorin magneettinen vinkuna (taajuus seuraa kierroksia), alennusvaihteen
  // hammasrattaiden laulu, voimansiirron jyrinä, invertterin kytkentävinkuna ja suhina.
  buildElectric(loop) {
    const ctx = this.ctx;
    this.eGain = ctx.createGain();
    this.eGain.gain.value = 0;
    this.eGain.connect(this.engineBus);
    const osc = (type, gain) => {
      const o = ctx.createOscillator();
      o.type = type;
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(g).connect(this.eGain);
      o.start();
      return { o, g };
    };
    this.eMotor = osc('triangle', 0);
    this.eMotor2 = osc('sine', 0); // 2. harmoninen
    this.eMotor3 = osc('sine', 0); // napaluvun mukainen ylä-ääni
    this.eGear = osc('sine', 0); // hammasrattaiden ryntö
    // Invertterin PWM-vinkuna: korkea ääni, hieman huojuva
    this.eInv = ctx.createOscillator();
    this.eInv.type = 'square';
    const invHp = ctx.createBiquadFilter();
    invHp.type = 'highpass';
    invHp.frequency.value = 2500;
    this.eInvGain = ctx.createGain();
    this.eInvGain.gain.value = 0;
    const vib = ctx.createOscillator();
    vib.frequency.value = 7;
    const vibDepth = ctx.createGain();
    vibDepth.gain.value = 25;
    vib.connect(vibDepth).connect(this.eInv.frequency);
    this.eInv.connect(invHp).connect(this.eInvGain).connect(this.eGain);
    this.eInv.start();
    vib.start();
    // Invertterin suhina
    const hiss = ctx.createBiquadFilter();
    hiss.type = 'highpass';
    hiss.frequency.value = 6000;
    this.eHiss = ctx.createGain();
    this.eHiss.gain.value = 0;
    loop(this.noise).connect(hiss).connect(this.eHiss).connect(this.eGain);
    // Voimansiirron jyrinä (vetoakselit, tasauspyörästöt)
    this.eRumbleF = ctx.createBiquadFilter();
    this.eRumbleF.type = 'lowpass';
    this.eRumbleF.frequency.value = 150;
    this.eRumble = ctx.createGain();
    this.eRumble.gain.value = 0;
    loop(this.brown).connect(this.eRumbleF).connect(this.eRumble).connect(this.eGain);
  }

  electric(speed, throttle, running, low) {
    const t = this.ctx.currentTime;
    const dt = Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;
    this.engineGain.gain.setTargetAtTime(0, t, 0.05);
    // Moottorin kierrokset seuraavat pyöriä suoraan (yksi välitys, 4L kertoo)
    const target = running ? Math.min(1.1, speed * (low ? 1.6 : 1)) : 0;
    this.eSpeed += (target - this.eSpeed) * Math.min(1, 8 * dt);
    const v = this.eSpeed;
    const load = running ? throttle : 0;
    const fm = 60 + v * 1700;
    this.eMotor.o.frequency.setTargetAtTime(fm, t, 0.03);
    this.eMotor2.o.frequency.setTargetAtTime(fm * 2, t, 0.03);
    this.eMotor3.o.frequency.setTargetAtTime(fm * 3.5, t, 0.03);
    this.eGear.o.frequency.setTargetAtTime(fm * 0.41, t, 0.03);
    const spin = Math.min(1, v * 4); // vinkuna kuuluu vasta liikkeellä
    this.eMotor.g.gain.setTargetAtTime(spin * (0.008 + load * 0.018), t, 0.05);
    this.eMotor2.g.gain.setTargetAtTime(spin * (0.003 + load * 0.007), t, 0.05);
    this.eMotor3.g.gain.setTargetAtTime(spin * load * 0.002, t, 0.05);
    this.eGear.g.gain.setTargetAtTime(spin * (0.015 + v * 0.025 + load * 0.012), t, 0.05);
    // Invertteri: matalilla nopeuksilla portaittain nouseva "laulu", sitten tasainen
    const step = Math.min(4, Math.floor(v * 12));
    const fInv = v < 0.33 ? 2600 * Math.pow(1.122, step) : 4200 + v * 600;
    this.eInv.frequency.setTargetAtTime(fInv, t, 0.02);
    // Tyhjäkäynnillä vain aavistus invertterin huminaa
    this.eInvGain.gain.setTargetAtTime(running ? 0.0003 + spin * (0.0006 + load * 0.002) : 0, t, 0.05);
    this.eHiss.gain.setTargetAtTime(running ? 0.0012 + spin * load * 0.004 : 0, t, 0.08);
    this.eRumble.gain.setTargetAtTime(Math.min(1, v * 1.5) * (0.12 + load * 0.1), t, 0.08);
    this.eRumbleF.frequency.setTargetAtTime(90 + v * 350, t, 0.1);
    this.eGain.gain.setTargetAtTime(this.started && this.ctx ? 1 : 0, t, 0.1);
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
    this.eSpeed = 0;
    if (this.mode === 'electric') {
      // Kontaktorin naksahdus ja invertterin käynnistysvinkaisu
      this.thump(0.12, 400);
      this.beep(1800, 0.35, 'sine', 0.03, 0.12, 3600);
      this.beep(2400, 0.15, 'sine', 0.025, 0.5);
      return;
    }
    for (let i = 0; i < 6; i++) {
      this.thump(0.18, 180, i * 0.11);
    }
    this.beep(95, 0.7, 'sawtooth', 0.06, 0, 140);
  }

  // speed 0..1 (pyörien nopeus suhteessa huippunopeuteen), throttle 0..1
  engine(speed, throttle, running, low) {
    if (!this.ctx) return;
    if (this.mode === 'electric') return this.electric(speed, throttle, running, low);
    this.eGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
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
    const follow = target > this.rpm ? (throttle ? 6 : 3) : 4;
    this.rpm += (target - this.rpm) * Math.min(1, follow * dt);
    const shifting = this.shiftT > 0;
    const load = shifting ? 0.15 : throttle;

    const r01 = Math.max(0, (this.rpm - IDLE_RPM) / (MAX_RPM - IDLE_RPM));
    const rate = Math.max(0.05, this.rpm / DIESEL_BASE_RPM);
    this.exhSrc.playbackRate.setTargetAtTime(rate, t, 0.03);
    this.knockSrc.playbackRate.setTargetAtTime(rate, t, 0.03);
    this.exhaust.frequency.setTargetAtTime(500 + r01 * 1400 + load * 900, t, 0.05);
    this.exhGain.gain.setTargetAtTime(0.75 + load * 0.35, t, 0.05);
    // Diesel nakuttaa eniten matalilla kierroksilla kuormituksessa ja tyhjäkäynnillä
    this.knockLevel.gain.setTargetAtTime(running ? 0.3 + load * 0.35 * (1 - r01 * 0.6) : 0, t, 0.05);
    this.intakeGain.gain.setTargetAtTime(running ? 0.05 + load * (0.15 + r01 * 0.3) : 0, t, 0.08);
    this.intakeFilter.frequency.setTargetAtTime(300 + r01 * 900, t, 0.1);
    const g = running && this.started ? 0.16 + load * 0.12 + r01 * 0.06 : 0;
    this.engineGain.gain.setTargetAtTime(g, t, running ? 0.06 : 0.35);
  }

  // Renkaiden ääni alustan mukaan: 'grass', 'mud', 'sand', 'snow' tai 'rock'.
  road(speed, surface, airborne) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const sp = Math.abs(speed);
    const v = Math.min(1, sp / 18);
    const on = airborne ? 0 : 1;
    const P = ROAD_SURFACES[surface] || ROAD_SURFACES.grass;
    // Nappuloiden tahti: 18 nappulaa kierroksella
    this.treadOsc.frequency.setTargetAtTime(Math.max(2, sp * 7.2), t, 0.05);
    this.treadFilter.frequency.setTargetAtTime(P.treadLp + v * 250, t, 0.1);
    this.treadGain.gain.setTargetAtTime(on * Math.min(1, sp * 0.6) * (P.tread + v * P.tread), t, 0.08);
    this.roadFilter.frequency.setTargetAtTime(P.swishF + v * P.swishF * 0.4, t, 0.1);
    this.roadFilter.Q.value = P.swishQ;
    this.roadGain.gain.setTargetAtTime(on * (P.swish0 * Math.min(1, sp) + v * P.swish), t, 0.08);
    if (airborne || sp < 0.3) return;
    const r = Math.random();
    if (surface === 'rock') {
      if (r < 0.02 + v * 0.08) this.thump(0.08 + Math.random() * 0.1, 260 + Math.random() * 300);
    } else if (surface === 'mud') {
      // Mudan litinä: matala liukuva "plops"
      if (r < 0.03 + v * 0.05) {
        const f = 180 + Math.random() * 120;
        this.beep(f, 0.12, 'sine', 0.05 + v * 0.05, 0, f * 0.45);
      }
    } else if (surface === 'snow') {
      // Lumen narskunta: lyhyitä kohinanaksauksia
      if (r < 0.15 + v * 0.3) this.tick(0.05 + v * 0.06, 1400 + Math.random() * 1200, 0.03);
    } else if (surface === 'grass') {
      // Pikkukivet ja oksat renkaan alla
      if (r < 0.03 + v * 0.1) this.tick(0.03 + Math.random() * 0.04, 2500 + Math.random() * 2500, 0.012);
    } else if (surface === 'sand') {
      if (r < 0.04 + v * 0.06) this.tick(0.025, 3500 + Math.random() * 2000, 0.02);
    }
  }

  // Lyhyt suodatettu kohinanaksahdus (kivi, oksa, lumi).
  tick(vol, freq, dur) {
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = 2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.fxBus);
    src.start(t, Math.random() * 1.8, dur + 0.02);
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
    src.connect(f).connect(g).connect(this.fxBus);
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
    o.connect(g).connect(this.fxBus);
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
    if (this.mode === 'electric') {
      // Latausääni: nouseva kolmisointu ja sähköinen surahdus
      [660, 880, 1320].forEach((f, i) => this.beep(f, 0.18, 'sine', 0.12, i * 0.07));
      this.beep(120, 0.4, 'sawtooth', 0.05, 0, 240);
      return;
    }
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
    src.connect(f).connect(g).connect(this.fxBus);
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
    if (this.mode === 'electric') {
      // Akku tyhjä: invertteri sammuu laskevalla vinkunalla
      this.beep(3000, 0.9, 'sine', 0.04, 0, 400);
      this.beep(880, 0.15, 'square', 0.04, 0.9);
      this.beep(660, 0.25, 'square', 0.04, 1.05);
      return;
    }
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
    src.connect(f).connect(g).connect(this.fxBus);
    src.start(t, 0, 0.9);
    this.thump(0.5, 55);
    // Lasinsirpaleet
    for (let i = 0; i < 6; i++) this.beep(2500 + Math.random() * 2500, 0.08, 'triangle', 0.03, 0.05 + i * 0.05);
  }
}
