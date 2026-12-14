// PTDS hi-fi prototype server — plain Node, no dependencies.  Run: node server.js
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 3000;
const DATA = path.join(__dirname, 'data'), EXAMS = path.join(DATA, 'exams');
const RESULTS = path.join(DATA, 'results.csv'), KEY = path.join(DATA, 'answer-key.json');
const PUBLIC = path.join(__dirname, 'public');
const OUTBOX = path.join(DATA, 'outbox'), HISTORY = path.join(DATA, 'history.json'), HIST_BACKUP = path.join(DATA, 'history.cleared.json'), NOTIFS = path.join(DATA, 'notifications.json');
const report = require('./report');
const RECIPIENTS = ['Principal', 'Huu Nghia', 'Dr. Mei'];
const roster = JSON.parse(fs.readFileSync(path.join(DATA, 'class.json'))); // one fixed class of 35
fs.mkdirSync(EXAMS, { recursive: true });
fs.mkdirSync(OUTBOX, { recursive: true });

const loadKey = () => fs.existsSync(KEY) ? JSON.parse(fs.readFileSync(KEY, 'utf8')) : [];
const cell = s => /[",\n\r]/.test(s) ? '"' + String(s).replace(/"/g, '""') + '"' : String(s);
function parseCsv(t) {
  const rows = []; let r = [], c = '', q = false;
  const end = () => { r.push(c); c = ''; if (r.some(x => x.trim())) rows.push(r); r = []; };
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { r.push(c); c = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; end(); }
    else c += ch;
  }
  if (c || r.length) end();
  return rows;
}

/* ---------- Answer key: any number of questions ---------- */
const labelFor = (text, id) => { const w = String(text || '').split(/\s+/).filter(x => x && !/\d/.test(x)).slice(0, 2).join(' '); return w ? w + '…' : 'Question ' + id; };
function normalizeKey(list) {
  if (!Array.isArray(list) || !list.length) return { error: 'Add at least one question.' };
  const seen = new Set(), key = [];
  for (const [i, q] of list.entries()) {
    const id = q.id === undefined || q.id === '' ? i + 1 : Number(q.id);
    if (!Number.isInteger(id) || id < 1) return { error: `Row ${i + 1}: the id must be a positive whole number.` };
    if (seen.has(id)) return { error: `Question ${id} appears twice.` };
    seen.add(id);
    const answer = String(q.answer || '').trim().toUpperCase();
    if (!/^[A-D]$/.test(answer)) return { error: `Question ${id}: the answer must be A, B, C or D.` };
    const text = String(q.text || '').trim();
    key.push({ id, label: String(q.label || '').trim() || labelFor(text, id), text, answer });
  }
  return { key: key.sort((a, b) => a.id - b.id) };
}
// CSV columns like the old questions.json: id, label, text, answer (label and text optional)
function keyFromCsv(content) {
  const rows = parseCsv(String(content));
  if (rows.length < 2) return { error: 'The CSV needs a header row and at least one question.' };
  const h = rows[0].map(s => s.trim().toLowerCase()), col = (...n) => h.findIndex(x => n.includes(x));
  const ci = col('id', 'question', 'number', 'no'), ca = col('answer'), ct = col('text', 'question_text'), cl = col('label');
  if (ci < 0 || ca < 0) return { error: 'The header must include id and answer (optional: label, text).' };
  return normalizeKey(rows.slice(1).map(r => ({ id: r[ci], answer: r[ca], text: ct >= 0 ? r[ct] : '', label: cl >= 0 ? r[cl] : '' })));
}

