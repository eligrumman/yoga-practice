// Owner comment mode. Hidden: tap the top corner 5 times within 3 s (48x48; see css/style.css for the side) to switch it on or off, or open with ?notes=1.
// While the mode is OFF the only thing alive is the corner detector (one pointerdown listener on a 48x48 element);
// every other listener, the badge and all styles exist only while the mode is on.
import { buildNote, cssPath, notesToText, splitIssues } from './notes-core.js';

const KN = 'hyf.notes', KO = 'hyf.notesOn';
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: in-memory only */ } };
let memNotes = null;
const loadNotes = () => { const a = lsGet(KN, memNotes || []); return Array.isArray(a) ? a : []; };
const saveNotes = (a) => { memNotes = a; lsSet(KN, a); };

const L = {
  he: { badge: 'מצב הערות', add: 'הערה', addAria: 'הוסף הערה על הרגע הנוכחי', title: 'הערה חדשה', ph: 'כתוב כאן את ההערה…', save: 'שמור', cancel: 'ביטול', send: 'שלח הערות', copy: 'העתק', share: 'שתף', off: 'כבה מצב הערות', unsent: 'ממתינות לשליחה', sentH: 'נשלחו (היסטוריה)', none: 'אין הערות עדיין', del: 'מחק', close: 'סגור', sentq: 'נשלח?', yes: 'כן, נשלח', no: 'עוד לא', copied: 'הועתק', on: 'מצב הערות פעיל', offm: 'מצב הערות כבוי', part: 'חלק', menu: 'תפריט הערות', el: 'אלמנט', moment: 'הרגע הנוכחי', empty: 'כתוב משהו קודם' },
  ru: { badge: 'Режим заметок', add: 'Заметка', addAria: 'Добавить заметку о текущем моменте', title: 'Новая заметка', ph: 'Напишите заметку…', save: 'Сохранить', cancel: 'Отмена', send: 'Отправить заметки', copy: 'Копировать', share: 'Поделиться', off: 'Выключить режим заметок', unsent: 'Ждут отправки', sentH: 'Отправлено (история)', none: 'Заметок пока нет', del: 'Удалить', close: 'Закрыть', sentq: 'Отправлено?', yes: 'Да, отправлено', no: 'Ещё нет', copied: 'Скопировано', on: 'Режим заметок включён', offm: 'Режим заметок выключен', part: 'Часть', menu: 'Меню заметок', el: 'Элемент', moment: 'Текущий момент', empty: 'Сначала напишите текст' },
  en: { badge: 'Notes mode', add: 'Note', addAria: 'Add a note about the current moment', title: 'New note', ph: 'Write your note…', save: 'Save', cancel: 'Cancel', send: 'Send notes', copy: 'Copy', share: 'Share', off: 'Turn notes mode off', unsent: 'Waiting to send', sentH: 'Sent (history)', none: 'No notes yet', del: 'Delete', close: 'Close', sentq: 'Sent?', yes: 'Yes, sent', no: 'Not yet', copied: 'Copied', on: 'Notes mode on', offm: 'Notes mode off', part: 'Part', menu: 'Notes menu', el: 'Element', moment: 'Current moment', empty: 'Write something first' },
};
const lang = () => (L[document.documentElement.lang] ? document.documentElement.lang : 'he');
const T = (k) => L[lang()][k];

const CSS = `
.notes-hl{outline:3px solid #e8590c!important;outline-offset:2px!important}
#notes-ui{position:fixed;inset:0;z-index:2147483000;pointer-events:none;font:16px/1.35 system-ui,sans-serif;color:#1d1d1d}
#notes-ui *{box-sizing:border-box}
#notes-ui>*{pointer-events:auto}
.nt-dock{position:fixed;inset-inline-start:8px;bottom:calc(env(safe-area-inset-bottom) + 10px);display:flex;gap:6px;align-items:center}
body.in-player .nt-dock{bottom:calc(env(safe-area-inset-bottom) + 92px)}
.nt-btn{min-height:44px;min-width:44px;padding:6px 12px;border-radius:999px;border:2px solid #e8590c;background:#fff8e1;color:#1d1d1d;font:inherit;font-weight:700;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.3)}
.nt-btn.pri{background:#e8590c;color:#fff}
.nt-btn.sm{min-height:36px;padding:2px 10px;box-shadow:none;font-weight:600}
.nt-sheet{position:fixed;inset-inline:0;bottom:0;max-height:70vh;overflow:auto;background:#fffdf5;border-top:3px solid #e8590c;padding:12px 14px calc(env(safe-area-inset-bottom) + 12px);box-shadow:0 -4px 18px rgba(0,0,0,.35)}
.nt-sheet h3{margin:0 0 6px;font-size:1.05rem}
.nt-sheet textarea{width:100%;min-height:96px;font:inherit;padding:8px;border:1px solid #888;border-radius:8px;resize:vertical;background:#fff;color:#1d1d1d}
.nt-ctx{font-size:.8rem;color:#555;margin:0 0 6px;word-break:break-word}
.nt-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.nt-list{list-style:none;margin:6px 0;padding:0}
.nt-list li{display:flex;gap:8px;align-items:flex-start;justify-content:space-between;border-bottom:1px solid #e6dcc0;padding:6px 0;font-size:.92rem}
.nt-list li span{flex:1;white-space:pre-wrap;word-break:break-word}
.nt-flash{position:fixed;inset-inline:0;top:70px;margin:auto;width:max-content;max-width:90vw;background:#1d1d1d;color:#fff;padding:8px 14px;border-radius:10px;font-weight:700;pointer-events:none}
.nt-ask{background:#fff1c9;border:1px solid #e8590c;border-radius:8px;padding:8px;margin-top:8px}
`;

