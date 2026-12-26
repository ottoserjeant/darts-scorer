// Four players scoring by tapping: closest to bull, a rethrow, automatic switching, double out. node test/tap.js <output folder>
const path = require('path'), out = process.argv[2] || require('os').tmpdir(), A = require('assert');
(async () => {
  const b = await require('playwright').chromium.launch(), errs = [];
  const open = async (w, h) => { const p = await b.newPage({ viewport: { width: w, height: h } }); p.on('pageerror', e => errs.push(e.message)); await p.route('**fonts.g**', q => q.abort()); await p.addInitScript(() => { window.said = []; speechSynthesis.speak = u => said.push(u.text); }); await p.goto('file://' + path.join(__dirname, '..', 'index.html')); return p; };
  const p = await open(390, 844); p.setDefaultTimeout(8000); const st = () => p.evaluate(() => JSON.parse(localStorage['darts-scorer-1']));
  const tap = async (r, a) => { const q = await p.locator('#board').boundingBox(), k = (Math.min(q.width, q.height) - 12) / 424, t = a * Math.PI / 180; await p.mouse.click(q.x + q.width / 2 + r * k * Math.sin(t), q.y + q.height / 2 - r * k * Math.cos(t)); };
  const miss = () => p.locator('#tools').getByRole('button', { name: 'Miss' }).click(), D = 157, T = 96; // drawn radius of the double and treble rings
  A.equal(await p.locator('#dlg').isVisible(), true, 'asks for the game at first start'); await p.screenshot({ path: path.join(out, 't-setup.png') });
  for (const [i, n] of ['Ann', 'Bob', 'Cat', 'Dan'].entries()) await p.fill('#n' + i, n);
  await p.check('#g301'); await p.click('#begin');
  await miss(); await tap(60, 40); await miss(); await tap(5, 90); await p.screenshot({ path: path.join(out, 't-bull.png') });
  A.match(await p.textContent('#hint'), /Ann and Cat missed and throw again/);
  await p.waitForFunction(() => JSON.parse(localStorage['darts-scorer-1']).bull?.throwers.length === 2, null, { timeout: 9000 });
  await tap(100, 0); await tap(20, 0);
  await p.waitForFunction(() => !JSON.parse(localStorage['darts-scorer-1']).bull, null, { timeout: 9000 });
  A.deepEqual((await st()).cfg.players, ['Dan', 'Bob', 'Cat', 'Ann']); A.equal((await st()).cfg.start, 301);
  A.equal(await p.getByRole('button', { name: 'Next' }).count(), 0, 'no Next button');
  await tap(T, 0); await tap(T, 0); await tap(T, 0); await p.screenshot({ path: path.join(out, 't-play.png') });
  const turns = n => p.waitForFunction(n => JSON.parse(localStorage['darts-scorer-1']).turns.length === n, n, { timeout: 6000 });
  await turns(1); A.equal(await p.textContent('.p.on b'), 'Bob');
  for (let i = 2; i <= 4; i++) { await tap(120, 0); await miss(); await miss(); await turns(i); }
  A.equal(await p.textContent('.p.on b'), 'Dan'); A.equal(await p.textContent('.p.on output'), '121'); A.equal(await p.textContent('.p.on i'), 'T20  T11  D14'); await p.screenshot({ path: path.join(out, 't-route.png') });
  await tap(T, 0); A.equal(await p.textContent('.p.on i'), 'T15  D8', '61 with two darts'); await tap(130, 18); A.equal(await p.locator('.p.on i').isVisible(), false, '60 has no one-dart finish'); await tap(120, 0); // 40 left
  await turns(5); for (let i = 6; i <= 8; i++) { await miss(); await miss(); await miss(); await turns(i); }
  await tap(120, 0); await tap(120, 0); A.match(await p.textContent('#hint'), /Bust/, 'single 20s to zero is a bust'); await turns(9);
  for (let i = 10; i <= 12; i++) { await miss(); await miss(); await miss(); await turns(i); }
  await tap(D, 0); A.match(await p.textContent('#hint'), /Game shot/); 
  await p.setViewportSize({ width: 390, height: 844 });
  const said = await p.evaluate(() => said); console.log(JSON.stringify(said)); A.ok(said.includes('60. 180')); A.ok(said.includes('40. Game shot, and the leg!')); A.ok(said.includes('You require. 40')); A.ok(!said.some(t => /double|treble/i.test(t)));
  for (const [n, w, h] of [['t-wide', 1000, 700], ['t-land', 844, 390], ['t-small', 360, 640]]) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(80); const o = await p.evaluate(() => [document.documentElement.scrollWidth - innerWidth, Math.round(document.querySelector('#players').lastElementChild.getBoundingClientRect().bottom - innerHeight), ...[...document.querySelectorAll('.p')].map(e => e.scrollWidth - e.clientWidth)]); console.log(n, 'overflow', JSON.stringify(o)); await p.screenshot({ path: path.join(out, n + '.png') }); }
  // two players, both on a finish
  const q = await open(390, 844); await q.evaluate(() => { const T = { n: 20, m: 3 }, v = [T, T, T]; localStorage['darts-scorer-1'] = JSON.stringify({ cfg: { start: 501, doubleOut: true, players: ['Ann', 'Bob'] }, turns: [v, v, [T, T, { n: 1, m: 1 }], [T, T, { n: 17, m: 1 }], [{ n: 0, m: 0 }, { n: 0, m: 0 }, { n: 0, m: 0 }], [{ n: 20, m: 1 }, { n: 0, m: 0 }, { n: 0, m: 0 }], [{ n: 20, m: 1 }, { n: 0, m: 0 }, { n: 0, m: 0 }], [{ n: 0, m: 0 }, { n: 0, m: 0 }, { n: 0, m: 0 }], [{ n: 10, m: 1 }, { n: 0, m: 0 }, { n: 0, m: 0 }]].slice(0, 8), cur: [] }); });
  await q.reload(); console.log('two players', await q.$$eval('.p', e => e.map(x => x.innerText.replace(/\n+/g, ' | ')))); await q.screenshot({ path: path.join(out, 't-two.png') });
  await q.setViewportSize({ width: 1000, height: 700 }); await q.waitForTimeout(80); await q.screenshot({ path: path.join(out, 't-two-wide.png') });
  // first to two legs, calling totals only
  const m = await open(390, 844); m.setDefaultTimeout(8000); const ms = () => m.evaluate(() => JSON.parse(localStorage['darts-scorer-1'])), put = async n => { const k = (await ms()).turns.length; await m.click('#type'); await m.keyboard.type(String(n)); await m.keyboard.press('Enter'); await m.waitForFunction(k => JSON.parse(localStorage['darts-scorer-1']).turns.length > k, k); };
  await m.fill('#n0', 'Ann'); await m.fill('#n1', 'Bob'); await m.check('#g301'); await m.check('#flist'); await m.click('#fewer'); A.equal(await m.inputValue('#legs'), '2'); await m.locator('#calls label').nth(1).click(); A.equal((await ms()).calls, 'total'); await m.click('#begin');
  A.equal((await ms()).cfg.legs, 2); const mb = await m.locator('#board').boundingBox(), hit = async () => { const n = await m.locator('.slot:not(.empty)').count(); await m.mouse.click(mb.x + mb.width / 2, mb.y + mb.height / 2 - 96 * (Math.min(mb.width, mb.height) - 12) / 424); return n; };
  await hit(); await hit(); A.deepEqual(await m.evaluate(() => said), [], 'quiet until the third dart'); await hit(); A.deepEqual(await m.evaluate(() => said), ['180']); await m.waitForFunction(() => JSON.parse(localStorage['darts-scorer-1']).turns.length === 1);
  await put(0); await put(121); A.equal(await m.textContent('.p:not(.on) .lg'), 'Legs1'); await m.screenshot({ path: path.join(out, 't-legs.png') });
  A.equal(await m.textContent('.p.on b'), 'Bob', 'the other player starts the next leg'); for (const n of [0, 180, 0, 121]) await put(n);
  A.match(await m.textContent('#hint'), /Ann wins the match, 2.0/); A.equal(await m.textContent('.p.on .lg'), 'Legs2'); const mk = (await ms()).turns.length; await m.screenshot({ path: path.join(out, 't-match.png') });
  await hit(); await m.waitForTimeout(3300); A.equal((await ms()).turns.length, mk, 'nothing scores after the match'); A.equal((await ms()).cur.length, 0);
  const ml = await m.evaluate(() => said); A.ok(ml.includes('121. Game shot, and the leg!')); A.ok(ml.includes('121. Game shot, and the match!'));
  await m.click('#type'); A.equal(await m.locator('#whose input').count(), 1); await m.keyboard.type('60'); await m.keyboard.press('Enter'); A.equal(await m.textContent('.p.on b'), 'Bob', 'a corrected last visit reopens the match');
  await m.click('#undo'); await m.locator('#tools').getByRole('button', { name: 'New game' }).click(); A.equal(await m.inputValue('#n0'), 'Ann'); A.equal(await m.inputValue('#legs'), '2'); await m.screenshot({ path: path.join(out, 't-setup2.png') });
  for (const [w, h] of [[360, 640], [844, 390], [1000, 700]]) { await m.setViewportSize({ width: w, height: h }); await m.waitForTimeout(60); console.log('legs', w, 'overflow', JSON.stringify(await m.evaluate(() => [...document.querySelectorAll('.p,#setup')].map(e => e.scrollWidth - e.clientWidth)))); }
  // typing a score in
  const e = await open(390, 844); e.setDefaultTimeout(8000); await e.fill('#n0', 'Ann'); await e.fill('#n1', 'Bob'); await e.check('#flist'); await e.click('#begin');
  const es = () => e.evaluate(() => JSON.parse(localStorage['darts-scorer-1'])), type = async n => { for (const c of String(n)) await e.locator('#pad').getByRole('button', { name: c, exact: true }).click(); }, on = () => e.textContent('.p.on b');
  await e.locator('#tools').getByRole('button', { name: 'Miss' }).click(); await e.click('#type'); A.equal(await e.locator('#whose input').count(), 1); A.equal(await e.isDisabled('#scoreOk'), true);
  await type(179); A.match(await e.textContent('#leaves'), /cannot score 179/); A.equal(await e.isDisabled('#scoreOk'), true); await e.getByRole('button', { name: 'Clear' }).click();
  await type(85); A.equal(await e.textContent('#leaves'), 'Leaves 416'); await e.screenshot({ path: path.join(out, 't-type.png') }); await e.click('#scoreOk');
  A.equal((await es()).cur[0].total, 85); A.equal(await e.textContent('.p.on output'), '416'); await e.screenshot({ path: path.join(out, 't-typed.png') });
  await e.waitForFunction(() => JSON.parse(localStorage['darts-scorer-1']).turns.length === 1); A.equal(await on(), 'Bob');
  await e.click('#type'); await e.locator('#whose label').nth(1).click(); await type(100); A.equal(await e.textContent('#leaves'), 'Leaves 401'); await e.screenshot({ path: path.join(out, 't-type-last.png') }); await e.click('#scoreOk'); // too late: fix Ann's score
  A.equal((await es()).turns[0][0].total, 100); A.equal(await on(), 'Bob'); A.equal(await e.textContent('.p:not(.on) output'), '401');
  await e.click('#undo'); A.equal((await es()).turns[0][0].total, 85, 'undo'); A.equal(await on(), 'Bob');
  await e.click('#type'); await e.keyboard.type('26'); await e.waitForTimeout(3300); A.equal((await es()).turns.length, 1, 'waits while typing'); await e.keyboard.press('Enter'); await e.waitForFunction(() => JSON.parse(localStorage['darts-scorer-1']).turns.length === 2);
  A.equal(await e.textContent('.p:not(.on) output'), '475'); const heard = await e.evaluate(() => said); for (const w of ['85', '100', '26']) A.ok(heard.includes(w), 'called ' + w);
  for (const [n, w, h] of [['t-type-land', 844, 390], ['t-type-small', 360, 640]]) { await e.setViewportSize({ width: w, height: h }); if (!await e.locator('#score').isVisible()) await e.click('#type'); await e.waitForTimeout(80); console.log(n, 'dialog overflow', await e.evaluate(() => { const d = document.querySelector('#score'); return [d.scrollWidth - d.clientWidth, d.scrollHeight - d.clientHeight, document.documentElement.scrollWidth - innerWidth]; })); await e.screenshot({ path: path.join(out, n + '.png') }); }
  A.deepEqual(errs, []); console.log('PASS'); await b.close();
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
