// The simulated field, robot and match clock. Units: inches, seconds, radians.
// Field frame (same as Pedro Pathing): origin at the audience-side corner by the red
// alliance, x to the right, y away from the audience, heading 0 = +x, counterclockwise +.
// Every number here was measured in the official field CAD (AndyMark am-5850, Field.step).
const W0 = 1.33, W1 = 142.67; // inside faces of the wall panels
// a FLOWER seen from above: distance from the wall side of the field, and sideways from its middle
const FLOWER = [[W0, -3.34], [2.4, -3.34], [3, -2.97], [4.6, -2.97], [6.37, -2], [6.37, 2], [4.6, 2.97], [3, 2.97], [2.4, 3.34], [W0, 3.34]];
const flower = (n, side, mid) => { const p = FLOWER.map(([d, q]) => side === 'red' ? [d, mid + q] : side === 'blue' ? [144 - d, mid + q] : side === 'far' ? [mid + q, 144 - d] : [mid + q, d]); return { n, t: 'flower', p, ball: side === 'red' ? [3.96, mid] : side === 'blue' ? [140.04, mid] : side === 'far' ? [mid, 140.04] : [mid, 3.96] }; };
const FIELD = {
  wall0: W0, wall1: W1, frame0: 0.35, frame1: 143.65, seams: [25, 48.5, 72, 95.5, 119],
  solids: [
    { n: 'HIVE frame (red side)', x0: 47.27, x1: 49.25, y0: 52.53, y1: 91.47, t: 'bar' },
    { n: 'HIVE frame (blue side)', x0: 94.75, x1: 96.73, y0: 52.53, y1: 91.47, t: 'bar' },
    flower('FLOWER on the red wall', 'red', 48.6), flower('FLOWER on the far wall', 'far', 48.6), flower('FLOWER on the blue wall', 'blue', 95.4), flower('FLOWER on the audience wall', 'audience', 95.4)],
  // LOADING ZONEs and GARDENs include their 1 in tape lines
  zones: { red: { x0: W0, x1: 12.9, y0: 95.91, y1: 118.6 }, blue: { x0: 131.1, x1: W1, y0: 25.4, y1: 48.09 } },
  gardens: { red: { x0: 1.9, x1: 24.59, y0: 1.9, y1: 3.9 }, blue: { x0: 119.41, x1: 142.1, y0: 140.1, y1: 142.1 } },
  // CELLs from above: [sideways from the HIVE's middle, distance from the field's middle line]
  cellUp: [[-10.5, 19.4], [-10.5, 5.1], [0, 1.63], [10.5, 5.1], [10.5, 19.4]], cellUpOpen: [[-10.5, 19.4], [-10.5, 14.9], [0, 12], [10.5, 14.9], [10.5, 19.4]],
  cellDown: [[-10.5, 7.4], [-10.5, 22], [0, 25.13], [10.5, 22], [10.5, 7.4]], cellDownBack: [[-10.5, 7.4], [-10.5, 11.4], [0, 14.7], [10.5, 11.4], [10.5, 7.4]],
  nectar: [1.02, 4.63, 8.25], nectarY: 9.5, nectarR: 1.8, topBar: [60.01, 84.01],
  hiveX: { red: 59.26, blue: 84.76 }, cellY: 16.4, cellEnd: 19.4, ballR: 1.4
};
// The four legs lean in from the ends of the frame up to the pivot. Only the part below the robot's height is in its way.
function hiveLegs(tall) {
  const z = Math.min(tall, 40), out = [];
  for (const sx of [1, -1]) for (const sy of [1, -1]) {
    const ax = 48.35, ay = 53.5, bx = ax + 0.278 * (z - 1), by = ay + 0.449 * (z - 1), L = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / L * 0.55, ny = (bx - ax) / L * 0.55;
    out.push({ n: `HIVE leg (${sx > 0 ? 'red' : 'blue'} side)`, t: 'leg', p: [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]].map(([x, y]) => [sx > 0 ? x : 144 - x, sy > 0 ? y : 144 - y]) });
  }
  return out;
}
const ROBOTS = {
  main: { name: 'Our robot (from the CAD)', front: 8.06, back: 6.07, left: 6.89, right: 6.89, intakeW: 3.4, vf: 70, vs: 55, tpi: 30.3, wx: 3.7, wy: 5.32, holds: 4, turret: '', turretTpd: 6.27, loop: 15, tall: 18, camFlip: false, pic: true },
  box: { name: 'Plain 18 x 18 robot', front: 9, back: 9, left: 9, right: 9, intakeW: 12, vf: 60, vs: 48, tpi: 41.8, wx: 6.5, wy: 7, holds: 4, turret: '', turretTpd: 6.27, loop: 15, tall: 18, camFlip: false }
};
const wrapA = a => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
class StopSignal extends Error { constructor() { super('stopped'); this.$stop = true; } }

