// vehicle.js — 70-luvun kulmikas maasturi: fysiikka (runko + WheelJoint-jousitus) ja piirto.
// Paikalliset koordinaatit metreinä, y ylöspäin, auton keula +x-suuntaan.

'use strict';

// Kaikki säädettävät arvot samassa paikassa. Päivityskauppa muuttaa näitä myöhemmin.
const VEHICLE_CONFIG = {
  wheelRadius: 0.42, // ~33" rengas. 35" ≈ 0.445
  wheelDensity: 1.2,
  tireFriction: 0.95,
  rearWheelX: -1.15,
  frontWheelX: 1.2,
  wheelY: -0.45,
  suspensionHz: 4.0, // jousen jäykkyys
  suspensionDamping: 0.7,
  maxSpeed: 16, // m/s eteen
  reverseSpeed: 6, // m/s taakse
  motorTorque: 55, // per pyörä
  brakeTorque: 90,
  rollResistTorque: 1.5,
  airControl: 5.5, // kulmakiihtyvyys ilmassa (rad/s²)
  maxAirSpin: 4.5, // rad/s
  bodyColor: '#a8382c',
  bodyColorDark: '#7a2620',
  roofColor: '#efeadb',
};

const CHASSIS_LOWER = [
  [-1.8, -0.3],
  [1.85, -0.3],
  [1.85, 0.5],
  [-1.8, 0.55],
];
const CHASSIS_CABIN = [
  [-1.78, 0.55],
  [0.4, 0.55],
  [0.2, 1.2],
  [-1.72, 1.22],
];

