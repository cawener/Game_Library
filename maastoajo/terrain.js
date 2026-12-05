// terrain.js — proseduraalinen maasto: korkeusfunktio, fysiikkapalat ja piirto.
// Koordinaatit metreinä, y ylöspäin.

'use strict';

// Kentän ulkoasu ja maaston parametrit. Myöhemmin: suo, tunturi, hiekkakuoppa.
const LEVELS = {
  maaseutu: {
    name: 'Maaseutu',
    skyTop: '#6fb7e8',
    skyBottom: '#d8eef7',
    farHills: '#a9c7b4',
    nearHills: '#7fa889',
    dirtTop: '#8a5a32',
    dirtBottom: '#4a2e19',
    grass: '#5c9e2f',
    grassDark: '#447a22',
    friction: 0.9,
    // Aallot: taajuus (rad/m) ja amplitudi alussa (a0) ja vaikeimmillaan (a1).
    waves: [
      { freq: 0.018, a0: 4.0, a1: 16.0 },
      { freq: 0.045, a0: 2.0, a1: 6.0 },
      { freq: 0.11, a0: 0.6, a1: 2.5 },
      { freq: 0.35, a0: 0.05, a1: 0.45 },
    ],
    hardAt: 2500, // metriä, jossa vaikeus on maksimissaan
  },
};

const TERRAIN_STEP = 1; // metriä pisteiden välillä
const CHUNK_LEN = 40; // metriä per fysiikkapala
const FLAT_START = 15; // tasainen lähtöalue
const KEEP_BEHIND = 60;
const KEEP_AHEAD = 120;

function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

class Terrain {
  constructor(world, level, seed) {
    this.world = world;
    this.level = level;
    const rnd = mulberry32(seed);
    // Satunnaistetaan vaiheet ja hieman taajuuksia, jotta jokainen ajo on erilainen.
    this.waves = level.waves.map((w) => ({
      freq: w.freq * (0.85 + rnd() * 0.3),
      a0: w.a0,
      a1: w.a1,
      phase: rnd() * Math.PI * 2,
    }));
    this.chunks = new Map(); // indeksi -> body

    // Näkymätön seinä lähdön takana, ettei autolla voi peruuttaa reunan yli.
    const wall = world.createBody();
    wall.createFixture(new planck.Edge(planck.Vec2(-8, -50), planck.Vec2(-8, 50)), {
      friction: 0.2,
      userData: 'ground',
    });
  }

  // Vaikeus 0..1 matkan mukaan.
  difficulty(x) {
    return Math.min(1, Math.max(0, x / this.level.hardAt));
  }

  heightAt(x) {
    if (x <= FLAT_START) return 0;
    const t = x - FLAT_START;
    const d = this.difficulty(x);
    let h = 0;
    for (const w of this.waves) {
      const amp = w.a0 + (w.a1 - w.a0) * d;
      // Vähennetään sin(phase), jotta käyrä alkaa nollasta lähtöalueen jälkeen.
      h += amp * (Math.sin(t * w.freq + w.phase) - Math.sin(w.phase));
    }
    return h * smoothstep(0, 60, t);
  }

  // Luo palat auton ympärille ja poistaa kaukaiset.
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
    const verts = [];
    for (let x = x0; x <= x0 + CHUNK_LEN + 1e-6; x += TERRAIN_STEP) {
      verts.push(planck.Vec2(x, this.heightAt(x)));
    }
    const chain = new planck.Chain(verts, false);
    // "Haamupisteet" naapuripaloista, ettei pyörä nytkähdä palojen saumassa.
    const px = x0 - TERRAIN_STEP;
    const nx = x0 + CHUNK_LEN + TERRAIN_STEP;
    chain.setPrevVertex(planck.Vec2(px, this.heightAt(px)));
    chain.setNextVertex(planck.Vec2(nx, this.heightAt(nx)));
    const body = this.world.createBody();
    body.createFixture(chain, { friction: this.level.friction, userData: 'ground' });
    return body;
  }

  // Taivas ja parallaksikukkulat. Piirretään ruutukoordinaateissa.
  drawBackground(ctx, w, h, camX, camY, ppm) {
    const L = this.level;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, L.skyTop);
    sky.addColorStop(1, L.skyBottom);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Aurinko
    ctx.fillStyle = 'rgba(255, 244, 200, 0.9)';
    ctx.beginPath();
    ctx.arc(w * 0.8, h * 0.18, Math.min(w, h) * 0.06, 0, Math.PI * 2);
    ctx.fill();

    this.drawHillLayer(ctx, w, h, camX, camY, ppm, 0.15, L.farHills, 0.55, 0.004, 90);
    this.drawHillLayer(ctx, w, h, camX, camY, ppm, 0.35, L.nearHills, 0.68, 0.009, 50);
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

  // Maa ja ruoho maailmakoordinaateissa (konteksti valmiiksi muunnettu).
  draw(ctx, xMin, xMax, yMin) {
    const L = this.level;
    const x0 = Math.floor(xMin / TERRAIN_STEP) * TERRAIN_STEP;
    const pts = [];
    for (let x = x0; x <= xMax + TERRAIN_STEP; x += TERRAIN_STEP) {
      pts.push([x, this.heightAt(x)]);
    }
    const bottom = yMin - 5;

    const dirt = ctx.createLinearGradient(0, pts[0][1], 0, bottom);
    dirt.addColorStop(0, L.dirtTop);
    dirt.addColorStop(1, L.dirtBottom);
    ctx.fillStyle = dirt;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], bottom);
    for (const [x, y] of pts) ctx.lineTo(x, y);
    ctx.lineTo(pts[pts.length - 1][0], bottom);
    ctx.closePath();
    ctx.fill();

    // Ruohoreuna: kaksi päällekkäistä viivaa.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = L.grassDark;
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y - 0.12) : ctx.moveTo(x, y - 0.12)));
    ctx.stroke();
    ctx.strokeStyle = L.grass;
    ctx.lineWidth = 0.3;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  }
}