// the closest legal start to a pose, keeping its heading; rounded to 0.1 in along the wall
function legalStart(cfg, p, alliance) {
  const s = new Sim(cfg, p, { alliance }); s.x = p.x; s.y = p.y; if (!s.startIssues(0.02).length) return { ...p };
  s.x = s.y = 0; const b = s.box(), lo = v => Math.ceil((W0 - v) * 100) / 100, hi = v => Math.floor((W1 - v) * 100) / 100, r1 = v => Math.round(v * 10) / 10; let best = null;
  const walls = [['y', lo(b.y0)], ['y', hi(b.y1)], alliance === 'red' ? ['x', lo(b.x0)] : ['x', hi(b.x1)]];
  const far = ([ax, w]) => Math.abs((ax === 'y' ? p.y : p.x) - w); walls.sort((m, n) => far(m) - far(n));
  for (const [ax, w] of walls) for (let k = 0; k <= 1440; k++) {
    if (best && Math.hypot(far([ax, w]), k / 10 - 0.1) > best.d) break;
    let found = false; for (const q of k ? [-k, k] : [0]) { const u = r1(ax === 'y' ? p.x : p.y) + q / 10; if (u < 0 || u > 144) continue; s.x = ax === 'y' ? u : w; s.y = ax === 'y' ? w : u; if (s.startIssues(0.02).length) continue; found = true; const d = Math.hypot(s.x - p.x, s.y - p.y); if (!best || d < best.d - 1e-9) best = { x: +s.x.toFixed(2), y: +s.y.toFixed(2), h: p.h, d }; }
    if (found) break;
  }
  return best ? { x: best.x, y: best.y, h: best.h } : null;
}
// where the robot may stand at the start with this heading: one rectangle per stretch of wall
function startAreas(cfg, h, alliance) {
  const s = new Sim(cfg, { x: 40, y: 40, h }, { alliance }), out = []; s.x = s.y = 0; const b = s.box();
  for (const [ax, w] of [['y', W0 - b.y0], ['y', W1 - b.y1], alliance === 'red' ? ['x', W0 - b.x0] : ['x', W1 - b.x1]]) {
    let a = null, z = 0; const end = () => { if (a !== null) out.push(ax === 'y' ? { x0: a + b.x0, x1: z + b.x1, y0: w + b.y0, y1: w + b.y1 } : { x0: w + b.x0, x1: w + b.x1, y0: a + b.y0, y1: z + b.y1 }); a = null; };
    for (let u = 0; u <= 144; u += 0.25) { s.x = ax === 'y' ? u : w; s.y = ax === 'y' ? w : u; if (s.startIssues(0.02).length) end(); else { if (a === null) a = u; z = u; } } end();
  }
  return out;
}

