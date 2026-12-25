/* t155 — the Developer area, redrawn.

   Sixteen sections and the page that leads to them. The behaviour of each
   section is held by the file for the release that made it (t114, t117,
   t118, t126, t130-t133, t137, t139-t141, t149…). This is about what is new.

   §1 the hub: every section one press away, counts that are right, and
      what is waiting for a person at the top — with money first.
   §2 A COUNT THAT COULD NOT BE READ SAYS SO, and the strip at the top does
      not then claim that nothing is waiting.
   §3 every section opens in the one frame: way back, neighbours, title.
      The list in the console, the dispatch and the router agree.
   §4 TWO FUNCTIONS WITH ONE NAME DO NOT FAIL. There were two called
      `wireTagger`; the later one won and the AI page's question tagger sat
      at "Checking bank…" for good, with nothing thrown. No file may hold
      two again, and the tagger is asked for its count.
   §5 on a phone: nothing sideways, and a table row is a card whose cells
      say which column they were. Beside the menu, no button is cut off.
   §6 one way of drawing things, and the stamps. */
import { readFileSync, readdirSync } from 'node:fs';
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
const p = await ctx.newPage();
const errors = []; p.on('pageerror', e => errors.push(e.message));
const go = async (hash, wait = 1000) => {
  await p.evaluate(h => { if (location.hash === h) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = h; }, hash);
  await p.waitForTimeout(wait);
};
const text = sel => p.evaluate(s => (document.querySelector(s)?.innerText || '').replace(/\s+/g, ' ').trim(), sel);

await p.goto(B + '/index.html#/auth', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1000);
await p.click('#auth-toggle'); await p.waitForTimeout(300);
await p.fill('input[name=name]', 'Dr Developer'); await p.fill('input[name=email]', 'ayeshmantha@gmail.com');
await p.fill('input[name=password]', 'Lotus-pond-41');
await p.click('#auth-form button[type=submit]'); await p.waitForTimeout(1700);
await p.evaluate(async () => {
  const q = { stem: 'Stem', lead: 'What next?', options: ['One', 'Two', 'Three'], answer: 0, explanation: 'Because.' };
  for (const n of [1, 2]) await Backend.publishPaper({ id: 'dv-' + n, title: 'Console paper ' + n, categoryId: 'obstetrics', topicId: 't-' + n,
    sba: 1, emq: 0, tf: 0, tracks: ['pgim-og-2'], content: { topic: 'Console ' + n, sba: [q] } });
  await Backend.publishOsceStation({ id: 'dv-osce', topic: 'Console station', scenario: 's', tracks: ['pgim-og-2'],
    questions: [{ prompt: 'p', marks: 10, marking_points: ['one'] }] });
  await Backend.publishCase({ id: 'dv-case', topic: 'Console case', tracks: ['pgim-og-2'], phases: [], questions: [] });
  const store = Object.keys(localStorage).find(k => /published$/.test(k)).replace('published', '');
  localStorage.setItem(store + 'topupsall', JSON.stringify([
    { id: 't1', created_at: new Date().toISOString(), user_email: 'x@y.z', amount_lkr: 500, status: 'pending' },
    { id: 't2', created_at: new Date().toISOString(), user_email: 'x@y.z', amount_lkr: 500, status: 'approved' }]));
  localStorage.setItem(store + 'qedits', JSON.stringify({ 'dv-1:SBA:1': { flagged: true, flag_note: 'Wrong.' } }));
  Data.bustPapers();
});

