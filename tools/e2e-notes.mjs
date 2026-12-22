// Playwright check of the Owner comment mode on a phone (webkit iPhone emulation, touch taps).
//   node tools/e2e-notes.mjs [--url URL] [--engine webkit-iphone|chromium-pixel] [--shots DIR]
// Without --url the working tree is served locally. GitHub is never opened: window.open is stubbed and the URL it receives is checked.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..');
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const ENGINE = arg('--engine', 'webkit-iphone');
const SHOTS = arg('--shots', '');
let URL_ = arg('--url', '');

function loadPlaywright() {
  for (const c of [process.env.PLAYWRIGHT_DIR, 'playwright', `${process.env.HOME}/Laor/.ds-sync/node_modules/playwright`].filter(Boolean)) { try { return createRequire(import.meta.url)(c); } catch { /* next */ } }
  throw new Error('playwright not found: set PLAYWRIGHT_DIR');
}
const pw = loadPlaywright();
function cachedExe(prefix, rel) {
  const base = join(homedir(), 'Library', 'Caches', 'ms-playwright');
  if (!existsSync(base)) return undefined;
  for (const d of readdirSync(base).filter((x) => x.startsWith(prefix)).sort().reverse()) { const p = join(base, d, rel); if (existsSync(p)) return p; }
  return undefined;
}
async function launch(type) {
  try { return await type.launch(); } catch (e) {
    const exe = type === pw.webkit ? cachedExe('webkit_mac', 'pw_run.sh') : cachedExe('chromium-', 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
    if (!exe) throw e; return await type.launch({ executablePath: exe });
  }
}

let server = null;
if (!URL_) {
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.png': 'image/png' };
  server = createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
    const f = join(ROOT, p);
    if (!f.startsWith(ROOT) || !existsSync(f)) { res.writeHead(404); res.end('nf'); return; }
    res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  URL_ = `http://127.0.0.1:${server.address().port}/`;
}
URL_ = URL_.replace(/\/?$/, '/');

let fails = 0;
const check = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const def = ENGINE === 'chromium-pixel' ? { type: pw.chromium, dev: pw.devices['Pixel 7'] } : { type: pw.webkit, dev: pw.devices['iPhone 14'] };
const browser = await launch(def.type);
const ctx = await browser.newContext({ ...def.dev, viewport: { width: 375, height: 800 } });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
await page.addInitScript(() => { try { localStorage.setItem('hyf.healthSeen', 'true'); localStorage.setItem('hyf.lang', JSON.stringify('he')); localStorage.setItem('hyf.settings', JSON.stringify({ mute: true, beep: false, wake: false })); } catch {} window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; });
await page.goto(URL_ + '#/home'); await page.waitForSelector('#app .card, #app h1, #app article', { timeout: 15000 });

// off by default: nothing but the corner exists
check(await page.evaluate(() => !document.getElementById('notes-ui') && !!document.getElementById('notes-corner')), 'mode is off by default, only the corner detector exists');
const corner = async () => page.evaluate(() => { const r = document.getElementById('notes-corner').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
const tapCorner = async () => { const r = await corner(); await page.touchscreen.tap(r.x + 24, 24); };
const cr = await corner();
check(cr.w === 48 && cr.h === 48 && cr.y === 0, `corner 48x48 at the top (${JSON.stringify(cr)})`);
// 4 taps do nothing, the 5th turns it on
for (let i = 0; i < 4; i++) await tapCorner();
check(await page.evaluate(() => !document.getElementById('notes-ui')), '4 taps: still off');
await tapCorner();
await page.waitForSelector('#notes-ui .nt-dock');
check(true, '5 taps: mode on');
check((await page.textContent('.nt-dock .nt-btn')).includes('מצב הערות'), 'badge shows "מצב הערות"');
await page.screenshot({ path: SHOTS ? join(SHOTS, '0-badge-home.png') : undefined });

// persistence
await page.reload(); await page.waitForSelector('#notes-ui .nt-dock');
check(true, 'mode persists across reload');

// a tap with the mode on behaves exactly like normal: no interception, no outline, no note box
check(await page.evaluate(() => !document.querySelector('.nt-pose') || getComputedStyle(document.querySelector('.nt-pose')).display === 'none'), 'no pose-note button outside the player');
await page.waitForSelector('#app a[href^="#/"]', { timeout: 15000 });
const hashBefore = await page.evaluate(() => location.hash);
const target = await page.evaluate(() => { const a = [...document.querySelectorAll('#app a[href^="#/"]')].find((x) => x.getAttribute('href') !== location.hash); a.id = a.id || 'e2e-target'; return { id: a.id, href: a.getAttribute('href') }; });
await page.tap('#' + target.id);
await page.waitForFunction((h) => location.hash === h, target.href, { timeout: 5000 }).catch(() => {});
check(await page.evaluate((h) => location.hash === h, target.href) && target.href !== hashBefore, `a normal link tap navigates as usual (${hashBefore} -> ${target.href})`);
check(await page.evaluate(() => !document.querySelector('.nt-sheet') && !document.querySelector('[class*="notes-hl"]')), 'no note box and no outline after a normal tap');
check(await page.evaluate(() => JSON.parse(localStorage.getItem('hyf.notes') || '[]').length === 0), 'no note was created by the tap');

// player: the pose-note button
await page.goto(URL_ + '#/player/preset:qigong-joints'); await page.reload();
await page.waitForSelector('.p-name', { timeout: 15000 }); await page.waitForSelector('#notes-ui .nt-pose');
await page.waitForTimeout(1500);
const vis = await page.evaluate(() => { const b = document.querySelector('.nt-pose'), r = b.getBoundingClientRect(), c = document.querySelector('.p-ctrl').getBoundingClientRect(), f = document.querySelector('.p-fig').getBoundingClientRect(); return { txt: b.textContent, w: r.width, h: r.height, top: r.top, bottom: r.bottom, right: r.right, left: r.left, ctrlTop: c.top, figBottom: f.bottom, vw: innerWidth, vh: innerHeight }; });
check(vis.txt.includes('הערה על התנוחה הנוכחית'), 'button text: ' + vis.txt);
check(vis.h >= 44 && vis.w >= 150, `button is big enough to tap (${Math.round(vis.w)}x${Math.round(vis.h)})`);
check(vis.bottom <= vis.ctrlTop + 1, `button does not cover the controls bar (bottom ${Math.round(vis.bottom)} <= bar top ${Math.round(vis.ctrlTop)})`);
check(vis.top >= vis.figBottom, `button does not cover the figure (top ${Math.round(vis.top)} >= figure bottom ${Math.round(vis.figBottom)})`);
check(vis.left >= 0 && vis.right <= vis.vw, 'button inside the viewport width');
if (SHOTS) await page.screenshot({ path: join(SHOTS, '1-pose-button.png') });
const wasPaused = await page.evaluate(() => window.__player.paused);
const shown = await page.evaluate(() => ({ name: window.__player.list[window.__player.idx].pose.he, idx: window.__player.idx, total: window.__player.list.length }));
await page.tap('.nt-pose');
await page.waitForSelector('.nt-sheet textarea');
check(wasPaused === false && await page.evaluate(() => window.__player.paused === true), 'tapping the button pauses playback');
const hdr = await page.textContent('.nt-sheet .nt-ctx');
check(hdr.includes(shown.name), `box header shows the pose name (${hdr})`);
check(hdr.includes(`תרגיל ${shown.idx + 1} מתוך ${shown.total}`), 'box header shows "תרגיל X מתוך Y"');
await page.locator('.nt-sheet textarea').fill('התנועה כאן מהירה מדי');
if (SHOTS) await page.screenshot({ path: join(SHOTS, '2-note-box.png') });
// cancel resumes, saves nothing
await page.tap('.nt-sheet .nt-btn:not(.pri)');
check(await page.evaluate(() => !document.querySelector('.nt-sheet') && window.__player.paused === false), 'cancel closes the box and resumes');
check(await page.evaluate(() => JSON.parse(localStorage.getItem('hyf.notes') || '[]').length === 0), 'cancel saved nothing');
// save
await page.tap('.nt-pose');
await page.waitForSelector('.nt-sheet textarea');
await page.locator('.nt-sheet textarea').fill('התנועה כאן מהירה מדי');
await page.tap('.nt-sheet .nt-btn.pri');
await page.waitForFunction(() => !document.querySelector('.nt-sheet'));
check(await page.evaluate(() => window.__player.paused === false), 'player resumes after saving');
const notes = await page.evaluate(() => JSON.parse(localStorage.getItem('hyf.notes')));
const pn = notes[0];
check(notes.length === 1 && pn.text === 'התנועה כאן מהירה מדי', 'one note saved with the text');
const P = pn.player || {};
check(P.plan === 'preset:qigong-joints' && P.pose && P.poseName === shown.name && P.total === shown.total && P.step >= shown.idx + 1, 'note has plan, pose id, pose name, step/total: ' + JSON.stringify(P));
check(typeof P.stepSec === 'number' && typeof P.sessionSec === 'number' && P.sessionSec >= P.stepSec && 'level' in P && 'side' in P, 'note has level, side, step and session time');
check(pn.hash === '/player/preset:qigong-joints' && pn.lang === 'he' && pn.vp.w === 375 && (pn.view === '2d' || pn.view === '3d'), 'note has route, lang, 2D/3D, viewport');
check(!('el' in pn), 'note has no element field');

// send menu: URL has both notes + label, GitHub not opened
await page.tap('.nt-dock .nt-btn:not(.nt-pose)');
await page.waitForSelector('.nt-sheet .nt-list');
await page.screenshot({ path: SHOTS ? join(SHOTS, '3-send-menu.png') : undefined });
await page.locator('.nt-sheet .nt-btn.pri').first().tap();
const opened = await page.evaluate(() => window.__opened);
check(opened.length === 1, 'send opened exactly one issue URL');
const u = new URL(opened[0]);
check(u.origin + u.pathname === 'https://github.com/eligrumman/yoga-practice/issues/new' && u.searchParams.get('labels') === 'owner-notes', 'URL is the repo new-issue page with label owner-notes');
const body = u.searchParams.get('body');
check(body.includes('התנועה כאן מהירה מדי') && body.includes(P.pose) && body.includes(P.poseName), 'body contains the note and its pose');
check(/```json/.test(body) && /הערות מהאתר \d{4}-\d\d-\d\d \(1\)/.test(u.searchParams.get('title')), 'body has json block, title "הערות מהאתר <date> (1)"');
await page.waitForSelector('.nt-ask');
await page.screenshot({ path: SHOTS ? join(SHOTS, '4-sent-question.png') : undefined });
await page.locator('.nt-ask .nt-btn.pri').tap();
check(await page.evaluate(() => JSON.parse(localStorage.getItem('hyf.notes')).every((n) => n.sent)), 'confirming "נשלח?" marks the note as sent');
check((await page.textContent('.nt-sheet')).includes('הערות') && (await page.locator('.nt-sheet .nt-list li').count()) === 1, 'sent notes stay in the history list');

// off with the 5 taps again
await page.tap('.nt-sheet .nt-btn:has-text("סגור")');
for (let i = 0; i < 5; i++) await tapCorner();
await page.waitForFunction(() => !document.getElementById('notes-ui'));
check(true, '5 taps again: mode off');
check(await page.evaluate(() => window.__notes.on === false && localStorage.getItem('hyf.notesOn') === 'false'), 'off state persisted');
check(errs.length === 0, 'no page errors ' + errs.join('|'));

await browser.close(); server?.close();
console.log(fails ? `E2E NOTES FAIL (${fails})` : 'E2E NOTES OK');
process.exit(fails ? 1 : 0);
