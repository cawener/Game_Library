// vehicle.js — Toyota Land Cruiser BJ40 (hardtop): fysiikka ja piirto.
// Paikalliset koordinaatit metreinä, y ylöspäin, keula +x-suuntaan.
// Mitat: akseliväli 2,29 m, pituus ~3,9 m, korkeus ~1,95 m.

'use strict';

const TIRE_SIZES = [
  { inch: 31, r: 0.395 },
  { inch: 33, r: 0.42 },
  { inch: 35, r: 0.445 },
];

const VEHICLE_BASE = {
  rearWheelX: -1.14,
  frontWheelX: 1.15,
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
    part([[-1.95, -0.3], [1.84, -0.3], [1.86, 0.3], [-1.95, 0.3]], 2.5, 0.4, 'chassis');
    // Hardtop (osuminen maahan kallistuneena = kaatuminen)
    part([[-1.95, 0.3], [0.42, 0.3], [0.38, 1.08], [-1.85, 1.11]], 0.4, 0.4, 'cabin');
    // Puskuri ja vararengas
    part([[1.72, -0.44], [1.98, -0.44], [1.98, -0.24], [1.72, -0.24]], 1, 0.3, 'chassis');
    part([[-2.18, -0.05], [-1.95, -0.05], [-1.95, 0.75], [-2.18, 0.75]], 0.5, 0.6, 'chassis');

    this.wheels = [];
    this.joints = [];
    for (const wx of [cfg.rearWheelX, cfg.frontWheelX]) {
      const wheel = world.createBody({
        type: 'dynamic',
        position: planck.Vec2(x + wx, y + cfg.wheelY),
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
      const hook = this.chassis.getWorldPoint(planck.Vec2(1.95, -0.3));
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
      const hx = c.x + 1.95 * cos + 0.3 * sin;
      const hy = c.y + 1.95 * sin - 0.3 * cos;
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
      [c.rearWheelX, -0.42, 0.5],
      [c.frontWheelX, -0.4, 0.54],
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
    const [rear, front] = this.archGeometry();

    // Puskurit
    box(1.72, -0.44, 1.98, -0.24, '#2b2b2b');
    box(1.74, -0.31, 1.98, -0.28, '#6a6a6a');
    box(-2.04, -0.44, -1.86, -0.26, '#2b2b2b');

    // Vararengas takaovessa
    ctx.fillStyle = '#1c1c1c';
    ctx.beginPath();
    ctx.roundRect(-2.18, -0.05, 0.24, 0.8, 0.08);
    ctx.fill();
    box(-2.15, 0.31, -1.96, 0.39, '#d8d3c4');

    // Alakori: lava, ovi ja etulokasuojat yhtenä siluettina pyöränaukkoineen.
    const archPath = ([cx, cy, r], first) => {
      const a0 = Math.asin(Math.min(1, (-0.3 - cy) / r));
      if (first) ctx.moveTo(cx - r * Math.cos(a0), -0.3);
      else ctx.lineTo(cx - r * Math.cos(a0), -0.3);
      ctx.arc(cx, cy, r, Math.PI - a0, a0, true);
    };
    ctx.beginPath();
    ctx.moveTo(-1.95, -0.3);
    archPath(rear, false);
    archPath(front, false);
    ctx.lineTo(1.8, -0.3);
    ctx.lineTo(1.84, 0.02);
    ctx.quadraticCurveTo(1.87, 0.31, 1.6, 0.32);
    ctx.lineTo(0.42, 0.31);
    ctx.lineTo(-1.95, 0.31);
    ctx.closePath();
    ctx.fillStyle = cfg.bodyColor;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 0.03;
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

    // Hardtop vyötärölinjan yläpuolella
    const top = [
      [-1.95, 0.31],
      [0.4, 0.31],
      [0.36, 0.98],
      [0.42, 1.02],
      [0.38, 1.09],
      [-1.8, 1.11],
      [-1.93, 1.05],
      [-1.96, 0.95],
    ];
    ctx.fillStyle = cfg.roofColor;
    poly(top);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.stroke();
    // Vesikouru
    ctx.strokeStyle = cfg.roofShade;
    ctx.lineWidth = 0.025;
    ctx.beginPath();
    ctx.moveTo(0.37, 0.95);
    ctx.lineTo(-1.94, 0.95);
    ctx.stroke();

    // Ikkunat
    const glass = ctx.createLinearGradient(0, 0.88, 0, 0.4);
    glass.addColorStop(0, '#d7ebf2');
    glass.addColorStop(1, '#7ea9bd');
    ctx.fillStyle = glass;
    poly([[-0.5, 0.4], [0.31, 0.4], [0.28, 0.88], [-0.5, 0.88]]); // oven ikkuna
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(-1.45, 0.41, 0.76, 0.46, 0.04); // liukuikkuna
    ctx.fill();
    ctx.beginPath(); // kiertävä takakulmaikkuna
    ctx.moveTo(-1.57, 0.41);
    ctx.lineTo(-1.57, 0.87);
    ctx.lineTo(-1.8, 0.87);
    ctx.quadraticCurveTo(-1.9, 0.87, -1.9, 0.76);
    ctx.lineTo(-1.9, 0.41);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; // heijastus
    poly([[-1.82, 0.84], [-1.74, 0.84], [-1.86, 0.5], [-1.89, 0.6]]);
    ctx.fill();

    // Kuski
    ctx.fillStyle = '#2f3b46';
    ctx.beginPath();
    ctx.ellipse(-0.2, 0.45, 0.18, 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e2b48c';
    ctx.beginPath();
    ctx.arc(-0.17, 0.66, 0.11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3b5d34';
    ctx.beginPath();
    ctx.arc(-0.17, 0.7, 0.115, 0, Math.PI);
    ctx.fill();
    box(-0.17, 0.69, 0.0, 0.72, '#3b5d34');
    ctx.strokeStyle = '#222'; // ratti
    ctx.lineWidth = 0.035;
    ctx.beginPath();
    ctx.moveTo(0.08, 0.44);
    ctx.lineTo(0.2, 0.6);
    ctx.stroke();

    // Ikkunapuitteet
    ctx.strokeStyle = cfg.roofShade;
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.moveTo(0.1, 0.4); // tuuletusikkunan pystypuite
    ctx.lineTo(0.09, 0.88);
    ctx.moveTo(-1.07, 0.41); // liukuikkunan puite
    ctx.lineTo(-1.07, 0.87);
    ctx.moveTo(-0.6, 0.31); // B-pilari
    ctx.lineTo(-0.6, 0.95);
    ctx.stroke();

    // Tuulilasin kehys (korin väri)
    ctx.strokeStyle = cfg.bodyColor;
    ctx.lineWidth = 0.08;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0.42, 0.33);
    ctx.lineTo(0.36, 0.97);
    ctx.stroke();

    // Saumat: ovi, konepelti
    ctx.strokeStyle = cfg.bodyShade;
    ctx.lineWidth = 0.022;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(-0.6, -0.28);
    ctx.lineTo(-0.6, 0.31);
    ctx.moveTo(0.44, 0.31);
    ctx.lineTo(0.44, -0.28);
    ctx.lineTo(-0.6, -0.28);
    ctx.moveTo(0.48, 0.27);
    ctx.lineTo(1.62, 0.27);
    ctx.stroke();

    // Saranat, kahva, tuuletusritilä
    box(0.42, 0.12, 0.48, 0.21, '#777');
    box(0.42, -0.16, 0.48, -0.07, '#777');
    box(-0.52, 0.16, -0.36, 0.2, '#cfcfcf');
    box(0.56, 0.02, 0.8, 0.2, cfg.bodyShade);
    ctx.fillStyle = '#3a1410';
    for (let k = 0; k < 3; k++) ctx.fillRect(0.58, 0.05 + k * 0.05, 0.2, 0.022);

    // Merkki, sivuvilkku, polttoainekorkki, takavalo
    box(0.95, 0.12, 1.25, 0.15, '#d9d9d9');
    box(1.58, 0.08, 1.68, 0.13, '#f0a020');
    ctx.fillStyle = '#5a1a14';
    ctx.beginPath();
    ctx.arc(-1.55, 0.08, 0.055, 0, Math.PI * 2);
    ctx.fill();
    box(-1.98, -0.05, -1.93, 0.18, '#d0201a');

    // Ajovalo ja säleikön reuna
    box(1.83, -0.22, 1.88, 0.27, '#3a3a3a');
    ctx.fillStyle = '#c8c8c8';
    ctx.beginPath();
    ctx.ellipse(1.88, 0.14, 0.05, 0.11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff4c0';
    ctx.beginPath();
    ctx.ellipse(1.91, 0.14, 0.025, 0.085, 0, 0, Math.PI * 2);
    ctx.fill();

    // Lokasuojapeili
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 0.025;
    ctx.beginPath();
    ctx.moveTo(1.42, 0.32);
    ctx.lineTo(1.46, 0.5);
    ctx.stroke();
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.ellipse(1.47, 0.53, 0.035, 0.05, 0, 0, Math.PI * 2);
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

    // Vaalea teräsvanne, kromikuppi ja kuusi mutteria
    ctx.fillStyle = '#e3dfd2';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#b5b0a0';
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.47, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#9a9a9a';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e8e8e8';
    ctx.beginPath();
    ctx.arc(-r * 0.05, r * 0.05, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#555';
    for (let i = 0; i < 6; i++) {
      const t = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(Math.cos(t) * r * 0.34, Math.sin(t) * r * 0.34, r * 0.045, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
