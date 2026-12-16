// Guided player: timer, looping figure, narration schedule, next preview, finish screen.
import { Figure, Animator, renderStatic, viewToggle } from './figure.js';
import { slots, planSeconds, fmtTime } from './plan.js';
import { tr, poseOf, finishStats } from './i18n.js';
import { suggestNext, FEELS } from './checkin.js';
import { ALL_PRESETS } from '../data/plans-preset.js';
import { store, streak, countsForStreak } from './store.js';
import { NARR_LEVELS, slotPlan, introSeq, introSeconds, poseV2Ids, sessionIds, closingPlays } from './narration-plan.js';
import { segText } from '../data/narration.js';
import { LEVEL_LABELS } from '../data/poses.js';
import { transcriptFor } from './transcript.js';
import { music, MOODS, normMood } from './music.js';
import { shouldWaitForSide, shouldHoldTransition } from './sideswitch.js';
import { isSavasana } from './health.js';
// a narration clip that has STARTED playing when the hold ends is always finished (never cut mid-sentence), then 'next + name' follows; short holds plus cold clip loads
// (1-3 s per clip on a phone) push the last clip of a pose past the end of the hold. 25 s is longer than every clip (longest 20.8 s); clips not yet started are dropped.
// (2026-12-15: 6 s was too small, a slow load left 6+ s of a modification clip at the hold end and it was cut.)
const END_GRACE = 25;
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
};
const SVGNS = 'http://www.w3.org/2000/svg';
const ICON = { left: 'M15.4 5 8.4 12l7 7 1.6-1.6L11.6 12 17 6.6z', right: 'M8.6 5 7 6.6 12.4 12 7 17.4 8.6 19l7-7z', play: 'M8 5v14l11-7z', pause: 'M6.5 5h4v14h-4zm7 0h4v14h-4z' };

export class Player {
  constructor(root, { plan, narrator, lang, onExit, onFinish }) {
    this.root = root; this.plan = plan; this.nar = narrator; this.lang = lang; this.onExit = onExit; this.onFinish = onFinish;
    this.st = store.settings;
    this.mult = this.st.holdMult; this.trans = this.st.transition;
    this.list = slots(plan.items);
    this.idx = 0; this.phase = 'hold'; this.paused = false; this.done = false;
    this.holdTotal = 0; this.remain = 0; this.elapsedAll = 0; this.actualSec = 0; this.totalAll = planSeconds(plan.items, this.trans, this.mult);
    this.halfSaid = false; this.nextSaid = false; this.midSaid = false; this.t0 = 0; this.timer = 0;
    this.audioCtx = null; this.wake = null;
    this.events = []; this.evIdx = 0; this.announced = -1; this.closed = false; this.introLeft = 0; this.introT = 0; this.introSpent = 0;
    this.build();
  }
  T(k, sub) { return tr(k, this.lang, sub); }

