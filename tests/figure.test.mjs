// Figure checks: hand / foot / head primitives exist, follow their joints, and touch the floor where the pose says so.
// Run alone: node tests/figure.test.mjs   (also called from tests/run.mjs)
import { POSES } from '../data/poses.js';
import { poseFrames } from '../js/figure.js';
import { attachSpecs } from '../js/specs.js';
import { solve, primBox, zeroFrame, swapLR, validateFrame, JOINTS, blockBoxes, blendFrames, splineFrames } from '../js/rig.js';
import { fitView, framesBounds, VBH, FLOOR } from '../js/figure2d.js';
import { readFileSync } from 'node:fs';
import dailyGeometry from './daily-geometry.mjs';

const TOL = 2.0; // world units (the figure is about 200 tall)
const ALL = [0, 1, 2];
// [pose, levels, parts that rest on the floor]  hand = palm/fingers/thumb, foot = foot/toes
const CONTACT = [
  ['tabletop', [0, 1], ['handR', 'handL', 'footR', 'footL']], ['tabletop', [2], ['handR', 'footL']],
  ['cat', ALL, ['handR', 'handL', 'footR', 'footL']], ['cow', ALL, ['handR', 'handL', 'footR', 'footL']], ['cat-cow', ALL, ['handR', 'handL', 'footR', 'footL']],
  ['plank', [0, 1], ['handR', 'handL', 'footR', 'footL']], ['plank', [2], ['handR', 'handL', 'footR']],
  ['chaturanga', ALL, ['handR', 'handL']], ['chaturanga', [1, 2], ['footR', 'footL']],
  ['crow', [0], ['handR', 'handL', 'footR', 'footL']], ['crow', [1], ['handR', 'handL', 'footR']], ['crow', [2], ['handR', 'handL']],
  ['pigeon', [1], ['footR', 'footL']], ['pigeon', [2], ['handR', 'handL', 'footR', 'footL']],
  ['triangle', ALL, ['footR', 'footL']],
  ['extended-side-angle', ALL, ['footR', 'footL']], ['extended-side-angle', [2], ['handR']],
  ['wide-legged-fold', ALL, ['footR', 'footL']],
  ['downward-dog', ALL, ['handR', 'handL', 'footR', 'footL']], ['cobra', ALL, ['handR', 'handL', 'footR', 'footL']], ['upward-dog', ALL, ['handR', 'handL', 'footR', 'footL']],
  ['child', ALL, ['handR', 'handL', 'footR', 'footL']], ['bridge', ALL, ['handR', 'handL', 'footR', 'footL']],
  ['uttanasana', [1, 2], ['handR', 'handL']], ['half-lift', [2], ['handR', 'handL']], ['savasana', ALL, ['handR', 'handL', 'footR', 'footL']],
  ...['mountain', 'upward-salute', 'chair', 'warrior-1', 'warrior-2', 'high-lunge', 'uttanasana', 'half-lift', 'revolved-chair', 'low-lunge', 'half-split',
    'camel', 'garland', 'easy-seat', 'cobbler', 'seated-fold', 'seated-twist'].map((id) => [id, ALL, ['footR', 'footL']]),
  ['tree', ALL, ['footR']], ['tree', [0], ['footL']], ['eagle', ALL, ['footL']], ['half-moon', ALL, ['footR']], ['warrior-3', ALL, ['footR']], ['dancer', ALL, ['footR']],
];
const PARTS = { hand: ['palm', 'fing', 'thumb'], foot: ['foot', 'toes'] };
const lowest = (S, part) => { const s = part.slice(-1); const pre = PARTS[part.slice(0, -1)].map((p) => p + s); return Math.min(...S.prims.filter((p) => pre.includes(p.id)).map((p) => primBox(p).lo)); };

