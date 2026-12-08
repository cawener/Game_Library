// missions.js — tehtävät: kolme kerrallaan, palkinto kolikoina.
// Edistyminen tarkistetaan ajon aikana; lista jatkuu vaikeampana loputtomiin.

'use strict';

const MISSION_BASE = [
  { type: 'distance', v: 400, reward: 150 },
  { type: 'air', v: 12, reward: 150 },
  { type: 'wheelie', v: 5, reward: 150 },
  { type: 'coins', v: 250, reward: 200 },
  { type: 'stage', v: 3, reward: 250 },
  { type: 'flips', v: 1, reward: 300 },
  { type: 'distance', v: 1000, reward: 300 },
  { type: 'air', v: 25, reward: 300 },
  { type: 'wheelie', v: 15, reward: 350 },
  { type: 'rocks', v: 3, reward: 300 },
  { type: 'coins', v: 700, reward: 400 },
  { type: 'stage', v: 5, reward: 500 },
  { type: 'pits', v: 2, reward: 300 },
  { type: 'crates', v: 6, reward: 250 },
];

const MISSION_TEXT = {
  distance: (v) => `Aja ${v} m yhdellä ajolla`,
  air: (v) => `Lennä ${v} m yhdellä hypyllä`,
  wheelie: (v) => `Keuli ${v} m yhteen menoon`,
  coins: (v) => `Poimi ${v} kolikon arvosta kolikoita yhdellä ajolla`,
  stage: (v) => `Pääse vaiheeseen ${v}`,
  flips: (v) => (v === 1 ? 'Tee voltti' : `Tee ${v} volttia yhdellä ajolla`),
  rocks: (v) => `Selviä ${v} kivikon läpi yhdellä ajolla`,
  pits: (v) => `Selviä ${v} mutakuopan tai hangen läpi yhdellä ajolla`,
  crates: (v) => `Riko ${v} puulaatikkoa yhdellä ajolla`,
};

// i:s tehtävä: peruslista toistuu kasvavin tavoittein.
function missionAt(i) {
  const n = MISSION_BASE.length;
  const m = MISSION_BASE[i % n];
  const round = Math.floor(i / n);
  const mul = 1 + round * 0.6;
  const v = ['stage', 'flips', 'rocks', 'pits'].includes(m.type) ? m.v + round * 2 : Math.round(m.v * mul);
  return { i, type: m.type, v, reward: Math.round(m.reward * (1 + round * 0.5)), text: MISSION_TEXT[m.type](v) };
}

// Aktiiviset tehtävät: kolme pienintä suorittamatonta.
function activeMissions(save) {
  const done = save.missionsDone || [];
  const out = [];
  for (let i = 0; out.length < 3 && i < done.length + 3; i++) {
    if (!done.includes(i)) out.push(missionAt(i));
  }
  return out;
}

// Ajon arvo tehtävätyypille.
function missionValue(type, run) {
  switch (type) {
    case 'distance':
      return run.distance;
    case 'air':
      return run.maxAir;
    case 'wheelie':
      return run.maxWheelie;
    case 'coins':
      return run.coins;
    case 'stage':
      return run.stage + 1;
    case 'flips':
      return run.flips;
    case 'rocks':
      return run.rocks;
    case 'pits':
      return run.pits || 0;
    case 'crates':
      return run.crates || 0;
    default:
      return 0;
  }
}

// Palauttaa juuri suoritetut tehtävät ja merkitsee ne tehdyiksi.
function checkMissions(save, run) {
  const finished = [];
  for (const m of activeMissions(save)) {
    if (missionValue(m.type, run) >= m.v) {
      save.missionsDone = [...(save.missionsDone || []), m.i];
      finished.push(m);
    }
  }
  return finished;
}

function renderMissions(save, run) {
  const box = el('div', 'missions');
  for (const m of activeMissions(save)) {
    const row = el('div', 'mission');
    const val = run ? Math.min(m.v, Math.floor(missionValue(m.type, run))) : null;
    const txt = el('span', null, m.text + (val !== null && val > 0 ? `  (${val}/${m.v})` : ''));
    row.append(txt, coinLabel(m.reward));
    box.append(row);
  }
  return box;
}
