{
const $ = id => document.getElementById(id), V = Vision, G = Game;
const video = $('video'), view = $('view'), ctx = view.getContext('2d');
const KEY = 'darts-scorer-1';

// ---------- state ----------
let S = { cfg: { start: 501, doubleOut: true, legs: 3, players: ['Player 1', 'Player 2'] }, turns: [], cur: [], bull: null, first: 'bull', voice: true, calls: 'each', pts: null, tally: { read: 0, fixed: 0, missed: 0 } };
let fresh = true;
try { const old = localStorage.getItem(KEY); if (old) { S = { ...S, ...JSON.parse(old) }; fresh = false; } } catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };
let past = [], sel = -1;          // undo history, selected dart slot
let mode = 'off';                 // off | align | live
let show = 'board';               // board | camera
let det = null, crop = null, stream = null, waitClear = false, boardClear = true, status = '', trouble = false;
let pts = null, drag = null, busy = false, fitNote = '';

let reopened = false, timer = 0;  // reopened: Undo brought back a turn whose darts are already out

const snapshot = () => { past.push(JSON.stringify([S.turns, S.cur, S.bull, S.cfg.players])); if (past.length > 60) past.shift(); };
const onBoard = (c = S.cur) => G.typed(c[0]) ? c[0].seen : c.filter(d => d.n || d.auto).length;
// boardClear: the camera has seen the darts come out, whatever the score sheet says.
const resync = () => { if (det) det.rebase(boardClear ? 0 : onBoard()); };

