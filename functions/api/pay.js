/**
 * Cloudflare Pages Function — paying for a course through PayHere.
 * Route: POST /api/pay
 *
 * Three callers, told apart by how they arrive:
 *
 *   { action: 'start',  trackId, customer }   JSON, with the candidate's
 *       Supabase token. Makes a pending subscription and returns the form
 *       the browser posts to PayHere's own checkout page. The browser never
 *       sees the merchant secret — the hash that proves the amount is
 *       computed here.
 *
 *   { action: 'cancel', id }                  JSON, with the token. Asks
 *       PayHere's Subscription Manager to stop the renewals. If PayHere does
 *       not confirm (live merchant APIs only answer whitelisted IPs, and a
 *       Pages Function has no fixed IP), the request is RECORDED and the
 *       console lists it for an admin to cancel by hand in the portal.
 *
 *   POST /api/pay?notify=1                    form-encoded, from PayHere.
 *       The only thing in the whole system that grants a paid course. The
 *       signature is checked against the merchant secret, the amount against
 *       what we asked for, and the payment is recorded once however many
 *       times PayHere repeats itself.
 *
 * Environment (Cloudflare Pages → Settings → Variables and secrets). The
 * Preview environment holds the SANDBOX values; Production the live ones.
 *   PAYHERE_MODE            'sandbox' (default) | 'live'
 *   PAYHERE_MERCHANT_ID     the merchant id
 *   PAYHERE_MERCHANT_SECRET SECRET — per domain, from Integrations
 *   PAYHERE_APP_ID          Subscription Manager app (cancel)
 *   PAYHERE_APP_SECRET      SECRET
 *   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_KEY (SECRET)
 *
 * Setup and testing: docs/PAYMENTS-SETUP.md.
 */

const BASES = { sandbox: 'https://sandbox.payhere.lk', live: 'https://www.payhere.lk' };
/* A renewal is charged on the day; the notification can land hours later,
   and a declined card is retried. Access runs a few days past the renewal
   date so nobody is locked out mid-revision by a slow callback. */
const GRACE_DAYS = 3;
/* Never stored: PayHere sends a masked card number and the holder's name.
   We have no use for either, and not keeping them is the cheapest security. */
const CARD_FIELDS = ['card_holder_name', 'card_no', 'card_expiry'];

export async function onRequest(context) {
  const { request, env } = context;
  const cors = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: cors });
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (request.method !== 'POST') return json({ error: 'POST only.' }, 405);

  const url = new URL(request.url);
  if (url.searchParams.get('notify')) return notify(request, env);

  if (!configured(env)) return json({ error: 'Payments are not set up yet.' }, 503);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Bad request.' }, 400); }
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const user = await verifyUser(token, env);
  if (!user || !user.id) return json({ error: 'Please sign in again.' }, 401);

  try {
    if (body.action === 'start') return json(await start(body, user, token, env, url.origin));
    if (body.action === 'cancel') return json(await cancel(body, user, env));
    return json({ error: 'Unknown action.' }, 400);
  } catch (e) {
    return json({ error: e.message || 'Something went wrong.' }, e.status || 400);
  }
}

/* ---------------- start ---------------- */
async function start(body, user, token, env, origin) {
  const trackId = String(body.trackId || '');
  const tracks = await service(`/rest/v1/tracks?id=eq.${enc(trackId)}&select=id,name,is_live,is_free,price_lkr,billing_period`, env);
  const t = tracks[0];
  if (!t) throw fail('No such course.');
  if (t.is_free) throw fail('This course is free — there is nothing to pay.');
  if (!(Number(t.price_lkr) > 0)) throw fail('This course has no price yet.');
  /* A course is priced before it is opened. Only an admin may buy one
     that is not open — which is how the sandbox is tried end to end. */
  if (!t.is_live && !(await isAdmin(token, env))) throw fail('This course is not open yet.');

  const mine = await service(`/rest/v1/subscriptions?user_id=eq.${enc(user.id)}&track_id=eq.${enc(trackId)}&status=eq.active&select=id`, env);
  if (mine.length) throw fail('You already have a subscription to this course.');

  const c = cleanCustomer(body.customer, user);
  const mode = modeOf(env);
  const period = t.billing_period === 'year' ? 'year' : 'month';
  const amount = money(t.price_lkr);
  const orderId = 'AUR-' + randomId();
  await service('/rest/v1/subscriptions', env, {
    method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ user_id: user.id, track_id: t.id, order_id: orderId, mode,
      amount_lkr: amount, period, status: 'pending' })
  });

  const fields = {
    merchant_id: env.PAYHERE_MERCHANT_ID,
    /* No parameters come back on return_url; the page it opens reads the
       database, which only the notification below has written. The hash
       part is kept out of PayHere's way — the app moves it there itself. */
    return_url: origin + '/?billing=done',
    cancel_url: origin + '/?billing=cancelled',
    notify_url: origin + '/api/pay?notify=1',
    order_id: orderId,
    items: (t.name || t.id).slice(0, 100) + (period === 'year' ? ' — yearly' : ' — monthly'),
    currency: 'LKR',
    amount,
    recurrence: period === 'year' ? '1 Year' : '1 Month',
    duration: 'Forever',
    first_name: c.firstName, last_name: c.lastName, email: c.email, phone: c.phone,
    address: c.address, city: c.city, country: 'Sri Lanka',
    custom_1: t.id,
    hash: checkoutHash(env.PAYHERE_MERCHANT_ID, orderId, amount, 'LKR', env.PAYHERE_MERCHANT_SECRET)
  };
  return { action: BASES[mode] + '/pay/checkout', fields, orderId, mode };
}

