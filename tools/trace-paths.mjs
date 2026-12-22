// Path traces of the looping qg motions: one key point over a full cycle (dense spline samples), drawn in top / front / side
// projections for L0, L1, L2, plus numbers. node tools/trace-paths.mjs [--out DIR]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { POSES } from '../data/poses.js';
import { poseFrames } from '../js/figure.js';
import { attachSpecs } from '../js/specs.js';
import { solve, splineFrames, primBox } from '../js/rig.js';
await attachSpecs(POSES);
const args = process.argv.slice(2), OUT = args.includes('--out') ? args[args.indexOf('--out') + 1] : 'review';
export const TRACES = [
  { id: 'qg-pelvis-eight', pt: (J) => J.hipR.map((v, i) => (v + J.hipL[i]) / 2), view: 'top', label: 'pelvis centre from above (x forward up, z right)' },
  { id: 'qg-dragon', pt: (J) => J.hipR.map((v, i) => (v + J.hipL[i]) / 2), view: 'top', label: 'pelvis centre from above' },
  { id: 'qg-knee-eight', pt: (J) => J.kneeR, view: 'front', label: 'raised knee, seen from the front (z right, y up)' },
  { id: 'qg-foot-boat', pt: (J) => J.toeR, view: 'front', label: 'toe tip, seen from the front' },
  { id: 'qg-crane', pt: (J, S) => { const b = primBox(S.prims.find((q) => q.id === 'h_nose')); return [(b.xl + b.xh) / 2, (b.lo + b.hi) / 2, (b.zl + b.zh) / 2]; }, view: 'side', label: 'nose/chin, seen from the side (x forward, y up)' },
];
export const pathOf = (pose, l, pt, S = 160) => {
  const P = poseFrames(pose, l), fr = P.seq.map((s) => s.frame), n = fr.length, out = [];
  for (let k = 0; k < S; k++) { const u = (k / S) * n, i = Math.floor(u); { const S2 = solve(splineFrames(fr, i, u - i)); out.push(pt(S2.J, S2)); }; }
  return out;
};
const proj = { top: (p) => [p[2], -p[0]], front: (p) => [p[2], -p[1]], side: (p) => [p[0], -p[1]] };
if (import.meta.url === `file://${process.argv[1]}`) {
  let svg = '', y0 = 0;
  const cols = ['#2a9d8f', '#e9a23b', '#c1440e'];
  for (const T of TRACES) {
    const pose = POSES.find((p) => p.id === T.id); let row = '';
    for (let l = 0; l < 3; l++) {
      const path = pathOf(pose, l, T.pt).map(proj[T.view]);
      const xs = path.map((p) => p[0]), ys = path.map((p) => p[1]);
      console.log(T.id, 'L' + l, T.view, 'extent a', (Math.max(...xs) - Math.min(...xs)).toFixed(1), 'b', (Math.max(...ys) - Math.min(...ys)).toFixed(1), 'cm');
    }
    for (let l = 0; l < 3; l++) {
      const path = pathOf(pose, l, T.pt).map(proj[T.view]);
      const cx = path.reduce((a, p) => a + p[0], 0) / path.length, cy = path.reduce((a, p) => a + p[1], 0) / path.length, S = 14; // px per cm
      const d = path.map((p, i) => `${i ? 'L' : 'M'}${(240 + (p[0] - cx) * S).toFixed(1)} ${(y0 + 150 + (p[1] - cy) * S).toFixed(1)}`).join(' ') + 'Z';
      row += `<path d="${d}" fill="none" stroke="${cols[l]}" stroke-width="2.5"/>`;
      const q = path[0]; row += `<circle cx="${(240 + (q[0] - cx) * S).toFixed(1)}" cy="${(y0 + 150 + (q[1] - cy) * S).toFixed(1)}" r="5" fill="${cols[l]}"/>`;
    }
    svg += `<text x="10" y="${y0 + 20}" font-size="15" font-family="sans-serif">${T.id}: ${T.label}   [L0 teal, L1 amber, L2 red; dot = start]</text>${row}`;
    y0 += 300;
  }
  mkdirSync(OUT, { recursive: true });
  const html = `<body style="margin:0;background:#fff"><svg xmlns="http://www.w3.org/2000/svg" width="480" height="${y0}"><rect width="480" height="${y0}" fill="#fff"/>${svg}</svg></body>`;
  const pw = (() => { for (const c of [process.env.PLAYWRIGHT_DIR, 'playwright', `${process.env.HOME}/Laor/.ds-sync/node_modules/playwright`].filter(Boolean)) { try { return createRequire(import.meta.url)(c); } catch { /* next */ } } throw new Error('playwright not found'); })();
  const cached = () => { const b = join(homedir(), 'Library', 'Caches', 'ms-playwright'); if (!existsSync(b)) return undefined; for (const d of readdirSync(b).filter((x) => x.startsWith('chromium-')).sort().reverse()) { const p = join(b, d, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'); if (existsSync(p)) return p; } };
  let br; try { br = await pw.chromium.launch(); } catch { br = await pw.chromium.launch({ executablePath: cached() }); }
  const pg = await br.newPage({ viewport: { width: 480, height: y0 } }); await pg.setContent(html); await pg.screenshot({ path: join(OUT, 'qg-paths.png'), fullPage: true }); await br.close();
  console.log(join(OUT, 'qg-paths.png'));
}