// ---------- playing ----------
// The caller: recorded clips, louder and wilder as the score goes up. voice.mp3 holds them all end to end and
// voice.json says where each one is. If they cannot load, the phone's own voice reads the same words.
const WORDS = { miss: 'Miss', noscore: 'No score', bust: 'Bust', gameshot: 'Game shot, and the leg!', match: 'Game shot, and the match!', require: 'You require', again: 'Throw again', next: 'Next player', bull: 'Closest to the bull. One dart each', gameon: 'Nearest goes first. Game on!' };
let ac = null, clips = null, playing = [], tail = 0, turnNo = 0;
const loadClips = () => clips ||= Promise.all([fetch('voice.json').then(r => r.json()), fetch('voice.mp3').then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); })]).catch(() => null);
function wake() { // browsers only allow sound after a tap
  if (!S.voice) return;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; ac ||= new (self.AudioContext || self.webkitAudioContext)(); if (ac.state !== 'running') ac.resume(); loadClips(); } catch {}
}
addEventListener('pointerdown', wake, true); addEventListener('keydown', wake, true);
async function say(names, queue) {
  if (!S.voice) return;
  dispatchEvent(new CustomEvent('call', { detail: names.join(' ') }));
  if (!queue) { turnNo++; playing.forEach(p => { try { p.g.gain.setTargetAtTime(0, ac.currentTime, .02); p.n.stop(ac.currentTime + .1); } catch {} }); playing = []; tail = 0; try { self.speechSynthesis?.cancel(); } catch {} }
  const mine = turnNo, c = await loadClips();
  try {
    if (!c || !ac || names.some(n => !c[0][n])) throw 0;
    const bufs = await Promise.all(names.map(n => ac.decodeAudioData(c[1].slice(c[0][n][0], c[0][n][0] + c[0][n][1]))));
    if (mine !== turnNo) return; // something newer has been called
    for (const b of bufs) {
      const n = ac.createBufferSource(), g = ac.createGain(), t = Math.max(ac.currentTime + .02, tail); n.buffer = b; n.connect(g).connect(ac.destination); n.start(t);
      tail = t + b.duration + .12; playing.push({ n, g });
    }
  } catch {
    if (mine !== turnNo || !self.speechSynthesis) return;
    try { const u = new SpeechSynthesisUtterance(names.map(n => WORDS[n] || n).join('. ')); u.lang = 'en-GB'; speechSynthesis.speak(u); } catch {}
  }
}
// S.bull is null in play. While throwing for the bull it is {placed, throwers}: player numbers already
// in order, and those with a dart to throw. S.cur then holds one dart per thrower.
const state = () => G.replay(S.cfg, S.turns, S.bull ? [] : S.cur);
const full = () => { if (S.bull) return S.cur.length >= S.bull.throwers.length; const s = state(); return s.winner >= 0 || s.turn.done; };
const takes = p => S.cfg.legs > 0 && p.legs + 1 >= S.cfg.legs; // would one more leg win it?
const active = () => { const s = state(); return s.players[s.active]; };
const who = i => S.cfg.players[i];
const mm = d => d.x === undefined ? 'Miss' : Math.round(G.fromBull(d)) + ' mm';
const bullResult = () => { const r = G.bullOrder(S.bull.throwers, S.cur); return { ...r, order: [...S.bull.placed, ...r.order] }; };
function announce(d) {
  if (S.bull) {
    const said = d.x === undefined ? ['miss'] : []; if (!full()) said.push('next');
    return said.length && say(said);
  }
  const t = state().turn;
  if (G.typed(d) || S.calls === 'total') { if (t.done) callTotal(t, S.cur.reduce((a, x) => a + G.val(x), 0), active()); return; }
  say([d.n ? G.spoken(d) : 'miss', ...(t.won ? [takes(active()) ? 'match' : 'gameshot'] : t.bust ? ['bust'] : S.cur.length === 3 ? [t.scored ? String(t.scored) : 'noscore'] : [])]);
}
const callTotal = (t, n, p) => say(t.won ? [String(n), takes(p) ? 'match' : 'gameshot'] : t.bust ? ['bust'] : [n ? String(n) : 'noscore']);
function addDart(d) {
  if (full()) return false;
  snapshot(); S.cur.push(d); announce(d); save(); render(); return true;
}
function setDart(d) { // by hand, from the drawn board or the camera picture
  if (sel >= 0 && S.cur[sel]) {
    snapshot(); if (S.cur[sel].auto && !S.cur[sel].fixed) S.tally.fixed++;
    S.cur[sel] = { ...d, auto: S.cur[sel].auto, fixed: true }; sel = -1; announce(d); save(); render();
  } else {
    sel = -1;
    if (mode === 'live' && !full()) { S.tally.missed++; if (d.n && !reopened) boardClear = false; }
    if (!addDart(d)) render();
  }
  resync(); if (mode === 'live') setShow('camera');
}
// The turn is over (or the bull is decided): move on by itself.
function advance() {
  snapshot(); reopened = false; sel = -1;
  if (S.bull) {
    const r = bullResult(); S.cur = [];
    if (r.again.length) { S.bull = { placed: r.order, throwers: r.again }; say(['again'], true); }
    else { S.cfg = { ...S.cfg, players: r.order.map(who) }; S.bull = null; S.turns = []; say(['gameon'], true); }
    save(); return render();
  }
  const t = state().turn, short = S.cur.length < 3 && !t.done; // a dart missed the board, so the total has not been called
  S.turns.push(S.cur); S.cur = []; save(); render();
  if (short) say([t.scored ? String(t.scored) : 'noscore']);
  const s = state(), p = s.players[s.active];
  if (s.winner < 0 && G.checkout(p.left, 3)) say(['require', String(p.left)], true);
}
// With the camera, wait for the darts to come out, so mistakes can be fixed first. Otherwise move on after a pause.
const waiting = () => mode === 'live' && !boardClear;
function schedule(ms) {
  clearTimeout(timer);
  if (sel < 0 && !$('score').open && S.cur.length && full() && !waiting()) timer = setTimeout(advance, ms || (S.bull || state().turn.won ? 6000 : 3000));
}
function dartsOut() { det.rebase(0); boardClear = true; waitClear = false; if (S.cur.length && (!S.bull || full())) advance(); else render(); }
$('undo').onclick = () => {
  const p = past.pop(); if (!p) return;
  const n = S.turns.length, b = JSON.stringify(S.bull); [S.turns, S.cur, S.bull, S.cfg.players] = JSON.parse(p);
  if (n !== S.turns.length || b !== JSON.stringify(S.bull)) reopened = boardClear;
  sel = -1; resync(); save(); render(); schedule(10000);
};
const SLOTS = [0, 1, 2, 3].map(i => $('s' + i));
SLOTS.forEach((b, i) => b.onclick = () => {
  if (G.typed(S.cur[0])) return openScore();
  if (!S.cur[i]) { sel = -1; setShow('board'); return render(); }
  sel = sel === i ? -1 : i; setShow(sel < 0 && mode === 'live' ? 'camera' : 'board'); render();
});

