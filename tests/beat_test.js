// The beat finder and the evening out, on songs with a known beat. Usage: node tests/beat_test.js
global.self = global; require('../live/beat.js'); global.window = global; require('../live/engine.js');
const { song, SA } = require('./beat_song.js'), B = global.Beat, V = global.Veena, SR = 16000, check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) process.exitCode = 1; };
const near = (list, t) => Math.min(...list.map((v) => Math.abs(v - t)));
for (const [name, o] of [['steady', { drift: 0 }], ['drifting', {}], ['fast', { bpm: 96 }]]) {
  const { y, beats } = song(5, { dur: 70, ...o }), env = B.onsets(y), t = B.tempo(env), got = B.track(env, t.period), hit = beats.filter((b) => near(got, b) < 0.05).length / beats.length;
  const p = B.plan(got, y.length / SR), e = B.stretch(y, SR, p.src, p.dst), d = p.beats.slice(1).map((v, i) => v - p.beats[i]);
  const again = B.onsets(e), real = B.track(again, p.period), off = beats.map((b) => near(p.beats, B.place(p.src, p.dst, b)));
  check(t.sure > B.CLEAR && hit > 0.95, `${name}: ${Math.round(hit * 100)}% of the beats, sure ${t.sure.toFixed(2)}, ${(60 / p.period).toFixed(0)} bpm`);
  check(d.filter((v) => Math.abs(v - p.period) < 0.002).length > 0.95 * d.length && off.filter((v) => v < 0.05).length > 0.95 * off.length && p.beats.filter((b) => near(real, b) < 0.05).length > 0.9 * p.beats.length, `${name}: steady afterwards, and the sound is on it (${p.loose} left alone)`);
}
check([1, 2, 3, 4, 5].every((s) => B.tempo(B.onsets(song(s, { free: true, dur: 70 }).y)).sure < B.CLEAR), 'no beat: says so');
{ // Taps decide where the beat is.
  const { y, beats } = song(8, { dur: 60 }), t = beats.slice(10, 20).map((b, i) => b + (i % 2 ? 0.03 : -0.02)), got = B.track(B.onsets(y), (t[9] - t[0]) / 9, t); check(beats.filter((b) => near(got, b) < 0.05).length / beats.length > 0.95, 'taps set the beat for the whole song');
}
{ // A held, bending string stays on its pitch when stretched either way.
  const y = new Float32Array(SR * 12); let ph = 0; const hz = (t) => 220 * 2 ** (Math.sin(t * 1.5) * 2 / 12); for (let i = 0; i < y.length; i++) { ph += 2 * Math.PI * hz(i / SR) / SR; for (let h = 1; h < 6; h++) y[i] += 0.15 * Math.sin(h * ph) / h; }
  for (const k of [0.87, 1.14]) { const src = [0, 12], dst = [0, 12 * k], tr = V.track(B.stretch(y, SR, src, dst)), err = []; for (let i = 20; i < tr.n - 20; i++) err.push(isNaN(tr.f0[i]) ? 99 : Math.abs(1200 * Math.log2(tr.f0[i] / hz(i * V.DT / k)))); err.sort((a, b) => a - b); check(err[err.length >> 1] < 5 && err[Math.floor(err.length * 0.95)] < 20, `pitch kept at ${k}: ${err[err.length >> 1].toFixed(1)} cents, worst 5% above ${err[Math.floor(err.length * 0.95)].toFixed(0)}`); }
}
{ // The microphone hears the clicks from the speaker. The marks must be the same as without them.
  const { y, notes } = song(21, { dur: 9, off: 0.3, miss: 0 }), part = y.slice(0.4 * SR, 8 * SR), teacher = V.track(part), segs = V.segment(teacher, SA), wrong = part.slice();
  const bad = notes.findIndex((n) => n[0] > 3), a = Math.round((notes[bad][0] - 0.4) * SR), b = Math.round((notes[bad + 1][0] - 0.4) * SR); for (let i = a; i < b; i++) wrong[i] = part[Math.min(part.length - 1, a + Math.round((i - a) * 1.08))];
  for (const [name, play, want] of [['right', part, 0], ['one wrong', wrong, 1]]) for (const loud of [0.1, 0.5]) {
    const heard = play.slice(); for (let t = 0.05, n = 0; t < 7.4; t += 60 / 70, n++) { const k = B.click(SR, n % 8 === 0), o = Math.round(t * SR); k.forEach((v, i) => { for (const [d, g] of [[500, 1], [900, 0.4], [1700, 0.2]]) if (o + i + d < heard.length) heard[o + i + d] += v * loud * g; }); }
    const marks = (s) => V.compare(teacher, SA, V.track(s), SA, { segments: segs, k: 1 }).results.filter((r) => r.issues.some((q) => q[0] !== 'extra')).length, clean = marks(play), kept = marks(heard);
    check(clean === want && kept === want, `clicks ${loud === 0.5 ? 'loud' : 'soft'} at the microphone, ${name}: ${kept} marked, ${clean} without clicks`);
  }
}
