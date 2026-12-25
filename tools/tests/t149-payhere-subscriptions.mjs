/* t149 — paying for a course through PayHere (sandbox first).

   Asked for: "How can we enable subscription payments for subscribers" →
   "build it on the PayHere sandbox".

   What has to be true, and why it is tested the way it is:

   §1  PayHere signs with MD5, and WebCrypto has none — so pay.js carries
       its own. It is checked against Node's md5 on awkward inputs.
   §2  functions/api/pay.js is imported and driven directly, with fetch
       replaced by a fake Supabase and a fake PayHere. That is the only way
       to test the notification — the one thing that grants a paid course —
       without a merchant account: a bad signature, a wrong amount, a
       repeated notification, a chargeback, a cancellation PayHere refuses.
   §3  The schema: nobody but the server writes a subscription or payment,
       and the server's grant gets past protect_enrolment. (The real-
       Postgres proof is tools/db/access-probe.sql; this asserts it exists.)
   §4  The page, on the local backend, which subscribes at once so every
       screen around the gateway can be driven.
   §5  The stamps. */
import { launch } from './browser.mjs';
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';
import { md5, checkoutHash, notifySig, onRequest } from '../../functions/api/pay.js';
const B = process.argv[2] || 'http://127.0.0.1:8907';
const bad = [];
let fails = 0;
const say = (w, c, x) => { console.log('  ' + (c ? '✓' : '✗') + ' ' + w + (x !== undefined ? ' — ' + x : '')); if (!c) fails++; };
const sec = t => console.log('\n======== ' + t + ' ========');
const nodeMd5 = s => crypto.createHash('md5').update(s, 'utf8').digest('hex');

/* ---------------------------------------------------------------- */
sec('1. MD5');
{
  const ins = ['', 'a', 'abc', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'x'.repeat(1000), 'ගර්භණී', '1211149AUR-00012500.00LKR'];
  say('md5 agrees with Node on every awkward input', ins.every(s => md5(s) === nodeMd5(s)));
  const want = nodeMd5('1211149' + 'AUR-1' + '2500.00' + 'LKR' + nodeMd5('s3cret').toUpperCase()).toUpperCase();
  say('checkout hash is PayHere\'s formula, amount to two places', checkoutHash('1211149', 'AUR-1', 2500, 'LKR', 's3cret') === want);
}

/* ---------------------------------------------------------------- */
sec('2. THE FUNCTION');
const SECRET = 'sandbox-merchant-secret-xyz';
const env = { PAYHERE_MERCHANT_ID: '1211149', PAYHERE_MERCHANT_SECRET: SECRET, PAYHERE_APP_ID: 'app', PAYHERE_APP_SECRET: 'appsecret',
  SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_KEY: 'service' };
