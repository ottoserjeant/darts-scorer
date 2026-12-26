// Whole-app check: plays a simulated camera film (y4m) into Chromium and compares the score with the darts thrown.
// node test/browser.js <output folder>
const fs = require('fs'), path = require('path'), http = require('http'), V = require('../vision.js'), S = require('./render.js'), G = require('../game.js');
const out = process.argv[2] || require('os').tmpdir(), W = 960, H = 720, FPS = 10;
const throws = [[22, 14], [-5, 6], null, [2, -103], [-8, -60], [30, -99], null, [120, 40], [-103, 3], [6, 168 - 3], null]; // null = darts taken out
(async () => {
  const r = S.rng(4), cam = S.makeCam({ w: W, h: H, f: 1000, dist: 800, yaw: 30, pitch: 22, roll: 2 }), bg = S.background(cam), light = [.2, .3, .7];
  const file = path.join(out, 'cam.y4m'), fd = fs.openSync(file, 'w'); fs.writeSync(fd, `YUV4MPEG2 W${W} H${H} F${FPS}:1 Ip A1:1 C420jpeg\n`);
  const put = (buf, n, hand) => { for (let k = 0; k < n; k++) {
    const im = S.shoot(buf, cam, r, { noise: 7, gain: 1 + S.gauss(r) * .01, dx: S.gauss(r) * .6, dy: S.gauss(r) * .6 }).data, ph = r() * 6.28, Y = Buffer.alloc(W * H * 1.5);
    if (hand) for (let y = 200; y < 720; y++) for (let x = 250 + k * 40; x < 480 + k * 40; x++) { const p = (y * W + x) * 4; im[p] = 200; im[p + 1] = 150; im[p + 2] = 125; }
    for (let i = 0; i < W * H; i++) Y[i] = Math.min(255, (.299 * im[i * 4] + .587 * im[i * 4 + 1] + .114 * im[i * 4 + 2]) * (1 + .05 * Math.sin((i / W | 0) / 55 + ph))); // lamps flicker in bands
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const p = (y * W + x) * 4, j = (y / 2) * (W / 2) + x / 2, [R, Gr, B] = [im[p], im[p + 1], im[p + 2]]; Y[W * H + j] = 128 - .1687 * R - .3313 * Gr + .5 * B; Y[W * H * 1.25 + j] = 128 + .5 * R - .4187 * Gr - .0813 * B; }
    fs.writeSync(fd, 'FRAME\n'); fs.writeSync(fd, Y);
  } };
  let buf = bg; put(bg, 80);
  const want = [[]];
  for (const t of throws) { if (!t) { put(buf, 5, true); buf = bg; put(bg, 18); want.push([]); continue; } buf = S.drawDart(buf, cam, S.randomDart(r, ...t), light); put(buf, 16); want.at(-1).push(G.name(V.scoreAt(...t))); }
  fs.closeSync(fd); want.pop(); want.shift(); // the first two darts are for the bull
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.mp3': 'audio/mpeg' };
  const srv = http.createServer((q, a) => { const f = path.join(__dirname, '..', q.url === '/' ? 'index.html' : path.basename(q.url.split('?')[0])); fs.readFile(f, (e, d) => { a.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(f)] || 'text/plain' }); a.end(d); }); }).listen(0);
  const b = await require('playwright').chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${file}`] });
  const page = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true }); const errs = [];
  await page.addInitScript(() => { window.said = []; window.played = 0; addEventListener('call', e => said.push(e.detail)); const st = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (...a) { if (this.buffer.duration > .3) window.played++; return st.apply(this, a); }; speechSynthesis.speak = u => said.push('FALLBACK ' + u.text); });
  page.on('pageerror', e => errs.push(e.message)); await page.route('**fonts.g**', q => q.abort());
  await page.goto(`http://localhost:${srv.address().port}/`);
  const shot = n => page.screenshot({ path: path.join(out, n + '.png') });
  await shot('1-start'); await page.fill('#n0', 'Ann'); await page.fill('#n1', 'Bob'); await page.click('#begin'); await page.getByRole('button', { name: 'Use camera' }).click(); await page.click('#cam');
  await page.waitForFunction(() => /Found/.test(document.querySelector('#msg').textContent), null, { timeout: 15000 }); await shot('2-align');
  await page.waitForFunction(() => [...document.querySelectorAll('#tools button')].some(b => b.textContent === 'Line up'), null, { timeout: 15000 }); console.log('found the board and started by itself');
  const turns = () => page.evaluate(k => { const s = JSON.parse(localStorage[k]); return s.bull ? [] : [...s.turns, s.cur]; }, 'darts-scorer-1');
  let snap = false; const t0 = Date.now();
  while (Date.now() - t0 < 50000) { await page.waitForTimeout(300); const t = await turns(); if (!t.length) continue; if (!snap && t.flat().length === 3) { snap = true; await shot('3-live'); } if (t.length > want.length) break; }
  const got = (await turns()).slice(0, want.length).map(t => t.map(G.name)); await shot('4-after');
  console.log('thrown', JSON.stringify(want)); console.log('scored', JSON.stringify(got)); console.log('page errors', errs);
  // The film loops. Reopen the last turn with Undo, then the next dart must start a new turn.
  await page.click('#undo'); const n = (await turns()).length, t1 = Date.now(); let after = [];
  while (Date.now() - t1 < 25000) { await page.waitForTimeout(200); after = await turns(); if (after.length > n && after.at(-1).length) break; }
  const undoOk = after.length === n + 1 && G.name(after.at(-1)[0] || { n: 0 }) === G.name(V.scoreAt(...throws[0])); console.log('undo then throw:', undoOk ? 'ok' : JSON.stringify(after.map(t => t.map(G.name))));
  // Type a score over what the camera read, and have the darts come out while the keypad is still open.
  const k0 = after.length; await page.click('#type'); for (const c of '45') await page.locator('#pad').getByRole('button', { name: c, exact: true }).click(); await shot('5-type');
  const t2 = Date.now(); while (Date.now() - t2 < 25000 && (await turns()).length === k0) await page.waitForTimeout(100);
  await page.click('#scoreOk'); let typedTurns = await turns(); const typeOk = typedTurns.length === k0 + 1 && typedTurns[k0 - 1][0].total === 45 && typedTurns[k0 - 1].length === 1;
  const t3 = Date.now(); while (Date.now() - t3 < 25000 && !(typedTurns = await turns())[k0]?.length) await page.waitForTimeout(100);
  const nextOk = !!typedTurns[k0]?.length && !typedTurns[k0][0].total; console.log('typed over a camera turn:', typeOk ? 'ok' : JSON.stringify(typedTurns), '| camera carries on:', nextOk ? 'ok' : 'NO');
  const order = await page.evaluate(k => JSON.parse(localStorage[k]).cfg.players.join(), 'darts-scorer-1'), said = await page.evaluate(() => said);
  console.log('clips played', await page.evaluate(() => played)); console.log('order', order, '\nsaid', JSON.stringify(said));
  const ok = undoOk && typeOk && nextOk && order === 'Bob,Ann' && said.includes('3 83') && !said.some(t => /FALLBACK/.test(t)) && await page.evaluate(() => played) >= 10 && JSON.stringify(got) === JSON.stringify(want) && !errs.length; console.log(ok ? 'PASS' : 'FAIL');
  await b.close(); srv.close(); fs.unlinkSync(file); process.exit(ok ? 0 : 1);
})();
