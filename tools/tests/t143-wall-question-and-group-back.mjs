/* t143 — the question in the post, and a way out of a group.

   §1 IS THE ONE WITH A TRADE-OFF IN IT. A question shared to the wall was
   collapsed behind "show the question", so everybody being asked about it
   had to click to see what they were being asked. On Facebook the thing
   being discussed is in the post; here it is now too.

   But the collapse was not an accident. The question snapshot and its
   rationale are the heaviest fields on a post, the list read leaves them
   out on purpose (EGRESS in js/backend.js), and Supabase egress is the
   bill the sponsor pre-roll exists to pay. Rendering every shell `open`
   would have fired each one's toggle on insertion and fetched all of
   them. So they are shown open and FETCHED AS THEY COME NEAR THE SCREEN.
   §1 counts the fetches: what loads is what is read.

   §2 IS WHAT A FEED DOES CONSTANTLY. Every poll and every like repaints
   the whole wall. A question already fetched has to come back from the
   post object, not from the network, and not via a "Loading…" flash
   rippling down the feed each time somebody taps Like.

   §3 IS THE SMALL ONE. Every page one level down has a way back — a paper
   has "← Theory", the not-a-member page has "← Your groups" — and the
   group page itself did not. */
import { launch } from './browser.mjs';
import { readFileSync } from 'node:fs';
const B = process.argv[2] || 'http://127.0.0.1:8907';
const bad = [];
let fails = 0;
const say = (w, c, x) => { console.log('  ' + (c ? '✓' : '✗') + ' ' + w + (x !== undefined ? ' — ' + x : '')); if (!c) fails++; };
const sec = t => console.log('\n======== ' + t + ' ========');

const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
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

const N = 25;
const feed = await page.evaluate(async (N) => {
  for (let i = 0; i < N; i++) await Backend.addDiscussion({ topic: 'Post ' + i, kind: 'question',
    questionKey: 'p:SBA:' + i, paperTitle: 'Paper ' + i,
    question: { stem: 'STEM-' + i, options: ['a', 'b', 'c', 'd', 'e'], answer: 0, rationale: 'R' + i, hook: 'H' + i } });
  /* Count what actually goes to the network for a question body. */
  window.__qf = 0;
  const real = Backend.getDiscussionQuestion;
  Backend.getDiscussionQuestion = async id => { window.__qf++; return real(id); };
  const host = document.querySelector('#view') || document.body;
  host.innerHTML = ''; window.scrollTo(0, 0);
  await TeaRoom._reload();
  await TeaRoom.renderPanel(host);
  await new Promise(r => setTimeout(r, 1800));
  const out = {
    shells: host.querySelectorAll('[data-q-shell]').length,
    open: [...host.querySelectorAll('[data-q-shell]')].every(d => d.open),
    stem: (host.querySelector('.tw-q-stem') || {}).textContent || '',
    opts: host.querySelectorAll('.tw-q-opts li').length > 0,
    label: getComputedStyle(host.querySelector('.tw-q-more'), '::after').content,
    onLoad: window.__qf
  };
  for (let y = 0; y < document.body.scrollHeight; y += 500) {
    window.scrollTo(0, y); await new Promise(r => setTimeout(r, 140));
  }
  /* Questions fetched near the end lengthen the page AFTER the sweep has
     measured it, which can leave the last post just below the screen —
     about one run in ten, on any release. A reader keeps scrolling; so
     does this, until the page stops growing. */
  for (let k = 0; k < 6; k++) {
    const h = document.body.scrollHeight;
    window.scrollTo(0, h); await new Promise(r => setTimeout(r, 350));
    if (document.body.scrollHeight === h) break;
  }
  await new Promise(r => setTimeout(r, 900));
  out.afterScroll = window.__qf;
  out.stillLoading = [...host.querySelectorAll('.tw-q-body')].filter(b => /Loading/.test(b.textContent)).length;

  /* §2: a repaint, which is what a like and a poll both do. */
  const before = window.__qf;
  await TeaRoom.renderPanel(host);
  await new Promise(r => setTimeout(r, 600));
  out.refetched = window.__qf - before;
  out.flash = [...host.querySelectorAll('.tw-q-body')].filter(b => /Loading/.test(b.textContent)).length;

  /* Collapsing by hand still works, and says what reopening will do. */
  const d = host.querySelector('[data-q-shell]');
  d.open = false; await new Promise(r => setTimeout(r, 50));
  out.collapsedLabel = getComputedStyle(d.querySelector('.tw-q-more'), '::after').content;
  return out;
}, N);

