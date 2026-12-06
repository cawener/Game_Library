// vehicle.js — Toyota Land Cruiser BJ40 (hardtop): fysiikka ja piirto.
// Paikalliset koordinaatit metreinä, y ylöspäin, keula +x-suuntaan.
// Mitat (BJ40 hardtop): akseliväli 2285 mm, pituus ~3870 mm, korkeus ~1950 mm,
// etuylitys 705 mm, takaylitys 880 mm. Origo akselien puolivälissä.

'use strict';

const TIRE_SIZES = [
  { inch: 31, r: 0.395 },
  { inch: 33, r: 0.42 },
  { inch: 35, r: 0.445 },
];

const VEHICLE_BASE = {
  rearWheelX: -1.1425,
  frontWheelX: 1.1425,
  wheelY: -0.45, // pyörän napa suhteessa koriin levossa
  wheelDensity: 1.2,
  reverseSpeed: 6,
  brakeTorque: 110,
  rollResistTorque: 1.5,
  lowSpeed: 4.2, // alavaihde (4L)
  lowTorqueMul: 2.2,
  airControl: 5.5, // kulmakiihtyvyys ilmassa (rad/s²)
  maxAirSpin: 4.5,
  winchForce: 1.3, // kertaa auton paino
  winchRange: 22,
  bodyColor: '#a8382c', // "Freeborn Red"
  bodyShade: '#86291f',
  roofColor: '#f1ede2',
  roofShade: '#cfc9b8',
};

// Päivitystasot -> ajoarvot.
function buildVehicleConfig(up) {
  const tire = TIRE_SIZES[up.tires] || TIRE_SIZES[0];
  return {
    ...VEHICLE_BASE,
    wheelRadius: tire.r,
    tireInch: tire.inch,
    tireFriction: 0.92 + 0.07 * up.tires,
    motorTorque: 50 + 10 * up.engine,
    maxSpeed: 15 + 1.3 * up.engine,
    suspensionHz: 3.6 + 0.18 * up.suspension,
    suspensionDamping: 0.5 + 0.07 * up.suspension,
    fuelCapacity: 100 + 30 * up.tank,
    hasWinch: up.winch > 0,
  };
}

// Korin mittapisteet (x). Maanpinta on levossa n. y = -0,85.
const BJ40 = {
  bumper: 1.86, // etupuskurin kärki (1,1425 + 0,705 + puskuri)
  nose: 1.76, // lokasuojan etureuna
  cowl: 0.72, // oven etureuna / tuulilasin juuri
  wsTop: 0.66, // tuulilasin yläreuna
  bPillar: -0.36, // oven takareuna
  rear: -2.02, // korin takapää (takaylitys 880 mm)
};

const V2 = (p) => planck.Vec2(p[0], p[1]);

