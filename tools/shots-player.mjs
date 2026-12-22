// Screenshots + visible-control inventory of the player (webkit iPhone emulation, 375x800).
//   node tools/shots-player.mjs --out DIR [--url URL] [--tag before|after] [--sheet]
// Without --url the working tree is served locally.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..');
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const OUT = arg('--out', 'shots'), TAG = arg('--tag', 'shot'); let URL_ = arg('--url', '');
const SHEET = args.includes('--sheet');
const pw = (() => { for (const c of [process.env.PLAYWRIGHT_DIR, 'playwright', `${process.env.HOME}/Laor/.ds-sync/node_modules/playwright`].filter(Boolean)) { try { return createRequire(import.meta.url)(c); } catch { /* next */ } } throw new Error('playwright not found'); })();
const cached = (prefix, rel) => { const base = join(homedir(), 'Library', 'Caches', 'ms-playwright'); if (!existsSync(base)) return undefined; for (const d of readdirSync(base).filter((x) => x.startsWith(prefix)).sort().reverse()) { const p = join(base, d, rel); if (existsSync(p)) return p; } };
const launch = async () => { try { return await pw.webkit.launch(); } catch (e) { const exe = cached('webkit_mac', 'pw_run.sh'); if (!exe) throw e; return await pw.webkit.launch({ executablePath: exe }); } };
let server = null;
if (!URL_) {
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.png': 'image/png' };
  server = createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = join(ROOT, p); if (!f.startsWith(ROOT) || !existsSync(f)) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f)); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); URL_ = `http://127.0.0.1:${server.address().port}/`;
}
URL_ = URL_.replace(/\/?$/, '/'); mkdirSync(OUT, { recursive: true });
const browser = await launch(); const inv = {};
for (const lang of ['he', 'ru', 'en']) for (const [name, hash] of [['qigong', '#/player/preset:qigong-joints'], ['plan', '#/player/smoke']]) {
  const ctx = await browser.newContext({ ...pw.devices['iPhone 14'], viewport: { width: 375, height: 800 } }); const page = await ctx.newPage();
  await page.addInitScript(([l]) => { try { localStorage.setItem('hyf.healthSeen', 'true'); localStorage.setItem('hyf.lang', JSON.stringify(l)); localStorage.setItem('hyf.plans', JSON.stringify([{ id: 'smoke', name: 'Smoke', updated: Date.now(), items: [{ pose: 'mountain', level: 0, unit: 'sec', amount: 60 }, { pose: 'child', level: 0, unit: 'sec', amount: 60 }] }])); localStorage.setItem('hyf.settings', JSON.stringify({ mute: true, beep: false, wake: false, music: 'none' })); } catch {} }, [lang]);
  await page.goto(URL_ + hash); await page.reload(); await page.waitForSelector('.p-name', { timeout: 20000 }); await page.waitForTimeout(2500);
  inv[`${lang}-${name}`] = await page.evaluate(() => [...document.querySelectorAll('.player button, .player select, .player input, .player label.chip')].filter((e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; }).map((e) => ({ tag: e.tagName.toLowerCase(), act: e.dataset.act || e.className || '', label: (e.getAttribute('aria-label') || e.textContent || e.title || '').trim().slice(0, 40), w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height) })));
  await page.screenshot({ path: join(OUT, `${TAG}-${lang}-${name}-375.png`) });
  if (SHEET && name === 'qigong') { await page.click('[data-act=more]'); await page.waitForTimeout(500); await page.screenshot({ path: join(OUT, `${TAG}-${lang}-sheet-375.png`) }); }
  await ctx.close();
}
writeFileSync(join(OUT, `${TAG}-controls.json`), JSON.stringify(inv, null, 1));
for (const [k, v] of Object.entries(inv)) console.log(k, v.length, 'controls');
await browser.close(); server?.close();