/* ---------- Exams: one csv per student, checked against the current key ---------- */
function validate(name, content) {
  const key = loadKey(), base = path.basename(String(name)), id = base.replace(/\.csv$/i, '');
  const bad = error => ({ name: base, ok: false, error });
  if (!key.length) return bad('Add the answer key first');
  if (!/\.csv$/i.test(base)) return bad('Not a .csv file');
  if (!roster.includes(id)) return bad('Not on the class roster');
  const rows = parseCsv(String(content));
  if (!rows.length || rows[0].map(s => s.trim().toLowerCase()).join() !== 'question,answer') return bad('First row must be: question,answer');
  const ans = {};
  for (const [qn, a = ''] of rows.slice(1)) {
    const n = Number(qn);
    if (!key.some(k => k.id === n)) return bad(`Unknown question “${qn}”`);
    const v = a.trim().toUpperCase();
    if (v && !/^[A-D]$/.test(v)) return bad(`Answer for question ${n} must be A–D`);
    ans[n] = v;
  }
  const found = Object.keys(ans).length;
  if (found !== key.length) return bad(`Expected ${key.length} questions, found ${found}`);
  return { name: base, id, ok: true, ans, content: String(content) };
}
const examIds = () => fs.readdirSync(EXAMS).filter(f => f.endsWith('.csv')).map(f => f.slice(0, -4)).sort();
// ONE source of truth for every tab: key, staged exams and the latest results (rv changes whenever results do)
function resultsInfo() {
  if (!fs.existsSync(RESULTS)) return { gradedStudents: 0, rv: 0 };
  const lines = fs.readFileSync(RESULTS, 'utf8').split('\n').slice(1).filter(Boolean);
  return { gradedStudents: new Set(lines.map(l => l.split(',')[0])).size, rv: Math.floor(fs.statSync(RESULTS).mtimeMs) };
}
const state = () => { const k = loadKey(); return { hasKey: k.length > 0, questionCount: k.length, exams: examIds(), graded: fs.existsSync(RESULTS), historyCount: loadHistory().length, unread: loadNotifs().filter(n => !n.read).length, canUndoClear: fs.existsSync(HIST_BACKUP), ...resultsInfo() }; };
// a changed key can make staged exams invalid: drop those and report how many
function dropMismatched() {
  let dropped = 0;
  for (const id of examIds()) {
    const f = path.join(EXAMS, id + '.csv');
    if (!validate(id + '.csv', fs.readFileSync(f, 'utf8')).ok) { fs.unlinkSync(f); dropped++; }
  }
  return dropped;
}
// results belong to the key they were graded with: a different key clears them (saving an identical key keeps them)
function setKey(key) {
  const same = JSON.stringify(loadKey()) === JSON.stringify(key);
  fs.writeFileSync(KEY, JSON.stringify(key, null, 2));
  let resultsCleared = false;
  if (!same && fs.existsSync(RESULTS)) { fs.unlinkSync(RESULTS); resultsCleared = true; }
  return { dropped: dropMismatched(), resultsCleared };
}

// every grading run REPLACES the previous results with exactly the exams being graded
function grade() {
  const key = loadKey(), ids = examIds();
  const lines = [['student', 'question', 'label', 'question_text', 'answer', 'correct_answer', 'is_correct'].join(',')];
  for (const id of ids) {
    const v = validate(id + '.csv', fs.readFileSync(path.join(EXAMS, id + '.csv'), 'utf8'));
    if (!v.ok) continue;
    for (const q of key) lines.push([id, q.id, q.label, q.text, v.ans[q.id], q.answer, v.ans[q.id] === q.answer ? 1 : 0].map(cell).join(','));
  }
  fs.writeFileSync(RESULTS, lines.join('\n') + '\n');
  ids.forEach(id => fs.unlinkSync(path.join(EXAMS, id + '.csv'))); // graded exams leave the upload list
  return { graded: ids.length };
}

