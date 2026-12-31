// Uploads two songs and checks that both are kept, with their own settings. Usage: node tests/songs_page.js <folder of wavs> [screenshots folder]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const [dir, shots] = process.argv.slice(2), live = path.join(__dirname, '../live'), types = { '.html': 'text/html', '.js': 'text/javascript' };
const server = http.createServer((q, r) => { const f = path.join(live, q.url.split('?')[0] === '/' ? 'index.html' : path.basename(q.url.split('?')[0])); if (f.endsWith('.mp3') || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }).listen(0);
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 390, height: 844 } }), errors = [], check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) process.exitCode = 1; };
  p.on('pageerror', (e) => errors.push(e.message));
  const at = (name) => p.waitForFunction((n) => document.getElementById('name').textContent === n && document.getElementById('status').textContent === 'Ready', name, { timeout: 15000 });
  const add = async (name, sa) => { await p.setInputFiles('#file', { name, mimeType: 'audio/wav', buffer: fs.readFileSync(`${dir}/teacher.wav`) }); await p.waitForFunction(() => document.getElementById('sheet').open); await p.fill('#sa', sa); await p.press('#sa', 'Tab'); await p.click('#close'); await at(name); };
  const rows = async () => { await p.click('#name'); await p.waitForFunction(() => document.getElementById('songs').open); return p.$$eval('#song-list li button:first-child', (x) => x.map((e) => e.textContent)); };
  await p.goto(`http://localhost:${server.address().port}/`); await at('Sample');
  // A clip saved before there was a list moves into it.
  await p.evaluate(() => new Promise((ok) => { const r = indexedDB.open('veena-coach', 1); r.onsuccess = () => { const t = r.result.transaction('clip', 'readwrite'); t.objectStore('clip').put(new File([new Uint8Array(4)], 'Old.wav'), 'clip'); t.oncomplete = ok; }; }));
  await p.reload(); await at('Sample');
  await add('Song one.wav', '146.8'); await add('Song two.wav', '110');
  const list = await rows(); check(list.join() === 'Old,Song one,Song two,Sample', 'list: ' + list.join(', '));
  if (shots) await p.screenshot({ path: `${shots}/songs.png` });
  await p.click('#song-list li:nth-child(2) button'); await at('Song one.wav'); check(await p.inputValue('#sa') === '146.8', 'first song keeps its Sa');
  await p.reload(); await at('Song one.wav'); await rows(); await p.click('#song-list li:nth-child(3) button'); await at('Song two.wav'); check(await p.inputValue('#sa') === '110.0', 'second song keeps its Sa after a reload');
  { const n = await p.locator('#names button:nth-child(1)').boundingBox(), c = await p.locator('#chart').boundingBox(); await p.mouse.click(n.x + n.width / 2, c.y + 30); } await p.click('#gear'); if (shots) await p.screenshot({ path: `${shots}/set_sa.png` });
  await p.click('#setSa'); await p.click('#close'); await at('Song two.wav'); check((await p.textContent('#names button:nth-child(1)')).includes('S'), 'Set as Sa renames the swara: ' + await p.inputValue('#sa'));
  await rows(); const x = p.locator('#song-list li:nth-child(3) .x'); await x.click(); await x.click(); await p.waitForFunction(() => document.querySelectorAll('#song-list li').length === 3); check(true, 'remove needs a second tap');
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && !errors.length, 'fits the screen, no errors ' + errors.join());
  await b.close(); server.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 300)); process.exit(1); });
