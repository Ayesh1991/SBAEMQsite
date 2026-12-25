/* contrast-audit.mjs — is every piece of text readable in a theme?

   Signs in on the local backend, seeds one row in every bank, visits the
   app's screens in the chosen theme, and measures every visible piece of
   text against what is actually behind it: the background colours of its
   ancestors composited together, and — where text sits on a gradient, or
   IS a gradient (background-clip: text) — the worst stop of that gradient.

   WCAG 2.2 AA: 4.5:1 for body text, 3:1 for large text (24px, or 18.66px
   bold). Prints the failures grouped by what they are, worst first.

     node tools/contrast-audit.mjs                 # light theme
     node tools/contrast-audit.mjs dark            # any theme
     node tools/contrast-audit.mjs light 390       # at a phone's width
     node tools/contrast-audit.mjs light --json    # machine-readable

   Used by t150 (light) and t151 (dark, night) to hold every theme to AA;
   run it by hand after any colour change. It measures colour only — it cannot
   see text drawn in an image or a canvas, and it treats a translucent
   background over a picture as if the picture were the page background.

   A ROUTE THAT DID NOT OPEN IS A FAILURE (v152). Until then the seeded
   paper was hidden by the cached catalogue, so the paper, the question and
   the review pages were never measured: the audit read the error page in
   their place and passed it. `broken` lists any such route.

   Text inside an SVG counts too — it is where the light theme's charts were
   printing near-white numbers on white. */
import { launch } from './tests/browser.mjs';

export const ROUTES = [
  '#/', '#/auth', '#/dashboard', '#/library', '#/paper/ca-paper', '#/quiz/ca-paper/SBA/study', '#/quiz/ca-paper/SBA/exam',
  '#/paper/ca-mid', '#/quiz/ca-mid/SBA/study', '#/quiz/ca-mid/EMQ/study', '#/quiz/ca-mid/TF/study',
  '#/results/LAST', '#/osce', '#/osce/station/ca-osce', '#/cards', '#/cards/ca-deck', '#/cases',
  '#/library/essay', '#/studio', '#/editor', '#/editor/flagged@@[data-pr-open="0"]', '#/editor/review/osce_stations/ca-osce',
  '#/editor/review/papers/ca-mid', '#/editor/review/papers/ca-mid@@[data-go="3"]', '#/editor/review/papers/ca-mid@@[data-go="7"]@@#er-next',
  '#/review', '#/profile', '#/subscription', '#/billing',
  '#/groups', '#/mistakes', '#/simulator', '#/tools', '#/dev', '#/dev/users', '#/dev/courses',
  '#/dev/ads', '#/dev/billing', '#/dev/review@@[data-qr-edit]', '#/dev/ai@@#ai-set-price > summary', '#/dev/settings', '#/dev/remake',
  '#/dev/papers@@.dev-collapse > summary', '#/dev/osce@@[data-edit-osce]', '#/dev/cards', '#/dev/essays', '#/dev/cases', '#/dev/cpd',
  '#/library@@.chapter-section > summary', '#/editor/review', '#/dashboard@@#os-line .cx-swap',
  '#/paper/ca-mid@@.paper-head .sa-open@@[data-act="move"]', '#/paper/ca-mid@@.paper-head .sa-open@@[data-act="archive"]@@.sa-form [data-go]',
  '#/dev/blueprint@@#bp-edit', '#/dev/tearoom', '#/dev/courses@@.co-card summary', '#/dev/users@@[data-utoggle]'
];