/* ---------- Report: built from results.csv, sent (saved to data/outbox) or downloaded; every action is logged for History ---------- */
const loadHistory = () => fs.existsSync(HISTORY) ? JSON.parse(fs.readFileSync(HISTORY, 'utf8')) : [];
/* Notifications: "Download success" / "Sent success" entries for the bell on the main screen (same id as the History entry, so Undo send removes both) */
const loadNotifs = () => fs.existsSync(NOTIFS) ? JSON.parse(fs.readFileSync(NOTIFS, 'utf8')) : [];
const saveNotifs = l => fs.writeFileSync(NOTIFS, JSON.stringify(l.slice(0, 50), null, 2));
const notify = (id, title, detail) => saveNotifs([{ id, at: new Date().toISOString(), title, detail, read: false }, ...loadNotifs()]);
const logHistory = e => { const h = loadHistory(); h.unshift(e); fs.writeFileSync(HISTORY, JSON.stringify(h, null, 2)); if (fs.existsSync(HIST_BACKUP)) fs.unlinkSync(HIST_BACKUP); }; // new activity ends the chance to undo a clear
function currentReport() {
  if (!fs.existsSync(RESULTS)) return null;
  const t = parseCsv(fs.readFileSync(RESULTS, 'utf8')), h = t.shift(), ix = Object.fromEntries(h.map((k, i) => [k, i]));
  return report.build(t.map(x => ({ student: x[ix.student], question: +x[ix.question], label: x[ix.label], text: x[ix.question_text], ok: x[ix.is_correct] === '1' })));
}

