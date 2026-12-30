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
  await p.click('#song'); await p.waitForTimeout(200); check(/–/.test(await time()), 'paused'); await p.click('#song'); await p.waitForTimeout(1300); const two = await time(); check(/^0:0[3-5] of/.test(two), 'carries on: ' + two);
  await p.click('#next').catch(() => {}); await p.click('#song');
  await p.click('#next'); const o = await p.locator('#over').boundingBox(); await p.mouse.click(o.x + o.width * 0.7, o.y + 20); await p.waitForTimeout(100); await ready();
  const from = (await time()).split('.')[0]; await p.click('#song'); await p.waitForTimeout(700); const three = await time(); check(three.startsWith(from.slice(0, 3)), `from the chosen place ${from}: ${three}`);
  await p.click('#hearT'); await p.waitForTimeout(300); check((await p.getAttribute('#song', 'aria-label')) === 'Play the whole song', 'Teacher stops the song');
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && !errors.length, 'fits the screen, no errors ' + errors.join());
  await b.close(); server.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 300)); process.exit(1); });
