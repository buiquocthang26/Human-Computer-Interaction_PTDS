const app = document.getElementById('app'), toastEl = document.getElementById('toast');
// Any write (POST/PUT/DELETE) tells the other open tabs to refresh, so every tab shows the same state.
const bc = 'BroadcastChannel' in window ? new BroadcastChannel('ptds') : null;
const api = (p, o) => fetch('/api' + p, o).then(r => { if (o && o.method && o.method !== 'GET') bc && bc.postMessage('changed'); return r; });
const post = (p, b) => api(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const BACK = { questions: 'home', grading: 'home', ranking: 'grading', upload: 'home' };
let rejected = [], busy = false, tt;

function toast(m) { toastEl.textContent = m; toastEl.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => toastEl.classList.remove('show'), 2600); }
function parseCsv(t) {
  const rows = []; let r = [], c = '', q = false;
  const end = () => { r.push(c); c = ''; if (r.some(x => x.trim())) rows.push(r); r = []; };
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { r.push(c); c = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; end(); } else c += ch;
  }
  if (c || r.length) end();
  return rows;
}
/* ---------- ONE shared state for all tabs: S = server state, results() = parsed results.csv ---------- */
let S = null, RC = { rv: -1, data: null };
const load = async () => (S = await (await api('/state')).json());
async function results() {
  if (RC.rv === S.rv) return RC.data;          // reuse until the server says results changed
  let data = null;
  if (S.rv) {
    const r = await api('/results.csv');
    if (r.ok) {
      const t = parseCsv(await r.text()), h = t.shift(), ix = Object.fromEntries(h.map((k, i) => [k, i]));
      data = t.map(x => ({ student: x[ix.student], question: +x[ix.question], label: x[ix.label], text: x[ix.question_text], ok: x[ix.is_correct] === '1' }));
    }
  }
  RC = { rv: S.rv, data };
  return data;
}
if (bc) bc.onmessage = () => { if (!document.getElementById('qn')) render(); }; // don't wipe a half-typed answer key

const shell = (title, side, body, route) => `<header class="top"><h1>${title}</h1><span>${side}</span></header><main>${body}</main>
<nav class="bar"><button data-go="home">Home</button><button data-go="${BACK[route] || 'home'}" ${BACK[route] ? '' : 'data-main'}>Return</button></nav>`;

/* ---------- Home ---------- */
async function home() {
  await load();
  const n = S.gradedStudents, up = !S.hasKey ? 'Add answer key' : S.exams.length ? `${S.exams.length} ready to grade` : 'Key ready';
  app.innerHTML = shell('PTDS', 'Hello, user', `<div class="tiles">
    <button class="tile" data-go="questions"><b>Questions</b><small>${n ? 'Most missed' : 'No results yet'}</small></button>
    <button class="tile" data-go="grading"><b>Grading</b><small>${n ? n + ' students' : 'No results yet'}</small></button>
    <button class="tile" disabled><b>Report</b><small>Coming soon</small></button>
    <button class="tile" data-go="upload"><b>Upload</b><small>${up}</small></button></div>
    <button class="link" id="reset">Reset demo data</button>`, 'home');
  document.getElementById('reset').onclick = () => dialog('Delete the answer key, uploaded exams and results?', async () => { await post('/reset'); rejected = []; toast('Demo data cleared'); render(); });
}
function dialog(msg, onYes) {
  const d = document.createElement('div'); d.className = 'dlg';
  d.innerHTML = `<div role="alertdialog"><p>${msg}</p><div class="pair" style="all:unset;display:flex;gap:14px;justify-content:center"><button class="btn" id="n">No</button><button class="btn pri" id="y" style="width:auto">Yes</button></div></div>`;
  app.parentElement.appendChild(d);
  d.querySelector('#n').onclick = () => d.remove();
  d.querySelector('#y').onclick = async () => { d.remove(); await onYes(); };
  d.querySelector('#n').focus();
}