function hint(s) {
  const t = s.turn;
  if (sel >= 0) return 'Tap where it really landed';
  if (S.bull) {
    if (!full()) return `Closest to bull: ${who(S.bull.throwers[S.cur.length])} throws one dart`;
    const r = bullResult(), order = r.order.map(who).join(', ');
    return (r.again.length ? `${r.again.map(who).join(' and ')} missed and throw again.` : `Order: ${order}.`) + (r.gap < 3 ? ' Very close, check the board.' : '') + (waiting() ? ' Take the darts out.' : '');
  }
  const out = waiting() ? ' Take the darts out.' : '';
  if (s.winner >= 0) { const [w, ...r] = [...s.players].sort((a, b) => b.legs - a.legs); return `${w.name} wins the match${r.length === 1 ? `, ${w.legs}\u2013${r[0].legs}` : ''}`; }
  if (t.won) return (takes(s.players[s.active]) ? `${s.players[s.active].name} wins the match!` : 'Game shot!') + out;
  if (t.bust) return 'Bust.' + out;
  if (t.done) return out.trim() || 'Next player coming up';
  return mode === 'off' && !S.turns.length && !S.cur.length ? 'Tap the board to score, or use the camera' : '';
}
const small = t => { const m = document.createElement('small'); m.textContent = t; return m; };
function render() {
  const s = state(), t = s.turn, n = S.bull ? S.bull.throwers.length : G.typed(S.cur[0]) ? 1 : 3;
  $('turn').style.setProperty('--n', n);
  SLOTS.forEach((b, i) => {
    const d = S.cur[i]; b.hidden = i >= n; if (b.hidden) return;
    b.className = 'slot' + (d ? '' : ' empty') + (sel === i ? ' sel' : '');
    if (S.bull) { b.textContent = d ? mm(d) : who(S.bull.throwers[i]); if (d) b.append(small(who(S.bull.throwers[i]))); return; }
    if (G.typed(d)) { b.textContent = d.total; b.append(small('Typed in')); return; }
    b.textContent = d ? (d.n ? G.val(d) : 'Miss') : 'Dart ' + (i + 1);
    const notes = d ? [d.m > 1 && G.name(d), d.close && !d.fixed && 'check'].filter(Boolean) : [];
    if (notes.length) b.append(small(notes.join(', ')));
  });
  $('total').hidden = !!S.bull;
  $('total').textContent = t.bust ? 'Bust' : S.cur.reduce((a, d) => a + G.val(d), 0);
  $('undo').disabled = !past.length; $('type').hidden = !!S.bull;
  $('hint').textContent = hint(s); $('title').textContent = S.cfg.legs ? `${S.cfg.start}, first to ${S.cfg.legs}` : 'Darts scorer';
  const r = S.bull && (full() ? bullResult() : { order: S.bull.placed });
  $('players').className = s.players.length > 2 ? 'many' : '';
  $('players').replaceChildren(...s.players.map((p, i) => {
    const el = document.createElement('div'), a = document.createElement('span'), nm = document.createElement('b'), o = document.createElement('output');
    const sc = document.createElement('div'), lg = document.createElement('strong'), legs = p.legs + (i === s.active && t.won && s.winner < 0 ? 1 : 0);
    let on = i === s.active; nm.textContent = p.name;
    if (S.bull) {
      const k = S.bull.throwers.indexOf(i), d = S.cur[k], place = r.order.indexOf(i);
      on = full() ? place === 0 : k === S.cur.length;
      o.textContent = place >= 0 ? ['1st', '2nd', '3rd', '4th'][place] : d ? mm(d) : '–'; a.textContent = d ? (place >= 0 ? mm(d) : 'Thrown') : place >= 0 ? 'Placed' : 'To throw';
    } else { o.textContent = on ? t.left : p.left; a.textContent = `Avg ${p.avg.toFixed(1)}`; }
    lg.className = 'lg'; lg.append(small('Legs'), String(legs)); lg.hidden = !!S.bull; sc.className = 'sc'; sc.append(o, lg);
    // Route to finish: with the darts still in hand, or a full three for the next visit.
    const c = !S.bull && s.winner < 0 && G.checkout(on ? t.left : p.left, on && !t.done ? 3 - S.cur.length : 3), way = document.createElement('i');
    way.textContent = c ? c.map(G.name).join('  ') : ''; way.hidden = !c;
    el.className = 'p' + (on ? ' on' : '') + (on && !S.bull && t.bust ? ' bust' : '');
    el.append(nm, sc, way, a); return el;
  }));
  $('voice').textContent = S.voice ? 'Voice on' : 'Voice off'; $('voice').setAttribute('aria-pressed', S.voice);
  dots(); tools(); message(); schedule();
}

