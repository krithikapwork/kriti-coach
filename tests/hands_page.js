// Take turns without touching the screen: the song goes by phrase after phrase. Usage: node tests/hands_page.js <folder of wavs> [shots]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), [dir, shots] = process.argv.slice(2), live = path.join(__dirname, '../live');
const server = http.createServer((q, r) => { const u = q.url.split('?')[0], f = u === '/song.wav' ? `${dir}/song.wav` : path.join(live, u === '/' ? 'index.html' : path.basename(u)); if (f.endsWith('.mp3') || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.wav': 'audio/wav' }[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }).listen(0);
const check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) process.exitCode = 1; };
async function open(b, plays) {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } }); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
  // The player answers each "Your turn" with the same place of the song, or keeps quiet.
  await p.addInitScript((plays) => { window.LOG = []; navigator.mediaDevices.getUserMedia = async () => {
    const c = new AudioContext(), y = await c.decodeAudioData(await (await fetch('/song.wav')).arrayBuffer()), out = c.createMediaStreamDestination(), say = document.getElementById('status'), num = (id, k) => +document.getElementById(id).getAttribute(k); let turn = '';
    new MutationObserver(() => { const s = say.textContent; if (s === turn) return; turn = s; window.LOG.push(s);
      if (/^Your turn/.test(s)) { const from = window.AT, to = window.END; window.LOG.push([from, to]); if (!plays) return; const n = c.createBufferSource(); n.buffer = y; n.playbackRate.value = 1.0046; n.connect(out); n.start(c.currentTime + 0.4, from, to - from); }
    }).observe(say, { childList: true, characterData: true, subtree: true });
    setInterval(() => { if (say.textContent === 'Teacher') { const box = document.getElementById('box'), W = document.getElementById('wide').clientWidth, f = +document.getElementById('from').value, l = +document.getElementById('len').value; window.AT = f + parseFloat(box.style.left) / W * l; window.END = window.AT + parseFloat(box.style.width) / W * l; } }, 20);
    return out.stream; }; }, plays);
  await p.goto(`http://localhost:${server.address().port}/`); await p.waitForFunction(() => document.getElementById('status').textContent === 'Ready'); await p.setInputFiles('#file', `${dir}/song.wav`); await p.waitForFunction(() => document.getElementById('sheet').open);
  for (const id of ['#sa', '#mySa']) { await p.fill(id, '146.8'); await p.press(id, 'Tab'); } await p.click('#close'); return p;
}
const done = (p, ms) => p.waitForFunction(() => document.getElementById('go').textContent === 'Start', null, { timeout: ms }), turns = (p) => p.evaluate(() => window.LOG.filter(Array.isArray));
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  await Promise.all([
    (async () => { const p = await open(b, true); await p.click('#go'); if (shots) { await p.waitForFunction(() => window.LOG?.filter(Array.isArray).length === 2, null, { timeout: 40000 }); await p.waitForTimeout(1500); await p.screenshot({ path: `${shots}/hands.png` }); }
      await done(p, 80000); const t = await turns(p), log = await p.evaluate(() => window.LOG);
      check(t.length >= 3 && t.every(([a, z], i) => z - a > 2 && z - a < 9 && (!i || Math.abs(a - t[i - 1][1]) < 0.7)) && t[t.length - 1][1] > 16.5, 'one press plays the whole song, phrase by phrase: ' + t.map((x) => x.map((v) => v.toFixed(1)).join('-')).join(', '));
      check(log.filter((x) => /^Matched/.test(x)).length >= t.length && !p.errors.length, 'every phrase matched ' + p.errors.join()); })(),
    (async () => { const p = await open(b, false); await p.click('#go'); await done(p, 60000); const t = await turns(p); check(t.length === 2 && t[0][0] === t[1][0] && /Nothing heard/.test(await p.textContent('#status')), 'nobody plays: once more, then it stops'); })(),
    (async () => { const p = await open(b, false), at = async () => +(await p.getAttribute('#dot', 'aria-valuenow')); await p.click('#go'); await p.waitForFunction(() => document.getElementById('status').textContent === 'Teacher'); await p.waitForTimeout(500); const a = await p.evaluate(() => window.AT);
      check(await p.textContent('#hearMe') === 'Next', 'Next is there'); await p.click('#hearMe'); await p.waitForTimeout(1200); const c = await p.evaluate(() => window.AT); check(c > a + 2, `Next goes on: ${a.toFixed(1)} to ${c.toFixed(1)}`);
      await p.click('#hearT'); await p.waitForTimeout(200); check(Math.abs(await at() - c) < 0.2 && await p.isHidden('#box') && await p.textContent('#hearMe') === 'Me', `Stop keeps the place: ${await at()}`);
      await p.click('#go'); await p.waitForTimeout(900); check(Math.abs(await p.evaluate(() => window.AT) - c) < 0.2, 'and Start goes on from there'); check(!p.errors.length, 'no errors ' + p.errors.join()); })()
  ]);
  await b.close(); server.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 300)); process.exit(1); });
