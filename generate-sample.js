// Builds sample data under samples/: an answer-key.csv plus an exams/ folder of StudentX.csv for each set.
// Also writes data/class.json (the fixed 35-student roster used to check exam file names).
const fs = require('fs'), path = require('path');
let seed = 2026;
const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const cell = s => /[",\n]/.test(String(s)) ? '"' + String(s).replace(/"/g, '""') + '"' : String(s);
const special = {
  26: 'How to find x within this equation: 3x + 7 = 2x - 5?',
  9: 'What is the slope of the line y = 3x + 2?',
  12: 'Let x be the speed of a bike; find the speed of a spaceship that is 40 times faster.',
  8: 'Y having a value of 3, what is x in 2x + y = 11?',
  6: 'Find X when 3x - 4 = 11.'
};
const stems = [
  () => `Solve for x: ${ri(2, 9)}x + ${ri(1, 9)} = ${ri(20, 60)}.`,
  () => `What is the derivative of x^${ri(2, 6)}?`,
  () => `Simplify the expression ${ri(2, 9)}(x + ${ri(1, 9)}).`,
  () => `What is ${ri(5, 90)}% of ${ri(20, 400)}?`,
  () => `Find the area of a circle with radius ${ri(2, 12)}.`,
  () => `Convert ${ri(2, 90)} km to metres.`
];
const label = t => t.split(' ').filter(w => !/\d/.test(w)).slice(0, 2).join(' ') + '…';
const letters = n => { let s = ''; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; }; // 0->A, 25->Z, 26->AA
const students = Array.from({ length: 35 }, (_, i) => 'Student' + letters(i)); // StudentA ... StudentZ, StudentAA ... StudentAI
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync('data/class.json', JSON.stringify(students, null, 2));

function build(dir, nQ, nS, missTarget, useSpecial) {
  const bank = Array.from({ length: nQ }, (_, i) => {
    const id = i + 1, text = (useSpecial && special[id]) || stems[(id * 7) % stems.length]();
    return { id, label: label(text), text, answer: 'ABCD'[ri(0, 3)] };
  });
  const missed = {};
  bank.forEach(q => { const n = Math.min(nS, missTarget[q.id] ?? ri(0, Math.min(4, nS))), s = new Set(); while (s.size < n) s.add(ri(0, nS - 1)); missed[q.id] = s; });
  fs.rmSync(dir, { recursive: true, force: true }); // start clean so old file names don't linger
  fs.mkdirSync(path.join(dir, 'exams'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'answer-key.csv'), ['id,label,text,answer', ...bank.map(q => [q.id, q.label, q.text, q.answer].map(cell).join(','))].join('\n') + '\n');
  students.slice(0, nS).forEach((name, si) => {
    const rows = ['question,answer'];
    bank.forEach(q => { let a = q.answer; if (missed[q.id].has(si)) a = 'ABCD'.replace(q.answer, '')[ri(0, 2)]; rows.push(`${q.id},${a}`); });
    fs.writeFileSync(path.join(dir, 'exams', name + '.csv'), rows.join('\n') + '\n');
  });
}
build('samples/35-questions', 35, 35, { 26: 30, 9: 26, 12: 25, 8: 23, 6: 21, 17: 19, 22: 16, 31: 12, 4: 6, 3: 5 }, true);
build('samples/10-questions', 10, 12, { 3: 9, 7: 6, 1: 4 }, false);
console.log('Generated samples/35-questions (35 students) and samples/10-questions (12 students).');
