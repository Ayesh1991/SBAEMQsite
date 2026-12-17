/* t148 — copy a question out for another model; mark T/F the way the exam does.

   Asked for, two things:

   §1–2 "Copy the question option on the review screen as well, so I can
   copy the question with stems — not the answer, rationale or memory
   hook — and paste it into Gemini, NotebookLM, Claude or GPT." The
   candidate's answer review had a Copy button (behind the AI-ecosystem
   switch); the editor's screen had none. And for T/F the copy was ONE
   statement, when the question asked is the lead-in and all five.

   §3–5 "A wrong T/F answer is a negative mark, but a question (five
   stems) never totals below zero: 2 wrong 3 right is 1, 4 right 1 wrong
   is 3, 3 wrong 2 right is 0 — not −1." Before this there was no
   negative marking at all: every statement was simply right or not. */
import { launch } from './browser.mjs';
import { readFileSync } from 'node:fs';
const B = process.argv[2] || 'http://127.0.0.1:8907';
const bad = [];
let fails = 0;
const say = (w, c, x) => { console.log('  ' + (c ? '✓' : '✗') + ' ' + w + (x !== undefined ? ' — ' + x : '')); if (!c) fails++; };
const sec = t => console.log('\n======== ' + t + ' ========');

const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
await ctx.addInitScript(() => { let real;
  Object.defineProperty(window, 'AUREUM_CONFIG', { configurable: true, get() { return real; },
    set(v) { real = v; if (real) real.supabase = { url: '', anonKey: '' }; } }); });
