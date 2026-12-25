/* t156 — the developer's menu on a card, the editors' queue by course,
   and the dashboard's charts.

   §1 WHO SEES THE MENU: an admin. Not an editor, not a candidate, and the
      record behind it is refused by the backend as well as undrawn.
   §2 what it says: the dates, the reviewer, the edition, the history, and
      nothing invented when a date was never recorded.
   §3 UNPUBLISH IS NOT DELETE. The set leaves the candidates and lands in
      the review queue with its row, id and questions intact.
   §4 moving a set changes where it is, never what it is called: the keys a
      candidate's marks are filed under do not move.
   §5 the queue: one list per course, split by subject where a course has
      several, unfiled sets first and fileable in place.
   §6 the charts: nothing filled solid, the number on touch and by arrow
      key, the same figures as a table, and names where ids used to be.
   §7 the home page's wording, and the stamps. */
import { readFileSync } from 'node:fs';
import { launch } from './browser.mjs';
const B = process.argv[2] || 'http://127.0.0.1:8907';
let fails = 0;
const say = (w, c, x) => { console.log('  ' + (c ? '✓' : '✗') + ' ' + w + (x !== undefined && x !== '' ? ' — ' + x : '')); if (!c) fails++; };
const sec = t => console.log('\n======== ' + t + ' ========');

const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript(() => {
  let real;
  Object.defineProperty(window, 'AUREUM_CONFIG', { configurable: true, get() { return real; },
    set(v) { real = v; if (real) real.supabase = { url: '', anonKey: '' }; } });
  try { sessionStorage.setItem('aureum-passkey', '1'); } catch {}
});
const p = await ctx.newPage(); p.setDefaultTimeout(6000);
const errors = []; p.on('pageerror', e => errors.push(e.message));
const go = async (hash, wait = 1000) => {
  await p.evaluate(h => { if (location.hash === h) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = h; }, hash);
  await p.waitForTimeout(wait);
};
const text = sel => p.evaluate(s => (document.querySelector(s)?.innerText || '').replace(/\s+/g, ' ').trim(), sel);
const fact = k => p.evaluate(k => [...document.querySelectorAll('.sa-facts > div')].find(d => d.querySelector('dt').textContent === k)?.querySelector('dd').innerText.replace(/\s+/g, ' ') || '', k);
const signUp = async (name, email) => {
  await go('#/auth', 700); await p.click('#auth-toggle'); await p.waitForTimeout(300);
  await p.fill('input[name=name]', name); await p.fill('input[name=email]', email); await p.fill('input[name=password]', 'Lotus-pond-41');
  await p.click('#auth-form button[type=submit]'); await p.waitForTimeout(1500);
};

await p.goto(B + '/index.html#/', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1200);
sec('7a. THE HOME PAGE');
const home = await text('.lp-say');
say('Registrars are who the MD is for', /Practice for Registrars preparing for the PGIM MD/.test(home) && !/Senior Registrars sitting/i.test(home));
say('Senior Registrars are offered MRCOG Part 2 and Part 3', /Senior Registrars who have passed the MD can use it for MRCOG Part 2 and Part 3/.test(home));
say('final-year students are told their course is being built', /Final-year medical students: an MBBS course is being built/.test(home));