/** Runs in the page. Returns one row per text element that fails. */
function measure() {
  const parse = s => {
    const m = String(s).match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const stops = img => (String(img).match(/rgba?\([^)]+\)/g) || []).map(parse).filter(Boolean);
  const over = (top, under) => {           // composite top over an opaque under
    const a = top.a;
    return { r: top.r * a + under.r * (1 - a), g: top.g * a + under.g * (1 - a), b: top.b * a + under.b * (1 - a), a: 1 };
  };
  const lum = c => {
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const ratio = (x, y) => { const a = lum(x), b = lum(y); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  const pageBg = (() => {
    const b = parse(getComputedStyle(document.body).backgroundColor);
    const h = parse(getComputedStyle(document.documentElement).backgroundColor);
    return b && b.a ? over(b, h && h.a ? over(h, { r: 255, g: 255, b: 255, a: 1 }) : { r: 255, g: 255, b: 255, a: 1 })
      : h && h.a ? over(h, { r: 255, g: 255, b: 255, a: 1 }) : { r: 255, g: 255, b: 255, a: 1 };
  })();
  /* The candidate backgrounds behind an element: every way its ancestors'
     gradients could fall, composited. Usually just one. */
  const backgrounds = el => {
    const layers = [];
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const img = cs.backgroundImage;
      const clipText = /text/.test(cs.backgroundClip || cs.webkitBackgroundClip || '');
      if (img && img !== 'none' && !clipText && /gradient/.test(img)) {
        const st = stops(img).filter(s => s.a > 0.05);
        if (st.length) layers.push({ grad: st });
      }
      const c = parse(cs.backgroundColor);
      if (c && c.a > 0) layers.push({ color: c });
      if (c && c.a >= 1) break;
    }
    let outs = [pageBg];
    for (let i = layers.length - 1; i >= 0; i--) {
      const L = layers[i];
      if (L.color) outs = outs.map(u => over(L.color, u));
      else outs = outs.flatMap(u => L.grad.map(g => over(g, u)));
    }
    return outs;
  };
  const visible = el => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    for (let n = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.15) return false;
    }
    return true;
  };
  const name = el => {
    const cls = [...(el.classList || [])].slice(0, 2).join('.');
    const p = el.parentElement;
    const pc = p ? [...p.classList].slice(0, 1).join('.') : '';
    return (pc ? '.' + pc + ' > ' : '') + el.tagName.toLowerCase() + (cls ? '.' + cls : '');
  };
  const out = [];
  const seen = new Set();
  for (const el of document.querySelectorAll('body *')) {
    if (/^(SCRIPT|STYLE|NOSCRIPT|SVG|PATH|CANVAS|VIDEO|IMG|OPTION|TEXTAREA|TITLE|DEFS)$/i.test(el.tagName)) continue;
    if (el.closest('[aria-hidden="true"], .sr-only, .visually-hidden')) continue;
    const own = [...el.childNodes].filter(n => n.nodeType === 3 && /[\p{L}\p{N}]|\S\S/u.test(n.textContent))
      .map(n => n.textContent.trim()).join(' ');
    const isField = el.tagName === 'INPUT' && /^(text|email|number|search|tel|password|date|)$/.test(el.type || '') && el.value;
    if (!own && !isField) continue;
    if (el.disabled || el.closest('[disabled], [aria-disabled="true"]')) continue;
    if (!visible(el)) continue;
    const cs = getComputedStyle(el);
    const size = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 700;
    const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
    let opacity = 1;
    for (let n = el; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity) || 1;
    const bgs = backgrounds(el);
    const clipText = /text/.test(cs.backgroundClip || cs.webkitBackgroundClip || '') && /gradient/.test(cs.backgroundImage);
    let fgs;
    if (clipText) fgs = stops(cs.backgroundImage);
    else {
      const c = parse(el.closest('svg') ? cs.fill : cs.color); if (!c) continue;
      /* Transparent text inside a gradient-clipped parent is painted by the
         parent's gradient (the results page's big percentage). */
      if (c.a === 0) {
        let g = null;
        for (let n = el.parentElement; n && !g; n = n.parentElement) {
          const ps = getComputedStyle(n);
          if (/text/.test(ps.backgroundClip || ps.webkitBackgroundClip || '') && /gradient/.test(ps.backgroundImage)) g = stops(ps.backgroundImage);
        }
        if (!g || !g.length) continue;
        fgs = g;
      } else fgs = [c];
    }
    let worst = Infinity, wf = null, wb = null;
    for (const f0 of fgs) for (const b of bgs) {
      const f = over({ ...f0, a: (f0.a == null ? 1 : f0.a) * opacity }, b);
      const r = ratio(f, b);
      if (r < worst) { worst = r; wf = f; wb = b; }
    }
    if (worst >= need) continue;
    const key = name(el) + '|' + Math.round(worst * 10);
    if (seen.has(key)) continue;
    seen.add(key);
    const hex = c => '#' + [c.r, c.g, c.b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
    out.push({ what: name(el), text: (own || el.value || '').slice(0, 50), ratio: Math.round(worst * 100) / 100, need,
      fg: hex(wf), bg: hex(wb), size: Math.round(size), gradientText: clipText || undefined });
  }
  return out;
}