/* ---------- Questions: reads data/results.csv ---------- */
async function questions() {
  await load();
  const res = await results();
  let rows = [], graded = 0;
  if (res) {
    graded = new Set(res.map(x => x.student)).size;
    const m = new Map();
    for (const x of res) {
      if (!m.has(x.question)) m.set(x.question, { id: x.question, label: x.label, text: x.text, miss: 0, who: [] });
      if (!x.ok) { const q = m.get(x.question); q.miss++; q.who.push(x.student); }
    }
    rows = [...m.values()].filter(q => q.miss > 0).sort((a, b) => b.miss - a.miss || a.id - b.id);
    rows.forEach(q => q.who.sort(byGivenName)); // names in the same order as the Grading list // every question someone got wrong, even once
  }
  const body = (graded ? `<p class="sub">${rows.length} question${rows.length === 1 ? '' : 's'} missed by at least 1 of ${graded} students</p>` : '') +
    `<div class="tbl"><div class="h">Question</div><div class="h">Label</div><div class="h">Count</div>` +
    rows.map((q, i) => `<div class="row" data-i="${i}"><div class="n" tabindex="0" role="button" aria-label="Question ${q.id}, missed by ${q.miss}. Press Enter to see who got it wrong">${q.id}</div><div>${esc(q.label)}</div><div class="c">${q.miss}<span class="bar"><i style="width:${q.miss / graded * 100}%"></i></span></div></div>`).join('') + `</div>`;
  app.innerHTML = shell('Questions', '', body, 'questions');
  const main = app.querySelector('main'); let pop, pinned = null;
  const hide = () => { pop?.remove(); pop = null; app.querySelectorAll('.row.on').forEach(e => e.classList.remove('on')); };
  // hover/focus: question text + count (unchanged). click: pins the tooltip and adds who got it wrong.
  const show = (row, pin) => {
    hide(); const q = rows[+row.dataset.i], first = row.firstElementChild;
    pop = document.createElement('div'); pop.className = 'pop' + (pin ? ' pinned' : '');
    pop.innerHTML = `<p><b>${q.id}.</b> ${esc(q.text)}</p><small>Missed by ${q.miss} of ${graded} students</small>` +
      (pin ? `<div class="who"><b>Got it wrong (${q.who.length})</b><div class="chips">${q.who.map(n => `<span>${esc(n)}</span>`).join('')}</div></div>` : '');
    pop.addEventListener('click', e => e.stopPropagation());
    main.appendChild(pop);
    pop.style.top = (first.offsetTop + first.offsetHeight + 4) + 'px';
    row.classList.add('on');
    if (pin) pop.scrollIntoView({ block: 'nearest' });
  };
  const hoverable = () => matchMedia('(hover:hover)').matches;
  app.querySelectorAll('.row').forEach(row => {
    row.addEventListener('mouseenter', () => hoverable() && pinned === null && show(row, false));
    row.addEventListener('mouseleave', () => hoverable() && pinned === null && hide());
    row.addEventListener('focusin', () => pinned === null && show(row, false)); // keyboard: Tab to a question
    row.addEventListener('click', e => {
      e.stopPropagation();
      if (pinned === row) { pinned = null; hide(); } else { pinned = row; show(row, true); }
    });
    row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); row.click(); } });
  });
  main.addEventListener('click', () => { pinned = null; hide(); });
}

/* ---------- Grading: scores from data/results.csv, ordered by given name ---------- */
// Vietnamese names list the given name last (Nguyen Van Anh -> Anh), so that is the sort key, not the family or middle name.
// Demo students are StudentA..StudentZ, StudentAA.. so they sort like spreadsheet columns.
const viCollator = new Intl.Collator('vi');
const givenName = n => n.trim().split(/\s+/).pop();
const letterCode = n => (/^Student([A-Z]{1,2})$/.exec(n.trim()) || [])[1];
function byGivenName(a, b) {
  const x = letterCode(a), y = letterCode(b);
  if (x && y) return x.length - y.length || (x < y ? -1 : x > y ? 1 : 0);
  return viCollator.compare(givenName(a), givenName(b)) || viCollator.compare(a, b);
}
async function grading() {
  await load();
  const res = await results();
  const rows = studentScores(res).sort((a, b) => byGivenName(a.name, b.name));
  const band = bandColor;
  const body = (rows.length ? `<p class="sub">${rows.length} students graded</p>` : '') +
    `<div class="tbl static"><div class="h">Number</div><div class="h">Name</div><div class="h">Score</div>` +
    rows.map((s, i) => `<div class="row"><div class="n">${i + 1}</div><div>${esc(s.name)}</div><div class="c">${s.score}<span class="bar"><i style="width:${s.score}%;background:${band(s.score)}"></i></span></div></div>`).join('') + `</div>` +
    (rows.length ? `<p class="ctr hint" style="margin:16px 0 10px">End of List</p>` : '') +
    `<div class="ctr mt"><button class="btn" data-go="ranking">Ranking</button></div>`;
  app.innerHTML = shell('Grading', '', body, 'grading');
}