  build() {
    const T = (k, s) => this.T(k, s);
    this.anim?.destroy();
    this.root.innerHTML = '';
    this.svg = document.createElementNS(SVGNS, 'svg');
    this.svg.setAttribute('class', 'fig big'); this.svg.setAttribute('role', 'img');
    this.fig = new Figure(this.svg); this.anim = new Animator(this.fig);
    const mk = (cls) => { const v = document.createElementNS(SVGNS, 'svg'); v.setAttribute('class', cls); v.setAttribute('aria-hidden', 'true'); return v; };
    this.nextBigSvg = mk('fig fs-nextbig-fig');
    this.elCount = el('span', { class: 'count', 'aria-live': 'off' }, '0:00');
    const R = 18, C = 2 * Math.PI * R;
    this.ringC = C;
    const circ = (attrs) => { const c = document.createElementNS(SVGNS, 'circle'); for (const [k, v] of Object.entries(attrs)) c.setAttribute(k, v); return c; };
    this.ringFg = circ({ class: 'ring-fg', cx: 22, cy: 22, r: R, 'stroke-dasharray': C, 'stroke-dashoffset': 0 });
    const ring = document.createElementNS(SVGNS, 'svg'); ring.setAttribute('viewBox', '0 0 44 44'); ring.setAttribute('class', 'ring'); ring.setAttribute('aria-hidden', 'true');
    ring.append(circ({ class: 'ring-bg', cx: 22, cy: 22, r: R }), this.ringFg);
    this.elName = el('h2', { class: 'p-name' });
    this.elSub = el('span', { class: 'p-sub' });
    this.elBarTxt = el('span', { class: 'bar-txt' });
    this.elSide = el('div', { class: 'fs-side', hidden: true });
    this.elLines = el('ol', { class: 'tx-lines', 'aria-label': T('transcript') });
    this.elCap = el('div', { class: 'caption fs-cap', 'aria-live': 'polite' });
    this.elNotice = el('div', { class: 'notice', hidden: true });
    this.btnResume = el('button', { class: 'btn primary tap-resume', 'data-act': 'tap-resume', type: 'button', hidden: !this.nar.blocked, onclick: () => this.nar.unlock() }, '🔊 ' + T('tapResume'));
    this.btnReady = el('button', { class: 'btn primary ready-side', 'data-act': 'ready-side', type: 'button', hidden: true, onclick: () => this.sideReady() }, T('readySide'));
    this.elReadyLive = el('div', { class: 'sr-only', role: 'status', 'aria-live': 'assertive' });
    this.btnSkipIntro = el('button', { class: 'btn skip-intro', hidden: true, onclick: () => this.skipIntro() }, T('skipIntro'));
    this.elNextBigName = el('div', { class: 'fs-nextbig-name' });
    this.elNextBig = el('div', { class: 'fs-nextbig', hidden: true }, el('div', { class: 'next-label' }, T('next')), this.nextBigSvg, this.elNextBigName);
    this.hasNext = false;
    this.elBar = el('div', { class: 'bar-fill' });
    // yoga-mode control bar: Back | Play/Pause | Next | more. The row is always physically left-to-right (like the Russian course's player,
    // and like every transport control: left arrow = back, right arrow = next), whatever the page direction. Labels + arrows, nothing else.
    const icon = (d) => { const v = document.createElementNS(SVGNS, 'svg'); v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('aria-hidden', 'true'); const pa = document.createElementNS(SVGNS, 'path'); pa.setAttribute('d', d); v.append(pa); return v; };
    this.icoPlay = icon(ICON.play); this.icoPause = icon(ICON.pause);
    this.btnPause = el('button', { class: 'btn play-btn', type: 'button', 'data-act': 'pause', onclick: () => this.togglePause() }, this.icoPause, this.icoPlay);
    this.btnPause.setAttribute('aria-label', T('pause')); this.btnPause.title = T('pause');
    this.icoPlay.style.display = 'none';
    this.btnPrev = el('button', { class: 'btn nav nav-prev', type: 'button', 'data-act': 'prev', onclick: () => this.jump(-1), 'aria-label': T('navBack'), title: T('navBack') + ' (←)' }, icon(ICON.left), el('span', {}, T('navBack')));
    this.btnNext = el('button', { class: 'btn nav nav-next', type: 'button', 'data-act': 'skip', onclick: () => this.jump(1), 'aria-label': T('navNext'), title: T('navNext') + ' (→)' }, el('span', {}, T('navNext')), icon(ICON.right));
    this.btnMute = el('button', { class: 'btn', type: 'button', onclick: () => this.toggleMute() }, '');
    this.settingsBox = this.buildSettings();
    this.btnSettings = el('button', { class: 'btn more-btn', type: 'button', 'data-act': 'more', 'aria-label': T('more'), title: T('more'), 'aria-expanded': 'false', 'aria-haspopup': 'dialog', onclick: () => this.toggleSheet() }, '⋯');
    this.pinned = !this.st.barAuto; // bar stays visible by default (phones: reachable without a tap); "hide the bar automatically" is in the sheet
    this.bar = el('div', { class: 'p-ctrl', id: 'p-ctrl', role: 'group', 'aria-label': this.plan.name }, this.btnPrev, this.btnPause, this.btnNext, this.btnSettings);
    this.pl = el('div', { class: 'player fs bar-on' + (this.pinned ? ' pinned' : '') },
      el('div', { class: 'p-bar fs-line', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': this.plan.name }, this.elBar),
      el('header', { class: 'fs-top' },
        el('button', { class: 'fs-exit', type: 'button', 'data-act': 'exit', onclick: () => this.exit(), 'aria-label': T('exit'), title: T('exit') }, el('span', { 'aria-hidden': 'true' }, '✕'), el('span', { class: 'fs-exit-t' }, T('exit'))),
        el('div', { class: 'fs-title' }, this.elName, el('div', { class: 'fs-meta' }, this.elSub, ' ', this.elBarTxt)),
        el('div', { class: 'fs-ring' }, ring, this.elCount)),
      this.elNotice, this.btnResume,
      el('div', { class: 'fs-stage' },
        el('div', { class: 'p-fig' }, this.svg, this.elSide),
        el('div', { class: 'fs-tx' }, this.elCap, this.btnReady, this.elReadyLive, this.btnSkipIntro, this.elLines, this.elNextBig)),
      el('div', { class: 'fs-foot' }, this.bar), this.settingsBox);
    this.root.append(this.pl);
    this.lineEls = new Map(); this.onEl = null;
    this.reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (window.ResizeObserver) {
      this._ro = new ResizeObserver(() => this.pl.style.setProperty('--bar-h', this.bar.offsetHeight + 'px'));
      this._ro.observe(this.bar);
    }
    // bar auto-hide: any interaction shows it; ~4 s of quiet hides it (never while paused, pinned, or the settings sheet is open)
    this._act = () => this.showBar();
    for (const ev of ['pointerdown', 'pointermove', 'keydown', 'touchstart']) this.pl.addEventListener(ev, this._act, { passive: true });
    this.pl.addEventListener('focusin', this._act);
    this._key = (e) => this.onKey(e);
    document.addEventListener('keydown', this._key); document.addEventListener('keyup', this._key);
    this._vis = () => { if (document.visibilityState === 'visible' && !this.done) { this.acquireWake(); try { this.nar.startBed(); } catch { /* none */ } } }; // the OS may have stopped the keep-alive bed while the page was hidden
    document.addEventListener('visibilitychange', this._vis);
    this.nar.onCaption = (t, id) => this.caption(t, id);
    this.nar.onSpeaking = (v) => { music.duck(v); if (!v) this.setOn(null, true); };
    this.nar.onBlocked = (b) => { if (this.btnResume) { this.btnResume.hidden = !b; if (b) this.showBar(); } };
    this.nar.onNotice = (k) => { this.elNotice.hidden = false; this.elNotice.textContent = k === 'novoice' ? T('noVoice') : T('noSpeech'); };
    this.refreshMute();
    this.armHide();
  }

  // ---- keyboard (space = play/pause; arrows are physical like the bar: left = back, right = next) and Media Session (lock screen / headset)
  onKey(e) {
    if (this.done || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target, tag = t?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || t?.isContentEditable || t?.closest?.('#notes-ui')) return;
    if (e.key === 'Escape') { if (this.sheetOpen) { e.preventDefault(); this.toggleSheet(false); } return; }
    if (this.sheetOpen) return;
    if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); if (e.type === 'keydown' && !e.repeat) this.togglePause(); }
    else if (e.type === 'keydown' && e.key === 'ArrowLeft') { e.preventDefault(); this.jump(-1); }
    else if (e.type === 'keydown' && e.key === 'ArrowRight') { e.preventDefault(); this.jump(1); }
  }
  setupMedia() {
    const ms = navigator.mediaSession; if (!ms) return;
    const h = (a, fn) => { try { ms.setActionHandler(a, fn); } catch { /* unsupported action */ } };
    h('play', () => { if (this.paused) this.togglePause(); }); h('pause', () => { if (!this.paused) this.togglePause(); });
    h('previoustrack', () => this.jump(-1)); h('nexttrack', () => this.jump(1));
    this.mediaMeta();
  }
  mediaMeta() {
    try { if (navigator.mediaSession && window.MediaMetadata) navigator.mediaSession.metadata = new MediaMetadata({ title: this.elName.textContent || this.plan.name, artist: this.plan.name }); } catch { /* none */ }
  }
  clearMedia() { try { const ms = navigator.mediaSession; if (!ms) return; for (const a of ['play', 'pause', 'previoustrack', 'nexttrack']) { try { ms.setActionHandler(a, null); } catch { /* none */ } } ms.metadata = null; } catch { /* none */ } }

