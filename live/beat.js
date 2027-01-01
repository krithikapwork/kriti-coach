// The metronome's ears: finds the beat of a recording, and evens the recording out so that it stays with a steady one.
(function (root) {
  const FPS = 100;
  // How much new sound starts at each hundredth of a second. y: 16 kHz.
  function onsets(y) {
    const N = 1024, H = 160, n = Math.floor(y.length / H), out = new Float32Array(n), win = new Float32Array(N), cos = new Float32Array(N / 2), sin = new Float32Array(N / 2), rev = new Uint16Array(N);
    for (let i = 0; i < N; i++) { win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N); rev[i] = (rev[i >> 1] >> 1) | (i & 1 ? N / 2 : 0); }
    for (let i = 0; i < N / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / N); sin[i] = -Math.sin(2 * Math.PI * i / N); }
    const re = new Float32Array(N), im = new Float32Array(N), last = [new Float32Array(N / 2), new Float32Array(N / 2)];
    for (let f = 0; f < n; f++) {
      const c = f * H - N / 2; for (let i = 0; i < N; i++) { re[rev[i]] = (y[c + i] || 0) * win[i]; im[rev[i]] = 0; }
      for (let s = 2; s <= N; s <<= 1) for (let k = 0, h = s >> 1, d = N / s; k < N; k += s) for (let j = 0; j < h; j++) {
        const a = k + j, b = a + h, wr = cos[j * d], wi = sin[j * d], r = re[b] * wr - im[b] * wi, q = re[b] * wi + im[b] * wr; re[b] = re[a] - r; im[b] = im[a] - q; re[a] += r; im[a] += q;
      }
      let sum = 0; const old = last[f & 1]; for (let i = 1; i < N / 2; i++) { const v = Math.log1p(1.5 * Math.hypot(re[i], im[i])); if (v > old[i]) sum += v - old[i]; old[i] = v; }
      out[f] = f < 2 ? 0 : sum / (N / 2);
    }
    // Above the local average, and equally strong in loud and soft places.
    const mean = blur(out, 50), e = out.map((v, i) => Math.max(0, v - mean[i])), level = blur(e.map((v) => v * v), 400);
    return e.map((v, i) => v / (Math.sqrt(level[i]) + 0.01));
  }
  function blur(x, r) { const o = new Float32Array(x.length); let s = 0, n = 0; for (let i = -r; i < x.length; i++) { if (i + r < x.length) { s += x[i + r]; n++; } if (i - r - 1 >= 0) { s -= x[i - r - 1]; n--; } if (i >= 0) o[i] = s / n; } return o; }
  const soft = (e, s) => { const k = Array.from({ length: 6 * s + 1 }, (_, i) => Math.exp(-0.5 * ((i - 3 * s) / s) ** 2)); return e.map((_, i) => { let v = 0; for (let j = 0; j < k.length; j++) v += k[j] * (e[i + j - 3 * s] || 0); return v; }); };
  // Which spacing repeats, in pieces of 24 s so that the tempo may drift. sure: how far it stands out. Music without a beat
  // gives 0.02 to 0.035, a clear beat 0.13 or more.
  function tempo(env) {
    const e = soft(env, 2), W = 24 * FPS, LO = 30, HI = 200, M = HI * 4 + 1, parts = [];
    for (let a = 0; a === 0 || a + W * 0.7 < e.length; a += W / 2) {
      const x = e.slice(a, a + W), m = x.reduce((p, q) => p + q, 0) / x.length; let z = 0; for (let i = 0; i < x.length; i++) { x[i] -= m; z += x[i] * x[i]; } if (z < 1e-3) continue;
      const r = new Float32Array(M + 1); for (let l = LO - 4; l <= M && l < x.length - 50; l++) { let s = 0; for (let i = l; i < x.length; i++) s += x[i] * x[i - l]; r[l] = s / z * x.length / (x.length - l); }
      const s = new Float32Array(HI + 1); for (let l = LO; l <= HI; l++) { let v = 0; for (const [k, w] of [[1, 1], [2, 1], [3, 0.5], [4, 1]]) v += w * Math.max(0, r[k * l - 1], r[k * l], r[k * l + 1]); s[l] = v / 3.5; } parts.push(s);
    }
    const peak = (s, l, tol) => { let b = -1, p = l; for (let j = Math.floor(l * (1 - tol)); j <= l * (1 + tol); j++) if (j >= LO && j <= HI && s[j] > b) { b = s[j]; p = j; } return [b, p]; };
    const all = []; for (let l = LO; l <= HI; l++) all.push(parts.reduce((v, s) => v + peak(s, l, 0.02)[0], 0) / Math.max(1, parts.length));
    const mid = all.slice().sort((a, b) => a - b)[all.length >> 1]; let best = -1, at = 83;
    all.forEach((v, i) => { const w = (v - mid) * Math.exp(-0.5 * (Math.log2(60 * FPS / (i + LO) / 75) / 0.65) ** 2); if (w > best) { best = w; at = i + LO; } });
    const near = parts.map((s) => peak(s, at, 0.07)[1]).sort((a, b) => a - b);
    return { period: (near[near.length >> 1] || at) / FPS, sure: Math.max(...all) - mid };
  }
  // The beats, in seconds. period: what to look for. pins: places where a beat must be (taps).
  function track(env, period, pins = []) {
    const n = env.length, e = soft(env, 2); let P = new Float32Array(n).fill(period * FPS), beats = [];
    for (const t of pins) for (let i = Math.round(t * FPS) - 12, c = t * FPS; i <= c + 12; i++) if (i >= 0 && i < n) e[i] += 25 * Math.exp(-0.5 * ((i - c) / 4) ** 2);
    for (let round = 0; round < 3; round++) {
      const score = new Float32Array(n), from = new Int32Array(n).fill(-1);
      for (let i = 0; i < n; i++) {
        const p = P[i]; let b = -Infinity, k = -1;
        for (let j = Math.max(0, Math.ceil(i - 1.7 * p)); j <= i - 0.6 * p; j++) { const v = score[j] - 160 * Math.log((i - j) / p) ** 2; if (v > b) { b = v; k = j; } }
        score[i] = Math.min(8 + (pins.length ? 30 : 0), e[i]) + (k >= 0 ? b : 0); from[i] = k;
      }
      let end = n - 1; for (let i = Math.max(0, Math.floor(n - P[n - 1])); i < n; i++) if (score[i] > score[end]) end = i;
      beats = []; for (let i = end; i >= 0; i = from[i]) beats.unshift(i);
      if (beats.length < 6) break;
      const d = beats.slice(1).map((b, i) => b - beats[i]), local = d.map((_, i) => { const w = d.slice(Math.max(0, i - 6), i + 7).sort((a, b) => a - b); return w.slice(w.length >> 2, Math.ceil(w.length * 0.75)).reduce((p, q) => p + q, 0) / (Math.ceil(w.length * 0.75) - (w.length >> 2)); });
      P = new Float32Array(n); for (let i = 0, k = 0; i < n; i++) { while (k < local.length - 1 && i >= beats[k + 1]) k++; P[i] = local[k]; }
    }
    // A beat with no pluck on it lies evenly between those that have one.
    const strong = beats.map((b) => { let m = 0, p = b; for (let i = Math.max(0, b - 4); i <= b + 4 && i < n; i++) if (e[i] > m) { m = e[i]; p = i; } return m > 2.5 ? p : null; }), at = beats.slice(), ok = strong.map((v, i) => (v === null ? -1 : i)).filter((i) => i >= 0);
    for (const i of ok) { const a = e[strong[i] - 1] || 0, b = e[strong[i]], c = e[strong[i] + 1] || 0; at[i] = strong[i] + (a - 2 * b + c < 0 ? 0.5 * (a - c) / (a - 2 * b + c) : 0); }
    for (let k = 1; k < ok.length; k++) for (let i = ok[k - 1] + 1; i < ok[k]; i++) at[i] = at[ok[k - 1]] + (at[ok[k]] - at[ok[k - 1]]) * (i - ok[k - 1]) / (ok[k] - ok[k - 1]);
    return at.map((i) => Math.max(0, i / FPS + 0.008));      // the measure comes 8 ms early
  }
  // Where each beat goes so that they are evenly spaced. A beat that would need more than LIMIT of stretching keeps its own length.
  const LIMIT = 0.15;
  function plan(beats, dur) {
    const d = beats.slice(1).map((b, i) => b - beats[i]).sort((a, b) => a - b), P = d[d.length >> 1] || 1, src = [0], dst = [0]; let loose = 0;
    if (beats[0] > 0.001) { src.push(beats[0]); dst.push(beats[0]); }
    for (let i = 1; i < beats.length; i++) { const own = beats[i] - beats[i - 1], ok = Math.abs(own / P - 1) <= LIMIT; if (!ok) loose++; src.push(beats[i]); dst.push(dst[dst.length - 1] + (ok ? P : own)); }
    if (dur - src[src.length - 1] > 0.001) { dst.push(dst[dst.length - 1] + dur - src[src.length - 1]); src.push(dur); }
    return { src, dst, period: P, loose, beats: dst.slice(beats[0] > 0.001 ? 1 : 0, (beats[0] > 0.001 ? 1 : 0) + beats.length) };
  }
  // A place in one timeline, in the other.
  function place(a, b, t) { let lo = 0, hi = a.length - 1; if (t >= a[hi]) return b[hi] + t - a[hi]; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m] <= t) lo = m; else hi = m; } return b[lo] + (t - a[lo]) * (b[hi] - b[lo]) / (a[hi] - a[lo] || 1); }
  // Stretch and squeeze without changing the pitch: the sound runs on untouched until it is off by more than 8 ms, then jumps
  // to the nearest place where the wave has the same shape.
  function stretch(y, rate, src, dst) {
    const H = Math.round(rate * 0.02), R = Math.round(rate * 0.014), TOL = rate * 0.008, n = Math.round(dst[dst.length - 1] * rate), out = new Float32Array(n), fade = Float32Array.from({ length: H }, (_, i) => 0.5 - 0.5 * Math.cos(Math.PI * (i + 0.5) / H));
    const like = (a, b, step) => { let s = 0, p = 1e-9, q = 1e-9; for (let i = 0; i < 2 * H; i += step) { const u = y[a + i] || 0, v = y[b + i] || 0; s += u * v; p += u * u; q += v * v; } return s / Math.sqrt(p * q); };
    let pos = 0;
    for (let o = 0; o < n; o += H) {
      const want = Math.round(place(dst, src, o / rate) * rate);
      if (Math.abs(want - pos) <= TOL) { for (let i = 0; i < H && o + i < n; i++) out[o + i] = y[pos + i] || 0; }
      else {
        let best = -2, to = want; for (let c = want - R; c <= want + R; c += 4) { const v = like(pos, c, 4); if (v > best) { best = v; to = c; } }
        best = -2; const mid = to; for (let c = mid - 3; c <= mid + 3; c++) { const v = like(pos, c, 2); if (v > best) { best = v; to = c; } }
        for (let i = 0; i < H && o + i < n; i++) out[o + i] = (y[pos + i] || 0) * (1 - fade[i]) + (y[to + i] || 0) * fade[i]; pos = to;
      }
      pos += H;
    }
    return out;
  }
  // One click: a short knock without a pitch, so that the marking is not disturbed when the microphone hears it. Lower and longer on beat 1.
  function click(rate, first) {
    const n = Math.round(rate * (first ? 0.045 : 0.03)), o = new Float32Array(n); let s = 7, a = 0, b = 0, top = 0;
    for (let i = 0; i < n; i++) { s = (s * 16807) % 2147483647; const v = s / 1073741823.5 - 1, k = first ? 0.35 : 0.75; a += k * (v - a); b += 0.12 * (a - b); o[i] = (a - b) * Math.exp(-i / rate / (first ? 0.009 : 0.005)); top = Math.max(top, Math.abs(o[i])); }
    return o.map((v) => v / top);
  }
  root.Beat = { onsets, tempo, track, plan, place, stretch, click, FPS, CLEAR: 0.05 };
})(typeof window !== 'undefined' ? window : self);
