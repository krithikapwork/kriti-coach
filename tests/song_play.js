// Plays a whole song from the track button. Usage: node tests/song_play.js <long audio file> [screenshot.png]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const live = path.join(__dirname, '../live'), types = { '.html': 'text/html', '.js': 'text/javascript' };
const server = http.createServer((q, r) => { const f = path.join(live, q.url === '/' ? 'index.html' : path.basename(q.url.split('?')[0])); if (f.endsWith('.mp3') || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }).listen(0);
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }), p = await b.newPage({ viewport: { width: 360, height: 740 } }), errors = [], check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) process.exitCode = 1; };
  p.on('pageerror', (e) => errors.push(e.message));
  const ready = () => p.waitForFunction(() => document.getElementById('status').textContent === 'Ready', null, { timeout: 30000 }), time = () => p.textContent('#time');
  await p.goto(`http://localhost:${server.address().port}/`); await ready();
  await p.setInputFiles('#file', process.argv[2]); await p.waitForFunction(() => document.getElementById('sheet').open, null, { timeout: 30000 }); await p.click('#close'); await ready();
  await p.click('#song'); await p.waitForTimeout(2500); const one = await time(); check(/^0:0[1-3] of \d+:\d\d$/.test(one), 'starts at the beginning: ' + one);
  if (process.argv[3]) await p.screenshot({ path: process.argv[3] });
  const inked = () => p.evaluate(() => { const c = document.getElementById('flow'); if (c.offsetParent === null) return ''; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0, at = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === 168 && d[i + 1] === 126) { n++; at += (i / 4) % c.width; } return n > 500 ? Math.round(at / n * 10) / 10 : 0; });
  const m1 = await inked(); await p.waitForTimeout(300); const m2 = await inked(); check(m1 && m2 && m1 !== m2, `swaras move with the song: ${m1} to ${m2}`);
  await p.click('#song'); await p.waitForTimeout(200); check(/–/.test(await time()), 'paused'); await p.click('#song'); await p.waitForTimeout(1300); const two = await time(); check(/^0:0[3-6] of/.test(two), 'carries on: ' + two);
  await p.click('#next').catch(() => {}); await p.click('#song');
  await p.click('#next'); const o = await p.locator('#over').boundingBox(); await p.mouse.click(o.x + o.width * 0.7, o.y + 20); await p.waitForTimeout(100); await ready();
  const from = (await time()).split('.')[0]; await p.click('#song'); await p.waitForTimeout(700); const three = await time(); check(three.startsWith(from.slice(0, 3)), `from the chosen place ${from}: ${three}`);
  for (let i = 0; i < 40 && !(await inked()); i++) await p.waitForTimeout(100);
  const f = await p.locator('#flow').boundingBox(); await p.mouse.click(f.x + f.width * 0.5, f.y + 60); await p.waitForTimeout(150); await ready(); check(await p.isHidden('#flow') && /–/.test(await time()), 'tapping the graph opens that part: ' + await time());
  await p.click('#song');
  await p.click('#hearT'); await p.waitForTimeout(300); check((await p.getAttribute('#song', 'aria-label')) === 'Play the whole song', 'Teacher stops the song');
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && !errors.length, 'fits the screen, no errors ' + errors.join());
  await b.close(); server.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 300)); process.exit(1); });
