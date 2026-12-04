// Authoring aid for happy-baby: derivative-free IK (random local search) that places knees, shins, feet and the hands
// so the palms land on the grip target of each level. Writes the hold frames into poses/happy-baby.json.
// Targets (world, cm; figure lies on the back, head toward -x, right side +z):
//   L0 hold the shins, L1 hold the outer edges of the feet, L2 outer edges with the knees wider.
// Run: node tools/author-happy-baby.mjs [--dry]
import { readFileSync, writeFileSync } from 'node:fs';
import { POSES } from '../data/poses.js';
import { poseFrames } from '../js/figure.js';
import { attachSpecs } from '../js/specs.js';
import { solve, cloneFrame, limitOf, primBox } from '../js/rig.js';
import { serializeSpec } from '../js/specfmt.js';
import { interpen } from './audit-figures.mjs';
// '../js/rig.js';

await attachSpecs(POSES);
const DRY = process.argv.includes('--dry');
const file = new URL('../poses/happy-baby.json', import.meta.url);
const spec = JSON.parse(readFileSync(file, 'utf8'));
spec.camera = { az: -35, el: 6 };
const pose = POSES.find((p) => p.id === 'happy-baby');
const D = { th: 49, sh: 49.2 };
const LV = [
  // knee: x, half-width z; shin tilt toward the head / outward (deg from vertical); grip
  { kx: -36, kz: 27, tx: 10, tz: 2, grip: 'shin' },
  { kx: -40, kz: 33, tx: 12, tz: 3, grip: 'foot' },
  { kx: -36, kz: 39, tx: 12, tz: 6, grip: 'foot' },
];
const rnd = (a, b) => a + Math.random() * (b - a);
function search(cost, x0, lims, { iters = 6000, step = 12 } = {}) {
  let best = x0.slice(), bc = cost(best);
  for (let it = 0; it < iters; it++) {
    const s = step * (1 - it / iters) + 0.05;
    const c = best.map((v, i) => Math.min(lims[i][1], Math.max(lims[i][0], v + rnd(-s, s) * (Math.random() < 0.5 ? 1 : 0.2))));
    const cc = cost(c); if (cc < bc) { bc = cc; best = c; }
  }
  return [best, bc];
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const nrm = (a) => Math.hypot(...a);
const lim = (j, axes) => axes.map((a) => limitOf(j, a));
export function targetsFor(l) {
  const L = LV[l];
  const tilt = [Math.sin((L.tx * Math.PI) / 180), 0, Math.sin((L.tz * Math.PI) / 180)];
  tilt[1] = Math.sqrt(1 - tilt[0] ** 2 - tilt[2] ** 2);
  return { L, tilt };
}
const out = [];
for (let l = 0; l < 3; l++) {
  const { L, tilt } = targetsFor(l);
  const f = cloneFrame(poseFrames(pose, l).hold);
  // torso and head rest on the floor: pelvis, rib cage and the back of the head all at floor height
  const low = (S, id) => Math.min(...S.prims.filter((q) => q.id === id).map((q) => primBox(q).lo));
  const torsoCost = (x) => { f.spine3 = [0, 0, x[0]]; f.neck = [0, 0, x[1]]; f.head = [0, 0, x[2]]; const S = solve(f); return low(S, 'pelvis') ** 2 + low(S, 'h_bun') ** 2 + low(S, 'chest') ** 2 + 0.01 * (x[0] ** 2 + x[1] ** 2 + x[2] ** 2); };
  const [tx0] = search(torsoCost, [0, 0, 0], [[-10, 10], [-15, 15], [-15, 15]], { iters: 1500, step: 3 }); torsoCost(tx0);
  const J0 = solve(f).J, hip = J0.hipR;
  const dz = L.kz - hip[2], dx = L.kx - hip[0], dy = Math.sqrt(D.th ** 2 - dx * dx - dz * dz);
  const knee = [L.kx, hip[1] + dy, L.kz];
  const ankle = [knee[0] + D.sh * -tilt[0] * 1, knee[1] + D.sh * tilt[1], knee[2] + D.sh * tilt[2]];
  // leg
  const legKeys = ['hipR', 'kneeR', 'ankleR'];
  const setLeg = (x) => { f.hipR = [x[0], x[1], x[2]]; f.kneeR = [0, 0, x[3]]; f.ankleR = [x[4], x[5], x[6]]; f.hipL = [...f.hipR]; f.kneeL = [...f.kneeR]; f.ankleL = [...f.ankleR]; };
  const legCost = (x) => {
    setLeg(x); const J = solve(f).J;
    const mid = [(J.toeR[0] + J.heelR[0]) / 2, (J.toeR[1] + J.heelR[1]) / 2, (J.toeR[2] + J.heelR[2]) / 2];
    const tv = sub(J.toeR, J.heelR);
    return 4 * nrm(sub(J.kneeR, knee)) ** 2 + 2 * nrm(sub(J.ankleR, ankle)) ** 2 + 0.3 * ((tv[0] + 30) ** 2 + tv[1] ** 2) + 0.8 * (mid[1] - J.ankleR[1] - 5) ** 2;
  };
  const legLims = [...lim('hipR', ['x', 'y', 'z']), limitOf('kneeR', 'z'), ...lim('ankleR', ['x', 'y', 'z'])];
  let [lx, lc] = [null, 1e9];
  for (let r = 0; r < 6; r++) { const x0 = [rnd(10, 50), rnd(-20, 20), rnd(100, 140), rnd(30, 90), 0, 0, rnd(-10, 10)]; const [x, c] = search(legCost, x0, legLims); if (c < lc) { lc = c; lx = x; } }
  setLeg(lx);
  const Jl = solve(f).J;
  const mid = [(Jl.toeR[0] + Jl.heelR[0]) / 2, (Jl.toeR[1] + Jl.heelR[1]) / 2, (Jl.toeR[2] + Jl.heelR[2]) / 2];
  const grip = L.grip === 'shin'
    ? [0, 1, 2].map((i) => Jl.kneeR[i] + 0.4 * (Jl.ankleR[i] - Jl.kneeR[i]) + (i === 2 ? 6.5 : 0))
    : [(mid[0] + Jl.heelR[0]) / 2, (mid[1] + Jl.heelR[1]) / 2, (mid[2] + Jl.heelR[2]) / 2 + 6];
  // arm: palm centre (wrist + 0.4 * wrist->fingertips) on the grip point
  const setArm = (x) => { f.shoulderR = [x[0], x[1], x[2]]; f.elbowR = [0, 0, x[3]]; f.wristR = [x[4], x[5], x[6]]; f.shoulderL = [...f.shoulderR]; f.elbowL = [...f.elbowR]; f.wristL = [...f.wristR]; };
  const palm = (J) => [0, 1, 2].map((i) => J.wristR[i] + 0.4 * (J.fingersR[i] - J.wristR[i]));
  const armCost = (x) => {
    setArm(x); const J = solve(f).J, p = palm(J);
    // keep the elbow outside the line shoulder -> grip (open), wrist modest
    const ip = interpen(J).filter((q) => /^(uarm|farm)/.test(q.pair) && /(shank|thigh)/.test(q.pair)).reduce((a, q) => a + q.depth ** 2, 0);
    return 6 * ip + nrm(sub(p, grip)) ** 2 + 0.004 * (x[4] ** 2 + x[5] ** 2 + x[6] ** 2) + 0.002 * (x[1] ** 2) + 0.3 * Math.max(0, 8 - (J.elbowR[2] - J.shoulderR[2])) ** 2;
  };
  const armLims = [...lim('shoulderR', ['x', 'y', 'z']), limitOf('elbowR', 'z'), ...lim('wristR', ['x', 'y', 'z'])];
  let [ax, ac] = [null, 1e9];
  for (let r = 0; r < 8; r++) { const x0 = [rnd(0, 60), rnd(-60, 60), rnd(20, 120), rnd(0, 80), rnd(-30, 30), rnd(-30, 30), rnd(-20, 20)]; const [x, c] = search(armCost, x0, armLims); if (c < ac) { ac = c; ax = x; } }
  setArm(ax);
  const J = solve(f).J, p = palm(J);
  console.log(`L${l}: leg cost ${lc.toFixed(2)}, palm-to-grip ${nrm(sub(p, grip)).toFixed(2)} cm, grip ${grip.map((v) => v.toFixed(1))}, knee ${J.kneeR.map((v) => v.toFixed(1))}, ankle ${J.ankleR.map((v) => v.toFixed(1))}`);
  const r1 = (v) => Math.round(v * 10) / 10;
  const h = spec.levels[l].hold;
  for (const k of ['spine3', 'neck', 'head']) h[k] = f[k].map(r1);
  for (const k of ['hipR', 'kneeR', 'ankleR', 'shoulderR', 'elbowR', 'wristR']) { h[k] = f[k].map(r1); h[k.replace('R', 'L')] = f[k].map(r1); }
  out.push(h);
}
if (!DRY) { writeFileSync(file, serializeSpec(spec)); console.log('written'); }