class Vehicle {
  constructor(world, x, y, cfg, level) {
    this.world = world;
    this.cfg = cfg;

    this.chassis = world.createBody({
      type: 'dynamic',
      position: planck.Vec2(x, y),
      linearDamping: level.drag || 0,
    });
    const part = (pts, density, friction, userData) =>
      this.chassis.createFixture(new planck.Polygon(pts.map(V2)), { density, friction, userData });
    // Alakori (painava -> matala painopiste)
    part([[-2.02, -0.3], [1.76, -0.3], [1.76, 0.3], [-2.02, 0.3]], 1.8, 0.4, 'chassis');
    // Raskas tikasrunko alhaalla -> matalampi painopiste
    part([[-1.6, -0.42], [1.6, -0.42], [1.6, -0.3], [-1.6, -0.3]], 7, 0.4, 'chassis');
    // Hardtop (osuminen maahan kallistuneena = kaatuminen)
    part([[-2.02, 0.3], [0.72, 0.3], [0.66, 1.08], [-1.9, 1.11]], 0.4, 0.4, 'cabin');
    // Puskurit
    part([[1.6, -0.42], [1.86, -0.42], [1.86, -0.24], [1.6, -0.24]], 1, 0.3, 'chassis');
    part([[-2.1, -0.42], [-1.94, -0.42], [-1.94, -0.26], [-2.1, -0.26]], 0.5, 0.3, 'chassis');

    // Jousen painuma auton painon alla. Pyörät asennetaan sen verran alemmas
    // (ja kori ylemmäs), että levossa kori on oikealla korkeudella.
    const wheelMass = cfg.wheelDensity * Math.PI * cfg.wheelRadius ** 2;
    const chassisMass = this.chassis.getMass();
    const effMass = 1 / (1 / chassisMass + 1 / wheelMass);
    const k = effMass * (2 * Math.PI * cfg.suspensionHz) ** 2;
    const sag = (chassisMass * 10) / 2 / k;
    y += sag;
    this.chassis.setPosition(planck.Vec2(x, y));

    this.wheels = [];
    this.joints = [];
    for (const wx of [cfg.rearWheelX, cfg.frontWheelX]) {
      const wheel = world.createBody({
        type: 'dynamic',
        position: planck.Vec2(x + wx, y + cfg.wheelY - sag),
        angularDamping: 0.05,
      });
      wheel.createFixture(new planck.Circle(cfg.wheelRadius), {
        density: cfg.wheelDensity,
        friction: cfg.tireFriction,
        userData: 'wheel',
      });
      const joint = world.createJoint(
        new planck.WheelJoint(
          {
            enableMotor: true,
            motorSpeed: 0,
            maxMotorTorque: cfg.rollResistTorque,
            frequencyHz: cfg.suspensionHz,
            dampingRatio: cfg.suspensionDamping,
          },
          this.chassis,
          wheel,
          wheel.getPosition(),
          planck.Vec2(0, 1)
        )
      );
      this.wheels.push(wheel);
      this.joints.push(joint);
    }
    this.bodies = [this.chassis, ...this.wheels];
    this.capture();

    this.winchTarget = null;
    this.wheelContacts = 0;
    this.cabinContacts = 0;
    this.onBegin = (c) => this.countContact(c, +1);
    this.onEnd = (c) => this.countContact(c, -1);
    world.on('begin-contact', this.onBegin);
    world.on('end-contact', this.onEnd);
  }

  countContact(contact, delta) {
    const a = contact.getFixtureA();
    const b = contact.getFixtureB();
    let part = null;
    if (a.getUserData() === 'ground') part = b.getUserData();
    else if (b.getUserData() === 'ground') part = a.getUserData();
    if (part === 'wheel') this.wheelContacts += delta;
    else if (part === 'cabin') this.cabinContacts += delta;
  }

  destroy() {
    this.world.off('begin-contact', this.onBegin);
    this.world.off('end-contact', this.onEnd);
    for (const b of this.bodies) this.world.destroyBody(b);
  }

  get position() {
    return this.chassis.getPosition();
  }

  totalMass() {
    return this.bodies.reduce((m, b) => m + b.getMass(), 0);
  }

  get airborne() {
    return this.wheelContacts <= 0;
  }

  forwardSpeed() {
    const v = this.chassis.getLinearVelocity();
    const a = this.chassis.getAngle();
    return v.x * Math.cos(a) + v.y * Math.sin(a);
  }

  // 1 = pystyssä, -1 = katollaan.
  uprightness() {
    return Math.cos(this.chassis.getAngle());
  }

  // Pyörien keskimääräinen kehänopeus (moottoriääntä varten).
  wheelSpeed() {
    let s = 0;
    for (const w of this.wheels) s += Math.abs(w.getAngularVelocity());
    return (s / this.wheels.length) * this.cfg.wheelRadius;
  }

  // Tallennetaan edellinen tila piirron interpolointia varten.
  capture() {
    this.prev = this.bodies.map((b) => {
      const p = b.getPosition();
      return { x: p.x, y: p.y, a: b.getAngle() };
    });
  }

  lerped(i, alpha) {
    const b = this.bodies[i];
    const p = b.getPosition();
    const q = this.prev[i];
    return {
      x: q.x + (p.x - q.x) * alpha,
      y: q.y + (p.y - q.y) * alpha,
      a: q.a + (b.getAngle() - q.a) * alpha,
    };
  }

