/* t147 — signing up and getting back in, done the way a paid product does it.

   Asked for: "go through the sign-up and forgot-password process and make
   it an advanced, commercial-grade flow". What the audit found, and this
   file holds the line on:

   §3 A CONFIRMATION LINK WAS SHOWN "CHOOSE A NEW PASSWORD". One regex,
   /access_token=|type=recovery/, caught every Supabase link. A doctor
   confirming their email was asked to reset a password they had set a
   minute earlier — and then the client cleared the hash, the hashchange
   repainted the landing page, and they never learned it had worked.

   §3 AN EXPIRED LINK SAID NOTHING. #error=access_denied&error_code=
   otp_expired matched no route and fell through to the landing page.

   §4 "EMAIL NOT CONFIRMED" WAS A DEAD END. There was no way to ask for the
   email again; a sign-up whose link expired had to be deleted by hand.

   §2 SIGN-UP AND RESET DISAGREED ABOUT A PASSWORD. Sign-up checked
   nothing (Supabase's default floor is six); reset demanded eight. Now
   one rule, AuthKit.strength, everywhere a password is chosen — and
   "password123" is no longer one.

   §3 A COURSE CHOSEN AT SIGN-UP WAS LOST by anybody who confirmed by link,
   because it was claimed only by the sign-in form.

   §1 is the kit; §5 the reset; §6 the profile; §7 the backends. */
import { launch } from './browser.mjs';
import { readFileSync } from 'node:fs';
const B = process.argv[2] || 'http://127.0.0.1:8907';
const bad = [];
let fails = 0;
const say = (w, c, x) => { console.log('  ' + (c ? '✓' : '✗') + ' ' + w + (x !== undefined ? ' — ' + x : '')); if (!c) fails++; };
const sec = t => console.log('\n======== ' + t + ' ========');
const PW = 'Lotus-pond-41';

const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 950 } });
await ctx.addInitScript(() => { let real;
  Object.defineProperty(window, 'AUREUM_CONFIG', { configurable: true, get() { return real; },
    set(v) { real = v; if (real) real.supabase = { url: '', anonKey: '' }; } }); });
