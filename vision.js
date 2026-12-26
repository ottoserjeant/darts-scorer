// Dart vision: board geometry, board finding, and dart detection.
// Pure functions on {width,height,data(RGBA)} images, so it runs in a page and in node tests.
// Board coordinates are millimetres from the bull, x right, y down (as seen facing the board).
(function (root) {
  const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
  const R = { bull: 6.35, outer: 15.9, t0: 99, t1: 107, d0: 162, d1: 170 };
  const rad = d => d * Math.PI / 180;
  const polar = (r, deg) => [r * Math.sin(rad(deg)), -r * Math.cos(rad(deg))]; // clockwise from the 20
  // The four calibration points: outer double wire at 20|1, 6|10, 3|19, 11|14.
  const MARKS = [9, 99, 189, 279].map(a => polar(R.d1, a));

  // ---------- scoring ----------
  function scoreAt(x, y) {
    const r = Math.hypot(x, y);
    if (r > R.d1) return { n: 0, m: 0 };
    if (r <= R.bull) return { n: 25, m: 2 };
    if (r <= R.outer) return { n: 25, m: 1 };
    const a = (Math.atan2(x, -y) * 180 / Math.PI + 360 + 9) % 360;
    const n = ORDER[Math.floor(a / 18) % 20];
    return { n, m: r > R.d0 ? 2 : r > R.t0 && r <= R.t1 ? 3 : 1 };
  }
  // Distance in mm to the nearest wire that would change the score.
  function wireGap(x, y) {
    const r = Math.hypot(x, y);
    let g = Math.min(...Object.values(R).map(v => Math.abs(v - r)));
    if (r > R.outer && r < R.d1) {
      const a = (Math.atan2(x, -y) * 180 / Math.PI + 360 + 9) % 18;
      g = Math.min(g, r * Math.sin(rad(Math.min(a, 18 - a))));
    }
    return g;
  }

  // ---------- homographies (row-major 3x3) ----------
  function homography(src, dst) {
    const A = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
    }
    for (let c = 0; c < 8; c++) {
      let p = c;
      for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      if (Math.abs(A[c][c]) < 1e-12) return null;
      for (let r = 0; r < 8; r++) if (r !== c) {
        const f = A[r][c] / A[c][c];
        for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
      }
    }
    return [...A.map((r, i) => r[8] / r[i]), 1];
  }
  function invert(m) {
    const [a, b, c, d, e, f, g, h, i] = m;
    const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
    return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map(v => v / det);
  }
  function apply(H, x, y) {
    const w = H[6] * x + H[7] * y + H[8];
    return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
  }

  // Recover the camera pose, so we know which way a dart sticks out of the board in the picture.
  // `cam` = {f, cx, cy} in the same pixels as H.
  function pose(H, cam) {
    const col = j => [(H[j] - cam.cx * H[6 + j]) / cam.f, (H[3 + j] - cam.cy * H[6 + j]) / cam.f, H[6 + j]];
    let a = col(0), b = col(1), t = col(2);
    const s = (t[2] < 0 ? -2 : 2) / (Math.hypot(...a) + Math.hypot(...b));
    a = a.map(v => v * s); b = b.map(v => v * s); t = t.map(v => v * s);
    let n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const l = Math.hypot(...n); n = n.map(v => v / l); // points into the wall
    const project = (x, y, z) => { // z = mm out from the board face
      const p = [0, 1, 2].map(i => a[i] * x + b[i] * y + t[i] - n[i] * z);
      return [cam.f * p[0] / p[2] + cam.cx, cam.f * p[1] / p[2] + cam.cy];
    };
    const tl = Math.hypot(...t);
    const cos = Math.abs(n[0] * t[0] + n[1] * t[1] + n[2] * t[2]) / tl;
    return { project, down: b, tilt: Math.acos(Math.min(1, cos)) * 180 / Math.PI };
  }

  // ---------- finding the board ----------
  // Precomputed sample points: what colour the board should be at each.
  const SAMPLES = (() => {
    const s = [];
    for (let i = 0; i < 20; i++) {
      const sign = i % 2 ? -1 : 1; // even: red ring on black bed, odd: green ring on cream bed
      for (const da of [-8.4, -5, 0, 5, 8.4]) {
        for (const [lo, hi] of [[R.t0, R.t1], [R.d0, R.d1]]) {
          for (const r of [lo + 1, lo + 2.5, hi - 2.5, hi - 1]) s.push([...polar(r, i * 18 + da), 0, sign]);
          for (const r of [lo - 2.5, lo - 1, hi + 1, hi + 2.5]) s.push([...polar(r, i * 18 + da), 1, sign]);
        }
        for (const r of [40, 60, 80, 120, 140, 155]) s.push([...polar(r, i * 18 + da), 2, sign]);
      }
    }
    return s;
  })();

  // Dim, misty or coloured light: stretch each colour so the darkest things are black and the brightest are white.
  function levels(img) {
    const { width: w, height: h, data: d } = img, H = [0, 1, 2].map(() => new Uint32Array(256)); let n = 0;
    for (let y = 2; y < h; y += 5) for (let x = 2; x < w; x += 5) { const p = (y * w + x) * 4; for (let c = 0; c < 3; c++) H[c][d[p + c]]++; n++; }
    const at = (a, q) => { let s = 0, i = 0; while (i < 255 && (s += a[i]) < q * n) i++; return i; }, lo = H.map(a => at(a, .02)), hi = H.map(a => at(a, .98));
    const wide = Math.max(...hi.map((v, c) => v - lo[c]));
    return H.map((_, c) => { const g = 235 / Math.max(35, hi[c] - lo[c], .55 * wide); return Float32Array.from({ length: 256 }, (_, v) => Math.max(0, Math.min(255, (v - lo[c]) * g + 12))); });
  }
  function features(img) {
    const { width: w, height: h, data: d } = img, rg = new Float32Array(w * h), lum = new Float32Array(w * h), [R0, G0, B0] = levels(img);
    for (let i = 0, p = 0; i < w * h; i++, p += 4) {
      const r = R0[d[p]], g = G0[d[p + 1]], b = B0[d[p + 2]];
      rg[i] = (r - g) / Math.max(r + g + b, 70);
      lum[i] = (r + g + b) / 765;
    }
    return { w, h, rg, lum };
  }
  function blur(f, r) {
    const run = (a, n, m, sa, sb) => { const o = new Float32Array(a.length); for (let j = 0; j < m; j++) { let s = 0; for (let i = -r; i < n + r; i++) { const p = Math.min(n - 1, i + r), q = i - r - 1; if (i + r < n) s += a[j * sb + p * sa]; if (q >= 0) s -= a[j * sb + q * sa]; if (i >= 0 && i < n) o[j * sb + i * sa] = s / (2 * r + 1); } } return o; };
    const both = a => run(run(a, f.w, f.h, 1, f.w), f.h, f.w, f.w, 1);
    return { w: f.w, h: f.h, rg: both(f.rg), lum: both(f.lum) };
  }
  function boardFit(f, pts, bedW = .5, S = SAMPLES) {
    const H = homography(MARKS, pts);
    if (!H) return -1;
    let ring = 0, off = 0, bed = 0, nr = 0, no = 0, nb = 0;
    for (const [x, y, kind, sign] of S) {
      const W = H[6] * x + H[7] * y + H[8];
      const X = (H[0] * x + H[1] * y + H[2]) / W, Y = (H[3] * x + H[4] * y + H[5]) / W, u = Math.floor(X), v = Math.floor(Y);
      if (!(u >= 0 && v >= 0 && u < f.w - 1 && v < f.h - 1)) { if (kind === 0) nr++; continue; }
      const i = v * f.w + u, p = X - u, q = Y - v, mix = a => (a[i] * (1 - p) + a[i + 1] * p) * (1 - q) + (a[i + f.w] * (1 - p) + a[i + f.w + 1] * p) * q;
      if (kind === 0) { ring += Math.max(-.4, Math.min(.4, sign * mix(f.rg))); nr++; }
      else if (kind === 1) { off += Math.min(.4, Math.abs(mix(f.rg))); no++; }
      else { bed -= sign * mix(f.lum); nb++; }
    }
    return ring / nr - .5 * off / (no || 1) + bedW * bed / (nb || 1);
  }
  function maximise(fn, start, step) { // Nelder-Mead
    const n = start.length;
    let S = [start, ...start.map((_, i) => start.map((v, j) => v + (i === j ? step : 0)))].map(p => ({ p, s: fn(p) }));
    for (let it = 0; it < 500; it++) {
      S.sort((a, b) => b.s - a.s);
      if (S[0].s - S[n].s < 1e-5) break;
      const c = start.map((_, j) => S.slice(0, n).reduce((t, q) => t + q.p[j], 0) / n);
      const at = k => { const p = c.map((v, j) => v + k * (v - S[n].p[j])); return { p, s: fn(p) }; };
      const r = at(1);
      if (r.s > S[0].s) { const e = at(2); S[n] = e.s > r.s ? e : r; }
      else if (r.s > S[n - 1].s) S[n] = r;
      else {
        const k = at(r.s > S[n].s ? .5 : -.5);
        if (k.s > Math.max(S[n].s, r.s)) S[n] = k;
        else S = S.map((q, i) => i ? (p => ({ p, s: fn(p) }))(q.p.map((v, j) => (v + S[0].p[j]) / 2)) : q);
      }
    }
    return S.sort((a, b) => b.s - a.s)[0];
  }
  const pack = p => p.flat(), unpack = v => [0, 1, 2, 3].map(i => [v[2 * i], v[2 * i + 1]]);

  function refineBoard(img, pts) {
    const f = blur(features(img), 1), fn = v => boardFit(f, unpack(v));
    const size = Math.hypot(pts[0][0] - pts[2][0], pts[0][1] - pts[2][1]);
    let best = { p: pack(pts), s: fn(pack(pts)) };
    for (const k of [.04, .015, .006, .002]) { const r = maximise(fn, best.p, size * k); if (r.s > best.s) best = r; }
    return { pts: unpack(best.p), fit: best.s };
  }
  // Only a dartboard has bits of red and bits of green side by side all the way round: keep coloured spots with the other
  // colour close by. That leaves out walls, cabinets and clothes, whatever their colour.
  function mixed(img, f) {
    const { w, h } = f, z = Math.max(1, Math.round(Math.min(w, h) / 450)), soft = blur(f, z), A = new Float32Array(w * h), B = new Float32Array(w * h), out = []; // smoothed first: grain is red and green side by side too
    for (let i = 0; i < w * h; i++) if (soft.rg[i] > .11) A[i] = 1; else if (soft.rg[i] < -.045) B[i] = 1;
    for (const k of [.012, .025, .05]) {
      const R0 = Math.max(4, Math.round(k * Math.min(w, h))), q = blur({ w, h, rg: A, lum: B }, R0), c = 4, cw = Math.floor(w / c), ch = Math.floor(h / c), on = new Uint8Array(cw * ch), id = new Uint8Array(cw * ch), found = [];
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const i = (y * c + 2) * w + x * c + 2; on[y * cw + x] = Math.min(q.rg[i], q.lum[i]) > .05 ? 1 : 0; }
      const reach = Math.max(2, Math.round(R0 / c)); // join up what is close, then try the biggest groups
      for (let s = 0; s < on.length; s++) if (on[s] && !id[s]) {
        const st = [s], got = []; id[s] = 1;
        while (st.length) { const p = st.pop(), px = p % cw, py = p / cw | 0; got.push(p); for (let v = -reach; v <= reach; v++) for (let u = -reach; u <= reach; u++) { const x = px + u, y = py + v, t = y * cw + x; if (x >= 0 && y >= 0 && x < cw && y < ch && on[t] && !id[t]) { id[t] = 1; st.push(t); } } }
        if (got.length > 30) found.push(got);
      }
      for (const got of found.sort((a, b) => b.length - a.length).slice(0, 2)) {
        const a = []; for (const p of got) for (let v = 0; v < c; v += 2) for (let u = 0; u < c; u += 2) { const x = (p % cw) * c + u, y = (p / cw | 0) * c + v, i = y * w + x; if (A[i] + B[i]) a.push([x, y]); }
        out.push(a);
      }
    }
    return out;
  }
  // Find the board from its red and green rings. Assumes the 20 is roughly at the top.
  function findBoard(img, quick) { // quick: skip the thorough look round, which takes a few times longer
    const f = features(img), px = [], green = [];
    for (let y = 0; y < f.h; y += 2) for (let x = 0; x < f.w; x += 2) {
      const v = f.rg[y * f.w + x];
      if (v > .28 || v < -.1) px.push([x, y]); if (v < -.09) green.push([x, y]);
    }
    let best = null, count = 0;
    const starts = [], sets = [px, green, ...mixed(img, f)].filter(a => a.length >= 60); // green alone copes with a red surround or wall
    if (!sets.length) return null;
    const begin = a => { const z = Math.sqrt(Math.abs(a.M[0] * a.M[3] - a.M[1] * a.M[2])); if (z > .03 * Math.max(f.w, f.h) && !starts.some(b => Math.hypot(a.mx - b.mx, a.my - b.my) < .05 * z && a.M.every((v, i) => Math.abs(v - b.M[i]) < .05 * z))) starts.push(a); };
    for (const all of sets) {
      let use = all;
      for (let it = 0; it < 14; it++) {
        const n = use.length; if (n < 60) break;
        let mx = 0, my = 0, a = 0, b = 0, c = 0;
        for (const [x, y] of use) { mx += x; my += y; } mx /= n; my /= n;
        for (const [x, y] of use) { a += (x - mx) ** 2; b += (x - mx) * (y - my); c += (y - my) ** 2; } a /= n; b /= n; c /= n;
        const q = Math.sqrt(Math.max(1e-6, a * c - b * b)), t = Math.sqrt(a + c + 2 * q); // sqrt of the covariance
        const M = [(a + q) / t, b / t, b / t, (c + q) / t], det = a * c - b * b;
        if (it % 3 === 2 || it === 0) begin({ mx, my, M });
        const next = all.filter(([x, y]) => { const u = x - mx, v = y - my; return (c * u * u - 2 * b * u * v + a * v * v) / det < 3.6; });
        if (next.length === use.length) { begin({ mx, my, M }); break; }
        use = next;
      }
      count = Math.max(count, use.length);
    }
    const soft = blur(f, Math.max(2, Math.round(Math.min(f.w, f.h) / 130)));
    const layouts = ({ mx, my, M }, vs, ks, each) => {
      // The rings look squashed along the axis the camera is tilted about. Perspective (v) acts along
      // that axis too, swelling the near side, so predict that swelling and take it back out.
      const th = .5 * Math.atan2(2 * M[1], M[0] - M[3]) + Math.PI / 2, ex = Math.cos(th), ey = Math.sin(th);
      for (const v of vs) {
        const warp = (x, y) => { const e = x * ex + y * ey, o = y * ex - x * ey, z = 1 + v * e / R.d1; return [e / z, o / z, 1 / z ** 3]; };
        let n = 0, me = 0, ee = 0, oo = 0;
        for (const [r, w] of [[103, 5177], [166, 8344]]) for (let d = 0; d < 360; d += 10) { const [e, o, J] = warp(...polar(r, d)); n += w * J; me += w * J * e; ee += w * J * e * e; oo += w * J * o * o; }
        me /= n; const se = Math.sqrt(ee / n - me * me), so = Math.sqrt(oo / n);
        for (const k of ks) for (let rot = -16; rot <= 16; rot += 4) each([9, 99, 189, 279].map(d => {
          const [e0, o0] = warp(...polar(R.d1, d + rot)), e = (e0 - me) / se * k, o = o0 / so * k, x = e * ex - o * ey, y = e * ey + o * ex;
          return [mx + M[0] * x + M[1] * y, my + M[2] * x + M[3] * y];
        }), v);
      }
    };
    const across = p => Math.hypot(p[0][0] - p[2][0], p[0][1] - p[2][1]);
    const polish = (cand, many) => { // from the best few guesses, slide into place
      cand.sort((p, q) => q.s - p.s);
      const size = Math.sqrt(count) * 2, near = (p, q) => p.pts.every((a, i) => Math.hypot(a[0] - q.pts[i][0], a[1] - q.pts[i][1]) < size * .06), tries = [];
      for (const c of cand) { if (tries.length === many) break; if (!tries.some(t => near(t, c))) tries.push(c); }
      const rough = tries.map(c => { const d = across(c.pts); const q = maximise(v => boardFit(soft, unpack(v), 1.5), pack(c.pts), d * .04); return maximise(v => boardFit(soft, unpack(v), 1), q.p, d * .02); }).sort((a, b) => b.s - a.s);
      for (const c of rough.slice(0, 2)) { const r = refineBoard(img, unpack(c.p)); if (!best || r.fit > best.fit) best = r; }
    };
    const cand = [], V1 = [-.3, -.24, -.18, -.12, -.06, 0, .06, .12, .18, .24, .3];
    starts.forEach(st => { st.s = -9; layouts(st, V1, [.92, 1, 1.08], (pts, v) => { const s = boardFit(soft, pts, 1.5); cand.push({ pts, s }); if (s > st.s) { st.s = s; st.v = v; } }); });
    polish(cand, 8);
    if (!quick && (!best || best.fit < .18)) { // lettering or clothes have dragged every guess to one side: look all round the likely ones
      const few = SAMPLES.filter((_, i) => i % 4 === 0), more = [];
      for (const st of starts.sort((a, b) => b.s - a.s).slice(0, 5)) {
        const z = Math.sqrt(Math.abs(st.M[0] * st.M[3] - st.M[1] * st.M[2]));
        for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) layouts({ ...st, mx: st.mx + a * .14 * z, my: st.my + b * .14 * z }, [-.12, 0, .12], [.88, .98, 1.08], pts => more.push({ pts, s: boardFit(soft, pts, 1.5, few) }));
      }
      more.sort((p, q) => q.s - p.s); polish(more.slice(0, 400).map(c => ({ pts: c.pts, s: boardFit(soft, c.pts, 1.5) })), 8);
    }
    return best && { ...best, pts: upright(best.pts, f.w, f.h) };
  }
  // The colours repeat every two segments, so a found board can be turned by a step or more. A wall is upright and so,
  // more or less, is the phone: choose the turn whose "down" is straight down for the camera, not just in the picture.
  function upright(pts, w, h) {
    const H = homography(MARKS, pts); let best = null;
    for (let k = -4; k < 5; k++) {
      const q = [9, 99, 189, 279].map(a => apply(H, ...polar(R.d1, a + 36 * k))), P = pose(homography(MARKS, q), { f: .8 * Math.max(w, h), cx: w / 2, cy: h / 2 });
      const s = P.down[1] > 0 ? Math.abs(P.down[0]) : 9; if (!best || s < best.s - 1e-9) best = { q, s };
    }
    return best.q;
  }

  // Best of: where it was last time (near, four points), and a fresh search.
  function locate(img, near, quick) {
    let r = near ? refineBoard(img, near) : null;
    if (r && r.fit < .15) r = null;
    if (r && r.fit > .3) return r;
    const f = findBoard(img, quick); return f && (!r || f.fit > r.fit + .02) ? f : r;
  }

  // Settings for finding the steel point, tuned on simulated darts (mm where it matters).
  const TUNE = { grain: 5, edge: .03, core: .7, thr: 1.8, lo: .6, hi: 2, depth: .3 };
  // ---------- dart detection ----------
  // Feed frames to push(). It waits for the picture to go still, compares it with the last
  // still picture, and reports {type:'dart'|'takeout'|'blocked'|'clear'}.
  class Detector {
    constructor(H, cam, w, h) {
      Object.assign(this, { H, w, h, cam, inv: invert(H), pose: pose(H, cam) });
      const o = apply(H, 0, 0), e = apply(H, 100, 0), g = apply(H, 0, 100);
      this.ppm = Math.sqrt(Math.abs((e[0] - o[0]) * (g[1] - o[1]) - (e[1] - o[1]) * (g[0] - o[0]))) / 100;
      this.sw = w >> 2; this.sh = h >> 2;
      this.region = this.makeRegion();
      this.cells = [];
      for (let y = 0; y < this.sh; y++) for (let x = 0; x < this.sw; x++) if (this.region[(y * 4 + 2) * w + x * 4 + 2]) this.cells.push(y * this.sw + x);
      this.reset();
    }
    reset() { this.dirty = false; this.marks = null; this.darts = []; this.sizes = []; this.known = false; this.ref = this.empty = this.base = this.before = null; this.warp = new Float64Array(6); this.hist = []; this.still = 0; this.count = 0; this.removing = false; this.blockedAt = 0; this.wait = 0; this.lostAt = 0; this.blocked = false; }
    // Accept whatever is on the board now as known (after a manual correction).
    rebase(count) { this.count = count; this.removing = false; this.ref = this.before = null; if (!count) { this.empty = null; this.darts = []; this.marks = null; this.dirty = false; } this.hist = []; this.still = 0; }
    // The phone was moved while darts were in: redraw the old picture of the empty board from the new place.
    adopt(old, count) {
      this.count = count; this.sizes = old.sizes; if (count) { this.darts = old.darts; this.last = old.last; }
      if (!old.empty || !count) return;
      const { w, h } = this, { w: ow, h: oh, empty: e } = old, G = [0, 1, 2].flatMap(r => [0, 1, 2].map(c => [0, 1, 2].reduce((t, k) => t + old.H[r * 3 + k] * this.inv[k * 3 + c], 0))), o = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const [X, Y] = apply(G, x, y), i = Math.max(0, Math.min(ow - 1, Math.round(X))), j = Math.max(0, Math.min(oh - 1, Math.round(Y))), p = (y * w + x) * 4, q = (j * ow + i) * 4;
        o[p] = e[q]; o[p + 1] = e[q + 1]; o[p + 2] = e[q + 2];
      }
      this.empty = o;
    }
    // The part of the picture where a dart in the board can appear.
    makeRegion() {
      const P = [];
      for (let a = 0; a < 360; a += 12) { const [x, y] = polar(200, a), [u, v] = polar(172, a); P.push(apply(this.H, x, y), this.pose.project(u, v, 165)); }
      P.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const half = pts => { const s = []; for (const p of pts) { while (s.length > 1 && (s.at(-1)[0] - s.at(-2)[0]) * (p[1] - s.at(-2)[1]) - (s.at(-1)[1] - s.at(-2)[1]) * (p[0] - s.at(-2)[0]) <= 0) s.pop(); s.push(p); } return s.slice(0, -1); };
      const hull = [...half(P), ...half([...P].reverse())], m = new Uint8Array(this.w * this.h);
      for (let y = 0; y < this.h; y++) {
        let lo = Infinity, hi = -Infinity;
        hull.forEach((p, i) => { const q = hull[(i + 1) % hull.length]; if ((p[1] <= y) !== (q[1] <= y)) { const x = p[0] + (y - p[1]) / (q[1] - p[1]) * (q[0] - p[0]); lo = Math.min(lo, x); hi = Math.max(hi, x); } });
        for (let x = Math.max(0, Math.ceil(lo)); x <= Math.min(this.w - 1, hi); x++) m[y * this.w + x] = 1;
      }
      return m;
    }
    small(d) { // 4x4 block brightness, normalised against exposure changes
      const { sw, sh, w } = this, o = new Float32Array(sw * sh);
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
        let s = 0;
        for (let j = 0; j < 4; j += 1) for (let i = 0; i < 4; i += 2) { const p = ((y * 4 + j) * w + x * 4 + i + (j & 1)) * 4; s += d[p] + 2 * d[p + 1] + d[p + 2]; }
        o[y * sw + x] = s / 32;
      }
      return o;
    }
    // Real phones shake a little, hunt for focus and brightness, and film lamps that flicker in bands. So every frame is
    // laid over the last known picture first: a small shift, turn and stretch (warp), and a brightness for each row and column.
    setBase(b) {
      const { sw, sh } = this, gx = new Float32Array(sw * sh), gy = new Float32Array(sw * sh);
      for (const c of this.cells) { const x = c % sw, y = c / sw | 0; if (x > 0 && y > 0 && x < sw - 1 && y < sh - 1) { gx[c] = (b[c + 1] - b[c - 1]) / 2; gy[c] = (b[c + sw] - b[c - sw]) / 2; } }
      this.base = { b, gx, gy };
    }
    sample(s, p) { // the small picture as seen through warp p
      const { sw, sh } = this, o = new Float32Array(sw * sh), cx = sw / 2, cy = sh / 2;
      for (const c of this.cells) {
        const x = c % sw, y = c / sw | 0, u = (x - cx) / cx, v = (y - cy) / cy;
        const X = Math.max(0, Math.min(sw - 1.001, x + p[0] + p[1] * u + p[2] * v)), Y = Math.max(0, Math.min(sh - 1.001, y + p[3] + p[4] * u + p[5] * v)), i = X | 0, j = Y | 0, a = X - i, b = Y - j, q = j * sw + i;
        o[c] = (s[q] * (1 - a) + s[q + 1] * a) * (1 - b) + (s[q + sw] * (1 - a) + s[q + sw + 1] * a) * b;
      }
      return o;
    }
    gains(o, b) { // brightness of o against b, by row and then by column (medians, so a dart does not count)
      const { sw, sh, cells } = this, line = (n, key, k) => {
        const L = Array.from({ length: n }, () => []), all = [];
        for (const c of cells) if (b[c] > 22 && b[c] < 240 && (c + (c / sw | 0)) % 2) { const r = o[c] / (b[c] * k(c)); L[key(c)].push(r); }
        const mid = a => a.sort((x, y) => x - y)[a.length >> 1]; for (const l of L) if (l.length > 11) all.push(mid(l));
        const g = all.length ? mid(all) : 1, m = L.map(l => l.length > 11 ? Math.max(.6, Math.min(1.6, l[l.length >> 1])) : g);
        return m.map((_, i) => { let t = 0, w = 0; for (let j = -2; j <= 2; j++) if (m[i + j] !== undefined) { t += m[i + j]; w++; } return t / w; });
      };
      const row = line(sh, c => c / sw | 0, () => 1), col = line(sw, c => c % sw, c => row[c / sw | 0]);
      return { row, col };
    }
    fit(s) { // find the warp and brightness that best explain frame s, and what is left over
      const { sw, sh, cells } = this, { b, gx, gy } = this.base, p = Float64Array.from(this.warp), cx = sw / 2, cy = sh / 2; let o, g, E, sd = 3;
      for (let it = 0; ; it++) {
        o = this.sample(s, p); g = this.gains(o, b); E = new Float32Array(sw * sh); const a = [];
        for (const c of cells) { E[c] = o[c] / (g.row[c / sw | 0] * g.col[c % sw]) - b[c]; if (c % 5 === 0) a.push(Math.abs(E[c])); }
        sd = Math.max(1, 1.48 * a.sort((x, y) => x - y)[a.length >> 1]);
        if (it === 5) break;
        const A = Array.from({ length: 6 }, () => new Float64Array(7)), J = new Float64Array(6);
        for (let i = it % 2; i < cells.length; i += 2) {
          const c = cells[i], X = gx[c], Y = gy[c]; if (X * X + Y * Y < 9) continue;
          const u = (c % sw - cx) / cx, v = ((c / sw | 0) - cy) / cy, w = 1 / (1 + (E[c] / (3 * sd + 4)) ** 2);
          J[0] = X; J[1] = X * u; J[2] = X * v; J[3] = Y; J[4] = Y * u; J[5] = Y * v;
          for (let r = 0; r < 6; r++) { const k = w * J[r]; for (let q = r; q < 6; q++) A[r][q] += k * J[q]; A[r][6] -= k * E[c]; }
        }
        for (let r = 0; r < 6; r++) { for (let q = 0; q < r; q++) A[r][q] = A[q][r]; A[r][r] = A[r][r] * 1.001 + 1; }
        for (let c = 0; c < 6; c++) for (let r = 0; r < 6; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let q = c; q < 7; q++) A[r][q] -= f * A[c][q]; }
        let big = 0; for (let r = 0; r < 6; r++) { const d = Math.max(-1.5, Math.min(1.5, A[r][6] / A[r][r])); p[r] += d; big = Math.max(big, Math.abs(d)); }
        if (big < .01) it = 4;
      }
      return { p, g, E, sd };
    }
    // Share of the picture that differs: E against F (or against nothing), ignoring grain and lone specks.
    differs(E, F, sd) {
      const { sw, cells } = this, { gx, gy } = this.base, m = new Uint8Array(E.length), T = Math.max(8, 4 * sd) * (F ? 1.2 : 1), edge = F ? .5 : .35; let n = 0;
      for (const c of cells) if (Math.abs(F ? E[c] - F[c] : E[c]) > T + edge * (Math.abs(gx[c]) + Math.abs(gy[c]))) m[c] = 1;
      for (const c of cells) if (m[c] && m[c - 1] + m[c + 1] + m[c - sw] + m[c + sw] + m[c - sw - 1] + m[c - sw + 1] + m[c + sw - 1] + m[c + sw + 1] > 1) n++;
      return n / cells.length;
    }
    push(img, now) {
      const s = this.small(img.data);
      if (!this.base) { this.setBase(this.sample(s, this.warp)); return null; }
      const f = this.fit(s), moved = this.differs(f.E, null, f.sd), lost = f.sd > 12 || moved > .35 || Math.max(...f.p.map(Math.abs)) > 12, motion = this.before ? this.differs(f.E, this.before, f.sd) : moved;
      this.motion = motion; this.moved = moved; this.sd = f.sd;
      if (lost && this.known) { // hardly anything matches: someone is right in front, or the phone has been moved
        this.still = 0; this.hist = []; this.before = null; this.lostAt ||= now;
        if (now < this.wait) return null;
        this.wait = now + 600; const first = !this.blocked; this.blocked = true; return { type: 'blocked', first, since: now - this.lostAt };
      }
      this.lostAt = 0; if (!lost) this.warp = f.p; this.before = f.E;
      if (motion > .0045) {
        this.still = 0; this.hist = [];
        if (!this.known) { this.setBase(this.sample(s, this.warp)); this.before = null; } // nothing learnt yet: start from here
        return null;
      }
      if (!this.still) this.still = now;
      this.hist.push({ d: img.data, p: f.p, g: f.g }); if (this.hist.length > 4) this.hist.shift();
      if (now - this.still < 350 || this.hist.length < 3) return null;
      if (this.ref && moved < .0009) { // nothing new
        if (this.blocked) { this.blocked = false; this.blockedAt = 0; return { type: 'clear' }; }
        return null;
      }
      if (now < this.wait) return null;
      const cur = this.average();
      this.known = true;
      if (!this.ref) { this.keep(cur); return { type: 'ready' }; }
      const ev = this.judge(cur, now);
      if (ev.type === 'blocked') this.wait = now + 600; // someone is in the way: no need to look every frame
      else { this.keep(cur, ev.type === 'unsure'); this.blocked = false; }
      return ev;
    }
    settle(cur) { // the board is clear: place it on the wires again, so that tiny slips never add up over a game
      const a = MARKS.map(([x, y]) => apply(this.H, x, y)), r = refineBoard({ width: this.w, height: this.h, data: cur }, a), size = Math.hypot(a[0][0] - a[2][0], a[0][1] - a[2][1]);
      if (r.fit < Math.max(.15, .8 * (this.sharp || 0)) || r.pts.some((p, i) => Math.hypot(p[0] - a[i][0], p[1] - a[i][1]) > .03 * size)) return;
      this.sharp = Math.max(this.sharp || 0, r.fit); this.H = homography(MARKS, r.pts); this.inv = invert(this.H); this.pose = pose(this.H, this.cam);
    }
    // dirty: something is on the board that could not be read, so this is no picture of an empty board.
    keep(cur, dirty) { this.dirty ||= !this.count && !!dirty; this.ref = cur; this.setBase(this.small(cur)); this.before = null; this.hist = []; this.still = 0; if (!this.count && !this.dirty) { this.empty = cur; this.settle(cur); } }
    average() { // the last few frames laid over each other in the board's own place
      const { w, h, sw, sh } = this, sum = new Float32Array(w * h * 4), cx = sw / 2, cy = sh / 2, o = new Uint8ClampedArray(w * h * 4), k = this.hist.length;
      for (const { d, p, g } of this.hist) for (let y = 0; y < h; y++) {
        const ys = (y - 1.5) / 4, v = (ys - cy) / cy, gr = g.row[Math.max(0, Math.min(sh - 1, Math.round(ys)))];
        const X0 = 4 * (p[0] - p[1] + p[2] * v), Xk = 1 + p[1] / cx, Y0 = y + 4 * (p[3] - p[4] + p[5] * v), Yk = p[4] / cx;
        for (let x = 0; x < w; x++) {
          const X = Math.max(0, Math.min(w - 1.001, X0 + (x - 1.5) * Xk + 1.5)), Y = Math.max(0, Math.min(h - 1.001, Y0 + (x - 1.5) * Yk)), i = X | 0, j = Y | 0, a = X - i, b = Y - j, q = (j * w + i) * 4, t = (y * w + x) * 4;
          const e = 1 / (gr * g.col[Math.min(sw - 1, x >> 2)]), A = (1 - a) * (1 - b) * e, B = a * (1 - b) * e, C = (1 - a) * b * e, D = a * b * e;
          sum[t] += d[q] * A + d[q + 4] * B + d[q + w * 4] * C + d[q + w * 4 + 4] * D;
          sum[t + 1] += d[q + 1] * A + d[q + 5] * B + d[q + w * 4 + 1] * C + d[q + w * 4 + 5] * D;
          sum[t + 2] += d[q + 2] * A + d[q + 6] * B + d[q + w * 4 + 2] * C + d[q + w * 4 + 6] * D;
        }
      }
      for (let i = 0; i < o.length; i++) o[i] = sum[i] / k;
      return o;
    }
    // Per-pixel change between two pictures, forgiving small shake and exposure drift.
    diff(cur, ref) {
      const { w, h, region } = this, g = [1, 1, 1];
      for (let c = 0; c < 3; c++) {
        const r = [];
        for (let i = 0; i < w * h; i += 97) if (region[i]) { const b = ref[i * 4 + c]; if (b > 25 && b < 235) r.push(cur[i * 4 + c] / b); }
        if (r.length > 20) g[c] = r.sort((x, y) => x - y)[r.length >> 1];
      }
      let best = Infinity, dx = 0, dy = 0; const E = new Map();
      for (let v = -4; v <= 4; v++) for (let u = -4; u <= 4; u++) {
        let e = 0;
        for (let y = 6; y < h - 6; y += 9) for (let x = 6 + y % 7; x < w - 6; x += 9) {
          const i = y * w + x; if (region[i]) e += Math.min(40, Math.abs(cur[((y + v) * w + x + u) * 4 + 1] - g[1] * ref[i * 4 + 1]));
        }
        e *= 1 + .002 * (Math.abs(u) + Math.abs(v)); E.set(v * 16 + u, e);
        if (e < best) { best = e; dx = u; dy = v; }
      }
      const sub = k => { const a = E.get(dy * 16 + dx - k), b = E.get(dy * 16 + dx + k); if (a === undefined || b === undefined) return 0; const m = Math.max(a, b) - best; return m > 0 ? (a - b) / (2 * m) : 0; }; // V-shaped cost
      const fx = dx + sub(1), fy = dy + sub(16);
      // A pixel has changed if it falls outside the range of colours around it in the old picture.
      const D = new Uint8Array(w * h), hist = new Uint32Array(256), { lo, hi } = this.range(ref); let n = 0;
      for (let y = 6; y < h - 6; y++) for (let x = 6; x < w - 6; x++) {
        const i = y * w + x; if (!region[i]) continue;
        const p = ((y + dy) * w + x + dx) * 4, q = i * 4;
        let m = 0;
        for (let c = 0; c < 3; c++) { const v = cur[p + c], e = v > g[c] * hi[q + c] ? v - g[c] * hi[q + c] : g[c] * lo[q + c] - v; if (e > m) m = e; }
        D[i] = m; hist[D[i]]++; n++;
      }
      let k = 0, acc = 0; while (acc < n * .9) acc += hist[k++]; // noise level
      return { D, T: Math.max(18, Math.min(45, k * 2.2 + 8)), dx, dy, fx, fy, g, n };
    }
    range(ref) { // per-channel min and max over each 3x3 neighbourhood, cached per picture
      this.ranges ||= new WeakMap();
      if (this.ranges.has(ref)) return this.ranges.get(ref);
      const row = this.w * 4, pass = (a, step, f) => { const o = new Uint8ClampedArray(a); for (let i = step; i < a.length - step; i++) o[i] = f(a[i], a[i - step], a[i + step]); return o; };
      const mn = (a, b, c) => a < b ? (a < c ? a : c) : b < c ? b : c, mx = (a, b, c) => a > b ? (a > c ? a : c) : b > c ? b : c;
      const r = { lo: pass(pass(ref, 4, mn), row, mn), hi: pass(pass(ref, 4, mx), row, mx) };
      this.ranges.set(ref, r); return r;
    }
    blobs(D, T) { // groups of changed pixels, joined across small gaps
      const { w, h } = this, c = 3, cw = Math.ceil(w / c), ch = Math.ceil(h / c), cell = new Uint8Array(cw * ch);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (D[y * w + x] > T) cell[(y / c | 0) * cw + (x / c | 0)]++;
      const id = new Int32Array(cw * ch), out = [];
      for (let s = 0; s < cell.length; s++) if (cell[s] > 2 && !id[s]) {
        const k = out.length + 1, st = [s], got = []; id[s] = k;
        while (st.length) {
          const p = st.pop(); got.push(p); const px = p % cw, py = p / cw | 0;
          for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
            const x = px + i, y = py + j, q = y * cw + x;
            if (x >= 0 && y >= 0 && x < cw && y < ch && cell[q] > 1 && !id[q]) { id[q] = k; st.push(q); }
          }
        }
        const pts = []; pts.solid = got.reduce((n, p) => n + (cell[p] >= 8), 0) * 9; // thin outlines are shake, not darts
        for (const p of got) for (let j = 0; j < c; j++) for (let i = 0; i < c; i++) {
          const x = (p % cw) * c + i, y = (p / cw | 0) * c + j;
          if (x < w && y < h && D[y * w + x] > T) pts.push([x, y, 1]);
        }
        out.push(pts);
      }
      return out.sort((a, b) => b.length - a.length);
    }
    judge(cur, now) {
      const mm2 = 1 / (this.ppm * this.ppm);
      if (this.count && this.empty) {
        // Look only where counted darts were: whatever else has changed, on the wall say, does not mean that darts are still in.
        const e = this.diff(cur, this.empty); if (this.marks) for (let i = 0; i < e.D.length; i++) if (!this.marks[i]) e.D[i] = 0;
        if (!this.blobs(e.D, e.T).some(b => b.solid * mm2 > 45)) { this.count = 0; this.darts = []; this.marks = null; this.dirty = false; this.removing = false; return { type: 'takeout' }; }
      }
      const d = this.diff(cur, this.ref); this.dropShadows(d, cur);
      const all = this.blobs(d.D, d.T).filter(b => b.length * mm2 > 25);
      const area = all.reduce((s, b) => s + b.length, 0) * mm2;
      if (area > 14000) {
        this.blockedAt ||= now;
        const first = !this.blocked; this.blocked = true;
        return { type: 'blocked', first, since: now - this.blockedAt };
      }
      this.blockedAt = 0;
      if (!all.length || Math.max(...all.map(b => b.solid)) * mm2 < 45) return { type: 'none' };
      // Has a dart come out rather than gone in? Then those pixels look like the empty board again.
      if ((this.count || this.dirty) && this.empty) {
        const b = all[0], g = this.diff(cur, this.empty);
        let same = 0; for (const [x, y] of b) if (g.D[y * this.w + x] <= g.T) same++;
        let on = 0, off = 0; for (const b of all) for (const [x, y] of b) if (g.D[y * this.w + x] <= g.T) off++; else on++;
        if (same > .65 * b.length && on < .35 * off) { if (!this.count) { this.dirty = false; return { type: 'clear' }; } this.removing = true; return { type: 'removed' }; } // otherwise it is still there, in a new place
      }
      const dart = this.findDart(d, all, cur);
      if (!dart) return { type: this.removing ? 'none' : 'unsure' };
      if (this.sameDart(all, cur, dart, now)) return { type: this.removing ? 'none' : dart.score < 40 && now - this.last.at > 2000 ? 'unsure' : 'same' }; // unsure: perhaps a new dart hidden behind the others
      this.removing = false; // one fell out, and here is the next throw
      this.darts.push({ x: dart.x, y: dart.y }); this.last = { at: now, moved: now };
      this.count++;
      return dart;
    }
    // Is this a new dart, or one already counted that has drooped, slid or been nudged? One that moved uncovers bare board
    // where it was, so it adds little to the picture. A new one adds a whole dart, and nobody throws two within a second.
    sameDart(all, cur, dart, now) {
      const mm2 = 1 / (this.ppm * this.ppm), g = this.count && this.empty && this.diff(cur, this.empty); let added = 0, bare = 0;
      if (!this.count) this.marks = this.empty ? new Uint8Array(this.w * this.h) : null;
      for (const b of all) for (const [x, y] of b) { const i = y * this.w + x, off = g && g.D[i] <= g.T; if (off) bare++; else added++; if (this.marks) this.marks[i] = off ? 0 : 1; }
      added *= mm2; bare *= mm2;
      if (this.count && this.last) {
        const usual = this.sizes.length ? [...this.sizes].sort((a, b) => a - b)[this.sizes.length >> 1] : 1500, net = (added - bare) / usual, gap = bare / added;
        const quick = now - this.last.moved < 1000 && now - this.last.at < 3000, near = Math.min(...this.darts.map(q => Math.hypot(q.x - dart.x, q.y - dart.y)));
        const same = this.removing ? net < .55 || gap > .1 || dart.score < 90 : net < .12 || (quick ? net < .55 && (dart.score < 75 || near < 40 || gap > .15) // too soon for another throw
          : now - this.last.at < 2000 ? net < .45 && gap > .15 && (dart.score < 75 || near < 40) : net < .3 && gap > .7);
        if (same) { this.last.moved = now; return true; }
      }
      this.sizes.push(added); if (this.sizes.length > 15) this.sizes.shift();
      return false;
    }
    // A shadow darkens red, green and blue by the same factor; a dart almost never does.
    dropShadows(d, cur) {
      const { D, dx, dy, g } = d, { w } = this, ref = this.ref;
      for (let i = 0; i < D.length; i++) if (D[i] > 8) {
        const p = i * 4, q = p + (dy * w + dx) * 4; let cr = 0, rr = 1;
        for (let c = 0; c < 3; c++) { const r = g[c] * ref[p + c]; cr += cur[q + c] * r; rr += r * r; }
        const k = cr / rr; let off = 0;
        for (let c = 0; c < 3; c++) off = Math.max(off, Math.abs(cur[q + c] - k * g[c] * ref[p + c]));
        if (k < .96 && k > .4 && off < 11) D[i] = 0;
      }
    }
    findDart(d, all, cur) {
      const { ppm, w } = this, main = all[0];
      const mid = p => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
      const c = mid(main), pts = [...main];
      for (const b of all.slice(1)) { const m = mid(b); if (Math.hypot(m[0] - c[0], m[1] - c[1]) < 130 * ppm) for (const p of b) pts.push(p); }
      // Direction from point to flight for a dart standing straight out of the board here.
      const [bx, by] = apply(this.inv, ...c), a0 = this.pose.project(bx, by, 0), a1 = this.pose.project(bx, by, 150);
      const out = Math.atan2(a1[1] - a0[1], a1[0] - a0[0]), sin = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]) / (150 * ppm);
      const swing = sin < .3 ? Math.PI / 2 : Math.min(Math.PI / 2, Math.atan2(.32, sin) + .1);
      const step = Math.max(1, Math.ceil(pts.length / 1600)), sub = pts.filter((_, i) => i % step === 0);
      const bin = 2.5 * ppm, half = 2.6 * ppm, cap = Math.max(1, 2.2 * ppm * bin / step);
      const lines = [];
      for (let t = -swing; t <= swing; t += rad(1.5)) {
        const ux = Math.cos(out + t), uy = Math.sin(out + t), rows = new Map();
        for (const [x, y, wt] of sub) {
          const u = (x - c[0]) * ux + (y - c[1]) * uy, v = -(x - c[0]) * uy + (y - c[1]) * ux, k = Math.round(u / bin);
          for (let o = Math.ceil((v - half) / bin); o * bin <= v + half; o++) { const key = (o + 500) * 4096 + k + 2048; rows.set(key, (rows.get(key) || 0) + wt); }
        }
        const sum = new Map(); for (const [key, n] of rows) { const o = key >> 12; sum.set(o, (sum.get(o) || 0) + Math.min(n, cap)); }
        for (const [o, s] of sum) lines.push({ s, out, a: out + t, v: (o - 500) * bin });
      }
      lines.sort((a, b) => b.s - a.s);
      const tries = [];
      for (const l of lines) { if (tries.length === 14 || l.s < lines[0].s * .35) break; if (!tries.some(q => Math.abs(q.a - l.a) < .12 && Math.abs(q.v - l.v) < 5 * ppm)) tries.push(l); }
      if (sin < .3) tries.push(...tries.map(l => ({ ...l, a: l.a + Math.PI, v: -l.v }))); // nearly head-on: either end could be the point
      let best = null;
      for (const l of tries) { const r = this.traceDart(d, pts, l, c, sin, half); if (r && (!best || r.score > best.score)) best = r; }
      if (!best) return null;
      const { len } = best, [ix, iy] = this.tipOnLine(d, cur, ...best.line), [x0, y0] = apply(this.inv, ix, iy), [sx, sy] = this.local(x0, y0), x = x0 - sx, y = y0 - sy;
      if (Math.hypot(x, y) > 230) return null;
      return { type: 'dart', x, y, px: ix, py: iy, ...scoreAt(x, y), gap: wireGap(x, y), len, score: best.score };
    }
    // No lens is perfect and no board quite round, so the rings near a dart can sit a few mm from where the four marks say.
    // Slide the drawn pattern over the picture of the empty board, just around (x, y), until the colours line up.
    local(x, y) {
      const d = this.empty, { w, h, H } = this, reach = 30; if (!d || Math.hypot(x, y) > 185) return [0, 0];
      const P = []; // what should be where: red +1, green -1, else 0; and light +1, dark -1
      for (let v = -reach; v <= reach; v += 1.5) for (let u = -reach; u <= reach; u += 1.5) {
        const X = x + u, Y = y + v, r = Math.hypot(X, Y); if (u * u + v * v > reach * reach || r > 186 || wireGap(X, Y) < .9) continue;
        const i = Math.floor(((Math.atan2(X, -Y) * 180 / Math.PI + 369) % 360) / 18) % 20, even = i % 2 === 0, ring = (r > R.t0 && r < R.t1) || (r > R.d0 && r < R.d1);
        P.push([X, Y, r < R.bull ? 1 : r < R.outer ? -1 : ring ? (even ? 1 : -1) : 0, r < R.outer || ring || r > R.d1 ? 0 : even ? -1 : 1, Math.exp(-(u * u + v * v) / 450)]);
      }
      const score = (a, b) => {
        let s = 0, t = 0;
        for (const [X, Y, col, lum, k] of P) {
          const W = H[6] * (X + a) + H[7] * (Y + b) + H[8], u = (H[0] * (X + a) + H[1] * (Y + b) + H[2]) / W, v = (H[3] * (X + a) + H[4] * (Y + b) + H[5]) / W;
          if (!(u >= 0 && v >= 0 && u < w - 1 && v < h - 1)) continue;
          const i = u | 0, j = v | 0, p = u - i, q = v - j, n = (j * w + i) * 4, g = c => (d[n + c] * (1 - p) + d[n + 4 + c] * p) * (1 - q) + (d[n + w * 4 + c] * (1 - p) + d[n + w * 4 + 4 + c] * p) * q;
          const r = g(0), e = g(1), f = g(2), rg = (r - e) / Math.max(r + e + f, 70); t += k;
          s += k * (col ? Math.min(.4, col * rg) : -.7 * Math.min(.4, Math.abs(rg))) + k * .35 * lum * (r + e + f) / 765;
        }
        return s / t - .0006 * (a * a + b * b);
      };
      let a = 0, b = 0, s = score(0, 0);
      for (const step of [2, 1, .5, .25]) for (let go = true, n = 0; go && n < 6; n++) { go = false; for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1], [.7, .7], [-.7, .7], [.7, -.7], [-.7, -.7]]) { const A = a + u * step, B = b + v * step; if (Math.hypot(A, B) > 7) continue; const q = score(A, B); if (q > s) { s = q; a = A; b = B; go = true; } } }
      return [a, b];
    }
    // A dart is straight, so its steel point carries on along the line of the barrel. Try small shifts and turns of that line and
    // find where the change from the old picture stops. How long a dart should look from here keeps the answer sensible.
    tipOnLine(d, cur, tx, ty, ux, uy, len, want) {
      const { w, h, ppm, ref } = this, st = .5, U0 = -Math.round(45 * ppm / st), U1 = Math.round(34 * ppm / st), V1 = Math.round(6 * ppm / st), nu = U1 - U0 + 1, nv = 2 * V1 + 1;
      const get = (im, x, y, c) => { const i = x | 0, j = y | 0, a = x - i, b = y - j, p = (j * w + i) * 4 + c; return (im[p] * (1 - a) + im[p + 4] * a) * (1 - b) + (im[p + w * 4] * (1 - a) + im[p + w * 4 + 4] * a) * b; };
      const Q = new Float32Array(nu * nv); // how surprising each spot is, allowing for grain and for edges in the old picture
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const u = (i + U0) * st, v = (j - V1) * st, x = tx + u * ux - v * uy, y = ty + u * uy + v * ux; let q = 0;
        if (x < 6 || y < 6 || x > w - 8 || y > h - 8) continue;
        let cr = 0, rr = 1, edge = 0; const C = [0, 0, 0], O = [0, 0, 0];
        for (let c = 0; c < 3; c++) {
          C[c] = get(cur, x + d.fx, y + d.fy, c); O[c] = d.g[c] * get(ref, x, y, c); cr += C[c] * O[c]; rr += O[c] * O[c];
          const e = C[c] - O[c], gx = get(ref, x + 1, y, c) - get(ref, x - 1, y, c), gy = get(ref, x, y + 1, c) - get(ref, x, y - 1, c);
          q += e * e / (TUNE.grain * TUNE.grain + TUNE.edge * (gx * gx + gy * gy)); edge += gx * gx + gy * gy;
        }
        q = Math.min(6, Math.sqrt(q / 3)); const k = cr / rr; // the dart's own shadow carries on past the point: it dims every colour alike
        if (q > 1.2 && k < .96 && k > .35 && Math.max(...C.map((v, c) => Math.abs(v - k * O[c]))) < 9 + .04 * Math.sqrt(edge)) q = 1.5;
        Q[i * nv + j] = q;
      }
      const core = Math.max(1, Math.round(TUNE.core * ppm / st)), W = new Float32Array(nu * nv).fill(0); // averaged across the width of the steel
      for (let i = 0; i < nu; i++) { let a = 0; for (let j = 0; j < nv; j++) { a += Q[i * nv + j]; if (j > 2 * core) a -= Q[i * nv + j - 2 * core - 1]; if (j >= 2 * core) W[i * nv + j - core] = a / (2 * core + 1); } }
      let best = null; const far = nu - 1, sd = 20 * ppm;
      for (let o = -3 * ppm; o <= 3 * ppm; o += .5) for (let t = -.09; t <= .0901; t += .015) { // sideways shift where the steel meets the barrel, and turn
        let s = 0; const bend = (o / ppm) ** 2 / 2 + (t / .05) ** 2 / 2;
        for (let i = far; i >= 0; i--) {
          const u = (i + U0) * st, v = o + t * (u - 25 * ppm), j = Math.round(v / st) + V1; if (j < core || j >= nv - core) break;
          s += Math.max(-TUNE.lo, Math.min(TUNE.hi, W[i * nv + j] - TUNE.thr)) * st / ppm;
          const L = len * ppm - u - want * ppm, k = s - bend - TUNE.depth * L * L / (2 * sd * sd);
          if (!best || k > best.k) best = { k, u, v };
        }
      }
      return best ? [tx + best.u * ux - best.v * uy, ty + best.u * uy + best.v * ux] : [tx, ty];
    }
    // Follow one candidate line from flight to point, and judge how much it looks like a dart.
    traceDart(d, pts, line, c, sin, half) {
      const { ppm, w, h } = this, T = Math.max(12, d.T * .6), nb = Math.max(1, Math.round(1.6 * ppm));
      let ang = line.a, px = c[0] - Math.sin(ang) * line.v, py = c[1] + Math.cos(ang) * line.v;
      const fit = (band, lo, hi) => { // re-centre the axis on the narrow parts (point, barrel, shaft)
        const ux = Math.cos(ang), uy = Math.sin(ang), rows = new Map();
        for (const [x, y, wt] of pts) {
          const u = (x - px) * ux + (y - py) * uy, v = -(x - px) * uy + (y - py) * ux; if (Math.abs(v) > 9 * ppm || u < lo || u > hi) continue;
          const k = Math.round(u / 2), r = rows.get(k) || { n: 0, v: 0, out: 0 };
          if (Math.abs(v) < band) { r.n += wt; r.v += wt * v; } else r.out++;
          rows.set(k, r);
        }
        let n = 0, mu = 0, mv = 0, uu = 0, uv = 0; const R = [...rows].filter(([, r]) => r.n > 1).map(([k, r]) => [k * 2, r.v / r.n, 1 / (1 + r.out / 3)]);
        if (R.length < 5) return;
        for (const [u, v, k] of R) { n += k; mu += k * u; mv += k * v; } mu /= n; mv /= n;
        for (const [u, v, k] of R) { uu += k * (u - mu) ** 2; uv += k * (u - mu) * (v - mv); }
        if (uu < 1) return;
        px += ux * mu - uy * mv; py += uy * mu + ux * mv; ang += Math.max(-.15, Math.min(.15, Math.atan2(uv, uu)));
        return mu;
      };
      const want = 150 * sin, walk = () => {
        const ux = Math.cos(ang), uy = Math.sin(ang);
        const hit = u => { let n = 0; for (let v = -nb; v <= nb; v++) { const x = Math.round(px + u * ux - v * uy), y = Math.round(py + u * uy + v * ux); if (x >= 0 && y >= 0 && x < w && y < h && d.D[y * w + x] > T) n++; } return n > nb * .5; };
        const reach = 200 * ppm, H = []; for (let u = -reach; u <= reach; u++) H.push(hit(u));
        for (let i = 1; i < H.length - 1; i++) if (H[i] && !H[i - 1] && !H[i + 1]) H[i] = false;
        // Best run of up to a dart's length, allowing gaps where dart and bed are the same colour.
        const runs = []; for (let i = 0; i < H.length; i++) if (H[i]) { const s = i; while (H[i + 1]) i++; if (i - s >= 2) runs.push([s, i]); }
        let best = null; const most = (want + 45) * ppm;
        for (let a = 0; a < runs.length; a++) {
          let on = 0;
          for (let b = a; b < runs.length; b++) {
            if (runs[b][1] - runs[a][0] > most || (b > a && runs[b][0] - runs[b - 1][1] > 70 * ppm)) break;
            on += runs[b][1] - runs[b][0] + 1;
            const len = (runs[b][1] - runs[a][0]) / ppm, s = on / ppm - .25 * (len - on / ppm) - .35 * Math.max(0, want - 15 - len);
            if (!best || s > best.s) best = { s, tip: runs[a][0] - reach, top: runs[b][1] - reach, len };
          }
        }
        return best;
      };
      fit(half, -1e9, 1e9);
      let r = walk(); if (!r) return null;
      for (const b of [half, half * .8]) { fit(b, r.tip - 25 * ppm, r.tip + .74 * (r.top - r.tip)); r = walk(); if (!r) return null; }
      if (r.len < 18) return null;
      const ux = Math.cos(ang), uy = Math.sin(ang);
      // The flight is wide and sits at the far end; the point end is thin.
      let near = 0, far = 0;
      for (const [x, y, wt] of pts) { const u = ((x - px) * ux + (y - py) * uy - r.tip) / (r.top - r.tip), v = Math.abs(-(x - px) * uy + (y - py) * ux); if (v > 4 * ppm && v < 24 * ppm) { if (u > .55 && u < 1.15) far += wt; else if (u > -.15 && u < .45) near += wt; } }
      const lean = Math.abs(Math.atan2(Math.sin(ang - line.out), Math.cos(ang - line.out)));
      const score = r.s + 22 * (far - near) / (far + near + 40 * ppm) - (sin < .3 ? 4 : 14) * lean;
      return { score, len: r.len, line: [px + r.tip * ux, py + r.tip * uy, ux, uy, r.len, want] };
    }
  }

  const V = { locate, ORDER, R, MARKS, polar, scoreAt, wireGap, homography, invert, apply, pose, findBoard, refineBoard, Detector };
  if (typeof module !== 'undefined') module.exports = V; else root.Vision = V;
})(typeof self !== 'undefined' ? self : globalThis);
