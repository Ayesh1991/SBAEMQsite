/* ============================================================
   app.js — hash router + views for AUREUM · Pathway to MD.
   Routes:
     #/               landing (+ exam countdown)
     #/auth           sign in / create account
     #/dashboard      progress, tier, analytics
     #/library        collapsible curriculum + search
     #/paper/:id      paper detail → choose SBA/EMQ + mode
     #/quiz/:id/:kind/:mode   run a set
     #/results/:aid   results + review
     #/profile        position, ladder, history, data
     #/dev            developer console (import from Drive)
   ============================================================ */

(() => {
  const view = document.getElementById('view');
  const esc = Quiz.esc;
  const cfg = window.AUREUM_CONFIG;

  const routes = [
    { re: /^#?\/?$/, fn: renderLanding, public: true },
    { re: /^#\/auth$/, fn: () => renderAuth(), public: true },
    { re: /^#\/auth\/forgot$/, fn: () => renderAuth('forgot'), public: true },
    { re: /^#\/auth\/link$/, fn: renderAuthLink, public: true },
    { re: /^#\/dashboard$/, fn: renderDashboard },
    { re: /^#\/library$/, fn: renderLibrary },
    { re: /^#\/library\/notes$/, fn: renderLibraryNotes },
    { re: /^#\/library\/essay$/, fn: (u) => Essay.renderList(view, u) },
    { re: /^#\/library\/essay\/writing$/, fn: (u) => Essay.renderWritingLab(view, u) },
    { re: /^#\/library\/essay\/how$/, fn: (u) => Essay.renderHow(view, u) },
    { re: /^#\/library\/essay\/pgim$/, fn: (u) => Essay.renderList(view, u, 'pgim') },
    { re: /^#\/library\/essay\/feedback\/([^/]+)$/, fn: (code, u) => Essay.renderFeedback(view, code, u) },
    { re: /^#\/library\/essay\/([^/]+)\/write\/(\d+)$/, fn: (id, qi, u) => Essay.renderWrite(view, id, qi, u) },
    { re: /^#\/library\/essay\/([^/]+)$/, fn: (id, u) => Essay.renderPaper(view, id, u) },
    /* `#/osce` and `#/osce?bp=<module>`. The query is optional and the
       group is allowed to not participate — a route that only matched the
       bare hash sent "Find a station in it" to the dashboard, because no
       pattern matched and the router fell through to its default. */
    { re: /^#\/osce(?:\?bp=([^&]*))?$/, fn: (bp, u) => OSCE.renderBank(view, u, { bp: bp || '' }) },
    { re: /^#\/osce\/sim(?:\?(.*))?$/, fn: (q, u) => OSCE.renderSim(view, u, q || '') },
    { re: /^#\/osce\/mine$/, fn: (u) => OSCE.renderMine(view, u) },
    { re: /^#\/osce\/edit$/, fn: (u) => OSCE.renderEdit(view, null, u) },
    { re: /^#\/osce\/edit\/([^/]+)$/, fn: (id, u) => OSCE.renderEdit(view, id, u) },
    /* The query is how a scanned code says which model and how much
       prompting the dialog should open with. Optional, and the group is
       allowed not to participate — see the note on `#/osce` above. */
    { re: /^#\/osce\/station\/([^/?]+)(?:\?(.*))?$/, fn: (id, q, u) => OSCE.renderStation(view, id, u, q || '') },
    { re: /^#\/osce\/run\/([^/]+)$/, fn: (sid, u) => OSCE.renderRun(view, sid, u) },
    { re: /^#\/osce\/result\/([^/]+)$/, fn: (id, u) => OSCE.renderResult(view, id, u) },
    { re: /^#\/osce\/circuit\/([^/]+)$/, fn: (sid, u) => OSCE.renderCircuit(view, sid, u) },
    { re: /^#\/osce\/progress$/, fn: (u) => OSCE.renderProgress(view, u) },
    { re: /^#\/osce\/recall$/, fn: (u) => Recall.render(view, u) },
    { re: /^#\/osce\/compare\/([^/]+)$/, fn: (id, u) => OSCE.renderCompare(view, id, u) },
    // marking a real person, sitting in front of you
    { re: /^#\/osce\/mark\/([^/]+)$/, fn: (id, u) => Marksheet.render(view, id, u) },
    /* the candidate's half of a live station examined by somebody else */
    { re: /^#\/osce\/real$/, fn: (u) => RealStation.render(view, u) },
    /* OSCE in AI — the clock and the tape for a station sat against a chat
       model in the other half of a split screen. Gated per user, and the
       render checks for itself so a hand-typed URL is refused too. */
    { re: /^#\/osce\/ai\/([^/?]+)(?:\?s=([^/]+))?$/, fn: (id, sid, u) => AiOsce.session(view, decodeURIComponent(id), u, sid ? decodeURIComponent(sid) : null) },
    /* case-based discussion — gated per user; every render checks for itself
       so a hand-typed URL is refused the same way the missing nav link is */
    { re: /^#\/cases$/, fn: (u) => Cases.renderBank(view, u) },
    { re: /^#\/cases\/mine$/, fn: (u) => Cases.renderMine(view, u) },
    { re: /^#\/cases\/mine-disc$/, fn: (u) => Discussions.render(view, u) },
    { re: /^#\/cases\/discussion\/([^/]+)$/, fn: (id, u) => Discussions.renderOne(view, id, u) },
    { re: /^#\/cases\/case\/([^/]+)$/, fn: (id, u) => Cases.renderCase(view, id, u) },
    { re: /^#\/cases\/examine\/([^/]+)$/, fn: (id, u) => Cases.renderExamine(view, id, u) },
    { re: /^#\/cases\/run\/([^/]+)$/, fn: (sid, u) => Cases.renderRun(view, sid, u) },
    { re: /^#\/cases\/result\/([^/]+)$/, fn: (id, u) => Cases.renderResult(view, id, u) },
    { re: /^#\/osce\/cards$/, fn: (u) => OSCE.renderDecks(view, null, u) },
    { re: /^#\/osce\/cards\/([^/]+)$/, fn: (id, u) => OSCE.renderDecks(view, id, u) },
    { re: /^#\/billing$/, fn: (u) => Wallet.renderBilling(view, u) },
    /* Paying for a course (v149). Not #/billing — that is the prepaid
       wallet, which is a different thing bought a different way. */
    { re: /^#\/subscription$/, fn: (u) => Plans.render(view, u, { invalidate: invalidateUser }) },
    { re: /^#\/tools$/, fn: (u) => renderTools(view, u) },
    { re: /^#\/tools\/([a-z0-9]+)$/, fn: (id, u) => renderTools(view, u, id) },
    { re: /^#\/library\/cpd$/, fn: (u) => cpdGate(u) && CPD.renderList(view, u) },
    { re: /^#\/library\/cpd\/([^/]+)\/([^/]+)$/, fn: (v, sec, u) => cpdGate(u) && CPD.renderTopic(view, v, sec, u) },
    { re: /^#\/library\/cpd\/([^/]+)$/, fn: (v, u) => cpdGate(u) && CPD.renderVolume(view, v, u) },
    { re: /^#\/paper\/([^/]+)$/, fn: renderPaper },
    { re: /^#\/quiz\/([^/]+)\/(SBA|EMQ|TF)\/(exam|study)$/, fn: renderQuiz },
    { re: /^#\/quiz\/([^/]+)\/(SBA|EMQ|TF)\/(exam|study)\/fresh$/, fn: (p, k, m, u) => renderQuiz(p, k, m, u, true) },
    { re: /^#\/results\/([^/]+)$/, fn: renderResults },
    { re: /^#\/profile$/, fn: renderProfile },
    { re: /^#\/studio$/, fn: renderStudio },
    { re: /^#\/review$/, fn: renderReview },
    { re: /^#\/editor(?:\/(flagged|review))?$/, fn: renderEditor },
    { re: /^#\/editor\/review\/([^/]+)\/([^/]+)$/, fn: renderEditorSet },
    { re: /^#\/groups$/, fn: renderGroups },
    { re: /^#\/group\/([^/]+)$/, fn: renderGroup },
    { re: /^#\/group\/([^/]+)\/(wall|chat|files|papers|members)$/, fn: renderGroupTab },
    { re: /^#\/group\/([^/]+)\/paper\/([^/]+)$/, fn: renderGroupPaper },
    /* The old address, kept working. Somebody has it bookmarked and a dead
       link teaches them the feature was removed. */
    { re: /^#\/peer$/, fn: () => { location.replace('#/editor/flagged'); } },
    { re: /^#\/cards$/, fn: renderCards },
    { re: /^#\/cards\/([^/]+)$/, fn: renderDeck },
    { re: /^#\/simulator$/, fn: renderSimHome },
    { re: /^#\/simulator\/run$/, fn: renderSimRun },
    { re: /^#\/simulator\/design$/, fn: renderSimDesign },
    { re: /^#\/simulator\/search$/, fn: renderSimSearch },
    { re: /^#\/mistakes$/, fn: renderMistakes },
    { re: /^#\/mistakes\/deck\/([^/]+)$/, fn: renderMistakeDeck },
    { re: /^#\/simulator\/result\/([^/]+)$/, fn: renderSimResult },
    { re: /^#\/about-ads$/, fn: renderAboutAds, public: true },
    /* A console section the router does not list renders the hub instead —
       the section function exists, the hub card points at it, and nothing
       anywhere says why the link goes nowhere. Add the name here too. */
    { re: /^#\/dev(?:\/(papers|cards|users|blueprint|review|ai|essays|tearoom|cpd|osce|cases|settings|courses|remake|ads|billing))?$/, fn: renderDev }
  ];
  /* ADMIN BY ROLE, not by address. `isDeveloper` is computed in the
     backend from the profile's role, with the owner's email kept as the
     fallback the schema also keeps — so this keeps working on the first
     run, before any role has been granted. The dev CODE is unchanged: it
     is a way in on a borrowed laptop, not a role. */
  const devOnly = user => !!(user && (user.isDeveloper || user.email === cfg.developer.email
    || sessionStorage.getItem('aureum-dev') === '1'));

  // EGRESS: currentUser() reads the profiles row from Supabase on every
  // hashchange — dozens of reads while a user clicks around. Cache it in
  // memory for a few seconds so rapid navigation costs one read, not ten.
  // Invalidated immediately whenever we change the profile ourselves.
  let _userCache = null, _userCacheAt = 0;
  const USER_TTL = 8000;
  async function cachedUser() {
    if (_userCache && Date.now() - _userCacheAt < USER_TTL) return _userCache;
    _userCache = await Backend.currentUser();
    _userCacheAt = Date.now();
    return _userCache;
  }
  function invalidateUser() { _userCache = null; }

  // remember scroll position per route so returning to a tab lands where you left
  const _scroll = {};
  let _lastHash = location.hash;

  /** Bounce anyone who has not been granted CPD back to the Library. */
  function cpdGate(user) {
    if (cpdAllowed(user)) return true;
    location.hash = '#/library';
    return false;
  }

  async function route() {
    /* A print sheet that was navigated away from rather than closed used to
       leave the whole document unscrollable, and nothing else could clear
       it. Releasing on every route change means any path that forgets is
       fixed by the next tap, whatever caused it. */
    try { OSCE?.releaseScroll?.(); } catch {}
    Quiz.destroy();
    if (_lastHash) _scroll[_lastHash] = window.scrollY;   // save the outgoing page's position
    /* An email link (confirmation, reset, or an expired one) is read here,
       its tokens taken out of the address bar, and sent to #/auth/link —
       on first load and on a link pasted into an open tab alike. */
    /* …and so is the address PayHere sends a candidate back to. */
    const hash = takeAuthLink() ? '#/auth/link'
      : (typeof Plans !== 'undefined' && Plans.takeReturn()) ? '#/subscription'
      : (location.hash || '#/');
    const match = routes.find(r => r.re.test(hash));
    if (!match) { location.hash = '#/'; return; }
    const user = await cachedUser();
    if (!match.public && !user) { location.hash = '#/auth'; return; }
    // registration approval gate: pending/denied accounts see only a notice
    if (user && !devOnly(user) && user.status && user.status !== 'approved' && !match.public) {
      renderApprovalGate(user); return;
    }
    await syncExamDate(user);

    ThreeBG.setMood(match.fn === renderLanding ? 'hero' : 'interior');
    { const rf = routeFlag?.(); if (rf) touchUse(rf); }   // visiting the tab counts as using it
    window.__aureumUser = user;
    if (user) applyPrefsAppearance(user);       // theme + energy-saving from prefs
    renderNav(user);
    refreshEditorBadge(user);                   // best-effort, never blocks the page
    startTeaRoom(user);                         // live chat + dock, once per session
    /* An empty wallet is discovered on arrival, not four minutes into a
       station when the marking will not send. Once per session. */
    if (user && typeof Wallet !== 'undefined') Wallet.nudge?.();
    if (typeof Ecosystem !== 'undefined') { if (user) Ecosystem.sync(); else Ecosystem.suspend(); }
    if (typeof TeaRoom !== 'undefined') TeaRoom.releasePanel();   // leaving a page drops its panel mount
    view.className = 'view';
    _lastHash = hash;
    try {
      /* A capture group that did not participate is `undefined`, and
         decodeURIComponent(undefined) is the STRING "undefined" — which is
         truthy, and which an optional parameter then treats as a value.
         Optional groups are rare enough that this went unnoticed until a
         route grew one. */
      const args = (hash.match(match.re) || []).slice(1)
        .map(x => (x === undefined ? undefined : decodeURIComponent(x)));
      await match.fn(...args, user);
    } catch (err) {
      view.innerHTML = `<section class="page narrow" data-animate>
        <h1 class="page-title">Something went wrong</h1>
        <p class="muted">${esc(err.message || String(err))}</p>
        <a class="btn btn-primary" href="#/dashboard">Back to dashboard</a></section>`;
    }
    FX.viewIn(view);
    // restore the scroll position we saved for this route (else top)
    const y = _scroll[hash] || 0;
    requestAnimationFrame(() => window.scrollTo(0, y));
  }

  /* ================= appearance: theme + energy saving ================= */

  const THEMES = ['dark', 'light', 'night'];
  /* The engine in appearance.js owns the palette, the text scale and the
     per-component colour overrides. These keep their old names because the
     rest of the app calls them, but they are now thin wrappers — there is
     exactly one place that decides what the interface looks like. */
  const applyTheme = theme => Appearance.set({ theme: THEMES.includes(theme) ? theme : 'light' });
  const applyEnergySaving = on => Appearance.set({ energy: !!on });
  // apply the user's stored prefs (cloud) once known; localStorage handled the instant boot
  let _apChecked = false;
  function applyPrefsAppearance(user) {
    if (_apChecked) return; _apChecked = true;
    Appearance.adopt(user?.prefs);
    // the ecosystem follows the account, so switching on at home shows up at work
    if (user?.prefs?.aiEcosystem != null && typeof Ecosystem !== 'undefined'
        && Ecosystem.enabled() !== !!user.prefs.aiEcosystem) {
      Ecosystem.setEnabled(!!user.prefs.aiEcosystem);
    }
  }

  /* ================= nav ================= */

  function renderNav(user) {
    const nav = document.getElementById('nav');
    const isDev = devOnly(user);
    /* An admin is an editor too — the roles nest, and an owner who could not
       reach the editor panel would be locked out of their own bank. */
    const isEd = !!(user && (user.isEditor || isDev));
    const simOn = isDev || (isPaid(user) && user?.featureFlags?.simulator && user?.prefs?.simulator);
    // the case section needs no `prefs` opt-in: it is granted one account
    // at a time, so the grant IS the decision
    const casesOn = typeof Cases !== 'undefined' && Cases.allowed(user);
    const fcOn = isDev || (isPaid(user) && user?.featureFlags?.flashcards && user?.prefs?.flashcards);
    /* ONE LIST for every shape of the menu: the sidebar, the sheet under the
       bar and the test that reads #nav-links are all this markup, and the
       stylesheet decides which it looks like (see "nav" in styles.css). */
    const at = location.hash;
    const on = (...starts) => starts.some(s => at.startsWith(s));
    const link = (href, icon, label, active, badge = '') =>
      `<a href="${href}"${active ? ' class="active" aria-current="page"' : ''}>${navIcon(icon)}<span>${label}</span>${badge}</a>`;
    /* FLASHCARDS IS NOT A THEORY TAB — v134. Theory is the exam: the bank,
       the mocks, the essays, the mistakes they produce. Spaced repetition is
       REVISION, done on a different day for a different reason. So #/cards
       is not one of the addresses that light Theory. */
    const theory = on('#/library', '#/paper', '#/simulator', '#/mistakes', '#/quiz', '#/results');
    nav.innerHTML = `
      <a class="brand" href="#/">
        <img class="brand-logo" src="assets/logo-mark.svg" alt="">
        <span>${esc(cfg.brandName)}<span class="brand-sub">${esc(cfg.brandTag)}</span></span>
      </a>
      ${user ? `<button class="nav-burger" id="nav-burger" aria-label="Menu" aria-expanded="false" aria-controls="nav-links"><span></span><span></span><span></span></button>` : ''}
      <div class="nav-links" id="nav-links">
        ${user ? `
          ${link('#/dashboard', 'home', 'Dashboard', at === '#/dashboard')}
          ${link('#/library', 'book', 'Theory', theory)}
          ${link('#/osce', 'mic', 'OSCE', on('#/osce'))}
          ${fcOn ? link('#/cards', 'cards', 'Flashcards', on('#/cards')) : ''}
          ${casesOn ? link('#/cases', 'case', 'Cases', on('#/cases')) : ''}
          ${link('#/studio', 'chat', 'Studio', at === '#/studio',
            '<span class="nav-badge nav-badge-tea" id="nav-tea-badge" hidden></span>')}
          ${link('#/groups', 'people', 'Groups', on('#/group'))}
          ${link('#/profile', 'user', 'Profile', at === '#/profile')}
          ${/* THE EDITOR'S DOOR, and only theirs. Until v122 this said "Peer
                review" and was in everybody's menu: any candidate could open
                the flagged list and propose a correction. That was right
                while there was one author and nobody else to ask, and it is
                wrong now that `editor` is a role somebody is granted — the
                work it leads to is the work an editor will be paid for.

                Flagging is untouched. A candidate still flags a question
                they doubt while practising, which is where flagging belongs;
                what moved behind the role is answering the flag. */''}
          ${isEd ? '<div class="nav-sep" role="presentation"></div>' + link('#/editor', 'edit', 'Editor', on('#/editor'),
            '<span class="nav-badge" id="nav-ed-badge" hidden></span>') : ''}
          ${isDev ? link('#/dev', 'gear', 'Developer', on('#/dev'),
            '<span class="nav-badge" id="nav-dev-badge" hidden></span>') : ''}
          <div class="nav-foot">
            <div class="nav-course" id="nav-course" hidden></div>
            <button type="button" class="nav-out" id="nav-logout">Sign out</button>
          </div>
        ` : `<a href="#/auth" class="btn btn-primary btn-sm">Sign in</a>`}
      </div>`;
    document.body.classList.toggle('app', !!user);
    /* SITTING SOMETHING. The bottom menu goes away while a clock or an
       answer is on screen: its buttons land where Next is, and one tap on
       the wrong one leaves a timed paper. The top bar's menu is the way out. */
    document.body.classList.toggle('nav-focus',
      /^#\/(quiz\/|simulator\/run|osce\/(run|circuit|mark|ai)\/|cases\/run\/|editor\/review\/|review$)/.test(at));
    renderTabbar(user, { theory, fcOn });
    paintNavCourse(user);
    toggleMenu(false);
    nav.querySelector('#nav-logout')?.addEventListener('click', async () => {
      await Backend.signOut(); sessionStorage.removeItem('aureum-dev');
      /* WHOSE ENROLMENTS ARE THOSE. The course is held in memory for the
         length of the visit, and a visit can contain two people — signing
         out without forgetting it would show the next person this bank
         filtered to the last person's course. */
      try { Course.bust(); } catch {}
      location.hash = '#/';
    });
    nav.querySelector('#nav-burger')?.addEventListener('click', () => toggleMenu());
    nav.querySelectorAll('.nav-links a').forEach(a => a.addEventListener('click', () => toggleMenu(false)));
    // developer: pending approvals badge (proposals + registrations)
    if (isDev) refreshDevBadge();
    // tea room: unread count on the Studio tab, kept live by the module
    if (user) paintTeaBadge(typeof TeaRoom !== 'undefined' ? TeaRoom.unreadCount() : 0);
  }

  /* Drawn, not emoji: an emoji is a different picture on every phone and
     cannot take the colour of the row it sits in. 24-unit grid, stroke only. */
  const navIcon = id => Icon.svg(id, 'nav-ico');

  function toggleMenu(force) {
    const nav = document.getElementById('nav');
    const open = nav.classList.toggle('nav-open', force);
    document.body.classList.toggle('menu-open', open);
    document.querySelectorAll('#nav-burger, #tab-more').forEach(b => b.setAttribute('aria-expanded', String(open)));
  }

  /* The phone's bottom menu: the everyday four, and More, which opens the
     same list the burger opens. It holds no destination that list lacks. */
  function renderTabbar(user, { theory, fcOn }) {
    const bar = document.getElementById('tabbar');
    if (!bar) return;
    if (!user) { bar.innerHTML = ''; return; }
    const at = location.hash;
    const tab = (href, icon, label, active) =>
      `<a href="${href}"${active ? ' class="active" aria-current="page"' : ''}>${navIcon(icon)}${label}</a>`;
    bar.innerHTML = tab('#/dashboard', 'home', 'Home', at === '#/dashboard')
      + tab('#/library', 'book', 'Theory', theory)
      + tab('#/osce', 'mic', 'OSCE', at.startsWith('#/osce'))
      + (fcOn ? tab('#/cards', 'cards', 'Cards', at.startsWith('#/cards'))
        : tab('#/studio', 'chat', 'Studio', at === '#/studio'))
      + `<button type="button" id="tab-more" aria-expanded="false" aria-controls="nav-links">${navIcon('more')}More</button>`;
    bar.querySelector('#tab-more').addEventListener('click', () => toggleMenu());
  }

  /* Which exam all of this is filtered to, always in sight. Best effort: a
     menu must not wait for, or fail with, a read of the enrolments. */
  async function paintNavCourse(user) {
    if (!user || typeof Course === 'undefined') return;
    try { await Course.load(); } catch { return; }
    const box = document.getElementById('nav-course'), c = Course.current();
    if (!box || !c) return;
    box.innerHTML = `<span>Your course</span><strong>${esc(c.short || c.name)}</strong><a href="#/profile">Change course</a>`;
    box.hidden = false;
  }

  function paintTeaBadge(n) {
    const b = document.getElementById('nav-tea-badge');
    if (!b) return;
    b.textContent = n > 99 ? '99+' : n;
    b.hidden = !n;
  }
  /* Start the tea room once per signed-in session: it owns its own polling,
     the floating dock and the launcher bubble from here on. */
  let _teaStarted = false;
  function startTeaRoom(user) {
    if (typeof TeaRoom === 'undefined') return;
    if (!user) { if (_teaStarted) { TeaRoom.unmountLauncher(); _teaStarted = false; }
      try { Appearance.unmountDock(); } catch {} return; }
    try { Appearance.mountDock(); } catch {}
    if (_teaStarted) return;
    _teaStarted = true;
    TeaRoom.onChange(paintTeaBadge);
    TeaRoom.mountLauncher();
    TeaRoom.init();
    /* THE SPONSOR'S PRE-ROLL, once per session, and never in the way:
       maybeShow() resolves for every reason there might not be one, so
       this is fire-and-forget and the app is already usable behind it.
       It is started from the same place as the tea room because both
       want a signed-in candidate and neither should run before one. */
    try { if (typeof Ads !== 'undefined') Ads.maybeShow().catch(() => {}); } catch {}
  }

  /* Small red count on the Developer tab: pending proposals, pending users,
     and MONEY — a top-up waiting for approval, or one that credited itself
     and still has to be checked against the bank statement. Money is the one
     a person is waiting on, so it is also called out by name. */
  /* How many flags are waiting for somebody who can answer them. An editor
     has no console and no other reason to open the panel, so without a
     count on the tab the work is only found by remembering to look. */
  async function refreshEditorBadge(user) {
    const el = document.getElementById('nav-ed-badge');
    if (!el || !(user && (user.isEditor || devOnly(user)))) return;
    try {
      const flags = (await Backend.listFlaggedDetails()) || [];
      el.textContent = flags.length > 9 ? '9+' : String(flags.length);
      el.hidden = flags.length === 0;
      el.title = flags.length
        ? `${flags.length} flagged question${flags.length === 1 ? '' : 's'} waiting`
        : '';
    } catch { /* a badge that cannot load is simply not drawn */ }
  }

  async function refreshDevBadge() {
    try {
      const [props, users, tops] = await Promise.all([
        Backend.listProposals().catch(() => []),
        Backend.listAllUsers().catch(() => []),
        Backend.listAllTopUps().catch(() => [])
      ]);
      const pending = tops.filter(t => t.status === 'pending').length;
      const unconfirmed = tops.filter(t => t.status === 'approved'
        && t.extracted?.provisional && !t.extracted?.confirmed).length;
      const n = props.filter(p => p.status === 'pending').length +
                users.filter(u => u.status === 'pending').length +
                pending + unconfirmed;
      const el = document.getElementById('nav-dev-badge');
      if (el) {
        el.textContent = n > 9 ? '9+' : String(n);
        el.hidden = n === 0;
        el.classList.toggle('is-money', pending + unconfirmed > 0);
        el.title = [pending ? `${pending} top-up${pending === 1 ? '' : 's'} to approve` : '',
          unconfirmed ? `${unconfirmed} auto-credit${unconfirmed === 1 ? '' : 's'} to confirm` : '']
          .filter(Boolean).join(' · ') || 'Waiting for you';
      }
      window.__aureumPay = { pending, unconfirmed };
    } catch { /* badge is best-effort */ }
  }

  /* ================= countdown ================= */

  // The exam date is configurable on the home page. When signed in it is
  // saved to the user's profile (so it survives re-login on any device);
  // localStorage is the offline/logged-out cache.
  let examDateCache = null;
  function getExamDate() {
    if (examDateCache) return examDateCache;
    try { const v = localStorage.getItem('aureum.examDate'); if (v) return (examDateCache = v); } catch { /* ignore */ }
    return cfg.exam.date;
  }
  async function setExamDate(iso) {
    examDateCache = iso;
    try { localStorage.setItem('aureum.examDate', iso); } catch { /* ignore */ }
    try { if (await Backend.currentUser()) await Backend.setExamDate(iso); } catch { /* ignore */ }
  }
  // On login, the profile's exam date wins; if the profile has none yet,
  // push the local choice up so it persists from now on.
  async function syncExamDate(user) {
    if (!user) return;
    if (user.examDate) {
      examDateCache = user.examDate;
      try { localStorage.setItem('aureum.examDate', user.examDate); } catch { /* ignore */ }
    } else {
      const local = getExamDate();
      if (local && local !== cfg.exam.date) { try { await Backend.setExamDate(local); } catch { /* ignore */ } }
    }
  }
  function examCountdown() {
    const target = new Date(getExamDate() + 'T00:00:00');
    const days = Math.ceil((target - new Date()) / 86400000);
    return { target, days };
  }
  function fmtExamDate(iso) {
    return new Date(iso + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  }

  /* ================= landing ================= */

  /* The number of days, the words under it and the date itself are drawn in
     two places — the landing page and the dashboard. One wiring for both. */
  /* A date that has gone by is not a countdown. The site's own default date
     passes too, so it would tell a newcomer their exam was weeks ago. */
  const examWords = days => days < 0 ? 'When is your exam?' : days === 1 ? 'day to your exam' : 'days to your exam';
  function paintDays(numEl, days) {
    if (!numEl) return;
    numEl.hidden = days < 0;
    if (days >= 0) FX.countUp(numEl, days);
  }
  function wireExamDate(input, numEl, wordEl) {
    input?.addEventListener('change', () => {
      if (!input.value) return;
      setExamDate(input.value);
      const c = examCountdown();
      if (wordEl) wordEl.textContent = examWords(c.days);
      paintDays(numEl, c.days);
      FX.pulse(numEl);
    });
  }

  /* What is inside, said once. Every line is something the site does today. */
  const LANDING_PARTS = [
    ['list', 'violet', 'SBA and EMQ papers', 'Single best answer and extended matching, filed by topic.'],
    ['check', 'blue', 'True or false', 'A whole section on one page, marked as in the exam.'],
    ['mic', 'green', 'OSCE stations', 'Spoken aloud against the clock and a mark scheme.'],
    ['cards', 'green', 'Flashcards', 'Short cards that come back just before you forget.'],
    ['pen', 'violet', 'Essays', 'Written papers with marking and model answers.'],
    ['people', 'blue', 'Study groups', 'Share a question and discuss it with your group.']
  ];

  async function renderLanding(user) {
    const examISO = getExamDate();
    const { days } = examCountdown();

    view.innerHTML = `
      <div class="lp">
        <div class="lp-top">
          <section class="lp-hero">
            <div class="lp-say">
              <h1 class="hero-title"><span class="line">Train like it's</span> <span class="line">exam day.</span></h1>
              <p class="hero-sub">Practice for Registrars preparing for the
                <strong>${esc(cfg.exam.name)}</strong>. Every answer comes with its reason and a hook to remember it by.</p>
              <div class="hero-cta">
                ${user
                  ? `<a class="btn btn-primary btn-lg" href="#/library">Practise now</a>
                     <a class="btn btn-ghost btn-lg" href="#/dashboard">Your dashboard</a>`
                  : `<a class="btn btn-primary btn-lg" href="#/auth">Create your profile</a>
                     <a class="btn btn-ghost btn-lg" href="#/auth">Sign in</a>`}
              </div>
              <ul class="lp-also">
                <li><strong>Senior Registrars</strong> who have passed the MD can use it for MRCOG Part 2 and Part 3.</li>
                <li id="lp-mbbs"><strong>Final-year medical students:</strong> an MBBS course is being built. <span class="lp-soon">Coming soon</span></li>
              </ul>
              <div class="countdown" id="countdown" data-days="${days}">
                <span class="cd-number"><strong id="cd-num" ${days < 0 ? 'hidden' : ''}>0</strong> <span id="cd-words">${examWords(days)}</span></span>
                <label class="cd-picker"><span class="cd-picker-label">Exam date</span>
                  <input type="date" id="cd-date-input" value="${examISO}"></label>
              </div>
            </div>
            <div class="lp-art">
              <svg class="lp-blob" viewBox="0 0 600 560" aria-hidden="true">
                <defs>
                  <linearGradient id="lp-a" x1="0" y1="0" x2="1" y2="1"><stop class="lp-s1"/><stop class="lp-s2" offset="1"/></linearGradient>
                  <linearGradient id="lp-b" x1="0" y1="0" x2="1" y2="1"><stop class="lp-s3"/><stop class="lp-s4" offset="1"/></linearGradient>
                </defs>
                <path class="lp-mint" d="M470 18c18-26 58-24 74 4l40 74c16 30-4 66-38 68l-86 4c-34 2-58-34-42-64Z"/>
                <path fill="url(#lp-a)" d="M262 52c34-50 108-50 142 4l150 246c52 86-4 198-104 206l-268 20C78 535 14 424 62 334Z"/>
                <g fill="none" stroke-linecap="round">
                  <path stroke="url(#lp-b)" stroke-width="9" d="M430 34C432 110 470 128 486 178M560 60C552 124 512 134 486 178"/>
                  <path class="lp-tube" stroke-width="15" d="M486 178C520 300 610 390 556 486 500 572 230 512 84 520"/>
                </g>
                <circle class="lp-ink" cx="430" cy="30" r="11"/><circle class="lp-ink" cx="562" cy="56" r="11"/>
                <circle class="lp-ink" cx="62" cy="506" r="50"/><circle fill="url(#lp-b)" cx="62" cy="506" r="42"/><circle class="lp-disc" cx="62" cy="506" r="28"/>
              </svg>
              <div class="lp-card" role="img" aria-label="An example question, answered">
                <p class="lp-card-top"><span>Obstetric emergencies</span><span>Example</span></p>
                <p class="lp-card-q">Painless, bright red bleeding at 34 weeks. The uterus is soft and the head is high. What is the most likely cause?</p>
                <p class="lp-opt">Placental abruption</p>
                <p class="lp-opt is-right">Placenta praevia ${Icon.svg('check')}</p>
                <p class="lp-opt">Vasa praevia</p>
                <p class="lp-hook"><strong>Hook:</strong> painless points to praevia, painful points to abruption.</p>
              </div>
            </div>
          </section>
          <div class="hero-stats" id="hero-stats"></div>
        </div>

        <section class="lp-band">
          <div>${Icon.svg('clock')}<h2>Exam or study mode</h2>
            <p>Exam mode times you like the real paper. Study mode explains each answer the moment you choose.</p></div>
          <div>${Icon.svg('list')}<h2>Mapped to the curriculum</h2>
            <p>Papers are filed under your course's own syllabus. Find any topic or paper by searching.</p></div>
          <div>${Icon.svg('repeat')}<h2>Mistakes come back</h2>
            <p>Questions you got wrong return on a schedule, so weak topics get the most practice.</p></div>
        </section>

        <section class="lp-inside">
          <div class="lp-inside-say">
            <h2>Every part of the exam, in one place</h2>
            <p>Written papers, spoken stations and revision share one record of what you know. It follows you to any device.</p>
          </div>
          <div class="lp-parts">${LANDING_PARTS.map(([ico, tone, name, text]) => `
            <div class="lp-part">${Icon.tile(ico, tone)}<div><h3>${name}</h3><p>${text}</p></div></div>`).join('')}
          </div>
        </section>

        <section class="lp-courses" id="lp-courses" hidden></section>

        <footer class="lp-foot"><span>${esc(cfg.brandName)}, ${esc(cfg.brandTag)}</span>
          <span>For exam practice only, not for clinical decisions.</span></footer>
      </div>`;

    FX.heroIntro(view);
    paintDays(document.getElementById('cd-num'), days);
    wireExamDate(document.getElementById('cd-date-input'), document.getElementById('cd-num'), document.getElementById('cd-words'));

    /* The courses that are OPEN, from the database, so the page never offers
       one that cannot be joined. None readable, no section. */
    (async () => {
      try {
        await Course.load();
        const open = Course.live(), host = document.getElementById('lp-courses');
        /* "Coming soon" stops being true the day the course is opened. */
        if (open.some(t => t.stage === 'mbbs-final')) document.getElementById('lp-mbbs')?.remove();
        if (!host || !open.length) return;
        host.innerHTML = `<div class="lp-courses-in">
          <div class="lp-inside-say"><h2>Pick your course</h2>
            <p>Papers, stations and your progress all follow the course you choose. You can change it from your profile.</p>
            <a class="btn btn-white" href="${user ? '#/profile' : '#/auth'}">${user ? 'Open your profile' : 'Create your profile'}</a></div>
          <ul>${open.map(t => `<li><strong>${esc(t.name)}</strong><span>${esc(Course.stageName(t.stage))}</span></li>`).join('')}</ul></div>`;
        host.hidden = false;
      } catch { /* decorative */ }
    })();

    try {
      /* WHAT SOMEBODY DECIDING WHETHER TO SIGN UP IS SHOWN (v146). Before
         section 41 a signed-out visitor could read the whole bank, so the
         landing page simply counted it. Now they cannot — rightly — and
         are given the size of the bank as numbers from public_counts(),
         which is all a landing page ever needed. A member's count is
         still of what they can actually open. */
      let n = 0, sba = 0, emq = 0;
      if (user) {
        await Data.loadSyllabus();
        const papers = await Data.myPapers();
        n = papers.length;
        papers.forEach(p => { sba += (p.sba || 0); emq += (p.emq || 0); });
      } else {
        const c = await Backend.publicCounts();
        n = c.papers; sba = c.sba; emq = c.emq;
      }
      const host = document.getElementById('hero-stats');
      if (host && n) host.innerHTML = `
        <div class="hero-stat"><strong>${n}</strong><span>Papers</span></div>
        <div class="hero-stat"><strong>${sba}</strong><span>SBA questions</span></div>
        <div class="hero-stat"><strong>${emq}</strong><span>EMQ items</span></div>`;
    } catch { /* decorative */ }
  }

  /* ================= auth ================= */

  /* EMAIL LINKS (v147). Supabase's links arrive as #access_token=…&type=…
     or #error=…. Before v147 every one of them — a sign-up confirmation
     included — matched one regex and was shown "Choose a new password",
     and an expired link fell through to the landing page with no word of
     explanation. Now the link is read ONCE (AuthKit.readLink), the tokens
     are taken out of the address bar and the history at once, and the
     link's own `type` decides the screen. The Supabase client no longer
     reads the URL itself (detectSessionInUrl: false) — when it did, it
     cleared the hash, which fired a hashchange, which raced the screen
     this code had just drawn. */
  let authLink = null;
  function takeAuthLink() {
    const l = AuthKit.readLink();
    if (!l) return false;
    authLink = l;
    history.replaceState(null, '', location.pathname + '#/auth/link');
    return true;
  }

  const authCard = inner => `
    <section class="page narrow auth-page" data-animate>
      <div class="auth-card">${inner}</div>
    </section>`;

  /* Where people read their mail, for the "Open Gmail" button. */
  function inboxFor(email) {
    const d = String(email || '').split('@')[1] || '';
    if (/^(gmail|googlemail)\.com$/.test(d)) return { name: 'Gmail', url: 'https://mail.google.com/' };
    if (/^(outlook|hotmail|live|msn)\.com$/.test(d)) return { name: 'Outlook', url: 'https://outlook.live.com/mail/' };
    if (/^(yahoo|ymail)\.com$/.test(d)) return { name: 'Yahoo Mail', url: 'https://mail.yahoo.com/' };
    if (/^(icloud|me)\.com$/.test(d)) return { name: 'iCloud Mail', url: 'https://www.icloud.com/mail' };
    return null;
  }
  const inboxButton = email => { const i = inboxFor(email);
    return i ? `<a class="btn btn-gold btn-block" href="${i.url}" target="_blank" rel="noopener">Open ${i.name}</a>` : ''; };

  /** The one place an auth error becomes words on a screen. */
  function showAuthError(box, err) {
    const f = AuthKit.friendly(err);
    box.textContent = f.message; box.hidden = false;
    return f.kind;
  }

  async function renderAuthLink() {
    const link = authLink; authLink = null;   // consumed: a reload must not replay it
    if (!link) { location.hash = '#/auth'; return; }
    renderNav(null);
    if (link.kind === 'error') { renderLinkProblem(link); return; }
    view.innerHTML = authCard(`<div class="verify-card"><span class="ak-spin" aria-hidden="true"></span>
      <h1 class="page-title">Checking your link…</h1></div>`);
    try { await Backend.acceptAuthLink(link); }
    catch (err) { renderLinkProblem({ kind: 'error', code: 'otp_expired', description: String(err?.message || ''), was: link.kind }); return; }
    invalidateUser();
    if (link.kind === 'recovery') { renderResetPassword(); return; }
    await renderEmailConfirmed(link.kind);
  }

  /* A link that has expired or been used is the commonest way a sign-up
     dies: the email sat in spam for a day, or the phone's mail app opened
     it once to preview it. So the page that says so is also the page that
     sends a new one. */
  function renderLinkProblem(link) {
    const was = link.was || '';
    const expired = /expired|invalid|otp|used/i.test(link.code + ' ' + link.description) || !link.code;
    view.innerHTML = authCard(`
      <div class="verify-card"><div class="verify-icon">⌛</div>
      <h1 class="page-title" id="link-problem">${expired ? 'This link has expired' : 'This link didn\'t work'}</h1>
      <p class="muted">Email links work once, and only for a limited time. Enter your email and we'll send a fresh one.</p></div>
      <form id="relink-form" novalidate>
        <label class="field"><span>Email address</span>
          <input type="email" name="email" autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false" placeholder="you@example.com" required></label>
        <p class="form-error" id="relink-error" role="alert" hidden></p>
        <button class="btn ${was === 'signup' ? 'btn-ghost' : 'btn-gold'} btn-block" type="submit" data-want="reset" id="relink-reset">Send a new password-reset link</button>
        <button class="btn ${was === 'signup' ? 'btn-gold' : 'btn-ghost'} btn-block" type="submit" data-want="verify" id="relink-verify">Resend my verification email</button>
        <p class="ak-sent" id="relink-sent" role="status" hidden></p>
      </form>
      <p class="auth-swap"><a href="#/auth">← Back to sign in</a></p>`);
    FX.viewIn(view);
    const form = view.querySelector('#relink-form');
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = e.submitter || form.querySelector('#relink-reset');
      const email = String(new FormData(form).get('email') || '').trim();
      const errBox = view.querySelector('#relink-error'), sent = view.querySelector('#relink-sent');
      errBox.hidden = true; sent.hidden = true;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { showAuthError(errBox, 'invalid email'); return; }
      btn.disabled = true;
      try {
        if (btn.dataset.want === 'verify') await Backend.resendVerification(email);
        else await Backend.requestPasswordReset(email);
        sent.textContent = `If an account exists for ${email}, a new link is on its way. Check spam too.`;
        sent.hidden = false;
        AuthKit.cooldown(btn, 60);
      } catch (err) { showAuthError(errBox, err); btn.disabled = false; }
    });
  }

  async function renderEmailConfirmed(kind) {
    /* The course chosen on the sign-up form was remembered, not written —
       there was no user yet to own the enrolment. Before v147 it was
       claimed only on a sign-in through the form, and a confirmation link
       signs people in without one, so a candidate who confirmed by link
       lost the course they had picked. */
    try { Course.bust(); await Course.load(); await Course.claimPending(); } catch { /* the account still works */ }
    let user = null;
    try { user = await Backend.currentUser(); } catch {}
    const pending = user && user.status && user.status !== 'approved';
    const changed = kind === 'email_change';
    view.innerHTML = authCard(`
      <div class="verify-card" id="email-confirmed">
        <div class="verify-icon">✅</div>
        <h1 class="page-title">${changed ? 'New email confirmed' : 'Email confirmed'}</h1>
        <p class="muted">${changed ? 'Your account now uses your new address.'
          : pending ? 'Your account is ready. One more step: the site owner reviews every new registration, and you\'ll have full access as soon as you\'re approved.'
          : 'Your account is ready.'}</p>
        <a class="btn btn-gold btn-block" href="#/dashboard">${pending ? 'Continue' : 'Go to my dashboard'}</a>
      </div>`);
    FX.viewIn(view);
  }

  function renderResetPassword() {
    renderNav(null);
    /* Named only once the link's own session is read — the page's last
       user may be somebody else who was signed in on this tab. */
    view.innerHTML = authCard(`
      <h1 class="page-title">Choose a new password</h1>
      <p class="muted" id="reset-who">Set a new password for your account.</p>
      <form id="reset-form" novalidate>
        <label class="field"><span>New password</span>
          <input type="password" name="p1" autocomplete="new-password" placeholder="At least ${AuthKit.MIN} characters" required></label>
        <label class="field"><span>Confirm new password</span>
          <input type="password" name="p2" autocomplete="new-password" placeholder="Repeat it" required></label>
        <label class="ak-check"><input type="checkbox" name="others" checked>
          <span>Sign me out on every other device — recommended if you think someone else knew your password.</span></label>
        <p class="form-error" id="reset-error" role="alert" hidden></p>
        <button class="btn btn-gold btn-block" type="submit">Set new password</button>
      </form>`);
    FX.viewIn(view);
    const form = view.querySelector('#reset-form');
    Backend.currentUser().then(u => {
      const el = view.querySelector('#reset-who');
      if (u?.email && el) el.innerHTML = `Set a new password for <strong>${esc(u.email)}</strong>.`;
      form._hints = { email: u?.email || '', name: u?.name || '' };
    }).catch(() => {});
    AuthKit.wirePassword(form.p1, { meter: true, hints: () => form._hints || {} });
    AuthKit.wirePassword(form.p2);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const f = new FormData(form), errBox = view.querySelector('#reset-error');
      errBox.hidden = true;
      const r = AuthKit.strength(f.get('p1'), form._hints || {});
      if (!r.ok) { errBox.textContent = r.problems[0]; errBox.hidden = false; form.p1.focus(); return; }
      if (f.get('p1') !== f.get('p2')) { errBox.textContent = 'The two passwords do not match.'; errBox.hidden = false; form.p2.focus(); return; }
      const btn = form.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Saving…';
      try {
        await Backend.updatePassword(f.get('p1'));
        let others = false;
        if (f.get('others')) { try { await Backend.signOutOthers(); others = true; } catch { /* the password is changed either way */ } }
        invalidateUser();
        view.querySelector('.auth-card').innerHTML = `
          <div class="verify-card" id="reset-done">
            <div class="verify-icon">🔐</div>
            <h1 class="page-title">Password updated</h1>
            <p class="muted">You're signed in with your new password.${others ? ' Every other device has been signed out.' : ''}</p>
            <a class="btn btn-gold btn-block" href="#/dashboard">Go to my dashboard</a>
          </div>`;
      } catch (err) {
        const kind = showAuthError(errBox, err);
        btn.disabled = false; btn.textContent = 'Set new password';
        if (kind === 'expired') errBox.insertAdjacentHTML('beforeend', ' <a href="#/auth/forgot" id="reset-again">Request a new link</a>');
      }
    });
  }

  function renderApprovalGate(user) {
    renderNav(null);
    const denied = user.status === 'denied';
    view.innerHTML = `
      <section class="page narrow auth-page" data-animate>
        <div class="auth-card verify-card">
          <div class="verify-icon">${denied ? '⛔' : '⏳'}</div>
          <h1 class="page-title">${denied ? 'Access denied' : 'Awaiting approval'}</h1>
          <p class="muted">${denied
            ? 'Your account has not been approved for this platform. If you believe this is a mistake, contact the site owner.'
            : 'Your account is created — the site owner reviews every new registration. You\'ll have full access as soon as they approve you.'}</p>
          <button class="btn btn-ghost btn-block" id="gate-signout">Sign out</button>
        </div>
      </section>`;
    FX.viewIn(view);
    view.querySelector('#gate-signout').addEventListener('click', async () => { await Backend.signOut(); try { Course.bust(); } catch {} location.hash = '#/'; });
  }

  async function renderAuth(startMode) {
    if (await Backend.currentUser()) { location.hash = '#/dashboard'; return; }
    let mode = startMode === 'forgot' ? 'forgot' : 'signin';
    /* What the candidate typed follows them between the three forms, so
       "Forgot password?" never asks for an email they just entered. */
    const typed = { email: '', name: '', position: '', course: '' };
    let regOpen = true;
    try { regOpen = await Backend.getRegistrationOpen(); } catch { regOpen = true; }
    /* Which exams are open. With one, the picker draws nothing and the
       sign-up form is exactly what it was — the whole point of asking
       Course rather than hard-coding a list of courses here. */
    try { await Course.load(); } catch { /* the form still works without it */ }
    /* Empty today, and that is the intended answer: one exam is not a
       choice, so the sign-up form is untouched until a second one opens. */
    const coursePick = Course.picker('', 'course');
    const posOptions = list => (list || []).map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
    const go = m => { mode = m; paint(); FX.viewIn(view); };
    const emailField = (label = 'Email address') => `
      <label class="field"><span>${label}</span>
        <input type="email" name="email" autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false"
          placeholder="you@example.com" value="${esc(typed.email)}" required></label>
      <p class="ak-hint" id="email-hint" hidden></p>`;
    /* "gmial.com" is a sign-up that never receives its confirmation, and
       a support message three days later. One tap fixes it. */
    function wireEmailHint(form) {
      const input = form.email, hint = form.querySelector('#email-hint');
      if (!input || !hint) return;
      const check = () => {
        const s = AuthKit.suggestEmail(input.value);
        hint.hidden = !s;
        if (s) hint.innerHTML = `Did you mean <button type="button" id="email-fix">${esc(s)}</button>?`;
      };
      input.addEventListener('blur', check);
      input.addEventListener('input', () => { typed.email = input.value.trim(); if (!hint.hidden) check(); });
      hint.addEventListener('click', e => { if (!e.target.closest('#email-fix')) return;
        input.value = e.target.textContent; typed.email = input.value; hint.hidden = true; input.focus(); });
    }

    function paint() {
      if (mode === 'signup' && !regOpen) {
        view.innerHTML = `
          <section class="page narrow auth-page" data-animate>
            <div class="auth-card verify-card">
              <div class="verify-icon">🚪</div>
              <h1 class="page-title">Registrations are closed</h1>
              <p class="muted">New accounts are currently by invitation from the site owner. If you've been invited, ask them to open registration for you.</p>
              <button class="btn btn-gold btn-block" id="reg-back">Back to sign in</button>
            </div>
          </section>`;
        view.querySelector('#reg-back').addEventListener('click', () => go('signin'));
        return;
      }
      if (mode === 'forgot') { paintForgot(); return; }
      const signup = mode === 'signup';
      view.innerHTML = authCard(`
            <h1 class="page-title">${signup ? 'Create your profile' : 'Welcome back'}</h1>
            <p class="muted">${signup ? 'Your progress, streaks and analytics live in this profile.' : 'Sign in to continue your preparation.'}
              ${Backend.mode === 'local' ? '<br><span class="tiny">This deployment stores accounts in this browser.</span>' : ''}</p>
            <form id="auth-form" novalidate>
              ${signup ? `
                <label class="field"><span>Full name</span>
                  <input type="text" name="name" autocomplete="name" placeholder="Dr. Nimali Perera" value="${esc(typed.name)}" required></label>
                ${/* THE COURSE IS ASKED BEFORE THE GRADE, because the grade
                      depends on it: a final MBBS candidate is a student, not
                      a registrar, and the list below is the chosen course's
                      own. Asking in the other order would offer somebody two
                      postgraduate grades and then let them say they are an
                      undergraduate. */''}
                ${coursePick ? `
                <div class="field" id="auth-course">
                  <span>What are you preparing for?</span>
                  ${coursePick}
                  <p class="tiny muted">You can change this later in your profile.</p>
                </div>` : ''}
                <label class="field"><span>Your position</span>
                  ${/* Until a course is chosen there is no true answer, so
                        the list is not guessed. Showing the first course's
                        grades to somebody who has not picked a course is
                        how a final MBBS student ends up a registrar. */''}
                  <select name="position" id="auth-position"${coursePick ? ' disabled' : ''}>
                    ${coursePick ? '<option value="">Choose your course first</option>' : posOptions(Course.positions())}
                  </select></label>` : ''}
              ${emailField()}
              <label class="field">
                <span class="ak-row">Password${signup ? '' : ' <a href="#" id="auth-forgot">Forgot password?</a>'}</span>
                <input type="password" name="password" autocomplete="${signup ? 'new-password' : 'current-password'}"
                  placeholder="${signup ? `At least ${AuthKit.MIN} characters` : '••••••••'}" required></label>
              <p class="form-error" id="auth-error" role="alert" hidden></p>
              <div class="ak-err-actions" id="auth-error-actions" hidden></div>
              <button class="btn btn-gold btn-block" type="submit">${signup ? 'Create account' : 'Sign in'}</button>
              ${signup ? '<p class="tiny muted">We\'ll email you a link to confirm your address.</p>' : ''}
            </form>
            <p class="auth-swap">${signup
              ? `Already registered? <a href="#" id="auth-toggle">Sign in</a>`
              : `New here? <a href="#" id="auth-toggle">Create an account</a>`}</p>`);
      const form = document.getElementById('auth-form');
      document.getElementById('auth-toggle').addEventListener('click', e => { e.preventDefault(); go(signup ? 'signin' : 'signup'); });
      document.getElementById('auth-forgot')?.addEventListener('click', e => { e.preventDefault(); go('forgot'); });
      wireEmailHint(form);
      /* Not form.name: on a form that has no input called "name", that is
         the form's own name attribute, a string. */
      const nameInput = form.querySelector('input[name=name]');
      nameInput?.addEventListener('input', () => { typed.name = nameInput.value; });
      AuthKit.wirePassword(form.password, { meter: signup,
        hints: () => ({ email: form.email.value, name: nameInput ? nameInput.value : '' }) });
      const courseHost = document.getElementById('auth-course');
      Course.wirePicker(courseHost);
      /* The grade list belongs to the course, so it follows the radio. */
      courseHost?.addEventListener('change', e => {
        const r = e.target.closest('input[type=radio]'); if (!r) return;
        const sel = document.getElementById('auth-position');
        if (sel) { sel.innerHTML = posOptions(Course.positionsFor(r.value)); sel.disabled = false; }
      });
      form.addEventListener('submit', async e => {
        e.preventDefault();
        const f = new FormData(form), errBox = document.getElementById('auth-error');
        const actions = document.getElementById('auth-error-actions');
        errBox.hidden = true; actions.hidden = true; actions.innerHTML = '';
        const email = String(f.get('email') || '').trim(); typed.email = email;
        const fail = (msg, field) => { errBox.textContent = msg; errBox.hidden = false; field?.focus(); FX.shake(errBox.closest('.auth-card')); };
        if (signup && String(f.get('name') || '').trim().length < 2) return fail('Please enter your full name.', nameInput);
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('That doesn\'t look like a valid email address.', form.email);
        if (signup) {
          const r = AuthKit.strength(f.get('password'), { email, name: f.get('name') });
          if (!r.ok) return fail(r.problems[0], form.password);
        } else if (!f.get('password')) return fail('Please enter your password.', form.password);
        const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
        const label = btn.textContent; btn.textContent = signup ? 'Creating your account…' : 'Signing in…';
        try {
          if (signup) {
            const { needsConfirmation } = await Backend.signUp({ name: f.get('name'), email, password: f.get('password'), position: f.get('position') });
            /* REMEMBERED, NOT WRITTEN YET. On a cloud deployment sign-up
               ends with a verification email and no session, so there is
               nobody to enrol — the enrolment is a row owned by a user
               that does not exist to the database yet. The choice is kept
               and claimed on the first real sign-in, or when the
               confirmation link signs them in (renderEmailConfirmed). */
            Course.remember(f.get('course'));
            if (needsConfirmation) { showVerifyNotice(email); return; }
            await Course.claimPending();
            location.hash = '#/dashboard';
          } else {
            await Backend.signIn(email, f.get('password'));
            Course.bust();
            await Course.load();
            await Course.claimPending();
            location.hash = '#/dashboard';
          }
        } catch (err) {
          const kind = showAuthError(errBox, err);
          btn.disabled = false; btn.textContent = label;
          FX.shake(errBox.closest('.auth-card'));
          /* A failure that has a next step offers it, right there. */
          if (kind === 'unconfirmed') {
            actions.innerHTML = '<button type="button" class="btn btn-ghost btn-sm" id="auth-resend">Resend verification email</button>';
          } else if (kind === 'credentials' || kind === 'exists') {
            actions.innerHTML = `<button type="button" class="btn btn-ghost btn-sm" id="auth-reset">Reset my password</button>${kind === 'exists'
              ? '<button type="button" class="btn btn-ghost btn-sm" id="auth-to-signin">Sign in instead</button>' : ''}`;
          }
          actions.hidden = !actions.innerHTML;
        }
      });
      document.getElementById('auth-error-actions').addEventListener('click', async e => {
        if (e.target.closest('#auth-reset')) { go('forgot'); return; }
        if (e.target.closest('#auth-to-signin')) { go('signin'); return; }
        const b = e.target.closest('#auth-resend'); if (!b) return;
        const errBox = document.getElementById('auth-error');
        b.disabled = true;
        try {
          await Backend.resendVerification(typed.email);
          errBox.textContent = `We've sent a new confirmation link to ${typed.email}. Open it, then sign in.`;
          AuthKit.cooldown(b, 60);
        } catch (err) { showAuthError(errBox, err); b.disabled = false; }
      });
    }

    function paintForgot() {
      view.innerHTML = authCard(`
              <h1 class="page-title">Reset your password</h1>
              <p class="muted">Enter your account email — we'll send you a secure link to set a new password.</p>
              <form id="forgot-form" novalidate>
                ${emailField()}
                <p class="form-error" id="forgot-error" role="alert" hidden></p>
                <button class="btn btn-gold btn-block" type="submit">Send reset link</button>
              </form>
              <p class="auth-swap"><a href="#" id="forgot-back">← Back to sign in</a></p>`);
      const form = view.querySelector('#forgot-form');
      wireEmailHint(form);
      view.querySelector('#forgot-back').addEventListener('click', e => { e.preventDefault(); go('signin'); });
      form.addEventListener('submit', async e => {
        e.preventDefault();
        const errBox = view.querySelector('#forgot-error');
        const email = String(new FormData(form).get('email') || '').trim(); typed.email = email;
        errBox.hidden = true;
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { showAuthError(errBox, 'invalid email'); form.email.focus(); return; }
        const btn = form.querySelector('button'); btn.disabled = true; btn.textContent = 'Sending…';
        try {
          await Backend.requestPasswordReset(email);
          showSent(email);
        } catch (err) { showAuthError(errBox, err); btn.disabled = false; btn.textContent = 'Send reset link'; }
      });
    }

    /* "Check your inbox" — said the same whether or not the address has an
       account. Saying "no account found" here would tell anybody who types
       an address whether that doctor is a member. */
    function showSent(email) {
      view.querySelector('.auth-card').innerHTML = `
        <div class="verify-card" id="forgot-sent">
          <div class="verify-icon">📮</div>
          <h1 class="page-title">Check your inbox</h1>
          <p class="muted">If an account exists for <strong>${esc(email)}</strong>, a password-reset link is on its way.
            It works once and expires after an hour.</p>
          <p class="tiny muted">The link can take a minute — check spam and promotions too.</p>
          <div class="ak-actions">
            ${inboxButton(email)}
            <button class="btn btn-ghost btn-block" id="forgot-resend">Send it again</button>
            <p class="form-error" id="forgot-resend-error" role="alert" hidden></p>
            <button class="btn btn-ghost btn-block" id="forgot-other">Use a different email</button>
          </div>
          <p class="auth-swap"><a href="#" id="forgot-back">← Back to sign in</a></p>
        </div>`;
      const again = view.querySelector('#forgot-resend');
      AuthKit.cooldown(again, 60);
      again.addEventListener('click', async () => {
        const errBox = view.querySelector('#forgot-resend-error'); errBox.hidden = true;
        again.disabled = true;
        try { await Backend.requestPasswordReset(email); AuthKit.cooldown(again, 60); }
        catch (err) { showAuthError(errBox, err); again.disabled = false; }
      });
      view.querySelector('#forgot-other').addEventListener('click', () => { typed.email = ''; go('forgot'); });
      view.querySelector('#forgot-back').addEventListener('click', e => { e.preventDefault(); go('signin'); });
    }

    function showVerifyNotice(email) {
      view.innerHTML = `
        <section class="page narrow auth-page" data-animate>
          <div class="auth-card verify-card" id="verify-notice">
            <div class="verify-icon">✉️</div>
            <h1 class="page-title">Confirm your email</h1>
            <p class="muted">We've sent a confirmation link to <strong>${esc(email)}</strong>.
               Open it on any device to activate your account.</p>
            <p class="tiny muted">Can't find it? Check spam and promotions. It can take a minute to arrive.
               If you already have an account with this address, no new email will come — sign in or reset your password instead.</p>
            <div class="ak-actions">
              ${inboxButton(email)}
              <button class="btn btn-ghost btn-block" id="verify-resend">Resend email</button>
              <p class="form-error" id="verify-error" role="alert" hidden></p>
              <button class="btn btn-ghost btn-block" id="verify-change">Wrong address? Change it</button>
            </div>
            <p class="auth-swap"><a href="#" id="verify-back">Back to sign in</a></p>
          </div>
        </section>`;
      const again = view.querySelector('#verify-resend');
      AuthKit.cooldown(again, 60);        // one has just been sent
      again.addEventListener('click', async () => {
        const errBox = view.querySelector('#verify-error'); errBox.hidden = true;
        again.disabled = true;
        try { await Backend.resendVerification(email); AuthKit.cooldown(again, 60); }
        catch (err) { showAuthError(errBox, err); again.disabled = false; }
      });
      view.querySelector('#verify-change').addEventListener('click', () => go('signup'));
      view.querySelector('#verify-back').addEventListener('click', e => { e.preventDefault(); go('signin'); });
      FX.viewIn(view);
    }
    paint();
  }

  /* ================= dashboard ================= */

  /* WHAT WAS LEFT HALF DONE. The newest saved sitting of a paper this
     candidate can still see on this course: a half-finished set from
     another course, or from a paper since taken away, is not an invitation.
     The key is paperId:kind:mode, with :fresh for an unseen-only run. */
  async function unfinishedSet() {
    try {
      const [list, papers] = await Promise.all([Backend.listSessions(), Data.myPapers(true)]);
      const open = list
        .map(s => ({ at: +new Date(s.updated || 0), st: s.state || {}, m: /^(.+):(SBA|EMQ|TF):(exam|study)(:fresh)?$/.exec(s.key) }))
        .filter(s => s.m && (s.st.answered || 0) > 0 && s.st.answered < s.st.total)
        .sort((a, b) => b.at - a.at);
      for (const s of open) {
        const paper = papers.find(p => p.id === s.m[1]);
        if (paper) return { title: paper.title, answered: s.st.answered, total: s.st.total, kind: kindLabel(s.m[2]), mode: s.m[3],
          href: `#/quiz/${encodeURIComponent(paper.id)}/${s.m[2]}/${s.m[3]}${s.m[4] ? '/fresh' : ''}` };
      }
    } catch { /* the page has another invitation */ }
    return null;
  }

  async function renderDashboard(user) {
    await Data.loadSyllabus();
    const [progress, resume, reviewDue] = await Promise.all([
      Backend.getProgress(), unfinishedSet(), ReviewQueue.dueItems().catch(() => [])]);
    let publishedCount = 0;
    try { publishedCount = (await Data.myPapers()).length; } catch { /* decorative */ }
    let writing = null;
    try { if (typeof Essay !== 'undefined' && Essay.writingSummary) { const fb = (await Backend.listEssayFeedback()) || []; if (fb.length) writing = Essay.writingSummary(fb); } } catch { /* optional */ }
    const ready = Progression.readiness(progress, publishedCount);
    const stats = Progression.summarise(progress);
    const series = Progression.scoreSeries(progress);
    const cats = Progression.categoryAccuracy(progress);
    const tier = stats.tier;
    const { days } = examCountdown();
    const pct = resume ? Math.round((resume.answered / resume.total) * 100) : 0;
    const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

    const tile = (icon, tone, id, label) => `
      <div class="stat-tile">${Icon.tile(icon, tone)}
        <div><strong id="${id}">0</strong><span>${label}</span></div></div>`;
    /* A heading that says what the chart shows, not only what it is. */
    const trendTitle = series.length < 6 || !ready ? 'Your scores'
      : ready.trend > 0.5 ? 'Your scores are rising' : ready.trend < -0.5 ? 'Your scores have dipped' : 'Your scores are steady';

    view.innerHTML = `
      <section class="page page-wide dash">
        <header class="dash-head" data-animate>
          <div>
            <h1 class="page-title">${greeting()}, ${esc(firstName(user.name))}</h1>
            <p class="muted">${today} · ${esc(user.position || 'Registrar')}</p>
          </div>
          <form class="dash-search" id="dash-search" role="search">
            ${Icon.svg('search')}
            <input type="search" name="q" placeholder="Search topics and papers" aria-label="Search topics and papers" autocomplete="off">
          </form>
        </header>

        <div class="dash-hero" data-animate>
          <div class="dash-hero-say">
            ${resume ? `
              <h2>Carry on with ${esc(resume.title)}</h2>
              <div class="hero-bar"><span style="width:${pct}%"></span></div>
              <p>${resume.answered} of ${resume.total} questions done, ${resume.kind} in ${resume.mode} mode</p>
              <a class="btn btn-white" id="dash-resume" href="${resume.href}">Resume</a>` : `
              <h2>${stats.setsCompleted ? 'Ready for your next set?' : 'Start with your first paper'}</h2>
              <p>${stats.setsCompleted ? 'Pick a topic you have not tried, or go back to one that needs work.'
                : 'Study mode explains every answer the moment you choose. Exam mode times you like the real paper.'}</p>
              <a class="btn btn-white" href="#/library">Choose a paper</a>`}
          </div>
          <div class="dash-exam">
            <strong id="exam-days" ${days < 0 ? 'hidden' : ''}>0</strong><span id="exam-words">${examWords(days)}</span>
            <label>Exam date<input type="date" id="dash-exam-date" value="${getExamDate()}"></label>
          </div>
        </div>

        <div class="stat-row" data-animate>
          ${tile('check', 'violet', 'st-sets', stats.setsCompleted === 1 ? 'Set completed' : 'Sets completed')}
          ${tile('help', 'blue', 'st-q', 'Questions answered')}
          ${tile('target', 'green', 'st-acc', 'Accuracy so far')}
          ${tile('flame', 'orange', 'st-streak', stats.streak === 1 ? 'Day in a row' : 'Days in a row')}
        </div>

        <div class="dash-cols">
          <div class="dash-main">
            <div class="card dc-trend" data-animate>
              <h2 class="card-title">${trendTitle}</h2>
              <div class="chart-host" id="chart-trend"></div>
            </div>
            <div class="card dc-recent" data-animate><h2 class="card-title">Recent sets</h2><div id="recent-list"></div></div>
            <div class="card dc-cats" data-animate>
              <h2 class="card-title">Accuracy by subject</h2>
              ${cats.length ? cats.slice(0, 6).map(c => `
                <div class="readiness-part">
                  <span class="readiness-label">${esc(c.label)} <small>${c.correct} of ${c.total}</small></span><span class="readiness-val">${c.percent}%</span>
                  <div class="readiness-bar has-pass"><span style="width:${c.percent}%"></span></div>
                </div>`).join('') + '<p class="cx-key"><span><i class="is-tick"></i>Pass mark, 70%</span></p>' : '<p class="muted">Appears once you finish a set.</p>'}
            </div>
          </div>
          <div class="dash-rail">
            <div class="card dc-ready" data-animate>
              <h2 class="card-title">Exam readiness</h2>
              ${ready ? `
                <div class="readiness-body">
                  <div id="ring-ready"></div>
                  <p class="readiness-say">${readinessAdvice(ready)}</p>
                </div>
                <div class="readiness-parts">
                  ${[['Recent accuracy', ready.accuracy], ['Syllabus covered', ready.coverage], ['Regular practice, 14 days', ready.consistency]].map(([label, v]) => `
                    <div class="readiness-part">
                      <span class="readiness-label">${label}</span><span class="readiness-val">${v}%</span>
                      <div class="readiness-bar"><span style="width:${v}%"></span></div>
                    </div>`).join('')}
                </div>` : `<p class="muted">Complete a few sets and your readiness estimate appears here.</p>`}
            </div>
            <div class="card dc-review review-card ${reviewDue.length ? 'is-due' : ''}" data-animate>
              ${reviewDue.length ? `
                <h2 class="card-title">${reviewDue.length} question${reviewDue.length > 1 ? 's' : ''} to review</h2>
                <p>You got these wrong before. They are back on their date, while they are still fresh.</p>
                <a class="btn btn-gold" href="#/review">Review now</a>` : `
                <h2 class="card-title">Nothing to review</h2>
                <p class="muted">A question you get wrong comes back here, tomorrow first and then at growing intervals.</p>`}
            </div>
            <div class="card dc-tier level-banner" data-animate>
              ${Icon.tile('star', 'orange')}
              <div class="level-info">
                <p class="level-name">${tier.title} tier <span><b id="xp-count">0</b> XP</span></p>
                <div class="readiness-bar"><span id="level-fill"></span></div>
                <p class="level-next muted">${tier.next ? `${tier.xpForNext} XP to ${tier.next.title}` : 'Top tier reached.'}</p>
              </div>
            </div>
            ${writing ? `
            <div class="card dc-write" data-animate>
              <h2 class="card-title">Essay writing</h2>
              <p class="muted"><strong class="dc-big">${writing.avg != null ? writing.avg + '%' : '—'}</strong> average over ${writing.count} marked${writing.trend > 1 ? ', and rising' : writing.trend < -1 ? ', and slipping lately' : ''}.</p>
              <p class="muted">${writing.top ? `Most often flagged: <strong>${esc(writing.top.label)}</strong> (${writing.top.count} times).` : 'Upload marked essays to see your writing patterns.'}</p>
              <a class="link" href="#/library/essay/writing">Open the writing lab</a>
            </div>` : ''}
          </div>
        </div>

        <div id="dash-days"></div>
        <div id="dash-mocks"></div>
        <div id="dash-osce"></div>
      </section>`;

    FX.countUp(document.getElementById('xp-count'), stats.xp);
    FX.countUp(document.getElementById('st-sets'), stats.setsCompleted);
    FX.countUp(document.getElementById('st-q'), stats.questionsAnswered);
    FX.countUp(document.getElementById('st-streak'), stats.streak);
    if (stats.accuracy == null) document.getElementById('st-acc').textContent = '—';
    else FX.countUp(document.getElementById('st-acc'), stats.accuracy, '%');
    paintDays(document.getElementById('exam-days'), days);
    FX.fillBar(document.getElementById('level-fill'), tier.progress);
    if (ready) Charts.ring(document.getElementById('ring-ready'), ready.score, 'Ready');
    Charts.timeline(document.getElementById('chart-trend'), Progression.scoreSeries(progress, 500).map(p => ({
      date: p.date, percent: p.percent, title: p.title || 'Untitled paper', note: kindLabel(p.mode), href: p.id ? '#/results/' + p.id : '' })),
      { noun: 'set', empty: 'Finish two sets and your scores appear here.' });
    wireExamDate(document.getElementById('dash-exam-date'), document.getElementById('exam-days'), document.getElementById('exam-words'));
    document.getElementById('dash-search').addEventListener('submit', e => {
      e.preventDefault();
      librarySearch = e.target.q.value.trim();
      location.hash = '#/library';
    });

    /* OSCE, mocks and the calendar are painted after the dashboard is already
       up: a slow read must never hold back the page. Each is absent until
       there is something to draw, so none is ever an empty box. */
    const osceRows = (async () => { try { return typeof OSCE === 'undefined' ? [] : (await OSCE.progress()) || []; } catch { return []; } })();
    const mockRows = (async () => { try { return ((await Backend.listMockResults()) || []).filter(m => m.percent != null); } catch { return []; } })();
    osceRows.then(rows => { try { renderOsceProgress(document.getElementById('dash-osce'), rows); } catch (e) { console.warn('OSCE progress', e); } });
    mockRows.then(rows => { try { renderMockProgress(document.getElementById('dash-mocks'), rows.filter(m => !m.custom)); } catch (e) { console.warn('mock progress', e); } });
    Promise.all([osceRows, mockRows]).then(([os, mk]) => {
      try { renderPracticeDays(document.getElementById('dash-days'), progress.attempts || [], mk, os); } catch (e) { console.warn('calendar', e); }
    });

    const recent = (progress.attempts || []).slice(0, 6);
    document.getElementById('recent-list').innerHTML = recent.length ? `
      <div class="table-scroll"><table class="table recent-table">
        <thead><tr><th>Paper</th><th>Type</th><th>Mode</th><th>Score</th><th>Correct</th><th>Date</th></tr></thead>
        <tbody>${recent.map(a => `
          <tr>
            <td><a class="rt-name" href="#/results/${a.id}">${esc(a.paperTitle || 'Untitled paper')}</a></td>
            <td><span class="chip chip-${a.kind.toLowerCase()}">${kindLabel(a.kind)}</span></td>
            <td class="muted">${a.studyMode ? 'Study' : 'Exam'}</td>
            <td>${scorePill(a.percent)}</td>
            <td class="muted">${a.maxMarks != null ? `${a.marks} of ${a.maxMarks} marks` : `${a.correct} of ${a.total}`}</td>
            <td class="muted">${new Date(a.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</td>
          </tr>`).join('')}</tbody>
      </table></div>` :
      `<p class="muted">No sets yet. <a class="link" href="#/library">Open Theory</a> and begin.</p>`;
  }

  /* The pass line on this site is 70; under it is "not yet", not a failure. */
  const scorePill = pc => `<span class="score-pill ${pc >= 70 ? 'is-pass' : 'is-under'}">${pc}%</span>`;

  /* One sentence, about the part of the estimate with the most to gain. */
  function readinessAdvice(r) {
    const gaps = [[(100 - r.accuracy) * .55, 'Go back over the topics you score lowest in.'],
      [(100 - r.coverage) * .25, 'Try papers on topics you have not opened yet.'],
      [(100 - r.consistency) * .20, 'A short set most days helps more than one long one.']];
    return r.score >= 85 ? 'You are in good shape. Keep the rhythm going.' : gaps.sort((a, b) => b[0] - a[0])[0][1];
  }

  function greeting() { const h = new Date().getHours(); return h < 5 ? 'Night shift' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
  function firstName(name) {
    const parts = String(name).split(/\s+/).filter(w => !/^(dr|prof|mr|mrs|ms|miss)\.?$/i.test(w));
    return parts[0] || name;
  }

  /* ================= library (collapsible + search) ================= */

  const CAT_META = {
    obstetrics:  { letter: 'O', grad: 'linear-gradient(135deg,#6d3bea,#4b3fd6)' },
    gynaecology: { letter: 'G', grad: 'linear-gradient(135deg,#b0348c,#8a2aa0)' },
    governance:  { letter: 'C', grad: 'linear-gradient(135deg,#b4500b,#97420a)' },
    tog:         { letter: 'T', grad: 'linear-gradient(135deg,#2350c8,#1a6fa8)' }
  };
  function catMeta(id) { return CAT_META[id] || { letter: (id || '?')[0].toUpperCase(), grad: 'var(--grad)' }; }

  // Library is a HUB: Question bank + Essay + (Flashcards, My mistakes when
  // enabled) share a sub-nav. This shell renders that bar around any inner
  // library page; Essay.js reaches it via window.__aureumLibraryShell.
  function librarySubnav(active, user) {
    const u = user || window.__aureumUser;
    const cpdOn = u && (devOnly(u) || (isPaid(u) && u.featureFlags?.cpd && u.prefs?.cpd));
    const simOn = u && (devOnly(u) || (isPaid(u) && u.featureFlags?.simulator && u.prefs?.simulator));
    const tab = (id, href, label) => `<a class="lib-tab ${active === id ? 'active' : ''}" href="${href}">${label}</a>`;
    return `<div class="lib-subnav" data-animate>
      ${tab('bank', '#/library', 'Question bank')}
      ${simOn ? tab('sim', '#/simulator', 'Simulator') : ''}
      ${tab('essay', '#/library/essay', 'Essay')}
      ${tab('notes', '#/library/notes', 'Notes')}
      ${cpdOn ? tab('cpd', '#/library/cpd', 'CPD') : ''}
      ${/* Flashcards left this row in v134 and became a tab of its own —
            see the nav. The decks built from a candidate's OWN mistakes
            stay here, under My mistakes, because they are part of working
            through a paper and not part of the revision deck library. */''}
      ${simOn ? tab('mistakes', '#/mistakes', 'My mistakes') : ''}
    </div>`;
  }
  function libraryShell(active, inner, user) {
    return `<section class="page">${librarySubnav(active, user)}${inner}</section>`;
  }
  window.__aureumLibraryShell = (active, inner) => libraryShell(active, inner);
  // the bare sub-nav, for pages that build their own <section>
  window.__aureumSubnav = (active, user) => librarySubnav(active, user);

  /* WHICH SUBJECT THE BANK IS SHOWING. Kept outside the render so choosing
     one and opening a paper does not throw the choice away on the way back.
     Empty means all of them, which is what a one-subject course always
     gets — subjectBar() draws nothing when there is nothing to choose
     between, and one chip is furniture. */
  let librarySubject = '';
  /* WHETHER THE EARLIER EDITIONS ARE SHOWING. Off by default, and
     deliberately not a tab: a candidate should not have to decide which
     generation of the content to trust. It is a link for the few who want
     the extra volume while a topic is being re-made. */
  let libraryEarlier = false;
  /* What was typed into the dashboard's search box, handed over once. */
  let librarySearch = '';
  async function renderLibrary(user) {
    window.__aureumUser = user;
    /* myPapers, not publishedPapers: the bank a candidate browses is their
       own course's, newest edition per topic, nothing archived. The
       console still lists everything — see Data.myPapers. */
    const [syllabus, allPapers, progress, earlierExist] = await Promise.all([
      Data.loadSyllabus(), Data.myPapers(libraryEarlier), Backend.getProgress(),
      Data.hasEarlierPapers ? Data.hasEarlierPapers().catch(() => false) : Promise.resolve(false)]);
    /* A FINAL MBBS BANK IS FIVE BANKS. Obstetrics, medicine, surgery and
       the rest all belong to one course, and a candidate revising O&G has
       no use for the other four in the same list. Untagged content is still
       SHOWN — unfiled is not irrelevant, and hiding a paper whose subject
       somebody forgot would lose it from its own author's bank. */
    try { await Course.load(); } catch {}
    const subjectBar = (typeof Course !== 'undefined' && Course.subjectBar) ? Course.subjectBar(librarySubject) : '';
    const papers = subjectBar ? allPapers.filter(p => Course.fitsSubject(p, librarySubject)) : allPapers;
    const pStats = Progression.paperStats(progress);
    /* Named in the empty states, because "no syllabus yet" is only useful
       when it says whose. */
    let hereName = 'this course';
    try { await Course.load(); hereName = Course.current()?.short || hereName; } catch {}
    const isDev = devOnly(user);

    const byTopic = {};
    for (const p of papers) (byTopic[p.topicId] || (byTopic[p.topicId] = [])).push(p);

    // per-category tallies
    const cats = syllabus.categories.map(cat => {
      let paperN = 0, topicN = 0;
      cat.sections.forEach(s => s.topics.forEach(t => { const n = byTopic[t.id]?.length || 0; if (n) { paperN += n; topicN += 1; } }));
      return { cat, paperN, topicN };
    });
    const liveCats = cats.filter(c => c.paperN > 0);
    const placed = new Set(syllabus.categories.flatMap(c => c.sections.flatMap(x => x.topics.map(t => t.id))));
    const adrift = isDev ? papers.filter(p => !placed.has(p.topicId)) : [];

    view.innerHTML = `
      <section class="page">
        ${librarySubnav('bank', user)}
        <header class="page-head" data-animate>
          <h1 class="page-title">Choose a paper</h1>
          <p class="muted">Open a subject, or search for a topic. SBA is single best answer, EMQ is extended
            matching and T/F is true or false.</p>
        </header>

        ${subjectBar}
        ${/* Said only when there IS something older. A permanent link to
              nothing is furniture, and this one disappears for good the
              day the last topic is re-made. */''}
        ${earlierExist ? `<p class="lib-earlier muted tiny" data-animate>
          ${libraryEarlier
            ? `Showing earlier editions as well. <button class="link-btn" id="lib-earlier">Show only the newest</button>`
            : `Some topics have been re-written. You are seeing the newest of each.
               <button class="link-btn" id="lib-earlier">Also show the earlier questions</button>`}
        </p>` : ''}

        <div class="lib-search" data-animate>
          <span class="lib-search-ico">${Icon.svg('search')}</span>
          <input type="search" id="lib-search" placeholder="Search topics and papers" aria-label="Search topics and papers" autocomplete="off">
        </div>

        ${(() => { const pb = Data.papersProblem?.(); return pb ? `
        <div class="bank-alert" data-animate role="alert">
          <span class="bank-alert-ico">${Icon.svg('warn')}</span>
          <div class="bank-alert-body">
            <strong>The question bank did not load properly.</strong>
            <p>${esc(pb.message)}</p>
            <p class="muted tiny">Papers are stored in the database, not on this device — a failed read cannot delete them.
              Reload the bank to try again.</p>
          </div>
          <button class="btn btn-gold btn-sm" id="bank-reload">↻ Reload the bank</button>
        </div>` : ''; })()}

        <div class="lib-filters" id="lib-filters" data-animate>
          <button class="filter-chip active" data-filter="all">All <span>${papers.length}</span></button>
          ${liveCats.map(({ cat, paperN }) => `
            <button class="filter-chip" data-filter="${cat.id}">
              <i class="fc-dot" style="background:${catMeta(cat.id).grad}"></i>${esc(cat.title)} <span>${paperN}</span>
            </button>`).join('')}
        </div>

        <div id="lib-results" class="lib-results" hidden></div>

        <div id="lib-tree">
          ${/* A BLANK PAGE IS NOT AN ANSWER. Since v119 the syllabus belongs
                to the course, so a course nobody has written one for has no
                categories to draw — and a question bank showing a search box
                over nothing looks broken rather than new. Both empty states
                say which one they are, and name the course. */''}
          ${!cats.length ? `
            <div class="card lib-nosyl" data-animate>
              <h3 class="card-title">No syllabus for ${esc(hereName)} yet</h3>
              <p class="muted">A paper is filed under a topic, so this course needs its curriculum before
                anything can appear here. Nothing is missing and nothing has been lost — this course has
                simply not been built yet.</p>
              ${isDev ? `<p class="muted tiny">Build it in <a href="#/dev/papers">Developer → SBA/EMQ importer → Manage curriculum</a>,
                 choosing this course at the top.</p>`
                : `<p class="muted tiny">If you expected content here, the course you are on may not be the one
                   you meant — you can change it in <a href="#/profile">your profile</a>.</p>`}
            </div>` : !liveCats.length ? `
            <div class="card lib-nosyl" data-animate>
              <h3 class="card-title">No papers published for ${esc(hereName)} yet</h3>
              <p class="muted">The curriculum is here — ${cats.length} categor${cats.length === 1 ? 'y' : 'ies'} —
                but no paper has been filed under any of its topics.</p>
            </div>` : ''}
          ${liveCats.map(({ cat, paperN, topicN }) => chapterCard(cat, paperN, topicN, byTopic, pStats)).join('')}
          ${/* Counted in "All", drawn nowhere: a paper filed under a topic this
                syllabus does not have. Only the developer can put that right,
                so only the developer is shown it. */''}
          ${isDev && cats.length && adrift.length ? `
            <details class="card lib-adrift"><summary><span class="cs-title"><strong>${adrift.length} paper${adrift.length === 1 ? '' : 's'} with no place on this syllabus</strong>
              <span class="muted">Candidates cannot find ${adrift.length === 1 ? 'it' : 'them'} here. Choose Move on the card's menu to give it a topic.</span></span>
              <span class="cs-caret">${Icon.svg('chevron')}</span></summary>
              <div class="paper-grid">${adrift.map(p => paperCard(p, pStats)).join('')}</div></details>` : ''}
          ${liveCats.length && cats.filter(c => c.paperN === 0).length ? `
            <p class="lib-empty muted">More categories unlock as papers are published:
              ${cats.filter(c => c.paperN === 0).map(c => esc(c.cat.title)).join(' · ')}.</p>` : ''}
        </div>
      </section>`;

    // entrance animation for chapters
    if (typeof gsap !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.fromTo('.chapter', { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.6, stagger: 0.09, ease: 'power3.out' });
    }

    // animate paper cards when a section opens
    view.querySelectorAll('details.chapter-section').forEach(d => {
      d.addEventListener('toggle', () => {
        if (d.open && typeof gsap !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          gsap.fromTo(d.querySelectorAll('.paper-card'), { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.4, stagger: 0.04, ease: 'power2.out', clearProps: 'transform' });
        }
      });
    });

    /* Choosing a subject redraws the bank. A re-render rather than a
       hide-and-show, because the category tallies, the chip counts and the
       empty states are all counts of the papers on screen — filtering the
       DOM would leave every one of those numbers describing a list that is
       no longer there. The reads behind it are cached, so this is cheap. */
    view.querySelector('#lib-earlier')?.addEventListener('click', () => {
      libraryEarlier = !libraryEarlier;
      renderLibrary(user);
    });

    view.querySelector('.tk-subs')?.addEventListener('click', e => {
      const b = e.target.closest('[data-sub]'); if (!b) return;
      if ((b.dataset.sub || '') === librarySubject) return;
      librarySubject = b.dataset.sub || '';
      renderLibrary(user);
    });

    /* A failed bank read is recoverable: throw away every cached copy —
       including the coverage index built from it — and read again. */
    view.querySelector('#bank-reload')?.addEventListener('click', async e => {
      e.target.disabled = true; e.target.textContent = '↻ Reloading…';
      try { await Data.reloadPapers(); } catch {}
      route();
    });

    // category filter chips
    const filters = view.querySelector('#lib-filters');
    filters.addEventListener('click', e => {
      const btn = e.target.closest('.filter-chip'); if (!btn) return;
      filters.querySelectorAll('.filter-chip').forEach(b => b.classList.toggle('active', b === btn));
      const f = btn.dataset.filter;
      view.querySelectorAll('.chapter').forEach(ch => { ch.hidden = !(f === 'all' || ch.dataset.cat === f); });
      if (typeof gsap !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        gsap.fromTo(view.querySelectorAll('.chapter:not([hidden])'), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.45, stagger: 0.07, ease: 'power2.out' });
      }
    });

    // search
    const searchable = papers.map(p => {
      const path = Data.topicPath(p.categoryId, p.sectionId, p.topicId);
      return { p, hay: [p.title, p.source, path.category?.title, path.section?.title, path.topic?.title].filter(Boolean).join(' ').toLowerCase() };
    });
    const input = view.querySelector('#lib-search');
    const results = view.querySelector('#lib-results');
    const tree = view.querySelector('#lib-tree');
    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      if (!q) { results.hidden = true; tree.hidden = false; filters.hidden = false; return; }
      tree.hidden = true; filters.hidden = true; results.hidden = false;
      const hits = searchable.filter(s => s.hay.includes(q)).slice(0, 48);
      results.innerHTML = hits.length
        ? `<p class="muted lib-results-count">${hits.length} match${hits.length > 1 ? 'es' : ''} for “${esc(q)}”</p><div class="paper-grid">${hits.map(h => paperCard(h.p, pStats)).join('')}</div>`
        : `<p class="muted">No papers match “${esc(q)}”. New papers appear here as they are published.</p>`;
      if (hits.length && typeof gsap !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        gsap.fromTo(results.querySelectorAll('.paper-card'), { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.35, stagger: 0.03, ease: 'power2.out', clearProps: 'transform' });
      }
    });
    if (isDev) SetAdmin.wire(view.querySelector('.page'), () => {
      librarySearch = input.value; keepPlace(() => renderLibrary(user));
    });
    if (librarySearch) {
      input.value = librarySearch; librarySearch = '';
      input.dispatchEvent(new Event('input'));
    }
  }

  /* ---- Library → Notes: user-designed study notes with tags + hooks ---- */
  async function renderLibraryNotes(user) {
    window.__aureumUser = user;
    view.innerHTML = libraryShell('notes', `
      <header data-animate>
        <p class="kicker">STUDY NOTES</p>
        <h1 class="page-title">Notes, tags &amp; hooks</h1>
        <p class="muted">A memory hook is only useful pinned to the concept it hangs on. Read every hook in the bank grouped by topic, and write your own notes alongside them.</p>
      </header>
      <div class="notes-tabs" data-animate>
        <button class="notes-tab active" data-ntab="hooks">💡 Hook library</button>
        <button class="notes-tab" data-ntab="mine">📝 My notes</button>
      </div>
      <div id="hooks-wrap"></div>
      <div id="notes-wrap" hidden><p class="muted">Loading your notes…</p></div>`, user);

    // sub-tabs: the hook library is the default view, personal notes the second
    const hooksWrap = view.querySelector('#hooks-wrap');
    const notesWrap = view.querySelector('#notes-wrap');
    let hooksDrawn = false;
    const showTab = (which) => {
      view.querySelectorAll('.notes-tab').forEach(b => b.classList.toggle('active', b.dataset.ntab === which));
      hooksWrap.hidden = which !== 'hooks';
      notesWrap.hidden = which !== 'mine';
      if (which === 'hooks' && !hooksDrawn && typeof Hooks !== 'undefined') { hooksDrawn = true; Hooks.render(hooksWrap); }
    };
    view.querySelectorAll('.notes-tab').forEach(b => b.addEventListener('click', () => showTab(b.dataset.ntab)));
    showTab('hooks');

    const [notes, tags] = await Promise.all([
      Backend.listUserNotes ? Backend.listUserNotes().catch(() => []) : Promise.resolve([]),
      Backend.listQuestionTags ? Backend.listQuestionTags().catch(() => []) : Promise.resolve([])
    ]);
    // the AI taxonomy — distinct topic tags, offered as suggestions so a user's
    // notes align with the same vocabulary the question bank is tagged with.
    const tagPool = [...new Set(tags.flatMap(t => [t.topic, ...(t.tags || [])]).filter(Boolean).map(s => String(s).trim()))].sort((a, b) => a.localeCompare(b)).slice(0, 60);

    let wrap = view.querySelector('#notes-wrap');
    let editing = null, search = '';
    const esc2 = esc;

    // The composer is a collapsed card — the list of notes is what you come
    // here to read; writing is one click away rather than always occupying
    // the top third of the page (and the 60-tag suggestion wall with it).
    function composer() {
      const n = editing || {};
      return `
        <details class="card note-composer" ${editing ? 'open' : ''} id="nc-card">
          <summary class="nc-summary"><span class="nc-plus">✚</span> ${editing ? 'Edit note' : 'Write a new note'}</summary>
          <div class="nc-fields">
            <input type="text" id="nc-title" class="nc-input" placeholder="Title — the concept, e.g. 'Magnesium sulphate in severe pre-eclampsia'" value="${esc2(n.title || '')}">
            <textarea id="nc-body" class="nc-input" placeholder="Your explanation, the facts you keep forgetting, the reasoning…">${esc2(n.body || '')}</textarea>
            <input type="text" id="nc-hook" class="nc-input" placeholder="💡 Memory hook / mnemonic (optional)" value="${esc2(n.hook || '')}">
            <input type="text" id="nc-tags" class="nc-input" placeholder="Tags, comma-separated — the topics this note belongs to" value="${esc2((n.tags || []).join(', '))}">
            ${tagPool.length ? `<details class="note-tagsug-wrap"><summary class="tagsug-toggle">Suggested topic tags (${tagPool.length})</summary>
              <div class="note-tagsug">${tagPool.map(t => `<button class="tagsug" data-tag="${esc2(t)}">${esc2(t)}</button>`).join('')}</div></details>` : ''}
            <div class="nc-actions">
              <button class="btn btn-gold" id="nc-save">${editing ? 'Save changes' : 'Save note'}</button>
              ${editing ? '<button class="btn btn-ghost" id="nc-cancel">Cancel</button>' : ''}
            </div>
          </div>
        </details>`;
    }
    function noteCard(n) {
      return `<article class="card note-item" data-nid="${esc2(n.id)}">
        <div class="note-item-head"><h4>${esc2(n.title || 'Untitled')}</h4>
          <span class="note-item-actions"><button class="link" data-edit="${esc2(n.id)}">Edit</button> · <button class="link" data-del="${esc2(n.id)}">Delete</button></span></div>
        ${n.body ? `<p class="note-item-body">${esc2(n.body)}</p>` : ''}
        ${n.hook ? `<p class="note-item-hook">💡 ${esc2(n.hook)}</p>` : ''}
        ${(n.tags || []).length ? `<div class="note-item-tags">${n.tags.map(t => `<span class="note-tag">${esc2(t)}</span>`).join('')}</div>` : ''}
      </article>`;
    }
    function matches(n) {
      if (!search) return true;
      return [n.title, n.body, n.hook, (n.tags || []).join(' ')].join(' ').toLowerCase().includes(search);
    }
    function draw() {
      const shown = notes.filter(matches);
      wrap = view.querySelector('#notes-wrap');
      wrap.innerHTML = `
        ${composer()}
        <div class="notes-toolbar" data-animate>
          <input type="search" id="notes-search" class="studio-search" placeholder="Search notes by word, hook or tag…" value="${esc2(search)}" autocomplete="off">
          <span class="muted">${notes.length} note${notes.length === 1 ? '' : 's'}</span>
        </div>
        <div class="notes-grid" data-animate>${shown.length ? shown.map(noteCard).join('') : `<p class="muted studio-empty">${notes.length ? 'No notes match that search.' : 'No notes yet — write your first above.'}</p>`}</div>`;
      wire();
    }
    function wire() {
      const g = (id) => wrap.querySelector(id);
      wrap.querySelectorAll('.tagsug').forEach(b => b.addEventListener('click', () => {
        const input = g('#nc-tags'); const cur = input.value.split(',').map(s => s.trim()).filter(Boolean);
        if (!cur.includes(b.dataset.tag)) cur.push(b.dataset.tag);
        input.value = cur.join(', ');
      }));
      /* Speak the note instead of typing it. On an iPad there is no browser
         dictation at all, so this is the difference between a note that gets
         written and one that does not. Absent when transcription is not
         available — a dead button is worse than no button. */
      const body = g('#nc-body');
      const mic = (typeof OSCE !== 'undefined' && OSCE.micButton)
        ? OSCE.micButton(body, { className: 'nc-mic', maxSecs: 180 }) : null;
      if (mic && body) body.parentNode.insertBefore(mic, body.nextSibling);

      g('#nc-save')?.addEventListener('click', async () => {
        const note = {
          id: editing?.id, title: g('#nc-title').value.trim(), body: g('#nc-body').value.trim(),
          hook: g('#nc-hook').value.trim(), tags: g('#nc-tags').value.split(',').map(s => s.trim()).filter(Boolean)
        };
        if (!note.title && !note.body) { g('#nc-title').focus(); return; }
        const btn = g('#nc-save'); btn.disabled = true; btn.textContent = 'Saving…';
        try {
          const saved = await Backend.saveUserNote(note);
          const row = { id: saved.id, title: saved.title, body: saved.body, hook: saved.hook, tags: saved.tags || note.tags, question_key: saved.question_key };
          if (editing) { const i = notes.findIndex(x => x.id === editing.id); if (i >= 0) notes[i] = row; editing = null; }
          else notes.unshift(row);
          draw();
        } catch (e) { btn.disabled = false; btn.textContent = 'Save note'; alert('Could not save: ' + (e.message || e)); }
      });
      g('#nc-cancel')?.addEventListener('click', () => { editing = null; draw(); });
      g('#notes-search')?.addEventListener('input', e => { search = e.target.value.trim().toLowerCase(); const grid = wrap.querySelector('.notes-grid'); const shown = notes.filter(matches); grid.innerHTML = shown.length ? shown.map(noteCard).join('') : `<p class="muted studio-empty">No notes match that search.</p>`; bindItems(); });
      bindItems();
    }
    function bindItems() {
      wrap.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => { editing = notes.find(n => n.id === b.dataset.edit) || null; draw(); window.scrollTo({ top: 0, behavior: 'smooth' }); }));
      wrap.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
        const n = notes.find(x => x.id === b.dataset.del); if (!n || !confirm('Delete this note?')) return;
        try { await Backend.deleteUserNote(n.id); } catch {}
        const i = notes.indexOf(n); if (i >= 0) notes.splice(i, 1); draw();
      }));
    }
    draw();
  }

  function chapterCard(cat, paperN, topicN, byTopic, pStats) {
    const m = catMeta(cat.id);
    const sections = cat.sections.map(sec => {
      const liveTopics = sec.topics.filter(t => byTopic[t.id]?.length);
      if (!liveTopics.length) return '';
      const secCount = liveTopics.reduce((n, t) => n + byTopic[t.id].length, 0);
      return `
        <details class="chapter-section">
          <summary>
            <span class="cs-caret">${Icon.svg('chevron')}</span>
            <span class="cs-title">${esc(sec.title)}</span>
            <span class="cs-count">${secCount} paper${secCount !== 1 ? 's' : ''}</span>
          </summary>
          <div class="cs-body">
            ${/* One grid, not one per topic: most topics hold a single paper,
                 and a grid of one leaves the rest of every row empty. The
                 card names its topic instead. */''}
            <div class="paper-grid">${liveTopics.map(t => byTopic[t.id].map(p => paperCard(p, pStats, t.title)).join('')).join('')}</div>
          </div>
        </details>`;
    }).join('');

    return `
      <article class="chapter" data-cat="${cat.id}" >
        <header class="chapter-head">
          <span class="chapter-medallion" style="background:${m.grad}">${m.letter}</span>
          <div class="chapter-heading">
            <h2>${esc(cat.title)}</h2>
            <p class="muted">${paperN} paper${paperN !== 1 ? 's' : ''} · ${topicN} topic${topicN !== 1 ? 's' : ''}</p>
          </div>
        </header>
        <div class="chapter-sections">${sections}</div>
      </article>`;
  }

  function paperCard(p, pStats, topicTitle) {
    const sba = pStats[p.id + ':SBA'];
    const emq = pStats[p.id + ':EMQ'];
    const tf = pStats[p.id + ':TF'];
    const best = Math.max(sba?.best || 0, emq?.best || 0, tf?.best || 0);
    const attempted = !!(sba || emq || tf);
    const topic = topicTitle && topicTitle.trim().toLowerCase() !== String(p.title).trim().toLowerCase() ? topicTitle : '';
    const m = catMeta(p.categoryId);
    /* The developer's button sits beside the link, never inside it: a button
       in a link is one press with two meanings. Nobody else gets the wrapper. */
    const dev = devOnly(window.__aureumUser);
    const card = `
      <a class="paper-card" href="#/paper/${encodeURIComponent(p.id)}" style="--card-accent:${m.grad}">
        <div class="paper-badges">
          ${/* A paper of pure true/false has no SBA count to show, and a
                 "SBA 0" chip on it is a worse answer than no chip. */''}
          ${p.sba ? `<span class="chip chip-sba">SBA ${p.sba}</span>` : ''}
          ${p.emq ? `<span class="chip chip-emq">EMQ ${p.emq}</span>` : ''}
          ${p.tf ? `<span class="chip chip-tf">T/F ${p.tf}</span>` : ''}
          ${(!p.sba && !p.emq && !p.tf) ? `<span class="chip chip-sba">SBA 0</span>` : ''}
          ${dev && p.review_status && p.review_status !== 'published' ? '<span class="chip sa-chip">Not published</span>' : ''}
        </div>
        ${topic ? `<p class="paper-topic">${esc(topic)}</p>` : ''}
        <h4>${esc(p.title)}</h4>
        <p class="paper-source muted">${esc(p.source || '')}</p>
        ${attempted ? `<div class="paper-meter"><span style="width:${best}%"></span></div>` : ''}
        <div class="paper-foot">
          ${attempted ? `<span class="best">Best score</span>${scorePill(best)}` : `<span class="best">Not tried yet</span><span class="paper-go">Open</span>`}
        </div>
      </a>`;
    return dev ? `<div class="paper-cell">${card}${SetAdmin.button('papers', p.id, p.title)}</div>` : card;
  }

  /* Draw a page again without losing the reader's place: the sections they
     had open and how far down they were. For changes made from a panel over
     the page, where landing back at the top would lose the card just moved. */
  async function keepPlace(draw) {
    const nameOf = d => d.dataset.keep || (d.closest('[data-cat]')?.dataset.cat || '') + (d.querySelector('summary')?.textContent || '').replace(/[\d\s]+/g, ' ');
    const was = new Map([...view.querySelectorAll('details')].map(d => [nameOf(d), d.open])), y = window.scrollY;
    await draw();
    view.querySelectorAll('details').forEach(d => { const o = was.get(nameOf(d)); if (o != null) d.open = o; });
    window.scrollTo(0, y);
  }

  /* ================= paper detail (choose kind + mode) ================= */

  async function renderPaper(paperId, user) {
    const loaded = await Data.loadPaper(paperId);
    const { meta, paper, path } = loaded;
    const sbaN = Data.countSBA(paper), emqN = Data.countEMQ(paper), tfN = Data.countTF(paper);
    const progress = await Backend.getProgress();
    const pStats = Progression.paperStats(progress);

    // saved (resumable) sessions for this paper, keyed by "kind:mode"
    const sessions = {};
    try {
      (await Backend.listSessions()).forEach(s => {
        if (s.key.startsWith(paperId + ':')) {
          const [, kind, mode, fresh] = s.key.split(':');
          /* An unseen-only run is another sitting, with its own slot. Read as
             the full deck's it offered "Resume 3/10" and opened at nought. */
          if (fresh) return;
          const st = s.state || {};
          if ((st.answered || 0) > 0 && st.answered < st.total) sessions[kind + ':' + mode] = st;
        }
      });
    } catch { /* optional */ }

    function bestFor(kind) { const s = pStats[paperId + ':' + kind]; return s ? `Best ${s.best}% · ${s.attempts} attempt${s.attempts > 1 ? 's' : ''}` : 'Not tried yet'; }

    // Questions from this paper you've already answered ANYWHERE — including
    // inside simulator mocks. Re-reading those wastes revision time, so each
    // deck offers to skip them.
    let seenSet = new Set();
    try { seenSet = (typeof Coverage !== 'undefined') ? (await Coverage.attempted()).seen : new Set(); } catch {}
    const seenIn = kind => Data.flatten(paper, kind).filter(q => seenSet.has(`${paperId}:${kind}:${q.number}`)).length;

    view.innerHTML = `
      <section class="page narrow">
        <a class="back-link" href="#/library" data-animate>${Icon.svg('back')} All papers</a>
        <header class="paper-head" data-animate>
          <span class="chapter-medallion" style="background:${catMeta(meta.categoryId).grad}">${catMeta(meta.categoryId).letter}</span>
          <div>
            <h1 class="page-title">${esc(paper.topic || meta.title)}</h1>
            <p class="muted">${esc([path.category?.title, path.section?.title].filter(Boolean).join(', '))}</p>
            ${paper.source || meta.source ? `<p class="muted tiny">${esc(paper.source || meta.source)}</p>` : ''}
            ${paper.description ? `<p class="paper-desc">${esc(paper.description)}</p>` : ''}
          </div>
          ${devOnly(user) ? SetAdmin.button('papers', paperId, paper.topic || meta.title) : ''}
        </header>

        <div class="run-grid">
          ${sbaN ? runCard('SBA', sbaN, bestFor('SBA'), paperId, sessions, seenIn('SBA')) : ''}
          ${emqN ? runCard('EMQ', emqN, bestFor('EMQ'), paperId, sessions, seenIn('EMQ')) : ''}
          ${tfN ? runCard('TF', tfN, bestFor('TF'), paperId, sessions, seenIn('TF')) : ''}
        </div>
        <p class="muted mode-note">A half-finished paper is saved as you go. Come back here to carry on.</p>
      </section>`;

    if (devOnly(user)) SetAdmin.wire(view.querySelector('.page'), () => renderPaper(paperId, user).catch(() => { location.hash = '#/library'; }));

    // "skip seen" toggle → point this card's runs at the unseen-only route
    view.querySelectorAll('[data-fresh]').forEach(cb => cb.addEventListener('change', () => {
      const card = cb.closest('.run-card');
      card.querySelectorAll('[data-run]').forEach(a => {
        const base = a.getAttribute('href').replace(/\/fresh$/, '');
        a.setAttribute('href', cb.checked ? base + '/fresh' : base);
      });
      card.classList.toggle('is-fresh', cb.checked);
    }));

    // restart handlers
    view.querySelectorAll('[data-restart]').forEach(b => b.addEventListener('click', async e => {
      e.preventDefault();
      const key = b.dataset.restart;
      try { await Backend.clearSession(key); } catch {}
      location.hash = '#/quiz/' + key.split(':').map(encodeURIComponent).join('/');
    }));
  }

  /* The kind is 'TF' everywhere it is stored — in the question key, in the
     route, in the progress row — and "T/F" only where it is read. */
  const kindLabel = k => k === 'TF' ? 'T/F' : k;
  const kindName = k => ({ SBA: 'Single best answer', EMQ: 'Extended matching', TF: 'True or false' })[k] || k;

  function runCard(kind, n, best, paperId, sessions, seen = 0) {
    const fresh = Math.max(0, n - seen);
    const mins = Math.max(5, Math.round(n * 1.8));
    /* Study first: it is what most people open, and the timed one should be
       a decision. Each says what it does, on the button itself. */
    function actions(mode) {
      const s = sessions[kind + ':' + mode], exam = mode === 'exam';
      const href = `#/quiz/${encodeURIComponent(paperId)}/${kind}/${mode}`;
      const name = exam ? 'Exam mode' : 'Study mode';
      const card = `<a class="mode-btn is-${mode}" ${s ? '' : `data-run="${mode}"`} href="${href}">
          ${Icon.svg(exam ? 'clock' : 'bulb')}
          <span><strong>${s ? `Resume ${exam ? 'exam' : 'study'}` : name}</strong>
            <small>${s ? `${s.answered} of ${s.total} done` : exam ? `Timed, about ${mins} minutes` : 'The reason after each answer'}</small></span></a>`;
      return s ? `<div class="resume-pair">${card}
          <a class="btn btn-ghost btn-sm" href="#" data-restart="${paperId}:${kind}:${mode}">Restart</a></div>` : card;
    }
    // Some of this deck may already have come up inside a mock. Skipping those
    // turns a re-read into a pure gap-filling session.
    const freshRow = seen > 0 ? `
      <label class="run-fresh ${fresh ? '' : 'is-dry'}">
        <input type="checkbox" data-fresh="${kind}" ${fresh ? '' : 'disabled'}>
        <span class="run-fresh-box"></span>
        <span class="run-fresh-txt">Skip the <b>${seen}</b> I've already seen
          <i>${fresh ? `· ${fresh} unseen left` : '· none left unseen'}</i></span>
      </label>` : '';
    return `
      <div class="run-card" data-kind="${kind}">
        <div class="run-head">
          <h2>${kindName(kind)}</h2>
          <span class="chip chip-${kind.toLowerCase()}">${kindLabel(kind)}</span>
        </div>
        <p class="muted run-best"><span class="run-count">${n} question${n > 1 ? 's' : ''}</span> · ${best}</p>
        ${freshRow}
        <div class="run-actions">
          ${actions('study')}
          ${actions('exam')}
        </div>
      </div>`;
  }

  /* ================= quiz ================= */

  /* unpaid accounts: 30 SBA/EMQ answers per day across the library */
  const FREE_DAILY_Q = 30;
  function dqKey(user) { return 'aureum.dq.' + (user?.id || 'anon') + '.' + new Date().toISOString().slice(0, 10); }
  function dailyCount(user) { try { return Number(localStorage.getItem(dqKey(user))) || 0; } catch { return 0; } }
  function addDailyCount(user, n) { try { localStorage.setItem(dqKey(user), String(dailyCount(user) + n)); } catch { /* ignore */ } }

  async function renderQuiz(paperId, kind, mode, user, freshOnly) {
    if (!isPaid(user) && dailyCount(user) >= FREE_DAILY_Q) {
      view.innerHTML = `
        <section class="page narrow" data-animate>
          <div class="card locked-card">
            <span class="locked-ico">⏳</span>
            <h1 class="page-title">Daily limit reached</h1>
            <p class="muted">The free plan covers <strong>${FREE_DAILY_Q} questions a day</strong> — you've used them all. Come back tomorrow,
              or ask the site owner about full access (unlimited practice, AI tutor, simulator and flashcards).</p>
            <a class="btn btn-gold" href="#/dashboard">Back to dashboard</a>
          </div>
        </section>`;
      return;
    }
    const loaded = await Data.loadPaper(paperId);
    let questions = Data.flatten(loaded.paper, kind);
    if (!questions.length) throw new Error(`This paper has no ${kind} questions.`);
    // unseen-only run: drop anything already answered (here or in a mock) and
    // renumber, so the paper reads 1..n rather than showing gaps
    if (freshOnly) {
      let seen = new Set();
      try { seen = (typeof Coverage !== 'undefined') ? (await Coverage.attempted()).seen : new Set(); } catch {}
      const fresh = questions.filter(q => !seen.has(`${paperId}:${kind}:${q.number}`));
      if (!fresh.length) {
        view.innerHTML = `<section class="page narrow" data-animate>
          <div class="card fc-complete"><div class="fc-complete-ring">✓</div>
          <h2>Nothing left unseen here</h2>
          <p class="muted">You've already answered every ${kind} question in this paper. Run the full deck to revise, or pick another paper.</p>
          <a class="btn btn-gold" href="#/paper/${encodeURIComponent(paperId)}">Back to the paper</a></div></section>`;
        return;
      }
      questions = fresh.map((q, i) => ({ ...q, _qkey: `${paperId}:${kind}:${q.number}`, number: i + 1 }));
    }
    // a fresh-only run gets its own resume slot so it can't clash with the full deck
    const sessionKey = `${paperId}:${kind}:${mode}${freshOnly ? ':fresh' : ''}`;
    let resume = null;
    try {
      const saved = await Backend.loadSession(sessionKey);
      if (saved && (saved.answered || 0) > 0 && saved.answered < saved.total) resume = saved;
      else if (saved) { await Backend.clearSession(sessionKey); }   // stale/complete
    } catch { /* optional */ }
    view.innerHTML = '';

    const onFinish = async (attempt) => {
      addDailyCount(user, (attempt.detail || []).filter(d => d.chosen != null).length);
      const summary = await Backend.recordAttempt(attempt);
      try { ReviewQueue.addFromAttempt(attempt); } catch { /* optional */ }
      location.hash = '#/results/' + summary.attemptId;
    };
    const onQuit = () => { location.hash = '#/paper/' + encodeURIComponent(paperId); };

    /* TWO VIEWS OF STUDY MODE, NOT TWO MODES (v142). A T/F section is a
       lead-in with five or six statements hanging off it; one at a time
       reprints the lead-in six times and loses the thread of what is
       being compared. The rapid reader shows the lead once and a line a
       statement — the shape CPD already proved.
       Same session key and same question keys on purpose, so switching
       half way through keeps the answers and the attempt is identical
       whichever way it was sat. Exam mode is not offered it: the page
       shows every statement at once, so a candidate could read ahead,
       and the clock belongs to one question at a time. */
    const canRapid = kind === 'TF' && mode === 'study' && typeof Rapid !== 'undefined';
    /* RE-READ THE SESSION ON EVERY MOUNT, never reuse the `resume` from
       page load. Both readers autosave before handing over, so the
       answers given in THIS sitting are in the session and nowhere
       else — passing the page-load snapshot across would silently throw
       away everything done since arriving, which is the one thing
       switching view must never do. */
    const mount = async (useRapid, first) => {
      let r = resume;
      if (!first) {
        try {
          const saved = await Backend.loadSession(sessionKey);
          if (saved && (saved.answered || 0) > 0) r = saved;
        } catch { /* keep what we had */ }
      }
      view.innerHTML = '';
      if (useRapid) {
        rememberTfView('rapid');
        Rapid.start(view, loaded, questions, { kind, sessionKey, resume: r, onFinish, onQuit,
          onSwitch: () => mount(false) });
      } else {
        if (canRapid) rememberTfView('single');
        Quiz.start(view, loaded, questions, {
          mode, kind, sessionKey, resume: r,
          timeLimitMinutes: Math.max(5, Math.round(questions.length * 1.8)),
          onFinish, onQuit,
          onSwitch: canRapid ? () => mount(true) : null
        });
      }
    };
    await mount(canRapid && tfView() === 'rapid', true);
  }

  /* Which T/F view this candidate last used. Per browser: it is a
     reading preference, not something worth a row in the database. */
  const TFVIEW_KEY = 'aureum-tf-view';
  const tfView = () => { try { return localStorage.getItem(TFVIEW_KEY) === 'single' ? 'single' : 'rapid'; } catch { return 'rapid'; } };
  const rememberTfView = v => { try { localStorage.setItem(TFVIEW_KEY, v); } catch {} };

  /* ================= results & review ================= */


  /* THE T/F MARK, QUESTION BY QUESTION (v148). The rule — right minus
     wrong, never below nought per question — is Quiz.tfMarks; this only
     shows it, so a candidate can see why 3 right and 2 wrong is 1 mark. */
  function tfMarksHTML(attempt) {
    const rows = attempt.tf || [];
    if (!rows.length) return '';
    return `
      <div class="card tf-marks" data-animate>
        <h3 class="card-title">True/false — marks by question</h3>
        <p class="muted tiny">${esc(Quiz.TF_RULE)}</p>
        <div class="table-scroll"><table class="table tf-marks-table">
          <thead><tr><th>Question</th><th>Right</th><th>Wrong</th><th>Blank</th><th>Mark</th></tr></thead>
          <tbody>${rows.map((b, n) => `
            <tr${b.right - b.wrong < 0 ? ' class="tf-floored"' : ''}>
              <td>Question ${n + 1}</td><td class="good">${b.right}</td><td class="bad">${b.wrong}</td>
              <td class="muted">${b.blank}</td>
              <td><strong>${b.mark}</strong> / ${b.size}${b.right - b.wrong < 0
                ? ` <span class="muted tiny" title="${b.right} − ${b.wrong} = ${b.right - b.wrong}, and a question never scores below 0">(not ${b.right - b.wrong})</span>` : ''}</td>
            </tr>`).join('')}</tbody>
          <tfoot><tr><td colspan="4">True/false total</td>
            <td><strong>${rows.reduce((n, b) => n + b.mark, 0)}</strong> / ${rows.reduce((n, b) => n + b.size, 0)}</td></tr></tfoot>
        </table></div>
      </div>`;
  }

  async function renderResults(attemptId, user) {
    await Data.loadSyllabus();
    const attempt = await Backend.getAttempt(attemptId);
    if (!attempt) throw new Error('That attempt could not be found.');

    let questions = null;
    try { questions = Data.flatten((await Data.loadPaper(attempt.paperId)).paper, attempt.kind); } catch { /* unpublished */ }

    const verdict = attempt.percent >= 85 ? { label: 'Distinction-grade', cls: 'good' }
      : attempt.percent >= 70 ? { label: 'On pass trajectory', cls: 'good' }
      : attempt.percent >= 50 ? { label: 'Building. Go over the ones below', cls: '' }
      : { label: 'Foundation work needed', cls: 'bad' };

    view.innerHTML = `
      <section class="page narrow results-page">
        <header class="results-head rs-hero" data-animate>
          <h1 class="rs-title">${esc(attempt.paperTitle || 'Your result')}</h1>
          <p class="rs-what">${kindName(attempt.kind)}, ${attempt.studyMode ? 'study' : 'exam'} mode${attempt.timedOut ? ', time ran out' : ''}</p>
          <div class="score-hero"><span id="score-big">0%</span></div>
          <p class="verdict ${verdict.cls}">${verdict.label}</p>
          <ul class="rs-facts">
            <li>${attempt.maxMarks != null
              ? `<strong>${attempt.marks} of ${attempt.maxMarks} marks</strong> ${attempt.correct} of ${attempt.total} answers right`
              : `<strong>${attempt.correct} of ${attempt.total}</strong> correct`}</li>
            <li><strong>${Math.floor(attempt.durationSec / 60)}m ${attempt.durationSec % 60}s</strong> taken</li>
            <li><strong>+${attempt.xpGained} XP</strong> earned</li>
          </ul>
          <div class="results-actions">
            <a class="btn btn-white" href="#/quiz/${encodeURIComponent(attempt.paperId)}/${attempt.kind}/${attempt.studyMode ? 'study' : 'exam'}">Try again</a>
            <a class="btn btn-glass" href="#/paper/${encodeURIComponent(attempt.paperId)}">Open the paper</a>
            <a class="btn btn-glass" href="#/dashboard">Dashboard</a>
          </div>
        </header>
        ${tfMarksHTML(attempt)}
        ${questions ? `
          <h2 class="review-title" data-animate>Answer review</h2>
          <div class="review-list">
            ${questions.map((q, i) => {
              const d = attempt.detail[i] || {};
              const L = q.preLettered ? '' : Quiz.LETTERS[q.answer] + '. ';
              const chosenTxt = d.chosen == null ? null : (q.preLettered ? '' : Quiz.LETTERS[d.chosen] + '. ') + esc(q.options[d.chosen]);
              return `
                <article class="review-item ${d.isCorrect ? 'r-correct' : 'r-wrong'}" data-animate>
                  <header class="review-item-head">
                    <span class="r-badge">${Icon.svg(d.isCorrect ? 'check' : 'cross')}</span>
                    <span class="r-num">Question ${i + 1}${q.kind === 'EMQ' && q.theme ? ' · ' + esc(q.theme) : ''}</span>
                  </header>
                  <p class="q-stem">${esc(q.stem)}</p>
                  ${q.lead ? `<p class="q-lead">${esc(q.lead)}</p>` : ''}
                  <p class="r-line ${d.isCorrect ? 'good' : 'bad'}">${d.chosen == null ? 'Not answered' : '<b>Your answer</b> ' + chosenTxt}</p>
                  ${!d.isCorrect ? `<p class="r-line good"><b>Correct answer</b> ${L}${esc(q.options[q.answer])}</p>` : ''}
                  ${q.rationale ? `<p class="r-expl">${esc(q.rationale)}</p>` : ''}
                  ${q.hook ? `<p class="r-hook"><strong>Hook:</strong> ${esc(q.hook)}</p>` : ''}
                  ${q.reference ? `<p class="r-ref">§ ${esc(q.reference)}</p>` : ''}
                  <div class="qedit-slot"></div>
                  <div class="r-note" data-note-key="${esc(attempt.paperId + ':' + attempt.kind + ':' + q.number)}"></div>
                  <div class="ai-slot" data-ai-i="${i}"></div>
                </article>`;
            }).join('')}
          </div>` : `<p class="muted" data-animate>This paper is no longer published, so the review is unavailable.</p>`}
      </section>`;

    FX.scoreReveal(document.getElementById('score-big'), attempt.percent);
    if (attempt.percent >= 70) FX.confetti(view.querySelector('.results-head'));

    // mount AI panels + notes on each reviewed question
    if (questions) {
      let notes = {};
      try { notes = await Backend.getNotesForPaper(attempt.paperId + ':' + attempt.kind + ':'); } catch { /* optional */ }
      questions.forEach((q, i) => {
        const d = attempt.detail[i] || {};
        const item = view.querySelectorAll('.review-item')[i];
        if (!item) return;
        // note display
        const nKey = attempt.paperId + ':' + attempt.kind + ':' + q.number;
        const noteEl = item.querySelector('.r-note');
        if (notes[nKey]) noteEl.innerHTML = `<div class="note-shown">🗒 <span>${esc(notes[nKey])}</span></div>`;
        // developer flag / edit-explanation (and any correction, shown to all)
        if (typeof QEdit !== 'undefined') {
          QEdit.mount(item.querySelector('.qedit-slot'), {
            questionKey: nKey, rationale: q.rationale || '', paperTitle: attempt.paperTitle,
            answerText: (q.preLettered ? '' : Quiz.LETTERS[q.answer] + '. ') + q.options[q.answer],
            question: Quiz.snapshotQuestion(q)
          });
        }
        // AI ("AI" is a lexical const — window.AI is always undefined, so the
        // old window.AI check silently disabled the tutor in every review)
        if (typeof AI !== 'undefined' && cfg.ai?.enabled) {
          AI.attach(item.querySelector('.ai-slot'), {
            questionKey: nKey, kind: q.kind, theme: q.theme || '', stem: q.stem, lead: q.lead || '',
            options: q.options, answer: q.answer, chosen: d.chosen, rationale: q.rationale || '',
            hook: q.hook || '', reference: q.reference || '', paperTitle: attempt.paperTitle, preLettered: q.preLettered
          });
        }
      });
    }
  }

  /* ================= profile ================= */

  /* ---------------- the calculators (#/tools) ----------------

     The same panel the assistant puts in its popup, given a whole page.
     One implementation — see the note at the top of js/calc.js — so the
     narrow one and the wide one cannot drift apart. */
  function renderTools(view, user, only) {
    view.innerHTML = `
      <section class="page">
        <header data-animate>
          <p class="kicker">CLINICAL CALCULATORS</p>
          <h1 class="page-title">The arithmetic, done by arithmetic</h1>
          <p class="muted">Gestational age and dates, the Bishop score, shock index and blood loss, magnesium sulphate
            volumes, the Ganzoni iron deficit, BMI and Apgar. Every one runs on this device — nothing is sent
            anywhere, nothing is charged, and they all work with no signal at all.</p>
        </header>
        <div class="card" data-animate><div id="tools-host"></div></div>
      </section>`;
    FX.viewIn(view);
    if (typeof Calc !== 'undefined') Calc.panel(view.querySelector('#tools-host'), { only });
  }

  /* Set by the course switcher and read once by the repaint it triggers —
     the only way a confirmation survives the redraw that earns it. */
  let courseSaved = false;

  async function renderProfile(user) {
    const progress = await Backend.getProgress();
    const stats = Progression.summarise(progress);
    const tier = stats.tier;
    const webPref = (typeof AI !== 'undefined' && AI.webMode) ? AI.webMode() : 'tab';

    /* THE COURSE CARD, and the reason it can be absent. With one exam on
       the platform there is nothing to switch between, and a card saying
       so is a control that does nothing — so the card is drawn only when
       the choice is real. The current course is still named, because on a
       platform with several a candidate needs to see which one they are
       looking at without clicking anything. */
    try { await Course.load(); } catch { /* the rest of the profile is unaffected */ }
    const here = Course.current();
    /* An editor is offered every course, including the ones not open yet —
       standing in one is how you see what a candidate will see. A
       candidate is offered only what is open, as before. */
    /* ADMIN, NOT EDITOR. The database permits standing in a course that
       is not open through "enrolments admin all" and nothing weaker, so
       offering it to an editor would be offering a control that refuses
       them. */
    const canSeeAll = !!user?.isDeveloper;
    const coursePicker = Course.picker(Course.currentId(), 'profile-course', { all: canSeeAll });
    const courseCard = coursePicker ? `
        <div class="card" data-animate id="course-card">
          <h3 class="card-title">Your course</h3>
          <p class="muted">The exam you are preparing for. Everything in the banks is filtered to it —
            change it here and the whole site follows.${canSeeAll
              ? ' As an admin you can also stand in a course that is still being built, to see it as a candidate will.'
              : ''}</p>
          ${coursePicker}
          <p class="save-note" id="course-note"${courseSaved ? '' : ' hidden'}>Saved ✓</p>
          <p class="form-error" id="course-err" role="alert" hidden></p>
        </div>` : (here ? `
        <div class="card" data-animate id="course-card">
          <h3 class="card-title">Your course</h3>
          <p class="muted">You are preparing for <strong>${esc(here.name)}</strong>.</p>
        </div>` : '');

    view.innerHTML = `
      <section class="page narrow">
        <header data-animate>
          <p class="kicker">PROFILE</p>
          <h1 class="page-title">${esc(user.name)}</h1>
          <p class="muted">${esc(user.email)} · member since ${new Date(user.createdAt || Date.now()).toLocaleDateString()}</p>
        </header>

        <div class="card" data-animate>
          <h3 class="card-title">Position</h3>
          ${/* Whose programme, said by the course rather than assumed. The
                old copy named PGIM on every account, including the ones
                that are not on a PGIM course at all. */''}
          <p class="muted">Your grade on ${here ? esc(here.short) : 'your course'}.</p>
          <div class="position-picker" id="position-picker">
            ${Course.positions().map(p => `
              <button class="pos-btn ${user.position === p ? 'active' : ''}" data-pos="${esc(p)}">${esc(p)}</button>`).join('')}
          </div>
          <p class="save-note" id="pos-note" hidden>Saved ✓</p>
        </div>

        ${courseCard}

        ${(!isPaid(user) && (isGranted(user, 'simulator') || isGranted(user, 'flashcards') || isGranted(user, 'cpd'))) ? `
        <div class="card" data-animate>
          <h3 class="card-title">Study tools</h3>
          <p class="muted">🔒 These tools are approved for your account but need an <strong>active payment</strong> —
            contact the site owner to activate your access.</p>
        </div>` : ''}
        ${(isPaid(user) && (isGranted(user, 'simulator') || isGranted(user, 'flashcards') || isGranted(user, 'cpd'))) ? `
        <div class="card" data-animate>
          <h3 class="card-title">Study tools</h3>
          <p class="muted">The site owner has approved these tools for your account. Switch one on and it stays on.</p>
          <div class="pref-toggles">
            ${isGranted(user, 'simulator') ? `
            <label class="pref-toggle">
              <span><strong>🎯 Adaptive simulator</strong><br><span class="muted tiny">Daily blueprint-shaped mocks + design your own custom papers.</span></span>
              <label class="dev-flag"><input type="checkbox" data-pref="simulator" ${user.prefs?.simulator ? 'checked' : ''}><span></span></label>
            </label>` : ''}
            ${isGranted(user, 'flashcards') ? `
            <label class="pref-toggle">
              <span><strong>🃏 Flashcards</strong><br><span class="muted tiny">Spaced-repetition decks with tap-to-flip and swipe gestures.</span></span>
              <label class="dev-flag"><input type="checkbox" data-pref="flashcards" ${user.prefs?.flashcards ? 'checked' : ''}><span></span></label>
            </label>` : ''}
            ${isGranted(user, 'cpd') ? `
            <label class="pref-toggle">
              <span><strong>📖 CPD</strong><br><span class="muted tiny">TOG true/false self-assessment by volume and topic, with the reasoning and a memory hook behind every answer.</span></span>
              <label class="dev-flag"><input type="checkbox" data-pref="cpd" ${user.prefs?.cpd ? 'checked' : ''}><span></span></label>
            </label>` : ''}
          </div>
          <p class="save-note" id="pref-note" hidden>Saved ✓</p>
        </div>` : ''}

        <div class="card" data-animate id="ai-usage-card">
          <h3 class="card-title">AI usage &amp; billing</h3>
          <div id="ai-usage-body"><p class="muted">Loading your AI usage…</p></div>
        </div>

        <div class="card" data-animate>
          <h3 class="card-title">Mastery tiers</h3>
          <ol class="ladder">
            ${Progression.TIERS.map((T, i) => `
              <li class="ladder-step ${i < tier.index ? 'passed' : ''} ${i === tier.index ? 'current' : ''}">
                <span class="ladder-emblem">${T.emblem}</span>
                <span class="ladder-name">${T.title}</span>
                <span class="ladder-xp muted">${T.xp} XP</span>
              </li>`).join('')}
          </ol>
        </div>

        <div class="card" data-animate>
          <details class="fold" id="history-fold">
            <summary class="fold-sum">
              <h3 class="card-title">Full history (${(progress.attempts || []).length})</h3>
              <span class="fold-hint muted tiny">Tap to open</span>
            </summary>
            <div class="fold-body">
            ${(progress.attempts || []).length ? `
              <div class="table-scroll table-cap"><table class="table">
                <thead><tr><th>Paper</th><th>Type</th><th>Mode</th><th>Score</th><th>Date</th><th></th></tr></thead>
                <tbody>${progress.attempts.map(a => `
                  <tr>
                    <td>${esc(a.paperTitle)}</td>
                    <td><span class="chip chip-${a.kind.toLowerCase()}">${a.kind}</span></td>
                    <td class="muted">${a.studyMode ? 'Study' : 'Exam'}</td>
                    <td><strong class="${a.percent >= 70 ? 'good' : a.percent >= 50 ? '' : 'bad'}">${a.percent}%</strong></td>
                    <td class="muted">${new Date(a.date).toLocaleDateString()}</td>
                    <td><a class="link" href="#/results/${a.id}">Review</a></td>
                  </tr>`).join('')}</tbody>
              </table></div>` : `<p class="muted">Nothing yet — your history builds as you complete sets.</p>`}
            </div>
          </details>
        </div>

        <div class="card" data-animate>
          <h3 class="card-title">Change password</h3>
          <form id="pw-form" class="pw-form" novalidate>
            <label class="field"><span>New password</span>
              <input type="password" name="p1" autocomplete="new-password" placeholder="At least 8 characters" required></label>
            <label class="field"><span>Confirm new password</span>
              <input type="password" name="p2" autocomplete="new-password" placeholder="Repeat it" required></label>
            <label class="ak-check"><input type="checkbox" name="others" checked>
              <span>Also sign me out on my other devices</span></label>
            <p class="form-error" id="pw-error" role="alert" hidden></p>
            <button class="btn btn-primary" type="submit">Update password</button>
            <p class="save-note" id="pw-note" hidden>Password updated ✓</p>
          </form>
        </div>

        <div class="card" data-animate>
          <h3 class="card-title">Profile picture</h3>
          <p class="muted">Shown beside everything you post in the tea room, so friends recognise you at a glance.</p>
          <div class="avatar-row">
            <div class="avatar-preview" id="avatar-prev">${user.avatar
              ? `<img src="${esc(user.avatar)}" alt="Your picture">`
              : `<span>${esc((user.name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase())}</span>`}</div>
            <div class="avatar-acts">
              <label class="btn btn-gold btn-sm" style="cursor:pointer">⬆ Upload a picture
                <input type="file" id="avatar-file" accept="image/*" hidden></label>
              <span class="dev-status" id="avatar-msg"></span>
              <p class="muted tiny">A square photo works best. Max 4 MB.</p>
            </div>
          </div>
        </div>

        <div class="card pl-profile" data-animate>
          <h3 class="card-title">⭐ Subscription</h3>
          <p class="muted">${user.subscribed
            ? 'You are subscribed. See what renews when, or cancel.'
            : 'Subscribe to a course for its full bank — paid monthly by card through PayHere, cancel any time.'}</p>
          <a class="btn btn-primary btn-sm" href="#/subscription" id="pl-prof-link">${user.subscribed ? 'Manage subscription →' : 'See plans →'}</a>
        </div>

        <div class="card wl-profile" data-animate>
          <h3 class="card-title">💳 Billing &amp; balance</h3>
          <p class="muted">AUREUM runs on a prepaid balance in rupees. Top up by uploading a bank slip; every AI call
            is metered and drawn from it.</p>
          <div class="wl-profile-row">
            <span class="wl-profile-bal" id="wl-prof-bal">…</span>
            <a class="btn btn-gold btn-sm" href="#/billing">Open billing &amp; top up →</a>
          </div>
        </div>

        <div class="card" data-animate>
          <h3 class="card-title">Appearance</h3>
          <p class="muted">Everything about how AUREUM looks. Your choices are saved on this device at once and follow your
            account to any other. The same controls sit behind the <strong>⚙</strong> button in the bottom-left corner of
            every page, so you can change them without coming back here.</p>
          <div id="ap-profile-panel"></div>
          <label class="pref-toggle" style="margin-top:14px">
            <span><strong>🌐 Where web searches open</strong><br><span class="muted tiny">Used by “Search the web” in the AI tutor. A side window keeps the question on screen beside the source.</span></span>
            <select class="sel" id="websearch-mode">
              <option value="tab" ${webPref !== 'inline' ? 'selected' : ''}>New tab</option>
              <option value="inline" ${webPref === 'inline' ? 'selected' : ''}>Side window</option>
            </select>
          </label>
          <p class="save-note" id="appearance-note" hidden>Saved ✓</p>
        </div>

        <div class="card" data-animate>
          <h3 class="card-title">AUREUM AI ecosystem</h3>
          <p class="muted">Keep Gemini, ChatGPT, NotebookLM, Claude, Perplexity or Grok open beside AUREUM. A dock appears
            on the left, the page makes room for it, and a <strong>📋 Copy question</strong> button appears under every
            question so you can paste the stem and options straight into the model — without the answer, rationale or hook,
            so you are asking it cold.</p>
          <label class="pref-toggle" style="margin-top:12px">
            <span><strong>✦ Turn the ecosystem on</strong><br><span class="muted tiny">Adds the AI dock, the resizable split and the copy button. Nothing changes for anyone else.</span></span>
            <label class="dev-flag"><input type="checkbox" id="eco-toggle" ${(typeof Ecosystem !== 'undefined' && Ecosystem.enabled()) ? 'checked' : ''}><span></span></label>
          </label>
          <p class="muted tiny eco-caveat">Those platforms send headers that forbid any website from displaying them in a
            frame, so AUREUM opens each one in a companion window it positions beside your browser and re-uses when you
            switch platform. On iPad, Safari makes it a tab instead — use iPadOS Split View for a true side-by-side.</p>
          <p class="save-note" id="eco-note-saved" hidden>Saved ✓</p>
        </div>

        <div class="card danger-zone" data-animate>
          <h3 class="card-title">Data</h3>
          <p class="muted">${Backend.mode === 'cloud' ? 'Synced to your account across devices.' : 'Stored in this browser.'}</p>
          <button class="btn btn-ghost" id="export-data">Export my data (JSON)</button>
          <button class="btn btn-danger" id="reset-progress">Reset all progress</button>
        </div>
      </section>`;

    view.querySelectorAll('input[data-pref]').forEach(cb => cb.addEventListener('change', async () => {
      cb.disabled = true;
      try {
        await Backend.setPref(cb.dataset.pref, cb.checked);
        if (cb.checked) touchUse(cb.dataset.pref);          // start the 5-min activity clock
        const fresh = await Backend.currentUser();          // re-read → nav updates instantly
        renderNav(fresh);
        const note = view.querySelector('#pref-note'); note.hidden = false; setTimeout(() => note.hidden = true, 1800);
      } catch (e2) { cb.checked = !cb.checked; alert('Could not save: ' + (e2.message || e2)); }
      cb.disabled = false;
    }));

    renderAiUsage(view.querySelector('#ai-usage-body'), user);

    { const pf = view.querySelector('#pw-form');
      if (pf) { AuthKit.wirePassword(pf.p1, { meter: true, hints: () => ({ email: user.email, name: user.name }) }); AuthKit.wirePassword(pf.p2); } }
    view.querySelector('#pw-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const f = new FormData(e.target), errBox = view.querySelector('#pw-error'), note = view.querySelector('#pw-note');
      errBox.hidden = true; note.hidden = true;
      /* The same rule as sign-up and reset — AuthKit.strength, decided once. */
      const r = AuthKit.strength(f.get('p1'), { email: user.email, name: user.name });
      if (!r.ok) { errBox.textContent = r.problems[0]; errBox.hidden = false; return; }
      if (f.get('p1') !== f.get('p2')) { errBox.textContent = 'The two passwords do not match.'; errBox.hidden = false; return; }
      const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        await Backend.updatePassword(f.get('p1'));
        let others = false;
        if (f.get('others')) { try { await Backend.signOutOthers(); others = true; } catch { /* changed either way */ } }
        e.target.reset(); e.target.p1.dispatchEvent(new Event('input'));
        note.textContent = others ? 'Password updated ✓ — your other devices are signed out' : 'Password updated ✓';
        note.hidden = false; setTimeout(() => note.hidden = true, 3500);
      }
      catch (err) { showAuthError(errBox, err); }
      btn.disabled = false;
    });

    async function saveAppearancePref(patch) {
      const note = view.querySelector('#appearance-note');
      try {
        const prefs = Object.assign({}, (await Backend.currentUser())?.prefs, patch);
        await Backend.updateProfile({ prefs }); invalidateUser();
        if (note) { note.hidden = false; setTimeout(() => note.hidden = true, 1500); }
      } catch (e) { /* localStorage already holds it for this device */ }
    }
    view.querySelector('#avatar-file')?.addEventListener('change', async e => {
      const f = e.target.files[0]; if (!f) return;
      const msg = view.querySelector('#avatar-msg');
      if (f.size > 4 * 1048576) { msg.innerHTML = '<span class="bad">That image is over 4 MB.</span>'; return; }
      msg.textContent = 'Uploading…'; msg.className = 'dev-status';
      try {
        const url = await Backend.uploadAvatar(f);
        view.querySelector('#avatar-prev').innerHTML = `<img src="${esc(url)}" alt="Your picture">`;
        msg.innerHTML = '<span class="good">✓ Saved</span>';
        invalidateUser();
      } catch (err) { msg.innerHTML = `<span class="bad">${esc(err.message || err)}</span>`; }
      e.target.value = '';
    });
    // the prepaid balance, fetched after the page is up
    (async () => {
      try {
        const b = typeof Wallet !== 'undefined' ? await Wallet.badge() : null;
        const el = view.querySelector('#wl-prof-bal');
        if (el && b) { el.textContent = b.text; el.classList.toggle('is-empty', b.empty); }
        else if (el) el.textContent = '—';
      } catch { const el = view.querySelector('#wl-prof-bal'); if (el) el.textContent = '—'; }
    })();

    // one panel definition, used here and in the bottom-left dock
    const apHost = view.querySelector('#ap-profile-panel');
    if (apHost) { apHost.innerHTML = Appearance.panelHTML({ openColors: false }); Appearance.wire(apHost); }
    view.querySelector('#eco-toggle')?.addEventListener('change', e => {
      if (typeof Ecosystem !== 'undefined') Ecosystem.setEnabled(e.target.checked);
      saveAppearancePref({ aiEcosystem: e.target.checked });
      const note = view.querySelector('#eco-note-saved');
      if (note) { note.hidden = false; setTimeout(() => note.hidden = true, 1500); }
    });
    view.querySelector('#websearch-mode')?.addEventListener('change', e => {
      if (typeof AI !== 'undefined' && AI.setWebMode) AI.setWebMode(e.target.value);
      const note = view.querySelector('#appearance-note');
      if (note) { note.hidden = false; setTimeout(() => note.hidden = true, 1500); }
    });

    // The history table is long; remember whether it was left open so the
    // cards below it (picture, appearance) stay within easy reach.
    const fold = view.querySelector('#history-fold');
    if (fold) {
      try { fold.open = localStorage.getItem('aureum.history.open') === '1'; } catch {}
      fold.addEventListener('toggle', () => {
        try { localStorage.setItem('aureum.history.open', fold.open ? '1' : '0'); } catch {}
      });
    }

    view.querySelector('#position-picker').addEventListener('click', async e => {
      const btn = e.target.closest('.pos-btn'); if (!btn) return;
      view.querySelectorAll('.pos-btn').forEach(b => b.classList.toggle('active', b === btn));
      await Backend.updateProfile({ position: btn.dataset.pos });
      const note = view.querySelector('#pos-note'); note.hidden = false; setTimeout(() => note.hidden = true, 1800);
    });

    /* CHANGING COURSE IS ALLOWED TO FAIL, and must say so. The database
       decides whether this person may enrol — a course that is not open
       is refused there — so the radio is put back where it was rather
       than left lit next to content that never arrives. */
    /* Shown by the repaint that the switch caused, then spent — so a later
       visit to the profile does not claim something was just saved. */
    if (courseSaved) {
      courseSaved = false;
      const n = view.querySelector('#course-note');
      if (n) setTimeout(() => { n.hidden = true; }, 2400);
    }

    const courseHost = view.querySelector('#course-card');
    if (courseHost && courseHost.querySelector('input[type=radio]')) {
      Course.wirePicker(courseHost);
      courseHost.addEventListener('change', async e => {
        const r = e.target.closest('input[type=radio]'); if (!r) return;
        const was = Course.currentId();
        const err = courseHost.querySelector('#course-err'); err.hidden = true;
        courseHost.querySelectorAll('input[type=radio]').forEach(i => i.disabled = true);
        try {
          await Course.choose(r.value);
          /* Repaint the page rather than just this card: the grade list
             belongs to the course too, and leaving "Registrar / Senior
             Registrar" on screen under a course that has neither is the
             same wrong answer in a smaller place.

             The confirmation is carried ACROSS the repaint rather than
             shown before it. A "Saved ✓" that a redraw wipes half a second
             later is worse than none: the candidate sees the page flicker
             and cannot tell whether it took. */
          courseSaved = true;
          route();
        } catch (ex) {
          err.textContent = ex.message; err.hidden = false;
          /* Put the radio back by hand. Re-dispatching `change` would
             re-enter this very handler and try to save again. */
          const back = courseHost.querySelector(`input[value="${CSS.escape(was)}"]`);
          if (back) {
            back.checked = true;
            courseHost.querySelectorAll('.tk-opt').forEach(o => o.classList.toggle('is-on', o.contains(back)));
          }
        } finally {
          courseHost.querySelectorAll('input[type=radio]').forEach(i => i.disabled = false);
        }
      });
    }

    view.querySelector('#export-data').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify({ user: { name: user.name, email: user.email, position: user.position }, progress }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'aureum-progress.json'; a.click(); URL.revokeObjectURL(a.href);
    });
    view.querySelector('#reset-progress').addEventListener('click', async () => {
      if (confirm('Erase all attempts, XP and streaks? This cannot be undone.')) { await Backend.resetProgress(); route(); }
    });
  }

  /* ================= profile: AI usage & billing ================= */

  async function renderAiUsage(host, user) {
    if (!host) return;
    if (Backend.mode !== 'cloud') {
      host.innerHTML = `<p class="muted">AI usage tracking runs on the live site (cloud backend). Nothing is metered in local mode.</p>`;
      return;
    }
    let myRows = [], counts = { all: 1, simulator: 1, dev: 1 }, sharedRows = [], features = {};
    try {
      await Billing.loadRates();                 // dev's rate card before pricing anything
      [myRows, counts, sharedRows, features] = await Promise.all([
        Backend.listMyTokenUsage(),
        Backend.getEligibleCounts(),
        Backend.listSharedUsage().catch(() => []),
        Backend.getAiFeatures().catch(() => ({}))
      ]);
    } catch (e) {
      host.innerHTML = `<p class="bad">Could not load your AI usage — ${esc(e.message || e)}<br>
        <span class="muted tiny">If this is a fresh deployment, the updated supabase/schema.sql needs to be run once.</span></p>`;
      return;
    }
    const sharedCtx = { rows: sharedRows, features, counts, selfUser: user };
    const month = new Date().toISOString().slice(0, 7);
    const sumM = Billing.mySummary(user, myRows, sharedCtx, month);
    const sumAll = Billing.mySummary(user, myRows, sharedCtx, null);

    if (!myRows.length && !sumAll.sharedTotal) {
      host.innerHTML = `<p class="muted">You haven't used any AI features yet — ask the tutor a question, generate flashcards, or run a mock coach, and your metered usage and cost will appear here.</p>`;
      return;
    }

    // combined mechanism list (personal + your share of shared pools), all-time
    const mechAll = [
      ...sumAll.personal.map(l => ({ ...l, kind: 'personal' })),
      ...sumAll.shared.map(l => ({ feature: l.feature, label: l.label, icon: Billing.featureIcon(l.feature), cost: l.cost, n: l.n, kind: 'shared' }))
    ].sort((a, b) => b.cost - a.cost);

    /* Month-by-month ledger: personal spend plus this user's share of the
       shared pools, so "what did AI cost me in June?" has an answer rather
       than only "this month" and a running total. */
    const thisMonthKey = new Date().toISOString().slice(0, 7);
    const monthKeys = [...new Set([
      ...myRows.map(r => String(r.day).slice(0, 7)),
      ...(sharedCtx?.rows || []).map(r => String(r.day).slice(0, 7))
    ])].filter(Boolean).sort().reverse();
    const monthRows = monthKeys.map(month => {
      const sum = Billing.summarise(myRows.filter(r => String(r.day).slice(0, 7) === month));
      const shared = Billing.sharedLines(user, sharedCtx, month).reduce((a, l) => a + l.cost, 0);
      return {
        month, label: Billing.monthLabel ? Billing.monthLabel(month) : month,
        calls: sum.calls, tokens: sum.inputTokens + sum.outputTokens,
        personal: sum.total, shared, total: sum.total + shared
      };
    });
    const allTime = monthRows.reduce((a, r) => ({
      calls: a.calls + r.calls, tokens: a.tokens + r.tokens,
      personal: a.personal + r.personal, shared: a.shared + r.shared, total: a.total + r.total
    }), { calls: 0, tokens: 0, personal: 0, shared: 0, total: 0 });

    // 30-day cost sparkline (personal spend)
    const series = Billing.dailyCost(myRows, 30);
    const maxDay = Math.max(...series.map(d => d.cost), 0.0001);
    const spark = series.map((d, i) => {
      const h = Math.max(1, Math.round((d.cost / maxDay) * 42));
      return `<rect x="${i * 8}" y="${46 - h}" width="6" height="${h}" rx="1.5" fill="${d.cost > 0 ? 'var(--teal)' : 'var(--hairline)'}"><title>${d.day}: ${Billing.usd(d.cost, 4)}</title></rect>`;
    }).join('');

    host.innerHTML = `
      <p class="muted">Every AI call you make is metered from the provider's own token counts — the same billing-grade data behind your invoice. Nothing here is estimated.</p>
      <div class="dev-users-stats aiu-stats">
        <div><strong>${Billing.usd(sumM.total)}</strong><span>This month</span></div>
        <div><strong>${Billing.usd(sumAll.total)}</strong><span>All time</span></div>
        <div><strong>${Billing.fmtInt(sumM.tokens)}</strong><span>Tokens this month</span></div>
        <div><strong>${Billing.fmtInt(sumM.calls)}</strong><span>AI calls this month</span></div>
      </div>

      <h4 class="aiu-sub">Where your spend goes${' '}<span class="muted tiny">(all time)</span></h4>
      <div class="aiu-mechs">
        ${mechAll.length ? mechAll.map(l => `
          <div class="aiu-mech">
            <span class="aiu-mech-name">${l.icon} ${esc(l.label)}${l.kind === 'shared' ? ` <span class="muted tiny">shared · your 1/${l.n}</span>` : ''}</span>
            <div class="aiu-bar"><span style="width:${Math.round((l.cost / (mechAll[0].cost || 1)) * 100)}%"></span></div>
            <span class="aiu-mech-cost">${Billing.usd(l.cost, l.cost < 0.1 ? 4 : 2)}</span>
          </div>`).join('') : `<p class="muted">No spend yet.</p>`}
      </div>

      <h4 class="aiu-sub">Month by month</h4>
      <div class="table-scroll"><table class="table aiu-months">
        <thead><tr><th>Month</th><th class="num">Calls</th><th class="num">Tokens</th><th class="num">Personal</th><th class="num">Shared</th><th class="num">Total</th></tr></thead>
        <tbody>${monthRows.length ? monthRows.map(r => `
          <tr class="${r.month === thisMonthKey ? 'is-current' : ''}">
            <td>${esc(r.label)}${r.month === thisMonthKey ? ' <span class="muted tiny">(this month)</span>' : ''}</td>
            <td class="num">${Billing.fmtInt(r.calls)}</td>
            <td class="num">${Billing.fmtInt(r.tokens)}</td>
            <td class="num">${Billing.usd(r.personal, r.personal < 0.1 ? 4 : 2)}</td>
            <td class="num">${Billing.usd(r.shared, r.shared < 0.1 ? 4 : 2)}</td>
            <td class="num"><strong>${Billing.usd(r.total, r.total < 0.1 ? 4 : 2)}</strong></td>
          </tr>`).join('') : '<tr><td colspan="6" class="muted">No metered months yet.</td></tr>'}
        </tbody>
        <tfoot><tr><th>All time</th><th class="num">${Billing.fmtInt(allTime.calls)}</th><th class="num">${Billing.fmtInt(allTime.tokens)}</th>
          <th class="num">${Billing.usd(allTime.personal, 2)}</th><th class="num">${Billing.usd(allTime.shared, 2)}</th>
          <th class="num"><strong>${Billing.usd(allTime.total, 2)}</strong></th></tr></tfoot>
      </table></div>

      <h4 class="aiu-sub">Last 30 days</h4>
      <svg class="aiu-spark" viewBox="0 0 240 48" preserveAspectRatio="none" role="img" aria-label="Daily AI cost, last 30 days">${spark}</svg>

      <h4 class="aiu-sub">Current rates <span class="muted tiny">· USD per 1,000,000 tokens</span></h4>
      <div class="table-scroll"><table class="table aiu-rates">
        <thead><tr><th>Model</th><th class="num">Input</th><th class="num">Output</th></tr></thead>
        <tbody>${Billing.rateCard().filter(r => !/\(retired\)/i.test(r.label)).map(r => `
          <tr><td>${esc(r.label)}</td><td class="num">$${r.in.toFixed(2)}</td><td class="num">$${r.out.toFixed(2)}</td></tr>`).join('')}</tbody>
      </table></div>
      <p class="tiny muted">Providers report token counts only — never a price — so every cost here is computed from these rates. They are billed at cost, never marked up.</p>

      <div class="aiu-actions">
        <button class="btn btn-gold btn-sm" id="aiu-bill">🧾 Generate my invoice</button>
        <span class="muted tiny">Downloadable as JPEG / PNG / PDF, any month.</span>
      </div>
      <p class="tiny muted aiu-note">💡 <strong>Personal</strong> costs (tutor, coach, flashcards) are your own token use. <strong>Shared</strong> costs are your equal fraction of platform-wide AI jobs (e.g. question tagging), split across eligible users — never marked up.</p>`;

    host.querySelector('#aiu-bill').addEventListener('click', () => Billing.openBillModal(user, myRows, sharedCtx));
  }

  /* ================= dashboard: mocks, OSCE and the calendar ================= */

  const meanOf = list => list.length ? Math.round(list.reduce((n, x) => n + x, 0) / list.length) : 0;
  /* A row of figures over a chart. `delta` is points gained or lost, said in
     words beside an arrow, so it never rests on the colour alone. */
  const figure = (n, label, delta) => `<div><strong>${n}</strong><span>${label}</span>${delta == null ? '' :
    `<em class="${delta > 0 ? 'good' : delta < 0 ? 'bad' : ''}">${delta ? Icon.svg(delta > 0 ? 'up' : 'down') : ''}${
      delta > 0 ? `up ${delta} points` : delta < 0 ? `down ${-delta} points` : 'no change'}</em>`}</div>`;
  /* The last five against the five before them. All of history as the other
     half would call anybody who has improved once "rising" for ever. */
  const lately = list => list.length < 6 ? null : meanOf(list.slice(-5)) - meanOf(list.slice(-10, -5));

  function renderMockProgress(host, mocks) {
    if (!host || !mocks.length) return;
    const list = mocks.slice().reverse(), pc = list.map(m => m.percent);
    const xp = list.reduce((n, m) => n + (m.xpGained || 0), 0);
    host.innerHTML = `
      <div class="card prog-card" data-animate>
        <div class="prog-head"><div><h2 class="card-title">Mock exams</h2>
          <p class="muted">Every full mock you have finished on this course.</p></div>
          <a class="link" href="#/simulator">Open the simulator</a></div>
        <div class="figures">
          ${figure(list.length, list.length === 1 ? 'mock finished' : 'mocks finished')}
          ${figure(meanOf(pc.slice(-5)) + '%', pc.length > 5 ? 'average of the last 5' : 'average', lately(pc))}
          ${figure(Math.max(...pc) + '%', 'best score')}
          ${figure(`${pc.filter(p => p >= 70).length} of ${pc.length}`, 'at or above 70%')}
          ${xp ? figure('+' + xp.toLocaleString(), 'XP earned') : ''}
        </div>
        <div id="mock-line"></div>
      </div>`;
    Charts.timeline(host.querySelector('#mock-line'), list.map((m, i) => ({ date: m.date, percent: m.percent, title: m.title || `Mock ${i + 1}` })),
      { noun: 'mock', empty: 'Finish one more mock and your line appears here.' });
    FX.viewIn?.(host);
  }

  function renderOsceProgress(host, rows) {
    if (!host || !rows.length) return;
    const pc = rows.map(r => r.percent), marked = rows.find(r => r.passMark != null && r.max);
    const pass = marked ? Math.round(marked.passMark / marked.max * 100) : 70;
    /* A station sat three times is one station: what matters is how it went
       last. Anything whose latest try fell short is worth another go. */
    const last = new Map(); rows.forEach(r => last.set(r.station, r));
    const again = [...last.values()].filter(r => !r.pass).sort((a, b) => a.percent - b.percent).slice(0, 5);
    const line = r => `
      <a class="st-row" href="#/osce/result/${encodeURIComponent(r.id)}">
        <span class="st-name">${esc(r.station)}</span>${scorePill(r.percent)}
        <span class="readiness-bar has-pass" style="--pass:${pass}%"><span style="width:${r.percent}%"></span></span></a>`;
    host.innerHTML = `
      <div class="card prog-card" data-animate>
        <div class="prog-head"><div><h2 class="card-title">OSCE stations</h2>
          <p class="muted">Every station you have had marked.</p></div>
          <a class="link" href="#/osce">Open the stations</a></div>
        <div class="figures">
          ${figure(rows.length, rows.length === 1 ? 'station marked' : 'stations marked')}
          ${figure(meanOf(pc.slice(-5)) + '%', pc.length > 5 ? 'average of the last 5' : 'average', lately(pc))}
          ${figure(Math.max(...pc) + '%', 'best score')}
          ${figure(`${rows.filter(r => r.pass).length} of ${rows.length}`, 'passed')}
        </div>
        <div class="prog-two">
          <section><h3>Station by station</h3><div id="os-line"></div></section>
          <section><h3>Where your scores sit</h3><div id="os-spread"></div></section>
        </div>
        <div class="prog-two">
          <section><h3>Latest</h3>${rows.slice(-5).reverse().map(line).join('')}</section>
          <section><h3>Worth another go</h3>${again.length ? again.map(line).join('') : '<p class="muted">Every station you have sat was passed on its last try.</p>'}</section>
        </div>
      </div>`;
    Charts.timeline(host.querySelector('#os-line'), rows.map(r => ({ date: r.created, percent: r.percent, title: r.station,
      note: r.max ? `${r.total} of ${r.max} marks` : '', href: '#/osce/result/' + encodeURIComponent(r.id) })),
      { noun: 'station', pass, empty: 'Finish one more station and your line appears here.' });
    Charts.spread(host.querySelector('#os-spread'), pc, { noun: 'station', pass });
    FX.viewIn?.(host);
  }

  function renderPracticeDays(host, attempts, mocks, osce) {
    const days = new Map();
    const put = (t, what) => { if (!t || isNaN(new Date(t))) return; const k = Charts.dayKey(t); if (!days.has(k)) days.set(k, []); days.get(k).push(what); };
    attempts.forEach(a => put(a.date, 'set')); mocks.forEach(m => put(m.date, 'mock')); osce.forEach(r => put(r.created, 'station'));
    if (!host || !days.size) return;
    const month = Date.now() - 29 * 864e5;
    const recent = [...days].filter(([k]) => new Date(k + 'T12:00') >= month).length;
    host.innerHTML = `
      <div class="card prog-card" data-animate>
        <div class="prog-head"><div><h2 class="card-title">Practice calendar</h2>
          <p class="muted">You practised on ${recent} of the last 30 days. Sets, mocks and stations all count.</p></div></div>
        <div id="day-grid"></div>
      </div>`;
    Charts.calendar(host.querySelector('#day-grid'), days);
    FX.viewIn?.(host);
  }

  /* ================= My mistakes (per-mock AI decks + weakness log) ================= */

  async function renderMistakeDeck(deckId, user) {
    if (!canUse(user, 'simulator')) return renderLocked('My mistakes');
    await Flashcards.renderDeck(view, deckId, user);
  }

  async function renderMistakes(user) {
    if (!canUse(user, 'simulator')) return renderLocked('My mistakes');
    view.innerHTML = `
      <section class="page">
        <header data-animate>
          <p class="kicker">MY MISTAKES · TURN LOSSES INTO MARKS</p>
          <h1 class="page-title">Mistake lab</h1>
          <p class="muted">Everything you've got wrong, weaponised: per-mock AI flashcard decks, your weakness map, and a
            study checklist that feeds straight into the next mock's design.</p>
        </header>
        <div id="mk-body"><p class="muted">Analysing your history…</p></div>
      </section>`;
    injectLibNav('mistakes', user);
    FX.viewIn(view);

    let mocks = [], decks = [], hist = null;
    try { mocks = ((await Backend.listMockResults()) || []); } catch { mocks = []; }
    /* One definition of "a deck built from my mistakes", in Flashcards —
       this page and the deck library both ask it, so the two cannot
       disagree about which decks those are. */
    try { decks = await Flashcards.mine(); } catch { decks = []; }
    try { hist = await Simulator.loadHistory(); } catch { hist = { bucketAgg: {} }; }
    const studied = Object.assign({}, user.prefs?.studiedAreas || {});

    // wrong answers per topic across every mock (raw counts)
    const wrongBy = {};
    let totalWrong = 0, totalScored = 0;
    mocks.forEach(m => (m.detail || []).forEach(d => {
      if (d.excluded) return;
      totalScored++;
      if (!d.isCorrect && d.chosen != null) { totalWrong++; const b = d.bucket || '(other)'; wrongBy[b] = (wrongBy[b] || 0) + 1; }
    }));
    const wrongTop = Object.entries(wrongBy).map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n).slice(0, 10);
    const maxWrong = Math.max(...wrongTop.map(w => w.n), 1);

    // weakness list: decayed accuracy < 70% with evidence
    const weak = Object.entries(hist.bucketAgg || {})
      .filter(([, a]) => (a.rawSeen || 0) >= 3 && a.seen > 0 && (a.correct / a.seen) < 0.7)
      .map(([label, a]) => ({ label, pct: Math.round((a.correct / a.seen) * 100) }))
      .sort((x, y) => x.pct - y.pct);

    const cardsTotal = decks.reduce((s, d) => s + (d.cardCount || d.content?.cards?.length || 0), 0);
    const body = view.querySelector('#mk-body');
    body.innerHTML = `
      <div class="dev-users-stats mk-stats" data-animate>
        <div><strong>${totalWrong}</strong><span>Mistakes logged</span></div>
        <div><strong>${totalScored ? Math.round(((totalScored - totalWrong) / totalScored) * 100) + '%' : '—'}</strong><span>Overall accuracy</span></div>
        <div><strong>${decks.length}</strong><span>AI mistake decks</span></div>
        <div><strong>${weak.length}</strong><span>Weak areas open</span></div>
      </div>

      ${weak.length ? `
      <div class="card" data-animate>
        <h3 class="card-title">🎯 Weakness checklist</h3>
        <p class="muted">Tick an area once you've studied it — the next mock's weakness screen uses this to decide
          whether to test you there again.</p>
        <div class="mk-weak-list">${weak.map(w => `
          <label class="mk-weak-row ${studied[w.label] ? 'is-studied' : ''}">
            <input type="checkbox" data-studied="${esc(w.label)}" ${studied[w.label] ? 'checked' : ''}>
            <span class="mk-weak-name">${esc(w.label)}</span>
            <span class="mk-weak-pct ${w.pct < 50 ? 'bad' : ''}">${w.pct}%</span>
            <span class="mk-weak-state">${studied[w.label] ? '✓ studied' : 'to study'}</span>
          </label>`).join('')}</div>
        <p class="save-note" id="mk-note" hidden>Saved ✓</p>
      </div>` : ''}

      ${wrongTop.length ? `
      <div class="card" data-animate>
        <h3 class="card-title">Where the marks leaked</h3>
        <div class="mk-bars">${wrongTop.map(w => `
          <div class="mk-bar-row">
            <span class="mk-bar-label">${esc(w.label)}</span>
            <div class="mk-bar"><span style="width:${Math.round((w.n / maxWrong) * 100)}%"></span></div>
            <span class="mk-bar-n">${w.n}</span>
          </div>`).join('')}</div>
      </div>` : ''}

      <div class="card" data-animate>
        <h3 class="card-title">🃏 AI mistake decks — one per paper</h3>
        <p class="muted">Cards the AI wrote from YOUR wrong answers, kept separate per mock so you can revisit each sitting.
          They run in the full spaced-repetition engine.</p>
        ${decks.length ? `<div class="mk-decks">${decks.map(d => `
          <a class="mk-deck" href="#/mistakes/deck/${encodeURIComponent(d.id)}">
            <span class="mk-deck-ico">🃏</span>
            <span class="mk-deck-title">${esc(d.title)}</span>
            <span class="mk-deck-meta">${d.cardCount || d.content?.cards?.length || 0} cards</span>
          </a>`).join('')}</div>`
        : `<p class="muted">No decks yet — finish a mock, then use “Turn mistakes into flashcards” on the results page.</p>`}
      </div>`;

    body.querySelectorAll('[data-studied]').forEach(cb => cb.addEventListener('change', async () => {
      const label = cb.dataset.studied;
      if (cb.checked) studied[label] = new Date().toISOString().slice(0, 10); else delete studied[label];
      const row = cb.closest('.mk-weak-row');
      row.classList.toggle('is-studied', cb.checked);
      row.querySelector('.mk-weak-state').textContent = cb.checked ? '✓ studied' : 'to study';
      try {
        const prefs = Object.assign({}, (await Backend.currentUser())?.prefs, { studiedAreas: studied });
        await Backend.updateProfile({ prefs });
        const note = body.querySelector('#mk-note'); if (note) { note.hidden = false; setTimeout(() => note.hidden = true, 1500); }
      } catch (e) { alert('Could not save: ' + (e.message || e)); }
    }));
  }

  /* ================= the editor panel =================

     ONE PLACE FOR THE PEOPLE WHO MAINTAIN THE BANK. Until v122 this was
     "Peer review", in everybody's menu, and open to every signed-in
     candidate. That was the right shape when there was one author and no
     one to delegate to. It is the wrong shape now: `editor` has been a
     granted role since v114, and the work behind this door is the work an
     editor will be paid for, counted per person.

     WHAT DID NOT MOVE. Flagging. A candidate still marks a question they
     doubt while they are practising, which is the only moment they know it
     is wrong. What went behind the role is ANSWERING a flag, not raising
     one — so the loop that keeps the bank honest still starts with whoever
     noticed.

     The panel is built with room for its second section from the start:
     Question review lands next to Flagged in the next release, and a
     sub-navigation that holds one tab today is cheaper than a hub page
     that costs a click to get through. */

  /* A box as tall as its text, so nothing hides behind a scrollbar. */
  const grow = el => { el.style.height = 'auto'; el.style.height = (el.scrollHeight + 2) + 'px'; };

  const EDITOR_SECTIONS = [
    { id: 'review', label: 'Question review', hash: '#/editor/review' },
    { id: 'flagged', label: 'Flagged questions', hash: '#/editor/flagged' }
  ];

  function editorSubnav(active) {
    return `<nav class="lib-subnav" aria-label="Editor" data-animate>
      ${EDITOR_SECTIONS.map(s => `<a href="${s.hash}" class="lib-tab ed-tab${s.id === active ? ' active' : ''}"${s.id === active ? ' aria-current="page"' : ''}>${s.label}</a>`).join('')}
    </nav>`;
  }

  async function renderEditor(section, user) {
    /* THE GATE. The nav link is not drawn for a candidate, so the only way
       here is a bookmark or a link somebody pasted — which means the person
       arriving is not doing anything wrong and should be told plainly, not
       bounced to the dashboard wondering what they clicked.

       This is not the security either: the database decides what may be
       written, in the policies that call is_editor(). This decides what is
       worth drawing. */
    if (!(user.isEditor || devOnly(user))) {
      view.innerHTML = `
        <section class="page narrow" data-animate>
          <header><h1 class="page-title">This part is for the editors</h1></header>
          <div class="card">
            <p class="muted">The editor panel is where the people who maintain the question bank answer flags and
              review new sets before anyone sits them. It is granted by the site owner.</p>
            <p class="muted"><strong>Flagging a question does not need it.</strong> If something looks wrong while
              you are practising, flag it there. That is what brings it here.</p>
            <a class="btn btn-gold" href="#/library">Back to the question bank</a>
          </div>
        </section>`;
      FX.viewIn(view);
      return;
    }
    if (section === 'review' || !section) return renderEditorReview(user);
    return renderEditorFlagged(user, section);
  }

  /* ---------------- the review queue ----------------

     A SET AT A TIME, because that is how questions arrive: somebody
     imports a paper or writes a station, and the unit of work is the whole
     thing. A queue of four hundred loose questions is a queue nobody
     starts. */
  /* Kept outside the render, so coming back from a set lands on the same list. */
  const queueView = { kind: '', q: '', course: '', shut: new Set() };
  async function renderEditorReview(user) {
    view.innerHTML = `
      <section class="page page-wide">
        ${editorSubnav('review')}
        <header class="page-head" data-animate>
          <h1 class="page-title">Sets waiting to be read</h1>
          <p class="muted">A new set reaches candidates only after an editor has read it and submitted it.</p>
        </header>
        <div id="er-tally"></div>
        <div id="er-list" data-animate><p class="muted">Loading…</p></div>
      </section>`;
    FX.viewIn(view);

    const host = view.querySelector('#er-list');
    let sets = [];
    try { sets = (await Backend.listForReview()) || []; }
    catch (e) { host.innerHTML = `<p class="bad">${esc(e.message || e)}</p>`; return; }

    /* THE TALLY IS WHAT A PAYMENT CONVERSATION RUNS ON, so an editor can
       see their own without asking anybody. It is counted from the work —
       one row per question they have been through — and there is no number
       anywhere that somebody can simply type. */
    const tile = (icon, tone, n, label) => `<div class="stat-tile">${Icon.tile(icon, tone)}<div><strong>${n}</strong><span>${label}</span></div></div>`;
    const waiting = sets.reduce((n, x) => n + (x.questionCount || 0), 0);
    let counts = [];
    try { counts = (await Backend.reviewCounts()) || []; } catch { /* the tally is never the reason the page fails */ }
    const mine = counts.find(c => c.userId === user.id);
    view.querySelector('#er-tally').innerHTML = `
      <div class="er-stats" data-animate>
        ${tile('book', 'violet', sets.length, sets.length === 1 ? 'Set waiting' : 'Sets waiting')}
        ${tile('help', 'blue', waiting, waiting === 1 ? 'Question in it' : 'Questions in them')}
        ${tile('check', 'green', mine ? mine.n : 0, 'Reviewed by you')}
      </div>
      ${counts.length > 1 ? `<details class="card er-everyone">
        <summary>Questions reviewed by everyone <span class="cs-caret">${Icon.svg('chevron')}</span></summary>
        ${counts.map(c => `<p class="er-row"><span>${esc(c.name)}</span><strong>${c.n}</strong></p>`).join('')}
      </details>` : ''}`;

    if (!sets.length) {
      host.innerHTML = `<div class="card er-empty">${Icon.tile('check', 'green')}
        <h2 class="card-title">Nothing waiting</h2>
        <p class="muted">Every set in the bank has been read. New ones appear here when they are imported.</p></div>`;
      return;
    }
    try { await Course.load(); } catch { /* ids are shown instead */ }
    const courseOf = id => { const c = Course.byId?.(id); return (c && (c.short || c.name)) || id; };

    /* ONE LIST PER COURSE. A final MBBS surgery paper and an O&G Part 2 paper
       are read by different people, and mixed together nobody could see how
       much of either was left. A set in two courses is listed once, under the
       first: it needs reading once. Within a course that has several
       subjects the sets are split again, because that is who reads them.

       Every course, not only the open ones: a course is filled, and read,
       before it is opened. */
    const courses = Course.all();
    const homeOf = x => { const t = (x.tracks || []).filter(Boolean);
      return (courses.find(c => t.includes(c.id)) || {}).id || t[0] || ''; };
    const order = [...courses.map(c => c.id), ...new Set(sets.map(homeOf).filter(id => id && !courses.some(c => c.id === id)))];
    const lists = [['', 'Not filed under a course'], ...order.map(id => [id, courseOf(id)])]
      .map(([id, name]) => ({ id, name, all: sets.filter(x => homeOf(x) === id) })).filter(l => l.all.length);
    const kinds = [['', 'All'], ['papers', 'Question papers'], ['osce_stations', 'OSCE stations']]
      .map(([id, label]) => ({ id, label, n: sets.filter(x => !id || x.table === id).length })).filter(k => k.n);
    if (!kinds.some(k => k.id === queueView.kind)) queueView.kind = '';
    if (queueView.course && !lists.some(l => (l.id || '-') === queueView.course)) queueView.course = '';
    const dev = devOnly(user);
    host.innerHTML = `
      <div class="er-tools">
        ${sets.length > 6 ? `<div class="lib-search"><span class="lib-search-ico">${Icon.svg('search')}</span>
          <input type="search" id="er-find" placeholder="Search the sets waiting" aria-label="Search the sets waiting" autocomplete="off" value="${esc(queueView.q)}"></div>` : ''}
        ${lists.length > 1 ? `<label class="er-pick"><span>Course</span><select class="sel" id="er-course">
          <option value="">All courses (${sets.length})</option>
          ${lists.map(l => `<option value="${esc(l.id || '-')}"${(l.id || '-') === queueView.course ? ' selected' : ''}>${esc(l.name)} (${l.all.length})</option>`).join('')}</select></label>` : ''}
      </div>
      ${kinds.length > 2 ? `<div class="lib-filters" id="er-kinds">${kinds.map(k =>
        `<button type="button" class="filter-chip" data-kind="${k.id}">${k.label} <span>${k.n}</span></button>`).join('')}</div>` : ''}
      <div id="er-cards"></div>`;
    const find = host.querySelector('#er-find');
    if (!find) queueView.q = '';

    const cardOf = st => {
      const also = (st.tracks || []).filter(t => t && t !== homeOf(st)).map(courseOf);
      const where = [(st.tracks || []).length ? courseOf(homeOf(st)) : 'No course set', st.subject && (Course.byId(homeOf(st))?.subjects || []).length > 1 ? Course.subjectName(st.subject) : '',
        also.length ? 'also ' + also.join(', ') : ''].filter(Boolean).join(', ');
      const card = `
        <a class="er-card" href="#/editor/review/${encodeURIComponent(st.table)}/${encodeURIComponent(st.id)}">
          <div class="er-card-top">
            ${st.table === 'papers' ? Icon.tile('book', 'violet') : Icon.tile('mic', 'blue')}
            <span class="er-status${st.status === 'in_review' ? ' is-part' : ''}">${st.status === 'in_review' ? 'Part-read' : 'Not read yet'}</span>
          </div>
          <h3>${esc(st.title)}</h3>
          <p class="er-card-say">${esc(st.label)}, ${st.questionCount} question${st.questionCount === 1 ? '' : 's'}${st.edition > 1 ? `, edition ${st.edition}` : ''}</p>
          <p class="er-card-foot"><span>${esc(where)}</span>
            <b>Read ${Icon.svg('next')}</b></p>
        </a>`;
      return dev ? `<div class="paper-cell">${card}${SetAdmin.button(st.table, st.id, st.title)}</div>` : card;
    };
    const cardsOf = list => `<div class="er-cards">${list.map(cardOf).join('')}</div>`;

    /* FILING WHAT ARRIVED UNFILED. A set with no course is offered to
       nobody, so it is asked about here rather than in the console — by the
       same fileUnder() the console uses, so the two cannot write different
       tags. Offered for the unfiled list and for sets in a course of
       several subjects that name none of them. */
    const fileForm = (l, list, why) => `
      <form class="er-file" data-file="${esc(l.id)}">
        <p>${why}</p>
        ${l.id ? '' : `<label class="sa-f"><span>Course</span><select class="sel" name="c" required><option value="">Choose a course</option>
          ${courses.map(c => `<option value="${esc(c.id)}">${esc(c.short || c.name)}</option>`).join('')}</select></label>`}
        <label class="sa-f" ${l.id ? '' : 'hidden'}><span>Subject</span><select class="sel" name="s">${subOpts(l.id)}</select></label>
        <details class="er-which"><summary>${list.length === 1 ? 'The 1 set' : `All ${list.length} sets`} <span class="cs-caret">${Icon.svg('chevron')}</span></summary>
          ${list.map(x => `<label><input type="checkbox" name="id" value="${esc(x.table + '|' + x.id)}" checked> ${esc(x.title)}</label>`).join('')}</details>
        <button class="btn btn-primary">File them</button><span class="er-msg" role="status"></span>
      </form>`;
    const subOpts = id => { const subs = Course.byId(id)?.subjects || [];
      return subs.length > 1 ? '<option value="">Choose a subject</option>' + subs.map(x => `<option value="${esc(x)}">${esc(Course.subjectName(x))}</option>`).join('') : ''; };

    const draw = () => {
      host.querySelectorAll('[data-kind]').forEach(b => b.classList.toggle('active', b.dataset.kind === queueView.kind));
      const q = queueView.q.trim().toLowerCase();
      const fits = x => (!queueView.kind || x.table === queueView.kind) && (!q || x.title.toLowerCase().includes(q));
      const html = lists.filter(l => !queueView.course || (l.id || '-') === queueView.course).map(l => {
        const list = l.all.filter(fits); if (!list.length) return '';
        const n = list.reduce((a, x) => a + x.questionCount, 0), part = list.filter(x => x.status === 'in_review').length;
        const subs = Course.byId(l.id)?.subjects || [];
        let body;
        if (subs.length > 1) {
          const lost = list.filter(x => !subs.includes(x.subject));
          body = [['No subject set', lost], ...subs.map(id => [Course.subjectName(id), list.filter(x => x.subject === id)])]
            .filter(g => g[1].length).map(([name, g]) => `<h3 class="er-sub">${esc(name)} <span>${g.length}</span></h3>${cardsOf(g)}`).join('');
          if (lost.length) body = fileForm(l, lost, `${lost.length === 1 ? '1 set does' : lost.length + ' sets do'} not say which subject ${lost.length === 1 ? 'it is' : 'they are'} for.`) + body;
        } else body = cardsOf(list);
        if (!l.id) body = fileForm(l, list, 'Choose where these belong. Until then no candidate is offered them.') + body;
        return `<details class="er-course" data-keep="er-${esc(l.id)}" ${q || !queueView.shut.has(l.id) ? 'open' : ''}>
          <summary>${Icon.tile(l.id ? 'cap' : 'warn', l.id ? 'violet' : 'orange')}
            <span class="er-course-t"><strong>${esc(l.name)}</strong>
              <span>${list.length} set${list.length === 1 ? '' : 's'}, ${n} question${n === 1 ? '' : 's'}${part ? `, ${part} part-read` : ''}</span></span>
            <span class="cs-caret">${Icon.svg('chevron')}</span></summary>
          <div class="er-course-in">${body}</div></details>`;
      }).join('');
      host.querySelector('#er-cards').innerHTML = html || `<p class="muted">No waiting set matches that.</p>`;
      host.querySelectorAll('.er-course > summary').forEach(sm => sm.addEventListener('click', () => {
        const d = sm.parentElement, id = d.dataset.keep.slice(3);
        if (d.open) queueView.shut.add(id); else queueView.shut.delete(id);
      }));
    };
    const cardHost = host.querySelector('#er-cards');
    cardHost.addEventListener('change', e => {
      if (e.target.name !== 'c') return;
      const sel = e.target.form.elements.s; sel.innerHTML = subOpts(e.target.value);
      sel.closest('label').hidden = !sel.options.length;
    });
    cardHost.addEventListener('submit', async e => {
      const f = e.target.closest('.er-file'); if (!f) return;
      e.preventDefault();
      const msg = f.querySelector('.er-msg'), course = f.dataset.file || f.elements.c.value;
      const ids = [...f.querySelectorAll('[name=id]:checked')].map(b => b.value.split('|'));
      const fail = t => { msg.className = 'er-msg bad'; msg.textContent = t; };
      if (!course) return fail('Choose a course first.');
      if (f.elements.s.options.length && !f.elements.s.value) return fail('Choose a subject. This course has several.');
      if (!ids.length) return fail('Tick at least one set.');
      const btn = f.querySelector('button'); btn.disabled = true; msg.className = 'er-msg'; msg.textContent = 'Filing…';
      try {
        const by = {}; ids.forEach(([t, ...id]) => (by[t] || (by[t] = [])).push(id.join('|')));
        for (const t of Object.keys(by)) await Backend.fileUnder(t, by[t], [course], f.elements.s.value || Course.byId(course)?.speciality || null);
        Data.bustPapers?.(); if (typeof OSCE !== 'undefined') OSCE.bustStations?.();
        await keepPlace(() => renderEditorReview(user));
      } catch (err) { btn.disabled = false; fail(err.message || String(err)); }
    });
    if (dev) SetAdmin.wire(cardHost, () => keepPlace(() => renderEditorReview(user)));
    host.querySelector('#er-course')?.addEventListener('change', e => { queueView.course = e.target.value; draw(); });
    host.querySelector('#er-kinds')?.addEventListener('click', e => {
      const b = e.target.closest('[data-kind]'); if (!b) return;
      queueView.kind = b.dataset.kind; draw();
    });
    find?.addEventListener('input', () => { queueView.q = find.value; draw(); });
    draw();
  }

  /* ---------------- reviewing one set ----------------

     THE WHOLE DESIGN IS "DO NOT MAKE ME CLICK". An editor going through
     forty questions should finish without touching the mouse, so:

       · one question on screen, never a wall of them;
       · every field is already an input — there is no "edit" mode to enter
         and therefore no mode to forget you are in;
       · nothing is saved by pressing a button. Moving on saves, and so
         does pausing. A save button is a thing to forget, and the
         forgetting costs the work;
       · j / k or the arrow keys move, 1-9 set the answer, Enter accepts
         and moves on;
       · the count of what is left is always on screen, because the only
         question anybody has while doing this is "how much more".

     v145 — EVERY FIELD, AND SAVES THAT HAPPEN.

     The screen showed the scenario, the options and the explanation, and
     nothing else. An SBA's LEAD-IN — "Which finding MOST reliably
     indicates…?" — is the question; without it an editor is judging the
     answer to a question they cannot see. The memory hook, an EMQ's theme
     and instruction, a T/F block's lead-in: none of them were on screen.
     They were not lost — the save only ever patched the fields it showed
     — but nobody could read or correct them. Every field is shown now,
     and a field SHARED by several questions (an EMQ's options, a T/F
     lead-in) says so, because correcting it for one corrects them all.

     And the header said "Changes save as you make them" while the only
     save was inside Submit. An editor who corrected thirty questions and
     then closed the tab, followed a link, or had the phone kill the page
     lost every one, silently. Now a question saves when you move off it
     and when you pause; saves run one at a time against a WORKING COPY
     held here, so two cannot overwrite each other; and leaving with
     something unsaved asks first. Saving does not publish — an upsert
     that does not name review_status leaves it alone (protect_review_state
     in the schema) — Submit is still the only way a set goes live. */
  async function renderEditorSet(table, setId, user) {
    if (!(user.isEditor || devOnly(user))) { location.replace('#/editor'); return; }
    view.innerHTML = `<section class="page narrow"><p class="muted">Loading the set…</p></section>`;

    /* THE WORKING COPY. Every edit is written into `work` — the set as it
       is stored — and the questions on screen are re-derived from it, so
       what is shown is always exactly what will be saved. Reloading the
       set before each save, as the old screen did, reads Data.loadPaper's
       CACHE: the second save of a session would have fetched the copy
       from before the first and written it back over it. */
    let title = setId, workMeta = null, work = null;
    let questions = [], kindOf = [];

    function rebuild() {
      questions = []; kindOf = [];
      if (table === 'papers') {
        ['SBA', 'EMQ', 'TF'].forEach(k => Data.flatten(work, k).forEach(q => { questions.push(q); kindOf.push(k); }));
      } else {
        (work.questions || []).forEach((q, n) => {
          questions.push({ kind: 'OSCE', number: n + 1, stem: q.prompt || '', options: [], answer: -1,
            rationale: (q.marking_points || []).map(p => (p && typeof p === 'object') ? (p.text || '') : String(p ?? ''))
              .filter(Boolean).join('\n') });
          kindOf.push('OSCE');
        });
      }
    }

    try {
      if (table === 'papers') {
        const loaded = await Data.loadPaper(setId);
        workMeta = loaded.meta;
        work = JSON.parse(JSON.stringify(loaded.paper));
        title = work.topic || loaded.meta.title || setId;
      } else {
        const st = await Backend.getOsceStation(setId);
        if (!st) throw new Error('That station no longer exists.');
        work = JSON.parse(JSON.stringify(st));
        title = st.topic || setId;
      }
      rebuild();
    } catch (e) {
      view.innerHTML = `<section class="page narrow"><p class="bad">${esc(e.message || e)}</p>
        <a class="btn btn-ghost" href="#/editor/review">Back to the queue</a></section>`;
      return;
    }
    if (!questions.length) {
      view.innerHTML = `<section class="page narrow"><div class="card">
        <h3 class="card-title">${esc(title)}</h3>
        <p class="muted">This set has no questions in it to read.</p></div>
        <a class="btn btn-ghost" href="#/editor/review">Back to the queue</a></section>`;
      return;
    }

    /* WHERE A QUESTION LIVES IN THE SET — by Data.flatten's own rules, so
       question N here is question N there. The old save counted T/F
       statements itself and forgot that a block may keep them in `stems`,
       so on such a block an edit to statement N landed on another one. */
    function locate(n) {
      const kind = kindOf[n], num = questions[n].number;
      if (kind === 'SBA') return { q: (work.sba || work.questions || [])[num - 1], block: null, size: 1 };
      if (kind === 'OSCE') return { q: (work.questions || [])[num - 1], block: null, size: 1 };
      let c = 0;
      if (kind === 'EMQ') {
        for (const b of (work.emq || work.themes || [])) {
          for (const s of (b.stems || [])) if (++c === num) return { q: s, block: b, size: (b.stems || []).length };
        }
      }
      if (kind === 'TF') {
        for (const b of Data.tfBlocks(work)) {
          const list = Data.tfStatements(b);
          for (const s of list) if (++c === num) return { q: s, block: list.length > 1 || s !== b ? b : null, size: list.length };
        }
      }
      return { q: null, block: null, size: 0 };
    }
    /* Write where the source keeps it: a file that says `explanation`
       keeps saying it, rather than gaining a `rationale` beside it. */
    const keyIn = (o, keys) => keys.find(k => o && k in o) || keys[0];

    function setField(n, f, v) {
      const { q, block } = locate(n); if (!q) return;
      const kind = kindOf[n];
      if (f === 'stem') { if (kind === 'OSCE') q.prompt = v; else q.stem = v; }
      else if (f === 'lead') { if (kind === 'TF' && block) block[keyIn(block, ['lead', 'theme'])] = v; else q.lead = v; }
      else if (f === 'theme') { if (block) block.theme = v; }
      else if (f === 'instruction') { if (block) block[keyIn(block, ['instruction', 'instructions'])] = v; }
      else if (f === 'hook') q.hook = v;
      else if (f === 'rationale') {
        /* A MARKING POINT IS A STRING — see withPointStrings in
           js/backend.js. This line used to write { text, marks: 1 }. */
        if (kind === 'OSCE') q.marking_points = String(v).split('\n').map(x => x.trim()).filter(Boolean);
        else q[keyIn(q, ['rationale', 'explanation'])] = v;
      }
    }
    function setOption(n, oi, v) {
      const { q, block } = locate(n);
      const arr = kindOf[n] === 'EMQ' ? (block && block.options) : (q && q.options);
      if (Array.isArray(arr)) arr[oi] = v;
    }

    let i = 0;
    const seen = new Set();                       // questions this editor has been through
    const keyOf = n => `${setId}:${kindOf[n]}:${questions[n].number}`;

    const L = 'ABCDEFGHIJKLMNOPQRST';
    const KIND_WORDS = { SBA: 'Single best answer', EMQ: 'Extended matching', TF: 'True or false', OSCE: 'OSCE question' };
    view.innerHTML = `
      <section class="quiz-shell er-set" data-animate>
        <header class="quiz-head">
          <a class="quiz-exit" href="#/editor/review" aria-label="Back to the queue" title="Back to the queue">${Icon.svg('back')}</a>
          <div class="quiz-head-say">
            <h1 class="page-title">${esc(title)}</h1>
            <p class="er-count" id="er-count"></p>
          </div>
          <div class="quiz-head-right"><span class="er-save" id="er-save" role="status" data-state="saved">All changes saved</span></div>
          <div class="quiz-progressbar"><span id="er-bar"></span></div>
        </header>
        <div id="er-done"></div>
        <p class="dev-row-msg" id="er-msg"></p>
        <nav class="er-strip" id="er-strip" aria-label="Questions in this set">${questions.map((q, n) =>
          `<button type="button" class="palette-cell" data-go="${n}" title="${esc(KIND_WORDS[kindOf[n]])} ${q.number}">${n + 1}</button>`).join('')}</nav>
        <div id="er-q"></div>
        <footer class="quiz-foot">
          <button class="btn btn-ghost" id="er-prev">Previous</button>
          <button class="btn btn-primary" id="er-next">Accept and go on</button>
        </footer>
        <p class="muted er-help">
          <kbd>J</kbd> <kbd>K</kbd> move, <kbd>1</kbd> to <kbd>9</kbd> set the answer,
          <kbd>Enter</kbd> accept and go on, <kbd>C</kbd> copy the question. Saves when you pause and when you move on.</p>
      </section>`;
    FX.viewIn(view);

    const qHost = view.querySelector('#er-q');
    const msg = view.querySelector('#er-msg');
    const saveEl = view.querySelector('#er-save');

    /* ---------- saving ---------- */
    let dirty = false, idle = null, chain = Promise.resolve();
    const SAVE_TEXT = { saved: 'All changes saved', pending: 'Unsaved changes…',
      saving: 'Saving…', error: 'Not saved. Will retry' };
    function showSave(state, detail) {
      saveEl.dataset.state = state;
      saveEl.textContent = SAVE_TEXT[state] || state;
      saveEl.title = detail || '';
    }
    function touched() {
      dirty = true; showSave('pending');
      clearTimeout(idle); idle = setTimeout(save, 2500);
    }
    /* ONE AT A TIME, AND EACH ONE WHOLE. A save is a snapshot of the
       working copy at the moment it is asked for, queued behind the last.
       A later save always carries every earlier edit, so the order they
       land in cannot lose anything. */
    function save() {
      clearTimeout(idle);
      if (!dirty) return chain;
      dirty = false;
      const snap = JSON.parse(JSON.stringify(work));
      showSave('saving');
      chain = chain.then(async () => {
        if (table === 'papers') {
          await Backend.publishPaper({ ...workMeta, content: snap,
            sba: Data.countSBA(snap), emq: Data.countEMQ(snap), tf: Data.countTF(snap) });
          Data.setContent?.(setId, snap);
          try { Data.bustPapers?.(); } catch {}
        } else {
          await Backend.publishOsceStation(snap);
          try { OSCE?.bustStations?.(); } catch {}
        }
        showSave(dirty ? 'pending' : 'saved');
      }).catch(err => { dirty = true; showSave('error', err.message || String(err)); });
      return chain;
    }

    /* ---------- drawing ---------- */
    const sharedNote = (size, what) => size > 1
      ? ` <em class="er-shared" title="Changing it changes all ${size}">shared by ${size} questions in this ${what}</em>` : '';
    const field = (f, label, value, o = {}) => `
      <label class="er-f${o.empty && !String(value || '').trim() ? ' is-empty' : ''}"><span>${label}${o.note || ''}</span>
        <textarea data-f="${f}" rows="1" placeholder="${esc(o.ph || '')}">${esc(value || '')}</textarea>
        ${o.empty && !String(value || '').trim() ? `<small class="er-warn">${o.empty}</small>` : ''}
        ${o.hint ? `<small>${o.hint}</small>` : ''}</label>`;

    function fieldsHTML() {
      const q = questions[i], kind = kindOf[i], loc = locate(i);
      if (kind === 'OSCE') return `
        ${field('stem', 'Question asked', q.stem)}
        ${field('rationale', 'Marking points', q.rationale, {
          hint: 'One point per line. A line starting <code>#</code> is a section heading and carries no marks.' })}`;
      const optsLabel = kind === 'EMQ' ? 'Options' + sharedNote(loc.size, 'theme') : 'Options';
      const optsHTML = kind === 'TF'
        ? `<div class="er-f"><span>Answer</span><div class="er-tf">
            ${['True', 'False'].map((t, oi) => `<button type="button" class="er-tfb${oi === q.answer ? ' is-key' : ''}"
              data-opt="${oi}"><kbd>${oi + 1}</kbd> ${t}</button>`).join('')}</div></div>`
        : `<div class="er-f"><span>${optsLabel} <em class="er-hint">Press a number to make it the answer</em></span>
            <div class="er-opts">${(q.options || []).map((o, oi) => `
              <div class="er-opt${oi === q.answer ? ' is-key' : ''}">
                <button type="button" class="er-opt-n" data-opt="${oi}" aria-pressed="${oi === q.answer}" title="Make this the answer">${oi + 1}</button>
                <textarea data-o="${oi}" rows="1">${esc(o)}</textarea>
                ${oi === q.answer ? `<span class="er-opt-tick">${Icon.svg('check')} Answer</span>` : ''}
              </div>`).join('')}</div></div>`;
      if (kind === 'SBA') return `
        ${field('stem', 'Scenario', q.stem)}
        ${field('lead', 'Lead-in, the question being asked', q.lead, {
          ph: 'e.g. Which finding MOST reliably indicates…?',
          empty: 'No lead-in: the candidate is shown the scenario with no question.' })}
        ${optsHTML}
        ${field('rationale', 'Explanation', q.rationale)}
        ${field('hook', 'Memory hook', q.hook, { ph: 'One line a candidate will remember' })}`;
      if (kind === 'EMQ') return `
        ${field('theme', 'Theme' + sharedNote(loc.size, 'theme'), q.theme)}
        ${field('instruction', 'Instruction' + sharedNote(loc.size, 'theme'), q.instruction,
          { ph: 'e.g. For each woman, choose the single most likely diagnosis.' })}
        ${optsHTML}
        ${field('stem', 'Scenario', q.stem)}
        ${field('rationale', 'Explanation', q.rationale)}
        ${field('hook', 'Memory hook', q.hook, { ph: 'One line a candidate will remember' })}`;
      return `
        ${field('lead', 'Lead-in' + sharedNote(loc.size, 'block'), q.lead, { ph: 'e.g. Regarding pre-eclampsia:' })}
        ${field('stem', 'Statement', q.stem)}
        ${optsHTML}
        ${field('rationale', 'Explanation', q.rationale)}
        ${field('hook', 'Memory hook', q.hook, { ph: 'One line a candidate will remember' })}`;
    }

    /* HOW A CANDIDATE SEES IT. Redrawn on every keystroke, from the same
       question the save will write, so the editor checks the result
       rather than imagining it. */
    function previewHTML() {
      const q = questions[i], kind = kindOf[i];
      if (kind === 'OSCE') return `
        <p class="er-pv-stem">${esc(q.stem)}</p>
        <ul class="er-pv-pts">${String(q.rationale || '').split('\n').filter(Boolean).map(p =>
          /^\s*#\s+/.test(p) ? `<li class="is-head">${esc(p.replace(/^\s*#\s+/, ''))}</li>` : `<li>${esc(p)}</li>`).join('')}</ul>`;
      return `
        ${kind === 'EMQ' && q.theme ? `<p class="er-pv-theme">${esc(q.theme)}</p>` : ''}
        ${kind === 'EMQ' && q.instruction ? `<p class="er-pv-instr">${esc(q.instruction)}</p>` : ''}
        ${kind === 'TF' && q.lead ? `<p class="er-pv-lead">${esc(q.lead)}</p>` : ''}
        <p class="er-pv-stem">${esc(q.stem || '')}</p>
        ${kind === 'SBA' && q.lead ? `<p class="er-pv-lead">${esc(q.lead)}</p>` : ''}
        <ol class="er-pv-opts${kind === 'TF' ? ' is-tf' : ''}">${(q.options || []).map((o, oi) => `
          <li class="${oi === q.answer ? 'is-key' : ''}">${kind === 'SBA' ? `<span>${L[oi]}</span>` : ''}${esc(o)}${oi === q.answer ? ` <b>${Icon.svg('check')}</b>` : ''}</li>`).join('')}</ol>
        ${q.rationale ? `<p class="er-pv-rat">${esc(q.rationale)}</p>` : ''}
        ${q.hook ? `<p class="er-pv-hook"><b>Hook:</b> ${esc(q.hook)}</p>` : ''}`;
    }
    const COPY_LABEL = `${Icon.svg('copy')} Copy question`;
    const paintPreview = () => { const pv = qHost.querySelector('#er-pv'); if (pv) pv.innerHTML = previewHTML(); };

    function paint() {
      view.querySelector('#er-count').textContent =
        `Question ${i + 1} of ${questions.length} · ${seen.size} read · ${questions.length - seen.size} to go`;
      view.querySelector('#er-bar').style.width = (seen.size / questions.length * 100) + '%';
      const strip = view.querySelector('#er-strip');
      strip.querySelectorAll('[data-go]').forEach((b, n) => {
        b.classList.toggle('done', seen.has(n));
        b.classList.toggle('current', n === i);
        if (n === i) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      });
      const cur = strip.children[i];
      if (strip.scrollWidth > strip.clientWidth) strip.scrollLeft = cur.offsetLeft - strip.clientWidth / 2 + cur.offsetWidth / 2;
      if (strip.scrollHeight > strip.clientHeight) strip.scrollTop = cur.offsetTop - strip.clientHeight / 2;
      view.querySelector('#er-prev').disabled = i === 0;
      view.querySelector('#er-next').textContent = i < questions.length - 1 ? 'Accept and go on' : 'Accept and finish';
      qHost.innerHTML = `
        <div class="er-grid">
          <div class="quiz-question er-qcard">
            <div class="q-top">
              <p class="q-number">${KIND_WORDS[kindOf[i]]} ${questions[i].number}${seen.has(i) ? ` <span class="er-read">${Icon.svg('check')} Read</span>` : ''}</p>
              ${kindOf[i] !== 'OSCE' ? `<button type="button" class="q-tool er-copy" id="er-copy"
                title="Copy the question${kindOf[i] === 'TF' ? ' and all its statements' : ' and its options'}, without the answer, explanation or hook, to paste into an AI model (C)">${COPY_LABEL}</button>` : ''}
            </div>
            ${fieldsHTML()}
          </div>
          <aside class="er-preview" aria-label="How a candidate sees it">
            <h2 class="er-pv-kicker">How a candidate sees it</h2>
            <div id="er-pv">${previewHTML()}</div>
          </aside>
        </div>`;
      qHost.querySelectorAll('textarea').forEach(grow);
      /* Every field writes straight into the working copy. */
      qHost.querySelectorAll('[data-f]').forEach(el => el.addEventListener('input', () => {
        grow(el); setField(i, el.dataset.f, el.value); rebuild(); paintPreview(); touched();
      }));
      qHost.querySelectorAll('[data-o]').forEach(el => el.addEventListener('input', () => {
        grow(el); setOption(i, Number(el.dataset.o), el.value); rebuild(); paintPreview(); touched();
      }));
      qHost.querySelectorAll('[data-opt]').forEach(el => el.addEventListener('click', () => setAnswer(Number(el.dataset.opt))));
      qHost.querySelector('#er-copy')?.addEventListener('click', copyCurrent);
    }

    /* COPY FOR AN OUTSIDE MODEL (v148). The same text a candidate's
       "Copy question" gives — Ecosystem.questionText, the one definition:
       the scenario, the lead-in and the options, or a T/F lead-in with
       every statement. Never the answer, explanation or hook, so the model
       is asked cold and its answer can be checked against ours. Taken
       from the working copy, so it is what is on screen, edits included. */
    async function copyCurrent() {
      if (kindOf[i] === 'OSCE') return;
      const btn = qHost.querySelector('#er-copy');
      const text = Ecosystem.questionText(Quiz.snapshotQuestion(questions[i]));
      const ok = await Ecosystem.copyText(text);
      if (!btn || !btn.isConnected) return;
      btn.innerHTML = ok ? `${Icon.svg('check')} Copied. Paste it in` : `${Icon.svg('warn')} Press Ctrl or ⌘ and C`;
      btn.classList.toggle('is-done', ok);
      clearTimeout(btn._t);
      btn._t = setTimeout(() => { if (btn.isConnected) { btn.innerHTML = COPY_LABEL; btn.classList.remove('is-done'); } }, 2200);
    }

    function setAnswer(n) {
      const q = questions[i];
      if (!q.options.length || n < 0 || n >= q.options.length) return;
      const { q: src } = locate(i); if (!src) return;
      /* True is option 0 — see Data.flatten; the source keeps a boolean. */
      src.answer = kindOf[i] === 'TF' ? n === 0 : n;
      rebuild(); paint(); touched();
    }
    function goTo(n) {
      n = Math.min(questions.length - 1, Math.max(0, n));
      if (n === i) return;
      save(); i = n; paint();
      /* The next question starts at its top. On a long one the button that
         brought you here is a screen below the first field. */
      const top = qHost.getBoundingClientRect().top;
      if (top < 0) window.scrollBy({ top: top - 90, behavior: 'instant' });
    }
    const move = d => goTo(i + d);
    function accept() {
      seen.add(i);
      if (i < questions.length - 1) move(1); else { save(); paint(); offerSubmit(); }
    }

    view.querySelector('#er-strip').addEventListener('click', e => {
      const b = e.target.closest('[data-go]'); if (b) goTo(Number(b.dataset.go));
    });
    view.querySelector('#er-prev').addEventListener('click', () => move(-1));
    view.querySelector('#er-next').addEventListener('click', accept);

    /* The keyboard is the point. Typing in a field must not move the
       cursor off it, so the shortcuts stand down inside an input — and
       Enter inside a multi-line field is a new line, not "accept". */
    const onKey = ev => {
      const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName);
      /* An option is one line however long it wraps, so Enter there still
         means "accept", as it did when options were single-line inputs. */
      const inOption = ev.target.matches?.('[data-o]');
      if (ev.key === 'Enter' && !ev.shiftKey && (!inField || inOption)) { ev.preventDefault(); accept(); return; }
      if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); accept(); return; }
      if (inField) return;
      if (ev.key === 'j' || ev.key === 'ArrowDown' || ev.key === 'ArrowRight') { ev.preventDefault(); move(1); }
      else if (ev.key === 'k' || ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') { ev.preventDefault(); move(-1); }
      else if (/^[1-9]$/.test(ev.key)) { ev.preventDefault(); setAnswer(Number(ev.key) - 1); }
      else if ((ev.key === 'c' || ev.key === 'C') && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { ev.preventDefault(); copyCurrent(); }
    };
    /* Leaving with something unsaved asks first; leaving by the app's own
       navigation saves on the way out. */
    const onUnload = ev => { if (dirty) { ev.preventDefault(); ev.returnValue = ''; } };
    document.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onUnload);
    view.querySelector('.er-set').addEventListener('aureum:gone', () => {
      save();
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onUnload);
    });

    function offerSubmit() {
      const n = seen.size, all = questions.length, some = n < all;
      view.querySelector('#er-done').innerHTML = `
        <div class="er-submit${some ? ' is-part' : ''}">
          <div>
            <h2>${some ? `You have read ${n} of ${all}` : `You have read all ${all}`}</h2>
            <p>${some ? `Submitting publishes the whole set, with ${all - n} unread. Only the ${n} you read count${n === 1 ? 's' : ''} towards your tally.`
              : `Submitting publishes the set. Candidates can reach it straight away, and ${all === 1 ? 'the question counts' : `all ${all} questions count`} towards your tally.`}</p>
          </div>
          <button class="btn btn-gold" id="er-submit">Submit and publish</button>
        </div>`;
      view.querySelector('#er-done').scrollIntoView({ block: 'center', behavior: 'instant' });
      view.querySelector('#er-submit').addEventListener('click', submit);
    }
    /* Submitting is allowed before the end, and says what it will do. An
       editor who has read thirty of forty and has to stop should be able
       to; refusing would mean the work is lost or faked. And it never
       publishes over a save that failed. */
    async function submit(ev) {
      const btn = ev.currentTarget; btn.disabled = true;
      msg.textContent = 'Saving…'; msg.className = 'dev-row-msg muted';
      try {
        await save();
        if (dirty) throw new Error('Your last change could not be saved, so the set was not published. Try again.');
        await Backend.submitReview(table, setId, [...seen].map(keyOf));
        try { Data.bustPapers?.(); OSCE?.bustStations?.(); } catch {}
        msg.textContent = 'Published. Candidates can reach it now.';
        msg.className = 'dev-row-msg good';
        setTimeout(() => { location.hash = '#/editor/review'; }, 900);
      } catch (e) {
        msg.textContent = e.message || String(e); msg.className = 'dev-row-msg bad';
        btn.disabled = false;
      }
    }

    paint();
  }

  const PROPOSAL_WORDS = { pending: 'Waiting for the owner', approved: 'Approved', rejected: 'Not accepted' };
  async function renderEditorFlagged(user, active) {
    view.innerHTML = `
      <section class="page page-wide">
        ${editorSubnav(active)}
        <header class="page-head" data-animate>
          <h1 class="page-title">Answer what the cohort flagged</h1>
          <p class="muted">Candidates marked these as wrong while practising. Suggest a corrected version and cite the
            guideline. <strong>Nothing changes until the site owner approves it.</strong></p>
        </header>
        <div id="pr-list" data-animate><p class="muted">Loading flagged questions…</p></div>
        <div id="pr-mine"></div>
      </section>`;
    FX.viewIn(view);

    const host = view.querySelector('#pr-list');
    /* A TITLE DICTIONARY, NOT A BANK LISTING — so it stays unfiltered. This
       list is read by the owner and may hold flags against any course's
       paper; filtering it would show those rows a raw id instead of a
       title, which is worse than showing a title from elsewhere. */
    let papers = [];
    try { papers = await Data.publishedPapers(); } catch { /* ids are shown instead */ }
    const where = key => {
      const [pid, kind, num] = String(key).split(':');
      return { title: papers.find(p => p.id === pid)?.title || pid, place: `${kind ? kindLabel(kind) + ', question ' : 'Question '}${num || ''}` };
    };

    // my earlier proposals + their status
    try {
      const mine = await Backend.listMyProposals();
      if (mine.length) {
        view.querySelector('#pr-mine').innerHTML = `
          <section class="card pr-mine" data-animate>
            <h2 class="card-title">Your suggestions</h2>
            ${mine.map(m => { const w = where(m.questionKey); return `<div class="pr-mine-row">
                <p><strong>${esc(w.title)}</strong><span>${esc(w.place)}</span></p>
                <time>${new Date(m.created).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</time>
                <span class="chip pr-st-${esc(m.status)}">${esc(PROPOSAL_WORDS[m.status] || m.status)}</span></div>`; }).join('')}
          </section>`;
      }
    } catch { /* optional */ }

    let flags = [];
    try { flags = await Backend.listFlaggedDetails(); } catch (e) {
      host.innerHTML = `<p class="bad">Could not load the flagged questions. ${esc(e.message || e)}</p>`; return;
    }
    if (!flags.length) {
      host.innerHTML = `<div class="card er-empty">${Icon.tile('check', 'green')}
        <h2 class="card-title">Nothing is flagged</h2>
        <p class="muted">When a candidate doubts a question while practising, they flag it and it appears here.</p></div>`;
      return;
    }
    host.innerHTML = flags.map((f, i) => { const w = where(f.questionKey); return `
        <article class="card pr-flag" data-pr="${i}">
          <div class="pr-flag-head">
            ${Icon.tile('flag', 'orange')}
            <div class="pr-flag-say">
              <h2>${esc(w.title)}</h2>
              <p>${esc(w.place)}</p>
            </div>
            <button class="btn btn-ghost" data-pr-open="${i}" aria-expanded="false">Suggest a fix</button>
          </div>
          ${(f.notes || []).length ? f.notes.map(n => `<blockquote class="pr-why">${esc(n)}</blockquote>`).join('')
            : '<p class="pr-none">No reason was given.</p>'}
          <div data-pr-host="${i}"></div>
          <p class="dev-row-msg" data-pr-msg="${i}"></p>
        </article>`; }).join('');

    flags.forEach((f, i) => {
      view.querySelector(`[data-pr-open="${i}"]`).addEventListener('click', () => openProposalEditor(f, i));
    });

    async function openProposalEditor(f, i) {
      const hostEl = view.querySelector(`[data-pr-host="${i}"]`);
      const msg = view.querySelector(`[data-pr-msg="${i}"]`);
      const opener = view.querySelector(`[data-pr-open="${i}"]`);
      const close = () => { hostEl.dataset.open = '0'; hostEl.innerHTML = ''; opener.textContent = 'Suggest a fix'; opener.setAttribute('aria-expanded', 'false'); };
      if (hostEl.dataset.open === '1') { close(); return; }
      hostEl.dataset.open = '1'; opener.textContent = 'Close'; opener.setAttribute('aria-expanded', 'true');
      msg.textContent = '';
      hostEl.innerHTML = `<p class="muted">Loading question…</p>`;
      const [pid, kind, numS] = String(f.questionKey).split(':');
      let flat;
      try {
        const loaded = await Data.loadPaper(pid);
        flat = Data.flatten(loaded.paper, kind).find(q => q.number === Number(numS));
      } catch (e) { hostEl.innerHTML = `<p class="bad">${esc(e.message || e)}</p>`; return; }
      if (!flat) { hostEl.innerHTML = `<p class="bad">Question not found (it may have been fixed already).</p>`; return; }
      hostEl.innerHTML = `
        <div class="pr-form">
          ${flat.theme ? `<label class="er-f"><span>Theme</span><textarea rows="1" data-p="theme">${esc(flat.theme)}</textarea></label>` : ''}
          <label class="er-f"><span>${kind === 'TF' ? 'Statement' : 'Scenario'}</span><textarea data-p="stem">${esc(flat.stem)}</textarea></label>
          ${flat.lead ? `<label class="er-f"><span>Lead-in</span><textarea rows="1" data-p="lead">${esc(flat.lead)}</textarea></label>` : ''}
          <label class="er-f"><span>Options, one on each line</span><textarea data-p="options">${esc(flat.options.join('\n'))}</textarea></label>
          <label class="er-f"><span>Correct answer</span>
            <select data-p="answer">${flat.options.map((o, oi) => `<option value="${oi}" ${oi === flat.answer ? 'selected' : ''}>${esc(String(o).slice(0, 80))}</option>`).join('')}</select></label>
          <label class="er-f"><span>Explanation</span><textarea data-p="rationale">${esc(flat.rationale || '')}</textarea></label>
          <label class="er-f"><span>Why is your version right?</span>
            <textarea data-p="note" placeholder="Such as: NICE NG133 (2023) recommends labetalol first-line"></textarea>
            <small>Required. Cite the guideline. The owner decides on this.</small></label>
          <button class="btn btn-gold" data-p="send">Send to the owner</button>
        </div>`;
      hostEl.querySelectorAll('textarea').forEach(t => { grow(t); t.addEventListener('input', () => grow(t)); });
      const val = k => hostEl.querySelector(`[data-p="${k}"]`)?.value;
      /* A box that wraps, for a field that is one line: Enter must not reach the bank. */
      const oneLine = k => val(k)?.replace(/\s*\n\s*/g, ' ');
      hostEl.querySelector('[data-p="send"]').addEventListener('click', async ev => {
        const note = String(val('note') || '').trim();
        if (note.length < 10) { msg.textContent = 'Say why your version is right, and cite the guideline.'; msg.className = 'dev-row-msg bad'; return; }
        const opts = String(val('options') || '').split('\n').map(x => x.trim()).filter(Boolean);
        if (opts.length < 2) { msg.textContent = 'Need at least 2 options.'; msg.className = 'dev-row-msg bad'; return; }
        ev.target.disabled = true;
        try {
          await Backend.submitProposal({ questionKey: f.questionKey, note,
            proposed: { stem: val('stem'), lead: oneLine('lead') || '', theme: oneLine('theme') || '',
              options: opts, answer: Math.min(Number(val('answer')) || 0, opts.length - 1), rationale: val('rationale') || '' } });
          msg.textContent = 'Sent. The owner will look at your suggestion.';
          msg.className = 'dev-row-msg good';
          close();
        } catch (e) { msg.textContent = e.message || String(e); msg.className = 'dev-row-msg bad'; ev.target.disabled = false; }
      });
    }
  }

  /* ================= a group's papers =================

     MEMBERSHIP IS CHECKED BY THE DATABASE, not here: listGroupPapers on a
     group you are not in comes back empty because the policy refuses it.
     What this does is find the group's NAME, and say something useful when
     there is nothing to find. */
  async function groupOf(roomId) {
    try { return ((await Backend.listChatRooms()) || []).find(r => r.id === roomId) || null; }
    catch { return null; }
  }
  /* A GROUP IS A PLACE, NOT A LIST OF PAPERS. Until v128 this address
     showed the group's papers and nothing else, while its wall lived on a
     strip the full-page Studio wall never drew and its chat lived in a
     dock. One page, five tabs, and every tab mounts whoever already owned
     that job. */
  async function renderGroups(user) { return Group.renderIndex(view, user); }
  async function renderGroup(roomId, user) { return Group.render(view, roomId, 'wall', user); }
  async function renderGroupTab(roomId, tab, user) { return Group.render(view, roomId, tab, user); }
  async function renderGroupPaper(roomId, paperId, user) {
    const room = await groupOf(roomId);
    if (!room) { location.replace('#/studio'); return; }
    return GroupPaper.renderSit(view, roomId, paperId, user);
  }

  /* ================= studio — mission control ================= */

  async function renderStudio(user) {
    view.innerHTML = `
      <section class="page">
        <header data-animate>
          <p class="kicker">STUDIO · MISSION CONTROL</p>
          <h1 class="page-title">Your studio</h1>
          <p class="muted">Your private workshop and the shared tea room — creations, notes and conversations, all in one console.</p>
        </header>
        <div class="studio-console" id="studio-console" data-animate></div>
        <div id="studio-panel" data-animate><p class="muted">Loading…</p></div>
      </section>`;

    const [items, notes, papers] = await Promise.all([
      Backend.listAiItems ? Backend.listAiItems().catch(() => []) : Promise.resolve([]),
      Backend.listAllNotes ? Backend.listAllNotes().catch(() => []) : Promise.resolve([]),
      Data.publishedPapers().catch(() => [])
    ]);
    const titleOf = {}; papers.forEach(p => titleOf[p.id] = p.title);

    // ---- creations (AI items) ----
    const creations = [];
    items.forEach(it => creations.push({
      kind: it.kind, when: it.created ? new Date(it.created).getTime() : 0,
      paper: it.paperTitle || titleOf[String(it.questionKey || '').split(':')[0]] || 'Unfiled',
      qnum: String(it.questionKey || '').split(':')[2] || '', ai: it,
      del: () => Backend.deleteAiItem(it.id)
    }));
    creations.sort((a, b) => b.when - a.when);
    creations.forEach((r, i) => r._i = i);

    // ---- notes ----
    const noteList = notes.map(n => {
      const [pid, , num] = String(n.question_key).split(':');
      return { key: n.question_key, paper: titleOf[pid] || pid || 'Unfiled', qnum: num || '', body: n.body };
    }).filter(n => n.body);

    const panel = view.querySelector('#studio-panel');
    const consoleEl = view.querySelector('#studio-console');
    const tiles = [
      { id: 'tearoom', ico: '☕', title: 'Tea room', sub: 'Discuss with friends', count: (typeof TeaRoom !== 'undefined' ? TeaRoom.unreadCount() : 0) || '💬', accent: 'linear-gradient(135deg,#e06e1a,#c2570c)' },
      { id: 'creations', ico: '✨', title: 'AI creations', sub: 'Charts · mind maps · chats', count: creations.length, accent: 'linear-gradient(135deg,#6d3bea,#3b63ec)' },
      { id: 'notes', ico: '🗒', title: 'My notes', sub: 'Quick jottings by question', count: noteList.length, accent: 'linear-gradient(135deg,#0b7a5b,#10a076)' },
      /* A LINK, NOT A FOURTH PANEL. A group has a page of its own with five
         tabs on it; squeezing that into a tile beside the shared wall is
         how groups ended up scattered over three surfaces in the first
         place. */
      { id: 'groups', ico: '👥', title: 'Study groups', sub: 'Wall · chat · files · papers', count: '→', accent: 'linear-gradient(135deg,#8a2aa0,#b0348c)', go: '#/groups' }
    ];
    let active = 'tearoom';
    function drawConsole() {
      consoleEl.innerHTML = tiles.map(t => `
        <button class="studio-tile ${active === t.id ? 'active' : ''}" data-tile="${t.id}" style="--tile-accent:${t.accent}">
          <span class="studio-tile-ico">${t.ico}</span>
          <span class="studio-tile-txt"><strong>${t.title}</strong><span>${t.sub}</span></span>
          <span class="studio-tile-count">${t.count}</span>
        </button>`).join('');
      consoleEl.querySelectorAll('[data-tile]').forEach(b => b.addEventListener('click', () => {
        const t = tiles.find(x => x.id === b.dataset.tile);
        if (t?.go) { location.hash = t.go; return; }
        active = b.dataset.tile; drawConsole(); drawPanel();
      }));
    }
    function drawPanel() {
      if (active === 'tearoom') return drawTearoom();
      if (active === 'notes') return drawNotes();
      return drawCreations();
    }

    /* ---- panel: AI creations ---- */
    const label = k => AI.kindLabel ? AI.kindLabel(k) : k;
    const icon = k => AI.kindIcon ? AI.kindIcon(k) : '✨';
    function drawCreations() {
      const live = () => creations.filter(r => !r._deleted);
      const present = () => [...new Set(live().map(r => r.kind))];
      let filter = 'all', search = '';
      panel.innerHTML = `
        <div class="studio-toolbar">
          <div class="studio-filters" id="studio-filters"></div>
          <input type="search" id="studio-search" class="studio-search" placeholder="Search your creations…" autocomplete="off">
        </div>
        <div id="studio-body"></div>`;
      const filtersEl = panel.querySelector('#studio-filters');
      const bodyEl = panel.querySelector('#studio-body');
      const searchEl = panel.querySelector('#studio-search');
      function drawFilters() {
        const L = live();
        filtersEl.innerHTML = `<button class="filter-chip ${filter === 'all' ? 'active' : ''}" data-k="all">All <span>${L.length}</span></button>` +
          present().map(k => `<button class="filter-chip ${filter === k ? 'active' : ''}" data-k="${k}">${icon(k)} ${esc(label(k))} <span>${L.filter(r => r.kind === k).length}</span></button>`).join('');
        filtersEl.querySelectorAll('.filter-chip').forEach(b => b.addEventListener('click', () => { filter = b.dataset.k; drawFilters(); draw(); }));
      }
      function matches(r) {
        if (r._deleted) return false;
        if (filter !== 'all' && r.kind !== filter) return false;
        if (!search) return true;
        return [r.paper, r.qnum, r.ai?.title || '', r.ai?.content || ''].join(' ').toLowerCase().includes(search);
      }
      function cardHTML(r) {
        return `<article class="studio-card ${r.kind === 'chat' ? 'is-chat' : ''}">
          <div class="studio-card-head">
            <span class="studio-card-kind">${icon(r.kind)} ${esc(label(r.kind))}${r.qnum ? ' · Q' + esc(r.qnum) : ''}</span>
            ${r.when ? `<span class="studio-card-when">${esc(new Date(r.when).toLocaleDateString())}</span>` : ''}
            <button class="studio-card-del" data-rid="${r._i}" title="Delete">🗑</button>
          </div>
          <div class="studio-card-body" data-render="${r._i}"></div>
        </article>`;
      }
      function draw() {
        const shown = creations.filter(matches);
        if (!shown.length) {
          bodyEl.innerHTML = `<p class="muted studio-empty">${live().length ? 'Nothing matches that filter.' : 'No creations yet. Open a question in Study mode, tap ✨ Explore with AI, and every chart, mind map and summary lands here.'}</p>`;
          return;
        }
        const groups = {};
        shown.forEach(r => (groups[r.paper] || (groups[r.paper] = [])).push(r));
        bodyEl.innerHTML = Object.keys(groups).map(paper => `
          <details class="studio-group" open>
            <summary><span class="studio-group-title">${esc(paper)}</span><span class="studio-group-count">${groups[paper].length}</span></summary>
            <div class="studio-grid">${groups[paper].map(cardHTML).join('')}</div>
          </details>`).join('');
        bodyEl.querySelectorAll('[data-render]').forEach(el => { const r = creations[Number(el.dataset.render)]; if (r && r.ai) AI.renderSavedItem(el, r.ai); });
        bodyEl.querySelectorAll('.studio-card-del').forEach(b => b.addEventListener('click', async () => {
          const r = creations[Number(b.dataset.rid)]; if (!r || !confirm('Delete this item from your studio?')) return;
          try { await r.del(); } catch {}
          r._deleted = true; drawFilters(); draw();
        }));
      }
      searchEl.addEventListener('input', () => { search = searchEl.value.trim().toLowerCase(); draw(); });
      drawFilters(); draw();
    }

    /* ---- panel: My notes ---- */
    function drawNotes() {
      let search = '';
      panel.innerHTML = `
        <div class="studio-toolbar">
          <p class="muted" style="margin:0">Quick notes you jotted on questions. For structured study notes with tags and hooks, see <a class="link" href="#/library/notes">Library → Notes</a>.</p>
          <input type="search" id="note-search" class="studio-search" placeholder="Search notes…" autocomplete="off">
        </div>
        <div id="note-body"></div>`;
      const bodyEl = panel.querySelector('#note-body');
      function draw() {
        const shown = noteList.filter(n => !search || (n.body + ' ' + n.paper).toLowerCase().includes(search));
        if (!shown.length) { bodyEl.innerHTML = `<p class="muted studio-empty">${noteList.length ? 'No notes match that search.' : 'No notes yet. In Study mode, tap 🗒 Note under any question to jot a reminder.'}</p>`; return; }
        const groups = {};
        shown.forEach(n => (groups[n.paper] || (groups[n.paper] = [])).push(n));
        bodyEl.innerHTML = Object.keys(groups).map(paper => `
          <details class="studio-group" open>
            <summary><span class="studio-group-title">${esc(paper)}</span><span class="studio-group-count">${groups[paper].length}</span></summary>
            <div class="studio-grid">${groups[paper].map(n => `
              <article class="studio-card"><div class="studio-card-head"><span class="studio-card-kind">🗒 Note${n.qnum ? ' · Q' + esc(n.qnum) : ''}</span></div>
              <div class="studio-card-body"><div class="note-shown"><span>${esc(n.body)}</span></div></div></article>`).join('')}</div>
          </details>`).join('');
      }
      panel.querySelector('#note-search').addEventListener('input', e => { search = e.target.value.trim().toLowerCase(); draw(); });
      draw();
    }

    /* ---- panel: Tea room — delegated to the TeaRoom module, so the page
           panel and the floating dock share one live state. ---- */
    function drawTearoom() {
      if (typeof TeaRoom === 'undefined') { panel.innerHTML = '<p class="muted">Tea room unavailable.</p>'; return; }
      TeaRoom.renderPanel(panel);
    }

    drawConsole(); drawPanel();
  }

  /* WHY YOU ARE SEEING THIS. Counting people, even in the modest way
     this does, earns an explanation they can actually reach — the link
     is on the ad itself. It says what is recorded and what is not,
     because the honest answer here is short and reassuring, and a
     vague one would not be. */
  async function renderAboutAds() {
    view.innerHTML = `
      <section class="page">
        <header data-animate>
          <p class="kicker">SPONSORS</p>
          <h1 class="page-title">Why you are seeing an advertisement</h1>
        </header>
        <div class="card" data-animate>
          <p>AUREUM's database and hosting cost money every month. Rather than charge
            candidates for the question bank, a short message from a sponsor runs once
            per session. It can be skipped after three seconds.</p>
          <h3 class="card-title">What is recorded</h3>
          <ul class="tidy">
            <li><strong>That an advertisement was shown to you, once per day at most</strong> —
              however many times you open AUREUM, each sponsor counts you once a day.</li>
            <li>How long it played, and whether it reached the end.</li>
          </ul>
          <h3 class="card-title">What is not</h3>
          <ul class="tidy">
            <li><strong>Your name, e-mail, or anything you study</strong> is never sent to a sponsor.
              They are given totals — how many doctors saw it — and nothing that identifies anybody.</li>
            <li>No tracking pixel, no third-party advertising network, no cookie that follows
              you off this site. The video is a file on AUREUM's own server.</li>
          </ul>
          <p class="muted">Every campaign is reviewed and approved by a named person here before
            it can run. If an advertisement seems inappropriate for a medical audience, say so in
            the tea room and it will be taken down.</p>
        </div>
      </section>`;
    FX.viewIn(view);
  }

  /* ================= developer console ================= */

  async function renderDev(section, user) {
    if (!devOnly(user)) return renderDevGate(user);
    if (!(await ensureDevKey())) { location.hash = '#/dashboard'; return; }
    await DevConsole.render(view, { cfg, Data, Backend, esc, FX }, section || 'hub');
  }

  /**
   * Passkey gate for the developer console. Asks once per session; the key
   * is verified server-side against the Cloudflare secret PASS_KEY
   * (functions/api/devkey.js). If PASS_KEY isn't configured yet — or the
   * site runs in local mode — the developer code from config.js unlocks it,
   * so you're never locked out.
   */
  function ensureDevKey() {
    if (sessionStorage.getItem('aureum-passkey') === '1') return Promise.resolve(true);
    return new Promise(resolve => {
      const overlay = document.createElement('div');
      overlay.className = 'passkey-overlay';
      overlay.innerHTML = `
        <div class="passkey-modal" role="dialog" aria-modal="true" aria-label="Developer passkey">
          <div class="passkey-ico">🔐</div>
          <h2>Developer passkey</h2>
          <p class="muted">Enter the passkey to open the developer console.</p>
          <form id="pk-form">
            <input type="password" id="pk-input" inputmode="numeric" autocomplete="off"
              maxlength="16" placeholder="• • • •" aria-label="Passkey">
            <p class="form-error" id="pk-error" hidden></p>
            <div class="passkey-btns">
              <button class="btn btn-gold" type="submit">Unlock</button>
              <button class="btn btn-ghost" type="button" id="pk-cancel">Cancel</button>
            </div>
          </form>
        </div>`;
      document.body.appendChild(overlay);
      const input = overlay.querySelector('#pk-input');
      const err = overlay.querySelector('#pk-error');
      const done = ok => { overlay.remove(); resolve(ok); };
      setTimeout(() => input.focus(), 50);
      if (typeof gsap !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        gsap.fromTo('.passkey-modal', { opacity: 0, y: 26, scale: 0.96 }, { opacity: 1, y: 0, scale: 1, duration: 0.35, ease: 'power3.out' });
      }
      overlay.querySelector('#pk-cancel').addEventListener('click', () => done(false));
      overlay.addEventListener('click', e => { if (e.target === overlay) done(false); });
      overlay.querySelector('#pk-form').addEventListener('submit', async e => {
        e.preventDefault();
        const key = input.value.trim();
        if (!key) return;
        err.hidden = true;
        let ok = false, configured = true;
        try {
          const res = await fetch('/api/devkey', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) });
          if (res.ok) { const data = await res.json().catch(() => ({})); ok = !!data.ok; configured = data.configured !== false; }
          else configured = false;                   // endpoint missing (local / old deploy)
        } catch { configured = false; }              // network error / local mode
        if (!ok && !configured) ok = key === cfg.developer.code;   // fallback so you're never locked out
        if (ok) { sessionStorage.setItem('aureum-passkey', '1'); done(true); }
        else {
          err.textContent = configured ? 'Incorrect passkey.' : 'Incorrect. (PASS_KEY not set in Cloudflare yet — the developer code also works.)';
          err.hidden = false; input.value = ''; input.focus();
          FX.shake(overlay.querySelector('.passkey-modal'));
        }
      });
    });
  }

  /* ================= flashcards & simulator (two-key access) ================= */

  // TWO KEYS turn these tabs on, plus payment:
  //   1. the developer's GRANT (featureFlags — trigger-protected).
  //      Without it the toggle isn't even visible in Profile.
  //   2. the user's own ACTIVATION (prefs — flipped once in Profile and it
  //      STAYS on; no expiry).
  // Unpaid users (no `paid` flag) don't get these tabs at all.
  /* A course subscription counts as paid for the daily limit — somebody
     paying monthly must never meet "Daily limit reached". The features
     behind their own flags (simulator, flashcards, CPD) stay granted one
     account at a time; isPaid is necessary for those, never sufficient. */
  const isPaid = user => devOnly(user) || !!user?.featureFlags?.paid || !!user?.subscribed;
  const canUse = (user, flag) => devOnly(user) || (isPaid(user) && !!user?.featureFlags?.[flag] && !!user?.prefs?.[flag]);
  const isGranted = (user, flag) => devOnly(user) || !!user?.featureFlags?.[flag];
  /** CPD needs BOTH the developer's grant and the user's own switch. Used by
      the Library tab and by the routes, so a typed-in URL cannot walk past the
      gate the tab respects. */
  const cpdAllowed = user => !!user && (devOnly(user) || (isPaid(user) && user.featureFlags?.cpd && user.prefs?.cpd));
  const touchUse = () => {};   // retained no-op (activation no longer expires)
  const routeFlag = () => null;
  async function renderReview(user) { await ReviewQueue.renderRun(view, user); }
  function renderLocked(title) {
    view.innerHTML = `
      <section class="page narrow" data-animate>
        <div class="card locked-card">
          <span class="locked-ico">🔒</span>
          <h1 class="page-title">${esc(title)} is invite-only for now</h1>
          <p class="muted">This advanced feature is being rolled out gradually. Ask the site owner to enable it on your account — everything else keeps working as normal.</p>
          <a class="btn btn-gold" href="#/dashboard">Back to dashboard</a>
        </div>
      </section>`;
  }
  // prepend the Library sub-nav to a sub-page rendered by another module
  function injectLibNav(active, user) {
    const page = view.querySelector('.page'); if (!page) return;
    const nav = document.createElement('div');
    nav.innerHTML = librarySubnav(active, user);
    page.insertBefore(nav.firstElementChild, page.firstChild);
  }
  /* NO SUB-NAV. Flashcards is its own tab since v134, so wearing Theory's
     row of tabs would say it is still one of them. */
  async function renderCards(user) { if (!canUse(user, 'flashcards')) return renderLocked('Flashcards'); await Flashcards.renderList(view, user); }
  async function renderDeck(deckId, user) { if (!canUse(user, 'flashcards')) return renderLocked('Flashcards'); await Flashcards.renderDeck(view, deckId, user); }
  async function renderSimHome(user) { if (!canUse(user, 'simulator')) return renderLocked('The adaptive simulator'); await Simulator.renderHome(view, user); }
  async function renderSimRun(user) { if (!canUse(user, 'simulator')) return renderLocked('The adaptive simulator'); await Simulator.startRun(view, user); }
  async function renderSimDesign(user) { if (!canUse(user, 'simulator')) return renderLocked('The adaptive simulator'); await Simulator.renderDesign(view, user); }
  async function renderSimSearch(user) { if (!canUse(user, 'simulator')) return renderLocked('The adaptive simulator'); await Simulator.renderSearch(view, user); }
  async function renderSimResult(id, user) { if (!canUse(user, 'simulator')) return renderLocked('The adaptive simulator'); await Simulator.renderResult(view, id, user); }

  function renderDevGate(user) {
    view.innerHTML = `
      <section class="page narrow" data-animate>
        <p class="kicker">DEVELOPER</p>
        <h1 class="page-title">Restricted area</h1>
        <p class="muted">The developer console lets the site owner import and index question papers from Google Drive.
          Enter the developer code to continue.</p>
        <div class="auth-card" style="margin-top:20px">
          <form id="dev-form">
            <label class="field"><span>Developer code</span>
              <input type="password" name="code" placeholder="Developer code" autocomplete="off"></label>
            <p class="form-error" id="dev-error" hidden></p>
            <button class="btn btn-gold btn-block" type="submit">Unlock</button>
          </form>
        </div>
      </section>`;
    view.querySelector('#dev-form').addEventListener('submit', e => {
      e.preventDefault();
      const code = new FormData(e.target).get('code');
      if (code === cfg.developer.code) { sessionStorage.setItem('aureum-dev', '1'); renderNav(user); route(); }
      else { const err = view.querySelector('#dev-error'); err.textContent = 'Incorrect code.'; err.hidden = false; }
    });
  }

  /* ================= boot ================= */

  window.addEventListener('hashchange', route);
  // Apply the last-used appearance from localStorage BEFORE first paint so
  // there's no flash of the wrong theme (prefs sync refines it after auth).
  /* The engine writes to the device at once and to the account when signed
     in, so a change made on the phone is on the laptop next time. */
  try {
    Appearance.init(async patch => {
      try {
        const u = await Backend.currentUser();
        if (!u) return;
        await Backend.updateProfile({ prefs: Object.assign({}, u.prefs, patch) });
        invalidateUser();
      } catch { /* the device copy already holds it */ }
    });
  } catch (e) { console.warn('appearance:', e); }
  const _energyBoot = (() => { try { return Appearance.state().energy; } catch { return false; } })();
  window.addEventListener('DOMContentLoaded', async () => {
    const canvas = document.getElementById('bg-canvas');
    if (canvas && !_energyBoot) ThreeBG.init(canvas);
    try { await Backend.init(); } catch (e) { console.warn('Backend init:', e); }
    /* THE SWITCHES ARE READ ONCE, BEFORE THE FIRST PAGE IS DRAWN.

       Every page that asks whether a feature is on asks synchronously —
       a tab bar cannot await — so the answer has to be in hand before
       anything renders, or a feature that IS on would draw itself as off
       for the first second and then flicker. One request per session, and
       it never blocks: an unreachable config leaves the defaults, which
       for anything expensive means off. See js/features.js. */
    if (typeof Features !== 'undefined') { try { await Features.load(); } catch { /* defaults */ } }
    route();
  });
})();