function cleanCustomer(raw, user) {
  const c = raw || {};
  const s = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
  const name = s(c.name || user.user_metadata?.name || '', 100).split(/\s+/).filter(Boolean);
  const out = {
    firstName: s(c.firstName, 50) || name[0] || 'Candidate',
    lastName: s(c.lastName, 50) || name.slice(1).join(' ') || '-',
    email: s(user.email, 100),
    phone: s(c.phone, 20).replace(/[^\d+]/g, ''),
    city: s(c.city, 50),
    address: s(c.address, 100)
  };
  if (!/^\+?\d{9,15}$/.test(out.phone)) throw fail('Please give a phone number PayHere can reach.');
  if (!out.city) throw fail('Please give your city.');
  if (!out.address) out.address = out.city;
  return out;
}

/* ---------------- notify ----------------
   200 once we have DECIDED: PayHere retries anything else, and a
   notification we have chosen to ignore should stay ignored. What we
   decided is in the body, for the logs. The one exception is on purpose:
   if the database cannot be written, service() throws and Cloudflare
   answers 500 — so PayHere tries again later instead of a paid course
   never being granted. Every write below is safe to repeat. */
async function notify(request, env) {
  const ok = (msg) => new Response(msg, { status: 200, headers: { 'Content-Type': 'text/plain' } });
  if (!configured(env)) return new Response('not configured', { status: 503 });
  let p;
  try { p = Object.fromEntries(new URLSearchParams(await request.text())); } catch { return ok('unreadable'); }

  if (p.merchant_id !== env.PAYHERE_MERCHANT_ID) return ok('wrong merchant');
  const expect = notifySig(p.merchant_id, p.order_id, p.payhere_amount, p.payhere_currency,
    p.status_code, env.PAYHERE_MERCHANT_SECRET);
  if (!p.md5sig || String(p.md5sig).toUpperCase() !== expect) return ok('bad signature');

  /* Ours by order id; a renewal may arrive under PayHere's subscription id. */
  let sub = (await service(`/rest/v1/subscriptions?order_id=eq.${enc(p.order_id || '')}&select=*`, env))[0];
  if (!sub && p.subscription_id) {
    sub = (await service(`/rest/v1/subscriptions?gateway_subscription_id=eq.${enc(p.subscription_id)}&select=*`, env))[0];
  }
  if (!sub) return ok('unknown order');
  if (p.payhere_currency !== 'LKR' || money(p.payhere_amount) !== money(sub.amount_lkr)) return ok('amount mismatch');

  const raw = Object.assign({}, p); CARD_FIELDS.forEach(k => delete raw[k]);
  const code = parseInt(p.status_code, 10);
  if (p.payment_id) {
    /* Once. `ignore-duplicates` makes a repeat of the same payment a no-op
       rather than an error — PayHere repeats itself until it hears 200. */
    await service('/rest/v1/payments?on_conflict=payment_id', env, {
      method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify({ subscription_id: sub.id, user_id: sub.user_id, order_id: p.order_id,
        payment_id: String(p.payment_id), amount: money(p.payhere_amount), currency: p.payhere_currency,
        status_code: code, message_type: p.message_type || null, method: p.method || null, raw })
    });
  }

  const now = new Date();
  const patch = { updated_at: now.toISOString() };
  if (p.subscription_id) patch.gateway_subscription_id = String(p.subscription_id);
  const rec = p.item_rec_status != null && p.item_rec_status !== '' ? parseInt(p.item_rec_status, 10) : null;

  if (code === 2) {
    const until = periodEnd(p.item_rec_date_next, sub.period, now);
    /* Never shorten: a late-arriving notification for an earlier month must
       not pull back an end date a later one already moved forward. */
    const keep = sub.current_period_end && new Date(sub.current_period_end) > until;
    const end = keep ? new Date(sub.current_period_end) : until;
    patch.current_period_end = end.toISOString();
    if (sub.status !== 'cancelled') patch.status = 'active';
    await grant(sub.user_id, sub.track_id, end, env);
  } else if (code === -3) {
    /* A chargeback: the money went back, so does the course. */
    patch.status = 'failed'; patch.current_period_end = now.toISOString();
    await grant(sub.user_id, sub.track_id, now, env);
  } else if (code === -2 && sub.status === 'pending') {
    patch.status = 'failed';
  }
  /* A failed RENEWAL changes nothing: PayHere retries, and if it never
     succeeds the enrolment simply runs out at the end of the paid period. */
  if (rec === -1 && sub.status !== 'cancelled') { patch.status = 'cancelled'; patch.cancelled_at = now.toISOString(); }
  if (rec === 1) patch.status = 'completed';

  await service(`/rest/v1/subscriptions?id=eq.${enc(sub.id)}`, env, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch)
  });
  return ok('ok');
}

