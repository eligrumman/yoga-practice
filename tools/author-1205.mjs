// Authoring aid (2026-12-05): derivative-free IK for the arms of uttanasana (hands clear of the head) and garland
// (elbows on the inner knees, palms together at the heart). Legs and torso are kept; writes shoulder/elbow/wrist into poses/<id>.json.
//   node tools/author-1205.mjs [--dry]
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
const nrm = (a) => Math.hypot(...a);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
function search(cost, x0, lims, { iters = 14000, step = 12 } = {}) {
  let best = x0.slice(), bc = cost(best);
  for (let it = 0; it < iters; it++) {
    const s = step * (1 - it / iters) + 0.05;
    const c = best.map((v, i) => Math.min(lims[i][1], Math.max(lims[i][0], v + rnd(-s, s) * (Math.random() < 0.5 ? 1 : 0.2))));
    const cc = cost(c); if (cc < bc) { bc = cc; best = c; }
  }
  return [best, bc];
}
const lim = (j, axes) => axes.map((a) => limitOf(j, a));
const armLims = [...lim('shoulderR', ['x', 'y', 'z']), limitOf('elbowR', 'z'), ...lim('wristR', ['x', 'y', 'z'])];
const setArm = (f, x) => { f.shoulderR = [x[0], x[1], x[2]]; f.elbowR = [0, 0, x[3]]; f.wristR = [x[4], x[5], x[6]]; f.shoulderL = [...f.shoulderR]; f.elbowL = [0, 0, x[3]]; f.wristL = [...f.wristR]; };
const palm = (J) => [0, 1, 2].map((i) => J.wristR[i] + 0.4 * (J.fingersR[i] - J.wristR[i]));
export const gap = (S, A, B) => { // min surface gap between hull prims (sphere-swept points)
  const pts = (ids) => S.prims.filter((p) => ids.some((id) => p.id === id) && p.pts).flatMap((p) => p.pts);
  let m = 1e9; for (const a of pts(A)) for (const b of pts(B)) m = Math.min(m, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) - a[3] - b[3]); return m;
};
const HAND = ['farmR', 'palmR', 'fingR', 'farmL', 'palmL', 'fingL'], HEAD = ['h_head', 'h_hair'];
function author(id, targetFn, extraCost, starts) {
  const file = new URL(`../poses/${id}.json`, import.meta.url);
  const spec = JSON.parse(readFileSync(file, 'utf8'));
  const pose = POSES.find((p) => p.id === id);
  for (let l = 0; l < 3; l++) {
    const f = cloneFrame(poseFrames(pose, l).hold);
    const base = solve(f).J;
    const T = targetFn(l, base);
    const cost = (x) => {
      setArm(f, x); const S = solve(f), J = S.J, p = palm(J);
      const ip = interpen(J).filter((q) => /^(uarm|farm)/.test(q.pair) && !/\/(farm|uarm)[RL]$/.test(q.pair)).reduce((a, q) => a + q.depth ** 2, 0);
      return 6 * ip + extraCost(l, J, p, S, T) + 0.002 * (x[4] ** 2 + x[5] ** 2 + x[6] ** 2);
    };
    let [bx, bc] = [null, 1e9];
    for (let r = 0; r < 16; r++) {
      const x0 = r === 0 ? starts(l) : [rnd(-30, 60), rnd(-60, 60), rnd(20, 150), rnd(0, 120), rnd(-30, 30), rnd(-30, 30), rnd(-20, 20)];
      const [x, c] = search(cost, x0, armLims); if (c < bc) { bc = c; bx = x; }
    }
    setArm(f, bx); const S = solve(f), J = S.J;
    console.log(id, 'L' + l, 'cost', bc.toFixed(2), 'palm', palm(J).map((v) => v.toFixed(1)), 'elbow', J.elbowR.map((v) => v.toFixed(1)), 'wrist', J.wristR.map((v) => v.toFixed(1)), 'headGap', gap(S, HAND, HEAD).toFixed(1));
    const r1 = (v) => Math.round(v * 10) / 10, h = spec.levels[l].hold;
    for (const k of ['shoulderR', 'elbowR', 'wristR']) { h[k] = f[k].map(r1); h[k.replace('R', 'L')] = f[k].map(r1); }
  }
  if (!DRY) writeFileSync(file, serializeSpec(spec));
}
const segPt = (p, a, b) => { const d = sub(b, a), v = sub(p, a), t = Math.max(0, Math.min(1, (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2))); return nrm(sub(v, d.map((x) => x * t))); };
const w = (a, b, s = 1) => s * nrm(sub(a, b)) ** 2;
const which = process.argv.find((a) => a === 'utt' || a === 'garland');
if (which === 'utt') author('uttanasana',
  (l, J) => {
    const sg = 1;
    // L0 hands on the shins (front-outer of the mid-shin), L1 palms on the floor beside the feet, L2 hands around the big toes
    if (l === 0) return { grip: [0, 1, 2].map((i) => J.kneeR[i] + 0.85 * (J.ankleR[i] - J.kneeR[i]) + (i === 2 ? 6 * sg : i === 0 ? 3 : 0)) };
    if (l === 1) return { grip: [J.shoulderR[0] + 1, 1.5, J.shoulderR[2] - 1] };
    return { grip: [J.toeR[0] - 1, J.toeR[1] + 6, J.toeR[2] + 1.5] };
  },
  (l, J, p, S, T) => w(p, T.grip) + 4 * Math.max(0, (l === 2 ? 9 : 6) - gap(S, HAND, HEAD)) ** 2 + 1 * Math.max(0, 4 - (Math.abs(J.elbowR[2]) - 0)) ** 2
    + 6 * Math.max(0, 16 - J.elbowR[2]) ** 2 + 6 * Math.max(0, 9 - J.wristR[2]) ** 2 + 4 * Math.max(0, J.elbowR[2] - 30) ** 2 + 3 * Math.max(0, J.elbowR[1] - (J.shoulderR[1] - 12)) ** 2
    + 5 * Math.max(0, J.elbowR[0] - Math.min(J.shoulderR[0], J.wristR[0])) ** 2
    + (l === 0 ? 6 * Math.max(0, segPt(J.wristR, J.kneeR, J.ankleR) - 7.5) ** 2 : 0)
    + (l === 2 ? 6 * Math.max(0, nrm(sub(J.wristR, J.toeR)) - 7.5) ** 2 + 10 * Math.max(0, Math.min(...S.prims.filter((q) => /^(palm|fing)/.test(q.id)).map((q) => primBox(q).lo)) - 1.2) ** 2 : 0)
    + 20 * Math.min(...S.prims.filter((q) => /^(foot|toes)/.test(q.id)).map((q) => primBox(q).lo)) ** 2 + (l !== 1 ? 8 * Math.max(0, (l === 0 ? 3.5 : 0) - Math.min(...S.prims.filter((q) => /^(palm|fing|farm)/.test(q.id)).map((q) => primBox(q).lo))) ** 2 : 0),
  () => [-10, 0, 130, 60, 0, 0, 0]);
if (which === 'garland') author('garland',
  (l, J) => ({ elbow: [J.kneeR[0] - 3, J.kneeR[1] + 1, J.kneeR[2] - 10.5], heart: [J.spine3[0] + 12, J.spine3[1] - 8, 1.6] }),
  (l, J, p, S, T) => w(J.elbowR, T.elbow, 1) + w(p, T.heart, 0.6) + 2 * (J.fingersR[1] - J.wristR[1] < 6 ? 1 : 0) * 50 + 6 * (J.wristR[2] < 1.2 ? 1 : 0) * (1.2 - J.wristR[2]) ** 2,
  (l) => [-6, -70, 50, 135, 10, 0, 30]);
