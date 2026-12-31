// The two white sliders, the yellow part and the green selection. Usage: node tests/player_page.js <long audio file> [screenshots folder]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const live = path.join(__dirname, '../live'), types = { '.html': 'text/html', '.js': 'text/javascript' }, [file, shots] = process.argv.slice(2);
const server = http.createServer((q, r) => { const u = q.url.split('?')[0], f = path.join(live, u === '/' ? 'index.html' : path.basename(u)); if (f.endsWith('.mp3') || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }).listen(0);
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }), p = await b.newPage({ viewport: { width: 390, height: 844 } }), errors = [], check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) process.exitCode = 1; };
  p.on('pageerror', (e) => errors.push(e.message));
  const idle = (t) => p.waitForTimeout(t), status = (s) => p.waitForFunction((x) => document.getElementById('status').textContent === x, s, { timeout: 30000 }), settled = () => p.waitForFunction(() => !document.querySelector('.stale'), null, { timeout: 30000 }), shot = (n) => shots && p.screenshot({ path: `${shots}/player_${n}.png` });
  const num = async (id) => +(await p.getAttribute(id, 'aria-valuenow')), at = () => num('#dot'), both = async () => Math.abs((await num('#dot')) - (await num('#gdot'))) < 0.11, yellow = async () => [await num('#g0'), await num('#g1')], inside = async () => { const [a, z] = await yellow(), t = await at(); return t >= a - 0.1 && t <= z + 0.1; };
  const names = () => p.$$eval('#names button:not([hidden])', (x) => x.map((e) => e.textContent).join(' ')), pick = () => p.$$eval('#names .in', (x) => x.map((e) => e.textContent).join(' ')), reel = () => p.evaluate(() => document.getElementById('reel').scrollLeft), playing = async () => (await p.textContent('#hearT')) === 'Stop', left = () => p.evaluate(() => document.getElementById('scroll').scrollLeft);
  const middle = async (id) => { const r = await p.locator(id).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const drag = async (id, dx, hold = 0) => { const [x, y] = await middle(id); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx / 2, y); await p.mouse.move(x + dx, y); if (hold) await idle(hold); await p.mouse.up(); await idle(80); };
  // Like some phones: the first time sound starts, it starts from 0.
  await p.addInitScript(() => { const play = HTMLMediaElement.prototype.play, seen = new WeakMap(); HTMLMediaElement.prototype.play = function () { const r = play.call(this); if (seen.get(this) === this.src) return r; return r.then((v) => { seen.set(this, this.src); this.currentTime = 0; return v; }); }; });
  await p.goto(`http://localhost:${server.address().port}/`); await status('Ready');
  await p.setInputFiles('#file', file); await p.waitForFunction(() => document.getElementById('sheet').open, null, { timeout: 30000 }); await p.click('#close'); await status('Ready');
  const [y0, y1] = await yellow(); check(await both() && await inside() && Math.abs(await at() - y0) < 0.2, `opens with the slider at the start of the yellow part: ${await at()}, ${y0} to ${y1}`); await shot('open');
  // Graph slider: inside the yellow part only.
  await drag('#gdot', 90); const g1 = await at(); check(g1 > y0 + 0.5 && await both(), `graph slider moves both: ${g1}`);
  await drag('#gdot', 400, 1500); const g2 = await at(); check(g2 > g1 + 2 && g2 <= y1 && await left() > 50 && await both(), `held at the side, the graph moves along: ${g2}`);
  await drag('#gdot', 600, 6000); check(await at() <= y1 && (await yellow()).join() === [y0, y1].join(), `and stops at the end of the yellow part: ${await at()}`);
  // Track slider: the whole song, with the yellow part coming along.
  const n0 = await names(); await drag('#dot', 330, 700); await settled(); const t1 = await at(), [a1, z1] = await yellow(); check(t1 > 60 && await reel() > 100 && await inside() && await both() && Math.abs(z1 - a1 - (y1 - y0)) < 0.11, `track slider goes through the song, yellow follows: ${t1}, ${a1} to ${z1}`);
  check(await names() !== n0 && (await names()).length > 0, 'and the graph shows the new swaras');
  await drag('#dot', -200); await settled(); check(await at() < t1 - 20 && await inside() && await both(), `back again: ${await at()}`);
  await drag('#dot', 330, 8000); await settled(); const end = await num('#g1'); check(Math.abs(end - +(await p.getAttribute('#dot', 'aria-valuemax'))) < 0.2, `up to the very end: ${end}`); await drag('#dot', -200); await settled(); await shot('track');
  // Tapping only moves the slider.
  const chart = await p.locator('#chart').boundingBox(); await p.mouse.click(chart.x + 200, chart.y + 40); const c1 = await at(); check(await pick() === '' && await both() && await inside(), `tapping the graph only moves the slider: ${c1}`);
  // Swiping or tapping the track.
  const dot0 = await at(), r0 = await reel(); await p.evaluate(() => { document.getElementById('reel').scrollLeft -= 500; }); await idle(100); check(await reel() < r0 - 400 && await at() === dot0, 'swiping the track only scrolls it');
  const over = await p.locator('#over').boundingBox(); await p.mouse.click(over.x + 150, over.y + 26); await status('Ready'); check(await at() < dot0 - 20 && await inside() && await both(), `tapping the track goes there: ${await at()}`);
  // Green selection, straight on the swara names. The white slider stays where it is.
  await drag('#gdot', 120); const stay = await at(), chips = p.locator('#names button:not([hidden])'), same = async () => Math.abs(await at() - stay) < 0.11;
  const view = await p.evaluate(() => { const s = document.getElementById('scroll').getBoundingClientRect(); return [...document.querySelectorAll('#names button:not([hidden])')].findIndex((e) => e.getBoundingClientRect().left > s.left + 50); });
  await chips.nth(view).click({ position: { x: 5, y: 20 } }); const s1 = await pick(); check(s1 && !/ /.test(s1) && await p.isVisible('#box') && await same(), `tap a swara: ${s1}, slider stays at ${await at()}`); await shot('select');
  const wide = async () => (await p.locator('#box').boundingBox()).width, w1 = await wide(); await drag('#b1', 150); const w2 = await wide(); check(w2 > w1 + 40 && / /.test(await pick()), `drag the right handle: ${w1.toFixed(0)} to ${w2.toFixed(0)} px, ${await pick()}`); await shot('dragged');
  await drag('#b0', 90); const w3 = await wide(); check(w3 < w2, `drag the left handle: ${await pick()}`); await drag('#b0', -90);
  await drag('#b1', -300); check(await wide() > 0 && await wide() < w2, 'the handles cannot cross: ' + await pick()); await drag('#b1', 100); check(await same(), 'the slider has not moved');
  // Loop on: the green part goes round, and the track stays put.
  const [ya] = await yellow(), rr = await reel(), seen = []; await p.click('#hearT'); for (let i = 0; i < 60; i++) { seen.push(await at()); await idle(100); }
  const turns = seen.filter((v, i) => i && v < seen[i - 1] - 0.05).length; check(await playing() && turns >= 2 && Math.min(...seen) > ya - 0.2 && (await yellow())[0] === ya && await reel() === rr && await both(), `Loop repeats the selection: ${turns} times, ${Math.min(...seen)} to ${Math.max(...seen)}, track still`); await shot('loop');
  await p.click('#hearT'); const st = await at(); await idle(300); check(!(await playing()) && Math.abs(await at() - st) < 0.15, `Stop, and the slider stays: ${st}`);
  // Loop off with a green part: the song goes on past it, into the next yellow part, and never jumps back.
  await p.click('#loop'); const boxEnd = Math.max(...seen), path_ = []; await p.click('#hearT'); for (let i = 0; i < 150; i++) { path_.push(await at()); await idle(100); }
  await settled(); check(await playing() && path_[149] > boxEnd + 10 && (await yellow())[0] > ya + 5 && path_.every((v, i) => !i || v >= path_[i - 1] - 0.11) && await inside(), `Loop off carries on past the green part: ${path_[0]} to ${path_[149]}, yellow from ${ya} to ${(await yellow())[0]}`);
  await p.click('#hearT'); await chips.nth(1).click();
  await p.mouse.click(chart.x + 200, chart.y + 200);
  // The slider is moved: Play starts there, inside the green part, before it or after it, with Loop on or off.
  const from = async (what) => { await p.click('#hearT'); await idle(700); const v = await at(); await p.click('#hearT'); return [v, what]; };
  for (const on of [true, false]) { if ((await p.getAttribute('#loop', 'aria-pressed') === 'true') !== on) await p.click('#loop'); for (const x of [40, 150, 290]) { await p.mouse.click(chart.x + x, chart.y + 200); const want = await at(), [v] = await from(); check(v >= want - 0.05 && v < want + 1, `Loop ${on ? 'on' : 'off'}, green part, slider moved to ${want}: plays from ${v}`); } }
  const rest = await at(); await p.click('#clear'); check(await pick() === '' && await p.isHidden('#box') && Math.abs(await at() - rest) < 0.11, `✕ clears it, slider stays: ${await at()}`);
