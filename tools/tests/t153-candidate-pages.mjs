/* t153 — the candidate's pages, redrawn.

   The second of the four design releases: landing, dashboard, library,
   paper, question, results, OSCE bank and flashcards. Mostly a new look,
   but five things on these pages now BEHAVE differently, and they are what
   this file is about.

   §1 the dashboard offers the set you left half done — the right one, and
      never one from a course you are not on.
   §2 searching from the dashboard lands in the library, already searched.
   §3 a date that has passed is not a countdown. The site's own default had
      passed, so every newcomer was told their exam was weeks ago.
   §4 the paper page and the question screen say how far you have got.
   §5 on a phone, the question list is a strip and Next is always in reach,
      and nothing scrolls sideways.
   §6 the landing page names only courses that are open.
   §7 a station card is one shape. Two rules claimed `.os-card`, and the
      later one centred everything on it.
   §8 every icon asked for exists; an unknown one draws the "more" bars.
   §9 the stamps. */
import { readFileSync, readdirSync } from 'node:fs';
import { launch } from './browser.mjs';
const B = process.argv[2] || 'http://127.0.0.1:8907';
let fails = 0;
const say = (w, c, x) => { console.log('  ' + (c ? '✓' : '✗') + ' ' + w + (x !== undefined ? ' — ' + x : '')); if (!c) fails++; };
const sec = t => console.log('\n======== ' + t + ' ========');

