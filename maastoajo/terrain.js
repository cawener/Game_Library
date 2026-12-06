// terrain.js — kentät, proseduraalinen maasto, kivikko-osuudet, puut sekä maaston piirto.
// Koordinaatit metreinä, y ylöspäin.

'use strict';

// ---------- Kentät ----------
// waves: maaston aallot, taajuus (rad/m) ja amplitudi alussa (a0) ja vaikeimmillaan (a1).
// rocks: kivikko-osuuksien tiheys ja pituus, null = ei kivikoita.
// drag: hidastava vastus (suo, hiekka).

const LEVELS = {
  maaseutu: {
    name: 'Maaseutu',
    desc: 'Peltoteitä, mäkiä ja kallioisia kivikkoja.',
    unlockCost: 0,
    friction: 0.9,
    drag: 0,
    hardAt: 1600,
    waves: [
      { freq: 0.018, a0: 4.0, a1: 15.0 },
      { freq: 0.045, a0: 2.0, a1: 6.0 },
      { freq: 0.11, a0: 0.6, a1: 2.4 },
      { freq: 0.35, a0: 0.05, a1: 0.4 },
    ],
    rocks: { first: 130, gapMin: 200, gapMax: 340, lenMin: 22, lenMax: 48, scale: 1 },
    trees: { density: 0.45, kinds: ['pine', 'birch', 'spruce'], snow: false },
    colors: {
      skyTop: '#6fb7e8',
      skyBottom: '#d8eef7',
      sun: 'rgba(255, 244, 200, 0.9)',
      hills: ['#a9c7b4', '#7fa889'],
      dirtTop: '#8a5a32',
      dirtBottom: '#4a2e19',
      top: '#5c9e2f',
      dust: '#a07850',
      topDark: '#447a22',
      rock: '#8d8880',
      rockDark: '#5e5a54',
      rockLight: '#b5b0a6',
    },
  },
  suo: {
    name: 'Suo',
    desc: 'Liukasta ja upottavaa. Pitkät matkat, vähän mäkiä.',
    unlockCost: 1500,
    friction: 0.62,
    drag: 0.18,
    hardAt: 1400,
    waves: [
      { freq: 0.02, a0: 2.0, a1: 7.0 },
      { freq: 0.06, a0: 1.0, a1: 3.0 },
      { freq: 0.2, a0: 0.3, a1: 1.1 },
      { freq: 0.5, a0: 0.05, a1: 0.3 },
    ],
    rocks: { first: 220, gapMin: 350, gapMax: 520, lenMin: 18, lenMax: 32, scale: 0.8 },
    trees: { density: 0.65, kinds: ['birch', 'pine', 'dead'], snow: false },
    colors: {
      skyTop: '#8fa7b3',
      skyBottom: '#dfe6e3',
      sun: 'rgba(255, 250, 225, 0.6)',
      hills: ['#9aab98', '#6f8a6b'],
      dirtTop: '#4e3b26',
      dirtBottom: '#2a1f14',
      top: '#7a8a3a',
      dust: '#5a4a34',
      topDark: '#55602a',
      rock: '#7b776c',
      rockDark: '#4f4b44',
      rockLight: '#a39e92',
    },
  },
  hiekkakuoppa: {
    name: 'Hiekkakuoppa',
    desc: 'Jyrkkiä hiekkadyynejä. Pito on huono.',
    unlockCost: 3000,
    friction: 0.6,
    drag: 0.08,
    hardAt: 1300,
    waves: [
      { freq: 0.03, a0: 4.0, a1: 11.0 },
      { freq: 0.08, a0: 1.5, a1: 4.5 },
      { freq: 0.16, a0: 0.2, a1: 0.9 },
    ],
    rocks: null,
    trees: { density: 0.18, kinds: ['pine'], snow: false },
    colors: {
      skyTop: '#7fb6dc',
      skyBottom: '#f1e8d2',
      sun: 'rgba(255, 238, 190, 0.95)',
      hills: ['#c9bfa0', '#a99d78'],
      dirtTop: '#d9b77a',
      dirtBottom: '#a8844c',
      top: '#e6c98f',
      dust: '#e8d3a2',
      topDark: '#c9a463',
      rock: '#9a8f7c',
      rockDark: '#6c6354',
      rockLight: '#c2b8a2',
    },
  },
  tunturi: {
    name: 'Tunturi',
    desc: 'Lumisia rinteitä ja paljon kivikkoa. Vaikein.',
    unlockCost: 5000,
    friction: 0.75,
    drag: 0,
    hardAt: 1200,
    waves: [
      { freq: 0.015, a0: 6.0, a1: 19.0 },
      { freq: 0.05, a0: 2.0, a1: 6.5 },
      { freq: 0.12, a0: 0.6, a1: 2.3 },
      { freq: 0.35, a0: 0.1, a1: 0.45 },
    ],
    rocks: { first: 90, gapMin: 120, gapMax: 230, lenMin: 26, lenMax: 60, scale: 1.2 },
    trees: { density: 0.22, kinds: ['spruce'], snow: true },
    colors: {
      skyTop: '#9cc3e0',
      skyBottom: '#eef4f8',
      sun: 'rgba(255, 255, 240, 0.8)',
      hills: ['#d5dde4', '#a7b5bf'],
      dirtTop: '#7c7468',
      dirtBottom: '#3f3a33',
      top: '#f4f7fa',
      dust: '#ffffff',
      topDark: '#c9d4dc',
      rock: '#858481',
      rockDark: '#55544f',
      rockLight: '#b2b1ab',
    },
  },
};
const LEVEL_ORDER = ['maaseutu', 'suo', 'hiekkakuoppa', 'tunturi'];