/** The end of the paid period: PayHere's next charge date plus the grace,
    or — if it did not say — one period from now plus the grace. */
function periodEnd(nextDate, period, now) {
  let d = nextDate && /^\d{4}-\d{2}-\d{2}/.test(nextDate) ? new Date(nextDate.slice(0, 10) + 'T23:59:59+05:30') : null;
  if (!d || isNaN(d)) {
    d = new Date(now);
    if (period === 'year') d.setUTCFullYear(d.getUTCFullYear() + 1); else d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return new Date(d.getTime() + GRACE_DAYS * 86400000);
}

/** Write the entitlement. The service key gets past protect_enrolment
    (schema section 42, is_service()); nothing else that is not an admin can. */
async function grant(userId, trackId, until, env) {
  const rows = await service(`/rest/v1/enrolments?user_id=eq.${enc(userId)}&select=track_id,is_primary`, env);
  const has = rows.find(r => r.track_id === trackId);
  if (has) {
    await service(`/rest/v1/enrolments?user_id=eq.${enc(userId)}&track_id=eq.${enc(trackId)}`, env, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'active', valid_until: until.toISOString() })
    });
  } else {
    await service('/rest/v1/enrolments', env, {
      method: 'POST', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ user_id: userId, track_id: trackId, status: 'active',
        valid_until: until.toISOString(), is_primary: !rows.some(r => r.is_primary) })
    });
  }
}

/* ---------------- cancel ---------------- */
async function cancel(body, user, env) {
  const sub = (await service(`/rest/v1/subscriptions?id=eq.${enc(String(body.id || ''))}&select=*`, env))[0];
  if (!sub || sub.user_id !== user.id) throw fail('No such subscription.', 404);
  if (sub.status === 'cancelled') return { status: 'cancelled', until: sub.current_period_end };
  if (sub.status !== 'active') throw fail('Only an active subscription can be cancelled.');

  const now = new Date().toISOString();
  let done = false;
  if (sub.gateway_subscription_id && env.PAYHERE_APP_ID && env.PAYHERE_APP_SECRET) {
    try { done = await gatewayCancel(sub.gateway_subscription_id, sub.mode || modeOf(env), env); } catch { done = false; }
  }
  /* Access is NOT taken away: they paid for this period. The enrolment
     already ends at current_period_end and simply is not renewed. */
  const patch = done ? { status: 'cancelled', cancelled_at: now, updated_at: now }
                     : { cancel_requested_at: now, updated_at: now };
  await service(`/rest/v1/subscriptions?id=eq.${enc(sub.id)}`, env, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch)
  });
  return done ? { status: 'cancelled', until: sub.current_period_end }
              : { status: 'requested', until: sub.current_period_end };
}

