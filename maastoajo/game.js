// game.js — pelisilmukka, syöte, kamera, HUD, kaatumisen tunnistus ja ennätys.

'use strict';

const DT = 1 / 60;
const SPAWN_X = 2;
const BEST_KEY = 'maastoajo.best';
const UPSIDE_DOWN_LIMIT = 1.5; // sekuntia katollaan ennen game overia

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayText = document.getElementById('overlay-text');
const overlayButton = document.getElementById('overlay-button');

let W = 0;
let H = 0;
let ppm = 40; // pikseliä per metri

const game = {
  state: 'ready', // ready | playing | crashed | over
  world: null,
  terrain: null,
  car: null,
  distance: 0,
  best: Number(localStorage.getItem(BEST_KEY)) || 0,
  newRecord: false,
  upsideTimer: 0,
  crashTimer: 0,
  crashReason: '',
  camX: 0,
  camY: 0,
};

// ---------- Syöte ----------

const keys = { gas: false, brake: false };
const touch = { gas: false, brake: false };

const GAS_KEYS = ['ArrowRight', 'KeyD'];
const BRAKE_KEYS = ['ArrowLeft', 'KeyA'];

window.addEventListener('keydown', (e) => {
  if (GAS_KEYS.includes(e.code)) keys.gas = true;
  else if (BRAKE_KEYS.includes(e.code)) keys.brake = true;
  else if (['Enter', 'Space', 'KeyR'].includes(e.code)) onActionButton();
  else return;
  e.preventDefault();
  if (keys.gas && game.state === 'ready') startPlaying();
});
window.addEventListener('keyup', (e) => {
  if (GAS_KEYS.includes(e.code)) keys.gas = false;
  if (BRAKE_KEYS.includes(e.code)) keys.brake = false;
});
window.addEventListener('blur', () => {
  keys.gas = keys.brake = touch.gas = touch.brake = false;
});

function bindTouchButton(id, name) {
  const el = document.getElementById(id);
  const down = (e) => {
    e.preventDefault();
    el.setPointerCapture?.(e.pointerId);
    touch[name] = true;
    el.classList.add('pressed');
    if (name === 'gas' && game.state === 'ready') startPlaying();
  };
  const up = (e) => {
    e.preventDefault();
    touch[name] = false;
    el.classList.remove('pressed');
  };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
bindTouchButton('btn-gas', 'gas');
bindTouchButton('btn-brake', 'brake');

if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
  document.body.classList.add('touch');
}
window.addEventListener('touchstart', () => document.body.classList.add('touch'), {
  once: true,
});

overlayButton.addEventListener('click', onActionButton);

function onActionButton() {
  if (game.state === 'ready') startPlaying();
  else if (game.state === 'over') {
    newGame();
    startPlaying();
  }
}

function currentInput() {
  return {
    gas: keys.gas || touch.gas,
    brake: keys.brake || touch.brake,
  };
}

// ---------- Pelin tila ----------

function newGame() {
  if (game.car) game.car.destroy();
  const world = new planck.World({ gravity: planck.Vec2(0, -10) });
  const seed = (Math.random() * 2 ** 31) | 0;
  game.world = world;
  game.terrain = new Terrain(world, LEVELS.maaseutu, seed);
  game.terrain.update(SPAWN_X);
  const cfg = VEHICLE_CONFIG;
  const spawnY = game.terrain.heightAt(SPAWN_X) + cfg.wheelRadius - cfg.wheelY + 0.05;
  game.car = new Vehicle(world, SPAWN_X, spawnY, cfg);
  game.distance = 0;
  game.newRecord = false;
  game.upsideTimer = 0;
  game.crashTimer = 0;
  game.camX = SPAWN_X + 3;
  game.camY = spawnY + 1.5;
  game.state = 'ready';
  showOverlay(
    'Maastoajo',
    'Kaasu: → tai D · Jarru / peruutus: ← tai A\nIlmassa kaasu ja jarru kallistavat autoa.',
    'Aja!'
  );
}

function startPlaying() {
  game.state = 'playing';
  hideOverlay();
}

function crash(reason) {
  if (game.state !== 'playing') return;
  game.state = 'crashed';
  game.crashReason = reason;
  game.crashTimer = 1.2; // annetaan auton pyöriä hetki ennen ilmoitusta
  if (game.distance > game.best) {
    game.best = game.distance;
    game.newRecord = true;
    try {
      localStorage.setItem(BEST_KEY, String(game.best));
    } catch (e) {
      /* yksityinen selaustila tms. */
    }
  }
}

function gameOver() {
  game.state = 'over';
  const rec = game.newRecord ? 'Uusi ennätys!' : `Ennätys: ${game.best} m`;
  showOverlay(game.crashReason, `Matka: ${game.distance} m\n${rec}`, 'Aja uudelleen');
}

function showOverlay(title, text, button) {
  overlayTitle.textContent = title;
  overlayText.textContent = text;
  overlayButton.textContent = button;
  overlay.classList.remove('hidden');
}

function hideOverlay() {
  overlay.classList.add('hidden');
}

// ---------- Simulaatio ----------

function step() {
  const car = game.car;
  const input = game.state === 'playing' ? currentInput() : { gas: false, brake: false };
  car.update(input);
  game.world.step(DT, 8, 3);
  game.terrain.update(car.position.x);

  if (game.state === 'playing') {
    game.distance = Math.max(game.distance, Math.floor(car.position.x - SPAWN_X));

    // Kaatuminen: hytti osuu maahan selvästi kallistuneena, tai auto jää katolleen.
    const up = car.uprightness();
    if (car.cabinContacts > 0 && up < 0.5) crash('Katolleen!');
    game.upsideTimer = up < -0.2 ? game.upsideTimer + DT : 0;
    if (game.upsideTimer > UPSIDE_DOWN_LIMIT) crash('Katolleen!');
    if (car.position.y < -500) crash('Putosit!');
  } else if (game.state === 'crashed') {
    game.crashTimer -= DT;
    if (game.crashTimer <= 0) gameOver();
  }
}