/* ---------- shared: one score per student, so Grading and Ranking always agree ---------- */
function studentScores(res) {
  const m = new Map();
  for (const x of res || []) { const st = m.get(x.student) || { name: x.student, ok: 0, n: 0 }; st.n++; if (x.ok) st.ok++; m.set(st.name, st); }
  return [...m.values()].map(s => ({ ...s, score: Math.round(100 * s.ok / s.n) }));
}
const bandColor = v => v >= 80 ? 'var(--ok)' : v > 50 ? 'var(--act)' : 'var(--miss)';

/* ---------- Ranking: students grouped by score band, ranked by score ---------- */
const BANDS = [['Excellent', '>=80', v => v >= 80], ['Good', '>50, <80', v => v > 50 && v < 80], ['Struggle', '<51', v => v < 51]];
async function ranking() {
  await load();
  const res = await results();
  const all = studentScores(res).sort((a, b) => b.score - a.score || byGivenName(a.name, b.name));
  all.forEach(s => { s.rank = 1 + all.filter(o => o.score > s.score).length; }); // ties share a rank: 1, 2, 2, 4
  const groups = BANDS.map(([name, range, test]) => ({ name, range, list: all.filter(s => test(s.score)) }));
  const body = (all.length ? `<p class="sub">${all.length} students ranked by score</p>` : '') + `<div class="groups">` +
    groups.map((g, i) => { const color = bandColor(g.list.length ? g.list[0].score : [90, 60, 20][i]); return `
      <div class="grp"><button class="gh" aria-expanded="false" ${g.list.length ? '' : 'disabled'} style="--c:${color}">
        <span class="gn">${g.name}</span><span class="gr">${g.range}</span><span class="gc">${g.list.length}<i>${g.list.length ? '▸' : ''}</i></span></button>
        <div class="gb" hidden><div class="tbl static">${g.list.map(s => `<div class="row"><div class="n">${s.rank}</div><div>${esc(s.name)}</div><div class="c">${s.score}<span class="bar"><i style="width:${s.score}%;background:${color}"></i></span></div></div>`).join('')}</div></div></div>`; }).join('') + `</div>`;
  app.innerHTML = shell('Ranking', '', body, 'ranking');
  app.querySelectorAll('.gh').forEach(b => b.onclick = () => {
    const open = b.getAttribute('aria-expanded') === 'true';
    b.setAttribute('aria-expanded', String(!open)); b.nextElementSibling.hidden = open;
    b.querySelector('i').textContent = open ? '▸' : '▾';
  });
}

/* ---------- Upload ---------- */
const el = id => document.getElementById(id);
const putJson = (p, b, method = 'PUT') => api(p, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });

