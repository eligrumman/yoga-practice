// Authoring aid, 2026-12-14: seated-twist L1 / L2 re-solved by random-search IK (derivative-free) the way a real seated twist looks:
// the straight right leg stays on the floor, the bent left knee points up above it, the left foot is planted on the floor OUTSIDE the straight thigh
// (it used to sit 0.6 cm from the thigh axis, inside it), the right arm hugs the raised knee (L1 hand on the shin, L2 elbow hooked outside the knee),
// the left hand is planted on the floor behind the back. Sit bones (pelvis) unchanged. No limb/limb or arm/torso overlap.
// revolved-chair 2026-12-14: L0 chair deepened (pelvis about 85 cm instead of 91.9; L1 76.6 and L2 65 unchanged), legs re-solved with flat feet, L0 prayer arms re-solved
// for the new torso position, and the head/neck set so the head continues the spine's turn and stays near-upright (no lean toward the shoulder), see HEAD below.
// Run: node tools/author-1214.mjs seated-twist|revolved-chair [--dry]
import { readFileSync, writeFileSync } from 'node:fs';
import { POSES } from '../data/poses.js';
import { poseFrames } from '../js/figure.js';
import { attachSpecs } from '../js/specs.js';
import { solve, cloneFrame, limitOf, primBox, app } from '../js/rig.js';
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
const FOOTL = ['footL', 'toesL'], HANDL = ['palmL', 'fingL', 'thumbL'];
const r1 = (v) => Math.round(v * 10) / 10;
const MODE = process.argv[2] === 'revolved-chair' ? 'revolved-chair' : 'seated-twist';
if (MODE === 'seated-twist') {
const file = new URL('../poses/seated-twist.json', import.meta.url);
const spec = JSON.parse(readFileSync(file, 'utf8'));
const pose = POSES.find((p) => p.id === 'seated-twist');
const P = [['hipL', 0], ['hipL', 1], ['hipL', 2], ['kneeL', 2], ['ankleL', 0], ['ankleL', 1], ['ankleL', 2],
  ['shoulderR', 0], ['shoulderR', 1], ['shoulderR', 2], ['elbowR', 2], ['wristR', 0], ['wristR', 1], ['wristR', 2],
  ['shoulderL', 0], ['shoulderL', 1], ['shoulderL', 2], ['elbowL', 2], ['wristL', 0], ['wristL', 1], ['wristL', 2]];
const setP = (f, x) => P.forEach(([k, i], n) => { f[k] = [...f[k]]; f[k][i] = x[n]; });
const lims = P.map(([k, i]) => { const q = limitOf(k, ['x', 'y', 'z'][i]); return [q[0] ?? -180, q[1] ?? 180]; });
function costOf(f, S, l) {
  const J = S.J; let c = 0;
  c += 30 * lo(S, FOOTL) ** 2;                                  // left foot planted
  c += 30 * lo(S, HANDL) ** 2;                                  // left (back) hand planted
  // foot outside the straight (right) thigh: clear of it laterally by >= 14 cm, on the right side of the thigh axis
  const dFoot = segDist(J.ankleL, J.ankleL, J.hipR, J.kneeR);
  c += 4 * Math.max(0, 15 - dFoot) ** 2 + 4 * Math.max(0, 22 - J.ankleL[2]) ** 2;
  c += 4 * Math.max(0, 11 - segDist(J.kneeL, J.ankleL, J.hipR, J.kneeR)) ** 2;
  // knee up above the floor, over the straight thigh side of centre, not too far forward
  c += 2 * Math.max(0, 38 - J.kneeL[1]) ** 2 + 2 * Math.max(0, J.kneeL[1] - 48) ** 2 + 2 * Math.max(0, Math.abs(J.kneeL[2] - 2) - 7) ** 2 + 2 * Math.max(0, J.kneeL[0] - 40) ** 2;
  c += 1 * Math.max(0, 10 - J.kneeL[0]) ** 2;
  c += 3 * Math.max(0, J.ankleL[0] - 44) ** 2 + 3 * Math.max(0, J.ankleL[1] - 9) ** 2 + 3 * Math.max(0, 6 - J.ankleL[1]) ** 2; // foot beside the straight thigh, flat-ish, ankle at the usual height
  // right arm hugs the knee
  const dW = Math.hypot(...sub(J.wristR, J.kneeL)), dF = segDist(J.elbowR, J.wristR, J.kneeL, J.kneeL);
  if (l === 1) { c += 1.5 * Math.max(0, dW - 10) ** 2; }                                         // hand on the shin / around the knee
  else { c += 1.5 * Math.max(0, dW - 10) ** 2 + 3 * Math.max(0, J.elbowR[2] - (J.kneeL[2] - 6)) ** 2 + 0.4 * Math.max(0, 14 - Math.hypot(...sub(J.elbowR, J.kneeL))) ** 2; } // elbow hooked outside the knee
  c += 3 * Math.max(0, 5.5 - dF) ** 2;                                                           // forearm touches but does not pass through the knee
  // back hand behind the hips, on the left side
  c += 1 * Math.max(0, J.wristL[0] + 18) ** 2 + 1 * Math.max(0, J.wristL[2] + 14) ** 2 + 0.5 * Math.max(0, -42 - J.wristL[2]) ** 2;
  // no overlap (leg/leg, arm/torso, arm/leg)
  for (const q of interpen(J)) c += 60 * q.depth ** 2;
  return c;
}
for (const l of [1, 2]) {
  const f0 = cloneFrame(poseFrames(pose, l).hold);
  const f = cloneFrame(f0), cost = (x) => { setP(f, x); return costOf(f, solve(f), l); };
  let best = null, bc = 1e18;
  for (let r = 0; r < 14; r++) {
    let b = r === 0 ? P.map(([k, i]) => f0[k][i]) : P.map((_, n) => rnd(lims[n][0], lims[n][1])), cb = cost(b);
    for (let it = 0; it < 10000; it++) { const s = 14 * (1 - it / 10000) + 0.05; const c = b.map((v, i) => Math.min(lims[i][1], Math.max(lims[i][0], v + rnd(-s, s) * (Math.random() < 0.5 ? 1 : 0.2)))); const cc = cost(c); if (cc < cb) { cb = cc; b = c; } }
    if (cb < bc) { bc = cb; best = b; }
  }
  setP(f, best);
  const S = solve(f), J = S.J, R = (a) => a.map(r1);
  console.log(`L${l}: cost ${bc.toFixed(2)} interpen ${interpen(J).map((q) => q.pair + '-' + q.depth)} footL lo ${lo(S, FOOTL).toFixed(2)} handL lo ${lo(S, HANDL).toFixed(2)} kneeL ${R(J.kneeL)} ankleL ${R(J.ankleL)} wristR ${R(J.wristR)} elbowR ${R(J.elbowR)} wristL ${R(J.wristL)}`);
  const h = spec.levels[l].hold;
  for (const [k] of P) h[k] = f[k].map(r1);
}
if (!DRY) { writeFileSync(file, serializeSpec(spec)); console.log('written'); }

}

