// Authoring aid for the looping qigong motion paths (figure-8 / circle) in poses/qg-*.json.
// Reads each pose hold frame, builds N keyframes along a closed path, keeps the planted feet on the floor with a small
// damped least-squares solve (hips/knees/ankles) and writes `seq` + `loop: "smooth"` back. The JSON is the source of truth;
// this only regenerates it. Run: node tools/author-qg-loops.mjs [--dry]
import { readFileSync, writeFileSync } from 'node:fs';
import { POSES } from '../data/poses.js';
import { poseFrames } from '../js/figure.js';
import { attachSpecs } from '../js/specs.js';
import { solve, cloneFrame, zeroFrame, JOINTS, primBox } from '../js/rig.js';

await attachSpecs(POSES);
const DRY = process.argv.includes('--dry');
let N = 8;
const r1 = (v) => Math.round(v * 10) / 10;
const get = (f, k) => (k === 'pelvis.rot' ? f.pelvis.rot : k === 'pelvis.pos' ? f.pelvis.pos : f[k]);

// damped least squares: unknowns [[key, comp]], targets [[Jkey, [x,y,z], weight]]; prior pulls toward the starting values
function fit(f0, unknowns, targets, { prior = 0.02, iters = 14 } = {}) {
  const f = cloneFrame(f0);
  const x0 = unknowns.map(([k, c]) => get(f, k)[c]);
  const setx = (x) => unknowns.forEach(([k, c], i) => { get(f, k)[c] = x[i]; });
  const resid = (x) => {
    setx(x); const J = solve(f).J, r = [];
    for (const [jk, v, w] of targets) for (let a = 0; a < 3; a++) r.push((J[jk][a] - v[a]) * w);
    unknowns.forEach((_, i) => r.push((x[i] - x0[i]) * prior));
    return r;
  };
  let x = x0.slice(), lam = 1;
  for (let it = 0; it < iters; it++) {
    const r0 = resid(x), m = r0.length, n = x.length, Jm = [];
    for (let i = 0; i < n; i++) { const xp = x.slice(); xp[i] += 0.05; const rp = resid(xp); Jm.push(rp.map((v, a) => (v - r0[a]) / 0.05)); }
    const A = Array.from({ length: n }, () => new Array(n).fill(0)), b = new Array(n).fill(0);
    for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) for (let a = 0; a < m; a++) A[i][j] += Jm[i][a] * Jm[j][a]; for (let a = 0; a < m; a++) b[i] -= Jm[i][a] * r0[a]; A[i][i] += lam; }
    for (let i = 0; i < n; i++) { let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j; [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]]; for (let j = i + 1; j < n; j++) { const q = A[j][i] / A[i][i]; for (let k = i; k < n; k++) A[j][k] -= q * A[i][k]; b[j] -= q * b[i]; } }
    const dx = new Array(n).fill(0); for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let k = i + 1; k < n; k++) s -= A[i][k] * dx[k]; dx[i] = s / A[i][i]; }
    x = x.map((v, i) => v + dx[i]);
  }
  setx(x); return f;
}

const LEG = (s) => [[`hip${s}`, 0], [`hip${s}`, 1], [`hip${s}`, 2], [`knee${s}`, 2], [`ankle${s}`, 0], [`ankle${s}`, 1], [`ankle${s}`, 2]];
const feetT = (J0, w = 1) => ['R', 'L'].flatMap((s) => [`ankle${s}`, `toe${s}`, `heel${s}`].map((k) => [k, J0[k], w]));
const sin = Math.sin, cos = Math.cos, TAU = 2 * Math.PI;
const phase = (k) => (TAU * k) / N;

