// The two white sliders, the yellow part and the green selection. Usage: node tests/player_page.js <long audio file> [screenshots folder]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const live = path.join(__dirname, '../live'), types = { '.html': 'text/html', '.js': 'text/javascript' }, [file, shots] = process.argv.slice(2);
const server = http.createServer((q, r) => { const u = q.url.split('?')[0], f = path.join(live, u === '/' ? 'index.html' : path.basename(u)); if (f.endsWith('.mp3') || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }).listen(0);
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }), p = await b.newPage({ viewport: { width: 390, height: 844 } }), errors = [], check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) process.exitCode = 1; };
  p.on('pageerror', (e) => errors.push(e.message));
  const idle = (t) => p.waitForTimeout(t), status = (s) => p.waitForFunction((x) => document.getElementById('status').textContent === x, s, { timeout: 30000 }), settled = () => p.waitForFunction(() => !document.querySelector('.stale'), null, { timeout: 30000 }), shot = (n) => shots && p.screenshot({ path: `${shots}/player_${n}.png` });
  const num = async (id) => +(await p.getAttribute(id, 'aria-valuenow')), at = () => num('#dot'), both = async () => Math.abs((await num('#dot')) - (await num('#gdot'))) < 0.11, yellow = async () => [await num('#g0'), await num('#g1')], inside = async () => { const [a, z] = await yellow(), t = await at(); return t >= a - 0.1 && t <= z + 0.1; };
  const names = () => p.$$eval('#names button:not([hidden])', (x) => x.map((e) => e.textContent).join(' ')), pick = () => p.textContent('#pick'), playing = async () => (await p.getAttribute('#song', 'aria-label')) === 'Pause the song', left = () => p.evaluate(() => document.getElementById('scroll').scrollLeft);
  const middle = async (id) => { const r = await p.locator(id).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const drag = async (id, dx, hold = 0) => { const [x, y] = await middle(id); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx / 2, y); await p.mouse.move(x + dx, y); if (hold) await idle(hold); await p.mouse.up(); await idle(80); };
  await p.goto(`http://localhost:${server.address().port}/`); await status('Ready');
  await p.setInputFiles('#file', file); await p.waitForFunction(() => document.getElementById('sheet').open, null, { timeout: 30000 }); await p.click('#close'); await status('Ready');
  const [y0, y1] = await yellow(); check(await both() && await inside() && Math.abs(await at() - y0) < 0.2, `opens with the slider at the start of the yellow part: ${await at()}, ${y0} to ${y1}`); await shot('open');
  // Graph slider: inside the yellow part only.
  await drag('#gdot', 90); const g1 = await at(); check(g1 > y0 + 0.5 && await both(), `graph slider moves both: ${g1}`);
  await drag('#gdot', 400, 1500); const g2 = await at(); check(g2 > g1 + 2 && g2 <= y1 && await left() > 50 && await both(), `held at the side, the graph moves along: ${g2}`);
  await drag('#gdot', 600, 6000); check(await at() <= y1 && (await yellow()).join() === [y0, y1].join(), `and stops at the end of the yellow part: ${await at()}`);
  // Track slider: the whole song, with the yellow part coming along.
  const n0 = await names(); await drag('#dot', 120); await settled(); const t1 = await at(), [a1, z1] = await yellow(); check(t1 > 60 && await inside() && await both() && Math.abs(z1 - a1 - (y1 - y0)) < 0.11, `track slider goes through the song, yellow follows: ${t1}, ${a1} to ${z1}`);
  check(await names() !== n0 && (await names()).length > 0, 'and the graph shows the new swaras');
  await drag('#dot', -60); await settled(); check(await at() < t1 - 30 && await inside() && await both(), `back again: ${await at()}`);
  await drag('#dot', 900); await settled(); const end = await num('#g1'); check(Math.abs(end - +(await p.getAttribute('#dot', 'aria-valuemax'))) < 0.2, `up to the very end: ${end}`); await drag('#dot', -150); await settled();
  // Tapping only moves the slider.
  const chart = await p.locator('#chart').boundingBox(); await p.mouse.click(chart.x + 200, chart.y + 40); const c1 = await at(); check(await pick() === 'Select' && await both() && await inside(), `tapping the graph only moves the slider: ${c1}`);
  await p.locator('#names button:not([hidden])').nth(1).click(); check(await pick() === 'Select' && await at() !== c1, `so does tapping a name: ${await at()}`);
  // Green selection.
  await p.click('#pick'); const s1 = await pick(); check(/✕$/.test(s1) && await p.isVisible('#box'), 'Select: ' + s1); await shot('select');
  const wide = async () => (await p.locator('#box').boundingBox()).width, w1 = await wide(); await drag('#b1', 110); const w2 = await wide(); check(w2 > w1 + 40, `drag the right handle: ${w1.toFixed(0)} to ${w2.toFixed(0)} px, ${await pick()}`);
  await drag('#b0', 60); const w3 = await wide(); check(w3 < w2, `drag the left handle: ${w3.toFixed(0)} px, ${await pick()}`); await shot('dragged');
await p.evaluate(() => { document.getElementById('scroll').scrollLeft += 130; }); await drag('#b1', -500); const w4 = await wide(); check(w4 > 0 && w4 < w3 && !/ to /.test(await pick()), 'the handles cannot cross: ' + await pick()); await drag('#b1', 90); check(/ to /.test(await pick()), 'and it opens again: ' + await pick());
  const sel = await pick(), from = await at(); await p.click('#hearT'); await idle(250); const h1 = await at(), l1 = await left(); await idle(250); check(await at() > h1 && h1 >= from - 0.1 && await both(), `Teacher plays the selection and both sliders move: ${from}, ${h1}, ${await at()}`);
  await p.waitForFunction(() => document.querySelectorAll('.now').length <= 1); await p.click('#pick'); check(await pick() === 'Select' && await p.isHidden('#box'), `✕ clears ${sel}`);
  // The song plays on through the yellow part.
  await drag('#gdot', 30); const [a2, z2] = await yellow(); await drag('#gdot', 700, 5000); const e = await at(); check(e > z2 - 2, `near the end of the yellow part: ${e} of ${z2}`);
  await p.click('#song'); await idle(3200); await settled(); const [a3] = await yellow(); check(await playing() && await at() > e + 2 && a3 > a2 + 5 && await inside() && await both(), `plays on, yellow moves on: ${await at()}, from ${a3}`); await shot('playing');
  await drag('#dot', -80); await idle(600); await settled(); check(await playing() && await inside() && await at() < e, `dragged while playing, carries on: ${await at()}`);
  await drag('#gdot', 60); check(await playing() && await inside(), `also on the graph: ${await at()}`);
  await p.click('#song'); const q = await at(); await idle(300); check(!(await playing()) && Math.abs(await at() - q) < 0.3, 'pauses'); await p.click('#song'); await idle(300); await p.click('#hearT'); await idle(200); check(!(await playing()), 'Teacher stops the song');
  await p.focus('#dot'); const k = await at(); await p.keyboard.press('PageUp'); await settled(); check(await at() > k + 25 && await inside(), 'keys work');
  // Yellow handles.
  const [a4, z4] = await yellow(); await drag('#g1', 12); await status('Ready'); const [a5, z5] = await yellow(); check(z5 - a5 > z4 - a4 && z5 - a5 <= 30.1 && await inside(), `yellow handle: ${(z4 - a4).toFixed(1)} to ${(z5 - a5).toFixed(1)} s`); await shot('long');
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && !errors.length, 'fits the screen, no errors ' + errors.join());
  await b.close(); server.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 400)); process.exit(1); });
