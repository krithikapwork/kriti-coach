// A strum of the talam strings is hidden, a low S played in the tune is not, whatever the Sa is set to. Usage: node tests/talam_test.js
require('../live/engine.js'); const V = globalThis.Veena, SR = V.SR, SA = 156; let bad = 0;
const string = (hz, sec, loud = 1) => Float32Array.from({ length: sec * SR }, (_, i) => { const t = i / SR; let v = 0; for (let h = 1; h < 14 && hz * h < 7000; h++) v += Math.sin(2 * Math.PI * hz * h * t) * Math.exp(-t * (0.8 + 0.25 * h)) / h; return 0.15 * loud * v * Math.min(1, t / 0.003, (sec * SR - i) / 200); });
const up = (c) => SA * 2 ** (c / 1200), chord = (sec) => { const a = string(up(0), sec), b = string(up(702), sec), c = string(up(1200), sec); return a.map((v, i) => (v + b[i] + c[i]) * 0.7); };
const join = (list) => { const o = new Float32Array(list.reduce((n, x) => n + x.length, 0)); let k = 0; for (const x of list) { o.set(x, k); k += x.length; } return o; };
const tune = [string(up(700), 0.6), string(up(900), 0.6), null, string(up(700), 0.6), string(up(500), 0.6)];
for (const [what, low, hide] of [['strum', chord(0.7), true], ['low S in the tune', string(up(-1200), 0.7), false], ['middle S in the tune', string(up(0), 0.7), false]]) for (const sa of [SA, SA * 1.26]) {
  const y = join(tune.map((x) => x || low)), t = V.track(y), segs = V.markTalam(V.segment(t, sa), t), mid = segs.filter((s) => s.start * V.DT > 1.1 && s.end * V.DT < 2.05), got = mid.some((s) => s.talam), others = segs.filter((s) => s.talam && !mid.includes(s)).length;
  const ok = mid.length > 0 && got === hide && !others; console.log(ok ? 'ok  ' : 'FAIL', what, sa === SA ? 'right Sa' : 'wrong Sa', segs.map((s) => s.name + (s.talam ? '(hidden)' : '')).join(' ')); if (!ok) bad = 1;
}
process.exitCode = bad;