await signUp('Dr Developer', 'ayeshmantha@gmail.com');
const K = await p.evaluate(async () => {
  const q = { stem: 'Stem', lead: 'What next?', options: ['One', 'Two', 'Three'], answer: 0, explanation: 'Because.' };
  await Backend.saveTrack({ id: 'mbbs-t', name: 'Final MBBS', short: 'Final MBBS', stage: 'mbbs-final', subjects: ['medicine', 'surgery'], sort: 30, isLive: false, isFree: true, positions: [] });
  const syl = await Data.loadSyllabus(), c = syl.categories[0], s = c.sections[0], ts = c.sections.flatMap(x => x.topics.map(t => [c.id, x.id, t.id]));
  const pub = (id, title, x = {}) => Backend.publishPaper({ id, title, source: 'Guideline', categoryId: c.id, sectionId: s.id, topicId: s.topics[0].id,
    sba: 1, emq: 0, tf: 0, tracks: ['pgim-og-2'], content: { topic: title, sba: [q] }, ...x });
  await pub('m-1', 'Managed paper'); await pub('m-2', 'Waiting paper', { sba: 0, tf: 2, content: { topic: 'x', sba: [], tf: [{ lead: 'l', statements: [{ stem: 'a', answer: true }, { stem: 'b', answer: false }] }] } });
  await pub('m-3', 'Old paper');
  await pub('f-1', 'Heart failure', { tracks: ['mbbs-t'], subject: 'medicine' });
  await pub('f-2', 'Burns', { tracks: ['mbbs-t'] });
  await pub('u-1', 'Homeless paper');
  await Backend.submitReview('papers', 'm-1', ['m-1:SBA:1']);
  const store = Object.keys(localStorage).find(k => /published$/.test(k)).replace('published', '');
  const l = JSON.parse(localStorage.getItem(store + 'published'));
  l.find(x => x.id === 'u-1').tracks = []; l.find(x => x.id === 'u-1').subject = null; l.find(x => x.id === 'f-2').subject = null;
  const old = l.find(x => x.id === 'm-3'); old.review_status = 'published'; delete old.reviewed_at; delete old.reviewed_by;
  localStorage.setItem(store + 'published', JSON.stringify(l));
  Data.bustPapers(); Course.bust(); await Course.load();
  return { store, other: ts.find(t => t[2] !== s.topics[0].id) };
});

/* ---------------------------------------------------------------- */
sec('1-2. THE MENU ON A CARD');
await go('#/library', 1500);
const card = await p.evaluate(() => { const c = document.querySelector('.paper-card[href="#/paper/m-1"]'), b = c?.parentElement.querySelector('.sa-open');
  return { there: !!b, inside: !!c?.querySelector('button'), name: b?.getAttribute('aria-label'), total: document.querySelectorAll('#lib-tree .paper-card').length, menus: document.querySelectorAll('#lib-tree .sa-open').length }; });
say('every card has the button, beside the link and never inside it', card.there && !card.inside && card.total === card.menus && card.total > 2, JSON.stringify(card));
say('  a set no candidate can see yet says so', /Not published/.test(await p.evaluate(() => document.querySelector('.paper-card[href="#/paper/m-2"]').textContent)));
await p.evaluate(() => { document.querySelectorAll('.chapter-section').forEach(d => { d.open = true; }); }); await p.waitForTimeout(500);
await p.click('.sa-open[data-set-id="m-1"]'); await p.waitForTimeout(700);
say('it opens a panel over the page, and the paper is not opened', await p.evaluate(() => document.querySelector('.sa-panel').open && location.hash === '#/library'));
const today = await p.evaluate(() => new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }));
say('published, reviewed and by whom', await fact('Published') === today && await fact('Reviewed') === today && await fact('Reviewed by') === 'Dr Developer');
say('the edition, the course, the topic and the counts', await fact('Edition') === '1st' && await fact('Course') === 'O&G Part 2' && !!(await fact('Topic')) && await fact('Questions') === '1 SBA');
say('the history, newest first', /^Reviewed and published/.test(await text('.sa-log')) && /Added to the bank/.test(await text('.sa-log')));
await p.keyboard.press('Escape'); await p.waitForTimeout(300);
say('Escape closes it', await p.evaluate(() => !document.querySelector('.sa-panel')));
await p.click('.sa-open[data-set-id="m-3"]'); await p.waitForTimeout(600);
say('a set from before reviews says that, and invents no reviewer', /before sets were reviewed/.test(await fact('Published')) && await fact('Reviewed') === 'Not reviewed' && await fact('Reviewed by') === '');
await p.click('.sa-x'); await p.waitForTimeout(300);

