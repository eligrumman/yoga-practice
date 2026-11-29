// Owner comment mode: pure logic (no DOM access). Unit-tested in tests/notes.test.mjs.
export const REPO = 'eligrumman/yoga-practice';
export const MAX_URL = 7000;

export const trimText = (s, n = 80) => {
  const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
};

// ctx: plain data gathered by the UI layer. Returns the stored note (no personal data, no IP).
export function buildNote(ctx, text, now = Date.now()) {
  const c = ctx || {};
  return {
    id: 'n' + now.toString(36) + Math.random().toString(36).slice(2, 6),
    ts: new Date(now).toISOString(),
    hash: String(c.hash || ''),
    lang: c.lang || '',
    view: c.view3d || '2d',
    vp: { w: +(c.vw || 0), h: +(c.vh || 0) },
    player: c.player ? { ...c.player, poseName: trimText(c.player.poseName, 80), levelName: trimText(c.player.levelName, 40) } : null,
    text: String(text == null ? '' : text).trim(),
    sent: false,
  };
}

const fmtSec = (s) => (s == null || !Number.isFinite(+s) ? '?' : Math.round(+s) + 's');

export function noteToMarkdown(n, i) {
  let ctx = [`#${n.hash || '/'}`, n.lang, n.view, `${n.vp?.w}x${n.vp?.h}`].filter(Boolean).join(' · ');
  const p = n.player;
  if (p) {
    ctx += `\n   - pose: ${p.poseName ? '"' + p.poseName + '" ' : ''}(${p.pose || '?'})\n   - player: ${p.plan || '?'} step ${p.step ?? '?'}/${p.total ?? '?'} pose=${p.pose || '?'} L${p.level ?? '?'} side=${p.side ?? '-'} phase=${p.phase || '?'} step-t=${fmtSec(p.stepSec)} session-t=${fmtSec(p.sessionSec)}${p.seg ? ' seg=' + p.seg : ''}${p.paused ? ' (paused)' : ''}`;
  }
  const body = String(n.text).replace(/\n+/g, '\n   ');
  return `${i + 1}. ${body}\n   - ${ctx}\n   - ${n.ts}`;
}

export function notesToText(notes) {
  return notes.map((n, i) => noteToMarkdown(n, i)).join('\n\n');
}

export function issueBody(notes) {
  return `${notesToText(notes)}\n\n\`\`\`json\n${JSON.stringify(notes)}\n\`\`\`\n`;
}

export function issueUrl(notes, title, repo = REPO) {
  return `https://github.com/${repo}/issues/new?labels=owner-notes&title=${encodeURIComponent(title)}&body=${encodeURIComponent(issueBody(notes))}`;
}

// Split notes into chunks so every prefilled-issue URL stays within maxUrl. Returns [{notes, title, url}].
export function splitIssues(notes, { date = new Date().toISOString().slice(0, 10), maxUrl = MAX_URL, repo = REPO, titlePrefix = 'הערות מהאתר' } = {}) {
  const titleFor = (arr, k, tot) => `${titlePrefix} ${date} (${arr.length})${tot > 1 ? ` [${k}/${tot}]` : ''}`;
  const fits = (arr) => issueUrl(arr, titleFor(arr, 99, 99), repo).length <= maxUrl;
  const chunks = [];
  let cur = [];
  for (const n of notes) {
    if (!cur.length || fits([...cur, n])) cur.push(n);
    else { chunks.push(cur); cur = [n]; }
  }
  if (cur.length) chunks.push(cur);
  // a single oversize note: shorten its text until it fits (the full note stays in the device history and the copy button)
  for (let ci = 0; ci < chunks.length; ci++) {
    if (chunks[ci].length === 1 && !fits(chunks[ci])) {
      let n = chunks[ci][0], len = n.text.length;
      while (len > 20 && !fits([n])) { len = Math.floor(len * 0.8); n = { ...chunks[ci][0], text: chunks[ci][0].text.slice(0, len) + '…[cut]' }; }
      chunks[ci] = [n];
    }
  }
  return chunks.map((arr, k) => { const title = titleFor(arr, k + 1, chunks.length); return { notes: arr, title, url: issueUrl(arr, title, repo) }; });
}
