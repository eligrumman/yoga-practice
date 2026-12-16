// Narrator tests: the queue never stalls on a failed / missing / hanging clip, one unlocked audio element is reused,
// autoplay rejection shows the tap-to-resume state instead of going silent, and every Hebrew id any plan can request has audio.
import { existsSync, statSync } from 'node:fs';
import { collectHeIds, checkDisk, manifestSet } from '../tools/audio-coverage.mjs';

// ---- fakes (no DOM): an Audio whose behaviour per file is scripted
let constructed = 0;
const behaviour = {}; // id -> 'ok' | 'error' | 'hang' | 'deny' (NotAllowedError until unlocked by a tap) | 'abort'
let tapped = false, FAKE_STARTED = [], FAKE_ENDED = [];
class FakeAudio {
  constructor() { constructed++; this.paused = true; this.ended = false; this.duration = 0.05; this._src = ''; this.volume = 1; }
  get src() { return this._src; }
  set src(v) { this._src = v; this.ended = false; if (this._pend) { const r = this._pend; this._pend = null; r(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })); } }
  setAttribute() {}
  removeAttribute() {} load() {}
  pause() { this.paused = true; }
  id() { return (this._src.match(/\/([^/]+)\.mp3$/) || [])[1] || (this._src.startsWith('data:') ? '__silence' : ''); }
  play() {
    const id = this.id(), b = behaviour[id] || 'ok';
    if (id === '__silence') { this.paused = false; return Promise.resolve(); }
    if (b === 'deny' && !tapped) return Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
    if (b === 'error') { setTimeout(() => this.onerror?.(), 1); return Promise.resolve(); }
    if (b === 'hang') return new Promise(() => {});
    if (b === 'abort-once' && !this._abortedOnce?.[id]) { (this._abortedOnce ||= {})[id] = true; return Promise.reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })); }
    if (b === 'abort-always') return Promise.reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }));
    if (b === 'slow-load') return new Promise((_, rej) => { this._pend = rej; });   // play() pending while the file loads; rejects AbortError when src changes (WebKit)
    this.paused = false;
    if (b === 'near-end' || b === 'mid' || b === 'long') { this.duration = b === 'long' ? 10 : 3; this.currentTime = b === 'near-end' ? 2.4 : b === 'long' ? 2 : 0.5; (FAKE_STARTED ||= []).push(id); setTimeout(() => { this.onplaying?.(); }, 1); setTimeout(() => { if (this._src.includes(id)) { this.paused = true; this.ended = true; (FAKE_ENDED ||= []).push(id); this.onpause?.(); this.onended?.(); } }, 120); return Promise.resolve(); }
    setTimeout(() => { this.onplaying?.(); }, 1);
    setTimeout(() => { this.paused = true; this.ended = true; this.onpause?.(); this.onended?.(); }, 6);
    return Promise.resolve();
  }
}
const FAKES = { window: globalThis, Audio: FakeAudio, SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } },
  speechSynthesis: { getVoices: () => [], addEventListener() {}, cancel() {}, pause() {}, resume() {}, speak(u) { setTimeout(() => u.onend?.(), 1); } } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const IDS = ['session.intro.arrive', 'session.intro.breath', 'session.intro.safety', 'session.intro.start'];
let Narrator;
const mk = () => { const n = new Narrator(); n.lang = 'he'; n.manifest = new Set(IDS.map((i) => `he/${i}`)); n.manifestLoaded = true; n.startTimeout = 80; n.endSlack = 80; return n; };
const until = async (fn, ms = 6000) => { const t = Date.now(); while (!fn() && Date.now() - t < ms) await sleep(10); return fn(); };

