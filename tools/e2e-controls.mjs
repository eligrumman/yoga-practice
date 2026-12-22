// Playwright check of the yoga-mode control bar (webkit iPhone emulation): layout, direction (he = rtl, en = ltr), prev/next stepping, keyboard, sheet.
//   node tools/e2e-controls.mjs [--url URL]
// Without --url the working tree is served locally.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..');
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
let URL_ = arg('--url', '');
const pw = (() => { for (const c of [process.env.PLAYWRIGHT_DIR, 'playwright', `${process.env.HOME}/Laor/.ds-sync/node_modules/playwright`].filter(Boolean)) { try { return createRequire(import.meta.url)(c); } catch { /* next */ } } throw new Error('playwright not found: set PLAYWRIGHT_DIR'); })();
const cached = (prefix, rel) => { const base = join(homedir(), 'Library', 'Caches', 'ms-playwright'); if (!existsSync(base)) return undefined; for (const d of readdirSync(base).filter((x) => x.startsWith(prefix)).sort().reverse()) { const p = join(base, d, rel); if (existsSync(p)) return p; } };
const launch = async () => { try { return await pw.webkit.launch(); } catch (e) { const exe = cached('webkit_mac', 'pw_run.sh'); if (!exe) throw e; return await pw.webkit.launch({ executablePath: exe }); } };
let server = null;
if (!URL_) {
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.png': 'image/png' };
  server = createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = join(ROOT, p); if (!f.startsWith(ROOT) || !existsSync(f)) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f)); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); URL_ = `http://127.0.0.1:${server.address().port}/`;
}
URL_ = URL_.replace(/\/?$/, '/');
let fails = 0, passes = 0;
const check = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (c) passes++; else fails++; };
const browser = await launch();