// ---------- drawn board (rings widened so a finger can hit them) ----------
const REAL = [0, V.R.bull, V.R.outer, V.R.t0, V.R.t1, V.R.d0, V.R.d1, 225], DRAWN = [0, 13, 28, 84, 108, 144, 170, 210];
const remap = (r, a, b) => { for (let i = 1; i < a.length; i++) if (r <= a[i]) return b[i - 1] + (r - a[i - 1]) / (a[i] - a[i - 1]) * (b[i] - b[i - 1]); return b.at(-1); };
{
  const seg = (r0, r1, i, c) => { const p = (r, a) => V.polar(r, a).map(v => v.toFixed(1)).join(' '), a = i * 18 - 9, b = a + 18; return `<path fill="${c}" d="M${p(r0, a)}A${r0} ${r0} 0 0 1 ${p(r0, b)}L${p(r1, b)}A${r1} ${r1} 0 0 0 ${p(r1, a)}Z"/>`; };
  const D = DRAWN; let h = `<circle r="208" fill="#101211"/>`;
  V.ORDER.forEach((n, i) => {
    const bed = i % 2 ? '#ead9b0' : '#1b1d1b', ring = i % 2 ? '#1d7f4e' : '#cf3236', [x, y] = V.polar(189, i * 18);
    h += seg(D[2], D[3], i, bed) + seg(D[3], D[4], i, ring) + seg(D[4], D[5], i, bed) + seg(D[5], D[6], i, ring) + `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}">${n}</text>`;
  });
  $('board').innerHTML = `<g stroke="#8f958f" stroke-width="1">${h}<circle r="${D[2]}" fill="#1d7f4e"/><circle r="${D[1]}" fill="#cf3236"/></g><g id="dots"></g>`;
}
function dots() {
  $('dots').innerHTML = S.cur.map((d, i) => {
    if (d.x === undefined) return '';
    const r = Math.hypot(d.x, d.y) || 1, k = remap(r, REAL, DRAWN) / r;
    return `<g transform="translate(${(d.x * k).toFixed(1)} ${(d.y * k).toFixed(1)})"><circle r="9" fill="${sel === i ? '#fff' : '#ffd23f'}" stroke="#101211" stroke-width="2"/><text style="fill:#101211;font-size:13px">${i + 1}</text></g>`;
  }).join('');
}
$('board').onclick = e => {
  const m = $('board').getScreenCTM(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()), r = Math.hypot(p.x, p.y) || 1, k = remap(r, DRAWN, REAL) / r;
  const x = p.x * k, y = p.y * k; if (r > 230) return;
  setDart({ ...V.scoreAt(x, y), x, y });
};

// ---------- camera ----------
function setShow(s) { show = s; const c = s === 'camera' && mode !== 'off'; view.hidden = !c; $('board').style.display = c ? 'none' : ''; tools(); message(); }
function tools() {
  const T = [];
  if (sel >= 0) T.push(['Miss', () => setDart({ n: 0, m: 0 })], ['Remove dart', () => { snapshot(); if (S.cur[sel].auto) S.tally.fixed++; S.cur.splice(sel, 1); sel = -1; resync(); save(); if (mode === 'live') setShow('camera'); render(); }]);
  else if (!S.bull && state().winner >= 0 && mode !== 'align') { T.push(['New game', openGame, 1]); if (waitClear || waiting()) T.push(['Darts are out', dartsOut]); }
  else if (mode === 'off') T.push(['Use camera', openHelp, 1], ['Miss', () => setDart({ n: 0, m: 0 })]);
  else if (mode === 'align') T.push(['Find board', () => locate(false)], ['Turn', turnBoard], ['Start scoring', goLive, 1]);
  else {
    if (waitClear || (waiting() && S.cur.length && (full() || det.removing))) T.push(['Darts are out', dartsOut]);
    else T.push(['Miss', () => setDart({ n: 0, m: 0 })]);
    T.push(show === 'camera' ? ['Board', () => setShow('board')] : ['Camera', () => setShow('camera')]);
    T.push(['Recentre', () => relock(true), trouble], ['Line up', align]);
  }
  if (mode === 'align') T.push(['Stop', stop]);
  $('tools').replaceChildren(...T.map(([t, f, main]) => { const b = document.createElement('button'); b.textContent = t; b.onclick = f; if (main) b.className = 'main'; b.disabled = busy || (relocking && t === 'Recentre'); return b; }));
}
function message(t) {
  if (t !== undefined) status = t;
  const m = sel >= 0 ? `Fixing dart ${sel + 1}` : status;
  $('msg').textContent = m; $('msg').hidden = !m;
}
function openHelp() { $('help').showModal(); }
$('nocam').onclick = () => $('help').close();
$('cam').onclick = async () => {
  $('help').close(); message('Opening the camera');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } });
    video.srcObject = stream; await video.play();
    stream.getVideoTracks()[0].onended = stop;
    try { await navigator.wakeLock?.request('screen'); } catch {}
    align(true);
  } catch (e) {
    stop();
    message(e.name === 'NotFoundError' ? 'No camera found on this device' : 'The camera is not available here. Open this page in Safari or Chrome and allow the camera, then try again.');
  }
};
function stop() { stream?.getTracks().forEach(t => t.stop()); stream = null; mode = 'off'; det = null; status = ''; trouble = false; setShow('board'); render(); }