const page = await ctx.newPage();
page.setDefaultTimeout(20000);
page.on('pageerror', e => bad.push('PAGEERROR ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/ERR_|Failed to load|net::/.test(m.text())) bad.push('CONSOLE ' + m.text()); });

await page.goto(B + '/index.html?r=' + Math.random() + '#/auth', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(900);
await page.click('#auth-toggle'); await page.waitForTimeout(300);
await page.fill('input[name=name]', 'Dr Didula Ayeshmantha');
await page.fill('input[name=email]', 'ayeshmantha@gmail.com');
await page.fill('input[name=password]', 'Lotus-pond-41');
await page.click('#auth-form button[type=submit]'); await page.waitForTimeout(1700);

/* The screenshot's question word for word, an EMQ, and two T/F
   questions of five statements each. */
const PID = 't148-paper';
await page.evaluate(async PID => {
  await Backend.publishPaper({ id: PID, title: 'Fibroids', categoryId: 'gynaecology', sectionId: 'obs-antenatal',
    topicId: 't-preconception', sba: 1, emq: 1, tf: 10, tracks: ['pgim-og-2'], edition: 2, review_status: 'in_review',
    content: { topic: 'Fibroids and benign uterine conditions',
      sba: [{ stem: 'An ultrasound in a 36-year-old unmarried woman shows a fibroid of 5 cm within the myometrium. She has no complaints.',
        lead: 'How should she be managed?',
        options: ['Embolisation of the uterine arteries', 'Gonadotrophin-releasing hormone analogue', 'Reassurance and observation only',
          'Surgical removal of the fibroid', 'Ulipristal acetate'], answer: 2,
        explanation: 'An asymptomatic intramural fibroid requires no treatment.', hook: 'No symptoms, no surgery.' }],
      emq: [{ theme: 'Abnormal uterine bleeding', instruction: 'Choose the single most likely diagnosis.',
        options: ['A. Adenomyosis', 'B. Endometrial polyp', 'C. Submucous fibroid'],
        stems: [{ stem: 'Intermenstrual bleeding, normal-sized uterus.', answer: 1, rationale: 'Polyp.', hook: 'IMB = polyp' }] }],
      tf: [
        { lead: 'Regarding fibroids:', statements: [
          { stem: 'They are oestrogen dependent.', answer: true, rationale: 'r1' },
          { stem: 'They are commoner in Black women.', answer: true, rationale: 'r2' },
          { stem: 'Sarcomatous change is common.', answer: false, rationale: 'r3' },
          { stem: 'They shrink after menopause.', answer: true, rationale: 'r4' },
          { stem: 'Ulipristal is first-line for all.', answer: false, rationale: 'r5', hook: 'HOOK-TF' } ] },
        { lead: 'Regarding adenomyosis:', statements: [
          { stem: 'It causes a globally enlarged uterus.', answer: true, rationale: 's1' },
          { stem: 'MRI helps the diagnosis.', answer: true, rationale: 's2' },
          { stem: 'It is commonest in nulliparous teenagers.', answer: false, rationale: 's3' },
          { stem: 'Hysterectomy is curative.', answer: true, rationale: 's4' },
          { stem: 'It never coexists with endometriosis.', answer: false, rationale: 's5' } ] } ] } });
  Data.bustPapers?.();
}, PID);

/* ---------------------------------------------------------------- */
sec('1. THE EDITOR CAN COPY THE QUESTION');
await page.goto(B + '/index.html?r=' + Math.random() + '#/editor/review/papers/' + PID, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2200);
const btn = await page.evaluate(() => { const b = document.getElementById('er-copy'); return b ? b.textContent.trim() : null; });
say('the review screen has a Copy question button', /Copy question/.test(btn || ''), btn);
await page.click('#er-copy'); await page.waitForTimeout(400);
const sba = await page.evaluate(() => navigator.clipboard.readText());
say('it copies the scenario', /36-year-old unmarried woman/.test(sba));
say('  the lead-in', /How should she be managed\?/.test(sba));
say('  and every option, lettered', /A\. Embolisation[\s\S]*C\. Reassurance and observation only[\s\S]*E\. Ulipristal acetate/.test(sba));
say('  but not the explanation or the memory hook', !/asymptomatic intramural|No symptoms, no surgery/.test(sba));
say('  nor which option is right', !/answer|✓|correct/i.test(sba));
say('the button says it worked', /Copied/.test(await page.textContent('#er-copy')));
console.log('    ---- copied ----\n    ' + sba.split('\n').join('\n    '));

await page.keyboard.press('j'); await page.waitForTimeout(300);     // to the EMQ
await page.locator('body').click({ position: { x: 5, y: 5 } });
await page.keyboard.press('c'); await page.waitForTimeout(400);
const emq = await page.evaluate(() => navigator.clipboard.readText());
say('C copies too — an EMQ with its theme, instruction, scenario and options',
  /Abnormal uterine bleeding/.test(emq) && /single most likely/.test(emq) && /Intermenstrual/.test(emq) && /B\. Endometrial polyp/.test(emq) && !/IMB = polyp|Polyp\.$/m.test(emq), emq.replace(/\n/g, ' | '));
const typing = await page.evaluate(async () => {
  await navigator.clipboard.writeText('unchanged');
  const ta = document.querySelector('[data-f="stem"]'); ta.focus();
  ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }));
  await new Promise(r => setTimeout(r, 300));
  return navigator.clipboard.readText();
});
say('  but typing "c" in a field types, it does not copy', typing === 'unchanged');

await page.keyboard.press('Escape');
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.press('j'); await page.waitForTimeout(300);     // first T/F statement
await page.click('#er-copy'); await page.waitForTimeout(400);
const tf = await page.evaluate(() => navigator.clipboard.readText());
say('a T/F copy is the whole question: the lead-in and all five statements',
  /Regarding fibroids:/.test(tf) && /a\. They are oestrogen dependent/.test(tf) && /e\. Ulipristal is first-line for all/.test(tf), tf.replace(/\n/g, ' | '));
say('  with the instruction, and no answers, explanations or hook',
  /True or False/.test(tf) && !/\b(true|false)\s*$/im.test(tf.split('\n').slice(2).join('\n')) && !/r1|HOOK-TF/.test(tf));