export default async function (ok) {
  const saved = {}; for (const k of Object.keys(FAKES)) { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: FAKES[k], configurable: true, writable: true }); }
  ({ Narrator } = await import('../js/narrator.js'));
  try { await body(ok); } finally { for (const k of Object.keys(FAKES)) { if (saved[k]) Object.defineProperty(globalThis, k, saved[k]); else delete globalThis[k]; } }
}
async function body(ok) {
  // 1. happy path: every clip plays in order on ONE audio element
  {
    const n = mk(); for (const k of Object.keys(behaviour)) delete behaviour[k]; tapped = false;
    const before = constructed;
    n.say(IDS); await until(() => n.spoken.length === 4 && !n.busy && !n.queue.length, 3000); await sleep(30);
    ok(JSON.stringify(n.spoken.map((s) => s.id)) === JSON.stringify(IDS), 'narrator: all four clips requested in order');
    ok(n.spoken.every((s) => s.via === 'mp3'), 'narrator: all four played as mp3');
    ok(constructed - before === 2, `narrator: one shared clip element + one keep-alive bed element for all clips (constructed ${constructed - before})`);
    ok(n.failed.length === 0, 'narrator: no skipped clips on the happy path');
  }
  // 2. a clip that errors (404 / decode) does not stop the queue
  {
    const n = mk(); for (const k of Object.keys(behaviour)) delete behaviour[k]; behaviour['session.intro.breath'] = 'error';
    n.say(IDS); await until(() => n.spoken.filter((s) => s.via === 'mp3').length === 4 && !n.busy, 5000); await sleep(30);
    ok(n.spoken.filter((s) => s.via === 'mp3').map((s) => s.id).join() === IDS.join(), 'narrator: after an errored clip the later clips still play');
    ok(n.failed.some((f) => f.id === 'session.intro.breath' && f.reason === 'error'), 'narrator: the errored clip is logged as skipped');
  }
  // 3. a clip that never starts or never ends is dropped by the watchdog
  {
    const n = mk(); for (const k of Object.keys(behaviour)) delete behaviour[k]; behaviour['session.intro.arrive'] = 'hang';
    n.say(IDS); await until(() => n.spoken.filter((s) => s.via === 'mp3').length === 4 && !n.busy, 6000); await sleep(30);
    ok(n.spoken.filter((s) => s.via === 'mp3').length === 4, 'narrator: a hanging first clip does not stall the queue');
    ok(n.failed.some((f) => f.id === 'session.intro.arrive' && f.reason === 'load-timeout'), 'narrator: hanging clip reported as load-timeout');
  }
  // 4. an id that is in the plan but not in the manifest is skipped over (device voice / captions), the queue continues
  {
    const n = mk(); n.manifest = new Set(['he/session.intro.arrive', 'he/session.intro.safety']); for (const k of Object.keys(behaviour)) delete behaviour[k];
    n.say(IDS); await until(() => n.spoken.length >= 4 && !n.busy, 5000); await sleep(30);
    ok(n.spoken.map((s) => s.id).join() === IDS.join(), 'narrator: ids missing from the manifest do not stop the queue');
    ok(n.spoken.filter((s) => s.via === 'tts').length === 2 && n.spoken.filter((s) => s.via === 'mp3').length === 2, 'narrator: missing ids use the device voice, the rest play as mp3');
  }
  // 5. autoplay rejection: tap-to-resume state, captions keep moving, a tap restores sound, queue never stalls
  {
    const n = mk(); for (const k of Object.keys(behaviour)) delete behaviour[k]; behaviour['session.intro.breath'] = 'deny'; tapped = false; n.captionScale = 20;
    const flags = []; n.onBlocked = (b) => flags.push(b);
    n.say(IDS);
    ok(await until(() => flags.includes(true), 3000), 'narrator: a rejected play() raises the tap-to-resume state');
    ok(n.blocked === true, 'narrator: blocked flag is set while sound is refused');
    // the user taps: the gesture handler calls unlock() -> the pending clip is retried inside the gesture
    tapped = true; n.unlock();
    await until(() => n.spoken.length >= 4 && !n.busy, 6000); await sleep(40);
    ok(n.spoken.map((s) => s.id).join() === IDS.join(), 'narrator: after a blocked clip the queue continues with every later clip');
    ok(flags.at(-1) === false && n.blocked === false, 'narrator: tap-to-resume state clears once sound plays again');
    ok(n.spoken.filter((s) => s.via === 'mp3').length === 4, 'narrator: the blocked clip was retried and played after the tap');
  }
  // 6. blocked and never tapped: the queue still finishes (caption pace), nothing hangs
  {
    const n = mk(); for (const k of Object.keys(behaviour)) delete behaviour[k]; for (const i of IDS) behaviour[i] = 'deny'; tapped = false; n.captionScale = 0.1;
    n.say(IDS); const done = await until(() => n.spoken.length === 4 && !n.busy && !n.queue.length, 9000);
    ok(done, 'narrator: with sound blocked for every clip the queue still runs through (captions only)');
    ok(n.blocked === true, 'narrator: still showing tap-to-resume after four blocked clips');
  }
  // 7. cancel resolves the pending clip, a later say() works
  {
    const n = mk(); for (const k of Object.keys(behaviour)) delete behaviour[k]; behaviour['session.intro.arrive'] = 'hang'; n.startTimeout = 60000;
    n.say(IDS); await sleep(30); n.cancel(); delete behaviour['session.intro.arrive'];
    ok(!n.busy && n.queue.length === 0 && !n._cur, 'narrator: cancel frees the queue and the current clip');
    n.say(['session.intro.start']); await until(() => n.spoken.at(-1)?.id === 'session.intro.start' && !n.busy, 2000);
    ok(n.spoken.at(-1)?.id === 'session.intro.start', 'narrator: new say() after cancel plays');
  }
  // 8. unlock() runs the silent play on the shared element once, inside the gesture
  {
    const n = mk(); const before = constructed; n.unlock(); n.unlock();
    ok(n.unlocked === true && constructed - before === 2, 'narrator: unlock() creates and unlocks one shared clip element and starts the bed');
    ok(n.bed && n.bed.paused === false && n.bed.loop === true, 'narrator: the keep-alive bed is playing and looping after the first gesture');
  }

  // 9. continuous stream: the bed never pauses between clips; pause()/resume()/release() control it
  {
    const n = mk(); for (const k of Object.keys(behaviour)) delete behaviour[k]; tapped = false;
    let pausedSeen = 0, samples = 0; const iv = setInterval(() => { if (n.bed) { samples++; if (n.bed.paused) pausedSeen++; } }, 1);
    n.say(IDS); await until(() => n.spoken.length === 4 && !n.busy && !n.queue.length, 3000); await sleep(30);
    clearInterval(iv);
    ok(samples > 10 && pausedSeen === 0, `narrator: the bed element never paused between clips (${pausedSeen} paused of ${samples} samples)`);
    n.cancel(); ok(n.bed.paused === false, 'narrator: cancel() (skip) keeps the bed playing');
    n.pause(); ok(n.bed.paused === true, 'narrator: pause() pauses the bed');
    n.resume(); ok(n.bed.paused === false, 'narrator: resume() restarts the bed');
    n.release(); ok(n.bed.paused === true, 'narrator: release() stops the bed at the end of the session');
    n.startBed(); ok(n.bed.paused === false, 'narrator: startBed() (called when the page becomes visible again) restarts a bed the OS stopped');
    n.pause(); n.startBed(); ok(n.bed.paused === true, 'narrator: startBed() never restarts the bed while the session is paused');
    n.release();
    { const fresh = mk(); ok(fresh.bed === null, 'narrator: no bed element exists before the first gesture / clip'); }
  }

  // 10. AbortError races (webkit-iphone cold start, 2026-12-04/05/07/08)
  {
    // 10a. a clip whose play() is aborted from outside while it is still current is retried once and then plays (no 10 s watchdog wait)
    const n = mk(); for (const k of Object.keys(behaviour)) delete behaviour[k]; behaviour['session.intro.breath'] = 'abort-once'; n.startTimeout = 3000;
    const t0 = Date.now(); n.say(IDS); await until(() => n.spoken.length === 4 && !n.busy && !n.queue.length, 4000); await sleep(30);
    ok(n.failed.length === 0 && n.spoken.filter((s) => s.via === 'mp3').length === 4, 'narrator: an externally aborted play() is retried once and the clip plays (nothing skipped)');
    ok(Date.now() - t0 < 1500, `narrator: the abort retry does not wait for the load watchdog (${Date.now() - t0} ms)`);
    // 10b. aborted again after the retry: the clip is dropped quickly (device voice), the queue continues
    const m = mk(); for (const k of Object.keys(behaviour)) delete behaviour[k]; behaviour['session.intro.breath'] = 'abort-always'; m.startTimeout = 3000;
    const t1 = Date.now(); m.say(IDS); await until(() => m.spoken.length >= 4 && !m.busy && !m.queue.length, 4000); await sleep(30);
    ok(m.failed.some((f) => f.id === 'session.intro.breath' && f.reason === 'rejected') && Date.now() - t1 < 1500, `narrator: a clip aborted twice is skipped without waiting for the watchdog (${Date.now() - t1} ms)`);
    ok(m.spoken.filter((s) => s.via === 'tts').length === 1 && m.spoken.at(-1).id === 'session.intro.start', 'narrator: the aborted clip falls back to the device voice, the later clips still run');
    // 10c. flush while a clip is still loading (play() pending): its AbortError must not disturb the next clip
    const q = mk(); for (const k of Object.keys(behaviour)) delete behaviour[k]; behaviour['session.intro.arrive'] = 'slow-load';
    q.say(['session.intro.arrive']); await sleep(30);
    delete behaviour['session.intro.arrive'];
    q.say(['session.intro.breath', 'session.intro.safety'], { flush: true });
    await until(() => q.spoken.length === 3 && !q.busy && !q.queue.length, 3000); await sleep(40);
    ok(q.failed.length === 0 && q.spoken.map((s) => s.id).join() === ['session.intro.arrive', 'session.intro.breath', 'session.intro.safety'].join(), 'narrator: a flushed clip with a pending play() (AbortError) does not skip or stall the next clips');
    // 10d. a clip queued behind a playing one is not cut (soft flush in the player = say() without flush): order kept, each plays to its end
    const w = mk(); for (const k of Object.keys(behaviour)) delete behaviour[k];
    w.say(['session.intro.arrive']); await sleep(2); w.say(['session.intro.breath']);
    await until(() => w.spoken.length === 2 && !w.busy && !w.queue.length, 3000); await sleep(30);
    ok(w.spoken.map((s) => s.id).join() === 'session.intro.arrive,session.intro.breath' && w.failed.length === 0, 'narrator: say() without flush queues behind the clip being played');
  }
  // 11. grace flush: a clip within 1.5 s of its end is finished, a clip with more left is cut
  {
    for (const [mode, expectEnded] of [['near-end', true], ['mid', false]]) {
      const n = mk(); for (const k of Object.keys(behaviour)) delete behaviour[k]; behaviour['session.intro.arrive'] = mode; FAKE_STARTED = []; FAKE_ENDED = [];
      n.say(['session.intro.arrive']); await sleep(40);
      n.say(['session.intro.breath'], { flush: true, grace: 1.5 });
      await until(() => n.spoken.length === 2 && !n.busy && !n.queue.length, 3000); await sleep(200);
      ok(FAKE_ENDED.includes('session.intro.arrive') === expectEnded && n.spoken.at(-1).id === 'session.intro.breath', `narrator: flush with grace ${expectEnded ? 'lets a clip that is nearly done finish' : 'still cuts a clip with plenty left'}, then the new ids play`);
    }
  }
  // 11b. wide grace (player END_GRACE 6 s): a clip with 2.5 s left is finished, not cut mid-sentence
  {
    const n = mk(); for (const k of Object.keys(behaviour)) delete behaviour[k]; behaviour['session.intro.arrive'] = 'mid'; FAKE_STARTED = []; FAKE_ENDED = [];
    n.say(['session.intro.arrive']); await sleep(40);
    n.say(['session.intro.breath'], { flush: true, grace: 6 });
    await until(() => n.spoken.length === 2 && !n.busy && !n.queue.length, 3000); await sleep(200);
    ok(FAKE_ENDED.includes('session.intro.arrive') && n.spoken.at(-1).id === 'session.intro.breath', 'narrator: grace 6 lets a clip with 2.5 s left finish before the next announcement');
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../js/player.js', import.meta.url), 'utf8');
    ok(/const END_GRACE = 25;/.test(src) && /grace: END_GRACE/.test(src), 'player: end-of-hold announcement uses END_GRACE (25 s, longer than any clip)');
    const endHold = src.slice(src.indexOf("if (this.remain <= 0) {"), src.indexOf('waitForSide() {') + 400);
    ok(!/common\.(savasana_end|switch_sides)'\], \{ flush: true \}/.test(endHold) && !/common\.next[^\n]*\{ flush: true \}/.test(endHold), 'player: every end-of-hold flush (next, switch sides, savasana end) passes grace');
    // 11c. 2026-12-15 cow case: a modification clip with 8 s left at the hold end is finished (old END_GRACE 6 cut it)
    const m = mk(); for (const k of Object.keys(behaviour)) delete behaviour[k]; behaviour['session.intro.arrive'] = 'long'; FAKE_STARTED = []; FAKE_ENDED = [];
    m.say(['session.intro.arrive']); await sleep(40);
    m.say(['session.intro.breath'], { flush: true, grace: 25 });
    await until(() => m.spoken.length === 2 && !m.busy && !m.queue.length, 3000); await sleep(200);
    ok(FAKE_ENDED.includes('session.intro.arrive') && m.spoken.at(-1).id === 'session.intro.breath', 'narrator: a clip with 8 s left at the end of the hold (END_GRACE 25) is finished, then the next announcement plays');
    const m6 = mk(); for (const k of Object.keys(behaviour)) delete behaviour[k]; behaviour['session.intro.arrive'] = 'long'; FAKE_STARTED = []; FAKE_ENDED = [];
    m6.say(['session.intro.arrive']); await sleep(40);
    m6.say(['session.intro.breath'], { flush: true, grace: 6 });
    await until(() => m6.spoken.length === 2 && !m6.busy && !m6.queue.length, 3000); await sleep(200);
    ok(!FAKE_ENDED.includes('session.intro.arrive'), 'narrator: (regression witness) grace 6 would have cut the same 8 s-left clip');
    // 11d. 2026-12-16: pose B must not start (figure, name, timer) while pose A's clip that END_GRACE let finish is still speaking
    const { shouldHoldTransition, TRANS_WAIT_MAX } = await import('../js/sideswitch.js');
    ok(shouldHoldTransition({ busy: true, paused: false, waited: 0 }) && shouldHoldTransition({ busy: true, paused: false, waited: TRANS_WAIT_MAX - 0.5 }), 'player: transition end waits while the narrator is busy');
    ok(!shouldHoldTransition({ busy: false, paused: false, waited: 0 }) && !shouldHoldTransition({ busy: true, paused: true, waited: 0 }) && !shouldHoldTransition({ busy: true, paused: false, waited: TRANS_WAIT_MAX }), 'player: transition end does not wait when idle, paused, or after the cap');
    ok(TRANS_WAIT_MAX >= 20.9 - 5 && TRANS_WAIT_MAX <= 30, 'player: wait cap covers the longest clip minus the transition');
    ok(/shouldHoldTransition\(\{ busy: this\.nar\.busy/.test(src) && /this\.transWait = 0/.test(src), 'player: tick holds the transition end via shouldHoldTransition and resets the counter');
  }
  // the player must not flush the end-of-transition announcement ("next" + pose name) when the pose starts on its own
  {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../js/player.js', import.meta.url), 'utf8');
    ok(/beginSlot\(this\.idx \+ 1, false, true\)/.test(src) && /const keep = soft && !first && this\.nar\.busy/.test(src) && /this\.fireEvents\(0, !first && !keep\)/.test(src),
      'player: the pose that starts at the end of the transition does not cut the "next + name" announcement still playing');
  }

  // ---- id coverage: every Hebrew id any plan can request has a manifest entry, a file, and text
  const { ids, plans, poses } = await collectHeIds();
  const list = [...ids.keys()];
  ok(plans > 1900 && poses >= 40 && list.length > 600, `coverage: enumerated ${plans} plans / ${poses} poses / ${list.length} ids`);
  const r = checkDisk(list);
  ok(r.missingManifest.length === 0, `coverage: every requestable he id is in audio/manifest.json (missing: ${r.missingManifest.slice(0, 5).join(', ')})`);
  ok(r.missingFile.length === 0 && r.emptyFile.length === 0, `coverage: every requestable he id has a non-empty mp3 on disk (missing: ${r.missingFile.slice(0, 5).join(', ')})`);
  ok(r.noText.length === 0, `coverage: every requestable he id has Hebrew text (${r.noText.slice(0, 5).join(', ')})`);
  for (const must of ['session.intro.arrive', 'session.intro.breath', 'session.intro.breath2', 'session.intro.safety', 'session.intro.props', 'session.intro.intention', 'session.intro.intention2', 'session.intro.start', 'session.close.line', 'pose.savasana-side.intro', 'common.switch_sides', 'common.welcome'])
    ok(ids.has(must) && manifestSet().has(`he/${must}`), `coverage: ${must} is requested and recorded`);
  // the manifest has no entry without a file (a dangling entry would 404 on the live site)
  const dangling = [...manifestSet()].filter((m) => !existsSync(new URL(`../audio/${m}.mp3`, import.meta.url)) || statSync(new URL(`../audio/${m}.mp3`, import.meta.url)).size < 1000);
  ok(dangling.length === 0, `coverage: no manifest entry without a file (${dangling.slice(0, 5).join(', ')})`);
}
