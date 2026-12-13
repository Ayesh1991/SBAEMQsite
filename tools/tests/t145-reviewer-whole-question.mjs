/* t145 — the editor sees the whole question, and what they write is kept.

   §1 IS WHAT WAS ASKED FOR. The review screen showed an SBA's scenario,
   options and explanation, and nothing else. The LEAD-IN — "Which finding
   MOST reliably indicates…?" — is the question itself; without it an
   editor judges the answer to a question they cannot see. The memory
   hook, an EMQ's theme and instruction, a T/F block's lead-in: none were
   on screen. They were never lost (the save patched only what it
   showed), but nobody could read or correct them.

   §3 IS WHAT WAS FOUND. The header said "Changes save as you make them".
   The only save was inside Submit. An editor who corrected thirty
   questions and closed the tab, followed a link or had the phone kill the
   page lost all thirty, silently.

   §2 IS TWO MORE THINGS THE OLD SAVE GOT WRONG. It counted T/F statements
   itself and missed that a block may keep them in `stems`, so on such a
   block an edit to statement N landed on a different one. And it reloaded
   the set before every save through Data.loadPaper — which is CACHED — so
   the second save of a session read the copy from before the first.

   §4 IS THE ONE THAT CORRUPTED STATIONS. It wrote an OSCE question's
   marking points back as { text, marks: 1 }. js/osce.js reads them as
   strings everywhere, and says so in as many words; String() of an
   object is "[object Object]". A station an editor touched lost its
   headings, never matched a spoken answer, and fed "[object Object]" to
   the AI examiner. */
import { launch } from './browser.mjs';
import { readFileSync } from 'node:fs';
const B = process.argv[2] || 'http://127.0.0.1:8907';
const bad = [];
let fails = 0;
const say = (w, c, x) => { console.log('  ' + (c ? '✓' : '✗') + ' ' + w + (x !== undefined ? ' — ' + x : '')); if (!c) fails++; };
const sec = t => console.log('\n======== ' + t + ' ========');

const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1050 } });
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

/* The question the screenshot was of, word for word, with an EMQ theme
   and a T/F block that keeps its statements in `stems`. The SBA says
   `explanation`, not `rationale`, to prove a save keeps the source's key. */
const PID = 't145-paper';
await page.evaluate(async PID => {
  await Backend.publishPaper({ id: PID, title: 'Ectopic', categoryId: 'obstetrics', sectionId: 'obs-antenatal',
    topicId: 't-preconception', sba: 1, emq: 2, tf: 2, tracks: ['pgim-og-2'], edition: 2,
    content: { topic: 'Ectopic pregnancy',
      sba: [{ id: 'sba4',
        stem: 'A 26-year-old woman at 7 weeks POA has had left iliac fossa pain for 2 days. She is haemodynamically stable and her serum hCG is 1,800 IU/L. A transvaginal scan is performed.',
        lead: 'Which transvaginal scan finding MOST reliably indicates a tubal ectopic pregnancy?',
        options: ['Adnexal mass separate from the ovary containing a yolk sac',
          'Complex inhomogeneous adnexal mass separate from the ovary',
          'Empty adnexal gestational sac separate from the ovary',
          'Empty uterus with moderate free fluid in the pouch of Douglas',
          'Intrauterine fluid collection without a double decidual sign'],
        explanation: 'An adnexal mass moving separately from the ovary that contains a gestational sac with a yolk sac or fetal pole indicates a tubal ectopic pregnancy (NICE NG126).',
        hook: 'Yolk sac or pole in an adnexal mass = ectopic.', answer: 0 }],
      emq: [{ theme: 'Bleeding in early pregnancy', instruction: 'Choose the single most likely diagnosis.',
        options: ['Ectopic', 'Miscarriage', 'Molar'],
        stems: [{ stem: 'EMQ one', answer: 0, rationale: 'r1', hook: 'h1' }, { stem: 'EMQ two', answer: 1, rationale: 'r2' }] }],
      tf: [{ lead: 'Regarding ectopic pregnancy:', stems: [
        { stem: 'Methotrexate is first line for all.', answer: false, rationale: 'No.' },
        { stem: 'Most are tubal.', answer: true, rationale: 'Yes.' }] }] } });
  Data.bustPapers?.();
}, PID);

const stored = () => page.evaluate(PID => {
  const k = Object.keys(localStorage).find(x => /published/.test(x));
  const p = JSON.parse(localStorage.getItem(k) || '[]').find(x => x.id === PID);
  return p ? { c: p.content, status: p.review_status } : null;
}, PID);
const open = async () => {
  await page.goto(B + '/index.html?r=' + Math.random() + '#/editor/review/papers/' + PID, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2400);
};
const labels = () => page.evaluate(() => [...document.querySelectorAll('.er-qcard .er-f > span')]
  .map(s => s.textContent.trim().replace(/\s+/g, ' ')));
const type = (sel, v) => page.evaluate(([sel, v]) => {
  const t = document.querySelector(sel); t.value = v; t.dispatchEvent(new Event('input', { bubbles: true }));
}, [sel, v]);
const next = async () => { await page.evaluate(() => document.querySelector('#er-next').click()); await page.waitForTimeout(900); };