const page = await ctx.newPage();
page.setDefaultTimeout(15000);
page.on('pageerror', e => bad.push('PAGEERROR ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/ERR_|Failed to load|net::/.test(m.text())) bad.push('CONSOLE ' + m.text()); });
await page.goto(B + '/index.html?r=' + Math.random() + '#/auth', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(900);

/* ---------------------------------------------------------------- */
sec('1. ONE RULE FOR A PASSWORD, AND PLAIN WORDS FOR A FAILURE');
const kit = await page.evaluate(() => {
  const s = (p, h) => AuthKit.strength(p, h);
  return {
    short: s('Ab1!'), common: s('password123'), email: s('nimali.perera2026!', { email: 'nimali.perera@gmail.com' }),
    name: s('Nimali#2026x', { name: 'Dr Nimali Perera' }), run: s('aaaaaaaaaaaa'), long: s('Aa1!' + 'x'.repeat(70)),
    good: s('Lotus-pond-41'), phrase: s('green mangoes on tuesday'),
    f: ['Invalid login credentials', 'Email not confirmed', 'User already registered',
        'For security purposes, you can only request this after 42 seconds.', 'email rate limit exceeded',
        'Auth session missing!', 'Failed to fetch', 'New password should be different from the old password.',
        'Something odd'].map(m => AuthKit.friendly(new Error(m))),
    sug: [AuthKit.suggestEmail('a@gmial.com'), AuthKit.suggestEmail('a@gmail.com'), AuthKit.suggestEmail('a@pgim.cmb.ac.lk'), AuthKit.suggestEmail('a@hotmial.com')],
    links: [
      AuthKit.readLink({ hash: '#access_token=A&refresh_token=R&expires_in=3600&type=recovery', search: '' }),
      AuthKit.readLink({ hash: '#access_token=A&refresh_token=R&type=signup', search: '' }),
      AuthKit.readLink({ hash: '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', search: '' }),
      AuthKit.readLink({ hash: '#/auth', search: '' }),
      AuthKit.readLink({ hash: '#/library', search: '?r=1' }) ],
  };
});
say('too short is refused', !kit.short.ok);
say('"password123" is refused as one of the commonest', !kit.common.ok && /common/.test(kit.common.problems.join()), kit.common.problems.join(' '));
say('your own email in it is refused', !kit.email.ok);
say('your own name in it is refused', !kit.name.ok);
say('a run of one character is weak however long', !kit.run.ok);
say('over 72 characters is refused — bcrypt stops reading there', !kit.long.ok);
say('a sensible password passes', kit.good.ok && kit.good.score >= 2, kit.good.label);
say('  and so does a long passphrase of plain words', kit.phrase.ok, kit.phrase.label);
const kinds = kit.f.map(x => x.kind);
say('Supabase\'s words become plain ones, each with a kind',
  JSON.stringify(kinds) === JSON.stringify(['credentials', 'unconfirmed', 'exists', 'wait', 'wait', 'expired', 'offline', 'same', 'other']), kinds.join(','));
say('  the wait says how long', /42 seconds/.test(kit.f[3].message), kit.f[3].message);
say('  and an unknown message is passed through, not replaced by a guess', kit.f[8].message === 'Something odd');
say('a mistyped provider is noticed; a real one and an institution are not',
  kit.sug[0] === 'a@gmail.com' && kit.sug[1] === null && kit.sug[2] === null && kit.sug[3] === 'a@hotmail.com', JSON.stringify(kit.sug));
say('a recovery link is read as recovery', kit.links[0]?.kind === 'recovery' && kit.links[0].access_token === 'A' && kit.links[0].refresh_token === 'R');
say('a confirmation link is read as signup — not recovery', kit.links[1]?.kind === 'signup');
say('an expired link is read as an error with its code', kit.links[2]?.kind === 'error' && kit.links[2].code === 'otp_expired' && /expired/.test(kit.links[2].description));
say('our own routes are never mistaken for a link', kit.links[3] === null && kit.links[4] === null);

/* ---------------------------------------------------------------- */
sec('2. SIGNING UP');
await page.click('#auth-toggle'); await page.waitForTimeout(300);
const meter = await page.evaluate(() => !!document.querySelector('#auth-form .ak-meter'));
say('the sign-up form has a strength meter', meter);
await page.fill('input[name=name]', 'Dr Nimali Perera');
await page.fill('input[name=email]', 'nimali@gmial.com');
await page.locator('input[name=email]').blur(); await page.waitForTimeout(150);
const hint = await page.evaluate(() => { const h = document.getElementById('email-hint'); return h && !h.hidden ? h.textContent : ''; });
say('a mistyped email is caught before it costs a confirmation', /gmail\.com/.test(hint), hint.trim());
await page.click('#email-fix');
say('  and one tap fixes it', await page.inputValue('input[name=email]') === 'nimali@gmail.com');
await page.fill('input[name=password]', 'password123');
const shown = await page.evaluate(() => ({ score: document.querySelector('.ak-meter').dataset.score,
  problems: document.querySelector('.ak-problems').textContent }));
say('the meter marks "password123" weak, and says why', Number(shown.score) <= 1 && /common/.test(shown.problems), JSON.stringify(shown));
await page.click('.ak-eye');
say('show/hide reveals the password', await page.getAttribute('input[name=password]', 'type') === 'text');
await page.click('.ak-eye');
say('  and hides it again', await page.getAttribute('input[name=password]', 'type') === 'password');
await page.click('#auth-form button[type=submit]'); await page.waitForTimeout(400);
const refused = await page.evaluate(() => ({ err: document.getElementById('auth-error')?.textContent || '', user: location.hash }));
say('a weak password does not reach the server', /common/.test(refused.err) && refused.user === '#/auth', JSON.stringify(refused));
await page.fill('input[name=password]', PW);
await page.click('#auth-form button[type=submit]'); await page.waitForTimeout(1500);
say('a good one creates the account', await page.evaluate(() => location.hash) === '#/dashboard');

/* ---------------------------------------------------------------- */
sec('3. EMAIL LINKS GO WHERE THEY SAY');
await page.evaluate(() => {
  window.__t = { accepted: [], resent: [], reset: [], others: 0, claimed: 0 };
  Backend.acceptAuthLink = async l => { window.__t.accepted.push(l); };
  Backend.resendVerification = async e => { window.__t.resent.push(e); };
  Backend.requestPasswordReset = async e => { window.__t.reset.push(e); };
  Backend.signOutOthers = async () => { window.__t.others++; };
  const real = Course.claimPending; Course.claimPending = async (...a) => { window.__t.claimed++; return real(...a); };
  location.hash = '#access_token=AT&refresh_token=RT&expires_in=3600&token_type=bearer&type=signup';
});
await page.waitForTimeout(1200);
const conf = await page.evaluate(() => ({ href: location.href, h1: document.querySelector('.page-title')?.textContent || '',
  ok: !!document.getElementById('email-confirmed'), reset: !!document.getElementById('reset-form'), t: window.__t }));
say('a confirmation link says the email is confirmed', conf.ok && /confirmed/i.test(conf.h1), conf.h1);
say('  and is NOT shown "Choose a new password"', !conf.reset);
say('  the tokens were handed to the backend', conf.t.accepted.length === 1 && conf.t.accepted[0].access_token === 'AT' && conf.t.accepted[0].kind === 'signup');
say('  and are gone from the address bar and the history', !/access_token|refresh_token/.test(conf.href) && /#\/auth\/link$/.test(conf.href), conf.href);
say('  the course chosen at sign-up is claimed by the link, not only by the sign-in form', conf.t.claimed >= 1);
await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(900);
say('reloading the link page does not replay the link', await page.evaluate(() => location.hash) !== '#/auth/link'
  || !document.getElementById('email-confirmed'));

/* stubs are gone after the reload — put them back */
const stub = () => page.evaluate(() => {
  window.__t = { accepted: [], resent: [], reset: [], others: 0, updated: [] };
  Backend.acceptAuthLink = async l => { window.__t.accepted.push(l); };
  Backend.resendVerification = async e => { window.__t.resent.push(e); };
  Backend.requestPasswordReset = async e => { window.__t.reset.push(e); };
  Backend.signOutOthers = async () => { window.__t.others++; };
  const up = Backend.updatePassword; Backend.updatePassword = async p => { window.__t.updated.push(p); return up(p); };
});
await stub();
await page.evaluate(() => { location.hash = '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'; });
await page.waitForTimeout(900);
const exp = await page.evaluate(() => ({ h1: document.getElementById('link-problem')?.textContent || '', hash: location.hash,
  form: !!document.getElementById('relink-form') }));
say('an expired link says so', /expired/i.test(exp.h1), exp.h1);
say('  instead of falling through to the landing page', exp.form && exp.hash === '#/auth/link', exp.hash);
await page.fill('#relink-form input[name=email]', 'nimali@gmail.com');
await page.click('#relink-verify'); await page.waitForTimeout(400);
const re = await page.evaluate(() => ({ t: window.__t, sent: document.getElementById('relink-sent')?.textContent || '',
  btn: document.getElementById('relink-verify').disabled, label: document.getElementById('relink-verify').textContent }));
say('  and sends a fresh one from the same page', re.t.resent[0] === 'nimali@gmail.com' && /on its way/.test(re.sent));
say('  then waits before it may be asked again', re.btn && /\(\d+s\)/.test(re.label), re.label);
await page.click('#relink-reset'); await page.waitForTimeout(300);
say('  a reset link can be asked for from there too', (await page.evaluate(() => window.__t.reset))[0] === 'nimali@gmail.com');

/* ---------------------------------------------------------------- */
sec('4. "EMAIL NOT CONFIRMED" HAS A WAY OUT');
await page.evaluate(async () => { await Backend.signOut(); });
await page.evaluate(() => { location.hash = '#/auth'; }); await page.waitForTimeout(700);
await page.evaluate(() => { Backend.signIn = async () => { throw new Error('Email not confirmed'); }; });
await page.fill('input[name=email]', 'pending@example.com');
await page.fill('input[name=password]', PW);
await page.click('#auth-form button[type=submit]'); await page.waitForTimeout(400);
const unc = await page.evaluate(() => ({ err: document.getElementById('auth-error').textContent, btn: !!document.getElementById('auth-resend') }));
say('the message is in plain words', /confirm your email/i.test(unc.err), unc.err);
say('  with a button to send the email again', unc.btn);
await page.click('#auth-resend'); await page.waitForTimeout(300);
say('  which sends it to the address typed', (await page.evaluate(() => window.__t.resent)).includes('pending@example.com'));

await page.evaluate(() => { Backend.signIn = async () => { throw new Error('Invalid login credentials'); }; });
await page.click('#auth-form button[type=submit]'); await page.waitForTimeout(400);
const cred = await page.evaluate(() => ({ err: document.getElementById('auth-error').textContent, btn: !!document.getElementById('auth-reset') }));
say('a wrong password offers the reset, right there', /don't match/.test(cred.err) && cred.btn, cred.err);
await page.click('#auth-reset'); await page.waitForTimeout(300);
const carried = await page.evaluate(() => ({ form: !!document.getElementById('forgot-form'), email: document.querySelector('#forgot-form input[name=email]')?.value }));
say('  and the forgot form already has the email', carried.form && carried.email === 'pending@example.com', carried.email);
await page.click('#forgot-form button[type=submit]'); await page.waitForTimeout(400);
const sent = await page.evaluate(() => ({ ok: !!document.getElementById('forgot-sent'), text: document.getElementById('forgot-sent')?.textContent || '',
  again: document.getElementById('forgot-resend')?.disabled, t: window.__t.reset }));
say('"check your inbox" — worded the same whether or not the account exists', sent.ok && /If an account exists/.test(sent.text));
say('  with a resend that waits a minute first', sent.again === true);
say('  the reset was asked for the typed address', sent.t.includes('pending@example.com'));

/* ---------------------------------------------------------------- */
sec('5. CHOOSING A NEW PASSWORD');
await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(900);
await page.evaluate(async pw => { await Backend.signIn('nimali@gmail.com', pw); }, PW);
await stub();
await page.evaluate(() => { location.hash = '#access_token=AT&refresh_token=RT&type=recovery'; });
await page.waitForTimeout(1200);
const rp = await page.evaluate(() => ({ form: !!document.getElementById('reset-form'), meter: !!document.querySelector('#reset-form .ak-meter'),
  others: document.querySelector('#reset-form input[name=others]')?.checked, who: document.getElementById('reset-who')?.textContent || '' }));
say('a recovery link opens "Choose a new password"', rp.form);
say('  with the meter, and names the account', rp.meter && /nimali@gmail\.com/.test(rp.who), rp.who);
say('  "sign out every other device" is on by default', rp.others === true);
await page.fill('#reset-form input[name=p1]', 'password123');
await page.fill('#reset-form input[name=p2]', 'password123');
await page.click('#reset-form button[type=submit]'); await page.waitForTimeout(300);
say('the same rule as sign-up refuses a weak one', (await page.evaluate(() => window.__t.updated.length)) === 0);
await page.fill('#reset-form input[name=p1]', 'River-stone-77');
await page.fill('#reset-form input[name=p2]', 'River-stone-78');
await page.click('#reset-form button[type=submit]'); await page.waitForTimeout(300);
say('two different passwords are refused', /do not match/.test(await page.textContent('#reset-error')));
await page.fill('#reset-form input[name=p2]', 'River-stone-77');
await page.click('#reset-form button[type=submit]'); await page.waitForTimeout(900);
const done = await page.evaluate(() => ({ ok: !!document.getElementById('reset-done'), text: document.getElementById('reset-done')?.textContent || '', t: window.__t }));
say('a good one is saved', done.ok && done.t.updated[0] === 'River-stone-77');
say('  and every other device is signed out', done.t.others === 1 && /other device/.test(done.text));
say('  the new password works', await page.evaluate(async () => { await Backend.signOut(); try { await Backend.signIn('nimali@gmail.com', 'River-stone-77'); return true; } catch { return false; } }));

/* ---------------------------------------------------------------- */
sec('6. THE PROFILE\'S PASSWORD FORM');
await page.evaluate(() => { location.hash = '#/profile'; }); await page.waitForTimeout(1500);
const prof = await page.evaluate(() => ({ meter: !!document.querySelector('#pw-form .ak-meter'), eye: !!document.querySelector('#pw-form .ak-eye'),
  others: !!document.querySelector('#pw-form input[name=others]') }));
say('the profile form has the meter, show/hide and the other-devices switch', prof.meter && prof.eye && prof.others, JSON.stringify(prof));

/* ---------------------------------------------------------------- */
sec('7. BOTH BACKENDS');
const be = readFileSync('js/backend.js', 'utf8');
const lists = [...be.matchAll(/return \{ init, signUp,([\s\S]*?)\};/g)].map(m => m[1].split(',').map(s => s.trim()).filter(Boolean).sort().join());
say('both backends export the same list', lists.length === 2 && lists[0] === lists[1]);
for (const f of ['acceptAuthLink', 'resendVerification', 'signOutOthers'])
  say('  ' + f + ' is in it', new RegExp('\\b' + f + '\\b').test(lists[0] || ''));
say('  onPasswordRecovery is gone — the link decides now, not an event that raced it', !/onPasswordRecovery/.test(be) && !/onPasswordRecovery/.test(readFileSync('js/app.js', 'utf8')));
const cloud = be.slice(be.indexOf('let sb = null;'));
say('the Supabase client no longer reads (and clears) the URL itself', /detectSessionInUrl: false/.test(cloud));
say('sign-up asks for the confirmation to come back to this site', /emailRedirectTo/.test(cloud.slice(cloud.indexOf('async function signUp'), cloud.indexOf('async function signIn'))));
say('resend is Supabase\'s signup resend', /auth\.resend\(\{ type: 'signup'/.test(cloud));
say('other devices are signed out with scope "others"', /signOut\(\{ scope: 'others' \}\)/.test(cloud));
say('the old catch-all regex is gone from the router', !/access_token=\|type=recovery/.test(readFileSync('js/app.js', 'utf8')));

/* ---------------------------------------------------------------- */
sec('8. STAMPS');
const stamp = await page.evaluate(async () => {
  const h = await (await fetch('/index.html')).text();
  const sw = await (await fetch('/sw.js')).text();
  const vs = [...new Set([...h.matchAll(/\?v=(\d+)/g)].map(m => m[1]))];
  return { vs, sw: vs.length === 1 && sw.includes("'aureum-v" + vs[0] + "'"), kit: /js\/auth-kit\.js\?v=\d+/.test(h) && h.indexOf('auth-kit.js') < h.indexOf('js/app.js') };
});
say('one version across every asset', stamp.vs.length === 1, stamp.vs.join(', '));
say('  the service worker agrees', stamp.sw);
say('  and AuthKit loads before the app', stamp.kit);

console.log('\nerrors on the page: ' + (bad.length ? '\n  ' + bad.join('\n  ') : 'none'));
if (bad.length) fails += bad.length;
console.log('\nfails=' + fails);
await browser.close();
process.exit(fails ? 1 : 0);
