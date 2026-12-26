// Darts rules. The whole match is replayed from the list of turns, so undo and corrections are safe.
(function (root) {
  // A dart is {n, m}. A visit typed in as one number is a single entry with `total` instead.
  const typed = d => !!d && d.total !== undefined;
  const val = d => typed(d) ? d.total : d.n * d.m;
  const name = d => typed(d) ? String(d.total) : !d.n ? 'Miss' : d.n === 25 ? (d.m === 2 ? 'Bull' : '25') : ['', '', 'D', 'T'][d.m] + d.n;
  const spoken = d => d.n ? String(val(d)) : 'Miss'; // treble 20 is called as "60"
  // Closest to the bull. `throwers` are player numbers, darts[i] is throwers[i]'s dart ({x,y} in mm, neither if it missed).
  // Nearest goes first. Two or more complete misses cannot be split, so those players throw again.
  const fromBull = d => d.x === undefined ? Infinity : Math.hypot(d.x, d.y);
  function bullOrder(throwers, darts) {
    const all = throwers.map((p, i) => ({ p, r: fromBull(darts[i]) })), hit = all.filter(t => t.r < Infinity).sort((a, b) => a.r - b.r), out = all.filter(t => t.r === Infinity).map(t => t.p);
    return { order: [...hit.map(t => t.p), ...(out.length === 1 ? out : [])], again: out.length > 1 ? out : [], gap: Math.min(Infinity, ...hit.slice(1).map((t, i) => t.r - hit[i].r)) };
  }

  // cfg: {start: 501|301|701|0, doubleOut, legs, players:[names]}. start 0 = count-up practice. legs: first to this many wins the match (none = play on).
  function playTurn(cfg, before, darts) {
    let left = before, bust = false, won = false, used = 0;
    for (const d of darts) {
      if (bust || won) break;
      used++;
      if (typed(d)) used = 3;
      if (!cfg.start) { left += val(d); continue; }
      left -= val(d);
      if (left === 0 && (!cfg.doubleOut || (typed(d) ? checkout(before, 3) : d.m === 2))) won = true;
      else if (left < 0 || left === 0 || (cfg.doubleOut && left === 1)) bust = true;
    }
    if (bust) left = before;
    return { before, left, bust, won, used, scored: Math.abs(before - left), done: bust || won || darts.length >= 3 || darts.some(typed) };
  }
  function replay(cfg, turns, cur) {
    const P = cfg.players.map(n => ({ name: n, left: cfg.start, legs: 0, darts: 0, scored: 0, last: null, best: 0 }));
    let active = 0, starter = 0, winner = -1;
    for (const darts of turns) {
      if (winner >= 0) break;
      const p = P[active], t = playTurn(cfg, p.left, darts);
      p.left = t.left; p.darts += t.won ? t.used : 3; p.scored += t.scored; p.last = t; p.best = Math.max(p.best, t.scored);
      active = (active + 1) % P.length;
      if (t.won) {
        p.legs++; if (cfg.legs && p.legs >= cfg.legs) { winner = P.indexOf(p); active = winner; continue; }
        starter = (starter + 1) % P.length; active = starter; for (const q of P) { q.left = cfg.start; }
      }
    }
    for (const p of P) p.avg = p.darts ? p.scored / p.darts * 3 : 0;
    return { players: P, active, winner, turn: playTurn(cfg, P[active].left, cur) };
  }

  // The usual route for each score with three darts in hand. No finish: 159, 162, 163, 165, 166, 168, 169.
  const ROUTES = {};
  `170 T20 T20 Bull|167 T20 T19 Bull|164 T20 T18 Bull|161 T20 T17 Bull|160 T20 T20 D20|158 T20 T20 D19|157 T20 T19 D20|156 T20 T20 D18|155 T20 T19 D19|154 T20 T18 D20
153 T20 T19 D18|152 T20 T20 D16|151 T20 T17 D20|150 T20 T18 D18|149 T20 T19 D16|148 T20 T20 D14|147 T20 T17 D18|146 T20 T18 D16|145 T20 T15 D20|144 T20 T20 D12
143 T20 T17 D16|142 T20 T14 D20|141 T20 T19 D12|140 T20 T20 D10|139 T20 T13 D20|138 T20 T18 D12|137 T20 T19 D10|136 T20 T20 D8|135 T20 T17 D12|134 T20 T14 D16
133 T20 T19 D8|132 T20 T16 D12|131 T20 T13 D16|130 T20 T20 D5|129 T19 T16 D12|128 T18 T14 D16|127 T20 T17 D8|126 T19 T19 D6|125 25 T20 D20|124 T20 T16 D8
123 T19 T16 D9|122 T18 T18 D7|121 T20 T11 D14|120 T20 20 D20|119 T19 T10 D16|118 T20 18 D20|117 T20 17 D20|116 T20 16 D20|115 T20 15 D20|114 T20 14 D20
113 T20 13 D20|112 T20 12 D20|111 T20 11 D20|110 T20 10 D20|109 T20 9 D20|108 T20 8 D20|107 T19 10 D20|106 T20 6 D20|105 T20 5 D20|104 T18 10 D20
103 T19 6 D20|102 T20 10 D16|101 T17 10 D20|100 T20 D20|99 T19 10 D16|98 T20 D19|97 T19 D20|96 T20 D18|95 T19 D19|94 T18 D20|93 T19 D18|92 T20 D16|91 T17 D20
90 T18 D18|89 T19 D16|88 T20 D14|87 T17 D18|86 T18 D16|85 T15 D20|84 T20 D12|83 T17 D16|82 Bull D16|81 T19 D12|80 T20 D10|79 T19 D11|78 T18 D12|77 T19 D10
76 T20 D8|75 T17 D12|74 T14 D16|73 T19 D8|72 T16 D12|71 T13 D16|70 T18 D8|69 T19 D6|68 T20 D4|67 T17 D8|66 T10 D18|65 25 D20|64 T16 D8|63 T13 D12|62 T10 D16
61 T15 D8|60 20 D20|59 19 D20|58 18 D20|57 17 D20|56 16 D20|55 15 D20|54 14 D20|53 13 D20|52 12 D20|51 11 D20|50 10 D20|49 9 D20|48 16 D16|47 7 D20|46 6 D20
45 13 D16|44 12 D16|43 11 D16|42 10 D16|41 9 D16|39 7 D16|37 5 D16|35 3 D16|33 1 D16|31 15 D8|29 13 D8|27 11 D8|25 9 D8|23 7 D8|21 5 D8|19 3 D8|17 1 D8
15 7 D4|13 5 D4|11 3 D4|9 1 D4|7 3 D2|5 1 D2|3 1 D1`.split(/[|\n]/).forEach(r => { const [n, ...d] = r.trim().split(' '); ROUTES[n] = d; });
  for (let n = 2; n <= 40; n += 2) ROUTES[n] = ['D' + n / 2];
  const FEWER = { 110: ['T20', 'Bull'], 107: ['T19', 'Bull'], 104: ['T18', 'Bull'], 101: ['T17', 'Bull'] }; // with two darts in hand
  const parse = s => s === 'Bull' ? { n: 25, m: 2 } : { n: +s.replace(/\D/, ''), m: { T: 3, D: 2 }[s[0]] || 1 };
  function checkout(left, darts) {
    const r = darts === 1 && left === 50 ? ['Bull'] : darts === 2 && FEWER[left] || ROUTES[left];
    return r && r.length <= darts ? r.map(parse) : null;
  }
  // Totals that three darts can make: everything to 180 except 163, 166, 169, 172, 173, 175, 176, 178 and 179.
  const possible = n => Number.isInteger(n) && n >= 0 && n <= 180 && ![163, 166, 169, 172, 173, 175, 176, 178, 179].includes(n);
  const G = { typed, possible, val, name, spoken, fromBull, bullOrder, playTurn, replay, checkout };
  if (typeof module !== 'undefined') module.exports = G; else root.Game = G;
})(typeof self !== 'undefined' ? self : globalThis);
