// report.js — builds the class report from graded results and renders it as PDF, Excel (.xlsx) or CSV.
// No dependencies: the xlsx is a hand-written zip, the PDF is hand-written pages.
const CLASS_NAME = 'Class 12A5'; // the prototype has exactly one class

const vi = new Intl.Collator('vi');
const given = n => n.trim().split(/\s+/).pop();
const code = n => (/^Student([A-Z]{1,2})$/.exec(n.trim()) || [])[1];
const byGivenName = (a, b) => { const x = code(a), y = code(b); if (x && y) return x.length - y.length || (x < y ? -1 : x > y ? 1 : 0); return vi.compare(given(a), given(b)) || vi.compare(a, b); };
const band = s => s >= 80 ? 'Excellent' : s > 50 ? 'Good' : 'Struggle';
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// rows: [{ student, question, label, text, ok }]  (one row per student per question)
function build(rows, date = new Date()) {
  const st = new Map(), qs = new Map();
  for (const r of rows) {
    const s = st.get(r.student) || { name: r.student, ok: 0, n: 0 }; s.n++; if (r.ok) s.ok++; st.set(s.name, s);
    const q = qs.get(r.question) || { id: r.question, label: r.label, text: r.text, miss: 0 }; if (!r.ok) q.miss++; qs.set(q.id, q);
  }
  const students = [...st.values()].map(s => ({ ...s, score: Math.round(100 * s.ok / s.n) }));
  students.forEach(s => { s.band = band(s.score); });
  students.sort((a, b) => byGivenName(a.name, b.name));
  const questions = [...qs.values()].filter(q => q.miss > 0).sort((a, b) => b.miss - a.miss || a.id - b.id);
  const N = students.length, count = b => students.filter(s => s.band === b).length;
  const average = N ? Math.round(students.reduce((t, s) => t + s.score, 0) / N) : 0;
  const bands = [['Excellent', '>=80'], ['Good', '>50, <80'], ['Struggle', '<51']].map(([name, range]) => ({ name, range, count: count(name), pct: N ? Math.round(100 * count(name) / N) : 0 }));
  const rep = { className: CLASS_NAME, date: ymd(date), students, questions, summary: { students: N, questions: qs.size, average, excellent: bands[0].count, good: bands[1].count, struggle: bands[2].count }, bands };
  rep.analysis = analyze(rep);
  return rep;
}

/* ---------- The report-writing algorithm ----------
   It only looks at the ranking counts (Excellent E, Good G, Struggle S):
     Scenario "needs-attention": Struggle is the largest group (S >= E and S >= G; a tie goes to Struggle so a problem is never hidden)
     Scenario "doing-well":      anything else. Then S < max(E, G), so Excellent + Good always outnumber Struggle.
   The two scenarios cover every possible class exactly once. The questions most students missed are added to both. */
function analyze(rep) {
  const { excellent: E, good: G, struggle: S, students: N, average } = rep.summary;
  const p = n => Math.round(100 * n / N), plural = (n, one, many) => n === 1 ? one : many;
  const names = rep.students.filter(s => s.band === 'Struggle').map(s => s.name);
  const who = names.length && names.length <= 5 ? `: ${names.join(', ')}` : '';
  const needsAttention = S >= Math.max(E, G);
  const paragraphs = [];

  paragraphs.push(`${N} ${plural(N, 'student', 'students')} took the exam and the class average was ${average} out of 100. ` +
    `${E} ${plural(E, 'student is', 'students are')} Excellent (${p(E)}%), ${G} Good (${p(G)}%) and ${S} Struggle (${p(S)}%).`);

  let headline;
  if (needsAttention) {
    headline = 'Needs attention: Struggle is the largest group';
    const ties = [E, G].filter(x => x === S).length, tied = ties > 0;
    let t = `Struggle is the largest group: ${S} of ${N} ${plural(N, 'student', 'students')} (${p(S)}%) scored below 51${ties === 2 ? ', level with both other groups' : ties === 1 ? ', level with another group' : ''}.`;
    if (E + G > S) t += ` Although ${E + G} students scored Excellent or Good, ${tied ? 'as many or more students' : 'more students'} are struggling than in any other single group.`;
    paragraphs.push(t + (S <= 5 ? ` Students who need support: ${names.join(', ')}.` : ''));
  } else {
    headline = 'Doing well: most students are on track';
    const top = E > G ? 'Excellent' : G > E ? 'Good' : 'Excellent and Good (level)';
    let t = `Most of the class is doing well: ${E + G} of ${N} ${plural(N, 'student', 'students')} (${p(E + G)}%) scored Excellent or Good, and the largest group is ${top}.`;
    t += S === 0 ? ' No student is struggling.' : ` Only ${S} ${plural(S, 'student is', 'students are')} struggling (${p(S)}%)${who ? who : ''}.`;
    paragraphs.push(t);
  }

  const cut = t => t.length > 70 ? t.slice(0, 69).trimEnd() + '…' : t;
  const top3 = rep.questions.slice(0, 3).map(q => `Question ${q.id}, "${cut(q.text || q.label)}" (missed by ${q.miss} of ${N})`);
  const mostMissed = top3.length ? ` Questions missed most often: ${top3.join('; ')}.` : ' Every student answered every question correctly.';
  paragraphs.push(needsAttention
    ? `Recommendation: review the material with the whole class before moving on, and plan extra support for the struggling group.${mostMissed}`
    : `Recommendation: keep the current pace${S ? ' and give the struggling students extra practice' : ''}.${mostMissed}`);
  return { scenario: needsAttention ? 'needs-attention' : 'doing-well', headline, paragraphs };
}