const TERRAIN_STEP = 0.25; // metriä pisteiden välillä
const CHUNK_LEN = 40; // metriä per fysiikkapala
const FLAT_START = 15; // tasainen lähtöalue
const KEEP_BEHIND = 60;
const KEEP_AHEAD = 120;
const TREE_CELL = 9;
const ROCK_FRICTION = 1.6; // kumi kalliota vasten pitää hyvin
const STAGE_LEN = 400; // vaiheen pituus (m)
const ROCK_MAX_D = 1.3; // kivikoiden vaikeus kasvaa vielä tämän verran

function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Deterministinen satunnaisluku 0..1 kokonaisluvuista (puiden paikat).
function hash01(a, b) {
  let h = Math.imul(a ^ 0x27d4eb2d, 0x165667b1) ^ Math.imul(b + 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

class Terrain {
  constructor(world, levelId, seed) {
    this.world = world;
    this.levelId = levelId;
    this.level = LEVELS[levelId];
    this.seed = seed;
    const rnd = mulberry32(seed);
    // Satunnaistetaan vaiheet ja hieman taajuuksia, jotta jokainen ajo on erilainen.
    this.waves = this.level.waves.map((w) => ({
      freq: w.freq * (0.85 + rnd() * 0.3),
      a0: w.a0,
      a1: w.a1,
      phase: rnd() * Math.PI * 2,
    }));
    this.zoneRng = mulberry32(seed ^ 0x5bd1e995);
    this.zones = [];
    this.nextZoneX = this.level.rocks ? this.level.rocks.first : Infinity;
    this.chunks = new Map(); // indeksi -> body

    // Näkymätön seinä lähdön takana, ettei autolla voi peruuttaa reunan yli.
    const wall = world.createBody();
    wall.createFixture(new planck.Edge(planck.Vec2(-8, -50), planck.Vec2(-8, 60)), {
      friction: 0.2,
      userData: 'ground',
    });
  }

  // Vaikeus vaiheittain: jokaisen STAGE_LEN-osuuden ajan tasainen, ja vaiheen
  // lopussa nousee seuraavalle tasolle. Kivikot jatkavat vaikeutumista yli 1:n.
  difficulty(x, cap = 1) {
    const s = Math.max(0, x) / STAGE_LEN;
    const stage = Math.floor(s);
    const ramp = stage + smoothstep(0.82, 1, s - stage);
    return Math.min(cap, 0.06 + (ramp * STAGE_LEN) / this.level.hardAt);
  }

  stageAt(x) {
    return Math.floor(Math.max(0, x) / STAGE_LEN);
  }

  // Aaltojen summa ilman kivikkoja.
  baseHeight(x) {
    if (x <= FLAT_START) return 0;
    const t = x - FLAT_START;
    const d = this.difficulty(x);
    let h = 0;
    for (const w of this.waves) {
      const amp = w.a0 + (w.a1 - w.a0) * d;
      h += amp * (Math.sin(t * w.freq + w.phase) - Math.sin(w.phase));
    }
    return h * smoothstep(0, 60, t);
  }

  // ---------- Kivikko-osuudet ----------

  ensureZones(x) {
    while (this.nextZoneX < x + 60) {
      const z = this.makeZone(this.nextZoneX);
      this.zones.push(z);
      const R = this.level.rocks;
      const d = this.difficulty(z.end, ROCK_MAX_D);
      const gap = R.gapMin + (R.gapMax - R.gapMin) * this.zoneRng();
      this.nextZoneX = z.end + gap * (1 - 0.3 * d);
    }
  }

  makeZone(start) {
    const r = this.zoneRng;
    const R = this.level.rocks;
    const d = this.difficulty(start, ROCK_MAX_D);
    const len = R.lenMin + (R.lenMax - R.lenMin) * (0.45 * d + 0.55 * r());
    const end = start + len;
    const baseStart = this.baseHeight(start);
    const baseEnd = this.baseHeight(end);

    // Profiili: tasanteita ja jyrkkiä kallioportaita tasoitetun maan päällä.
    const profile = [[start, 0], [start + 4, 0]];
    let x = start + 4;
    let h = 0;
    const maxStep = (0.18 + 0.45 * d) * R.scale;
    while (x < end - 8) {
      const up = h < 0.3 ? true : h > 1.8 ? false : r() < 0.6;
      const dh = Math.min(0.85, 0.12 + r() * maxStep) * (up ? 1 : -1);
      const face = Math.abs(dh) * Math.max(0.28, 0.6 - 0.25 * d) + 0.05;
      x += face;
      h = Math.max(0, h + dh);
      profile.push([x, h]);
      x += 1.4 - 0.6 * d + r() * 2.0;
      h = Math.max(0, h + (r() - 0.5) * 0.12);
      profile.push([x, h]);
    }
    profile.push([end, 0]);

    // Lohkareet: ellipsin pisteitä (aina kupera), osittain maan sisässä.
    const boulders = [];
    const count = Math.floor(len / (5.5 - 2.5 * d));
    for (let i = 0; i < count; i++) {
      const bx = start + 5 + r() * (len - 10);
      const w = (0.65 + r() * (0.55 + 0.6 * d)) * R.scale;
      const bh = w * (0.55 + 0.35 * r());
      const rot = (r() - 0.5) * 0.5;
      const n = 7;
      const local = [];
      for (let k = 0; k < n; k++) {
        const ang = ((k + (r() - 0.5) * 0.5) / n) * Math.PI * 2;
        const ex = Math.cos(ang) * w * 0.5;
        const ey = Math.sin(ang) * bh * 0.5;
        local.push([
          ex * Math.cos(rot) - ey * Math.sin(rot),
          ex * Math.sin(rot) + ey * Math.cos(rot),
        ]);
      }
      boulders.push({ x: bx, local, bh, verts: null });
    }

    return {
      start,
      end,
      baseStart,
      baseEnd,
      profile,
      boulders,
      // Vinssipuut: kalliomäntyjä kivikon sisällä ja yksi sen jälkeen.
      anchors: anchorsFor(start, end, r),
    };
  }

  zoneAt(x) {
    this.ensureZones(x);
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      if (x >= z.end) return null;
      if (x >= z.start) return z;
    }
    return null;
  }

  zonesInRange(x0, x1) {
    this.ensureZones(x1);
    return this.zones.filter((z) => z.end > x0 && z.start < x1);
  }

  profileAt(z, x) {
    const p = z.profile;
    let lo = 0;
    let hi = p.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (p[mid][0] <= x) lo = mid;
      else hi = mid;
    }
    const [x0, y0] = p[lo];
    const [x1, y1] = p[hi];
    if (x1 <= x0) return y1;
    return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }

  heightAt(x) {
    let h = this.baseHeight(x);
    const z = this.zoneAt(x);
    if (z) {
      const w = smoothstep(z.start, z.start + 4, x) * (1 - smoothstep(z.end - 4, z.end, x));
      const flat = z.baseStart + ((z.baseEnd - z.baseStart) * (x - z.start)) / (z.end - z.start);
      h += (flat - h) * w + this.profileAt(z, x);
    }
    return h;
  }

  isRocky(x) {
    return this.zoneAt(x) !== null;
  }

  // Maaston pisteet välillä [x0, x1]: tasavälinen ruudukko + kallioportaiden kulmat.
  points(x0, x1) {
    const xs = [];
    const g0 = Math.ceil(x0 / TERRAIN_STEP) * TERRAIN_STEP;
    xs.push(x0);
    for (let x = g0; x < x1; x += TERRAIN_STEP) xs.push(x);
    xs.push(x1);
    for (const z of this.zonesInRange(x0, x1)) {
      for (const [px] of z.profile) if (px > x0 && px < x1) xs.push(px);
    }
    xs.sort((a, b) => a - b);
    const pts = [];
    let last = -Infinity;
    for (const x of xs) {
      if (x - last < 0.03) continue;
      pts.push([x, this.heightAt(x)]);
      last = x;
    }
    return pts;
  }

  // ---------- Fysiikkapalat ----------

  update(carX) {
    const first = Math.floor((carX - KEEP_BEHIND) / CHUNK_LEN);
    const last = Math.floor((carX + KEEP_AHEAD) / CHUNK_LEN);
    for (let i = Math.max(first, -1); i <= last; i++) {
      if (!this.chunks.has(i)) this.chunks.set(i, this.createChunk(i));
    }
    for (const [i, body] of this.chunks) {
      if (i < first - 1 || i > last + 1) {
        this.world.destroyBody(body);
        this.chunks.delete(i);
      }
    }
  }

  createChunk(index) {
    const x0 = index * CHUNK_LEN;
    const x1 = x0 + CHUNK_LEN;
    const zones = this.zonesInRange(x0, x1);
    // Pala jaetaan osiin kivikoiden rajoilla, jotta kalliolle saadaan oma (suurempi) kitka.
    const cuts = [x0];
    for (const z of zones) {
      if (z.start > x0 && z.start < x1) cuts.push(z.start);
      if (z.end > x0 && z.end < x1) cuts.push(z.end);
    }
    cuts.push(x1);
    cuts.sort((a, b) => a - b);
    const body = this.world.createBody();
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i];
      const b = cuts[i + 1];
      if (b - a < 0.05) continue;
      const pts = this.points(a, b);
      if (pts.length < 2) continue;
      const chain = new planck.Chain(pts.map(([x, y]) => planck.Vec2(x, y)), false);
      // "Haamupisteet" naapureista, ettei pyörä nytkähdä saumoissa.
      const px = a - TERRAIN_STEP;
      const nx = b + TERRAIN_STEP;
      chain.setPrevVertex(planck.Vec2(px, this.heightAt(px)));
      chain.setNextVertex(planck.Vec2(nx, this.heightAt(nx)));
      const rocky = this.isRocky((a + b) / 2);
      body.createFixture(chain, {
        friction: rocky ? ROCK_FRICTION : this.level.friction,
        userData: 'ground',
      });
    }

    for (const z of zones) {
      for (const b of z.boulders) {
        if (b.x < x0 || b.x >= x1) continue;
        const gy = this.heightAt(b.x) - b.bh * 0.15;
        b.verts = b.local.map(([lx, ly]) => [b.x + lx, gy + ly]);
        body.createFixture(new planck.Polygon(b.verts.map(([x, y]) => planck.Vec2(x, y))), {
          friction: ROCK_FRICTION,
          userData: 'ground',
        });
      }
    }
    return body;
  }

  // ---------- Puut (koriste + vinssin kiinnityspisteet) ----------

  treesInRange(x0, x1) {
    const T = this.level.trees;
    const out = [];
    for (let i = Math.floor(x0 / TREE_CELL) - 1; i <= Math.floor(x1 / TREE_CELL) + 1; i++) {
      if (hash01(i, this.seed) > T.density) continue;
      const x = i * TREE_CELL + hash01(i, this.seed + 1) * (TREE_CELL - 2);
      if (x < 10 || x < x0 - 4 || x > x1 + 4 || this.isRocky(x)) continue;
      const kind = T.kinds[Math.floor(hash01(i, this.seed + 2) * T.kinds.length)];
      out.push({ x, kind, h: 4 + hash01(i, this.seed + 3) * 3 });
    }
    for (const z of this.zonesInRange(x0 - 10, x1 + 10)) {
      for (const ax of z.anchors) out.push({ x: ax, kind: 'pine', h: 5.5, anchor: true });
    }
    return out;
  }

  // Lähin puu edessä vinssiä varten.
  winchAnchor(carX, range) {
    let best = null;
    for (const t of this.treesInRange(carX + 1.5, carX + range)) {
      if (t.x < carX + 1.5 || t.x > carX + range) continue;
      if (!best || t.x < best.x) best = t;
    }
    if (!best) return null;
    return { x: best.x, y: this.heightAt(best.x) + 0.8 };
  }

  // ---------- Piirto ----------

  // Taivas ja parallaksikukkulat. Piirretään ruutukoordinaateissa.
  drawBackground(ctx, w, h, camX, camY, ppm) {
    const C = this.level.colors;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, C.skyTop);
    sky.addColorStop(1, C.skyBottom);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = C.sun;
    ctx.beginPath();
    ctx.arc(w * 0.8, h * 0.18, Math.min(w, h) * 0.06, 0, Math.PI * 2);
    ctx.fill();

    this.drawHillLayer(ctx, w, h, camX, camY, ppm, 0.15, C.hills[0], 0.55, 0.004, 90);
    this.drawHillLayer(ctx, w, h, camX, camY, ppm, 0.35, C.hills[1], 0.68, 0.009, 50);
  }

  drawHillLayer(ctx, w, h, camX, camY, ppm, factor, color, baseFrac, freq, amp) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, h);
    const offset = camX * ppm * factor;
    const yShift = camY * ppm * factor * 0.3;
    for (let sx = 0; sx <= w + 10; sx += 10) {
      const u = sx + offset;
      const y =
        h * baseFrac +
        yShift -
        amp * (Math.sin(u * freq) * 0.6 + Math.sin(u * freq * 2.3 + 1.7) * 0.4);
      ctx.lineTo(sx, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
  }

  drawTrees(ctx, xMin, xMax) {
    const snow = this.level.trees.snow;
    for (const t of this.treesInRange(xMin - 3, xMax + 3)) {
      const y = this.heightAt(t.x);
      drawTree(ctx, t.x, y, t.h, t.kind, snow, t.anchor);
    }
  }

  // Maa, pinta ja kivikot maailmakoordinaateissa (konteksti valmiiksi muunnettu).
  draw(ctx, xMin, xMax, yMin) {
    const C = this.level.colors;
    const pts = this.points(xMin - 1, xMax + 1);
    const bottom = yMin - 5;

    const dirt = ctx.createLinearGradient(0, pts[0][1], 0, bottom);
    dirt.addColorStop(0, C.dirtTop);
    dirt.addColorStop(1, C.dirtBottom);
    ctx.fillStyle = dirt;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], bottom);
    for (const [x, y] of pts) ctx.lineTo(x, y);
    ctx.lineTo(pts[pts.length - 1][0], bottom);
    ctx.closePath();
    ctx.fill();

    const zones = this.zonesInRange(xMin - 1, xMax + 1);
    const inZone = (x) => zones.some((z) => x >= z.start + 1.5 && x <= z.end - 1.5);

    // Kivikoiden kalliopinta: harmaa vyöhyke pinnan alla.
    for (const z of zones) {
      const zp = pts.filter(([x]) => x >= z.start + 1.5 && x <= z.end - 1.5);
      if (zp.length < 2) continue;
      ctx.fillStyle = C.rock;
      ctx.beginPath();
      zp.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      for (let i = zp.length - 1; i >= 0; i--) ctx.lineTo(zp[i][0], zp[i][1] - 1.4);
      ctx.closePath();
      ctx.fill();
      // Halkeamia
      ctx.strokeStyle = C.rockDark;
      ctx.lineWidth = 0.04;
      // Halkeamat kiinteissä maailman kohdissa, jotta ne eivät liiku kameran mukana.
      ctx.beginPath();
      const c0 = Math.max(z.start + 2, Math.floor(xMin / 1.6) * 1.6);
      const c1 = Math.min(z.end - 2, xMax + 1);
      for (let cx = c0; cx < c1; cx += 1.6) {
        const k = Math.round(cx / 1.6);
        const x = cx + hash01(k, this.seed + 7) * 0.9;
        const y = this.heightAt(x);
        const len = 0.35 + hash01(k, this.seed + 8) * 0.6;
        const tilt = (hash01(k, this.seed + 9) - 0.5) * 0.5;
        ctx.moveTo(x, y - 0.08);
        ctx.lineTo(x + tilt, y - len);
      }
      ctx.stroke();
      ctx.strokeStyle = C.rockLight;
      ctx.lineWidth = 0.08;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      zp.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }

    // Pintakerros (ruoho/lumi/hiekka) kivikoiden ulkopuolella.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const strokeSurface = (color, width, dy) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      let pen = false;
      for (const [x, y] of pts) {
        if (inZone(x)) {
          pen = false;
          continue;
        }
        if (pen) ctx.lineTo(x, y + dy);
        else ctx.moveTo(x, y + dy);
        pen = true;
      }
      ctx.stroke();
    };
    strokeSurface(C.topDark, 0.55, -0.12);
    strokeSurface(C.top, 0.3, 0);

    // Lohkareet
    for (const z of zones) {
      for (const b of z.boulders) {
        if (b.x < xMin - 2 || b.x > xMax + 2) continue;
        if (!b.verts) {
          const gy = this.heightAt(b.x) - b.bh * 0.15;
          b.verts = b.local.map(([lx, ly]) => [b.x + lx, gy + ly]);
        }
        const top = Math.max(...b.verts.map((v) => v[1]));
        const g = ctx.createLinearGradient(0, top, 0, top - b.bh);
        g.addColorStop(0, C.rockLight);
        g.addColorStop(1, C.rockDark);
        ctx.fillStyle = g;
        ctx.beginPath();
        b.verts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.lineWidth = 0.03;
        ctx.stroke();
      }
    }
  }
}

