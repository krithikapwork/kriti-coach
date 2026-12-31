// Play along with a pause in the middle: a player who pauses too should still match. Usage: node tests/pause_page.js <folder of wavs>
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), dir = process.argv[2], live = path.join(__dirname, '../live');
const server = http.createServer((q, r) => { const u = q.url.split('?')[0], f = u === '/student.wav' ? `${dir}/along_late.wav` : path.join(live, u === '/' ? 'index.html' : path.basename(u)); if (f.endsWith('.mp3') || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.wav': 'audio/wav' }[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }).listen(0);
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }), p = await b.newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message));
  // The microphone is a recording, 6 cents sharp so that it is not the teacher's own sound, that plays only while the app says "Together".
  await p.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => {
    const c = new AudioContext(), y = await c.decodeAudioData(await (await fetch('/student.wav')).arrayBuffer()), d = y.getChannelData(0), first = d.findIndex((v) => Math.abs(v) > 0.02) / y.sampleRate, out = c.createMediaStreamDestination(); let node = null, at = first - 0.12, since = 0;
    setInterval(() => { const on = /Together/.test(document.getElementById('status').textContent); if (on && !node) { node = c.createBufferSource(); node.buffer = y; node.playbackRate.value = 2 ** (6 / 1200); node.connect(out); node.start(0, at); since = c.currentTime; } else if (!on && node) { node.stop(); at += c.currentTime - since; node = null; } }, 10);
    return out.stream; }; });
  const says = (re) => p.waitForFunction((s) => new RegExp(s).test(document.getElementById('status').textContent), re, { timeout: 30000 });
  await p.goto(`http://localhost:${server.address().port}/`); await says('Ready'); await p.setInputFiles('#file', `${dir}/teacher.wav`); await p.waitForFunction(() => document.getElementById('sheet').open);
  for (const id of ['#sa', '#mySa']) { await p.fill(id, '146.8'); await p.press(id, 'Tab'); } await p.click('#close'); await p.click('#loop'); await p.click('#along'); await p.click('#go');
  await says('Together'); await p.waitForTimeout(1300); await p.click('#go'); await says('Paused'); await p.waitForTimeout(1500); await p.click('#go'); await says('Together'); await p.waitForFunction(() => document.getElementById('go').textContent === 'Start', null, { timeout: 30000 });
  const end = await p.textContent('#status'), notes = await p.$$eval('#notes li', (x) => x.map((e) => e.textContent)), ok = /^Matched/.test(end) && !errors.length; console.log(ok ? 'ok  ' : 'FAIL', 'pause and go on:', end, notes.join(' | '), errors.join());
  await b.close(); server.close(); process.exitCode = ok ? 0 : 1;
})().catch((e) => { console.log('FAIL', e.message.slice(0, 300)); process.exit(1); });