/* ---------------------------------------------------------------- */
sec('1. THE QUESTION IS IN THE POST, AND ONLY WHAT IS READ IS FETCHED');

say('every shared question is shown open', feed.shells === N && feed.open, `${feed.shells} open`);
say('  with its stem and options in the post', /STEM-/.test(feed.stem) && feed.opts, feed.stem);
/* The label says what clicking will DO. */
say('  and the toggle offers to hide it, not to show it', feed.label === '"hide"', feed.label);
/* THE POINT OF THE OBSERVER. Rendering open fires every shell's toggle on
   insertion; without the gate this number is N. */
say('loading the wall fetches only what is near the screen',
  feed.onLoad > 0 && feed.onLoad < N, `${feed.onLoad} of ${N}`);
say('  the rest arrive as the reader reaches them', feed.afterScroll === N, `${feed.afterScroll} of ${N}`);
say('  so nothing is left saying "Loading…"', feed.stillLoading === 0, feed.stillLoading + ' left');

const tr = readFileSync('js/tearoom.js', 'utf8');
say('the egress reason is written where it is kept',
  /THE EGRESS DECISION STANDS/.test(tr) && /observeQuestions/.test(tr));
/* The list read is unchanged — the heavy columns are still not in it. */
const be = readFileSync('js/backend.js', 'utf8');
const cols = (be.match(/const DISC_COLS = '([^']+)'/) || [])[1] || '';
say('  and the list read still leaves the question out',
  !!cols && !/\bquestion\b/.test(cols.replace('question_key', '')) && !/rationale/.test(cols), cols.slice(0, 60) + '…');

/* ---------------------------------------------------------------- */
sec('2. A REPAINT IS NOT A RELOAD');

/* Every like and every poll repaints the whole wall. */
say('repainting the wall refetches nothing', feed.refetched === 0, feed.refetched + ' fetches');
say('  and does not flash "Loading…" down the feed', feed.flash === 0, feed.flash + ' flashing');
say('collapsing one by hand still works', feed.collapsedLabel === '"show the question"', feed.collapsedLabel);

/* ---------------------------------------------------------------- */
sec('3. A WAY OUT OF A GROUP');

const gid = await page.evaluate(async () =>
  (await Backend.createChatRoom({ title: 'test group', kind: 'group', memberIds: [], myName: 'D' })).id);
await page.goto(B + '/index.html?r=' + Math.random() + '#/group/' + encodeURIComponent(gid) + '/wall',
  { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2200);
const back = await page.evaluate(() => {
  const a = document.querySelector('a[href="#/groups"]');
  const h = document.querySelector('.page-title');
  return { found: !!a, text: (a || {}).textContent?.trim(),
    beforeTitle: !!(a && h) && !!(a.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING) };
});
say('the group page links back to your groups', back.found, back.text);
/* Top of the page, where every other back link here sits. */
say('  above the title, where the others are', back.beforeTitle);
await page.evaluate(() => document.querySelector('a[href="#/groups"]').click());
await page.waitForTimeout(1500);
say('  and it goes there', await page.evaluate(() => location.hash === '#/groups'
  && /Your groups/.test(document.querySelector('.page-title')?.textContent || '')));

/* ---------------------------------------------------------------- */
sec('4. STAMPS');
const stamp = await page.evaluate(async () => {
  const h = await (await fetch('/index.html')).text();
  const sw = await (await fetch('/sw.js')).text();
  const vs = [...new Set([...h.matchAll(/\?v=(\d+)/g)].map(m => m[1]))];
  /* The literal belongs to the newest release file only — see the README. */
  return { vs, sw: vs.length === 1 && sw.includes("'aureum-v" + vs[0] + "'") };
});
say('one version across every asset', stamp.vs.length === 1, stamp.vs.join(', '));
say('  the service worker agrees', stamp.sw);

console.log('\nerrors on the page: ' + (bad.length ? '\n  ' + bad.join('\n  ') : 'none'));
if (bad.length) fails += bad.length;
console.log('\nfails=' + fails);
await browser.close();
process.exit(fails ? 1 : 0);
