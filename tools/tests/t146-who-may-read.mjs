/* t146 — who may read what, decided where it cannot be talked round.

   Found while auditing sign-up for "make it a commercial-grade flow".
   Every hole below was reproduced against a real Postgres running the
   real schema.sql (tools/db/access-probe.sql) before it was closed:

   §1 AN ANONYMOUS VISITOR COULD READ THE WHOLE FREE COURSE. The anon key
   is public — it has to be — and can_read_tracks() let anybody read a
   free course's rows. A three-line script downloaded the Part 2 bank
   without an account.

   §1 APPROVAL WAS A PAINTED DOOR. renderApprovalGate() stopped a pending
   sign-up seeing the app; the database served them everything. Approval
   is now asked by the database, in can_read_tracks().

   §1 EVERY MEMBER COULD READ EVERY MEMBER'S EMAIL. "profiles card read"
   granted every column of every profile to anybody signed in. Members now
   see each other through user_directory — id, number, name, avatar — and
   nothing else; anonymous visitors do not see it at all.

   §1 TWO COLUMNS COULD BE SET BY THEIR OWN HOLDER. `plan` (added in v139
   and never guarded) and `user_no`. protect_feature_flags() now reverts
   both for anybody but an admin, and a profile may only be CREATED as a
   pending, free student.

   §2 is the app reading what it is now allowed to; §3 is the landing page,
   which used to count the bank by reading it; §4 is the login library,
   which was an unpinned CDN script — every new release went into the
   sign-in page the minute it was published. */
import { launch } from './browser.mjs';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
const B = process.argv[2] || 'http://127.0.0.1:8907';
const bad = [];
let fails = 0;
const say = (w, c, x) => { console.log('  ' + (c ? '✓' : '✗') + ' ' + w + (x !== undefined ? ' — ' + x : '')); if (!c) fails++; };
const sec = t => console.log('\n======== ' + t + ' ========');

/* ---------------------------------------------------------------- */
sec('1. THE DATABASE DECIDES');
const sql = readFileSync('supabase/schema.sql', 'utf8');
const s41 = sql.slice(sql.indexOf('WHO MAY READ WHAT, AND WHAT ANYBODY MAY SEE OF ANYBODY ELSE'));
say('section 41 exists and comes last, after everything it redefines',
  s41.length > 1000 && sql.lastIndexOf('create or replace function public.can_read_tracks') > sql.indexOf('WHO MAY READ WHAT, AND WHAT ANYBODY'));