class Sim {
  constructor(cfg, start, opts) {
    this.c = cfg; this.o = Object.assign({ alliance: 'red', secs: 30, presses: [], preload: 4 }, opts);
    this.x = start.x; this.y = start.y; this.h = start.h; this.vf = 0; this.vl = 0; this.w = 0;
    this.now = 0; this.phys = 0; this.t0 = null; this.l = 0; this.ops = 0; this.dead = false; this.stopReq = false; this.off = false; this.spins = 0;
    this.motors = {}; this.servos = {}; this.cmd = null; this.held = this.o.preload; this.maxHeld = this.held;
    this.balls = []; this.flowers = {}; this.trace = []; this.tel = []; this.telNow = -1; this.events = []; this.paths = []; this.shots = []; this.warned = new Set(); this.touch = {};
    this.fly = 0; this.feedT = 0; this.pickT = 0; this.flowerT = 0; this.gate0 = {}; this.lastRec = -1; this.tips = 0; this.tipLog = []; this.crossed = false; this.outT = 0;
    this.hive = { red: { up: -1, w: 5 }, blue: { up: 1, w: 5 } }; // up: -1 audience CELL, +1 far CELL; w = weight in POLLEN (3 NECTAR = 5), 8 tips it
    this.solids = [...FIELD.solids, ...hiveLegs(cfg.tall || 18)];
    for (let i = 0; i < 4; i++) { this.ball(2.73 + i * 2.887, 2.73); this.ball(141.27 - i * 2.887, 141.27); }
    for (const s of FIELD.solids) if (s.t === 'flower') this.flowers[s.n] = [[0, 4]];
    this.presses = this.o.presses.slice(); this.pressAt = 0; this.btn = null; this.edges = {};
    this.resolve(true); this.rec(true);
  }
  ball(x, y) { this.balls.push({ x, y, in: true, log: [[this.t === undefined || this.t0 === null ? -99 : this.t, x, y]] }); }
  get t() { return this.t0 === null ? this.now - 1e3 : this.now - this.t0; }
  get tt() { return this.t0 === null ? -0.001 : this.now - this.t0; }
  ev(type, text, extra) { this.events.push(Object.assign({ t: this.tt, type, text, line: this.l }, extra)); }
  ev0(type, text) { this.events.push({ t: -0.001, type, text, line: 0 }); }
  once(key, type, text) { if (!this.warned.has(key)) { this.warned.add(key); this.ev(type, text); } }
  guard() { if (++this.ops > 3e6) { this.ops = 0; throw new Error('This loop ran 3 million times without any time passing. It looks endless.'); } }

  /* clock */
  *spin() { this.now += 5e-5; if (++this.spins % 40 === 0) { this.tick(); yield; } }
  *wait(dt) { const end = this.now + dt; while (this.now < end - 1e-9) { this.now = Math.min(end, this.now + 0.005); this.tick(); yield; } }
  tick() {
    this.ops = 0;
    while (this.phys + 0.005 <= this.now + 1e-9) { this.step(0.005); this.phys += 0.005; }
    if (this.t0 !== null && !this.stopReq && this.now - this.t0 >= this.o.secs) { this.stopReq = true; this.off = true; this.cmd = null; }
    if (this.stopReq && this.now - this.t0 >= this.o.secs + 1.2) { this.dead = true; throw new StopSignal(); }
    if (this.t0 === null && this.now > 40) throw new Error('The OpMode never reached waitForStart() (it was still in INIT after 40 seconds).');
  }
  start() { if (this.t0 === null) { this.t0 = this.now; this.startPose = { x: this.x, y: this.y, h: this.h }; this.btn = null; this.checkStart(); this.rec(true); } }
  // INIT buttons, pressed one after another
  initTick() { if (this.btn && this.now - this.pressAt > 0.12) { this.btn = null; this.pressAt = this.now; } else if (!this.btn && this.presses.length && this.now - this.pressAt > 0.12) { this.btn = this.presses.shift(); this.edges[this.btn] = true; this.pressAt = this.now; } }
  get initDone() { return !this.presses.length && !this.btn && this.now - this.pressAt > 0.3; }