await open();

/* ---------------------------------------------------------------- */
sec('1. THE WHOLE QUESTION IS ON SCREEN');

const sba = await page.evaluate(() => ({
  lead: (document.querySelector('[data-f="lead"]') || {}).value,
  hook: (document.querySelector('[data-f="hook"]') || {}).value,
  rat: (document.querySelector('[data-f="rationale"]') || {}).value,
  cut: (() => { const t = document.querySelector('[data-f="rationale"]'); return t.scrollHeight > t.clientHeight + 4; })(),
  pvLead: (document.querySelector('.er-pv-lead') || {}).textContent || '',
  pvHook: (document.querySelector('.er-pv-hook') || {}).textContent || ''
}));
const sbaL = await labels();
say('an SBA shows its lead-in — the question being asked', /Which transvaginal scan finding MOST reliably/.test(sba.lead || ''), sba.lead);
say('  and its memory hook', sba.hook === 'Yolk sac or pole in an adnexal mass = ectopic.', sba.hook);
/* A source that says `explanation` is read too, not shown as empty. */
say('  and its explanation, read from whichever key the file used', /NICE NG126/.test(sba.rat || ''));
say('  every field labelled', ['Scenario', 'Lead-in', 'Options', 'Explanation', 'Memory hook']
  .every(w => sbaL.some(l => l.startsWith(w))), sbaL.join(' · '));
/* The screenshot's explanation stopped mid-sentence behind a scrollbar. */
say('  with the explanation grown to fit, not cut off', sba.cut === false);
say('the candidate’s view shows the lead-in', /MOST reliably/.test(sba.pvLead));
say('  and the hook', /Yolk sac or pole/.test(sba.pvHook));

await next();
const emqL = await labels();
/* Changing a shared field changes every question in the theme, so it
   has to say so where it is changed. */
say('an EMQ shows its theme and instruction', emqL.some(l => /^Theme/.test(l)) && emqL.some(l => /^Instruction/.test(l)),
  emqL.slice(0, 3).join(' · '));
say('  and says which fields its theme shares', emqL.filter(l => /shared by 2 questions in this theme/.test(l)).length === 3);
await next(); await next();
const tfL = await labels();
const tf = await page.evaluate(() => ({
  lead: (document.querySelector('[data-f="lead"]') || {}).value,
  buttons: [...document.querySelectorAll('.er-tfb')].map(b => b.textContent.trim().replace(/\s+/g, ' '))
}));
say('a T/F statement shows its block’s lead-in', tf.lead === 'Regarding ectopic pregnancy:', tf.lead);
say('  marked as shared by the block', tfL.some(l => /^Lead-in shared by 2 questions in this block/.test(l)));
say('  with True and False to choose between', tf.buttons.join() === '1 True,2 False', tf.buttons.join(' | '));

/* ---------------------------------------------------------------- */
sec('2. AN EDIT LANDS WHERE IT BELONGS');

await open();
await type('[data-f="lead"]', 'EDITED LEAD');
await type('[data-f="hook"]', 'EDITED HOOK');
await type('[data-f="rationale"]', 'EDITED EXPLANATION');
await next();                                            // SBA -> EMQ 1
await type('[data-o="1"]', 'Miscarriage (edited)');
await next(); await next();                              // -> TF 1
await next();                                            // -> TF 2
/* THE `stems` BUG. Statement 2 of a block that keeps them in `stems`. */
await type('[data-f="stem"]', 'Most ectopics are tubal (edited).');
await page.evaluate(() => document.querySelector('.er-tfb[data-opt="1"]').click());   // False
await page.waitForTimeout(300);
await page.evaluate(() => document.querySelector('#er-prev').click());
await page.waitForTimeout(1200);
let s = await stored();
say('the lead-in is saved onto the question', s.c.sba[0].lead === 'EDITED LEAD', s.c.sba[0].lead);
say('  the hook too', s.c.sba[0].hook === 'EDITED HOOK');
/* Written where the source keeps it — no stray `rationale` beside it. */
say('  and the explanation under the key the file already used',
  s.c.sba[0].explanation === 'EDITED EXPLANATION' && !('rationale' in s.c.sba[0]));
say('an EMQ option edit lands on the theme every question shares', s.c.emq[0].options[1] === 'Miscarriage (edited)');
say('a T/F statement kept in `stems` is edited in place, not elsewhere',
  s.c.tf[0].stems[1].stem === 'Most ectopics are tubal (edited).' && s.c.tf[0].stems[0].stem === 'Methotrexate is first line for all.',
  s.c.tf[0].stems.map(x => x.stem).join(' | '));
/* The source keeps a boolean; option 0 is True (Data.flatten). */
say('  and its answer stored as the boolean the file uses', s.c.tf[0].stems[1].answer === false);
say('nothing else in the set was disturbed',
  s.c.sba[0].options.length === 5 && s.c.emq[0].stems.length === 2 && s.c.emq[0].theme === 'Bleeding in early pregnancy');

