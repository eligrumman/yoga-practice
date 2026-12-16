// 2026-12-02 daily: supine-twist, happy-baby, cat / cow / cat-cow (levels distinct, no overlap, contacts, shape).
// Called from tests/figure.test.mjs. Needs attachSpecs(POSES) to have run.
import { readFileSync } from 'node:fs';
import { POSES } from '../data/poses.js';
import { poseFrames } from '../js/figure.js';
import { solve, primBox, splineFrames, app } from '../js/rig.js';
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
  // 2026-12-04 happy baby: hands really hold the shins (L0) / outer feet (L1, L2); shins near vertical; knees wider than the shoulders; head and sacrum down
  const hbS = [0, 1, 2].map((l) => solved('happy-baby', l)), dst = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const gripDist = (S, l, s) => {
    const J = S.J, sg = s === 'R' ? 1 : -1, K = J['knee' + s], A = J['ankle' + s], T = J['toe' + s], H = J['heel' + s];
    const palm = [0, 1, 2].map((i) => J['wrist' + s][i] + 0.4 * (J['fingers' + s][i] - J['wrist' + s][i]));
    const tg = l === 0 ? [0, 1, 2].map((i) => K[i] + 0.4 * (A[i] - K[i]) + (i === 2 ? 6.5 * sg : 0))
      : [0, 1, 2].map((i) => ((T[i] + H[i]) / 2 + H[i]) / 2 + (i === 2 ? 6 * sg : 0));
    return dst(palm, tg);
  };
  const hbLow = (S, ids) => Math.min(...S.prims.filter((p) => ids.includes(p.id)).map((p) => primBox(p).lo));
  for (const l of [0, 1, 2]) {
    const S = hbS[l], J = S.J;
    for (const s of ['R', 'L']) {
      const d = gripDist(S, l, s);
      ok(d <= 3, `happy-baby L${l} ${s}: palm on the ${l === 0 ? 'shin' : 'outer foot'} grip point (${d.toFixed(2)} cm <= 3)`);
      const sh = [J['ankle' + s][0] - J['knee' + s][0], J['ankle' + s][1] - J['knee' + s][1], J['ankle' + s][2] - J['knee' + s][2]];
      const ang = Math.acos(sh[1] / Math.hypot(...sh)) * 180 / Math.PI;
      ok(ang <= 22 && sh[1] > 0, `happy-baby L${l} ${s}: shin near vertical, pointing up (${ang.toFixed(1)} deg from vertical, <= 22)`);
    }
    const kw = Math.abs(J.kneeR[2] - J.kneeL[2]), shw = Math.abs(J.shoulderR[2] - J.shoulderL[2]);
    ok(kw > shw + 5, `happy-baby L${l}: knees wider than the shoulders (${kw.toFixed(1)} vs ${shw.toFixed(1)} cm)`);
    const hl = hbLow(S, ['h_hair', 'h_head', 'h_bun']), pl = hbLow(S, ['pelvis']);
    ok(hl <= 3, `happy-baby L${l}: head rests on the floor (lowest head point y ${hl.toFixed(1)} <= 3)`);
    ok(pl <= 3, `happy-baby L${l}: sacrum rests on the floor (lowest pelvis point y ${pl.toFixed(1)} <= 3)`);
    const cm = poseFrames(get('happy-baby'), l).camera;
    ok(cm && Math.abs(((cm.az % 360) + 360) % 360 - 325) < 30 && cm.el >= 4, `happy-baby L${l}: camera looks at the face from the side, face in profile (az ${cm && cm.az}, el ${cm && cm.el})`);
  }

  // 2026-12-05: uttanasana hands clear of the head; garland elbows on the inner knees, palms together at the heart, forearms clear of the legs
  const hgap = (S, A, B) => { // min surface gap between hull prims (sphere-swept points)
    const pts = (ids) => S.prims.filter((p) => ids.includes(p.id) && p.pts).flatMap((p) => p.pts);
    let m = 1e9; for (const a of pts(A)) for (const b of pts(B)) m = Math.min(m, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) - a[3] - b[3]); return m;
  };
  const HANDS = ['farmR', 'palmR', 'fingR', 'farmL', 'palmL', 'fingL'];
  for (const [l, min] of [[0, 10], [1, 10], [2, 6]]) {
    const S = solved('uttanasana', l), g = hgap(S, HANDS, ['h_head', 'h_hair']);
    ok(g >= min, `uttanasana L${l}: hands clear of the head (gap ${g.toFixed(1)} cm >= ${min})`);
    ok(interpen(S.J).filter((x) => x.depth > 1).length === 0, `uttanasana L${l}: no limb overlap deeper than 1 cm`);
    const c = contacts(S); ok(c.footR && c.footL, `uttanasana L${l}: feet on the floor`);
    ok(l !== 1 || (c.handR && c.handL), 'uttanasana L1: hands on the floor');
  }
  for (const l of [0, 1, 2]) {
    const S = solved('garland', l), J = S.J, c = contacts(S);
    ok(J.wristR[2] > 0.5 && J.wristL[2] < -0.5, `garland L${l}: forearms not crossed (wrist z ${J.wristR[2].toFixed(1)} / ${J.wristL[2].toFixed(1)})`);
    const pg = hgap(S, ['farmR', 'palmR', 'fingR'], ['farmL', 'palmL', 'fingL']);
    ok(pg < 2 && pg > -7, `garland L${l}: palms together at the heart (gap ${pg.toFixed(1)} cm)`);
    const fs = Math.min(hgap(S, ['farmR'], ['shankR', 'thighR']), hgap(S, ['farmL'], ['shankL', 'thighL']));
    ok(fs >= -0.5, `garland L${l}: forearms do not pass through the legs (gap ${fs.toFixed(2)} cm >= -0.5)`);
    ok(J.wristR[1] > J.elbowR[1] && J.fingersR[1] > J.wristR[1], `garland L${l}: hands up at the chest`);
    ok(c.footR && c.footL, `garland L${l}: feet on the floor`);
    const hh = hgap(S, HANDS, ['h_head', 'h_hair']); ok(hh >= 0, `garland L${l}: hands do not enter the head (gap ${hh.toFixed(1)})`);
  }
  { const J = solved('garland', 2).J, d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    ok(d(J.elbowR, J.kneeR) < 14 && d(J.elbowL, J.kneeL) < 14, `garland L2: elbows press the inner knees (${d(J.elbowR, J.kneeR).toFixed(1)} cm < 14)`); }
  // 2026-12-06 garland: palms pressed together at the sternum (not the chin), elbows on the inner knees, forearms level or gently rising
  for (const l of [0, 1, 2]) {
    const J = solved('garland', l).J, d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const pc = (s) => [0, 1, 2].map((i) => J['wrist' + s][i] + 0.4 * (J['fingers' + s][i] - J['wrist' + s][i]));
    const pR = pc('R'), pL = pc('L'), chin = J.head[1] - 10;
    ok(d(pR, pL) < 3, `garland L${l}: palm-to-palm distance ${d(pR, pL).toFixed(2)} cm < 3`);
    ok(pR[1] < J.shoulderR[1] - 4 && pR[1] < chin - 12 && pR[1] > J.spine2[1] - 12, `garland L${l}: palms at the sternum, not the chin (palm y ${pR[1].toFixed(1)}, shoulder ${J.shoulderR[1].toFixed(1)}, chin ${chin.toFixed(1)})`);
    ok(Math.abs(pR[2]) < 1.5 && Math.abs(pL[2]) < 1.5, `garland L${l}: palms on the midline (z ${pR[2].toFixed(1)} / ${pL[2].toFixed(1)})`);
    ok(d(J.elbowR, J.kneeR) < 11 && d(J.elbowL, J.kneeL) < 11, `garland L${l}: elbows on the inner knees (${d(J.elbowR, J.kneeR).toFixed(1)} cm < 11)`);
    ok(Math.abs(J.elbowR[2]) < Math.abs(J.kneeR[2]), `garland L${l}: elbow inside the knee (|z| ${Math.abs(J.elbowR[2]).toFixed(1)} < ${Math.abs(J.kneeR[2]).toFixed(1)})`);
    const fa = [pR[0] - J.elbowR[0], pR[1] - J.elbowR[1], pR[2] - J.elbowR[2]], el = Math.atan2(fa[1], Math.hypot(fa[0], fa[2])) * 180 / Math.PI;
    ok(el > -5 && el < 45, `garland L${l}: forearm level or slightly rising (${el.toFixed(0)} deg)`);
  }
  // 2026-12-06 chaturanga: elbows about 90 deg and hugging the ribs, shoulders no lower than the elbows, body in one straight line, L0 on the knees
  {
    const ang = (a, b, c) => { const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]]; return Math.acos((u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v))) * 180 / Math.PI; };
    const lineDev = (P, A, B) => { const d = [B[0] - A[0], B[1] - A[1]], v = [P[0] - A[0], P[1] - A[1]]; return Math.abs(v[0] * d[1] - v[1] * d[0]) / Math.hypot(...d); };
    for (const l of [0, 1, 2]) {
      const S = solved('chaturanga', l), J = S.J;
      const chestZ = Math.max(...S.prims.filter((p) => p.id === 'chest' && p.pts).flatMap((p) => p.pts.map((q) => q[2] + q[3])));
      ok(Math.abs(J.elbowR[2]) <= chestZ && Math.abs(J.elbowL[2]) <= chestZ, `chaturanga L${l}: elbows hug the ribs (|elbow z| ${Math.abs(J.elbowR[2]).toFixed(1)} <= chest edge ${chestZ.toFixed(1)})`);
      const ea = ang(J.shoulderR, J.elbowR, J.wristR);
      ok(l === 1 ? ea > 85 && ea < 115 : Math.abs(ea - 90) <= 4, `chaturanga L${l}: elbow angle ${ea.toFixed(1)} deg`);
      ok(J.shoulderR[1] >= J.elbowR[1] - 0.2, `chaturanga L${l}: shoulders no lower than the elbows (shoulder y ${J.shoulderR[1].toFixed(1)}, elbow y ${J.elbowR[1].toFixed(1)})`);
      const low = l === 0 ? J.kneeR : J.ankleR, dev = lineDev(J.pelvis, low, J.shoulderR);
      ok(dev <= 3, `chaturanga L${l}: ${l === 0 ? 'knee' : 'ankle'}-hip-shoulder in one straight line (hip ${dev.toFixed(1)} cm off the line)`);
      const c = contacts(S); ok(c.handR && c.handL, `chaturanga L${l}: hands on the floor`);
    }
    ok(Math.min(...solved('chaturanga', 0).prims.filter((p) => p.id === 'shankR' || p.id === 'thighR').map((p) => primBox(p).lo)) <= 2.5, 'chaturanga L0: knees/thighs on the floor');
    ok(contacts(solved('chaturanga', 1)).footR && contacts(solved('chaturanga', 2)).footL, 'chaturanga L1/L2: toes on the floor');
  }
  // 2026-12-07: sun-salutation-a sequence. The audit measured only the hold frame (mountain, identical at L1/L2); the flow itself is what differs.
  {
    const pose = get('sun-salutation-a'), seqs = [0, 1, 2].map((l) => poseFrames(pose, l).seq);
    const SJ = seqs.map((q) => q.map((s) => solve(s.frame)));
    const jd2 = (A, B) => { let s = 0, n = 0; for (const k of Object.keys(A)) { const a = A[k], b = B[k]; s += (a[0] - A.pelvis[0] - (b[0] - B.pelvis[0])) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - A.pelvis[2] - (b[2] - B.pelvis[2])) ** 2; n++; } return Math.sqrt(s / n); };
    for (let l = 0; l < 3; l++) SJ[l].forEach((S, i) => {
      const nm = `sun-salutation-a L${l} step ${i} ${seqs[l][i].name}`;
      const lo = Math.min(...S.prims.map((p) => primBox(p).lo));
      ok(Math.abs(lo) <= 0.5, `${nm}: lowest point on the floor (${lo.toFixed(2)})`);
      const ip = interpen(S.J).filter((x) => x.depth > 1);
      ok(ip.length === 0, `${nm}: no limb overlap deeper than 1 cm${ip.length ? ' ' + ip.map((x) => x.pair + '-' + x.depth).join(',') : ''}`);
      const c = contacts(S), nme = seqs[l][i].name;
      if (/^(fold|fold-return|step-back|downward-dog)$/.test(nme) && !(l === 2 && /^fold/.test(nme))) ok(c.handR && c.handL, `${nm}: hands planted`);
      if (/^(mountain|arms-up|fold|fold-return|half-lift|step-forward-half-lift|step-through-half-lift|rise-arms-up|hands-to-heart)$/.test(nme)) ok(c.footR && c.footL, `${nm}: both feet flat on the floor`);
    });
    const mean = (a, b) => SJ[a].reduce((s, S, i) => s + jd2(S.J, SJ[b][i].J), 0) / SJ[a].length, mx = (a, b) => Math.max(...SJ[a].map((S, i) => jd2(S.J, SJ[b][i].J)));
    ok(mean(0, 1) > 12 && mean(1, 2) > 6, `sun-salutation-a: sequences differ by level (mean joint distance L0-1 ${mean(0, 1).toFixed(1)}, L1-2 ${mean(1, 2).toFixed(1)})`);
    ok(mx(1, 2) > 20, `sun-salutation-a: L1 vs L2 largest step difference ${mx(1, 2).toFixed(1)} (full plank, step-through, deeper fold)`);
    const J2 = (l, n) => SJ[l][seqs[l].findIndex((s) => s.name === n)].J;
    ok(J2(2, 'full-plank').ankleR[1] > J2(1, 'knees-plank').ankleR[1] + 10, 'sun-salutation-a: L2 plank has the legs lifted, L1 plank is on the knees');
  }
  // 2026-12-09: plank L2 lifts one leg clearly (text: "lift one leg behind you"), bridge shoulders/head on the floor, vertical shins, hips rise per level
  {
    const pl = [0, 1, 2].map((l) => solved('plank', l)), lowOf = (S, ids) => Math.min(...S.prims.filter((p) => ids.includes(p.id)).map((p) => primBox(p).lo));
    ok(lowOf(pl[0], ['shankR', 'thighR']) <= 2.5 && contacts(pl[0]).handR && contacts(pl[0]).handL, 'plank L0: knees and hands on the floor');
    for (const l of [1, 2]) {
      const J = pl[l].J, c = contacts(pl[l]);
      const sh = J.shoulderR, an = J.ankleR, t = (J.pelvis[0] - sh[0]) / (an[0] - sh[0]), dev = Math.abs(sh[1] + t * (an[1] - sh[1]) - J.pelvis[1]);
      ok(dev <= 3, `plank L${l}: shoulder-hip-ankle in one straight line (hip ${dev.toFixed(1)} cm off the line)`);
      ok(c.handR && c.handL && c.footR, `plank L${l}: both hands and the standing toes on the floor`);
    }
    ok(contacts(pl[1]).footL && !contacts(pl[2]).footL, 'plank: L1 both toes down, L2 left foot off the floor');
    const Jb = pl[1].J, Jc = pl[2].J;
    ok(Jc.ankleL[1] - Jb.ankleL[1] >= 25 && Jc.ankleL[1] >= Jc.pelvis[1] + 3, `plank L2: lifted foot ${f1([Jc.ankleL[1] - Jb.ankleL[1]])} cm above its L1 height, at or above hip height`);
    const legStraight = Math.abs(fr('plank', 2).kneeL[2]) <= 3; ok(legStraight, 'plank L2: the lifted leg stays straight');
    ok(rms(pl[1].J, pl[2].J) >= 8, `plank: L1 and L2 clearly different (rms ${rms(pl[1].J, pl[2].J).toFixed(1)} >= 8)`);
    const br = [0, 1, 2].map((l) => solved('bridge', l));
    br.forEach((S, l) => {
      const J = S.J, c = contacts(S);
      ok(c.handR && c.handL && c.footR && c.footL, `bridge L${l}: palms and both feet on the floor`);
      ok(Math.abs(J.kneeR[0] - J.ankleR[0]) / (J.kneeR[1] - J.ankleR[1]) <= 0.07, `bridge L${l}: shins vertical (knee ${f1([J.kneeR[0] - J.ankleR[0]])} cm from over the ankle)`);
      ok(Math.abs(J.ankleR[2] - J.hipR[2]) <= 3 && J.hipR[2] - J.hipL[2] > 15, `bridge L${l}: feet hip-width, under the hip joints`);
      ok(lowOf(S, ['trap']) <= 2.5 && lowOf(S, ['chest']) <= 2.5, `bridge L${l}: upper back and shoulders rest on the floor (${lowOf(S, ['trap']).toFixed(1)} cm)`);
      ok(lowOf(S, ['h_hair', 'h_bun', 'h_head']) <= 1.5, `bridge L${l}: head on the floor`);
      const ip = interpen(J).filter((x) => x.depth > 1); ok(ip.length === 0, `bridge L${l}: no limb overlap deeper than 1 cm`);
    });
    ok(br[1].J.pelvis[1] > br[0].J.pelvis[1] + 6 && br[2].J.pelvis[1] > br[1].J.pelvis[1] + 6, `bridge: hips rise at each level (${f1(br.map((S) => S.J.pelvis[1]))} cm)`);
  }
  // 2026-12-05: the "+10 s" button keeps its sign left of the digits in RTL (bdi dir=ltr around the number)
  ok(/el\('bdi', \{ dir: 'ltr' \}, '\+10'\)/.test(readFileSync(new URL('../js/player.js', import.meta.url), 'utf8')), 'player: "+10" is wrapped in <bdi dir=ltr> so RTL does not flip the sign');
  // 2026-12-10 chair: knees over the ankles (not past the toes), flat feet, forward lean 30-45 deg at L1/L2 with a long spine, levels differ in depth and arms
  { const S = [0, 1, 2].map((l) => solved('chair', l)), J = S.map((x) => x.J);
    const lean = J.map((j) => Math.atan2(j.shoulderR[0] - j.hipR[0], j.shoulderR[1] - j.hipR[1]) * 180 / Math.PI);
    const armV = J.map((j) => Math.atan2(j.wristR[0] - j.shoulderR[0], j.wristR[1] - j.shoulderR[1]) * 180 / Math.PI);
    for (const l of [0, 1, 2]) {
      const j = J[l], kx = j.kneeR[0] - j.ankleR[0];
      ok(kx >= -2 && kx <= 10 && j.kneeR[0] < j.toeR[0] - 8, `chair L${l}: knee over the ankle, behind the toes (knee ${kx.toFixed(1)} cm ahead of ankle, ${(j.toeR[0] - j.kneeR[0]).toFixed(1)} cm behind toe)`);
      ok(j.heelR[1] <= 4.5 && j.toeR[1] <= 4.5 && Math.abs(j.heelR[1] - j.toeR[1]) < 1.5, `chair L${l}: feet flat, heel and toe on the floor (heel y ${j.heelR[1].toFixed(1)}, toe y ${j.toeR[1].toFixed(1)})`);
      ok(j.hipR[0] < j.ankleR[0] - 15, `chair L${l}: hips sit back behind the heels (${(j.ankleR[0] - j.hipR[0]).toFixed(1)} cm)`);
      ok(interpen(j).filter((x) => x.depth > 1).length === 0, `chair L${l}: no limb overlap deeper than 1 cm`);
      const sp = bend(fr('chair', l)) - fr('chair', l).pelvis.rot[2]; ok(Math.abs(sp) <= 6, `chair L${l}: spine stays long (no spine bend beyond ${sp.toFixed(1)} deg)`);
    }
    ok(lean[1] >= 30 && lean[1] <= 45 && lean[2] >= 33 && lean[2] <= 45, `chair: torso leans forward 30-45 deg at L1/L2 (${f1(lean)})`);
    ok(lean[0] >= 15 && lean[0] < lean[1], `chair L0: shallower lean than L1 (${f1(lean)})`);
    ok(J[0].hipR[1] > J[1].hipR[1] + 8 && J[1].hipR[1] > J[2].hipR[1] + 10, `chair: hips lower at each level (${f1(J.map((j) => j.hipR[1]))} cm)`);
    ok(J[0].wristR[1] < J[0].shoulderR[1] + 5 && J[1].wristR[1] > J[1].shoulderR[1] + 40 && J[2].wristR[1] > J[2].shoulderR[1] + 40, 'chair: L0 arms forward, L1/L2 arms overhead');
    ok(armV[1] <= 40 && armV[2] <= 40 && Math.abs(armV[1] - lean[1]) <= 12 && Math.abs(armV[2] - lean[2]) <= 12, `chair L1/L2: arms in line with the torso (arm ${f1(armV)} vs lean ${f1(lean)})`);
    const d = (A, B) => Math.sqrt(Object.keys(A).reduce((a, k) => a + (A[k][0] - A.pelvis[0] - B[k][0] + B.pelvis[0]) ** 2 + (A[k][1] - B[k][1]) ** 2 + (A[k][2] - B[k][2]) ** 2, 0) / Object.keys(A).length);
    ok(d(J[1], J[2]) >= 12 && d(J[0], J[1]) >= 12, `chair: levels clearly distinct (rms ${d(J[0], J[1]).toFixed(1)}, ${d(J[1], J[2]).toFixed(1)} >= 12)`); }

  // 2026-12-11: child and downward-dog levels differ the way the level text says, contacts pinned within 1.5 cm
  const lowOf = (S, ids) => Math.min(...S.prims.filter((p) => ids.includes(p.id)).map((p) => primBox(p).lo));
  const highOf = (S, ids) => Math.max(...S.prims.filter((p) => ids.includes(p.id)).map((p) => primBox(p).hi));
  const PALMS = ['palmR', 'fingR', 'thumbR', 'palmL', 'fingL', 'thumbL'], FEET = ['footR', 'toesR', 'footL', 'toesL'];
  const ch = [0, 1, 2].map((l) => solved('child', l)), dg = [0, 1, 2].map((l) => solved('downward-dog', l));
  for (const [id, Ss] of [['child', ch], ['downward-dog', dg]]) {
    for (const l of [0, 1, 2]) {
      const S = Ss[l];
      ok(lowOf(S, FEET) <= 1.5, `${id} L${l}: feet on the floor (lowest foot point ${lowOf(S, FEET).toFixed(2)} cm <= 1.5)`);
      ok(lowOf(S, PALMS) <= 1.5, `${id} L${l}: palms on the floor (lowest palm point ${lowOf(S, PALMS).toFixed(2)} cm <= 1.5)`);
      const ip = interpen(S.J).filter((x) => x.depth > 1);
      ok(ip.length === 0, `${id} L${l}: no limb overlap deeper than 1 cm`);
    }
    for (const [a, b, min] of [[0, 1, 8], [1, 2, id === 'downward-dog' ? 9 : 15]]) { // dog L1 vs L2 differ by a straighter leg, heels down and a longer stance only
      const d = rms(Ss[a].J, Ss[b].J);
      ok(d >= min, `${id}: L${a} vs L${b} clearly distinct (${d.toFixed(1)} >= ${min})`);
    }
  }
  // child: L1 forehead rests on the stacked hands under it, elbows bent; L2 arms straight and far forward, forehead on the mat
  const c1 = ch[1], c2 = ch[2];
  ok(lowOf(c1, ['h_head']) >= 3 && Math.abs(lowOf(c1, ['h_head']) - highOf(c1, ['palmR', 'palmL'])) <= 1.5, `child L1: forehead rests on the hands (head low ${lowOf(c1, ['h_head']).toFixed(1)} vs hand top ${highOf(c1, ['palmR', 'palmL']).toFixed(1)} cm)`);
  ok(Math.abs(c1.J.wristR[2]) < 18 && Math.abs(c1.J.wristR[0] - c1.J.head[0]) < 15, `child L1: hands under the head (wrist x ${(c1.J.wristR[0] - c1.J.head[0]).toFixed(1)} from head, z ${c1.J.wristR[2].toFixed(1)})`);
  ok(fr('child', 1).elbowR[2] > 25, `child L1: elbows bent (${fr('child', 1).elbowR[2].toFixed(1)} deg > 25)`);
  ok(lowOf(c2, ['h_head']) <= 1.5, `child L2: forehead on the mat (${lowOf(c2, ['h_head']).toFixed(2)} cm <= 1.5)`);
  ok(fr('child', 2).elbowR[2] <= 5 && c2.J.wristR[0] - c2.J.head[0] > 35, `child L2: arms straight, reaching far forward (elbow ${fr('child', 2).elbowR[2]} deg, wrist ${(c2.J.wristR[0] - c2.J.head[0]).toFixed(1)} cm past the head)`);
  ok(c2.J.wristR[0] - c1.J.wristR[0] > 25, `child: L2 hands reach farther than L1 (${(c2.J.wristR[0] - c1.J.wristR[0]).toFixed(1)} cm > 25)`);
  // downward dog: bent knees + heels high (L0), nearly straight (L1), straight with heels toward the floor (L2); hips high in L1
  const knee = [0, 1, 2].map((l) => fr('downward-dog', l).kneeR[2]), heel = dg.map((S) => S.J.heelR[1] - lowOf(S, FEET));
  ok(knee[0] > 25 && knee[1] > 5 && knee[1] < 20 && knee[2] <= 3, `downward-dog: knee flexion 32 / 10 / 0 per level (${f1(knee)})`);
  ok(heel[0] > heel[1] + 5 && heel[1] > heel[2] + 4, `downward-dog: heels come down at each level (heel joint height ${f1(heel)} cm)`);
  ok(heel[2] <= 4, `downward-dog L2: heel reaches toward the floor (${heel[2].toFixed(1)} cm <= 4)`);
  ok(heel[0] >= 12, `downward-dog L0: heels clearly off the floor (${heel[0].toFixed(1)} cm >= 12)`);
  ok(dg[1].J.hipR[1] > dg[0].J.hipR[1] + 3 && dg[1].J.hipR[1] > dg[2].J.hipR[1] + 3, `downward-dog L1: hips highest (${f1(dg.map((S) => S.J.hipR[1]))} cm)`);
  // 2026-12-12: downward dog stance (hands to feet along the floor) is about a plank long, not a forward fold
  { const reach = (S) => Math.abs(S.J.wristR[0] - S.J.ankleR[0]), pl = reach(solved('plank', 0)), st = dg.map(reach);
    ok(st[0] >= 0.85 * pl && st[1] >= 0.85 * pl && st[2] >= 0.95 * pl, `downward-dog: hands-to-feet ${f1(st)} cm vs plank ${pl.toFixed(1)} cm (>= 85% / 85% / 95%)`);
    ok(st.every((v) => v <= 1.15 * pl), `downward-dog: stance not longer than 115% of the plank (${f1(st)} <= ${(1.15 * pl).toFixed(1)} cm)`);
    ok(dg.every((S) => S.J.ankleR[0] < S.J.pelvis[0] - 20 && S.J.hipR[1] > S.J.shoulderR[1] + 25), `downward-dog: inverted V, feet behind the hips and hips the apex (ankle x ${f1(dg.map((S) => S.J.ankleR[0] - S.J.pelvis[0]))}, hip over shoulder ${f1(dg.map((S) => S.J.hipR[1] - S.J.shoulderR[1]))} cm)`); }
  // 2026-12-12: warrior-3 L2 text says "heel no higher than the pelvis, arms forward beside the ears"; L1 body parallel
  { const w3 = [0, 1, 2].map((l) => solved('warrior-3', l).J);
    ok(w3[2].heelL[1] <= w3[2].pelvis[1] + 0.5, `warrior-3 L2: lifted heel no higher than the pelvis (heel ${w3[2].heelL[1].toFixed(1)} vs pelvis ${w3[2].pelvis[1].toFixed(1)} cm)`);
    ok(Math.abs(w3[1].head[1] - w3[1].pelvis[1]) <= 4 && Math.abs(w3[2].head[1] - w3[2].pelvis[1]) <= 4, `warrior-3 L1/L2: torso parallel to the floor (head vs pelvis height ${(w3[1].head[1] - w3[1].pelvis[1]).toFixed(1)}, ${(w3[2].head[1] - w3[2].pelvis[1]).toFixed(1)} cm, within 4)`);
    ok(w3[2].heelL[1] >= w3[2].pelvis[1] - 15, `warrior-3 L2: back leg still lifted level with the body (heel ${w3[2].heelL[1].toFixed(1)} >= pelvis - 15)`); }
  // cow: clear arch with the head lifting, contacts kept (tabletop hands, knees and feet planted)
  const cw = [0, 1, 2].map((l) => solved('cow', l));
  const sagOf = (S) => { const w = S.prims.find((q) => q.id === 'waist').pts, a = w[2], b = w[4], J = S.J, h = J.pelvis, sh = J.shoulderR; const ln = (X) => h[1] + (X - h[0]) * (sh[1] - h[1]) / (sh[0] - h[0]); return ((ln(a[0]) - a[1]) + (ln(b[0]) - b[1])) / 2; };
  const sag = cw.map(sagOf);
  ok(sag[0] >= 4 && sag[1] >= 6.5 && sag[2] >= 9 && sag[1] > sag[0] + 1.5 && sag[2] > sag[1] + 1.5, `cow: belly sags below the hip-shoulder line, more at each level (${f1(sag)} cm; >= 4 / 6.5 / 9)`);
  ok(cw.every((S) => lowOf(S, PALMS) <= 1.5 && lowOf(S, FEET) <= 1.5), `cow: palms and feet planted at every level (palm ${f1(cw.map((S) => lowOf(S, PALMS)))}, foot ${f1(cw.map((S) => lowOf(S, FEET)))} cm)`);
  // qg-dragon: both feet stay planted along the whole loop (drift and sole lift)
  for (const l of [0, 1, 2]) {
    const fr0 = poseFrames(get('qg-dragon'), l).seq.map((q) => q.frame), n = fr0.length, sols = [];
    for (let k = 0; k < 240; k++) { const u = (k / 240) * n, i = Math.floor(u); sols.push(solve(splineFrames(fr0, i, u - i))); }
    const drift = Math.max(...sols.flatMap((S) => ['R', 'L'].map((s) => Math.hypot(S.J['ankle' + s][0] - sols[0].J['ankle' + s][0], S.J['ankle' + s][2] - sols[0].J['ankle' + s][2]))));
    const lift = Math.max(...sols.flatMap((S) => ['R', 'L'].map((s) => lowOf(S, ['foot' + s, 'toes' + s]))));
    ok(drift <= 0.5 && lift <= 1.0, `qg-dragon L${l}: feet planted along the loop (drift ${drift.toFixed(2)} cm <= 0.5, sole lift ${lift.toFixed(2)} cm <= 1.0)`);
  }

  // 2026-12-13 revolved-chair: arms clear of the torso, feet planted, knees bent and together, elbow hooked outside the thigh at L1/L2, twist and depth grow per level
  {
    const FOOTS = ['footR', 'toesR', 'footL', 'toesL'];
    const rc = [0, 1, 2].map((l) => solved('revolved-chair', l)), rf = [0, 1, 2].map((l) => fr('revolved-chair', l));
    for (const l of [0, 1, 2]) {
      const ip = interpen(rc[l].J).filter((x) => x.depth > 1);
      ok(ip.length === 0, `revolved-chair L${l}: no limb/torso overlap deeper than 1 cm${ip.length ? ' ' + ip.map((x) => x.pair + '-' + x.depth).join(',') : ''}`);
      const c = contacts(rc[l]);
      ok(c.footR && c.footL, `revolved-chair L${l}: both feet on the floor (lowest foot point ${Math.min(...rc[l].prims.filter((q) => FOOTS.includes(q.id)).map((q) => primBox(q).lo)).toFixed(2)} cm)`);
      const J = rc[l].J, kneeAng = 180 - rf[l].kneeR[2];
      ok(rf[l].kneeR[2] >= 40 && Math.abs(J.kneeR[2] - J.kneeL[2]) <= 20, `revolved-chair L${l}: knees bent (${rf[l].kneeR[2]} deg flexion) and together (knee gap ${Math.abs(J.kneeR[2] - J.kneeL[2]).toFixed(1)} cm <= 20)`);
    }
    const hook = [0, 1, 2].map((l) => rc[l].J.elbowL[2] - rc[l].J.kneeR[2]);
    ok(hook[1] >= 5 && hook[2] >= 9 && hook[2] > hook[0] + 3, `revolved-chair: elbow hooks outside the opposite thigh at L1 and L2 (elbow-knee z ${f1(hook)} cm; >= 5 / 9)`);
    const depthY = [0, 1, 2].map((l) => rc[l].J.pelvis[1]), twist = [0, 1, 2].map((l) => rf[l].spine3[1]);
    ok(depthY[1] < depthY[0] - 8 && depthY[2] < depthY[1] - 8, `revolved-chair: chair gets deeper per level (pelvis height ${f1(depthY)} cm)`);
    ok(twist[1] < twist[0] - 4 && twist[2] < twist[1] - 2 && rc.every((S) => Math.abs(S.J.shoulderL[0] - S.J.shoulderR[0]) >= 15), `revolved-chair: twist visible and grows per level (spine3 yaw ${f1(twist)}, shoulder line x-spread >= 15 cm)`);
    ok(rms(rc[1].J, rc[2].J) >= 6 && rms(rc[0].J, rc[1].J) >= 8, `revolved-chair: levels distinct (${rms(rc[0].J, rc[1].J).toFixed(1)}, ${rms(rc[1].J, rc[2].J).toFixed(1)})`);
  }

  // 2026-12-13 prayer hands at L2 (mountain, easy-seat): elbows out to the sides (they sat behind the spine), forearms clear of the torso, palms still together at the sternum
  for (const id of ['mountain', 'easy-seat']) {
    const S = solved(id, 2), J = S.J, ip = interpen(J).filter((x) => x.depth > 1);
    ok(ip.length === 0, `${id} L2: prayer forearms clear of the torso (no overlap deeper than 1 cm)${ip.length ? ' ' + ip.map((x) => x.pair + '-' + x.depth).join(',') : ''}`);
    ok(Math.abs(J.elbowR[2]) >= 15 && Math.abs(J.elbowL[2]) >= 15 && J.elbowR[0] > J.spine3[0] - 6, `${id} L2: elbows flare out to the sides (z ${J.elbowR[2].toFixed(1)}, ${J.elbowL[2].toFixed(1)}; x ${J.elbowR[0].toFixed(1)} vs spine ${J.spine3[0].toFixed(1)})`);
    ok(Math.hypot(...[0, 1, 2].map((a) => J.fingersR[a] - J.fingersL[a])) <= 6 && J.fingersR[1] > J.spine3[1] - 12, `${id} L2: palms together at the sternum (finger gap ${Math.hypot(...[0, 1, 2].map((a) => J.fingersR[a] - J.fingersL[a])).toFixed(1)} cm)`);
  }

  // 2026-12-14 seated-twist L1/L2: the planted bent-leg foot is OUTSIDE the straight thigh, no leg/leg or arm/leg overlap over 1 cm, back hand planted, arm hugs the knee
  {
    const segD = (p1, q1, p2, q2) => { // closest distance between two segments
      const sb = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const d1 = sb(q1, p1), d2 = sb(q2, p2), r = sb(p1, p2), a = dt(d1, d1), e = dt(d2, d2), f = dt(d2, r), c = dt(d1, r), b = dt(d1, d2), den = a * e - b * b;
      let s = den > 1e-9 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0, t = (b * s + f) / (e || 1);
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / (a || 1))); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / (a || 1))); }
      return Math.hypot(...[0, 1, 2].map((i) => (p1[i] + d1[i] * s) - (p2[i] + d2[i] * t)));
    };
    const low = (S, ids) => Math.min(...S.prims.filter((q) => ids.includes(q.id)).map((q) => primBox(q).lo));
    for (const l of [1, 2]) {
      const S = solved('seated-twist', l), J = S.J;
      const ip = interpen(J).filter((x) => x.depth > 1);
      ok(ip.length === 0, `seated-twist L${l}: no limb overlap deeper than 1 cm${ip.length ? ' ' + ip.map((x) => x.pair + '-' + x.depth).join(',') : ''}`);
      const dFoot = segD(J.ankleL, J.ankleL, J.hipR, J.kneeR), dAxes = segD(J.kneeL, J.ankleL, J.hipR, J.kneeR);
      ok(dFoot >= 14 && J.ankleL[2] > J.hipR[2] + 10 && dAxes >= 10, `seated-twist L${l}: bent foot planted outside the straight thigh (foot-thigh axis ${dFoot.toFixed(1)} cm >= 14, shank-thigh axes ${dAxes.toFixed(1)} cm >= 10; was 0.6)`);
      ok(low(S, ['footL', 'toesL']) <= 1 && low(S, ['palmL', 'fingL', 'thumbL']) <= 1, `seated-twist L${l}: bent foot and back hand on the floor (${low(S, ['footL', 'toesL']).toFixed(2)}, ${low(S, ['palmL', 'fingL', 'thumbL']).toFixed(2)} cm)`);
      ok(J.kneeL[1] >= 35 && J.pelvis[1] < 14, `seated-twist L${l}: raised knee ${J.kneeL[1].toFixed(1)} cm up, sit bones down (pelvis ${J.pelvis[1].toFixed(1)})`);
      ok(Math.hypot(...[0, 1, 2].map((a) => J.wristR[a] - J.kneeL[a])) <= 12, `seated-twist L${l}: right hand at the knee, hugging it (${Math.hypot(...[0, 1, 2].map((a) => J.wristR[a] - J.kneeL[a])).toFixed(1)} cm <= 12)`);
    }
  }

  // 2026-12-14 revolved-chair: L0 chair deeper (pelvis about 85 cm, was 91.9), head continues the spine (ears level, crown near vertical, face to the chest's facing direction)
  {
    const rc = [0, 1, 2].map((l) => solved('revolved-chair', l));
    ok(rc[0].J.pelvis[1] <= 86, `revolved-chair L0: deeper chair (pelvis height ${rc[0].J.pelvis[1].toFixed(1)} cm <= 86, was 91.9)`);
    const dg = (r) => r * 180 / Math.PI;
    for (const l of [0, 1, 2]) {
      const S = rc[l], J = S.J, F = S.head.F, ear = app(F, [0, 0, 1]), up = app(F, [0, 1, 0]), fw = app(F, [1, 0, 0]);
      const roll = dg(Math.asin(ear[1])), tilt = dg(Math.acos(Math.min(1, up[1])));
      const sh = [J.shoulderL[0] - J.shoulderR[0], J.shoulderL[2] - J.shoulderR[2]], yawC = dg(Math.atan2(sh[0], -sh[1])), yawH = dg(Math.atan2(fw[2], fw[0]));
      const dy = ((yawH - yawC + 540) % 360) - 180;
      ok(Math.abs(roll) <= 5 && tilt <= 12 && Math.abs(dy) <= 12, `revolved-chair L${l}: head continues the twist, no sideways tilt (ear roll ${roll.toFixed(1)} deg <= 5, crown ${tilt.toFixed(1)} deg from vertical <= 12, face vs chest yaw ${dy.toFixed(1)} deg <= 12)`);
    }
  }

  // 2026-12-16 mountain: L0 text "soft knees" must show (knees visibly bent forward), L1 "tall, steady" stays straight; feet planted at all levels
  {
    const mt = [0, 1, 2].map((l) => solved('mountain', l));
    const kneeFwd = (S) => S.J.kneeR[0] - (S.J.hipR[0] + S.J.ankleR[0]) / 2; // knee ahead of the hip-ankle line (cm)
    const kf = mt.map(kneeFwd);
    ok(kf[0] >= 5 && Math.abs(kf[1]) <= 2, `mountain: L0 soft knees show (knee ${kf[0].toFixed(1)} cm ahead of the hip-ankle line >= 5), L1 straight (${kf[1].toFixed(1)})`);
    ok(mt[1].J.pelvis[1] - mt[0].J.pelvis[1] >= 1.5, `mountain: L0 pelvis lower than L1 (${mt[0].J.pelvis[1].toFixed(1)} vs ${mt[1].J.pelvis[1].toFixed(1)} cm)`);
    for (const l of [0, 1]) { const c = contacts(mt[l]); ok(c.footR && c.footL, `mountain L${l}: both feet on the floor`); }
    const d01 = rms(mt[0].J, mt[1].J); ok(d01 >= 3.5, `mountain: L0 vs L1 distinct (${d01.toFixed(1)} >= 3.5, was 2.0)`);
    ok(interpen(mt[0].J).filter((x) => x.depth > 1).length === 0, 'mountain L0: no limb overlap');
  }
}
