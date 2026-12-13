// Authoring aid, 2026-12-13: revolved-chair L1 / L2 arms re-solved by random-search IK so that the prayer hands stay together at the chest,
// both arms clear the torso (>= 1.5 cm margin), and the lower (left) elbow hooks outside the right thigh (text: "elbow hooked outside the thigh").
// Spine twist, chair depth and the planted feet are kept; the knees are drawn together a little (hip x) with the feet still flat.
//   prayer (mountain L2, easy-seat L2): the prayer-hand elbows sat BEHIND the spine (x -17 / -15), so the forearms crossed the chest; now the elbows flare out to the sides (z about +-20) and the forearms
//   reach the sternum from the front-side, palms together at the same spot.
// Run: node tools/author-1213.mjs [revolved-chair|prayer] [--dry]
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
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function segDist(p1, q1, p2, q2) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
  let s = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0, t = (b * s + f) / (e || 1);
  if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / (a || 1))); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / (a || 1))); }
  return Math.hypot(...[0, 1, 2].map((i) => (p1[i] + d1[i] * s) - (p2[i] + d2[i] * t)));
}
const lo = (S, ids) => Math.min(...S.prims.filter((q) => ids.includes(q.id)).map((q) => primBox(q).lo));
const FOOT = ['footR', 'toesR', 'footL', 'toesL'];
const r1 = (v) => Math.round(v * 10) / 10;
const MODE = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'revolved-chair';
const file = new URL('../poses/revolved-chair.json', import.meta.url);
const spec = MODE === 'revolved-chair' ? JSON.parse(readFileSync(file, 'utf8')) : null;
const pose = POSES.find((p) => p.id === 'revolved-chair');
// parameters: [joint, axis index]; hip x is shared by both legs
const P = [['shoulderR', 0], ['shoulderR', 1], ['shoulderR', 2], ['elbowR', 2], ['wristR', 0], ['wristR', 1], ['wristR', 2],
  ['shoulderL', 0], ['shoulderL', 1], ['shoulderL', 2], ['elbowL', 2], ['wristL', 0], ['wristL', 1], ['wristL', 2], ['hip', 0]];
const setP = (f, x) => P.forEach(([k, i], n) => { if (k === 'hip') { f.hipR = [...f.hipR]; f.hipL = [...f.hipL]; f.hipR[0] = f.hipL[0] = x[n]; } else { f[k] = [...f[k]]; f[k][i] = x[n]; } });
const getV = (f, [k, i]) => (k === 'hip' ? f.hipR[0] : f[k][i]);
const limsOf = ([k, i]) => (k === 'hip' ? [-8, 12] : (() => { const q = limitOf(k, ['x', 'y', 'z'][i]); return [q[0] ?? -180, q[1] ?? 180]; })());
const MARGIN = +(process.env.MARGIN || 1.5);
function costOf(f, S, l, ref) {
  const J = S.J, FR = J.fingersR, FL = J.fingersL;
  let c = 0;
  // prayer: palms/fingers together, wrists the same distance apart as before, hand stays at the chest level it had
  c += 6 * sub(FR, FL).reduce((a, v) => a + v * v, 0);
  c += 3 * (Math.hypot(...sub(J.wristR, J.wristL)) - ref.wd) ** 2;
  c += 0.5 * [0, 1, 2].reduce((a, i) => a + (J.wristR[i] - ref.wr[i]) ** 2, 0);
  // clearance of both arms from the torso capsule (r 10) and from the neck, margin MARGIN cm beyond the audit limit
  const T = [[J.pelvis, J.spine3, 10]];
  for (const s of ['R', 'L']) for (const [a, b, r, skip] of [[J['shoulder' + s], J['elbow' + s], 4, 1], [J['elbow' + s], J['wrist' + s], 3.2, 0]]) for (const [p, q, rt] of T) {
    const lim = (r + rt) * 0.55 + MARGIN, d = segDist(a, b, p, q);
    if (d < lim && !(skip && d > (r + rt) * 0.55 - 3)) c += 40 * (lim - d) ** 2;
  }
  // arm vs thighs / shanks / each other
  for (const s of ['R', 'L']) for (const t of ['R', 'L']) {
    const d = segDist(J['elbow' + s], J['wrist' + s], J['hip' + t], J['knee' + t]), lim = (3.2 + 6.5) * 0.55 + 1;
    if (d < lim) c += 40 * (lim - d) ** 2;
  }
  // left elbow hooks outside (z) the right thigh, close to it
  const dTh = segDist(J.elbowL, J.elbowL, J.hipR, J.kneeR);
  c += 4 * Math.max(0, ref.hook - (J.elbowL[2] - J.kneeR[2])) ** 2 + 1.0 * (dTh - ref.dth) ** 2;
  // right elbow stays on the near (chest) side of the left one, upper arms not flailing
  c += 0.3 * Math.max(0, J.elbowR[2] - J.elbowL[2]) ** 2;
  // feet planted: lowest foot point at 0, both feet
  c += 20 * lo(S, FOOT) ** 2;
  // knees together a little: gap between thighs
  c += 0.6 * (Math.abs(J.kneeR[2] - J.kneeL[2]) - ref.kgap) ** 2;
  return c;
}
for (const l of MODE === 'revolved-chair' ? [1, 2] : []) {
  const f0 = cloneFrame(poseFrames(pose, l).hold);
  const J0 = solve(f0).J;
  const ref = { wd: Math.hypot(...sub(J0.wristR, J0.wristL)), wr: J0.wristR, hook: l === 1 ? 7 : 9, dth: l === 1 ? 9.5 : 11, kgap: +(process.env.KGAP || 17) };
  const lims = P.map(limsOf); const f = cloneFrame(f0);
  const cost = (x) => { setP(f, x); return costOf(f, solve(f), l, ref); };
  let best = null, bc = 1e18;
  for (let r = 0; r < 12; r++) {
    let b = r === 0 ? P.map((p) => getV(f0, p)) : P.map((_, n) => rnd(lims[n][0], lims[n][1])), cb = cost(b);
    for (let it = 0; it < 9000; it++) { const s = 12 * (1 - it / 9000) + 0.05; const c = b.map((v, i) => Math.min(lims[i][1], Math.max(lims[i][0], v + rnd(-s, s) * (Math.random() < 0.5 ? 1 : 0.2)))); const cc = cost(c); if (cc < cb) { cb = cc; b = c; } }
    if (cb < bc) { bc = cb; best = b; }
  }
  setP(f, best);
  const S = solve(f), J = S.J;
  console.log(`L${l}: cost ${bc.toFixed(2)} interpen ${interpen(J).map((q) => q.pair + '-' + q.depth)} foot lo ${lo(S, FOOT).toFixed(2)} elbowL ${J.elbowL.map(r1)} kneeR ${J.kneeR.map(r1)} kneegap ${(J.kneeR[2] - J.kneeL[2]).toFixed(1)} wrists ${J.wristR.map(r1)} ${J.wristL.map(r1)}`);
  const h = spec.levels[l].hold;
  for (const k of ['shoulderR', 'elbowR', 'wristR', 'shoulderL', 'elbowL', 'wristL', 'hipR', 'hipL']) h[k] = f[k].map(r1);
}
if (!DRY && spec) { writeFileSync(file, serializeSpec(spec)); console.log('written'); }