export default async function figureTests(ok) {
  await attachSpecs(POSES);
  dailyGeometry(ok);
  // ---- primitives exist
  const S0 = solve(zeroFrame()); const ids = new Set(S0.prims.map((p) => p.id));
  for (const id of ['palmR', 'palmL', 'fingR', 'fingL', 'thumbR', 'thumbL', 'footR', 'footL', 'toesR', 'toesL', 'h_head', 'h_hair', 'h_bun', 'h_nose', 'h_earR', 'h_earL', 'neck', 'chest', 'waist', 'pelvis'])
    ok(ids.has(id), `figure primitive ${id} exists`);
  ok(S0.prims.every((p) => ['cap', 'ell', 'hull'].includes(p.kind) && ['skin', 'top', 'legs', 'hair'].includes(p.mat)), 'primitive kinds / materials known');
  ok(S0.hands && S0.feet && S0.head && ['R', 'L'].every((s) => S0.hands[s].n.length === 3 && S0.feet[s].n.length === 3), 'solve() reports hand / foot / head frames');
  ok(Math.abs(S0.feet.R.n[1] + 1) < 1e-6 && Math.abs(lowest(S0, 'footR')) < 0.5 && Math.abs(lowest(S0, 'footL')) < 0.5, 'standing: soles face down and rest on the floor');
  // ---- the head turns with the neck / head joints, the hand with the wrist
  const turn = zeroFrame(); turn.neck = [0, 40, 0]; turn.head = [0, 20, 0]; const St = solve(turn);
  ok(Math.hypot(...St.head.F.map((v, i) => v - S0.head.F[i])) > 0.3, 'head frame rotates with neck + head');
  ok(Math.abs(primBox(St.prims.find((p) => p.id === 'h_head')).lo - primBox(S0.prims.find((p) => p.id === 'h_head')).lo) < 3, 'turning the head keeps its height');
  const wr = zeroFrame(); wr.wristR = [0, 0, 60]; const Sw = solve(wr);
  ok(Math.hypot(...Sw.hands.R.d.map((v, i) => v - S0.hands.R.d[i])) > 0.5, 'hand direction follows the wrist');
  ok(Math.hypot(...Sw.hands.L.d.map((v, i) => v - S0.hands.L.d[i])) < 1e-6, 'the other hand stays');
  // ---- mirror keeps the hands
  const P1 = POSES.find((q) => q.id === 'warrior-2'); const h = poseFrames(P1, 1).hold; const A = solve(h), B = solve(swapLR(h));
  ok(Math.abs(lowest(A, 'handR') - lowest(B, 'handL')) < 0.2 && Math.abs(lowest(A, 'footL') - lowest(B, 'footR')) < 0.2, 'side mirror swaps hands and feet');
  const tri = POSES.find((q) => q.id === 'triangle');
  for (const l of ALL) {
    const f = poseFrames(tri, l).hold; const m = swapLR(f); const X = solve(f), Y = solve(m);
    ok(Math.abs(lowest(X, 'footR') - lowest(Y, 'footL')) < 0.2 && Math.abs(lowest(X, 'footL') - lowest(Y, 'footR')) < 0.2, `triangle L${l} mirrors floor contacts`);
  }
  const esa = POSES.find((q) => q.id === 'extended-side-angle');
  for (const l of ALL) {
    const f = poseFrames(esa, l).hold; const X = solve(f), Y = solve(swapLR(f));
    ok(Math.abs(lowest(X, 'footR') - lowest(Y, 'footL')) < 0.2 && Math.abs(lowest(X, 'footL') - lowest(Y, 'footR')) < 0.2, `extended-side-angle L${l} mirrors floor contacts`);
  }
  // ---- every pose / level: frames valid, primitives finite, nothing under the floor
  for (const P of POSES) for (const l of ALL) {
    const fr = poseFrames(P, l); const S = solve(fr.hold);
    ok(validateFrame(fr.hold).length === 0, `${P.id} L${l} hold within joint limits`);
    ok(S.prims.every((p) => Number.isFinite(primBox(p).lo)), `${P.id} L${l} primitives finite`);
    ok(Math.min(...S.prims.map((p) => primBox(p).lo)) > -0.01, `${P.id} L${l} nothing below the floor`);
  }
  // ---- generic floor test: no body point below the floor for any pose, level, mirror or frame (start, hold, alt, sequence steps, enter/leave blends),
  //      both in world space and as drawn (projected px under the floor line stay inside the canvas margin, so no limb is clipped or reads as sunk)
  const BELOW_PX = 30; // canvas has VBH - FLOOR = 38 px under the floor line
  for (const P of POSES) for (const l of ALL) for (const mir of [0, 1]) {
    const fr = poseFrames(P, l); const m = (f) => (mir ? swapLR(f) : f);
    const holds = [fr.hold, fr.alt, ...(fr.seq || []).map((q) => q.frame)].filter(Boolean).map(m);
    const frames = [m(fr.start), ...holds];
    for (const u of [0.25, 0.5, 0.75]) frames.push(blendFrames(m(fr.start), holds[0], u));
    const lowY = Math.min(...frames.map((f) => Math.min(...solve(f).prims.map((p) => primBox(p).lo))));
    const view = fitView(holds, fr.camera); const b = framesBounds(frames, view.cam);
    const px = Math.max(0, -b.sy0 * view.scale);
    ok(lowY > -0.01 && px <= BELOW_PX && FLOOR + px <= VBH, `${P.id} L${l}${mir ? ' mirrored' : ''} nothing below the floor in any frame (${px.toFixed(1)}px under the line)`);
  }
  // ---- warrior flow: through every transition (both sides) one leg never crosses over the other
  const wf = POSES.find((q) => q.id === 'warrior-flow');
  for (const l of ALL) for (const mir of [0, 1]) {
    const seq = poseFrames(wf, l).seq.map((q) => (mir ? swapLR(q.frame) : q.frame)); let gap = 1e9;
    seq.forEach((a, i) => { const b = seq[(i + 1) % seq.length]; for (let k = 0; k <= 20; k++) { const u = k / 20, J = solve(blendFrames(a, b, u * u * (3 - 2 * u))).J; gap = Math.min(gap, J.ankleR[2] - J.ankleL[2], J.toeR[2] - J.toeL[2], J.kneeR[2] - J.kneeL[2]); } });
    ok(gap >= 8, `warrior-flow L${l}${mir ? ' mirrored' : ''} feet and knees never cross in a transition (min gap ${gap.toFixed(1)})`);
  }
  // ---- spec files keep full frames (the tuner builds one slider group per joint from them)
  for (const P of POSES) {
    const sp = JSON.parse(readFileSync(new URL(`../poses/${P.id}.json`, import.meta.url), 'utf8'));
    ok([sp.start, ...sp.levels.map((l) => l.hold)].every((f) => JOINTS.every((j) => f[j])), `${P.id} spec frames list every joint`);
  }
  // ---- floor contacts
  for (const [id, levels, parts] of CONTACT) {
    const P = POSES.find((q) => q.id === id); ok(!!P, `contact pose ${id} exists`); if (!P) continue;
    for (const l of levels) { const S = solve(poseFrames(P, l).hold); for (const part of parts) { const lo = lowest(S, part); ok(lo <= TOL, `${id} L${l} ${part} on the floor (${lo.toFixed(2)} <= ${TOL})`); } }
  }
  // ---- flat palms: the palm normal points down in the weight-bearing poses
  for (const id of ['tabletop', 'cat', 'cow', 'plank', 'chaturanga', 'downward-dog', 'cobra', 'upward-dog', 'crow']) {
    const P = POSES.find((q) => q.id === id);
    for (const l of id === 'tabletop' ? [1] : ALL) { const S = solve(poseFrames(P, l).hold); ok(S.hands.R.n[1] < -0.9 && S.hands.L.n[1] < -0.9, `${id} L${l} palms flat (${S.hands.R.n[1].toFixed(2)})`); }
  }
  // ---- upward-facing dog: L0 everything below the waist rests on the floor (bent elbows), L1 knees near the floor with pelvis just lifted, L2 clear gap under thighs, knees and shins
  {
    const ud = POSES.find((q) => q.id === 'upward-dog'), cobra = POSES.find((q) => q.id === 'cobra');
    const lowOf = (S, ids) => Math.min(...S.prims.filter((p) => ids.includes(p.id)).map((p) => primBox(p).lo));
    const m = ALL.map((l) => { const F = poseFrames(ud, l), S = solve(F.hold); return { l, F, S, J: S.J, thigh: Math.min(lowOf(S, ['thighR']), lowOf(S, ['thighL'])), shank: Math.min(lowOf(S, ['shankR']), lowOf(S, ['shankL'])), pelvis: lowOf(S, ['pelvis']) }; });
    const [m0, m1, m2] = m;
    ok(m0.thigh <= 2.5 && m0.shank <= 1.5 && m0.pelvis <= 3.5, `upward-dog L0 thighs, knees and pelvis rest on the floor (thigh ${m0.thigh.toFixed(1)}, shank ${m0.shank.toFixed(1)}, pelvis ${m0.pelvis.toFixed(1)})`);
    ok(m0.F.hold.elbowR[2] >= 30 && m0.F.hold.elbowR[2] <= 70, 'upward-dog L0 elbows are bent (gentle version)');
    ok(m1.shank <= 1.5 && m1.thigh <= 4.5 && m1.pelvis >= 4 && m1.pelvis <= 9, `upward-dog L1 knees stay near the floor, pelvis just lifted (shank ${m1.shank.toFixed(1)}, thigh ${m1.thigh.toFixed(1)}, pelvis ${m1.pelvis.toFixed(1)})`);
    ok(m2.thigh >= 10 && m2.shank >= 3 && m2.J.kneeR[1] >= 18 && m2.pelvis >= 20, `upward-dog L2 visible gap under thighs, knees and shins (thigh ${m2.thigh.toFixed(1)}, shank ${m2.shank.toFixed(1)}, knee ${m2.J.kneeR[1].toFixed(1)}, pelvis ${m2.pelvis.toFixed(1)})`);
    ok(m0.pelvis < m1.pelvis && m1.pelvis < m2.pelvis && m0.J.shoulderR[1] < m1.J.shoulderR[1] && m1.J.shoulderR[1] < m2.J.shoulderR[1], 'upward-dog levels rise: pelvis and shoulders higher at each level');
    for (const mm of [m1, m2]) for (const side of ['R', 'L']) {
      const { l, F, J } = mm;
      ok(Math.abs(F.hold['elbow' + side][0]) + Math.abs(F.hold['elbow' + side][1]) + Math.abs(F.hold['elbow' + side][2]) <= 1, `upward-dog L${l} ${side} arm is straight`);
      ok(Math.hypot(J['wrist' + side][0] - J['shoulder' + side][0], J['wrist' + side][2] - J['shoulder' + side][2]) <= 3, `upward-dog L${l} ${side} shoulder over the wrist`);
      ok(J['shoulder' + side][1] > 65, `upward-dog L${l} ${side} chest lifted high on straight arms (${J['shoulder' + side][1].toFixed(1)})`);
    }
    ok(m1.J.shoulderR[1] > solve(poseFrames(cobra, 2).hold).J.shoulderR[1] + 4, 'upward-dog chest higher than the full cobra');
  }
  // ---- wide-legged fold: the palms rest on the block tops that the renderers draw (blockBoxes is the shared box both use)
  const wide = POSES.find((q) => q.id === 'wide-legged-fold');
  const sub3 = (a, b) => a.map((v, i) => v - b[i]), len3 = (v) => Math.hypot(...v);
  const bend = (a, b, c) => 180 - (Math.acos(sub3(a, b).reduce((s, v, i) => s + v * sub3(c, b)[i], 0) / len3(sub3(a, b)) / len3(sub3(c, b))) * 180) / Math.PI;
  for (const l of [0, 1]) {
    const F = poseFrames(wide, l), S = solve(F.hold), boxes = blockBoxes(F.props, S, 1), J = S.J;
    ok(boxes.length === 2, `wide-legged-fold L${l} draws two blocks`);
    for (const side of ['R', 'L']) {
      const bx = boxes.find((b) => b.k === side); if (!bx) { ok(false, `wide-legged-fold L${l} ${side} block exists`); continue; }
      const palmPrims = S.prims.filter((p) => ['palm', 'fing', 'thumb'].includes(p.id.slice(0, -1)) && p.id.endsWith(side));
      const hand = Math.min(...palmPrims.map((p) => primBox(p).lo));
      ok(Math.abs(hand - bx.top) <= 0.5, `wide-legged-fold L${l} ${side} palm touches the block top it is drawn on (${hand.toFixed(2)} vs ${bx.top.toFixed(2)})`);
      const pp = S.prims.find((p) => p.id === 'palm' + side), pts = pp.pts; const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length, cz = pts.reduce((s, q) => s + q[2], 0) / pts.length;
      ok(Math.abs(cx - bx.c[0]) <= bx.size[0] / 2 && Math.abs(cz - bx.c[2]) <= bx.size[2] / 2, `wide-legged-fold L${l} ${side} palm centre is over the block footprint`);
      ok(Math.hypot(J['wrist' + side][0] - J['shoulder' + side][0], J['wrist' + side][2] - J['shoulder' + side][2]) <= 3 && Math.abs(F.hold['elbow' + side][2]) <= 1, `wide-legged-fold L${l} ${side} arm reaches straight down`);
      ok(S.hands[side].n[1] < -0.99, `wide-legged-fold L${l} ${side} palm flat on block`);
      ok(bend(J['hip' + side], J['knee' + side], J['ankle' + side]) <= 12, `wide-legged-fold L${l} ${side} knee is soft, not bent`);
    }
    ok(bend(J.pelvis, J.spine1, J.spine3) <= 12, `wide-legged-fold L${l} back stays long and flat`);
    ok(Math.abs(J.ankleR[0] - J.ankleL[0]) < 1 && Math.abs(J.ankleR[2] + J.ankleL[2]) < 1 && Math.abs(S.head.c[2]) < 1 && Math.abs(J.pelvis[2]) < 1, `wide-legged-fold L${l} straddle symmetric, torso centred`);
    ok(J.ankleR[0] - J.hipR[0] > -12 && J.ankleR[0] - J.hipR[0] < 12, `wide-legged-fold L${l} feet under the hips (hinge at the hips)`);
  }
  ok(wide.spec.levels[0].hold.pelvis.rot[2] < wide.spec.levels[1].hold.pelvis.rot[2] && wide.spec.levels[0].props[0].h > wide.spec.levels[1].props[0].h, 'wide-legged-fold L1 folds deeper onto a lower block than L0');
  // ---- pyramid: straight legs, both feet flat, back foot turned out, hips hinge; palms on the drawn blocks (L0, L1) or on the floor (L2)
  {
    const pyr = POSES.find((q) => q.id === 'pyramid'); ok(!!pyr && pyr.sides === 'both', 'pyramid exists and is two-sided');
    for (const l of ALL) {
      const F = poseFrames(pyr, l), S = solve(F.hold), J = S.J, boxes = blockBoxes(F.props, S, 1);
      ok(lowest(S, 'footR') <= TOL && lowest(S, 'footL') <= TOL, `pyramid L${l} both feet on the floor`);
      for (const side of ['R', 'L']) {
        ok(!(bend(J['hip' + side], J['knee' + side], J['ankle' + side]) > 6), `pyramid L${l} ${side} leg straight`);
        const palmPrims = S.prims.filter((p) => ['palm', 'fing', 'thumb'].includes(p.id.slice(0, -1)) && p.id.endsWith(side));
        const hand = Math.min(...palmPrims.map((p) => primBox(p).lo));
        const bx = boxes.find((b) => b.k === side);
        if (l < 2) { ok(!!bx && Math.abs(hand - bx.top) <= 0.5, `pyramid L${l} ${side} palm on the block it is drawn on (${hand.toFixed(2)} vs ${bx ? bx.top.toFixed(2) : 'none'})`); }
        else ok(!bx && hand <= TOL, `pyramid L${l} ${side} palm on the floor (${hand.toFixed(2)})`);
      }
      ok(J.ankleR[0] - J.ankleL[0] > 70, `pyramid L${l} long stance (${(J.ankleR[0] - J.ankleL[0]).toFixed(0)} cm)`);
      ok(Math.abs(J.ankleR[1] - J.ankleL[1]) < 1.5, `pyramid L${l} both ankles at the same height`);
      ok(F.hold.hipL[1] >= 30 && F.hold.hipR[1] === 0, `pyramid L${l} back foot turned out, front foot straight`);
      ok(Math.abs(J.hipR[2] + J.hipL[2]) < 0.1 && J.head[2] === 0, `pyramid L${l} hips square (no twist)`);
      ok(!(Math.abs(bend(J.pelvis, J.spine1, J.spine3)) > 12), `pyramid L${l} back long`);
    }
    const P = (l) => poseFrames(pyr, l).hold.pelvis.rot[2];
    ok(P(0) < P(1) && P(1) < P(2), 'pyramid folds deeper with the level');
    ok(pyr.spec.levels[0].props[0].h > pyr.spec.levels[1].props[0].h && pyr.spec.levels[2].props.length === 0, 'pyramid block gets lower: L0 tall, L1 low, L2 none');
  }
  // ---- reviewed standing / kneeling variants keep the support and alignment shown in their level text
  {
    const utt = POSES.find((q) => q.id === 'uttanasana'), U0 = solve(poseFrames(utt, 0).hold), U2 = solve(poseFrames(utt, 2).hold);
    for (const side of ['R', 'L']) {
      const shin = sub3(U0.J['ankle' + side], U0.J['knee' + side]), hand = sub3(U0.J['wrist' + side], U0.J['knee' + side]);
      const t = Math.max(0, Math.min(1, hand.reduce((s, v, i) => s + v * shin[i], 0) / shin.reduce((s, v) => s + v * v, 0)));
      ok(len3(sub3(hand, shin.map((v) => v * t))) <= 8, `uttanasana L0 ${side} hand rests on the front shin`);
      ok(len3(sub3(U2.J['wrist' + side], U2.J['toe' + side])) <= 8, `uttanasana L2 ${side} hand reaches the big-toe position`);
    }
    const half = solve(poseFrames(POSES.find((q) => q.id === 'half-lift'), 2).hold);
    ok(lowest(half, 'handR') <= 0.5 && lowest(half, 'handL') <= 0.5, 'half-lift L2 fingertips touch the floor');
    ok(bend(half.J.pelvis, half.J.spine1, half.J.spine3) <= 8, 'half-lift L2 keeps a long flat back');
    const mt = solve(poseFrames(POSES.find((q) => q.id === 'mountain'), 2).hold);
    ok(len3(sub3(mt.J.wristR, mt.J.wristL)) <= 6 && mt.J.wristR[1] > mt.J.spine1[1], 'mountain L2 palms meet at the chest');
    ok(mt.J.heelR[1] - mt.J.toeR[1] > 8 && mt.J.heelL[1] - mt.J.toeL[1] > 8, 'mountain L2 heels are lifted');
  }
  {
    const ext = POSES.find((q) => q.id === 'extended-side-angle'), E0 = solve(poseFrames(ext, 0).hold), F1 = poseFrames(ext, 1), E1 = solve(F1.hold);
    const forearm = sub3(E0.J.wristR, E0.J.elbowR), thigh = sub3(E0.J.kneeR, E0.J.hipR);
    const angle = Math.acos(forearm.reduce((s, v, i) => s + v * thigh[i], 0) / len3(forearm) / len3(thigh)) * 180 / Math.PI;
    ok(angle <= 25 && len3(sub3(E0.J.wristR, E0.J.kneeR)) <= 5, 'extended-side-angle L0 forearm rests along the front thigh');
    const bx = blockBoxes(F1.props, E1, 1).find((b) => b.k === 'R');
    ok(bx && Math.abs(lowest(E1, 'handR') - bx.top) <= 0.5, 'extended-side-angle L1 lower hand rests on the block top');
    const split = solve(poseFrames(POSES.find((q) => q.id === 'half-split'), 2).hold);
    ok(bend(split.J.pelvis, split.J.spine1, split.J.spine3) <= 10 && bend(split.J.spine1, split.J.spine3, split.head.c) <= 12, 'half-split L2 keeps the spine and neck long');
    const camel = POSES.find((q) => q.id === 'camel');
    // camel: figure matches the level text (hips over knees, chest lifting, head follows the spine and stays visible, L1 reads different from L2)
    {
      const Cf = [0, 1, 2].map((l) => poseFrames(camel, l)), Cs = Cf.map((f) => solve(f.hold));
      const arch = (l) => Cf[l].hold.spine1[2] + Cf[l].hold.spine2[2] + Cf[l].hold.spine3[2];
      const heel = (l) => Math.min(len3(sub3(Cs[l].J.wristR, Cs[l].J.heelR)), len3(sub3(Cs[l].J.wristL, Cs[l].J.heelL)));
      for (const l of ALL) {
        const J = Cs[l].J, H = Cf[l].hold;
        ok(Math.abs(J.hipR[0] - J.kneeR[0]) <= 4 && Math.abs(J.hipL[0] - J.kneeL[0]) <= 4, `camel L${l} hips stay over the knees (${(J.hipR[0] - J.kneeR[0]).toFixed(1)} cm)`);
        ok(Cs[l].head.c[1] > J.spine3[1] + 8, `camel L${l} head is visible above the chest (${Cs[l].head.c[1].toFixed(0)} vs ${J.spine3[1].toFixed(0)})`);
        ok(J.spine3[0] < J.pelvis[0] - 8 && J.spine3[1] > J.pelvis[1] + 30, `camel L${l} chest lifts and opens back over the hips`);
        ok(Cs[l].head.c[0] - J.spine3[0] >= -20, `camel L${l} head does not drop hard back (${(Cs[l].head.c[0] - J.spine3[0]).toFixed(1)} cm behind the chest)`);
        ok(bend(J.spine1, J.spine3, Cs[l].head.c) <= 45, `camel L${l} head follows the spine curve (${bend(J.spine1, J.spine3, Cs[l].head.c).toFixed(0)} deg off)`);
        ok(H.neck[2] >= -2 && H.head[2] >= -2, `camel L${l} neck is never extended further back than the spine`);
      }
      ok(Math.abs(Cf[0].hold.neck[2]) <= 3 && Math.abs(Cf[0].hold.head[2]) <= 3, 'camel L0 head stays neutral');
      ok(arch(0) > arch(1) + 15 && arch(1) > arch(2) + 15, `camel arch deepens clearly L0 ${arch(0).toFixed(0)} > L1 ${arch(1).toFixed(0)} > L2 ${arch(2).toFixed(0)}`);
      ok(len3(sub3(Cs[0].J.wristR, Cs[0].J.hipR)) <= 32 && Cs[0].J.wristR[0] > Cs[0].J.kneeR[0] - 25, 'camel L0 hands rest on the lower back');
      ok(heel(1) > heel(2) + 8 && heel(1) <= 45, `camel L1 hands reach toward the heels (${heel(1).toFixed(0)} cm), not onto them`);
      ok(heel(2) <= 22, `camel L2 hands reach the heels (${heel(2).toFixed(0)} cm)`);
    }
    // garland (deep squat): figure matches the text (feet flat or on a heel block, knees wide, palms together at the chest, seat on a support at L0/L1, deeper each level)
    {
      const gar = POSES.find((q) => q.id === 'garland');
      const Gf = [0, 1, 2].map((l) => poseFrames(gar, l)), Gs = Gf.map((f) => solve(f.hold));
      const cush = (l) => (Gf[l].props || []).find((p) => p.type === 'cushion');
      const pelvisLo = (l) => Math.min(...Gs[l].prims.filter((p) => p.id === 'pelvis').map((p) => primBox(p).lo));
      for (const l of ALL) {
        const J = Gs[l].J, H = Gf[l].hold;
        ok(bend(J.hipR, J.kneeR, J.ankleR) >= 120 && bend(J.hipL, J.kneeL, J.ankleL) >= 120, `garland L${l} knees are deeply bent`);
        ok(J.kneeR[2] - J.kneeL[2] >= 40 && Math.abs(J.kneeR[2]) > Math.abs(J.ankleR[2]) + 5, `garland L${l} knees are wide, wider than the ankles (${(J.kneeR[2] - J.kneeL[2]).toFixed(0)} cm apart)`);
        ok(J.pelvis[0] < J.ankleR[0] && J.pelvis[1] < J.kneeR[1] - 8, `garland L${l} hips sit low and back, behind the heels and below the knees`);
        ok(Gs[l].feet.R.n[1] < -0.9 && Gs[l].feet.L.n[1] < -0.9, `garland L${l} feet are flat (or on the thin heel support)`);
        ok(Math.abs(J.wristR[2]) <= 6 && Math.abs(J.wristL[2]) <= 6 && (J.wristR[1] + 0.4 * (J.fingersR[1] - J.wristR[1])) > J.spine3[1] - 22 && (J.wristR[1] + 0.4 * (J.fingersR[1] - J.wristR[1])) < J.spine3[1] + 2, `garland L${l} palms meet at the chest (palm centre height)`);
        ok(Math.hypot(...sub3(J.elbowR, J.kneeR)) <= 30, `garland L${l} elbows reach the knees`);
        ok(Gs[l].head.c[1] > J.spine3[1] + 8 && Math.abs(H.neck[2]) <= 3 && Math.abs(H.head[2]) <= 3, `garland L${l} head is neutral and sits above the chest`);
        ok(Math.abs(Gs[l].head.c[0] - J.spine3[0]) <= 14, `garland L${l} neck stays long, head over the chest`);
      }
      // L0: block or blanket under the heels (heels rest on it) and a support under the seat
      const hb = (Gf[0].props || []).find((p) => p.type === 'block' && p.legs);
      ok(hb && hb.h >= 3 && hb.h <= 8, 'garland L0 has a block or folded blanket under the heels');
      ok(hb && Math.abs(Gs[0].J.heelR[1] - 3.5 - hb.h) <= 1.5, `garland L0 heels rest on the heel support (heel sole ${(Gs[0].J.heelR[1] - 3.5).toFixed(1)} vs top ${hb && hb.h})`);
      ok(cush(0) && Math.abs(pelvisLo(0) - cush(0).h) <= 1.5, `garland L0 seat rests on the support (${pelvisLo(0).toFixed(1)} vs ${cush(0) && cush(0).h})`);
      ok(cush(1) && Math.abs(pelvisLo(1) - cush(1).h) <= 1.5 && cush(1).h < cush(0).h - 1, `garland L1 seat rests on a lower support (${pelvisLo(1).toFixed(1)} vs ${cush(1) && cush(1).h})`);
      ok((Gf[1].props || []).every((p) => !p.legs) && Math.abs(lowest(Gs[1], 'footR')) <= TOL && Math.abs(lowest(Gs[1], 'footL')) <= TOL, 'garland L1 heels on the floor');
      ok((Gf[2].props || []).length === 0 && pelvisLo(2) >= 8, `garland L2 has no support and the hips hover (${pelvisLo(2).toFixed(1)} cm above the floor)`);
      ok(pelvisLo(0) > pelvisLo(1) + 1 && pelvisLo(1) > pelvisLo(2) + 1, `garland deepens L0 ${pelvisLo(0).toFixed(0)} > L1 ${pelvisLo(1).toFixed(0)} > L2 ${pelvisLo(2).toFixed(0)}`);
      ok(Gs[2].J.kneeR[0] - Gs[2].J.spine3[0] < Gs[0].J.kneeR[0] - Gs[0].J.spine3[0] - 1, 'garland L2 chest closer to the knees than L0 (2026-12-06: both lean forward so the elbows reach the knees)');
    }
    // half-split: figure matches the text and the three levels read clearly different (front leg straight with a flexed foot, hips over the back knee, long spine)
    {
      const hs = POSES.find((q) => q.id === 'half-split'), Hf = [0, 1, 2].map((l) => poseFrames(hs, l)), Hs = Hf.map((f) => solve(f.hold));
      const lean = (l) => Math.atan2(Hs[l].J.spine3[0] - Hs[l].J.pelvis[0], Hs[l].J.spine3[1] - Hs[l].J.pelvis[1]) * 180 / Math.PI;
      for (const l of ALL) {
        const J = Hs[l].J, H = Hf[l].hold;
        ok(bend(J.hipR, J.kneeR, J.ankleR) <= 5 && H.ankleR[2] >= 10, `half-split L${l} front leg is straight with the foot flexed`);
        ok(Math.abs(J.pelvis[0] - J.kneeL[0]) <= 4, `half-split L${l} hips stay over the back knee (${(J.pelvis[0] - J.kneeL[0]).toFixed(1)} cm)`);
        ok(bend(J.pelvis, J.spine1, J.spine3) <= 12 && bend(J.spine1, J.spine3, Hs[l].head.c) <= 14, `half-split L${l} spine and neck stay long`);
        ok(lowest(Hs[l], 'footR') <= 3 && J.heelR[1] <= 4, `half-split L${l} front heel rests on the floor`);
      }
      ok(lean(0) >= 20 && lean(0) <= 45 && lean(1) >= lean(0) + 12 && lean(2) >= lean(1) + 12, `half-split fold deepens clearly L0 ${lean(0).toFixed(0)} < L1 ${lean(1).toFixed(0)} < L2 ${lean(2).toFixed(0)} deg`);
      ok(Hf[0].props.length === 0 && Hf[1].props.some((p) => p.type === 'block') && Hf[2].props.length === 0, 'half-split props differ: none, blocks, none');
      const bx1 = blockBoxes(Hf[1].props, Hs[1], 1).find((b) => b.k === 'R');
      ok(bx1 && Math.abs(lowest(Hs[1], 'handR') - bx1.top) <= 0.5, 'half-split L1 hands rest on the blocks');
      ok(Hs[0].J.wristR[0] < Hs[0].J.kneeR[0] + 5 && Hs[0].J.wristR[1] > 40 && len3(sub3(Hs[0].J.wristR, Hs[0].J.kneeR)) <= 40, 'half-split L0 hands rest on the thigh, back fairly upright');
      ok(len3(sub3(Hs[2].J.wristR, Hs[2].J.ankleR)) <= 20 && len3(sub3(Hs[2].J.wristL, Hs[2].J.ankleR)) <= 32, 'half-split L2 hands hold the front foot');
      ok(Hs[2].head.c[0] > Hs[1].head.c[0] + 5 && Hs[2].head.c[1] < Hs[1].head.c[1] - 12, 'half-split L2 head is clearly lower and further forward than L1');
    }
    // warrior I vs high lunge (L0 and every level): back heel down + back foot turned out ~45 deg vs back heel lifted on the ball of the foot pointing forward
    {
      const w1 = POSES.find((q) => q.id === 'warrior-1'), hl = POSES.find((q) => q.id === 'high-lunge');
      const footAng = (J) => Math.abs(Math.atan2(J.toeL[2] - J.heelL[2], J.toeL[0] - J.heelL[0]) * 180 / Math.PI);
      for (const l of ALL) {
        const W = solve(poseFrames(w1, l).hold).J, H = solve(poseFrames(hl, l).hold).J;
        ok(W.heelL[1] <= 5, `warrior-1 L${l} back heel is down (${W.heelL[1].toFixed(1)} cm)`);
        ok(footAng(W) >= 33 && footAng(W) <= 55, `warrior-1 L${l} back foot turned out about 45 deg (${footAng(W).toFixed(0)})`);
        ok(H.heelL[1] >= 14, `high-lunge L${l} back heel is lifted (${H.heelL[1].toFixed(1)} cm)`);
        ok(footAng(H) <= 8, `high-lunge L${l} back foot points forward (${footAng(H).toFixed(0)} deg)`);
        ok(H.heelL[1] - W.heelL[1] >= 10 && footAng(W) - footAng(H) >= 30, `warrior-1 vs high-lunge L${l}: back heel height and back foot angle clearly differ`);
      }
    }
    // 2026-12-01 audit fixes: wide-legged-fold L2 clasp, pigeon L1/L2 camera, savasana L2 arms away
    {
      const wl = solve(poseFrames(POSES.find((q) => q.id === 'wide-legged-fold'), 2).hold).J;
      ok(Math.abs(wl.wristR[2]) < 6 && Math.abs(wl.wristL[2]) < 6, `wide-legged-fold L2 clasped wrists meet near the midline (z ${wl.wristR[2].toFixed(1)} / ${wl.wristL[2].toFixed(1)})`);
      ok(wl.wristR[2] * wl.wristL[2] < 0, 'wide-legged-fold L2 arms do not cross into an X (each wrist stays on its own side)');
      ok(wl.wristR[1] > wl.shoulderR[1] + 20, `wide-legged-fold L2 clasped arms reach up over the back (${(wl.wristR[1] - wl.shoulderR[1]).toFixed(1)} cm above the shoulder)`);
      for (const l of [1, 2]) { const c = poseFrames(POSES.find((q) => q.id === 'pigeon'), l).camera; ok(c && c.az >= 100 && c.az <= 150, `pigeon L${l} camera looks from the front so the front shin and rear leg are visible (az ${c && c.az})`); }
      const sv = [1, 2].map((l) => solve(poseFrames(POSES.find((q) => q.id === 'savasana'), l).hold).J);
      ok(Math.abs(sv[1].wristR[2]) - Math.abs(sv[0].wristR[2]) > 8, `savasana L2 arms rest further from the body than L1 (wrist z ${sv[1].wristR[2].toFixed(1)} vs ${sv[0].wristR[2].toFixed(1)})`);
    }
    // eagle: right leg wraps over the standing left leg (thigh crosses, L2 foot hooked behind the calf), arms cross (right under left), levels differ
    {
      const eg = POSES.find((q) => q.id === 'eagle');
      const Ef = [0, 1, 2].map((l) => poseFrames(eg, l)), Es = Ef.map((f) => solve(f.hold));
      for (let l = 0; l < 3; l++) {
        const J = Es[l].J;
        ok(J.ankleL[1] <= 15 && Math.abs(J.ankleL[2]) <= 12, `eagle L${l} standing foot is on the floor under the hip`);
        ok(J.kneeR[2] < J.hipR[2] - 15 && J.kneeR[0] >= J.kneeL[0], `eagle L${l} right thigh crosses over the standing thigh (knee z ${J.kneeR[2].toFixed(1)}, hip z ${J.hipR[2].toFixed(1)})`);
        ok(J.elbowR[2] < J.elbowL[2], `eagle L${l} arms are crossed (right elbow ${J.elbowR[2].toFixed(1)} left of left elbow ${J.elbowL[2].toFixed(1)})`);
        ok(J.elbowR[1] > J.pelvis[1] + 20 && J.elbowL[1] > J.pelvis[1] + 20, `eagle L${l} elbows are lifted well above the hips`);
        // the hands must not cover the face: no overlap with the head, and the highest point of the hands is no higher than the nose centre
        const hb = primBox(Es[l].prims.find((p) => p.id === 'h_head')), nb = primBox(Es[l].prims.find((p) => p.id === 'h_nose')), noseY = (nb.lo + nb.hi) / 2;
        for (const b of Es[l].prims.filter((p) => /^(palm|fing|thumb)[RL]$/.test(p.id)).map((p) => [p.id, primBox(p)])) {
          const [id, bx] = b;
          const hit = Math.min(bx.xh, hb.xh) > Math.max(bx.xl, hb.xl) && Math.min(bx.hi, hb.hi) > Math.max(bx.lo, hb.lo) && Math.min(bx.zh, hb.zh) > Math.max(bx.zl, hb.zl);
          ok(!hit, `eagle L${l} ${id} does not overlap the head box`);
          ok(bx.hi <= noseY + 0.5, `eagle L${l} ${id} stays at or below nose height (${bx.hi.toFixed(1)} vs ${noseY.toFixed(1)})`);
        }
      }
      ok(Es[0].J.toeR[1] <= 6, `eagle L0 toes of the wrapped leg touch the floor or block (${Es[0].J.toeR[1].toFixed(1)} cm)`);
      ok(Es[1].J.toeR[1] >= 12 && Es[2].J.toeR[1] >= 8, 'eagle L1 and L2 wrapped foot is off the floor');
      ok(Es[2].J.toeR[0] < Es[2].J.ankleL[0] - 8 && Es[2].J.ankleR[1] > Es[2].J.ankleL[1] + 8 && Es[2].J.ankleR[1] < Es[2].J.kneeL[1], 'eagle L2 foot hooks behind the standing calf');
      // L2: the wrapped foot hangs behind the standing calf, the toes reach its inner side (z near the standing leg) and the foot does not pass through the calf
      {
        const segD = (p, a, b) => { p = p.slice(0, 3); a = a.slice(0, 3); b = b.slice(0, 3); const ab = sub3(b, a), ap = sub3(p, a); const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1))); return [len3(sub3(p, [a[0] + t * ab[0], a[1] + t * ab[1], a[2] + t * ab[2]])), t]; };
        const sh = Es[2].prims.find((p) => p.id === 'shankL').pts, ft = [...Es[2].prims.find((p) => p.id === 'footR').pts, ...Es[2].prims.find((p) => p.id === 'toesR').pts];
        let clear = 1e9;
        for (const q of ft) for (let i = 0; i < sh.length - 1; i++) { const [d, t] = segD(q, sh[i], sh[i + 1]); clear = Math.min(clear, d - (sh[i][3] + (sh[i + 1][3] - sh[i][3]) * t) - q[3]); }
        ok(clear >= -0.5, `eagle L2 wrapped foot does not pass through the standing calf (clearance ${clear.toFixed(1)})`);
        ok(Es[2].J.toeR[0] < Es[2].J.ankleR[0] - 6, `eagle L2 wrapped toes tuck back behind the ankle (toe x ${Es[2].J.toeR[0].toFixed(1)}, ankle x ${Es[2].J.ankleR[0].toFixed(1)})`);
        ok(Math.abs(Es[2].J.toeR[2]) <= 10, `eagle L2 wrapped toes end beside the standing calf, not kicked out sideways (toe z ${Es[2].J.toeR[2].toFixed(1)})`);
      }
      const wd = (l) => len3(sub3(Es[l].J.wristR, Es[l].J.wristL));
      ok(wd(2) <= 8 && wd(1) <= 14 && wd(0) >= 25, `eagle wrists come together by level (L0 ${wd(0).toFixed(0)}, L1 ${wd(1).toFixed(0)}, L2 ${wd(2).toFixed(0)} cm)`);
      ok(Es[0].J.pelvis[1] > Es[1].J.pelvis[1] + 3 && Es[1].J.pelvis[1] > Es[2].J.pelvis[1] + 3, 'eagle sits deeper at each level');
      ok(Ef[0].props.some((p) => p.type === 'wall'), 'eagle L0 shows a wall to stand beside');
    }
    // half moon: standing right leg straight under the hip, lifted left leg level with the hip and straight, hips stacked, torso horizontal,
    // top arm vertical; bottom hand on a drawn block (L0 tall + wall, L1 low) or on the floor (L2); levels differ in hand height
    {
      const hm = POSES.find((q) => q.id === 'half-moon'); ok(!!hm && hm.sides === 'both', 'half-moon exists and is two-sided');
      const hands = [];
      for (const l of ALL) {
        const F = poseFrames(hm, l), S = solve(F.hold), J = S.J, boxes = blockBoxes(F.props, S, 1);
        ok(lowest(S, 'footR') <= TOL, `half-moon L${l} standing foot on the floor (${lowest(S, 'footR').toFixed(2)})`);
        ok(!(bend(J.hipR, J.kneeR, J.ankleR) > 6) && !(bend(J.hipL, J.kneeL, J.ankleL) > 6), `half-moon L${l} both legs straight`);
        ok(Math.abs(J.ankleR[0] - J.hipR[0]) < 6 && Math.abs(J.ankleR[2] - J.hipR[2]) < 6, `half-moon L${l} standing leg vertical under the hip`);
        ok(Math.abs(J.ankleL[1] - J.hipL[1]) <= 6 && J.hipL[2] - J.ankleL[2] > 80, `half-moon L${l} lifted leg parallel to the floor at hip height (ankle ${J.ankleL[1].toFixed(1)} vs hip ${J.hipL[1].toFixed(1)})`);
        ok(J.hipL[1] - J.hipR[1] > 15 && Math.abs(J.hipL[2] - J.hipR[2]) < 4 && Math.abs(J.hipL[0] - J.hipR[0]) < 4, `half-moon L${l} hips stacked (one above the other)`);
        ok(Math.abs(J.shoulderL[2] - J.shoulderR[2]) < 22 && J.shoulderL[1] - J.shoulderR[1] > 30, `half-moon L${l} shoulders stacked, chest open to the side`);
        ok(J.wristL[1] > J.shoulderL[1] + 40 && Math.abs(J.wristL[2] - J.shoulderL[2]) < 8, `half-moon L${l} top arm reaches straight up`);
        ok(Math.abs(J.shoulderR[2] - J.wristR[2]) < 6, `half-moon L${l} bottom arm vertical under the shoulder`);
        const palms = S.prims.filter((p) => ['palm', 'fing', 'thumb'].includes(p.id.slice(0, -1)) && p.id.endsWith('R')), hand = Math.min(...palms.map((p) => primBox(p).lo));
        const bx = boxes.find((b) => b.k === 'R'); hands.push(bx ? bx.top : hand);
        if (l < 2) ok(!!bx && Math.abs(hand - bx.top) <= 0.5, `half-moon L${l} hand on the block it is drawn on (${hand.toFixed(2)} vs ${bx ? bx.top.toFixed(2) : 'none'})`);
        else ok(!bx && hand <= TOL, `half-moon L${l} hand or fingertips on the floor (${hand.toFixed(2)})`);
        ok(F.props.some((p) => p.type === 'wall') === (l === 0), `half-moon wall only at L0 (L${l})`);
      }
      ok(hands[0] > hands[1] + 6 && hands[1] > hands[2] + 4, `half-moon the supporting hand gets lower by level (${hands.map((h) => h.toFixed(1)).join(', ')})`);
    }
    // chaturanga: L0 knees down (shins rest on the floor, body one line from the knees), L1 half way (shoulders between plank and low),
    // L2 low plank (straight legs and body, elbows at a right angle hugging the ribs, upper arm level with the floor, forearm vertical)
    {
      const ch = POSES.find((q) => q.id === 'chaturanga'); ok(!!ch && ch.sides === 'single', 'chaturanga exists and is one-sided');
      const Cs = ALL.map((l) => solve(poseFrames(ch, l).hold)), shy = Cs.map((S) => S.J.shoulderR[1] - Math.min(...S.prims.map((p) => primBox(p).lo)));
      ok(Math.min(...Cs[0].prims.filter((p) => p.id === 'shankR').map((p) => primBox(p).lo)) <= TOL, 'chaturanga L0 shins rest on the floor');
      for (const l of ALL) {
        const J = Cs[l].J, ankleDrop = l === 0 ? 0 : 1;
        ok(Math.abs(J.shoulderR[2] - J.elbowR[2]) < 3, `chaturanga L${l} elbows hug the ribs (elbow in line with the shoulder, ${(J.elbowR[2] - J.shoulderR[2]).toFixed(1)})`);
        if (l !== 1) ok(Math.abs(bend(J.shoulderR, J.elbowR, J.wristR) - 90) <= 6, `chaturanga L${l} elbows at a right angle (${bend(J.shoulderR, J.elbowR, J.wristR).toFixed(1)})`);
        if (l !== 1) ok(Math.abs(J.wristR[0] - J.elbowR[0]) < 4, `chaturanga L${l} forearm vertical`);
        if (ankleDrop) ok(!(bend(J.hipR, J.kneeR, J.ankleR) > 4), `chaturanga L${l} legs straight`);
        else ok(bend(J.hipR, J.kneeR, J.ankleR) > 70, 'chaturanga L0 knees bent, shins up');
        ok(J.head[1] > 25, `chaturanga L${l} head clear of the floor (${J.head[1].toFixed(1)})`);
      }
      ok(Math.abs(Cs[2].J.elbowR[1] - Cs[2].J.shoulderR[1]) < 4, 'chaturanga L2 upper arm level (shoulder at elbow height)');
      ok(Cs[1].J.shoulderR[1] > Cs[2].J.shoulderR[1] + 10 && Cs[1].J.shoulderR[1] < 60, `chaturanga L1 shoulders half way (${Cs[1].J.shoulderR[1].toFixed(1)} vs ${Cs[2].J.shoulderR[1].toFixed(1)})`);
      ok(Cs[0].J.hipR[1] < Cs[1].J.hipR[1] - 8, 'chaturanga L0 is lower than L1 at the hips');
      ok(shy.every((v) => Number.isFinite(v)), 'chaturanga shoulder heights finite');
    }
    // cobbler: L2 is a deep fold from the hips with a long spine, forehead toward the feet; levels differ clearly
    {
      const cb = POSES.find((q) => q.id === 'cobbler'), Cf = [0, 1, 2].map((l) => poseFrames(cb, l)), Cs = Cf.map((f) => solve(f.hold));
      const reach = (l) => Cs[l].head.c[0] - Cs[l].J.pelvis[0];
      for (const l of ALL) {
        const J = Cs[l].J;
        ok(J.kneeR[2] - J.kneeL[2] >= 80, `cobbler L${l} knees fall wide to the sides (${(J.kneeR[2] - J.kneeL[2]).toFixed(0)} cm apart)`);
        ok(Math.abs(J.ankleR[2]) <= 8 && Math.abs(J.ankleL[2]) <= 8, `cobbler L${l} soles of the feet meet`);
        ok(len3(sub3(J.wristR, J.ankleR)) <= 24 && len3(sub3(J.wristL, J.ankleL)) <= 24, `cobbler L${l} hands hold the ankles / feet`);
      }
      ok(reach(0) <= 20 && reach(1) >= reach(0) + 20 && reach(2) >= reach(1) + 15, `cobbler fold deepens clearly L0 ${reach(0).toFixed(0)} < L1 ${reach(1).toFixed(0)} < L2 ${reach(2).toFixed(0)} cm`);
      ok(bend(Cs[2].J.pelvis, Cs[2].J.spine1, Cs[2].J.spine3) <= 12 && bend(Cs[2].J.spine1, Cs[2].J.spine3, Cs[2].head.c) <= 12, 'cobbler L2 folds from the hips with a long spine (not rounded)');
      ok(Cf[2].hold.pelvis.rot[2] >= 40 && Cf[2].hold.pelvis.rot[2] >= Cf[1].hold.pelvis.rot[2] + 15, 'cobbler L2 pelvis tips well forward of L1');
      ok(Cs[2].head.c[0] > Cs[2].J.ankleR[0] + 20 && Cs[2].head.c[1] < Cs[2].J.ankleR[1] + 55, 'cobbler L2 head comes down toward the feet');
      ok(Cf[0].props.some((p) => p.type === 'cushion') && Cf[1].props.length === 0 && Cf[2].props.length === 0, 'cobbler props: cushion at L0 only');
    }
    const plank = solve(poseFrames(POSES.find((q) => q.id === 'plank'), 2).hold);
    ok(bend(plank.J.hipL, plank.J.kneeL, plank.J.ankleL) <= 3 && plank.J.ankleL[1] > plank.J.ankleR[1] + 8, 'plank L2 lifted leg is long, straight, and slightly raised');
  }
  // ---- reviewed supine holds keep their grounded base, bilateral symmetry, and named contacts
  {
    const knees = POSES.find((q) => q.id === 'knees-to-chest');
    const K0 = solve(poseFrames(knees, 0).hold), K1 = solve(poseFrames(knees, 1).hold), K2 = solve(poseFrames(knees, 2).hold);
    ok(lowest(K0, 'footL') <= TOL && bend(K0.J.hipR, K0.J.kneeR, K0.J.ankleR) >= 45, 'knees-to-chest L0 keeps one foot down and the drawn-in knee bent');
    ok(bend(K1.J.hipR, K1.J.kneeR, K1.J.ankleR) >= 45 && Math.abs(K1.head.c[1] - K0.head.c[1]) <= 3, 'knees-to-chest L1 bends both lower legs with the head grounded');
    ok(K2.head.c[1] > K1.head.c[1] + 5 && K2.J.pelvis[1] <= K1.J.pelvis[1] + 1, 'knees-to-chest L2 lifts only the head and shoulder-blade end over a stable pelvis');

    const baby = POSES.find((q) => q.id === 'happy-baby');
    for (const l of ALL) {
      const S = solve(poseFrames(baby, l).hold);
      for (const part of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle']) {
        const r = S.J[part + 'R'], q = S.J[part + 'L'];
        ok(Math.abs(r[0] - q[0]) <= 0.1 && Math.abs(r[1] - q[1]) <= 0.1 && Math.abs(r[2] + q[2]) <= 0.1, `happy-baby L${l} ${part} is bilaterally symmetric`);
      }
      ok(Math.abs(S.head.c[1] - S.J.pelvis[1]) <= 4, `happy-baby L${l} head and sacrum share the grounded base`);
    }

    const twist = POSES.find((q) => q.id === 'supine-twist');
    for (const l of ALL) {
      const S = solve(poseFrames(twist, l).hold);
      ok(S.J.kneeR[2] < -20 && (l === 2 || S.J.kneeL[2] < -20), `supine-twist L${l} bent knee${l === 2 ? '' : 's'} lower clearly to one side`);
      ok(Math.abs(S.J.shoulderR[1] - S.J.shoulderL[1]) <= 1, `supine-twist L${l} shoulders stay level on the floor`);
    }
    const T0f = poseFrames(twist, 0), T0 = solve(T0f.hold), cushion = T0f.props[0];
    ok(cushion?.type === 'cushion' && cushion.at === 'knees' && Math.min(T0.J.kneeR[1], T0.J.kneeL[1]) <= cushion.h + 12, 'supine-twist L0 knees visibly meet their cushion');
    const T2 = solve(poseFrames(twist, 2).hold);
    ok(bend(T2.J.hipL, T2.J.kneeL, T2.J.ankleL) <= 3 && len3(sub3(T2.J.wristL, T2.J.kneeR)) <= 5, 'supine-twist L2 keeps one leg long and the opposite hand on the crossed knee');
  }
  { // savasana-side (pregnancy final rest): the figure must really lie on its LEFT side, head supported, knees bent, grounded; the text says exactly that
    const side = POSES.find((q) => q.id === 'savasana-side');
    ok(!!side, 'savasana-side pose exists');
    for (const l of ALL) {
      const fr = poseFrames(side, l), S = solve(fr.hold);
      const tag = `savasana-side L${l}`;
      ok(Math.abs(S.J.shoulderR[1] - S.J.shoulderL[1]) >= 35 && S.J.shoulderL[1] < S.J.shoulderR[1], `${tag}: lies on the left side (shoulders stacked, left one down; dy ${(S.J.shoulderR[1] - S.J.shoulderL[1]).toFixed(1)})`);
      ok(Math.abs(S.J.hipR[1] - S.J.hipL[1]) >= 15 && S.J.hipL[1] < S.J.hipR[1], `${tag}: hips stacked, left one down`);
      ok(S.J.head[1] < 45 && S.J.spine3[1] < 45, `${tag}: head and chest low (not supine-upright, not sitting)`);
      ok(Math.min(...S.prims.map((q) => primBox(q).lo)) > -0.01 && Math.min(...S.prims.map((q) => primBox(q).lo)) < 0.01, `${tag}: grounded (lowest point on the floor)`);
      const sup = solve(poseFrames(POSES.find((q) => q.id === 'savasana'), l).hold);
      ok(Math.abs(sup.J.shoulderR[1] - sup.J.shoulderL[1]) <= 1, `${tag}: and plain savasana is still supine (shoulders level)`);
    }
    for (const l of [0, 1]) {
      const fr = poseFrames(side, l), S = solve(fr.hold);
      ok(bend(S.J.hipL, S.J.kneeL, S.J.ankleL) >= 40 && bend(S.J.hipR, S.J.kneeR, S.J.ankleR) >= 40, `savasana-side L${l}: knees bent (${bend(S.J.hipL, S.J.kneeL, S.J.ankleL).toFixed(0)} deg)`);
      const cu = fr.props.find((q) => q.type === 'cushion' && q.at === 'head');
      ok(!!cu && Math.abs(S.J.head[1] - cu.h) <= 22 && S.J.head[1] >= cu.h - 22, `savasana-side L${l}: head rests on a pillow (head y ${S.J.head[1].toFixed(1)}, pillow ${cu?.h})`);
    }
    ok(poseFrames(side, 1).props.some((q) => q.type === 'cushion' && q.at === 'knees'), 'savasana-side L1: pillow at the knees');
  }
  {
    const wall = POSES.find((q) => q.id === 'legs-up-wall'), W0 = solve(poseFrames(wall, 0).hold), W1 = solve(poseFrames(wall, 1).hold), W2 = solve(poseFrames(wall, 2).hold);
    ok(bend(W0.J.hipR, W0.J.kneeR, W0.J.ankleR) >= 70 && W0.J.ankleR[0] > W0.J.kneeR[0] + 35, 'legs-up-wall L0 bends the knees with soles toward the wall');
    ok(bend(W1.J.hipR, W1.J.kneeR, W1.J.ankleR) <= 3 && bend(W2.J.hipR, W2.J.kneeR, W2.J.ankleR) <= 3, 'legs-up-wall L1/L2 extend both legs along the wall');
    ok(W2.J.wristR[0] < W2.head.c[0] - 25, 'legs-up-wall L2 reaches both arms overhead');

    const four = solve(poseFrames(POSES.find((q) => q.id === 'figure-four'), 1).hold), thigh = four.J.hipR.map((v, i) => (v + four.J.kneeR[i]) / 2);
    ok(four.J.ankleR[1] > four.J.pelvis[1] + 35 && len3(sub3(four.J.wristR, thigh)) <= 5 && len3(sub3(four.J.wristL, thigh)) <= 5, 'figure-four L1 lifts the lower leg and clasps both hands behind the thigh');
    const toe = solve(poseFrames(POSES.find((q) => q.id === 'hand-to-toe'), 2).hold);
    ok(Math.abs(toe.head.c[1] - toe.J.pelvis[1]) <= 4, 'hand-to-toe L2 rests the head, neck, and shoulders on the floor');

    const pigeon = POSES.find((q) => q.id === 'pigeon'), P1f = poseFrames(pigeon, 1), P1 = solve(P1f.hold), P2 = solve(poseFrames(pigeon, 2).hold);
    const hipBlock = blockBoxes(P1f.props, P1, 1)[0];
    ok(hipBlock?.joint === 'hipR' && hipBlock.top >= P1.J.hipR[1] - 15, 'pigeon L1 support rises directly under the front hip');
    for (const l of [1, 2]) {
      const F = poseFrames(pigeon, l), S = solve(F.hold);
      ok(Math.abs(F.hold.kneeL[2]) <= 1 && S.J.ankleL[0] < S.J.hipL[0] - 70, `pigeon L${l} keeps the back leg long behind the hip`);
    }
    const P2f = poseFrames(pigeon, 2);
    const P2s = solve(P2f.hold);
    ok(P2s.J.head[0] > P2s.J.hipR[0] + 40 && P2s.J.head[1] < P2s.J.hipR[1] + 12 && P2s.J.wristR[0] > P2s.J.head[0], 'pigeon L2 folds forward over the front shin with the arms reaching past the head');

    const catcow = POSES.find((q) => q.id === 'cat-cow');
    for (const l of ALL) {
      const F = poseFrames(catcow, l), cow = solve(F.alt);
      ok(F.alt.pelvis.rot[2] < F.hold.pelvis.rot[2] - 25 && F.alt.spine2[2] > F.hold.spine2[2] + 15, `cat-cow L${l} cow tilts the pelvis and softens the belly away from cat`);
      ok(cow.head.c[0] > cow.J.spine3[0], `cat-cow L${l} cow keeps the chest lifted and neck long`);
    }
  }
  // ---- lunges / warriors: front knee over the ankle, front sole flat
  for (const id of ['warrior-1', 'warrior-2', 'extended-side-angle', 'high-lunge', 'low-lunge']) {
    const P = POSES.find((q) => q.id === id);
    for (const l of ALL) { const S = solve(poseFrames(P, l).hold); const d = Math.hypot(S.J.kneeR[0] - S.J.ankleR[0], S.J.kneeR[2] - S.J.ankleR[2]); ok(d <= 8, `${id} L${l} front knee over ankle (${d.toFixed(1)})`); ok(S.feet.R.n[1] < -0.97, `${id} L${l} front sole flat`); }
  }
  // ---- qigong looping paths (smooth closed spline through >= 3 keyframes): figure-8 / circle shape, calm, grounded, L0 smaller
  {
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const trace = (id, l, pt, mir = 0, S = 240) => {
      const P = poseFrames(POSES.find((q) => q.id === id), l), fr = P.seq.map((s) => (mir ? swapLR(s.frame) : s.frame)), n = fr.length, out = [], sols = [];
      for (let k = 0; k < S; k++) { const u = (k / S) * n, i = Math.floor(u), sl = solve(splineFrames(fr, i, u - i)); out.push(pt(sl.J, sl, mir)); sols.push(sl); }
      return { out, sols, P, fr };
    };
    const ext = (pts, a) => Math.max(...pts.map((p) => p[a])) - Math.min(...pts.map((p) => p[a]));
    const crossings = (pts, a, b) => { // places where two far-apart parts of the closed path meet (self-crossing of an 8): groups of samples closer than 0.45 cm
      const n = pts.length, hit = [];
      for (let i = 0; i < n; i++) for (let j = i + n / 8; j < n - n / 8 + i && j < n; j++) if (Math.hypot(pts[i][a] - pts[j][a], pts[i][b] - pts[j][b]) < 0.45) hit.push(i);
      let groups = 0; hit.sort((x, y) => x - y); hit.forEach((h, k) => { if (k === 0 || h - hit[k - 1] > n / 16) groups++; });
      if (groups > 1 && hit[0] < n / 16 && hit[hit.length - 1] > n - n / 16) groups--; // wrap
      return Math.round(groups / 2); // each crossing is passed twice
    };
    const mid = (J) => J.hipR.map((v, i) => (v + J.hipL[i]) / 2);
    const T = { 'qg-pelvis-eight': [mid, 8, 2, 1, 0, 8], 'qg-dragon': [mid, 0, 0, 0, 2, 4], 'qg-knee-eight': [(J, S, m) => J[m ? 'kneeL' : 'kneeR'], 8, 6, 1, 1, 6], 'qg-foot-boat': [(J, S, m) => J[m ? 'toeL' : 'toeR'], 8, 3, 1, 1, 3], 'qg-crane': [(J, S) => { const b = primBox(S.prims.find((p) => p.id === 'h_nose')); return [(b.xl + b.xh) / 2, (b.lo + b.hi) / 2, (b.zl + b.zh) / 2]; }, 0, 0, 0, 1, 3] };
    const AX = { 'qg-pelvis-eight': [2, 0], 'qg-dragon': [2, 0], 'qg-knee-eight': [2, 1], 'qg-foot-boat': [2, 1], 'qg-crane': [0, 1] }; // projection axes that show the shape
    const amp = {};
    for (const id of Object.keys(T)) {
      const [pt] = T[id], [a, b] = AX[id];
      for (const l of ALL) for (const mir of (id === 'qg-knee-eight' || id === 'qg-foot-boat' ? [0, 1] : [0])) {
        const { out, sols, P, fr } = trace(id, l, pt, mir);
        const tag = `${id} L${l}${mir ? ' mirrored' : ''}`;
        ok(P.loop === 'smooth' && P.seq.length >= 3 && !P.alt, `${tag}: looping path with ${P.seq.length} keyframes (>= 3)`);
        const total = P.seq.reduce((s, q) => s + q.dur, 0);
        ok(total >= 10 && total <= 14.1, `${tag}: slow calm loop (${total.toFixed(1)} s per cycle)`);
        // continuity: no jump between neighbouring spline samples, and it closes on itself
        const stepMax = Math.max(...out.map((p, i) => Math.hypot(p[a] - out[(i + 1) % out.length][a], p[b] - out[(i + 1) % out.length][b])));
        ok(stepMax < 2.0, `${tag}: path is continuous and closed (max step ${stepMax.toFixed(2)} cm per 1/240 cycle)`);
        // the loop passes through the pose hold frame (seq starts on the hold), no jump when the hold ends
        ok(len3(sub3(solve(fr[0]).J.head, solve(mir ? swapLR(P.hold) : P.hold).J.head)) < 0.05, `${tag}: loop starts on the hold frame`);
        // grounded: standing foot stays flat on the floor, nothing below the floor, no floating
        const standing = id === 'qg-knee-eight' || id === 'qg-foot-boat' ? (mir ? 'R' : 'L') : null;
        const feet = standing ? [standing] : ['R', 'L'];
        const minY = Math.min(...sols.flatMap((s) => s.prims.map((p) => primBox(p).lo)));
        ok(minY > -0.01, `${tag}: nothing below the floor along the whole path`);
        const lo = (sl, f) => Math.min(...sl.prims.filter((p) => p.id === 'foot' + f || p.id === 'toes' + f).map((p) => primBox(p).lo));
        ok(sols.every((sl) => feet.every((f) => lo(sl, f) <= 3.0)), `${tag}: planted feet stay on the floor (sole within 3 cm of it all along; no floating)`);
        const x0 = sols[0].J['ankle' + feet[0]]; // planted foot does not slide
        ok(sols.every((s) => feet.every((f) => Math.hypot(s.J['ankle' + f][0] - sols[0].J['ankle' + f][0], s.J['ankle' + f][2] - sols[0].J['ankle' + f][2]) < 1.5)) && !!x0, `${tag}: planted feet do not slide`);
        if (id === 'qg-pelvis-eight' || id === 'qg-knee-eight' || id === 'qg-foot-boat') ok(crossings(out, a, b) === 1, `${tag}: path crosses itself once (a figure-8, ${crossings(out, a, b)} crossing)`);
        else ok(crossings(out, a, b) === 0, `${tag}: path is a simple closed loop (${crossings(out, a, b)} crossings)`);
        if (id === 'qg-dragon') ok(Math.abs(ext(out, 0) - ext(out, 2)) < 0.15 * ext(out, 0), `${tag}: circle, as wide as deep (${ext(out, 0).toFixed(1)} x ${ext(out, 2).toFixed(1)} cm)`);
        if (id === 'qg-pelvis-eight') ok(ext(out, 2) > 1.4 * ext(out, 0) && ext(out, 0) > 1.5, `${tag}: horizontal 8 (wider ${ext(out, 2).toFixed(1)} than long ${ext(out, 0).toFixed(1)} cm)`);
        if (id === 'qg-knee-eight' || id === 'qg-foot-boat') ok(ext(out, 2) > ext(out, 1) && ext(out, 1) > 3, `${tag}: 8 lies on its side in the frontal plane (${ext(out, 2).toFixed(1)} x ${ext(out, 1).toFixed(1)} cm)`);
        if (id === 'qg-crane') ok(ext(out, 0) > 4 && ext(out, 1) > 4, `${tag}: chin loop is open in both directions (${ext(out, 0).toFixed(1)} x ${ext(out, 1).toFixed(1)} cm)`);
        (amp[id] ||= {})[`${l}${mir}`] = Math.hypot(ext(out, a), ext(out, b));
      }
      ok(amp[id]['00'] < amp[id]['10'] && amp[id]['10'] <= amp[id]['20'] + 1e-6, `${id}: L0 smaller than L1 and L2 (${amp[id]['00'].toFixed(1)} < ${amp[id]['10'].toFixed(1)} <= ${amp[id]['20'].toFixed(1)} cm)`);
    }
    // spline basics: passes through keyframes, matches at the wrap
    const Pq = poseFrames(POSES.find((q) => q.id === 'qg-pelvis-eight'), 1), fq = Pq.seq.map((s) => s.frame);
    ok(fq.every((f, i) => len3(sub3(solve(splineFrames(fq, i, 0)).J.head, solve(f).J.head)) < 1e-9) && len3(sub3(solve(splineFrames(fq, fq.length - 1, 1)).J.head, solve(fq[0]).J.head)) < 1e-9, 'splineFrames hits every keyframe and wraps to the first');
  }
}

if (process.argv[1] && process.argv[1].endsWith('figure.test.mjs')) {
  let pass = 0, fail = 0;
  await figureTests((c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } });
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
}
