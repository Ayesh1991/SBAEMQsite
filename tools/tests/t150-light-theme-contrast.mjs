/* t150 — the light theme, readable everywhere, by measurement.

   Asked for: "most apps and websites are white with dark letters; we
   can't keep the colours of letters and buttons the same as on the dark
   background — develop it to a commercial website. There are problems
   with the colours we picked for the light background."

   There were, and they were measurable. tools/contrast-audit.mjs walked
   32 screens in light and found 113 pieces of text below WCAG AA:
   v52's own tokens (secondary grey 3.65:1, link teal 4.26:1, white on
   gold buttons 3.25:1), the dark theme's neon hard-coded as text colour
   in every component written since, a countdown whose gradient ended in
   the page colour, and things "dimmed" with opacity — quiet on black,
   unreadable on white.

   §1 holds the light theme to AA on every screen the audit visits, at
      desktop and phone width. A failure prints what, where and how far.
   §2 proves the dark theme did not move: the literals that became tokens
      have, in dark, exactly the values they replaced.
   §3 the stamps. */
import { readFileSync } from 'node:fs';
import { audit } from '../contrast-audit.mjs';
const B = process.argv[2] || 'http://127.0.0.1:8907';
let fails = 0;
const say = (w, c, x) => { console.log('  ' + (c ? '✓' : '✗') + ' ' + w + (x !== undefined ? ' — ' + x : '')); if (!c) fails++; };
const sec = t => console.log('\n======== ' + t + ' ========');

/* ---------------------------------------------------------------- */
sec('1. LIGHT IS READABLE (WCAG AA, every screen)');
for (const width of [1300, 390]) {
  const { results, errors } = await audit({ theme: 'light', base: B, width });
  say(`light at ${width}px: no text below AA`, results.length === 0, results.length + ' failing');
  results.slice(0, 15).forEach(r => console.log(`      ${r.ratio}/${r.need}  ${r.what}  ${r.fg} on ${r.bg}  "${r.text}"  ${r.route}`));
  say(`  and no screen threw`, errors.length === 0, errors.slice(0, 3).join(' | '));
}

/* ---------------------------------------------------------------- */
sec('2. DARK DID NOT MOVE');
const css = readFileSync('css/styles.css', 'utf8');
const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
const tok = n => (root.match(new RegExp('--' + n + ':\\s*(#[0-9a-fA-F]{6})')) || [])[1];
say('the dark tokens are the literals they replaced',
  tok('good') === '#34d399' && tok('teal') === '#5eead4' && tok('gold') === '#f4c95d' && tok('bad') === '#f87171'
  && tok('amber') === '#e8a33d' && tok('bad-soft') === '#fca5a5' && tok('good-soft') === '#6ee7b7',
  ['good', 'teal', 'gold', 'bad', 'amber', 'bad-soft', 'good-soft'].map(t => t + '=' + tok(t)).join(' '));
const literalText = (css.match(/(?<![-\w])color\s*:\s*#(34d399|5eead4|f4c95d|f87171|e8a33d|fca5a5|6ee7b7)\b/gi) || []);
say('no text colour is the dark theme\'s neon as a literal any more', literalText.length === 0, literalText.slice(0, 4).join(' '));
const light = css.slice(css.lastIndexOf('v150 — LIGHT'));
say('the light tokens clear 4.5:1 on every light surface (values pinned)',
  /--ink-3: #5b6678/.test(light) && /--teal: #0d7468/.test(light) && /--gold: #875a0a/.test(light) && /linear-gradient\(100deg, #8a6212, #6f4c0b\)/.test(light));

/* ---------------------------------------------------------------- */
sec('3. STAMPS');
const h = readFileSync('index.html', 'utf8'), sw = readFileSync('sw.js', 'utf8');
const vs = [...new Set([...h.matchAll(/\?v=(\d+)/g)].map(m => m[1]))];
say('one version across every asset', vs.length === 1, vs.join(', '));
say('  the service worker agrees', vs.length === 1 && sw.includes("'aureum-v" + vs[0] + "'"));

console.log('\nfails=' + fails);
process.exit(fails ? 1 : 0);