for (const [lang, dir] of [['he', 'rtl'], ['ru', 'ltr'], ['en', 'ltr']]) {
  const ctx = await browser.newContext({ ...pw.devices['iPhone 14'], viewport: { width: 375, height: 800 } }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.addInitScript(([l]) => { try { localStorage.setItem('hyf.healthSeen', 'true'); localStorage.setItem('hyf.lang', JSON.stringify(l)); localStorage.setItem('hyf.plans', JSON.stringify([{ id: 'smoke', name: 'Smoke', updated: Date.now(), items: [{ pose: 'mountain', level: 0, unit: 'sec', amount: 90 }, { pose: 'child', level: 0, unit: 'sec', amount: 90 }, { pose: 'cat-cow', level: 0, unit: 'sec', amount: 90 }] }])); localStorage.setItem('hyf.settings', JSON.stringify({ mute: true, beep: false, wake: false, music: 'none' })); } catch {} }, [lang]);
  await page.goto(URL_ + '#/player/smoke'); await page.reload(); await page.waitForSelector('.p-name', { timeout: 20000 }); await page.waitForTimeout(1500);
  const T = `[${lang}/${dir}] `;
  check(await page.evaluate(() => document.documentElement.dir) === dir, T + `page dir is ${dir}`);
  const P = (f) => page.evaluate(f);
  // get out of the intro (he) with the Next button: it must skip the intro, not the pose
  if (await P(() => window.__player.phase) === 'intro') { await page.tap('[data-act=skip]'); await page.waitForFunction(() => window.__player.phase === 'hold', null, { timeout: 5000 }); }
  const idx = () => P(() => window.__player.idx);
  check(await idx() === 0, T + 'starts on step 0');
  const g = await P(() => { const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.x, r: b.right, w: b.width, h: b.height, top: b.top, bottom: b.bottom }; }; return { prev: r('[data-act=prev]'), next: r('[data-act=skip]'), play: r('[data-act=pause]'), more: r('[data-act=more]'), bar: r('.p-ctrl'), vh: innerHeight, vw: innerWidth, kids: [...document.querySelectorAll('.p-ctrl button')].filter((b) => b.getBoundingClientRect().width > 0).length, txtPrev: document.querySelector('[data-act=prev]').textContent.trim(), txtNext: document.querySelector('[data-act=skip]').textContent.trim() }; });
  // Convention (Russian course): transport row is physically left-to-right in BOTH directions: Back left, Next right.
  check(g.prev.x < g.play.x && g.play.x < g.next.x, T + `order on screen is Back | Play | Next (prev.x ${Math.round(g.prev.x)} < play.x ${Math.round(g.play.x)} < next.x ${Math.round(g.next.x)})`);
  check(g.next.x > g.prev.x, T + 'Next is visually right of Back, independent of dir');
  check(g.kids === 4, T + `main bar has exactly 4 buttons (${g.kids})`);
  check([g.prev, g.next, g.play, g.more].every((b) => b.w >= 56 && b.h >= 56), T + `all bar targets >= 56px (prev ${Math.round(g.prev.w)}x${Math.round(g.prev.h)}, play ${Math.round(g.play.w)}x${Math.round(g.play.h)}, next ${Math.round(g.next.w)}x${Math.round(g.next.h)}, more ${Math.round(g.more.w)}x${Math.round(g.more.h)})`);
  check(g.bar.top >= 0 && g.bar.bottom <= g.vh + 1, T + 'bar is inside the viewport');
  check(g.prev.r <= g.vw && g.more.r <= g.vw && g.prev.x >= 0, T + 'buttons inside the viewport width');
  const want = { he: ['הקודם', 'הבא'], ru: ['Назад', 'Далее'], en: ['Back', 'Next'] }[lang];
  check(g.txtPrev === want[0] && g.txtNext === want[1], T + `labels "${g.txtPrev}" / "${g.txtNext}"`);
  // next/prev step by pose
  await page.tap('[data-act=skip]'); check(await idx() === 1, T + 'tap Next -> step 1');
  await page.tap('[data-act=skip]'); check(await idx() === 2, T + 'tap Next -> step 2');
  await page.tap('[data-act=prev]'); check(await idx() === 1, T + 'tap Back -> step 1 (always the previous step, no restart)');
  await page.tap('[data-act=prev]'); check(await idx() === 0, T + 'tap Back -> step 0');
  await page.tap('[data-act=prev]'); check(await idx() === 0, T + 'Back on the first step stays on step 0');
  // keyboard: arrows are physical (left = back, right = next), space toggles
  await page.keyboard.press('ArrowRight'); check(await idx() === 1, T + 'ArrowRight -> next');
  await page.keyboard.press('ArrowLeft'); check(await idx() === 0, T + 'ArrowLeft -> back');
  const p0 = await P(() => window.__player.paused); await page.keyboard.press('Space');
  check(await P(() => window.__player.paused) === !p0, T + 'Space toggles pause');
  await page.keyboard.press('Space'); check(await P(() => window.__player.paused) === p0, T + 'Space toggles back');
  await page.tap('[data-act=pause]'); check(await P(() => window.__player.paused) === true, T + 'tap Play/Pause pauses');
  check(await P(() => /resume|המשך|Продолжить|Resume/i.test(document.querySelector('[data-act=pause]').getAttribute('aria-label'))), T + 'play button label switches to Resume');
  await page.tap('[data-act=pause]');
  // media session (where the engine has it): metadata is set while playing
  const ms = await P(() => navigator.mediaSession ? { title: navigator.mediaSession.metadata?.title || '' } : null);
  check(ms === null || ms.title.length > 0, T + `media session metadata ${ms ? JSON.stringify(ms) : '(not supported by engine)'}`);
  // sheet
  check(await P(() => document.querySelector('.p-sheet').hidden), T + 'sheet closed by default');
  await page.tap('[data-act=more]'); await page.waitForTimeout(200);
  check(await P(() => !document.querySelector('.p-sheet').hidden), T + 'More opens the sheet');
  check(await P(() => !!document.querySelector('.p-sheet [data-act=exit-sheet]') && !!document.querySelector('.p-sheet .view-toggle') && !!document.querySelector('.p-sheet [data-set=barAuto]') && !!document.querySelector('.p-sheet select')), T + 'sheet holds exit, 2D/3D, auto-hide, voice/level settings');
  const pl = await P(() => { const b = [...document.querySelectorAll('.p-sheet .sheet-acts button')].find((x) => x.querySelector('bdi')); if (!b) return null; const bd = b.querySelector('bdi').getBoundingClientRect(), r = b.getBoundingClientRect(); const w = document.createRange(); w.selectNodeContents(b.lastChild); const t = w.getBoundingClientRect(); return { txt: b.textContent.trim(), bdi: bd.left, tail: t.left, w: r.width, l: r.left, r: r.right, vw: innerWidth, bdiTxt: b.querySelector('bdi').textContent, bdiDir: b.querySelector('bdi').getAttribute('dir') }; });
  check(pl && pl.bdiTxt === '+10' && pl.bdiDir === 'ltr', T + `+10 button wraps "+10" in <bdi dir=ltr> (${pl && pl.txt})`);
  check(pl && pl.l >= 0 && pl.r <= pl.vw, T + '+10 button inside the viewport');
  check(pl && (dir === 'rtl' ? pl.bdi > pl.tail : pl.bdi < pl.tail), T + `+10 sits ${dir === 'rtl' ? 'right' : 'left'} of its unit word (sign stays with the digits)`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  check(await P(() => document.querySelector('.p-sheet').hidden), T + 'Escape closes the sheet');
  check(await P(() => !!document.querySelector('.fs-exit') && document.querySelector('.fs-exit').getBoundingClientRect().height >= 44), T + 'labelled exit button stays in the header');
  check(errs.length === 0, T + 'no page errors ' + errs.join('|'));
  await ctx.close();
}
await browser.close(); server?.close();
console.log(`\ne2e-controls: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