/* ---------------------------------------------------------------- */
sec('1. THE HUB');
await go('#/dev', 2200);
const src = readFileSync('js/dev-console.js', 'utf8');
const dispatch = [...new Set([...src.matchAll(/section === '([a-z]+)'/g)].map(m => m[1]))].sort();
const cards = await p.evaluate(() => [...document.querySelectorAll('.dh-card')].map(a => a.getAttribute('href').split('/').pop()).sort());
say('every section the console can draw has a card', cards.join() === dispatch.join(), cards.length + ' of ' + dispatch.length);
const counts = await p.evaluate(() => [...document.querySelectorAll('.dh-n')].map(b => b.id + ': ' + b.textContent));
say('every card has its count', counts.length === cards.length && counts.every(t => !/…|could not/.test(t)), counts.filter(t => /…|could not/.test(t)).join(' '));
say('  one station, and it is not "1 stations"', await text('#hub-osce') === '1 station');
const waits = await p.evaluate(() => [...document.querySelectorAll('.dh-wait-i')].map(a => a.getAttribute('href') + ' ' + a.innerText.replace(/\s+/g, ' ').trim()));
say('what is waiting is at the top, money first', /settings 1 top-up to approve/.test(waits[0] || '') && waits.some(w => /review 1 flagged question$/.test(w)), waits.join(' | '));

/* ---------------------------------------------------------------- */
sec('2. A COUNT THAT COULD NOT BE READ');
await p.evaluate(() => { window.__keep = Backend.listAllTopUps; Backend.listAllTopUps = async () => { throw new Error('down'); }; });
await go('#/dev/cpd'); await go('#/dev', 2000);
say('the card says so', await text('#hub-wallet') === 'could not be read', await text('#hub-wallet'));
say('  the others still have theirs', await text('#hub-osce') === '1 station');
say('  and the strip admits it', /could not/i.test(await text('#dev-needs')), await text('#dev-needs'));
await p.evaluate(() => { window.__flags = Backend.listAllFlags; Backend.listAllFlags = async () => []; Backend.listProposals = async () => []; });
await go('#/dev/cpd'); await go('#/dev', 2000);
say('  even when nothing else is waiting', !(await p.evaluate(() => !!document.querySelector('.dh-wait-i'))) && /could not/i.test(await text('#dev-needs')));
await p.evaluate(() => { Backend.listAllTopUps = window.__keep; Backend.listAllFlags = window.__flags; });

