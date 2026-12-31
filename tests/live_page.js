// Runs the live page in a browser with a recorded "microphone". Usage: node tests/live_page.js <folder of wavs> [screenshots folder]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const [dir, shots, only] = process.argv.slice(2), live = path.join(__dirname, '../live');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mp3': 'audio/mpeg' };
const server = http.createServer((q, r) => { const f = path.join(live, q.url.split('?')[0] === '/' ? 'index.html' : path.basename(q.url.split('?')[0])); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] }); r.end(fs.readFileSync(f)); }).listen(0);
async function run(name, { mic, along = false, loop = false, size, wantStatus, wantNotes, wantOrange, after, during }) {
  const args = ['--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'];
  if (mic) args.push('--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${dir}/${mic}.wav`);
  const b = await chromium.launch({ args }), p = await b.newPage({ viewport: size || { width: 1200, height: 900 } }), errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`http://localhost:${server.address().port}/`);
  await p.setInputFiles('#file', `${dir}/teacher.wav`);
  await p.waitForFunction(() => document.getElementById('name').textContent === 'teacher.wav' && document.getElementById('status').textContent === 'Ready');
  await p.fill('#sa', '146.8'); await p.press('#sa', 'Tab'); await p.fill('#mySa', '146.8'); await p.press('#mySa', 'Tab');
  if (shots && size) await p.screenshot({ path: `${shots}/live_${name}_settings.png` }); await p.click('#close'); if (!loop) await p.click('#loop');
  if (along) await p.click('#along');
  await p.click('#go');
  let live = 0;
  if (mic) { await p.waitForFunction(() => /Your turn|Together/.test(document.getElementById('status').textContent), null, { timeout: 20000 }); await p.waitForTimeout(during ? 1500 : 3800); if (shots) await p.screenshot({ path: `${shots}/live_${name}_playing.png` }); }
  const held = during ? await during(p) : true;
  // How much of the live curve is drawn as different (orange)?
  const orange = mic && !['speaker', 'nobody'].includes(name) ? await p.evaluate(() => { const c = document.getElementById('chart'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let o = 0, b = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] === 255 && d[i + 1] === 165) o++; if (d[i] === 125 && d[i + 1] === 220) b++; } return o / (o + b); }) : 0;
  await p.waitForFunction(() => document.getElementById('go').textContent === 'Start', null, { timeout: 45000 });
  const status = await p.textContent('#status'), notes = await p.$$eval('#notes li', (x) => x.map((e) => [...e.querySelectorAll('b, span span')].map((y) => y.textContent).join(': '))), names = await p.$$eval('#names button', (x) => x.map((e) => e.textContent)), wide = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  if (shots) await p.screenshot({ path: `${shots}/live_${name}.png` });
  let extra = after ? await after(p) : '';
  // The clip and its settings are still there after a reload.
  await p.reload();
  await p.waitForFunction(() => document.getElementById('name').textContent === 'teacher.wav' && document.getElementById('status').textContent === 'Ready', null, { timeout: 15000 });
  const kept = await p.inputValue('#sa');
  await p.click('#slower'); await p.click('#slower'); await p.reload(); await p.waitForFunction(() => document.getElementById('status').textContent === 'Ready');
  const rate = await p.textContent('#rate');
  await b.close();
  const ok = held !== false && wantStatus.test(status) && (wantNotes === null || JSON.stringify(notes) === JSON.stringify(wantNotes)) && !errors.length && wide && extra !== false && kept === '146.8' && rate === '80%' && (wantOrange === undefined || (wantOrange ? orange > 0.03 : orange < 0.03));
  console.log(ok ? 'ok  ' : 'FAIL', name, JSON.stringify({ status, notes, names, errors, wide, kept, rate, orange: +orange.toFixed(2), extra, held }));
  return ok;
}
(async () => {
  const both = async (p) => {
    const playing = (n) => p.waitForFunction((m) => m, true).then(() => n);
    if (await p.isDisabled('#hearMe')) return false;
    await p.click('#hearMe'); await p.waitForTimeout(400); await p.click('#hearT'); await p.waitForTimeout(400);
    return (await p.textContent('#status')) !== 'Sound could not play.' && playing('teacher and me both play');
  };
  // Paused for two seconds in the middle: nothing moves, and it goes on from the same place after the clicks.
  const paused = async (p) => {
    const go = () => p.textContent('#go'), at = async () => +(await p.getAttribute('#dot', 'aria-valuenow')), st = () => p.textContent('#status');
    if (await go() !== 'Pause' || await p.textContent('#hearT') !== 'Stop') return false;
    await p.click('#go'); await p.waitForTimeout(150); const a = await at(); if (await go() !== 'Continue' || await st() !== 'Paused') return false; if (shots) await p.screenshot({ path: `${shots}/live_paused_now.png` });
    await p.waitForTimeout(2000); if (Math.abs(await at() - a) > 0.05) return false;
    await p.click('#go'); await p.waitForTimeout(500); if (!/^[321]$/.test(await st())) return false;
    await p.click('#go'); await p.waitForTimeout(2500); if (Math.abs(await at() - a) > 0.05 || await st() !== 'Paused') return false;      // paused again during the clicks
    await p.click('#go'); await p.waitForFunction(() => /Together/.test(document.getElementById('status').textContent)); await p.waitForTimeout(400); const b = await at(); return b > a && b < a + 1.2 ? `held at ${a}, went on to ${b}` : false;
  };
  const stopped = async (p) => { await p.click('#go'); await p.waitForTimeout(200); await p.click('#hearT'); await p.waitForTimeout(200); return await p.textContent('#go') === 'Start' && await p.textContent('#hearT') === 'Play' && await p.textContent('#status') === 'Ready' ? 'stopped while paused' : false; };
  const all = [
    () => run('good', { wantOrange: false, mic: 'repeat_good', wantStatus: /^Matched, try 1/, wantNotes: [], after: both }),
    () => run('mistakes', { size: { width: 390, height: 844 }, wantOrange: true, mic: 'repeat_bad', wantStatus: /^Try 1/, wantNotes: ['D2: Pull 2 reached N2, not Ṡ'], after: both }),
    () => run('along', { mic: 'along_late', along: true, wantStatus: /^Matched, try 1/, wantNotes: [] }),
    () => run('speaker', { mic: 'speaker', along: true, wantStatus: /^(Only the teacher was heard|Try 1|Teacher too loud to tell)/, wantNotes: null }),      // never "Matched"
    () => run('both_quiet', { mic: 'both_quiet', along: true, wantStatus: /^(Matched, try 1|Teacher too loud to tell)/, wantNotes: null }),
    () => run('both_loud', { mic: 'both_loud', along: true, wantStatus: /^(Matched|Teacher too loud to tell|Try 1)/, wantNotes: null }),
    () => run('nobody', { mic: 'nobody', along: true, wantStatus: /^Nothing heard/, wantNotes: [] }),
    () => run('paused', { mic: 'along_late', along: true, during: paused, wantStatus: /./, wantNotes: null, size: { width: 390, height: 844 } }),
    () => run('stopped', { mic: 'along_late', along: true, during: stopped, wantStatus: /^Ready/, wantNotes: [] }),
    () => run('loop', { mic: 'loop', loop: true, wantStatus: /^Matched, try 2/, wantNotes: [], size: { width: 390, height: 844 } })
  ];
  // Three at a time: the simulated microphones run in real time and slip on a busy computer.
  const done = []; if (only) all.splice(0, 99, ...all.slice(...only.split('-').map(Number)));
  for (let i = 0; i < all.length; i += 3) done.push(...await Promise.all(all.slice(i, i + 3).map((f) => f())));
  server.close(); process.exit(done.every(Boolean) ? 0 : 1);
})();