const crt = s41.slice(s41.indexOf('function public.can_read_tracks'), s41.indexOf('$$;', s41.indexOf('function public.can_read_tracks')));
say('reading a course needs approval — or being staff', /public\.is_editor\(\)\s*\n?\s*or \(public\.is_approved\(\) and/.test(crt), crt.replace(/\s+/g, ' ').slice(0, 160));
say('  is_approved() asks the profile, not the browser',
  /function public\.is_approved\(\)[\s\S]{0,300}status = 'approved'[\s\S]{0,80}id = auth\.uid\(\)/.test(s41));
say('  and an unknown caller is not approved (coalesce … false)',
  /function public\.is_approved\(\)[\s\S]{0,300}coalesce\([\s\S]{0,120}false\)/.test(s41));

const lastCreate = sql.lastIndexOf('create policy "profiles card read"');
const lastDrop = sql.lastIndexOf('drop policy if exists "profiles card read"');
say('"profiles card read" is dropped after the last place it is made', lastDrop > lastCreate && lastDrop > 0);
say('user_directory exposes id, number, name and avatar — no email',
  /create or replace view public\.user_directory as\s*select id, user_no, name, avatar_url from public\.profiles/.test(s41)
  && !/user_directory as[^;]*email/.test(s41));
say('  anonymous visitors cannot read it; members can',
  /revoke all on public\.user_directory from anon;/.test(s41) && /grant select on public\.user_directory to authenticated;/.test(s41));

const pff = s41.slice(s41.indexOf('function public.protect_feature_flags'), s41.indexOf('$$;', s41.indexOf('function public.protect_feature_flags')));
for (const col of ['feature_flags', 'status', 'role', 'plan', 'user_no'])
  say('  a member cannot set their own ' + col, new RegExp('new\\.' + col + '\\s*:?=\\s*old\\.' + col).test(pff));
say('a profile can only be created pending, free and a student',
  /create policy "own profile insert" on public\.profiles for insert\s*with check \(auth\.uid\(\) = id and role = 'student' and status = 'pending' and plan = 'free'\)/.test(s41));
say('the bank\'s size is a function anonymous visitors may call',
  /function public\.public_counts\(\)/.test(s41) && /grant execute on function public\.public_counts\(\) to anon, authenticated;/.test(s41));
say('  it counts only what is published, live and not archived',
  /review_status = 'published'/.test(s41) && /archived_at is null/.test(s41.slice(s41.indexOf('public_counts'))));
say('  and a malformed count in one paper cannot break it (guarded casts)', /~ '\^\\d\+\$'/.test(s41));
say('the access probe is in the repo, for checking this against a real Postgres',
  existsSync('tools/db/access-probe.sql') && existsSync('tools/db/supa-stub.sql') && existsSync('tools/db/README.md'));

/* ---------------------------------------------------------------- */
sec('2. THE APP READS WHAT IT MAY');
const be = readFileSync('js/backend.js', 'utf8');
const cloud = be.slice(be.indexOf('let sb = null;'));
const fnBody = name => { const i = cloud.indexOf('async function ' + name + '('); return cloud.slice(i, cloud.indexOf('\n    }', i)); };
for (const f of ['listChatPeople', 'listMemberCards'])
  say(f + ' reads user_directory, not profiles',
    /from\('user_directory'\)/.test(fnBody(f)) && !/from\('profiles'\)/.test(fnBody(f)));
say('nothing in the cloud backend still asks profiles for everybody\'s name and email',
  !/from\('profiles'\)\.select\('id, ?name, ?email'\)/.test(cloud));
say('publicCounts is exported by both backends',
  (be.match(/updateProfile, publicCounts,/g) || []).length === 2);

/* ---------------------------------------------------------------- */
sec('4. THE LOGIN LIBRARY IS OURS');
const VEND = 'vendor/supabase-js-2.120.0.js';
say('the library is committed', existsSync(VEND));
const hash = 'sha384-' + createHash('sha384').update(readFileSync(VEND)).digest('base64');
const readme = readFileSync('vendor/README.md', 'utf8');
say('  byte-for-byte the release the README names', readme.includes(hash), hash);
say('  and the backend loads that file', be.includes("const SUPABASE_JS = '" + VEND + "';"));
const anyCdn = ['js/backend.js', 'index.html', 'js/app.js'].some(f => /cdn\.jsdelivr\.net\/npm\/@supabase/.test(readFileSync(f, 'utf8')));
say('no supabase-js from a CDN anywhere it could load from', !anyCdn);
say('the vendored file is cached as immutable — its name changes with its version',
  /\/vendor\/\*\s*\n\s*Cache-Control: public, max-age=31536000, immutable/.test(readFileSync('_headers', 'utf8')));

/* ---------------------------------------------------------------- */
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(() => { let real;
  Object.defineProperty(window, 'AUREUM_CONFIG', { configurable: true, get() { return real; },
    set(v) { real = v; if (real) real.supabase = { url: '', anonKey: '' }; } }); });
const page = await ctx.newPage();
page.setDefaultTimeout(20000);
page.on('pageerror', e => bad.push('PAGEERROR ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/ERR_|Failed to load|net::/.test(m.text())) bad.push('CONSOLE ' + m.text()); });

await page.goto(B + '/index.html?r=' + Math.random() + '#/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(900);
const lib = await page.evaluate(async src => {
  const r = await fetch('/' + src);
  await new Promise((res, rej) => { const s = document.createElement('script'); s.src = '/' + src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  const c = window.supabase.createClient('https://example.invalid', 'anon');
  return { status: r.status, type: r.headers.get('content-type') || '',
    api: ['signUp', 'signInWithPassword', 'resetPasswordForEmail', 'resend', 'updateUser', 'signOut'].every(k => typeof c.auth[k] === 'function') && typeof c.rpc === 'function' };
}, VEND);
say('the vendored library is served as JavaScript', lib.status === 200 && /javascript/.test(lib.type), lib.status + ' ' + lib.type);
say('  and gives the sign-up, sign-in, reset and resend calls', lib.api);

/* ---------------------------------------------------------------- */
sec('3. A VISITOR IS TOLD HOW BIG THE BANK IS, NOT HANDED IT');
await page.evaluate(async () => {
  await Backend.signUp({ name: 'Dr Didula Ayeshmantha', email: 'ayeshmantha@gmail.com', password: 'Lotus-pond-41' });
  await Backend.publishPaper({ id: 't146-a', title: 'T146 A', categoryId: 'obstetrics', sba: 7, emq: 3, tracks: ['pgim-og-2'],
    review_status: 'published', questions: { sba: [], emq: [] } });
  await Backend.signOut();
});
await page.goto(B + '/index.html?r=' + Math.random() + '#/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
const landing = await page.evaluate(async () => {
  const c = await Backend.publicCounts();
  const cells = [...document.querySelectorAll('#hero-stats .hero-stat strong')].map(x => Number(x.textContent));
  return { c, cells, user: !!(await Backend.currentUser()) };
});
say('signed out', !landing.user);
say('the landing page shows the counts public_counts() gives',
  landing.cells.length === 3 && landing.cells[0] === landing.c.papers && landing.cells[1] === landing.c.sba && landing.cells[2] === landing.c.emq,
  JSON.stringify(landing));
say('  and they include the paper just published', landing.c.papers >= 1 && landing.c.sba >= 7);
const app = readFileSync('js/app.js', 'utf8');
const land = app.slice(app.indexOf('const host = document.getElementById(\'hero-stats\')') - 900, app.indexOf('const host = document.getElementById(\'hero-stats\')'));
say('  a signed-out visitor is never asked to read the bank to count it',
  /if \(user\) \{[\s\S]*Data\.myPapers\(\)[\s\S]*\} else \{[\s\S]*Backend\.publicCounts\(\)/.test(land));

/* ---------------------------------------------------------------- */
sec('5. STAMPS');
const stamp = await page.evaluate(async () => {
  const h = await (await fetch('/index.html')).text();
  const sw = await (await fetch('/sw.js')).text();
  const vs = [...new Set([...h.matchAll(/\?v=(\d+)/g)].map(m => m[1]))];
  return { vs, sw: vs.length === 1 && sw.includes("'aureum-v" + vs[0] + "'") };
});
say('one version across every asset', stamp.vs.length === 1, stamp.vs.join(', '));
say('  the service worker agrees', stamp.sw);

console.log('\nerrors on the page: ' + (bad.length ? '\n  ' + bad.join('\n  ') : 'none'));
if (bad.length) fails += bad.length;
console.log('\nfails=' + fails);
await browser.close();
process.exit(fails ? 1 : 0);