// ---------- Piirto ----------

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width = W + 'px';
  canvas.style.height = H + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Näytetään n. 13 m pystysuunnassa, mutta myös kapealla ruudulla riittävästi eteenpäin.
  ppm = Math.max(16, Math.min(70, Math.min(H / 13, W / 22)));
}
window.addEventListener('resize', resize);

const ANCHOR_X = 0.35; // auton paikka ruudulla vaakasuunnassa
const ANCHOR_Y = 0.58;

function updateCamera(dt) {
  const car = game.car;
  const p = car.position;
  const v = car.chassis.getLinearVelocity();
  const lookAhead = Math.max(-3, Math.min(6, v.x * 0.35));
  const k = 1 - Math.exp(-dt * 4);
  game.camX += (p.x + lookAhead - game.camX) * k;
  game.camY += (p.y + 1 - game.camY) * (1 - Math.exp(-dt * 3));
}

function toScreen(x, y) {
  return [W * ANCHOR_X + (x - game.camX) * ppm, H * ANCHOR_Y - (y - game.camY) * ppm];
}

function render() {
  const { terrain, car, camX, camY } = game;
  terrain.drawBackground(ctx, W, H, camX, camY, ppm);

  const xMin = camX - (W * ANCHOR_X) / ppm;
  const xMax = camX + (W * (1 - ANCHOR_X)) / ppm;
  const yMin = camY - (H * (1 - ANCHOR_Y)) / ppm;

  ctx.save();
  ctx.translate(W * ANCHOR_X, H * ANCHOR_Y);
  ctx.scale(ppm, -ppm);
  ctx.translate(-camX, -camY);
  terrain.draw(ctx, xMin, xMax, yMin);
  car.draw(ctx);
  ctx.restore();

  drawMarkers(xMin, xMax);
  drawHud();
}

// Matkatolpat 100 m välein ja ennätyslippu.
function drawMarkers(xMin, xMax) {
  const t = game.terrain;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const start = Math.ceil((xMin - SPAWN_X) / 100) * 100;
  for (let d = Math.max(100, start); SPAWN_X + d <= xMax + 2; d += 100) {
    const x = SPAWN_X + d;
    const [sx, sy] = toScreen(x, t.heightAt(x));
    const hgt = 1.6 * ppm;
    ctx.fillStyle = '#6b4a2a';
    ctx.fillRect(sx - 0.05 * ppm, sy - hgt, 0.1 * ppm, hgt);
    ctx.fillStyle = '#f4efe0';
    const bw = 1.3 * ppm;
    const bh = 0.5 * ppm;
    ctx.fillRect(sx - bw / 2, sy - hgt - bh / 2, bw, bh);
    ctx.fillStyle = '#333';
    ctx.font = `bold ${Math.round(0.3 * ppm)}px system-ui, sans-serif`;
    ctx.fillText(`${d} m`, sx, sy - hgt);
  }

  if (game.best > 0) {
    const x = SPAWN_X + game.best;
    if (x >= xMin - 2 && x <= xMax + 2) {
      const [sx, sy] = toScreen(x, t.heightAt(x));
      const hgt = 2.6 * ppm;
      ctx.fillStyle = '#333';
      ctx.fillRect(sx - 0.04 * ppm, sy - hgt, 0.08 * ppm, hgt);
      ctx.fillStyle = '#e8b020';
      ctx.beginPath();
      ctx.moveTo(sx, sy - hgt);
      ctx.lineTo(sx + 0.9 * ppm, sy - hgt + 0.3 * ppm);
      ctx.lineTo(sx, sy - hgt + 0.6 * ppm);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${Math.round(0.28 * ppm)}px system-ui, sans-serif`;
      ctx.fillText('ENNÄTYS', sx, sy - hgt - 0.3 * ppm);
    }
  }
}

function drawHud() {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = '#fff';
  const big = Math.round(Math.max(24, Math.min(44, W / 18)));
  ctx.font = `800 ${big}px system-ui, sans-serif`;
  ctx.fillText(`${game.distance} m`, W / 2, 14);
  ctx.font = `600 ${Math.round(big * 0.45)}px system-ui, sans-serif`;
  ctx.fillText(`Ennätys: ${Math.max(game.best, game.distance)} m`, W / 2, 18 + big);
  ctx.restore();
}

// ---------- Silmukka ----------

let last = 0;
let acc = 0;

function frame(t) {
  const dt = Math.min(0.1, (t - last) / 1000 || 0);
  last = t;
  acc += dt;
  let steps = 0;
  while (acc >= DT && steps < 6) {
    step();
    acc -= DT;
    steps++;
  }
  if (steps === 6) acc = 0;
  updateCamera(dt);
  render();
  requestAnimationFrame(frame);
}

function boot() {
  resize();
  if (typeof planck === 'undefined') {
    showOverlay(
      'Fysiikkakirjasto puuttuu',
      'Planck.js ei latautunut. Tarkista nettiyhteys ja lataa sivu uudelleen.',
      'Lataa uudelleen'
    );
    overlayButton.onclick = () => location.reload();
    return;
  }
  newGame();
  requestAnimationFrame((t) => {
    last = t;
    requestAnimationFrame(frame);
  });
}

boot();