/* ---------------------------------------------------------------- */
sec('3. ARCHIVE, AND UNPUBLISH WITHOUT DELETING');
const row = id => p.evaluate(([k, id]) => JSON.parse(localStorage.getItem(k + 'published')).find(x => x.id === id) || null, [K.store, id]);
const before = await row('m-1');
await p.click('.sa-open[data-set-id="m-1"]'); await p.waitForTimeout(600);
await p.click('[data-act=archive]'); await p.waitForTimeout(150);
say('nothing happens until it is confirmed', !(await row('m-1')).archivedAt && /stays readable/.test(await text('.sa-form')));
await p.click('.sa-form [data-go]'); await p.waitForTimeout(700);
say('archived, with the date', !!(await row('m-1')).archivedAt && await text('.sa-state') === 'Archived');
await p.click('[data-act=archive]'); await p.click('.sa-form [data-go]'); await p.waitForTimeout(700);
say('  and restored', !(await row('m-1')).archivedAt && await text('.sa-state') === 'Published');
await p.click('[data-act=hide]'); await p.click('.sa-form [data-go]'); await p.waitForTimeout(700);
const after = await row('m-1');
say('unpublished: a draft again, and every question is still there', after.review_status === 'draft' && JSON.stringify(after.content) === JSON.stringify(before.content));
say('  it is back in the editors’ queue', await p.evaluate(async () => (await Backend.listForReview()).some(x => x.id === 'm-1')));
say('  and the panel offers the way back', /Review and publish/.test(await text('.sa-acts')));
say('the history has every step', /^Unpublished.*Restored from the archive.*Archived.*Reviewed and published.*Added/.test(await text('.sa-log')), await text('.sa-log'));

sec('4. MOVING');
await p.click('[data-act=move]'); await p.waitForTimeout(500);
await p.selectOption('.sa-form [data-c]', 'mbbs-t'); await p.waitForTimeout(400);
say('a course of several subjects asks which', await p.evaluate(() => !document.querySelector('[data-sw]').hidden));
await p.click('.sa-form [data-go]'); await p.waitForTimeout(200);
say('  and will not guess', /Choose a subject/.test(await text('.sa-msg')) && (await row('m-1')).tracks.join() === 'pgim-og-2');
say('  a course with no syllabus says what that means', /no syllabus yet/.test(await text('[data-tn]')));
await p.selectOption('.sa-form [data-c]', 'pgim-og-2'); await p.waitForTimeout(400);
await p.selectOption('.sa-form [data-t]', K.other.join('|')); await p.click('.sa-form [data-go]'); await p.waitForTimeout(700);
const moved = await row('m-1');
say('moved to another topic, same id, so every mark stays attached', moved.topicId === K.other[2] && moved.sectionId === K.other[1] && moved.id === 'm-1' && JSON.stringify(moved.content) === JSON.stringify(before.content));
await p.click('.sa-x'); await p.waitForTimeout(1200);
say('closing redraws the library where you were', await p.evaluate(() => document.querySelectorAll('.chapter-section[open]').length > 0 && location.hash === '#/library'));

