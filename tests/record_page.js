// The Record screen: one recording is kept, replaced only by a finished one. Usage: node tests/record_page.js <folder of wavs> [screenshots folder]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const [dir, shots] = process.argv.slice(2), live = path.join(__dirname, '../live'), types = { '.html': 'text/html', '.js': 'text/javascript', '.mp3': 'audio/mpeg' };
const server = http.createServer((q, r) => { const f = path.join(live, q.url.split('?')[0] === '/' ? 'index.html' : path.basename(q.url.split('?')[0])); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); }).listen(0);
const check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) process.exitCode = 1; }, home = fs.mkdtempSync(path.join(os.tmpdir(), 'kriti-'));
// The same phone, opened again with another sound at its microphone.
async function open(mic) {
  const b = await chromium.launchPersistentContext(home, { viewport: { width: 390, height: 844 }, args: ['--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${dir}/${mic}.wav`] });
  const p = b.pages()[0] || await b.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
  await p.goto(`http://localhost:${server.address().port}/`); await p.waitForFunction(() => document.getElementById('status').textContent === 'Ready', null, { timeout: 15000 });
  p.enter = async () => { await p.click('#side'); await p.waitForFunction(() => document.getElementById('record').open); };
  p.says = (re, ms = 15000) => p.waitForFunction((r) => new RegExp(r).test(document.getElementById('rec-status').textContent), re, { timeout: ms, polling: 50 });
  p.saved = () => p.evaluate(() => new Promise((ok) => { const r = indexedDB.open('veena-coach', 1); r.onsuccess = () => { const q = r.result.transaction('clip').objectStore('clip').get('take'); q.onsuccess = () => { r.result.close(); const t = q.result; ok(t ? { when: t.when, size: t.sound.byteLength, dur: t.dur, name: t.part.name, bad: t.results.filter((x) => x && x.issues.length).length } : null); }; }; }));
  p.done = async () => { check(!p.errors.length, 'no errors ' + p.errors.join()); await b.close(); };
  return p;
}
(async () => {
  let p = await open('record_good');
  await p.setInputFiles('#file', `${dir}/teacher.wav`); await p.waitForFunction(() => document.getElementById('sheet').open);
  for (const id of ['#sa', '#mySa']) { await p.fill(id, '146.8'); await p.press(id, 'Tab'); } await p.click('#close');
  check(await p.textContent('#side') === 'Record', 'Record is on the main screen'); if (shots) await p.screenshot({ path: `${shots}/rec_main.png` });
  await p.enter(); check(await p.isVisible('#record') && await p.isDisabled('#rec-mine') && await p.isHidden('#rec-delete'), 'the Record screen opens empty'); if (shots) await p.screenshot({ path: `${shots}/rec_empty.png` });
  await p.click('#rec-teacher'); await p.says('Teacher'); await p.waitForTimeout(600); await p.click('#rec-teacher'); await p.says('Ready'); check(true, 'the teacher plays and stops');
  await p.click('#rec-go'); await p.says('^3$'); await p.says('Recording'); const quiet = await p.evaluate(() => document.getElementById('rec-teacher').disabled); await p.waitForTimeout(1500); if (shots) await p.screenshot({ path: `${shots}/rec_playing.png` });
  await p.says('Your recording', 25000); const one = await p.saved(); check(quiet && one && one.name === 'teacher.wav' && one.bad === 0, 'it stops by itself, and a good take is all right: ' + await p.textContent('#rec-score') + ' ' + JSON.stringify(one));
  if (shots) await p.screenshot({ path: `${shots}/rec_done.png` });
  await p.click('#rec-mine'); await p.says('You'); await p.waitForTimeout(700); check(await p.evaluate(() => !document.getElementById('rec-mine').disabled), 'my recording plays'); await p.says('Ready', 15000);
  await p.click('#rec-go'); await p.says('Recording'); await p.click('#rec-close'); await p.says('Cancelled'); check((await p.saved()).when === one.when && await p.isEnabled('#rec-mine'), 'a cancelled try leaves the old one');
  await p.done();

  p = await open('record_bad');
  await p.enter(); check(await p.isEnabled('#rec-mine') && /right/.test(await p.textContent('#rec-score')), 'it is still there after closing the app');
  await p.click('#rec-go'); await p.says('Recording'); await p.says('Your recording', 25000); const two = await p.saved(); check(two.when > one.when && two.bad === 1, 'recording again replaces it, with the mistake marked: ' + await p.textContent('#rec-score'));
  check(await p.$$eval('#rec-notes li', (x) => x.length) === 1, 'the mistake is listed'); if (shots) await p.screenshot({ path: `${shots}/rec_bad.png` });
  // The phone is full: the recording can still be heard, and the page says that it is not saved.
  await p.evaluate(() => { IDBObjectStore.prototype.put = function () { const q = this.get('x'); this.transaction.abort(); return q; }; });
  await p.click('#rec-go'); await p.says('Recording'); await p.says('Your recording', 25000); check(/Not saved/.test(await p.textContent('#rec-when')) && (await p.saved()).when === two.when, 'a full phone is said clearly, and the old one stays');
  // Another part: the saved one is offered, not shown as this part's.
  await p.click('#rec-close'); await p.reload(); await p.waitForFunction(() => document.getElementById('status').textContent === 'Ready');
  await p.evaluate(() => document.querySelector('#names button:nth-child(1)').click()); await p.enter(); check(await p.isDisabled('#rec-mine') && await p.isVisible('#rec-other') && await p.isVisible('#rec-warn'), 'another part offers the saved one'); if (shots) await p.screenshot({ path: `${shots}/rec_other.png` });
  await p.click('#rec-other'); check(await p.isEnabled('#rec-mine'), 'and opens it');
  await p.click('#rec-delete'); check(!!(await p.saved()), 'delete needs a second tap'); await p.click('#rec-delete'); await p.says('Deleted'); check(await p.saved() === null, 'deleted');
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits the screen'); await p.done(); server.close();
})().catch((e) => { console.log('FAIL', e.message.slice(0, 400)); process.exit(1); }).finally(() => fs.rmSync(home, { recursive: true, force: true }));
