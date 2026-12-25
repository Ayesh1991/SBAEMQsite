/* t154 — the Editor area, redrawn.

   The queue, one set, and the flagged questions. t122, t123, t145 and t148
   still hold the behaviour that was there; this file is about what is new.

   §1 the queue: counts that are right, courses by name, and a filter that
      is still set when you come back from a set.
   §2 a set: every question one press away, and moving that way saves too.
   §3 submitting a part-read set says so, before it publishes.
   §4 on a phone Next stays in reach, the app's own menu gets out of the
      way, and nothing scrolls sideways.
   §5 a flagged question: the reason, the form, and what became of it.
   §6 THE TALLY IS WHAT AN EDITOR IS PAID BY. The live database hands back
      at most 1000 rows a request, so it stopped counting there, and named
      every colleague by an id. Tested against a stand-in that caps too.
   §7 one set of rules in the stylesheet, and the stamps. */
import { readFileSync } from 'node:fs';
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
});
const p = await ctx.newPage();
const errors = []; p.on('pageerror', e => errors.push(e.message));
const go = async (hash, wait = 1100) => {
  await p.evaluate(h => { if (location.hash === h) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = h; }, hash);
  await p.waitForTimeout(wait);
};
const text = sel => p.evaluate(s => (document.querySelector(s)?.innerText || '').replace(/\s+/g, ' ').trim(), sel);

await p.goto(B + '/index.html#/auth', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1000);
await p.click('#auth-toggle'); await p.waitForTimeout(300);
await p.fill('input[name=name]', 'Dr Editor'); await p.fill('input[name=email]', 'ayeshmantha@gmail.com');
await p.fill('input[name=password]', 'Lotus-pond-41');
await p.click('#auth-form button[type=submit]'); await p.waitForTimeout(1700);
await p.evaluate(async () => {
  const sba = n => ({ stem: 'Stem ' + n, lead: 'What next?', options: ['One', 'Two', 'Three'], answer: 0, explanation: 'Because.' });
  for (let i = 1; i <= 7; i++) await Backend.publishPaper({ id: 'ed-' + i, title: 'Waiting paper ' + i, categoryId: 'obstetrics',
    topicId: 't-' + i, sba: 3, emq: 0, tf: i === 7 ? 2 : 0, tracks: ['pgim-og-2'], content: { topic: 'Waiting ' + i, sba: [sba(1), sba(2), sba(3)],
      /* the older shape, with its statements in `stems` */
      ...(i === 7 ? { tf: [{ lead: 'Regarding x:', stems: [{ stem: 'a', answer: true }, { stem: 'b', answer: false }] }] } : {}) } });
  await Backend.publishOsceStation({ id: 'ed-osce', topic: 'Waiting station', scenario: 's', tracks: ['pgim-og-2'],
    questions: [{ prompt: 'p', marks: 10, marking_points: ['one'] }] });
  const key = Object.keys(localStorage).find(k => /published$/.test(k)), all = JSON.parse(localStorage.getItem(key));
  all.find(x => x.id === 'ed-2').review_status = 'in_review'; localStorage.setItem(key, JSON.stringify(all));
  localStorage.setItem(key.replace('published', 'qedits'), JSON.stringify({
    'ed-1:SBA:2': { flagged: true, flag_note: 'Two options are <b>right</b>.' }, 'ed-3:SBA:1': { flagged: true } }));
  Data.bustPapers();
});

/* ---------------------------------------------------------------- */
sec('1. THE QUEUE');
await go('#/editor');
const tiles = await p.evaluate(() => [...document.querySelectorAll('.er-stats strong')].map(x => x.textContent));
say('it counts the sets', tiles[0] === '8', tiles[0]);
/* 7 papers of 3, two T/F statements kept in `stems`, one OSCE question */
say('  and every question in them, whichever shape the file used', tiles[1] === '24', tiles[1]);
say('a course is named, not shown as an id', await p.evaluate(() => {
  const t = document.querySelector('.er-card-foot span').textContent; return t !== 'pgim-og-2' && t.length > 0; }), await text('.er-card-foot span'));