async function gatewayCancel(subscriptionId, mode, env) {
  const base = BASES[mode] || BASES.sandbox;
  const tok = await fetch(base + '/merchant/v1/oauth/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(env.PAYHERE_APP_ID + ':' + env.PAYHERE_APP_SECRET),
      'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials'
  });
  if (!tok.ok) return false;
  const access = (await tok.json()).access_token;
  if (!access) return false;
  const res = await fetch(base + '/merchant/v1/subscription/cancel', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription_id: subscriptionId })
  });
  if (!res.ok) return false;
  const j = await res.json().catch(() => ({}));
  return String(j.status) === '1';
}

/* ---------------- helpers ---------------- */
function configured(env) {
  return !!(env.PAYHERE_MERCHANT_ID && env.PAYHERE_MERCHANT_SECRET && env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY);
}
function modeOf(env) { return env.PAYHERE_MODE === 'live' ? 'live' : 'sandbox'; }
function fail(msg, status = 400) { const e = new Error(msg); e.status = status; return e; }
function enc(s) { return encodeURIComponent(s); }
/** "1000.00" — two decimals, no separators. The hash is over this string. */
function money(v) { return (Math.round(Number(v) * 100) / 100).toFixed(2); }
function randomId() {
  const b = new Uint8Array(9); crypto.getRandomValues(b);
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** hash = UPPER(MD5(merchant_id + order_id + amount + currency + UPPER(MD5(secret)))) */
export function checkoutHash(merchantId, orderId, amount, currency, secret) {
  return md5(merchantId + orderId + money(amount) + currency + md5(secret).toUpperCase()).toUpperCase();
}
/** md5sig = UPPER(MD5(merchant_id + order_id + payhere_amount + payhere_currency
    + status_code + UPPER(MD5(secret)))) — over the strings EXACTLY as sent. */
export function notifySig(merchantId, orderId, amount, currency, statusCode, secret) {
  return md5(String(merchantId) + orderId + amount + currency + statusCode + md5(secret).toUpperCase()).toUpperCase();
}

async function verifyUser(token, env) {
  if (!token) return null;
  const res = await fetch(env.SUPABASE_URL.replace(/\/$/, '') + '/auth/v1/user', {
    headers: { apikey: env.SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_KEY, Authorization: 'Bearer ' + token }
  });
  if (!res.ok) return null;
  return res.json();
}
/** The database's own answer, asked as the caller — not a copy of the rule. */
async function isAdmin(token, env) {
  const res = await fetch(env.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/rpc/is_admin', {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_KEY, Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json' },
    body: '{}'
  });
  if (!res.ok) return false;
  return (await res.json()) === true;
}
async function service(path, env, opts = {}) {
  const res = await fetch(env.SUPABASE_URL.replace(/\/$/, '') + path, {
    ...opts,
    headers: Object.assign({ apikey: env.SUPABASE_SERVICE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY,
      'Content-Type': 'application/json' }, opts.headers || {})
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw fail('The database refused: ' + (t.slice(0, 200) || res.status), 502);
  }
  if (res.status === 204) return [];
  const t = await res.text();
  return t ? JSON.parse(t) : [];
}

/* ---------------- MD5 ----------------
   PayHere signs with MD5. WebCrypto has no MD5, so it is here — a plain
   RFC 1321 implementation over UTF-8. The test suite checks it against
   Node's own md5 on awkward inputs; do not "simplify" it without that. */
export function md5(str) {
  const bytes = new TextEncoder().encode(String(str));
  const n = bytes.length;
  const words = new Uint32Array((((n + 8) >>> 6) + 1) * 16);
  for (let i = 0; i < n; i++) words[i >> 2] |= bytes[i] << ((i % 4) * 8);
  words[n >> 2] |= 0x80 << ((n % 4) * 8);
  words[words.length - 2] = (n * 8) >>> 0;
  words[words.length - 1] = Math.floor(n / 0x20000000);
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const K = new Uint32Array(64);
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let off = 0; off < words.length; off += 16) {
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      const s = S[(i >> 4) * 4 + (i % 4)];
      const x = (A + F + K[i] + words[off + g]) >>> 0;
      A = D; D = C; C = B;
      B = (B + ((x << s) | (x >>> (32 - s)))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  return [a0, b0, c0, d0].map(w => {
    let h = '';
    for (let i = 0; i < 4; i++) h += ((w >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
    return h;
  }).join('');
}