// per pose: build(hold, level, phi) -> frame. amps are by level (L0 smaller).
const SPEC = {
  'qg-pelvis-eight': { T: [12, 10, 10], hold: false, build(H, l, p) {
    const A = [[3.5, 2.0, 0.7], [5.5, 3.2, 1.0], [7, 4, 1.2]][l];
    let f = cloneFrame(H);
    f.pelvis.pos = [A[1] * sin(2 * p), 0, A[0] * sin(p)];            // horizontal figure-8 seen from above
    f.pelvis.rot = [H.pelvis.rot[0] * cos(p), 0, H.pelvis.rot[2] + A[2] * 2 * sin(2 * p)];
    if (p === 0) return f;
    const J0 = solve(H).J;
    f = fit(f, [...LEG('R'), ...LEG('L')], feetT(J0), { prior: 0.03 });
    return fit(f, [['spine1', 0], ['spine1', 2], ['spine2', 0], ['spine2', 2], ['spine3', 0], ['spine3', 2], ['neck', 0], ['neck', 2]], [['head', J0.head, 1], ['neckTop', J0.neckTop, 0.3]], { prior: 0.05 });
  } },
  'qg-dragon': { T: [14, 12, 12], hold: true, build(H, l, p) {
    const R = [3, 4.5, 6][l];
    let f = cloneFrame(H);
    f.pelvis.pos = [R * sin(p), 0, R * cos(p)];                      // circle of the pelvis in the horizontal plane
    const J0 = solve(H).J;
    f = fit(f, [...LEG('R'), ...LEG('L')], feetT(J0, 4), { prior: 0.004, iters: 30 }); // 2026-12-11: stronger foot pins, L2 drift 1.24 -> planted
    return fit(f, [['spine1', 0], ['spine1', 2], ['spine2', 0], ['spine2', 2], ['spine3', 0], ['spine3', 2], ['neck', 0], ['neck', 2]], [['head', J0.head, 1], ['neckTop', J0.neckTop, 0.3]], { prior: 0.05 });
  } },
  'qg-knee-eight': { T: [14, 12, 12], hold: false, build(H, l, p) {
    const A = [[6, 5, 4], [10, 8, 6], [12, 9, 7]][l];
    const f = cloneFrame(H);
    f.hipR = [H.hipR[0] + A[0] * sin(p), H.hipR[1] + A[2] * sin(p), H.hipR[2] + A[1] * sin(2 * p)]; // knee draws an 8 in front of the body
    f.ankleR = [H.ankleR[0], H.ankleR[1], H.ankleR[2]];
    return f;
  } },
  'qg-foot-boat': { T: [14, 12, 12], hold: false, build(H, l, p) {
    const A = [[3, 4, 10, 8], [5, 6, 14, 12], [6, 8, 16, 15]][l]; // hip abduction, hip flexion, ankle, knee swing (deg)
    const shape = (g, q) => {
      g.hipR = [H.hipR[0] + A[0] * sin(q), H.hipR[1], H.hipR[2] + A[1] * sin(2 * q)];
      g.kneeR = [H.kneeR[0], H.kneeR[1], H.kneeR[2] + A[3] * sin(2 * q)];                  // knee bend lifts and lowers the foot: the up-down half of the 8
      g.ankleR = [H.ankleR[0], H.ankleR[1] + A[2] * 0.5 * sin(q), H.ankleR[2] + 0.5 * A[2] * sin(2 * q)];
      return g;
    };
    // the swinging foot must never dip below the standing sole (that would lift the standing foot off the floor): one constant extra knee bend per level lifts the whole 8 clear
    const loL = (g) => Math.min(...solve(g).prims.filter((q) => q.id === 'footL' || q.id === 'toesL').map((q) => primBox(q).lo));
    let bend = 0;
    for (let k = 0; k < 64; k++) {
      const g = shape(cloneFrame(H), (TAU * k) / 64), k0 = g.kneeR[2];
      for (let i = 0; i < 160 && loL(g) > 0.1; i++) g.kneeR[2] += 0.5;
      bend = Math.max(bend, g.kneeR[2] - k0);
    }
    const f = shape(cloneFrame(H), p); f.kneeR[2] += bend;
    return f;
  } },
  'qg-crane': { T: [12, 10, 10], hold: false, build(H, l, p) {
    const A = [[7, 16, 3, 2], [10, 24, 4, 3], [10, 24, 4, 3]][l];  // neck, head, spine3, spine2 (deg)
    const f = cloneFrame(H);                                        // chin reaches forward, then draws a half circle back (loop, sagittal plane)
    f.neck = [H.neck[0], H.neck[1], H.neck[2] + A[0] * sin(p)];
    f.head = [H.head[0], H.head[1], H.head[2] + A[1] * (1 - cos(p))];
    f.spine3 = [H.spine3[0], H.spine3[1], H.spine3[2] + A[2] * sin(p)];
    f.spine2 = [H.spine2[0], H.spine2[1], H.spine2[2] + A[3] * sin(p)];
    return f;
  } },
};

const roundFrame = (f) => {
  const o = { pelvis: { pos: f.pelvis.pos.map((v) => Math.round(v * 100) / 100), rot: f.pelvis.rot.map(r1) } };
  for (const j of JOINTS) if (j !== 'pelvis') o[j] = f[j].map(r1);
  return o;
};
const fmt = (v, ind = '') => {
  if (Array.isArray(v)) return v.every((x) => typeof x !== 'object') ? '[' + v.map((x) => JSON.stringify(x)).join(', ') + ']' : '[\n' + v.map((x) => ind + '  ' + fmt(x, ind + '  ')).join(',\n') + '\n' + ind + ']';
  if (v && typeof v === 'object') {
    const ks = Object.keys(v);
    if (ks.every((k) => Array.isArray(v[k]) && v[k].every((x) => typeof x !== 'object')) && ks.length <= 2 && ks.includes('pos')) return '{ ' + ks.map((k) => `"${k}": ${fmt(v[k])}`).join(', ') + ' }';
    return '{\n' + ks.map((k) => `${ind}  "${k}": ${fmt(v[k], ind + '  ')}`).join(',\n') + '\n' + ind + '}';
  }
  return JSON.stringify(v);
};

for (const [id, S] of Object.entries(SPEC)) {
  const file = new URL(`../poses/${id}.json`, import.meta.url);
  N = id === 'qg-foot-boat' ? 16 : 8; // the grounded foot-8 needs a denser spline to stay on the floor between keys
  const raw = JSON.parse(readFileSync(file, 'utf8')), pose = POSES.find((p) => p.id === id);
  raw.levels.forEach((L, l) => {
    const H = poseFrames(pose, l).hold;
    const fr = Array.from({ length: N }, (_, k) => roundFrame(S.build(H, l, phase(k))));
    const T = S.T[l];
    L.seq = fr.map((frame, k) => ({ name: `loop-${k + 1}`, dur: +(T / N).toFixed(3), frame }));
    L.loop = 'smooth';
    delete L.alt;
    if (S.hold || id === 'qg-foot-boat') L.hold = cloneFrame(fr[0]);
  });
  if (!DRY) writeFileSync(file, fmt(raw) + '\n');
  console.log(id, DRY ? '(dry)' : 'written');
}
