// Authoring aid (2026-12-06): garland. Derivative-free search over torso lean + both arms so that, at every level, the palms
// press together at the sternum (heart height, below the chin), the elbows press the inner knees and the forearms rise gently.
// Legs and pelvis are kept. Writes spine1-3 / neck / head / shoulder / elbow / wrist into poses/garland.json.
//   node tools/author-1206.mjs [--dry]
import { readFileSync, writeFileSync } from 'node:fs';
import { POSES } from '../data/poses.js';
import { poseFrames } from '../js/figure.js';
import { attachSpecs } from '../js/specs.js';
import { solve, cloneFrame, limitOf } from '../js/rig.js';
import { serializeSpec } from '../js/specfmt.js';
import { interpen } from './audit-figures.mjs';

await attachSpecs(POSES);
const DRY = process.argv.includes('--dry');
const rnd = (a, b) => a + Math.random() * (b - a);
const nrm = (a) => Math.hypot(...a);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
function search(cost, x0, lims, { iters = 16000, step = 12 } = {}) {
  let best = x0.slice(), bc = cost(best);
  for (let it = 0; it < iters; it++) {
    const s = step * (1 - it / iters) + 0.05;
    const c = best.map((v, i) => Math.min(lims[i][1], Math.max(lims[i][0], v + rnd(-s, s) * (Math.random() < 0.5 ? 1 : 0.2))));
    const cc = cost(c); if (cc < bc) { bc = cc; best = c; }
  }
  return [best, bc];
}
const lim = (j, axes) => axes.map((a) => limitOf(j, a));
// x = [lean per spine segment, shoulder x y z, elbow z, wrist x y z]
const LEAN = [[2, 10], [4, 11], [7, 15]]; // per-segment spine lean by level: seated upright at L0, forward over the knees at L2
const limsFor = (l) => [LEAN[l], ...lim('shoulderR', ['x', 'y', 'z']), limitOf('elbowR', 'z'), ...lim('wristR', ['x', 'y', 'z'])];
export const setAll = (f, x, tot0) => {
  f.spine1 = [0, 0, x[0]]; f.spine2 = [0, 0, x[0]]; f.spine3 = [0, 0, x[0]];
  f.neck = [0, 0, 0]; f.head = [0, 0, 0]; // head stays neutral over the chest
  f.shoulderR = [x[1], x[2], x[3]]; f.elbowR = [0, 0, x[4]]; f.wristR = [x[5], x[6], x[7]];
  f.shoulderL = [...f.shoulderR]; f.elbowL = [0, 0, x[4]]; f.wristL = [...f.wristR];
};
export const hgap = (S, A, B) => {
  const pts = (ids) => S.prims.filter((p) => ids.includes(p.id) && p.pts).flatMap((p) => p.pts);
  let m = 1e9; for (const a of pts(A)) for (const b of pts(B)) m = Math.min(m, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) - a[3] - b[3]); return m;
};
export const palm = (J, s = 'R') => [0, 1, 2].map((i) => J['wrist' + s][i] + 0.4 * (J['fingers' + s][i] - J['wrist' + s][i]));
export const heartOf = (J) => { // sternum: between spine2 and spine3, 11 cm in front of the spine line
  const a = J.spine2, b = J.spine3, d = [b[0] - a[0], b[1] - a[1]], n = Math.hypot(d[0], d[1]), fw = [d[1] / n, -d[0] / n];
  return [(a[0] + b[0]) / 2 + 11 * fw[0], (a[1] + b[1]) / 2 + 11 * fw[1], 0];
};
const file = new URL('../poses/garland.json', import.meta.url);
if (import.meta.url === `file://${process.argv[1]}`) {
  const spec = JSON.parse(readFileSync(file, 'utf8'));
  const pose = POSES.find((p) => p.id === 'garland');
  for (let l = 0; l < 3; l++) {
    const f = cloneFrame(poseFrames(pose, l).hold);
    const tot0 = f.pelvis.rot[2];
    const cost = (x) => {
      setAll(f, x, tot0); const S = solve(f), J = S.J, p = palm(J), q = palm(J, 'L'), hr = heartOf(J);
      const ip = interpen(J).reduce((a, r) => a + r.depth ** 2, 0);
      const fa = sub(p, J.elbowR), el = Math.atan2(fa[1], Math.hypot(fa[0], fa[2])) * 180 / Math.PI; // forearm elevation
      const chin = J.head[1] - 10, fg = Math.min(hgap(S, ['farmR'], ['shankR', 'thighR']), hgap(S, ['farmL'], ['shankL', 'thighL']));
      return 30 * (Math.max(0, J.wristR[2] - 4) ** 2 + Math.max(0, 0.6 - J.fingersR[2]) ** 2 + Math.max(0, J.fingersR[2] - 3.5) ** 2) + 8 * Math.max(0, 8 - (J.fingersR[1] - J.wristR[1])) ** 2 + 12 * Math.max(0, 0.5 - fg) ** 2 + 3 * Math.max(0, J.elbowR[2] - (J.kneeR[2] - 5)) ** 2 + 10 * ip + 1 * nrm(sub(p, hr)) ** 2 + 20 * (q[2] - p[2] + 2.4) ** 2 / 4
        + 0.8 * Math.max(0, nrm(sub(J.elbowR, J.kneeR)) - 9) ** 2
        + 0.15 * Math.max(0, el - 42) ** 2 + 0.15 * Math.max(0, -5 - el) ** 2
        + 4 * Math.max(0, p[1] - (chin - 8)) ** 2
        + 6 * (J.wristR[2] < 1.2 ? 1.2 - J.wristR[2] : 0) ** 2
        + 0.002 * (x[5] ** 2 + x[6] ** 2 + x[7] ** 2) ;
    };
    let [bx, bc] = [null, 1e9];
    for (let r = 0; r < 20; r++) {
      const x0 = [rnd(LEAN[l][0], LEAN[l][1]), rnd(-30, 40), rnd(-70, 30), rnd(20, 90), rnd(40, 140), rnd(-30, 30), rnd(-30, 30), rnd(-20, 40)];
      const [x, c] = search(cost, x0, limsFor(l)); if (c < bc) { bc = c; bx = x; }
    }
    setAll(f, bx, tot0); const S = solve(f), J = S.J, p = palm(J), q = palm(J, 'L'), hr = heartOf(J);
    const fa = sub(p, J.elbowR);
    console.log('L' + l, 'cost', bc.toFixed(2), 'lean/seg', bx[0].toFixed(1), 'palmDist', nrm(sub(p, q)).toFixed(2), 'palm-heart', nrm(sub(p, hr)).toFixed(1), 'palmY', p[1].toFixed(1), 'chinY', (J.head[1] - 10).toFixed(1), 'elbow-knee', nrm(sub(J.elbowR, J.kneeR)).toFixed(1), 'forearm el', (Math.atan2(fa[1], Math.hypot(fa[0], fa[2])) * 180 / Math.PI).toFixed(0));
    const r1 = (v) => Math.round(v * 10) / 10, h = spec.levels[l].hold;
    for (const k of ['spine1', 'spine2', 'spine3', 'neck', 'head']) h[k] = f[k].map(r1);
    for (const k of ['shoulderR', 'elbowR', 'wristR']) { h[k] = f[k].map(r1); h[k.replace('R', 'L')] = f[k].map(r1); }
  }
  if (!DRY) writeFileSync(file, serializeSpec(spec));
}