let on = false, ui = null, flashT = 0, passEl = null, pausedByUs = false, openBox = null, hl = null, pending = null;
let tapTimes = [];

const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
};
const btn = (label, fn, cls = '', aria) => { const b = h('button', { type: 'button', class: 'nt-btn ' + cls, 'aria-label': aria || label, onclick: fn }, label); return b; };

function flash(msg) {
  if (!ui) return;
  ui.querySelector('.nt-flash')?.remove();
  const f = h('div', { class: 'nt-flash', role: 'status' }, msg); ui.append(f);
  clearTimeout(flashT); flashT = setTimeout(() => f.remove(), 1800);
}

// ---------- context ----------
function playerCtx() {
  const p = window.__player;
  if (!p || !document.body.classList.contains('in-player') || !p.list) return null;
  try {
    const s = p.list[p.idx];
    const seg = window.__narrator?.spoken?.length ? window.__narrator.spoken[window.__narrator.spoken.length - 1].id : null;
    return {
      plan: p.plan?.id || '', step: p.idx + 1, total: p.list.length, item: s ? s.index + 1 : null, items: p.plan?.items?.length ?? null,
      pose: s?.pose?.id || '', level: s?.level ?? null, side: s ? (s.sides > 1 ? s.side + 1 : null) : null, sides: s?.sides ?? null,
      phase: p.phase || '', stepSec: p.holdTotal != null && p.remain != null ? Math.max(0, p.holdTotal - p.remain) : null,
      sessionSec: p.elapsedAll ?? null, seg, paused: !!p.paused, done: !!p.done,
    };
  } catch { return null; }
}
function gather(elm) {
  const tog = document.querySelector('.view-toggle');
  return {
    hash: location.hash.replace(/^#/, ''), lang: document.documentElement.lang,
    view3d: tog && !tog.hidden && /3D/.test(tog.textContent) && !/→\s*3D/.test(tog.title || '') ? '3d' : '2d',
    vw: window.innerWidth, vh: window.innerHeight,
    el: elm ? { path: cssPath(elm), text: elm.innerText || elm.textContent || elm.getAttribute('aria-label') || '' } : null,
    player: playerCtx(),
  };
}

// ---------- note box ----------
function pausePlayer() {
  const p = window.__player;
  if (p && document.body.classList.contains('in-player') && !p.done && !p.paused && typeof p.togglePause === 'function') { try { p.togglePause(); pausedByUs = true; } catch { /* none */ } }
}
function resumePlayer() {
  const p = window.__player;
  if (pausedByUs && p && p.paused && !p.done) { try { p.togglePause(); } catch { /* none */ } }
  pausedByUs = false;
}
function placeSheet(sheet) {
  const vv = window.visualViewport;
  if (!vv) return;
  const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
  sheet.style.bottom = kb + 'px';
  sheet.style.maxHeight = Math.max(160, vv.height - 12) + 'px';
}
function closeBox(cancelled) {
  if (!openBox) return;
  const { sheet, elm, off } = openBox; openBox = null;
  off(); sheet.remove();
  if (elm) { elm.classList.remove('notes-hl'); if (cancelled) passEl = elm; }
  hl = null;
  resumePlayer();
}
function openNoteBox(elm) {
  if (!on) return;
  closeBox(false); closeMenu();
  const ctx = gather(elm);   // captured before we pause, so the moment is exact
  pausePlayer();
  if (elm) { elm.classList.add('notes-hl'); hl = elm; }
  const ta = h('textarea', { dir: 'auto', placeholder: T('ph'), 'aria-label': T('title'), rows: 4 });
  const info = elm ? `${T('el')}: ${ctx.el.path}${ctx.el.text ? ' "' + ctx.el.text.replace(/\s+/g, ' ').trim().slice(0, 60) + '"' : ''}` : T('moment');
  const pc = ctx.player ? ` · ${ctx.player.pose} ${ctx.player.step}/${ctx.player.total}` : '';
  const sheet = h('div', { class: 'nt-sheet', role: 'dialog', 'aria-label': T('title'), 'aria-modal': 'false' },
    h('h3', {}, T('title')), h('p', { class: 'nt-ctx', dir: 'auto' }, info + pc), ta,
    h('div', { class: 'nt-row' },
      btn(T('save'), () => {
        if (!ta.value.trim()) { flash(T('empty')); ta.focus(); return; }
        const n = buildNote(ctx, ta.value);
        saveNotes([...loadNotes(), n]);
        closeBox(false); refreshBadge(); flash('✓ ' + T('save'));
      }, 'pri'),
      btn(T('cancel'), () => closeBox(true))));
  ui.append(sheet);
  const vv = window.visualViewport;
  const fn = () => placeSheet(sheet);
  vv?.addEventListener('resize', fn); vv?.addEventListener('scroll', fn);
  openBox = { sheet, elm, off: () => { vv?.removeEventListener('resize', fn); vv?.removeEventListener('scroll', fn); } };
  placeSheet(sheet);
  setTimeout(() => { try { ta.focus({ preventScroll: true }); } catch { ta.focus(); } placeSheet(sheet); }, 50);
}

// ---------- menu ----------
let menu = null;
function closeMenu() { if (menu) { menu.remove(); menu = null; } pending = null; }
function toggleMenu() { if (menu) closeMenu(); else { closeBox(true); openMenu(); } }
function noteLine(n, withDel) {
  const label = `${n.player ? n.player.pose + ' ' + n.player.step + '/' + n.player.total + ' · ' : ''}${n.text}`;
  const li = h('li', {}, h('span', { dir: 'auto' }, label));
  if (withDel) li.append(btn('✕', () => { saveNotes(loadNotes().filter((x) => x.id !== n.id)); refreshBadge(); openMenu(); }, 'sm', T('del')));
  return li;
}
async function doShare(text) {
  if (navigator.share) { try { await navigator.share({ title: 'yoga notes', text }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  doCopy(text);
}
async function doCopy(text) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch {
    const t = h('textarea', { style: 'position:fixed;opacity:0;top:0' }); t.value = text; ui.append(t); t.select();
    try { ok = document.execCommand('copy'); } catch { /* none */ } t.remove();
  }
  flash(ok ? '✓ ' + T('copied') : '✗');
}
function startSend() {
  const unsent = loadNotes().filter((n) => !n.sent);
  if (!unsent.length) return;
  const chunks = splitIssues(unsent, { date: new Date().toISOString().slice(0, 10) });
  pending = { chunks, i: 0 };
  sendCurrent();
}
function sendCurrent() {
  const c = pending.chunks[pending.i];
  window.open(c.url, '_blank', 'noopener');
  pending.asked = true; openMenu(true);
}
function confirmSent() {
  const c = pending.chunks[pending.i];
  const ids = new Set(c.notes.map((n) => n.id));
  saveNotes(loadNotes().map((n) => (ids.has(n.id) ? { ...n, sent: true, sentAt: new Date().toISOString() } : n)));
  refreshBadge();
  pending.i++; pending.asked = false;
  if (pending.i >= pending.chunks.length) pending = null;
  openMenu(true);
}
function openMenu(keepPending) {
  const was = menu; if (was) was.remove();
  if (!keepPending) pending = null;
  const all = loadNotes(), unsent = all.filter((n) => !n.sent), sent = all.filter((n) => n.sent);
  const m = h('div', { class: 'nt-sheet', role: 'dialog', 'aria-label': T('menu') });
  m.append(h('h3', {}, `✎ ${T('badge')}`));
  m.append(h('h3', {}, `${T('unsent')} (${unsent.length})`));
  m.append(unsent.length ? h('ul', { class: 'nt-list' }, unsent.map((n) => noteLine(n, true))) : h('p', { class: 'nt-ctx' }, T('none')));
  const row = h('div', { class: 'nt-row' });
  if (pending && pending.asked) {
    const k = pending.chunks.length;
    m.append(h('div', { class: 'nt-ask' }, h('strong', {}, T('sentq') + (k > 1 ? ` (${T('part')} ${pending.i + 1}/${k})` : '')),
      h('div', { class: 'nt-row' }, btn(T('yes'), confirmSent, 'pri'), btn(T('no'), () => { pending.asked = false; openMenu(true); }))));
  } else if (unsent.length) {
    const k = pending ? pending.chunks.length : splitIssues(unsent).length;
    row.append(btn(`${T('send')} (${pending ? pending.chunks[pending.i].notes.length : unsent.length})${pending && k > 1 ? ` ${T('part')} ${pending.i + 1}/${k}` : ''}`, () => (pending ? sendCurrent() : startSend()), 'pri', T('send')));
  }
  const txt = () => notesToText(unsent);
  if (unsent.length) row.append(btn(T('copy'), () => doCopy(txt())), navigator.share ? btn(T('share'), () => doShare(txt())) : null);
  row.append(btn(T('off'), () => setMode(false)), btn(T('close'), closeMenu));
  m.append(row);
  if (sent.length) { m.append(h('h3', {}, `${T('sentH')} (${sent.length})`)); m.append(h('ul', { class: 'nt-list' }, sent.slice().reverse().map((n) => noteLine(n, false)))); }
  ui.append(m); menu = m;
  const vv = window.visualViewport; placeSheet(m); void vv;
}

// ---------- mode on / off ----------
let badgeEl = null;
function refreshBadge() {
  if (!badgeEl) return;
  const n = loadNotes().filter((x) => !x.sent).length;
  badgeEl.textContent = `✎ ${T('badge')} · ${n}`;
}
function onClick(e) {
  const t = e.target;
  if (!(t instanceof Element)) return;
  if (t.closest('#notes-ui') || t.closest('#notes-corner')) return;
  if (passEl && (passEl === t || passEl.contains(t) || t.contains(passEl))) { passEl = null; return; }
  passEl = null;
  e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
  openNoteBox(t);
}
function setMode(v) {
  if (v === on) return;
  on = v; lsSet(KO, v);
  if (on) {
    const st = h('style', { id: 'notes-style' }, CSS); document.head.append(st);
    badgeEl = h('button', { type: 'button', class: 'nt-btn', 'aria-label': T('menu'), onclick: toggleMenu });
    ui = h('div', { id: 'notes-ui', 'data-notes-ui': '' },
      h('div', { class: 'nt-dock' }, badgeEl, btn('📝 ' + T('add'), () => openNoteBox(null), 'pri', T('addAria'))));
    document.body.append(ui);
    refreshBadge();
    document.addEventListener('click', onClick, true);
    flash(T('on'));
  } else {
    document.removeEventListener('click', onClick, true);
    closeBox(false); menu = null; pending = null;
    const msg = T('offm');
    ui?.remove(); document.getElementById('notes-style')?.remove(); ui = null; badgeEl = null;
    document.querySelectorAll('.notes-hl').forEach((x) => x.classList.remove('notes-hl'));
    const f = document.createElement('div'); f.textContent = msg; f.setAttribute('role', 'status');
    f.style.cssText = 'position:fixed;top:70px;inset-inline:0;margin:auto;width:max-content;background:#1d1d1d;color:#fff;padding:8px 14px;border-radius:10px;z-index:2147483000';
    document.body.append(f); setTimeout(() => f.remove(), 1500);
  }
}

export function initNotes() {
  // 48x48 invisible corner at the top. Nothing else is registered while the mode is off.
  const c = document.createElement('div');
  c.id = 'notes-corner';
  c.style.cssText = 'position:fixed;top:0;width:48px;height:48px;z-index:2147483001;background:transparent;touch-action:manipulation;-webkit-tap-highlight-color:transparent';
  c.setAttribute('aria-hidden', 'true');
  c.addEventListener('pointerdown', () => {
    const now = Date.now();
    tapTimes = tapTimes.filter((t) => now - t <= 3000); tapTimes.push(now);
    if (tapTimes.length >= 5) { tapTimes = []; setMode(!on); }
  });
  document.body.append(c);
  window.__notes = { get on() { return on; }, setMode, load: loadNotes };
  let q = ''; try { q = new URLSearchParams(location.search).get('notes') || ''; } catch { /* none */ }
  if (q === '1') setMode(true); else if (q === '0') lsSet(KO, false); else if (lsGet(KO, false) === true) setMode(true);
}
