/* t152 — the new shell: violet to blue, a sidebar, a bottom menu.

   Asked for: "the user interface is not up to the level I expected. It
   should be like a modern learning management system… completely rethink
   the UI design." Agreed as four releases; this one is the foundation —
   colours, type, buttons, cards and the menu — and changes no feature.

   §1 the menu is one list in three shapes, and exactly one shape shows.
   §2 the bottom menu leaves while something is being sat.
   §3 nothing scrolls sideways or hides under the menu.
   §4 light is the default, and a theme somebody chose is kept.
   §5 a colour of one's own brings its tints and a readable label with it.
   §6 the contrast audit can fail. It passed for two releases on pages it
      had not opened; an audit that cannot fail is not evidence.
   §7 the stamps. */
import { readFileSync } from 'node:fs';
import { launch } from './browser.mjs';
import { audit } from '../contrast-audit.mjs';
const B = process.argv[2] || 'http://127.0.0.1:8907';
let fails = 0;
const say = (w, c, x) => { console.log('  ' + (c ? '✓' : '✗') + ' ' + w + (x !== undefined ? ' — ' + x : '')); if (!c) fails++; };
const sec = t => console.log('\n======== ' + t + ' ========');

const browser = await launch();
const local = () => {
  let real;
  Object.defineProperty(window, 'AUREUM_CONFIG', { configurable: true, get() { return real; },
    set(v) { real = v; if (real) real.supabase = { url: '', anonKey: '' }; } });
  try { sessionStorage.setItem('aureum-passkey', '1'); } catch {}
};
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addInitScript(local);
const p = await ctx.newPage();
const errors = []; p.on('pageerror', e => errors.push(e.message));
const go = async (hash, wait = 900) => { await p.evaluate(h => { location.hash = h; }, hash); await p.waitForTimeout(wait); };
const shell = () => p.evaluate(() => {
  const vis = s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).display !== 'none'; };
  const nav = document.getElementById('nav').getBoundingClientRect(), view = document.getElementById('view').getBoundingClientRect();
  return { sidebar: nav.height >= innerHeight - 1 && nav.width < 300 && vis('#nav-links'), bar: nav.height < 100,
    tabs: vis('#tabbar'), burger: vis('#nav-burger'), navRight: nav.right, viewLeft: view.left,
    sideways: document.documentElement.scrollWidth - innerWidth };
});

/* ---------------------------------------------------------------- */
sec('1. ONE MENU, THREE SHAPES');
await p.goto(B + '/index.html#/', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1200);
let s = await shell();
say('signed out: a plain bar, no sidebar, no bottom menu', s.bar && !s.sidebar && !s.tabs && !s.burger);
await go('#/auth'); await p.click('#auth-toggle'); await p.waitForTimeout(300);
await p.fill('input[name=name]', 'Dr Shell'); await p.fill('input[name=email]', 'ayeshmantha@gmail.com');
await p.fill('input[name=password]', 'Lotus-pond-41');
await p.click('#auth-form button[type=submit]'); await p.waitForTimeout(1600);
await go('#/dashboard');
s = await shell();
say('desktop: a sidebar, and neither of the others', s.sidebar && !s.tabs && !s.burger, JSON.stringify(s));
say('  the page starts where the sidebar ends', Math.abs(s.viewLeft - s.navRight) < 1);
const course = await p.evaluate(() => document.getElementById('nav-course')?.innerText || '');
say('  it names the course the bank is filtered to', /Part 2/.test(course) && /Change course/.test(course), course.replace(/\n/g, ' · '));
for (const w of [820, 390]) {
  await p.setViewportSize({ width: w, height: 844 }); await p.waitForTimeout(250);
  s = await shell();
  say(`${w}px: the bottom menu, and no sidebar`, s.tabs && !s.sidebar && !s.burger);
}
await p.click('#tab-more'); await p.waitForTimeout(300);
const sheet = await p.evaluate(() => {
  const l = document.getElementById('nav-links'), r = l.getBoundingClientRect(), t = document.getElementById('tabbar').getBoundingClientRect();
  return { shown: getComputedStyle(l).display !== 'none', above: r.bottom <= t.top + 1, has: [...l.querySelectorAll('a,button')].map(a => a.textContent.trim()) };
});
say('More opens the whole list, above the bottom menu', sheet.shown && sheet.above);
say('  and the floating buttons do not sit on it', await p.evaluate(() => ['.tr-launchbar', '.ap-dock'].every(q => !document.querySelector(q)?.getBoundingClientRect().height)));
say('  with what the bottom menu has no room for', ['Cases', 'Groups', 'Profile', 'Sign out'].every(x => sheet.has.some(h => h.includes(x))), sheet.has.join(' '));
await p.click('#nav-links a[href="#/groups"]'); await p.waitForTimeout(700);
say('  choosing something closes it', await p.evaluate(() => location.hash === '#/groups' && !document.getElementById('nav').classList.contains('nav-open')));

