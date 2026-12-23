/* ============================================================
   plans.js — subscribing to a course (v149).   Global: Plans

   `#/subscription`. What a course costs, what you are paying for, and
   the way to stop. The money moves on PayHere's own page: this one asks
   /api/pay for a signed form and posts it there. Nothing on this page —
   and nothing the browser can say — makes a payment count; only PayHere's
   signed notification to the server grants a course (schema section 42).

   That is why the page a candidate RETURNS to after paying claims
   nothing. It reads the database, and waits for the notification if it
   has not landed yet.
   ============================================================ */
const Plans = (() => {

  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const lkr = n => 'LKR ' + Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const day = iso => iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const per = p => (p === 'year' ? 'year' : 'month');
  /* Where PayHere may be. The form is only ever posted to one of these —
     a response from our own server, but a wrong `action` would send a
     candidate's details somewhere else, and the check costs nothing. */
  const GATEWAYS = ['https://sandbox.payhere.lk/', 'https://www.payhere.lk/'];
  const CONTACT = 'aureum.billing.contact';

  let returned = '';      // 'done' | 'cancelled' — set once, by takeReturn()
  let pollTimer = null;

  /**
   * PayHere sends the candidate back to `/?billing=done` (or `cancelled`).
   * The query is kept out of the hash because a gateway is not obliged to
   * preserve one. Read once, taken out of the address bar, and turned into
   * the page — the same shape as an email link in AuthKit.readLink().
   */
  function takeReturn() {
    let v = '';
    try { v = new URLSearchParams(location.search).get('billing') || ''; } catch {}
    if (!/^(done|cancelled)$/.test(v)) return false;
    returned = v;
    history.replaceState(null, '', location.pathname + '#/subscription');
    return true;
  }

  function subStatus(s) {
    const live = (s.status === 'active' || s.status === 'cancelled') && s.currentPeriodEnd
      && new Date(s.currentPeriodEnd) > new Date();
    if (s.status === 'active' && s.cancelRequestedAt) return { cls: 'pl-warn', label: 'Cancelling', note: `Cancellation asked for on ${day(s.cancelRequestedAt)} — we confirm it within a working day. Access runs to ${day(s.currentPeriodEnd)}.` };
    if (s.status === 'active') return { cls: 'pl-ok', label: 'Active', note: s.currentPeriodEnd ? `Renews automatically · access to ${day(s.currentPeriodEnd)}` : 'Active' };
    if (s.status === 'cancelled' && live) return { cls: 'pl-warn', label: 'Cancelled', note: `No further charges · access until ${day(s.currentPeriodEnd)}` };
    if (s.status === 'pending') return { cls: 'pl-dim', label: 'Not completed', note: `Started ${day(s.createdAt)} — no payment was received.` };
    if (s.status === 'failed') return { cls: 'pl-bad', label: 'Failed', note: 'The payment did not go through.' };
    return { cls: 'pl-dim', label: s.status === 'cancelled' ? 'Ended' : s.status.charAt(0).toUpperCase() + s.status.slice(1), note: s.currentPeriodEnd ? `Ended ${day(s.currentPeriodEnd)}` : '' };
  }

  async function render(view, user, opts = {}) {
    clearTimeout(pollTimer);
    view.innerHTML = `<section class="page narrow"><p class="muted">Loading…</p></section>`;
    await Course.load(true);
    const subs = await Backend.mySubscriptions().catch(() => []);
    const admin = !!(user && user.isDeveloper);
    /* A candidate is offered the open courses; an admin also the priced
       ones not yet open, so the sandbox can be tried before launch. */
    const courses = admin ? Course.all() : Course.live();
    const activeFor = id => subs.find(s => s.trackId === id && s.status === 'active');
    const shown = subs.filter(s => s.status !== 'pending' || Date.now() - new Date(s.createdAt) < 7 * 86400000);
    const waiting = returned === 'done' && !subs.some(s => s.status === 'active'
      && Date.now() - new Date(s.createdAt) < 86400000);

    view.innerHTML = `
      <section class="page narrow pl-page">
        <a class="link muted dev-back" href="#/profile">← Profile</a>
        <header data-animate>
          <p class="kicker">SUBSCRIPTION · SRI LANKAN RUPEES</p>
          <h1 class="page-title">Your subscription</h1>
        </header>

        ${returned === 'done' ? (waiting
          ? `<div class="card pl-banner" id="pl-wait" data-animate><span class="spinner"></span>
              <div><strong>Thank you — PayHere is confirming your payment.</strong>
              <p class="muted tiny">This usually takes a few seconds. The page updates by itself; you can also leave and come back.</p></div></div>`
          : `<div class="card pl-banner pl-ok-b" data-animate><strong>You're subscribed.</strong>
              <span class="muted tiny">The course is open to you now.</span></div>`) : ''}
        ${returned === 'cancelled' ? `<div class="card pl-banner" data-animate><strong>Payment cancelled.</strong>
          <span class="muted tiny">Nothing was charged.</span></div>` : ''}

        <h2 class="pl-h">Courses</h2>
        <div class="pl-courses" data-animate>
          ${courses.length ? courses.map(t => {
            const a = activeFor(t.id);
            const priced = !t.isFree && Number(t.priceLkr) > 0;
            return `<div class="card pl-course" data-track="${esc(t.id)}">
              <div class="pl-c-main">
                <strong>${esc(t.name)}</strong>
                <span class="muted tiny">${esc(t.short || '')}${t.isLive ? '' : ' · <em>not open yet — admins only</em>'}</span>
              </div>
              <div class="pl-c-price">${t.isFree ? '<span class="pl-free">Free</span>'
                : priced ? `<strong>${lkr(t.priceLkr)}</strong><span class="muted tiny"> / ${per(t.billingPeriod)}</span>`
                : '<span class="muted tiny">Price not set</span>'}</div>
              <div class="pl-c-act">${a ? '<span class="pl-pill pl-ok">Subscribed</span>'
                : priced ? `<button class="btn btn-primary btn-sm" data-sub="${esc(t.id)}">Subscribe</button>` : ''}</div>
            </div>`;
          }).join('') : '<p class="muted">There is no course to subscribe to yet.</p>'}
        </div>

        ${shown.length ? `<h2 class="pl-h">Your subscriptions</h2>
        <div class="pl-subs" data-animate>${shown.map(s => {
          const t = Course.byId(s.trackId); const st = subStatus(s);
          const canCancel = s.status === 'active' && !s.cancelRequestedAt;
          return `<div class="card pl-sub" data-sub-id="${esc(s.id)}">
            <div class="pl-c-main">
              <strong>${esc(t ? t.name : s.trackId)}</strong>
              <span class="muted tiny">${lkr(s.amountLkr)} / ${per(s.period)} · ${esc(st.note)}</span>
            </div>
            <span class="pl-pill ${st.cls}">${esc(st.label)}</span>
            ${s.mode === 'sandbox' ? '<span class="pl-pill pl-test" title="Paid on the PayHere sandbox — no real money">TEST</span>' : ''}
            ${canCancel ? `<button class="btn btn-ghost btn-sm" data-cancel="${esc(s.id)}">Cancel</button>` : ''}
          </div>`;
        }).join('')}</div>` : ''}

        <p class="muted tiny pl-fine">Payments are taken by <strong>PayHere</strong> on their own page; AUREUM never sees
          your card. A subscription renews automatically each period until you cancel it here. Cancelling stops the
          next charge — you keep access to the end of the period you have paid for.</p>
        <div id="pl-msg" class="tiny"></div>
      </section>`;

    /* The banner is for the visit that came back from PayHere, not every
       visit after it. Kept while still waiting, so the poll can resolve it. */
    if (!waiting) returned = '';

    const msg = (t, bad) => { const m = view.querySelector('#pl-msg'); if (m) { m.className = 'tiny ' + (bad ? 'bad' : 'muted'); m.textContent = t; } };
    const rerender = () => { opts.invalidate?.(); return render(view, user, opts); };

    view.querySelectorAll('[data-sub]').forEach(b => b.addEventListener('click', () => {
      const t = Course.byId(b.dataset.sub);
      if (t) checkout(t, user, { msg, rerender });
    }));
    view.querySelectorAll('[data-cancel]').forEach(b => b.addEventListener('click', async () => {
      const s = subs.find(x => x.id === b.dataset.cancel);
      const t = s && Course.byId(s.trackId);
      if (!s || !confirm(`Cancel your subscription to ${t ? t.name : 'this course'}?\n\nThere will be no further charges. You keep access until ${day(s.currentPeriodEnd)}.`)) return;
      b.disabled = true; b.textContent = 'Cancelling…';
      try {
        const r = await Backend.cancelSubscription(s.id);
        Course.bust();
        await rerender();
        msg(r.status === 'requested'
          ? 'Your cancellation is recorded. PayHere did not confirm it straight away, so we will cancel it for you within a working day — you will not be charged again.'
          : 'Cancelled. You will not be charged again.');
      } catch (e) { b.disabled = false; b.textContent = 'Cancel'; msg(e.message || String(e), true); }
    }));

    /* The notification is usually seconds behind the candidate. Poll for a
       minute; after that the banner says to come back, and nothing is lost —
       the database is the record, not this page. */
    if (waiting) {
      let tries = 0;
      const tick = async () => {
        if (!document.body.contains(view.querySelector('#pl-wait'))) return;
        const now = await Backend.mySubscriptions().catch(() => []);
        if (now.some(s => s.status === 'active' && Date.now() - new Date(s.createdAt) < 86400000)) {
          Course.bust(); return rerender();
        }
        if (++tries < 15) pollTimer = setTimeout(tick, 4000);
        else { const w = view.querySelector('#pl-wait p'); if (w) w.textContent = 'Still waiting for PayHere. If you were charged, your course opens as soon as their confirmation reaches us — please check back in a few minutes.'; }
      };
      pollTimer = setTimeout(tick, 3000);
    }
  }

  function readContact() { try { return JSON.parse(localStorage.getItem(CONTACT) || '{}') || {}; } catch { return {}; } }
  function saveContact(c) { try { localStorage.setItem(CONTACT, JSON.stringify(c)); } catch {} }

  /** The details PayHere insists on, then off to PayHere. */
  function checkout(t, user, { msg, rerender }) {
    document.querySelector('.pl-modal')?.remove();
    const c = readContact();
    const wrap = document.createElement('div');
    wrap.className = 'os-modal pl-modal';
    wrap.innerHTML = `<div class="os-modal-back" data-close></div>
      <div class="os-modal-box pl-box" role="dialog" aria-modal="true" aria-label="Subscribe">
        <div class="os-modal-head">
          <div><p class="kicker">SUBSCRIBE</p><h3>${esc(t.name)}</h3></div>
          <button class="os-modal-x" data-close aria-label="Close">✕</button>
        </div>
        <form class="os-modal-body pl-form" id="pl-form" novalidate>
          <p class="pl-sum"><strong>${lkr(t.priceLkr)}</strong> every ${per(t.billingPeriod)}, until you cancel.</p>
          <p class="muted tiny">PayHere asks for a phone number and address with every card payment.
            They go to PayHere only; we keep them on this device to fill this form next time.</p>
          <label class="field"><span>Mobile number</span>
            <input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="07X XXX XXXX" value="${esc(c.phone || '')}" required></label>
          <label class="field"><span>Address</span>
            <input name="address" autocomplete="street-address" value="${esc(c.address || '')}"></label>
          <label class="field"><span>City</span>
            <input name="city" autocomplete="address-level2" value="${esc(c.city || '')}" required></label>
          <p class="bad tiny" id="pl-err" role="alert"></p>
          <button class="btn btn-primary" type="submit" id="pl-go">Continue to PayHere →</button>
          <p class="muted tiny">You'll pay on PayHere's secure page and come straight back here.</p>
        </form>
      </div>`;
    document.body.appendChild(wrap);
    const shut = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') shut(); };
    document.addEventListener('keydown', onKey);
    wrap.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', shut));
    const form = wrap.querySelector('#pl-form');
    form.querySelector('input[name=phone]').focus();

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const err = wrap.querySelector('#pl-err'); err.textContent = '';
      const customer = {
        name: user?.name || '',
        phone: form.querySelector('input[name=phone]').value.trim(),
        address: form.querySelector('input[name=address]').value.trim(),
        city: form.querySelector('input[name=city]').value.trim()
      };
      /* Sri Lankan numbers as people write them: 07X… becomes +947X…. */
      customer.phone = customer.phone.replace(/[\s-]/g, '').replace(/^0(\d{9})$/, '+94$1');
      if (!/^\+?\d{9,15}$/.test(customer.phone)) { err.textContent = 'Please give a mobile number, e.g. 077 123 4567.'; return; }
      if (!customer.city) { err.textContent = 'Please give your city.'; return; }
      saveContact({ phone: customer.phone, address: customer.address, city: customer.city });
      const go = wrap.querySelector('#pl-go'); go.disabled = true; go.textContent = 'Preparing…';
      try {
        const r = await Backend.startSubscription(t.id, customer);
        if (r && r.simulated) {          // the local backend: no gateway
          shut(); Course.bust(); returned = 'done'; await rerender(); return;
        }
        if (!r || !GATEWAYS.some(g => String(r.action || '').startsWith(g))) throw new Error('The payment service gave an unexpected answer.');
        go.textContent = 'Opening PayHere…';
        post(r.action, r.fields || {});
      } catch (ex) {
        go.disabled = false; go.textContent = 'Continue to PayHere →';
        err.textContent = ex.message || String(ex);
      }
    });
  }

  /** A real form POST — PayHere's checkout takes nothing else. */
  function post(action, fields) {
    const f = document.createElement('form');
    f.method = 'POST'; f.action = action; f.style.display = 'none';
    Object.entries(fields).forEach(([k, v]) => {
      const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v == null ? '' : String(v);
      f.appendChild(i);
    });
    document.body.appendChild(f);
    f.submit();
  }

  return { render, takeReturn, checkout, _post: post };
})();