// Typed answer key: pick how many questions, type optional question text, tap A-D for each answer.
function keyEditor(host, initial) {
  let d = initial.map(q => ({ text: q.text || '', answer: q.answer }));
  if (!d.length) d = Array.from({ length: 10 }, () => ({ text: '', answer: '' }));
  const draw = () => {
    host.innerHTML = `<div class="card"><label class="cnt">Number of questions <input id="qn" type="number" min="1" max="200" value="${d.length}"></label>
      <div>${d.map((q, i) => `<div class="qr"><b>${i + 1}</b><input data-t="${i}" placeholder="Question (optional)" value="${esc(q.text)}" aria-label="Question ${i + 1} text">
        <div class="seg" role="group" aria-label="Answer for question ${i + 1}">${'ABCD'.split('').map(c => `<button data-a="${i}" data-c="${c}" class="${q.answer === c ? 'on' : ''}">${c}</button>`).join('')}</div></div>`).join('')}</div>
      <p class="hint err" id="eh"></p><div class="pair"><button class="btn" id="ec">Cancel</button><button class="btn pri" id="es" style="width:auto">Save key</button></div></div>`;
  };
  host.oninput = e => { if (e.target.dataset.t !== undefined) d[+e.target.dataset.t].text = e.target.value; };
  host.onchange = e => {
    if (e.target.id !== 'qn') return;
    const n = Math.max(1, Math.min(200, parseInt(e.target.value) || 1));
    while (d.length < n) d.push({ text: '', answer: '' });
    d.length = n; draw();
  };
  host.onclick = async e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.a !== undefined) {
      d[+t.dataset.a].answer = t.dataset.c; if (el('eh')) el('eh').textContent = '';
      t.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === t));
    } else if (t.id === 'ec') { host.innerHTML = ''; host.onclick = host.oninput = host.onchange = null; }
    else if (t.id === 'es') {
      const miss = d.findIndex(q => !q.answer);
      if (miss >= 0) { el('eh').textContent = `Pick an answer for question ${miss + 1}.`; return; }
      const r = await putJson('/key', { questions: d.map((q, i) => ({ id: i + 1, text: q.text, answer: q.answer })) }), j = await r.json();
      if (!r.ok) { el('eh').textContent = j.error; return; }
      toast('Answer key saved' + (j.dropped ? `, ${j.dropped} uploaded exam${j.dropped > 1 ? 's' : ''} no longer matched and were removed` : '') + (j.resultsCleared ? '. Previous results cleared' : ''));
      upload();
    }
  };
  draw();
}