/* ---------- CSV: the ranking table ---------- */
const cell = s => /[",\n\r]/.test(String(s)) ? '"' + String(s).replace(/"/g, '""') + '"' : String(s);
const toCsv = r => Buffer.from(['Band,Range,Students,Share (%)', ...r.bands.map(b => [b.name, b.range, b.count, b.pct].map(cell).join(',')), ['Total', '', r.summary.students, ''].map(cell).join(',')].join('\n') + '\n', 'utf8');

/* ---------- XLSX: two sheets (Ranking, Analysis) ---------- */
const crcT = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zip(files) { // stored (uncompressed) zip
  const d = new Date(), dt = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF, tm = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF;
  const parts = [], central = []; let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name), crc = crc32(f.data), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(tm, 10); h.writeUInt16LE(dt, 12);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(f.data.length, 18); h.writeUInt32LE(f.data.length, 22); h.writeUInt16LE(name.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(tm, 12); c.writeUInt16LE(dt, 14);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(f.data.length, 20); c.writeUInt32LE(f.data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, name, f.data); central.push(c, name); off += 30 + name.length + f.data.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, e]);
}
const xe = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// a cell is a value, or { v, s } with a style: 0 normal, 1 bold, 2 wrapped text. The first row defaults to bold.
function sheet(rows, widths) {
  const body = rows.map((r, y) => `<row r="${y + 1}">` + r.map((c, x) => {
    const obj = c !== null && typeof c === 'object', v = obj ? c.v : c, s = obj && c.s !== undefined ? c.s : (y === 0 ? 1 : 0), ref = String.fromCharCode(65 + x) + (y + 1);
    return typeof v === 'number' ? `<c r="${ref}" s="${s}"><v>${v}</v></c>` : `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xe(v)}</t></is></c>`;
  }).join('') + '</row>').join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData></worksheet>`;
}
function toXlsx(r) {
  const a = r.analysis, sheets = [
    ['Ranking', [['Band', 'Range', 'Students', 'Share (%)'], ...r.bands.map(b => [b.name, b.range, b.count, b.pct]), [{ v: 'Total', s: 1 }, '', { v: r.summary.students, s: 1 }, '']], [14, 14, 12, 12]],
    ['Analysis', [[`${r.className} report`], [`Generated ${r.date}`], [{ v: a.headline, s: 1 }], ...a.paragraphs.map(p => [{ v: p, s: 2 }])], [110]]];
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', NS = 'http://schemas.openxmlformats.org/', f = (name, s) => ({ name, data: Buffer.from(s, 'utf8') });
  return zip([
    f('[Content_Types].xml', `${X}<Types xmlns="${NS}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`),
    f('_rels/.rels', `${X}<Relationships xmlns="${NS}package/2006/relationships"><Relationship Id="rId1" Type="${NS}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    f('xl/workbook.xml', `${X}<workbook xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${NS}officeDocument/2006/relationships"><sheets>${sheets.map(([n], i) => `<sheet name="${xe(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`),
    f('xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${NS}package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${NS}officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    f('xl/styles.xml', `${X}<styleSheet xmlns="${NS}spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`),
    ...sheets.map(([, rows, w], i) => f(`xl/worksheets/sheet${i + 1}.xml`, sheet(rows, w)))
  ]);
}

/* ---------- PDF: A4, Helvetica, a drawn horizontal bar chart + the analysis text ---------- */
const HW = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584]; // Helvetica widths, ASCII 32-126
const safe = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\x20-\x7E]/g, '?'); // standard PDF fonts are ASCII only
const pe = s => safe(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const tw = (s, size) => safe(s).split('').reduce((t, c) => t + (HW[c.charCodeAt(0) - 32] || 556), 0) * size / 1000;
function wrap(text, size, maxW) {
  const lines = []; let line = '';
  for (const w of safe(text).split(/\s+/)) { const t = line ? line + ' ' + w : w; if (tw(t, size) * 1.04 > maxW && line) { lines.push(line); line = w; } else line = t; }
  return line ? [...lines, line] : lines;
}
const COLORS = { Excellent: '0.12 0.54 0.37', Good: '0.11 0.25 0.85', Struggle: '0.85 0.27 0.23' };
function toPdf(r) {
  const W = 595, H = 842, M = 50, pages = []; let cur, y;
  const newPage = () => { cur = []; pages.push(cur); y = H - M; };
  const txt = (x, yy, s, size = 10, bold = false) => cur.push(`BT 0 g /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${yy} Td (${pe(s)}) Tj ET`);
  const need = h => { if (!cur || y - h < M + 25) newPage(); };
  newPage();
  txt(M, y -= 8, `${r.className} report`, 24, true); txt(M, y -= 20, `Generated ${r.date}`, 10);
  y -= 14; txt(M, y -= 8, 'Student ranking', 14, true); y -= 8;
  const x0 = M + 120, maxW = 290, max = Math.max(1, ...r.bands.map(b => b.count));
  r.bands.forEach(b => {
    y -= 34;
    txt(M, y + 5, b.name, 11, true); txt(M, y - 7, b.range, 8);
    const w = Math.round(maxW * b.count / max);
    if (w) cur.push(`${COLORS[b.name]} rg ${x0} ${y - 6} ${w} 20 re f`);
    txt(x0 + w + 8, y + 2, `${b.count} (${b.pct}%)`, 11, true);
  });
  cur.push(`0.6 G ${x0} ${y - 12} m ${x0} ${y + 62} l S`); // chart baseline
  y -= 46; txt(M, y, 'Analysis', 14, true); y -= 6;
  const para = (s, bold) => wrap(s, 11, W - 2 * M).forEach(l => { need(18); y -= 16; txt(M, y, l, 11, bold); });
  y -= 4; para(r.analysis.headline, true);
  r.analysis.paragraphs.forEach(p => { y -= 6; para(p, false); });
  pages.forEach((p, i) => { cur = p; txt(W / 2 - 25, 30, `Page ${i + 1} of ${pages.length}`, 9); });
  const objs = [], n = pages.length, first = 5; // 1 catalog, 2 pages, 3-4 fonts, then (content, page) pairs
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${first + 2 * i + 1} 0 R`).join(' ')}] >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  pages.forEach((p, i) => {
    const s = p.join('\n');
    objs[first + 2 * i] = `<< /Length ${Buffer.byteLength(s, 'latin1')} >>\nstream\n${s}\nendstream`;
    objs[first + 2 * i + 1] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${first + 2 * i} 0 R >>`;
  });
  let out = '%PDF-1.4\n'; const offs = [];
  for (let i = 1; i < objs.length; i++) { offs[i] = Buffer.byteLength(out, 'latin1'); out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + offs.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const FORMATS = { pdf: { ext: 'pdf', type: 'application/pdf', make: toPdf }, xlsx: { ext: 'xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', make: toXlsx }, csv: { ext: 'csv', type: 'text/csv; charset=utf-8', make: toCsv } };
function render(rep, format) { const f = FORMATS[format]; return { name: `${rep.className.replace(/\s+/g, '-')}-Report_${rep.date}.${f.ext}`, type: f.type, data: f.make(rep) }; }
// what the in-app "Read Report" screen needs (no student or question lists)
const publicView = rep => ({ className: rep.className, date: rep.date, summary: rep.summary, bands: rep.bands, analysis: rep.analysis });
module.exports = { build, analyze, render, publicView, FORMATS, CLASS_NAME };