/* ---------------------------------------------------------------- */
sec('5. THE QUEUE, BY COURSE');
await go('#/editor/review', 1200);
const lists = await p.evaluate(() => [...document.querySelectorAll('.er-course')].map(d => d.querySelector('strong').textContent + ': ' + [...d.querySelectorAll('.er-card h3')].map(h => h.textContent).join(', ')));
say('one list per course, unfiled first, a course not open yet included', /^Not filed under a course: Homeless paper$/.test(lists[0]) && /^O&G Part 2: /.test(lists[1]) && /^Final MBBS: /.test(lists[2]) && lists.length === 3, lists.join(' | '));
say('no set is in two lists', new Set(lists.join(', ').match(/Managed|Waiting/g)).size === 2 && lists.join().match(/Managed/g).length === 1);
say('a paper of only true or false is not "0 questions"', /Waiting paper Paper, 2 questions/.test((await text('#er-cards'))));
say('subjects inside the course that has several', (await p.evaluate(() => [...document.querySelectorAll('.er-sub')].map(h => h.textContent.trim()).join('|'))) === 'No subject set 1|Medicine 1');
await p.selectOption('.er-file[data-file=""] [name=c]', 'mbbs-t');
await p.selectOption('.er-file[data-file=""] [name=s]', 'surgery'); await p.click('.er-file[data-file=""] button'); await p.waitForTimeout(900);
const filed = await row('u-1');
say('an unfiled set is filed from here, course and subject', filed.tracks.join() === 'mbbs-t' && filed.subject === 'surgery' && !/Not filed/.test(await text('#er-cards')));
await p.click('.er-course summary'); await p.waitForTimeout(200); await go('#/library', 700); await go('#/editor/review', 900);
say('a list you closed stays closed', await p.evaluate(() => !document.querySelector('.er-course').open));
await p.selectOption('#er-course', 'mbbs-t'); await p.waitForTimeout(200);
say('and one course can be shown alone', await p.evaluate(() => document.querySelectorAll('.er-course').length === 1 && /Final MBBS/.test(document.querySelector('.er-course').innerText)));

