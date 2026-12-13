/* t144 — the OSCE second edition, end to end.

   §3 IS A BUG THAT WOULD HAVE DESTROYED DATA THE MOMENT ANYBODY FOLLOWED
   THE BRIEF. A station's id was 'osce-' + its topic, and publishing is an
   upsert on id. Editions require a re-made station to carry the SAME
   topic as the one it replaces — that is how the bank knows it
   supersedes it — so the second edition got the first edition's id and
   OVERWROTE it: not archived, gone, and any past attempt pointing at that
   id would have shown the new questions instead of the ones the
   candidate answered. OSCE editions never worked. t136 checked the
   grouping logic and never imported two stations of one topic — which
   is the gap between testing a rule and testing what happens.

   §4 IS THE SEVENTH TIME A READ DROPPED THE COLUMN ITS FILTER NEEDS. The
   cloud OSCE read has carried `edition` and `archived_at` since v136; the
   local key list was never told, so locally every station read as
   edition 1 and nothing was ever archived.

   §1 AND §2 ARE WHY THE BRIEF CAN BE BELIEVED. A handover document is
   pasted into another project and trusted there, where nobody can see
   this code. So its worked example is run through the REAL validator,
   and each rule it states is checked against the code that enforces it.

   §5 IS THE COPYRIGHT LINE, MADE STRUCTURAL. The existing stations were
   written by other people; the second edition is written from primary
   sources, starting from the topic NAMES. The export is the only thing
   that crosses from AUREUM to the writing project, the cards it is drawn
   from carry each station's scenario, and so it is built from a whitelist
   and asserted to contain no station content. */
import { launch } from './browser.mjs';
import { readFileSync } from 'node:fs';
const B = process.argv[2] || 'http://127.0.0.1:8907';
const bad = [];
let fails = 0;
const say = (w, c, x) => { console.log('  ' + (c ? '✓' : '✗') + ' ' + w + (x !== undefined ? ' — ' + x : '')); if (!c) fails++; };
const sec = t => console.log('\n======== ' + t + ' ========');

const brief = readFileSync('docs/OSCE-HANDOVER.md', 'utf8');
const dev = readFileSync('js/dev-console.js', 'utf8');
const example = JSON.parse((brief.match(/```json\n([\s\S]*?)\n```/) || [])[1] || 'null');

const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1300, height: 1000 } });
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
await page.evaluate(() => { sessionStorage['aureum-passkey'] = '1'; });
await page.goto(B + '/index.html?r=' + Math.random() + '#/dev/osce', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2600);

/* ---------------------------------------------------------------- */
sec('1. THE BRIEF’S EXAMPLE IS ONE AUREUM ACCEPTS');

say('the brief carries a worked example', !!example && !!example.topic, example && example.topic);
const verdict = await page.evaluate(d => DevConsole.validateOsce(d), example);
/* The real validator, not a copy of its rules. */
say('  which the real importer validates without complaint', verdict.length === 0, verdict.join('; ') || 'clean');
const sum = (example.questions || []).reduce((n, q) => n + Number(q.marks), 0);
say('  its marks add up to its total', sum === example.total_marks, `${sum} / ${example.total_marks}`);
say('  it is a second edition', example.edition === 2);
/* What the brief tells the writer to leave out, the example leaves out. */
say('  and carries no id, tracks or subject', !('id' in example) && !('tracks' in example) && !('subject' in example));
say('  between three and eight questions', example.questions.length >= 3 && example.questions.length <= 8,
  example.questions.length + ' questions');
say('  with a source named', /Green-top|NICE|WHO/.test(example.source_file || ''));

/* ---------------------------------------------------------------- */
sec('2. EVERY RULE THE BRIEF STATES IS THE RULE THE CODE KEEPS');

/* "Topics match once trimmed and case is ignored — nothing else." The
   brief's own table, row by row, against the function that decides. */
const table = await page.evaluate(() => {
  const k = t => Course.stationKey({ topic: t });
  const base = k('Postpartum haemorrhage');
  return {
    caseAndSpace: k('postpartum haemorrhage ') === base,
    spelling: k('Postpartum hemorrhage') === base,
    longer: k('Primary postpartum haemorrhage') === base,
    abbreviation: k('PPH') === base
  };
});
say('case and outer spaces are ignored, as the table says', table.caseAndSpace);
say('  a spelling difference is a different station', !table.spelling);
say('  a longer name is a different station', !table.longer);
say('  an abbreviation is a different station', !table.abbreviation);
/* One definition: if the bank and the importer normalised differently,
   a station could supersede in one and be unrelated in the other. */