const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript(() => {
  let real;
  Object.defineProperty(window, 'AUREUM_CONFIG', { configurable: true, get() { return real; },
    set(v) { real = v; if (real) real.supabase = { url: '', anonKey: '' }; } });
  try { sessionStorage.setItem('aureum-passkey', '1'); } catch {}
});
const p = await ctx.newPage();
const errors = []; p.on('pageerror', e => errors.push(e.message));
const go = async (hash, wait = 1000) => {
  await p.evaluate(h => { if (location.hash === h) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = h; }, hash);
  await p.waitForTimeout(wait);
};
const iso = days => { const d = new Date(Date.now() + days * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

await p.goto(B + '/index.html#/auth', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1000);
await p.click('#auth-toggle'); await p.waitForTimeout(300);
await p.fill('input[name=name]', 'Dr Pages'); await p.fill('input[name=email]', 'ayeshmantha@gmail.com');
await p.fill('input[name=password]', 'Lotus-pond-41');
await p.click('#auth-form button[type=submit]'); await p.waitForTimeout(1700);
await p.evaluate(async () => {
  const q = n => ({ stem: 'Stem ' + n, lead: 'What next?', options: ['One', 'Two', 'Three', 'Four', 'Five'], answer: 0, explanation: 'Because.' });
  const paper = (id, title, tracks) => Backend.publishPaper({ id, title, categoryId: 'obstetrics', sectionId: 'obs-antenatal',
    topicId: 't-preconception', sba: 12, emq: 0, tf: 0, tracks, content: { topic: title, sba: Array.from({ length: 12 }, (_, i) => q(i + 1)) } });
  await paper('p-mine', 'Placenta accreta', ['pgim-og-2']);
  await paper('p-other', 'Paediatric fluids', ['mbbs-final']);
  await Backend.publishOsceStation({ id: 'p-osce', topic: 'Consent', scenario: 'Take consent.', tracks: ['pgim-og-2'], minutes: 15,
    questions: [{ prompt: 'Begin', marks: 10, marking_points: ['Introduces self'] }] });
  await Backend.saveTrack({ id: 'p-shut', name: 'A course not open yet', short: 'Shut', stage: 'pg-exit', subjects: [], sort: 90, isLive: false, isFree: true, positions: [] });
  Data.bustPapers();
});

/* ---------------------------------------------------------------- */
sec('1. CARRY ON WHERE YOU STOPPED');
const hero = () => p.evaluate(() => ({ text: (document.querySelector('.dash-hero') || {}).innerText || '',
  resume: document.getElementById('dash-resume')?.getAttribute('href') || null }));
await go('#/dashboard');
let h = await hero();
say('nothing begun: no Resume, and a way in', !h.resume && /Choose a paper/.test(h.text));
const save = (key, answered, total) => p.evaluate(([key, answered, total]) => Backend.saveSession(key, {
  answers: Array.from({ length: total }, (_, i) => i < answered ? 0 : null), revealed: Array.from({ length: total }, (_, i) => i < answered),
  flags: [], index: Math.min(answered, total - 1), mode: 'study', kind: 'SBA', answered, total }), [key, answered, total]);
await save('p-mine:SBA:study', 5, 12); await p.waitForTimeout(20);
await save('p-other:SBA:study', 3, 12);
await go('#/library', 500); await go('#/dashboard');
h = await hero();
say('a set half done: it is named, with how far you got', /Placenta accreta/.test(h.text) && /5 of 12/.test(h.text), h.text.split('\n').slice(0, 3).join(' · '));
say('  and Resume opens that sitting', h.resume === '#/quiz/p-mine/SBA/study', h.resume);
say('  a newer one from another course is not offered', !/Paediatric/.test(h.text));
await p.click('#dash-resume'); await p.waitForTimeout(1200);
say('  on the question you had reached', await p.evaluate(() => /Question 6 of 12/.test(document.querySelector('.q-number')?.textContent || '')));
await save('p-mine:SBA:study', 12, 12);
await go('#/library', 500); await go('#/dashboard');
h = await hero();
say('a set with nothing left to answer is not "unfinished"', !h.resume);

/* ---------------------------------------------------------------- */
sec('2. SEARCH FROM THE DASHBOARD');
await p.fill('#dash-search input', 'accreta'); await p.press('#dash-search input', 'Enter'); await p.waitForTimeout(1200);
const found = await p.evaluate(() => ({ hash: location.hash, q: document.getElementById('lib-search')?.value,
  hit: /Placenta accreta/.test(document.getElementById('lib-results')?.innerText || document.getElementById('view').innerText) }));
say('it opens the library with the words already in the box', found.hash === '#/library' && found.q === 'accreta' && found.hit, JSON.stringify(found));
await go('#/dashboard', 600); await go('#/library');
say('  once: coming back later is a clean library', await p.evaluate(() => document.getElementById('lib-search')?.value === ''));

/* ---------------------------------------------------------------- */
sec('3. THE EXAM DATE');
await go('#/dashboard');
const days = () => p.evaluate(() => { const n = document.getElementById('exam-days'); return { shown: !!n && n.getClientRects().length > 0, n: n?.textContent, words: document.getElementById('exam-words')?.textContent }; });
const setDate = async v => { await p.fill('#dash-exam-date', v); await p.dispatchEvent('#dash-exam-date', 'change'); await p.waitForTimeout(1500); };
await setDate(iso(-20));
let d = await days();
say('a date that has passed asks for the next one', !d.shown && /When is your exam/.test(d.words), JSON.stringify(d));
await setDate(iso(40));
d = await days();
say('a date to come counts down', d.shown && d.n === '40' && /days to your exam/.test(d.words), JSON.stringify(d));
await go('#/');
say('  and the landing page counts to the same day', await p.evaluate(() => document.getElementById('cd-num')?.textContent === '40'));

/* ---------------------------------------------------------------- */
sec('4. HOW FAR YOU HAVE GOT');
await save('p-mine:SBA:study', 5, 12);
await go('#/paper/p-mine');
const card = await p.evaluate(() => (document.querySelector('.run-card') || {}).innerText.replace(/\s+/g, ' '));
say('the paper page says it can be resumed, and how much is done', /Resume study/.test(card) && /5 of 12 done/.test(card), card);
await go('#/quiz/p-mine/SBA/study', 1300);
const prog = () => p.evaluate(() => ({ n: document.getElementById('nav-answered')?.textContent, w: document.querySelector('.quiz-progressbar span')?.style.width }));
const before = await prog();
await p.click('.q-option:nth-child(2)'); await p.waitForTimeout(400);
const after = await prog();
say('study mode counts an answer when it is given, not on the next question', /^5 /.test(before.n) && /^6 /.test(after.n) && parseFloat(after.w) > parseFloat(before.w), JSON.stringify([before, after]));
say('  the verdict names the right answer in words', await p.evaluate(() => /Not quite\. The answer is A/.test(document.getElementById('q-feedback')?.innerText || '')));

/* ---------------------------------------------------------------- */
sec('5. ON A PHONE');
await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(300);
await go('#/library', 500); await go('#/quiz/p-mine/SBA/study', 1300);
const ph = await p.evaluate(() => {
  const r = s => document.querySelector(s)?.getBoundingClientRect();
  const foot = r('.quiz-foot'), cells = [...document.querySelectorAll('.palette-grid [data-goto]')], tops = new Set(cells.map(c => Math.round(c.getBoundingClientRect().top)));
  const cur = document.querySelector('.palette-grid .current')?.getBoundingClientRect(), q = r('.quiz-question');
  const over = document.elementFromPoint(foot.left + foot.width - 60, foot.bottom - 34);
  return { row: tops.size === 1 && cells.length === 12, above: cells[0].getBoundingClientRect().bottom <= q.top + 1,
    cur: !!cur && cur.left >= 0 && cur.right <= innerWidth, foot: foot.bottom <= innerHeight + 1 && foot.top < innerHeight,
    clear: !!over?.closest('.quiz-foot'), tabs: !!r('#tabbar')?.height };
});
say('the question list is one row above the question', ph.row && ph.above, JSON.stringify(ph));
say('  with the question you are on in view', ph.cur);
say('Next is on screen without scrolling, with nothing over it', ph.foot && ph.clear && !ph.tabs);
const wide = [];
for (const r of ['#/', '#/dashboard', '#/library', '#/paper/p-mine', '#/quiz/p-mine/SBA/study', '#/osce', '#/cards', '#/simulator']) {
  await go(r, 800);
  const o = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (o > 0) wide.push(r + ' ' + o);
}
say('none of these pages scrolls sideways', wide.length === 0, wide.join(' | '));
await p.setViewportSize({ width: 1300, height: 900 });

/* ---------------------------------------------------------------- */
sec('6. THE LANDING PAGE NAMES OPEN COURSES');
await go('#/', 1300);
const lp = await p.evaluate(() => ({ text: document.getElementById('lp-courses')?.innerText || '', live: Course.live().map(c => c.name) }));
say('every open course is named', lp.live.length > 0 && lp.live.every(n => lp.text.includes(n)), lp.live.join(' | '));
say('  and one still being filled is not', !/not open yet/.test(lp.text));

/* ---------------------------------------------------------------- */
sec('7. ONE SHAPE FOR A STATION CARD');
await go('#/osce', 1300);
const st = await p.evaluate(() => { const c = document.querySelector('.os-card[data-st="p-osce"]'), s = getComputedStyle(c);
  return { display: s.display, align: s.textAlign, left: Math.round(c.querySelector('h3').getBoundingClientRect().left - c.getBoundingClientRect().left) }; });
say('the topic starts at the left edge, in a column', st.display === 'flex' && st.align !== 'center' && st.left < 30, JSON.stringify(st));
const css = readFileSync('css/styles.css', 'utf8');
say('  and one rule draws the card', (css.match(/^\.os-card \{/gm) || []).length === 1);

/* ---------------------------------------------------------------- */
sec('8. EVERY ICON EXISTS');
const names = await p.evaluate(() => Icon.names);
const asked = new Set();
for (const f of readdirSync('js')) for (const m of readFileSync('js/' + f, 'utf8').matchAll(/Icon\.(?:svg|tile)\('([a-z]+)'/g)) asked.add(m[1]);
const missing = [...asked].filter(n => !names.includes(n));
say('no page asks for one that was never drawn', asked.size > 10 && missing.length === 0, asked.size + ' used' + (missing.length ? ', missing ' + missing : ''));

say('and no page threw', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();

/* ---------------------------------------------------------------- */
sec('9. STAMPS');
const html = readFileSync('index.html', 'utf8'), sw = readFileSync('sw.js', 'utf8');
const vs = [...new Set([...html.matchAll(/\?v=(\d+)/g)].map(m => m[1]))];
say('one version across every asset', vs.length === 1, vs.join(', '));
say('  the service worker agrees', sw.includes('aureum-v' + vs[0]));

console.log('\nfails=' + fails);
process.exit(fails ? 1 : 0);