  // ---- bar visibility
  showBar() {
    if (!this.barOn) { this.barOn = true; this.pl.classList.add('bar-on'); }
    this.armHide();
  }
  armHide() {
    clearTimeout(this.hideT);
    if (this.done) return;
    this.hideT = setTimeout(() => this.hideBar(), 4000);
  }
  hideBar() {
    const a = document.activeElement;
    if (this.pinned || this.paused || this.sheetOpen || (a && this.bar.contains(a) && a.matches?.(':focus-visible'))) { this.armHide(); return; }
    this.barOn = false; this.pl.classList.remove('bar-on');
  }
  get sheetOpen() { return !this.settingsBox.hidden; }
  toggleSheet(open = !this.sheetOpen) {
    this.settingsBox.hidden = !open; this.btnSettings.setAttribute('aria-expanded', String(open));
    if (open) { this.showBar(); try { this.settingsBox.querySelector('.sheet-close').focus({ preventScroll: true }); } catch { /* none */ } }
    else { this.armHide(); try { this.btnSettings.focus({ preventScroll: true }); } catch { /* none */ } }
  }
  setPinned(p) { this.pinned = p; store.saveSettings({ barAuto: !p }); this.st = store.settings; this.pl.classList.toggle('pinned', p); this.armHide(); }
  get barOn() { return this._barOn !== false; }
  set barOn(v) { this._barOn = v; }