/* The menu was rewritten, so who is offered what is asked of the screen. */
const cand = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await cand.addInitScript(local);
const q = await cand.newPage();
await q.goto(B + '/index.html#/auth', { waitUntil: 'domcontentloaded' }); await q.waitForTimeout(900);
await q.click('#auth-toggle'); await q.waitForTimeout(300);
await q.fill('input[name=name]', 'Dr Candidate'); await q.fill('input[name=email]', 'candidate@example.com');
await q.fill('input[name=password]', 'Lotus-pond-41');
await q.click('#auth-form button[type=submit]'); await q.waitForTimeout(1600);
const menu = await q.evaluate(() => [...document.querySelectorAll('#nav-links a')].map(a => a.getAttribute('href')));
say('a candidate is offered neither the Editor nor the Developer area',
  menu.includes('#/library') && !menu.some(h => /^#\/(editor|dev)/.test(h)), menu.join(' '));
await cand.close();

/* ---------------------------------------------------------------- */
sec('2. NOT WHILE SITTING SOMETHING');
const paper = await p.evaluate(async () => (await Data.publishedPapers()).find(x => x.sba)?.id);
await go(`#/quiz/${paper}/SBA/exam`, 1400);
s = await shell();
say('a question: no bottom menu, and the burger is the way out', !s.tabs && s.burger, paper);
await go('#/dashboard');
say('  and it is back afterwards', (await shell()).tabs);

/* ---------------------------------------------------------------- */
sec('3. NOTHING SIDEWAYS, NOTHING UNDERNEATH');
const wide = [];
for (const w of [1440, 1024, 820, 390]) {
  await p.setViewportSize({ width: w, height: 844 });
  for (const h of ['#/dashboard', '#/library', '#/osce', '#/cards', '#/cases', '#/profile', '#/studio', '#/dev']) {
    await go(h, 450); const o = (await shell()).sideways; if (o > 0) wide.push(`${w} ${h} +${o}`);
  }
}
say('eight screens at four widths, none scrolls sideways', wide.length === 0, wide.join(' | '));
await p.setViewportSize({ width: 390, height: 844 }); await go('#/profile');
/* Instant: the page scrolls smoothly, and a measurement taken mid-glide is
   of somewhere in the middle. */
await p.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
await p.waitForTimeout(300);
const under = await p.evaluate(() => {
  const top = document.getElementById('tabbar').getBoundingClientRect().top;
  const kids = [...document.querySelectorAll('#view button, #view a, #view p')].filter(e => e.getBoundingClientRect().height);
  const last = Math.max(...kids.map(e => e.getBoundingClientRect().bottom));
  const docks = ['.tr-launchbar', '.ap-dock'].map(q => document.querySelector(q)?.getBoundingClientRect().bottom || 0);
  return { top, last, docks };
});
say('the end of a page clears the bottom menu', under.last <= under.top + 1, JSON.stringify(under));
say('  and so do the floating buttons', under.docks.every(d => d <= under.top));

/* ---------------------------------------------------------------- */
sec('4. LIGHT BY DEFAULT, A CHOICE KEPT');
const themeOf = () => p.evaluate(() => document.documentElement.getAttribute('data-theme'));
say('a new account is light', (await themeOf()) === 'light');
await p.evaluate(() => { localStorage.setItem('aureum.appearance', '{"theme":"dark"}'); localStorage.setItem('aureum.theme', 'dark'); });
await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1300);
say('the old default left on a device is not a choice', (await themeOf()) === 'light', await themeOf());
await p.evaluate(() => Appearance.set({ theme: 'dark' })); await p.waitForTimeout(500);
await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1300);
say('a theme somebody picked is kept', (await themeOf()) === 'dark', await themeOf());
await p.evaluate(() => { localStorage.removeItem('aureum.appearance'); localStorage.removeItem('aureum.theme'); });
await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1300);
say('  on another device too, from the account', (await themeOf()) === 'dark', await themeOf());

