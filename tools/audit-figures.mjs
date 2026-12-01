// Figure audit numbers for every pose x level (hold frame): level distinctness, floor contacts, limb/torso interpenetration.
//   node tools/audit-figures.mjs [--csv]
import { POSES } from '../data/poses.js';
import { poseFrames } from '../js/figure.js';
import { attachSpecs } from '../js/specs.js';
import { solve, primBox } from '../js/rig.js';
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b, t = 1) => [a[0] + b[0] * t, a[1] + b[1] * t, a[2] + b[2] * t];
function segDist(p1, q1, p2, q2) { // closest distance between two segments
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s, t; const c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
  s = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
  t = (b * s + f) / (e || 1);
  if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / (a || 1))); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / (a || 1))); }
  const A = add(p1, d1, s), B = add(p2, d2, t); return Math.hypot(...sub(A, B));
}
// segments with approximate radius (world units; figure ~ 200 tall)
const segs = (J) => {
  const o = [{ n: 'torso', a: J.pelvis, b: J.spine3, r: 10, grp: 'T' }, { n: 'neck', a: J.spine3, b: J.neckTop, r: 4, grp: 'T' }];
  for (const s of ['R', 'L']) {
    o.push({ n: 'uarm' + s, a: J['shoulder' + s], b: J['elbow' + s], r: 4, grp: 'arm' + s, k: 0 }, { n: 'farm' + s, a: J['elbow' + s], b: J['wrist' + s], r: 3.2, grp: 'arm' + s, k: 1 },
      { n: 'thigh' + s, a: J['hip' + s], b: J['knee' + s], r: 6.5, grp: 'leg' + s, k: 0 }, { n: 'shank' + s, a: J['knee' + s], b: J['ankle' + s], r: 4.5, grp: 'leg' + s, k: 1 });
  }
  return o;
};
export function interpen(J) {
  const S = segs(J), out = [];
  for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) {
    const a = S[i], b = S[j]; if (a.grp === b.grp) continue; // same chain
    if (a.grp === 'T' && b.grp === 'T') continue;
    // arms start at the shoulder girdle, thighs at the pelvis: skip first 30% by testing real distance only
    const d = segDist(a.a, a.b, b.a, b.b), lim = (a.r + b.r) * 0.55;
    if (d < lim) out.push({ pair: a.n + '/' + b.n, d: +d.toFixed(1), lim: +lim.toFixed(1), depth: +(lim - d).toFixed(1) });
  }
  return out.filter((x) => !/^(uarm|thigh)[RL]\/torso$/.test(x.pair) || x.depth > 3);
}
const part = (S, ids) => Math.min(...S.prims.filter((p) => ids.includes(p.id)).map((p) => primBox(p).lo));
export function contacts(S) {
  const g = (ids) => part(S, ids), T = 2.0;
  return { handR: g(['palmR', 'fingR', 'thumbR']) <= T, handL: g(['palmL', 'fingL', 'thumbL']) <= T, footR: g(['footR', 'toesR']) <= T, footL: g(['footL', 'toesL']) <= T };
}
const jd = (A, B) => { // RMS joint distance, pelvis-aligned in x/z, ground-aligned in y already
  const ks = Object.keys(A).filter((k) => k !== 'pelvis' || true); let s = 0;
  for (const k of ks) { const a = A[k], b = B[k]; s += (a[0] - A.pelvis[0] - (b[0] - B.pelvis[0])) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - A.pelvis[2] - (b[2] - B.pelvis[2])) ** 2; }
  return Math.sqrt(s / ks.length);
};
if (import.meta.url === `file://${process.argv[1]}`) {
  await attachSpecs(POSES);
  const ids = process.argv.includes('--all') ? POSES.map((p) => p.id) : POSES.filter((p) => !p.id.startsWith('qg-')).map((p) => p.id);
  for (const id of ids) {
    const pose = POSES.find((p) => p.id === id); const n = pose.spec.levels.length; const Ss = [];
    for (let l = 0; l < n; l++) Ss.push(solve(poseFrames(pose, l).hold));
    const c = Ss.map((S, l) => Object.entries(contacts(S)).filter(([, v]) => v).map(([k]) => k.replace('hand', 'H').replace('foot', 'F')).join(''));
    const d = []; for (let l = 0; l + 1 < n; l++) d.push(jd(Ss[l].J, Ss[l + 1].J).toFixed(1));
    const ip = Ss.map((S, l) => interpen(S.J).map((x) => `L${l}:${x.pair}(-${x.depth})`)).flat();
    console.log(`${id.padEnd(22)} lv=${n} dist(L0-1,L1-2)=${d.join(',')} contacts=${c.join(' | ')}${ip.length ? ' INTERPEN ' + ip.join(' ') : ''}`);
  }
}
