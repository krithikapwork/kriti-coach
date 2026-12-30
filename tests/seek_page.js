// Drags the white dot to go back and forth in a song. Usage: node tests/seek_page.js <long audio file> [screenshot.png]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const live = path.join(__dirname, '../live'), types = { '.html': 'text/html', '.js': 'text/javascript' };
const server = http.createServer((q, r) => { const u = q.url.split('?')[0], f = path.join(live, u === '/' ? 'index.html' : path.basename(u)); if (f.endsWith('.mp3') || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }).listen(0);
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }), p = await b.newPage({ viewport: { width: 360, height: 740 } }), errors = [], check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) process.exitCode = 1; };
  p.on('pageerror', (e) => errors.push(e.message));
  const status = (s) => p.waitForFunction((x) => document.getElementById('status').textContent === x, s, { timeout: 30000 }), at = async () => +(await p.getAttribute('#dot', 'aria-valuenow')), part = async () => [await p.inputValue('#from'), await p.inputValue('#len')].join('+');
  const drag = async (dx, hold = 0) => { const r = await p.locator('#dot').boundingBox(), x = r.x + r.width / 2, y = r.y + 18; await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx / 2, y); await p.mouse.move(x + dx, y); if (hold) await p.waitForTimeout(hold); await p.mouse.up(); await p.waitForTimeout(80); };
  const ink = () => p.evaluate(() => { const c = document.getElementById('flow'); if (c.offsetParent === null) return -1; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0, n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === 168 && d[i + 1] === 126) { n++; h = (h * 31 + i) % 1e9; } return n > 300 ? h : 0; });
  const inked = async () => { let v = 0; for (let i = 0; i < 60 && !(v = await ink()); i++) await p.waitForTimeout(100); return v; };
  await p.goto(`http://localhost:${server.address().port}/`); await status('Ready');
  await p.setInputFiles('#file', process.argv[2]); await p.waitForFunction(() => document.getElementById('sheet').open, null, { timeout: 30000 }); await p.click('#close'); await status('Ready');
  const before = await part();
  await drag(110); const a = await at(), i1 = await inked(); check(a > 15 && a < 35 && i1 > 0, `paused, forward to ${a} s, swaras shown`);
  if (process.argv[3]) await p.screenshot({ path: process.argv[3] });
  await drag(-60); const c = await at(), i2 = await inked(); check(c < a - 5 && i2 > 0 && i2 !== i1, `back to ${c} s, swaras follow`);
  check((await p.getAttribute('#song', 'aria-label')) === 'Play the whole song', 'stays paused'); check(await part() === before, 'chosen part unchanged: ' + before);
  await p.click('#song'); await p.waitForTimeout(700); check(await at() >= c && await at() <= c + 3, `plays from there: ${await at()} s`);
  await drag(70); await p.waitForTimeout(500); const e = await at(); check(e > c + 8 && (await p.getAttribute('#song', 'aria-label')) === 'Pause the song', `dragged while playing, carries on at ${e} s`);
  await drag(400, 1700); const f = await at(); check(f >= 120 && f <= 182, `held at the right end, moves on by minutes: ${f} s`);
  await p.click('#song'); const s = await p.locator('#seek').boundingBox(); await p.mouse.click(s.x + 20, s.y + 18); await p.waitForTimeout(100); const g = await at(); check(g !== f && g >= 120 && g < 200, `tap beside the dot: ${g} s`);
  await p.click('#hearT'); await p.waitForTimeout(300); check(await p.isHidden('#flow') && await part() === before, 'Teacher still plays the chosen part');
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && !errors.length, 'fits the screen, no errors ' + errors.join());
  await b.close(); server.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 300)); process.exit(1); });