  // ---- fullscreen (Fullscreen API where it exists; iOS Safari falls back to the fixed full-viewport layout)
  enterFs() {
    try {
      const r = this.root.requestFullscreen || this.root.webkitRequestFullscreen;
      if (r && !document.fullscreenElement) { const p = r.call(this.root, { navigationUI: 'hide' }); p?.catch?.(() => {}); }
    } catch { /* not allowed or unsupported */ }
  }
  exitFs() {
    try {
      if (document.fullscreenElement === this.root || document.webkitFullscreenElement === this.root) (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {});
    } catch { /* none */ }
  }

  // ---- transcript: the full text of the current pose; the line being spoken is highlighted
  renderTranscript(s) {
    const { lines, notes } = transcriptFor({ lang: this.nlang, pose: s.pose, lvl: s.level, side: s.side, sides: s.sides });
    this.elLines.innerHTML = ''; this.lineEls = new Map(); this.onEl = null;
    for (const l of lines) {
      const li = el('li', { class: 'tx tx-' + l.kind, 'data-id': l.id }, l.kind === 'fix' ? el('span', { class: 'tx-tag' }, tr('mistake', this.nlang)) : null, l.kind === 'fix' ? ' ' : null, l.text);
      this.lineEls.set(l.id, li); this.elLines.append(li);
    }
    for (const n of notes) this.elLines.append(el('li', { class: 'tx-note tx-' + n.kind }, el('strong', {}, tr(n.kind, this.nlang) + ': '), n.text));
    this.elLines.scrollTop = 0;
    this.elCap.textContent = '';
  }
  setOn(li, ended = false) {
    if (this.onEl && this.onEl !== li) { this.onEl.classList.remove('on'); this.onEl.classList.add('past'); }
    if (ended) { this.onEl = null; return; }
    this.onEl = li;
    if (li) {
      li.classList.remove('past'); li.classList.add('on');
      const box = this.elLines;
      const top = li.offsetTop - (box.clientHeight - li.offsetHeight) / 2;
      try { box.scrollTo({ top: Math.max(0, top), behavior: this.reduce ? 'auto' : 'smooth' }); } catch { box.scrollTop = Math.max(0, top); }
    }
  }
  caption(text, id) {
    const li = this.lineEls.get(id);
    if (li) { this.setOn(li); this.elCap.textContent = ''; } else { this.setOn(null); this.elCap.textContent = text; }
  }

  buildSettings() {
    const T = (k, s) => this.T(k, s);
    const sel = (opts, val, fn) => { const s = el('select', { onchange: (e) => fn(e.target.value) }); for (const [v, t] of opts) s.append(el('option', { value: v, selected: String(v) === String(val) }, t)); return s; };
    const row = (label, ctl) => el('label', { class: 'row' }, el('span', {}, label), ctl);
    const nl = this.st.narrLang || '';
    const mood = normMood(this.st.music);
    const chips = ['none', ...MOODS].map((m) => el('label', { class: 'chip sm' }, el('input', { type: 'radio', name: 'music-mood', value: m, checked: m === mood, onchange: () => this.setMusic(m) }), T('musicMood', m)));
    const tog = viewToggle();
    const act = (cls, label, fn) => el('button', { class: 'btn ' + cls, type: 'button', onclick: fn }, label);
    const inner = el('div', { class: 'p-sheet-in', role: 'dialog', 'aria-modal': 'true', 'aria-label': T('more') },
      el('div', { class: 'sheet-head' }, el('strong', {}, T('settings')), el('button', { class: 'btn sheet-close', type: 'button', 'aria-label': T('close'), title: T('close'), onclick: () => this.toggleSheet(false) }, '✕')),
      el('div', { class: 'sheet-acts' },
        act('', '↺ ' + T('restart'), () => { this.toggleSheet(false); this.restartPose(); }),
        act('', [el('bdi', { dir: 'ltr' }, '+10'), ' ' + T('sec')], () => this.plus10()), // bdi keeps the sign on the left of the digits in RTL
        act('', '▷ ' + T('replayEntry'), () => this.anim.replay())),
      el('div', { class: 'row' }, el('span', {}, T('viewMode')), tog),
      el('div', { class: 'row-set' }, el('strong', {}, T('music')), el('div', { class: 'seg-ctl' }, chips)),
      row(T('musicVol'), el('input', { type: 'range', min: 0, max: 1, step: 0.05, value: this.st.musicVol, 'aria-label': T('musicVol'), oninput: (e) => { music.setVolume(+e.target.value); store.saveSettings({ musicVol: +e.target.value }); this.st = store.settings; } })),
      row(T('narrLang'), sel([['', T('sameAsUI')], ['he', 'עברית'], ['ru', 'Русский'], ['en', 'English']], nl, (v) => { store.saveSettings({ narrLang: v }); this.st = store.settings; this.nar.setLang(v || this.lang); if (this.list && !this.done && this.phase === 'hold') this.renderTranscript(this.slot()); })),
      row(T('narration'), sel(NARR_LEVELS.map((d) => [d, T('narrLvl', d)]), this.st.narration, (v) => { store.saveSettings({ narration: v }); this.st = store.settings; })),
      row(T('voiceVol'), el('input', { type: 'range', min: 0, max: 1, step: 0.05, value: this.st.volume, 'aria-label': T('voiceVol'), oninput: (e) => { this.nar.volume = +e.target.value; store.saveSettings({ volume: +e.target.value }); } })),
      el('label', { class: 'row manual-side' }, el('span', {}, T('manualSide')), el('input', { type: 'checkbox', 'data-set': 'manualSide', checked: this.st.manualSide === true, onchange: (e) => { store.saveSettings({ manualSide: e.target.checked }); this.st = store.settings; } })),
      el('label', { class: 'row' }, el('span', {}, T('autoHideBar')), el('input', { type: 'checkbox', 'data-set': 'barAuto', checked: !this.pinned, onchange: (e) => this.setPinned(!e.target.checked) })),
      el('div', { class: 'row' }, this.btnMute, el('label', { class: 'chip sm' }, el('input', { type: 'checkbox', checked: this.st.beep, onchange: (e) => { store.saveSettings({ beep: e.target.checked }); this.st = store.settings; } }), T('beep'))),
      el('button', { class: 'btn danger sheet-exit', type: 'button', 'data-act': 'exit-sheet', onclick: () => this.exit() }, '✕ ' + T('exitSession')));
    const box = el('div', { class: 'p-sheet', hidden: true }, inner);
    box.addEventListener('click', (e) => { if (e.target === box) this.toggleSheet(false); }); // tap on the dim area closes
    return box;
  }
  setMusic(m) {
    store.saveSettings({ music: m }); this.st = store.settings;
    if (m === 'none') music.stop(); else { music.start(m, this.st.musicVol); music.setPaused(this.paused); }
  }

