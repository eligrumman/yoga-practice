// Evidence renders of poses through the real animation pipeline (dev/shots.html), 2D and 3D.
//   node tools/render-shots.mjs --out DIR --p eagle[,id] [--l 0,1,2] [--mode 2d|3d|both] [--n 1] [--m 1] [--name tag]
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2); const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const COLS = arg('--cols', ''), AZ = arg('--az', ''), W = arg('--w', '300');
const OUT = arg('--out', 'shots'), P = arg('--p', 'eagle'), L = arg('--l', '0,1,2'), MODE = arg('--mode', 'both'), N = +arg('--n', 1), M = arg('--m', ''), TAG = arg('--name', P.split(',')[0] + '-' + (N > 1 ? 'strip' : 'montage'));
const pw = (() => { for (const c of [process.env.PLAYWRIGHT_DIR, 'playwright', `${process.env.HOME}/Laor/.ds-sync/node_modules/playwright`].filter(Boolean)) { try { return createRequire(import.meta.url)(c); } catch { /* next */ } } throw new Error('playwright not found'); })();
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = createServer((req, res) => { const p = decodeURIComponent(req.url.split('?')[0]); const f = join(ROOT, p); if (!f.startsWith(ROOT) || !existsSync(f)) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f)); });
await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}/`;
mkdirSync(OUT, { recursive: true });
const glArgs = ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const cached = (prefix, rel) => { const b = join(homedir(), 'Library', 'Caches', 'ms-playwright'); if (!existsSync(b)) return undefined; for (const d of readdirSync(b).filter((x) => x.startsWith(prefix)).sort().reverse()) { const p = join(b, d, rel); if (existsSync(p)) return p; } };
let browser; try { browser = await pw.chromium.launch({ args: glArgs }); } catch (e) { const exe = cached('chromium-', 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'); if (!exe) throw e; browser = await pw.chromium.launch({ executablePath: exe, args: glArgs }); }
for (const mode of MODE === 'both' ? ['2d', '3d'] : [MODE]) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message)); page.on('console', (m) => m.type() === 'error' && console.log('console', m.text()));
  await page.goto(`${base}dev/shots.html?p=${P}&l=${L}&mode=${mode}&n=${N}${M ? '&m=1' : ''}${AZ ? '&az=' + AZ : ''}${COLS ? '&cols=' + COLS : ''}&w=${W}`);
  await page.waitForFunction('window.DONE', null, { timeout: 60000 }); await page.waitForTimeout(300);
  const f = join(OUT, `${TAG}-${mode}.png`); await page.screenshot({ path: f, fullPage: true }); console.log(f); await page.close();
}
await browser.close(); server.close();