const ALICE = { id: 'u-alice', email: 'alice@example.com', user_metadata: { name: 'Alice Perera' } };
const BOB = { id: 'u-bob', email: 'bob@example.com', user_metadata: { name: 'Bob' } };
const db = {
  tracks: [
    { id: 'paid', name: 'Paid course', is_live: true, is_free: false, price_lkr: '2500.00', billing_period: 'month' },
    { id: 'free', name: 'Free course', is_live: true, is_free: true, price_lkr: null, billing_period: 'month' },
    { id: 'noprice', name: 'No price', is_live: true, is_free: false, price_lkr: null, billing_period: 'month' },
    { id: 'shut', name: 'Not open', is_live: false, is_free: false, price_lkr: '9000.00', billing_period: 'year' }],
  subscriptions: [], payments: [], enrolments: [{ user_id: 'u-alice', track_id: 'pgim-og-2', is_primary: true, status: 'trial', valid_until: null }]
};
let gatewayCancelOk = true, calls = [];
const filt = (rows, q) => rows.filter(r => [...q].every(([k, v]) => !v.startsWith('eq.') || String(r[k]) === decodeURIComponent(v.slice(3))));
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(url); const m = (opts.method || 'GET').toUpperCase();
  const h = opts.headers || {};
  const res = (o, s = 200) => new Response(o === null ? null : JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });
  calls.push(m + ' ' + u.pathname);
  if (u.host === 'db.test') {
    if (u.pathname === '/auth/v1/user') {
      const t = (h.Authorization || '').replace('Bearer ', '');
      return t === 'tok-alice' ? res(ALICE) : t === 'tok-bob' ? res(BOB) : t === 'tok-admin' ? res({ id: 'u-admin', email: 'admin@x' }) : res({}, 401);
    }
    if (u.pathname === '/rest/v1/rpc/is_admin') return res((h.Authorization || '') === 'Bearer tok-admin');
    /* Everything else is the service key's, and must say so. */
    if (h.Authorization !== 'Bearer service') return res({ message: 'not the service key' }, 401);
    const table = u.pathname.replace('/rest/v1/', '');
    const rows = db[table]; if (!rows) return res({ message: 'no table' }, 404);
    if (m === 'GET') return res(filt(rows, u.searchParams));
    if (m === 'POST') {
      const row = JSON.parse(opts.body);
      if (table === 'payments' && rows.some(r => r.payment_id === row.payment_id)) {
        return /ignore-duplicates/.test(h.Prefer || '') ? res(null, 201) : res({ message: 'duplicate' }, 409);
      }
      if (table === 'subscriptions') row.id = 'sub-' + (rows.length + 1), row.created_at = new Date().toISOString();
      rows.push(row); return res(null, 201);
    }
    if (m === 'PATCH') { filt(rows, u.searchParams).forEach(r => Object.assign(r, JSON.parse(opts.body))); return res(null, 204); }
  }
  if (u.host === 'sandbox.payhere.lk') {
    if (u.pathname === '/merchant/v1/oauth/token') {
      const ok = h.Authorization === 'Basic ' + Buffer.from('app:appsecret').toString('base64') && opts.body === 'grant_type=client_credentials';
      return ok ? res({ access_token: 'at', expires_in: 599 }) : res({}, 401);
    }
    if (u.pathname === '/merchant/v1/subscription/cancel') {
      return gatewayCancelOk && h.Authorization === 'Bearer at' ? res({ status: 1, msg: 'Successfully cancelled the subscription' })
        : res({ status: -1, msg: 'IP not whitelisted' }, 401);
    }
  }
  return res({ message: 'unexpected ' + url }, 500);
};
const call = async (body, token, e = env) => {
  const r = await onRequest({ env: e, request: new Request('https://aureum.test/api/pay', { method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
    body: JSON.stringify(body) }) });
  return { status: r.status, body: await r.json() };
};
const notify = async (fields) => {
  const r = await onRequest({ env, request: new Request('https://aureum.test/api/pay?notify=1', { method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() }) });
  return { status: r.status, text: await r.text() };
};
const signed = (f) => Object.assign(f, { md5sig: notifySig(f.merchant_id, f.order_id, f.payhere_amount, f.payhere_currency, f.status_code, SECRET) });
const cust = { phone: '+94771234567', city: 'Colombo', address: '12 Lotus Rd' };

