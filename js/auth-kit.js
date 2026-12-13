/* AuthKit — the small things every sign-in screen needs, in one place (v147).

   The sign-in, sign-up, reset and profile screens each grew their own idea
   of what a good password was, and none of them explained a failure in
   words a doctor would use. Sign-up accepted six characters while reset
   demanded eight; "Invalid login credentials" and "Email not confirmed"
   reached the candidate verbatim, the second one a dead end.

   Everything here is pure or wires one element. The screens themselves
   stay in js/app.js. One rule for a password, decided once:

     - 8 to 72 characters. 72 is where bcrypt — what Supabase stores —
       silently stops reading, so a longer one is not the password you
       think it is.
     - not one of the passwords every breach list starts with, and not
       your own email or name.
     - and a strength of at least "fair". */
const AuthKit = (() => {
  const MIN = 8, MAX = 72;

  /* The head of every breached-password list, plus the obvious local
     ones. Not a breach check — that is Supabase's leaked-password
     protection, a dashboard switch — only the ones nobody should get
     past a form with. */
  const COMMON = new Set(`password password1 password12 password123 password1234 passw0rd p@ssw0rd p@ssword
    12345678 123456789 1234567890 0123456789 87654321 11111111 00000000 12341234 11223344 123123123 1q2w3e4r 1qaz2wsx
    qwertyui qwerty123 qwerty12 qwertyuiop asdfghjk asdfasdf zxcvbnm1 iloveyou iloveyou1 sunshine princess football
    baseball welcome1 welcome123 letmein1 abc12345 abcd1234 admin123 changeme trustno1 superman dragon12 monkey12
    master12 whatever freedom1 starwars computer internet michael1 jennifer shadow12 aa123456 a1234567
    doctor123 medicine medicine1 hospital srilanka srilanka1 colombo1 lanka123 aureum123 aureum2026`.split(/\s+/));

  /** Score 0–4 with a label and what is wrong, for the meter and the gate. */
  function strength(pw, { email = '', name = '' } = {}) {
    pw = String(pw || '');
    const problems = [];
    if (pw.length < MIN) problems.push(`Use at least ${MIN} characters.`);
    if (pw.length > MAX) problems.push(`Use ${MAX} characters or fewer.`);
    const low = pw.toLowerCase();
    if (COMMON.has(low)) problems.push('That is one of the most common passwords — choose another.');
    const local = String(email).toLowerCase().split('@')[0];
    if (local.length >= 4 && low.includes(local)) problems.push('Don\'t use your email address in your password.');
    const names = String(name).toLowerCase().split(/[^a-z]+/).filter(w => w.length >= 4 && !/^(doctor|prof)$/.test(w));
    if (names.some(w => low.includes(w))) problems.push('Don\'t use your name in your password.');

    let score = 0;
    const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(r => r.test(pw)).length;
    if (pw.length >= MIN) score = 1;
    if (pw.length >= MIN && classes >= 2) score = 2;
    if ((pw.length >= 10 && classes >= 3) || pw.length >= 14) score = 3;
    if ((pw.length >= 12 && classes >= 3) || (pw.length >= 16 && classes >= 2)) score = 4;
    /* Runs and repeats make a long password short: aaaaaaaa, 12345678. */
    if (/(.)\1{3,}/.test(pw) || /(?:0123|1234|2345|3456|4567|5678|6789|abcd|qwer|asdf)/i.test(pw)) score = Math.min(score, 1);
    if (problems.length) score = Math.min(score, 1);
    if (!problems.length && score < 2) problems.push('Mix in a capital, a number or a symbol — or make it longer.');
    const label = pw.length === 0 ? '' : ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'][score];
    return { score, label, problems, ok: !problems.length && score >= 2 };
  }

  /* Plain words for what Supabase (and the local backend) say. The
     original is kept for anything not recognised: an unknown message is
     better than a wrong reassurance. */
  const RULES = [
    [/invalid login credentials|incorrect password|no account found/i,
      'That email and password don\'t match. Check them — or reset your password.', 'credentials'],
    [/email not confirmed/i,
      'Please confirm your email address first — we sent you a link when you signed up.', 'unconfirmed'],
    [/user already registered|already exists/i,
      'An account already exists for this email. Sign in, or reset your password.', 'exists'],
    [/only request this after (\d+) seconds?/i,
      m => `For your security, please wait ${m[1]} seconds before asking again.`, 'wait'],
    [/rate limit|too many|429/i,
      'Too many attempts. Please wait a minute and try again.', 'wait'],
    [/should be different from the old/i,
      'Your new password must be different from your current one.', 'same'],
    [/weak|pwned|known to be|at least \d+ characters|password should/i,
      'Choose a stronger password — that one is too short or has appeared in a data breach.', 'weak'],
    [/auth session missing|session.*(expired|not found)|jwt expired|invalid (refresh )?token|otp_expired|link is invalid/i,
      'This link has expired or has already been used. Ask for a new one below.', 'expired'],
    [/signups? not allowed|signup is disabled/i,
      'New registrations are closed right now.', 'closed'],
    [/unable to validate email|invalid email|valid email/i,
      'That doesn\'t look like a valid email address.', 'email'],
    [/failed to fetch|networkerror|load failed|network request failed|could not load supabase/i,
      'We can\'t reach the server. Check your connection and try again.', 'offline'],
    [/works on the deployed/i,
      'Password reset by email works on the live site, not in this local copy.', 'local'],
  ];
  /** { message, kind } for an error or a string. */
  function friendly(err) {
    const raw = String(err?.message || err || '').trim();
    for (const [re, say, kind] of RULES) {
      const m = raw.match(re);
      if (m) return { message: typeof say === 'function' ? say(m) : say, kind };
    }
    return { message: raw || 'Something went wrong. Please try again.', kind: 'other' };
  }

  /* "gmial.com" → "gmail.com". Only for the providers people actually
     mistype, and only when the slip is one or two letters. */
  const DOMAINS = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'live.com', 'ymail.com', 'protonmail.com'];
  function distance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  function suggestEmail(email) {
    const m = String(email || '').trim().toLowerCase().match(/^([^@\s]+)@([^@\s]+)$/);
    if (!m || DOMAINS.includes(m[2])) return null;
    let best = null, bd = 3;
    for (const d of DOMAINS) { const n = distance(m[2], d); if (n < bd) { bd = n; best = d; } }
    return best && bd <= 2 ? m[1] + '@' + best : null;
  }

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /** Show/hide, caps-lock warning and (optionally) the meter, for one input. */
  function wirePassword(input, { meter = false, hints = () => ({}) } = {}) {
    if (!input || input.dataset.akWired) return null;
    input.dataset.akWired = '1';
    const wrap = document.createElement('div');
    wrap.className = 'ak-pw';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    const eye = document.createElement('button');
    eye.type = 'button'; eye.className = 'ak-eye';
    eye.setAttribute('aria-label', 'Show password'); eye.setAttribute('aria-pressed', 'false');
    eye.textContent = 'Show';
    wrap.appendChild(eye);
    eye.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      eye.textContent = show ? 'Hide' : 'Show';
      eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      eye.setAttribute('aria-pressed', String(show));
      input.focus();
    });
    const caps = document.createElement('p');
    caps.className = 'ak-caps'; caps.hidden = true; caps.setAttribute('role', 'status');
    caps.textContent = 'Caps Lock is on';
    wrap.after(caps);
    const capsCheck = e => { if (e.getModifierState) caps.hidden = !e.getModifierState('CapsLock'); };
    input.addEventListener('keydown', capsCheck);
    input.addEventListener('keyup', capsCheck);
    input.addEventListener('blur', () => { caps.hidden = true; });

    let box = null;
    if (meter) {
      box = document.createElement('div');
      box.className = 'ak-meter'; box.setAttribute('aria-live', 'polite');
      box.innerHTML = '<div class="ak-bar"><span></span></div><p class="ak-label"></p><ul class="ak-problems"></ul>';
      caps.after(box);
      const paint = () => {
        const r = strength(input.value, hints());
        box.dataset.score = input.value ? r.score : '';
        box.querySelector('.ak-bar span').style.width = input.value ? ((r.score + 1) * 20) + '%' : '0';
        box.querySelector('.ak-label').textContent = r.label ? 'Strength: ' + r.label : `At least ${MIN} characters.`;
        box.querySelector('.ak-problems').innerHTML = input.value ? r.problems.map(p => `<li>${esc(p)}</li>`).join('') : '';
      };
      input.addEventListener('input', paint);
      paint();
    }
    return { wrap, eye, caps, meter: box };
  }

  /** Disable a button for `seconds`, counting down in its label. Returns a stop(). */
  function cooldown(btn, seconds, label) {
    if (!btn) return () => {};
    const base = label || btn.dataset.akLabel || btn.textContent;
    btn.dataset.akLabel = base;
    let left = Math.max(0, Math.round(seconds));
    btn.disabled = true;
    const tick = () => {
      if (left <= 0) { clearInterval(t); btn.disabled = false; btn.textContent = base; return; }
      btn.textContent = `${base} (${left}s)`; left--;
    };
    const t = setInterval(tick, 1000); tick();
    return () => { left = 0; tick(); };
  }

  /* WHAT AN EMAIL LINK BROUGHT WITH IT, read from the URL exactly once.
     Supabase's links land as #access_token=…&type=recovery (or signup,
     invite, magiclink, email_change), or as #error=…&error_code=… when the
     link has expired or been used. Our own routes always start "#/", so a
     hash without the slash is never ours. */
  function readLink(loc = location) {
    const raw = String(loc.hash || '').slice(1);
    const h = new URLSearchParams(raw && !raw.startsWith('/') ? raw : '');
    const q = new URLSearchParams(loc.search || '');
    const get = k => h.get(k) || q.get(k) || '';
    if (get('error') || get('error_code'))
      return { kind: 'error', code: get('error_code') || get('error'), description: get('error_description').replace(/\+/g, ' ') };
    if (get('access_token') && get('refresh_token'))
      return { kind: get('type') || 'signin', access_token: get('access_token'), refresh_token: get('refresh_token') };
    if (q.get('code')) return { kind: q.get('type') || 'signin', code: q.get('code') };
    return null;
  }

  return { MIN, MAX, strength, friendly, suggestEmail, wirePassword, cooldown, readLink };
})();
