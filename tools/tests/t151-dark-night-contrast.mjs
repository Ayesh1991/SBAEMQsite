/* t151 — dark and night, held to AA the same way light is.

   Asked for: "fix the dark and night theme contrast too".

   v150 held light to WCAG AA and recorded that the other two themes fell
   short. They did, for three reasons:
   - --ink-3 was chosen against the PAGE (#7c8099 is 5:1 on the dark page)
     and then used on cards, tinted panels and pills, where it fell to
     3.8:1. Night dims everything on purpose, and its --ink-3 #5a6079 was
     3.1:1 even on the page.
   - Dimming with opacity (planned AI features, a disabled reset, "Drive
     off") failed on black too, not only on white.
   - The library's chapter cards washed the heading's corner in the
     chapter colour at 35%, which put the grey subtitle at 3.1:1. (v153
     took the wash away altogether.)

   §1 runs the audit on dark and night and fails on any text below AA.
      Phone width found nothing that desktop didn't in every run so far,
      so only t150's light check pays for both widths.
   §2 the order of the greys survives (ink > ink-2 > ink-3), so raising
      them did not flatten the hierarchy, and night stays the dimmest.
   §3 nothing is washed behind a chapter's heading, and no text is dimmed
      with opacity.
   §4 the stamps. */
import { readFileSync } from 'node:fs';
import { audit } from '../contrast-audit.mjs';
const B = process.argv[2] || 'http://127.0.0.1:8907';
let fails = 0;
const say = (w, c, x) => { console.log('  ' + (c ? '✓' : '✗') + ' ' + w + (x !== undefined ? ' — ' + x : '')); if (!c) fails++; };
const sec = t => console.log('\n======== ' + t + ' ========');

/* ---------------------------------------------------------------- */
sec('1. DARK AND NIGHT ARE READABLE (WCAG AA, every screen)');
for (const theme of ['dark', 'night']) {
  const { results, errors, broken } = await audit({ theme, base: B, width: 1300 });
  say(`${theme}: no text below AA`, results.length === 0, results.length + ' failing');
  results.slice(0, 15).forEach(r => console.log(`      ${r.ratio}/${r.need}  ${r.what}  ${r.fg} on ${r.bg}  "${r.text}"  ${r.route}`));
  say(`  every screen really opened, in this theme`, broken.length === 0, broken.join(' | '));
  say(`  and no screen threw`, errors.length === 0, errors.slice(0, 3).join(' | '));
}

/* ---------------------------------------------------------------- */
sec('2. THE GREYS KEEP THEIR ORDER');
const css = readFileSync('css/styles.css', 'utf8');
const L = h => {
  const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
    .map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const last = (block, name) => {
  const all = [...css.matchAll(new RegExp(block + '[^{]*\\{[^}]*--' + name + ':\\s*(#[0-9a-fA-F]{6})', 'g'))];
  return all.length ? all[all.length - 1][1] : null;
};
const rootBlock = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
const darkTok = n => last(':root\\[data-theme="dark"\\]', n) || (rootBlock.match(new RegExp('--' + n + ':\\s*(#[0-9a-fA-F]{6})')) || [])[1];
const nightTok = n => last(':root\\[data-theme="night"\\]', n);
for (const [name, tok] of [['dark', darkTok], ['night', nightTok]]) {
  const ink = tok('ink'), i2 = tok('ink-2'), i3 = tok('ink-3');
  say(`${name}: ink > ink-2 > ink-3`, ink && i2 && i3 && L(ink) > L(i2) && L(i2) > L(i3), [ink, i2, i3].join(' > '));
}
say('night is still dimmer than dark', L(nightTok('ink-3')) < L(darkTok('ink-3')) && L(nightTok('ink')) < L(darkTok('ink')),
  `ink-3 ${nightTok('ink-3')} vs ${darkTok('ink-3')}`);

/* ---------------------------------------------------------------- */
sec('3. NO WASH BEHIND A HEADING, NO TEXT DIMMED');
const app = readFileSync('js/app.js', 'utf8');
say('a chapter heading sits on the plain card', !/--chapter-(wash|glow)/.test(css) && !/--chapter-(wash|glow)/.test(app));
say('no theme dims text with opacity any more',
  !/\.ai-feat-planned\s*\{\s*opacity:\s*\.55/.test(css.slice(css.lastIndexOf('v151'))) && /\n\.ai-feat-planned,\n\.dv-badge\.is-off,\n\.cov-card\.cov-none \{ opacity: 1; \}/.test(css));

/* ---------------------------------------------------------------- */
sec('4. STAMPS');
const h = readFileSync('index.html', 'utf8'), sw = readFileSync('sw.js', 'utf8');
const vs = [...new Set([...h.matchAll(/\?v=(\d+)/g)].map(m => m[1]))];
say('one version across every asset', vs.length === 1, vs.join(', '));
say('  the service worker agrees', vs.length === 1 && sw.includes("'aureum-v" + vs[0] + "'"));

console.log('\nfails=' + fails);
process.exit(fails ? 1 : 0);
