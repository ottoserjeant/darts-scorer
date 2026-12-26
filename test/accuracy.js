// How often does the detector read a simulated throw correctly? [GAP=ms] node test/accuracy.js [turns per view]
const V = require('../vision.js'), S = require('./render.js');
const { spawn } = require('child_process');
const turns = +process.argv[2] || 12, only = process.argv[3], W = 900, H = 800, gap = +(process.env.GAP ?? 1000); // gap: pause between throws on top of the 0.9 s it takes to read one
const views = { 'side 25°': { yaw: 25, pitch: 0 }, 'side 40°': { yaw: 40, pitch: 0 }, 'other side 40°': { yaw: -40, pitch: 5 }, 'above 35°': { yaw: 0, pitch: -35 }, 'below 30°': { yaw: 5, pitch: 30 }, 'corner 30/25°': { yaw: 30, pitch: -25, roll: 4 }, 'nearly head-on 8°': { yaw: 8, pitch: 3 } };
const names = Object.keys(views);
if (only === undefined) { // one process per view, four at a time
  let next = 0, tot = 0, good = 0, bad = 0, live = 0;
  const go = () => {
    if (next >= names.length) { if (!live) console.log(`\nTOTAL right ${good}/${tot} = ${(100 * good / tot).toFixed(1)}%   boards not found within 3mm: ${bad}/${names.length}`); return; }
    live++; const p = spawn(process.execPath, [__filename, turns, next++], { stdio: ['ignore', 'pipe', 'inherit'] }); let out = '';
    p.stdout.on('data', d => out += d);
    p.on('close', () => { live--; const m = out.match(/#(\d+) (\d+) (\d+)/); if (m) { good += +m[1]; tot += +m[2]; bad += +m[3]; } else process.exitCode = 1; process.stdout.write(out.replace(/#.*\n/, '')); go(); });
  };
  for (let i = 0; i < 4; i++) go();
} else {
  let tot = 0, good = 0, calBad = 0;
  const name = names[only], v = views[name];
  const r = S.rng(name.length * 77 + v.yaw), cam = S.makeCam({ w: W, h: H, f: 1300, dist: 850, ...v }), bg = S.background(cam);
  const found = V.findBoard(S.shoot(bg, cam, r));
  const err = found ? Math.max(...found.pts.map((p, i) => Math.hypot(p[0] - cam.pts[i][0], p[1] - cam.pts[i][1]))) / cam.ppm : 99;
  if (err > 3) calBad++;
  const pts = err < 6 ? found.pts : cam.pts;
  let n = 0, ok = 0, seen = 0, take = 0, flagged = 0; const e = [];
  for (let t = 0; t < turns; t++) {
    const det = new V.Detector(V.homography(V.MARKS, pts), { f: 900, cx: W / 2, cy: H / 2 }, W, H); let now = 0;
    const light = [r() * .5 - .25, .15 + r() * .35, .55 + r() * .3];
    const still = buf => { let ev = null; const j = [S.gauss(r) * .5, S.gauss(r) * .5], g = 1 + S.gauss(r) * .03; for (let k = 0; k < 6; k++) { ev = det.push(S.shoot(buf, cam, r, { gain: g, dx: j[0], dy: j[1] }), now += 150) || ev; } return ev; };
    let buf = bg; still(buf); now += gap;
    for (let k = 0; k < 3; k++) {
      const a = r() * 6.283, q = r(), rr = q < .5 ? 95 + r() * 16 : q < .7 ? 158 + r() * 14 : Math.sqrt(r()) * 172, x = rr * Math.cos(a), y = rr * Math.sin(a);
      buf = S.drawDart(buf, cam, S.randomDart(r, x, y), light);
      const ev = still(buf), want = V.scoreAt(x, y); n++; now += gap;
      if (process.env.DEBUG && ev?.type === 'dart' && Math.hypot(ev.x - x, ev.y - y) > 2) console.log('  tip off', Math.hypot(ev.x - x, ev.y - y) | 0, 'along', (() => { const a = cam.project(x, y, 0), b = cam.project(x, y, 150), l = Math.hypot(b[0] - a[0], b[1] - a[1]); return ((ev.px - a[0]) * (b[0] - a[0]) + (ev.py - a[1]) * (b[1] - a[1])) / l / cam.ppm | 0; })(), 'len', ev.len | 0, 'dart', k, 'at', x | 0, y | 0);
      if (ev?.type === 'dart') { seen++; e.push(Math.hypot(ev.x - x, ev.y - y)); if (ev.n === want.n && ev.m === want.m) ok++; else if (ev.gap < 2.5) flagged++; }
      else if (process.env.DEBUG) console.log('  missed', ev, x | 0, y | 0);
    }
    const evs = still(bg); if (evs?.type === 'takeout') take++; else if (process.env.DEBUG) console.log('  no takeout', evs, 'count', det.count, 'motion', det.motion);
  }
  e.sort((a, b) => a - b); tot += n; good += ok;
  console.log(`${name.padEnd(20)} board off by ${err.toFixed(1)}mm (fit ${found?.fit.toFixed(2)})  seen ${seen}/${n}  right ${ok}/${n}  wrong-but-flagged ${flagged}  tip error median ${e[e.length >> 1]?.toFixed(1)}mm p90 ${e[e.length * .9 | 0]?.toFixed(1)}mm  takeouts ${take}/${turns}`);
console.log(`#${good} ${tot} ${calBad}`);
}