const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
const readBody = req => new Promise((ok, no) => {
  let s = ''; req.on('data', d => { s += d; if (s.length > 8e6) { no(new Error('Too large')); req.destroy(); } });
  req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { no(e); } });
});
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname), m = req.method;
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (p === '/api/state' && m === 'GET') return send(res, 200, state());
    if (p === '/api/results.csv' && m === 'GET')
      return fs.existsSync(RESULTS) ? send(res, 200, fs.readFileSync(RESULTS, 'utf8'), 'text/csv; charset=utf-8') : send(res, 404, { error: 'No results yet' });
    if (p === '/api/key' && m === 'GET') return send(res, 200, loadKey());
    if ((p === '/api/key' && m === 'PUT') || (p === '/api/key/csv' && m === 'POST')) {
      const b = await readBody(req), r = p === '/api/key' ? normalizeKey(b.questions) : keyFromCsv(b.content);
      if (r.error) return send(res, 400, { error: r.error });
      const info = setKey(r.key);
      return send(res, 200, { ...state(), ...info });
    }
    if (p === '/api/key' && m === 'DELETE') { [KEY, RESULTS].forEach(f => fs.existsSync(f) && fs.unlinkSync(f)); dropMismatched(); return send(res, 200, state()); }
    if (p === '/api/exams' && m === 'POST') {
      const { files = [] } = await readBody(req), out = [];
      for (const f of files) {
        const v = validate(f.name, f.content);
        if (v.ok) fs.writeFileSync(path.join(EXAMS, v.id + '.csv'), v.content);
        out.push({ name: v.name, ok: v.ok, error: v.error });
      }
      return send(res, 200, { results: out, ...state() });
    }
    if (p.startsWith('/api/exams/') && m === 'DELETE') {
      const id = path.basename(p), f = path.join(EXAMS, id + '.csv');
      if (roster.includes(id) && fs.existsSync(f)) fs.unlinkSync(f);
      return send(res, 200, state());
    }
    if (p === '/api/report/data' && m === 'GET') { // what the Read Report screen shows
      const rep = currentReport();
      return rep ? send(res, 200, report.publicView(rep)) : send(res, 404, { error: 'No results yet' });
    }
    if (p === '/api/report/download' && m === 'POST') {
      const { format } = await readBody(req);
      if (!['pdf', 'xlsx'].includes(format)) return send(res, 400, { error: 'Choose PDF or Excel.' });
      const rep = currentReport();
      if (!rep) return send(res, 400, { error: 'Nothing to report yet. Grade some exams first.' });
      const f = report.render(rep, format);
      const id = Date.now().toString(36);
      logHistory({ id, at: new Date().toISOString(), action: 'Download', file: f.name, party: '' });
      notify(id, 'Download success', f.name);
      res.writeHead(200, { 'Content-Type': f.type, 'Content-Disposition': `attachment; filename="${f.name}"`, 'X-Filename': f.name });
      return res.end(f.data);
    }
    if (p === '/api/report/send' && m === 'POST') {
      const { to, format } = await readBody(req);
      if (!RECIPIENTS.includes(to)) return send(res, 400, { error: 'Choose a recipient.' });
      if (!['pdf', 'csv', 'xlsx'].includes(format)) return send(res, 400, { error: 'Choose a format.' });
      const rep = currentReport();
      if (!rep) return send(res, 400, { error: 'Nothing to report yet. Grade some exams first.' });
      const f = report.render(rep, format), id = Date.now().toString(36);
      fs.writeFileSync(path.join(OUTBOX, `${id}_${f.name}`), f.data); // "sending" = delivered to the outbox
      logHistory({ id, at: new Date().toISOString(), action: 'Send', file: f.name, party: to });
      notify(id, 'Sent success', `${f.name} to ${to}`);
      return send(res, 200, { id, file: f.name, to, format });
    }
    if (p.startsWith('/api/report/send/') && m === 'DELETE') { // undo send
      const id = path.basename(p);
      fs.readdirSync(OUTBOX).filter(n => n.startsWith(id + '_')).forEach(n => fs.unlinkSync(path.join(OUTBOX, n)));
      fs.writeFileSync(HISTORY, JSON.stringify(loadHistory().filter(e => e.id !== id), null, 2));
      saveNotifs(loadNotifs().filter(n => n.id !== id));
      return send(res, 200, { ok: true });
    }
    if (p === '/api/notifications' && m === 'GET') return send(res, 200, loadNotifs());
    if (p === '/api/notifications/read' && m === 'POST') { saveNotifs(loadNotifs().map(n => ({ ...n, read: true }))); return send(res, 200, state()); }
    if (p === '/api/notifications' && m === 'DELETE') { saveNotifs([]); return send(res, 200, state()); }
    if (p === '/api/history' && m === 'GET') return send(res, 200, loadHistory());
    if (p === '/api/history' && m === 'DELETE') { // Clear History: keep a backup so it can be undone
      const h = loadHistory();
      if (h.length) { fs.writeFileSync(HIST_BACKUP, JSON.stringify(h)); fs.writeFileSync(HISTORY, '[]'); }
      return send(res, 200, { cleared: h.length, ...state() });
    }
    if (p === '/api/history/undo' && m === 'POST') {
      if (!fs.existsSync(HIST_BACKUP)) return send(res, 400, { error: 'Nothing to undo.' });
      const h = JSON.parse(fs.readFileSync(HIST_BACKUP, 'utf8'));
      fs.writeFileSync(HISTORY, JSON.stringify(h, null, 2)); fs.unlinkSync(HIST_BACKUP);
      return send(res, 200, { restored: h.length, ...state() });
    }
    if (p === '/api/grade' && m === 'POST') {
      if (!loadKey().length) return send(res, 400, { error: 'Add the answer key first.' });
      if (!examIds().length) return send(res, 400, { error: 'Upload at least one exam first.' });
      const g = grade(); // count of exams graded; state() has its own boolean 'graded' so set the count last
      return send(res, 200, { ...state(), graded: g.graded });
    }
    if (p === '/api/reset' && m === 'POST') {
      examIds().forEach(id => fs.unlinkSync(path.join(EXAMS, id + '.csv')));
      [RESULTS, KEY, HISTORY, HIST_BACKUP, NOTIFS].forEach(f => fs.existsSync(f) && fs.unlinkSync(f));
      fs.readdirSync(OUTBOX).forEach(n => fs.unlinkSync(path.join(OUTBOX, n)));
      return send(res, 200, state());
    }
    if (p.startsWith('/api/')) return send(res, 404, { error: 'Not found' });
    const file = path.join(PUBLIC, p === '/' ? 'index.html' : p);
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, 'Not found', 'text/plain');
    res.writeHead(200, { 'Content-Type': (mime[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8' });
    fs.createReadStream(file).pipe(res);
  } catch (e) { send(res, 400, { error: e.message }); }
}).listen(PORT, () => console.log(`PTDS prototype running at http://localhost:${PORT}`));
