// Authoring aid (2026-12-09): bridge. Derivative-free search so that, at every level, the feet are flat under the knees (shins vertical),
// the hips sit at a level-specific height (low / steady / high lift), and the upper back, shoulders and head rest on the floor with the palms
// pressing down alongside the body. Writes pelvis rot, spine, neck, head, shoulder, hip, knee, ankle into poses/bridge.json.
//   node tools/author-bridge.mjs [--dry]
import { readFileSync, writeFileSync } from 'node:fs';
import { POSES } from '../data/poses.js';
import { poseFrames } from '../js/figure.js';
import { attachSpecs } from '../js/specs.js';
import { solve, cloneFrame, limitOf, primBox } from '../js/rig.js';
import { serializeSpec } from '../js/specfmt.js';
import { interpen } from './audit-figures.mjs';

await attachSpecs(POSES);
const DRY = process.argv.includes('--dry');
const rnd = (a, b) => a + Math.random() * (b - a);
function search(cost, x0, lims, { iters = 14000, step = 10 } = {}) {
  let best = x0.slice(), bc = cost(best);
  for (let it = 0; it < iters; it++) {
    const s = step * (1 - it / iters) + 0.05;
    const c = best.map((v, i) => Math.min(lims[i][1], Math.max(lims[i][0], v + rnd(-s, s) * (Math.random() < 0.5 ? 1 : 0.2))));
    const cc = cost(c); if (cc < bc) { bc = cc; best = c; }
  }
  return [best, bc];
}
export const HIP_H = [28, 38, 48]; // cm, hip joint above the floor: low lift, steady bridge, high bridge
// x = [pelvis rot z, spine (each of 3), neck, head, shoulder z, hip z, knee z, ankle z]
const names = ['pelvis', 'spine', 'neck', 'head', 'shoulder', 'hip', 'knee', 'ankle'];
const limsFor = () => [[-140, -95], [-25, 10], [-10, 45], [-10, 35], [-90, 0], [-33, 30], [60, 140], [-30, 20]];
export const apply = (f, x) => {
  f.pelvis.rot = [0, 0, x[0]]; for (const k of ['spine1', 'spine2', 'spine3']) f[k] = [0, 0, x[1]];
  f.neck = [0, 0, x[2]]; f.head = [0, 0, x[3]];
  for (const s of ['R', 'L']) { f['shoulder' + s] = [0, 0, x[4]]; f['hip' + s] = [0, 0, x[5]]; f['knee' + s] = [0, 0, x[6]]; f['ankle' + s] = [0, 0, x[7]]; }
};
export const lo = (S, ids) => Math.min(...S.prims.filter((p) => ids.includes(p.id)).map((p) => primBox(p).lo));
const file = new URL('../poses/bridge.json', import.meta.url);
if (import.meta.url === `file://${process.argv[1]}`) {
  const spec = JSON.parse(readFileSync(file, 'utf8'));
  const pose = POSES.find((p) => p.id === 'bridge');
  for (let l = 0; l < 3; l++) {
    const f = cloneFrame(poseFrames(pose, l).hold);
    const cost = (x) => {
      apply(f, x); const S = solve(f), J = S.J;
      const ip = interpen(J).reduce((a, r) => a + Math.max(0, r.depth - 0.3) ** 2, 0);
      const shin = (J.kneeR[0] - J.ankleR[0]) / Math.max(1, J.kneeR[1] - J.ankleR[1]) * 57.3;
      return 3 * (J.pelvis[1] - HIP_H[l]) ** 2
        + 6 * shin ** 2
        + 10 * lo(S, ['trap']) ** 2 + 6 * lo(S, ['chest']) ** 2 + 10 * lo(S, ['h_hair', 'h_bun', 'h_head']) ** 2
        + 20 * (lo(S, ['palmR']) ** 2) + 10 * lo(S, ['footR']) ** 2 + 10 * lo(S, ['toesR']) ** 2
        + 20 * ip + 0.02 * (x[2] ** 2 + x[3] ** 2) + 0.01 * x[1] ** 2;
    };
    let [bx, bc] = [null, 1e9];
    const lims = limsFor();
    for (let r = 0; r < 16; r++) { const x0 = lims.map(([a, b]) => rnd(a, b)); const [x, c] = search(cost, x0, lims); if (c < bc) { bc = c; bx = x; } }
    apply(f, bx); const S = solve(f), J = S.J;
    console.log('   parts: shin', ((J.kneeR[0] - J.ankleR[0]) / (J.kneeR[1] - J.ankleR[1]) * 57.3).toFixed(1), 'deg palm', lo(S, ['palmR']).toFixed(1), 'foot', lo(S, ['footR']).toFixed(1), 'toes', lo(S, ['toesR']).toFixed(1), 'interpen', interpen(J).filter((r) => r.depth > 0.3).map((r) => r.pair + ':' + r.depth).join(','));
    console.log('L' + l, 'cost', bc.toFixed(2), names.map((n, i) => n + ' ' + bx[i].toFixed(1)).join(', '), '| hip', J.pelvis[1].toFixed(1), 'trap', lo(S, ['trap']).toFixed(1), 'chest', lo(S, ['chest']).toFixed(1), 'head', lo(S, ['h_hair', 'h_bun', 'h_head']).toFixed(1));
    const r1 = (v) => Math.round(v * 10) / 10, h = spec.levels[l].hold;
    h.pelvis.rot = [0, 0, r1(bx[0])]; for (const k of ['spine1', 'spine2', 'spine3']) h[k] = [0, 0, r1(bx[1])];
    h.neck = [0, 0, r1(bx[2])]; h.head = [0, 0, r1(bx[3])];
    for (const s of ['R', 'L']) { h['shoulder' + s] = [0, 0, r1(bx[4])]; h['hip' + s] = [0, 0, r1(bx[5])]; h['knee' + s] = [0, 0, r1(bx[6])]; h['ankle' + s] = [0, 0, r1(bx[7])]; }
  }
  if (!DRY) writeFileSync(file, serializeSpec(spec));
}