  refreshMute() { this.btnMute.textContent = (this.nar.mute ? '🔇 ' : '🔊 ') + (this.nar.mute ? this.T('unmute') : this.T('mute')); }
  toggleMute() { this.nar.mute = !this.nar.mute; store.saveSettings({ mute: this.nar.mute }); if (this.nar.mute) this.nar.cancel(); this.refreshMute(); }

  get level() { return NARR_LEVELS.includes(this.st.narration) ? this.st.narration : 'full'; }
  get nlang() { return this.nar.lang || this.lang; }
  minutes() { return this.totalAll / 60; }
  introItems() { return introSeq({ lang: this.nlang, level: this.level, minutes: this.minutes(), intro: this.plan.preset?.intro }); }

  start() {
    this.anim.start(); this.setupMedia();
    this.acquireWake();
    this.enterFs();
    if (normMood(this.st.music) !== 'none') music.start(this.st.music, this.st.musicVol);
    this.t0 = performance.now();
    this.timer = setInterval(() => this.tick(), 200);
    const pre = this.nlang === 'he' && this.level !== 'off' ? [...sessionIds(), ...this.list.slice(0, 1).flatMap((s) => poseV2Ids(s.pose.id))] : [];
    this.phase = 'wait';
    // read real clip lengths first (bounded wait), then play the intro or go straight to the first pose
    Promise.resolve(this.nar.preload(pre, 1200)).then(() => { if (!this.done && this.phase === 'wait') this.begin(); });
  }
  begin() {
    const level = this.level;
    const intro = this.introItems();
    if (intro.length) return this.startIntro(intro);
    if (level !== 'off') this.nar.say(['common.welcome']);
    // name/off: the safety note is shown on screen only (not spoken)
    if ((level === 'name' || level === 'off') && this.nlang === 'he') this.elCap.textContent = segText('session.intro.safety', 'he');
    this.beginSlot(0, true);
    this.t0 = performance.now();
  }
  startIntro(items) {
    this.phase = 'intro';
    this.introLeft = introSeconds(items, (id) => this.nar.dur(id)); this.introT = this.introLeft; this.introSpent = 0;
    const first = this.list[0];
    this.anim.set(first.pose, first.level, { mirror: false, mode: 'once', from: null });
    this.anim.setPlaying(!this.paused);
    this.elName.textContent = this.T('introPhase'); this.elSub.textContent = ''; this.elLines.innerHTML = ''; this.lineEls = new Map(); this.onEl = null; this.elSide.hidden = true;
    this.renderNext(-1);
    this.btnSkipIntro.hidden = false; this.pl.classList.add('is-intro');
    this.nar.say([...items, () => this.endIntro()], { flush: true });
    this.updateUI();
  }
  endIntro() { if (this.phase !== 'intro') return; this.btnSkipIntro.hidden = true; this.pl.classList.remove('is-intro'); this.t0 = performance.now(); this.beginSlot(0, true); }
  skipIntro() { if (this.phase !== 'intro') return; this.nar.cancel(); this.elCap.textContent = ''; this.endIntro(); }
  async acquireWake() { try { if (this.st.wake && navigator.wakeLock) this.wake = await navigator.wakeLock.request('screen'); } catch { /* denied */ } }
  beep(freq = 660, dur = 0.12) {
    if (!this.st.beep) return;
    try {
      this.audioCtx = this.audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = this.audioCtx.createOscillator(), g = this.audioCtx.createGain();
      o.frequency.value = freq; g.gain.value = 0.06 * (this.nar.volume || 1);
      o.connect(g); g.connect(this.audioCtx.destination); o.start(); o.stop(this.audioCtx.currentTime + dur);
    } catch { /* no audio */ }
  }

