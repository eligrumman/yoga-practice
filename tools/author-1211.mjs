// Authoring aid, 2026-12-11: child L1 / L2 and downward-dog L1 / L2 made distinct the way the level text says,
// with the floor contacts pinned by random-search IK (derivative-free; holds contacts, varies the described joints).
//   child L1 (text "arms forward, forehead down"): forearms stacked under the forehead, palms flat on the mat, forehead resting on the hands.
//   child L2 (text "hips low on the heels, arms far forward"): straight arms reaching far forward, palms and forehead on the mat.
//   downward-dog L0/L1/L2 (text "bent knees, heels off" / "almost straight legs, hips high" / "heels reach toward the floor"):
//     palms and balls of the feet pinned at floor height while knee bend, heel height and ankle change per level.
//   cow L0/L1/L2: a clear arch (belly sags below the hip-shoulder line by about 6/11/16 cm, tail up, chest and head lift) with palms, knees and feet pinned.
// Run: node tools/author-1211.mjs [child|downward-dog|cow] [--dry]
import { readFileSync, writeFileSync } from 'node:fs';
import { POSES } from '../data/poses.js';
import { poseFrames } from '../js/figure.js';
import { attachSpecs } from '../js/specs.js';
import { solve, cloneFrame, limitOf, primBox } from '../js/rig.js';
import { serializeSpec } from '../js/specfmt.js';
import { interpen } from './audit-figures.mjs';

