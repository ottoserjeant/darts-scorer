// Synthetic camera: draws a dartboard and 3D darts from a given viewpoint, with noise, shadow and exposure drift.
const V = require('../vision.js');
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const gauss = r => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
const hash = (x, y) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
// yaw/pitch in degrees, dist in mm, roll in degrees
function camera({ w, h, f, yaw, pitch, roll = 0, dist, ox = 0, oy = 0 }) {
  const r = d => d * Math.PI / 180, cy = Math.cos(r(yaw)), sy = Math.sin(r(yaw)), cp = Math.cos(r(pitch)), sp = Math.sin(r(pitch)), cr = Math.cos(r(roll)), sr = Math.sin(r(roll));
  const project = (x, y, z) => { // z out of the board, toward the camera
    let X = x * cy + z * sy, Z = -z * cy + x * sy, Y = y;
    let Y2 = Y * cp + -Z * sp * -1, Z2 = Z * cp - Y * sp; X = X; Y = Y2; Z = Z2 + dist;
    const X3 = X * cr - Y * sr, Y3 = X * sr + Y * cr;
    return [f * X3 / Z + w / 2 + ox, f * Y3 / Z + h / 2 + oy];
  };
  const pts = V.MARKS.map(([x, y]) => project(x, y, 0));
  return { w, h, project, pts, H: V.homography(V.MARKS, pts) };
}
const RED = [176, 38, 40], GRN = [22, 104, 62], BLK = [30, 28, 28], CRM = [214, 196, 160], WIRE = [170, 172, 175];
function boardColour(x, y, wall) {
  const r = Math.hypot(x, y); if (r > 226) return wall;
  const g = .88 + .24 * hash(Math.floor(x * 1.3) + 999, Math.floor(y * 1.3) + 999);
  let c;
  const a = (Math.atan2(x, -y) * 180 / Math.PI + 369) % 360, i = Math.floor(a / 18) % 20, even = i % 2 === 0;
  if (r > 170) { c = r > 188 && r < 206 && Math.abs(a % 18 - 9) < 3 ? [200, 200, 200] : [24, 24, 25]; }
  else if (r < 6.35) c = RED; else if (r < 15.9) c = GRN;
  else if ((r > 99 && r < 107) || r > 162) c = even ? RED : GRN;
  else c = even ? BLK : CRM;
  if (r < 171 && (V.wireGap(x, y) < .55)) return WIRE;
  return c.map(v => v * g);
}
function background(cam, { wall = [120, 110, 104] } = {}) {
  const inv = V.invert(cam.H), o = new Float32Array(cam.w * cam.h * 3);
  for (let y = 0; y < cam.h; y++) for (let x = 0; x < cam.w; x++) {
    const s = [0, 0, 0];
    for (const [i, j] of [[.25, .25], [.75, .25], [.25, .75], [.75, .75]]) { const c = boardColour(...V.apply(inv, x + i - .5, y + j - .5), wall); for (let k = 0; k < 3; k++) s[k] += c[k] / 4; }
    o.set(s, (y * cam.w + x) * 3);
  }
  return o;
}
function poly(buf, w, h, P, paint) {
  const xs = P.map(p => p[0]), ys = P.map(p => p[1]);
  for (let y = Math.max(0, Math.floor(Math.min(...ys)) - 1); y <= Math.min(h - 1, Math.max(...ys) + 1); y++) for (let x = Math.max(0, Math.floor(Math.min(...xs)) - 1); x <= Math.min(w - 1, Math.max(...xs) + 1); x++) {
    let n = 0;
    for (let k = 0; k < 9; k++) {
      const X = x - .33 + (k % 3) * .33, Y = y - .33 + (k / 3 | 0) * .33; let a = 0, b = 0;
      P.forEach((p, i) => { const q = P[(i + 1) % P.length], c = (q[0] - p[0]) * (Y - p[1]) - (q[1] - p[1]) * (X - p[0]); c >= 0 ? a++ : b++; });
      if (!a || !b) n++;
    }
    if (n) { const i = (y * w + x) * 3; for (let c = 0; c < 3; c++) buf[i + c] += (paint(buf[i + c], c) - buf[i + c]) * n / 9; }
  }
}
// dart: {x,y, tx,ty lean (tan), flight colour, barrel colour}
function drawDart(bg, cam, d, light) {
  const o = Float32Array.from(bg), at = z => [d.x + d.tx * z, d.y + d.ty * z, z];
  const parts = [[0, 32, 1.1, 1.15, [150, 152, 158]], [32, 82, 3.2, 3.2, d.barrel], [82, 118, 2.4, 2.4, d.shaft]];
  const quad = (z0, z1, r0, r1, pr) => { const a = pr(...at(z0)), b = pr(...at(z1)), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l, s0 = r0 * cam.ppm, s1 = r1 * cam.ppm; return [[a[0] + nx * s0, a[1] + ny * s0], [b[0] + nx * s1, b[1] + ny * s1], [b[0] - nx * s1, b[1] - ny * s1], [a[0] - nx * s0, a[1] - ny * s0]]; };
  const wing = (th, pr) => { const c = Math.cos(th), s = Math.sin(th), q = (z, r) => { const p = at(z); return pr(p[0] + c * r, p[1] + s * r, z); }; return [q(112, 2), q(124, 19), q(152, 19), q(152, -19), q(124, -19), q(112, -2)]; };
  const wings = [d.spin, d.spin + Math.PI / 2];
  if (light) { // shadow on the board face
    const sh = (x, y, z) => cam.project(x + light[0] * z, y + light[1] * z, 0), dark = v => v * light[2];
    const tmp = new Float32Array(o.length).fill(1);
    for (const [a, b, r0, r1] of parts) poly(tmp, cam.w, cam.h, quad(a, b, r0, r1, sh), () => light[2]);
    for (const t of wings) poly(tmp, cam.w, cam.h, wing(t, sh), () => light[2]);
    for (let i = 0; i < o.length; i++) o[i] *= tmp[i];
  }
  for (const [a, b, r0, r1, c] of parts) poly(o, cam.w, cam.h, quad(a, b, r0, r1, cam.project), (_, k) => c[k]);
  wings.forEach((t, i) => poly(o, cam.w, cam.h, wing(t, cam.project), (_, k) => d.flight[k] * (i ? .8 : 1)));
  return o;
}
const NOISE=(()=>{const r=rng(5),a=new Float32Array(1<<18);for(let i=0;i<a.length;i++)a[i]=gauss(r);return a})();
function shoot(buf, cam, r, { noise = 4, gain = 1, dx = 0, dy = 0 } = {}) {
  let z = r() * NOISE.length | 0; const { w, h } = cam, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = Math.max(0, Math.min(w - 2, x - dx)), Y = Math.max(0, Math.min(h - 2, y - dy)), ix = X | 0, iy = Y | 0, a = X - ix, b = Y - iy, p = (y * w + x) * 4, q = (iy * w + ix) * 3; if (!x) z = r() * NOISE.length | 0;
    for (let c = 0; c < 3; c++) data[p + c] = gain * ((buf[q + c] * (1 - a) + buf[q + 3 + c] * a) * (1 - b) + (buf[q + w * 3 + c] * (1 - a) + buf[q + w * 3 + 3 + c] * a) * b) + noise * NOISE[z++ & 262143];
    data[p + 3] = 255;
  }
  return { width: w, height: h, data };
}
const FL = [[210, 40, 50], [30, 70, 170], [235, 235, 235], [25, 25, 28], [240, 190, 30], [30, 140, 80]], BA = [[70, 72, 78], [130, 130, 135], [180, 150, 70], [35, 35, 38]];
const pick = (r, a) => a[r() * a.length | 0];
function randomDart(r, x, y) { return { x, y, tx: gauss(r) * .12, ty: gauss(r) * .12 - .08, spin: r() * 3.14, flight: pick(r, FL), barrel: pick(r, BA), shaft: pick(r, FL) }; }
function makeCam(o) { const c = camera(o); const a = V.apply(c.H, 0, 0), b = V.apply(c.H, 100, 0), d = V.apply(c.H, 0, 100); c.ppm = Math.sqrt(Math.abs((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]))) / 100; c.f = o.f; return c; }
module.exports = { rng, gauss, makeCam, background, drawDart, shoot, randomDart };