if (MODE === 'revolved-chair') {
  const rfile = new URL('../poses/revolved-chair.json', import.meta.url);
  const rspec = JSON.parse(readFileSync(rfile, 'utf8')), rpose = POSES.find((p) => p.id === 'revolved-chair');
  const FOOT = ['footR', 'toesR', 'footL', 'toesL'];
  const mirrorLeg = (f) => { for (const k of ['hip', 'knee', 'ankle']) { f[k + 'L'] = [...f[k + 'R']]; } };
  const T = +(process.env.PELVIS || 85);
  // A) L0 legs: deeper chair, flat feet planted
  const f0 = cloneFrame(poseFrames(rpose, 0).hold), fl = cloneFrame(f0);
  const PL = [['hipR', 2], ['kneeR', 2], ['ankleR', 2]], LL = PL.map(([k, i]) => { const q = limitOf(k, ['x', 'y', 'z'][i]); return [q[0] ?? -180, q[1] ?? 180]; });
  const setL = (f, x) => { PL.forEach(([k, i], n) => { f[k] = [...f[k]]; f[k][i] = x[n]; }); mirrorLeg(f); };
  const costL = (x) => { setL(fl, x); const S = solve(fl), J = S.J; return 20 * lo(S, FOOT) ** 2 * 0 + 1 * (J.pelvis[1] - T) ** 2 + 2 * (J.toeR[1] - J.heelR[1]) ** 2 + 0.3 * Math.max(0, J.kneeR[0] - J.toeR[0] - 6) ** 2 + 3 * Math.max(0, 52 - x[1]) ** 2 + 3 * Math.max(0, x[1] - 90) ** 2 + 3 * Math.max(0, -x[2]) ** 2 + 3 * Math.max(0, x[2] - 20) ** 2 + 3 * Math.max(0, 62 - x[0]) ** 2; };
  let bl = null, bcl = 1e18;
  for (let r = 0; r < 8; r++) { let b = r === 0 ? PL.map(([k, i]) => f0[k][i]) : LL.map((q) => rnd(q[0], q[1])), cb = costL(b); for (let it = 0; it < 6000; it++) { const st = 10 * (1 - it / 6000) + 0.05; const c = b.map((v, i) => Math.min(LL[i][1], Math.max(LL[i][0], v + rnd(-st, st)))); const cc = costL(c); if (cc < cb) { cb = cc; b = c; } } if (cb < bcl) { bcl = cb; bl = b; } }
  setL(fl, bl); { const S = solve(fl); console.log(`L0 legs: cost ${bcl.toFixed(3)} hip/knee/ankle ${bl.map(r1)} pelvis y ${S.J.pelvis[1].toFixed(1)} foot lo ${lo(S, FOOT).toFixed(2)} toe-heel ${(S.J.toeR[1] - S.J.heelR[1]).toFixed(2)} kneeR ${S.J.kneeR.map(r1)} toeR ${S.J.toeR.map(r1)}`); }
  // B) L0 prayer arms for the new torso position
  const J0 = solve(f0).J, ref = { wd: Math.hypot(...sub(J0.wristR, J0.wristL)), wr: sub(J0.wristR, J0.spine3) };
  const PA = [['shoulderR', 0], ['shoulderR', 1], ['shoulderR', 2], ['elbowR', 2], ['wristR', 0], ['wristR', 1], ['wristR', 2], ['shoulderL', 0], ['shoulderL', 1], ['shoulderL', 2], ['elbowL', 2], ['wristL', 0], ['wristL', 1], ['wristL', 2]];
  const LA = PA.map(([k, i]) => { const q = limitOf(k, ['x', 'y', 'z'][i]); return [q[0] ?? -180, q[1] ?? 180]; });
  const setA = (f, x) => PA.forEach(([k, i], n) => { f[k] = [...f[k]]; f[k][i] = x[n]; });
  const costA = (f) => {
    const S = solve(f), J = S.J; let c = 0;
    c += 6 * sub(J.fingersR, J.fingersL).reduce((a, v) => a + v * v, 0) + 3 * (Math.hypot(...sub(J.wristR, J.wristL)) - ref.wd) ** 2 + 0.5 * sub(sub(J.wristR, J.spine3), ref.wr).reduce((a, v) => a + v * v, 0);
    for (const q of interpen(J)) c += 60 * q.depth ** 2;
    for (const s2 of ['R', 'L']) for (const [a, b, r] of [[J['shoulder' + s2], J['elbow' + s2], 4], [J['elbow' + s2], J['wrist' + s2], 3.2]]) { const lim = (r + 10) * 0.55 + 1.5, d = segDist(a, b, J.pelvis, J.spine3); if (d < lim && !(r === 4 && d > 4)) c += 40 * (lim - d) ** 2; }
    for (const s2 of ['R', 'L']) for (const t of ['R', 'L']) { const d = segDist(J['elbow' + s2], J['wrist' + s2], J['hip' + t], J['knee' + t]), lim = (3.2 + 6.5) * 0.55 + 1; if (d < lim) c += 40 * (lim - d) ** 2; }
    c += 0.3 * Math.max(0, J.elbowR[2] - J.elbowL[2]) ** 2;
    return c;
  };
  const fa = cloneFrame(fl); let ba = null, bca = 1e18;
  for (let r = 0; r < 12; r++) { let b = r === 0 ? PA.map(([k, i]) => fa[k][i]) : LA.map((q) => rnd(q[0], q[1])); const cost = (x) => { setA(fa, x); return costA(fa); }; let cb = cost(b); for (let it = 0; it < 9000; it++) { const st = 12 * (1 - it / 9000) + 0.05; const c = b.map((v, i) => Math.min(LA[i][1], Math.max(LA[i][0], v + rnd(-st, st) * (Math.random() < 0.5 ? 1 : 0.2)))); const cc = cost(c); if (cc < cb) { cb = cc; b = c; } } if (cb < bca) { bca = cb; ba = b; } }
  setA(fa, ba); { const S = solve(fa), J = S.J; console.log(`L0 arms: cost ${bca.toFixed(2)} interpen ${interpen(J).map((q) => q.pair + '-' + q.depth)} fingers gap ${Math.hypot(...sub(J.fingersR, J.fingersL)).toFixed(1)} wrists ${J.wristR.map(r1)} ${J.wristL.map(r1)}`); }
  const h0 = rspec.levels[0].hold;
  for (const k of ['hipR', 'kneeR', 'ankleR', 'hipL', 'kneeL', 'ankleL', 'shoulderR', 'elbowR', 'wristR', 'shoulderL', 'elbowL', 'wristL']) h0[k] = fa[k].map(r1);
  // C) head and neck, searched per level: ears level (no roll toward the shoulder), crown within ~10 deg of vertical, face turned to the chest's facing direction
  //    (the head continues the spine's rotation) and level or slightly up (0..10 deg). Joint angles kept small (regularised).
  const PH = [['neck', 0], ['neck', 1], ['neck', 2], ['head', 0], ['head', 1], ['head', 2]];
  const LH = PH.map(([k, i]) => { const q = limitOf(k, ['x', 'y', 'z'][i]); return [q[0] ?? -180, q[1] ?? 180]; });
  const ap = app;
  const deg = (r) => r * 180 / Math.PI;
  const GAZE = (process.env.GAZE || '0,0,0').split(',').map(Number); // extra yaw (deg) of the face relative to the chest facing, per level
  const headStats = (S) => { const J = S.J, F = S.head.F, fw = ap(F, [1, 0, 0]), up = ap(F, [0, 1, 0]), ear = ap(F, [0, 0, 1]);
    const sh = [J.shoulderL[0] - J.shoulderR[0], J.shoulderL[2] - J.shoulderR[2]], cf = [-sh[1], sh[0]];
    const yawC = deg(Math.atan2(cf[1], cf[0])), yawH = deg(Math.atan2(fw[2], fw[0]));
    return { roll: deg(Math.asin(ear[1])), tiltUp: deg(Math.acos(Math.min(1, up[1]))), pitch: deg(Math.asin(fw[1])), dyaw: ((yawH - yawC + 540) % 360) - 180 }; };
  for (const l of [0, 1, 2]) {
    const fh = cloneFrame(l === 0 ? fa : poseFrames(rpose, l).hold); fh.neck = fh.neck || [0, 0, 0]; fh.head = fh.head || [0, 0, 0]; const set = (x) => PH.forEach(([k, i], n) => { fh[k] = [...fh[k]]; fh[k][i] = x[n]; });
    const cost = (x) => { set(x); const q = headStats(solve(fh)); return 2 * q.roll ** 2 + 1.5 * Math.max(0, q.tiltUp - 8) ** 2 + 1 * (q.pitch - 6) ** 2 + 1 * (q.dyaw - GAZE[l]) ** 2 + 0.02 * x.reduce((a2, v) => a2 + v * v, 0); };
    let bh = null, bch = 1e18;
    for (let r = 0; r < 8; r++) { let b = r === 0 ? PH.map(([k, i]) => fh[k][i]) : LH.map((q) => rnd(q[0] * 0.5, q[1] * 0.5)), cb = cost(b); for (let it = 0; it < 6000; it++) { const st = 8 * (1 - it / 6000) + 0.05; const c = b.map((v, i) => Math.min(LH[i][1], Math.max(LH[i][0], v + rnd(-st, st)))); const cc = cost(c); if (cc < cb) { cb = cc; b = c; } } if (cb < bch) { bch = cb; bh = b; } }
    set(bh); const q = headStats(solve(fh));
    console.log(`L${l} head: cost ${bch.toFixed(2)} neck ${bh.slice(0, 3).map(r1)} head ${bh.slice(3).map(r1)} roll ${q.roll.toFixed(1)} tilt ${q.tiltUp.toFixed(1)} pitch ${q.pitch.toFixed(1)} yaw-vs-chest ${q.dyaw.toFixed(1)}`);
    const h = rspec.levels[l].hold; h.neck = fh.neck.map(r1); h.head = fh.head.map(r1);
  }
  if (!DRY) { writeFileSync(rfile, serializeSpec(rspec)); console.log('written'); }
}