say('a part-read set says so, and only that one', await p.evaluate(() => document.querySelectorAll('.er-status.is-part').length) === 1);
const shown = () => p.evaluate(() => document.querySelectorAll('.er-card').length);
await p.click('[data-kind="osce_stations"]');
say('the stations can be shown alone', await shown() === 1);
await go('#/editor/flagged'); await go('#/editor');
say('  and still are after leaving and coming back', await shown() === 1);
await p.click('[data-kind=""]'); await p.fill('#er-find', 'paper 4'); await p.waitForTimeout(150);
say('a set can be found by name', await shown() === 1);
await p.fill('#er-find', ''); await p.waitForTimeout(150);

/* ---------------------------------------------------------------- */
sec('2. ONE SET');
await go('#/editor/review/papers/ed-7');
say('there is a button for every question', await p.evaluate(() => document.querySelectorAll('#er-strip [data-go]').length) === 5);
await p.fill('[data-f="lead"]', 'CHANGED');
await p.click('[data-go="4"]'); await p.waitForTimeout(900);
say('pressing the last one goes there', /^Question 5 of 5/.test(await text('#er-count')), await text('#er-count'));
say('  having saved the one you left', await p.evaluate(() => JSON.parse(localStorage.getItem(
  Object.keys(localStorage).find(k => /published$/.test(k)))).find(x => x.id === 'ed-7').content.sba[0].lead) === 'CHANGED');
/* Moving is not reading: only Accept says "I read this one". */
say('  and without calling anything read', await p.evaluate(() => document.querySelectorAll('#er-strip .done').length) === 0);
say('the last question says it is the last', await text('#er-next') === 'Accept and finish');
await p.click('[data-go="0"]'); await p.waitForTimeout(300);
await p.click('#er-next'); await p.waitForTimeout(300);
say('accepting marks it read and moves on', /^Question 2 of 5 · 1 read/.test(await text('#er-count'))
  && await p.evaluate(() => document.querySelector('[data-go="0"]').classList.contains('done')));

/* ---------------------------------------------------------------- */
sec('3. SUBMITTING');
await p.click('[data-go="4"]'); await p.waitForTimeout(300); await p.click('#er-next'); await p.waitForTimeout(500);
const part = await text('.er-submit');
say('a part-read set says how much is unread, before it publishes', /You have read 2 of 5/.test(part) && /with 3 unread/.test(part), part.slice(0, 90));
say('  and nothing is published by getting there', await p.evaluate(async () =>
  (await Backend.listForReview()).some(x => x.id === 'ed-7')));

/* ---------------------------------------------------------------- */
sec('4. ON A PHONE');
await p.setViewportSize({ width: 390, height: 844 });
await go('#/editor/review/papers/ed-1');
const ph = await p.evaluate(() => { const r = document.querySelector('#er-next').getBoundingClientRect();
  return { inside: r.top > 0 && r.bottom <= innerHeight, tab: getComputedStyle(document.getElementById('tabbar')).display,
    small: [...document.querySelectorAll('.er-set button, .er-set .quiz-exit')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).map(b => b.id || b.className) }; });
say('Accept is on screen without scrolling', ph.inside);
say('  and the app\'s own menu is not beside it', ph.tab === 'none', ph.tab);
say('  and every button is big enough for a thumb', ph.small.length === 0, ph.small.join(', '));
const wide = [];
for (const r of ['#/editor', '#/editor/flagged', '#/editor/review/papers/ed-7', '#/editor/review/osce_stations/ed-osce']) {
  await go(r, 900);
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) wide.push(r + ' by ' + over);
}
say('no Editor page scrolls sideways', wide.length === 0, wide.join(' | '));
await p.setViewportSize({ width: 1300, height: 900 });

