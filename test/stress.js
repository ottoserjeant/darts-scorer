// Real-phone trouble, one at a time: flicker bands, grain, wobble, brightness hunting, focus breathing.
// node test/stress.js [turns] prints how many darts are seen and read under each.
const V = require('../vision.js'), S = require('./render.js'), { spawn } = require('child_process');
const turns = +process.argv[2] || 3, only = process.argv[3], W = 900, H = 800;
const kinds = { calm: {}, grain: { noise: 11 }, flicker: { band: .05 }, 'strong flicker': { band: .12 }, wobble: { shake: .7 }, 'hand held': { shake: 1.6, drift: .25 }, brightness: { hunt: .05, noise: 6 }, focus: { zoom: .003, noise: 5 }, 'all mild': { noise: 8, band: .04, shake: .5, hunt: .03, zoom: .001 } };
const names = Object.keys(kinds);
if (only === undefined) {
  let next = 0; const go = () => { if (next >= names.length) return; const p = spawn(process.execPath, [__filename, turns, next++], { stdio: 'inherit' }); p.on('close', go); }; for (let i = 0; i < 4; i++) go();
} else {
  const k = { noise: 4, band: 0, shake: 0, drift: 0, hunt: 0, zoom: 0, ...kinds[names[only]] }, r = S.rng(41), cam = S.makeCam({ w: W, h: H, f: 1300, dist: 950, yaw: 30, pitch: 14 }), bg = S.background(cam);
  let now = 0, dx = 0, dy = 0, hunt = 0; const mo = [];
  const frame = buf => { // 10 looks a second
    now += 130; dx += S.gauss(r) * k.drift - dx * .02; dy += S.gauss(r) * k.drift - dy * .02; hunt = hunt * .9 + S.gauss(r) * k.hunt * .4;
    const im = S.shoot(buf, cam, r, { noise: k.noise, gain: 1 + hunt, dx: dx + S.gauss(r) * k.shake, dy: dy + S.gauss(r) * k.shake }), ph = r() * 6.28, z = 1 + S.gauss(r) * k.zoom, d = im.data;
    if (k.zoom) { const o = new Uint8ClampedArray(d); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = Math.max(0, Math.min(W - 1, Math.round((x - W / 2) * z + W / 2))), Y = Math.max(0, Math.min(H - 1, Math.round((y - H / 2) * z + H / 2))), p = (y * W + x) * 4, q = (Y * W + X) * 4; d[p] = o[q]; d[p + 1] = o[q + 1]; d[p + 2] = o[q + 2]; } }
    if (k.band) for (let y = 0; y < H; y++) { const g = 1 + k.band * Math.sin(y / 60 + ph); for (let p = y * W * 4, e = p + W * 4; p < e; p += 4) { d[p] *= g; d[p + 1] *= g; d[p + 2] *= g; } }
    return im;
  };
  let n = 0, seen = 0, ok = 0, take = 0, ready = 0, extra = 0; const lag = [];
  for (let t = 0; t < turns; t++) {
    const det = new V.Detector(cam.H, { f: 1300, cx: W / 2, cy: H / 2 }, W, H), light = [.15, .3, .7];
    const run = (buf, m, stop) => { let got = null; for (let i = 0; i < m; i++) { const ev = det.push(frame(buf), now); if (det.motion !== undefined) mo.push(det.motion); if (ev && ev.type !== 'none') { if (stop.includes(ev.type) && !got) { got = ev; lag.push(i * .13); } else if (ev.type === 'dart') extra++; } if (got && i > 12) break; } return got; };
    if (run(bg, 18, ['ready'])) ready++; let buf = bg;
    for (let j = 0; j < 3; j++) { const a = r() * 6.283, q = Math.sqrt(r()) * 165, x = q * Math.cos(a), y = q * Math.sin(a); buf = S.drawDart(buf, cam, S.randomDart(r, x, y), light); const ev = run(buf, 22, ['dart']), w = V.scoreAt(x, y); n++; if (ev) { seen++; if (ev.n === w.n && ev.m === w.m) ok++; } }
    if (run(bg, 22, ['takeout'])) take++;
  }
  mo.sort((a, b) => a - b); console.log(`${names[only].padEnd(16)} ready ${ready}/${turns}  seen ${seen}/${n}  right ${ok}/${n}  false ${extra}  takeouts ${take}/${turns}  motion median ${mo[mo.length >> 1].toFixed(4)}  wait ${(lag.sort((a, b) => a - b)[lag.length >> 1] || 0).toFixed(1)}s`);
}
