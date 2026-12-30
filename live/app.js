{
  const V = window.Veena, $ = (id) => document.getElementById(id), RATE = 32000, DT = V.DT;
  const S = { y: null, name: '', from: 0, len: 12, teacher: null, sa: 146.8, mySa: null, segs: [], a: 0, b: 0, take: null, live: null, head: null, run: 0, phase: '', speed: 100, page: 0, noTalam: true, zoom: 1 };
  const off = (s) => S.noTalam && s.talam;      // a talam string, hidden and not marked
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const status = (t) => { $('status').textContent = t; };
  const DOTS = { S: 'Ṡ', R: 'Ṙ', G: 'Ġ', M: 'Ṁ', P: 'Ṗ', D: 'Ḋ', N: 'Ṅ' }, UNDER = { S: 'Ṣ', R: 'Ṛ', G: 'G̣', M: 'Ṃ', P: 'P̣', D: 'Ḍ', N: 'Ṇ' };
  const pretty = (t) => t.replace(/(\.*)\b([SRGMPDN])([123]?)('*)(?![A-Za-z])/g, (_, lo, l, n, hi) => (hi ? DOTS[l] : lo ? UNDER[l] : l) + n);

  // ---- Remember the clip and settings in this browser only ----
  const store = (mode, fn) => new Promise((ok) => {
    try {
      const r = indexedDB.open('veena-coach', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('clip');
      r.onerror = () => ok(null);
      r.onsuccess = () => { const q = fn(r.result.transaction('clip', mode).objectStore('clip')); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); };
    } catch (e) { ok(null); }
  });
  const save = () => { try { localStorage.setItem('veena', JSON.stringify({ from: S.from, len: S.len, sa: S.sa, mySa: S.mySa, name: S.name, speed: S.speed, noTalam: S.noTalam })); if (S.name) { const all = songs(); all[S.name] = { from: S.from, len: S.len, sa: S.sa, mySa: S.mySa }; localStorage.setItem('veena-songs', JSON.stringify(all)); } } catch (e) {} };
  const songs = () => { try { return JSON.parse(localStorage.getItem('veena-songs')) || {}; } catch (e) { return {}; } };
  const saved = () => { try { return JSON.parse(localStorage.getItem('veena')) || {}; } catch (e) { return {}; } };

  // ---- Teacher clip ----
  const half = (y) => { const o = new Float32Array(y.length >> 1); for (let i = 0; i < o.length; i++) o[i] = 0.25 * (y[2 * i - 1] || 0) + 0.5 * y[2 * i] + 0.25 * (y[2 * i + 1] || 0); return o; };
  function wav(y, rate) {
    const d = new DataView(new ArrayBuffer(44 + y.length * 2)), put = (o, s) => [...s].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
    put(0, 'RIFF'); d.setUint32(4, 36 + y.length * 2, true); put(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
    d.setUint32(24, rate, true); d.setUint32(28, rate * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); put(36, 'data'); d.setUint32(40, y.length * 2, true);
    for (let i = 0; i < y.length; i++) d.setInt16(44 + i * 2, Math.max(-1, Math.min(1, y[i])) * 32767, true);
    return new Blob([d], { type: 'audio/wav' });
  }
  function sample() {
    const notes = [[700, .45], [900, 1.5, [100, 300, 500]], [700, .45], [500, .45], [700, .45], [900, .9, [300, 300]], [1200, .9]];
    const out = [];
    let ph = 0;
    for (const [c, d, pulls = []] of notes) for (let i = 0, n = d * RATE; i < n; i++) {
      const p = i / n * pulls.length, t = i / RATE;
      const cents = c + (pulls.length ? pulls[Math.min(pulls.length - 1, Math.floor(p))] * 0.5 * (1 - Math.cos(2 * Math.PI * p)) : 0);
      ph += 2 * Math.PI * 146.8 * 2 ** (cents / 1200) / RATE;
      let v = (Math.random() - 0.5) * 1.6 * Math.exp(-t / 0.006);
      for (let h = 1; h < 9; h++) v += Math.sin(h * ph) * Math.exp(-t * (0.8 + 0.4 * h)) / h;
      out.push(v * 0.2 * Math.min(1, t / 0.003, (n - i) / 300));
    }
    const pad = new Array(RATE * 0.3).fill(0);
    return Float32Array.from([...pad, ...out, ...pad]);
  }
  // The whole song. It starts from the beginning, carries on where it was paused, and follows a moved portion.
  const song = new Audio(), ICON = (d) => '<svg width="24" height="24" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="' + d + '"/></svg>';
  const songButton = (on) => { $('song').innerHTML = ICON(on ? 'M6 4.5h4v15H6zM14 4.5h4v15h-4z' : 'M7 4.5v15l12-7.5z'); $('song').setAttribute('aria-label', on ? 'Pause the song' : 'Play the whole song'); };
  let held = null;      // the place under the finger while the dot is dragged
  const spot = () => held ?? song.currentTime;
  const pauseSong = () => song.pause();
  const loadSong = (blob) => { song.pause(); if (song.src) URL.revokeObjectURL(song.src); song.src = URL.createObjectURL(blob); $('now').hidden = true; pieces.clear(); };
  song.onplay = async () => {
    songButton(true);
    while (!song.paused) {
      const t = song.currentTime, page = Math.min(Math.floor(t / PAGE), Math.max(0, Math.ceil(S.y.length / RATE / PAGE) - 1));
      if (page !== S.page) { S.page = page; }
      drawOver(); drawFlow(); await frame();
    }
  };
  song.onpause = () => { songButton(false); drawOver(); };
  song.onended = () => { song.currentTime = 0; showFlow(false); status('Ready'); };
  // The song's swaras are worked out ten seconds at a time, off to the side, a little ahead of the music.
  const PIECE = 10, EDGE = 1, pieces = new Map();
  let worker = null, job = 0;
  const helper = () => {
    if (worker) return worker;
    const code = 'importScripts(' + JSON.stringify(document.querySelector('script[src^="engine.js"]').src) + ');onmessage=(e)=>{const{id,y,sa}=e.data;let segs=[],cents=new Float32Array(0);try{const t=Veena.track(y),c=Veena.filled(t,sa);segs=Veena.markTalam(Veena.segment(t,sa)).map((s)=>({talam:s.talam,far:s.far,start:s.start,end:s.end,name:s.name,reach:[s.m.centre,...s.m.pulls]}));cents=Float32Array.from(c,(v,i)=>isNaN(t.f0[i])?NaN:v)}catch(x){}postMessage({id,segs,cents})}';
    worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    worker.onmessage = (e) => { for (const [k, p] of pieces) if (p.id === e.data.id) {
      const t0 = Math.max(0, k * PIECE - EDGE), a = k * PIECE, b = a + PIECE;
      p.segs = e.data.segs.map((s) => ({ ...s, start: t0 + s.start * DT, end: t0 + s.end * DT })).filter((s) => s.start >= a && s.start < b || k === 0 && s.start < b);
      p.line = []; e.data.cents.forEach((c, i) => { const t = t0 + i * DT; if (t >= a && t < b) p.line.push([t, c]); });
      if (song.paused) drawFlow();
    } };
    return worker;
  };
  function prepare(t) {
    if ([...pieces.values()].some((p) => !p.line)) return;      // one at a time
    const n = Math.ceil(S.y.length / RATE / PIECE), k0 = Math.floor(t / PIECE);
    for (const k of [k0, k0 + 1, k0 - 1, k0 + 2]) if (k >= 0 && k < n && !pieces.has(k)) {
      const id = ++job, y = half(S.y.slice(Math.max(0, k * PIECE - EDGE) * RATE, ((k + 1) * PIECE + EDGE) * RATE));
      pieces.set(k, { id }); helper().postMessage({ id, y, sa: S.sa }, [y.buffer]); return;
    }
  }
  const flow = { lo: null, hi: null, sec: 6, at: 0.4 };
  const showFlow = (on) => { $('flow').hidden = !on; if (on) flow.lo = null; };
  const onScreen = (list, a, sec) => list.flatMap((p) => p.line).filter(([s, c]) => s >= a && s <= a + sec && !isNaN(c));
  function drawFlow() {
    if ($('flow').hidden) return;
    const t = spot(); prepare(t);
    const [g, w, full] = fit($('flow')), h = full - 54, sec = flow.sec / S.zoom, a = t - sec * flow.at, X = (s) => (s - a) / sec * w;
    const near = [...pieces.values()].filter((p) => p.line && p.line.length && p.line[0][0] < a + sec + 4 && p.line[p.line.length - 1][0] > a - 4);
    const hidden = near.flatMap((p) => p.segs).filter(off), segs = near.flatMap((p) => p.segs).filter((s) => !off(s) && s.end > a - 4 && s.start < a + sec + 4).sort((p, q) => p.start - q.start), long = segs.filter((s) => !s.far && s.end - s.start > 0.25), reach = (long.length ? long : segs).flatMap((s) => s.reach);   // brief slips do not set the height
    if (reach.length) {      // ease the height, so the graph does not jump
      let lo = Math.min(...reach) - 200, hi = Math.max(...reach) + 200;
      if (S.zoom > 1) {
        const level = segs.filter((s) => !s.far && s.end > a && s.start < a + sec), seen = onScreen(near, a, sec).filter(([s]) => level.some((q) => s >= q.start && s < q.end)).map((q) => q[1]);
        [lo, hi] = room(seen) || [flow.lo ?? lo, flow.hi ?? hi];
      }
      if (flow.lo === null || song.paused) { flow.lo = lo; flow.hi = hi; } else { flow.lo += (lo - flow.lo) * 0.06; flow.hi += (hi - flow.hi) * 0.06; }
    }
    const Y = (c) => (flow.hi - c) / (flow.hi - flow.lo) * h;
    const used = new Set(reach.map((c) => Math.round(c / 100) * 100)), guides = flow.lo === null ? [] : S.zoom > 1 ? steps(flow.lo, flow.hi) : [...used].sort((p, q) => q - p);
    lines(g, w, guides, used, Y); g.strokeStyle = '#5b2738'; g.beginPath();
    for (const s of segs) { g.moveTo(X(s.start), 0); g.lineTo(X(s.start), h); }
    g.stroke();
    g.strokeStyle = '#a87e8c'; g.lineWidth = S.zoom > 1 ? 8 : 11; g.lineJoin = g.lineCap = 'round'; g.beginPath(); let last = null;
    for (const p of near.sort((x, y) => x.line[0][0] - y.line[0][0])) for (const [s, c] of p.line) {
      if (s < a - 0.2 || s > a + sec + 0.2) continue;
      if (isNaN(c) || hidden.some((q) => s >= q.start && s < q.end) || c < flow.lo || c > flow.hi) { last = null; continue; }
      last === null ? g.moveTo(X(s), Y(c)) : g.lineTo(X(s), Y(c)); last = s;
    }
    g.stroke();
    g.fillStyle = '#fff'; g.fillRect(w * flow.at - 1, 0, 2, h);
    names(g, guides, used, Y);
    g.textAlign = 'center'; let end = -99;
    const now = segs.findLast((s) => s.start <= t && s.end > t);
    for (const s of segs) {
      const x0 = X(s.start), x1 = X(s.end), on = s === now, n = pretty(s.name);
      g.fillStyle = on ? '#ffa53d' : '#5b2738'; g.fillRect(x0 + 1, h, x1 - x0 - 2, 4);
      g.font = on ? '700 26px "Anek Latin",system-ui' : '600 19px "Anek Latin",system-ui';
      const half = g.measureText(n).width / 2, x = (x0 + x1) / 2;
      if (!on && (x - half < end + 4 || (now && s.start < now.start && x + half > (X(now.start) + X(now.end)) / 2 - 24))) continue;
      g.fillStyle = on ? '#ffb866' : '#fff'; g.fillText(n, x, h + 26); end = x + half;
    }
    flow.segs = segs; flow.a = a; flow.shown = sec;
  }
  const audio = new Audio();
  const player = (el, y, rate) => { if (el.src) URL.revokeObjectURL(el.src); el.src = URL.createObjectURL(wav(y, rate)); };
  function useWindow(keepSa) {
    S.from = Math.max(0, Math.min(S.from, S.y.length / RATE - 1)); S.len = Math.max(1, Math.min(30, S.len));
    const y = S.y.slice(Math.round(S.from * RATE), Math.round((S.from + S.len) * RATE));
    $('from').value = S.from.toFixed(1); $('len').value = S.len.toFixed(1);
    S.take = S.live = S.head = null;
    try {
      S.teacher = V.track(half(y));
      if (!keepSa) { S.sa = V.suggestSa(S.teacher); if (!S.mySaSet) S.mySa = S.sa; }
      label();
      status('Ready');
    } catch (e) { S.teacher = null; S.segs = []; status(e.message); }
    player(audio, y, RATE);
    S.page = Math.floor(S.from / PAGE);
    save(); render();
  }
  function label() {
    S.segs = V.markTalam(V.segment(S.teacher, S.sa)); S.cents = V.filled(S.teacher, S.sa); S.a = 0; S.b = S.segs.length - 1;
    height.lo = null; $('sa').value = S.sa.toFixed(1); $('mySa').value = S.mySa.toFixed(1);
  }
  async function open(blob, name, old) {
    stop(); status('Opening…');
    try {
      const b = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
      const y = new Float32Array(b.length);
      for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < y.length; i++) y[i] += d[i] / b.numberOfChannels; }
      S.y = y;
    } catch (e) { status('This file could not be opened. Try mp3, m4a or wav.'); return; }
    S.name = name; $('name').textContent = name; loadSong(blob);
    if (old) { S.from = old.from; S.len = old.len; S.sa = old.sa; S.mySa = old.mySa; S.mySaSet = true; }
    else { S.mySaSet = false; S.len = Math.min(12, S.y.length / RATE); const first = S.y.findIndex((v) => Math.abs(v) > 0.03); S.from = Math.max(0, first / RATE - 0.3); }
    peaks = null; useWindow(!!old);
  }

  // ---- Drawing ----
  let peaks = null;
  const fit = (cv) => {
    const r = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
    cv.width = w * r; cv.height = h * r;
    const g = cv.getContext('2d'); g.scale(r, r);
    return [g, w, h];
  };
  // The track strip shows up to a minute at a time, so the handles stay easy to place on long recordings.
  const PAGE = 60, view = () => { const d = S.y.length / RATE, w = Math.min(PAGE, d); return [Math.min(S.page * PAGE, d - w), w, d]; };
  const clock = (t) => { t = Math.round(t * 10) / 10; return Math.floor(t / 60) + ':' + (t % 60).toFixed(1).padStart(4, '0'); };
  function drawOver() {
    const [g, w, h] = fit($('over'));
    if (!S.y || !w) return;
    const [v0, vw, dur] = view(), key = w + ' ' + v0, X = (t) => Math.max(0, Math.min(1, (t - v0) / vw)) * 100;
    if (!peaks || peaks.key !== key) { const st = vw * RATE / w, o = v0 * RATE; peaks = Array.from({ length: w }, (_, x) => { let m = 0; for (let i = Math.floor(o + x * st); i < o + (x + 1) * st; i += 8) m = Math.max(m, Math.abs(S.y[i] || 0)); return m; }); peaks.key = key; }
    const top = Math.max(...peaks) || 1, a = X(S.from), b = X(S.from + S.len), seen = S.from < v0 + vw && S.from + S.len > v0;
    peaks.forEach((p, x) => { const k = Math.max(1, p / top * (h - 12)), on = seen && x >= a * w / 100 && x <= b * w / 100; g.fillStyle = on ? '#f0cdd6' : '#83405a'; g.fillRect(x, (h - k) / 2, 1, k); });
    $('sel').hidden = !seen; $('sel').style.left = a + '%'; $('sel').style.width = b - a + '%';
    $('g0').hidden = !(S.from >= v0 && S.from < v0 + vw); $('g1').hidden = !(S.from + S.len > v0 && S.from + S.len <= v0 + vw + 0.01);
    $('g0').style.left = a + '%'; $('g1').style.left = b + '%';
    [['g0', S.from], ['g1', S.from + S.len]].forEach(([id, t]) => { const e = $(id); e.setAttribute('aria-valuemin', 0); e.setAttribute('aria-valuemax', dur.toFixed(1)); e.setAttribute('aria-valuenow', t.toFixed(1)); e.setAttribute('aria-valuetext', clock(t)); });
    const t = spot(), going = !song.paused || held !== null, at = (t - v0) / vw;
    $('now').hidden = $('dot').hidden = at < 0 || at > 1.001; $('now').style.left = $('dot').style.left = at * 100 + '%';
    $('dot').setAttribute('aria-valuemin', 0); $('dot').setAttribute('aria-valuemax', dur.toFixed(0)); $('dot').setAttribute('aria-valuenow', t.toFixed(0)); $('dot').setAttribute('aria-valuetext', clock(t));
    $('time').textContent = going ? clock(t).slice(0, -2) + ' of ' + clock(dur).slice(0, -2) : clock(S.from) + ' – ' + clock(S.from + S.len);
    $('back').hidden = $('next').hidden = dur <= PAGE; $('back').disabled = v0 <= 0; $('next').disabled = v0 + vw >= dur - 0.01;
  }
  const span = () => S.segs.length ? [S.segs[0].start * DT, S.segs[S.segs.length - 1].end * DT] : [0, 1];
  // Zoomed in, the height fits what is on screen, with a line for every swara step, so the size of a pull can be read off.
  const room = (cents) => { let lo = Infinity, hi = -Infinity; for (const c of cents) { if (c < lo) lo = c; if (c > hi) hi = c; } if (lo > hi) return null; const gap = Math.max(0, 400 - (hi - lo)) / 2 + 70; return [lo - gap, hi + gap]; };
  const steps = (lo, hi) => { const all = []; for (let c = Math.floor(hi / 100) * 100; c >= lo; c -= 100) all.push(c); return all; };
  // Swara lines and their names. The ones this phrase uses are brighter.
  const lines = (g, w, list, used, Y) => {
    g.lineWidth = 1;
    for (const c of list) { g.strokeStyle = used.has(c) && S.zoom > 1 ? '#8a4a60' : '#5b2738'; g.beginPath(); g.moveTo(0, Y(c)); g.lineTo(w, Y(c)); g.stroke(); }
  };
  const names = (g, list, used, Y) => {
    g.textAlign = 'left'; g.textBaseline = 'middle'; g.font = '600 15px "Anek Latin",system-ui';
    const shown = [];      // used swaras first, then the rest where there is space
    for (const c of [...list.filter((c) => used.has(c)), ...list.filter((c) => !used.has(c))]) {
      const y = Y(c), t = pretty(V.swaraName(c)); if (y < 6 || shown.some((v) => Math.abs(v - y) < 15)) continue; shown.push(y);
      g.fillStyle = '#2b0715cc'; g.fillRect(0, y - 9, g.measureText(t).width + 8, 18); g.fillStyle = used.has(c) ? '#fff' : '#c59aa8'; g.fillText(t, 4, y);
    }
  };
  const height = { lo: null, hi: null, again: 0 };
  function drawChart() {
    const cv = $('chart'), [g, w, h] = fit(cv);
    if (!S.segs.length || !w) return;
    const [t0, t1] = span(), full = $('wide').clientWidth, left = $('scroll').scrollLeft, X = (t) => (t - t0) / (t1 - t0) * full - left;
    const seen = S.segs.filter((s) => !off(s)), level = seen.filter((s) => !s.far), inside = (level.length ? level : S.segs).flatMap((s) => [s.m.centre, ...s.m.pulls]);   // not brief tracking slips
    let lo = inside.reduce((a, b) => Math.min(a, b)) - 200, hi = inside.reduce((a, b) => Math.max(a, b)) + 200;
    if (S.zoom > 1) {
      const a = (t0 + left / full * (t1 - t0)) / DT, b = a + w / full * (t1 - t0) / DT, near = [];
      for (const s of level) for (let i = Math.max(s.start, Math.floor(a)); i < Math.min(s.end, b); i++) if (!isNaN(S.teacher.f0[i])) near.push(S.cents[i]);
      [lo, hi] = room(near) || [height.lo ?? lo, height.hi ?? hi];
    }
    if (height.lo === null) { height.lo = lo; height.hi = hi; }
    height.lo += (lo - height.lo) * 0.25; height.hi += (hi - height.hi) * 0.25;
    if (Math.abs(lo - height.lo) + Math.abs(hi - height.hi) > 4) { cancelAnimationFrame(height.again); height.again = requestAnimationFrame(drawChart); } else { height.lo = lo; height.hi = hi; }
    lo = height.lo; hi = height.hi;
    const Y = (c) => Math.max(3, Math.min(h - 3, (hi - c) / (hi - lo) * h));
    const chosen = S.a > 0 || S.b < S.segs.length - 1;
    if (chosen) { g.fillStyle = '#4b1a2c'; const x = X(S.segs[S.a].start * DT); g.fillRect(x, 0, X(S.segs[S.b].end * DT) - x, h); }
    // One guide line for each swara the teacher holds or reaches.
    const used = new Set((level.length ? level : S.segs).flatMap((s) => [s.m.centre, ...s.m.pulls]).map((c) => Math.round(c / 100) * 100));
    const guides = S.zoom > 1 ? steps(lo, hi) : [...used].sort((a, b) => b - a);
    lines(g, w, guides, used, Y); g.strokeStyle = '#5b2738';
    for (const s of seen) { const x = X(s.start * DT); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    const line = (pts, color, width, dash = []) => {
      g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.lineJoin = g.lineCap = 'round'; g.beginPath();
      let on = false;
      for (const p of pts) { if (!p) { on = false; continue; } const x = X(p[0]), y = Y(p[1]); on ? g.lineTo(x, y) : g.moveTo(x, y); on = true; }
      g.stroke(); g.setLineDash([]);
    };
    const pts = [];
    for (let i = S.segs[0].start; i < S.segs[S.segs.length - 1].end; i++) pts.push(isNaN(S.teacher.f0[i]) || S.cents[i] < lo || S.cents[i] > hi ? null : [i * DT, S.cents[i]]);
    for (const s of S.segs) if (off(s)) pts.fill(null, s.start - S.segs[0].start, s.end - S.segs[0].start);
    line(pts, '#8d6573', S.zoom > 1 ? 8 : 11);
    if (shownTake() && !S.live) S.take.lines.forEach((l) => line(l.pts, l.ok ? '#7ddcff' : '#ffa53d', 4, l.ok ? [] : [9, 7]));
    if (S.live) {
      const near = (i, ok) => S.live[i] && (S.live[i][2] === ok || (S.live[i + 1] && S.live[i + 1][2] === ok));
      line(S.live.map((p, i) => (near(i, false) ? p : null)), '#ffa53d', 4, [9, 7]);
      line(S.live.map((p, i) => (near(i, true) ? p : null)), '#7ddcff', 4);
    }
    if (S.head !== null) { g.fillStyle = '#fff'; g.fillRect(X(S.head) - 1, 0, 2, h); }
    names(g, guides, used, Y);
  }
  // The last try, except while a new one is running.
  const shownTake = () => (S.phase === 'teacher' || S.phase === 'you' ? null : S.take);
  const SHORT = { missed: 'Missed', wrong_swara: 'Wrong', off_pitch: 'Off pitch', gamaka_missing: 'Missing', gamaka_count: 'Count', gamaka_shallow: 'Short pull', gamaka_wide: 'Over-pull', gamaka_added: 'Extra pull', too_short: 'Short', too_long: 'Long', extra: 'Extra', unclear: 'Unclear' };
  function render() {
    $('wide').style.width = S.segs.length ? Math.max($('scroll').clientWidth, (span()[1] - span()[0]) * 90, S.segs.length * 44) * S.zoom + 'px' : '100%';
    $('chart').style.width = $('scroll').clientWidth + 'px';      // only what is on screen, however long the phrase
    drawOver(); drawChart();
    const [t0, t1] = span(), box = $('names'), keep = document.activeElement?.dataset?.i;
    box.replaceChildren(...S.segs.map((s, i) => {
      const b = document.createElement('button'), r = shownTake()?.results[i], bad = r && r.issues.length;
      b.hidden = off(s); b.dataset.i = i; b.style.left = (s.start * DT - t0) / (t1 - t0) * 100 + '%'; b.style.width = (s.end - s.start) * DT / (t1 - t0) * 100 + '%';
      b.className = (r ? (bad ? 'bad ' : 'ok ') : '') + (i >= S.a && i <= S.b && (S.a > 0 || S.b < S.segs.length - 1) ? 'sel' : '');
      b.append(pretty(s.name));
      if (bad && (s.end - s.start) * DT / (t1 - t0) * $('wide').clientWidth > 58) { const m = document.createElement('small'); m.textContent = SHORT[r.issues[0][0]]; b.append(m); }
      b.onclick = () => pick(i);
      return b;
    }));
    if (keep !== undefined) box.children[keep]?.focus({ preventScroll: true });
    const part = S.segs.length && (S.a > 0 || S.b < S.segs.length - 1), first = part ? pretty(S.segs[S.a].name) : '', last = part ? pretty(S.segs[S.b].name) : '';
    $('all').hidden = !part; $('all').textContent = (S.a === S.b ? first : first + ' to ' + last) + '  ✕'; $('all').setAttribute('aria-label', 'Back to the whole phrase');
    $('setSa').hidden = !(part && S.a === S.b); $('setSa').setAttribute('aria-label', 'Make ' + first + ' the Sa');
    $('hearMe').disabled = !S.take; $('go').disabled = $('hearT').disabled = !S.segs.length;
    const list = shownTake() ? S.take.results.map((r, i) => ({ r, i })).filter((x) => x.r) : [], bad = list.filter((x) => x.r.issues.length);
    $('hint').hidden = !!list.length;
    $('score').textContent = !list.length ? '' : S.take.same ? list.length - bad.length + ' of ' + list.length + ' right' : 'Very different. Check My Sa.';
    const shown = S.allNotes ? bad : bad.slice(0, 4);
    $('notes').replaceChildren(...shown.map(({ r, i }) => note(i, r)));
    $('more').hidden = shown.length === bad.length; $('more').textContent = 'Show all ' + bad.length;
  }
  // One mistake per row: the swara, what happened, and a tap to practise it.
  function note(i, r) {
    const el = (t, text) => { const e = document.createElement(t); if (text) e.textContent = text; return e; };
    const row = el('li'), b = el('button'), text = el('span');
    const lines = r.issues.flatMap((x) => x[1].split('; '));
    text.append(...lines.slice(0, 2).map((t) => el('span', pretty(t[0].toUpperCase() + t.slice(1)))));
    if (lines.length > 2) text.append(el('span', '+' + (lines.length - 2) + ' more'));
    b.append(el('b', pretty(S.segs[i].name)), text, el('span', '›'));
    b.onclick = () => { if (S.phase) { stop(); status('Ready'); } S.a = S.b = i; render(); show(i); };
    row.append(b);
    return row;
  }
  const show = (i) => { const [t0, t1] = span(), s = $('scroll'); s.scrollLeft = (S.segs[i].start * DT - t0) / (t1 - t0) * $('wide').clientWidth - s.clientWidth / 3; scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  // Tap one swara, then another, to choose everything between them.
  function pick(i) {
    if (S.phase) stop();
    if (S.a === S.b && i !== S.a && S.segs.length > 1) { const o = S.a; S.a = Math.min(o, i); S.b = Math.max(o, i); } else { S.a = S.b = i; }
    render();
  }

  // ---- Microphone ----
  let mic = null;
  async function getMic() {
    if (mic && mic.stream.active) { await mic.ctx.resume(); return mic; }
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('No microphone here. Open this page in a browser.');
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); }
    catch (e) { throw new Error(e.name === 'NotFoundError' ? 'No microphone found.' : 'Microphone blocked. Allow it, or open this page in a browser.'); }
    const ctx = new AudioContext(), node = ctx.createScriptProcessor(1024, 2, 1), both = ctx.createChannelMerger(2), guide = new Audio(), step = ctx.sampleRate / V.SR;
    mic = { stream, ctx, guide, on: false, y: new Float32Array(V.SR * 90), played: new Float32Array(V.SR * 90), n: 0, raw: [], pos: 0 };
    node.onaudioprocess = (e) => {
      if (!mic?.on) return;
      const d = e.inputBuffer.getChannelData(0).slice(), q = e.inputBuffer.getChannelData(1);
      mic.raw.push(d);
      while (mic.pos < d.length && mic.n < mic.y.length) {       // average down to 16 kHz
        const i = Math.floor(mic.pos), end = Math.min(d.length, Math.max(i + 1, Math.floor(mic.pos + step)));
        let s = 0, u = 0; for (let k = i; k < end; k++) { s += d[k]; u += q[k]; }
        mic.played[mic.n] = u / (end - i); mic.y[mic.n++] = s / (end - i); mic.pos += step;
      }
      mic.pos -= d.length;
    };
    ctx.createMediaStreamSource(stream).connect(both, 0, 0); both.connect(node); node.connect(ctx.destination);
    const out = ctx.createMediaElementSource(guide); out.connect(ctx.destination); out.connect(both, 0, 1);   // the teacher, when playing along
    await ctx.resume();
    return mic;
  }
  const listen = () => { mic.n = 0; mic.raw = []; mic.pos = 0; mic.on = true; };
  const closeMic = () => { if (mic) { mic.on = false; mic.guide.pause(); mic.stream.getTracks().forEach((t) => t.stop()); mic.ctx.close(); mic = null; } };
  // Is the teacher coming back in through the speaker? Then a match would mean nothing.
  const HEADPHONES = 'The microphone hears the teacher. Use headphones.';
  const speaker = () => { const s = V.speakerShare(mic.y.slice(0, mic.n), mic.played.slice(0, mic.n)); s.much = s.heard && s(0, mic.n) > 0.15; return s; };
  // Newly heard frames, as pitches in Hz (NaN when quiet or unclear).
  function* heard(from) {
    for (let f = from; f * V.HOP + 400 < mic.n; f++) {
      let s = 0; const c = f * V.HOP;
      for (let i = Math.max(0, c - 128); i < c + 128; i++) s += mic.y[i] ** 2;
      yield Math.sqrt(s / 256) > 0.003 ? V.pitchNow(mic.y, c) : NaN;
    }
  }

  // ---- Practice ----
  // Keep the graph moving with the music, and light up the swara being played.
  function follow(t) {
    S.head = t;
    if (t !== null) { const s = $('scroll'); s.scrollLeft = (t - span()[0]) / (span()[1] - span()[0]) * $('wide').clientWidth - s.clientWidth * 0.4; }
    const i = t === null ? -1 : S.segs.findIndex((s) => t >= s.start * DT && t < s.end * DT);
    [...$('names').children].forEach((b, k) => b.classList.toggle('now', k === i));
    drawChart();
  }
  const speed = () => S.speed / 100, along = () => $('along').getAttribute('aria-pressed') === 'true', looping = () => $('loop').getAttribute('aria-pressed') === 'true';
  // Rough live guide. Find how early or late the last moments are overall, then judge this pitch at that timing.
  const recent = [];
  const matches = (t, cents) => {
    const i = Math.round(t / DT), first = S.segs[S.a].start, last = S.segs[S.b].end - 1, room = 60 * +$('strict').value;
    const want = (k) => S.cents[Math.max(first, Math.min(last, k))];
    recent.push([i, cents]); if (recent.length > 120) recent.shift();
    let best = Infinity, late = 0;
    for (let d = -15; d <= 50; d++) {
      let cost = Math.abs(d) * 0.3;
      for (let n = recent.length - 1; n >= 0; n -= 3) cost += Math.min(200, Math.abs(want(recent[n][0] - d) - recent[n][1])) / 20;
      if (cost < best) { best = cost; late = d; }
    }
    for (let k = -4; k <= 4; k++) if (Math.abs(want(i - late + k) - cents) <= room) return true;
    return false;
  };
  // Three clicks, so both can start together.
  async function countIn(run) {
    for (let n = 3; n > 0 && run === S.run; n--) {
      status(String(n));
      const o = mic.ctx.createOscillator(), g = mic.ctx.createGain(), t = mic.ctx.currentTime;
      o.frequency.value = 1000; g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      o.connect(g).connect(mic.ctx.destination); o.start(t); o.stop(t + 0.07);
      await wait(700);
    }
  }
  const frame = () => new Promise((r) => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); r(); }); });
  function stop() { showFlow(false); S.run++; S.phase = ''; audio.pause(); mine.pause(); pauseSong(); closeMic(); S.live = S.head = null; $('go').textContent = 'Start'; }
  const mine = new Audio();
  async function play(el, t0, t1, rate, run, each) {
    el.pause(); el.preservesPitch = true; el.playbackRate = rate; el.currentTime = t0;
    await el.play();
    while (run === S.run && !el.ended && el.currentTime < t1) { each(el.currentTime); await frame(); }
    el.pause();
  }
  async function cycle() {
    const run = ++S.run, alive = () => run === S.run;
    audio.pause(); mine.pause(); pauseSong();
    $('go').textContent = 'Stop'; S.phase = 'wait'; status('Allow the microphone');
    try { await getMic(); } catch (e) { if (alive()) { stop(); status(e.message); } return; }
    let n = 0;
    try {
      while (alive()) {
        n++;
        const t0 = S.segs[S.a].start * DT, t1 = S.segs[S.b].end * DT, together = along(), rate = speed(), want = (t1 - t0) / rate;
        let done = 0, start = -1, lastHeard = 0, voiced = 0, over = false, check = 4, echo = null;
        const teacherOnly = () => { stop(); S.take = null; render(); status(HEADPHONES); };
        const pull = () => {
          for (const f of heard(done)) {
            if (!isNaN(f)) { if (start < 0) start = done; lastHeard = done; voiced++; }
            if (together || start >= 0) { const t = t0 + (done - (together ? 0 : start)) * DT * rate; const c = 1200 * Math.log2(f / S.mySa); S.live.push(isNaN(f) || t > t1 ? null : [t, c, matches(t, c)]); }
            done++;
          }
        };
        const show = follow;
        if (together) {
          S.phase = 'you'; render(); mic.guide.src = audio.src; await countIn(run); if (!alive()) return;
          status('Together, try ' + n); S.live = []; recent.length = 0; listen();
          const live = S.live; if (n === 1) S.live = [];   // no colours until the first check has passed
          await play(mic.guide, t0, t1, rate, run, (t) => {
            const now = S.live; S.live = live; pull(); S.live = now;
            if (done * DT > check) { check = Infinity; if (start >= 0 && speaker().much) { teacherOnly(); return; } S.live = live; }
            show(t);
          });
          if (!alive()) return;
          await wait(400); if (!alive()) return; pull(); status('Checking…'); await frame(); if (!alive()) return;
          echo = speaker(); if (start >= 0 && echo.much) { teacherOnly(); return; }
        } else {
          S.phase = 'teacher'; status('Teacher'); S.live = null; render();
          await play(audio, t0, t1, rate, run, show);
          if (!alive()) return;
          await wait(250); if (!alive()) return;
          S.phase = 'you'; status('Your turn, try ' + n); $('go').textContent = 'Done'; S.live = []; recent.length = 0; listen(); S.finish = false;
          const began = performance.now();
          while (alive() && !over) {
            await frame(); if (!alive()) return; pull();
            const t = start < 0 ? 0 : (done - start) * DT, quiet = (done - lastHeard) * DT;
            show(Math.min(t1, t0 + t * rate));
            over = S.finish || (start < 0 ? performance.now() - began > 12000 : (quiet > 1 && t > 0.8 * want) || quiet > 4 || t > 1.5 * want + 1.5);
          }
          if (!alive()) return;
        }
        mic.on = false; $('go').textContent = 'Stop'; S.live = S.head = null;
        if (start < 0 || voiced < Math.min(20, 0.2 * want / DT)) { stop(); S.take = null; render(); status('Nothing heard'); return; }
        S.phase = 'wait'; const good = grade(echo);
        if (good) { stop(); render(); status('Matched, try ' + n); return; }
        render(); status('Try ' + n);
        if (!looping()) { stop(); render(); status('Try ' + n); return; }
        S.phase = 'wait'; await wait(2200);
      }
    } catch (e) { if (alive()) { stop(); render(); status('Something went wrong: ' + e.message); } }
  }
  function grade(echo) {
    const y = mic.y.slice(0, mic.n), raw = new Float32Array(mic.raw.reduce((n, d) => n + d.length, 0));
    let o = 0; for (const d of mic.raw) { raw.set(d, o); o += d.length; }
    player(mine, raw, mic.ctx.sampleRate);
    const all = S.segs.map(() => null);
    try {
      const st = V.track(y), segs = S.segs.slice(S.a, S.b + 1), r = V.compare(S.teacher, S.sa, st, S.mySa, { segments: segs, k: +$('strict').value });
      const lines = [];
      r.results.forEach((x, i) => {
        if (echo?.heard && x.span && echo(x.span[0] * V.HOP, x.span[1] * V.HOP) > 0.3) { x.issues = [['missed', 'not heard']]; }
        if (off(segs[i])) return;
        if (S.noTalam) x.issues = x.issues.filter((q) => q[0] !== 'extra' || !/^extra \.*S'*$/.test(q[1]));      // the student's own talam strings
        all[S.a + i] = x;
        if (!x.span) return;
        const pts = [];
        for (let f = x.span[0]; f < x.span[1]; f++) { const w = r.warp[f - r.studentStart]; pts.push(isNaN(st.f0[f]) || w === undefined ? null : [(r.teacherStart + w) * DT, r.cents[f]]); }
        lines.push({ ok: !x.issues.length, pts });
      });
      S.allNotes = false; S.take = { results: all, lines, a: S.a, b: S.b, same: r.samePhrase };
      return all.every((x) => !x || !x.issues.length);
    } catch (e) {
      S.segs.forEach((_, i) => { if (i >= S.a && i <= S.b && !off(S.segs[i])) all[i] = { issues: [['unclear', 'not clear enough to judge']] }; });
      S.take = { results: all, lines: [], a: S.a, b: S.b, same: true };
      return false;
    }
  }
  const hear = async (el, t0, t1, rate) => { stop(); const run = S.run; render(); try { await play(el, t0, t1, rate, run, (t) => { if (el === audio) follow(t); }); } catch (e) { status('Sound could not play.'); } if (run === S.run) { S.head = null; follow(null); } };

  // ---- Controls ----
  $('go').onclick = () => { if (S.phase === 'you' && !along()) S.finish = true; else if (S.phase) { stop(); render(); status('Ready'); } else cycle(); };
  $('hearT').onclick = () => hear(audio, S.segs[S.a].start * DT, S.segs[S.b].end * DT, speed());
  // Play the part of the last try that belongs to the chosen swaras.
  $('hearMe').onclick = () => { const s = S.take.results.slice(S.a, S.b + 1).filter((r) => r?.span).map((r) => r.span); if (s.length) hear(mine, s[0][0] * DT, s[s.length - 1][1] * DT, 1); };
  $('all').onclick = () => { if (S.phase) stop(); S.a = 0; S.b = S.segs.length - 1; render(); };
  // From 50% to 100% in steps of 10. A change during practice applies from the next playing.
  const setSpeed = (v) => { setTimeout(() => { song.playbackRate = speed(); }); S.speed = Math.max(50, Math.min(100, v)) || 100; $('rate').textContent = S.speed + '%'; $('slower').disabled = S.speed === 50; $('faster').disabled = S.speed === 100; };
  $('slower').onclick = () => { setSpeed(S.speed - 10); save(); }; $('faster').onclick = () => { setSpeed(S.speed + 10); save(); };
  setSpeed(saved().speed);
  const setTalam = (on) => { S.noTalam = on; $('talam').setAttribute('aria-pressed', on); $('talam').textContent = on ? 'On' : 'Off'; };
  setTalam(saved().noTalam !== false);
  $('talam').onclick = () => { setTalam(!S.noTalam); S.take = null; save(); render(); drawFlow(); };
  $('more').onclick = () => { S.allNotes = true; render(); };
  $('loop').onclick = () => { const on = !looping(); $('loop').setAttribute('aria-pressed', on); };
  const mode = (on) => { if (S.phase) { stop(); render(); } $('along').setAttribute('aria-pressed', on); $('turns').setAttribute('aria-pressed', !on); status(on ? 'Use headphones' : 'Ready'); };
  $('along').onclick = () => mode(true); $('turns').onclick = () => mode(false);
  const sheet = $('sheet');
  $('gear').onclick = () => { if (S.phase) { stop(); status('Ready'); } sheet.showModal(); render(); };
  $('close').onclick = () => sheet.close();
  sheet.onclick = (e) => { if (e.target === sheet) sheet.close(); };
  // Every uploaded song is kept in this browser, with its own Sa and portion.
  const KEY = 'song:', isSong = (k) => typeof k === 'string' && k.startsWith(KEY);
  $('file').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return; e.target.value = '';
    const before = S.y; await open(f, f.name); if (S.y === before) return;
    navigator.storage?.persist?.().catch(() => {});
    if (await store('readwrite', (s) => s.put(f, KEY + f.name)) === null) status('Opened, but not saved. Storage may be full.');
    if (S.segs.length) { sheet.showModal(); render(); }
  };
  const list = $('songs');
  const openSong = async (name) => {
    list.close();
    const f = await store('readonly', (s) => s.get(KEY + name)); if (f) await open(f, name, songs()[name]);
  };
  async function listSongs() {
    const names = ((await store('readonly', (s) => s.getAllKeys())) || []).filter(isSong).map((k) => k.slice(KEY.length)).sort((a, b) => a.localeCompare(b));
    const row = (name, go, remove) => {
      const li = document.createElement('li'), b = document.createElement('button'); b.textContent = name.replace(/\.[a-z0-9]{2,4}$/i, ''); b.onclick = go;
      if (name === S.name) b.setAttribute('aria-current', 'true');
      li.append(b);
      if (remove) { const x = document.createElement('button'); x.className = 'x'; x.textContent = '✕'; x.setAttribute('aria-label', 'Remove ' + name); x.onclick = () => { if (x.textContent === 'Remove') remove(); else x.textContent = 'Remove'; }; li.append(x); }
      return li;
    };
    $('song-list').replaceChildren(...names.map((n) => row(n, () => openSong(n), async () => {
      await store('readwrite', (s) => s.delete(KEY + n)); const all = songs(); delete all[n]; try { localStorage.setItem('veena-songs', JSON.stringify(all)); } catch (e) {}
      if (n === S.name) await openSample(); listSongs();
    })), row('Sample', () => { list.close(); openSample(); }));
  }
  $('name').onclick = async () => { if (S.phase) { stop(); render(); status('Ready'); } await listSongs(); list.showModal(); };
  $('songs-close').onclick = () => list.close();
  list.onclick = (e) => { if (e.target === list) list.close(); };
  const moved = () => { stop(); S.from = +$('from').value || 0; S.len = +$('len').value || 12; useWindow(true); };
  $('from').onchange = moved; $('len').onchange = moved;
  const setSa = (hz) => { if (!(hz >= 50 && hz <= 600) || !S.teacher) return; stop(); S.sa = hz; pieces.clear(); if (!S.mySaSet) S.mySa = hz; S.take = null; label(); save(); render(); status('Ready'); };
  $('sa').onchange = () => setSa(+$('sa').value);
  $('setSa').onclick = () => { const c = S.segs[S.a].m.centre; let hz = S.sa * 2 ** (c / 1200); while (hz > 260) hz /= 2; while (hz < 90) hz *= 2; setSa(hz); };
  $('mySa').onchange = () => { const v = +$('mySa').value; if (v >= 50 && v <= 600) { S.mySa = v; S.mySaSet = true; save(); } };
  $('findSa').onclick = async () => {
    sheet.close(); stop(); const run = S.run; S.phase = 'wait'; $('go').textContent = 'Stop'; status('Pluck your Sa');
    try {
      await getMic(); if (run !== S.run) return; listen();
      const f = []; let done = 0;
      for (let i = 0; i < 80 && f.length < 80; i++) { await wait(100); if (run !== S.run) return; for (const x of heard(done)) { done++; if (!isNaN(x)) f.push(x); } }
      stop(); render();
      if (f.length < 40) { status('Sa was not clear. Try again.'); return; }
      let hz = V.median(f); while (hz > S.sa * Math.SQRT2) hz /= 2; while (hz < S.sa / Math.SQRT2) hz *= 2;
      S.mySa = hz; S.mySaSet = true; $('mySa').value = hz.toFixed(1); save(); status('Your Sa is ' + hz.toFixed(1) + ' Hz');
    } catch (e) { if (run === S.run) { stop(); status(e.message); } }
  };
  $('chart').onclick = (e) => { const r = $('chart').getBoundingClientRect(), [t0, t1] = span(), t = t0 + (e.clientX - r.left + $('scroll').scrollLeft) / $('wide').clientWidth * (t1 - t0), i = S.segs.findIndex((s) => t < s.end * DT); if (i >= 0 && !off(S.segs[i])) pick(i); };
  $('scroll').onscroll = drawChart;
  // Zoom with − and +, by pinching, or with a trackpad. The place under the fingers stays put.
  const zoom = (z, x) => {
    z = Math.max(1, Math.min(8, z)); if (z === S.zoom) return;
    const s = $('scroll'), at = (s.scrollLeft + x) / $('wide').clientWidth;
    S.zoom = z; render(); s.scrollLeft = at * $('wide').clientWidth - x; drawChart(); drawFlow();
    $('out').disabled = z === 1; $('in').disabled = z === 8;
  };
  const middle = () => { const w = $('scroll').clientWidth; if (S.a === 0 && S.b === S.segs.length - 1) return w / 2; const [t0, t1] = span(), x = ((S.segs[S.a].start + S.segs[S.b].end) / 2 * DT - t0) / (t1 - t0) * $('wide').clientWidth - $('scroll').scrollLeft; return x > 0 && x < w ? x : w / 2; };
  $('in').onclick = () => zoom(S.zoom * 1.6 > 7 ? 8 : S.zoom * 1.6, middle()); $('out').onclick = () => zoom(S.zoom / 1.6 < 1.1 ? 1 : S.zoom / 1.6, middle());
  let pinch = null;
  const fingers = (e) => { const [p, q] = e.touches; return { gap: Math.max(20, Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY)), x: (p.clientX + q.clientX) / 2 - $('view').getBoundingClientRect().left }; };
  $('view').addEventListener('touchstart', (e) => { if (e.touches.length === 2) { e.preventDefault(); pinch = { ...fingers(e), zoom: S.zoom }; } }, { passive: false });
  $('view').addEventListener('touchmove', (e) => { if (!pinch || e.touches.length !== 2) return; e.preventDefault(); const f = fingers(e); zoom(pinch.zoom * f.gap / pinch.gap, f.x); }, { passive: false });
  $('view').addEventListener('touchend', () => { pinch = null; });
  $('view').addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); zoom(S.zoom * Math.exp(-e.deltaY / 150), e.clientX - $('view').getBoundingClientRect().left); }, { passive: false });
  // Drag either handle, drag the middle to move the portion, or tap elsewhere to bring it there.
  let grab = null;
  const seconds = (e) => { const r = $('over').getBoundingClientRect(), [v0, vw] = view(); return v0 + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * vw; };
  const portion = (a, b, held) => {
    const d = S.y.length / RATE;
    if (held === 'g0') { a = Math.max(0, Math.min(a, b - 1)); b = Math.min(b, a + 30); }
    else if (held === 'g1') { b = Math.min(d, Math.max(b, a + 1)); a = Math.max(a, b - 30); }
    else { const n = b - a; a = Math.max(0, Math.min(d - n, a)); b = a + n; }
    S.from = a; S.len = b - a; drawOver();
  };
  $('strip').onpointerdown = (e) => {
    if (!S.y || e.button) return;
    stop(); status('');
    const t = seconds(e), held = e.target.id === 'g0' || e.target.id === 'g1' ? e.target.id : 'sel';
    if (e.target.id === 'over') portion(t - S.len / 2, t + S.len / 2);
    grab = { held, t, a: S.from, b: S.from + S.len }; $('strip').setPointerCapture(e.pointerId);
  };
  $('strip').onpointermove = (e) => { if (!grab) return; const by = seconds(e) - grab.t; portion(grab.a + (grab.held === 'g1' ? 0 : by), grab.b + (grab.held === 'g0' ? 0 : by), grab.held); };
  $('strip').onpointerup = $('strip').onpointercancel = () => { if (!grab) return; grab = null; song.currentTime = S.from; useWindow(true); };
  for (const id of ['g0', 'g1']) $(id).onkeydown = (e) => {
    const by = { ArrowLeft: -0.5, ArrowDown: -0.5, ArrowRight: 0.5, ArrowUp: 0.5 }[e.key]; if (!by) return;
    e.preventDefault(); stop(); portion(S.from + (id === 'g0' ? by : 0), S.from + S.len + (id === 'g1' ? by : 0), id); useWindow(true);
  };
  // Drag the white dot, or tap beside it, to go to any place in the song. The chosen portion stays as it is.
  const goTo = (t) => {
    const d = S.y.length / RATE; t = Math.max(0, Math.min(d - 0.05, t));
    if (S.phase || $('flow').hidden) { const was = !song.paused; stop(); render(); if (was) song.play().catch(() => {}); showFlow(true); status('Whole song'); }
    return t;
  };
  let resume = false, finger = null, turning = 0;
  const place = (e) => { const r = $('seek').getBoundingClientRect(), [v0, vw] = view(); return v0 + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * vw; };
  const look = () => { drawOver(); drawFlow(); };
  $('seek').onpointerdown = (e) => {
    if (!S.y || e.button) return;
    resume = !song.paused; song.pause(); finger = e; held = goTo(place(e)); $('seek').setPointerCapture(e.pointerId); look();
    // Held against either end, a long song moves on to the next minute.
    turning = setInterval(() => {
      const r = $('seek').getBoundingClientRect(), last = Math.max(0, Math.ceil(S.y.length / RATE / PAGE) - 1), to = S.page + (finger.clientX >= r.right - 2 ? 1 : finger.clientX <= r.left + 2 ? -1 : 0);
      if (to !== S.page && to >= 0 && to <= last) { S.page = to; held = goTo(place(finger)); look(); }
    }, 700);
  };
  $('seek').onpointermove = (e) => { if (held === null) return; finger = e; held = goTo(place(e)); look(); };
  $('seek').onpointerup = $('seek').onpointercancel = () => {
    if (held === null) return;
    clearInterval(turning); song.currentTime = held; held = null; look();
    if (resume) { song.preservesPitch = true; song.playbackRate = speed(); song.play().catch(() => {}); }
  };
  $('dot').onkeydown = (e) => {
    const by = { ArrowLeft: -2, ArrowDown: -2, ArrowRight: 2, ArrowUp: 2, PageDown: -30, PageUp: 30 }[e.key]; if (!by) return;
    e.preventDefault(); const t = goTo(song.currentTime + by); song.currentTime = t; S.page = Math.min(Math.floor(t / PAGE), Math.ceil(S.y.length / RATE / PAGE) - 1); look();
  };
  const turn = (by) => {
    if (!song.paused) { song.currentTime = Math.max(0, Math.min(S.y.length / RATE - 0.05, (S.page + by) * PAGE)); return; }      // while playing, skip a minute
    S.page = Math.max(0, Math.min(Math.ceil(S.y.length / RATE / PAGE) - 1, S.page + by)); drawOver(); };
  songButton(false);
  $('song').onclick = async () => {
    if (!song.paused) { song.pause(); return; }
    if (S.phase) { stop(); render(); status('Ready'); } else stop();
    song.preservesPitch = true; song.playbackRate = speed();
    showFlow(true); status(S.name === 'Sample' ? 'Sample' : 'Whole song');
    try { await song.play(); } catch (e) { if (e.name !== 'AbortError') status('Sound could not play.'); }
  };
  // Tap a moving swara to practise from there.
  $('flow').onclick = (e) => {
    const r = $('flow').getBoundingClientRect(), t = flow.a + (e.clientX - r.left) / r.width * flow.shown, s = (flow.segs || []).findLast((x) => x.start <= t);
    if (!s) return;
    song.pause();
    const len = Math.min(S.len, 10), from = Math.max(0, Math.min(S.y.length / RATE - len, s.start - 0.1)); stop(); S.from = from; S.len = len; song.currentTime = from; useWindow(true);
  };
  $('back').onclick = () => turn(-1); $('next').onclick = () => turn(1);
  const ro = new ResizeObserver(() => render()); ro.observe($('scroll'));

  // ---- Start ----
  // sample.mp3 beside the page, else a synthesized phrase.
  async function openSample() {
    stop(); const o = songs().Sample;
    try {
      const r = await fetch('sample.mp3');
      if (r.ok) { const before = S.y; await open(await r.blob(), 'Sample', o || { from: 0, len: 10, sa: 156.5, mySa: saved().mySa || 156.5 }); if (S.y !== before) return; }
    } catch (e) {}
    S.y = sample(); loadSong(wav(S.y, RATE)); S.name = 'Sample'; $('name').textContent = 'Sample'; peaks = null; S.from = 0; S.len = S.y.length / RATE; S.sa = S.mySa = 146.8; useWindow(true);
  }
  // Phones keep an old copy of the page open. When the app comes back to the front, move to the newest version.
  const VERSION = /v=(\w+)/, mineIs = VERSION.exec(document.querySelector('script[src^="app.js"]').src)?.[1];
  async function update() {
    if (!mineIs || document.hidden) return;
    try {
      const page = location.pathname, r = await fetch(page, { cache: 'reload' }), v = r.ok && VERSION.exec(await r.text())?.[1];
      if (!v || v === mineIs || sessionStorage.getItem('veena-version') === v) return;
      const idle = () => !S.phase && audio.paused && mine.paused && song.paused && !grab && !document.querySelector('dialog[open]');
      while (!idle()) await wait(2000);
      sessionStorage.setItem('veena-version', v); location.reload();
    } catch (e) {}      // offline: carry on with this one
  }
  document.addEventListener('visibilitychange', update); setTimeout(update, 1500);
  // Open the last song used here.
  (async () => {
    status('Opening…');
    const o = saved(), old = await store('readonly', (s) => s.get('clip'));
    if (old) {   // from before there was a list of songs
      const name = old.name || 'Clip', kept = await store('readwrite', (s) => s.put(old, KEY + name));
      if (kept !== null) await store('readwrite', (s) => s.delete('clip'));
    }
    const f = o.name ? await store('readonly', (s) => s.get(KEY + o.name)) : null;
    if (S.y) return;
    if (f) { await open(f, o.name, songs()[o.name] || o); if (S.y) return; }
    await openSample();
  })();
}