const frame = () => [video.videoWidth || 1, video.videoHeight || 1];
const grabC = document.createElement('canvas'), gx = grabC.getContext('2d', { willReadFrequently: true });
function grab(x, y, w, h, k) {
  const W = Math.round(w * k), H = Math.round(h * k);
  if (grabC.width !== W || grabC.height !== H) { grabC.width = W; grabC.height = H; }
  gx.drawImage(video, x, y, w, h, 0, 0, W, H);
  return gx.getImageData(0, 0, W, H);
}
function align(auto) {
  mode = 'align'; det = null; trouble = false; sel = -1; setShow('camera');
  const [w, h] = frame(), r = Math.min(w, h) * .33 / 170;
  pts = S.pts && S.pts.w === w && S.pts.h === h ? S.pts.p.map(q => [...q]) : V.MARKS.map(([x, y]) => [w / 2 + x * r, h / 2 + y * r]);
  render(); locate(auto === true);
}
// Searching runs in finder.js, off the main thread, or here if that cannot start.
let helper, asked = 0; const waitingFor = new Map();
function search(img, near, quick) {
  if (helper === undefined) try {
    helper = new Worker('finder.js?v=5'); helper.onmessage = e => { waitingFor.get(e.data.id)?.(e.data.r); waitingFor.delete(e.data.id); };
    helper.onerror = () => { helper = null; for (const f of waitingFor.values()) f(undefined); waitingFor.clear(); };
  } catch { helper = null; }
  const here = () => new Promise(f => setTimeout(() => f(V.locate(img, near, quick)), 30));
  if (!helper) return here();
  return new Promise(f => { waitingFor.set(++asked, f); helper.postMessage({ id: asked, img, near, quick }); }).then(r => r === undefined ? here() : r);
}
async function look(near, quick) { // one search of the whole picture, in camera pixels
  const [w, h] = frame(), k = Math.min(1, 900 / Math.max(w, h)), r = await search(grab(0, 0, w, h, k), near && near.map(p => p.map(v => v * k)), quick);
  return r && r.fit > .15 && frame()[0] === w ? r.pts.map(p => p.map(v => v / k)) : null;
}
const apart = (p, q) => Math.max(...p.map((a, i) => Math.hypot(a[0] - q[i][0], a[1] - q[i][1]))) / Math.hypot(p[0][0] - p[2][0], p[0][1] - p[2][1]); // as a share of the board
// Keep looking while the phone is being put in place. `auto`: start scoring once the board has stayed put for three looks.
let hunt = 0;
async function locate(auto) {
  const mine = ++hunt, live = () => mode === 'align' && hunt === mine; let same = 0, last = null, tries = 0;
  message('Looking for the board. Get all of it in the picture.');
  while (live()) {
    if (document.hidden || video.readyState < 2) { await new Promise(f => setTimeout(f, 300)); continue; }
    const p = await look(last, tries % 2 === 0); if (!live()) return;
    if (!p) { same = 0; last = null; if (++tries > 3) message('Cannot see the board yet. Get all of it in the picture, or drag each dot to its wire: 20|1, 6|10, 3|19, 11|14.'); }
    else {
      same = last && apart(p, last) < .015 ? same + 1 : 0; last = pts = p; tries = 0;
      const whole = [0, 45, 90, 135, 180, 225, 270, 315].every(a => { const [x, y] = V.apply(V.homography(V.MARKS, p), ...V.polar(170, a)), [w, h] = frame(); return x > 0 && y > 0 && x < w && y < h; });
      if (!whole) { same = 0; message('Part of the board is out of the picture'); }
      else if (!auto) { message('Found it. Check the 20 is at the top, then tap Start scoring.'); if (same) return; }
      else if (same >= 2) return goLive();
      else message(same ? 'Found it. Hold still.' : 'Found the board');
    }
    await new Promise(f => setTimeout(f, 350));
  }
}
// In play the view has changed for a while: if the phone was knocked, line up again without losing the turn.
// `asked`: the Recentre button. Both keep the darts and the score of this turn.
let relocking = false;
async function relock(asked) {
  if (relocking) return; relocking = true;
  if (asked) { message('Finding the board'); tools(); }
  try {
    const was = det, p = await look(asked ? pts : null);
    if (mode !== 'live' || det !== was) return;
    if (p && (asked || apart(p, pts) > .006)) { pts = p; goLive(true); if (asked) message(fitNote + 'Recentred on the board'); }
    else if (asked) message('Cannot see the board. Get all of it in the picture, then tap Recentre again.');
  } finally { relocking = false; if (asked) tools(); }
}
function turnBoard() { hunt++; // the colours repeat every two segments, so the finder can be one step round
  const H = V.homography(V.MARKS, pts); pts = [9, 99, 189, 279].map(a => V.apply(H, ...V.polar(170, a + 36)));
}
function goLive(moved) {
  const [w, h] = frame(), H = V.homography(V.MARKS, pts);
  if (!H) return;
  const P = V.pose(H, { f: .8 * Math.max(w, h), cx: w / 2, cy: h / 2 }), b = [Infinity, Infinity, -Infinity, -Infinity];
  for (let a = 0; a < 360; a += 10) for (const [x, y] of [V.apply(H, ...V.polar(205, a)), P.project(...V.polar(172, a), 165)]) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  const x = Math.max(0, Math.floor(b[0])), y = Math.max(0, Math.floor(b[1])), W = Math.min(w, Math.ceil(b[2])) - x, Hh = Math.min(h, Math.ceil(b[3])) - y;
  if (!(W > 80 && Hh > 80)) return message('The board needs to be inside the picture');
  const k = Math.min(1, 1080 / Math.max(W, Hh));
  crop = { x, y, w: W, h: Hh, k };
  const M = [k, 0, -x * k, 0, k, -y * k, 0, 0, 1], HC = [0, 1, 2].flatMap(r => [0, 1, 2].map(c => M[r * 3] * H[c] + M[r * 3 + 1] * H[3 + c] + M[r * 3 + 2] * H[6 + c]));
  const old = det; hunt++;
  det = new V.Detector(HC, { f: .8 * Math.max(w, h) * k, cx: (w / 2 - x) * k, cy: (h / 2 - y) * k }, Math.round(W * k), Math.round(Hh * k));
  trouble = false; lastStill = performance.now();
  if (moved === true && old) det.adopt(old, boardClear ? 0 : onBoard()); else { waitClear = reopened = false; boardClear = true; }
  S.pts = { w, h, p: pts }; save(); mode = 'live'; setShow('camera');
  fitNote = det.ppm < .9 ? 'Move the phone closer for better accuracy. ' : det.pose.tilt < 14 ? 'Too straight on: move the phone lower or to one side. ' : det.pose.tilt > 55 ? 'Very steep angle. Move the phone round a little. ' : '';
  message(moved === true ? 'The phone moved. Found the board again.' : fitNote + 'Keep the board clear for a moment'); render();
}