say('the bank and the importer share one definition of "the same station"',
  /Course\.newestEdition\(scoped, Course\.stationKey/.test(readFileSync('js/osce.js', 'utf8'))
  && /Course\.stationKey\(p\) === key/.test(dev));

say('"a supplied id is ignored" — both import paths discard it',
  (dev.match(/delete d\.id;/g) || []).length >= 2 && /await osceIdentity\(d\)/.test(dev));
say('"the file’s edition wins over the picker"',
  /if \(editionSel && !rec\.edition\)/.test(dev));
say('"marks must add up exactly, or the file is refused"',
  (await page.evaluate(() => DevConsole.validateOsce({ topic: 't', scenario: 's', total_marks: 100,
    questions: [{ prompt: 'p', marks: 90, marking_points: ['x'] }] }))).some(e => /add up to 90/.test(e)));
/* The originality rule is stated as a rule, with its reasons. */
say('the brief forbids reworking an existing station, and says why',
  /\*\*Never\*\* rework, paraphrase, "slightly alter"/.test(brief)
  && /still somebody else's station/.test(brief) && /\*\*decline\*\*/.test(brief));

/* ---------------------------------------------------------------- */
sec('3. A SECOND EDITION SITS BESIDE THE FIRST — IT DOES NOT OVERWRITE IT');

const paste = (doc, ed) => page.evaluate(async ([doc, ed]) => {
  const sel = document.querySelector('#os-import-edition'); if (sel) sel.value = String(ed);
  document.getElementById('os-paste').value = JSON.stringify(doc);
  document.getElementById('os-paste-btn').click();
  await new Promise(r => setTimeout(r, 900));
  return (document.getElementById('os-paste-result') || {}).textContent.trim();
}, [doc, ed]);
const station = (topic, tag) => ({ topic, scenario: 'SCENARIO-' + tag, total_marks: 10,
  questions: [{ prompt: 'Q-' + tag, marks: 10, marking_points: ['p'] }] });
const rowsFor = topic => page.evaluate(async topic => {
  const all = (await Backend.getOsceStations()).filter(s => Course.stationKey(s) === Course.stationKey({ topic }));
  const out = [];
  for (const s of all) {
    const f = await Backend.getOsceStation(s.id);
    out.push({ id: s.id, edition: s.edition, scenario: f && (f.scenario || (f.meta || {}).scenario) });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}, topic);

await paste(station('Shoulder dystocia', 'FIRST'), 1);
await paste(station('Shoulder dystocia', 'SECOND'), 2);
let rows = await rowsFor('Shoulder dystocia');
/* THE BUG. Before v144 this was one row, scenario SECOND. */
say('publishing a second edition keeps the first', rows.length === 2 && rows.some(r => r.scenario === 'SCENARIO-FIRST'),
  rows.map(r => `${r.id}=${r.scenario}`).join(' · '));
say('  under its original id, so its past attempts still point at it',
  rows.some(r => r.id === 'osce-shoulder-dystocia' && r.scenario === 'SCENARIO-FIRST'));
/* `--` cannot occur in a slug, so no real topic can collide with it. */
say('  and the second edition takes an id of its own', rows.some(r => r.id === 'osce-shoulder-dystocia--e2'));

await paste(station('Shoulder dystocia', 'SECOND-CORRECTED'), 2);
rows = await rowsFor('Shoulder dystocia');
say('correcting the second edition updates it in place', rows.length === 2
  && rows.some(r => r.id === 'osce-shoulder-dystocia--e2' && r.scenario === 'SCENARIO-SECOND-CORRECTED'),
  rows.length + ' rows');

const shown = await page.evaluate(async () => {
  OSCE.bustStations?.();
  const all = await Backend.getOsceStations();
  return Course.newestEdition(all.filter(s => /shoulder/i.test(s.topic)), Course.stationKey, false).map(s => s.id);
});
say('the bank shows candidates the second edition only', shown.join() === 'osce-shoulder-dystocia--e2', shown.join());

/* Stations imported between v136 and v144 were stored as edition 2 under
   the OLD id scheme. Their next correction must update them, not make a
   twin — which is why the importer LOOKS UP the row rather than
   recomputing its id. */
const legacy = await page.evaluate(async () => {
  await Backend.publishOsceStation({ id: 'osce-cord-prolapse', topic: 'Cord prolapse', edition: 2,
    scenario: 'SCENARIO-OLD-SCHEME', total_marks: 10,
    questions: [{ prompt: 'q', marks: 10, marking_points: ['p'] }] });
  OSCE.bustStations?.();
  return true;
});
await paste(station('Cord prolapse', 'CORRECTED'), 2);
rows = await rowsFor('Cord prolapse');
say('a station from before v144 is corrected in place, not duplicated',
  legacy && rows.length === 1 && rows[0].id === 'osce-cord-prolapse' && rows[0].scenario === 'SCENARIO-CORRECTED',
  rows.map(r => `${r.id}=${r.scenario}`).join(' · '));

/* Keyed on topic alone, the Drive scan read a re-made station as a
   duplicate of the one it replaces and never offered it. */
say('the Drive scan offers a re-made station rather than skipping it',
  /if \(!have\.has\(resolveOsceId\(probe, published\)\)\) staged\.push\(doc\)/.test(dev));

/* ---------------------------------------------------------------- */
sec('4. THE LOCAL READ CARRIES WHAT ITS FILTER NEEDS');

const be = readFileSync('js/backend.js', 'utf8');
const keys = (be.match(/const OSCE_CARD_KEYS = \[([\s\S]*?)\];/) || [])[1] || '';
say('the local station card carries the edition', /'edition'/.test(keys));
say('  and whether it is archived', /'archivedAt'/.test(keys));
const arch = await page.evaluate(async () => {
  await Backend.setArchived('osce_stations', ['osce-shoulder-dystocia--e2'], true);
  OSCE.bustStations?.();
  const all = await Backend.getOsceStations();
  const card = all.find(s => s.id === 'osce-shoulder-dystocia--e2');
  const shown = Course.newestEdition(all.filter(s => /shoulder/i.test(s.topic)), Course.stationKey, false).map(s => s.id);
  await Backend.setArchived('osce_stations', ['osce-shoulder-dystocia--e2'], false);
  OSCE.bustStations?.();
  return { archived: Course.isArchived(card), shown };
});
say('an archived station reads as archived', arch.archived);
/* With the second edition put away, the first is what is offered again. */
say('  and the bank falls back to the edition still live', arch.shown.join() === 'osce-shoulder-dystocia',
  arch.shown.join());

/* ---------------------------------------------------------------- */
sec('5. THE TOPIC LIST, AND NOTHING BUT THE TOPIC LIST');

/* A topic nobody has re-made yet, so the ordering below has something
   to order. Without it every topic here is already done and "to do comes
   first" is true of an empty list. */
await paste(station('Eclampsia', 'ONLY-FIRST'), 1);
await page.goto(B + '/index.html?r=' + Math.random() + '#/dev/osce', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2600);
const csv = await page.evaluate(async () => {
  let text = null;
  const real = URL.createObjectURL;
  URL.createObjectURL = blob => { blob.text().then(t => { text = t; }); return real.call(URL, blob); };
  document.querySelector('#os-topics-csv').click();
  await new Promise(r => setTimeout(r, 500));
  URL.createObjectURL = real;
  return text;
});
const lines = (csv || '').trim().split('\n');
say('the OSCE list can export its topics', !!csv && lines.length > 1, (lines.length - 1) + ' topics');
say('  with exactly the columns the brief names',
  lines[0] === 'topic,collection,course,subject,editions,status', lines[0]);
/* THE LINE. Every station above had a scenario, and none may appear. */
say('  and no station content in it at all', !/SCENARIO-|Q-FIRST|Q-SECOND/.test(csv || ''));
/* One job per topic: a topic with two editions is one row, already done. */
const sd = lines.filter(l => /Shoulder dystocia/.test(l));
say('one row per topic, however many editions', sd.length === 1, sd.length + ' rows for Shoulder dystocia');
say('  marked as re-made once its second edition is live', /"re-made"/.test(sd[0] || ''), sd[0]);
const cp = lines.find(l => /Cord prolapse/.test(l)) || '';
say('a topic still on its first edition is marked to re-make', /^"Eclampsia".*"to re-make"$/.test(lines.find(l => /Eclampsia/.test(l)) || ''));
/* The writer works down the file; the jobs go at the top. */
say('  and the work still to do is listed first', /"to re-make"$/.test(lines[1] || ''), lines[1]);
/* Built from named fields, so a field added to the card later cannot
   leak into the file by accident. */
say('the export is built from a whitelist, not by serialising a card',
  /function osceTopicRows\(/.test(dev) && /THE TOPIC LIST, AND ONLY THE TOPIC LIST/.test(dev)
  && !/JSON\.stringify\(st\)|JSON\.stringify\(list\)/.test(dev.slice(dev.indexOf('function osceTopicRows'), dev.indexOf('async function refreshOscePublished'))));
void cp;

/* ---------------------------------------------------------------- */
sec('6. STAMPS');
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