{
  let r = await call({ action: 'start', trackId: 'paid', customer: cust });
  say('no token, no checkout', r.status === 401, r.status);
  r = await call({ action: 'start', trackId: 'paid', customer: cust }, 'tok-alice', Object.assign({}, env, { PAYHERE_MERCHANT_SECRET: '' }));
  say('not configured says so, rather than half-working', r.status === 503 && /not set up/.test(r.body.error), r.body.error);
  for (const [id, why] of [['free', /free/], ['noprice', /no price/], ['shut', /not open/], ['nope', /No such/]]) {
    r = await call({ action: 'start', trackId: id, customer: cust }, 'tok-alice');
    say(`refused: ${id}`, r.status === 400 && why.test(r.body.error), r.body.error);
  }
  r = await call({ action: 'start', trackId: 'paid', customer: { phone: 'call me', city: 'Colombo' } }, 'tok-alice');
  say('refused: a phone PayHere cannot use', r.status === 400 && /phone/.test(r.body.error), r.body.error);

  r = await call({ action: 'start', trackId: 'paid', customer: cust }, 'tok-alice');
  const f = r.body.fields || {};
  say('start returns the sandbox checkout', r.status === 200 && r.body.action === 'https://sandbox.payhere.lk/pay/checkout', r.body.action);
  say('  a monthly recurring charge, forever, in rupees',
    f.recurrence === '1 Month' && f.duration === 'Forever' && f.currency === 'LKR' && f.amount === '2500.00', JSON.stringify([f.recurrence, f.duration, f.amount]));
  say('  the hash is right, and made here',
    f.hash === nodeMd5(env.PAYHERE_MERCHANT_ID + f.order_id + '2500.00' + 'LKR' + nodeMd5(SECRET).toUpperCase()).toUpperCase());
  say('  the merchant secret never leaves the server', !JSON.stringify(r.body).includes(SECRET) && !JSON.stringify(r.body).includes('appsecret'));
  say('  the email is the account\'s; the name falls back to the profile', f.first_name === 'Alice' && f.last_name === 'Perera' && f.email === 'alice@example.com');
  say('  notify goes to this function; return carries no claim', f.notify_url === 'https://aureum.test/api/pay?notify=1'
    && f.return_url === 'https://aureum.test/?billing=done' && f.cancel_url === 'https://aureum.test/?billing=cancelled');
  const sub = db.subscriptions.find(s => s.order_id === f.order_id);
  say('  a PENDING subscription is written — nothing is granted yet', sub && sub.status === 'pending' && sub.amount_lkr === '2500.00' && sub.mode === 'sandbox');
  say('  the enrolment is untouched', db.enrolments.filter(e => e.track_id === 'paid').length === 0);

  r = await call({ action: 'start', trackId: 'shut', customer: cust }, 'tok-admin');
  say('an admin may buy a course that is not open (testing)', r.status === 200 && r.body.fields.recurrence === '1 Year', r.body.error);

  /* -------- the notification -------- */
  const base = { merchant_id: env.PAYHERE_MERCHANT_ID, order_id: f.order_id, payment_id: '320025071278', payhere_amount: '2500.00',
    payhere_currency: 'LKR', status_code: '2', method: 'VISA', status_message: 'Successfully completed the payment.',
    recurring: '1', subscription_id: '420075032251', item_rec_status: '0', item_rec_date_next: '2027-01-17', item_rec_install_paid: '1',
    card_holder_name: 'ALICE PERERA', card_no: '************1292', card_expiry: '12/29', message_type: 'AUTHORIZATION_SUCCESS' };

  let n = await notify(Object.assign({}, base, { md5sig: 'DEADBEEF' }));
  say('a forged notification is answered 200 and changes nothing', n.status === 200 && /signature/.test(n.text)
    && sub.status === 'pending' && !db.payments.length, n.text);
  n = await notify(signed(Object.assign({}, base, { merchant_id: '9999999' })));
  say('…and so is one for another merchant', /merchant/.test(n.text) && sub.status === 'pending', n.text);
  n = await notify(signed(Object.assign({}, base, { payhere_amount: '25.00' })));
  say('…and one for the wrong amount, correctly signed', /amount/.test(n.text) && sub.status === 'pending', n.text);

  n = await notify(signed(Object.assign({}, base)));
  const en = db.enrolments.find(e => e.user_id === 'u-alice' && e.track_id === 'paid');
  say('a genuine payment activates the subscription', n.text === 'ok' && sub.status === 'active' && sub.gateway_subscription_id === '420075032251', n.text);
  say('  and grants the course, to the renewal date plus grace', en && en.status === 'active'
    && en.valid_until.slice(0, 10) === '2027-01-20' && en.is_primary === false, en && en.valid_until);
  say('  the subscription records the same end', sub.current_period_end === en.valid_until);
  const pay = db.payments[0];
  say('  the payment is recorded', db.payments.length === 1 && pay.payment_id === '320025071278' && pay.status_code === 2 && pay.amount === '2500.00');
  say('  without the card', !('card_no' in pay.raw) && !('card_holder_name' in pay.raw) && !('card_expiry' in pay.raw) && pay.raw.method === 'VISA');
  await notify(signed(Object.assign({}, base)));
  say('PayHere repeating itself records the payment once', db.payments.length === 1);

  /* A renewal, arriving under PayHere's subscription id. */
  n = await notify(signed(Object.assign({}, base, { order_id: 'PH-RENEWAL', payment_id: '320025071999', item_rec_date_next: '2027-02-17', item_rec_install_paid: '2' })));
  say('a renewal found by PayHere\'s subscription id moves the end on', n.text === 'ok' && en.valid_until.slice(0, 10) === '2027-02-20' && db.payments.length === 2, n.text);
  await notify(signed(Object.assign({}, base, { payment_id: '320025071278' })));
  say('a late copy of the FIRST month never pulls the end back', en.valid_until.slice(0, 10) === '2027-02-20', en.valid_until);
  n = await notify(signed(Object.assign({}, base, { payment_id: '320025072000', status_code: '-2', status_message: 'Card declined' })));
  say('a failed renewal changes nothing — access runs to the paid end', sub.status === 'active' && en.valid_until.slice(0, 10) === '2027-02-20');

  /* -------- cancelling -------- */
  r = await call({ action: 'cancel', id: sub.id }, 'tok-bob');
  say('nobody cancels somebody else\'s', r.status === 404 && sub.status === 'active', r.body.error);
  gatewayCancelOk = false;
  r = await call({ action: 'cancel', id: sub.id }, 'tok-alice');
  say('PayHere refusing (no whitelisted IP) records a REQUEST', r.status === 200 && r.body.status === 'requested'
    && sub.status === 'active' && !!sub.cancel_requested_at, JSON.stringify(r.body));
  say('  and access is not taken away', en.status === 'active' && new Date(en.valid_until) > new Date());
  gatewayCancelOk = true;
  r = await call({ action: 'cancel', id: sub.id }, 'tok-alice');
  say('PayHere confirming cancels it', r.body.status === 'cancelled' && sub.status === 'cancelled' && !!sub.cancelled_at, JSON.stringify(r.body));
  say('  still with access to the end of what was paid', new Date(en.valid_until) > new Date() && r.body.until === sub.current_period_end);
  calls = [];
  await notify(signed(Object.assign({}, base, { payment_id: '320025072001', item_rec_status: '-1', status_code: '2' })));
  say('a cancellation notice afterwards leaves it cancelled', sub.status === 'cancelled');

  /* -------- a chargeback -------- */
  const sub2 = db.subscriptions.find(s => s.track_id === 'shut');
  n = await notify(signed({ merchant_id: env.PAYHERE_MERCHANT_ID, order_id: sub2.order_id, payment_id: 'p-cb-1', payhere_amount: '9000.00',
    payhere_currency: 'LKR', status_code: '2', item_rec_date_next: '2027-12-17' }));
  const en2 = db.enrolments.find(e => e.user_id === 'u-admin' && e.track_id === 'shut');
  say('a first enrolment granted by payment is made primary', en2 && en2.is_primary === true && en2.status === 'active');
  n = await notify(signed({ merchant_id: env.PAYHERE_MERCHANT_ID, order_id: sub2.order_id, payment_id: 'p-cb-2', payhere_amount: '9000.00',
    payhere_currency: 'LKR', status_code: '-3' }));
  say('a chargeback takes the course back at once', sub2.status === 'failed' && new Date(en2.valid_until) <= new Date(), en2.valid_until);
}

