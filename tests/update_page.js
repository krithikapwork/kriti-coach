// An open copy of the app moves to a new version by itself, but never during practice. Usage: node tests/update_page.js <folder of wavs>
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const live = path.join(__dirname, '../live'), dir = process.argv[2], types = { '.html': 'text/html', '.js': 'text/javascript' }; let round = 0, lag = false, pages = 0;
const read = (f) => fs.readFileSync(path.join(live, f), 'utf8'), engine = read('engine.js'), app = (n) => read('app.js') + (n ? `\nwindow.ROUND = ${n};\n` : '');
const page = (n) => { const h = read('index.html').replace(/\.js\?v=\w+/g, '.js'), v = crypto.createHash('sha256').update(h + app(n) + engine).digest('hex').slice(0, 10); return h.replace(/src="(engine|app)\.js"/g, `src="$1.js?v=${v}"`); };
const server = http.createServer((q, r) => { const u = q.url.split('?')[0], f = u === '/' ? 'index.html' : path.basename(u); if (f.endsWith('.mp3') || !fs.existsSync(path.join(live, f))) { r.writeHead(404); return r.end(); }
  if (f === 'index.html' && !/t=/.test(q.url)) pages++;
  r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cache-control': 'max-age=600' }); r.end(f === 'index.html' ? page(round) : f === 'app.js' ? app(lag ? round - 1 : round) : fs.readFileSync(path.join(live, f))); }).listen(0);
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }), p = await b.newPage({ viewport: { width: 390, height: 844 } }), errors = [], check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) process.exitCode = 1; };
  p.on('pageerror', (e) => errors.push(e.message));
  const back = () => p.evaluate(() => dispatchEvent(new Event('focus'))), at = () => p.evaluate(() => window.ROUND || 0), ready = () => p.waitForFunction(() => document.getElementById('status').textContent === 'Ready', null, { timeout: 15000 }), reached = (n) => p.waitForFunction((m) => window.ROUND === m, n, { timeout: 12000 }).then(ready).catch(() => {});
  await p.goto(`http://localhost:${server.address().port}/`); await ready(); await p.setInputFiles('#file', `${dir}/teacher.wav`); await p.waitForFunction(() => document.getElementById('sheet').open); await p.click('#close'); await ready(); await p.waitForTimeout(1800);
  await p.click('#gear'); await p.click('#check'); await p.waitForFunction(() => document.getElementById('check').textContent === 'Up to date'); check(await at() === 0, 'same version stays, and settings says so');
  round = 1; await back(); await p.waitForTimeout(5500); check(await at() === 0, 'waits while settings are open'); await p.click('#close');
  await p.click('#names button:nth-child(2)'); const c = await p.locator('#chart').boundingBox(); await p.mouse.click(c.x + 150, c.y + 60); const place = await p.getAttribute('#dot', 'aria-valuenow');
  await reached(1); check(await at() === 1, 'then updates by itself'); check(await p.getAttribute('#dot', 'aria-valuenow') === place && await p.isVisible('#box') && await p.textContent('#name') === 'teacher.wav', `same song, place and selection: ${place}`);
  const n = pages; await p.waitForTimeout(3500); check(pages === n, 'and does not keep reloading');
  round = 2; lag = true; await back(); await p.waitForTimeout(6000); check(await at() === 1, 'waits until every file of the new version is there'); lag = false; await back(); await reached(2); check(await at() === 2, 'and then updates');
  await p.click('#hearT'); round = 3; await back(); await p.waitForTimeout(5500); check(await at() === 2 && await p.textContent('#hearT') === 'Stop', 'not while playing'); await p.click('#hearT'); await reached(3); check(await at() === 3, 'after Stop it does');
  round = 4; await p.click('#gear'); await p.click('#check'); await reached(4); check(await at() === 4, 'Check in settings updates at once');
  check(!errors.length, 'no errors ' + errors.join()); await b.close(); server.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 300)); process.exit(1); });