const app = readFileSync('js/app.js', 'utf8');
say('the count follows Data.flatten’s own rules', /for \(const b of Data\.tfBlocks\(work\)\)/.test(app)
  && /const list = Data\.tfStatements\(b\)/.test(app));
/* No reload before saving: the cache would hand back a stale copy. */
say('edits go into a working copy, never a fresh read of the cache',
  /THE WORKING COPY/.test(app) && !/const loaded = await Data\.loadPaper\(setId\);\s*\n\s*const doc = JSON\.parse/.test(app));

/* ---------------------------------------------------------------- */
sec('3. IT SAVES WHEN IT SAYS IT DOES');

/* None of §2 went through Submit — and every edit was kept. */
say('every edit above was kept without pressing Submit', s.c.sba[0].lead === 'EDITED LEAD');
/* Saving is not publishing: protect_review_state keeps the status. */
say('  and saving did not publish the set', s.status !== 'published', s.status);

await open();
await type('[data-f="hook"]', 'TYPED THEN PAUSED');
const pending = await page.evaluate(() => document.querySelector('#er-save').dataset.state);
await page.waitForTimeout(3600);
s = await stored();
const after = await page.evaluate(() => document.querySelector('#er-save').textContent);
/* The phone that locks mid-question never "moves on". */
say('typing marks the question unsaved', pending === 'pending');
say('  and a pause saves it, without moving', s.c.sba[0].hook === 'TYPED THEN PAUSED', after);

/* Two quick moves must not let a slow save land over a newer one. */
await type('[data-f="hook"]', 'FIRST');
await page.evaluate(() => { document.querySelector('#er-next').click(); document.querySelector('#er-prev').click(); });
await type('[data-f="hook"]', 'SECOND');
await page.evaluate(() => document.querySelector('#er-next').click());
await page.waitForTimeout(1500);
s = await stored();
say('saves land in order, so the newest edit wins', s.c.sba[0].hook === 'SECOND', s.c.sba[0].hook);
say('  because they are queued one behind another', /chain = chain\.then\(async \(\) =>/.test(app));

say('leaving with something unsaved asks first',
  /addEventListener\('beforeunload', onUnload\)/.test(app) && /if \(dirty\) \{ ev\.preventDefault\(\)/.test(app));
/* The header the editor READS — not the file, whose design comment
   quotes the old promise to explain why it was wrong. */
const header = (app.match(/<p class="muted er-help">([\s\S]*?)<\/p>/) || [])[1] || '';
say('the header no longer promises what did not happen',
  !/Changes save as you make them/.test(header) && /Saves when you pause and when you move on/.test(header),
  header.replace(/\s+/g, ' ').replace(/<[^>]+>/g, '').trim().slice(-48));
/* Submit never publishes over a save that failed. */
say('Submit refuses to publish over a failed save',
  /await save\(\);\s*\n\s*if \(dirty\) throw new Error\('Your last change could not be saved/.test(app));

/* ---------------------------------------------------------------- */
sec('4. A MARKING POINT STAYS A STRING');

await page.evaluate(async () => {
  await Backend.publishOsceStation({ id: 'osce-t145', topic: 'T145 station', scenario: 's', total_marks: 10,
    questions: [{ prompt: 'p', marks: 10, marking_points: ['# History', 'Asks about pain', 'Asks about bleeding'] }] });
  OSCE?.bustStations?.();
});
await page.goto(B + '/index.html?r=' + Math.random() + '#/editor/review/osce_stations/osce-t145', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2200);
await type('[data-f="rationale"]', '# History\nAsks about pain\nAsks about bleeding\nAsks about LMP');
await page.evaluate(() => document.querySelector('#er-next').click());
await page.waitForTimeout(1400);
const pts = await page.evaluate(async () => (await Backend.getOsceStation('osce-t145')).questions[0].marking_points);
/* THE CORRUPTION. This line used to write { text, marks: 1 }. */
say('an edited scheme is saved as strings', pts.every(p => typeof p === 'string'), JSON.stringify(pts));
say('  keeping its heading a heading', pts[0] === '# History' && pts.length === 4);

/* A station it already happened to reads correctly from now on. */
const repaired = await page.evaluate(async () => {
  const raw = JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /oscestations/.test(k))) || '[]');
  const st = raw.find(x => x.id === 'osce-t145');
  st.questions[0].marking_points = [{ text: '# History', marks: 1 }, { text: 'Asks about pain', marks: 1 }];
  localStorage.setItem(Object.keys(localStorage).find(k => /oscestations/.test(k)), JSON.stringify(raw));
  return (await Backend.getOsceStation('osce-t145')).questions[0].marking_points;
});
say('a station already saved with objects is read back as strings',
  JSON.stringify(repaired) === '["# History","Asks about pain"]', JSON.stringify(repaired));
const be = readFileSync('js/backend.js', 'utf8');
/* Guarded where storage is written, for every caller, both backends. */
say('  and nothing can store objects again: the write path converts too',
  /function withOsceCounts\(meta\) \{\s*\n\s*meta = withPointStrings\(meta\);/.test(be)
  && (be.match(/return withPointStrings\(/g) || []).length === 2);

/* ---------------------------------------------------------------- */
sec('5. STAMPS');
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