export async function audit({ theme = 'light', base = 'http://127.0.0.1:8907', routes = ROUTES, width = 1300, sabotage = '' } = {}) {
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  await ctx.addInitScript(t => {
    let real;
    Object.defineProperty(window, 'AUREUM_CONFIG', { configurable: true, get() { return real; },
      set(v) { real = v; if (real) real.supabase = { url: '', anonKey: '' }; } });
    /* As a CHOICE, not just a stored name: a theme nobody picked gives way
       to the default when the account loads, and the audit then measures
       light three times and reports three passes. */
    try {
      localStorage.setItem('aureum.theme', t);
      localStorage.setItem('aureum.appearance', JSON.stringify({ theme: t, picked: true }));
    } catch {}
    /* The pre-roll and first-run tours would sit over the page. */
    try { sessionStorage.setItem('aureum-passkey', '1'); } catch {}
  }, theme);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  const results = [];
  const broken = [], read = {};
  const visit = async (route, on = page) => {
    /* 'route@@selector' opens the page and then presses something, for a
       state that only exists after a press. A press that misses is a page
       that was not measured, so it counts as broken. */
    const [hash, ...press] = route.split('@@');
    /* Two states of one address differ only here, and a goto that changes
       nothing but the hash does not reload. */
    await on.goto(base + '/index.html?r=' + Math.random() + hash, { waitUntil: 'domcontentloaded' });
    await on.waitForTimeout(1600);
    for (const sel of press) {
      await on.click(sel, { timeout: 5000 }).catch(() => broken.push(route + ' (nothing to press)'));
      await on.waitForTimeout(700);
    }
    if (await on.evaluate(() => /^Something went wrong/.test(document.querySelector('#view h1')?.textContent || ''))) broken.push(route);
    const shown = await on.evaluate(() => document.documentElement.getAttribute('data-theme') || 'dark');
    if (shown !== theme) broken.push(route + ' (drawn in the ' + shown + ' theme)');
    /* The control: t152 passes a rule that breaks a colour and expects this
       to say so. An audit that cannot fail is not evidence. */
    if (sabotage) { await on.addStyleTag({ content: '* { transition: none !important } ' + sabotage }); await on.waitForTimeout(300); }
    const rows = await on.evaluate(measure);
    rows.forEach(r => results.push(Object.assign({ route }, r)));
    read[route] = await on.evaluate(() => (document.getElementById('view')?.innerText || '').trim().length);
  };

  /* Signed out first: the landing page and the sign-in card. */
  await page.goto(base + '/index.html?r=' + Math.random() + '#/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  for (const r of routes.filter(r => r === '#/' || r === '#/auth')) await visit(r);

  await page.goto(base + '/index.html#/auth'); await page.waitForTimeout(900);
  await page.click('#auth-toggle'); await page.waitForTimeout(300);
  await page.fill('input[name=name]', 'Dr Audit');
  await page.fill('input[name=email]', 'ayeshmantha@gmail.com');
  await page.fill('input[name=password]', 'Lotus-pond-41');
  await page.click('#auth-form button[type=submit]'); await page.waitForTimeout(1700);
  await page.evaluate(async () => {
    await Backend.publishPaper({ id: 'ca-paper', title: 'Antepartum haemorrhage', categoryId: 'obstetrics',
      sectionId: 'obs-antenatal', topicId: 't-preconception', sba: 2, emq: 0, tf: 0, tracks: ['pgim-og-2'],
      content: { topic: 'APH', sba: [
        { stem: 'A 32-year-old at 34 weeks bleeds painlessly.', lead: 'What is the most likely cause?',
          options: ['Placenta praevia', 'Abruption', 'Vasa praevia', 'Cervicitis', 'Show'], answer: 0,
          explanation: 'Painless bleeding suggests praevia.', hook: 'Painless = praevia' },
        { stem: 'Second question stem.', options: ['a', 'b', 'c', 'd', 'e'], answer: 1, explanation: 'b.' }] } });
    await Backend.publishOsceStation({ id: 'ca-osce', topic: 'Abdominal incisions', scenario: 'Discuss the choice of incision.',
      tracks: ['pgim-og-2'], minutes: 15, questions: [{ prompt: 'Which incision?', marks: 10, marking_points: ['Pfannenstiel'] }] });
    await Backend.publishFlashcardDeck({ id: 'ca-deck', title: 'Abnormal uterine bleeding', cardCount: 1, tracks: ['pgim-og-2'],
      content: { topic: 'AUB', cards: [{ id: '1', question: 'What replaced menorrhagia?', answer: 'Heavy menstrual bleeding' }] } });
    await Backend.publishCase({ id: 'ca-case', topic: 'Postpartum haemorrhage', tracks: ['pgim-og-2'], phases: [], questions: [] });
    await Backend.saveTrack({ id: 'ca-paid', name: 'MRCOG Part 2', short: 'MRCOG 2', stage: 'pg-exit', subjects: [],
      sort: 20, isLive: true, isFree: false, positions: [], priceLkr: 2500, billingPeriod: 'month' });
    /* A paper of every kind, left half done with one right and one wrong:
       the tints a candidate reads most are the ones on an ANSWERED
       question, and an untouched one shows none of them. */
    const sba = n => ({ stem: 'Stem ' + n, lead: 'What next?', options: ['One', 'Two', 'Three'], answer: 0, explanation: 'Because.', hook: 'One first' });
    await Backend.publishPaper({ id: 'ca-mid', title: 'Early pregnancy', categoryId: 'obstetrics',
      sectionId: 'obs-antenatal', topicId: 't-preconception', sba: 3, emq: 2, tf: 3, tracks: ['pgim-og-2'],
      content: { topic: 'Early pregnancy', sba: [sba(1), sba(2), sba(3)],
        emq: [{ theme: 'Bleeding', instruction: 'Match each woman.', options: ['A. Miscarriage', 'B. Ectopic', 'C. Molar'],
          stems: [{ stem: 'An empty uterus.', answer: 1, explanation: 'Ectopic.' }, { stem: 'A snowstorm.', answer: 2 }] }],
        tf: [{ lead: 'Regarding miscarriage:', statements: [{ stem: 'It is common.', answer: true, explanation: 'One in five.', hook: 'One in five' },
          { stem: 'It is always painful.', answer: false }, { stem: 'It recurs in most.', answer: false }] }] } });
    const half = (kind, answers) => Backend.saveSession('ca-mid:' + kind + ':study', { mode: 'study', kind, index: 0, flags: [], answers,
      revealed: answers.map(x => x !== null), answered: answers.filter(x => x !== null).length, total: answers.length });
    await half('SBA', [1, 0, null]); await half('EMQ', [0, null]); await half('TF', [0, 0, null]);
    await Backend.saveReviewItem('ca-paper:SBA:1', { paperTitle: 'Antepartum haemorrhage', due: '2020-01-01', interval: 1, ease: 2.5, reps: 0, lapses: 0, wrongCount: 1 });
    /* Finished attempts, so results, history and the charts have something
       to draw. */
    let a = null;
    for (const [i, percent] of [40, 55, 60, 70, 75, 50].entries()) {
      a = await Backend.recordAttempt({ paperId: 'ca-paper', paperTitle: 'Antepartum haemorrhage', categoryId: 'obstetrics', categoryTitle: 'Obstetrics',
        kind: 'SBA', mode: 'study', total: 2, correct: 1, percent, durationSec: 60, date: new Date(Date.now() - (6 - i) * 864e5).toISOString(),
        detail: [{ chosen: 1, isCorrect: false }, { chosen: 1, isCorrect: true }] }).catch(() => null);
    }
    window.__lastAttempt = a && (a.attemptId || a.id);
    /* Enough stations and mocks for every chart to draw both its layers, and
       a set nobody filed, so the queue shows its form. */
    for (let i = 0; i < 40; i++) await Backend.saveOsceAttempt({ id: 'ca-o' + i, station_id: 'ca-osce', station: { topic: 'Station ' + (i % 7), pass_mark: 14 },
      created: Date.now() - (40 - i) * 864e5, result: { percent: 45 + (i % 9) * 5, total: 12, max: 20, pass: i % 9 > 4 } });
    for (let i = 0; i < 8; i++) await Backend.saveMockResult({ id: 'ca-m' + i, date: new Date(Date.now() - (8 - i) * 864e5).toISOString(),
      percent: 55 + i * 3, total: 10, correct: 6, xpGained: 60, detail: [] });
    await Backend.publishPaper({ id: 'ca-lost', title: 'Not filed', sba: 1, emq: 0, tf: 0, tracks: ['x'], content: { topic: 'x', sba: [sba(1)] } });
    /* Something in each part of the Editor area: a set half read, a flag
       with a reason, a suggestion in every state, and a second reviewer. */
    const store = Object.keys(localStorage).find(k => /published$/.test(k)).replace('published', '');
    const put = (k, v) => localStorage.setItem(store + k, JSON.stringify(v)), get = k => JSON.parse(localStorage.getItem(store + k) || '[]');
    const papers = get('published'); papers.find(x => x.id === 'ca-paper').review_status = 'in_review'; papers.find(x => x.id === 'ca-lost').tracks = []; put('published', papers);
    put('qedits', { 'ca-paper:SBA:1': { flagged: true, flag_note: 'Two options are right.' } });
    for (const n of [1, 2, 3]) await Backend.submitProposal({ questionKey: 'ca-mid:SBA:' + n, proposed: {}, note: 'NICE' });
    put('proposals', get('proposals').map((x, n) => ({ ...x, status: ['pending', 'approved', 'rejected'][n] })));
    put('questionreviews', [{ questionKey: 'a', reviewedBy: 'someone' }, { questionKey: 'b', reviewedBy: (await Backend.currentUser()).id }]);
    /* The catalogue is cached on the device for fifteen minutes, and it was
       cached before the paper above existed. */
    Data.bustPapers();
  });
  const last = await page.evaluate(() => window.__lastAttempt || '');
  /* Four tabs of one signed-in browser: the screens only read, so they do
     not get in each other's way, and three themes fit in a coffee break. */
  const queue = routes.filter(r => r !== '#/' && r !== '#/auth').map(r => r === '#/results/LAST' ? '#/results/' + last : r);
  await Promise.all(Array.from({ length: 4 }, async () => {
    const tab = await ctx.newPage();
    tab.setDefaultTimeout(20000);
    tab.on('pageerror', e => errors.push(e.message));
    while (queue.length) await visit(queue.shift(), tab);
  }));

  await browser.close();
  return { theme, results, errors, broken, read };
}

/* ---------- run from the command line ---------- */
if (import.meta.url === 'file://' + process.argv[1]) {
  const theme = process.argv.find(a => /^(light|dark|night)$/.test(a)) || 'light';
  const width = Number(process.argv.find(a => /^\d{3,4}$/.test(a))) || 1300;
  const { results, errors, broken } = await audit({ theme, width });
  if (process.argv.includes('--json')) { console.log(JSON.stringify(results, null, 1)); process.exit(0); }
  const groups = {};
  for (const r of results) {
    const k = r.what + '  ' + r.fg + ' on ' + r.bg;
    (groups[k] = groups[k] || { ...r, routes: new Set(), n: 0 }).n++;
    groups[k].routes.add(r.route);
  }
  const list = Object.values(groups).sort((a, b) => a.ratio - b.ratio);
  console.log(`\n${theme} theme — ${results.length} failing text elements in ${list.length} kinds\n`);
  for (const g of list) {
    console.log(`${String(g.ratio).padEnd(5)} (need ${g.need})  ${g.what}${g.gradientText ? ' [gradient text]' : ''}`);
    console.log(`      ${g.fg} on ${g.bg} · ${g.size}px · "${g.text}" · ${[...g.routes].slice(0, 4).join(' ')}${g.routes.size > 4 ? ' …' : ''}`);
  }
  if (broken.length) console.log('\nDID NOT OPEN, so was not measured:\n  ' + broken.join('\n  '));
  if (errors.length) console.log('\npage errors:\n  ' + errors.join('\n  '));
}
