// The small letters of a block: swaras touched in its gamaka. Usage: node tests/touch_test.js
global.window = global; require('../live/engine.js'); const V = global.Veena, N = 120;
const pulls = (...to) => Array.from({ length: N }, (_, i) => { const x = i / N * to.length; return 900 + (to[Math.min(to.length - 1, Math.floor(x))] - 900) * 0.5 * (1 - Math.cos(2 * Math.PI * x)); }), hold = (...c) => c.flatMap((v) => Array(40).fill(v));
for (const [what, c, main, want] of [['steady', hold(700, 705), 700, ''], ['three pulls', pulls(1000, 1200, 1400), 900, "N2 S' R2'"], ['the same pull twice', pulls(1000, 1000), 900, 'N2'], ['rests on the way', hold(0, 200, 400), 200, 'S G3'], ['a slide only names where it rests', [...hold(0), ...Array.from({ length: 20 }, (_, i) => i * 25), ...hold(500)], 500, 'S'], ['a small shake', Array.from({ length: N }, (_, i) => 700 + 30 * Math.sin(i / 3)), 700, ''], ['a talam string', hold(700, -1200, 700), 700, '']]) {
  const got = V.touched(c, main).join(' '); console.log(got === want ? 'ok  ' : 'FAIL', what + ': ' + got); if (got !== want) process.exitCode = 1;
}
