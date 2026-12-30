// Zooming, the height of the graph, and hiding the talam strings. Usage: node tests/zoom_page.js <audio file with talam strings> <Sa> [screenshots folder]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const live = path.join(__dirname, '../live'), types = { '.html': 'text/html', '.js': 'text/javascript' }, [file, sa, shots] = process.argv.slice(2);
const server = http.createServer((q, r) => { const u = q.url.split('?')[0], f = path.join(live, u === '/' ? 'index.html' : path.basename(u)); if (f.endsWith('.mp3') || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }).listen(0);
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }), cx = await b.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true }), p = await cx.newPage(), errors = [], check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) process.exitCode = 1; };
  p.on('pageerror', (e) => errors.push(e.message));
  const ready = () => p.waitForFunction(() => document.getElementById('status').textContent === 'Ready', null, { timeout: 30000 }), shot = (n) => shots && p.screenshot({ path: `${shots}/zoom_${n}.png` });
  const wide = () => p.evaluate(() => document.getElementById('wide').clientWidth), left = () => p.evaluate(() => document.getElementById('scroll').scrollLeft), hidden = () => p.$$eval('#names button', (x) => x.filter((e) => e.hidden).map((e) => e.textContent).join(' '));
  // How tall the teacher's line is drawn, as a share of the graph.
  const tall = (id) => p.evaluate((q) => { const c = document.getElementById(q), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, rgb = q === 'flow' ? [168, 126] : [141, 101]; let a = 1e9, z = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === rgb[0] && d[i + 1] === rgb[1]) { const y = Math.floor(i / 4 / c.width); a = Math.min(a, y); z = Math.max(z, y); } return z ? (z - a) / c.height : 0; }, id);
  await p.goto(`http://localhost:${server.address().port}/`); await ready();
  await p.setInputFiles('#file', file); await p.waitForFunction(() => document.getElementById('sheet').open, null, { timeout: 30000 }); await p.fill('#sa', sa); await p.press('#sa', 'Tab'); await p.fill('#len', '30'); await p.press('#len', 'Tab'); await p.fill('#from', '0'); await p.press('#from', 'Tab');
  const talam = await hidden(); check(/^[ṠṢS ]+$/.test(talam), 'talam strings hidden: ' + talam);
  await p.click('#talam'); check(await hidden() === '', 'shown again when the option is off'); await p.click('#close'); await p.waitForTimeout(500); await shot('talam_off');
  await p.click('#gear'); await p.click('#talam'); await p.click('#close'); await p.waitForTimeout(600); await shot('out');
  const w1 = await wide(); await p.click('#in'); await p.click('#in'); await p.waitForTimeout(700); const w2 = await wide(); check(w2 > w1 * 2.4, `zoom in: ${w1} to ${w2} px`); await shot('in');
  const size = await p.evaluate(() => [document.getElementById('chart').clientWidth, document.getElementById('scroll').clientWidth]); check(size[0] === size[1], 'the graph is as wide as the screen: ' + size);
  await p.evaluate(() => { document.getElementById('scroll').scrollLeft += 300; }); await p.waitForTimeout(600); await shot('in2');
  check(await tall('chart') > 0.3, 'the height fits what is on screen: ' + (await tall('chart')).toFixed(2));
  // Pinch: the place between the fingers stays put.
  const before = ((await left()) + 200) / (await wide());
  await p.evaluate(() => { const v = document.getElementById('view'), r = v.getBoundingClientRect(), t = (id, x) => new Touch({ identifier: id, target: v, clientX: r.left + x, clientY: r.top + 90 }), go = (type, a, z) => v.dispatchEvent(new TouchEvent(type, { touches: [t(1, a), t(2, z)], cancelable: true, bubbles: true })); go('touchstart', 150, 250); go('touchmove', 125, 275); v.dispatchEvent(new TouchEvent('touchend', { touches: [] })); });
  const after = ((await left()) + 200) / (await wide()); check(await wide() > w2 * 1.3 && Math.abs(after - before) < 0.005, `pinch zooms around the fingers: ${before.toFixed(3)}, ${after.toFixed(3)}`);
  await p.click('#song'); await p.waitForTimeout(4500); check(await tall('flow') > 0.1, 'whole song is zoomed too'); await shot('song'); await p.click('#song');
  for (let i = 0; i < 6 && !(await p.isDisabled('#out')); i++) await p.click('#out'); check(await p.isDisabled('#out'), 'and out again');
  await p.click('#hearT'); await p.waitForTimeout(300); check(await wide() === w1 && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && !errors.length, 'back to normal, no errors ' + errors.join());
  await b.close(); server.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 300)); process.exit(1); });