/* ---------------------------------------------------------------- */
sec('3. THE SCHEMA');
const schema = readFileSync('supabase/schema.sql', 'utf8');
const s42 = schema.slice(schema.indexOf('-- 42) PAYING FOR A COURSE'));
say('section 42 exists', s42.length > 100 && /create table if not exists public\.subscriptions/.test(s42) && /create table if not exists public\.payments/.test(s42));
say('no member may insert, update or delete a subscription or payment',
  !/create policy[^;]*on public\.(subscriptions|payments)[^;]*for (insert|delete|all)/.test(s42)
  && (s42.match(/create policy[^;]*on public\.subscriptions[^;]*for update[^;]*/g) || []).every(p => /is_admin\(\)/.test(p) && !/auth\.uid\(\)/.test(p))
  && !/create policy[^;]*on public\.payments[^;]*for update/.test(s42));
say('both tables are under RLS', /alter table public\.subscriptions enable row level security/.test(s42) && /alter table public\.payments enable row level security/.test(s42));
say('the server\'s grant gets past protect_enrolment — and only the server\'s',
  /if not \(public\.is_admin\(\) or public\.is_service\(\)\)/.test(s42) && /auth\.role\(\), ''\) = 'service_role'/.test(s42));
say('protect_feature_flags is NOT loosened', !/is_service/.test(schema.slice(schema.indexOf('function public.protect_feature_flags()'), schema.indexOf('function public.protect_feature_flags()') + 900)));
say('a payment is filed once', /payment_id\s+text not null unique/.test(s42));
say('re-running the schema no longer stops at user_directory', /drop view if exists public\.user_directory;/.test(schema));
const probe = readFileSync('tools/db/access-probe.sql', 'utf8'), stub = readFileSync('tools/db/supa-stub.sql', 'utf8');
say('the real-Postgres probe checks payments', /paying for a course \(v149\)/.test(probe) && /cannot write a subscription or a payment/.test(probe)
  && /payment notification can grant/.test(probe) && /request\.jwt\.claims/.test(stub));