class Vehicle {
  constructor(world, x, y, config = VEHICLE_CONFIG) {
    this.world = world;
    this.cfg = config;
    const cfg = config;
    const V = (p) => planck.Vec2(p[0], p[1]);

    this.chassis = world.createBody({ type: 'dynamic', position: planck.Vec2(x, y) });
    this.chassis.createFixture(new planck.Polygon(CHASSIS_LOWER.map(V)), {
      density: 2.5,
      friction: 0.4,
      userData: 'chassis',
    });
    this.chassis.createFixture(new planck.Polygon(CHASSIS_CABIN.map(V)), {
      density: 0.4,
      friction: 0.4,
      userData: 'cabin',
    });

    this.wheels = [];
    this.joints = [];
    for (const wx of [cfg.rearWheelX, cfg.frontWheelX]) {
      const wheel = world.createBody({
        type: 'dynamic',
        position: planck.Vec2(x + wx, y + cfg.wheelY),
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

    // Kosketuslaskurit: montako maakosketusta kullakin osalla on.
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
    for (const w of this.wheels) this.world.destroyBody(w);
    this.world.destroyBody(this.chassis);
  }

  get position() {
    return this.chassis.getPosition();
  }

  get airborne() {
    return this.wheelContacts <= 0;
  }

  // Nopeus auton omassa eteenpäin-suunnassa (m/s).
  forwardSpeed() {
    const v = this.chassis.getLinearVelocity();
    const a = this.chassis.getAngle();
    return v.x * Math.cos(a) + v.y * Math.sin(a);
  }

  // Kuinka paljon katto osoittaa ylöspäin: 1 = pystyssä, -1 = katollaan.
  uprightness() {
    return Math.cos(this.chassis.getAngle());
  }

  // Ohjaimet: input = { gas: bool, brake: bool }
  update(input) {
    const cfg = this.cfg;
    const r = cfg.wheelRadius;
    let speed = 0;
    let torque = cfg.rollResistTorque;

    if (input.gas) {
      // Pyörän positiivinen kulmanopeus on vastapäivään, joten eteenpäin on negatiivinen.
      speed = -cfg.maxSpeed / r;
      torque = cfg.motorTorque;
    } else if (input.brake) {
      if (this.forwardSpeed() > 1) {
        speed = 0;
        torque = cfg.brakeTorque;
      } else {
        speed = cfg.reverseSpeed / r;
        torque = cfg.motorTorque * 0.7;
      }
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
  }

  // ---------- Piirto ----------

  draw(ctx) {
    const cfg = this.cfg;
    const p = this.chassis.getPosition();
    const a = this.chassis.getAngle();

    // Iskunvaimentimet rungosta pyörien napoihin (maailmakoordinaateissa).
    ctx.strokeStyle = '#2b2b2b';
    ctx.lineWidth = 0.12;
    ctx.lineCap = 'round';
    for (const wheel of this.wheels) {
      const wp = wheel.getPosition();
      const local = this.chassis.getLocalPoint(wp);
      const top = this.chassis.getWorldPoint(planck.Vec2(local.x, -0.1));
      ctx.beginPath();
      ctx.moveTo(top.x, top.y);
      ctx.lineTo(wp.x, wp.y);
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(a);
    this.drawBody(ctx);
    ctx.restore();

    for (const wheel of this.wheels) this.drawWheel(ctx, wheel);

    // Lokasuojien levikkeet pyörien päälle.
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(a);
    ctx.strokeStyle = '#1e1e1e';
    ctx.lineWidth = 0.09;
    ctx.lineCap = 'butt';
    for (const wx of [cfg.rearWheelX, cfg.frontWheelX]) {
      ctx.beginPath();
      ctx.arc(wx, cfg.wheelY + 0.02, cfg.wheelRadius + 0.13, 0.15, Math.PI - 0.15);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawBody(ctx) {
    const cfg = this.cfg;
    const poly = (pts) => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
    };
    const rect = (x0, y0, x1, y1) => {
      ctx.beginPath();
      ctx.rect(x0, y0, x1 - x0, y1 - y0);
    };

    // Runkopalkki ja puskurit
    ctx.fillStyle = '#2a2a2a';
    rect(-1.6, -0.34, 1.6, -0.2);
    ctx.fill();
    ctx.fillStyle = '#3a3a3a';
    rect(1.72, -0.34, 2.02, -0.12);
    ctx.fill();
    rect(-2.0, -0.34, -1.74, -0.12);
    ctx.fill();

    // Vararengas takaovessa
    ctx.fillStyle = '#1f1f1f';
    ctx.beginPath();
    ctx.roundRect(-2.08, 0.02, 0.28, 0.84, 0.08);
    ctx.fill();
    ctx.fillStyle = '#d9d4c3';
    rect(-2.05, 0.4, -1.83, 0.48);
    ctx.fill();

    // Kori (koko siluetti korin värillä)
    const silhouette = [
      [-1.82, -0.22],
      [1.78, -0.22],
      [1.85, 0.1],
      [1.84, 0.52],
      [0.55, 0.6],
      [0.42, 0.63],
      [0.22, 1.18],
      [-1.7, 1.22],
      [-1.8, 1.15],
    ];
    ctx.fillStyle = cfg.bodyColor;
    poly(silhouette);
    ctx.fill();

    // Valkoinen hardtop vyötärölinjan yläpuolella
    ctx.fillStyle = cfg.roofColor;
    poly([
      [-1.8, 0.64],
      [0.32, 0.64],
      [0.2, 1.17],
      [-1.7, 1.21],
      [-1.8, 1.14],
    ]);
    ctx.fill();

    // Ikkunat
    const glass = ctx.createLinearGradient(0, 0.7, 0, 1.1);
    glass.addColorStop(0, '#cfe6ef');
    glass.addColorStop(1, '#86b2c6');
    ctx.fillStyle = glass;
    poly([
      [-0.52, 0.71],
      [0.27, 0.71],
      [0.15, 1.08],
      [-0.52, 1.08],
    ]);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(-1.62, 0.71, 0.92, 0.37, 0.06);
    ctx.fill();

    // Kuski
    ctx.fillStyle = '#e0b08a';
    ctx.beginPath();
    ctx.arc(-0.18, 0.9, 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2f4f2f';
    ctx.beginPath();
    ctx.arc(-0.18, 0.95, 0.125, 0, Math.PI);
    ctx.fill();
    rect(-0.18, 0.95, -0.02, 0.98);
    ctx.fill();

    // Tuulilasin pilari korin värillä
    ctx.strokeStyle = cfg.bodyColorDark;
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    ctx.moveTo(0.4, 0.63);
    ctx.lineTo(0.21, 1.17);
    ctx.stroke();

    // Pyöränkaaret (tumma aukko korissa)
    ctx.fillStyle = '#151515';
    for (const wx of [cfg.rearWheelX, cfg.frontWheelX]) {
      ctx.beginPath();
      ctx.arc(wx, cfg.wheelY + 0.02, cfg.wheelRadius + 0.1, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
    }

    // Ovisaumat, kahva, konepellin linja
    ctx.strokeStyle = cfg.bodyColorDark;
    ctx.lineWidth = 0.025;
    ctx.beginPath();
    ctx.moveTo(-0.62, -0.18);
    ctx.lineTo(-0.62, 1.1);
    ctx.moveTo(0.36, -0.05);
    ctx.lineTo(0.36, 0.62);
    ctx.moveTo(0.45, 0.55);
    ctx.lineTo(1.8, 0.48);
    ctx.moveTo(-1.8, 0.64);
    ctx.lineTo(0.38, 0.64);
    ctx.stroke();
    ctx.fillStyle = '#c9c9c9';
    rect(-0.5, 0.46, -0.3, 0.5);
    ctx.fill();

    // Peili
    ctx.fillStyle = '#2a2a2a';
    rect(0.42, 0.72, 0.5, 0.86);
    ctx.fill();

    // Ajovalo, vilkku ja takavalo
    ctx.fillStyle = '#bfbfbf';
    ctx.beginPath();
    ctx.arc(1.74, 0.32, 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff6c8';
    ctx.beginPath();
    ctx.arc(1.76, 0.32, 0.09, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f0a020';
    rect(1.74, 0.02, 1.85, 0.1);
    ctx.fill();
    ctx.fillStyle = '#d0201a';
    rect(-1.84, 0.2, -1.76, 0.42);
    ctx.fill();

    // Ääriviiva
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 0.03;
    ctx.lineJoin = 'round';
    poly(silhouette);
    ctx.stroke();
  }

  drawWheel(ctx, wheel) {
    const r = this.cfg.wheelRadius;
    const p = wheel.getPosition();
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(wheel.getAngle());

    // Rengas ja nappulat
    ctx.fillStyle = '#1c1c1c';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2e2e2e';
    const lugs = 16;
    for (let i = 0; i < lugs; i++) {
      ctx.save();
      ctx.rotate((i / lugs) * Math.PI * 2);
      ctx.fillRect(r - 0.07, -0.045, 0.08, 0.09);
      ctx.restore();
    }

    // Vanne (vaalea teräsvanne) ja kuusi mutteria
    ctx.fillStyle = '#d9d4c3';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a9a493';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#555';
    for (let i = 0; i < 6; i++) {
      const t = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(Math.cos(t) * r * 0.38, Math.sin(t) * r * 0.38, r * 0.05, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