await attachSpecs(POSES);
const which = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'child';
const DRY = process.argv.includes('--dry');
const rnd = (a, b) => a + Math.random() * (b - a);
function search(cost, x0, lims, { iters = 8000, step = 10 } = {}) {
  let best = x0.slice(), bc = cost(best);
  for (let it = 0; it < iters; it++) {
    const s = step * (1 - it / iters) + 0.05;
    const c = best.map((v, i) => Math.min(lims[i][1], Math.max(lims[i][0], v + rnd(-s, s) * (Math.random() < 0.5 ? 1 : 0.2))));
    const cc = cost(c); if (cc < bc) { bc = cc; best = c; }
  }
  return [best, bc];
}
const lo = (S, ids) => Math.min(...S.prims.filter((q) => ids.includes(q.id)).map((q) => primBox(q).lo));
const hi = (S, ids) => Math.max(...S.prims.filter((q) => ids.includes(q.id)).map((q) => primBox(q).hi));
const PALM = ['palmR', 'fingR', 'thumbR', 'palmL', 'fingL', 'thumbL'];
const FOOT = ['footR', 'toesR', 'footL', 'toesL'];
const r1 = (v) => Math.round(v * 10) / 10;
const lim = (j, ax) => limitOf(j, ax);
// spec keys written back, left = right
const mirror = (f) => { for (const k of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle']) f[k + 'L'] = [...f[k + 'R']]; };
const file = new URL(`../poses/${which}.json`, import.meta.url);
const spec = JSON.parse(readFileSync(file, 'utf8'));
const pose = POSES.find((p) => p.id === which);
const getV = (f, k) => (k === 'pelvis' ? f.pelvis.rot : f[k]);
const setP = (f, P, x) => P.forEach(([k, i], n) => { if (k === 'pelvis') { f.pelvis = { pos: f.pelvis.pos, rot: [...f.pelvis.rot] }; f.pelvis.rot[i] = x[n]; } else { f[k] = [...f[k]]; f[k][i] = x[n]; } });
function run(l, P, costOf, starts, opts) {
  const f = cloneFrame(poseFrames(pose, l).hold);
  const lims = P.map(([k, i]) => { if (k === 'pelvis') return [60, 170]; const ax = ['x', 'y', 'z'][i]; const q = lim(k, ax); return [q[0] ?? -180, q[1] ?? 180]; });
  const cost = (x) => { setP(f, P, x); mirror(f); return costOf(f, solve(f), x); };
  let best = null, bc = 1e18;
  for (let r = 0; r < starts; r++) {
    const x0 = r === 0 ? P.map(([k, i]) => getV(f, k)[i]) : P.map((_, n) => rnd(lims[n][0], lims[n][1]));
    const [x, c] = search(cost, x0, lims, opts); if (c < bc) { bc = c; best = x; }
  }
  setP(f, P, best); mirror(f);
  return { f, bc };
}
function write(l, f, keys) {
  const h = spec.levels[l].hold;
  for (const k of keys) if (k !== 'pelvis') h[k] = f[k].map(r1);
  if (keys.includes('pelvis')) h.pelvis = { pos: h.pelvis.pos, rot: f.pelvis.rot.map(r1) };
}
if (which === 'child') {
  const armP = [['shoulderR', 0], ['shoulderR', 1], ['shoulderR', 2], ['elbowR', 2], ['wristR', 0], ['wristR', 1], ['wristR', 2], ['spine3', 2], ['neck', 2], ['head', 2]];
  for (const l of [1]) { // L2 already has straight arms at full reach (wrist x 120, palms and forehead on the mat): kept
    const J0 = solve(poseFrames(pose, l).hold).J;
    const { f, bc } = run(l, armP, (f, S, x) => {
      const J = S.J, palmC = [0, 1, 2].map((i) => J.wristR[i] + 0.4 * (J.fingersR[i] - J.wristR[i]));
      const c = 3 * lo(S, PALM) ** 2 + 4 * lo(S, FOOT) ** 2 + 2 * Math.max(0, hi(S, ['palmR']) - lo(S, ['palmR']) - 4) ** 2 + 2 * (J.wristR[1] - 4) ** 2 * (l === 2 ? 1 : 0);
      const ip = interpen(J).reduce((a, q) => a + q.depth ** 2, 0) * 4;
      if (l === 1) {
        // palms flat side by side under the forehead; forehead rests on them; elbows out and low
        const headX = J.head[0];
        const handTop = hi(S, ['palmR', 'palmL']);
        return c + ip + 2 * (palmC[0] - (headX + 4)) ** 2 + 2 * (Math.abs(palmC[2]) - 5) ** 2 + 3 * (lo(S, ['h_head']) - handTop) ** 2 + 0.3 * (J.elbowR[1] - 6) ** 2 + 0.002 * x.slice(7).reduce((a, v) => a + v * v, 0);
      }
      // L2: straight arms far forward, palms and forehead on the mat
      return c + ip + 3 * lo(S, ['h_head']) ** 2 + 0.5 * (J.wristR[0] < 130 ? (130 - J.wristR[0]) ** 2 : 0) + 4 * Math.max(0, 5 - 0) * 0 + 2 * (f.elbowR[2] - 2) ** 2 + 0.002 * x.slice(7).reduce((a, v) => a + v * v, 0);
    }, 10, { iters: 6000, step: 12 });
    const S = solve(f), J = S.J;
    console.log(`child L${l}: cost ${bc.toFixed(2)} palm lo ${lo(S, PALM).toFixed(2)} head lo ${lo(S, ['h_head']).toFixed(2)} foot lo ${lo(S, FOOT).toFixed(2)} wrist ${J.wristR.map(r1)} elbow ${J.elbowR.map(r1)} hipH ${J.hipR[1].toFixed(1)} interpen ${interpen(J).map((q) => q.pair + '-' + q.depth)}`);
    write(l, f, ['shoulderR', 'elbowR', 'wristR', 'shoulderL', 'elbowL', 'wristL', 'spine3', 'neck', 'head']);
    // spine1/2 follow spine3 in the existing data; keep them
  }
}
if (which === 'downward-dog') {
  const P = [['pelvis', 2], ['hipR', 2], ['kneeR', 2], ['ankleR', 2], ['shoulderR', 2], ['wristR', 2], ['spine3', 2], ['neck', 2], ['head', 2]];
  // per level: knee flexion (deg), heel height above the floor (cm)
  const T = [{ knee: 32, heel: 17, hd: Number(process.env.HD0 || 118) }, { knee: 10, heel: 9, hd: Number(process.env.HD1 || 128) }, { knee: 0, heel: 2.5, hd: Number(process.env.HD2 || 135) }];
  for (const l of [0, 1, 2]) {
    const { f, bc } = run(l, P.map(([k, i]) => (k === 'pelvis' ? ['pelvis', 2] : [k, i])), (f, S, x) => {
      const J = S.J, S0 = S;
      const heel = J.heelR[1] - lo(S, FOOT);
      return 4 * lo(S, PALM) ** 2 + 4 * lo(S, FOOT) ** 2 + 6 * (J.kneeR[2] === undefined ? 0 : 0) + 3 * (x[2] - T[l].knee) ** 2 / 25 + 2 * (heel - T[l].heel) ** 2 + 0.002 * (x[6] ** 2 + (x[7] - 4) ** 2) + 0.5 * (f.shoulderR[2] - 177) ** 2 / 25 + 3 * interpen(J).reduce((a, q) => a + q.depth ** 2, 0)
        // 2026-12-12: stance as long as a plank (hands to feet along the floor), feet behind the hips
        + 0.05 * (Math.abs(J.wristR[0] - J.ankleR[0]) - T[l].hd) ** 2 + 0.1 * Math.max(0, J.ankleR[0] + 25) ** 2
        // palms stay flat on the floor (normal pointing down) and L1 keeps the highest hips
        + 60 * Math.max(0, S.hands.R.n[1] + 0.96) ** 2 * 100 + 0.08 * (J.hipR[1] - [94, 108, 95][l]) ** 2;
    }, 8, { iters: 8000, step: 8 });
    const S = solve(f), J = S.J;
    console.log(`dog L${l}: cost ${bc.toFixed(2)} palm lo ${lo(S, PALM).toFixed(2)} foot lo ${lo(S, FOOT).toFixed(2)} heel ${(J.heelR[1] - lo(S, FOOT)).toFixed(1)} knee ${f.kneeR[2].toFixed(1)} hip y ${J.hipR[1].toFixed(1)} pelvisRot ${f.pelvis.rot}`);
    write(l, f, ['pelvis', 'hipR', 'kneeR', 'ankleR', 'shoulderR', 'wristR', 'spine3', 'neck', 'head', 'hipL', 'kneeL', 'ankleL', 'shoulderL', 'wristL']);
  }
}
if (which === 'cow') {
  const P = [['pelvis', 2], ['spine1', 2], ['spine2', 2], ['spine3', 2], ['neck', 2], ['head', 2], ['shoulderR', 2], ['hipR', 2], ['wristR', 2]];
  const T = [{ sag: 5, lift: 9, bend: 66 }, { sag: 8, lift: 15, bend: 56 }, { sag: 11, lift: 21, bend: 46 }];
  for (const l of [0, 1, 2]) {
    const { f, bc } = run(l, P, (f, S, x) => {
      const J = S.J, w = S.prims.find((q) => q.id === 'waist').pts, a = w[2], b = w[4], hip = [J.pelvis[0], J.pelvis[1]], sh = J.shoulderR;
      const line = (X) => hip[1] + (X - hip[0]) * (sh[1] - hip[1]) / (sh[0] - hip[0]);
      const sag = ((line(a[0]) - a[1]) + (line(b[0]) - b[1])) / 2;
      const bend = x[0] + x[1] + x[2] + x[3];
      return 4 * lo(S, PALM) ** 2 + 4 * lo(S, FOOT) ** 2 + 4 * (lo(S, ['shankR', 'shankL']) - 0.2) ** 2 * 0 + 3 * (sag - T[l].sag) ** 2 + 1.5 * (J.head[1] - J.shoulderR[1] - T[l].lift) ** 2 + 0.05 * (bend - T[l].bend) ** 2
        + 2 * (J.shoulderR[0] - J.wristR[0]) ** 2 + 2 * (J.hipR[0] - J.kneeR[0]) ** 2 + 3 * interpen(J).reduce((q, o) => q + o.depth ** 2, 0) + 0.05 * (x[8] - 85) ** 2 + 2 * (J.shoulderR[1] - 70) ** 2 + 1 * (J.pelvis[1] - 56) ** 2 + 0.02 * (x[6] - 60) ** 2 + 0.5 * (x[0] - [92, 100, 108][l]) ** 2;
    }, 8, { iters: 9000, step: 8 });
    const S = solve(f), J = S.J, w = S.prims.find((q) => q.id === 'waist').pts;
    console.log(`cow L${l}: cost ${bc.toFixed(2)} palm ${lo(S, PALM).toFixed(2)} foot ${lo(S, FOOT).toFixed(2)} knee-shank ${lo(S, ['shankR']).toFixed(2)} head-shoulder ${(J.head[1] - J.shoulderR[1]).toFixed(1)} bend ${(f.pelvis.rot[2] + f.spine1[2] + f.spine2[2] + f.spine3[2]).toFixed(1)} pelvis ${f.pelvis.rot[2].toFixed(1)}`);
    write(l, f, ['pelvis', 'spine1', 'spine2', 'spine3', 'neck', 'head', 'shoulderR', 'shoulderL', 'hipR', 'hipL', 'wristR', 'wristL']);
  }
}
if (!DRY) { writeFileSync(file, serializeSpec(spec)); console.log('written'); }