function onEvent(ev) {
  if (ev.type === 'blocked') { if (ev.since > 1200) relock(); if (ev.since > 6000) { trouble = true; message('The view has changed. Has the phone moved?'); tools(); } return; }
  if (trouble) { trouble = false; tools(); }
  if (ev.type === 'unsure') message('Something changed but I could not read it. Tap where the dart landed.');
  else if (ev.type === 'same') message('A dart moved a little. Not counted again.');
  else if (ev.type === 'ready' || ev.type === 'clear') message('Ready. Throw! ' + fitNote);
  else if (ev.type === 'takeout') { boardClear = true; if (waitClear) waitClear = false; else if (S.cur.length && (!S.bull || full())) advance(); tools(); message('Ready. Throw! ' + fitNote); }
  else if (ev.type === 'removed') {
    if (S.bull && !full()) det.removing = false; // someone took their own dart back: keep watching for the rest
    else { message('Taking darts out'); tools(); }
  }
  else if (ev.type === 'dart' && !waitClear) {
    if (boardClear && S.cur.length && full()) advance(); // thrown before the last turn had moved on
    boardClear = reopened = false;
    const d = { n: ev.n, m: ev.m, x: ev.x, y: ev.y, auto: true, close: ev.gap < 1.8 || ev.score < 70, // near a wire, or not much of the dart could be made out
      px: ev.px / crop.k + crop.x, py: ev.py / crop.k + crop.y };
    if (addDart(d)) { S.tally.read++; save(); message(''); }
  }
}
let lastPush = 0, lastStill = 0;
function tick(now) {
  requestAnimationFrame(tick);
  if (mode === 'off' || video.readyState < 2) return;
  if (mode === 'live' && now - lastPush > 130) {
    lastPush = now; const was = det.H, ev = det.push(grab(crop.x, crop.y, crop.w, crop.h, crop.k), now);
    if (det.H !== was) pts = V.MARKS.map(m => V.apply(det.H, ...m)).map(([x, y]) => [x / crop.k + crop.x, y / crop.k + crop.y]); // it recentred itself on the clear board
    if (det?.still) { if (now - lastStill > 7000 && !ev) message(det.ref ? 'Ready. Throw! ' + fitNote : 'Keep the board clear for a moment'); lastStill = now; }
    else if (now - lastStill > 7000) message('The picture keeps moving. Rest the phone on something solid.');
    if (ev && ev.type !== 'none') onEvent(ev);
  }
  if (!view.hidden) draw();
}
requestAnimationFrame(tick);