  slot() { return this.list[this.idx]; }
  // soft: the pose starts on its own (end of the transition). A 'next + pose name' announcement still being played (a cold clip load eats into the
  // transition) is finished, not cut; the pose's own narration queues behind it. Taps (skip / back / side ready) cut it as before.
  beginSlot(i, first = false, soft = false) {
    this.idx = i; const s = this.slot();
    this.phase = 'hold'; this.hideReady();
    this.holdTotal = Math.max(5, Math.round(s.hold * this.mult)); this.remain = this.holdTotal;
    this.nextSaid = false; this.midSaid = false;
    const lvl = s.level;
    const prevFrame = null;
    this.anim.set(s.pose, lvl, { mirror: s.side === 1, mode: 'once', from: prevFrame });
    this.anim.setPlaying(!this.paused);
    this.svg.setAttribute('aria-label', s.pose[this.lang]);
    this.renderInfo(s); this.mediaMeta();
    this.renderNext();
    if (!first) this.beep(880, 0.15);
    // narration for this slot
    this.evIdx = 0; this.events = [];
    const plan = slotPlan({ lang: this.nlang, level: this.level, poseId: s.pose.id, side: s.side, sides: s.sides, hold: this.holdTotal, lvl: s.level,
      dur: (id) => this.nar.dur(id), announced: this.announced === i, lastSavasana: isSavasana(s.pose.id) && i === this.list.length - 1, minutes: this.minutes() });
    this.plan2 = plan; this.events = plan.events;
    this.closed = closingPlays({ lang: this.nlang, level: this.level, lastSavasana: isSavasana(s.pose.id) && i === this.list.length - 1 });
    const keep = soft && !first && this.nar.busy && !this.nar.paused;
    if (!this.events.length && !keep) this.nar.cancel();
    this.fireEvents(0, !first && !keep);
    // read real clip lengths for the next pose in the background
    const n = this.list[i + 1];
    if (n && this.nlang === 'he') this.nar.preload(poseV2Ids(n.pose.id));
    this.updateUI();
  }

  fireEvents(elapsed, flush = false) {
    while (this.evIdx < this.events.length && this.events[this.evIdx].t <= elapsed + 0.01) {
      const e = this.events[this.evIdx++];
      this.nar.say(e.items, { flush: flush && this.evIdx === 1 });
    }
  }

  renderInfo(s) {
    const L = this.lang, p = s.pose;
    this.elName.textContent = p[L];
    this.elSub.textContent = `${p.sanskrit} · ${LEVEL_LABELS[s.level][L]}`;
    this.elSide.hidden = !(s.sides > 1);
    if (s.sides > 1) this.elSide.textContent = this.T('sideLR', s.side);
    this.renderTranscript(s);
  }
  renderNext(from = this.idx) {
    const n = this.list[from + 1];
    this.hasNext = !!n;
    if (!n) { this.elNextBig.hidden = true; return; }
    renderStatic(this.nextBigSvg, n.pose, n.level, { mirror: n.side === 1, floor: true });
    const nm = n.pose[this.lang] + (n.sides > 1 && n.side === 1 ? ` (${this.T('sideLR', 1)})` : '');
    this.elNextBigName.textContent = nm;
  }