  /* geometry */
  toField(fx, ly) { const c = Math.cos(this.h), s = Math.sin(this.h); return [this.x + fx * c - ly * s, this.y + fx * s + ly * c]; }
  toLocal(px, py) { const c = Math.cos(this.h), s = Math.sin(this.h), dx = px - this.x, dy = py - this.y; return [dx * c + dy * s, -dx * s + dy * c]; }
  corners() { const c = this.c; return [this.toField(c.front, c.left), this.toField(c.front, -c.right), this.toField(-c.back, -c.right), this.toField(-c.back, c.left)]; }
  box() { const p = this.corners(), xs = p.map(q => q[0]), ys = p.map(q => q[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; }
  overlap(r, pad = 0) { // push-out vector if the robot overlaps r, a rectangle or a convex outline (p)
    const P = this.corners(), c = Math.cos(this.h), s = Math.sin(this.h), R = r.p || [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]]; let best = null;
    const axes = [[c, s], [-s, c]]; for (let i = 0; i < R.length; i++) { const a = R[i], b = R[(i + 1) % R.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); axes.push([-(b[1] - a[1]) / L, (b[0] - a[0]) / L]); }
    for (const [ax, ay] of axes) {
      let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
      for (const p of P) { const d = p[0] * ax + p[1] * ay; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
      for (const p of R) { const d = p[0] * ax + p[1] * ay; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
      const u = b1 - a0, v = a1 - b0; if (u <= 1e-6 - pad || v <= 1e-6 - pad) return null; const m = u < v ? u : -v;
      if (!best || Math.abs(m) < Math.abs(best[2])) best = [ax * m, ay * m, m];
    }
    return best;
  }
  inZone(a) { return !!this.overlap(FIELD.zones[a]); }
  onWall() { const b = this.box(); return b.x0 < W0 + 0.15 || b.y0 < W0 + 0.15 || b.x1 > W1 - 0.15 || b.y1 > W1 - 0.15; }
  hit(name, sx, sy) { // stop the speed going into the thing we hit
    const L = Math.hypot(sx, sy) || 1, nx = sx / L, ny = sy / L, c = Math.cos(this.h), s = Math.sin(this.h);
    const vx = this.vf * c - this.vl * s, vy = this.vf * s + this.vl * c, vn = vx * nx + vy * ny;
    if (vn < 0) { const ux = vx - vn * nx, uy = vy - vn * ny; this.vf = ux * c + uy * s; this.vl = -ux * s + uy * c; }
    const last = this.touch[name]; this.touch[name] = this.now;
    if (this.t0 !== null && !this.off && (last === undefined || this.now - last > 0.4) && (vn < -3 || (name[0] !== 'w' && last === undefined))) { const wall = name[0] === 'w'; this.ev(wall ? 'wall' : 'hit', wall ? `Drove into the ${name.slice(1)} wall` : `Hit the ${name}`, { x: this.x, y: this.y }); }
  }
  resolve(quiet) {
    for (let k = 0; k < 3; k++) {
      const b = this.box(); let dx = 0, dy = 0; const w = [];
      if (b.x0 < W0) { dx = W0 - b.x0; w.push(['wred', 1, 0]); } if (b.x1 > W1) { dx = W1 - b.x1; w.push(['wblue', -1, 0]); }
      if (b.y0 < W0) { dy = W0 - b.y0; w.push(['waudience', 0, 1]); } if (b.y1 > W1) { dy = W1 - b.y1; w.push(['wfar', 0, -1]); }
      this.x += dx; this.y += dy; if (!quiet) for (const q of w) this.hit(...q);
      let any = w.length > 0;
      for (const s of this.solids) { const m = this.overlap(s); if (m) { this.x += m[0]; this.y += m[1]; any = true; if (!quiet) this.hit(s.n, m[0], m[1]); } }
      if (!any) break;
    }
  }
  // the start rules (manual TU15, G304 and R102): what is wrong with the robot standing here
  startIssues(tol = 0.25) {
    const b = this.box(), a = this.o.alliance, bad = [], out = b.x0 < W0 - tol || b.y0 < W0 - tol || b.x1 > W1 + tol || b.y1 > W1 + tol;
    if (out) bad.push('part of the robot is outside the field (G304 A)');
    if (a === 'red' ? b.x1 > 72 + Math.min(tol, 0.05) : b.x0 < 72 - Math.min(tol, 0.05)) bad.push(`it is not fully on the ${a} side (G304 A)`);
    if (!out && !(b.x0 < W0 + tol || b.y0 < W0 + tol || b.x1 > W1 - tol || b.y1 > W1 - tol)) bad.push('it is not touching a field wall (G304 C)');
    if (!bad.length && this.solids.some(q => q.t === 'flower' && this.overlap(q, 0.02))) bad.push('it is touching a FLOWER (G304 D)');
    if (!bad.length && this.solids.some(q => q.t !== 'flower' && this.overlap(q))) bad.push('it is inside the HIVE frame');
    if (this.inZone('red') || this.inZone('blue')) bad.push('it is in a LOADING ZONE (G304 E)');
    return bad;
  }
  checkStart() {
    const c = this.c, now = { x: this.x, y: this.y, h: this.h }; if (this.codePose) Object.assign(this, { x: this.codePose.x, y: this.codePose.y, h: this.codePose.h });
    const bad = this.startIssues(), at = { x: this.x, y: this.y, h: this.h }; let other = false; if (bad.length) { const a = this.o.alliance; this.o.alliance = a === 'red' ? 'blue' : 'red'; other = !this.startIssues().length; this.o.alliance = a; } Object.assign(this, now);
    if (c.front + c.back > 18.01 || c.left + c.right > 18.01) bad.push('the robot is bigger than 18 x 18 in (R102)');
    if (this.movedInInit) this.ev('rule', 'The robot moved before START (G304 H)');
    if (!bad.length) return; if (!this.o.strict) { this.ev('rule', 'Start position is not legal: ' + bad.join('; ')); return; }
    const e = new StopSignal(); e.$start = { bad, at, other, fix: legalStart(c, at, this.o.alliance), line: this.codePose && this.codePose.line }; throw e;
  }

  /* physics */
  step(dt) {
    const c = this.c, M = this.motors, off = this.off; let tf = 0, tl = 0, tw = 0, tau = 0.1;
    const W = { fl: 0, fr: 0, bl: 0, br: 0 }; let coast = false; const maxW = c.vf / (c.wx + c.wy);
    for (const k in M) { const m = M[k]; m.eff = off ? 0 : m.out(); if (m.role in W) { W[m.role] = Math.abs(m.eff) < 0.04 ? 0 : m.eff; if (m.zpb === 'FLOAT') coast = true; } }
    const swapped = this.cmd && !off && this.perm; if (swapped) { const q = this.cmdWheels(); for (const k in q) if (this.perm[k] in W) W[this.perm[k]] = q[k]; }
    if (this.cmd && !off && !swapped) { const q = this.cmd; tf = q.f; tl = q.l; tw = q.w; tau = 0.05; }
    else { tf = (W.fl + W.fr + W.bl + W.br) / 4 * c.vf; tl = -(W.fl - W.fr - W.bl + W.br) / 4 * c.vs; tw = -(W.fl - W.fr + W.bl - W.br) / 4 * maxW; if (!tf && !tl && !tw && coast) tau = 0.4; }
    // motors cannot speed the robot up or slow it down faster than the wheels grip
    const k = 1 - Math.exp(-dt / tau), lim = (v, t, a) => v + clamp((t - v) * k, -a * dt, a * dt);
    this.vf = lim(this.vf, tf, 150); this.vl = lim(this.vl, tl, 130); this.w = lim(this.w, tw, 25);
    if (this.t0 === null && Math.hypot(this.vf, this.vl) > 1) this.movedInInit = true;
    const x0 = this.x, y0 = this.y, h0 = this.h, hm = this.h + this.w * dt / 2;
    this.x += (this.vf * Math.cos(hm) - this.vl * Math.sin(hm)) * dt; this.y += (this.vf * Math.sin(hm) + this.vl * Math.cos(hm)) * dt; this.h += this.w * dt;
    this.resolve(false);
    // wheel encoders follow the real motion
    const ch = Math.cos(hm), sh = Math.sin(hm), dx = this.x - x0, dy = this.y - y0, df = dx * ch + dy * sh, ds = -(-dx * sh + dy * ch) * c.vf / c.vs, dr = -(this.h - h0) * (c.wx + c.wy);
    const roll = { fl: df + ds + dr, fr: df - ds - dr, bl: df - ds + dr, br: df + ds - dr };
    let feed = 0, gateOpen = true, shoot = 0;
    for (const n in M) {
      const m = M[n];
      if (m.role in roll) { const d = roll[m.role] * c.tpi; m.ticks += d; m.vel = d / dt; }
      else { const tau = m.role === 'shoot' ? 0.45 : 0.08; m.vel += (m.eff * m.max - m.vel) * (1 - Math.exp(-dt / tau)); m.ticks += m.vel * dt; if (m.role === 'shoot') { m.p = m.vel / m.max; if (Math.abs(m.p) > Math.abs(shoot)) shoot = m.p; } if (m.role === 'feed' && Math.abs(m.eff) > Math.abs(feed)) feed = m.eff; }
    }
    for (const n in this.servos) { const s = this.servos[n]; if (s.cr && s.role === 'feed' && Math.abs(s.power) > Math.abs(feed)) feed = s.power; if (s.role === 'gate' && s.pos !== null) { if (this.gate0[n] === undefined) this.gate0[n] = s.pos; if (Math.abs(s.pos - this.gate0[n]) < 0.04) gateOpen = false; } }
    this.fly = shoot; if (this.t0 !== null && !off) this.play(dt, feed, gateOpen);
    if (this.t0 !== null) {
      const b = this.box(), over = this.o.alliance === 'red' ? b.x1 > 72.2 : b.x0 < 71.8;
      if (over && !this.crossed && !off) this.ev('rule', `Crossed the center line into the other alliance's side (G402 risk)`, { x: this.x, y: this.y }); this.crossed = over;
    }
    if (this.now - this.lastRec >= 0.02) this.rec();
  }
  // the wheel powers behind a Pedro drive command
  cmdWheels() { const c = this.c, F = this.cmd.f / c.vf, L = this.cmd.l / c.vs, T = this.cmd.w * (c.wx + c.wy) / c.vf; return { fl: F - L - T, fr: F + L + T, bl: F + L - T, br: F - L + T }; }
  play(dt, feed, gateOpen) {
    const c = this.c, r = FIELD.ballR; this.pickT -= dt; this.flowerT -= dt; this.outT -= dt;
    const inn = feed > 0.1;
    for (const b of this.balls) {
      if (!b.in) continue; const [f, l] = this.toLocal(b.x, b.y);
      if (f < c.front + r && f > -c.back - r && l < c.left + r && l > -c.right - r) {
        if (inn && f > c.front - 1 && Math.abs(l) <= c.intakeW / 2 && this.held < c.holds) { if (this.pickT <= 0) { b.in = false; b.log.push([this.t, null]); this.held++; this.pickT = 0.15; this.ev('ball', `Picked up a POLLEN (holding ${this.held})`); } continue; }
        const opts = [[c.front + r - f, 1, 0], [f + c.back + r, -1, 0], [c.left + r - l, 0, 1], [l + c.right + r, 0, -1]].sort((p, q) => p[0] - q[0])[0];
        const [nx, ny] = this.toField(f + opts[1] * opts[0], l + opts[2] * opts[0]); b.x = clamp(nx, W0 + r, W1 - r); b.y = clamp(ny, W0 + r, W1 - r); const L = b.log[b.log.length - 1]; if (this.t - L[0] > 0.02) b.log.push([this.t, b.x, b.y]);
      }
    }
    if (inn && this.held < c.holds && this.flowerT <= 0) for (const s of FIELD.solids) if (s.t === 'flower') { const F = this.flowers[s.n], left = F[F.length - 1][1]; if (!left) continue; const [f, l] = this.toLocal(...s.ball); if (Math.abs(l) < Math.max(1.8, c.intakeW / 2) && f > 0 && f < c.front + 3.5) { F.push([this.t, left - 1]); this.held++; this.flowerT = 0.4; this.ev('ball', `Took a POLLEN from the ${s.n} (holding ${this.held})`); } }
    this.maxHeld = Math.max(this.maxHeld, this.held);
    if (feed < -0.1 && this.held > 0 && this.outT <= 0) { this.held--; this.outT = 0.3; const [bx, by] = this.toField(c.front + 3, 0); this.ball(clamp(bx, 3, 141), clamp(by, 3, 141)); this.ev('ball', `Pushed a POLLEN out the front (holding ${this.held})`); }
    if (inn && gateOpen && this.held > 0 && this.fly > 0.3) { this.feedT += dt * Math.min(1, feed * 1.5); if (this.feedT > 0.22) { this.feedT = 0; this.fire(); } } else if (!inn) this.feedT = 0;
  }
  fire() {
    this.held--; for (const n in this.motors) if (this.motors[n].role === 'shoot') this.motors[n].vel *= 0.84;
    const a = this.o.alliance, H = this.hive[a], ty = 72 + H.up * FIELD.cellY, tx = FIELD.hiveX[a]; let ang = this.h; const tm = this.motors[this.c.turret]; if (tm) ang += tm.ticks / this.c.turretTpd * Math.PI / 180;
    const dx = tx - this.x, dy = ty - this.y, d = Math.hypot(dx, dy), miss = Math.abs(dx * Math.sin(ang) - dy * Math.cos(ang)), ahead = dx * Math.cos(ang) + dy * Math.sin(ang) > 0;
    const own = (this.y - 72) * H.up > FIELD.cellEnd; const side = H.up < 0 ? 'audience' : 'far';
    let why = !own ? `the ${side}-side CELL is up, and the robot is not on that side` : !ahead ? 'it is facing away from the HIVE' : miss > 8.5 ? `it is aimed ${miss.toFixed(0)} in to the side of the CELL` : d > 90 ? `it is ${d.toFixed(0)} in away` : null;
    this.shots.push({ t: this.t, x: this.x, y: this.y, a: ang, d: why ? Math.min(d, 60) : d, ok: !why });
    if (why) this.ev('miss', 'Shot misses: ' + why, { x: this.x, y: this.y });
    else { H.w += 1; this.ev('shot', `Shot into the ${side}-side CELL (${this.held} left)`); if (H.w >= 8 - 1e-6) { H.up *= -1; H.w = 0; this.tips++; this.tipLog.push([this.t, a, H.up]); this.ev('tip', `HIVE TIP ${this.tips} (+20)`); } }
  }
  rec() {
    this.lastRec = this.now; const W = { fl: 0, fr: 0, bl: 0, br: 0 }, P = {}; for (const k in this.motors) { const m = this.motors[k], e = m.eff || 0; if (m.role in W) W[m.role] = e; if (Math.abs(e) > 0.01) P['m' + k] = e; }
    if (this.cmd && !this.off) { const q = this.cmdWheels(); for (const k in q) W[this.perm ? this.perm[k] : k] = q[k]; }
    let gate = 0; for (const k in this.servos) { const v = this.servos[k]; P['s' + k] = v.cr ? v.power : v.pos; if (v.role === 'gate' && v.pos !== null && this.gate0[k] !== undefined && Math.abs(v.pos - this.gate0[k]) >= 0.04) gate = 1; }
    this.trace.push([this.tt, this.x, this.y, this.h, this.held, this.fly, this.l, this.telNow, W.fl, W.fr, W.bl, W.br, P, gate]);
  }
  score() { const leave = !this.onWall(), park = this.inZone(this.o.alliance); return { leave, park, tips: this.tips, total: (leave ? 3 : 0) + (park ? 5 : 0) + 20 * this.tips }; }
}
if (typeof module !== 'undefined') module.exports = { Sim, FIELD, ROBOTS, StopSignal, wrapA, clamp };
