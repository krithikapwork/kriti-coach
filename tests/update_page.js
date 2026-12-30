// An open copy of the app moves to a new version when it comes back to the front, but not during practice.
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const live = path.join(__dirname, '../live'), types = { '.html': 'text/html', '.js': 'text/javascript' }; let fresh = false, pages = 0;
const server = http.createServer((q, r) => { const u = q.url.split('?')[0], f = path.join(live, u === '/' ? 'index.html' : path.basename(u)); if (f.endsWith('.mp3') || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } let t = fs.readFileSync(f); if (f.endsWith('.html')) { pages++; if (fresh) t = t.toString().replace(/\.js\?v=\w+/g, '.js?v=new123').replace('<h1>', '<h1 id="fresh">'); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cache-control': 'max-age=600' }); r.end(t); }).listen(0);
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }), p = await b.newPage(), check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) process.exitCode = 1; };
  const front = () => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))), isNew = () => p.evaluate(() => !!document.getElementById('fresh'));
  await p.goto(`http://localhost:${server.address().port}/`); await p.waitForFunction(() => document.getElementById('status').textContent === 'Ready'); await p.waitForTimeout(2000);
  check(!(await isNew()), 'same version stays'); fresh = true;
  await p.click('#gear'); await front(); await p.waitForTimeout(2500); check(!(await isNew()), 'waits while settings are open');
  await p.click('#close'); await p.waitForFunction(() => document.getElementById('fresh'), null, { timeout: 6000 }).catch(() => {}); check(await isNew(), 'then updates by itself');
  const n = pages; await p.waitForTimeout(3500); check(pages - n <= 2, 'and does not keep reloading');
  await b.close(); server.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 300)); process.exit(1); });