/* ---------------------------------------------------------------- */
sec('5. A FLAGGED QUESTION');
await go('#/editor/flagged');
const fl = await p.evaluate(() => [...document.querySelectorAll('.pr-flag')].map(x => x.innerText.replace(/\s+/g, ' ')));
say('it names the paper and the question', /Waiting paper 1 SBA, question 2/.test(fl[0]), fl[0]);
say('  shows the reason as text, never as markup', /Two options are <b>right<\/b>\./.test(fl[0]));
say('  and says when none was given', /No reason was given/.test(fl[1]));
await p.click('[data-pr-open="0"]'); await p.waitForTimeout(700);
say('the form opens with the question in it', await p.evaluate(() => document.querySelector('[data-p="stem"]').value) === 'Stem 2');
await p.click('[data-p="send"]'); await p.waitForTimeout(200);
say('it will not go without a reason', /cite the guideline/.test(await text('[data-pr-msg="0"]')));
await p.fill('[data-p="lead"]', 'What\nnow?'); await p.fill('[data-p="note"]', 'NICE NG133'); await p.click('[data-p="send"]'); await p.waitForTimeout(700);
say('  and is sent with one', /Sent/.test(await text('[data-pr-msg="0"]')) && await text('[data-pr-open="0"]') === 'Suggest a fix');
say('  with a one-line field still one line', await p.evaluate(async () => (await Backend.listMyProposals())[0].proposed.lead) === 'What now?');
await go('#/editor/flagged');
say('your suggestion is listed in words, not a status code', /Waiting paper 1 SBA, question 2 .*Waiting for the owner/.test(await text('.pr-mine')), await text('.pr-mine-row'));
say('no page threw', errors.length === 0, errors.slice(0, 3).join(' | '));

/* ---------------------------------------------------------------- */
sec('6. THE TALLY');
const c2 = await browser.newContext(), q = await c2.newPage();
await q.goto(B + '/sw.js');
await q.evaluate(() => {
  const mine = 'u-1', other = 'u-2';
  const T = { question_reviews: [...Array(2300).keys()].map(i => ({ question_key: 'k' + i, reviewed_by: i < 1700 ? mine : other })),
    user_directory: [{ id: mine, name: 'Dr One', user_no: 1 }, { id: other, name: 'Dr Two', user_no: 2 }],
    /* what an editor is allowed to see of accounts: nobody's but their own */
    profiles: [] };
  window.asked = [];
  const table = name => { let from = 0, to = 999; const o = {
    select() { return o; }, order(c) { window.asked.push(name + '.' + c); return o; }, range(a, b) { from = a; to = b; return o; },
    then(ok, no) { return Promise.resolve({ data: T[name].slice(from, Math.min(to + 1, from + 1000)), error: null }).then(ok, no); } }; return o; };
  window.AUREUM_CONFIG = { supabase: { url: 'https://example.invalid', anonKey: 'k' } };
  window.supabase = { createClient: () => ({ from: table, auth: { getUser: async () => ({ data: { user: { id: mine } } }), onAuthStateChange() {} } }) };
});
await q.addScriptTag({ url: B + '/js/backend.js' });
const tally = await q.evaluate(async () => ({ mode: Backend.mode, rows: await Backend.reviewCounts(), asked: window.asked }));
say('this is the live backend, not the one in the browser', tally.mode === 'cloud');
say('it counts past the first thousand', tally.rows.map(r => r.n).join() === '1700,600', tally.rows.map(r => r.name + ' ' + r.n).join(', '));
say('  in a fixed order, so no page repeats or skips a row', tally.asked.includes('question_reviews.question_key') && tally.asked.includes('question_reviews.reviewed_by'));
say('  and an editor sees a colleague\'s name', tally.rows[1].name === 'Dr Two');
await browser.close();

/* ---------------------------------------------------------------- */
sec('7. ONE SET OF RULES, AND THE STAMPS');
const css = readFileSync('css/styles.css', 'utf8');
const twice = ['.er-opt', '.er-card', '.er-f textarea', '.er-preview', '.pr-mine-row']
  .filter(s => css.split('\n').filter(l => l.startsWith(s + ' {')).length !== 1);
say('each part of the Editor area has one rule', twice.length === 0, twice.join(', '));
const html = readFileSync('index.html', 'utf8'), sw = readFileSync('sw.js', 'utf8');
const vs = [...new Set([...html.matchAll(/\?v=(\d+)/g)].map(m => m[1]))];
say('one version across every asset', vs.length === 1, vs.join(', '));
say('  the service worker agrees', sw.includes('aureum-v' + vs[0]));

console.log('\nfails=' + fails);
process.exit(fails ? 1 : 0);