let T = { s: 1, x: 0, y: 0 }; // frame pixels to canvas pixels
function draw() {
  const dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(view.clientWidth * dpr), Hh = Math.round(view.clientHeight * dpr);
  if (view.width !== W || view.height !== Hh) { view.width = W; view.height = Hh; }
  const [fw, fh] = frame(), box = mode === 'live' ? crop : { x: 0, y: 0, w: fw, h: fh }, s = Math.min(W / box.w, Hh / box.h);
  T = { s, x: W / 2 - (box.x + box.w / 2) * s, y: Math.min(48 * dpr, (Hh - box.h * s) / 2) - box.y * s, dpr }; // high up: a stand may hide the bottom of the screen
  const at = p => [p[0] * s + T.x, p[1] * s + T.y];
  ctx.fillStyle = '#071b16'; ctx.fillRect(0, 0, W, Hh);
  ctx.drawImage(video, T.x, T.y, fw * s, fh * s);
  const H = V.homography(V.MARKS, pts); if (!H) return;
  const q = (r, a) => at(V.apply(H, ...V.polar(r, a)));
  ctx.lineWidth = 1.2 * dpr; ctx.strokeStyle = mode === 'align' ? '#ffd23f' : 'rgba(255,210,63,.35)'; ctx.beginPath();
  for (const r of Object.values(V.R)) for (let a = 0; a <= 360; a += 6) ctx[a ? 'lineTo' : 'moveTo'](...q(r, a));
  for (let a = 9; a < 360; a += 18) { ctx.moveTo(...q(V.R.outer, a)); ctx.lineTo(...q(170, a)); }
  ctx.stroke();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const tag = (t, p, f, bg, ink) => { ctx.font = `700 ${f * dpr}px "Barlow Condensed",sans-serif`; ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(p[0], p[1], f * .8 * dpr, 0, 7); ctx.fill(); ctx.fillStyle = ink; ctx.fillText(t, p[0], p[1]); };
  if (mode === 'align') {
    [[20, 0], [6, 90], [3, 180], [11, 270]].forEach(([n, a]) => tag(n, q(196, a), 17, '#ffd23f', '#101211'));
    pts.forEach((p, i) => { const [x, y] = at(p); ctx.beginPath(); ctx.arc(x, y, 13 * dpr, 0, 7); ctx.fillStyle = 'rgba(221,58,61,.35)'; ctx.fill(); ctx.lineWidth = 2.5 * dpr; ctx.strokeStyle = drag?.i === i ? '#fff' : '#dd3a3d'; ctx.stroke(); });
    if (drag) { // magnifier, on the side away from the finger
      const R = Math.min(W, Hh) * .2, z = 3.2, p = pts[drag.i], [hx] = at(p), cx = hx > W / 2 ? R + 8 * dpr : W - R - 8 * dpr, cy = R + 8 * dpr;
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.clip(); ctx.fillStyle = '#000'; ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
      ctx.drawImage(video, cx - p[0] * s * z, cy - p[1] * s * z, fw * s * z, fh * s * z);
      ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = dpr; ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke(); ctx.restore();
      ctx.strokeStyle = '#f6ecd2'; ctx.lineWidth = 3 * dpr; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.stroke();
    }
  } else S.cur.forEach((d, i) => { if (d.x !== undefined) { const p = at(V.apply(H, d.x, d.y)); ctx.beginPath(); ctx.arc(p[0], p[1], 5 * dpr, 0, 7); ctx.lineWidth = 2 * dpr; ctx.strokeStyle = '#ffd23f'; ctx.stroke(); tag(i + 1, [p[0] - 16 * dpr, p[1] - 16 * dpr], 14, '#ffd23f', '#101211'); } });
}
const pos = e => { const b = view.getBoundingClientRect(), d = T.dpr || 1; return [((e.clientX - b.left) * d - T.x) / T.s, ((e.clientY - b.top) * d - T.y) / T.s]; };
view.onpointerdown = e => {
  const p = pos(e);
  if (mode === 'live') { const q = V.apply(V.invert(V.homography(V.MARKS, pts)), ...p); if (Math.hypot(...q) < 226) setDart({ ...V.scoreAt(...q), x: q[0], y: q[1] }); return; }
  hunt++;
  let i = -1, best = 48 * (T.dpr || 1) / T.s;
  pts.forEach((q, k) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < best) { best = l; i = k; } });
  if (i >= 0 && !busy) { drag = { i, dx: pts[i][0] - p[0], dy: pts[i][1] - p[1] }; view.setPointerCapture(e.pointerId); }
};
view.onpointermove = e => { if (!drag) return; const p = pos(e), [w, h] = frame(); pts[drag.i] = [Math.max(0, Math.min(w, p[0] + drag.dx)), Math.max(0, Math.min(h, p[1] + drag.dy))]; };
view.onpointerup = view.onpointercancel = () => { drag = null; };
video.addEventListener('resize', () => { if (mode !== 'off') align(true); }); // phone was rotated