const payJs = readFileSync('functions/api/pay.js', 'utf8');
say('no secret is committed', !/PAYHERE_MERCHANT_SECRET\s*[:=]\s*['"][^'"]+['"]/.test(payJs) && !/sk_live|merchant_secret\s*=\s*['"]/.test(payJs));

/* ---------------------------------------------------------------- */
sec('4. THE PAGE (local backend)');
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1300, height: 950 } });
await ctx.addInitScript(() => { let real;
  Object.defineProperty(window, 'AUREUM_CONFIG', { configurable: true, get() { return real; },
    set(v) { real = v; if (real) real.supabase = { url: '', anonKey: '' }; } }); });
const page = await ctx.newPage();
page.setDefaultTimeout(20000);
page.on('pageerror', e => bad.push('PAGEERROR ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/ERR_|Failed to load|net::/.test(m.text())) bad.push('CONSOLE ' + m.text()); });
page.on('dialog', d => d.accept());

await page.goto(B + '/index.html?r=' + Math.random() + '#/auth', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(900);
await page.click('#auth-toggle'); await page.waitForTimeout(300);
await page.fill('input[name=name]', 'Dr Didula Ayeshmantha');
await page.fill('input[name=email]', 'ayeshmantha@gmail.com');
await page.fill('input[name=password]', 'Lotus-pond-41');
await page.click('#auth-form button[type=submit]'); await page.waitForTimeout(1700);

const lists = await page.evaluate(() => {
  const want = ['startSubscription', 'mySubscriptions', 'cancelSubscription', 'listSubscriptions', 'markSubscriptionCancelled'];
  return { local: want.every(k => typeof Backend[k] === 'function'), plans: typeof Plans === 'object' && typeof Plans.render === 'function' };
});
const be = readFileSync('js/backend.js', 'utf8');
const exportsOf = i => (be.split('return { init, signUp')[i] || '').split('};')[0];
say('both backends export the subscription calls (rule 2)', lists.local && ['startSubscription', 'mySubscriptions', 'cancelSubscription', 'listSubscriptions', 'markSubscriptionCancelled']
  .every(k => exportsOf(1).includes(k) && exportsOf(2).includes(k)));
say('Plans is one global, loaded before app.js', lists.plans && (() => { const h = readFileSync('index.html', 'utf8'); return h.indexOf('js/plans.js') > 0 && h.indexOf('js/plans.js') < h.indexOf('js/app.js'); })());
say('the course read asks for the price, with a fallback (v132 rule)', /price_lkr,billing_period/.test(be) && /if \(error\) \(\{ data, error \} = await sb\.from\('tracks'\)\.select\(cols\)/.test(be));

await page.evaluate(async () => {
  await Backend.saveTrack({ id: 'paid-test', name: 'MRCOG Part 2 — test', short: 'MRCOG 2', stage: 'pg-exit', speciality: 'obgyn',
    subjects: [], sort: 20, isLive: true, isFree: false, positions: [], priceLkr: 2500, billingPeriod: 'month' });
  Course.bust();
});
const before = await page.evaluate(async () => ({ plan: await Backend.myPlan(), sub: (await Backend.currentUser()).subscribed }));
await page.goto(B + '/index.html#/profile'); await page.waitForTimeout(1200);
say('Profile links to the subscription page', await page.locator('#pl-prof-link[href="#/subscription"]').count() === 1);
await page.click('#pl-prof-link'); await page.waitForTimeout(1200);
const row = page.locator('.pl-course[data-track="paid-test"]');
say('the paid course is offered with its price', await row.count() === 1 && /2,500\.00/.test(await row.innerText()) && /month/.test(await row.innerText()));
say('the free course is shown as free, with nothing to buy', /Free/.test(await page.locator('.pl-course[data-track="pgim-og-2"]').innerText())
  && await page.locator('.pl-course[data-track="pgim-og-2"] [data-sub]').count() === 0);
await row.locator('[data-sub]').click(); await page.waitForTimeout(400);
say('Subscribe asks for what PayHere needs, and says what it costs', await page.locator('.pl-modal input[name=phone]').count() === 1
  && /2,500\.00/.test(await page.locator('.pl-modal .pl-sum').innerText()));
await page.fill('.pl-modal input[name=phone]', 'nope'); await page.fill('.pl-modal input[name=city]', 'Kandy');
await page.click('#pl-go'); await page.waitForTimeout(300);
say('  a phone that is not one is refused before anything is sent', /mobile number/.test(await page.locator('#pl-err').innerText()));
await page.fill('.pl-modal input[name=phone]', '077 123 4567');
await page.click('#pl-go'); await page.waitForTimeout(1500);
const after = await page.evaluate(async () => ({ plan: await Backend.myPlan(), sub: (await Backend.currentUser()).subscribed,
  active: (await Course.load(true), Course.isActive('paid-test')), contact: localStorage.getItem('aureum.billing.contact') }));
say('subscribing (simulated locally) says so', /You're subscribed/.test(await page.locator('.pl-page').innerText()));
say('  the course is open to them', !before.sub && after.active && after.sub, JSON.stringify(after));
say('  and they are on a paid plan — no ads, no daily limit', before.plan === 'free' && after.plan === 'paid');
say('  Sri Lankan 07X is written as +947X for PayHere', /\+94771234567/.test(after.contact || ''));
say('  the subscription is listed, active, and the course says Subscribed',
  /Active/i.test(await page.locator('.pl-sub').first().innerText()) && await row.locator('.pl-pill.pl-ok').count() === 1);
await page.click('[data-cancel]'); await page.waitForTimeout(1200);
const cancelled = await page.evaluate(async () => { await Course.load(true); return { active: Course.isActive('paid-test'), plan: await Backend.myPlan() }; });
say('cancelling stops renewals and keeps access to the end', /Cancelled/i.test(await page.locator('.pl-sub').first().innerText())
  && /access until/.test(await page.locator('.pl-sub').first().innerText()) && cancelled.active && cancelled.plan === 'paid', JSON.stringify(cancelled));

await page.evaluate(() => sessionStorage.setItem('aureum-passkey', '1'));
await page.goto(B + '/index.html#/dev/billing'); await page.waitForTimeout(1500);
say('#/dev/billing is routed, not the hub (both places)', /Who is paying for what/.test(await page.locator('.page').first().innerText()));
say('  and lists the subscription', /MRCOG 2/.test(await page.locator('.dc .table').innerText()));
await page.goto(B + '/index.html#/dev/courses'); await page.waitForTimeout(1500);
say('a course\'s price is set in Courses', await page.locator('[data-co-edit="paid-test"] [data-cf="priceLkr"]').inputValue() === '2500'
  && /LKR 2,500\/mo/i.test(await page.locator('#co-list').innerText()));

await page.goto(B + '/index.html?billing=cancelled'); await page.waitForTimeout(1500);
say('coming back from PayHere lands on the subscription page', /#\/subscription$/.test(page.url()) && !/billing=/.test(page.url()), page.url());
say('  and says nothing was charged', /Payment cancelled/.test(await page.locator('.pl-page').innerText()));
await page.goto(B + '/index.html#/dashboard'); await page.waitForTimeout(800);
await page.goto(B + '/index.html#/subscription'); await page.waitForTimeout(1200);
say('  once — the banner is for that visit only', !/Payment cancelled/.test(await page.locator('.pl-page').innerText()));

/* A form that would post anywhere but PayHere is refused. */
const refused = await page.evaluate(async () => {
  const real = Backend.startSubscription;
  Backend.startSubscription = async () => ({ action: 'https://evil.example/pay', fields: { a: 1 } });
  document.querySelector('[data-sub]')?.click();
  return true;
});
await page.waitForTimeout(400);
if (await page.locator('.pl-modal').count()) {
  await page.fill('.pl-modal input[name=phone]', '0771234567'); await page.fill('.pl-modal input[name=city]', 'Galle');
  await page.click('#pl-go'); await page.waitForTimeout(500);
  say('a checkout aimed anywhere but PayHere is never posted', /unexpected answer/.test(await page.locator('#pl-err').innerText()) && /#\/subscription/.test(page.url()));
} else say('a checkout aimed anywhere but PayHere is never posted', refused && false, 'no modal opened');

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
