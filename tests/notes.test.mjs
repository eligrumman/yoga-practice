// Owner comment mode: note capture, serialization and issue-URL splitting (pure logic, fake DOM nodes).
import { trimText, cssPath, buildNote, noteToMarkdown, notesToText, issueBody, issueUrl, splitIssues, MAX_URL } from '../js/notes-core.js';
import { readFileSync } from 'node:fs';

export default async function (ok) {
  // fake DOM: body > main#app > section.card.big x2 > button.btn.notes-hl
  const mk = (tagName, o = {}, parent = null) => { const n = { nodeType: 1, tagName, id: o.id || '', className: o.cls || '', parentElement: parent, children: [] }; if (parent) parent.children.push(n); return n; };
  const body = mk('BODY'); const app = mk('MAIN', { id: 'app' }, body);
  const s1 = mk('SECTION', { cls: 'card big extra' }, app); const s2 = mk('SECTION', { cls: 'card big extra' }, app);
  const b = mk('BUTTON', { cls: 'btn notes-hl primary' }, s2);
  ok(cssPath(b) === 'main#app > section.card.big:nth-of-type(2) > button.btn.primary', 'cssPath stops at id, nth-of-type, drops notes-* class: ' + cssPath(b));
  ok(cssPath(s1) === 'main#app > section.card.big:nth-of-type(1)', 'cssPath first sibling');
  ok(cssPath(null) === '', 'cssPath null');
  ok(trimText('  a \n  b  ') === 'a b', 'trimText collapses whitespace');
  ok(trimText('x'.repeat(200), 80).length === 80 && trimText('x'.repeat(200), 80).endsWith('…'), 'trimText caps at 80');

  const ctx = { hash: '/player/preset:qigong-joints', lang: 'he', view3d: '3d', vw: 375, vh: 800, el: { path: 'main#app > button', text: 'הַתחל '.repeat(40) },
    player: { plan: 'preset:qigong-joints', step: 3, total: 16, pose: 'qg-dragon', level: 0, side: null, phase: 'hold', stepSec: 12.4, sessionSec: 95.2, seg: 'pose.qg-dragon.entry.1', paused: true } };
  const n = buildNote(ctx, '  הערה בעברית \n שורה שנייה ', Date.UTC(2026, 10, 28, 12, 0, 0));
  ok(n.ts === '2026-11-28T12:00:00.000Z', 'note timestamp ISO');
  ok(n.hash === ctx.hash && n.lang === 'he' && n.view === '3d' && n.vp.w === 375 && n.vp.h === 800, 'note context fields');
  ok(n.el.text.length <= 80, 'element text trimmed');
  ok(n.player.pose === 'qg-dragon' && n.player.seg === 'pose.qg-dragon.entry.1' && n.player.total === 16, 'player fields kept');
  ok(n.text === 'הערה בעברית \n שורה שנייה' && n.sent === false, 'text trimmed, unsent');
  ok(/^n[0-9a-z]+$/.test(n.id), 'note id');
  const keys = Object.keys(n).sort().join(',');
  ok(keys === 'el,hash,id,lang,player,sent,text,ts,view,vp', 'only the documented fields (no personal data): ' + keys);
  const n0 = buildNote({ hash: '/home', lang: 'en', vw: 1280, vh: 900 }, 'x');
  ok(n0.el === null && n0.player === null && n0.view === '2d', 'no element / player');

  const md = noteToMarkdown(n, 0);
  ok(md.startsWith('1. הערה בעברית') && md.includes('qg-dragon') && md.includes('step 3/16') && md.includes('seg=pose.qg-dragon.entry.1') && md.includes('(paused)') && md.includes('375x800'), 'markdown has note + player context');
  const body2 = issueBody([n, n0]);
  const m = body2.match(/```json\n([\s\S]*?)\n```/);
  ok(m && JSON.parse(m[1]).length === 2 && JSON.parse(m[1])[0].text === n.text, 'json block round-trips the raw notes');
  ok(body2.indexOf('1. ') < body2.indexOf('```json'), 'markdown list precedes json');
  const u = issueUrl([n], 'הערות מהאתר 2026-11-28 (1)');
  const q = new URL(u);
  ok(q.origin + q.pathname === 'https://github.com/eligrumman/yoga-practice/issues/new', 'issue url path');
  ok(q.searchParams.get('labels') === 'owner-notes', 'label owner-notes');
  ok(q.searchParams.get('title') === 'הערות מהאתר 2026-11-28 (1)', 'title decodes');
  ok(q.searchParams.get('body').includes('הערה בעברית'), 'body decodes');

  // splitting
  const mkN = (i, len) => buildNote({ hash: '/home', lang: 'he', vw: 375, vh: 800 }, `הערה ${i} ` + 'ש'.repeat(len), 1e12 + i);
  const few = splitIssues([mkN(1, 20), mkN(2, 20)], { date: '2026-11-28' });
  ok(few.length === 1 && few[0].url.length <= MAX_URL && few[0].title === 'הערות מהאתר 2026-11-28 (2)', 'small set stays one issue, title format');
  const many = Array.from({ length: 12 }, (_, i) => mkN(i, 300));
  const parts = splitIssues(many, { date: '2026-11-28' });
  ok(parts.length > 1, 'big set is split into several issues (' + parts.length + ')');
  ok(parts.every((p) => p.url.length <= MAX_URL), 'every chunk url <= 7000: ' + parts.map((p) => p.url.length).join(','));
  ok(parts.flatMap((p) => p.notes).map((x) => x.id).join() === many.map((x) => x.id).join(), 'all notes kept, order preserved');
  ok(/\[1\/\d+\]/.test(parts[0].title), 'chunk title has [i/k]');
  const huge = splitIssues([mkN(1, 20000)], { date: '2026-11-28' });
  ok(huge.length === 1 && huge[0].url.length <= MAX_URL && huge[0].notes[0].text.includes('[cut]'), 'single oversize note is shortened to fit');
  ok(splitIssues([]).length === 0, 'no notes, no issues');
  ok(notesToText([n, n0]).includes('\n\n2. x'), 'text export numbers notes');

  // static wiring checks
  const appSrc = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  ok(/import \{ initNotes \} from '\.\/notes\.js'/.test(appSrc) && /\ninitNotes\(\);/.test(appSrc), 'app wires initNotes');
  const nt = readFileSync(new URL('../js/notes.js', import.meta.url), 'utf8');
  ok((nt.match(/document\.addEventListener\(/g) || []).length === 1 && /function setMode[\s\S]*document\.addEventListener\('click', onClick, true\)/.test(nt), 'the only document listener is added inside setMode (mode on)');
  ok(/removeEventListener\('click', onClick, true\)/.test(nt), 'tap interceptor removed when the mode goes off');
}
