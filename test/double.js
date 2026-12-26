// Is every dart counted once? Darts that quiver, droop, get knocked by the next one, land in tight groups or arrive fast. [SEED=n] node test/double.js [turns] [vision.js to test]
const path = require('path'), { spawn } = require('child_process'), turns = +process.argv[2] || 4, lib = path.resolve(process.argv[3] || path.join(__dirname, '..', 'vision.js')), only = process.argv[4], V = require(lib), S = require('./render.js');
const kinds = { plain: {}, 'quivers 1 s': { quiver: 8 }, 'droops late': { droop: 1 }, 'droops much later': { droop: 1, wait: 12 }, 'slides then stops': { slide: 1 }, 'first falls out': { fall: 1 }, 'knocked by next': { knock: 1 }, 'light changes': { light: 1 }, 'tight group': { tight: 1 }, 'tight and quivers': { tight: 1, quiver: 8 }, 'fast thrower': { fast: 1 }, 'fast and tight': { fast: 1, tight: 1 }, 'all at once': { quiver: 6, droop: 1, tight: 1, light: 1 } };
const names = Object.keys(kinds);
if (only === undefined) { let next = 0, done = 0, T = [0, 0, 0, 0]; const go = () => { if (next >= names.length) return; const p = spawn(process.execPath, [__filename, turns, lib, next++]); let o = ''; p.stdout.on('data', d => o += d); p.stderr.pipe(process.stderr); p.on('close', () => { const m = o.match(/#(\d+) (\d+) (\d+) (\d+)/); if (m) T = T.map((v, i) => v + +m[i + 1]); process.stdout.write(o.replace(/#.*\n/, '')); if (++done === names.length) console.log(`TOTAL darts ${T[0]}  counted twice ${T[1]}  missed ${T[2]}  takeouts missed ${T[3]}`); go(); }); }; for (let i = 0; i < 4; i++) go(); }
else {
  const k = kinds[names[only]], W = 640, H = 760, r = S.rng(+(process.env.SEED || 300) + +only), views = [[28, 8], [-30, 15], [22, 30]];
  let n = 0, twice = 0, missed = 0, stuck = 0;
  for (let t = 0; t < turns; t++) {
    const [yaw, pitch] = views[t % 3], cam = S.makeCam({ w: W, h: H, f: 930, dist: 820, yaw, pitch }), bg = S.background(cam), det = new V.Detector(cam.H, { f: 930, cx: W / 2, cy: H / 2 }, W, H), L = [r() * .4 - .2, .15 + r() * .3, .65]; let mark = 0, now = 0, gain = 1, seen = 0, out = 0;
    const push = b => { const e = det.push(S.shoot(b, cam, r, { noise: 6, dx: S.gauss(r) * .4, dy: S.gauss(r) * .4, gain: gain * (1 + S.gauss(r) * .01) }), now += 130); if (e?.type === 'dart') { seen++; if (process.env.SHOW) console.log('@' + [names[only], seen - mark > 1 ? 'TWICE' : 'new', now, e.score | 0].join(',')); } if (e?.type === 'takeout') out++; };
    const paint = D => D.reduce((b, d) => S.drawDart(b, cam, d, L), bg);
    for (let i = 0; i < 9; i++) push(bg);
    const D = [], a = r() * 6.283, q0 = Math.sqrt(r()) * 150, C = [q0 * Math.cos(a), q0 * Math.sin(a)];
    for (let j = 0; j < 3; j++) {
      const a1 = r() * 6.283, q = Math.sqrt(r()) * 160, d = k.tight ? S.randomDart(r, C[0] + S.gauss(r) * 9, C[1] + S.gauss(r) * 9) : S.randomDart(r, q * Math.cos(a1), q * Math.sin(a1));
      if (k.tight && j) { d.flight = D[0].flight; d.barrel = D[0].barrel; d.shaft = D[0].shaft; }
      const before = mark = seen, rest = { ...d }; D.push(d); n++;
      if (k.knock && j) { const o = D[r() * j | 0]; o.tx += .12 * (r() < .5 ? 1 : -1); o.ty += .1; }
      const frames = k.fast ? 8 : k.wait ? 30 : 20, late = 7 + (r() * 4 | 0) + (k.wait || 0); let still = null;
      for (let i = 0; i < frames; i++) {
        let moving = false;
        if (k.quiver && i < k.quiver) { const z = .1 * Math.exp(-i / 3.5); d.tx = rest.tx + z * Math.sin(i * 2.1 + j); d.ty = rest.ty + z * Math.cos(i * 2.6); moving = true; } else if (k.quiver && i === k.quiver) { d.tx = rest.tx; d.ty = rest.ty; still = null; }
        if (k.droop && i === late) { d.ty = rest.ty += .13; d.tx = rest.tx += .05; still = null; }
        if (k.fall && !j && i === 12) { D.pop(); still = null; }
        if (k.slide && i > 5 && i < 12) { d.ty += .02; moving = true; }
        if (k.light && i === late + 1) gain = 1 + (r() - .5) * .16;
        if (moving) still = null; push(still && !moving ? still : (still = paint(D)));
      }
      const got = seen - before; if (got > 1) twice += got - 1; if (!got) missed++;
    }
    for (let i = 0; i < 12; i++) push(bg); if (!out) stuck++;
  }
  console.log(`${names[only].padEnd(18)} darts ${n}  counted twice ${twice}  missed ${missed}  takeouts missed ${stuck}`); console.log(`#${n} ${twice} ${missed} ${stuck}`);
}
