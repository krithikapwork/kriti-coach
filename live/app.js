{
  const V = window.Veena, $ = (id) => document.getElementById(id), RATE = 32000, DT = V.DT;
  const S = { y: null, name: '', from: 0, len: 12, teacher: null, sa: 146.8, mySa: null, segs: [], a: 0, b: 0, take: null, live: null, head: null, run: 0, phase: '', speed: 100, sel: false, stale: false, playing: false, paused: false, moved: false, hands: false, turn: 0, el: null, noTalam: true, zoom: 1 };
  const off = (s) => S.noTalam && s.talam;      // a talam string, hidden and not marked
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const status = (t) => { $('status').textContent = t; };
  const DOTS = { S: 'Ṡ', R: 'Ṙ', G: 'Ġ', M: 'Ṁ', P: 'Ṗ', D: 'Ḋ', N: 'Ṅ' }, UNDER = { S: 'Ṣ', R: 'Ṛ', G: 'G̣', M: 'Ṃ', P: 'P̣', D: 'Ḍ', N: 'Ṇ' };
  const pretty = (t) => t.replace(/(\.*)\b([SRGMPDN])([123]?)('*)(?![A-Za-z])/g, (_, lo, l, n, hi) => (hi ? DOTS[l] : lo ? UNDER[l] : l) + n);

  let kept = null;      // the one saved recording

  // The small letters of a block: the other swaras in its gamaka, as many as fit. A number only where the letter alone would
  // not tell two apart.
  const inked = document.createElement('canvas').getContext('2d');
  function small(s, cents, room) {
    const all = s.touched ??= V.touched(cents.slice(s.start, s.end), s.m.centre), bare = (t) => t.replace(/[123]/, ''), same = [s.name, ...all].map(bare);
    const words = all.map((t) => pretty(same.filter((u) => u === bare(t)).length > 1 ? t : bare(t)).toLowerCase());
    inked.font = '500 14px "Anek Latin",system-ui'; const fits = (w) => inked.measureText(w).width <= room;
    if (!words.length || fits(words.join(' '))) return words.join(' ');
    for (let n = words.length - 1; n > 0; n--) { const w = words.slice(0, n).join(' ') + '…'; if (fits(w)) return w; }
    return '';
  }

  // ---- Remember the clip and settings in this browser only ----
  const store = (mode, fn) => new Promise((ok) => {
    try {
      const r = indexedDB.open('veena-coach', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('clip');
      r.onerror = () => ok(null);
      r.onsuccess = () => { const t = r.result.transaction('clip', mode), q = fn(t.objectStore('clip')); t.oncomplete = () => { ok(q.result); r.result.close(); }; t.onabort = t.onerror = () => ok(null); };
    } catch (e) { ok(null); }
  });
  const save = () => { try { localStorage.setItem('veena', JSON.stringify({ from: S.from, len: S.len, sa: S.sa, mySa: S.mySa, name: S.name, speed: S.speed, noTalam: S.noTalam })); if (S.name) { const all = songs(); all[S.name] = { from: S.from, len: S.len, sa: S.sa, mySa: S.mySa, beat: S.beat }; localStorage.setItem('veena-songs', JSON.stringify(all)); } } catch (e) {} };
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
  // The whole song. The white slider is its place, shown on the track and on the graph alike.
  const song = new Audio();
  const setPlaying = (on) => { S.playing = on; const busy = on || !!S.phase; $('hearT').querySelector('path').setAttribute('d', busy ? 'M6 6h12v12H6z' : 'M7 4.5v15l12-7.5z'); $('hearT').lastChild.textContent = busy ? 'Stop' : 'Play'; $('hearT').disabled = !busy && (S.stale || !S.segs.length);
    $('go').disabled = !S.phase && (on || S.stale || !S.segs.length); const more = on || (S.phase && S.phase !== 'sa'); $('side').disabled = more ? S.stale : (S.stale || !S.segs.length) && !kept; $('side').lastChild.textContent = more ? 'Next' : 'Record'; $('side').classList.toggle('rec', !more); $('from-here').disabled = $('to-here').disabled = !S.y || S.stale || !!S.phase; };      // one thing at a time
  let starting = null, held = null;      // the place under the finger while a slider is dragged
  // Where a sound is now. On some phones its clock stands still after a stop although it is heard; then time is counted here.
  const clocks = new WeakMap();
  function now(el) {
    const raw = el.currentTime, at = performance.now(), c = clocks.get(el);
    if (el.paused || !c || Math.abs(raw - c.raw) > 0.001) { clocks.set(el, { raw, at }); return raw; }
    const gone = (at - c.at) / 1000; return gone > 0.6 ? Math.min(raw + gone * el.playbackRate, el.duration || Infinity) : raw;
  }
  // Start a sound at a place, silent until it is there. Does not wait for the phone to confirm it: some never do after a stop.
  async function begin(el, place, rate, run) {
    const ours = () => run === S.run; let error = null, tries = 0;
    const go = () => { tries++; error = null; el.play().catch((e) => { error = e; }); };
    el.preservesPitch = true; el.playbackRate = rate; el.currentTime = place; el.muted = place > 0.05; clocks.delete(el); go();
    for (const t = performance.now(); ours() && performance.now() - t < 1500;) {
      if (error && error.name !== 'AbortError') throw error;
      if (S.paused) { /* paused during practice: it goes on when asked */ }
      else if (el.paused || error) { if (el.paused) { if (tries > 5) break; go(); } else error = null; }
      else if (!el.seeking && el.readyState > 1) { if (Math.abs(el.currentTime - place) <= 0.5) break; el.currentTime = place; }
      await frame();
    }
    if (ours()) { el.muted = false; if (el.paused && !S.paused) throw error || new Error('no sound'); }
  }
  const total = () => S.y.length / RATE, spot = () => (S.head !== null ? S.from + S.head : held ?? now(song));
  const pauseSong = () => { if (song.paused) return; const t = now(song); song.pause(); if (Math.abs(song.currentTime - t) > 0.5) song.currentTime = t; };
  const loadSong = (blob) => { song.pause(); if (song.src) URL.revokeObjectURL(song.src); song.src = URL.createObjectURL(blob); cache = null; };
  let watching = false;
  async function watch() {
    if (watching) return; watching = true;
    try {
      while (!song.paused) {
        if (held === null && S.head === null) {
          const t = now(song);
          if (looping() && !S.stale && t >= S.from + S.len - 0.03) { song.pause(); song.currentTime = S.from; watching = false; playOn(); return; }      // Loop was switched on along the way
          if (t >= total() - 0.05) { watching = false; song.pause(); song.onended(); return; }
          const next = Math.min(S.from + S.len, total() - S.len);      // the part after this one is worked out ahead of time
          if (t > S.from + S.len * 0.3 && next > S.from + 0.05 && !S.stale) analyse(next, S.len);
          reach(t, true); mark(true);
        }
        await frame();
      }
    } finally { watching = false; }
  }
  song.onplay = watch;
  song.onpause = () => mark();
  const songOver = () => { stop(); reach(0); song.currentTime = 0; render(); mark(true); findDot(); status('Ready'); };
  song.onended = () => { if (looping()) { song.currentTime = S.from; playOn(); } else songOver(); };
  // Swaras of a part, worked out off to the side so that nothing stops moving.
  let worker = null, cache = null, job = 0, loading = false;
  const jobs = new Map();
  function analyse(from, len) {
    const key = [from.toFixed(3), len.toFixed(3), S.sa].join(' ');
    if (cache?.key === key) return cache.done;
    if (!worker) {
      const code = 'importScripts(' + JSON.stringify(document.querySelector('script[src^="engine.js"]').src) + ');onmessage=(e)=>{const{id,y,sa}=e.data;try{const teacher=Veena.track(y);postMessage({id,teacher,segs:Veena.markTalam(Veena.segment(teacher,sa),teacher),cents:Veena.filled(teacher,sa)})}catch(x){postMessage({id,error:x.message})}}';
      worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
      worker.onmessage = (e) => { jobs.get(e.data.id)(e.data); jobs.delete(e.data.id); };
    }
    const id = ++job, y = half(S.y.slice(Math.round(from * RATE), Math.round((from + len) * RATE)));
    cache = { key, done: new Promise((ok) => jobs.set(id, ok)) }; worker.postMessage({ id, y, sa: S.sa }, [y.buffer]);
    return cache.done;
  }
  // Move the yellow part so that it holds this place. While playing, it moves on by its whole length.
  function reach(t, playing) {
    const last = Math.max(0, total() - S.len); let from = S.from;
    if (t < from) from = t; else if (t >= from + S.len) from = playing && t < from + S.len + 1 ? from + S.len : playing ? t : t - S.len;
    from = Math.max(0, Math.min(last, from));
    if (Math.abs(from - S.from) < 0.02) return;
    S.from = from; S.stale = true; S.sel = false; S.take = S.live = null; $('wide').classList.add('stale');
    setPlaying(S.playing); drawOver(); load();
  }
  async function load() {
    if (loading) return; loading = true;
    while (S.stale) {
      const { y, from, len, sa } = S, d = await analyse(from, len);
      if (!S.stale || S.y !== y || S.from !== from || S.len !== len || S.sa !== sa) continue;      // it has moved since
      S.stale = false; S.teacher = d.error ? null : d.teacher; S.segs = d.segs || []; S.cents = d.cents; S.a = 0; S.b = S.segs.length - 1; height.lo = null;
      if (d.error) status(d.error);
      $('from').value = S.from.toFixed(1); $('len').value = S.len.toFixed(1);
      player(audio, ticking(S.y.slice(Math.round(from * RATE), Math.round((from + len) * RATE)), from), RATE); save(); render(); mark(true);
    }
    loading = false; if (S.resume) { S.resume = false; if (held === null && !S.phase && !S.playing) playOn(); }
  }
  const audio = new Audio();
  const player = (el, y, rate) => { if (el.src) URL.revokeObjectURL(el.src); el.preload = 'auto'; el.src = URL.createObjectURL(wav(y, rate)); };
  function useWindow(keepSa) {
    S.len = Math.min(total(), Math.max(1, Math.min(30, S.len))); S.from = Math.max(0, Math.min(S.from, total() - S.len)); S.stale = false;
    const y = S.y.slice(Math.round(S.from * RATE), Math.round((S.from + S.len) * RATE));
    $('from').value = S.from.toFixed(1); $('len').value = S.len.toFixed(1);
    S.take = S.live = S.head = null; S.sel = false;
    if (!(song.currentTime >= S.from && song.currentTime < S.from + S.len)) song.currentTime = S.from;
    try {
      S.teacher = V.track(half(y));
      if (!keepSa) { S.sa = V.suggestSa(S.teacher); if (!S.mySaSet) S.mySa = S.sa; }
      label();
      status('Ready');
    } catch (e) { S.teacher = null; S.segs = []; status(e.message); }
    player(audio, ticking(y, S.from), RATE);
    save(); render(); mark(true); findDot();
  }
  function label() {
    S.segs = V.markTalam(V.segment(S.teacher, S.sa), S.teacher); S.cents = V.filled(S.teacher, S.sa); S.a = 0; S.b = S.segs.length - 1; S.sel = false;
    height.lo = null; $('sa').value = S.sa.toFixed(1); $('mySa').value = S.mySa.toFixed(1);
  }
  async function open(blob, name, old) {
    stop(); status('Opening…');
    try {
      const b = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
      const y = new Float32Array(b.length);
      for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < y.length; i++) y[i] += d[i] / b.numberOfChannels; }
      S.y = S.y0 = y; S.blob = blob; S.beat = old?.beat || null; S.env = M = null; pin = {};
    } catch (e) { status('This file could not be opened. Try mp3, m4a or wav.'); return; }
    S.name = name; $('name').textContent = name; loadSong(blob);
    if (old) { S.from = old.from; S.len = old.len; S.sa = old.sa; S.mySa = old.mySa; S.mySaSet = true; }
    else { S.mySaSet = false; S.len = Math.min(12, S.y.length / RATE); const first = S.y.findIndex((v) => Math.abs(v) > 0.03); S.from = Math.max(0, first / RATE - 0.3); }
    peaks = null;
    if (S.beat?.on) { const y = S.y; status('Setting the beat…'); const e = await evened(S.beat); if (S.y !== y) return; S.y = e.y; M = e; songSound(); }
    showBeat(); song.currentTime = S.from; useWindow(!!old);
  }

  // ---- Metronome ----
  // S.beat is what is remembered of a song: its beats (seconds in the recording as uploaded), the tala and where beat 1 is.
  // While it is on, S.y is the recording evened out to a steady beat, and every place on the screen is a place in that.
  // M holds the way from one to the other. The uploaded file and S.y0 never change.
  const B = window.Beat; let M = null, ear = null, asked = 0; const asks = new Map();
  function listener(op, data) {
    if (!ear) {
      const code = 'importScripts(' + JSON.stringify(document.querySelector('script[src^="beat.js"]').src) + ');const B=self.Beat;onmessage=(e)=>{const{id,op,y,env,period,pins,beats,rate}=e.data;let r;try{if(op==="env")r=B.onsets(y);else if(op==="find"){const t=period?{period,sure:1}:B.tempo(env);r={...t,beats:B.track(env,t.period,pins)}}else{const p=B.plan(beats,y.length/rate);r={...p,y:B.stretch(y,rate,p.src,p.dst)}}postMessage({id,r})}catch(x){postMessage({id,error:x.message})}}';
      ear = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
      ear.onmessage = (e) => { const [ok, no] = asks.get(e.data.id); asks.delete(e.data.id); e.data.error ? no(new Error(e.data.error)) : ok(e.data.r); };
    }
    const id = ++asked; return new Promise((ok, no) => { asks.set(id, [ok, no]); ear.postMessage({ id, op, ...data }); });
  }
  const evened = (beat) => listener('even', { y: S.y0, beats: beat.beats, rate: RATE });
  const heardIn = (t) => (M ? B.place(M.dst, M.src, t) : t), heardAt = (t) => (M ? B.place(M.src, M.dst, t) : t);      // to the uploaded recording and back
  // The clicks near a part: [seconds after its start, number in the tala]. Before the first and after the last they go on evenly.
  function clicks(at, from, to) {
    if (!M) return []; const b = M.beats, P = M.period, n = S.beat.tala, out = [], add = (t, i) => { t += S.beat.shift - at; if (t >= from && t < to) out.push([t, (((i - S.beat.one) % n) + n) % n + 1]); };
    for (let i = -1; b[0] + i * P + S.beat.shift - at >= from; i--) add(b[0] + i * P, i);
    b.forEach(add); for (let i = 1; b[b.length - 1] + i * P + S.beat.shift - at < to; i++) add(b[b.length - 1] + i * P, b.length - 1 + i);
    return out.sort((p, q) => p[0] - q[0]);
  }
  const knocks = {};
  function knock(y, list, rate = RATE) {      // adds the clicks to a sound
    for (const [t, n] of list) { const k = knocks[rate + (n === 1)] ??= B.click(rate, n === 1), o = Math.round(t * rate), v = n === 1 ? 0.5 : 0.32; for (let i = Math.max(0, -o); i < k.length && o + i < y.length; i++) y[o + i] = Math.max(-1, Math.min(1, y[o + i] + k[i] * v)); }
    return y;
  }
  const ticking = (y, from) => (M ? knock(y.slice(), clicks(from, -0.05, y.length / RATE)) : y);
  const songSound = () => loadSong(M ? wav(ticking(S.y, 0), RATE) : S.blob);
  // A count-in, then a part: with the teacher's sound, or the clicks alone for as long as a student may need.
  function counted(list, dur, rate, sound) {
    const inside = list.filter((c) => c[0] >= -0.03), first = inside[0] || [0, 1], P = list.period, tala = list.tala, n = tala === 3 ? 3 : 4, lead = [];
    const gap = first[0] < 0.25 * P ? 0 : first[0] - P;      // the count ends one beat before the first beat of the part
    for (let i = n; i > 0; i--) lead.push([(gap ? gap + P - i * P : first[0] - i * P), ((first[1] - 1 - i) % tala + 2 * tala) % tala + 1]);
    const start = lead[0][0] - 0.1, tail = sound ? 0.1 : dur * 0.6 + 8, k = sound ? 1 : 1 / rate, y = new Float32Array(Math.round((dur + tail - start) * k * RATE)); if (sound) y.set(sound.subarray(0, y.length - Math.round(-start * RATE)), Math.round(-start * RATE));
    knock(y, [...lead, ...inside.filter((c) => !lead.some((l) => Math.abs(l[0] - c[0]) < 0.05) && (!sound || c[0] < dur))].map(([t, m]) => [(t - start) * k, m]));
    return { sound: wav(y, RATE), before: -start * k, count: (t) => { const s = t / k + start; let c = 0; for (const l of lead) if (s >= l[0] - 0.02) c++; return s < 0 ? String(Math.max(1, n + 1 - Math.max(1, c))) : ''; } };
  }
  const beatsOf = (at, dur) => (M ? Object.assign(clicks(at, -0.03, dur * 1.6 + 8), { period: M.period, tala: S.beat.tala }) : null);
  function showBeat() {
    const on = !!M, b = S.beat; for (const id of ['beat', 'rec-beat']) { $(id).setAttribute('aria-pressed', on); $(id).lastChild.textContent = on ? Math.round(60 / M.period) : 'Beat'; }
    if (!b) return;
    $('bpm').textContent = M ? Math.round(60 / M.period) : ''; $('tala').value = b.tala; $('shift').textContent = Math.round(b.shift * 1000) + ' ms';
    $('beat-note').textContent = !M ? '' : b.unsure ? 'The beat was hard to hear. If the clicks are off, tap it.' : M.loose > 0.1 * M.beats.length ? 'In some places the teacher was too far from a steady beat. There the clicks follow the teacher.' : '';
  }
  // Change the beat or switch it on or off, staying at the same place in the song with the same green part.
  let setting = 0;
  async function useBeat(beat) {
    const id = ++setting, y0 = S.y0, a = heardIn(S.from), b = heardIn(S.from + S.len), at = heardIn(song.currentTime), part = S.sel ? [S.a, S.b].map((i) => heardIn(S.from + (S.segs[i].start + S.segs[i].end) / 2 * DT)) : null;
    let e = null; if (beat.on) { status('Setting the beat…'); e = await evened(beat); if (id !== setting || S.y0 !== y0) return false; }
    stop(); S.beat = beat; M = e; S.y = e ? e.y : S.y0; if (e) e.y = null; peaks = null; songSound();
    S.from = heardAt(a); S.len = heardAt(b) - S.from; song.currentTime = heardAt(at); useWindow(true);
    if (part && S.segs.length) { const [p, q] = part.map((t) => { const f = (heardAt(t) - S.from) / DT; let k = 0, d = 1e9; S.segs.forEach((s, i) => { const g = Math.abs((s.start + s.end) / 2 - f); if (!off(s) && g < d) { d = g; k = i; } }); return k; }); S.a = Math.min(p, q); S.b = Math.max(p, q); S.sel = true; render(); }
    showBeat(); return true;
  }
  const fresh0 = () => ({ tala: 8, one: 0, shift: 0, ...S.beat, on: true });
  // Find the beat. how.period: this tempo. how.pins: these places (taps). Keeps beat 1 near where it was.
  async function findBeat(how = {}) {
    const y0 = S.y0; if (!S.env) { const env = await listener('env', { y: half(y0) }); if (S.y0 !== y0) return null; S.env = env; }
    const r = await listener('find', { env: S.env, ...how }); if (S.y0 !== y0 || r.beats.length < 4) return null;
    const near = (t) => r.beats.reduce((k, v, i) => (Math.abs(v - t) < Math.abs(r.beats[k] - t) ? i : k), 0), old = S.beat, one = how.one !== undefined ? near(how.one) : old?.beats ? near(old.beats[Math.max(0, Math.min(old.beats.length - 1, old.one))]) : 0;
    return { sure: r.sure, beat: { ...fresh0(), beats: r.beats.map((t) => +t.toFixed(3)), one, unsure: !how.pins && !how.period && r.sure < 0.12 } };
  }
  const unclearBeat = 'The beat is not clear in this song. Press the button, then tap along.';
  async function switchOn(tell) {
    stop(); render(); if (S.beat?.beats) return useBeat({ ...S.beat, on: true });
    tell('Finding the beat…'); await wait(30);
    const f = await findBeat(); if (!f) { tell('Ready'); return false; }
    if (f.sure < B.CLEAR) { tell('Ready'); openBeat(unclearBeat); return false; }
    return useBeat(f.beat);
  }
  const beats = $('beats');
  function openBeat(note) { showBeat(); if (note) $('beat-note').textContent = note; $('beat-set').hidden = !M; $('beat-off').hidden = !M; $('beat-tap').textContent = 'Tap the beat'; if (!beats.open) beats.showModal(); }
  const fails = (e) => { status('Something went wrong: ' + e.message); };
  $('beat').onclick = async () => { if (M) { stop(); render(); status('Ready'); openBeat(); return; } $('beat').disabled = true; try { await switchOn(status); } catch (e) { fails(e); } $('beat').disabled = false; };
  // One change at a time; the dialog stays open so that the result can be heard and changed again.
  let changing = false;
  const change = async (fn) => { if (changing || !M) return; changing = true; $('beat-set').classList.add('wait'); try { const b = await fn(); if (b) await useBeat(b); } catch (e) { fails(e); } changing = false; $('beat-set').classList.remove('wait'); openBeat(); };
  $('tala').onchange = () => change(() => ({ ...S.beat, tala: +$('tala').value }));
  const again = (period) => change(async () => { const f = await findBeat({ period: Math.max(0.25, Math.min(2.4, period)) }); return f && { ...f.beat, unsure: S.beat.unsure }; });
  $('beat-half').onclick = () => again(M.period * 2); $('beat-double').onclick = () => again(M.period / 2);
  $('beat-less').onclick = () => again(60 / (60 / M.period - 1)); $('beat-plus').onclick = () => again(60 / (60 / M.period + 1));
  const later = (by) => change(() => ({ ...S.beat, shift: Math.max(-0.3, Math.min(0.3, +(S.beat.shift + by).toFixed(3))) })); $('beat-early').onclick = () => later(-0.02); $('beat-late').onclick = () => later(0.02);
  // Beat 1 at the white slider. Between two beats, the beats move there.
  $('beat-one').onclick = () => change(async () => {
    const t = heardIn(spot() - S.beat.shift), b = S.beat.beats; let k = 0; b.forEach((v, i) => { if (Math.abs(v - t) < Math.abs(b[k] - t)) k = i; });
    if (Math.abs(b[k] - t) < 0.25 * M.period) return { ...S.beat, one: k };
    const f = await findBeat({ period: M.period, pins: [t], one: t }); return f?.beat;
  });
  const hearBeat = () => { if (S.playing) { stop(); render(); status('Ready'); } else playOn(); }; $('beat-play').onclick = hearBeat;
  // Tapping along. The song plays as uploaded, without clicks. Done by itself two and a half beats after the last tap.
  let taps = null, tapEnd = 0;
  $('beat-tap').onpointerdown = async (e) => {
    e.preventDefault(); if (changing) return;
    if (!taps) {
      taps = []; $('beat-set').hidden = true; changing = true; if (S.beat?.on && M) await useBeat({ ...S.beat, on: false }); changing = false;
      $('beat-tap').textContent = 'Tap here on every beat'; $('beat-note').textContent = 'At least 8 taps, then stop.'; if (looping()) { $('loop').click(); taps.loop = true; } playOn(); return;
    }
    if (!S.playing) return; taps.push(now(song)); $('beat-tap').textContent = String(taps.length); clearTimeout(tapEnd);
    const d = taps.length > 1 ? (taps[taps.length - 1] - taps[0]) / (taps.length - 1) / speed() : 1; tapEnd = setTimeout(tapped, Math.max(1500, 2500 * d));
  };
  $('beat-tap').onclick = (e) => { if (e.detail === 0) $('beat-tap').onpointerdown(e); };      // from a keyboard
  function endTaps() { const t = taps; taps = null; clearTimeout(tapEnd); if (t?.loop && !looping()) $('loop').click(); return t; }
  async function tapped() {
    const t = endTaps(); stop(); render(); status('Ready'); if (!t) return;
    const d = t.slice(1).map((v, i) => v - t[i]), P = V.median(d); if (t.length < 8 || !(P > 0.2 && P < 3) || d.filter((v) => Math.abs(v / P - 1) > 0.3).length > d.length * 0.25) { openBeat(t.length < 8 ? 'Only ' + t.length + ' taps. At least 8 are needed.' : 'The taps were uneven. Once more.'); return; }
    $('beat-tap').textContent = 'Setting the beat…'; changing = true;
    try { const f = await findBeat({ period: P, pins: t, one: t[0] }); if (f) await useBeat(f.beat); } catch (e) { fails(e); } changing = false; openBeat();
  }
  $('beat-off').onclick = async () => { if (taps) endTaps(); stop(); render(); status('Ready'); if (M) await useBeat({ ...S.beat, on: false }); beats.close(); };
  $('beat-close').onclick = () => beats.close(); beats.onclick = (e) => { if (e.target === beats) beats.close(); };
  beats.addEventListener('close', () => { endTaps(); if (S.playing) { stop(); render(); status('Ready'); } });

  // ---- Drawing ----
  let peaks = null;
  const fit = (cv) => {
    const r = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
    cv.width = w * r; cv.height = h * r;
    const g = cv.getContext('2d'); g.scale(r, r);
    return [g, w, h];
  };
  const clock = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  const SCALE = 6;      // pixels for a second of the song; longer songs scroll
  function drawOver() {
    if (!S.y) return;
    const dur = total(); $('reel-in').style.width = Math.max($('reel').clientWidth, dur * SCALE + 28) + 'px';
    $('over').style.width = Math.min($('reel').clientWidth, $('strip').clientWidth) + 'px';
    const [g, w, h] = fit($('over')); if (!w) return;
    const full = $('strip').clientWidth, o = Math.round($('over').getBoundingClientRect().left - $('strip').getBoundingClientRect().left);
    if (!peaks || peaks.length !== full) { const st = S.y.length / full; peaks = Array.from({ length: full }, (_, x) => { let m = 0; for (let i = Math.floor(x * st); i < (x + 1) * st; i += 8) m = Math.max(m, Math.abs(S.y[i] || 0)); return m; }); peaks.top = peaks.reduce((p, q) => Math.max(p, q), 0) || 1; }
    const a = S.from / dur * 100, b = (S.from + S.len) / dur * 100;
    for (let x = 0; x < w; x++) { const k = Math.max(1, (peaks[x + o] || 0) / peaks.top * (h - 12)), at = (x + o) / full * 100; g.fillStyle = at >= a && at <= b ? '#f0cdd6' : '#83405a'; g.fillRect(x, (h - k) / 2, 1, k); }
    $('sel').style.left = $('g0').style.left = a + '%'; $('sel').style.width = b - a + '%'; $('g1').style.left = b + '%';
    [['g0', S.from], ['g1', S.from + S.len]].forEach(([id, t]) => { const e = $(id); e.setAttribute('aria-valuemin', 0); e.setAttribute('aria-valuemax', dur.toFixed(1)); e.setAttribute('aria-valuenow', t.toFixed(1)); e.setAttribute('aria-valuetext', clock(t)); });
    // Lines from the yellow part to the graph: the graph is its close-up.
    const W = $('wedge').clientWidth, L = $('wedge').getBoundingClientRect().left, x = $('strip').getBoundingClientRect().left - L, lo = $('reel').getBoundingClientRect().left - L, fitIn = (v) => Math.max(lo, Math.min(W, v)), l = fitIn(x + a * full / 100 - 14), r = fitIn(x + b * full / 100 + 14);
    $('wedge').setAttribute('viewBox', `0 0 ${W} 24`); $('wedge').innerHTML = `<path d="M${l} 0L2 24H${W - 2}L${r} 0Z" fill="#ffa53d2e"/><path d="M${l} 0L2 24M${r} 0L${W - 2} 24" stroke="#ffa53d" stroke-width="2" fill="none"/>`;
    $('wedge').style.visibility = r - l < 2 ? 'hidden' : '';
    mark();
  }
  // Scroll the track to the white slider.
  const findDot = () => { const r = $('reel'), x = spot() / total() * $('strip').clientWidth + 14 - r.scrollLeft; if (x < 10 || x > r.clientWidth - 10) r.scrollLeft += x - r.clientWidth * 0.2; };
  // The white slider, in both places. Bring it into view on the graph when asked, and keep it still there while music plays.
  function mark(into) {
    if (!S.y) return;
    const t = spot(), dur = total(), at = Math.max(0, Math.min(S.len, t - S.from)), s = $('scroll'), W = $('wide').clientWidth;
    $('now').style.left = $('dot').style.left = t / dur * 100 + '%'; $('line').style.left = $('gdot').style.left = at / S.len * 100 + '%';
    const px = at / S.len * W; $('gdot').style.setProperty('--e', Math.max(0, 12 - px) - Math.max(0, 12 - (W - px)) + 'px');      // the dot stays whole at either end
    $('time').textContent = clock(t) + ' / ' + clock(dur); { const full = $('strip').clientWidth, x = t / dur * full, wide = 96; $('time').style.left = (x + 16 + wide > full + 14 ? x - 16 - wide : x + 16) + 'px'; $('time').style.textAlign = x + 16 + wide > full + 14 ? 'right' : 'left'; }
    [['dot', t, 0, dur], ['gdot', t, S.from, S.from + S.len]].forEach(([id, v, a, b]) => { const e = $(id); e.setAttribute('aria-valuemin', a.toFixed(1)); e.setAttribute('aria-valuemax', b.toFixed(1)); e.setAttribute('aria-valuenow', v.toFixed(1)); e.setAttribute('aria-valuetext', clock(v)); });
    if (into && held === null && (S.playing || S.phase)) { const r = $('reel'), x = t / dur * $('strip').clientWidth + 14 - r.scrollLeft; if (x > r.clientWidth - 24 && x < r.clientWidth) r.scrollLeft += x - 40; }      // turn the page as the song plays on, unless the track was scrolled away
    if (into) { const x = at / S.len * W - s.scrollLeft; if (S.head !== null || !song.paused || x < 20 || x > s.clientWidth - 20) s.scrollLeft = at / S.len * W - s.clientWidth * 0.4; }
    if (!S.stale) [...$('names').children].forEach((b, k) => b.classList.toggle('now', at >= S.segs[k]?.start * DT && at < S.segs[k]?.end * DT));
  }
  const span = () => [0, S.len];      // the graph shows the yellow part, no more and no less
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
  // How low and how high the graph goes: where the tune is, and every note near enough to belong to it. Slips far away do not count.
  const band = (level, inside) => {
    if (band.of !== S.segs || band.talam !== S.noTalam) {
      const p = []; for (const s of level) for (let i = s.start; i < s.end; i++) if (!isNaN(S.teacher.f0[i])) p.push(S.cents[i]);
      const r = V.mainRange(p), low = Math.min(...inside), high = Math.max(...inside); band.of = S.segs; band.talam = S.noTalam; band.is = [low - 200, high + 200];
      if (r && S.noTalam) {
        let [a, b] = r; for (const s of level) if ((s.end - s.start) * DT > 0.15) for (const c of [s.m.centre, ...s.m.pulls]) { if (c < r[0] && c > r[0] - 1400) a = Math.min(a, c); if (c > r[1] && c < r[1] + 1400) b = Math.max(b, c); }
        const gap = Math.max(0, 700 - (b - a)) / 2 + 100; band.is = [a - gap, b + gap];
      }
    }
    return band.is;
  };
  function drawChart() {
    const cv = $('chart'), [g, w, h] = fit(cv);
    if (!S.segs.length || !w) return;
    const [t0, t1] = span(), full = $('wide').clientWidth, left = $('scroll').scrollLeft, X = (t) => (t - t0) / (t1 - t0) * full - left;
    const seen = S.segs.filter((s) => !off(s)), level = seen.filter((s) => !s.far), inside = (level.length ? level : S.segs).flatMap((s) => [s.m.centre, ...s.m.pulls]);   // not brief tracking slips
    const [low, high] = band(level, inside); let lo = low, hi = high;
    if (S.zoom > 1) {
      const a = (t0 + left / full * (t1 - t0)) / DT, b = a + w / full * (t1 - t0) / DT, near = [];
      for (const s of level) for (let i = Math.max(s.start, Math.floor(a)); i < Math.min(s.end, b); i++) if (!isNaN(S.teacher.f0[i]) && S.cents[i] >= low && S.cents[i] <= high) near.push(S.cents[i]);
      [lo, hi] = room(near) || [height.lo ?? lo, height.hi ?? hi];
    }
    if (height.lo === null) { height.lo = lo; height.hi = hi; }
    height.lo += (lo - height.lo) * 0.25; height.hi += (hi - height.hi) * 0.25;
    if (Math.abs(lo - height.lo) + Math.abs(hi - height.hi) > 4) { cancelAnimationFrame(height.again); height.again = requestAnimationFrame(drawChart); } else { height.lo = lo; height.hi = hi; }
    lo = height.lo; hi = height.hi;
    const Y = (c) => Math.max(3, Math.min(h - 3, (hi - c) / (hi - lo) * h));
    // One guide line for each swara the teacher holds or reaches.
    const used = new Set((level.length ? level : S.segs).flatMap((s) => [s.m.centre, ...s.m.pulls]).map((c) => Math.round(c / 100) * 100));
    const guides = S.zoom > 1 ? steps(lo, hi) : [...used].filter((c) => c > lo && c < hi).sort((a, b) => b - a);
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
    // A small arrow where a swara is below or above what is shown.
    g.fillStyle = '#c59aa8';
    for (const s of seen) { const c = s.m.centre, x = X((s.start + s.end) / 2 * DT); if (c >= lo && c <= hi || x < -9 || x > w + 9) continue; const y = c < lo ? h - 3 : 3, d = c < lo ? -8 : 8; g.beginPath(); g.moveTo(x, y); g.lineTo(x - 6, y + d); g.lineTo(x + 6, y + d); g.fill(); }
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
      b.className = (r ? (bad ? 'bad' : 'ok') : '');
      b.append(pretty(s.name));
      // Main swara, its small letters, and after a try what went wrong. In a wide box the letters go beside the swara.
      const w = (s.end - s.start) * DT / (t1 - t0) * $('wide').clientWidth, el = (c, t) => { const m = document.createElement('small'); m.className = c; m.textContent = t; return m; }, beside = bad && w > 58 && small(s, S.cents, w - 40), under = !(bad && w > 58) && small(s, S.cents, w - 6);
      if (beside) { const line = document.createElement('span'); line.append(b.firstChild, el('touch', ' ' + beside)); b.append(line); } else if (under) b.append(el('touch', under));
      if (bad && w > 58) b.append(el('', SHORT[r.issues[0][0]]));
      b.onclick = () => { if (!S.stale) choose(i, i); };
      return b;
    }));
    if (keep !== undefined) box.children[keep]?.focus({ preventScroll: true });
    $('wide').classList.toggle('stale', S.stale); drawBox(); mark();
    setPlaying(S.playing);
    const list = shownTake() ? S.take.results.map((r, i) => ({ r, i })).filter((x) => x.r) : [], bad = list.filter((x) => x.r.issues.length);
    $('hint').hidden = !!list.length;
    $('score').textContent = !list.length ? '' : S.take.same ? list.length - bad.length + ' of ' + list.length + ' right' : 'Very different. Check My Sa.';
    if (list.length && S.take.mixed) { const e = document.createElement('small'); e.textContent = 'The teacher was loud, so this is less sure.'; $('score').append(e); }
    const shown = S.allNotes ? bad : bad.slice(0, 4);
    $('notes').replaceChildren(...shown.map(({ r, i }) => note(i, r)));
    $('more').hidden = shown.length === bad.length; $('more').textContent = 'Show all ' + bad.length;
  }
  // One mistake per row: the swara, what happened, and a tap to practise it.
  function note(i, r, name = S.segs[i].name, go) {
    const el = (t, text) => { const e = document.createElement(t); if (text) e.textContent = text; return e; };
    const row = el('li'), b = el('button'), text = el('span');
    const lines = r.issues.flatMap((x) => x[1].split('; '));
    text.append(...lines.slice(0, 2).map((t) => el('span', pretty(t[0].toUpperCase() + t.slice(1)))));
    if (lines.length > 2) text.append(el('span', '+' + (lines.length - 2) + ' more'));
    b.append(el('b', pretty(name)), text, el('span', '›'));
    b.onclick = go || (() => { if (S.phase) { stop(); status('Ready'); } choose(i, i); song.currentTime = S.from + S.segs[i].start * DT + 0.001; mark(); show(i); });
    row.append(b);
    return row;
  }
  const show = (i) => { const [t0, t1] = span(), s = $('scroll'); s.scrollLeft = (S.segs[i].start * DT - t0) / (t1 - t0) * $('wide').clientWidth - s.clientWidth / 3; scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  // ---- Green box: a smaller part of the graph ----
  const swaras = () => S.segs.map((s, i) => i).filter((i) => !off(S.segs[i]));
  function drawBox() {
    const W = $('wide').clientWidth, on = (S.sel || S.hands) && S.segs.length > 0;
    for (const id of ['box', 'dim0', 'dim1', 'b0', 'b1', 'clear']) $(id).hidden = !on || (S.hands && id.length !== 3 && id.length !== 4);
    [...$('names').children].forEach((b, i) => { const in_ = on && i >= S.a && i <= S.b; b.classList.toggle('in', in_); b.setAttribute('aria-pressed', in_); });
    if (!on) return;
    const x0 = S.segs[S.a].start * DT / S.len * W, x1 = S.segs[S.b].end * DT / S.len * W;
    $('box').style.left = $('dim0').style.width = x0 + 'px'; $('box').style.width = x1 - x0 + 'px'; $('dim1').style.left = x1 + 'px'; $('clear').style.left = Math.max(0, Math.min(W - 44, x1 - 22)) + 'px';
    [['b0', x0, x0 - 32, S.a], ['b1', x1, x1 - 12, S.b]].forEach(([id, x, l, i]) => { const e = $(id), at = Math.max(0, Math.min(W - 44, l)); e.style.left = at + 'px'; e.style.setProperty('--k', Math.max(11, Math.min(33, x - at)) + 'px'); e.setAttribute('aria-valuemin', 1); e.setAttribute('aria-valuemax', S.segs.length); e.setAttribute('aria-valuenow', i + 1); e.setAttribute('aria-valuetext', pretty(S.segs[i].name)); });
  }
  // Selecting never moves the white slider.
  function choose(a, b) { if (S.phase || !audio.paused || !mine.paused || !song.paused) { stop(); status('Ready'); } S.a = a; S.b = b; S.sel = true; S.moved = false; render(); }
  const clearBox = () => { S.sel = false; S.a = 0; S.b = S.segs.length - 1; };
  // Tapping the graph moves the white slider there, and nothing else.
  function tap(t) { if (S.stale) return; const on = S.playing; if (on || S.phase || !mine.paused) { stop(); render(); status('Ready'); } song.currentTime = S.from + Math.max(0, Math.min(S.len - 0.02, t + 0.001)); S.moved = true; mark(); if (on) playOn(); }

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
      if (mic.keep) mic.raw.push(d);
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
  const listen = (keep = false) => { mic.keep = keep; mic.n = 0; mic.raw = []; mic.pos = 0; mic.on = true; };
  const closeMic = () => { if (mic) { mic.on = false; mic.guide.pause(); mic.stream.getTracks().forEach((t) => t.stop()); mic.ctx.close(); mic = null; } };
  // Playing along through the speaker, the microphone hears the teacher too. That sound is taken out, and only what is left
  // is marked. ALONE: so much of it is the teacher that nobody was playing. MIXED: enough to make the marks less sure.
  const ALONE = 0.86, MIXED = 0.5, ONLY = 'Only the teacher was heard';
  const lately = () => { const from = Math.max(0, mic.n - 4 * V.SR), a = mic.y.slice(from, mic.n), s = V.speakerShare(a, mic.played.slice(from, mic.n)); return s(0, a.length) >= 0.8; };
  function own() {
    const y = mic.y.slice(0, mic.n), played = mic.played.slice(0, mic.n), s = V.speakerShare(y, played);
    if (!s.heard && s(0, y.length) < 0.3) return null;      // headphones, or too quiet to matter
    const o = V.removeTeacher(y, played); if (!s.heard && o.share(0, y.length) < 0.52) return null; o.all = o.share(0, y.length); o.mixed = o.all > MIXED; return o;
  }
  // Newly heard frames, as pitches in Hz (NaN when quiet or unclear).
  function* heard(from) {
    for (let f = from; f * V.HOP + 400 < mic.n; f++) {
      let s = 0; const c = f * V.HOP;
      for (let i = Math.max(0, c - 128); i < c + 128; i++) s += mic.y[i] ** 2;
      yield Math.sqrt(s / 256) > 0.003 ? V.pitchNow(mic.y, c) : NaN;
    }
  }

  // ---- Practice ----
  // Keep the graph moving with the music.
  function follow(t) { S.head = t; mark(true); drawChart(); }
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
  // Pause and continue in the middle of a try. The microphone stops listening too, so nothing is marked as missed.
  const unpaused = async (run) => { while (S.paused && run === S.run) await frame(); };
  function pause() {
    S.paused = true; S.turn++; if (!/^\d$/.test($('status').textContent)) S.before = $('status').textContent;
    if (S.el) { S.el.pause(); if (mic) mic.on = false; }
    $('go').textContent = 'Continue'; status('Paused');
  }
  async function goOn() {
    const run = S.run, turn = ++S.turn, el = S.el; S.paused = false; $('go').textContent = 'Pause';
    if (!el) { status(S.before); return; }
    if (S.phase === 'you') { await countIn(run, turn); if (run !== S.run || turn !== S.turn) return; mic.on = true; }      // clicks again, to come in together
    status(S.before); el.play().catch(() => {});
  }
  // With the metronome: counts in on the beat and lets the clicks go on alone. Returns when it is time to play.
  const setGuide = (blob) => { if (mic.sound) URL.revokeObjectURL(mic.sound); mic.guide.src = mic.sound = URL.createObjectURL(blob); };
  async function countWith(list, dur, rate, run, say) {
    const led = counted(list, dur, rate, null); setGuide(led.sound); await begin(mic.guide, 0, 1, run);
    for (let t = 0; run === S.run && (t = now(mic.guide)) < led.before - 0.25;) { say(led.count(t)); await frame(); }
    return run === S.run;
  }
  // Three clicks, so both can start together.
  async function countIn(run, turn, say = status) {
    const here = () => run === S.run && (turn === undefined || turn === S.turn);
    for (let n = 3; n > 0 && here(); n--) {
      if (turn === undefined) { await unpaused(run); if (!here()) return; }
      say(String(n));
      const o = mic.ctx.createOscillator(), g = mic.ctx.createGain(), t = mic.ctx.currentTime;
      o.frequency.value = 1000; g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      o.connect(g).connect(mic.ctx.destination); o.start(t); o.stop(t + 0.07);
      await wait(700);
    }
  }
  const frame = () => new Promise((r) => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); r(); }); });
  function stop(keepMic) { if (S.hands) { S.hands = false; S.head = null; if (!S.stale && S.segs[S.a]) { song.currentTime = S.from + S.segs[S.a].start * DT; S.moved = true; } clearBox(); } if (starting !== null) { if (held === starting) { held = null; song.currentTime = starting; } starting = null; } if (S.head !== null) song.currentTime = S.from + S.head; S.run++; S.turn++; S.paused = false; S.el = null; S.phase = ''; setPlaying(false); audio.pause(); mine.pause(); pauseSong(); if (!keepMic) closeMic(); else if (mic) { mic.on = false; mic.guide.pause(); } S.live = S.head = null; $('go').textContent = 'Start'; }
  const mine = new Audio();
  async function play(el, t0, t1, rate, run, each) {
    el.pause(); S.el = el; await begin(el, t0, rate, run);
    while (run === S.run && !el.ended) { const t = now(el); if (t >= t1) break; each(t); await frame(); }
    if (run === S.run) S.el = null;
    el.pause();
  }
  // Take turns without touching anything: the song goes by in phrases of about 5 seconds that end between swaras. A yellow
  // part of 8 seconds or less is one phrase, so its size sets the size of the phrases.
  const cut = () => { const s = S.segs[S.segs.length - 1]; return S.segs.length > 1 && S.from + S.len < total() - 0.1 && s.end * DT > S.len - 0.15 && s.start * DT > 1; };      // the last swara goes on past the yellow part
  function phrase(a) {
    const last = S.segs.length - 1 - (cut() ? 1 : 0), t = (i) => S.segs[i].end * DT - S.segs[a].start * DT; let best = last, score = -Infinity;
    if (last <= a) { S.a = S.b = a; return; }
    if (S.len > 8 && t(last) > 6.5) for (let i = a; i < last; i++) {
      const d = t(i), s = Math.min(1, S.segs[i].end * DT - S.segs[i].start * DT) - Math.abs(d - 5) * 0.3 - (t(last) - d < 2 ? 5 : 0) - (d < 2.5 ? 5 : 0);
      if (s > score) { score = s; best = i; }
    }
    S.a = a; S.b = best;
  }
  // The yellow part goes on to this place. Gives the first swara there (-1 if there is none), or false at the end of the song.
  async function moveOn(t, alive) {
    if (S.from + S.len > total() - 0.1) return false;
    S.from = Math.min(t, total() - S.len); S.stale = true; S.sel = false; S.take = S.live = null; $('wide').classList.add('stale'); setPlaying(S.playing); drawOver(); load();
    while (S.stale) { await frame(); if (!alive()) return false; }
    const r = $('reel'), x = S.from / total() * $('strip').clientWidth - r.scrollLeft; if (x < 0 || x + S.len * SCALE > r.clientWidth - 20) r.scrollLeft += x - 30;
    return S.segs.findIndex((s) => s.start * DT >= t - S.from - 0.05 && !off(s));
  }
  // Next: on to the part after this one, and go on listening or practising there. A green part moves on by as many swaras as it has.
  async function skip() {
    const practice = !!S.phase, hands = S.hands, sel = S.sel, a = S.a, b = S.b, size = b - a; stop(true);
    if (hands) { cycle([a, b]); return; }
    const run = S.run, alive = () => run === S.run, last = () => S.segs.length - 1; S.phase = 'wait'; setPlaying(false); status('Next');
    let i = sel ? S.segs.findIndex((s, k) => k > b && !off(s)) : -1, t = S.from + S.len;
    if (i < 0) { i = await moveOn(t, alive); if (!alive()) return; if (i === false) { stop(); render(); status('End of the song'); return; } }
    else t = S.from + S.segs[i].start * DT;
    if (i >= 0) { S.a = i; S.b = sel ? Math.min(last(), i + size) : last(); S.sel = sel; if (sel) t = S.from + S.segs[i].start * DT; }
    song.currentTime = t; S.head = null; S.moved = false; render(); mark(true);
    if (practice && i >= 0) cycle(null, true); else playOn();
  }
  async function next(alive) {
    for (let guard = 0; guard < 200; guard++) {
      if (S.b < S.segs.length - 1 - (cut() ? 1 : 0)) phrase(S.b + 1);
      else {
        const t = cut() && S.b < S.segs.length - 1 ? S.from + S.segs[S.segs.length - 1].start * DT : S.from + S.len, i = await moveOn(t, alive);
        if (i === false) return false;
        S.b = S.segs.length - 1; if (i < 0) continue;
        phrase(i);
      }
      if (S.segs.slice(S.a, S.b + 1).some((s) => !off(s))) return true;
    }
    return false;
  }
  async function cycle(after, here) {
    const run = ++S.run, alive = () => run === S.run;
    audio.pause(); mine.pause(); pauseSong();
    $('go').textContent = 'Pause'; S.phase = 'wait'; render(); status('Allow the microphone');
    try { await getMic(); } catch (e) { if (alive()) { stop(); status(e.message); } return; }
    if (!S.sel && !here) {      // from the white slider if it was moved, else the whole yellow part
      clearBox(); const at = (song.currentTime - S.from) / DT, i = S.segs.findIndex((s) => s.end > at + 5);
      if (S.moved && i > 0) S.a = i;
    }
    S.moved = false; S.hands = !along() && !S.sel;
    let n = 0, silent = 0;
    const over = (say) => { stop(); render(); status(say); };      // the end of the song
    if (S.hands) { if (after) [S.a, S.b] = after; else phrase(S.a); if (after && !(await next(alive))) { if (alive()) over('End of the song'); return; } render(); }
    try {
      while (alive()) {
        await unpaused(run); if (!alive()) return;
        n++; $('go').textContent = 'Pause';
        const t0 = S.segs[S.a].start * DT, t1 = S.segs[S.b].end * DT, together = along(), rate = speed(), want = (t1 - t0) / rate;
        let done = 0, start = -1, lastHeard = 0, voiced = 0, ended = false, check = 4, echo = null;
        const pull = () => {
          for (const f of heard(done)) {
            if (!isNaN(f)) { if (start < 0) start = done; lastHeard = done; voiced++; }
            if (together || start >= 0) { const t = t0 + (done - (together ? 0 : start)) * DT * rate; const c = 1200 * Math.log2(f / S.mySa); S.live.push(isNaN(f) || t > t1 ? null : [t, c, matches(t, c)]); }
            done++;
          }
        };
        const show = follow;
        if (together) {
          const led = M && counted(beatsOf(S.from + t0, t1 - t0), t1 - t0, rate, S.y.subarray(Math.round((S.from + t0) * RATE), Math.round((S.from + t1) * RATE))), shiftT = led ? led.before - t0 : 0; let lead = !!led;
          S.phase = 'you'; render(); if (led) setGuide(led.sound); else { mic.guide.src = audio.src; await countIn(run); if (!alive()) return; status('Together, try ' + n); listen(); }
          S.live = []; recent.length = 0;
          const live = S.live; if (n === 1) S.live = [];   // no colours until the first check has passed
          await play(mic.guide, led ? 0 : t0, t1 + shiftT, rate, run, (g) => {
            const t = g - shiftT; if (lead) { if (t < t0) { if (!S.paused) status(led.count(g)); return; } lead = false; status('Together, try ' + n); listen(); }
            const now = S.live; S.live = live; pull(); S.live = now;
            if (done * DT > check) { if (start >= 0 && !lately()) { check = Infinity; S.live = live; } else check += 3; }      // no colours for the teacher's own sound
            show(t);
          });
          if (!alive()) return;
          await wait(400); if (!alive()) return; pull(); status('Checking…'); await frame(); if (!alive()) return;
          if (start >= 0) echo = own(); if (echo?.all >= ALONE) { stop(); S.take = null; render(); status(ONLY); return; }
        } else {
          S.phase = 'teacher'; status('Teacher'); S.live = null; render();
          await play(audio, t0, t1, rate, run, show);
          if (!alive()) return;
          await wait(250); if (!alive()) return;
          S.phase = 'you'; S.live = []; recent.length = 0; S.finish = false;
          if (M) { $('go').textContent = 'Pause'; if (!(await countWith(beatsOf(S.from + t0, t1 - t0), t1 - t0, rate, run, status))) return; }
          status('Your turn, try ' + n); $('go').textContent = 'Done'; listen();
          const began = performance.now();
          while (alive() && !ended) {
            await frame(); if (!alive()) return; pull();
            const t = start < 0 ? 0 : (done - start) * DT, quiet = (done - lastHeard) * DT;
            show(Math.min(t1, t0 + t * rate));
            ended = S.finish || (start < 0 ? performance.now() - began > 12000 : (quiet > 1 && t > 0.8 * want) || quiet > 4 || t > 1.5 * want + 1.5);
          }
          if (!alive()) return; mic.guide.pause();
        }
        mic.on = false; $('go').textContent = 'Pause'; S.live = S.head = null; mark(true);
        if (S.hands && (start < 0 || voiced < Math.min(20, 0.2 * want / DT)) && !silent++) { S.phase = 'wait'; status('Nothing heard. Once more'); await wait(1500); continue; }
        if (start < 0 || voiced < Math.min(20, 0.2 * want / DT)) { stop(); S.take = null; render(); status('Nothing heard'); return; }
        S.phase = 'wait'; const good = grade(echo);
        if (S.hands) {
          silent = 0; render(); status(good ? 'Matched' : tried(n)); await wait(good ? 1200 : 2200); if (!alive()) return; await unpaused(run); if (!alive()) return;
          if (good || !looping()) { const say = good ? 'Matched, try ' + n : tried(n); n = 0; if (!(await next(alive))) { if (alive()) over(say); return; } }
          continue;
        }
        if (good) { stop(); render(); status(S.take.mixed ? 'Teacher too loud to tell' : 'Matched, try ' + n); return; }
        render(); status(tried(n));
        if (!looping()) { stop(); render(); status(tried(n)); return; }
        S.phase = 'wait'; await wait(2200);
      }
    } catch (e) { if (alive()) { stop(); render(); status('Something went wrong: ' + e.message); } }
  }
  const tried = (n) => { const k = S.take.results.slice(S.take.a, S.take.b + 1).filter((x) => x?.issues.length).length; return 'Try ' + n + (k ? ', ' + k + ' to fix' : ''); };
  // Mark a recording against the teacher. Used by practice and by the Record screen.
  function judge(teacher, sa, y, mySa, segs, echo) {
    const st = V.track(y), r = V.compare(teacher, sa, st, mySa, { segments: segs, k: +$('strict').value }), list = [], lines = [];
    r.results.forEach((x, i) => {
      if (echo && x.span && echo.share(x.span[0] * V.HOP, x.span[1] * V.HOP) > 0.9) { x.issues = [['missed', 'not heard']]; }
      if (off(segs[i])) { list.push(null); return; }
      if (S.noTalam) x.issues = x.issues.filter((q) => q[0] !== 'extra' || !/^extra \.*S'*$/.test(q[1]));      // the student's own talam strings
      list.push(x); if (!x.span) return;
      const pts = [];
      for (let f = x.span[0]; f < x.span[1]; f++) { const w = r.warp[f - r.studentStart]; pts.push(isNaN(st.f0[f]) || w === undefined ? null : [(r.teacherStart + w) * DT, r.cents[f]]); }
      lines.push({ i, ok: !x.issues.length, pts });
    });
    return { list, lines, r };
  }
  const unclear = (segs) => segs.map((s) => (off(s) ? null : { issues: [['unclear', 'not clear enough to judge']] }));
  function grade(echo) {
    const y = echo ? echo.y : mic.y.slice(0, mic.n), segs = S.segs.slice(S.a, S.b + 1);
    const before = S.hands && S.take?.results.length === S.segs.length ? S.take : null, all = before ? before.results.slice() : S.segs.map(() => null);      // hands-free, the marks add up
    S.allNotes = false;
    try {
      const { list, lines, r } = judge(S.teacher, S.sa, y, S.mySa, segs, echo); list.forEach((x, i) => { all[S.a + i] = x; });
      S.take = { results: all, lines: [...(before ? before.lines.filter((l) => l.i < S.a || l.i > S.b) : []), ...lines.map((l) => ({ ...l, i: S.a + l.i }))], a: S.a, b: S.b, same: r.samePhrase, mixed: !!echo?.mixed };
      return list.every((x) => !x || !x.issues.length);
    } catch (e) {
      unclear(segs).forEach((x, i) => { all[S.a + i] = x; }); S.take = { results: all, lines: [], a: S.a, b: S.b, same: true };
      return false;
    }
  }
  const hear = async (el, t0, t1, rate) => { stop(); const run = S.run; render(); findDot(); try { await play(el, t0, t1, rate, run, (t) => { if (el === audio) follow(t); }); } catch (e) { status('Sound could not play.'); } if (run === S.run) { S.head = null; follow(null); } };

  // ---- Record ----
  // A screen of its own for one part of a song. R.part holds all it needs (the teacher's sound, pitch and swaras), so a saved
  // recording opens the same whatever song is on the main screen. One recording is kept, and only a finished one replaces it.
  const R = { part: null, other: null, head: null, live: null, state: '', unsaved: false }, tutor = new Audio(), rec = $('record');
  const samePart = (a, b) => a && b && a.name === b.name && (a.beat || '') === (b.beat || '') && Math.abs(a.at - b.at) < 0.06 && Math.abs(a.dur - b.dur) < 0.06;
  const partTake = () => (kept && samePart(kept.part, R.part) ? kept : null);
  const say = (t) => { $('rec-status').textContent = t; };
  const where = (p) => clock(p.at) + ' to ' + clock(p.at + p.dur), right = (t) => { const all = t.results.filter(Boolean); return all.filter((x) => !x.issues.length).length + ' of ' + all.length + ' right'; };
  async function partNow() {
    const a = S.sel ? S.a : 0, b = S.sel ? S.b : S.segs.length - 1, ta = S.segs[a].start, tb = S.segs[b].end, at = S.from + ta * DT;
    const segs = S.segs.slice(a, b + 1).map((s) => ({ ...s, start: s.start - ta, end: s.end - ta }));
    return { name: S.name, at, dur: (tb - ta) * DT, clicks: beatsOf(at, (tb - ta) * DT), beat: M ? [M.period, S.beat.tala, S.beat.one, S.beat.shift].join() : '', sa: S.sa, segs, cents: S.cents.slice(ta, tb), teacher: { f0: S.teacher.f0.slice(ta, tb), plucks: Array.from(S.teacher.plucks).filter((p) => p >= ta && p < tb).map((p) => p - ta), n: tb - ta },
      period: M?.period, tala: S.beat?.tala, sound: await wav(ticking(S.y.slice(Math.round(at * RATE), Math.round((S.from + tb * DT) * RATE)), at), RATE).arrayBuffer() };
  }
  const load1 = (el, buf) => { if (el.src) URL.revokeObjectURL(el.src); el.preload = 'auto'; el.src = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })); };
  function setPart(p) { R.part = p; R.head = R.live = null; R.all = false; load1(tutor, p.sound); const t = partTake(); if (t) load1(mine, t.sound); $('rec-wide').scrollLeft = 0; }
  async function openRecord() {
    stop(); render(); status('Ready'); R.state = ''; R.other = null;
    const now = S.segs.length && !S.stale ? await partNow() : null;
    setPart(now || kept.part); if (now && kept && !samePart(now, kept.part)) R.other = kept.part;
    say(partTake() ? 'Your recording' : 'Ready'); rec.showModal(); $('rec-body').scrollTop = 0; drawRecord();
  }
  function drawRecord() {
    const p = R.part, t = partTake(), busy = R.state; if (!p) return;
    $('rec-part').textContent = p.name.replace(/\.[^.]+$/, '') + ', ' + where(p);
    const rows = t && !busy ? t.results.map((r, i) => ({ r, i })).filter((x) => x.r?.issues.length) : [], shown = R.all ? rows : rows.slice(0, 4);
    $('rec-score').textContent = !t || busy === 'rec' ? '' : t.same ? right(t) : 'Very different. Check My Sa.';
    $('rec-when').textContent = !t || busy === 'rec' ? '' : new Date(t.when).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + (R.unsaved ? '. Not saved: this phone has no space left.' : '');
    $('rec-notes').replaceChildren(...shown.map(({ r, i }) => note(i, r, p.segs[i].name, () => { const w = $('rec-wide'); w.scrollLeft = p.segs[i].start * DT / p.dur * $('rec-chart').clientWidth - w.clientWidth / 3; $('rec-body').scrollTop = 0; })));
    $('rec-more').hidden = shown.length === rows.length; $('rec-more').textContent = 'Show all ' + rows.length;
    $('rec-delete').hidden = !t || !!busy; $('rec-delete').textContent = 'Delete recording'; $('rec-delete').dataset.sure = '';
    const o = R.other; $('rec-other').hidden = !o || !!busy;
    if (o) { const k = kept && samePart(o, kept.part); $('rec-other').replaceChildren(Object.assign(document.createElement('span'), { textContent: k ? 'Your saved recording' : 'Back to this part' }), Object.assign(document.createElement('small'), { textContent: o.name.replace(/\.[^.]+$/, '') + ', ' + where(o) + (k ? ', ' + right(kept) : '') })); }
    $('rec-warn').hidden = !kept || !!t || !!busy;
    const icon = (id, on) => $(id).querySelector('path').setAttribute('d', on ? 'M6 6h12v12H6z' : 'M7 4.5v15l12-7.5z');
    icon('rec-teacher', busy === 'teacher'); icon('rec-mine', busy === 'mine');
    $('rec-teacher').disabled = busy === 'rec'; $('rec-mine').disabled = busy === 'rec' || !t;
    $('rec-go').classList.toggle('on', busy === 'rec'); $('rec-go').setAttribute('aria-label', busy === 'rec' ? 'Finish' : t ? 'Record again' : 'Record'); $('rec-word').textContent = busy === 'rec' ? 'Finish' : t ? 'Again' : 'Record';
    for (const id of ['rec-slower', 'rec-faster']) $(id).disabled = busy === 'rec' || (id === 'rec-slower' ? S.speed === 50 : S.speed === 100);
    $('rec-beat').disabled = !!busy; $('rec-beat').hidden = p.name !== S.name || !!p.beat !== !!M;
    $('rec-rate').textContent = S.speed + '%'; $('rec-close').textContent = busy === 'rec' ? 'Cancel' : 'Close'; drawPart();
  }
  function drawPart() {
    const p = R.part, cv = $('rec-chart'), box = $('rec-wide'); if (!p || !box.clientWidth) return;
    cv.style.width = Math.max(box.clientWidth, p.dur * 90, p.segs.length * 44) + 'px';
    const [g, w, full] = fit(cv), h = full - 54, X = (t) => t / p.dur * w, t = R.state === 'rec' ? null : partTake(), seen = p.segs.filter((s) => !off(s)), real = seen.filter((s) => !s.far), used = (real.length ? real : p.segs).flatMap((s) => [s.m.centre, ...s.m.pulls]);
    const gap = Math.max(0, 700 - (Math.max(...used) - Math.min(...used))) / 2 + 120, lo = Math.min(...used) - gap, hi = Math.max(...used) + gap, Y = (c) => Math.max(3, Math.min(h - 3, (hi - c) / (hi - lo) * h)), marks = new Set(used.map((c) => Math.round(c / 100) * 100)), guides = [...marks].sort((a, b) => b - a);
    lines(g, w, guides, marks, Y);
    const line = (pts, color, width, dash = []) => { g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.lineJoin = g.lineCap = 'round'; g.beginPath(); let on = false; for (const q of pts) { if (!q) { on = false; continue; } on ? g.lineTo(X(q[0]), Y(q[1])) : g.moveTo(X(q[0]), Y(q[1])); on = true; } g.stroke(); g.setLineDash([]); };
    for (const s of seen) { const pts = []; for (let i = s.start; i < s.end; i++) pts.push(isNaN(p.teacher.f0[i]) || p.cents[i] < lo || p.cents[i] > hi ? null : [i * DT, p.cents[i]]); line(pts, '#8d6573', 11); }
    if (t) for (const l of t.lines) line(l.pts, l.ok ? '#7ddcff' : '#ffa53d', 4, l.ok ? [] : [9, 7]);
    if (R.live) line(R.live, '#7ddcff', 4);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 18px "Anek Latin",system-ui';
    p.segs.forEach((s, i) => {
      if (off(s)) return; const x = X(s.start * DT), wide = X(s.end * DT) - x, r = t?.results[i], bad = r?.issues.length;
      g.strokeStyle = !r ? '#5f9c70' : bad ? '#ffa53d' : '#7ddcff'; g.lineWidth = bad ? 2 : 1.5; g.setLineDash(bad ? [5, 4] : []); g.beginPath(); g.roundRect(x + 1, h + 8, Math.max(2, wide - 2), 42, 9); g.stroke(); g.setLineDash([]);
      const word = pretty(s.name); const more = small(s, p.cents, wide - 6);
      if (g.measureText(word).width < wide - 2) { g.fillStyle = '#fff'; g.fillText(word, x + wide / 2, h + (more ? 22 : 30)); }
      if (more) { g.save(); g.font = '500 14px "Anek Latin",system-ui'; g.fillStyle = '#f0cdd6'; g.fillText(more, x + wide / 2, h + 40); g.restore(); }
    });
    if (R.head !== null) { const x = X(R.head); g.fillStyle = '#fff'; g.fillRect(x - 1, 0, 2, full); if (x < box.scrollLeft + 20 || x > box.scrollLeft + box.clientWidth - 30) box.scrollLeft = x - 40; }
    g.save(); g.translate(box.scrollLeft, 0); names(g, guides, marks, Y); g.restore();
  }
  $('rec-wide').onscroll = () => { if (!R.state) drawPart(); };
  const quietly = () => { stop(); R.state = ''; R.head = R.live = null; tutor.pause(); };
  async function playPart(which) {
    const was = R.state; quietly(); if (was === which) { say('Ready'); drawRecord(); return; }
    const run = S.run, t = partTake(), el = which === 'mine' ? mine : tutor, map = which === 'mine' ? t.map : null; R.state = which; say(which === 'mine' ? 'You' : 'Teacher'); drawRecord();
    try { await play(el, 0, which === 'mine' ? t.dur : R.part.dur, which === 'mine' ? 1 : speed(), run, (x) => { R.head = map ? map[Math.max(0, Math.min(map.length - 1, Math.round(x / DT)))] : x; drawPart(); }); }
    catch (e) { if (run === S.run) { quietly(); say('Sound could not play.'); drawRecord(); } return; }
    if (run === S.run) { quietly(); say('Ready'); drawRecord(); }
  }
  async function recordPart() {
    if (R.state === 'rec') { R.finish = true; return; }
    quietly(); const run = S.run, alive = () => run === S.run, p = R.part, want = p.dur / speed(), fail = (t) => { if (alive()) { quietly(); say(t); drawRecord(); } };
    R.state = 'rec'; R.finish = false; S.phase = 'rec'; say('Allow the microphone'); drawRecord();
    try {
      await getMic(); if (!alive()) return;
      if (p.clicks) { if (!(await countWith(Object.assign(p.clicks.slice(), { period: p.period, tala: p.tala }), p.dur, speed(), run, say))) return; } else await countIn(run, undefined, say);
      if (!alive()) return;
      listen(true); R.live = []; say('Play now'); const began = performance.now(), mySa = S.mySa; let done = 0, start = -1, last = 0, voiced = 0, over = false;
      while (!over) {      // it ends by itself: a pause after most of the part, or a long one anywhere
        await frame(); if (!alive()) return;
        for (const f of heard(done)) {
          if (!isNaN(f)) { if (start < 0) start = done; last = done; voiced++; }
          if (start >= 0) { const t = (done - start) * DT * speed(); if (t < p.dur) R.live.push(isNaN(f) ? null : [t, 1200 * Math.log2(f / mySa)]); }
          done++;
        }
        const t = start < 0 ? 0 : (done - start) * DT, quiet = (done - last) * DT;
        if (start >= 0) { say('Recording ' + clock(t)); R.head = Math.min(p.dur, t * speed()); } drawPart();
        over = R.finish || mic.n >= mic.y.length - V.SR || (start < 0 ? performance.now() - began > 15000 : (quiet > 2 && t > 0.8 * want) || quiet > 5);
      }
      if (start < 0 || voiced < 20) { fail('Nothing heard. Try again'); return; }
      const from = Math.max(0, start * DT - 0.3), to = Math.min(mic.n / V.SR, last * DT + 1), rate = mic.ctx.sampleRate, y = mic.y.slice(Math.round(from * V.SR), Math.round(to * V.SR));
      const raw = new Float32Array(mic.raw.reduce((n, d) => n + d.length, 0)); let o = 0; for (const d of mic.raw) { raw.set(d, o); o += d.length; }
      mic.raw = []; closeMic(); R.head = null; say('Checking…'); drawPart(); await wait(60); if (!alive()) return;
      const take = { part: p, when: Date.now(), dur: to - from, sound: await wav(raw.slice(Math.round(from * rate), Math.round(to * rate)), rate).arrayBuffer() }, n = Math.ceil(take.dur / DT) + 1;
      try {
        const { list, lines, r } = judge(p.teacher, p.sa, y, mySa, p.segs); take.results = list.map((x) => x && { issues: x.issues }); take.lines = lines; take.same = r.samePhrase;
        take.map = Float32Array.from({ length: n }, (_, f) => Math.max(0, Math.min(p.dur, (r.teacherStart + r.warp[Math.max(0, Math.min(r.warp.length - 1, f - r.studentStart))]) * DT)));
      } catch (e) { take.results = unclear(p.segs); take.lines = []; take.same = true; take.map = Float32Array.from({ length: n }, (_, f) => Math.max(0, Math.min(p.dur, (f * DT - 0.3) * speed()))); }
      if (!alive()) return;
      const ok = await store('readwrite', (s) => s.put(take, 'take')); if (!alive()) return;
      kept = take; R.unsaved = ok === null; R.other = null; R.all = false; load1(mine, take.sound); quietly(); say('Your recording'); drawRecord(); $('rec-body').scrollTop = 0;
    } catch (e) { fail(e.message); }
  }
  $('rec-go').onclick = recordPart; $('rec-teacher').onclick = () => playPart('teacher'); $('rec-mine').onclick = () => playPart('mine');
  // The metronome for the part on this screen, if its song is the open one.
  $('rec-beat').onclick = async () => {
    if (R.state || changing) return; changing = true; $('rec-beat').disabled = true;
    try { const done = M ? await useBeat({ ...S.beat, on: false }) : await switchOn(say); if (done) { const p = await partNow(); R.other = kept && !samePart(p, kept.part) ? kept.part : null; setPart(p); say(partTake() ? 'Your recording' : 'Ready'); } } catch (e) { say(e.message); }
    changing = false; drawRecord();
  };
  $('rec-more').onclick = () => { R.all = true; drawRecord(); };
  $('rec-other').onclick = () => { quietly(); const p = R.other; R.other = R.part; setPart(p); say(partTake() ? 'Your recording' : 'Ready'); drawRecord(); };
  $('rec-delete').onclick = async (e) => {
    if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'Tap again to delete'; return; }
    quietly(); await store('readwrite', (s) => s.delete('take')); kept = null; R.unsaved = false; if (R.other) { setPart(R.other); R.other = null; } say('Deleted'); drawRecord();
  };
  for (const [id, by] of [['rec-slower', -10], ['rec-faster', 10]]) $(id).onclick = () => { setSpeed(S.speed + by); tutor.playbackRate = speed(); drawRecord(); };
  $('rec-close').onclick = () => { if (R.state === 'rec') { quietly(); say('Cancelled'); drawRecord(); } else rec.close(); };
  rec.addEventListener('close', () => { quietly(); render(); status('Ready'); });
  addEventListener('resize', () => { if (rec.open) drawPart(); });
  store('readonly', (s) => s.get('take')).then((t) => { if (t && !kept) { kept = t; setPlaying(S.playing); } });

  // ---- Controls ----
  $('go').onclick = () => { if (S.phase === 'you' && !along()) S.finish = true; else if (S.phase && S.phase !== 'sa') { S.paused ? goOn() : pause(); } else if (S.phase) { stop(); render(); status('Ready'); } else cycle(); };
  // Play the teacher. With Loop on, the green part (or else the yellow part) goes round and round. With Loop off, the song
  // carries on from the white slider (or from the green part, if the slider is outside it) and the yellow part moves along.
  let ready = false;
  async function playOn() {
    const home = song.currentTime; stop(); const run = S.run; setPlaying(true); render(); findDot(); status('Playing');
    let at = home - S.from; const part = () => (S.sel ? [S.segs[S.a].start * DT, S.segs[S.b].end * DT] : [0, S.len]);
    try {
      if (!ready) { ready = true; for (const el of [audio, song]) { el.play().catch(() => {}); el.pause(); } }      // phones let sound start later only if it was first asked for by a tap
      while (looping()) {
        const [a, end] = part(), b = S.moved && at > end - 0.1 ? S.len : end;      // moved past the green part: on to the end of the yellow part first
        if (at > b - 0.1 || (at < a && !S.moved)) at = a;      // always from the white slider if it was moved there
        S.moved = false; S.head = at; await play(audio, at, b, speed(), run, follow); if (run !== S.run) return;
        if (M && looping()) { const P = M.period, over = (b - a) / P; await wait(Math.max(0, (Math.ceil(over - 0.05) - over) * P / speed() * 1000 - 60)); if (run !== S.run) return; }      // the next round starts on the beat
        at = looping() ? a : b; S.head = at;      // Loop was switched off along the way: go on from here
      }
      if (S.sel && !S.moved && (at < part()[0] || at > part()[1])) at = part()[0];
      S.moved = false;
      if (S.from + at > total() - 0.1) { if (S.from + S.len > total() - 0.1 && at > 0.2) { songOver(); return; } at = 0; }
      const place = S.from + at; held = starting = place; S.head = null;      // some phones begin at 0 whatever was asked, so hold the place until the sound is there
      await begin(song, place, speed(), run); if (run !== S.run) return;
      if (held === starting) held = null; starting = null; watch();
    } catch (e) { if (run === S.run) { stop(); render(); status('Sound could not play.'); } }
  }
  $('hearT').onclick = () => { if (S.playing || S.phase) { stop(); render(); status('Ready'); } else playOn(); };
  // Play the part of the last try that belongs to the chosen swaras.
  $('side').onclick = () => { if (S.playing || S.phase) skip(); else openRecord(); };
  $('clear').onclick = () => { if (S.phase || !audio.paused || !mine.paused) { stop(); status('Ready'); } clearBox(); render(); };
  // From 50% to 100% in steps of 10. A change during practice applies from the next playing.
  const setSpeed = (v) => { setTimeout(() => { song.playbackRate = audio.playbackRate = speed(); }); S.speed = Math.max(50, Math.min(100, v)) || 100; $('rate').textContent = S.speed + '%'; $('slower').disabled = S.speed === 50; $('faster').disabled = S.speed === 100; };
  $('slower').onclick = () => { setSpeed(S.speed - 10); save(); }; $('faster').onclick = () => { setSpeed(S.speed + 10); save(); };
  setSpeed(saved().speed);
  const setTalam = (on) => { S.noTalam = on; $('talam').setAttribute('aria-pressed', on); $('talam').textContent = on ? 'On' : 'Off'; };
  setTalam(saved().noTalam !== false);
  $('talam').onclick = () => { setTalam(!S.noTalam); S.take = null; save(); render(); };
  $('more').onclick = () => { S.allNotes = true; render(); };
  $('loop').onclick = () => { const on = !looping(); $('loop').setAttribute('aria-pressed', on); };
  const mode = (on) => { if (S.phase) { stop(); render(); } $('along').setAttribute('aria-pressed', on); $('turns').setAttribute('aria-pressed', !on); status('Ready'); };
  $('along').onclick = () => mode(true); $('turns').onclick = () => mode(false);
  const sheet = $('sheet'), offerSa = () => { const s = under(); $('setSa').hidden = !s; if (s) $('setSa').textContent = 'Use ' + pretty(s.name); };
  $('gear').onclick = () => { if (S.phase) { stop(); status('Ready'); } sheet.showModal(); render(); offerSa(); };
  $('close').onclick = () => sheet.close();
  sheet.onclick = (e) => { if (e.target === sheet) sheet.close(); };
  // Every uploaded song is kept in this browser, with its own Sa and portion.
  const KEY = 'song:', isSong = (k) => typeof k === 'string' && k.startsWith(KEY);
  $('file').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return; e.target.value = '';
    const before = S.y; await open(f, f.name); if (S.y === before) return;
    navigator.storage?.persist?.().catch(() => {});
    if (await store('readwrite', (s) => s.put(f, KEY + f.name)) === null) status('Opened, but not saved. Storage may be full.');
    if (S.segs.length) { sheet.showModal(); render(); offerSa(); }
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
  const moved = () => { pin = {}; stop(); S.from = +$('from').value || 0; S.len = +$('len').value || 12; useWindow(true); };
  $('from').onchange = moved; $('len').onchange = moved;
  const setSa = (hz) => { if (!(hz >= 50 && hz <= 600) || !S.teacher) return; stop(); S.sa = hz; if (!S.mySaSet) S.mySa = hz; S.take = null; label(); save(); render(); offerSa(); status('Ready'); };
  $('sa').onchange = () => setSa(+$('sa').value);
  const under = () => { const t = (spot() - S.from) / DT; return S.segs.find((s) => t >= s.start && t < s.end && !off(s)); };      // the swara under the white slider
  $('setSa').onclick = () => { const s = under(); if (!s) return; const c = s.m.centre; let hz = S.sa * 2 ** (c / 1200); while (hz > 260) hz /= 2; while (hz < 90) hz *= 2; setSa(hz); };
  $('mySa').onchange = () => { const v = +$('mySa').value; if (v >= 50 && v <= 600) { S.mySa = v; S.mySaSet = true; save(); } };
  $('findSa').onclick = async () => {
    sheet.close(); stop(); const run = S.run; S.phase = 'sa'; setPlaying(false); $('go').textContent = 'Stop'; status('Pluck your Sa');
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
  $('chart').onclick = (e) => { const r = $('wide').getBoundingClientRect(); tap((e.clientX - r.left) / r.width * S.len); };
  $('scroll').onscroll = drawChart;
  // Zoom by pinching, or with a trackpad. The place under the fingers stays put.
  const zoom = (z, x) => {
    z = Math.max(1, Math.min(8, z)); if (z === S.zoom) return;
    const s = $('scroll'), at = (s.scrollLeft + x) / $('wide').clientWidth;
    S.zoom = z; render(); s.scrollLeft = at * $('wide').clientWidth - x; drawChart();
  };
  let pinch = null;
  const fingers = (e) => { const [p, q] = e.touches; return { gap: Math.max(20, Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY)), x: (p.clientX + q.clientX) / 2 - $('view').getBoundingClientRect().left }; };
  $('view').addEventListener('touchstart', (e) => { if (e.touches.length === 2) { e.preventDefault(); pinch = { ...fingers(e), zoom: S.zoom }; } }, { passive: false });
  $('view').addEventListener('touchmove', (e) => { if (!pinch || e.touches.length !== 2) return; e.preventDefault(); const f = fingers(e); zoom(pinch.zoom * f.gap / pinch.gap, f.x); }, { passive: false });
  $('view').addEventListener('touchend', () => { pinch = null; });
  $('view').addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); zoom(S.zoom * Math.exp(-e.deltaY / 150), e.clientX - $('view').getBoundingClientRect().left); }, { passive: false });
  // Near the side of a scrolling area, a drag brings more of it in.
  const nudge = (area, finger, then, from) => setInterval(() => {
    const s = $(area), r = s.getBoundingClientRect(), e = finger(), was = s.scrollLeft; let by = e.clientX > r.right - 24 ? 6 : e.clientX < r.left + 24 ? -6 : 0;
    if (!by || e.type !== 'pointermove') return;
    if (from !== undefined) { if ((e.clientX - from) * by < 60) return; by = Math.sign(by) * 1.5; }      // a yellow handle: gently, and only when pulled that way
    s.scrollLeft += by; if (s.scrollLeft !== was) then();
  }, 16);
  // On the track: drag a yellow handle, or drag inside the yellow part to move it. Anywhere else a swipe scrolls and a tap goes there.
  let grab = null, letGo = false;
  const seconds = (e) => { const r = $('strip').getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * total(); };
  const portion = (a, b, held) => {
    const d = total();
    if (held === 'g0') a = Math.max(0, b - 30, Math.min(a, b - 1));      // the other handle never moves
    else if (held === 'g1') b = Math.min(d, a + 30, Math.max(b, a + 1));
    else { const n = b - a; a = Math.max(0, Math.min(d - n, a)); b = a + n; }
    S.from = a; S.len = b - a; S.stale = true; $('wide').classList.add('stale');
    if (held === 'sel') song.currentTime = a; else song.currentTime = Math.max(a, Math.min(b - 0.05, song.currentTime));
    drawOver();
  };

  $('reel').addEventListener('pointerdown', () => { letGo = false; }, true);
  // From here, To here: the yellow part starts or ends exactly at the white slider. Each remembers its place, so the slider can
  // go outside the yellow part (which then follows it) to find the other end.
  let pin = {};
  function setEnd(which) {
    if (!S.y || S.phase || S.stale) return;
    const t = spot(), on = S.playing, end = S.from + S.len, d = total(); let a, b, say = '';
    if (which === 'from') {
      a = Math.min(t, d - 1); b = pin.to > a + 0.99 ? pin.to : end > a + 0.99 ? end : Math.min(d, a + S.len);
      if (b > a + 30.01) { b = a + 30; say = '30 s at most'; }
    } else {
      b = Math.max(1, t); a = pin.from < b - 0.99 ? pin.from : S.from < b - 0.99 ? S.from : Math.max(0, b - S.len);
      if (a < b - 30.01) { say = '30 s at most'; b = a + 30; }
    }
    stop(); S.from = a; S.len = b - a; useWindow(true); song.currentTime = which === 'from' ? a : Math.max(a, b - 0.02); S.moved = false;
    pin = pin.from !== undefined && which === 'to' || pin.to !== undefined && which === 'from' ? {} : { [which]: which === 'from' ? a : b };
    render(); mark(true); findDot(); if (say) status(say);
    if (on) playOn();
  }
  $('from-here').onclick = () => setEnd('from'); $('to-here').onclick = () => setEnd('to');
  $('strip').onpointerdown = (e) => {
    if (!S.y || e.button || !['g0', 'g1', 'sel'].includes(e.target.id)) return;
    grab = { held: e.target.id, t: seconds(e), x: e.clientX, a: S.from, b: S.from + S.len, finger: e, moved: false }; $('strip').setPointerCapture(e.pointerId);
    grab.edge = nudge('reel', () => grab.finger, () => pull(), grab.x);
  };
  const pull = () => {
    const by = seconds(grab.finger) - grab.t;
    if (!grab.moved) { if (Math.abs(grab.finger.clientX - grab.x) < 5) return; grab.moved = true; stop(); render(); status(''); }
    portion(grab.a + (grab.held === 'g1' ? 0 : by), grab.b + (grab.held === 'g0' ? 0 : by), grab.held);
    status(grab.held !== 'sel' && S.len > 29.95 ? '30 s at most' : '');
  };
  $('strip').onpointermove = (e) => { if (grab) { grab.finger = e; pull(); } };
  $('strip').onpointerup = $('strip').onpointercancel = (e) => {
    if (!grab) return; const g = grab; grab = null; clearInterval(g.edge); if (g.moved) { letGo = true; pin = {}; }
    if (g.moved) useWindow(true); else if (e.type === 'pointerup' && g.held === 'sel') tap(g.t - S.from);
  };
  $('reel-in').onclick = (e) => {
    if (!S.y || letGo || !['over', 'strip', 'seek', 'reel-in'].includes(e.target.id)) return;      // letting go of a handle is not a tap
    const t = Math.min(total() - 0.05, seconds(e)), on = S.playing; if (t >= S.from && t < S.from + S.len) { tap(t - S.from); return; }
    stop(); portion(t, t + S.len, 'sel'); useWindow(true); song.currentTime = t; mark(true); if (on) playOn();
  };
  $('reel').onscroll = () => drawOver();
  for (const id of ['g0', 'g1']) $(id).onkeydown = (e) => {
    const by = { ArrowLeft: -0.5, ArrowDown: -0.5, ArrowRight: 0.5, ArrowUp: 0.5 }[e.key]; if (!by) return;
    e.preventDefault(); stop(); portion(S.from + (id === 'g0' ? by : 0), S.from + S.len + (id === 'g1' ? by : 0), id); useWindow(true);
  };
  // Drag the white slider on the track to go anywhere in the song, or on the graph to go anywhere in the yellow part.
  function slider(lane, dot, place, steps) {
    let resume = false, finger = null, edge = 0;
    const grip = lane === 'seek' ? dot : lane, area = lane === 'seek' ? 'reel' : 'scroll';      // the empty lane of the track is for scrolling and tapping
    const go = (e) => { const c = $(area), r = c.getBoundingClientRect(), more = c.scrollWidth - c.clientWidth - c.scrollLeft; finger = e; held = place({ clientX: Math.max(r.left + (c.scrollLeft > 1 ? 16 : 0), Math.min(r.right - (more > 1 ? 16 : 0), e.clientX)) }); if (lane === 'seek') reach(held); mark(lane === 'seek'); };
    $(grip).onpointerdown = (e) => {
      if (!S.y || e.button || (lane === 'glane' && S.stale)) return;
      resume = S.playing; if (resume || S.phase || !mine.paused) { stop(); render(); status('Ready'); }
      $(grip).setPointerCapture(e.pointerId); if (lane === 'seek') { finger = e; held = song.currentTime; } else go(e);
      edge = nudge(area, () => finger, () => go(finger));
    };
    $(grip).onpointermove = (e) => { if (held !== null && $(grip).hasPointerCapture(e.pointerId)) go(e); };
    $(grip).onpointerup = $(grip).onpointercancel = () => {
      if (held === null) return;
      clearInterval(edge); song.currentTime = held; held = null; S.moved = true; mark(); if (lane === 'seek') findDot();
      if (resume) S.stale ? (S.resume = true) : playOn();
    };
    $(dot).onkeydown = (e) => {
      const by = steps[e.key]; if (!by || !S.y) return;
      e.preventDefault(); if (S.phase || !audio.paused) { stop(); render(); status('Ready'); }
      const a = lane === 'seek' ? 0 : S.from, t = Math.max(a, Math.min((lane === 'seek' ? total() : S.from + S.len) - 0.05, song.currentTime + by)); reach(t); song.currentTime = t; S.moved = true; mark(true); findDot();
    };
  }
  slider('seek', 'dot', (e) => Math.min(total() - 0.05, seconds(e)), { ArrowLeft: -2, ArrowDown: -2, ArrowRight: 2, ArrowUp: 2, PageDown: -30, PageUp: 30 });
  slider('glane', 'gdot', (e) => { const r = $('glane').getBoundingClientRect(); return S.from + Math.max(0, Math.min(S.len - 0.05, (e.clientX - r.left) / r.width * S.len)); }, { ArrowLeft: -0.2, ArrowDown: -0.2, ArrowRight: 0.2, ArrowUp: 0.2 });
  // The green handles settle on the nearest swara.
  for (const id of ['b0', 'b1']) {
    let finger = null, edge = 0;
    const settle = () => {
      const r = $('wide').getBoundingClientRect(), t = (finger.clientX - r.left) / r.width * S.len / DT, near = (list, at) => list.reduce((p, q) => (Math.abs(at(q) - t) < Math.abs(at(p) - t) ? q : p));
      if (id === 'b0') S.a = near(swaras().filter((i) => i <= S.b), (i) => S.segs[i].start); else S.b = near(swaras().filter((i) => i >= S.a), (i) => S.segs[i].end);
      drawBox();
    };
    $(id).onpointerdown = (e) => {
      if (e.button) return; e.preventDefault(); if (S.phase || !audio.paused) { stop(); render(); status('Ready'); }
      finger = e; $(id).setPointerCapture(e.pointerId);
      edge = nudge('scroll', () => finger, settle);
    };
    $(id).onpointermove = (e) => { if (!finger) return; finger = e; settle(); };
    $(id).onpointerup = $(id).onpointercancel = () => { if (!finger) return; finger = null; clearInterval(edge); choose(S.a, S.b); };
    $(id).onkeydown = (e) => {
      const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]; if (!by) return;
      e.preventDefault(); const all = swaras(), to = all[all.indexOf(id === 'b0' ? S.a : S.b) + by]; if (to === undefined || (id === 'b0' ? to > S.b : to < S.a)) return;
      choose(id === 'b0' ? to : S.a, id === 'b1' ? to : S.b);
    };
  }
  const ro = new ResizeObserver(() => render()); ro.observe($('scroll'));

  // ---- Start ----
  // sample.mp3 beside the page, else a synthesized phrase.
  async function openSample() {
    stop(); const o = songs().Sample;
    try {
      const r = await fetch('sample.mp3');
      if (r.ok) { const before = S.y; await open(await r.blob(), 'Sample', o || { from: 0, len: 10, sa: 156.5, mySa: saved().mySa || 156.5 }); if (S.y !== before) return; }
    } catch (e) {}
    S.y = S.y0 = sample(); S.blob = wav(S.y, RATE); S.beat = S.env = M = null; showBeat(); loadSong(S.blob); S.name = 'Sample'; $('name').textContent = 'Sample'; peaks = null; S.from = 0; S.len = S.y.length / RATE; S.sa = S.mySa = 146.8; song.currentTime = 0; useWindow(true);
  }
  // ---- New versions ----
  // Phones keep an old copy of the page. Look for a new one on opening, on coming back, and every two minutes while open.
  // Its files are fetched and checked against its stamp first (see tools/stamp.py), so that a new page never runs with old scripts.
  const mineIs = /v=(\w+)/.exec(document.querySelector('script[src^="app.js"]').src)?.[1] || '';
  let fresh = null, checking = null, touched = Date.now();
  async function look() {
    const get = async (u) => { const r = await fetch(u, { cache: 'reload' }); if (!r.ok) throw new Error(u); return r.text(); };
    const page = await get(location.pathname + '?t=' + Date.now()), v = /app\.js\?v=(\w+)/.exec(page)?.[1];
    if (!v || v === mineIs) return 'same';
    const [a, e] = await Promise.all(['app.js?v=' + v, 'engine.js?v=' + v].map(get)), all = new TextEncoder().encode(page.replace(/\.js\?v=\w+/g, '.js') + a + e);
    const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', all))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 10);
    if (sum !== v) return 'later';      // still on its way
    const beat = /data-beat="(\w+)"/.exec(page)?.[1];      // the metronome's file has a stamp of its own
    if (beat) { const d = new TextEncoder().encode(await get('beat.js?v=' + v)), h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', d))].map((b) => b.toString(16).padStart(2, '0')).join(''); if (!h.startsWith(beat)) return 'later'; }
    fresh = v; return 'new';
  }
  const update = () => (checking ??= look().catch(() => 'offline').then((r) => { checking = null; if (r === 'later') setTimeout(update, 20000); settle(); return r; }));
  const busy = () => !!S.phase || S.playing || !audio.paused || !mine.paused || !song.paused || !!grab || held !== null || !!document.querySelector('dialog[open]') || loading;
  function move() {
    try { sessionStorage.setItem('veena-place', JSON.stringify({ name: S.name, at: song.currentTime, sel: S.sel ? [S.a, S.b] : null, zoom: S.zoom })); } catch (e) {}
    location.replace(location.pathname + '?v=' + fresh);
  }
  // Never in the middle of something. With a try on screen it waits for a tap on Update, or for the app to be put away.
  function settle() {
    if (!fresh) return;
    const away = document.hidden;
    if (!busy() && (away || (!S.take && Date.now() - touched > 4000))) { move(); return; }
    $('update').hidden = busy() || !S.take;
  }
  addEventListener('pointerdown', () => { touched = Date.now(); }, true);
  setInterval(settle, 1500); setInterval(() => { if (!document.hidden) update(); }, 120000); setTimeout(update, 1500);
  document.addEventListener('visibilitychange', () => { if (document.hidden) settle(); else update(); });
  for (const e of ['pageshow', 'online', 'focus']) addEventListener(e, () => { if (!document.hidden) update(); });
  $('update-now').onclick = move;
  $('version').textContent = 'Version ' + mineIs.slice(0, 6);
  $('check').onclick = async () => { $('check').textContent = 'Checking…'; const r = await update(); $('check').textContent = { same: 'Up to date', new: 'Updating…', later: 'Try in a minute', offline: 'No connection' }[r]; if (r === 'new') { sheet.close(); move(); } else setTimeout(() => { $('check').textContent = 'Check'; }, 3000); };
  // After an update, go back to the same place.
  function comeBack() {
    let o = null; try { o = JSON.parse(sessionStorage.getItem('veena-place')); sessionStorage.removeItem('veena-place'); } catch (e) {}
    if (!o || o.name !== S.name || !S.segs.length) return;
    S.zoom = o.zoom || 1; if (o.at >= S.from && o.at < S.from + S.len) song.currentTime = o.at;
    if (o.sel && o.sel[1] < S.segs.length) { [S.a, S.b] = o.sel; S.sel = true; }
    render(); mark(true); findDot();
  }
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
    if (f) { await open(f, o.name, songs()[o.name] || o); if (S.y) { comeBack(); return; } }
    await openSample(); comeBack();
  })();
}
