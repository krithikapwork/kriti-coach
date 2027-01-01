// The comparison engine, in plain JavaScript so it can run in the page.
// It mirrors analysis/*.py; tests/test_live_engine.py checks that the two agree.
(function (root) {
  const SR = 16000, HOP = 160, DT = HOP / SR;
  const SWARAS = ['S', 'R1', 'R2', 'G2', 'G3', 'M1', 'M2', 'P', 'D1', 'D2', 'N2', 'N3'];
  const CFG = {
    fmin: 60, fmax: 1100, silenceDb: -45, marginDb: 10, pluckDb: 6, pluckLoudDb: 1.5, oddDb: -18,
    plateau: 45, plateauMin: 12, newSwara: 80, minSeg: 8,
    offPitch: 35, wrong: 75, gamakaMin: 50, turn: 35, reach: 60, shallow: 0.6, wide: 1.6, pullTol: 0.3,
    missed: 0.35, short: 0.65, long: 1.5, minTiming: 0.08, minVoiced: 0.5, maxPitchCost: 1.5, stretch: 0.8, different: 0.6
  };

  const median = (a) => {
    const b = Array.from(a).sort((x, y) => x - y), n = b.length;
    return n ? (n % 2 ? b[n >> 1] : (b[n / 2 - 1] + b[n / 2]) / 2) : NaN;
  };
  const percentile = (a, p) => {
    const b = Array.from(a).sort((x, y) => x - y), k = (b.length - 1) * p / 100, i = Math.floor(k);
    return b[i] + (b[Math.min(i + 1, b.length - 1)] - b[i]) * (k - i);
  };
  const minOf = (a) => a.reduce((x, y) => Math.min(x, y), Infinity);
  const maxOf = (a) => a.reduce((x, y) => Math.max(x, y), -Infinity);

  // Power spectra, one Float32Array per frame, centred on each hop.
  function spectra(y, size, frames) {
    const half = size / 2, bits = Math.log2(size), rev = new Uint16Array(size), out = [];
    const win = new Float32Array(size), cos = new Float32Array(half), sin = new Float32Array(half);
    for (let i = 0; i < size; i++) {
      win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size);
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      rev[i] = r;
    }
    for (let i = 0; i < half; i++) { cos[i] = Math.cos(2 * Math.PI * i / size); sin[i] = -Math.sin(2 * Math.PI * i / size); }
    const re = new Float32Array(size), im = new Float32Array(size);
    for (let f = 0; f < frames; f++) {
      const at = f * HOP - half;
      for (let i = 0; i < size; i++) { re[rev[i]] = (y[at + i] || 0) * win[i]; }
      im.fill(0);
      for (let len = 2; len <= size; len *= 2) {
        const h = len / 2, step = size / len;
        for (let s = 0; s < size; s += len) for (let k = 0; k < h; k++) {
          const c = cos[k * step], d = sin[k * step], a = s + k, b = a + h;
          const xr = re[b] * c - im[b] * d, xi = re[b] * d + im[b] * c;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        }
      }
      const p = new Float32Array(half + 1);
      for (let i = 0; i < half; i++) p[i] = re[i] * re[i] + im[i] * im[i];
      out.push(p);
    }
    return out;
  }

  // How loud the overtones are that only a single string has, against the ones a chord also has, in dB.
  // The talam strings sound S, P and high S together. That is read as one very low S, but its 1st, 5th, 7th and 11th overtones are missing.
  function oneString(y, from, to, f) {
    const n = Math.min(to - from, 8000); if (n < 1600) return 0;
    const at = (h) => { let best = 0; for (const d of [-12, 0, 12]) { const w = 2 * Math.PI * f * h * 2 ** (d / 1200) / SR; let re = 0, im = 0; for (let i = 0; i < n; i++) { const v = (y[from + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n)); re += v * Math.cos(w * i); im += v * Math.sin(w * i); } best = Math.max(best, Math.hypot(re, im)); } return best; };
    return 20 * Math.log10((Math.hypot(...[1, 5, 7, 11].map(at)) + 1e-9) / (Math.hypot(...[2, 3, 4, 6, 8, 9].map(at)) + 1e-9));
  }
  // Mark the strums of the talam strings, and slips in the tracking. A low S that is played in the tune is left alone.
  function markTalam(segs, teacher) {
    segs.forEach((s, i) => {
      const by = [segs[i - 1], segs[i + 1]].filter(Boolean).map((n) => n.m.centre - s.m.centre), c = s.m.centre;
      // More than an octave from both neighbours, or nearly that and very short: a slip in the tracking. It should not set the height of the graph.
      s.far = by.length === 2 && by.every((d) => Math.abs(d) > (s.end - s.start < 25 ? 900 : 1300) && Math.sign(d) === Math.sign(by[0]));
      const hz = median(Array.from(teacher.f0.slice(s.start, s.end)).filter((v) => !isNaN(v)));
      s.talam = hz < 135 && (oneString(teacher.y, s.start * HOP + 320, s.end * HOP, hz) < -19
        || (s.end - s.start < 0.25 / DT && Math.abs(c + 1200) <= 60 && by.length === 2 && !s.m.pulls.length && by.every((d) => d >= 900)));      // too short to tell by its sound: a very low S far below both neighbours
    });
    return segs;
  }

  // The range where the tune really is: the narrowest one that holds most of the sounding time, widened to whatever lies close to it.
  // Strums of the talam strings and slips in the tracking fall outside, whatever the Sa is set to.
  function mainRange(cents) {
    const p = Float32Array.from(cents).sort(), n = p.length; if (!n) return null;
    const take = Math.max(1, Math.ceil(n * 0.85)); let k = 0;
    for (let i = 0; i + take <= n; i++) if (p[i + take - 1] - p[i] < p[k + take - 1] - p[k]) k = i;
    let a = k, b = k + take - 1;
    while (a > 0 && p[a] - p[a - 1] < 250) a--;
    while (b < n - 1 && p[b + 1] - p[b] < 250) b++;
    return [p[a], p[b]];
  }

  // YIN difference function around one moment. Returns possible pitches as {f, d}; a small d is a clear pitch.
  const WIN = 512, MINLAG = Math.floor(SR / CFG.fmax), MAXLAG = Math.ceil(SR / CFG.fmin);
  const diff = new Float32Array(MAXLAG + 2);
  function candidates(y, centre) {
    const a = Math.round(centre - (WIN + MAXLAG) / 2);
    if (a < 0 || a + WIN + MAXLAG + 1 >= y.length) return [];
    let sum = 0;
    diff[0] = 1;
    for (let lag = 1; lag <= MAXLAG + 1; lag++) {
      let s = 0;
      for (let i = a; i < a + WIN; i++) { const v = y[i] - y[i + lag]; s += v * v; }
      sum += s;
      diff[lag] = sum > 0 ? s * lag / sum : 1;
    }
    const out = [];
    for (let lag = Math.max(2, MINLAG); lag <= MAXLAG; lag++) {
      const l = diff[lag - 1], m = diff[lag], r = diff[lag + 1];
      if (m < 0.6 && m <= l && m < r) {
        const q = l - 2 * m + r, x = q > 0 ? 0.5 * (l - r) / q : 0;
        out.push({ f: SR / (lag + x), d: Math.max(0, m) });
      }
    }
    return out;
  }

  // Quick answer for drawing while someone plays.
  function pitchNow(y, centre) {
    const c = candidates(y, centre);
    if (!c.length) return NaN;
    const best = minOf(c.map((x) => x.d));
    if (best > 0.25) return NaN;
    return c.filter((x) => x.d <= best + 0.08).reduce((a, b) => (a.f > b.f ? a : b)).f;
  }

  function peaksOf(x, { height = -Infinity, prominence = 0, distance = 1 } = {}) {
    let out = [];
    for (let i = 1; i < x.length - 1; i++) {
      if (!(x[i] > x[i - 1])) continue;
      let j = i;
      while (j + 1 < x.length && x[j + 1] === x[i]) j++;
      if (j + 1 < x.length && x[j + 1] < x[i] && x[i] >= height) out.push((i + j) >> 1);
      i = j;
    }
    if (distance > 1) {
      const keep = new Set(out);
      for (const p of [...out].sort((a, b) => x[b] - x[a])) if (keep.has(p)) for (const q of out) if (q !== p && Math.abs(q - p) < distance) keep.delete(q);
      out = out.filter((p) => keep.has(p));
    }
    if (prominence > 0) out = out.filter((p) => {
      let l = x[p], r = x[p];
      for (let i = p; i >= 0 && x[i] <= x[p]; i--) l = Math.min(l, x[i]);
      for (let i = p; i < x.length && x[i] <= x[p]; i++) r = Math.min(r, x[i]);
      return x[p] - Math.max(l, r) >= prominence;
    });
    return out;
  }

  function track(y) {
    const n = 1 + Math.floor(y.length / HOP), rms = new Float32Array(n);
    let loud = 0;
    for (let f = 0; f < n; f++) {
      let s = 0;
      for (let i = f * HOP - 128; i < f * HOP + 128; i++) { const v = y[i] || 0; s += v * v; }
      rms[f] = Math.sqrt(s / 256); loud = Math.max(loud, rms[f]);
    }
    if (n < 25 || loud < 1e-4) throw new Error('Too quiet or too short.');
    const db = Array.from(rms, (v) => 20 * Math.log10(Math.max(v, 1e-6) / loud));
    const floor = Math.max(CFG.silenceDb, Math.min(percentile(db, 5) + CFG.marginDb, -30));

    // Plucks: sudden high-frequency bursts that also make the sound louder.
    const small = spectra(y, 512, n), lo = Math.ceil(1500 / (SR / 512) + 0.001), hi = Math.floor(6000 / (SR / 512) - 0.001);
    const high = small.map((p) => { let s = 0; for (let k = lo; k <= hi; k++) s += p[k]; return 20 * Math.log10(Math.sqrt(s / (hi - lo + 1)) + 1e-6); });
    const at = (a, i) => a[Math.max(0, Math.min(n - 1, i))];
    const rise = high.map((v, i) => Math.max(v, at(high, i + 1)) - (at(high, i - 4) + at(high, i - 3) + at(high, i - 2)) / 3);
    const plucks = peaksOf([-1e9, ...rise, -1e9], { height: CFG.pluckDb, distance: 8 }).map((p) => p - 1).filter((p) => {
      const after = maxOf(db.slice(p, p + 7));
      return after > floor && after - minOf(db.slice(Math.max(0, p - 6), Math.max(1, p - 1))) >= CFG.pluckLoudDb;
    });

    // The smoothest path through the possible pitches. A pluck may jump anywhere.
    const free = new Uint8Array(n);
    for (const p of plucks) for (let i = Math.max(0, p - 2); i <= Math.min(n - 1, p + 3); i++) free[i] = 1;
    let prev = [{ f: 0, c: 0 }];
    const back = [];
    for (let i = 0; i < n; i++) {
      const cs = db[i] > floor ? candidates(y, i * HOP) : [];
      const states = [{ f: 0, e: 0.5 }, ...cs.map((x) => ({ f: x.f, e: x.d + 0.06 * Math.log2(CFG.fmax / x.f) }))];
      const cur = states.map((s) => {
        let best = Infinity, from = 0;
        prev.forEach((p, k) => {
          let t = 0;
          if (!s.f !== !p.f) t = 0.12;
          else if (s.f) t = Math.min(free[i] ? 0.15 : 1.2, 0.9 * Math.abs(Math.log2(s.f / p.f)));
          if (p.c + t < best) { best = p.c + t; from = k; }
        });
        return { f: s.f, c: best + s.e, from };
      });
      back.push(cur); prev = cur;
    }
    const f0 = new Float64Array(n).fill(NaN);
    let k = prev.reduce((b, s, i) => (s.c < prev[b].c ? i : b), 0);
    for (let i = n - 1; i >= 0; i--) { if (back[i][k].f) f0[i] = back[i][k].f; k = back[i][k].from; }

    // If a plucked note has almost no odd harmonics, it is really an octave higher.
    const big = spectra(y, 1024, n), bin = SR / 1024;
    plucks.forEach((a, j) => {
      const b = j + 1 < plucks.length ? plucks[j + 1] : n, edge = Math.min(4, (b - a) >> 2), r = [], fs = [];
      for (let i = a + edge; i < b - edge; i++) {
        if (isNaN(f0[i])) continue;
        const pw = (h) => { const c = Math.round(h * f0[i] / bin); return Math.max(big[i][Math.min(c - 1, 512)], big[i][Math.min(c, 512)], big[i][Math.min(c + 1, 512)]); };
        fs.push(f0[i]);
        r.push(10 * Math.log10((pw(1) + pw(3) + pw(5) + 1e-12) / (pw(2) + pw(4) + pw(6) + 1e-12)));
      }
      if (r.length >= 4 && median(fs) >= 90 && median(r) < CFG.oddDb) for (let i = a; i < b; i++) f0[i] *= 2;
    });
    return { f0, db, plucks, n, y };
  }

  // Pitch in cents from Sa, with gaps filled from the neighbouring pitch.
  function filled(tr, sa) {
    const c = new Float64Array(tr.n);
    let last = tr.f0.find((f) => !isNaN(f));
    if (!last) throw new Error('No clear pitch found.');
    for (let i = 0; i < tr.n; i++) { if (!isNaN(tr.f0[i])) last = tr.f0[i]; c[i] = 1200 * Math.log2(last / sa); }
    return c.map((_, i) => median([-2, -1, 0, 1, 2].map((d) => c[Math.max(0, Math.min(tr.n - 1, i + d))])));
  }

  function swaraName(cents) {
    const n = Math.round(cents / 100), o = Math.floor(n / 12);
    return '.'.repeat(Math.max(0, -o)) + SWARAS[n - 12 * o] + "'".repeat(Math.max(0, o));
  }

  // The other swaras a block touches, in the order they come: where the pitch turns, or rests for a moment. Not the ones it
  // only slides past, nor any too far away for a pull (a talam string). c: the block's cents.
  function touched(c, main) {
    const trim = Math.min(3, Math.floor(c.length / 6)), n = c.length - trim, rest = Math.round(0.05 / DT), at = [];
    let dir = 0, top = trim, low = trim;      // turning points at least 70 cents deep
    for (let i = trim; i < n; i++) {
      if (c[i] > c[top]) top = i; if (c[i] < c[low]) low = i;
      if (dir >= 0 && c[top] - c[i] > 70) { if (dir) at.push(top); dir = -1; low = i; } else if (dir <= 0 && c[i] - c[low] > 70) { if (dir) at.push(low); dir = 1; top = i; }
    }
    for (let i = trim; i + rest <= n; i++) { let a = Infinity, b = -Infinity; for (let j = i; j < i + rest; j++) { a = Math.min(a, c[j]); b = Math.max(b, c[j]); } if (b - a < 30) { at.push(i + (rest >> 1)); i += rest - 1; } }
    const own = Math.round(main / 100), seen = [];
    for (const i of at.sort((p, q) => p - q)) { const k = Math.round(c[i] / 100); if (k !== own && Math.abs(c[i] - main) > 70 && Math.abs(c[i] - main) < 950 && !seen.includes(k)) seen.push(k); }
    return seen.map((k) => swaraName(k * 100));
  }

  function describe(c) {
    const trim = Math.min(4, Math.floor(c.length / 6));
    c = Array.from(c.slice(trim, c.length - trim));
    const extent = percentile(c, 96) - percentile(c, 4), mid = median(c);
    if (extent < CFG.gamakaMin) return { kind: 'steady', extent, centre: mid, pulls: [] };
    const tops = peaksOf(c, { prominence: CFG.turn });
    if (!tops.length) return { kind: 'slide', extent, centre: mid, pulls: [] };
    if (c[c.length - 1] - minOf(c.slice(tops[tops.length - 1])) >= CFG.turn) tops.push(c.length - 1);
    const edges = [0, ...tops, c.length], lows = [];
    for (let i = 0; i + 1 < edges.length; i++) if (edges[i + 1] > edges[i]) lows.push(minOf(c.slice(edges[i], edges[i + 1])));
    return { kind: 'pulled', extent, centre: median(lows), pulls: tops.map((t) => c[t]) };
  }

  function activeRange(tr) {
    let a = -1, b = -1, count = 0;
    for (let i = 0; i < tr.n; i++) if (!isNaN(tr.f0[i])) { if (a < 0) a = i; b = i; count++; }
    if (count < 10) throw new Error('No clear pitch found.');
    const near = tr.plucks.find((p) => Math.abs(p - a) <= 8);
    return [near === undefined ? a : Math.min(a, near), b + 1];
  }

  function splitGlides(c, a, b) {
    if (describe(c.slice(a, b)).kind !== 'slide') return [];
    const flats = [];
    let s = -1;
    for (let i = a; i <= b; i++) {
      let flat = false;
      if (i < b) { const w = c.slice(Math.max(a, i - 3), Math.min(b, i + 4)); flat = maxOf(w) - minOf(w) < CFG.plateau; }
      if (flat && s < 0) s = i;
      if (!flat && s >= 0) { if (i - s >= CFG.plateauMin) flats.push([s, i, median(c.slice(s, i))]); s = -1; }
    }
    const cuts = [];
    for (let i = 1; i < flats.length; i++) if (Math.abs(flats[i][2] - flats[i - 1][2]) >= CFG.newSwara) cuts.push((flats[i - 1][1] + flats[i][0]) >> 1);
    return cuts;
  }

  function segment(tr, sa) {
    const c = filled(tr, sa), [start, end] = activeRange(tr), bounds = [start];
    for (const p of tr.plucks) if (p - bounds[bounds.length - 1] >= CFG.minSeg && end - p >= CFG.minSeg) bounds.push(p);
    bounds.push(end);
    const all = [...bounds];
    for (let i = 0; i + 1 < bounds.length; i++) all.push(...splitGlides(c, bounds[i], bounds[i + 1]));
    const b = [...new Set(all)].sort((x, y) => x - y);
    return b.slice(0, -1).map((s, i) => { const m = describe(c.slice(s, b[i + 1])); return { start: s, end: b[i + 1], name: swaraName(m.centre), m }; });
  }

  // Dynamic time warping: which teacher frame goes with which student frame.
  function align(tc, sc, tp, sp) {
    const n = tc.length, m = sc.length, dir = new Uint8Array(n * m);
    let prev = new Float32Array(m), cur = new Float32Array(m);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < m; j++) {
        const cost = Math.min(Math.abs(tc[i] - sc[j]) / 100, CFG.maxPitchCost) + 0.8 * Math.abs(tp[i] - sp[j]);
        let best = i && j ? prev[j - 1] : i || j ? Infinity : 0, d = 0;
        if (j && cur[j - 1] + CFG.stretch < best) { best = cur[j - 1] + CFG.stretch; d = 1; }
        if (i && prev[j] + CFG.stretch < best) { best = prev[j] + CFG.stretch; d = 2; }
        cur[j] = best + cost; dir[i * m + j] = d;
      }
      [prev, cur] = [cur, prev];
    }
    const first = new Int32Array(n).fill(m), last = new Int32Array(n), warp = new Float64Array(m);
    for (let i = n - 1, j = m - 1; ;) {
      first[i] = Math.min(first[i], j); last[i] = Math.max(last[i], j); warp[j] = i;
      if (!i && !j) break;
      const d = dir[i * m + j];
      if (d !== 2) j--;
      if (d !== 1) i--;
    }
    return { first, last, warp };
  }

  const pluckShape = (tr, a, b) => {
    const f = new Float32Array(b - a);
    for (const p of tr.plucks) if (p >= a && p < b) for (let i = Math.max(a, p - 3); i < Math.min(b, p + 4); i++) f[i - a] = Math.max(f[i - a], 1 - Math.abs(i - p) / 4);
    return f;
  };
  const times = (n) => n + (n === 1 ? ' pull' : ' pulls');

  function comparePulls(t, s, k) {
    const n = t.pulls.length, m = s.pulls.length;
    if (!m) return [['gamaka_missing', times(n) + ' missing']];
    if (Math.abs(m - n) >= Math.max(1, CFG.pullTol * n)) return [['gamaka_count', times(m) + ', teacher ' + n]];
    let want = t.pulls.map((p) => p - t.centre), got = s.pulls.map((p) => p - s.centre);
    if (m !== n) { want = [median(want)]; got = [median(got)]; }
    const off = want.map((_, i) => i).filter((i) => Math.abs(got[i] - want[i]) >= CFG.reach * k || got[i] < CFG.shallow * want[i] / Math.sqrt(k) || got[i] > CFG.wide * want[i] * Math.sqrt(k));
    if (!off.length) return [];
    const parts = off.map((i) => {
      const a = swaraName(t.centre + want[i]), b = swaraName(t.centre + got[i]);
      return [i, a === b ? (got[i] < want[i] ? 'pull higher' : 'pull less') : 'reached ' + b + ', not ' + a];
    });
    const same = parts.every((p) => p[1] === parts[0][1]) && parts.length === want.length;
    const text = same ? parts[0][1] : parts.map((p) => 'pull ' + (p[0] + 1) + ' ' + p[1]).join('; ');
    return [[off.reduce((x, i) => x + got[i] - want[i], 0) < 0 ? 'gamaka_shallow' : 'gamaka_wide', text]];
  }

  function judge(t, s, k) {
    const diffC = s.centre - t.centre;
    let out = [];
    if (t.pulls.length) out = comparePulls(t, s, k);
    else if (s.pulls.length) out.push(['gamaka_added', 'no pull here']);
    else if (t.kind === 'slide' && s.extent < 0.5 * t.extent) out.push(['gamaka_missing', 'slide missing']);
    if (Math.abs(diffC) >= CFG.wrong && (!out.length || Math.abs(diffC) >= 150)) out.unshift(['wrong_swara', 'you played ' + swaraName(s.centre)]);
    else if (!out.length && Math.abs(diffC) >= CFG.offPitch * k) out.push(['off_pitch', (diffC > 0 ? 'sharp by ' : 'flat by ') + Math.round(Math.abs(diffC)) + ' cents']);
    return out;
  }

  // `k` loosens (above 1) or tightens (below 1) the tolerances.
  function compare(teacher, teacherSa, student, studentSa, { segments = segment(teacher, teacherSa), k = 1 } = {}) {
    const tcAll = filled(teacher, teacherSa), sc = filled(student, studentSa);
    const ta = segments[0].start, tb = segments[segments.length - 1].end, [sa, sb] = activeRange(student);
    const { first, last, warp } = align(tcAll.slice(ta, tb), sc.slice(sa, sb), pluckShape(teacher, ta, tb), pluckShape(student, sa, sb));
    const snap = (f) => { let b = f, d = 9; for (const p of student.plucks) if (Math.abs(p - f) < d) { d = Math.abs(p - f); b = p; } return b; };
    const spans = segments.map((g) => {
      const b = sa + last[g.end - 1 - ta] + 1;
      return [snap(sa + first[g.start - ta]), b >= sb - 1 ? b : snap(b)];
    });
    const ratios = spans.map(([a, b], i) => Math.max(0, b - a) / (segments[i].end - segments[i].start));
    const played = ratios.filter((r) => r > 0.2), tempo = played.length ? median(played) : 1;
    const results = segments.map((g, i) => {
      const [a, b] = spans[i], r = { name: g.name, span: null, issues: [] }, rel = ratios[i] / tempo;
      if (rel < CFG.missed || b - a < 4) { r.issues.push(['missed', 'missed']); return r; }
      r.span = [a, b];
      let voiced = 0;
      for (let x = a; x < b; x++) if (!isNaN(student.f0[x])) voiced++;
      if (voiced / (b - a) < CFG.minVoiced) { r.issues.push(['unclear', 'not clear enough to judge']); return r; }
      r.issues.push(...judge(g.m, describe(sc.slice(a, b)), k));
      const off = Math.abs((b - a) - (g.end - g.start) * tempo) * DT;
      if (i < segments.length - 1 && off >= CFG.minTiming * k) {
        if (rel < CFG.short / Math.sqrt(k)) r.issues.push(['too_short', 'too short']);
        else if (rel > CFG.long * Math.sqrt(k)) r.issues.push(['too_long', 'too long']);
      }
      return r;
    });
    // A student swara squeezed onto a sliver of the teacher's phrase, at another pitch, is an extra.
    for (const g of segment(student, studentSa)) {
      const a = g.start - sa, b = g.end - sa, hit = [];
      for (let i = 0; i < first.length; i++) if (first[i] < b && last[i] >= a) hit.push(i);
      if (!hit.length || hit.length >= CFG.missed * (b - a)) continue;
      const mid = median(sc.slice(g.start, g.end));
      if (minOf(Array.from(tcAll.slice(ta + hit[0], ta + hit[hit.length - 1] + 1), (v) => Math.abs(v - mid))) < CFG.wrong) continue;
      let i = segments.findIndex((s) => s.end > ta + hit[hit.length >> 1]);
      if (i < 0) i = segments.length - 1;
      results[i].issues = results[i].issues.filter((x) => x[0] !== 'too_long' && x[0] !== 'gamaka_added');
      results[i].issues.push(['extra', 'extra ' + g.name]);
    }
    const bad = results.filter((r) => r.issues.some((x) => ['missed', 'wrong_swara', 'extra'].includes(x[0]))).length;
    return { results, tempo, samePhrase: bad < CFG.different * results.length, warp, studentStart: sa, teacherStart: ta, cents: sc };
  }

  // ---- Is the microphone hearing the speaker? ----
  // `played` is exactly what the page played and `mic` what was heard, sample for sample. A short filter that turns one
  // into the other explains the speaker's sound, but not a second player: even on the same note their waves drift apart.
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let len = 2; len <= n; len <<= 1) {
      const h = len >> 1, c = new Float64Array(h), s = new Float64Array(h);
      for (let k = 0; k < h; k++) { c[k] = Math.cos(-2 * Math.PI * k / len); s[k] = Math.sin(-2 * Math.PI * k / len); }
      for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) {
        const a = i + k, b = a + h, x = re[b] * c[k] - im[b] * s[k], y = re[b] * s[k] + im[b] * c[k];
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
    }
  }
  // The speaker's sound always arrives with the same delay; a player's timing moves from note to note. So look for one
  // delay that keeps coming back in separate pieces of the recording. Then `heard` is true, and calling the result
  // gives the share (0 to 1) of the sound between two samples that came from the speaker.
  function speakerShare(mic, played) {
    const len = Math.min(mic.length, played.length), share = filterShare(mic, played), lead = Math.round(0.8 * SR);
    share.heard = false; share.agree = 0;
    if (len < SR) return share;
    const size = Math.round(Math.min(1.5 * SR, len / 2)), parts = Math.max(5, Math.min(10, Math.floor(2 * len / size) - 1)), lags = [];
    const level = (a) => { let s = 0; for (let i = a; i < a + size; i++) s += mic[i] ** 2; return s; };
    const at = Array.from({ length: parts }, (_, i) => Math.floor(i * (len - size) / (parts - 1))), loud = at.map(level), top = maxOf(loud);
    at.forEach((a, i) => {
      if (loud[i] < top * 0.02) return;
      const from = Math.max(0, a - lead), m = mic.slice(from, a + size);
      m.fill(0, 0, a - from);      // what was played just before can still be arriving
      lags.push(filterShare(m, played.subarray(from, a + size), { taps: 0 }).lag);
    });
    // Neither clue is enough alone: a device can drop a sliver of sound, which shifts the delay, and a held note can fit by chance.
    share.agree = maxOf(lags.map((a) => lags.filter((b) => Math.abs(a - b) <= 0.002 * SR).length)) / lags.length;
    share.heard = share(0, len) >= 0.34 && share.agree + share(0, len) >= 1.06;      // short clips can agree by chance
    return share;
  }
  // Take the teacher's sound, as it came in from the speaker, out of the recording. In short overlapping pieces, because a
  // device can drop a sliver of sound; each moment uses the pieces that explain it best. Returns what is left and `share`,
  // the part (0 to 1) of the sound between two samples that was the teacher.
  function removeTeacher(mic, played, seconds = 2) {
    const len = Math.min(mic.length, played.length), size = Math.min(len, Math.round(seconds * SR)), block = 800;
    const left = new Float64Array(len), gone = new Float64Array(len), sum = new Float64Array(len);
    for (let a = 0; len; a += size >> 1) {
      a = Math.min(a, len - size); const pre = Math.max(0, a - (SR >> 1)), x = filterShare(mic.subarray(pre, a + size), played.subarray(pre, a + size));
      if (x.m) for (let b = a; b < a + size; b += block) {
        const end = Math.min(a + size, b + block); let e = 1e-9;
        for (let i = b; i < end; i++) e += (x.m[i - pre] - x.hr[i - pre]) ** 2;
        const w = (0.02 + Math.sin(Math.PI * Math.min(1, (b + block / 2 - a) / size))) / e ** 2;
        for (let i = b; i < end; i++) { left[i] += w * (x.m[i - pre] - x.hr[i - pre]); gone[i] += w * x.hr[i - pre]; sum[i] += w; }
      }
      if (a + size >= len) break;
    }
    const y = new Float32Array(len), all = new Float64Array(len + 1), rest = new Float64Array(len + 1); let v = 0;
    for (let i = 0; i < len; i++) {
      const d = sum[i] ? left[i] / sum[i] : mic[i] - (i ? 0.95 * mic[i - 1] : 0), g = sum[i] ? gone[i] / sum[i] : 0;
      y[i] = v = d + 0.95 * v; all[i + 1] = all[i] + (d + g) ** 2; rest[i + 1] = rest[i] + d * d;
    }
    const share = (a, b) => { a = Math.max(0, Math.min(len, a)); b = Math.max(a, Math.min(len, b)); const t = all[b] - all[a]; return t > 0 ? Math.max(0, 1 - (rest[b] - rest[a]) / t) : 0; };
    return { y, share };
  }
  function filterShare(mic, played, { taps = 2048, from = -0.05, to = 0.8 } = {}) {
    const len = Math.min(mic.length, played.length), none = Object.assign(() => 0, { lag: 0 });
    let n = 1; while (n < len + SR) n <<= 1;
    const mr = new Float64Array(n), mi = new Float64Array(n), pr = new Float64Array(n), pi = new Float64Array(n);
    // Differencing takes out rumble, which would otherwise dominate.
    for (let i = 1; i < len; i++) { mr[i] = mic[i] - 0.95 * mic[i - 1]; pr[i] = played[i] - 0.95 * played[i - 1]; }
    const m = mr.slice(0, len), p = pr.slice(0, len);
    if (!p.some((v) => v)) return none;
    fft(mr, mi); fft(pr, pi);
    const cr = new Float64Array(n), ci = new Float64Array(n), wr = new Float64Array(n), wi = new Float64Array(n), ar = new Float64Array(n), ai = new Float64Array(n);
    for (let k = 0; k < n; k++) {      // conjugates, so that a forward transform gives the inverse for these real signals
      const x = mr[k] * pr[k] + mi[k] * pi[k], y = mi[k] * pr[k] - mr[k] * pi[k], a = Math.hypot(x, y) || 1;
      cr[k] = x / n; ci[k] = -y / n; wr[k] = x / a; wi[k] = -y / a; ar[k] = (pr[k] ** 2 + pi[k] ** 2) / n;
    }
    fft(cr, ci); fft(wr, wi); fft(ar, ai);
    let lag = 0, best = -1;
    for (let d = Math.round(from * SR); d < to * SR; d++) { const v = Math.abs(wr[(d + n) % n]); if (v > best) { best = v; lag = d; } }
    if (!taps) return { lag };
    lag -= taps >> 2;
    // Best filter of `taps` samples from that delay on (Levinson).
    const r = ar.slice(0, taps), h = new Float64Array(taps), g = new Float64Array(taps), b = (k) => cr[(lag + k + n) % n];
    r[0] = r[0] * 1.001 + 1e-9;
    let e = r[0]; h[0] = b(0) / e; g[0] = 1;
    for (let k = 1; k < taps; k++) {
      let q = 0; for (let j = 0; j < k; j++) q += g[j] * r[k - j];
      const f = -q / e, old = g.slice(0, k + 1);
      for (let j = 1; j <= k; j++) g[j] = old[j] + f * old[k - j];
      e *= 1 - f * f;
      let u = b(k); for (let j = 0; j < k; j++) u -= h[j] * r[k - j];
      u /= e; for (let j = 0; j <= k; j++) h[j] += u * g[k - j];
    }
    const hr = new Float64Array(n), hi = new Float64Array(n);
    for (let k = 0; k < taps; k++) hr[(lag + k + n) % n] = h[k];
    fft(hr, hi);
    for (let k = 0; k < n; k++) { const x = hr[k] * pr[k] - hi[k] * pi[k], y = hr[k] * pi[k] + hi[k] * pr[k]; hr[k] = x / n; hi[k] = -y / n; }
    fft(hr, hi);
    const all = new Float64Array(len + 1), left = new Float64Array(len + 1);
    for (let i = 0; i < len; i++) { all[i + 1] = all[i] + m[i] ** 2; left[i + 1] = left[i] + (m[i] - hr[i]) ** 2; }
    const share = (a, b) => { a = Math.max(0, Math.min(len, a)); b = Math.max(a, Math.min(len, b)); const t = all[b] - all[a]; return t > 0 ? Math.max(0, 1 - (left[b] - left[a]) / t) : 0; };
    share.lag = lag + (taps >> 2); share.m = m; share.hr = hr; return share;
  }

  // A guess at Sa. People confirm it, because Sa and Pa are easily confused.
  function suggestSa(tr) {
    const h = new Float64Array(120), low = 110;
    for (let i = 1; i + 1 < tr.n; i++) {
      const a = 1200 * Math.log2(tr.f0[i - 1]), b = 1200 * Math.log2(tr.f0[i + 1]), c = 1200 * Math.log2(tr.f0[i]);
      if (Math.abs(b - a) / 2 < 8) h[Math.floor((((c % 1200) + 1200) % 1200) / 10)]++;
    }
    const sm = h.map((_, i) => { let s = 0; for (let d = -6; d <= 6; d++) s += h[(i + d + 120) % 120] * Math.exp(-0.5 * (d / 2) ** 2); return s; });
    const score = sm.map((v, i) => v + 0.6 * sm[(i + 70) % 120]);
    const pc = score.indexOf(maxOf(score)) * 10 + 5, base = 1200 * Math.log2(low);
    return low * 2 ** ((((pc - base) % 1200 + 1200) % 1200) / 1200);
  }

  root.Veena = { SR, HOP, DT, CFG, track, pitchNow, filled, segment, compare, suggestSa, speakerShare, removeTeacher, oneString, markTalam, mainRange, swaraName, touched, median, activeRange };
})(typeof window === 'undefined' ? globalThis : window);