say('  and not the second question\'s statements', !/adenomyosis|globally enlarged/i.test(tf));
const osce = readFileSync('js/app.js', 'utf8');
say('OSCE stations get no copy button (marking points are not a question)', /kindOf\[i\] !== 'OSCE' \? `<button type="button" class="btn btn-ghost btn-sm er-copy"/.test(osce));

/* ---------------------------------------------------------------- */
sec('2. THE CANDIDATE\'S COPY IS THE WHOLE T/F QUESTION TOO');
const cand = await page.evaluate(async PID => {
  const q = Data.flatten((await Data.loadPaper(PID)).paper, 'TF')[6];
  return { text: Ecosystem.questionText(Quiz.snapshotQuestion(q)), block: q.block, n: q.statements.length, number: q.number };
}, PID);
say('a statement knows its question', cand.block === 1 && cand.n === 5);
say('  without its key changing — statement 7 is still number 7', cand.number === 7);
say('  so a copy from the answer review carries all five of that question',
  /Regarding adenomyosis:/.test(cand.text) && /e\. It never coexists/.test(cand.text) && !/fibroids/i.test(cand.text));

/* ---------------------------------------------------------------- */
sec('3. THE RULE: RIGHT MINUS WRONG, NEVER BELOW NOUGHT A QUESTION');
const rule = await page.evaluate(() => {
  const q = (block, pattern) => [...pattern].map(c => ({ kind: 'TF', block, chosen: c === '-' ? null : 0, isCorrect: c === 'R' }));
  const m = p => Quiz.tfMarks(q('x', p)).marks;
  const two = Quiz.tfMarks([...q('a', 'RRRWW'), ...q('b', 'WWWRR')]);
  return { a: m('RRRWW'), b: m('RRRRW'), c: m('WWWRR'), d: m('RRRRR'), e: m('WWWWW'), f: m('RRRW-'), g: m('-----'), h: m('RW---'),
    two: [two.marks, two.max, two.blocks.map(x => x.mark).join(',')] };
});
say('3 right, 2 wrong → 1 mark', rule.a === 1, rule.a);
say('4 right, 1 wrong → 3 marks', rule.b === 3, rule.b);
say('2 right, 3 wrong → 0, not −1', rule.c === 0, rule.c);
say('all right → 5; all wrong → 0', rule.d === 5 && rule.e === 0);
say('a blank costs nothing: 3 right, 1 wrong, 1 blank → 2', rule.f === 2, rule.f);
say('  all blank → 0; 1 right 1 wrong 3 blank → 0', rule.g === 0 && rule.h === 0);
say('the floor is per QUESTION: a bad question does not eat the next one\'s marks',
  rule.two.join('|') === '1|10|1,0', rule.two.join('|'));

/* ---------------------------------------------------------------- */
sec('4. A SITTING IS MARKED BY IT');
await page.goto(B + '/index.html?r=' + Math.random() + '#/dashboard', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(900);
const sat = await page.evaluate(async PID => {
  await Backend.clearSession(PID + ':TF:study').catch(() => {});
  try { localStorage.setItem('aureum-tf-view', 'rapid'); } catch {}
  location.hash = '#/quiz/' + PID + '/TF/study';
  await new Promise(r => setTimeout(r, 2500));
  /* Answers T,T,F,T,F / T,T,F,T,F. Question 1: right,right,WRONG,right,WRONG
     → 3 right 2 wrong = 1. Question 2: WRONG,WRONG,WRONG,right, blank → 1−3 → 0. */
  const picks = ['t', 't', 't', 't', 't', 'f', 'f', 't', 't', null];
  for (let i = 0; i < picks.length; i++) {
    if (!picks[i]) continue;
    document.querySelector(`.cpdr-row[data-i="${i}"] .cpdr-${picks[i]}`)?.click();
    await new Promise(r => setTimeout(r, 120));
  }
  const live = (document.querySelector('#rpd-score') || {}).textContent.replace(/\s+/g, ' ').trim();
  window.confirm = () => true;
  document.querySelector('#rpd-finish').click();
  await new Promise(r => setTimeout(r, 2500));
  const all = (await Backend.getProgress()).attempts || [];
  const a = all.slice().sort((x, y) => String(y.date).localeCompare(String(x.date)))[0];
  return { live, a: { correct: a.correct, total: a.total, marks: a.marks, maxMarks: a.maxMarks, percent: a.percent,
    tf: (a.tf || []).map(b => `${b.right}/${b.wrong}/${b.blank}=${b.mark}`) },
    hash: location.hash,
    table: [...document.querySelectorAll('.tf-marks-table tbody tr')].map(r => [...r.cells].map(c => c.textContent.replace(/\s+/g, ' ').trim()).join(' ')),
    head: (document.querySelector('.results-head') || {}).textContent?.replace(/\s+/g, ' ') || '' };
}, PID);
say('the running score is in marks, by the same rule', /4 \/ 9 right · 1 mark/.test(sat.live), sat.live);
say('the attempt records each question: 3/2/0 → 1, and 1/3/1 → 0 (not −2)',
  sat.a.tf.join(' ') === '3/2/0=1 1/3/1=0', sat.a.tf.join(' '));
say('  1 mark of 10', sat.a.marks === 1 && sat.a.maxMarks === 10, sat.a.marks + '/' + sat.a.maxMarks);
say('  and the percentage is of marks — 10%, not the 40% of statements right', sat.a.percent === 10, sat.a.percent + '%');
say('  while `correct` stays the raw count the history reads', sat.a.correct === 4 && sat.a.total === 10);
say('the results page says marks', /1 of 10 marks/.test(sat.head) && /4 of 10 answers right/.test(sat.head));
say('  and shows each question\'s mark, and why the bad one is 0',
  sat.table.length === 2 && /Question 1 3 2 0 1 \/ 5/.test(sat.table[0]) && /Question 2 1 3 1 0 \/ 5 \(not -2\)/.test(sat.table[1]), sat.table.join(' | '));

/* ---------------------------------------------------------------- */
sec('5. NOTHING ELSE MOVES');
const other = await page.evaluate(() => {
  const loaded = { meta: { id: 'p' }, paper: { topic: 'x' }, path: {} };
  const d = [true, true, false, true].map((ok, i) => ({ kind: 'SBA', isCorrect: ok, chosen: 0, qkey: 'p:SBA:' + (i + 1) }));
  const a = Quiz.buildAttempt({ loaded, kind: 'SBA', total: 4, scored: 4, correct: 3, detail: d, startedAt: Date.now() });
  /* A mock with SBA and T/F: SBA one mark each, T/F by the rule. */
  const mixed = [...d, ...['R', 'W', 'W', 'W', 'R'].map((c, i) => ({ kind: 'TF', block: 'q#0', chosen: 0, isCorrect: c === 'R', qkey: 'q:TF:' + (i + 1) }))];
  const m = Quiz.buildAttempt({ loaded, kind: 'SBA', total: 9, scored: 9, correct: 5, detail: mixed, startedAt: Date.now() });
  return { pct: a.percent, marks: 'marks' in a, mpct: m.percent, mm: m.marks + '/' + m.maxMarks };
});
say('an SBA sitting is scored exactly as before, with no marks fields', other.pct === 75 && !other.marks, other.pct + '%');
say('a mock mixing SBA and T/F: SBA a mark each, T/F by question', other.mm === '3/9' && other.mpct === 33, other.mm + ' ' + other.mpct + '%');
const quizJs = readFileSync('js/quiz.js', 'utf8'), rapidJs = readFileSync('js/rapid.js', 'utf8');
say('one definition of the rule, used by both readers',
  (quizJs.match(/function tfMarks\(/g) || []).length === 1 && /Quiz\.tfMarks\(/.test(rapidJs)
  && !/Math\.max\(0,/.test(rapidJs));
const keys = await page.evaluate(async PID => Data.flatten((await Data.loadPaper(PID)).paper, 'TF').map(q => q.number).join(), PID);
say('T/F question keys are unchanged (rule 5)', keys === '1,2,3,4,5,6,7,8,9,10', keys);

/* ---------------------------------------------------------------- */
sec('6. STAMPS');
const stamp = await page.evaluate(async () => {
  const h = await (await fetch('/index.html')).text();
  const sw = await (await fetch('/sw.js')).text();
  const vs = [...new Set([...h.matchAll(/\?v=(\d+)/g)].map(m => m[1]))];
  return { vs, sw: vs.length === 1 && sw.includes("'aureum-v" + vs[0] + "'") };
});
say('one version across every asset', stamp.vs.length === 1, stamp.vs.join(', '));
say('  the service worker agrees', stamp.sw);

console.log('\nerrors on the page: ' + (bad.length ? '\n  ' + bad.join('\n  ') : 'none'));
if (bad.length) fails += bad.length;
console.log('\nfails=' + fails);
await browser.close();
process.exit(fails ? 1 : 0);