  // input = { gas, brake, low, winch: {x,y}|null, noFuel }
  update(input) {
    const cfg = this.cfg;
    const r = cfg.wheelRadius;
    const low = input.low;
    const torqueMul = low ? cfg.lowTorqueMul : 1;
    let speed = 0;
    let torque = cfg.rollResistTorque;
    const gas = input.gas && !input.noFuel;
    const reverse = input.brake && !input.noFuel;

    if (gas) {
      // Pyörän positiivinen kulmanopeus on vastapäivään, joten eteenpäin on negatiivinen.
      speed = -(low ? cfg.lowSpeed : cfg.maxSpeed) / r;
      torque = cfg.motorTorque * torqueMul;
    } else if (input.brake) {
      if (this.forwardSpeed() > 0.8 || !reverse) {
        speed = 0;
        torque = cfg.brakeTorque * torqueMul;
      } else {
        speed = (low ? cfg.lowSpeed * 0.7 : cfg.reverseSpeed) / r;
        torque = cfg.motorTorque * 0.7 * torqueMul;
      }
    } else if (low) {
      // Alavaihteella moottorijarrutus pitää auton paikallaan rinteessä.
      torque = cfg.motorTorque * 0.8;
    }
    for (const j of this.joints) {
      j.setMotorSpeed(speed);
      j.setMaxMotorTorque(torque);
    }

    // Ilmassa kaasu kallistaa keulaa ylös, jarru alas.
    if (this.airborne && (input.gas || input.brake)) {
      const dir = input.gas ? 1 : -1;
      const w = this.chassis.getAngularVelocity();
      if (dir * w < cfg.maxAirSpin) {
        this.chassis.applyTorque(dir * this.chassis.getInertia() * cfg.airControl, true);
      }
    }

    // Vinssi vetää puskurista kohti puuta.
    this.winchTarget = null;
    if (input.winch && cfg.hasWinch) {
      const hook = this.chassis.getWorldPoint(planck.Vec2(1.88, -0.33));
      const dx = input.winch.x - hook.x;
      const dy = input.winch.y - hook.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1.2) {
        this.winchTarget = input.winch;
        const v = this.chassis.getLinearVelocity();
        const towards = (v.x * dx + v.y * dy) / dist;
        if (towards < 2.5) {
          // Veto painopisteeseen (ei kaada autoa), pystykomponentti rajattu ettei auto nouse ilmaan.
          const weight = this.totalMass() * 10;
          const f = (cfg.winchForce * weight) / dist;
          const fy = Math.max(-0.7 * weight, Math.min(0.7 * weight, dy * f));
          this.chassis.applyForceToCenter(planck.Vec2(dx * f, fy), true);
        }
      }
    }
  }

  // ---------- Piirto ----------

  draw(ctx, alpha) {
    const cfg = this.cfg;
    const c = this.lerped(0, alpha);
    const wheels = [this.lerped(1, alpha), this.lerped(2, alpha)];
    const cos = Math.cos(c.a);
    const sin = Math.sin(c.a);
    const local = wheels.map((w) => {
      const dx = w.x - c.x;
      const dy = w.y - c.y;
      return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
    });

    // Vinssivaijeri
    if (this.winchTarget) {
      const hx = c.x + 1.88 * cos + 0.33 * sin;
      const hy = c.y + 1.88 * sin - 0.33 * cos;
      ctx.strokeStyle = '#222';
      ctx.lineWidth = 0.04;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(this.winchTarget.x, this.winchTarget.y);
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.a);
    this.drawUnderbody(ctx, local);
    this.drawBody(ctx);
    ctx.restore();

    wheels.forEach((w) => this.drawWheel(ctx, w));

    // Lokasuojien reunat pyörien päälle
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.a);
    ctx.strokeStyle = cfg.bodyShade;
    ctx.lineWidth = 0.06;
    ctx.lineCap = 'butt';
    for (const [cx, cy, r] of this.archGeometry()) {
      const a0 = Math.asin(Math.min(1, (-0.3 - cy) / r));
      ctx.beginPath();
      ctx.arc(cx, cy, r, Math.PI - a0, a0, true);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Pyöränaukot: [keskipiste x, y, säde]
  archGeometry() {
    const c = this.cfg;
    return [
      [c.rearWheelX, -0.42, 0.48],
      [c.frontWheelX, -0.42, 0.48],
    ];
  }

  drawUnderbody(ctx, wheelsLocal) {
    const cfg = this.cfg;
    // Runkopalkki
    ctx.fillStyle = '#1e1e1e';
    ctx.fillRect(-1.75, -0.42, 3.5, 0.13);
    // Lehtijouset ja iskunvaimentimet
    const axles = [cfg.rearWheelX, cfg.frontWheelX];
    wheelsLocal.forEach((w, i) => {
      const ax = axles[i];
      const p0 = [ax - 0.5, -0.36];
      const p2 = [ax + 0.5, -0.36];
      const m = [w.x, w.y + 0.12];
      const cx = 2 * m[0] - 0.5 * (p0[0] + p2[0]);
      const cy = 2 * m[1] - 0.5 * (p0[1] + p2[1]);
      ctx.strokeStyle = '#262626';
      ctx.lineCap = 'round';
      for (const [lw, off] of [[0.06, 0], [0.04, -0.05]]) {
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(p0[0] + (off ? 0.12 : 0), p0[1] + off);
        ctx.quadraticCurveTo(cx, cy + off, p2[0] - (off ? 0.12 : 0), p2[1] + off);
        ctx.stroke();
      }
      ctx.strokeStyle = '#555';
      ctx.lineWidth = 0.05;
      ctx.beginPath();
      ctx.moveTo(ax + 0.28, -0.32);
      ctx.lineTo(w.x + 0.14, w.y + 0.05);
      ctx.stroke();
    });
  }

  drawBody(ctx) {
    const cfg = this.cfg;
    const poly = (pts) => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
    };
    const box = (x0, y0, x1, y1, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    };
    const line = (pts, color, width) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    };
    const [rear, front] = this.archGeometry();
    const B = BJ40; // mittapisteet

    // Puskurit: suora palkki edessä, kulmapuskurit takana
    box(1.6, -0.42, B.bumper, -0.24, '#262626');
    box(1.62, -0.31, B.bumper, -0.29, '#5c5c5c');
    box(-2.1, -0.42, -1.94, -0.26, '#262626');

    // Vinssi etupuskurissa
    if (cfg.hasWinch) {
      box(1.68, -0.24, 1.86, -0.1, '#3d3d3d');
      box(1.7, -0.21, 1.84, -0.13, '#8a8a8a');
      box(B.bumper - 0.02, -0.36, B.bumper + 0.06, -0.3, '#d0a020');
    }

    // Alakori: lava, ovi ja etulokasuoja yhtenä siluettina pyöränaukkoineen
    const archPath = ([cx, cy, r]) => {
      const a0 = Math.asin(Math.min(1, (-0.3 - cy) / r));
      ctx.lineTo(cx - r * Math.cos(a0), -0.3);
      ctx.arc(cx, cy, r, Math.PI - a0, a0, true);
    };
    ctx.beginPath();
    ctx.moveTo(B.rear, 0.31);
    ctx.lineTo(B.rear, -0.2);
    ctx.quadraticCurveTo(B.rear, -0.3, B.rear + 0.1, -0.3);
    archPath(rear);
    archPath(front);
    // Etulokasuojan tylppä keula: pystysuora etureuna, pyöristetty yläkulma
    ctx.lineTo(1.66, -0.3);
    ctx.quadraticCurveTo(B.nose, -0.28, B.nose, -0.12);
    ctx.lineTo(B.nose, 0.04);
    ctx.bezierCurveTo(B.nose, 0.2, B.nose - 0.1, 0.31, B.nose - 0.3, 0.31);
    ctx.lineTo(B.rear, 0.31);
    ctx.closePath();
    ctx.fillStyle = cfg.bodyColor;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 0.028;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Pyöränaukkojen pimeä sisus
    ctx.fillStyle = '#141414';
    for (const [cx, cy, r] of [rear, front]) {
      const a0 = Math.asin(Math.min(1, (-0.3 - cy) / r));
      ctx.beginPath();
      ctx.arc(cx, cy, r - 0.01, Math.PI - a0, a0, true);
      ctx.closePath();
      ctx.fill();
    }

    // Valkoinen hardtop: lippa tuulilasin yllä, pyöristetty takakulma
    ctx.fillStyle = cfg.roofColor;
    ctx.beginPath();
    ctx.moveTo(B.rear, 0.31);
    ctx.lineTo(B.cowl - 0.02, 0.31);
    ctx.lineTo(B.wsTop, 0.97);
    ctx.lineTo(B.wsTop + 0.07, 1.0);
    ctx.lineTo(B.wsTop + 0.03, 1.08);
    ctx.lineTo(B.rear + 0.14, 1.11);
    ctx.quadraticCurveTo(B.rear, 1.11, B.rear, 0.97);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.stroke();
    line([[B.wsTop, 0.95], [B.rear + 0.02, 0.95]], cfg.roofShade, 0.025); // vesikouru

    // Ikkunat
    const glass = ctx.createLinearGradient(0, 0.88, 0, 0.38);
    glass.addColorStop(0, '#d7ebf2');
    glass.addColorStop(1, '#7ea9bd');
    ctx.fillStyle = glass;
    poly([[B.bPillar + 0.06, 0.39], [B.cowl - 0.1, 0.39], [B.wsTop - 0.06, 0.88], [B.bPillar + 0.06, 0.88]]);
    ctx.fill(); // oven ikkuna + tuuletusikkuna
    ctx.beginPath();
    ctx.roundRect(-1.52, 0.4, 1.04, 0.47, 0.04); // liukuikkunat
    ctx.fill();
    ctx.beginPath(); // kiertävä takakulmaikkuna
    ctx.moveTo(-1.62, 0.4);
    ctx.lineTo(-1.62, 0.87);
    ctx.lineTo(B.rear + 0.16, 0.87);
    ctx.quadraticCurveTo(B.rear + 0.05, 0.87, B.rear + 0.05, 0.76);
    ctx.lineTo(B.rear + 0.05, 0.4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; // heijastukset
    poly([[B.rear + 0.2, 0.85], [B.rear + 0.28, 0.85], [B.rear + 0.14, 0.48], [B.rear + 0.08, 0.58]]);
    ctx.fill();
    poly([[-1.3, 0.86], [-1.2, 0.86], [-1.36, 0.42], [-1.46, 0.42]]);
    ctx.fill();

    // Kuski
    const dx = B.cowl - 0.6;
    ctx.fillStyle = '#2f3b46';
    ctx.beginPath();
    ctx.ellipse(dx - 0.02, 0.44, 0.18, 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e2b48c';
    ctx.beginPath();
    ctx.arc(dx, 0.65, 0.105, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3b5d34';
    ctx.beginPath();
    ctx.arc(dx, 0.69, 0.11, 0, Math.PI);
    ctx.fill();
    box(dx, 0.68, dx + 0.17, 0.71, '#3b5d34');
    line([[dx + 0.3, 0.44], [dx + 0.42, 0.6]], '#222', 0.035); // ratti

    // Puitteet: tuuletusikkunan vino puite, liukuikkunan puite, B-pilari
    line([[B.cowl - 0.32, 0.39], [B.cowl - 0.24, 0.88]], cfg.roofShade, 0.03);
    line([[-1.0, 0.4], [-1.0, 0.87]], cfg.roofShade, 0.03);
    line([[-1.57, 0.31], [-1.57, 0.95]], cfg.roofShade, 0.03);

    // Pystysuora tuulilasin kehys korin värissä
    ctx.lineCap = 'round';
    line([[B.cowl - 0.01, 0.33], [B.wsTop + 0.01, 0.97]], cfg.bodyColor, 0.075);
    ctx.lineCap = 'butt';

    // Saumat: ovi, lokasuojan ja konepellin raja
    line([[B.bPillar, 0.31], [B.bPillar, -0.27], [B.cowl, -0.27], [B.cowl, 0.31]], cfg.bodyShade, 0.022);
    line([[B.cowl + 0.04, 0.275], [B.nose - 0.3, 0.275]], cfg.bodyShade, 0.02);
    line([[B.rear + 0.04, 0.02], [B.bPillar - 0.04, 0.02]], 'rgba(0,0,0,0.12)', 0.03); // lavan prässi

    // Saranat, kahva, tuuletusritilä
    box(B.cowl + 0.01, 0.12, B.cowl + 0.06, 0.21, '#777');
    box(B.cowl + 0.01, -0.16, B.cowl + 0.06, -0.07, '#777');
    box(B.bPillar + 0.08, 0.16, B.bPillar + 0.22, 0.2, '#cfcfcf');
    box(B.cowl + 0.1, 0.02, B.cowl + 0.3, 0.19, cfg.bodyShade);
    ctx.fillStyle = '#3a1410';
    for (let k = 0; k < 3; k++) ctx.fillRect(B.cowl + 0.12, 0.05 + k * 0.05, 0.16, 0.022);

    // Merkki, sivuvilkku, polttoainekorkki, takavalo
    box(1.12, 0.1, 1.38, 0.13, '#d9d9d9');
    box(1.5, 0.05, 1.58, 0.1, '#f0a020');
    ctx.fillStyle = '#5a1a14';
    ctx.beginPath();
    ctx.arc(-1.8, 0.12, 0.05, 0, Math.PI * 2);
    ctx.fill();
    box(B.rear - 0.03, -0.12, B.rear + 0.03, 0.1, '#d0201a');

    // Pyöreä ajovalo kurkistaa lokasuojan edestä, vilkku sen alla
    ctx.fillStyle = '#bdbdbd';
    ctx.beginPath();
    ctx.ellipse(B.nose - 0.03, 0.16, 0.05, 0.11, 0, -Math.PI / 2, Math.PI / 2);
    ctx.fill();
    box(B.nose - 0.02, -0.1, B.nose + 0.03, -0.03, '#f0a020');

    // Peili oven etukulmassa
    line([[B.cowl - 0.04, 0.5], [B.cowl + 0.08, 0.6]], '#333', 0.025);
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.ellipse(B.cowl + 0.1, 0.64, 0.04, 0.07, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  drawWheel(ctx, w) {
    const r = this.cfg.wheelRadius;
    ctx.save();
    ctx.translate(w.x, w.y);
    ctx.rotate(w.a);

    // Rengas ja nappulat
    ctx.fillStyle = '#1a1a1a';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2c2c2c';
    const lugs = 18;
    for (let i = 0; i < lugs; i++) {
      ctx.save();
      ctx.rotate((i / lugs) * Math.PI * 2);
      ctx.fillRect(r - 0.07, -0.04, 0.075, 0.08);
      ctx.restore();
    }
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
    ctx.stroke();

    // Valkoinen teräsvanne ja iso kromikuppi
    ctx.fillStyle = '#eceae3';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.58, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#bdb9ad';
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#c9c6bd';
    for (let i = 0; i < 6; i++) {
      const t = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(Math.cos(t) * r * 0.43, Math.sin(t) * r * 0.43, r * 0.04, 0, Math.PI * 2);
      ctx.fill();
    }
    const chrome = ctx.createRadialGradient(-r * 0.1, r * 0.1, 0, 0, 0, r * 0.33);
    chrome.addColorStop(0, '#ffffff');
    chrome.addColorStop(0.6, '#c8c8c8');
    chrome.addColorStop(1, '#7d7d7d');
    ctx.fillStyle = chrome;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.33, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#666';
    ctx.beginPath();
    ctx.arc(r * 0.18, 0, r * 0.035, 0, Math.PI * 2); // pyörimisen näkyvyys
    ctx.fill();
    ctx.restore();
  }
}