/* ---------------------------------------------------------------- */
sec('6. THE CHARTS');
await p.evaluate(async () => {
  const day = 864e5, now = Date.now();
  for (let i = 0; i < 60; i++) { const pc = 40 + (i % 9) * 6;
    await Backend.saveOsceAttempt({ id: 'o' + i, station_id: 'osce-shoulder-dystocia--e2', ...(i % 2 ? { station: { topic: 'Consent for hysterectomy', pass_mark: 14 } } : {}),
      created: now - (60 - i) * day, result: { percent: pc, total: pc / 5, max: 20, pass: pc >= 70 } }); }
  for (let i = 0; i < 12; i++) await Backend.saveMockResult({ id: 'k' + i, date: new Date(now - (12 - i) * 3 * day).toISOString(), percent: 50 + i * 3, total: 10, correct: 5, xpGained: 5, detail: [] });
});
await go('#/dashboard', 2200);
const fills = await p.evaluate(() => [...document.querySelectorAll('.cx-line')].map(l => getComputedStyle(l).fill));
say('three timelines or two, and no line is filled in', fills.length >= 2 && fills.every(f => f === 'none'), fills.join());
say('a long history opens on its last thirty', await p.evaluate(() => document.querySelectorAll('#os-line .cx-dot').length === 30 && document.querySelector('#os-line [aria-pressed=true]').textContent === 'Last 30'));
await p.evaluate(() => [...document.querySelectorAll('#os-line .cx-seg button')].find(b => b.textContent === 'All').click()); await p.waitForTimeout(100);
say('  and shows all of it when asked', await p.evaluate(() => document.querySelectorAll('#os-line .cx-dot').length === 60));
await p.evaluate(() => document.querySelector('#os-line').scrollIntoView({ block: 'center' })); await p.waitForTimeout(600);
const box = await (await p.$('#os-line .cx-plot')).boundingBox();
await p.mouse.move(box.x + box.width / 2, box.y + 80); await p.waitForTimeout(100);
say('the number is on the mark', /^\d+%/.test(await text('#os-line .cx-tip')) && await p.evaluate(() => !document.querySelector('#os-line .cx-tip').hidden), await text('#os-line .cx-tip'));
await p.focus('#os-spread .cx-plot'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(100);
say('  and by arrow key, read out', /station/.test(await p.evaluate(() => document.querySelector('#os-spread .cx-live').textContent)));
say('nothing leaves its card, labels included', await p.evaluate(() => [...document.querySelectorAll('.cx-svg text')].every(t => { const r = t.getBoundingClientRect(), c = t.closest('.card').getBoundingClientRect(); return r.left >= c.left && r.right <= c.right + 1; })));
await p.click('#os-line .cx-swap'); await p.waitForTimeout(150);
say('the same figures as a table', await p.evaluate(() => document.querySelectorAll('#os-line tbody tr').length === 60 && document.querySelector('#os-line .cx-plot').hidden));
const names = await p.evaluate(() => [...document.querySelectorAll('.st-name')].map(n => n.textContent));
say('stations have names, not ids', names.length > 4 && names.every(n => !/osce-|--/.test(n)) && names.includes('Shoulder dystocia'), [...new Set(names)].join(', '));
say('the calendar has a square for today', await p.evaluate(() => /practised on \d+ of the last 30 days/.test(document.querySelector('#dash-days').innerText) && document.querySelectorAll('#day-grid rect').length > 60));
await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(500);
say('on a phone the chart is redrawn, not shrunk', await p.evaluate(() => { const s = document.querySelector('#os-spread .cx-svg'); return s.getBoundingClientRect().width <= 340 && parseFloat(getComputedStyle(s.querySelector('text')).fontSize) > 11 && document.documentElement.scrollWidth <= innerWidth; }));
await p.setViewportSize({ width: 1300, height: 900 });
const cov = readFileSync('css/styles.css', 'utf8');
say('the coverage levels are fills, not text colours', /\.cov-card\.cov-low[^}]*--lv-fill: rgb\(var\(--gold-rgb\)\)/.test(cov) && !/\.cov-low \.cov-ring \{ color: var\(--bad\)/.test(cov));

/* ---------------------------------------------------------------- */
sec('1b. NOBODY ELSE');
await p.evaluate(async () => { await Backend.submitReview('papers', 'm-1', []); await Backend.signOut(); }); await go('#/', 600);
await p.reload(); await p.waitForTimeout(1200);
await signUp('A Candidate', 'cand@example.com');
await go('#/library', 1300);
say('a candidate has cards and no menu, and the wrapper is not there either', await p.evaluate(() => document.querySelectorAll('.paper-card').length > 0 && !document.querySelector('.sa-open, .paper-cell')));
const refused = async () => p.evaluate(async () => { const out = [];
  for (const f of [() => Backend.contentRecord('papers', 'm-1'), () => Backend.withdrawSet('papers', 'm-1')]) { try { await f(); out.push('allowed'); } catch { out.push('refused'); } } return out.join(); });
say('  and the record is refused, not only undrawn', await refused() === 'refused,refused');
await p.evaluate(k => { const u = JSON.parse(localStorage.getItem(k + 'users')); Object.values(u).find(x => x.email === 'cand@example.com').role = 'editor'; localStorage.setItem(k + 'users', JSON.stringify(u)); }, K.store);
await p.reload(); await p.waitForTimeout(1200); await go('#/editor/review', 1000);
say('an editor sees the queue and still no menu', await p.evaluate(() => !!document.querySelector('.er-card') && !document.querySelector('.sa-open')) && await refused() === 'refused,refused');

/* ---------------------------------------------------------------- */
sec('7. THE STAMPS');
const html = readFileSync('index.html', 'utf8'), sw = readFileSync('sw.js', 'utf8'), sql = readFileSync('supabase/schema.sql', 'utf8');
const vs = [...new Set([...html.matchAll(/\?v=(\d+)/g)].map(m => m[1]))];
say('one version across every asset', vs.join() === '156', vs.join(', '));
say('  the service worker agrees', /aureum-v156/.test(sw));
say('the history is written by a trigger and nobody may edit it', /create trigger papers_log after insert or update or delete/.test(sql) && (sql.match(/on public\.content_log for /g) || []).join() === 'on public.content_log for ');
say('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
await browser.close();
console.log('\nfails=' + fails); process.exit(fails ? 1 : 0);