/* ---------------------------------------------------------------- */
sec('5. A COLOUR OF ONE\'S OWN');
const own = await p.evaluate(() => {
  const v = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  Appearance.setColor('teal', '#5eead4'); const mint = { rgb: v('--teal-rgb'), on: v('--on-grad') };
  Appearance.setColor('teal', '#4b3fd6'); const deep = { on: v('--on-grad') };
  Appearance.setColor('teal', null); return { mint, deep, back: v('--on-grad') };
});
say('tints follow a chosen accent', own.mint.rgb === '94, 234, 212', own.mint.rgb);
say('a bright one gets dark lettering, a deep one white', own.mint.on === '#12153a' && own.deep.on === '#fff', JSON.stringify(own));
say('  and clearing it gives the theme back', own.back === '#fff');
/* The pre-roll is black in every theme, and light is now the default. */
const ad = await p.evaluate(() => {
  Appearance.set({ theme: 'light' });
  const d = document.createElement('div'); d.className = 'ad-shade';
  d.innerHTML = '<div class="ad-box"><span class="ad-by">By</span><button class="ad-skip">Skip</button></div>'; document.body.append(d);
  const v = q => getComputedStyle(d.querySelector(q)).color.match(/\d+/g).slice(0, 3).map(Number);
  const out = [v('.ad-by'), v('.ad-skip')]; d.remove(); return out;
});
say('the sponsor message is readable on its black, in light', ad.every(c => Math.min(...c) > 120), JSON.stringify(ad));
say('no page threw', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();

/* ---------------------------------------------------------------- */
sec('6. THE AUDIT CAN FAIL');
const routes = ['#/dashboard', '#/library'];
const [bad, gone] = await Promise.all([
  audit({ theme: 'light', base: B, routes, sabotage: 'html:root { --ink-3: #b0b4c8 !important }' }),
  audit({ theme: 'light', base: B, routes: ['#/paper/no-such-paper'] })]);
say('a grey made too pale is caught on every page', routes.every(r => bad.results.some(x => x.route === r)), bad.results.length + ' caught');
say('  including inside a chart', bad.results.some(r => /svg/.test(r.what)));
say('a page that did not open is reported, not passed', gone.broken.length === 1, gone.broken.join());

/* ---------------------------------------------------------------- */
sec('7. STAMPS');
const h = readFileSync('index.html', 'utf8'), sw = readFileSync('sw.js', 'utf8');
const vs = [...new Set([...h.matchAll(/\?v=(\d+)/g)].map(m => m[1]))];
say('one version across every asset', vs.length === 1, vs.join(', '));
say('  the service worker agrees', sw.includes(`aureum-v${vs[0]}`));

console.log('\nfails=' + fails);
process.exit(fails ? 1 : 0);
