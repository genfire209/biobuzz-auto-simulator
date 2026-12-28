// Checks that the code really uses the wiring: right names, wrong names, swapped wheels, unused parts.
const fs = require('fs'), path = require('path'), X = require('./run.js'); const ex = n => ({ name: n + '.java', text: fs.readFileSync(path.join(__dirname, '../examples', n + '.java'), 'utf8') });
const W = (n, role, port, type = 'm') => ({ n, role, port, type }), drive = [W('front_left_drive', 'fl', 'CM0'), W('front_right_drive', 'fr', 'CM1'), W('back_left_drive', 'bl', 'CM2'), W('back_right_drive', 'br', 'CM3')], shoot = [W('shooter', 'shoot', 'EM1'), W('intake', 'feed', 'EM0'), W('gate', 'gate', 'CS0', 's')];
const run = (files, wires, extra) => X.runOpMode(files, null, { ...X.ROBOTS.main, ...extra, wires }, { x: 59.25, y: 7.4, h: Math.PI / 2 }, { alliance: 'red', presses: [] });
let bad = 0; const ok = (n, c, d) => { if (!c) bad++; console.log(c ? 'ok  ' : 'BAD ', n, c ? '' : d); };
(async () => {
  const pin = [ex('PinpointDrive')], ped = [ex('PedroShootPark')]; let r;
  r = await run(pin, undefined); ok('no wiring: runs as before', !r.error && r.score.total === 8, r.score);
  r = await run(pin, drive); ok('right wiring: same result', !r.error && r.score.total === 8, r.error || r.score);
  r = await run(pin, drive.slice(1)); ok('missing motor: stops in INIT and names it', r.error && /"front_left_drive".*Nothing is wired/.test(r.error.msg) && r.error.line > 0, r.error);
  r = await run(pin, [W('Front_Left_Drive', 'fl', 'CM0'), ...drive.slice(1)]); ok('wrong capitals: says so', r.error && /capital/.test(r.error.msg), r.error);
  r = await run(pin, [W('front_left_drive', 'gate', 'CS0', 's'), ...drive.slice(1)]); ok('motor wired as a servo: says so', r.error && /wired as a servo/.test(r.error.msg), r.error);
  r = await run(pin, [W('front_left_drive', 'fr', 'CM0'), W('front_right_drive', 'fl', 'CM1'), ...drive.slice(2)]); const e = r.sim.trace.at(-1), g = (await run(pin, drive)).sim.trace.at(-1); ok('swapped wheels: warns and drives wrong', r.sim.events.some(v => /sounds like the front left wheel, but it is wired to the front right wheel/.test(v.text)) && Math.hypot(e[1] - g[1], e[2] - g[2]) + Math.abs(e[3] - g[3]) > 1, [e.slice(1, 4), g.slice(1, 4)]);
  r = await run(ped, [...shoot, W('spare', 'other', 'EM3')]); ok('Pedro auto: 28, spare motor reported as unused', !r.error && r.score.total === 28 && r.sim.events.some(v => /never uses it: spare$/.test(v.text)), r.error || r.sim.events.map(v => v.text));
  r = await run(ped, shoot.slice(1)); ok('Pedro auto without a shooter: stops', r.error && /"shooter"/.test(r.error.msg), r.error);
  const con = { name: 'MyNames.java', text: 'import com.pedropathing.ftc.drivetrains.MecanumConstants; class MyNames { static MecanumConstants c = new MecanumConstants().rightFrontMotorName("rf").rightRearMotorName("rr").leftRearMotorName("lr").leftFrontMotorName("lf"); }' }, pw = [W('lf', 'fl', 'CM0'), W('rf', 'fr', 'CM1'), W('lr', 'bl', 'CM2'), W('rr', 'br', 'CM3'), ...shoot];
  r = await run([...ped, con], pw); ok('Pedro names wired right: 28', !r.error && r.score.total === 28, r.error || r.score);
  r = await run([...ped, con], pw.slice(1)); ok('Pedro name not wired: stops', r.error && /"lf"/.test(r.error.msg), r.error);
  r = await run([...ped, con], [W('lf', 'bl', 'CM0'), W('rf', 'fr', 'CM1'), W('lr', 'fl', 'CM2'), W('rr', 'br', 'CM3'), ...shoot]); ok('Pedro wheels swapped: warns and misses the park', r.sim.events.some(v => /Pedro uses "lf"/.test(v.text)) && !r.score.park, r.score);
  const T = (await run(ped, shoot)).sim.trace; ok('lights: wheels, shooter, intake and gate change', T.some(q => Math.abs(q[8]) > .2) && T.some(q => q[12].mshooter > .5) && T.some(q => q[12].mintake > .5) && T.some(q => q[13]) && !T[0][13]);
  console.log(bad ? bad + ' wrong' : 'wiring works'); process.exit(bad ? 1 : 0);
})();
