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
   §2 every colour token has a value in every theme (since v152; before
      that it pinned the exact values of a palette since replaced).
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
  const { results, errors, broken } = await audit({ theme: 'light', base: B, width });
  say(`light at ${width}px: no text below AA`, results.length === 0, results.length + ' failing');
  results.slice(0, 15).forEach(r => console.log(`      ${r.ratio}/${r.need}  ${r.what}  ${r.fg} on ${r.bg}  "${r.text}"  ${r.route}`));
  say(`  every screen really opened, in this theme`, broken.length === 0, broken.join(' | '));
  say(`  and no screen threw`, errors.length === 0, errors.slice(0, 3).join(' | '));
}

/* ---------------------------------------------------------------- */
/* Rewritten in v152, when all three palettes changed together. What this
   section protected was never the exact hex: it was that a text colour is
   a token, and that a token has a value in every theme. */
sec('2. COLOURS ARE TOKENS, AND EVERY THEME DEFINES THEM');
const css = readFileSync('css/styles.css', 'utf8');
const block = start => css.slice(css.indexOf(start), css.indexOf('\n}', css.indexOf(start)));
const themes = { dark: block('\n:root {'), light: block('\n:root[data-theme="light"] {'), night: block('\n:root[data-theme="night"] {') };
const NEED = ['bg', 'surface', 'surface-2', 'ink', 'ink-2', 'ink-3', 'teal', 'violet', 'blue', 'gold', 'good', 'bad', 'amber',
  'good-soft', 'bad-soft', 'on-accent', 'teal-rgb', 'violet-rgb', 'gold-rgb', 'good-rgb', 'bad-rgb', 'blue-rgb', 'edge-rgb'];
for (const [name, b] of Object.entries(themes)) {
  const missing = NEED.filter(t => !new RegExp('--' + t + ':').test(b));
  say(`${name} defines every colour token`, missing.length === 0, missing.join(' ') || NEED.length + ' tokens');
}
const literalText = (css.match(/(?<![-\w])color\s*:\s*#(34d399|5eead4|f4c95d|f87171|e8a33d|fca5a5|6ee7b7)\b/gi) || []);
say('no text colour is the old dark theme\'s neon as a literal', literalText.length === 0, literalText.slice(0, 4).join(' '));

/* ---------------------------------------------------------------- */
sec('3. STAMPS');
const h = readFileSync('index.html', 'utf8'), sw = readFileSync('sw.js', 'utf8');
const vs = [...new Set([...h.matchAll(/\?v=(\d+)/g)].map(m => m[1]))];
say('one version across every asset', vs.length === 1, vs.join(', '));
say('  the service worker agrees', vs.length === 1 && sw.includes("'aureum-v" + vs[0] + "'"));

console.log('\nfails=' + fails);
process.exit(fails ? 1 : 0);