if (MODE === 'prayer') {
  for (const id of ['mountain', 'easy-seat']) {
    const pf = new URL(`../poses/${id}.json`, import.meta.url), sp = JSON.parse(readFileSync(pf, 'utf8')), po = POSES.find((p) => p.id === id);
    const f0 = cloneFrame(poseFrames(po, 2).hold), J0 = solve(f0).J;
    const Q = [['shoulderR', 0], ['shoulderR', 1], ['shoulderR', 2], ['elbowR', 2], ['wristR', 0], ['wristR', 1], ['wristR', 2]];
    const set = (f, x) => Q.forEach(([k, i], n) => { f[k] = [...f[k]]; f[k][i] = x[n]; f[k.replace('R', 'L')] = [...f[k]]; });
    const mir = (f) => { for (const k of ['shoulder', 'elbow', 'wrist']) f[k + 'L'] = [...f[k + 'R']]; };
    const lims = Q.map(([k, i]) => { const q = limitOf(k, ['x', 'y', 'z'][i]); return [q[0] ?? -180, q[1] ?? 180]; });
    const f = cloneFrame(f0);
    const cost = (x) => {
      set(f, x); mir(f); const J = solve(f).J; let c = 0;
      c += 3 * [0, 1, 2].reduce((a, i) => a + (J.fingersR[i] - J0.fingersR[i]) ** 2, 0) + 3 * [0, 1, 2].reduce((a, i) => a + (J.wristR[i] - J0.wristR[i]) ** 2, 0);
      for (const [a, b, r] of [[J.shoulderR, J.elbowR, 4], [J.elbowR, J.wristR, 3.2], [J.shoulderL, J.elbowL, 4], [J.elbowL, J.wristL, 3.2]]) {
        const d = segDist(a, b, J.pelvis, J.spine3), lim = (r + 10) * 0.55 + 1.5; if (d < lim && !(r === 4 && d > 4)) c += 40 * (lim - d) ** 2;
      }
      c += 2 * Math.max(0, 20 - J.elbowR[2]) ** 2 + 0.2 * Math.max(0, J.elbowR[2] - 30) ** 2 + 2 * Math.max(0, J.elbowR[0] - J.wristR[0]) ** 2;
      return c;
    };
    let best = null, bc = 1e18;
    for (let r = 0; r < 14; r++) {
      let b = r === 0 ? Q.map(([k, i]) => f0[k][i]) : Q.map((_, n) => rnd(lims[n][0], lims[n][1])), cb = cost(b);
      for (let it = 0; it < 9000; it++) { const s = 12 * (1 - it / 9000) + 0.05; const c = b.map((v, i) => Math.min(lims[i][1], Math.max(lims[i][0], v + rnd(-s, s) * (Math.random() < 0.5 ? 1 : 0.2)))); const cc = cost(c); if (cc < cb) { cb = cc; b = c; } }
      if (cb < bc) { bc = cb; best = b; }
    }
    set(f, best); mir(f); const J = solve(f).J;
    console.log(`${id} L2: cost ${bc.toFixed(2)} interpen ${interpen(J).map((q) => q.pair + '-' + q.depth)} elbowR ${J.elbowR.map(r1)} wristR ${J.wristR.map(r1)} fingersR ${J.fingersR.map(r1)} (was elbow ${J0.elbowR.map(r1)} fingers ${J0.fingersR.map(r1)})`);
    const h = sp.levels[2].hold; for (const k of ['shoulderR', 'elbowR', 'wristR', 'shoulderL', 'elbowL', 'wristL']) h[k] = f[k].map(r1);
    if (!DRY) { writeFileSync(pf, serializeSpec(sp)); console.log('written', id); }
  }
}