// ---------- typing a score in ----------
// A visit is typed as one total, for when the camera got it wrong. `pick` is that visit's place in the match, so it
// stays right even if the darts come out, and the turn moves on, while the keypad is open.
let entry = '', pick = 0;
const visit = i => { const s = G.replay(S.cfg, S.turns.slice(0, i), []); return s.players[s.active]; };
function openScore() {
  const over = state().winner >= 0; // the match is won, so only the last visit can still be put right
  sel = -1; entry = ''; pick = S.turns.length - over; clearTimeout(timer);
  const opts = over ? [[pick, 'Last turn']] : [[pick, 'This turn']]; if (!over && pick && !S.cur.length) opts.push([pick - 1, 'Last turn']);
  $('whose').replaceChildren(...opts.map(([i, t]) => {
    const l = document.createElement('label'), r = document.createElement('input'), s = document.createElement('span');
    l.className = 'pick'; r.type = 'radio'; r.name = 'whose'; r.checked = i === pick; r.onchange = () => { pick = i; showEntry(); };
    s.textContent = visit(i).name; s.append(small(t)); l.append(r, s); return l;
  }));
  showEntry(); $('score').showModal(); render();
}
function showEntry() {
  const n = +entry, left = visit(pick).left, t = G.playTurn(S.cfg, left, [{ n: 0, m: 0, total: n }]), ok = entry !== '' && G.possible(n);
  $('typed').textContent = entry || '–'; $('scoreOk').disabled = !ok;
  $('leaves').textContent = !entry ? `Total for all three darts. ${left} left before this turn.` : !ok ? `Three darts cannot score ${n}.` : t.won ? 'Game shot. If it was not on a double, enter 0.' : t.bust ? `Bust. Stays on ${left}.` : `Leaves ${t.left}`;
}
const key = k => { entry = k === 'Clear' ? '' : k === 'Delete' ? entry.slice(0, -1) : entry.length < 3 ? String(+(entry + k)) : entry; showEntry(); };
$('pad').append(...[1, 2, 3, 4, 5, 6, 7, 8, 9, 'Clear', 0, 'Delete'].map(k => { const b = document.createElement('button'); b.textContent = k; if (isNaN(k)) b.className = 'word'; b.onclick = () => key(k); return b; }));
function saveScore() {
  if ($('scoreOk').disabled) return;
  const now = pick >= S.turns.length, old = now ? S.cur : S.turns[pick], p = visit(pick), left = p.left, d = { n: 0, m: 0, total: +entry, seen: onBoard(old) };
  snapshot(); if (mode !== 'off') S.tally.typed = (S.tally.typed || 0) + 1;
  if (now) S.cur = [d]; else S.turns[pick] = [d];
  callTotal(G.playTurn(S.cfg, left, [d]), d.total, p); save(); $('score').close(); render();
}
$('type').onclick = openScore; $('scoreOk').onclick = saveScore; $('scoreNo').onclick = () => $('score').close();
$('score').onclose = () => { if (mode === 'live') setShow('camera'); render(); };
$('score').onkeydown = e => {
  if (/^\d$/.test(e.key)) key(e.key); else if (e.key === 'Backspace') key('Delete');
  else if (e.key === 'Enter' && !e.target.closest('#pad,#scoreNo')) { e.preventDefault(); saveScore(); }
};

// ---------- game dialog ----------
$('voice').onclick = () => { S.voice = !S.voice; save(); render(); if (S.voice) { wake(); say(['180']); } };
const legs = () => Math.max(1, Math.min(99, parseInt($('legs').value) || 3)), legWord = () => { $('legword').textContent = legs() === 1 ? 'leg' : 'legs'; };
const step = n => { $('legs').value = Math.max(1, Math.min(99, legs() + n)); legWord(); };
$('fewer').onclick = () => step(-1); $('more').onclick = () => step(1); $('legs').oninput = legWord; $('legs').onchange = () => step(0);
document.querySelectorAll('[name=calls]').forEach(r => r.onchange = () => { S.calls = r.value; save(); });
const openGame = () => {
  $('setup').elements.start.value = S.cfg.start === 301 ? 301 : 501; $('setup').elements.first.value = S.first;
  [0, 1, 2, 3].forEach(i => $('n' + i).value = S.cfg.players[i] || '');
  $('legs').value = S.cfg.legs || 3; legWord(); $('setup').elements.calls.value = S.calls;
  const t = S.tally; $('tally').textContent = t.read + t.missed ? `Camera so far: ${t.read} darts read, ${t.fixed} corrected, ${t.missed} added by hand${t.typed ? `, ${t.typed} score${t.typed === 1 ? '' : 's'} typed in` : ''}.` : '';
  $('dlg').showModal();
};
$('game').onclick = openGame;
$('cancel').onclick = () => $('dlg').close();
$('setup').onsubmit = () => {
  const names = [0, 1, 2, 3].map(i => $('n' + i).value.trim()).filter(Boolean);
  S.cfg = { start: +$('setup').elements.start.value, doubleOut: true, legs: legs(), players: names.length ? names : ['Player 1'] };
  S.first = $('setup').elements.first.value;
  S.bull = S.first === 'bull' && names.length > 1 ? { placed: [], throwers: names.map((_, i) => i) } : null;
  S.turns = []; S.cur = []; past = []; sel = -1; reopened = false; waitClear = !!(det && det.count && !boardClear); save(); render();
  if (S.bull) say(['bull']);
};
render(); setShow('board'); if (S.voice) loadClips();
if (fresh) openGame();
}