async function upload() {
  const s = await load();
  const key = s.hasKey ? await (await api('/key')).json() : [];
  const list = [...s.exams.map(id => `<li><span class="ok">✓</span><span class="nm">${id}.csv</span><button class="x" data-del="${id}" aria-label="Remove ${id}">✕</button></li>`),
    ...rejected.map(f => `<li><span class="no">✕</span><span class="nm">${esc(f.name)}</span><span class="no">${esc(f.error)}</span></li>`)].join('');
  const keyBox = s.hasKey
    ? `<div class="card keybox keyrow"><span style="color:var(--ok);font-weight:700">✓</span><span style="flex:1;white-space:nowrap">Key ready</span><button class="btn sm" id="ke">Edit</button><button class="btn sm" id="ku">Replace</button><button class="btn sm" id="kc">Clear</button></div>`
    : `<div class="card keybox"><p>No answer key yet. Type the correct answers, or upload them as a CSV.</p><div class="pair"><button class="btn" id="kt">Type answers</button><button class="btn" id="ku">Upload CSV</button></div></div>`;
  app.innerHTML = shell('Upload', '', `
    <div class="list-h" style="margin-top:0"><span>Answer key</span><small>${s.hasKey ? s.questionCount + ' questions' : ''}</small></div>
    ${keyBox}<input id="kf" type="file" accept=".csv" hidden><p class="hint err" id="kerr"></p><div id="editor"></div>
    <p class="hint">CSV columns: <b>id, label, text, answer</b> (label and text are optional). Any number of questions.</p>
    <div class="${s.hasKey ? '' : 'off'}">
      <div class="drop" id="drop"><h2>Upload examinations</h2><p>${s.hasKey ? 'Drop a folder or several files here. All exams use the same format.' : 'Add the answer key first.'}</p>
        <div class="pair"><button class="btn" id="pf">Choose files</button><button class="btn" id="pd">Choose folder</button></div>
        <input id="fi" type="file" accept=".csv" multiple hidden><input id="di" type="file" webkitdirectory hidden></div>
      <div class="list-h"><span>Exams</span><small>${s.exams.length ? s.exams.length + ' uploaded' : ''}</small></div>
      ${list ? `<ul class="files">${list}</ul>` : `<p class="hint">Nothing uploaded yet.</p>`}
      <p class="hint">Format: one .csv per student, named after them (StudentA.csv), with the columns <b>question,answer</b> and one row for every question in the key.</p>
    </div>
    <div class="gobar ${s.exams.length ? 'stick' : ''}"><button class="btn pri" id="go" ${s.hasKey && s.exams.length ? '' : 'disabled'}>Start grading</button><div class="prog" id="prog" hidden><i></i></div></div>`, 'upload');

  /* answer key */
  const kt = el('kt'); if (kt) kt.onclick = () => keyEditor(el('editor'), []);
  const ke = el('ke'); if (ke) ke.onclick = () => keyEditor(el('editor'), key);
  el('ku').onclick = () => el('kf').click();
  el('kf').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const r = await post('/key/csv', { content: await f.text() }), j = await r.json();
    if (!r.ok) { el('kerr').textContent = j.error; return; }
    toast(`Answer key loaded (${j.questionCount} questions)` + (j.dropped ? `, ${j.dropped} exam${j.dropped > 1 ? 's' : ''} removed` : '') + (j.resultsCleared ? '. Previous results cleared' : ''));
    upload();
  };
  const kc = el('kc'); if (kc) kc.onclick = () => dialog('Remove the answer key and the uploaded exams?', async () => { await api('/key', { method: 'DELETE' }); rejected = []; toast('Answer key removed'); upload(); });

  /* exams */
  const drop = el('drop');
  const sendFiles = async files => {
    const csvs = files.filter(f => !f.name.startsWith('.'));
    if (!csvs.length) return;
    const payload = await Promise.all(csvs.map(async f => ({ name: f.name, content: await f.text() })));
    const res = await (await post('/exams', { files: payload })).json();
    rejected = res.results.filter(r => !r.ok);
    const okN = res.results.length - rejected.length;
    toast(okN ? `${okN} exam${okN > 1 ? 's' : ''} added` + (rejected.length ? `, ${rejected.length} skipped` : '') : 'No exams added — check the format');
    upload();
  };
  el('pf').onclick = () => el('fi').click();
  el('pd').onclick = () => el('di').click();
  el('fi').onchange = e => sendFiles([...e.target.files]);
  el('di').onchange = e => sendFiles([...e.target.files]);
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', async e => {
    const items = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    const walk = en => en.isFile ? new Promise(ok => en.file(ok)).then(f => [f]) :
      new Promise(ok => { const out = [], rd = en.createReader(); (function next() { rd.readEntries(async es => { if (!es.length) return ok((await Promise.all(out)).flat()); es.forEach(x => out.push(walk(x))); next(); }); })(); });
    sendFiles((await Promise.all(items.map(walk))).flat());
  });
  app.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { await api('/exams/' + b.dataset.del, { method: 'DELETE' }); upload(); });
  el('go').onclick = async e => {
    if (busy) return; busy = true; e.target.textContent = 'Grading…'; e.target.disabled = true;
    const p = el('prog'); p.hidden = false; requestAnimationFrame(() => p.firstChild.style.width = '100%');
    const [res] = await Promise.all([post('/grade'), new Promise(r => setTimeout(r, 800))]);
    busy = false; rejected = [];
    if (res.ok) { const j = await res.json(); toast(`Graded ${j.graded} exams`); go('questions'); } else { toast((await res.json()).error); upload(); }
  };
}

/* ---------- Router ---------- */
const views = { home, questions, grading, ranking, upload };
const go = r => { location.hash = r === 'home' ? '' : r; if (!location.hash) render(); };
const render = async () => {
  try { await (views[location.hash.slice(1)] || home)(); }
  catch (e) {
    console.error(e);
    const here = location.origin === 'null' ? location.href : location.origin;
    app.innerHTML = shell('Can’t connect', '', `<p>The page loaded, but its server didn’t answer correctly.</p>
      <p>You’re viewing it at <b>${esc(here)}</b>. It must be the address printed by <b>node server.js</b>, normally <b>http://localhost:3000</b>. Live Server, the VS Code preview and opening index.html as a file won’t work.</p>
      <p class="hint">Details: ${esc(e && e.message || e)}</p>
      <button class="btn" onclick="location.reload()">Try again</button>`, 'home');
  }
};
document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g && g.dataset.go) { go(g.dataset.go); if (g.hasAttribute('data-main')) toast('You’re already on the main page'); } });
addEventListener('hashchange', render);
render();
