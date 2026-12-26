// A low phone that is still being put in place, gets knocked between two darts, and is recentred by hand between the next two. node test/knock.js <output folder>
const fs = require('fs'), path = require('path'), http = require('http'), V = require('../vision.js'), S = require('./render.js'), G = require('../game.js');
const out = process.argv[2] || require('os').tmpdir(), W = 720, H = 960, r = S.rng(11), file = path.join(out, 'knock.y4m'), fd = fs.openSync(file, 'w');
const A = S.makeCam({ w: W, h: H, f: 950, dist: 800, yaw: 22, pitch: 42, oy: 60 }), B = S.makeCam({ w: W, h: H, f: 950, dist: 830, yaw: 17, pitch: 38, oy: 0, ox: 35, roll: 3 });
fs.writeSync(fd, `YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`);
const put = (buf, cam, n) => { for (let k = 0; k < n; k++) {
  const im = S.shoot(buf, cam, r, { noise: 6, dx: S.gauss(r) * .5, dy: S.gauss(r) * .5 }).data, Y = Buffer.alloc(W * H * 1.5), ph = r() * 6.28;
  for (let i = 0; i < W * H; i++) Y[i] = Math.min(255, (.299 * im[i * 4] + .587 * im[i * 4 + 1] + .114 * im[i * 4 + 2]) * (1 + .04 * Math.sin((i / W | 0) / 50 + ph)));
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const p = (y * W + x) * 4, j = (y / 2) * (W / 2) + x / 2, [R, Gr, Bl] = [im[p], im[p + 1], im[p + 2]]; Y[W * H + j] = 128 - .1687 * R - .3313 * Gr + .5 * Bl; Y[W * H * 1.25 + j] = 128 + .5 * R - .4187 * Gr - .0813 * Bl; }
  fs.writeSync(fd, 'FRAME\n'); fs.writeSync(fd, Y);
} };
const wall = new Float32Array(W * H * 3).fill(115), a0 = S.background(A), b0 = S.background(B), light = [.15, .3, .7], d1 = S.randomDart(r, 0, -60), d2 = S.randomDart(r, 62, -3), d3 = S.randomDart(r, -40, 60);
const a1 = S.drawDart(a0, A, d1, light), b1 = S.drawDart(b0, B, d1, light), b2 = S.drawDart(b1, B, d2, light), b3 = S.drawDart(b2, B, d3, light);
put(wall, A, 30); put(a0, A, 70); put(a1, A, 25); put(b1, B, 70); put(b2, B, 45); put(b3, B, 20); put(b0, B, 40); fs.closeSync(fd);
const want = [d1, d2, d3].map(d => G.name(V.scoreAt(d.x, d.y)));
(async () => {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.mp3': 'audio/mpeg' };
  const srv = http.createServer((q, a) => { const f = path.join(__dirname, '..', q.url === '/' ? 'index.html' : path.basename(q.url.split('?')[0])); fs.readFile(f, (e, d) => { a.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(f)] || 'text/plain' }); a.end(d); }); }).listen(0);
  const b = await require('playwright').chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${file}`] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }), errs = []; p.on('pageerror', e => errs.push(e.message)); await p.route('**fonts.g**', q => q.abort()); await p.goto(`http://localhost:${srv.address().port}/`);
  await p.fill('#n0', 'Ann'); await p.fill('#n1', 'Bob'); await p.locator('#flist').check({ force: true }); await p.click('#begin'); await p.getByRole('button', { name: 'Use camera' }).click(); await p.click('#cam');
  const st = () => p.evaluate(() => JSON.parse(localStorage['darts-scorer-1'])), t0 = Date.now(), log = []; let s, m = '', tapped = false;
  while (Date.now() - t0 < 45000) { await p.waitForTimeout(150); const n = await p.textContent('#msg'); s = await st(); const l = `${n} [${s.cur.map(G.name)}]`; if (l !== m) { m = l; log.push(((Date.now() - t0) / 1000).toFixed(1) + 's ' + l); if (/Found the board again/.test(n)) await p.screenshot({ path: path.join(out, 'k-moved.png') }); } if (s.cur.length === 2 && !tapped) { tapped = true; await p.screenshot({ path: path.join(out, 'k-two.png') }); await p.getByRole('button', { name: 'Recentre' }).click(); } if (s.turns.length) break; }
  const got = (s.turns[0] || s.cur).map(G.name); console.log(log.join('\n')); console.log('thrown', want.join(), 'scored', got.join(), 'takeout', s.turns.length === 1, 'errors', errs);
  const ok = s.turns.length === 1 && got.join() === want.join() && !errs.length; console.log(ok ? 'PASS' : 'FAIL'); await b.close(); srv.close(); fs.unlinkSync(file); process.exit(ok ? 0 : 1);
})();