/* ---------------------------------------------------------------- */
sec('3. ONE FRAME ROUND EVERY SECTION');
const router = (readFileSync('js/app.js', 'utf8').match(/\^#\\\/dev\(\?:\\\/\(([a-z|]+)\)/) || [])[1] || '';
say('the router knows the same sections', router.split('|').sort().join() === dispatch.join(), router.split('|').length + '');
const bad = { frame: [], raw: [], emoji: [] };
for (const id of dispatch) {
  await go('#/dev/' + id, 1100);
  const r = await p.evaluate(id => {
    const v = document.querySelector('#view .dc'), t = v?.innerText || '';
    return { ok: v?.dataset.dc === id && !!v.querySelector('.back-link[href="#/dev"]') && v.querySelectorAll('.page-title').length === 1
        && v.querySelector('.lib-tab.active')?.getAttribute('href') === '#/dev/' + id && v.querySelectorAll('.lib-tab').length > 2,
      raw: /\$\{|\bundefined\b|\[object |\bNaN\b/.test(t), emoji: (t.match(/(?![©®™])\p{Extended_Pictographic}/gu) || []).join('') };
  }, id);
  if (!r.ok) bad.frame.push(id); if (r.raw) bad.raw.push(id); if (r.emoji) bad.emoji.push(id + ' ' + r.emoji);
}
say('every one has a way back, its neighbours, and one title', bad.frame.length === 0, bad.frame.join(' '));
say('no template left showing in the text', bad.raw.length === 0, bad.raw.join(' '));
say('no emoji standing in for an icon', bad.emoji.length === 0, bad.emoji.join(' '));

/* ---------------------------------------------------------------- */
sec('4. TWO FUNCTIONS, ONE NAME');
const doubled = [];
for (const f of readdirSync('js').filter(f => f.endsWith('.js'))) {
  /* The module's own functions sit two spaces in. backend.js holds two
     modules of the same names on purpose, four spaces in. */
  const names = [...readFileSync('js/' + f, 'utf8').matchAll(/^ {2}(?:async )?function (\w+)/gm)].map(m => m[1]);
  names.filter((n, i) => names.indexOf(n) !== i).forEach(n => doubled.push(f + ' ' + n));
}
say('no module declares a function twice', doubled.length === 0, doubled.join(', '));
await go('#/dev/ai', 2500);
const ai = await text('#view');
say('the question tagger on the AI page counts the bank', /\d+ of \d+ bank questions tagged/.test(ai) && !/Checking bank/.test(ai), (ai.match(/\d+ of \d+ bank questions tagged/) || [])[0]);
await go('#/dev/osce', 1500); await p.click('#os-set-tag > summary'); await p.waitForTimeout(700);
say('  and the station tagger still has its own', !/Checking/.test(await text('#os-set-tag')) && (await text('#os-set-tag')).length > 40);

/* ---------------------------------------------------------------- */
sec('5. ON A PHONE, AND BESIDE THE MENU');
await p.setViewportSize({ width: 390, height: 844 });
const wide = [];
for (const id of ['', ...dispatch]) {
  await go('#/dev' + (id && '/' + id), 800);
  if (id === 'blueprint') { await p.click('#bp-edit'); await p.waitForTimeout(600); }
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) wide.push((id || 'hub') + ' ' + over);
}
say('nothing scrolls sideways', wide.length === 0, wide.join(', '));
await go('#/dev/osce', 1300);
const cell = await p.evaluate(() => {
  const td = [...document.querySelectorAll('.dc .table tbody td')].find(x => x.dataset.l === 'Questions');
  return td && { label: getComputedStyle(td, '::before').content, row: getComputedStyle(td.parentElement).display, head: document.querySelector('.dc .table thead').getBoundingClientRect().height };
});
say('a table row is a card, and its cells name their column', !!cell && /Questions/.test(cell.label) && cell.row !== 'table-row' && cell.head < 3, JSON.stringify(cell));
const cutOff = async w => {
  await p.setViewportSize({ width: w, height: 900 }); await go('#/dev/osce', 1300);
  return p.evaluate(() => { const box = document.querySelector('.dc .table-scroll').getBoundingClientRect();
    return [...document.querySelectorAll('.dc .table .link-btn')].filter(b => b.getBoundingClientRect().right > box.right + 1).map(b => b.textContent.trim()).join(' '); });
};
const cuts = []; for (const w of [820, 1024, 1300]) { const c = await cutOff(w); if (c) cuts.push(w + ': ' + c); }
say('no row loses its last button off the edge', cuts.length === 0, cuts.join(', '));

/* ---------------------------------------------------------------- */
sec('6. ONE WAY OF DRAWING THINGS, AND THE STAMPS');
const css = readFileSync('css/styles.css', 'utf8'), block = css.slice(css.indexOf('THE DEVELOPER AREA (v155)'));
const literal = block.replace(/\/\*[\s\S]*?\*\//g, '').match(/:[^;{}]*(?:#(?!fff\b)[0-9a-f]{3,8}\b|rgba?\(\s*\d)[^;{}]*;/gi) || [];
say('the console’s colours are tokens', block.length > 5000 && literal.length === 0, literal.slice(0, 2).join(' '));
say('nothing threw', errors.length === 0, errors.slice(0, 3).join(' | '));
const html = readFileSync('index.html', 'utf8'), sw = readFileSync('sw.js', 'utf8');
const vs = [...new Set([...html.matchAll(/\?v=(\d+)/g)].map(m => m[1]))];
say('one version across every asset', vs.length === 1, vs.join(', '));
say('  the service worker agrees', sw.includes('aureum-v' + vs[0]));

await browser.close();
console.log('\nfails=' + fails);
process.exit(fails ? 1 : 0);