  tick() {
    const now = performance.now(); const dt = Math.min(1, (now - this.t0) / 1000); this.t0 = now;
    if (this.paused || this.done) return;
    if (this.phase === 'wait' || this.phase === 'waitside') return;
    if (this.phase === 'intro') {
      this.introLeft = Math.max(0, this.introLeft - dt); this.introSpent += dt;
      if (this.introSpent > this.introT * 1.6 + 25) this.endIntro(); // safety: the narrator never finished
      else this.updateUI();
      return;
    }
    this.remain -= dt; this.elapsedAll += dt; this.actualSec += dt; // actualSec: real practice time, never rewound by skips, not counted while paused
    if (this.phase === 'hold') {
      const s = this.slot();
      this.fireEvents(this.holdTotal - this.remain);
      const total = this.totalAll;
      const lvl = this.level;
      if (!this.halfSaid && this.elapsedAll >= total / 2 && this.idx < this.list.length - 1 && this.list.length > 3 && (lvl === 'full' || lvl === 'short' || (lvl === 'name' && this.nlang !== 'he'))) {
        this.halfSaid = true; this.nar.say(['common.halfway']);
      }
      if (this.remain <= 0) {
        if (this.idx >= this.list.length - 1) return this.finish();
        if (shouldWaitForSide(this.st.manualSide, s, this.list[this.idx + 1])) return this.waitForSide();
        this.phase = 'trans'; this.remain = this.trans; this.transWait = 0; this.beep(520, 0.12);
        const n = this.list[this.idx + 1];
        const same = n.pose.id === s.pose.id;
        if (same) this.announced = this.idx + 1;
        if (lvl === 'off') { /* silent */ }
        else if (isSavasana(s.pose.id)) this.nar.say(['common.savasana_end'], { flush: true, grace: END_GRACE });
        else if (same) this.nar.say(['common.switch_sides'], { flush: true, grace: END_GRACE });
        else if (lvl !== 'name') this.nar.say(['common.next', `pose.${n.pose.id}.name`], { flush: true, grace: END_GRACE });
      }
    } else if (this.remain <= 0) {
      // the transition is over but a clip is still playing (END_GRACE let it finish): pose B waits, the timer shows 0, the plan clock stands still
      if (shouldHoldTransition({ busy: this.nar.busy, paused: this.nar.paused, waited: this.transWait || 0 })) { this.transWait = (this.transWait || 0) + dt; this.elapsedAll -= dt; this.remain = 0; this.updateUI(); return; }
      this.beginSlot(this.idx + 1, false, true);
    }
    this.updateUI();
  }

  // manual side switch: hold ends, the player waits for a tap on a real button (focus moves to it, announced via aria-live)
  waitForSide() {
    this.phase = 'waitside'; this.remain = 0; this.beep(520, 0.12);
    if (this.level !== 'off') this.nar.say(['common.switch_sides'], { flush: true, grace: END_GRACE });
    this.btnReady.hidden = false;
    this.elReadyLive.textContent = this.T('readySideSr');
    this.showBar();
    try { this.btnReady.focus({ preventScroll: true }); } catch { /* none */ }
    this.updateUI();
  }
  hideReady() { if (this.btnReady) this.btnReady.hidden = true; if (this.elReadyLive) this.elReadyLive.textContent = ''; }
  sideReady() { if (this.phase !== 'waitside') return; this.t0 = performance.now(); this.beginSlot(this.idx + 1); try { this.btnPause.focus({ preventScroll: true }); } catch { /* none */ } }

  updateUI() {
    const r = Math.max(0, Math.ceil(this.remain));
    let frac;
    if (this.phase === 'waitside') { this.elCount.textContent = '0'; frac = 0; }
    else if (this.phase === 'trans') { this.elCount.textContent = String(r); frac = this.trans ? Math.max(0, this.remain) / this.trans : 0; }
    else if (this.phase === 'intro') { this.elCount.textContent = fmtTime(Math.ceil(this.introLeft)); frac = this.introT ? this.introLeft / this.introT : 0; }
    else { this.elCount.textContent = fmtTime(r); frac = this.holdTotal ? Math.max(0, this.remain) / this.holdTotal : 0; }
    this.ringFg.setAttribute('stroke-dashoffset', String(this.ringC * (1 - Math.min(1, Math.max(0, frac)))));
    const trans = this.phase === 'trans' || this.phase === 'waitside';
    this.pl.classList.toggle('is-trans', trans);
    this.elNextBig.hidden = !trans || !this.hasNext;
    this.elCount.classList.toggle('trans', trans);
    const pct = Math.min(100, (this.elapsedAll / this.totalAll) * 100);
    this.elBar.style.width = pct + '%';
    this.elBarTxt.textContent = `${poseOf(this.slot().index + 1, this.plan.items.length, this.lang)} · ${fmtTime(this.elapsedAll)} / ${fmtTime(this.totalAll)}`;
    this.pl.querySelector('.p-bar')?.setAttribute('aria-valuenow', Math.round(pct));
  }