function anchorsFor(start, end, r) {
  const out = [];
  for (let x = start + 12 + r() * 4; x < end - 4; x += 12 + r() * 5) out.push(x);
  out.push(end + 3 + r() * 3);
  return out;
}

function drawTree(ctx, x, y, h, kind, snow, anchor) {
  if (kind === 'birch') {
    ctx.fillStyle = '#eeeae0';
    ctx.fillRect(x - 0.12, y - 0.3, 0.24, h * 0.75);
    ctx.fillStyle = '#333';
    for (let k = 0; k < 5; k++) ctx.fillRect(x - 0.12, y + 0.4 + k * h * 0.13, 0.12, 0.06);
    ctx.fillStyle = '#7fae4a';
    for (const [dx, dy, r] of [[0, 0.8, 0.32], [-0.25, 0.62, 0.22], [0.28, 0.6, 0.24]]) {
      ctx.beginPath();
      ctx.arc(x + dx * h * 0.5, y + h * dy, h * r * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }
  if (kind === 'dead') {
    ctx.strokeStyle = '#5a4a3a';
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.18;
    ctx.beginPath();
    ctx.moveTo(x, y - 0.3);
    ctx.lineTo(x, y + h * 0.8);
    ctx.moveTo(x, y + h * 0.45);
    ctx.lineTo(x + 0.6, y + h * 0.65);
    ctx.moveTo(x, y + h * 0.6);
    ctx.lineTo(x - 0.5, y + h * 0.75);
    ctx.stroke();
    return;
  }
  // Mänty/kuusi
  ctx.fillStyle = '#5b4030';
  ctx.fillRect(x - 0.14, y - 0.3, 0.28, h * (kind === 'pine' ? 0.6 : 0.4));
  const layers = kind === 'pine' ? 2 : 4;
  const base = kind === 'pine' ? h * 0.45 : h * 0.15;
  for (let k = 0; k < layers; k++) {
    const t = k / layers;
    const ly = y + base + (h - base) * t * 0.85;
    const half = (kind === 'pine' ? 1.0 : 1.3) * (1 - t * 0.7);
    ctx.fillStyle = kind === 'pine' ? '#3f6b35' : '#2f5a35';
    ctx.beginPath();
    ctx.moveTo(x - half, ly);
    ctx.lineTo(x + half, ly);
    ctx.lineTo(x, ly + (h - base) * (kind === 'pine' ? 0.6 : 0.45));
    ctx.closePath();
    ctx.fill();
    if (snow) {
      ctx.fillStyle = '#f4f7fa';
      ctx.beginPath();
      ctx.moveTo(x - half * 0.45, ly + (h - base) * 0.25);
      ctx.lineTo(x + half * 0.45, ly + (h - base) * 0.25);
      ctx.lineTo(x, ly + (h - base) * 0.45);
      ctx.closePath();
      ctx.fill();
    }
  }
  if (anchor) {
    // Puunsuojaliina vinssiä varten
    ctx.fillStyle = '#e0a020';
    ctx.fillRect(x - 0.17, y + 0.6, 0.34, 0.25);
  }
}
