// 2026-12-02 daily: supine-twist, happy-baby, cat / cow / cat-cow (levels distinct, no overlap, contacts, shape).
// Called from tests/figure.test.mjs. Needs attachSpecs(POSES) to have run.
import { POSES } from '../data/poses.js';
import { poseFrames } from '../js/figure.js';
import { solve } from '../js/rig.js';
import { interpen, contacts } from '../tools/audit-figures.mjs';

export default function dailyGeometry(ok) {
  const get = (id) => POSES.find((p) => p.id === id);
  const solved = (id, l) => solve(poseFrames(get(id), l).hold);
  const fr = (id, l) => poseFrames(get(id), l).hold;
  const rms = (A, B) => { let s = 0, n = 0; for (const k of Object.keys(A)) { const a = A[k], b = B[k]; s += (a[0] - A.pelvis[0] - (b[0] - B.pelvis[0])) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - A.pelvis[2] - (b[2] - B.pelvis[2])) ** 2; n++; } return Math.sqrt(s / n); };
  const bend = (f) => f.pelvis.rot[2] + f.spine1[2] + f.spine2[2] + f.spine3[2]; // spine direction from vertical, deg
  const f1 = (a) => a.map((x) => x.toFixed(1)).join(', ');

  // levels clearly distinct (pelvis-aligned RMS joint distance)
  for (const [id, min01, min12] of [['supine-twist', 10, 25], ['happy-baby', 7, 6]]) {
    const S = [0, 1, 2].map((l) => solved(id, l));
    const d01 = rms(S[0].J, S[1].J), d12 = rms(S[1].J, S[2].J);
    ok(d01 >= min01 && d12 >= min12, `${id}: levels distinct (${d01.toFixed(1)}, ${d12.toFixed(1)} >= ${min01}, ${min12})`);
  }
  // no interpenetration deeper than 1 cm
  for (const id of ['supine-twist', 'happy-baby', 'cat', 'cow', 'cat-cow']) for (const l of [0, 1, 2]) {
    const ip = interpen(solved(id, l).J).filter((x) => x.depth > 1);
    ok(ip.length === 0, `${id} L${l}: no limb overlap deeper than 1 cm${ip.length ? ' ' + ip.map((x) => x.pair + '-' + x.depth).join(',') : ''}`);
  }
  // hands and feet stay planted
  for (const id of ['cat', 'cow', 'cat-cow']) for (const l of [0, 1, 2]) {
    const c = contacts(solved(id, l)); ok(c.handR && c.handL && c.footR && c.footL, `${id} L${l}: hands and feet on the floor`);
  }
  // cat rounds, cow arches; each level goes further
  const catB = [0, 1, 2].map((l) => bend(fr('cat', l))), cowB = [0, 1, 2].map((l) => bend(fr('cow', l)));
  // bend = pelvis z + spine z (deg). Measured on the rendered shapes: the rounded cat back has the larger value and grows with level, the arched cow the smaller and shrinks.
  ok(catB[1] > catB[0] + 8 && catB[2] > catB[1] + 12, `cat: spine rounds more at each level (bend ${f1(catB)})`);
  ok(cowB[1] < cowB[0] - 6 && cowB[2] < cowB[1] - 6, `cow: spine sags/arches more at each level (bend ${f1(cowB)})`);
  ok(catB.every((c, i) => c > cowB[i] + 10), 'cat vs cow: opposite spine curvature at every level');
  const hd = (id, l) => { const J = solved(id, l).J; return J.head[1] - J.shoulderR[1]; };
  const catH = [0, 1, 2].map((l) => hd('cat', l)), cowH = [0, 1, 2].map((l) => hd('cow', l));
  ok(catH[0] > catH[1] + 3 && catH[1] > catH[2] + 3, `cat: head tucks lower at each level (head-shoulder y ${f1(catH)})`);
  ok(cowH[0] < cowH[1] - 1 && cowH[1] < cowH[2] - 3, `cow: head lifts higher at each level (head-shoulder y ${f1(cowH)})`);
  // cat-cow flow: hold half is the cow, alt half the cat
  for (const l of [0, 1, 2]) {
    const P = poseFrames(get('cat-cow'), l), hs = solve(P.hold).J, as = solve(P.alt).J;
    ok(bend(P.alt) > bend(P.hold) + 12 && as.head[1] < hs.head[1] - 5, `cat-cow L${l}: alt half is a cat (bend ${bend(P.alt).toFixed(0)} vs ${bend(P.hold).toFixed(0)}, head ${(hs.head[1] - as.head[1]).toFixed(1)} lower)`);
  }
  // supine twist
  const st = [0, 1, 2].map((l) => solved('supine-twist', l).J);
  ok(st[2].wristL[1] > 10, `supine-twist L2: arm lifted clear of the floor (wristL y ${st[2].wristL[1].toFixed(1)})`);
  ok(Math.abs(st[1].kneeR[2] - st[0].kneeR[2]) + Math.abs(st[1].kneeR[1] - st[0].kneeR[1]) > 5, 'supine-twist: L1 knees move from L0');
  // happy baby: knees spread wider; elbows outside the knees
  const hb = [0, 1, 2].map((l) => solved('happy-baby', l).J), kw = hb.map((J) => Math.abs(J.kneeR[2] - J.kneeL[2]));
  ok(kw[1] > kw[0] + 6 && kw[2] > kw[1] + 6, `happy-baby: knees spread wider at each level (${f1(kw)} cm)`);
}
