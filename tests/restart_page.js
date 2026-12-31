// Play, Stop, Play: the slider must move whenever there is sound, also on phones that never confirm that a sound has started
// (quiet) or whose clock stands still (frozen). Usage: node tests/restart_page.js <long audio>
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), live = path.join(__dirname, '../live');
const server = http.createServer((q, r) => { const u = q.url.split('?')[0], f = path.join(live, u === '/' ? 'index.html' : path.basename(u)); if (f.endsWith('.mp3') || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript' }[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }).listen(0);
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const run = async (kind, loop) => {
    const p = await b.newPage({ viewport: { width: 390, height: 844 } }), errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript((kind) => {
      window.EL = new Set(); const P = HTMLMediaElement.prototype, play = P.play, d = Object.getOwnPropertyDescriptor(P, 'currentTime'), times = new WeakMap(), stuck = new WeakMap();
      window.REAL = () => [...EL].filter((e) => !e.paused && !e.muted).map((e) => d.get.call(e));
      P.play = function () { EL.add(this); const n = (times.get(this) || 0) + 1; times.set(this, n); const r = play.call(this); if (!window.ODD || kind === 'normal') return r;
        if (kind === 'quiet') { r.catch(() => {}); return new Promise(() => {}); }
        if (kind === 'refuses') { r.catch(() => {}); return Promise.reject(new DOMException('interrupted', 'AbortError')); }
        return r.then((v) => { stuck.set(this, d.get.call(this)); return v; }); };
      if (kind === 'frozen') { Object.defineProperty(P, 'currentTime', { ...d, get() { return !this.paused && stuck.has(this) ? stuck.get(this) : d.get.call(this); }, set(v) { stuck.delete(this); d.set.call(this, v); } }); addEventListener('pause', (e) => stuck.delete(e.target), true); }
    }, kind);
    await p.goto(`http://localhost:${server.address().port}/`); await p.waitForFunction(() => document.getElementById('status').textContent === 'Ready'); await p.setInputFiles('#file', process.argv[2]); await p.waitForFunction(() => document.getElementById('sheet').open, null, { timeout: 60000 }); await p.click('#close'); if (!loop) await p.click('#loop');
    const at = async () => +(await p.getAttribute('#dot', 'aria-valuenow')), idle = (ms) => p.waitForTimeout(ms), bad = [];
    await p.click('#hearT'); await idle(700); await p.click('#hearT'); await idle(300); await p.evaluate(() => { window.ODD = true; });
    for (const [on, off] of [[700, 500], [250, 40], [30, 30], [0, 300]]) {
      const from = await at(); await p.click('#hearT'); await idle(on); await p.click('#hearT'); await idle(off); await p.click('#hearT'); await idle(1100); const a = await at(); await idle(700); const z = await at(), sound = await p.evaluate(() => REAL());
      if (!(a >= from && z - a > 0.35 && z - a < 1.6 && sound.length === 1)) bad.push(`${on}/${off}: ${from}, ${a} to ${z}, sound ${sound}`); await p.click('#hearT'); await idle(200); if (await p.evaluate(() => REAL().length)) bad.push('sound after Stop');
    }
    const ok = !bad.length && !errors.length; console.log(ok ? 'ok  ' : 'FAIL', `${kind}, Loop ${loop ? 'on' : 'off'}`, bad.join(' | '), errors.join()); if (!ok) process.exitCode = 1; await p.close();
  };
  for (const loop of [true, false]) await Promise.all(['normal', 'quiet', 'refuses', 'frozen'].map((k) => run(k, loop)));
  await b.close(); server.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 300)); process.exit(1); });