await drag('#gdot', -40); const go = await at(); await p.click('#hearT'); await idle(300); check(await at() >= go && await at() < go + 0.8, `Play starts from the white slider: ${go}, ${await at()}`); await p.click('#hearT');
  // The song plays on through the yellow part.
  await drag('#gdot', 30); const [a2, z2] = await yellow(); await drag('#gdot', 700, 5000); const e = await at(); check(e > z2 - 2, `near the end of the yellow part: ${e} of ${z2}`);
  await p.click('#hearT'); await idle(3200); await settled(); const [a3] = await yellow(); check(await playing() && await at() > e + 2 && a3 > a2 + 5 && await inside() && await both(), `plays on, yellow moves on: ${await at()}, from ${a3}`); await shot('playing');
  await drag('#dot', -120); await idle(600); await settled(); check(await playing() && await inside() && await at() < e - 5, `dragged while playing, carries on: ${await at()}`);
  await drag('#gdot', 60); check(await playing() && await inside(), `also on the graph: ${await at()}`);
  await p.click('#hearT'); const q = await at(); await idle(300); check(!(await playing()) && Math.abs(await at() - q) < 0.3, 'pauses'); // Loop switched on along the way: back round at the end of the yellow part.
  await p.click('#hearT'); await idle(300); await p.click('#loop'); const [ly, lz] = await yellow(); await drag('#gdot', 700, 5000); await idle(2500); check(await playing() && (await yellow())[0] === ly && await at() < lz - 5, `Loop on while playing: ${await at()} in ${ly} to ${lz}`); await p.click('#hearT');
  // Loop on without a selection, slider dragged on the graph and on the track.
  await drag('#gdot', -80); { const want = await at(); await p.click('#hearT'); await idle(600); const v = await at(); check(v >= want - 0.05 && v < want + 1, `Loop on, dragged on the graph to ${want}: plays from ${v}`); await p.click('#hearT'); }
  await drag('#dot', -45); await settled(); { const want = await at(); await p.click('#hearT'); await idle(600); const v = await at(); check(v >= want - 0.05 && v < want + 1, `dragged on the track to ${want}: plays from ${v}`); await p.click('#hearT'); }
  await p.focus('#dot'); const k = await at(); await p.keyboard.press('PageUp'); await settled(); check(await at() > k + 25 && await inside(), 'keys work');
  // Yellow handles.
  await p.evaluate(() => { document.getElementById('reel').scrollLeft += 80; }); await idle(200);      // swipe the handle into view
  const [a4, z4] = await yellow(); await drag('#g1', 60); await status('Ready'); const [a5, z5] = await yellow(); check(z5 - a5 > z4 - a4 && z5 - a5 <= 30.1 && await inside(), `yellow handle: ${(z4 - a4).toFixed(1)} to ${(z5 - a5).toFixed(1)} s`); await shot('long');
  const see = async () => { await p.evaluate(() => { const r = document.getElementById('reel'); r.scrollLeft += document.getElementById('g1').getBoundingClientRect().x - 150; }); await idle(250); };
  // A yellow handle moves only itself: 30 s at most, no racing at the side, and a click after letting go does nothing.
  await see(); const [h0, h1] = await yellow(); await drag('#g1', 170); await settled(); const [i0, i1] = await yellow(); check(i0 === h0 && i1 - i0 > 29.8 && i1 - i0 < 30.1, `the right handle stops at 30 s, the left one stays: ${h0} to ${h1}, then ${i0} to ${i1}`);
  await see();
  { const [x, y] = await middle('#g1'); await p.mouse.move(x + 6, y); await p.mouse.down(); for (let k = 1; k <= 8; k++) await p.mouse.move(x + 6 - k * 10, y); await p.mouse.up(); await settled(); await idle(300); const [j0, j1] = await yellow(); check(j0 === i0 && Math.abs(i1 - j1 - 80 / 6) < 0.6, `and goes exactly where it is let go: ${j0} to ${j1}`); }
  // From here and To here put the ends of the yellow part exactly at the white slider.
  { const put = async (t) => { await p.evaluate((t) => { const r = document.getElementById('reel'); r.scrollLeft = t * 6 - 150; }, t); await idle(200); const r = await p.locator('#strip').boundingBox(); const e = await p.locator('#reel').boundingBox(); await p.mouse.click(r.x + t / 399.8 * r.width, r.y + r.height + 12); await settled(); await idle(200); };
    await put(200); const c2 = await p.locator('#chart').boundingBox(); await p.mouse.click(c2.x + 120, c2.y + 60); await idle(200); const s1 = await at(); await p.click('#from-here'); await settled(); const [a1, b1] = await yellow(); check(Math.abs(a1 - s1) < 0.11 && Math.abs(await at() - s1) < 0.11, `From here: slider ${s1}, yellow ${a1} to ${b1}`);
    await p.mouse.click(c2.x + 200, c2.y + 60); await idle(200); const s2 = await at(); await p.click('#to-here'); await settled(); const [a2, b2] = await yellow(); check(Math.abs(a2 - a1) < 0.11 && Math.abs(b2 - s2) < 0.15, `To here: slider ${s2}, yellow ${a2} to ${b2}`); await shot('ends');
    await put(100); await p.click('#from-here'); await settled(); const [a3] = await yellow(); await put(a3 + 17); const s3 = await at(); await p.click('#to-here'); await settled(); const [a6, b6] = await yellow(); check(Math.abs(a6 - a3) < 0.11 && Math.abs(b6 - s3) < 0.15, `also when the end is outside the yellow part: ${a6} to ${b6}`);
    await p.click('#hearT'); await idle(900); await p.click('#from-here'); await idle(1800); await p.click('#to-here'); await idle(700); const [a7, b7] = await yellow(); check(b7 - a7 > 1 && b7 - a7 < 3.5 && a7 > a6 && await playing(), `and by ear while it plays: ${a7} to ${b7}`); await p.click('#hearT'); }
  // One thing at a time.
  await p.click('#hearT'); await idle(300); check(await p.isDisabled('#go') && await p.textContent('#hearMe') === 'Next', 'Start waits while the song plays'); await p.click('#hearT'); await idle(200); check(!(await p.isDisabled('#go')), 'and is back after Stop');
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && !errors.length, 'fits the screen, no errors ' + errors.join());
  await b.close(); server.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 400)); process.exit(1); });