  togglePause() {
    this.paused = !this.paused;
    this.anim.setPlaying(!this.paused);
    this.icoPlay.style.display = this.paused ? '' : 'none'; this.icoPause.style.display = this.paused ? 'none' : '';
    try { if (navigator.mediaSession) navigator.mediaSession.playbackState = this.paused ? 'paused' : 'playing'; } catch { /* none */ }
    this.btnPause.setAttribute('aria-label', this.paused ? this.T('resume') : this.T('pause')); this.btnPause.title = this.btnPause.getAttribute('aria-label');
    music.setPaused(this.paused);
    if (this.paused) { this.nar.pause(); this.showBar(); } else { this.t0 = performance.now(); this.nar.resume(); this.armHide(); }
  }
  plus10() { this.remain += 10; if (this.phase === 'hold') this.holdTotal += 10; this.totalAll += 10; this.updateUI(); }
  restartPose() { this.elapsedAll = Math.max(0, this.elapsedAll - (this.holdTotal - Math.max(0, this.remain))); this.beginSlot(this.idx); }
  jump(d) {
    if (this.phase === 'intro') { if (d > 0) return this.skipIntro(); return; }
    const n = this.idx + d;
    if (n < 0) return this.restartPose();
    if (n >= this.list.length) return this.finish();
    // keep elapsed in sync with the start of the target slot
    this.elapsedAll = this.list.slice(0, n).reduce((a, s) => a + Math.round(s.hold * this.mult) + this.trans, 0);
    this.beginSlot(n);
  }

  finish() {
    if (this.done) return; this.done = true;
    clearInterval(this.timer); this.anim.destroy(); clearTimeout(this.hideT); music.stop(); this.exitFs(); this.unbind();
    if (this.level !== 'off' && !this.closed) this.nar.say(['common.finish', () => this.nar.release()], { flush: true, grace: END_GRACE }); else this.nar.release();
    const actual = this.actualSec;
    store.addHistory(this.plan.name, actual, this.totalAll);
    const counted = countsForStreak(actual, this.totalAll);
    if (counted && this.plan.preset?.day) store.markStarterDone(this.plan.preset.day);
    const st = streak(store.history);
    const fs = finishStats(this.lang, actual, this.totalAll, st, counted);
    this.beep(660, 0.3);
    this.root.innerHTML = '';
    this.root.append(el('div', { class: 'finish' },
      el('div', { class: 'finish-mark', 'aria-hidden': 'true' }, '🪷'),
      el('h2', {}, fs.title),
      el('p', {}, fs.text),
      el('p', { class: 'stat', id: 'finish-stat' }, fs.stat),
      el('p', { class: 'small', id: 'finish-planned' }, fs.planned),
      el('div', { class: 'checkin', id: 'checkin' },
        el('p', { class: 'small' }, this.T('howWasIt')),
        el('div', { class: 'row-btns' }, FEELS.map((f) => el('button', { class: 'btn', 'data-feel': f, onclick: () => this.checkin(f) }, this.T('feel' + f[0].toUpperCase() + f.slice(1)))))),
      el('div', { class: 'row-btns' },
        el('button', { class: 'btn primary', onclick: () => this.again() }, this.T('again')),
        el('button', { class: 'btn', onclick: () => this.exit(true) }, this.T('home')))));
    this.releaseWake(); document.removeEventListener('visibilitychange', this._vis); this.nar.onSpeaking = () => {};
    this.onFinish?.();
  }
  checkin(feel) {
    const box = this.root.querySelector('#checkin'); if (!box) return;
    const cur = { id: this.plan.id, minutes: Math.round(this.totalAll / 60), level: this.plan.preset?.level };
    const pick = suggestNext(feel, cur, ALL_PRESETS.filter((p) => !p.day && !p.featured));
    box.innerHTML = '';
    if (!pick) return;
    box.append(el('p', { class: 'small', id: 'checkin-next' }, `${this.T('nextSuggest')}: ${pick.name[this.lang]} (${pick.minutes} ${this.T('min')})`),
      el('button', { class: 'btn primary', 'data-next': pick.id, onclick: () => { this.destroy(); location.hash = `/player/preset:${pick.id}`; } }, '▶ ' + this.T('play')));
  }
  again() { this.destroy(); const p = new Player(this.root, { plan: this.plan, narrator: this.nar, lang: this.lang, onExit: this.onExit, onFinish: this.onFinish }); p.start(); this.successor = p; }
  unbind() { document.removeEventListener('keydown', this._key); document.removeEventListener('keyup', this._key); this.clearMedia(); }
  releaseWake() { try { this.wake?.release(); } catch { /* none */ } this.wake = null; }
  destroy() {
    this._ro?.disconnect(); clearInterval(this.timer); clearTimeout(this.hideT); this.anim.destroy(); this.nar.cancel(); this.nar.release(); this.releaseWake(); music.stop(); this.exitFs(); this.unbind();
    document.removeEventListener('visibilitychange', this._vis); this.nar.onCaption = () => {}; this.nar.onSpeaking = () => {}; this.nar.onBlocked = () => {};
  }
  exit(home) { this.destroy(); this.onExit?.(home); }
}
