// node --test test/
const test = require('node:test'), A = require('node:assert'), G = require('../game.js'), V = require('../vision.js');
const d = s => s === 'BULL' ? { n: 25, m: 2 } : s === 'MISS' ? { n: 0, m: 0 } : { n: +s.replace(/\D/g, ''), m: s[0] === 'T' ? 3 : s[0] === 'D' ? 2 : 1 };
const T = s => s.split(' ').map(d), cfg = { start: 501, doubleOut: true, players: ['A', 'B'] };
test('board positions', () => {
  const at = (r, a) => { const q = V.scoreAt(...V.polar(r, a)); return [q.n, q.m]; };
  A.deepEqual(at(103, 0), [20, 3]); A.deepEqual(at(166, 90), [6, 2]); A.deepEqual(at(130, 180), [3, 1]); A.deepEqual(at(103, 270), [11, 3]);
  A.deepEqual(at(0, 0), [25, 2]); A.deepEqual(at(10, 0), [25, 1]); A.deepEqual(at(171, 0), [0, 0]); A.deepEqual(at(50, 9.5), [1, 1]); A.deepEqual(at(50, 350), [5, 1]);
});
test('180, then the other player', () => { const s = G.replay(cfg, [T('T20 T20 T20')], []); A.equal(s.players[0].left, 321); A.equal(s.active, 1); A.equal(s.players[0].avg, 180); });
test('nine darter wins the leg', () => {
  const s = G.replay({ ...cfg, players: ['A'] }, [T('T20 T20 T20'), T('T20 T20 T20'), T('T20 T19 D12')], []);
  A.equal(s.players[0].legs, 1); A.equal(s.players[0].left, 501); A.equal(Math.round(s.players[0].avg), 167);
});
test('busts', () => {
  A.equal(G.playTurn(cfg, 40, T('20 20')).bust, true, 'zero without a double');
  A.equal(G.playTurn(cfg, 40, T('20 19')).bust, true, 'one left');
  A.equal(G.playTurn(cfg, 10, T('20')).left, 10, 'score goes back');
  A.equal(G.playTurn(cfg, 40, T('D20')).won, true);
  A.equal(G.playTurn(cfg, 50, T('BULL')).won, true);
  A.equal(G.playTurn({ ...cfg, doubleOut: false }, 20, T('20')).won, true);
});
test('winner of a leg does not start the next', () => { const s = G.replay({ ...cfg, start: 40 }, [T('D20')], []); A.equal(s.active, 1); A.equal(s.players[1].left, 40); });
test('checkout routes add up and end on a double', () => {
  for (const k of [1, 2, 3]) for (let n = 0; n <= 180; n++) { const c = G.checkout(n, k); if (!c) continue; A.ok(c.length <= k); A.equal(c.reduce((s, x) => s + G.val(x), 0), n, 'route for ' + n); A.equal(c.at(-1).m, 2); for (const d of c) A.ok(d.n >= 1 && (d.n <= 20 || (d.n === 25 && d.m < 3))); }
});
test('a route is shown exactly when a finish exists', () => { // against every possible combination of darts
  const all = [{ n: 25, m: 1 }, { n: 25, m: 2 }]; for (let n = 1; n <= 20; n++) for (const m of [1, 2, 3]) all.push({ n, m });
  const v = [...new Set(all.map(G.val))]; let can = new Set(all.filter(d => d.m === 2).map(G.val));
  for (const k of [1, 2, 3]) { for (let n = 0; n <= 180; n++) A.equal(!!G.checkout(n, k), can.has(n), `${n} with ${k}`); can = new Set([...can, ...[...can].flatMap(x => v.map(y => x + y))]); }
});
test('familiar routes', () => {
  const r = (n, k = 3) => (G.checkout(n, k) || []).map(G.name).join(' ');
  A.equal(r(170), 'T20 T20 Bull'); A.equal(r(167), 'T20 T19 Bull'); A.equal(r(121), 'T20 T11 D14'); A.equal(r(100), 'T20 D20'); A.equal(r(40), 'D20'); A.equal(r(32, 1), 'D16');
  A.equal(r(110), 'T20 10 D20'); A.equal(r(110, 2), 'T20 Bull'); A.equal(r(50), '10 D20'); A.equal(r(50, 1), 'Bull'); A.equal(r(120, 2), '');
  A.deepEqual([...Array(169).keys()].map(i => i + 2).filter(n => !r(n)), [159, 162, 163, 165, 166, 168, 169]);
});
test('called as full numbers', () => { A.equal(G.spoken(d('T20')), '60'); A.equal(G.spoken(d('D16')), '32'); A.equal(G.spoken(d('BULL')), '50'); A.equal(G.spoken(d('MISS')), 'Miss'); });
test('closest to the bull', () => {
  const at = r => ({ x: 0, y: r }), miss = {};
  A.deepEqual(G.bullOrder([0, 1, 2, 3], [at(40), at(5), at(90), at(12)]).order, [1, 3, 0, 2]);
  A.deepEqual(G.bullOrder([0, 1, 2], [miss, at(50), at(20)]), { order: [2, 1, 0], again: [], gap: 30 });
  const r = G.bullOrder([0, 1, 2], [miss, at(50), miss]); A.deepEqual(r.order, [1]); A.deepEqual(r.again, [0, 2]);
});
test('every call has a recorded clip', () => {
  const V = require('../voice.json'), one = [0, 25, 50]; for (let n = 1; n <= 20; n++) one.push(n, 2 * n, 3 * n);
  const need = new Set(['miss', 'noscore', 'bust', 'gameshot', 'match', 'require', 'again', 'next', 'bull', 'gameon', ...one.filter(Boolean)]);
  for (const a of one) for (const b of one) for (const c of one) if (a + b + c) need.add(a + b + c);
  for (let n = 2; n <= 170; n++) if (G.checkout(n, 3)) need.add(n);
  A.deepEqual([...need].filter(n => !V[n]), []);
});
test('a visit typed in as one total', () => {
  const t = (n, left = 501) => G.playTurn(cfg, left, [{ n: 0, m: 0, total: n }]);
  A.equal(t(85).left, 416); A.equal(t(85).done, true); A.equal(t(0).left, 501); A.equal(t(0).done, true);
  A.equal(t(40, 40).won, true); A.equal(t(39, 40).bust, true); A.equal(t(60, 40).left, 40); A.equal(t(170, 170).won, true); A.equal(t(159, 159).bust, true, '159 cannot end on a double');
  const s = G.replay(cfg, [[{ n: 0, m: 0, total: 180 }], T('T20 T20 T20')], []); A.equal(s.players[0].left, 321); A.equal(s.players[0].avg, 180); A.equal(s.active, 0);
  const one = [0, 25, 50], can = new Set(); for (let n = 1; n <= 20; n++) one.push(n, 2 * n, 3 * n); for (const a of one) for (const b of one) for (const c of one) can.add(a + b + c);
  for (let n = 0; n <= 200; n++) A.equal(G.possible(n), can.has(n), 'total ' + n);
});
test('first to a number of legs', () => {
  const c = { ...cfg, start: 40, legs: 2 }, m = T('MISS MISS MISS');
  let s = G.replay(c, [T('D20')], []); A.equal(s.winner, -1); A.equal(s.players[0].legs, 1); A.equal(s.active, 1);
  s = G.replay(c, [T('D20'), m, T('D20')], []); A.equal(s.winner, 0); A.equal(s.players[0].legs, 2); A.equal(s.active, 0);
  A.equal(G.replay(c, [T('D20'), T('D20')], []).winner, -1, 'one leg each');
  A.equal(G.replay({ ...c, legs: undefined }, [T('D20'), m, T('D20'), m, T('D20')], []).winner, -1, 'games saved before this setting play on');
});
