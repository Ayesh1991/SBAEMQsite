/* ============================================================
   dev-console.js — the owner-only content pipeline.

   Flow:
     1. Fetch the list of JSON papers in the Drive folder (and its
        subfolders) from the Cloudflare function at
        AUREUM_CONFIG.drive.apiBase. If that is unreachable, fall
        back to the bundled data/drive-index.json snapshot.
     2. Show only files that are NOT already published (diffed by a
        stable key derived from the Drive file id / title).
     3. For each new file, auto-suggest Category → Section → Topic
        from its folderTag (via the syllabus). The owner can change
        any of these, then Approve to publish.
     4. Publishing stores the paper (with its content) through the
        backend, so it appears in the library for everyone.

   Nothing here can write to Google Drive — it only reads.
   ============================================================ */

const DevConsole = (() => {
  let ctx = null;
  let driveFiles = [];      // [{key,id,name,folder,paper?,meta?}]
  let published = [];
  let syllabus = null;
  let bpEdit = null;        // Blueprint Studio working copy (deep clone of the loaded doc)
  let bpCoverage = null;    // last computed { sba:{name:{matched,pool,areas}}, emq:{...} }

  /**
   * Entry point. section = 'hub' | 'papers' | 'cards' | 'users' | 'blueprint'
   * | 'remake' (how far through the second edition)
   * | 'review' (flagged-question workshop) | 'ai' (AI systems panel).
   * The hub is a card launcher; each section is its own page with a back link.
   */
  async function render(view, context, section = 'hub') {
    ctx = context;
    syllabus = await ctx.Data.loadSyllabus();
    if (section === 'papers') return renderPapersSection(view);
    if (section === 'cards') return renderCardsSection(view);
    if (section === 'users') return renderUsersSection(view);
    if (section === 'blueprint') return renderBlueprintSection(view);
    if (section === 'review') return renderReviewSection(view);
    if (section === 'ai') return renderAiSection(view);
    if (section === 'tearoom') return renderTeaSection(view);
    if (section === 'essays') return renderEssaysSection(view);
    if (section === 'osce') return renderOsceSection(view);
    if (section === 'cases') return renderCasesSection(view);
    if (section === 'settings') return renderSettingsSection(view);
    if (section === 'cpd') return renderCpdSection(view);
    if (section === 'courses') return renderCoursesSection(view);
    if (section === 'remake') return renderRemakeSection(view);
    if (section === 'ads') return renderAdsSection(view);
    if (section === 'billing') return renderBillingSection(view);
    return renderHub(view);
  }

  /* ---------------- hub ---------------- */

  async function renderHub(view) {
    const { esc } = ctx;
    let paperN = '…', deckN = '…', userN = '…';
    view.innerHTML = `
      <section class="page">
        <header data-animate>
          <p class="kicker">DEVELOPER CONSOLE</p>
          <h1 class="page-title">Mission control</h1>
          <p class="muted">Backend: <strong>${ctx.Backend.mode === 'cloud' ? 'Supabase (shared)' : 'local (this browser)'}</strong> — pick a workspace.</p>
        </header>
        ${/* STAND IN A COURSE — v133. An editor could reach every course's
              CONTENT (the console lists them all) but could only ever LOOK
              at the site as somebody on their own course, because the
              profile picker offered the open ones and nothing else. This
              is the same switch as the profile's, put where the work
              happens: checking a page across courses is a dozen trips
              otherwise. */''}
        <div id="dev-standin"></div>
        <div id="dev-unfiled"></div>
        <div class="dev-hub" data-animate>
          <a class="dev-hub-card" href="#/dev/papers" style="--hub-accent:linear-gradient(135deg,#5eead4,#3987e5)">
            <span class="dev-hub-ico">📄</span>
            <h3>SBA / EMQ importer</h3>
            <p>Scan Drive for question papers, classify against the curriculum, publish to the library.</p>
            <span class="dev-hub-count" id="hub-papers">…</span>
          </a>
          <a class="dev-hub-card" href="#/dev/cards" style="--hub-accent:linear-gradient(135deg,#a78bfa,#e879b9)">
            <span class="dev-hub-ico">🃏</span>
            <h3>Flashcard importer</h3>
            <p>Scan the flashcard folder, validate decks by content, publish to the Flashcards tab.</p>
            <span class="dev-hub-count" id="hub-decks">…</span>
          </a>
          <a class="dev-hub-card" href="#/dev/users" style="--hub-accent:linear-gradient(135deg,#f4c95d,#e8a33d)">
            <span class="dev-hub-ico">👥</span>
            <h3>User management</h3>
            <p>Registered accounts, AI usage per user, and selective feature unlock.</p>
            <span class="dev-hub-count" id="hub-users">…</span>
          </a>
          <a class="dev-hub-card" href="#/dev/blueprint" style="--hub-accent:linear-gradient(135deg,#34d399,#5eead4)">
            <span class="dev-hub-ico">🧭</span>
            <h3>Exam blueprint</h3>
            <p>The weights behind the adaptive simulator's daily mock. Upload a new version any time.</p>
            <span class="dev-hub-count" id="hub-bp">…</span>
          </a>
          <a class="dev-hub-card" href="#/dev/review" style="--hub-accent:linear-gradient(135deg,#e05263,#e8a33d)">
            <span class="dev-hub-ico">🚩</span>
            <h3>Question review</h3>
            <p>Every question any user flagged as wrong, with their reasoning. Edit, correct or delete — flagged questions stay out of mocks until resolved.</p>
            <span class="dev-hub-count" id="hub-flags">…</span>
          </a>
          <a class="dev-hub-card" href="#/dev/ai" style="--hub-accent:linear-gradient(135deg,#7dd3fc,#a78bfa)">
            <span class="dev-hub-ico">🤖</span>
            <h3>AI systems</h3>
            <p>Every AI engine on the platform: enable, pick the model, choose how the cost is split, and watch the monthly spend per system.</p>
            <span class="dev-hub-count" id="hub-ai">…</span>
          </a>
          <a class="dev-hub-card" href="#/dev/tearoom" style="--hub-accent:linear-gradient(135deg,#e879b9,#7dd3fc)">
            <span class="dev-hub-ico">☕</span>
            <h3>Tea room</h3>
            <p>Wall, chat, refresh cadence and moderation.</p>
            <span class="dev-hub-count" id="hub-tea">…</span>
          </a>
          <a class="dev-hub-card" href="#/dev/essays" style="--hub-accent:linear-gradient(135deg,#f4c95d,#a78bfa)">
            <span class="dev-hub-ico">📝</span>
            <h3>Essay importer</h3>
            <p>Scan Drive for structured-essay mock papers (SAQ/SEQ), validate and publish to the Essay section.</p>
            <span class="dev-hub-count" id="hub-essays">…</span>
          </a>
          <a class="dev-hub-card" href="#/dev/osce" style="--hub-accent:linear-gradient(135deg,#5eead4,#3987e5)">
            <span class="dev-hub-ico">🎙</span>
            <h3>OSCE stations</h3>
            <p>Import spoken OSCE stations (scenario, questions, marking scheme) and publish them to the OSCE tab.</p>
            <span class="dev-hub-count" id="hub-osce">…</span>
          </a>
          <a class="dev-hub-card" href="#/dev/cases" style="--hub-accent:linear-gradient(135deg,#f0abfc,#8b5cf6)">
            <span class="dev-hub-ico">🩺</span>
            <h3>Case discussions</h3>
            <p>Import long cases (vignette, phases, viva questions with model answers) for the Case discussion tab.</p>
            <span class="dev-hub-count" id="hub-cases">…</span>
          </a>
          <a class="dev-hub-card" href="#/dev/settings" style="--hub-accent:linear-gradient(135deg,#f4c95d,#34d399)">
            <span class="dev-hub-ico">⚙</span>
            <h3>Rates &amp; settings</h3>
            <p>The dollar rate, the prepaid wallet, and the top-up requests waiting for your approval.</p>
            <span class="dev-hub-count" id="hub-wallet">…</span>
          </a>
          <a class="dev-hub-card" href="#/dev/courses" style="--hub-accent:linear-gradient(135deg,#e8a33d,#e879b9)">
            <span class="dev-hub-ico">🎓</span>
            <h3>Courses</h3>
            <p>The exams AUREUM prepares people for. Open a new one, fill it with content before anybody can choose it, and set what its candidates are called.</p>
            <span class="dev-hub-count" id="hub-courses">…</span>
          </a>
          <a class="dev-hub-card" href="#/dev/remake" style="--hub-accent:linear-gradient(135deg,#e05263,#f4c95d)">
            <span class="dev-hub-ico">♻️</span>
            <h3>Re-make backlog</h3>
            <p>How far through the second edition, counted in questions rather than topics — what is replaced, what is in review, what has not been started, and which superseded papers are still being offered.</p>
            <span class="dev-hub-count" id="hub-remake">…</span>
          </a>
          <a class="dev-hub-card" href="#/dev/ads" style="--hub-accent:linear-gradient(135deg,#f0abfc,#f4c95d)">
            <span class="dev-hub-ico">📺</span>
            <h3>Sponsors</h3>
            <p>The five-second message before the app opens: campaigns, the approval each one needs before it can run, and the monthly figure a drug company is handed.</p>
            <span class="dev-hub-count" id="hub-ads">…</span>
          </a>
          <a class="dev-hub-card" href="#/dev/billing" style="--hub-accent:linear-gradient(135deg,#34d399,#f4c95d)">
            <span class="dev-hub-ico">⭐</span>
            <h3>Subscriptions</h3>
            <p>Who is paying for which course through PayHere, what renews when, and the cancellations PayHere did not confirm — which wait here for you to finish in its portal.</p>
            <span class="dev-hub-count" id="hub-billing">→</span>
          </a>
          <a class="dev-hub-card" href="#/dev/cpd" style="--hub-accent:linear-gradient(135deg,#5eead4,#818cf8)">
            <span class="dev-hub-ico">📖</span>
            <h3>CPD importer</h3>
            <p>Scan Drive for TOG CPD volumes (ogr-cpd-v1/v2, true/false + SBA), validate and publish to Library → CPD.</p>
            <span class="dev-hub-count" id="hub-cpd">…</span>
          </a>
        </div>
      </section>`;
    ctx.FX.viewIn(view);
    // decorate counts asynchronously (all reads are device-cached)
    try { paperN = (await ctx.Data.publishedPapers()).length + ' published'; } catch { paperN = '—'; }
    try { deckN = ((await ctx.Backend.getFlashcardDecks()) || []).length + ' decks live'; } catch { deckN = '—'; }
    let cpdN = '—';
    try { const cv = (await ctx.Backend.getCpdVolumes()) || [];
      const qn = cv.reduce((n, v) => n + (v.sections || []).reduce((m, x) => m + (x.questions || []).length, 0), 0);
      cpdN = cv.length ? `${cv.length} volume${cv.length !== 1 ? 's' : ''} · ${qn} questions` : 'none yet';
    } catch { cpdN = 'run schema.sql'; }
    try { userN = ((await ctx.Backend.listAllUsers()) || []).length + ' accounts'; } catch { userN = 'run schema.sql'; }
    let bpN = 'bundled default';
    try { const bp = await Blueprint.load(); if (bp?.sba?.length) bpN = `v${bp.version} · ${bp.sba.length}+${bp.emq.length} topics`; } catch { /* keep default */ }
    let flagN = '—';
    try { const fl = (await ctx.Backend.listAllFlags()) || []; const open = new Set(fl.filter(f => !f.resolved).map(f => f.questionKey)).size; flagN = open ? `${open} awaiting review` : 'all clear'; } catch { flagN = 'run schema.sql'; }
    let aiN = '—';
    try { const fc = (await ctx.Backend.getAiFeatures()) || {}; const live = AI_FEATURES.filter(f => f.status === 'live' && (fc[f.id]?.enabled ?? f.defaults.enabled)).length; aiN = `${live}/${AI_FEATURES.length} systems on`; } catch { aiN = '—'; }
    let essayN = '—';
    try { essayN = ((await ctx.Backend.getEssayPapers()) || []).length + ' papers'; } catch { essayN = 'run schema.sql'; }
    const put = (id, v) => { const el = view.querySelector(id); if (el) el.textContent = v; };
    put('#hub-papers', paperN); put('#hub-decks', deckN); put('#hub-users', userN); put('#hub-bp', bpN);
    let osceN = '—', walN = '—';
    try { osceN = ((await ctx.Backend.getOsceStations()) || []).length + ' stations'; } catch { osceN = 'run schema.sql'; }
    /* Money waiting on a person is the one count on this page that someone
       else is standing still for, so it says so plainly and the card is
       marked rather than showing a neutral total. */
    try {
      const t = (await ctx.Backend.listAllTopUps()) || [];
      const p = t.filter(x => x.status === 'pending').length;
      const u = t.filter(x => x.status === 'approved' && x.extracted?.provisional && !x.extracted?.confirmed).length;
      walN = p || u
        ? [p ? `${p} to approve` : '', u ? `${u} to confirm` : ''].filter(Boolean).join(' · ')
        : t.length + ' top-ups';
      const card = view.querySelector('#hub-wallet')?.closest('.dev-hub-card');
      if (card) card.classList.toggle('is-waiting', !!(p || u));
    } catch { walN = 'run schema.sql'; }
    put('#hub-flags', flagN); put('#hub-ai', aiN); put('#hub-essays', essayN);
    put('#hub-osce', osceN); put('#hub-wallet', walN);
    put('#hub-cpd', cpdN);
    let courseN = '—';
    try {
      await Course.load(true);
      const all = Course.all(), live = Course.live().length;
      courseN = all.length ? `${live} open · ${all.length - live} being built` : 'run schema.sql';
    } catch { courseN = 'run schema.sql'; }
    put('#hub-courses', courseN);
    /* The hub shows the one number worth seeing from outside the page. */
    try {
      const pct = await remakePercent();
      if (pct != null) put('#hub-remake', pct + '%');
    } catch { /* decorative */ }
    paintStandIn(view.querySelector('#dev-standin'));
    paintUnfiled(view.querySelector('#dev-unfiled'));
  }

  /* ---------------- content filed nowhere ----------------

     THE LOUD HALF OF A FAIL-CLOSED RULE. Reading content is decided by
     `is_preview or can_read_tracks(tracks)`, and an empty `tracks` passes
     only for an editor — so a row filed nowhere is visible to whoever
     wrote it and to no candidate at all. That is the right way round: the
     alternative leaks paid content. But a rule that fails closed and says
     nothing is indistinguishable from a bank that has lost your work, and
     the person who needs telling is the only person who can still see it.

     So this panel exists, and it is drawn ONLY when there is something in
     it. A permanent "0 items filed nowhere" would be furniture, and
     furniture stops being read. */
  async function paintUnfiled(host) {
    if (!host) return;
    let rows = [];
    try { rows = (await ctx.Backend.listUntagged()) || []; } catch { host.innerHTML = ''; return; }
    if (!rows.length) { host.innerHTML = ''; return; }
    /* EVERY COURSE, NOT THE OPEN ONES — the same bug as the importer's
       picker, in the same words: a course is FILLED before it is opened,
       so offering only the open ones makes the one you are filling the
       one you cannot choose. */
    let live = [];
    try { await Course.load(); live = Course.all(); } catch { /* handled below */ }

    const byTable = {};
    rows.forEach(r => { (byTable[r.table] = byTable[r.table] || []).push(r); });
    const { esc } = ctx;
    host.innerHTML = `
      <div class="card dev-unfiled" data-animate>
        <h3 class="card-title">⚠ ${rows.length} item${rows.length > 1 ? 's' : ''} filed under no course</h3>
        <p class="muted">Content with no course is readable by editors and by <strong>nobody else</strong> —
          it will not appear in any candidate's bank. That is deliberate, so that nothing leaks out of a paid
          course by accident, but it means these need filing before anyone can see them.</p>
        <ul class="dev-unfiled-list">
          ${Object.keys(byTable).map(t => `<li><strong>${esc(byTable[t][0].label)}</strong> ×${byTable[t].length}
            <span class="muted tiny">${esc(byTable[t].slice(0, 4).map(r => r.title).join(', '))}${byTable[t].length > 4 ? ' …' : ''}</span></li>`).join('')}
        </ul>
        ${live.length ? `
          <label class="field"><span>File all of them under</span>
            <select class="dev-role" id="unfiled-track">
              ${live.map(t => `<option value="${esc(t.id)}">${esc(t.name)}${t.isLive ? '' : ' — being built'}</option>`).join('')}
            </select></label>
          <p class="muted tiny">An item that already has a course is not touched. If some of these belong
            somewhere else, file the bulk here and move the rest from their own editor.</p>
          <button class="btn btn-gold btn-sm" id="unfiled-go">File ${rows.length} item${rows.length > 1 ? 's' : ''}</button>
          <p class="form-error" id="unfiled-err" role="alert" hidden></p>
        ` : `<p class="muted">No course exists yet, so there is nowhere to file these. Create one first.</p>`}
      </div>`;
    host.querySelector('#unfiled-go')?.addEventListener('click', async e => {
      const btn = e.currentTarget, err = host.querySelector('#unfiled-err');
      const id = host.querySelector('#unfiled-track').value;
      err.hidden = true; btn.disabled = true; btn.textContent = 'Filing…';
      try {
        /* The subject comes from the course when the course has one
           speciality, and is left alone when it has five — guessing which
           of five subjects a paper is about would be worse than leaving
           it unset, because a wrong subject hides it from the right chip. */
        const sub = Course.byId(id)?.speciality || null;
        let n = 0;
        for (const t of Object.keys(byTable)) {
          n += await ctx.Backend.fileUnder(t, byTable[t].map(r => r.id), [id], sub);
        }
        /* Every bank caches its listing, and the rows that just became
           readable are not in those copies. */
        try { ctx.Data.bustPapers?.(); } catch {}
        try { if (typeof OSCE !== 'undefined') OSCE.bustStations?.(); } catch {}
        btn.textContent = `Filed ${n}`;
        setTimeout(() => paintUnfiled(host), 700);
      } catch (ex) {
        err.textContent = ex.message; err.hidden = false;
        btn.disabled = false; btn.textContent = 'Try again';
      }
    });
  }

  const backLink = `<a class="link muted dev-back" href="#/dev">← Developer</a>`;

  /* ---------------- section: SBA/EMQ papers ---------------- */

  async function renderPapersSection(view) {
    const { esc } = ctx;
    view.innerHTML = `
      <section class="page">
        ${backLink}
        <header data-animate>
          <p class="kicker">DEVELOPER · SBA / EMQ IMPORTER</p>
          <h1 class="page-title">Question papers</h1>
          <p class="muted">Source folder: <code>${esc(ctx.cfg.drive.folderId)}</code> ·
            Backend: <strong>${ctx.Backend.mode === 'cloud' ? 'Supabase (shared)' : 'local (this browser)'}</strong></p>
        </header>

        <div class="dev-toolbar" data-animate>
          <button class="btn btn-gold" id="dev-scan">Scan Drive for new papers</button>
          <label class="wl-f" style="max-width:260px" id="pp-track-wrap" hidden><span>Course</span>
            <select class="sel" id="pp-import-track"></select></label>
          <label class="wl-f" style="max-width:260px" id="pp-subject-wrap" hidden><span>Subject</span>
            <select class="sel" id="pp-import-subject"></select></label>
          ${editionField('pp-import-edition')}
          <span class="dev-status" id="dev-status"></span>
        </div>

        <div id="dev-list" data-animate></div>

        <div class="card" data-animate>
          <details class="dev-collapse">
            <summary><span class="card-title">Published papers (…)</span><span class="dc-caret">▸</span></summary>
            <div id="dev-published"></div>
          </details>
        </div>

        <div class="card" data-animate>
          <details class="dev-collapse">
            <summary><span class="card-title">Manual import (paste JSON)</span><span class="dc-caret">▸</span></summary>
            <p class="muted">Paste a single paper's JSON (ogr-paper-v1) to validate and publish it directly.
              A paper may carry <strong>sba</strong>, <strong>emq</strong> and <strong>tf</strong> (true/false)
              in any combination — see <code>docs/JSON_FORMAT.md</code>.</p>
            <textarea id="dev-paste" class="dev-textarea" placeholder='{ "schema": "ogr-paper-v1", "topic": "…", "sba": [...], "emq": [...], "tf": [...] }'></textarea>
            <button class="btn btn-primary" id="dev-paste-btn" style="margin-top:12px">Validate &amp; stage</button>
            <div id="dev-paste-result"></div>
          </details>
        </div>

        <div class="card" data-animate>
          <details class="dev-collapse">
            <summary><span class="card-title">Manage curriculum</span><span class="dc-caret">▸</span></summary>
          <p class="muted">Add a new category, a section inside a category, or a topic inside a section
            (including <strong>Mock Paper 1, 2, 3…</strong>). New entries appear as targets when you index papers.</p>
          ${/* WHOSE SYLLABUS. A tree belongs to one exam — Anatomy and
                Physiology are a Part 1 candidate's categories and nobody
                else's — so every edit below has to be aimed at a course
                before it is made. This is the only control on the page that
                is shown even with one course open, because what it edits is
                not obvious from the rows underneath it. */''}
          <label class="field curr-course-wrap" style="max-width:380px"><span>Editing the syllabus for</span>
            <select class="sel" id="curr-course"></select>
            <span class="tiny muted" id="curr-course-note"></span></label>
          <div class="curr-mgr">
            <div class="curr-row">
              <label>New category
                <input type="text" id="curr-cat-title" placeholder="e.g. Rapid Revision">
              </label>
              <button class="btn btn-ghost btn-sm" id="curr-add-cat">Add category</button>
            </div>
            <div class="curr-row">
              <label>Add section to
                <select id="curr-sec-cat"></select>
              </label>
              <label>Section title
                <input type="text" id="curr-sec-title" placeholder="e.g. Full Mock Papers">
              </label>
              <button class="btn btn-ghost btn-sm" id="curr-add-sec">Add section</button>
            </div>
            <div class="curr-row">
              <label>Add topic to
                <select id="curr-top-cat"></select>
              </label>
              <label>Section
                <select id="curr-top-sec"></select>
              </label>
              <label>Topic title
                <input type="text" id="curr-top-title" placeholder="e.g. Mock Paper 4">
              </label>
              <button class="btn btn-ghost btn-sm" id="curr-add-top">Add topic</button>
            </div>
            <p class="curr-msg" id="curr-msg"></p>
          </div>
          <details class="dev-collapse curr-bulk">
            <summary><span class="card-title">Paste a whole tree</span><span class="dc-caret">▸</span></summary>
            <p class="muted">A new course needs a syllabus before a single paper can be filed, and typing
              Anatomy, Physiology, Pathology, Microbiology and Genetics one topic at a time is a hundred
              clicks. Paste the tree instead — it <strong>merges</strong>, so running it twice adds nothing
              and nothing already there is removed.</p>
            <textarea id="curr-json" class="dev-textarea" rows="10"
              placeholder='{ "categories": [ { "id": "anatomy", "title": "Anatomy", "sections": [ { "id": "pelvis", "title": "Pelvic anatomy", "topics": [ { "id": "bony-pelvis", "title": "Bony pelvis" } ] } ] } ] }'></textarea>
            <p class="muted tiny">Ids may be left out and will be made from the titles. A topic may carry
              <code>tags</code>; without them its own title is the tag, which is what the Drive folder
              matcher looks for.</p>
            <button class="btn btn-primary" id="curr-json-btn" style="margin-top:10px">Merge into this course</button>
            <p class="curr-msg" id="curr-json-msg"></p>
          </details>
          </details>
        </div>
      </section>`;

    view.querySelector('#dev-scan').addEventListener('click', scan);
    view.querySelector('#dev-paste-btn').addEventListener('click', stagePasted);
    await wireCurriculumManager(view);
    await fillCoursePicker(view, '#pp-track-wrap', '#pp-import-track');
    await fillSubjectPicker(view, '#pp-subject-wrap', '#pp-import-subject', '#pp-import-track');
    /* A PAPER IS CLASSIFIED AGAINST THE COURSE IT IS BEING IMPORTED INTO,
       not against the one the editor happens to be studying for. The row
       dropdowns read the module-wide `syllabus`, so changing the toolbar's
       course repoints it and redraws any rows already staged — otherwise a
       final MBBS paper would be filed under Obstetrics because that is what
       the owner's own library shows. */
    view.querySelector('#pp-import-track')?.addEventListener('change', async e => {
      const status = view.querySelector('#dev-status');
      try {
        syllabus = await ctx.Data.syllabusFor(e.target.value, false);
        if (status) status.innerHTML = (syllabus.categories || []).length
          ? `Classifying against <strong>${ctx.esc(e.target.selectedOptions[0].textContent)}</strong>.`
          : `<span class="bad">${ctx.esc(e.target.selectedOptions[0].textContent)} has no syllabus yet — build one under “Manage curriculum” before importing.</span>`;
      } catch { /* the previous tree stays in force */ }
      /* Re-draw the staged rows so their dropdowns hold the new tree. */
      const list = view.querySelector('#dev-list');
      if (stagedNew.length && list) {
        list.innerHTML = stagedNew.map((f, i) => newFileRow(f, i)).join('');
        stagedNew.forEach((f, i) => wireRow(f, i, list));
      }
    });
    await refreshPublished(view);
    ctx.FX.viewIn(view);
  }

  /* ---------------- section: flashcard decks ---------------- */

  async function renderCardsSection(view) {
    const { esc } = ctx;
    view.innerHTML = `
      <section class="page">
        ${backLink}
        <header data-animate>
          <p class="kicker">DEVELOPER · FLASHCARD IMPORTER</p>
          <h1 class="page-title">Flashcard decks</h1>
          <p class="muted">A <strong>separate</strong> pipeline from question papers. Decks are recognised by their
            content (<code>{ "topic": "…", "cards": [ … ] }</code>), whatever the filename. Published decks
            appear in the Flashcards tab.</p>
        </header>

        <div class="dev-toolbar" data-animate>
          <button class="btn btn-gold" id="fc-scan">Scan flashcard Drive</button>
          ${/* The flashcard importer had neither picker, so a deck could
                only ever be filed under the editor's own course. */''}
          <label class="wl-f" style="max-width:260px" id="fc-track-wrap" hidden><span>Course</span>
            <select class="sel" id="fc-import-track"></select></label>
          <label class="wl-f" style="max-width:260px" id="fc-subject-wrap" hidden><span>Subject</span>
            <select class="sel" id="fc-import-subject"></select></label>
          <span class="dev-status" id="fc-status"></span>
        </div>
        <div id="fc-list" data-animate></div>

        <div class="card" data-animate>
          <details class="dev-collapse">
            <summary><span class="card-title">Published decks (<span id="fc-pub-count">…</span>)</span><span class="dc-caret">▸</span></summary>
            <div id="fc-published"></div>
          </details>
        </div>

        <div class="card" data-animate>
          <details class="dev-collapse">
            <summary><span class="card-title">Paste a deck manually</span><span class="dc-caret">▸</span></summary>
            <textarea id="fc-paste" class="dev-textarea" placeholder='{ "topic": "Breech Presentation", "cards": [ { "question": "…", "answer": "…", "keyPoint": "" } ] }'></textarea>
            <button class="btn btn-primary" id="fc-paste-btn" style="margin-top:12px">Validate &amp; stage</button>
            <div id="fc-paste-result"></div>
          </details>
        </div>
      </section>`;

    view.querySelector('#fc-scan').addEventListener('click', scanCards);
    await fillCoursePicker(view, '#fc-track-wrap', '#fc-import-track');
    await fillSubjectPicker(view, '#fc-subject-wrap', '#fc-import-subject', '#fc-import-track');
    view.querySelector('#fc-paste-btn').addEventListener('click', stagePastedDeck);
    await refreshDecks(view);
    ctx.FX.viewIn(view);
  }

  /* ---------------- section: exam blueprint ---------------- */

  /* WHICH COURSE'S BLUEPRINT IS OPEN. '' means the editor's own course,
     which is what every call did before there was more than one. A blueprint
     is the shape of ONE exam, so editing it without saying which exam is
     the mistake this picker exists to make impossible. */
  let bpTrack = '';
  const bpLoad = () => Blueprint.load(bpTrack || undefined);
  const bpSave = doc => Blueprint.save(doc, bpTrack || undefined);

  async function renderBlueprintSection(view) {
    try { await Course.load(); } catch {}
    const courses = (() => { try { return Course.all(); } catch { return []; } })();
    if (!courses.some(c => c.id === bpTrack)) bpTrack = '';
    view.innerHTML = `
      <section class="page">
        ${backLink}
        <header data-animate>
          <p class="kicker">DEVELOPER · ADAPTIVE SIMULATOR</p>
          <h1 class="page-title">Exam blueprint</h1>
          <p class="muted">Drives which topics the daily mock samples. Upload the blueprint Markdown
            (YAML front-matter) or JSON. Stored on the server and used across devices; the bundled
            <code>data/blueprint.md</code> is the fallback <em>for the course it names</em> —
            every other course starts with no blueprint, because a paper shape transfers to no
            other exam.</p>
        </header>
        <div class="card" data-animate>
          ${courses.length ? `
          <label class="field curr-course-wrap" style="max-width:380px"><span>Blueprint for</span>
            <select class="sel" id="bp-course">
              ${courses.map(t => `<option value="${ctx.esc(t.id)}"${t.id === (bpTrack || Course.currentId()) ? ' selected' : ''}>${ctx.esc(t.short)}</option>`).join('')}
            </select></label>` : ''}
          <div class="dev-toolbar">
            <label class="btn btn-ghost" style="cursor:pointer">⬆ Upload file
              <input type="file" id="bp-file" accept=".md,.markdown,.json,.txt" hidden>
            </label>
            <button class="btn btn-gold" id="bp-edit">✎ Edit in Studio</button>
            <button class="btn btn-ghost" id="bp-coverage">🎯 Check coverage</button>
            <span class="dev-status" id="bp-status"></span>
          </div>
          <div id="bp-summary"></div>
        </div>
        <div id="bp-studio"></div>
      </section>`;

    view.querySelector('#bp-file').addEventListener('change', uploadBlueprint);
    view.querySelector('#bp-edit').addEventListener('click', () => openBlueprintStudio(view));
    view.querySelector('#bp-coverage').addEventListener('click', () => runCoverage(view));
    view.querySelector('#bp-course')?.addEventListener('change', e => {
      bpTrack = e.target.value;
      /* A half-edited blueprint belongs to the course it was opened for, so
         switching course puts the Studio away rather than carrying the edit
         across and saving it to the wrong exam. */
      bpEdit = null;
      view.querySelector('#bp-studio').innerHTML = '';
      refreshBlueprint(view);
    });
    bpEdit = null;
    await refreshBlueprint(view);
    ctx.FX.viewIn(view);
  }

  /* ---------------- blueprint coverage analysis ----------------
     For every bucket and every specific_area, how many questions in the LIVE
     bank actually match — using the SAME signals the selector uses (category
     gate for SBA, AI-tag topic, and keyword affinity against question text).
     Turns "I edited an area" into "…and 7 real questions back it" (or zero). */
  const bpNorm = s => Blueprint.normStr(s);
  const bpSameCat = (a, b) => { a = bpNorm(a); b = bpNorm(b); return a && b && (a === b || a.includes(b) || b.includes(a)); };
  /* Significant words of an area. Long words discriminate best, but short
     acronyms (HIV, DSD, GTD, LSCS) ARE the topic — falling back to them stops
     those areas being reported as "no match" when the bank is full of them. */
  function areaWords(a) {
    const all = bpNorm(a).split(' ').filter(Boolean);
    const long = all.filter(w => w.length > 4);
    return long.length ? long : all.filter(w => w.length >= 3);
  }

  async function buildCoverageIndex() {
    const index = await Simulator.buildIndex();          // [{qkey,kind,category,group,text}]
    let tags = {};
    try { (await ctx.Backend.listQuestionTags?.() || []).forEach(t => tags[t.questionKey] = t); } catch { /* untagged bank still works */ }
    // Pre-tokenise once. Token-set lookups are O(1), so a 9k-question bank
    // scans instantly instead of running tens of thousands of substring scans.
    return index.map(r => {
      const tg = tags[r.qkey];
      const text = bpNorm(tg ? [tg.topic, tg.category, ...(tg.tags || [])].filter(Boolean).join(' ') + ' ' + r.text : r.text);
      return { kind: r.kind, category: r.category, text, tokens: new Set(text.split(' ')), tagTopic: tg?.topic || '' };
    });
  }
  function coverBuckets(enriched, buckets, kind, keyOf, catGate) {
    const byKind = enriched.filter(r => r.kind === kind);
    return buckets.map(b => {
      const name = keyOf(b), nName = bpNorm(name);
      const pool = byKind.filter(r => !catGate || !b.category || bpSameCat(r.category, b.category));
      const areaTokens = (b.areas || []).map(a => ({ area: a, words: areaWords(a) }));
      const areaCounts = areaTokens.map(() => 0);
      let matched = 0;
      for (const r of pool) {
        let hit = (nName && r.text.includes(nName)) || (r.tagTopic && bpSameCat(r.tagTopic, name));
        areaTokens.forEach((at, i) => {
          if (at.words.length && at.words.some(w => r.tokens.has(w))) { areaCounts[i]++; hit = true; }
        });
        if (hit) matched++;
      }
      return { name, weight: b.weight, pool: pool.length, matched, areas: areaTokens.map((at, i) => ({ area: at.area, count: areaCounts[i] })) };
    });
  }
  async function computeCoverage(doc) {
    const enriched = await buildCoverageIndex();
    return {
      sba: coverBuckets(enriched, doc.sba || [], 'SBA', b => b.subcategory || b.category, true),
      emq: coverBuckets(enriched, doc.emq || [], 'EMQ', b => b.theme, false),
      total: enriched.length
    };
  }
  const covClass = c => c.matched === 0 ? 'cov-none' : c.matched < Math.max(3, c.weight) ? 'cov-low' : 'cov-ok';
  const areaClass = n => n === 0 ? 'cov-none' : n < 3 ? 'cov-low' : 'cov-ok';

  async function runCoverage(view) {
    const status = view.querySelector('#bp-status');
    status.textContent = 'Scanning the bank…'; status.className = 'dev-status';
    let doc; try { doc = bpEdit || await bpLoad(); } catch { doc = null; }
    if (!doc) { status.innerHTML = '<span class="bad">No blueprint loaded.</span>'; return; }
    try {
      bpCoverage = await computeCoverage(doc);
      status.innerHTML = `<span class="good">✓ Scanned ${bpCoverage.total} bank questions.</span>`;
      if (bpEdit) drawStudio(view); else drawCoverageReport(view, doc, bpCoverage);
    } catch (e) { status.innerHTML = `<span class="bad">${ctx.esc(e.message || e)}</span>`; }
  }
  function coverageRowsHTML(cov) {
    const row = c => `<tr class="${covClass(c)}">
      <td>${ctx.esc(c.name)}</td><td class="num">w${c.weight}</td>
      <td class="num"><strong>${c.matched}</strong><span class="muted">/${c.pool}</span></td>
      <td>${c.areas.length ? `<div class="cov-areas">${c.areas.map(a => `<span class="cov-chip ${areaClass(a.count)}" title="${ctx.esc(a.area)}">${a.count} · ${ctx.esc(a.area.length > 42 ? a.area.slice(0, 40) + '…' : a.area)}</span>`).join('')}</div>` : '<span class="muted tiny">no specific areas</span>'}</td></tr>`;
    return c => row(c);
  }
  function drawCoverageReport(view, doc, cov) {
    const host = view.querySelector('#bp-studio');
    const rows = coverageRowsHTML(cov);
    const legend = `<p class="cov-legend"><span class="cov-chip cov-ok">backed</span> <span class="cov-chip cov-low">thin (&lt;3)</span> <span class="cov-chip cov-none">no match — nothing in the bank</span></p>`;
    const tbl = (title, arr) => `<div class="card" data-animate><h4>${title}</h4>${legend}
      <div class="table-scroll"><table class="table bp-cov-table"><thead><tr><th>Bucket</th><th>Weight</th><th>Matched</th><th>Specific areas (matches each)</th></tr></thead>
      <tbody>${arr.map(rows).join('')}</tbody></table></div></div>`;
    host.innerHTML = tbl(`SBA coverage · ${cov.sba.length} buckets`, cov.sba) + tbl(`EMQ coverage · ${cov.emq.length} themes`, cov.emq);
  }

  /* ---------------- section: tea room controller ---------------- */

  const TEA_DEFAULTS = { intervalOpen: 20, intervalIdle: 75, maxUploadMb: 8, desktopNotif: true, wallEnabled: true, chatEnabled: true, retentionDays: 0 };
  let teaCfg = { ...TEA_DEFAULTS };

  async function renderTeaSection(view) {
    try { teaCfg = { ...TEA_DEFAULTS, ...((await ctx.Backend.getTeaConfig?.()) || {}) }; } catch { teaCfg = { ...TEA_DEFAULTS }; }
    view.innerHTML = `
      <section class="page">
        ${backLink}
        <header data-animate>
          <p class="kicker">DEVELOPER · TEA ROOM</p>
          <h1 class="page-title">Tea room controller</h1>
          <p class="muted">The wall and the chat are live by polling. Everything below takes effect on each
            member's next page load.</p>
        </header>

        <div class="card" data-animate>
          <h3 class="card-title">⏱ Refresh cadence</h3>
          <p class="muted">How often a member's browser asks for new posts and messages. Lower feels instant and
            costs more egress; the poll is incremental, so an idle board returns almost nothing either way.</p>
          <div class="tea-rows">
            <label class="tea-row">
              <span class="tea-row-lbl">While the wall or chat is open</span>
              <input type="range" min="1" max="60" step="1" id="tea-open" value="${teaCfg.intervalOpen}">
              <output id="tea-open-out">${teaCfg.intervalOpen}s</output>
            </label>
            <label class="tea-row">
              <span class="tea-row-lbl">In the background (badge only)</span>
              <input type="range" min="10" max="300" step="5" id="tea-idle" value="${teaCfg.intervalIdle}">
              <output id="tea-idle-out">${teaCfg.intervalIdle}s</output>
            </label>
          </div>
          <p class="tea-est" id="tea-est"></p>
        </div>

        <div class="card" data-animate>
          <h3 class="card-title">🎛 Features &amp; limits</h3>
          <div class="tea-toggles">
            <label class="dev-up-flag"><label class="dev-flag"><input type="checkbox" id="tea-wall" ${teaCfg.wallEnabled !== false ? 'checked' : ''}><span></span></label> Wall (posts &amp; comments)</label>
            <label class="dev-up-flag"><label class="dev-flag"><input type="checkbox" id="tea-chat" ${teaCfg.chatEnabled !== false ? 'checked' : ''}><span></span></label> Chat (direct &amp; group)</label>
            <label class="dev-up-flag"><label class="dev-flag"><input type="checkbox" id="tea-notif" ${teaCfg.desktopNotif !== false ? 'checked' : ''}><span></span></label> Desktop notifications</label>
          </div>
          <label class="tea-row">
            <span class="tea-row-lbl">Max upload size</span>
            <input type="range" min="1" max="50" step="1" id="tea-mb" value="${teaCfg.maxUploadMb}">
            <output id="tea-mb-out">${teaCfg.maxUploadMb} MB</output>
          </label>
          <div class="dev-toolbar">
            <button class="btn btn-gold" id="tea-save">💾 Save settings</button>
            <button class="btn btn-ghost" id="tea-reset">↺ Defaults</button>
            <span class="dev-status" id="tea-status"></span>
          </div>
        </div>

        <div class="card" data-animate>
          <h3 class="card-title">🧹 Moderation</h3>
          <p class="muted">Every post on the wall, newest first. As the owner you can remove anything.</p>
          <div class="dev-toolbar"><button class="btn btn-ghost btn-sm" id="tea-reload">↻ Reload</button>
            <span class="dev-status" id="tea-mod-status"></span></div>
          <div id="tea-posts"><p class="muted">Loading…</p></div>
        </div>
      </section>`;
    ctx.FX.viewIn(view);
    wireTea(view);
    await refreshTeaPosts(view);
  }

  function teaEstimate(view) {
    const open = Number(view.querySelector('#tea-open').value);
    const idle = Number(view.querySelector('#tea-idle').value);
    // two small requests per poll; ~0.7 KB each round with headers
    const perDay = (3600 / open) * 1 + (3600 / idle) * 7;      // ~1h active + 7h idle
    const mb = (perDay * 0.7) / 1024;
    view.querySelector('#tea-est').innerHTML =
      `≈ <strong>${Math.round(perDay)}</strong> polls per member per day · about <strong>${mb.toFixed(1)} MB</strong> egress each,
       <strong>${(mb * 30).toFixed(0)} MB</strong> a month. For 20 members that is roughly
       <strong>${((mb * 30 * 20) / 1024).toFixed(2)} GB</strong> of your monthly allowance.`;
  }

  function wireTea(view) {
    const sync = () => {
      view.querySelector('#tea-open-out').textContent = view.querySelector('#tea-open').value + 's';
      view.querySelector('#tea-idle-out').textContent = view.querySelector('#tea-idle').value + 's';
      view.querySelector('#tea-mb-out').textContent = view.querySelector('#tea-mb').value + ' MB';
      teaEstimate(view);
    };
    ['#tea-open', '#tea-idle', '#tea-mb'].forEach(sel => view.querySelector(sel).addEventListener('input', sync));
    sync();
    view.querySelector('#tea-reset').addEventListener('click', () => {
      Object.assign(teaCfg, TEA_DEFAULTS);
      view.querySelector('#tea-open').value = TEA_DEFAULTS.intervalOpen;
      view.querySelector('#tea-idle').value = TEA_DEFAULTS.intervalIdle;
      view.querySelector('#tea-mb').value = TEA_DEFAULTS.maxUploadMb;
      view.querySelector('#tea-wall').checked = true;
      view.querySelector('#tea-chat').checked = true;
      view.querySelector('#tea-notif').checked = true;
      sync();
    });
    view.querySelector('#tea-save').addEventListener('click', async e => {
      const status = view.querySelector('#tea-status');
      e.target.disabled = true; status.textContent = 'Saving…'; status.className = 'dev-status';
      const next = {
        intervalOpen: Number(view.querySelector('#tea-open').value),
        intervalIdle: Number(view.querySelector('#tea-idle').value),
        maxUploadMb: Number(view.querySelector('#tea-mb').value),
        wallEnabled: view.querySelector('#tea-wall').checked,
        chatEnabled: view.querySelector('#tea-chat').checked,
        desktopNotif: view.querySelector('#tea-notif').checked
      };
      try {
        await ctx.Backend.saveTeaConfig(next);
        if (typeof Cache !== 'undefined') Cache.bust('tearoom-cfg');
        try { await TeaRoom.loadCfg(); } catch {}
        teaCfg = next;
        status.innerHTML = '<span class="good">✓ Saved — members pick this up on their next load.</span>';
      } catch (err) { status.innerHTML = `<span class="bad">${ctx.esc(err.message || err)}</span>`; }
      e.target.disabled = false;
    });
    view.querySelector('#tea-reload').addEventListener('click', () => refreshTeaPosts(view));
  }

  async function refreshTeaPosts(view) {
    const host = view.querySelector('#tea-posts');
    let list = [];
    try { list = (await ctx.Backend.listDiscussions?.({ limit: 60 })) || []; } catch { list = []; }
    if (!list.length) { host.innerHTML = `<p class="muted">No posts yet.</p>`; return; }
    host.innerHTML = `<div class="table-scroll"><table class="table">
      <thead><tr><th>Author</th><th>Post</th><th class="num">💬</th><th class="num">👍</th><th>When</th><th></th></tr></thead>
      <tbody>${list.map(p => `<tr>
        <td>${ctx.esc(p.author_name || '')}</td>
        <td>${ctx.esc(String(p.topic || '').slice(0, 90))}${p.kind === 'question' ? ' <span class="chip chip-sba">Q</span>' : ''}</td>
        <td class="num">${p.reply_count || 0}</td><td class="num">${p.reaction_count || 0}</td>
        <td class="muted">${p.created_at ? ctx.esc(new Date(p.created_at).toLocaleDateString()) : ''}</td>
        <td><button class="link-btn" data-del-post="${ctx.esc(p.id)}">remove</button></td>
      </tr>`).join('')}</tbody></table></div>`;
    host.querySelectorAll('[data-del-post]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Remove this post and its comments?')) return;
      try { await ctx.Backend.deleteDiscussion(b.dataset.delPost); } catch (e) { alert(e.message || e); }
      refreshTeaPosts(view);
    }));
  }

  /* ---------------- section: users ---------------- */

  async function renderUsersSection(view) {
    /* The per-user panel lists a row per course, so the courses have to be
       in hand before the first one is drawn. */
    try { await Course.load(); } catch { /* the rest of the page still works */ }
    view.innerHTML = `
      <section class="page">
        ${backLink}
        <header data-animate>
          <p class="kicker">DEVELOPER · USER MANAGEMENT</p>
          <h1 class="page-title">Users &amp; access</h1>
          <p class="muted">Everyone registered on the site — activity, AI usage, and selective unlock of the
            advanced features. (Cloud mode needs the updated schema.sql run once.)</p>
        </header>
        <div class="card" data-animate>
          <div id="dev-users"><p class="muted">Loading users…</p></div>
        </div>
      </section>`;
    await refreshUsers(view);
    ctx.FX.viewIn(view);
  }

  /* The course an editor is standing in, switchable from the hub. It is
     the REAL course switch — Course.choose() — not a pretend one: a
     preview mode that only some pages honoured would show a different
     site from the one candidates get, which is the opposite of the
     point. */
  async function paintStandIn(host) {
    if (!host) return;
    let courses = [], now = '';
    try { await Course.load(); courses = Course.all(); now = Course.currentId(); } catch { return; }
    if (courses.length < 2) { host.innerHTML = ''; return; }
    const { esc } = ctx;
    host.innerHTML = `
      <div class="card dev-standin" data-animate>
        <div>
          <h3 class="card-title">You are looking at the site as</h3>
          <p class="muted tiny">Everything outside this console — the library, the mocks, the OSCE bank,
            the decks — is filtered to this course. Switch to see what its candidates see.</p>
        </div>
        <label class="wl-f"><span>Course</span>
          <select class="sel" id="standin-course">
            ${courses.map(t => `<option value="${esc(t.id)}"${t.id === now ? ' selected' : ''}>${esc(t.short)}${t.isLive ? '' : ' — being built'}</option>`).join('')}
          </select></label>
        <span class="dev-status" id="standin-msg"></span>
      </div>`;
    host.querySelector('#standin-course').addEventListener('change', async e => {
      const msg = host.querySelector('#standin-msg');
      const id = e.target.value;
      msg.textContent = 'Switching…'; msg.className = 'dev-status muted';
      try {
        await Course.choose(id);
        /* choose() drops the six course-scoped caches; the console's own
           lists are read fresh on the next render. */
        msg.textContent = '✓ Now on ' + (Course.current()?.short || id);
        msg.className = 'dev-status good';
      } catch (err) {
        msg.textContent = err.message || String(err); msg.className = 'dev-status bad';
      }
    });
  }

  /* ---------------- curriculum manager ---------------- */

  function slugify(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); }

  async function wireCurriculumManager(view) {
    const catSel = view.querySelector('#curr-sec-cat');
    const tCatSel = view.querySelector('#curr-top-cat');
    const tSecSel = view.querySelector('#curr-top-sec');
    const msg = view.querySelector('#curr-msg');
    const say = (t, ok) => { msg.textContent = t; msg.className = 'curr-msg ' + (ok ? 'good' : 'bad'); };

    /* WHICH COURSE'S TREE IS BEING EDITED. Everything below reads and
       writes `tree`, never the module-wide `syllabus` — that one belongs to
       the course the EDITOR is personally on, and editing a different
       course's syllabus must not be confused with it. */
    const courseSel = view.querySelector('#curr-course');
    const courseNote = view.querySelector('#curr-course-note');
    let tree = { categories: [] };
    try { await Course.load(); } catch {}
    const courses = Course.all();
    courseSel.innerHTML = courses.length
      ? courses.map(t => `<option value="${ctx.esc(t.id)}"${t.id === Course.currentId() ? ' selected' : ''}>${ctx.esc(t.short)}</option>`).join('')
      : `<option value="">(no courses — run schema.sql)</option>`;

    const editing = () => courseSel.value || '';
    async function loadTree() {
      try { tree = await ctx.Data.syllabusFor(editing(), true); }
      catch { tree = { categories: [] }; }
      const n = (tree.categories || []).length;
      const tops = (tree.categories || []).reduce((a, c) =>
        a + (c.sections || []).reduce((b, x) => b + (x.topics || []).length, 0), 0);
      /* An empty tree is the normal state of a course nobody has written a
         syllabus for, and saying so plainly is the difference between "this
         is new" and "this is broken". */
      courseNote.textContent = n
        ? `${n} categor${n === 1 ? 'y' : 'ies'} · ${tops} topic${tops === 1 ? '' : 's'}`
        : 'No syllabus yet — nothing can be filed under this course until it has one.';
      refillCategories();
    }
    courseSel.addEventListener('change', loadTree);

    function refillCategories() {
      const opts = (tree.categories || []).map(c => `<option value="${c.id}">${ctx.esc(c.title)}</option>`).join('');
      catSel.innerHTML = opts; tCatSel.innerHTML = opts; refillTopicSections();
    }
    function refillTopicSections() {
      const cat = (tree.categories || []).find(c => c.id === tCatSel.value);
      tSecSel.innerHTML = (cat?.sections || []).map(s => `<option value="${s.id}">${ctx.esc(s.title)}</option>`).join('');
    }
    tCatSel.addEventListener('change', refillTopicSections);
    await loadTree();

    /* The stored additions for the course being edited — not the merged
       tree. The bundled file is read-only; only what was added goes back. */
    async function loadCustom() { try { return await ctx.Backend.getCustomCurriculum(editing()); } catch { return { categories: [] }; } }
    /** Save, then re-read both the edited tree and the editor's own. */
    async function commit(custom) {
      await ctx.Backend.saveCustomCurriculum(custom, editing());
      ctx.Data.bustSyllabus();
      syllabus = await ctx.Data.loadSyllabus(true);
      await loadTree();
    }
    function findOrAddCat(custom, id, title) {
      let c = custom.categories.find(x => x.id === id);
      if (!c) { c = { id, title, sections: [] }; custom.categories.push(c); }
      return c;
    }
    function findOrAddSec(cat, id, title) {
      let s = (cat.sections = cat.sections || []).find(x => x.id === id);
      if (!s) { s = { id, title, topics: [] }; cat.sections.push(s); }
      return s;
    }

    view.querySelector('#curr-add-cat').addEventListener('click', async () => {
      const title = view.querySelector('#curr-cat-title').value.trim();
      if (!title) return say('Enter a category title.', false);
      const id = 'cat-' + slugify(title);
      const custom = await loadCustom();
      findOrAddCat(custom, id, title);
      await commit(custom);
      view.querySelector('#curr-cat-title').value = '';
      say(`Added category “${title}” to ${courseSel.value}.`, true);
    });

    view.querySelector('#curr-add-sec').addEventListener('click', async () => {
      const catId = catSel.value; const title = view.querySelector('#curr-sec-title').value.trim();
      if (!title) return say('Enter a section title.', false);
      const cat = (tree.categories || []).find(c => c.id === catId);
      if (!cat) return say('Add a category first — there is nothing to put a section in.', false);
      const id = 'sec-' + slugify(title);
      const custom = await loadCustom();
      const cCat = findOrAddCat(custom, cat.id, cat.title);
      findOrAddSec(cCat, id, title);
      await commit(custom);
      view.querySelector('#curr-sec-title').value = '';
      say(`Added section “${title}” to ${cat.title}.`, true);
    });

    view.querySelector('#curr-add-top').addEventListener('click', async () => {
      const catId = tCatSel.value, secId = tSecSel.value, title = view.querySelector('#curr-top-title').value.trim();
      if (!title) return say('Enter a topic title.', false);
      const cat = (tree.categories || []).find(c => c.id === catId);
      const sec = (cat?.sections || []).find(s => s.id === secId);
      if (!cat || !sec) return say('Add a category and a section first.', false);
      const id = 'top-' + slugify(title);
      const custom = await loadCustom();
      const cCat = findOrAddCat(custom, cat.id, cat.title);
      const cSec = findOrAddSec(cCat, sec.id, sec.title);
      if (!(cSec.topics = cSec.topics || []).find(t => t.id === id)) cSec.topics.push({ id, title, tags: [title] });
      await commit(custom);
      view.querySelector('#curr-top-title').value = '';
      say(`Added topic “${title}” to ${sec.title}.`, true);
    });

    /* ---- a whole tree at once ----
       A new course has no syllabus, and nothing can be filed under it until
       it has one. Building Anatomy, Physiology, Pathology, Microbiology and
       Genetics three clicks at a time is the kind of work that does not get
       done, so the same shape can be pasted. It MERGES: ids already present
       are left alone, so a second paste is a no-op and nothing is lost. */
    view.querySelector('#curr-json-btn').addEventListener('click', async e => {
      const ta = view.querySelector('#curr-json');
      const m = view.querySelector('#curr-json-msg');
      const tell = (t, ok) => { m.textContent = t; m.className = 'curr-msg ' + (ok ? 'good' : 'bad'); };
      let doc;
      try { doc = JSON.parse(ta.value); }
      catch (err) { return tell('That is not valid JSON: ' + err.message, false); }
      const cats = Array.isArray(doc) ? doc : (doc.categories || doc.tree || null);
      if (!Array.isArray(cats) || !cats.length) {
        return tell('Needs a "categories" array with at least one category.', false);
      }
      /* Ids may be left out — a syllabus is written as titles, and making
         somebody invent a slug for every one of eighty topics is how the
         tree ends up with typos in its keys. */
      let nc = 0, ns = 0, nt = 0;
      const clean = [];
      for (const c of cats) {
        const title = String(c.title || c.name || '').trim();
        if (!title) return tell('Every category needs a "title".', false);
        const cat = { id: String(c.id || 'cat-' + slugify(title)), title, sections: [] };
        nc++;
        for (const sx of (c.sections || [])) {
          const st = String(sx.title || sx.name || '').trim();
          if (!st) return tell(`Category “${title}”: every section needs a "title".`, false);
          const sec = { id: String(sx.id || 'sec-' + slugify(st)), title: st, topics: [] };
          ns++;
          for (const tx of (sx.topics || [])) {
            const tt = String(tx.title || tx.name || '').trim();
            if (!tt) return tell(`Section “${st}”: every topic needs a "title".`, false);
            sec.topics.push({ id: String(tx.id || 'top-' + slugify(tt)), title: tt,
              tags: Array.isArray(tx.tags) && tx.tags.length ? tx.tags : [tt] });
            nt++;
          }
          cat.sections.push(sec);
        }
        clean.push(cat);
      }
      e.currentTarget.disabled = true; tell('Merging…', true);
      try {
        const custom = await loadCustom();
        for (const cat of clean) {
          const cCat = findOrAddCat(custom, cat.id, cat.title);
          for (const sec of cat.sections) {
            const cSec = findOrAddSec(cCat, sec.id, sec.title);
            cSec.topics = cSec.topics || [];
            for (const top of sec.topics) {
              if (!cSec.topics.find(x => x.id === top.id)) cSec.topics.push(top);
            }
          }
        }
        await commit(custom);
        ta.value = '';
        tell(`✓ Merged ${nc} categor${nc === 1 ? 'y' : 'ies'}, ${ns} section${ns === 1 ? '' : 's'} and ${nt} topic${nt === 1 ? '' : 's'} into ${courseSel.value}.`, true);
      } catch (err) {
        tell(err.message || String(err), false);
      } finally { e.currentTarget.disabled = false; }
    });
  }

  /* WHICH COURSE A PUBLISHED PAPER IS UNDER, AND HOW TO CHANGE IT — v130.
     This table listed a paper's category and topic but never its COURSE,
     which is the tag that decides who can see it at all. So a paper filed
     under the wrong course looked exactly like one filed correctly, and
     the only repair was to unpublish and import it again — losing nothing
     except the time, but only if you noticed. The picker bug above put
     content in the wrong course without anybody choosing it, which is
     precisely when you need to be able to see and undo that.

     The move writes through fileUnder(), the same call the "filed
     nowhere" panel uses, so there is one way to set these tags and not
     two. */
  async function refreshPublished(view) {
    published = await ctx.Data.publishedPapers();
    const host = view.querySelector('#dev-published');
    const card = host.closest('.card').querySelector('.card-title');
    if (card) card.textContent = `Published papers (${published.length})`;
    let courses = [];
    try { await Course.load(); courses = Course.all(); } catch { courses = []; }
    const nameOf = id => courses.find(c => c.id === id)?.short || id;
    const whose = p => {
      const t = (p.tracks || []).filter(Boolean);
      if (!t.length) return '<span class="bad">nowhere</span>';
      return ctx.esc(t.map(nameOf).join(', '))
        + (p.subject ? ` <span class="muted tiny">· ${ctx.esc(Course.subjectName ? Course.subjectName(p.subject) : p.subject)}</span>` : '');
    };
    host.innerHTML = published.length ? `
      <div class="table-scroll"><table class="table">
        <thead><tr><th>Paper</th><th>Course</th><th>Topic</th><th>SBA/EMQ</th><th>Edition</th><th></th></tr></thead>
        <tbody>${published.map(p => {
          const path = ctx.Data.topicPath(p.categoryId, p.sectionId, p.topicId);
          return `<tr data-pid="${ctx.esc(p.id)}">
            <td>${ctx.esc(p.title)}<div class="muted tiny">${ctx.esc(path.category?.title || p.categoryId || '')}</div></td>
            <td class="muted">${whose(p)}</td>
            <td class="muted">${ctx.esc(path.topic?.title || p.topicId || '')}</td>
            <td class="muted">${p.sba || 0}/${p.emq || 0}</td>
            <td class="muted">${edCell(p)}</td>
            <td>${courses.length > 1 ? `<button class="link-btn" data-move="${ctx.esc(p.id)}" data-mv-table="papers" data-mv-refresh="papers">move</button> ` : ''}${
              p.file ? '<span class="tiny muted">bundled</span>'
                : `<button class="link-btn" data-arch="${ctx.esc(p.id)}" data-arch-table="papers" data-arch-to="${Course.isArchived(p) ? '0' : '1'}"
                     title="${Course.isArchived(p) ? 'Put it back in the bank' : 'Keep the row and its history, stop offering it'}">${Course.isArchived(p) ? 'restore' : 'archive'}</button>
                   <button class="link-btn" data-unpub="${ctx.esc(p.id)}">unpublish</button>`}</td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>` : `<p class="muted">Nothing published through the console yet.</p>`;
    host.querySelectorAll('[data-unpub]').forEach(b => b.addEventListener('click', async () => {
      if (confirm('Unpublish this paper? Candidate history is kept but the paper leaves the library.')) {
        await ctx.Backend.unpublishPaper(b.dataset.unpub);
        ctx.Data.bustPapers?.();
        if (typeof Cache !== 'undefined') Cache.bust('sim-qindex');
        await refreshPublished(view);
      }
    }));
    host.querySelectorAll('[data-move]').forEach(b => b.addEventListener('click', () =>
      moveRow(view, host, b, published.find(x => x.id === b.dataset.move), courses)));
    wireArchive(view, host, 'papers');
  }

  /* ONE MOVE CONTROL, FIVE BANKS — v132. v130 gave this to papers only,
     which left the other four repairable solely by unpublishing and
     importing again. The table it is attached to differs per bank; the
     thing it does does not, so it takes the table name and the row's
     current tags and nothing else.

     `after` is what each bank must do to be seen to have changed: every
     one of them caches its own listing, and a row that just changed
     course is in none of those copies. */
  const MOVABLE = {
    papers: { label: 'paper', after: () => { ctx.Data.bustPapers?.();
      if (typeof Cache !== 'undefined') { Cache.bust('sim-qindex'); Cache.bust('coverage-index'); } } },
    osce_stations: { label: 'station', after: () => { if (typeof OSCE !== 'undefined') { OSCE.bustStations?.(); OSCE.bustCollections?.(); } } },
    essay_papers: { label: 'essay paper', after: () => { if (typeof Essay !== 'undefined') Essay.bustPapers?.(); } },
    flashcard_decks: { label: 'deck', after: () => { if (typeof Flashcards !== 'undefined') Flashcards.bustDecks?.(); } },
    case_files: { label: 'case', after: () => { if (typeof Cases !== 'undefined') Cases.bustCases?.(); } }
  };

  /** The course + subject a row is filed under, drawn for a table cell. */
  function tagCell(rec, courses) {
    const nameOf = id => courses.find(c => c.id === id)?.short || id;
    const t = (rec.tracks || []).filter(Boolean);
    if (!t.length) return '<span class="bad">nowhere</span>';
    return ctx.esc(t.map(nameOf).join(', '))
      + (rec.subject ? ` <span class="muted tiny">· ${ctx.esc(Course.subjectName ? Course.subjectName(rec.subject) : rec.subject)}</span>` : '');
  }

  /** Which edition a row is, and whether it is still offered. */
  function edCell(rec) {
    const n = Course.editionOf ? Course.editionOf(rec) : 1;
    const arch = Course.isArchived && Course.isArchived(rec);
    return `<span class="ed-pill${n > 1 ? ' is-new' : ''}">${n === 1 ? '1st' : n === 2 ? '2nd' : n + 'th'}</span>`
      + (arch ? ' <span class="ed-pill is-arch" title="Kept, with every mark and attempt — just not offered">archived</span>' : '');
  }
  /** Archive or restore, then redraw the list it was clicked in. */
  function wireArchive(view, host, refresher) {
    host.querySelectorAll('[data-arch]').forEach(b => b.addEventListener('click', async () => {
      const on = b.dataset.archTo === '1';
      if (on && !confirm('Archive this?\n\nIt stops being offered in the bank and in mocks. '
        + 'Nothing is deleted — every mark, note and past attempt stays readable.')) return;
      b.disabled = true; b.textContent = on ? 'Archiving…' : 'Restoring…';
      try {
        await ctx.Backend.setArchived(b.dataset.archTable, [b.dataset.arch], on);
        (MOVABLE[b.dataset.archTable] || MOVABLE.papers).after();
        await (REFRESHERS[refresher] || refreshPublished)(view);
      } catch (e) { alert(e.message || e); b.disabled = false; b.textContent = on ? 'archive' : 'restore'; }
    }));
  }

  /** Every course, for a move control. Empty when there is nothing to move between. */
  async function moveCourses() {
    try { await Course.load(); return Course.all(); } catch { return []; }
  }

  /* One row turns into a course + subject picker in place. A modal for a
     two-field change is a lot of furniture, and the row is where you are
     already looking. */
  function moveRow(view, host, btn, paper, courses) {
    const { esc } = ctx;
    const tr = btn.closest('tr');
    if (tr.nextElementSibling?.classList.contains('dev-move-row')) { tr.nextElementSibling.remove(); return; }
    const now = (paper.tracks || [])[0] || '';
    const row = document.createElement('tr');
    row.className = 'dev-move-row';
    row.innerHTML = `<td colspan="5">
      <div class="dev-move">
        <label class="wl-f"><span>Course</span><select class="sel" data-mv-course>
          ${courses.map(c => `<option value="${esc(c.id)}"${c.id === now ? ' selected' : ''}>${esc(c.short)}${c.isLive ? '' : ' — being built'}</option>`).join('')}
        </select></label>
        <label class="wl-f" data-mv-subwrap hidden><span>Subject</span><select class="sel" data-mv-subject></select></label>
        <button class="btn btn-gold btn-sm" data-mv-go>Move</button>
        <button class="btn btn-ghost btn-sm" data-mv-x>Cancel</button>
        <span class="dev-row-msg" data-mv-msg></span>
      </div></td>`;
    tr.after(row);
    const cSel = row.querySelector('[data-mv-course]');
    const sWrap = row.querySelector('[data-mv-subwrap]');
    const sSel = row.querySelector('[data-mv-subject]');
    const drawSubs = () => {
      const subs = courses.find(c => c.id === cSel.value)?.subjects || [];
      if (subs.length < 2) { sWrap.hidden = true; sSel.innerHTML = ''; return; }
      sSel.innerHTML = `<option value="">— leave as it is —</option>` + subs.map(x =>
        `<option value="${esc(x)}"${x === paper.subject ? ' selected' : ''}>${esc(Course.subjectName(x))}</option>`).join('');
      sWrap.hidden = false;
    };
    drawSubs();
    cSel.addEventListener('change', drawSubs);
    row.querySelector('[data-mv-x]').addEventListener('click', () => row.remove());
    row.querySelector('[data-mv-go]').addEventListener('click', async e => {
      const msg = row.querySelector('[data-mv-msg]');
      const table = btn.dataset.mvTable || 'papers';
      e.target.disabled = true; msg.textContent = 'Moving…'; msg.className = 'dev-row-msg muted';
      try {
        await ctx.Backend.fileUnder(table, [paper.id], [cSel.value], sSel.value || null);
        (MOVABLE[table] || MOVABLE.papers).after();
        if (typeof btn.dataset.mvRefresh === 'string' && REFRESHERS[btn.dataset.mvRefresh]) {
          await REFRESHERS[btn.dataset.mvRefresh](view);
        } else await refreshPublished(view);
      } catch (err) {
        msg.textContent = err.message || String(err); msg.className = 'dev-row-msg bad';
        e.target.disabled = false;
      }
    });
  }
  /* Named rather than passed, because the button carries only strings and
     each bank's "draw your published list again" lives in its own
     section. Filled at the bottom of the file, where all five exist. */
  const REFRESHERS = {};

  /* ---------------- scan ---------------- */

  async function scan() {
    const status = document.getElementById('dev-status');
    const list = document.getElementById('dev-list');
    status.textContent = 'Scanning…'; list.innerHTML = '';
    try {
      driveFiles = await fetchDriveIndex();
    } catch (e) {
      status.innerHTML = `<span class="bad">${ctx.esc(e.message)}</span>`;
      return;
    }
    published = await ctx.Data.publishedPapers();
    const publishedKeys = new Set(published.map(p => p.driveKey).filter(Boolean));
    const publishedTitles = new Set(published.map(p => (p.title || '').toLowerCase()));
    let declined = [];
    try { declined = (await ctx.Backend.getDeclinedPapers()) || []; } catch { declined = []; }
    const declinedSet = new Set(declined);

    const newFiles = driveFiles.filter(f => !publishedKeys.has(f.key) && !publishedTitles.has((f.title || '').toLowerCase()) && !declinedSet.has(f.key));
    status.innerHTML = `${driveFiles.length} JSON file${driveFiles.length !== 1 ? 's' : ''} in Drive · <strong>${newFiles.length} new</strong> to index`;

    if (!newFiles.length) { list.innerHTML = `<p class="muted card" style="padding:20px">All Drive papers are already indexed. 🎉</p>`; return; }
    list.innerHTML = newFiles.map((f, i) => newFileRow(f, i)).join('');
    newFiles.forEach((f, i) => wireRow(f, i, list));
    stagedNew = newFiles;
  }
  let stagedNew = [];

  function newFileRow(f, i) {
    const suggest = f.classification || ctx.Data.classifyByTag(f.paper ? (f.paper.folderTag || f.paper.topic) : ((f.folder || '').split(' / ').pop() || String(f.title || '').replace(/\.json$/i, '')));
    const badges = f.counts ? `${f.counts.sba ? `<span class="chip chip-sba">SBA ${f.counts.sba}</span> ` : ''}${f.counts.emq ? `<span class="chip chip-emq">EMQ ${f.counts.emq}</span> ` : ''}${f.counts.tf ? `<span class="chip chip-tf">T/F ${f.counts.tf}</span>` : ''}` : '';
    return `
      <div class="dev-row card" data-i="${i}">
        <div class="dev-row-head">
          <div>
            <p class="dev-file">${ctx.esc(f.title)}</p>
            <p class="muted tiny">${ctx.esc(f.folder || 'root')} · ${badges || 'metadata pending'}</p>
          </div>
          <span class="dev-owner muted tiny">${ctx.esc(f.owner || '')}</span>
        </div>
        <div class="dev-classify">
          <label>Category
            <select data-role="cat" data-i="${i}">
              ${syllabus.categories.map(c => `<option value="${c.id}" ${suggest?.categoryId === c.id ? 'selected' : ''}>${ctx.esc(c.title)}</option>`).join('')}
            </select>
          </label>
          <label>Section <select data-role="sec" data-i="${i}"></select></label>
          <label>Topic <select data-role="top" data-i="${i}"></select></label>
          <button class="btn btn-gold btn-sm" data-role="approve" data-i="${i}">Approve & publish</button>
          <button class="btn btn-ghost btn-sm qr-danger" data-role="decline" data-i="${i}">Decline & remove</button>
        </div>
        <p class="dev-row-msg" data-role="msg" data-i="${i}"></p>
      </div>`;
  }

  function wireRow(f, i, list) {
    const row = list.querySelector(`.dev-row[data-i="${i}"]`);
    const catSel = row.querySelector('[data-role="cat"]');
    const secSel = row.querySelector('[data-role="sec"]');
    const topSel = row.querySelector('[data-role="top"]');
    const suggest = f.classification || ctx.Data.classifyByTag(f.paper ? (f.paper.folderTag || f.paper.topic) : ((f.folder || '').split(' / ').pop() || String(f.title || '').replace(/\.json$/i, '')));

    function fillSections(selCat) {
      const cat = syllabus.categories.find(c => c.id === selCat);
      secSel.innerHTML = cat.sections.map(s => `<option value="${s.id}" ${suggest?.sectionId === s.id ? 'selected' : ''}>${ctx.esc(s.title)}</option>`).join('');
      fillTopics(secSel.value);
    }
    function fillTopics(selSec) {
      const cat = syllabus.categories.find(c => c.id === catSel.value);
      const sec = cat.sections.find(s => s.id === selSec);
      topSel.innerHTML = sec.topics.map(t => `<option value="${t.id}" ${suggest?.topicId === t.id ? 'selected' : ''}>${ctx.esc(t.title)}</option>`).join('');
    }
    catSel.addEventListener('change', () => fillSections(catSel.value));
    secSel.addEventListener('change', () => fillTopics(secSel.value));
    fillSections(catSel.value);

    row.querySelector('[data-role="approve"]').addEventListener('click', () => approve(f, i, { catSel, secSel, topSel, row }));
    row.querySelector('[data-role="decline"]')?.addEventListener('click', async () => {
      if (!confirm(`Decline "${f.title}"?\n\nIt will NOT be published and will NEVER appear in future Drive scans. This cannot be undone from the console.`)) return;
      try {
        await ctx.Backend.declinePaper(f.key);
        row.classList.add('dev-done');
        row.innerHTML = `<p class="muted">🚫 Declined — this file won't appear in future scans.</p>`;
      } catch (e) { alert('Could not decline: ' + (e.message || e)); }
    });
  }

  async function approve(f, i, els) {
    const msg = els.row.querySelector('[data-role="msg"]');
    msg.textContent = 'Publishing…'; msg.className = 'dev-row-msg muted';
    try {
      let paper = f.paper;
      if (!paper && f.id) paper = await fetchDriveFile(f.id);   // fetch content on demand
      if (!paper) throw new Error('Could not load this file\'s content.');
      const errors = ctx.Data.validatePaper(paper);
      if (errors.length) throw new Error(errors.join(' '));

      const meta = buildMeta(f, paper, els);
      await ctx.Backend.publishPaper(meta);
      ctx.Data.bustPapers?.();                 // new paper is instantly eligible everywhere (incl. mocks)
      if (typeof Cache !== 'undefined') Cache.bust('sim-qindex');
      tagPaperQuestions(meta);                 // AI-tag the new questions in the background
      msg.textContent = '✓ Published to the library — AI tagging runs in the background.'; msg.className = 'dev-row-msg good';
      els.row.classList.add('dev-done');
      els.row.querySelector('[data-role="approve"]').disabled = true;
      await refreshPublished(document.getElementById('view'));
    } catch (e) {
      msg.textContent = e.message; msg.className = 'dev-row-msg bad';
    }
  }

  function buildMeta(f, paper, els) {
    const id = 'drv-' + (f.key || slug(paper.topic || f.title));
    const meta = {
      id,
      driveKey: f.key || null,
      title: paper.topic || f.title.replace(/\.json$/i, ''),
      source: paper.source || '',
      categoryId: els.catSel.value,
      sectionId: els.secSel.value,
      topicId: els.topSel.value,
      sba: ctx.Data.countSBA(paper),
      emq: ctx.Data.countEMQ(paper),
      tf: ctx.Data.countTF(paper),
      content: paper                          // inline content (no file on disk)
    };
    /* Which course and subject the toolbar is asking for. Through the one
       function, like the other four banks — this used to spread the two
       tags inline here and OSCE did it a third way, which is how an
       importer ends up being the one nobody updated. Left off when the
       toolbar is not asking: contentTags() then stamps the editor's own
       course, so nothing reaches the database filed nowhere. */
    return stampCourse(meta, '#pp-import-track', '#pp-import-subject', '#pp-import-edition');
  }

  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60); }

  /* ---------------- manual paste ---------------- */

  async function stagePasted() {
    const ta = document.getElementById('dev-paste');
    const out = document.getElementById('dev-paste-result');
    let paper;
    try { paper = JSON.parse(ta.value); }
    catch (e) { out.innerHTML = `<p class="bad">Invalid JSON: ${ctx.esc(e.message)}</p>`; return; }
    const errors = ctx.Data.validatePaper(paper);
    if (errors.length) { out.innerHTML = `<p class="bad">${errors.map(ctx.esc).join('<br>')}</p>`; return; }
    const f = { key: 'paste-' + slug(paper.topic || 'paper'), title: (paper.topic || 'Pasted paper') + '.json', folder: 'manual', paper, counts: { sba: ctx.Data.countSBA(paper), emq: ctx.Data.countEMQ(paper), tf: ctx.Data.countTF(paper) } };
    stagedNew = [f];
    const list = document.getElementById('dev-list');
    list.innerHTML = newFileRow(f, 0);
    wireRow(f, 0, list);
    out.innerHTML = `<p class="good">Valid ogr-paper-v1 · ${[
      f.counts.sba ? f.counts.sba + ' SBA' : '',
      f.counts.emq ? f.counts.emq + ' EMQ' : '',
      f.counts.tf ? f.counts.tf + ' true/false' : ''
    ].filter(Boolean).join(' / ')} — classify and publish above.</p>`;
    list.scrollIntoView({ behavior: 'smooth' });
  }

  /* ---------------- flashcard decks (separate pipeline) ---------------- */

  let stagedDecks = [];

  function validateDeck(d) {
    const e = [];
    if (!d || typeof d !== 'object') return ['File is not a JSON object.'];
    if (!d.topic && !d.title) e.push('Missing "topic".');
    if (!Array.isArray(d.cards) || !d.cards.length) e.push('Needs a non-empty "cards" array.');
    (d.cards || []).forEach((c, i) => { if (!c.question) e.push(`Card ${i + 1}: missing "question".`); if (!c.answer) e.push(`Card ${i + 1}: missing "answer".`); });
    return e;
  }
  function buildDeckMeta(f, deck) {
    const cards = deck.cards.map((c, i) => ({ id: String(c.id != null ? c.id : i + 1), question: c.question, answer: c.answer, keyPoint: c.keyPoint || '' }));
    const key = f.key || slug(deck.topic || f.title);
    return { id: 'deck-' + key, driveKey: f.key || null, title: deck.topic || (f.title || '').replace(/\.json$/i, ''), source: deck.source || '', cardCount: cards.length, content: { topic: deck.topic || f.title, cards } };
  }
  let lastDeckScanMeta = {};
  async function fetchDeckIndex() {
    const base = ctx.cfg.drive.apiBase, fid = ctx.cfg.drive.flashcardFolderId;
    lastDeckScanMeta = {};
    let liveError = null;
    try {
      const res = await fetch(`${base}?action=list&folderId=${encodeURIComponent(fid)}`, { cache: 'no-cache' });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        // Accept ALL .json files — decks are identified by their CONTENT
        // (topic + cards), not their name, so old cards without a
        // "flashcards__" prefix import too. Non-deck JSONs are validated
        // out at scan time (see scanCards).
        lastDeckScanMeta = { truncated: data.truncated, skipped: data.skipped };
        return (data.files || []).map(f => ({ key: f.key || f.id, id: f.id, title: f.title || f.name, folder: f.folder || '', deck: f.deck || f.paper || null }));
      }
      liveError = data.error || `HTTP ${res.status}`;
    } catch (e) { liveError = 'network: ' + (e.message || e); }
    try { const snap = await fetch('data/flashcard-index.json', { cache: 'no-cache' }); if (snap.ok) { const data = await snap.json(); return (data.files || []).map(f => ({ key: f.key || f.id, id: f.id, title: f.title || f.name, folder: f.folder || '', deck: f.deck || null })); } } catch { /* ignore */ }
    throw new Error('Flashcard Drive scan failed — ' + liveError);
  }
  function deckRow(f, i) {
    return `<div class="dev-row card" data-di="${i}"><div class="dev-row-head">
      <div><p class="dev-file">🃏 ${ctx.esc(f.title)}</p><p class="muted tiny">${ctx.esc(f.folder || 'root')}${f.deck ? ' · ' + (f.deck.cards || []).length + ' cards' : ''}</p></div>
      <button class="btn btn-gold btn-sm" data-role="deck-approve" data-i="${i}">Publish deck</button>
    </div><p class="dev-row-msg" data-role="deck-msg" data-i="${i}"></p></div>`;
  }
  async function scanCards() {
    const status = document.getElementById('fc-status'), list = document.getElementById('fc-list');
    status.textContent = 'Scanning…'; list.innerHTML = '';
    let files;
    try { files = await fetchDeckIndex(); } catch (e) { status.innerHTML = `<span class="bad">${ctx.esc(e.message)}</span>`; return; }
    const pub = await ctx.Backend.getFlashcardDecks().catch(() => []);
    const pubKeys = new Set(pub.map(d => d.driveKey).filter(Boolean));
    const pubTitles = new Set(pub.map(d => (d.title || '').toLowerCase()));
    const candidates = files.filter(f => !pubKeys.has(f.key) && !pubTitles.has((f.title || '').replace(/\.json$/i, '').toLowerCase()));
    const envWarn = (lastDeckScanMeta.skipped ? ` · <span class="bad">${lastDeckScanMeta.skipped} subfolder${lastDeckScanMeta.skipped > 1 ? 's' : ''} skipped (Restricted sharing)</span>` : '') +
      (lastDeckScanMeta.truncated ? ` · <span class="bad">list truncated (very large folder) — rescan after publishing for the rest</span>` : '');
    if (!candidates.length) {
      status.innerHTML = `${files.length} JSON file${files.length !== 1 ? 's' : ''} · <strong>all already published</strong>${envWarn}`;
      list.innerHTML = `<p class="muted">All flashcard decks are already published. 🎉</p>`; return;
    }
    // Identify decks by CONTENT (topic + cards), not filename — imports old
    // decks regardless of name and quietly skips non-deck JSONs.
    const { valid, invalid } = await validateNewDecks(candidates, status);
    const warn = (invalid ? ` · <span class="muted">${invalid} non-deck JSON${invalid > 1 ? 's' : ''} skipped</span>` : '') + envWarn;
    status.innerHTML = `${files.length} JSON file${files.length !== 1 ? 's' : ''} · <strong>${valid.length} new deck${valid.length !== 1 ? 's' : ''}</strong>${warn}`;
    if (!valid.length) { list.innerHTML = `<p class="muted">No new valid decks found (the JSON files here aren't in <code>{ topic, cards[] }</code> flashcard format).</p>`; return; }
    stagedDecks = valid;
    list.innerHTML = valid.map((f, i) => deckRow(f, i)).join('');
    valid.forEach((f, i) => document.querySelector(`#fc-list [data-role="deck-approve"][data-i="${i}"]`).addEventListener('click', () => approveDeck(f, i)));
  }
  // Fetch + validate new candidates' content with bounded concurrency.
  // A file is a deck if it parses to { topic/title, cards:[…] }. Attaches
  // the fetched content onto f.deck so publishing needs no second fetch.
  async function validateNewDecks(candidates, status) {
    const valid = [], queue = candidates.slice();
    let invalid = 0, done = 0;
    const total = candidates.length;
    async function worker() {
      while (queue.length) {
        const f = queue.shift();
        let deck = f.deck;
        if (!deck && f.id) { try { deck = await fetchDriveFile(f.id); } catch { deck = null; } }
        if (deck && validateDeck(deck).length === 0) { f.deck = deck; valid.push(f); } else invalid++;
        done++;
        if (status && (done % 4 === 0 || done === total)) status.innerHTML = `Checking ${done}/${total} files for flashcard decks…`;
      }
    }
    await Promise.all(Array.from({ length: Math.min(6, total) }, worker));
    // preserve original folder order for a stable list
    valid.sort((a, b) => candidates.indexOf(a) - candidates.indexOf(b));
    return { valid, invalid };
  }

  async function approveDeck(f, i) {
    const msg = document.querySelector(`#fc-list [data-role="deck-msg"][data-i="${i}"]`);
    msg.textContent = 'Publishing…'; msg.className = 'dev-row-msg muted';
    try {
      let deck = f.deck; if (!deck && f.id) deck = await fetchDriveFile(f.id);
      if (!deck) throw new Error('Could not load this deck\'s content.');
      const errs = validateDeck(deck); if (errs.length) throw new Error(errs.join(' '));
      const meta = buildDeckMeta(f, deck);
      stampCourse(meta, '#fc-import-track', '#fc-import-subject');
      await ctx.Backend.publishFlashcardDeck(meta);
      if (typeof Cache !== 'undefined') Cache.bust('flashcard-decks');
      msg.textContent = `✓ Published · ${meta.cardCount} cards.`; msg.className = 'dev-row-msg good';
      document.querySelector(`.dev-row[data-di="${i}"]`)?.classList.add('dev-done');
      await refreshDecks(document.getElementById('view'));
    } catch (e) { msg.textContent = e.message; msg.className = 'dev-row-msg bad'; }
  }
  async function stagePastedDeck() {
    const ta = document.getElementById('fc-paste'), out = document.getElementById('fc-paste-result');
    let deck; try { deck = JSON.parse(ta.value); } catch (e) { out.innerHTML = `<p class="bad">Invalid JSON: ${ctx.esc(e.message)}</p>`; return; }
    const errs = validateDeck(deck); if (errs.length) { out.innerHTML = `<p class="bad">${errs.map(ctx.esc).join('<br>')}</p>`; return; }
    const f = { key: 'paste-' + slug(deck.topic || 'deck'), title: (deck.topic || 'Pasted deck') + '.json', folder: 'manual', deck };
    stagedDecks = [f];
    const list = document.getElementById('fc-list'); list.innerHTML = deckRow(f, 0);
    document.querySelector('#fc-list [data-role="deck-approve"][data-i="0"]').addEventListener('click', () => approveDeck(f, 0));
    out.innerHTML = `<p class="good">Valid · ${deck.cards.length} cards — publish above.</p>`;
  }
  async function refreshDecks(view) {
    const decks = await ctx.Backend.getFlashcardDecks().catch(() => []);
    const host = view.querySelector('#fc-published'), count = view.querySelector('#fc-pub-count');
    if (count) count.textContent = decks.length;
    const courses = await moveCourses();
    host.innerHTML = decks.length ? `<div class="table-scroll"><table class="table">
      <thead><tr><th>Deck</th><th>Course</th><th>Cards</th><th></th></tr></thead>
      <tbody>${decks.map(d => `<tr><td>${ctx.esc(d.title)}</td><td class="muted">${tagCell(d, courses)}</td><td class="muted">${d.cardCount || d.content?.cards?.length || 0}</td><td>${
        courses.length > 1 ? `<button class="link-btn" data-move="${ctx.esc(d.id)}" data-mv-table="flashcard_decks" data-mv-refresh="decks">move</button> ` : ''
      }<button class="link-btn" data-unpub-deck="${ctx.esc(d.id)}">unpublish</button></td></tr>`).join('')}</tbody>
    </table></div>` : `<p class="muted">No decks published yet.</p>`;
    host.querySelectorAll('[data-unpub-deck]').forEach(b => b.addEventListener('click', async () => {
      if (confirm('Unpublish this deck? Card progress is kept.')) { await ctx.Backend.unpublishFlashcardDeck(b.dataset.unpubDeck); if (typeof Cache !== 'undefined') Cache.bust('flashcard-decks'); await refreshDecks(view); }
    }));
    host.querySelectorAll('[data-move]').forEach(b => b.addEventListener('click', () =>
      moveRow(view, host, b, decks.find(x => x.id === b.dataset.move), courses)));
  }

  /* ---------------- exam blueprint ---------------- */

  async function uploadBlueprint(e) {
    const file = e.target.files[0]; if (!file) return;
    const status = document.getElementById('bp-status'); status.textContent = 'Parsing…'; status.className = 'dev-status';
    try {
      const text = await file.text();
      let doc;
      if (/\.json$/i.test(file.name)) { const raw = JSON.parse(text); doc = raw.sba ? raw : Blueprint.normalise(raw); }
      else doc = Blueprint.parseFrontMatter(text);
      if (!(doc.sba || []).length && !(doc.emq || []).length) throw new Error('No blueprint_sba / blueprint_emq buckets found in the file.');
      await bpSave(doc);
      status.innerHTML = `<span class="good">✓ Saved — ${doc.sba.length} SBA topics, ${doc.emq.length} EMQ themes.</span>`;
      bpEdit = null; bpCoverage = null;
      const v = document.getElementById('view'); v.querySelector('#bp-studio').innerHTML = '';
      await refreshBlueprint(v);
    } catch (err) { status.innerHTML = `<span class="bad">${ctx.esc(err.message || err)}</span>`; }
    e.target.value = '';
  }
  async function refreshBlueprint(view) {
    const host = view.querySelector('#bp-summary');
    let doc; try { doc = await bpLoad(); } catch { doc = null; }
    if (!doc || (!(doc.sba || []).length && !(doc.emq || []).length)) {
      /* An empty blueprint is the normal state of a new course, and saying
         so plainly is the difference between "not built yet" and "broken".
         The simulator refuses to build a mock without one. */
      const who = (() => { try { return Course.byId(bpTrack)?.short || Course.current()?.short || 'this course'; } catch { return 'this course'; } })();
      host.innerHTML = `<p class="muted">No blueprint for <strong>${ctx.esc(who)}</strong> yet — the daily mock
        cannot be built until it has one. Upload the Markdown above, or press <strong>Edit in Studio</strong>
        to build one by hand.</p>`;
      return;
    }
    const sbaW = doc.sba.reduce((s, b) => s + b.weight, 0), emqW = doc.emq.reduce((s, b) => s + b.weight, 0);
    host.innerHTML = `<div class="bp-summary">
      <p class="good">Blueprint v${doc.version || 1}${doc.updated ? ' · ' + ctx.esc(doc.updated) : ''} loaded.</p>
      <div class="bp-cols">
        <div><h5>SBA · ${doc.sba.length} topics · Σ${sbaW}</h5><ul>${doc.sba.map(b => `<li>${ctx.esc(b.subcategory || b.category)} <span class="muted">w${b.weight}</span></li>`).join('')}</ul></div>
        <div><h5>EMQ · ${doc.emq.length} themes · Σ${emqW}</h5><ul>${doc.emq.map(b => `<li>${ctx.esc(b.theme)} <span class="muted">w${b.weight}</span></li>`).join('')}</ul></div>
      </div></div>`;
  }

  /* ---------------- Blueprint Studio — visual, coverage-aware editor ----------
     Edits a deep-cloned working copy so nothing is committed until Save. Every
     bucket, weight, specific area and priority boost is editable inline; the
     weight sums show live with one-click normalise-to-100; coverage badges show
     how many real questions back each bucket/area; Export round-trips to the
     exact Markdown you'd paste back into the Claude project. */
  const bpSum = arr => (arr || []).reduce((s, b) => s + (Number(b.weight) || 0), 0);

  async function openBlueprintStudio(view) {
    let doc; try { doc = await bpLoad(); } catch { doc = null; }
    doc = doc || {};
    // Repair legacy rows: areas saved as objects by the old parser are
    // flattened back to readable strings instead of showing [object Object].
    const fixAreas = list => (list || []).map(a => typeof a === 'string' ? a.trim()
      : (a && typeof a === 'object' ? Object.keys(a).map(k => a[k] == null || a[k] === '' ? k : `${k}: ${a[k]}`).join(' ') : String(a || ''))).filter(Boolean);
    bpEdit = JSON.parse(JSON.stringify({
      id: doc.id || 'blueprint', version: Number(doc.version) || 1, updated: doc.updated || '',
      paper: doc.paper || { sbaCount: 30, emqCount: 30, durationMin: 180, sbaMark: 3, emqMark: 3, negativeMarking: false },
      sba: (doc.sba || []).map(b => ({ ...b, areas: fixAreas(b.areas) })),
      emq: (doc.emq || []).map(b => ({ ...b, areas: fixAreas(b.areas) })),
      /* CARRIED THROUGH, not edited here. This object is rebuilt field by
         field and then saved whole, so anything left out of it is DELETED
         by the act of opening the Studio and pressing save — silently, and
         by somebody who came to change a weight. True/false weights are
         authored in the blueprint file for now; they must still survive
         being looked at. */
      tf: (doc.tf || []).map(b => ({ ...b, areas: fixAreas(b.areas) })),
      priority: doc.priority || [], notes: doc.notes || ''
    }));
    bpCoverage = null;
    view.querySelector('#bp-studio').innerHTML = '';    // force a fresh panel + one wiring pass
    drawStudio(view);
  }

  function normalizeTo100(arr) {
    const sum = bpSum(arr); if (!sum) return;
    const exact = arr.map(b => (Number(b.weight) || 0) / sum * 100);
    const floor = exact.map(x => Math.floor(x));
    let used = floor.reduce((a, c) => a + c, 0);
    const rema = exact.map((x, i) => ({ i, frac: x - floor[i] })).sort((a, b) => b.frac - a.frac);
    let k = 0; while (used < 100 && k < rema.length * 4) { floor[rema[k % rema.length].i]++; used++; k++; }
    arr.forEach((b, i) => b.weight = floor[i]);
  }

  function bucketCardHTML(sec, b, i, q = '') {
    const isSba = sec === 'sba';
    const name = isSba ? (b.subcategory || b.category) : b.theme;
    const cov = bpCoverage && (bpCoverage[sec] || []).find(c => c.name === name);
    // Chips are click-to-edit: the label itself is an input, so a typo can be
    // corrected in place instead of deleting the area and retyping it whole.
    const areaChip = (a) => {
      const ac = cov && cov.areas.find(x => x.area === a);
      const isHit = q && String(a).toLowerCase().includes(q);
      return `<span class="bp-area ${ac ? areaClass(ac.count) : ''} ${isHit ? 'is-hit' : ''}">${ac ? `<b>${ac.count}</b> ` : ''}<input class="bp-area-in" value="${ctx.esc(a)}" size="${Math.min(46, Math.max(8, String(a).length))}" title="Click to edit this specific area">
        <button class="bp-area-ai" data-act="ai-area" title="Match this wording against the AI tag vocabulary">✨</button>
        <button class="bp-area-x" data-act="del-area" title="Remove area">×</button></span>`;
    };
    return `<div class="bp-bucket" data-sec="${sec}" data-i="${i}">
      <div class="bp-bucket-top">
        ${isSba ? `<input class="bp-in bp-cat" data-field="category" placeholder="Category" value="${ctx.esc(b.category || '')}">` : ''}
        <input class="bp-in bp-name" data-field="${isSba ? 'subcategory' : 'theme'}" placeholder="${isSba ? 'Subcategory' : 'Theme'}" value="${ctx.esc(name || '')}">
        ${cov ? `<span class="bp-cov ${covClass(cov)}" title="questions in the bank matching this bucket">${cov.matched}/${cov.pool}</span>` : ''}
        <button class="bp-x" data-act="del-bucket" title="Remove bucket">✕</button>
      </div>
      <div class="bp-weight-row">
        <input type="range" min="0" max="20" step="1" class="bp-range" data-field="weight" value="${b.weight || 0}">
        <input type="number" min="0" class="bp-in bp-wnum" data-field="weight" value="${b.weight || 0}">
        <span class="bp-wlabel muted tiny">weight</span>
      </div>
      <div class="bp-areas">
        ${(b.areas || []).map(areaChip).join('')}
        <span class="bp-area-newwrap">
          <input class="bp-in bp-area-add" data-act="add-area" placeholder="+ specific area, then Enter">
          <button class="bp-area-ai" data-act="ai-new-area" title="Check this wording against the AI tag vocabulary before adding">✨</button>
        </span>
      </div>
    </div>`;
  }

  function drawStudio(view) {
    const host = view.querySelector('#bp-studio');
    // Listeners live on the STABLE host and are attached exactly once. Redraws
    // only ever replace the inner panel, so handlers can never stack up — the
    // bug that made one Save click fire N times and run the version away.
    let panel = host.querySelector('#bp-panel');
    if (!panel) {
      host.innerHTML = `<div id="bp-panel"></div>`;
      panel = host.querySelector('#bp-panel');
      wireStudio(view, host);
    }
    const d = bpEdit;
    const sbaSum = bpSum(d.sba), emqSum = bpSum(d.emq);
    const scrollY = window.scrollY;
    // Search narrows to matching buckets (by name) or buckets holding a
    // matching area — the index is kept so edits still write to the right row.
    const q = bpFilter.trim().toLowerCase();
    const hit = (b, name) => !q || name.toLowerCase().includes(q) || (b.areas || []).some(a => String(a).toLowerCase().includes(q));
    const idxSba = d.sba.map((b, i) => i).filter(i => hit(d.sba[i], d.sba[i].subcategory || d.sba[i].category || ''));
    const idxEmq = d.emq.map((b, i) => i).filter(i => hit(d.emq[i], d.emq[i].theme || ''));
    /* TRUE/FALSE IS NOT EDITABLE IN HERE, and saying so is the point. The
       weights are authored in the blueprint file; what this line prevents is
       somebody opening the Studio, pressing save, and wondering later where
       the true/false section of their mock went. It is carried through
       untouched — see bpEdit — and the note is how anyone knows that. */
    const tfNote = (d.tf || []).length
      ? `<p class="muted bp-tf-note">Plus <strong>${d.tf.length}</strong> true/false bucket${d.tf.length === 1 ? '' : 's'}
         (${Number(d.paper?.tfCount) || 0} per paper), authored in the blueprint file. Saving here keeps them as they are.</p>`
      : `<p class="muted bp-tf-note">No true/false in the mock. Add <code>tf_count</code> and a
         <code>blueprint_tf</code> section to the blueprint file to include it.</p>`;
    panel.innerHTML = `
      <div class="card bp-studio-head">
        <div class="bp-sums">
          <label class="bp-vlabel">v<input type="number" min="1" class="bp-in bp-vnum" id="bp-version" value="${Number(d.version) || 1}" title="Blueprint version — edit freely"></label>
          <span class="bp-sum ${sbaSum === 100 ? 'ok' : 'off'}">SBA Σ <strong id="bp-sum-sba">${sbaSum}</strong></span>
          <button class="btn btn-ghost btn-sm" data-act="norm-sba">→100</button>
          <span class="bp-sum ${emqSum === 100 ? 'ok' : 'off'}">EMQ Σ <strong id="bp-sum-emq">${emqSum}</strong></span>
          <button class="btn btn-ghost btn-sm" data-act="norm-emq">→100</button>
        </div>
        <div class="bp-search">
          <span class="bp-search-ico">⌕</span>
          <input type="search" id="bp-find" placeholder="Find a bucket or specific area…" value="${ctx.esc(bpFilter)}" autocomplete="off">
          ${bpFilter ? '<button class="bp-search-x" data-act="clear-find" title="Clear">✕</button>' : ''}
        </div>
        <div class="bp-studio-actions">
          <button class="btn btn-ghost btn-sm" data-act="cover">🎯 Coverage</button>
          <button class="btn btn-gold btn-sm" data-act="save">💾 Save &amp; apply</button>
          <button class="btn btn-ghost btn-sm" data-act="export">⬇ Export .md</button>
          <button class="btn btn-ghost btn-sm" data-act="revert">↺ Revert</button>
          <button class="btn btn-ghost btn-sm" data-act="close">Close</button>
        </div>
        <span class="dev-status" id="bp-studio-status"></span>
        ${tfNote}
      </div>
      <div class="card">
        <div class="bp-sec-head"><h4>SBA buckets · ${q ? `${idxSba.length} of ${d.sba.length}` : d.sba.length}</h4><button class="btn btn-ghost btn-sm" data-act="add-sba">+ Add bucket</button></div>
        <div class="bp-buckets">${idxSba.map(i => bucketCardHTML('sba', d.sba[i], i, q)).join('') || `<p class="muted">${q ? 'No SBA bucket or area matches that search.' : 'No SBA buckets — add one.'}</p>`}</div>
      </div>
      <div class="card">
        <div class="bp-sec-head"><h4>EMQ themes · ${q ? `${idxEmq.length} of ${d.emq.length}` : d.emq.length}</h4><button class="btn btn-ghost btn-sm" data-act="add-emq">+ Add theme</button></div>
        <div class="bp-buckets">${idxEmq.map(i => bucketCardHTML('emq', d.emq[i], i, q)).join('') || `<p class="muted">${q ? 'No EMQ theme or area matches that search.' : 'No EMQ themes — add one.'}</p>`}</div>
      </div>
      <div class="card">
        <div class="bp-sec-head"><h4>Priority boosts · ${d.priority.length}</h4><button class="btn btn-ghost btn-sm" data-act="add-pri">+ Add boost</button></div>
        <div class="bp-pri">${d.priority.map((p, i) => `<div class="bp-pri-row" data-i="${i}">
          <input class="bp-in bp-pri-match" data-pri="match" placeholder="match phrase (appears in question text)" value="${ctx.esc(p.match || '')}">
          <input type="number" step="0.05" min="1" class="bp-in bp-pri-boost" data-pri="boost" value="${p.boost || 1}">
          <button class="bp-x" data-act="del-pri" title="Remove">✕</button></div>`).join('') || '<p class="muted">No priority boosts.</p>'}</div>
      </div>`;
    window.scrollTo(0, scrollY);      // redraws must not throw you back to the top
  }

  function updateSums(host) {
    const s = bpSum(bpEdit.sba), e = bpSum(bpEdit.emq);
    const ss = host.querySelector('#bp-sum-sba'), es = host.querySelector('#bp-sum-emq');
    if (ss) { ss.textContent = s; ss.parentElement.className = 'bp-sum ' + (s === 100 ? 'ok' : 'off'); }
    if (es) { es.textContent = e; es.parentElement.className = 'bp-sum ' + (e === 100 ? 'ok' : 'off'); }
  }
  const bucketOf = el => { const n = el.closest('.bp-bucket'); return n ? bpEdit[n.dataset.sec][Number(n.dataset.i)] : null; };

  /** Append one area chip in place — no full redraw, so focus stays in the box
      and you can type area after area without the page jumping. */
  function appendAreaChip(input, value) {
    const chip = document.createElement('span');
    chip.className = 'bp-area';
    chip.innerHTML = `${ctx.esc(value)}<button class="bp-area-x" data-act="del-area" title="Remove area">×</button>`;
    input.parentNode.insertBefore(chip, input);
    input.value = '';
    input.focus();
  }

  function wireStudio(view, host) {
    // live field edits — never re-render, so the caret never moves
    host.addEventListener('input', e => {
      const t = e.target;
      if (t.classList.contains('bp-area-in')) {          // live edit of an existing area
        const b = bucketOf(t); if (!b) return;
        const chip = t.closest('.bp-area');
        const idx = [...chip.parentNode.querySelectorAll('.bp-area')].indexOf(chip);
        if (idx >= 0) b.areas[idx] = t.value;
        t.size = Math.min(46, Math.max(8, t.value.length));
        return;
      }
      if (t.id === 'bp-find') {
        bpFilter = t.value;
        clearTimeout(host._findT);
        host._findT = setTimeout(() => {
          drawStudio(view);
          const el = view.querySelector('#bp-find');
          if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
        }, 220);
        return;
      }
      if (t.id === 'bp-version') { bpEdit.version = Math.max(1, Number(t.value) || 1); return; }
      const node = t.closest('.bp-bucket');
      if (node && t.dataset.field) {
        const b = bpEdit[node.dataset.sec][Number(node.dataset.i)];
        if (t.dataset.field === 'weight') {
          b.weight = Math.max(0, Number(t.value) || 0);
          node.querySelectorAll('[data-field="weight"]').forEach(el => { if (el !== t) el.value = b.weight; });
          updateSums(host);
        } else b[t.dataset.field] = t.value;
        return;
      }
      const pri = t.closest('.bp-pri-row');
      if (pri && t.dataset.pri) {
        const p = bpEdit.priority[Number(pri.dataset.i)];
        p[t.dataset.pri] = t.dataset.pri === 'boost' ? (Number(t.value) || 1) : t.value;
      }
    });
    // add a specific area on Enter (or on blur, so a typed-but-unconfirmed
    // area is never silently lost when you click away)
    const commitArea = input => {
      const val = input.value.trim(); if (!val) return;
      const b = bucketOf(input); if (!b) return;
      b.areas.push(val);
      appendAreaChip(input, val);
    };
    host.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.classList.contains('bp-area-add')) { e.preventDefault(); commitArea(e.target); }
    });
    host.addEventListener('focusout', e => { if (e.target.classList.contains('bp-area-add')) commitArea(e.target); });
    // structural + command buttons
    host.addEventListener('click', e => {
      const btn = e.target.closest('[data-act]'); if (!btn) return;
      const act = btn.dataset.act;
      const node = btn.closest('.bp-bucket');
      if (act === 'del-area') {              // remove the chip in place, no redraw
        const chip = btn.closest('.bp-area'), b = bucketOf(btn);
        if (b && chip) { const idx = [...chip.parentNode.querySelectorAll('.bp-area')].indexOf(chip); if (idx >= 0) b.areas.splice(idx, 1); chip.remove(); }
        return;
      }
      if (act === 'clear-find') { bpFilter = ''; return drawStudio(view); }
      if (act === 'ai-area') {                 // reconcile this area with the AI tag vocabulary
        const input = btn.closest('.bp-area')?.querySelector('.bp-area-in');
        if (input) openAreaMatcher(view, input, bucketOf(btn));
        return;
      }
      if (act === 'ai-new-area') {
        const input = btn.closest('.bp-areas')?.querySelector('.bp-area-add');
        if (input && input.value.trim()) openAreaMatcher(view, input, bucketOf(btn));
        else if (input) input.focus();
        return;
      }
      if (act === 'del-bucket') { bpEdit[node.dataset.sec].splice(Number(node.dataset.i), 1); return drawStudio(view); }
      if (act === 'add-sba') { bpEdit.sba.push({ category: '', subcategory: '', weight: 5, areas: [] }); return drawStudio(view); }
      if (act === 'add-emq') { bpEdit.emq.push({ theme: '', weight: 5, areas: [] }); return drawStudio(view); }
      if (act === 'add-pri') { bpEdit.priority.push({ match: '', boost: 1.2 }); return drawStudio(view); }
      if (act === 'del-pri') { bpEdit.priority.splice(Number(btn.closest('.bp-pri-row').dataset.i), 1); return drawStudio(view); }
      if (act === 'norm-sba') { normalizeTo100(bpEdit.sba); return drawStudio(view); }
      if (act === 'norm-emq') { normalizeTo100(bpEdit.emq); return drawStudio(view); }
      if (act === 'cover') return runCoverage(view);
      if (act === 'revert') { if (confirm('Discard your unsaved changes and reload the saved blueprint?')) openBlueprintStudio(view); return; }
      if (act === 'close') { bpEdit = null; bpCoverage = null; host.innerHTML = ''; return refreshBlueprint(view); }
      if (act === 'export') return exportBlueprint();
      if (act === 'save') return saveStudio(view, btn);
    });
  }

  /* ---------------- AI area matcher ----------------
     A hand-typed specific_area only works if its words actually occur in the
     bank. Spelling, British/US variants and loose phrasing silently break
     that. This asks the model to reconcile the typed text against the tag
     vocabulary, shows what it costs before and after, and bills the tokens
     to the question_auditor shared pool. */

  async function openAreaMatcher(view, input, bucket) {
    const typed = input.value.trim();
    if (!typed) { input.focus(); return; }
    const bucketName = bucket ? (bucket.subcategory || bucket.category || bucket.theme || '') : '';

    const wrap = document.createElement('div');
    wrap.className = 'cov-modal is-open am-modal';
    wrap.innerHTML = `<div class="cov-sheet am-sheet" role="dialog" aria-modal="true">
        <header class="cov-sheet-head">
          <div><p class="kicker">BLUEPRINT · AI TAG MATCH</p><h3>Align this area with the bank</h3></div>
          <button class="cov-x" aria-label="Close">✕</button>
        </header>
        <div class="cov-sheet-body">
          <p class="am-typed">You typed: <strong>${ctx.esc(typed)}</strong>${bucketName ? ` <span class="muted">in ${ctx.esc(bucketName)}</span>` : ''}</p>
          <div id="am-body"><p class="muted">Reading the bank's tag vocabulary…</p></div>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.querySelector('.cov-x').addEventListener('click', close);
    wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
    const body = wrap.querySelector('#am-body');

    // vocabulary = every distinct AI topic/tag already on the bank
    let vocab = [];
    try {
      const rows = (await ctx.Backend.listQuestionTags?.()) || [];
      vocab = [...new Set(rows.flatMap(r => [r.topic, ...(r.tags || [])]).filter(Boolean).map(x => String(x).trim()))].sort();
    } catch {}
    if (!vocab.length) {
      body.innerHTML = `<p class="bad">The bank has no AI tags yet — run the Question tagger first, then this can align your wording to it.</p>`;
      return;
    }

    // local (free) match first, so the obvious cases never cost a token
    const near = localMatches(typed, vocab);
    const est = Math.ceil((typed.length + vocab.join(' ').length) / 4) + 260;   // ~4 chars/token + reply
    const rate = Billing.rateFor((window.AUREUM_CONFIG?.ai?.geminiModel) || 'gemini');
    const estCost = (est / 1e6) * (rate.in || 0) + (300 / 1e6) * (rate.out || 0);

    body.innerHTML = `
      ${near.length ? `<div class="am-block"><h4>Already close in the bank <span class="muted tiny">· free, matched on-device</span></h4>
        <div class="am-list">${near.map(m => `<button class="am-opt" data-pick="${ctx.esc(m.tag)}">
          <span class="am-opt-name">${ctx.esc(m.tag)}</span><span class="am-opt-n">${m.n} question${m.n === 1 ? '' : 's'}</span></button>`).join('')}</div></div>`
        : `<p class="muted">No close match on-device — the AI can look harder.</p>`}
      <div class="am-run">
        <button class="btn btn-ai" id="am-go">✨ Ask the AI to reconcile it</button>
        <span class="am-cost">~${est.toLocaleString()} tokens in · est. ${Billing.usd(estCost, 5)}
          <i>billed to the question-auditor shared pool</i></span>
      </div>
      <div id="am-out"></div>`;

    body.addEventListener('click', async e => {
      const pick = e.target.closest('[data-pick]');
      if (pick) { applyArea(input, pick.dataset.pick); close(); return; }
      if (e.target.id !== 'am-go') return;
      const btn = e.target; btn.disabled = true;
      const out = body.querySelector('#am-out');
      out.innerHTML = `<div class="ai-loading"><span></span><span></span><span></span></div>`;
      try {
        const token = await ctx.Backend.getAccessToken();
        if (!token) throw new Error('Sign in again to use AI.');
        const res = await fetch(ctx.cfg.ai.apiBase, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
          body: JSON.stringify({ action: 'areamatch', text: typed, bucket: bucketName, tags: vocab, dailyLimit: ctx.cfg.ai.dailyLimit })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `Failed (HTTP ${res.status})`);
        const parsed = safeJson(data.text);
        const used = data.usage || { in: 0, out: 0 };
        const r2 = Billing.rateFor(data.model || 'gemini');
        const cost = (used.in / 1e6) * (r2.in || 0) + (used.out / 1e6) * (r2.out || 0);
        if (!parsed) { out.innerHTML = `<p class="bad">The model didn't return usable JSON.</p>`; btn.disabled = false; return; }
        const counts = {}; vocab.forEach(v => counts[v] = 0);
        out.innerHTML = `
          ${parsed.corrected && parsed.corrected !== typed ? `<div class="am-block"><h4>Corrected wording</h4>
            <button class="am-opt is-primary" data-pick="${ctx.esc(parsed.corrected)}"><span class="am-opt-name">${ctx.esc(parsed.corrected)}</span><span class="am-opt-n">use this</span></button></div>` : ''}
          ${(parsed.matches || []).length ? `<div class="am-block"><h4>Matching tags in the bank</h4>
            <div class="am-list">${parsed.matches.map(m => `<button class="am-opt" data-pick="${ctx.esc(m.tag)}">
              <span class="am-opt-name">${ctx.esc(m.tag)}</span>
              <span class="am-opt-why muted">${ctx.esc(m.why || '')}</span>
              <span class="am-opt-n">${Math.round((m.confidence || 0) * 100)}%</span></button>`).join('')}</div></div>` : ''}
          ${parsed.suggested ? `<div class="am-block"><h4>Recommended</h4>
            <button class="am-opt is-primary" data-pick="${ctx.esc(parsed.suggested)}"><span class="am-opt-name">${ctx.esc(parsed.suggested)}</span><span class="am-opt-n">store this</span></button></div>` : ''}
          ${parsed.note ? `<p class="am-note muted">${ctx.esc(parsed.note)}</p>` : ''}
          <p class="am-cost done">Used <b>${(used.in || 0).toLocaleString()}</b> in / <b>${(used.out || 0).toLocaleString()}</b> out tokens
            · <b>${Billing.usd(cost, 5)}</b> · ${ctx.esc(data.model || '')} · charged to the question-auditor shared pool</p>`;
      } catch (err) { out.innerHTML = `<p class="bad">${ctx.esc(err.message || err)}</p>`; }
      btn.disabled = false;
    });
  }

  /** Free on-device pass: how many bank tags share significant words. */
  function localMatches(typed, vocab) {
    const w = areaWords(typed);
    if (!w.length) return [];
    return vocab.map(tag => {
      const tw = new Set(bpNorm(tag).split(' '));
      const hits = w.filter(x => tw.has(x)).length;
      return { tag, hits, n: hits };
    }).filter(m => m.hits > 0).sort((a, b) => b.hits - a.hits).slice(0, 6);
  }
  function safeJson(text) {
    if (!text) return null;
    const m = String(text).match(/\{[\s\S]*\}/);
    try { return JSON.parse(m ? m[0] : text); } catch { return null; }
  }
  /** Write a chosen wording back into the chip or the add-box. */
  function applyArea(input, value) {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    if (input.classList.contains('bp-area-add')) {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    }
    input.focus();
  }

  let bpFilter = '';
  let bpSaving = false;
  async function saveStudio(view, btn) {
    if (bpSaving) return;                      // re-entrancy guard
    const status = view.querySelector('#bp-studio-status');
    // guardrails: drop unnamed / zero-weight buckets before persisting
    bpEdit.sba = bpEdit.sba.filter(b => (b.subcategory || b.category) && b.weight > 0);
    bpEdit.emq = bpEdit.emq.filter(b => b.theme && b.weight > 0);
    bpEdit.priority = bpEdit.priority.filter(p => p.match);
    if (!bpEdit.sba.length && !bpEdit.emq.length) { status.innerHTML = '<span class="bad">Add at least one weighted bucket.</span>'; return; }
    bpSaving = true; if (btn) btn.disabled = true;
    // The version is whatever the (editable) version box says — it is NOT
    // auto-incremented, so repeated saves can never run it away.
    bpEdit.version = Math.max(1, Number(view.querySelector('#bp-version')?.value) || Number(bpEdit.version) || 1);
    bpEdit.updated = new Date().toISOString().slice(0, 10);
    status.textContent = 'Saving…'; status.className = 'dev-status';
    try {
      await bpSave(JSON.parse(JSON.stringify(bpEdit)));   // persists + busts cache → next mock uses it
      status.innerHTML = `<span class="good">✓ Saved v${bpEdit.version} — the next mock uses it.</span>`;
      await refreshBlueprint(view);
    } catch (e) { status.innerHTML = `<span class="bad">${ctx.esc(e.message || e)}</span>`; }
    bpSaving = false; if (btn) btn.disabled = false;
  }

  function exportBlueprint() {
    const md = Blueprint.toMarkdown(bpEdit);
    const blob = new Blob([md], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `blueprint-v${bpEdit.version || 1}.md`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  /* ---------------- users & feature flags ---------------- */

  // Developer-granted flags (server/trigger-protected — users cannot
  // self-grant). Simulator/Flashcards use TWO keys: your grant here makes
  // the toggle appear in the user's Profile; they still activate it per
  // session there (and it self-expires after 5 idle minutes).
  const FEATURES = [
    // master switch: without it a user has NO AI at all
    { id: 'gemini',          label: 'Gemini' },
    // unlocks the Gemini model picker
    { id: 'gemini_advanced', label: 'Gemini+' },
    // AI flashcard generation from wrong answers
    { id: 'ai_flashcards',   label: 'AI cards' },
    // approval for the two opt-in tabs (toggle visibility in their Profile)
    { id: 'simulator',       label: 'Simulator' },
    { id: 'flashcards',      label: 'Flashcards' },
    // OpenAI GPT — off until you approve it here, per user
    { id: 'gpt',             label: 'GPT' },
    // Groq's free tier: transcription and the examiner's voice. Mechanical
    // work only — never marking — and it always falls back to the browser.
    { id: 'groq',            label: 'Groq voice' }
  ];

  // named from config so the grant row tracks whatever GPT model is configured
  const gptGrantLabel = () => (window.AUREUM_CONFIG?.ai?.gptModels?.[0]?.label || 'GPT');

  async function refreshUsers(view) {
    const host = view.querySelector('#dev-users');
    if (!host) return;
    let list = [];
    try { list = await ctx.Backend.listAllUsers(); } catch (e) {
      host.innerHTML = `<p class="bad">Could not load users — ${ctx.esc(e.message || e)}.<br>
        <span class="muted tiny">In cloud mode this needs the new "profiles dev read" policy: run the updated supabase/schema.sql once.</span></p>`;
      return;
    }
    if (!list.length) { host.innerHTML = `<p class="muted">No registered users found.</p>`; return; }
    try { await Billing.loadRates(); } catch {}      // price from the saved rate card
    let usage = {};
    try { usage = (await ctx.Backend.listAiUsage?.()) || {}; } catch { usage = {}; }
    // true token meter → dollar costs (needs the updated schema.sql once)
    let tokenRows = [], tokensLive = true;
    try { tokenRows = (await ctx.Backend.listAiTokenUsage?.()) || []; } catch { tokensLive = false; }
    const costs = Billing.userTotals(tokenRows);
    // shared platform pools (tagging, insights…) split per the AI panel
    let sharedCtx = null;
    try {
      const [sharedRows, features] = await Promise.all([ctx.Backend.listSharedUsage?.(), ctx.Backend.getAiFeatures?.()]);
      sharedCtx = { rows: sharedRows || [], features: features || {}, users: list };
      const extra = Billing.sharedTotals(sharedCtx);
      for (const uid in extra) {
        const c = costs[uid] || (costs[uid] = { thisMonth: 0, allTime: 0 });
        c.thisMonth += extra[uid].thisMonth; c.allTime += extra[uid].allTime;
      }
    } catch { sharedCtx = null; }
    /* WHAT EACH PERSON HAS LEFT, IN THE MONEY THEY PAID IN.

       The dollar cost is what the developer is billed; the rupee balance
       is what the user has. They are different questions and this panel
       was only answering the first, so the one thing needed before
       telling somebody "top up" — how much is actually left — had to be
       worked out by hand from two other screens.

       The sum comes from Wallet, the same function the user's own
       Billing page uses, so the two can never disagree. */
    let tops = [], bal = {};
    try {
      await Wallet.loadRate();
      tops = (await ctx.Backend.listAllTopUps?.()) || [];
      /* The RAW metered rows, not the per-user totals above. The totals
         are all-time and include the shared platform pools; a balance
         needs neither — it needs to know which rows fall after the
         account joined the prepaid system, which a total cannot say. */
      bal = Wallet.balances(tops, tokenRows);
    } catch { bal = {}; }
    const balOf = u => bal[u.id] || bal[u.email]
      || { creditedLkr: 0, spentLkr: 0, balanceLkr: 0, onPrepaid: false, beforeLkr: 0, since: null };

    const devMail = (ctx.cfg.developer.email || '').toLowerCase();
    const totalAi = Object.values(usage).reduce((s, u) => s + (u.total || 0), 0);
    const monthTotal = Object.values(costs).reduce((s, c) => s + c.thisMonth, 0);
    const enforcing = Wallet.enforcing ? Wallet.enforcing() : true;
    /* Out of credit means: joined the prepaid system, and spent it. An
       account that has never topped up has no prepaid balance to be out
       of, and counting it here would report every legacy user as broke. */
    const emptyN = list.filter(u => (u.email || '').toLowerCase() !== devMail
      && balOf(u).onPrepaid && balOf(u).balanceLkr <= 0).length;
    const notJoinedN = list.filter(u => (u.email || '').toLowerCase() !== devMail && !balOf(u).onPrepaid).length;
    let regOpen = true;
    try { regOpen = await ctx.Backend.getRegistrationOpen(); } catch { regOpen = true; }
    const pendingN = list.filter(u => u.status === 'pending').length;
    host.innerHTML = `
      <div class="dev-reg">
        <label class="dev-flag"><input type="checkbox" id="reg-open" ${regOpen ? 'checked' : ''}><span></span></label>
        <span>New registrations are <strong id="reg-state">${regOpen ? 'OPEN' : 'CLOSED'}</strong>
          <span class="muted tiny">— when closed, the sign-up form is hidden. Every new account still needs your approval.</span></span>
        ${pendingN ? `<span class="chip pr-st-pending">${pendingN} awaiting approval</span>` : ''}
      </div>
      <div class="dev-users-stats">
        <div><strong>${list.length}</strong><span>Accounts</span></div>
        <div><strong>${list.filter(u => u.featureFlags?.paid).length}</strong><span>Paid</span></div>
        <div><strong>${totalAi}</strong><span>AI calls (all time)</span></div>
        <div><strong>${Billing.usd(monthTotal)}</strong><span>AI cost this month</span></div>
        <div class="${emptyN ? 'is-empty' : ''}"><strong>${emptyN}</strong><span>Out of credit${
          enforcing ? '' : ' (not enforced)'}</span></div>
        <div><strong>${notJoinedN}</strong><span>Never topped up</span></div>
      </div>
      <p class="tiny muted">Click a user to open their full control panel. <strong>Paid</strong> is the master key: an unpaid account has
        NO AI, no Simulator, no Flashcards, and a 30-question daily practice cap — one toggle activates everything they've been granted.</p>
      <div class="dev-ulist">
        ${list.map((u, i) => {
          const isDev = (u.email || '').toLowerCase() === devMail;
          const c = costs[u.id] || { thisMonth: 0, allTime: 0 };
          const b0 = balOf(u);
          const ai = usage[u.id] || { total: 0, today: 0 };
          const paid = isDev || !!u.featureFlags?.paid;
          const stChip = isDev ? '<span class="qedit-tag">developer</span>'
            : u.status === 'pending' ? '<span class="chip pr-st-pending">Awaiting approval</span>'
            : u.status === 'denied' ? '<span class="chip pr-st-rejected">Access denied</span>'
            : '<span class="chip pr-st-approved">Approved</span>';
          return `
          <div class="dev-user ${isDev ? 'dev-users-me' : ''}" data-ui="${i}">
            <button class="dev-user-head" data-utoggle="${i}" aria-expanded="false">
              <span class="dev-user-id"><strong>${ctx.esc(u.name || '')}</strong><span class="muted tiny">${ctx.esc(u.email || '')}</span></span>
              ${stChip}
              <span class="chip ${paid ? 'pr-st-approved' : 'pr-st-rejected'}">${paid ? '💳 Paid' : 'Unpaid'}</span>
              <span class="dev-cost">${Billing.usd(c.thisMonth)}<span class="muted tiny">/mo</span></span>
              ${isDev ? '' : b0.onPrepaid
                ? `<span class="dev-bal ${b0.balanceLkr <= 0 ? 'is-empty' : b0.balanceLkr < 200 ? 'is-low' : ''}"
                    title="Prepaid balance — topped up ${Wallet.lkr(b0.creditedLkr)}, used ${Wallet.lkr(b0.spentLkr)} since ${ctx.esc(b0.since)}">${
                    Wallet.lkr(b0.balanceLkr)}</span>`
                : `<span class="dev-bal is-none" title="Has never topped up — the prepaid gate does not apply">no top-up</span>`}
              <span class="dc-caret">▸</span>
            </button>
            <div class="dev-user-panel" hidden>
              ${isDev ? '<p class="muted tiny">This is you — every feature is always on for the developer.</p>' : `
              <div class="dev-up-grid">
                <div class="dev-up-block dev-up-pay">
                  <h4>💳 Payment</h4>
                  <label class="dev-flag"><input type="checkbox" data-uflag="paid" data-uid="${ctx.esc(u.id)}" ${u.featureFlags?.paid ? 'checked' : ''}><span></span></label>
                  <p class="tiny muted">${u.featureFlags?.paid ? 'Paid — all granted features active.' : 'Unpaid — AI, Simulator and Flashcards disabled; 30 questions/day cap.'}</p>
                </div>
                <div class="dev-up-block">
                  <h4>Role</h4>
                  <select class="dev-role" data-urole="${ctx.esc(u.id)}"${isDev ? ' disabled' : ''}>
                    <option value="student"${(u.role || 'student') === 'student' ? ' selected' : ''}>Student — sits papers</option>
                    <option value="editor"${u.role === 'editor' ? ' selected' : ''}>Editor — writes content</option>
                    <option value="admin"${u.role === 'admin' ? ' selected' : ''}>Admin — everything</option>
                  </select>
                  <p class="tiny muted">${isDev
                    ? 'The owner’s account. Its role cannot be changed from here.'
                    : 'An editor publishes stations, papers and corrections — and sees no money, no spend and nobody else’s account.'}</p>
                </div>
                <div class="dev-up-block">
                  <h4>Course access</h4>
                  ${/* ENROLMENT IS NOT ENTITLEMENT. A candidate enrols
                        themselves — saying what they are studying is their
                        own business — but only an admin can make it
                        ACTIVE, which is what actually opens a paid
                        course's content. This is the only place that can
                        be done, and until now there was none. */''}
                  ${(Course.live().length ? Course.live() : Course.all()).map(t => {
                    const e = (u.enrolments || []).find(x => x.trackId === t.id);
                    const now = e?.status || '';
                    return `
                    <label class="dev-up-flag">
                      <select class="dev-role dev-enrol" data-uenrol="${ctx.esc(u.id)}" data-track="${ctx.esc(t.id)}">
                        ${[['', '— no enrolment —'], ['trial', 'Trial'],
                           ['active', 'Active — content open'], ['expired', 'Expired']].map(([v, l]) =>
                          `<option value="${v}"${now === v ? ' selected' : ''}>${l}</option>`).join('')}
                      </select>
                      <span class="tiny muted">${ctx.esc(t.short)}${e?.isPrimary ? ' · their main course' : ''}${t.isFree ? ' · free, so open to anyone signed in' : ''}</span>
                    </label>`; }).join('') || '<p class="tiny muted">No courses yet.</p>'}
                </div>
                <div class="dev-up-block">
                  <h4>Account status</h4>
                  ${u.status === 'pending' ? `<button class="btn btn-gold btn-sm" data-approve="${ctx.esc(u.id)}">✓ Approve</button>
                    <button class="btn btn-ghost btn-sm qr-danger" data-deny="${ctx.esc(u.id)}">Deny</button>`
                  : u.status === 'denied' ? `<button class="btn btn-gold btn-sm" data-approve="${ctx.esc(u.id)}">✓ Approve</button>`
                  : `<button class="btn btn-ghost btn-sm qr-danger" data-deny="${ctx.esc(u.id)}">Revoke access</button>`}
                </div>
                <div class="dev-up-block">
                  <h4>AI grants</h4>
                  ${[['gemini', 'Gemini (master AI switch)'], ['gemini_advanced', 'Gemini+ model picker'], ['gpt', gptGrantLabel()], ['ai_flashcards', 'AI flashcards'], ['groq', 'Groq — spoken examiner &amp; Whisper transcripts (free tier)']].map(([f, lbl]) => `
                    <label class="dev-up-flag"><label class="dev-flag"><input type="checkbox" data-uflag="${f}" data-uid="${ctx.esc(u.id)}" ${u.featureFlags?.[f] ? 'checked' : ''}><span></span></label> ${lbl}</label>`).join('')}
                </div>
                <div class="dev-up-block">
                  <h4>Tool approvals</h4>
                  ${[['simulator', 'Simulator'], ['flashcards', 'Flashcards'], ['cpd', 'CPD (TOG true/false)'],
                     ['cases', 'Case discussion — the 30-minute long case']].map(([f, lbl]) => `
                    <label class="dev-up-flag"><label class="dev-flag"><input type="checkbox" data-uflag="${f}" data-uid="${ctx.esc(u.id)}" ${u.featureFlags?.[f] ? 'checked' : ''}><span></span></label> ${lbl}
                      <span class="tiny muted">${u.prefs?.[f] ? '· user has it ON' : '· not activated by user'}</span></label>`).join('')}
                </div>
                <div class="dev-up-block">
                  <h4>Usage &amp; billing</h4>
                  <p class="tiny muted">XP ${u.xp || 0} · AI today ${ai.today} · AI total ${ai.total}<br>
                    Cost this month <strong class="dev-cost">${Billing.usd(c.thisMonth)}</strong> · all time ${Billing.usd(c.allTime)}</p>
                  <p class="dev-bal-line ${b0.onPrepaid && b0.balanceLkr <= 0 ? 'is-empty' : ''}">
                    ${b0.onPrepaid ? `Balance <strong>${Wallet.lkr(b0.balanceLkr)}</strong>
                      <span class="tiny muted">topped up ${Wallet.lkr(b0.creditedLkr)} · used
                        ${Wallet.lkr(b0.spentLkr)} since they joined on ${ctx.esc(b0.since)}
                        at LKR ${Wallet.rate()}/USD</span>
                      ${b0.beforeLkr > 0.005 ? `<span class="tiny muted">${Wallet.lkr(b0.beforeLkr)} was used
                        BEFORE that and is not charged here — it was settled outside the wallet.</span>` : ''}
                      ${b0.balanceLkr <= 0 ? `<span class="tiny">${enforcing
                        ? 'AI is paused for this account until they top up.'
                        : 'Enforcement is OFF in Rates &amp; settings, so the AI still runs.'}</span>` : ''}`
                    : `<strong>Not on the prepaid system</strong>
                      <span class="tiny muted">No approved top-up, so there is no balance to run down and the
                        wallet does not gate them — Paid does, as it always did.${b0.beforeLkr > 0.005
                        ? ` They have used ${Wallet.lkr(b0.beforeLkr)} of AI, settled outside the wallet.` : ''}
                        Their meter starts on the day of their first top-up.</span>`}</p>
                  <button class="btn btn-ghost btn-sm" data-bill="${ctx.esc(u.id)}">🧾 Generate bill</button>
                </div>
              </div>`}
            </div>
          </div>`;
        }).join('')}
      </div>
      <p class="dev-row-msg" id="dev-users-msg"></p>`;

    const msgEl = host.querySelector('#dev-users-msg');
    host.querySelectorAll('[data-utoggle]').forEach(b => b.addEventListener('click', () => {
      const panel = b.parentElement.querySelector('.dev-user-panel');
      const open = panel.hidden;
      panel.hidden = !open;
      b.setAttribute('aria-expanded', String(open));
      b.parentElement.classList.toggle('is-open', open);
    }));
    host.querySelectorAll('input[data-uflag]').forEach(cb => cb.addEventListener('change', async () => {
      cb.disabled = true;
      try {
        await ctx.Backend.setUserFeature(cb.dataset.uid, cb.dataset.uflag, cb.checked);
        msgEl.textContent = `✓ ${cb.dataset.uflag} ${cb.checked ? 'enabled' : 'disabled'} — takes effect on their next page load.`;
        msgEl.className = 'dev-row-msg good';
        if (cb.dataset.uflag === 'paid') await refreshUsers(view);
      } catch (e) {
        cb.checked = !cb.checked;
        msgEl.textContent = 'Could not save: ' + (e.message || e); msgEl.className = 'dev-row-msg bad';
      }
      cb.disabled = false;
    }));
    host.querySelectorAll('[data-bill]').forEach(b => b.addEventListener('click', () => {
      const u = list.find(x => x.id === b.dataset.bill);
      if (u) Billing.openBillModal(u, tokenRows, sharedCtx);
    }));
    host.querySelector('#reg-open')?.addEventListener('change', async e => {
      try { await ctx.Backend.setRegistrationOpen(e.target.checked);
        host.querySelector('#reg-state').textContent = e.target.checked ? 'OPEN' : 'CLOSED'; }
      catch (e2) { e.target.checked = !e.target.checked; alert('Could not save: ' + (e2.message || e2)); }
    });
    host.querySelectorAll('[data-urole]').forEach(sel => {
      const was = sel.value;
      sel.addEventListener('change', async () => {
        /* Admin is the whole platform — money, every account, the console.
           It is worth one sentence of friction. */
        if (sel.value === 'admin' && !confirm('Make this person an ADMIN? They will see every account, all spending, and the developer console.')) {
          sel.value = was; return;
        }
        sel.disabled = true;
        try {
          await ctx.Backend.setUserRole(sel.dataset.urole, sel.value);
          msgEl.textContent = `✓ Role set to ${sel.value} — takes effect on their next page load.`;
          msgEl.className = 'dev-row-msg good';
        } catch (e) {
          sel.value = was;
          msgEl.textContent = 'Could not change the role: ' + (e.message || e);
          msgEl.className = 'dev-row-msg bad';
        }
        sel.disabled = false;
      });
    });

    /* COURSE ACCESS. `grantEnrolment` is admin-only in both backends and
       in the database — it is the difference between somebody saying what
       they are studying and being allowed to read it. */
    host.querySelectorAll('[data-uenrol]').forEach(sel => {
      const was = sel.value;
      sel.addEventListener('change', async () => {
        sel.disabled = true;
        try {
          await ctx.Backend.grantEnrolment(sel.dataset.uenrol, sel.dataset.track,
            sel.value || 'expired', null);
          msgEl.textContent = sel.value
            ? `✓ ${sel.dataset.track}: ${sel.value}.`
            : `✓ ${sel.dataset.track}: access removed.`;
          msgEl.className = 'dev-row-msg good';
        } catch (e) {
          sel.value = was;
          msgEl.textContent = 'Could not change course access: ' + (e.message || e);
          msgEl.className = 'dev-row-msg bad';
        }
        sel.disabled = false;
      });
    });
    host.querySelectorAll('[data-approve]').forEach(b => b.addEventListener('click', async () => {
      await ctx.Backend.setUserStatus(b.dataset.approve, 'approved'); await refreshUsers(view);
    }));
    host.querySelectorAll('[data-deny]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Deny this account access to the platform?')) return;
      await ctx.Backend.setUserStatus(b.dataset.deny, 'denied'); await refreshUsers(view);
    }));
  }

  /* ================================================================
     QUESTION REVIEW WORKSHOP — every user flag lands here.
     Flagged questions are held out of new mocks until resolved.
     ================================================================ */

  function parseQkey(qkey) {
    const parts = String(qkey).split(':');
    return { paperId: parts[0], kind: parts[1], num: Number(parts[2]) };
  }
  // locate the editable source object behind a flattened question number
  function locateQuestion(paper, kind, num) {
    if (kind === 'SBA') {
      const arr = paper.sba || paper.questions || [];
      return arr[num - 1] ? { type: 'sba', arr, i: num - 1, q: arr[num - 1] } : null;
    }
    let n = 0;
    for (const b of (paper.emq || paper.themes || [])) {
      for (let si = 0; si < (b.stems || []).length; si++) {
        n++;
        if (n === num) return { type: 'emq', block: b, si, q: b.stems[si] };
      }
    }
    return null;
  }
  const md = s => {
    let h = ctx.esc(s);
    h = h.replace(/^###?\s+(.+)$/gm, '<h4>$1</h4>').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    h = h.replace(/(?:^|\n)\s*[-•]\s+(.+)/g, '\n<li>$1</li>').replace(/(<li>[\s\S]*?<\/li>)/g, m => '<ul>' + m.replace(/\n/g, '') + '</ul>');
    return '<p>' + h.replace(/\n{2,}/g, '</p><p>').replace(/\n/g, '<br>') + '</p>';
  };
  async function aiCall(action, payload) {
    const token = await ctx.Backend.getAccessToken();
    if (!token) throw new Error('Sign in (cloud mode) to use AI systems.');
    const res = await fetch(ctx.cfg.ai?.apiBase || '/api/explain', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify({ action, ...payload })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `AI request failed (HTTP ${res.status}).`);
    return data;
  }

  async function renderReviewSection(view) {
    view.innerHTML = `
      <section class="page">
        ${backLink}
        <header data-animate>
          <p class="kicker">DEVELOPER · QUESTION REVIEW</p>
          <h1 class="page-title">Flagged questions</h1>
          <p class="muted">Everything any user flagged as wrong, wherever they were practising. A flagged question is
            <strong>kept out of new mocks</strong> until you fix it here and mark it resolved.</p>
        </header>
        <div id="qr-props" data-animate></div>
        <div id="qr-list" data-animate><p class="muted">Loading flags…</p></div>
      </section>`;
    ctx.FX.viewIn(view);
    await refreshProposals(view);
    await refreshFlags(view);
  }

  /* ---- community proposals: peer-reviewed fixes awaiting the owner ---- */

  async function refreshProposals(view) {
    const host = view.querySelector('#qr-props');
    if (!host) return;
    let props = [];
    try { props = ((await ctx.Backend.listProposals()) || []).filter(p => p.status === 'pending'); }
    catch { host.innerHTML = ''; return; }
    if (!props.length) { host.innerHTML = ''; return; }
    let flags = [];
    try { flags = (await ctx.Backend.listAllFlags()) || []; } catch { flags = []; }
    const flaggersOf = qk => flags.filter(f => f.questionKey === qk)
      .map(f => `${f.userName || f.userEmail} <span class="muted tiny">${ctx.esc(f.userEmail)}</span>`);
    const papers = await ctx.Data.publishedPapers();
    const titleOf = pid => papers.find(p => p.id === pid)?.title || pid;

    host.innerHTML = `
      <div class="card">
        <h3 class="card-title">🤝 Community proposals awaiting your approval (${props.length})</h3>
        <p class="muted">Peer-reviewed fixes. Nothing has changed yet — approving publishes the proposed version to everyone
          and resolves the flags; rejecting discards it.</p>
        ${props.map((pr, i) => {
          const { paperId, kind, num } = parseQkey(pr.questionKey);
          const pd = pr.proposed || {};
          return `
          <div class="dev-row qr-card" data-prop="${i}">
            <div class="dev-row-head">
              <div>
                <p class="dev-file">✎ ${ctx.esc(titleOf(paperId))} · <span class="chip chip-${(kind || 'sba').toLowerCase()}">${ctx.esc(kind)}</span> Q${num}</p>
                <p class="muted tiny">Reviewed by <strong>${ctx.esc(pr.reviewerName || pr.reviewerEmail)}</strong> <span class="muted">${ctx.esc(pr.reviewerEmail)}</span> · ${new Date(pr.created).toLocaleDateString()}</p>
                <p class="muted tiny">Flagged by: ${flaggersOf(pr.questionKey).join(' · ') || '<span class="muted">(flag records resolved/unavailable)</span>'}</p>
              </div>
              <div class="qr-actions">
                <button class="btn btn-gold btn-sm" data-prop-ok="${i}">✓ Approve &amp; publish</button>
                <button class="btn btn-ghost btn-sm qr-danger" data-prop-no="${i}">Reject</button>
              </div>
            </div>
            <div class="qr-prop-body">
              <p class="qr-prop-note">💬 <em>${ctx.esc(pr.note || '(no reasoning given)')}</em></p>
              ${pd.theme ? `<p class="tiny"><strong>Theme:</strong> ${ctx.esc(pd.theme)}</p>` : ''}
              <p class="tiny"><strong>Stem:</strong> ${ctx.esc(pd.stem || '')}</p>
              <p class="tiny"><strong>Options:</strong> ${(pd.options || []).map((o, oi) => `${oi === pd.answer ? '<strong class="good">' : ''}${ctx.esc(o)}${oi === pd.answer ? ' ✓</strong>' : ''}`).join(' · ')}</p>
              ${pd.rationale ? `<p class="tiny"><strong>Rationale:</strong> ${ctx.esc(pd.rationale)}</p>` : ''}
            </div>
            <p class="dev-row-msg" data-prop-msg="${i}"></p>
          </div>`;
        }).join('')}
      </div>`;

    props.forEach((pr, i) => {
      const msg = host.querySelector(`[data-prop-msg="${i}"]`);
      host.querySelector(`[data-prop-ok="${i}"]`).addEventListener('click', async e => {
        if (!confirm('Approve this proposal? The corrected question publishes to EVERYONE and the flags resolve.')) return;
        e.target.disabled = true;
        try {
          await applyProposal(pr);
          await ctx.Backend.setProposalStatus(pr.id, 'approved');
          await ctx.Backend.resolveFlags(pr.questionKey);
          msg.textContent = '✓ Published and resolved.'; msg.className = 'dev-row-msg good';
          await refreshProposals(view); await refreshFlags(view);
        } catch (err) { msg.textContent = err.message || String(err); msg.className = 'dev-row-msg bad'; e.target.disabled = false; }
      });
      host.querySelector(`[data-prop-no="${i}"]`).addEventListener('click', async () => {
        if (!confirm('Reject this proposal? The reviewer will see it as rejected; the flag stays open.')) return;
        await ctx.Backend.setProposalStatus(pr.id, 'rejected');
        await refreshProposals(view);
      });
    });
  }

  async function applyProposal(pr) {
    const { paperId, kind, num } = parseQkey(pr.questionKey);
    const loaded = await ctx.Data.loadPaper(paperId);
    const loc = locateQuestion(loaded.paper, kind, num);
    if (!loc) throw new Error('Question not found in the paper (was it deleted?).');
    const pd = pr.proposed || {};
    const q = loc.q;
    if (pd.stem) q.stem = pd.stem;
    q.rationale = pd.rationale || q.rationale || '';
    if (Array.isArray(pd.options) && pd.options.length >= 2) {
      if (loc.type === 'sba') q.options = pd.options; else loc.block.options = pd.options;
      q.answer = Math.min(Number(pd.answer) || 0, pd.options.length - 1);
    } else if (Number.isInteger(pd.answer)) q.answer = pd.answer;
    if (loc.type === 'sba' && pd.lead != null) q.lead = pd.lead;
    if (loc.type === 'emq' && pd.theme) loc.block.theme = pd.theme;
    const meta = { ...loaded.meta, content: loaded.paper, sba: ctx.Data.countSBA(loaded.paper), emq: ctx.Data.countEMQ(loaded.paper), tf: ctx.Data.countTF(loaded.paper) };
    delete meta.file;
    await ctx.Backend.publishPaper(meta);
    ctx.Data.bustPapers?.();
    if (typeof Cache !== 'undefined') Cache.bust('sim-qindex');
  }

  async function refreshFlags(view) {
    const host = view.querySelector('#qr-list');
    let flags = [];
    try { flags = (await ctx.Backend.listAllFlags()) || []; }
    catch (e) { host.innerHTML = `<p class="bad">Could not load flags — ${ctx.esc(e.message || e)}<br><span class="muted tiny">Run the updated supabase/schema.sql once (uqe dev read policy).</span></p>`; return; }
    // group by question
    const groups = {};
    flags.forEach(f => {
      const g = groups[f.questionKey] || (groups[f.questionKey] = { qkey: f.questionKey, reports: [], open: false });
      g.reports.push(f);
      if (!f.resolved) g.open = true;
    });
    const openGroups = Object.values(groups).filter(g => g.open);
    const doneCount = Object.values(groups).length - openGroups.length;
    if (!openGroups.length) {
      host.innerHTML = `<p class="muted card" style="padding:20px">🎉 No open flags — the bank is clean.${doneCount ? ` (${doneCount} previously resolved.)` : ''}</p>`;
      return;
    }
    const papers = await ctx.Data.publishedPapers();
    const titleOf = pid => papers.find(p => p.id === pid)?.title || pid;
    host.innerHTML = openGroups.map((g, i) => {
      const { paperId, kind, num } = parseQkey(g.qkey);
      return `
      <div class="dev-row card qr-card" data-qr="${i}">
        <div class="dev-row-head">
          <div>
            <p class="dev-file">🚩 ${ctx.esc(titleOf(paperId))} · <span class="chip chip-${(kind || 'sba').toLowerCase()}">${ctx.esc(kind)}</span> Q${num}</p>
            <p class="muted tiny">${g.reports.length} report${g.reports.length > 1 ? 's' : ''} · latest ${new Date(g.reports[0].updated || Date.now()).toLocaleDateString()}</p>
          </div>
          <div class="qr-actions">
            <button class="btn btn-ghost btn-sm" data-qr-edit="${i}">✎ Open editor</button>
            <button class="btn btn-ghost btn-sm" data-qr-audit="${i}">🤖 AI audit</button>
            <button class="btn btn-gold btn-sm" data-qr-resolve="${i}">✓ Resolve</button>
          </div>
        </div>
        <div class="qr-reports">${g.reports.map(r => `
          <div class="qr-report ${r.resolved ? 'qr-done' : ''}">
            <span class="qr-who">${ctx.esc(r.userName || r.userEmail)} <span class="muted tiny">${ctx.esc(r.userEmail)}</span></span>
            <span class="qr-note">${r.flagNote ? ctx.esc(r.flagNote) : '<span class="muted">(no reason given)</span>'}</span>
          </div>`).join('')}</div>
        <div class="qr-editor" data-qr-host="${i}"></div>
        <p class="dev-row-msg" data-qr-msg="${i}"></p>
      </div>`;
    }).join('') + (doneCount ? `<p class="muted tiny">${doneCount} previously resolved flag${doneCount > 1 ? 's' : ''} hidden.</p>` : '');

    openGroups.forEach((g, i) => {
      const msg = host.querySelector(`[data-qr-msg="${i}"]`);
      host.querySelector(`[data-qr-edit="${i}"]`).addEventListener('click', () => openQuestionEditor(view, g, i, msg));
      host.querySelector(`[data-qr-audit="${i}"]`).addEventListener('click', () => runAudit(host, g, i, msg));
      host.querySelector(`[data-qr-resolve="${i}"]`).addEventListener('click', async () => {
        if (!confirm('Mark every report on this question as resolved? It becomes eligible for mocks again.')) return;
        try { await ctx.Backend.resolveFlags(g.qkey); msg.textContent = '✓ Resolved.'; msg.className = 'dev-row-msg good'; await refreshFlags(view); }
        catch (e) { msg.textContent = 'Could not resolve: ' + (e.message || e); msg.className = 'dev-row-msg bad'; }
      });
    });
  }

  async function openQuestionEditor(view, g, i, msg) {
    const hostEl = view.querySelector(`[data-qr-host="${i}"]`);
    if (hostEl.dataset.open === '1') { hostEl.dataset.open = '0'; hostEl.innerHTML = ''; return; }
    hostEl.dataset.open = '1';
    hostEl.innerHTML = `<p class="muted">Loading question…</p>`;
    const { paperId, kind, num } = parseQkey(g.qkey);
    let loaded;
    try { loaded = await ctx.Data.loadPaper(paperId); }
    catch (e) { hostEl.innerHTML = `<p class="bad">${ctx.esc(e.message || e)}</p>`; return; }
    const loc = locateQuestion(loaded.paper, kind, num);
    if (!loc) { hostEl.innerHTML = `<p class="bad">Question ${num} not found in this paper (was it deleted already?).</p>`; return; }
    const q = loc.q;
    const options = loc.type === 'sba' ? (q.options || []) : (loc.block.options || []);
    hostEl.innerHTML = `
      <div class="qr-form">
        ${loc.type === 'emq' ? `<label>Theme<input type="text" data-f="theme" value="${ctx.esc(loc.block.theme || '')}"></label>` : ''}
        <label>Stem<textarea data-f="stem">${ctx.esc(q.stem || '')}</textarea></label>
        ${loc.type === 'sba' ? `<label>Lead-in<input type="text" data-f="lead" value="${ctx.esc(q.lead || '')}"></label>` : ''}
        <label>Options — one per line${loc.type === 'emq' ? ' <span class="tiny muted">(shared by every question in this EMQ theme)</span>' : ''}
          <textarea data-f="options" class="qr-options">${ctx.esc(options.join('\n'))}</textarea></label>
        <label>Correct answer
          <select data-f="answer">${options.map((o, oi) => `<option value="${oi}" ${oi === q.answer ? 'selected' : ''}>${ctx.esc(String(o).slice(0, 80))}</option>`).join('')}</select>
        </label>
        <label>Rationale<textarea data-f="rationale">${ctx.esc(q.rationale || q.explanation || '')}</textarea></label>
        <div class="qedit-btns">
          <button class="btn btn-gold btn-sm" data-f="save">💾 Save &amp; resolve flags</button>
          <button class="btn btn-ghost btn-sm" data-f="saveonly">Save only</button>
          <button class="btn btn-ghost btn-sm qr-danger" data-f="delete">🗑 Delete question</button>
        </div>
        <p class="tiny muted">Deleting renumbers later questions in this paper — their notes/stats keys shift. Prefer editing.</p>
      </div>`;
    const val = f => hostEl.querySelector(`[data-f="${f}"]`)?.value;
    async function republish(reason) {
      const meta = { ...loaded.meta, content: loaded.paper, sba: ctx.Data.countSBA(loaded.paper), emq: ctx.Data.countEMQ(loaded.paper), tf: ctx.Data.countTF(loaded.paper) };
      delete meta.file;                              // backend copy overrides any bundled file
      await ctx.Backend.publishPaper(meta);
      ctx.Data.bustPapers?.();
      if (typeof Cache !== 'undefined') { Cache.bust('sim-qindex'); }
      msg.textContent = reason; msg.className = 'dev-row-msg good';
    }
    hostEl.querySelector('[data-f="save"]').addEventListener('click', () => saveEdit(true));
    hostEl.querySelector('[data-f="saveonly"]').addEventListener('click', () => saveEdit(false));
    async function saveEdit(resolve) {
      try {
        const opts = String(val('options') || '').split('\n').map(s => s.trim()).filter(Boolean);
        if (opts.length < 2) throw new Error('Need at least 2 options.');
        const ans = Math.min(Number(val('answer')) || 0, opts.length - 1);
        q.stem = val('stem') || q.stem;
        q.rationale = val('rationale') || '';
        q.answer = ans;
        if (loc.type === 'sba') { q.options = opts; q.lead = val('lead') || ''; }
        else { loc.block.options = opts; if (val('theme')) loc.block.theme = val('theme'); }
        await republish(resolve ? '✓ Question corrected, published to everyone, flags resolved.' : '✓ Question corrected and published.');
        if (resolve) { await ctx.Backend.resolveFlags(g.qkey); await refreshFlags(view); }
      } catch (e) { msg.textContent = e.message || String(e); msg.className = 'dev-row-msg bad'; }
    }
    hostEl.querySelector('[data-f="delete"]').addEventListener('click', async () => {
      if (!confirm('Delete this question from the paper for EVERYONE? This cannot be undone.')) return;
      try {
        if (loc.type === 'sba') loc.arr.splice(loc.i, 1);
        else { loc.block.stems.splice(loc.si, 1); if (!loc.block.stems.length) { const blocks = loaded.paper.emq || loaded.paper.themes; blocks.splice(blocks.indexOf(loc.block), 1); } }
        await republish('✓ Question deleted from the paper.');
        await ctx.Backend.resolveFlags(g.qkey);
        await refreshFlags(view);
      } catch (e) { msg.textContent = e.message || String(e); msg.className = 'dev-row-msg bad'; }
    });
  }

  async function runAudit(host, g, i, msg) {
    const hostEl = host.querySelector(`[data-qr-host="${i}"]`);
    msg.textContent = 'Auditing against current guidance…'; msg.className = 'dev-row-msg muted';
    try {
      const { paperId, kind, num } = parseQkey(g.qkey);
      const loaded = await ctx.Data.loadPaper(paperId);
      const flat = ctx.Data.flatten(loaded.paper, kind).find(q => q.number === num);
      if (!flat) throw new Error('Question not found.');
      let stats = 'n/a';
      try {
        const st = ((await ctx.Backend.listQuestionStats()) || []).find(s => s.questionKey === g.qkey);
        if (st) stats = `${st.correct}/${st.attempts} candidates correct (${Math.round(st.correct / st.attempts * 100)}%)`;
      } catch {}
      const data = await aiCall('audit', {
        question: { kind, theme: flat.theme || '', stem: flat.stem, lead: flat.lead || '', options: flat.options, answer: flat.answer, rationale: flat.rationale, preLettered: flat.preLettered },
        complaints: g.reports.map(r => `${r.userName || r.userEmail}: ${r.flagNote || '(no reason)'}`),
        stats
      });
      msg.textContent = '';
      hostEl.dataset.open = '1';
      hostEl.innerHTML = `<div class="qr-audit"><h4>🤖 Examiner audit <span class="tiny muted">${ctx.esc(data.model || '')}</span></h4>${md(data.text)}</div>` + hostEl.innerHTML;
    } catch (e) { msg.textContent = e.message || String(e); msg.className = 'dev-row-msg bad'; }
  }

  /* ================================================================
     AI SYSTEMS PANEL — every AI engine: on/off, model, cost split,
     monthly spend. The registry below is the platform's AI roadmap.
     ================================================================ */

  // labels carry the $/1M in-out rates so model choices are informed ones
  /* The registry's model menu is DERIVED from config + the live rate card, so
     adding a model (or re-pricing one) shows up here automatically instead of
     needing this list edited — which is exactly how GPT went missing. */
  function modelOptions() {
    const ai = window.AUREUM_CONFIG?.ai || {};
    const price = m => { const r = Billing.rateFor(m); return ` · $${(r.in || 0).toFixed(2)}/$${(r.out || 0).toFixed(2)}`; };
    const out = [];
    (ai.geminiModels || [{ id: ai.geminiModel, label: 'Gemini Flash' }]).forEach(m =>
      out.push({ id: 'gemini|' + m.id, label: m.label + price(m.id) }));
    (ai.gptModels || (ai.gptModel ? [{ id: ai.gptModel, label: 'GPT' }] : [])).forEach(m =>
      out.push({ id: 'gpt|' + m.id, label: m.label + price(m.id) }));
    [{ id: ai.claudeModel || 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5' },
     { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5' }].forEach(m =>
      out.push({ id: 'claude|' + m.id, label: m.label + price(m.id) }));
    return out;
  }
  const SPLIT_OPTIONS = [
    { id: 'simulator', label: 'Split across simulator users' },
    { id: 'all',       label: 'Split across all users' },
    { id: 'dev',       label: 'Developer absorbs the cost' }
  ];
  const AI_FEATURES = [
    { id: 'ai_tutor', name: '✨ AI tutor', status: 'live', billing: 'per-user',
      desc: 'Explore-with-AI explanations and follow-up chat on every question. Each user pays for their own tokens.',
      defaults: { enabled: true, provider: 'gemini', model: 'gemini-3.1-flash-lite', split: 'per-user' } },
    { id: 'ai_coach', name: '🎯 Mock coach', status: 'live', billing: 'per-user',
      desc: 'Post-mock study plan built from per-topic scores + the blueprint\'s examiner tendencies.',
      defaults: { enabled: true, provider: 'gemini', model: 'gemini-3.1-flash-lite', split: 'per-user' } },
    { id: 'auto_flashcards', name: '🃏 AI flashcards from mistakes', status: 'live', billing: 'per-user',
      desc: 'Wrong answers become spaced-repetition cards in a personal deck. Grant per user with the AI cards flag in Users & access.',
      defaults: { enabled: true, provider: 'gemini', model: 'gemini-3.1-flash-lite', split: 'per-user' } },
    { id: 'question_tagger', name: '🏷 Question tagger', status: 'live', billing: 'shared',
      desc: 'AI classifies every bank question onto the blueprint\'s topics (+ guideline + difficulty estimate) so mock selection is exact, not keyword-guessed. Runs once per question — never re-tags.',
      defaults: { enabled: true, provider: 'gemini', model: 'gemini-3.1-flash-lite', split: 'simulator' } },
    { id: 'behaviour_insights', name: '🔬 Behaviour insights', status: 'live', billing: 'shared',
      desc: 'Analyses the tracked interaction data — dwell times, answer changes, what users literally ask the tutor — and reports what the cohort finds hard and why.',
      defaults: { enabled: true, provider: 'claude', model: 'claude-haiku-4-5-20251001', split: 'simulator' } },
    { id: 'question_auditor', name: '⚖️ Question auditor', status: 'live', billing: 'shared',
      desc: 'Chief-examiner audit of flagged questions: verdict against current NICE/RCOG/SLCOG guidance + a paste-ready correction.',
      defaults: { enabled: true, provider: 'claude', model: 'claude-haiku-4-5-20251001', split: 'dev' } },
    { id: 'osce_marker', name: '🎙 OSCE examiner & marker', status: 'live', billing: 'per-user',
      desc: 'Spoken 15-minute stations. The candidate answers out loud; the model listens to the recording, ' +
        'transcribes it and marks every point of the station\'s scheme, then writes the examiner\'s verdict. ' +
        'Audio is ~32 tokens a second, so a whole station is about 29k input tokens — pennies on Flash-Lite. ' +
        'The station itself reads its questions aloud and probes thin answers with no model call at all.',
      defaults: { enabled: true, provider: 'gemini', model: 'gemini-3.1-flash-lite', split: 'per-user' } },
    { id: 'whisper_asr', name: '🗣 Whisper transcription', status: 'live', billing: 'free',
      desc: 'Turns the station recording into words on Groq\'s free tier. This is the only way an iPad gets a ' +
        'transcript at all — Safari has never shipped a recogniser — and it is far more accurate than the ones ' +
        'that have, because the scheme\'s own vocabulary is passed as a spelling hint. Costs nothing, marks ' +
        'nothing: the transcript still goes to the marker you chose. Falls back to the browser when the free ' +
        'quota runs out.',
      defaults: { enabled: true, provider: 'groq', model: 'auto', split: 'free' } },
    { id: 'examiner_voice', name: '🎙 Spoken examiner', status: 'live', billing: 'free',
      desc: 'Reads each question aloud in a real voice instead of the browser\'s synthesiser, and mixes that ' +
        'audio straight into the recording — so the tape carries both voices even through headphones, which the ' +
        'speaker-bleed trick cannot manage. Prefetched while the candidate reads the scenario, so nothing waits ' +
        'mid-station. Falls back to the browser voice.',
      defaults: { enabled: true, provider: 'groq', model: 'auto', split: 'free' } },
    { id: 'topup_reader', name: '🧾 Payment slip reader', status: 'live', billing: 'per-user',
      desc: 'Reads an uploaded bank slip and pulls out the amount, the payer\'s reference and the transaction ' +
        'number so a top-up can be approved in one click. Deliberately the cheapest call in the app: the image is ' +
        'shrunk client-side, the prompt is JSON-only and capped at 400 tokens. Billed to the payer as a handling fee.',
      defaults: { enabled: true, provider: 'gemini', model: 'gemini-3.1-flash-lite', split: 'per-user' } },
    { id: 'viva_examiner', name: '🎓 Viva examiner', status: 'planned', billing: 'per-user',
      desc: 'Structured AI viva: presents a case, questions stepwise, pushes back on vague answers, scores against a rubric. The one thing candidates cannot practise alone.',
      defaults: { enabled: false, provider: 'claude', model: 'claude-haiku-4-5-20251001', split: 'per-user' } },
    { id: 'readiness_forecaster', name: '📈 Readiness forecaster', status: 'planned', billing: 'shared',
      desc: 'Ability-model (Elo/Rasch) pass-probability with a confidence band, narrated weekly: "66% ± 4 — borderline; close it in 3 weeks at current pace."',
      defaults: { enabled: false, provider: 'gemini', model: 'gemini-3.1-flash-lite', split: 'simulator' } },
    { id: 'weekly_digest', name: '📬 Weekly digest', status: 'planned', billing: 'shared',
      desc: 'Sunday summary per user: readiness trend, 3 weakest topics, due flashcards, next week\'s plan.',
      defaults: { enabled: false, provider: 'gemini', model: 'gemini-3.1-flash-lite', split: 'all' } },
    { id: 'rationale_enhancer', name: '📚 Rationale enhancer', status: 'planned', billing: 'shared',
      desc: 'Upgrades thin rationales across the bank with guideline-cited explanations (batch, one-off per question).',
      defaults: { enabled: false, provider: 'claude', model: 'claude-haiku-4-5-20251001', split: 'simulator' } }
  ];

  async function renderAiSection(view) {
    view.innerHTML = `
      <section class="page">
        ${backLink}
        <header data-animate>
          <p class="kicker">DEVELOPER · AI SYSTEMS</p>
          <h1 class="page-title">AI mission control</h1>
          <p class="muted">Every AI engine on the platform. You decide: on or off, which model runs it, and who the
            tokens are billed to. Shared jobs run <strong>once per unit of work</strong> — nothing re-analyses the same data twice.</p>
        </header>
        <div class="card" data-animate>
          <h3 class="card-title">💲 Model pricing</h3>
          <p class="muted">No AI provider returns a dollar figure — Gemini, Anthropic and OpenAI all report
            <strong>token counts only</strong>. Costs are therefore computed here, so these rates are the single
            source of truth for every invoice and for what users see in their Profile. USD per 1,000,000 tokens.</p>
          <div id="price-table"></div>
          <div class="dev-toolbar">
            <button class="btn btn-ghost btn-sm" id="price-add">+ Add model</button>
            <button class="btn btn-gold btn-sm" id="price-save">💾 Save rates</button>
            <button class="btn btn-ghost btn-sm" id="price-reset" title="Revert to the rates shipped in config.js">↺ Defaults</button>
            <span class="dev-status" id="price-status"></span>
          </div>
        </div>
        <div class="card" data-animate>
          <h3 class="card-title">⚡ Groq — the free tier</h3>
          <p class="muted">Transcription and the examiner's voice. This asks your account what it can actually run,
            then speaks a sentence and reads it back — so “is Groq working” is answered by a round trip rather than a
            guess. A free tier retires models without notice, which is exactly how this went quiet before.</p>
          <div class="dev-toolbar">
            <button class="btn btn-gold" id="groq-check">🔎 Check Groq now</button>
            <span class="dev-status" id="groq-status"></span>
          </div>
          <div id="groq-out"></div>
        </div>

        <div class="card" data-animate>
          <h3 class="card-title">🏷 Question tagger</h3>
          <p class="muted" id="tag-status">Checking bank…</p>
          <div class="dev-toolbar">
            <button class="btn btn-gold" id="tag-run" disabled>Tag remaining questions</button>
            <button class="btn btn-ghost" id="tag-stop" hidden>⏸ Stop</button>
            <span class="dev-status" id="tag-progress"></span>
          </div>
        </div>
        <div class="card" data-animate>
          <h3 class="card-title">🔬 Behaviour insights</h3>
          <p class="muted">One click analyses the latest tracked behaviour (dwell, answer changes, tutor questions). Run it weekly, not daily — the data needs time to accumulate.</p>
          <div class="dev-toolbar">
            <button class="btn btn-gold" id="ins-run">Analyse behaviour data</button>
            <span class="dev-status" id="ins-status"></span>
          </div>
          <div id="ins-out"></div>
        </div>
        <div class="card" data-animate>
          <h3 class="card-title">Systems registry</h3>
          <p class="muted">Changes save instantly and take effect on users' next page load. “Split” decides whose invoice carries a shared job's tokens.</p>
          <div id="ai-feats"><p class="muted">Loading…</p></div>
          <p class="dev-row-msg" id="ai-msg"></p>
        </div>
      </section>`;
    ctx.FX.viewIn(view);
    try { await Billing.loadRates(); } catch {}   // registry labels quote the live rates
    await refreshAiPanel(view);
    wireTagger(view);
    view.querySelector('#ins-run').addEventListener('click', () => runInsights(view));
    await renderPricing(view);
  }

  /* ---------------- model pricing (dev-editable) ----------------
     Providers meter TOKENS, never money — Gemini returns usageMetadata,
     Anthropic returns usage.input_tokens/output_tokens, OpenAI returns
     usage.prompt_tokens/completion_tokens. None returns a cost. So the
     rate card lives here, is stored in app_config, and Billing reads it
     (falling back to the defaults compiled into config.js). */

  let priceDraft = null;
  const defaultPricing = () => (window.AUREUM_CONFIG?.ai?.pricing) || {};

  async function loadPricing() {
    let saved = null;
    try { saved = await ctx.Backend.getModelPricing?.(); } catch { saved = null; }
    return (saved && Object.keys(saved).length) ? saved : defaultPricing();
  }

  async function renderPricing(view) {
    priceDraft = JSON.parse(JSON.stringify(await loadPricing()));
    paintPricing(view);
    view.querySelector('#price-add').addEventListener('click', () => {
      const id = prompt('Model id prefix (e.g. gpt-5.6-luna, gemini-3.1-pro, claude-haiku-4-5):');
      if (!id || !id.trim()) return;
      priceDraft[id.trim()] = { in: 0, out: 0, label: id.trim() };
      paintPricing(view);
    });
    view.querySelector('#price-reset').addEventListener('click', () => {
      if (!confirm('Discard the saved rates and reload the defaults from config.js?')) return;
      priceDraft = JSON.parse(JSON.stringify(defaultPricing()));
      paintPricing(view);
    });
    view.querySelector('#groq-check').addEventListener('click', e => groqCheck(view, e.target));
    view.querySelector('#price-save').addEventListener('click', async e => {
      const status = view.querySelector('#price-status');
      e.target.disabled = true; status.textContent = 'Saving…'; status.className = 'dev-status';
      try {
        await ctx.Backend.saveModelPricing(priceDraft);
        if (typeof Cache !== 'undefined') Cache.bust('model-pricing');
        status.innerHTML = '<span class="good">✓ Rates saved — invoices and user Profiles use them immediately.</span>';
      } catch (err) { status.innerHTML = `<span class="bad">${ctx.esc(err.message || err)}</span>`; }
      e.target.disabled = false;
    });
  }

  function paintPricing(view) {
    const host = view.querySelector('#price-table');
    const ids = Object.keys(priceDraft).sort();
    host.innerHTML = `<div class="table-scroll"><table class="table price-table">
      <thead><tr><th>Model id (prefix match)</th><th>Label</th><th class="num">Input $/1M</th><th class="num">Output $/1M</th><th></th></tr></thead>
      <tbody>${ids.map(id => `<tr data-pid="${ctx.esc(id)}">
        <td><code>${ctx.esc(id)}</code></td>
        <td><input class="bp-in price-label" value="${ctx.esc(priceDraft[id].label || id)}"></td>
        <td class="num"><input type="number" step="0.01" min="0" class="bp-in price-in" value="${Number(priceDraft[id].in) || 0}"></td>
        <td class="num"><input type="number" step="0.01" min="0" class="bp-in price-out" value="${Number(priceDraft[id].out) || 0}"></td>
        <td><button class="bp-x" data-price-del title="Remove">✕</button></td>
      </tr>`).join('')}</tbody></table></div>`;
    // delegated ONCE on the persistent host — repaints must not stack handlers
    if (host.dataset.wired !== '1') {
      host.dataset.wired = '1';
      host.addEventListener('input', e => {
        const row = e.target.closest('[data-pid]'); if (!row) return;
        const p = priceDraft[row.dataset.pid]; if (!p) return;
        if (e.target.classList.contains('price-label')) p.label = e.target.value;
        if (e.target.classList.contains('price-in')) p.in = Number(e.target.value) || 0;
        if (e.target.classList.contains('price-out')) p.out = Number(e.target.value) || 0;
      });
      host.addEventListener('click', e => {
        const del = e.target.closest('[data-price-del]'); if (!del) return;
        delete priceDraft[del.closest('[data-pid]').dataset.pid];
        paintPricing(view);
      });
    }
  }

  async function refreshAiPanel(view) {
    const host = view.querySelector('#ai-feats');
    let saved = {}, shared = [];
    try { saved = (await ctx.Backend.getAiFeatures()) || {}; } catch { saved = {}; }
    try { shared = (await ctx.Backend.listSharedUsage()) || []; } catch { shared = []; }
    const month = new Date().toISOString().slice(0, 7);
    const usageOf = fid => {
      const rows = shared.filter(r => r.feature === fid && String(r.day).slice(0, 7) === month);
      const tok = rows.reduce((s, r) => s + r.inputTokens + r.outputTokens, 0);
      const cost = rows.reduce((s, r) => s + (r.inputTokens / 1e6) * Billing.rateFor(r.model).in + (r.outputTokens / 1e6) * Billing.rateFor(r.model).out, 0);
      return { tok, cost, calls: rows.reduce((s, r) => s + r.calls, 0) };
    };
    // Google retired 1.x/2.x and gemini-3-flash for new keys — a stale saved
    // choice migrates to the feature default (the server does the same).
    const retired = m => /^gemini-(1|2)[.\-]/.test(m || '') || m === 'gemini-3-flash';
    /* The free features run on Groq, which picks its own model at call time
       and can have one pinned in Check Groq. Offering them the paid-model
       list was simply wrong — none of those ids exist on Groq — so the row
       reports what Groq is actually set to instead of pretending to choose. */
    let groqCfg = {};
    try { groqCfg = (await ctx.Backend.getGroqConfig?.()) || {}; } catch { groqCfg = {}; }
    const groqPin = fid => fid === 'whisper_asr' ? (groqCfg.whisperModel || '')
                         : fid === 'examiner_voice' ? (groqCfg.ttsModel || '') : '';
    host.innerHTML = AI_FEATURES.map(f => {
      const c = Object.assign({}, f.defaults, saved[f.id] || {});
      if (c.provider === 'gemini' && retired(c.model)) c.model = f.defaults.model;
      const u = usageOf(f.id);
      const modelId = `${c.provider}|${c.model}`;
      const planned = f.status === 'planned';
      const free = f.billing === 'free';
      const pin = free ? groqPin(f.id) : '';
      if (free) return `
        <div class="ai-feat" data-feat="${f.id}">
          <div class="ai-feat-main">
            <div class="ai-feat-name">${f.name}
              <span class="qedit-tag" style="background:rgba(52,211,153,.15);color:var(--good)">live</span>
              <span class="tiny muted">free · Groq</span>
            </div>
            <p class="muted tiny">${f.desc}</p>
          </div>
          <div class="ai-feat-controls">
            <label class="dev-flag" title="Enable / disable"><input type="checkbox" data-fc="enabled" ${c.enabled ? 'checked' : ''}><span></span></label>
            <input type="hidden" data-fc="model" value="groq|${pin || 'auto'}">
            <span class="tiny muted ai-feat-fixed" title="Set in Check Groq, below">
              ${pin ? `<code>${ctx.esc(pin)}</code>` : 'model chosen automatically'}${
                f.id === 'examiner_voice' && groqCfg.voiceName ? ` · voice <code>${ctx.esc(groqCfg.voiceName)}</code>` : ''}</span>
            <span class="ai-feat-usage" title="This month">${u.calls} call${u.calls === 1 ? '' : 's'} · <strong>no charge</strong></span>
          </div>
        </div>`;
      return `
        <div class="ai-feat ${planned ? 'ai-feat-planned' : ''}" data-feat="${f.id}">
          <div class="ai-feat-main">
            <div class="ai-feat-name">${f.name}
              ${planned ? '<span class="qedit-tag">in development</span>' : '<span class="qedit-tag" style="background:rgba(52,211,153,.15);color:var(--good)">live</span>'}
              <span class="tiny muted">${f.billing === 'per-user' ? 'billed per user' : 'shared pool'}</span>
            </div>
            <p class="muted tiny">${f.desc}</p>
          </div>
          <div class="ai-feat-controls">
            <label class="dev-flag" title="${planned ? 'Coming soon' : 'Enable / disable'}"><input type="checkbox" data-fc="enabled" ${c.enabled ? 'checked' : ''} ${planned ? 'disabled' : ''}><span></span></label>
            <select data-fc="model" ${planned ? 'disabled' : ''}>${modelOptions().map(m => `<option value="${m.id}" ${m.id === modelId ? 'selected' : ''}>${m.label}</option>`).join('')}</select>
            <select data-fc="split" ${planned || f.billing === 'per-user' ? 'disabled' : ''} title="${f.billing === 'per-user' ? 'Each user pays their own tokens' : 'Who carries this pool'}">
              ${f.billing === 'per-user' ? '<option>Each user pays own use</option>' : SPLIT_OPTIONS.map(s => `<option value="${s.id}" ${s.id === c.split ? 'selected' : ''}>${s.label}</option>`).join('')}
            </select>
            <span class="ai-feat-usage" title="This month">${f.billing === 'per-user'
              ? '<span class="tiny muted">see Users &amp; access</span>'
              : `${u.calls} calls · ${(u.tok / 1000).toFixed(1)}k tok · <strong>${Billing.usd(u.cost)}</strong>`}</span>
          </div>
        </div>`;
    }).join('');
    const msg = view.querySelector('#ai-msg');
    host.querySelectorAll('[data-fc]').forEach(el => el.addEventListener('change', async () => {
      const row = el.closest('[data-feat]');
      const fid = row.dataset.feat;
      const def = AI_FEATURES.find(f => f.id === fid);
      const [provider, model] = String(row.querySelector('[data-fc="model"]').value).split('|');
      const rec = {
        enabled: row.querySelector('[data-fc="enabled"]').checked,
        provider, model,
        split: def.billing === 'free' ? 'free'
             : def.billing === 'per-user' ? 'per-user'
             : row.querySelector('[data-fc="split"]').value
      };
      try {
        const all = Object.assign({}, (await ctx.Backend.getAiFeatures()) || {});
        all[fid] = rec;
        await ctx.Backend.saveAiFeatures(all);
        if (typeof Cache !== 'undefined') Cache.bust('ai-features');
        msg.textContent = `✓ ${def.name.replace(/^\S+\s/, '')} saved.`; msg.className = 'dev-row-msg good';
      } catch (e) { msg.textContent = 'Could not save: ' + (e.message || e); msg.className = 'dev-row-msg bad'; }
    }));
  }

  /* ---------------- the tagger engine ---------------- */

  async function untaggedRecords() {
    const index = await Simulator.buildIndex();
    let tagged = new Set();
    try { tagged = new Set(((await ctx.Backend.listQuestionTags()) || []).map(t => t.questionKey)); } catch {}
    return { index, todo: index.filter(r => !tagged.has(r.qkey)), taggedCount: tagged.size };
  }
  // resolve records → compact question payloads for the tag prompt
  async function resolveForTagging(records) {
    const byPaper = {};
    records.forEach(r => (byPaper[r.paperId] || (byPaper[r.paperId] = [])).push(r));
    const out = [];
    for (const pid of Object.keys(byPaper)) {
      let loaded; try { loaded = await ctx.Data.loadPaper(pid); } catch { continue; }
      const flat = {};
      ['SBA', 'EMQ', 'TF'].forEach(kind => ctx.Data.flatten(loaded.paper, kind).forEach(q => flat[`${pid}:${kind}:${q.number}`] = q));
      byPaper[pid].forEach(r => { const q = flat[r.qkey]; if (q) out.push({ key: r.qkey, kind: q.kind, theme: q.theme || '', stem: q.stem, lead: q.lead || '', options: q.options, rationale: q.rationale || '' }); });
    }
    return out;
  }
  async function tagRecords(records) {
    const bp = await Blueprint.load();
    const topics = [...(bp.sba || []).map(b => b.subcategory || b.category), ...(bp.emq || []).map(b => b.theme)].filter(Boolean);
    const questions = await resolveForTagging(records);
    if (!questions.length) return { n: 0, tokIn: 0, tokOut: 0, model: '' };
    const data = await aiCall('tag', { topics, questions });
    // Robust JSON extraction: strip fences, then fall back to the outermost
    // [...] block (models sometimes add prose), then salvage complete
    // objects from a truncated array rather than losing the whole batch.
    const stripped = String(data.text || '').replace(/^```[a-z]*\n?/i, '').replace(/```\s*$/, '').trim();
    let rows = null;
    try { rows = JSON.parse(stripped); } catch {
      const m = stripped.match(/\[[\s\S]*\]/);
      if (m) { try { rows = JSON.parse(m[0]); } catch { rows = null; } }
      if (!rows) {
        const objs = stripped.match(/\{[^{}]*\}/g) || [];
        rows = objs.map(o => { try { return JSON.parse(o); } catch { return null; } }).filter(Boolean);
      }
    }
    if (!Array.isArray(rows) || !rows.length) {
      // show what actually came back — a blind "unparseable" hides the cause
      const peek = stripped.slice(0, 140).replace(/\s+/g, ' ');
      throw new Error(`Tagger output was not parseable JSON. The model returned: "${peek || '(empty response)'}…"`);
    }
    const valid = (Array.isArray(rows) ? rows : []).filter(r => r.key && r.topic)
      .map(r => ({ questionKey: r.key, topic: r.topic, category: r.category || '', guideline: r.guideline || '', tags: r.tags || [], difficulty: typeof r.difficulty === 'number' ? r.difficulty : null, taggedBy: data.model || '' }));
    if (valid.length) await ctx.Backend.saveQuestionTags(valid);
    const u = data.usage || {};
    return { n: valid.length, tokIn: u.in || 0, tokOut: u.out || 0, model: data.model || '' };
  }
  function wireTagger(view) {
    const status = view.querySelector('#tag-status');
    const progress = view.querySelector('#tag-progress');
    const btn = view.querySelector('#tag-run');
    const stopBtn = view.querySelector('#tag-stop');
    let stopReq = false;
    stopBtn.addEventListener('click', () => { stopReq = true; stopBtn.disabled = true; stopBtn.textContent = 'Stopping after this batch…'; });
    (async () => {
      try {
        const { index, todo, taggedCount } = await untaggedRecords();
        status.innerHTML = `<strong>${taggedCount}</strong> of ${index.length} bank questions tagged · <strong>${todo.length}</strong> remaining. Tagging runs in batches of 10 and each question is only ever tagged once.`;
        btn.disabled = !todo.length;
        btn.onclick = async () => {
          btn.disabled = true; stopReq = false;
          stopBtn.hidden = false; stopBtn.disabled = false; stopBtn.textContent = '⏸ Stop';
          // the model the panel has configured — anything else serving is an alarm
          let selModel = 'gemini-3.1-flash-lite';
          try {
            const saved = (await ctx.Backend.getAiFeatures())?.question_tagger?.model;
            if (saved && !(/^gemini-(1|2)[.\-]/.test(saved) || saved === 'gemini-3-flash')) selModel = saved;
          } catch {}
          // live meter: exact provider-reported tokens per batch → dollars,
          // plus WHICH model actually answered (red if not the selected one)
          let done = 0, failedBatches = 0, tokIn = 0, tokOut = 0, costUsd = 0, served = '';
          let lastErr = '', consecFails = 0;   // circuit breaker: 3 identical fails in a row = stop
          const fmtTok = n => n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : (n / 1e3).toFixed(1) + 'k';
          const meter = () => {
            const ok = !served || served.startsWith(selModel);
            return `<strong>${fmtTok(tokIn + tokOut)}</strong> tokens · <strong class="dev-cost">${Billing.usd(costUsd, costUsd < 1 ? 3 : 2)}</strong>` +
              (served ? ` · <span class="${ok ? 'muted' : 'bad'}">${ok ? '' : '⚠ served by '}${ctx.esc(served)}</span>` : '');
          };
          try {
            for (let i = 0; i < todo.length; i += 10) {
              if (stopReq) break;
              progress.innerHTML = `Tagging ${Math.min(i + 10, todo.length)}/${todo.length}… · ${meter()}${failedBatches ? ` · <span class="bad">${failedBatches} to retry</span>` : ''}`;
              try {
                const r = await tagRecords(todo.slice(i, i + 10));
                done += r.n; tokIn += r.tokIn; tokOut += r.tokOut;
                if (r.model) served = r.model;
                const rate = Billing.rateFor(r.model);
                costUsd += (r.tokIn / 1e6) * rate.in + (r.tokOut / 1e6) * rate.out;
                consecFails = 0;
              } catch (e) {
                // fatal errors (auth, config, quota, unavailable model) stop
                // the run; a flaky batch (truncated output) is skipped and
                // stays untagged — the next run picks it up. But 3 failures
                // IN A ROW means something systematic: stop and say why
                // instead of spinning through hundreds of doomed batches.
                lastErr = String(e.message || e);
                if (/sign in|Developer only|HTTP 4|quota|API_KEY|configured|not found|not supported|Could not save/i.test(lastErr)) throw e;
                failedBatches++; consecFails++;
                if (consecFails >= 3) throw new Error(`${consecFails} batches in a row failed with: ${lastErr}`);
              }
            }
            if (typeof Cache !== 'undefined') Cache.bust('sim-qtags');
            progress.innerHTML = (stopReq
              ? `<span class="muted">⏸ Stopped — ${done} tagged this run, progress saved. Click “Tag remaining questions” to resume.</span>`
              : failedBatches
                ? `<span class="good">✓ ${done} questions tagged.</span> <span class="bad">${failedBatches} batch${failedBatches > 1 ? 'es' : ''} failed${lastErr ? ` (last error: ${ctx.esc(lastErr)})` : ''} — click again to tag the remainder.</span>`
                : `<span class="good">✓ ${done} questions tagged — mock selection is now tag-precise.</span>`) + ` · ${meter()}`;
            if (!failedBatches && !stopReq) status.textContent = 'Bank fully tagged.';
            btn.disabled = !failedBatches && !stopReq && true;
            if (stopReq || failedBatches) btn.disabled = false;
          } catch (e) {
            progress.innerHTML = `<span class="bad">${ctx.esc(e.message || e)} — progress is saved; run again to continue.</span> · ${meter()}`;
            btn.disabled = false;
          }
          stopBtn.hidden = true;
        };
      } catch (e) { status.innerHTML = `<span class="bad">${ctx.esc(e.message || e)}</span>`; }
    })();
  }
  // fire-and-forget: tag a paper's questions right after it is published,
  // so new papers enter the bank already classified
  async function tagPaperQuestions(meta) {
    try {
      const recs = [];
      const paper = meta.content;
      ctx.Data.flatten(paper, 'SBA').forEach(q => recs.push({ paperId: meta.id, qkey: `${meta.id}:SBA:${q.number}` }));
      ctx.Data.flatten(paper, 'EMQ').forEach(q => recs.push({ paperId: meta.id, qkey: `${meta.id}:EMQ:${q.number}` }));
      ctx.Data.flatten(paper, 'TF').forEach(q => recs.push({ paperId: meta.id, qkey: `${meta.id}:TF:${q.number}` }));
      for (let i = 0; i < recs.length; i += 10) { try { await tagRecords(recs.slice(i, i + 10)); } catch { /* runner catches up */ } }
      if (typeof Cache !== 'undefined') Cache.bust('sim-qtags');
    } catch { /* tagging failures never block publishing; the runner catches up */ }
  }

  /* ---------------- behaviour insights runner ---------------- */

  async function runInsights(view) {
    const status = view.querySelector('#ins-status'), out = view.querySelector('#ins-out');
    status.textContent = 'Collecting behaviour data…';
    try {
      const events = (await ctx.Backend.listRecentEvents?.(1500)) || [];
      if (events.length < 30) throw new Error(`Only ${events.length} tracked events so far — let the cohort practise a few days first.`);
      // aggregate client-side so ONE compact payload goes to the model
      const agg = {};
      events.forEach(e => {
        if (!e.question_key) return;
        const a = agg[e.question_key] || (agg[e.question_key] = { dwell: 0, dwellN: 0, changes: 0, strikes: 0, asks: [] });
        if (e.event === 'dwell') { a.dwell += e.data?.t || 0; a.dwellN++; }
        if (e.event === 'change') a.changes++;
        if (e.event === 'strike') a.strikes++;
        if (e.event === 'ai_ask' && e.data?.q && a.asks.length < 4) a.asks.push(e.data.q);
      });
      const lines = Object.entries(agg)
        .map(([k, a]) => ({ k, score: a.changes * 3 + a.strikes + (a.dwellN ? a.dwell / a.dwellN / 30 : 0) + a.asks.length * 2, a }))
        .sort((x, y) => y.score - x.score).slice(0, 30)
        .map(({ k, a }) => `${k} · avg dwell ${a.dwellN ? Math.round(a.dwell / a.dwellN) : '?'}s · ${a.changes} answer changes · ${a.strikes} strikes${a.asks.length ? ' · tutor asked: "' + a.asks.join('" | "') + '"' : ''}`);
      status.textContent = 'Analysing with AI…';
      const data = await aiCall('insights', { data: lines.join('\n') });
      status.innerHTML = `<span class="good">✓ Analysis of ${events.length} events (${data.model || ''})</span>`;
      out.innerHTML = `<div class="ai-body qr-audit">${md(data.text)}</div>`;
    } catch (e) { status.innerHTML = `<span class="bad">${ctx.esc(e.message || e)}</span>`; out.innerHTML = ''; }
  }

  /* ================================================================
     ESSAY IMPORTER — publish structured-essay mock papers (SAQ/SEQ)
     ================================================================ */

  function validateEssayPaper(d) {
    const e = [];
    if (!d || typeof d !== 'object') return ['File is not a JSON object.'];
    if (!Array.isArray(d.sections) || !d.sections.length) e.push('Missing "sections" array.');
    const qs = (d.sections || []).flatMap(s => s.questions || []);
    if (!qs.length) e.push('No questions found in any section.');
    qs.forEach((q, i) => { if (!q.code) e.push(`Question ${i + 1}: missing "code".`); if (!q.stem) e.push(`Question ${i + 1}: missing "stem".`); });
    return e;
  }
  /* Real PGIM past papers have no paper number, so they would all have
     collided on a slug of their label. They get their own id space keyed on
     the sitting, which is what actually identifies them. */
  const isPgimPaper = d => /official_past_paper|past_paper|pgim/i.test(String(d.paperType || ''))
    || (d.paperNumber == null && !!d.year);
  function essayId(d) {
    if (isPgimPaper(d)) return 'essay-pgim-' + (d.year || 'x') + '-' + slug(d.sittingMonth || d.paperLabel || 'sitting');
    return 'essay-' + (d.paperNumber != null ? 'p' + d.paperNumber : slug(d.paperLabel || 'paper'));
  }

  async function renderEssaysSection(view) {
    const { esc } = ctx;
    view.innerHTML = `
      <section class="page">
        ${backLink}
        <header data-animate>
          <p class="kicker">DEVELOPER · ESSAY IMPORTER</p>
          <h1 class="page-title">Essay mock papers</h1>
          <p class="muted">Structured-essay papers (SAQ/SEQ) in <code>ogr-essay-paper-v1</code> JSON. Source folder:
            <code>${esc(ctx.cfg.drive.essayFolderId || '(set drive.essayFolderId)')}</code>. Published papers appear in
            <strong>Library → Essay</strong>. A paper carrying <code>"paperType": "official_past_paper"</code> (or a
            <code>year</code> with no <code>paperNumber</code>) is treated as a <strong>real PGIM past paper</strong>: it
            goes into its own list and is marked in its own colour everywhere it appears.</p>
        </header>
        <div class="dev-toolbar" data-animate>
          <button class="btn btn-gold" id="es-scan">Scan Drive for essay papers</button>
          ${/* The essay importer never had either picker. A final MBBS
                essay paper filed under no course and no subject is one a
                candidate on another course still sees — and one the
                subject bar cannot separate. */''}
          <label class="wl-f" style="max-width:260px" id="es-track-wrap" hidden><span>Course</span>
            <select class="sel" id="es-import-track"></select></label>
          <label class="wl-f" style="max-width:260px" id="es-subject-wrap" hidden><span>Subject</span>
            <select class="sel" id="es-import-subject"></select></label>
          <span class="dev-status" id="es-status"></span>
        </div>
        <div id="es-list" data-animate></div>

        <div class="card" data-animate>
          <details class="dev-collapse">
            <summary><span class="card-title">Published essay papers (<span id="es-pub-count">…</span>)</span><span class="dc-caret">▸</span></summary>
            <div id="es-published"></div>
          </details>
        </div>

        <div class="card" data-animate>
          <details class="dev-collapse">
            <summary><span class="card-title">Paste a paper manually</span><span class="dc-caret">▸</span></summary>
            <textarea id="es-paste" class="dev-textarea" placeholder='{ "paperNumber": 1, "paperLabel": "Mock Paper 1", "sections": [ … ] }'></textarea>
            <button class="btn btn-primary" id="es-paste-btn" style="margin-top:12px">Validate &amp; publish</button>
            <div id="es-paste-result"></div>
          </details>
        </div>
      </section>`;
    view.querySelector('#es-scan').addEventListener('click', scanEssays);
    await fillCoursePicker(view, '#es-track-wrap', '#es-import-track');
    await fillSubjectPicker(view, '#es-subject-wrap', '#es-import-subject', '#es-import-track');
    view.querySelector('#es-paste-btn').addEventListener('click', pasteEssay);
    await refreshEssayPublished(view);
    ctx.FX.viewIn(view);
  }

  async function refreshEssayPublished(view) {
    const list = (await ctx.Backend.getEssayPapers().catch(() => [])) || [];
    const host = view.querySelector('#es-published'), count = view.querySelector('#es-pub-count');
    if (count) count.textContent = list.length;
    const courses = await moveCourses();
    host.innerHTML = list.length ? `<div class="table-scroll"><table class="table">
      <thead><tr><th>#</th><th>Label</th><th>Course</th><th>Questions</th><th></th></tr></thead>
      <tbody>${list.sort((a, b) => (a.paperNumber || 0) - (b.paperNumber || 0)).map(p => `<tr>
        <td>${p.paperNumber || ''}</td><td>${ctx.esc(p.paperLabel || '')}</td>
        <td class="muted">${tagCell(p, courses)}</td>
        <td class="muted">${(p.sections || []).reduce((n, s) => n + (s.questions || []).length, 0)}</td>
        <td>${courses.length > 1 ? `<button class="link-btn" data-move="${ctx.esc(p.id)}" data-mv-table="essay_papers" data-mv-refresh="essays">move</button> ` : ''
        }<button class="link-btn" data-unpub-essay="${ctx.esc(p.id)}">unpublish</button></td></tr>`).join('')}</tbody>
    </table></div>` : `<p class="muted">No essay papers published yet.</p>`;
    host.querySelectorAll('[data-unpub-essay]').forEach(b => b.addEventListener('click', async () => {
      if (confirm('Unpublish this essay paper?')) { await ctx.Backend.unpublishEssayPaper(b.dataset.unpubEssay); if (typeof Essay !== 'undefined') Essay.bustPapers(); await refreshEssayPublished(view); }
    }));
    host.querySelectorAll('[data-move]').forEach(b => b.addEventListener('click', () =>
      moveRow(view, host, b, list.find(x => x.id === b.dataset.move), courses)));
  }

  async function scanEssays() {
    const status = document.getElementById('es-status'), list = document.getElementById('es-list');
    status.textContent = 'Scanning…'; list.innerHTML = '';
    let files = [];
    try {
      const base = ctx.cfg.drive.apiBase, fid = ctx.cfg.drive.essayFolderId;
      const res = await fetch(`${base}?action=list&folderId=${encodeURIComponent(fid)}`, { cache: 'no-cache' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      files = data.files || [];
    } catch (e) { status.innerHTML = `<span class="bad">${ctx.esc(e.message || e)}</span>`; return; }

    const published = (await ctx.Backend.getEssayPapers().catch(() => [])) || [];
    const pubIds = new Set(published.map(p => p.id));
    const staged = [];
    for (const f of files) {
      let doc = f.paper || f.deck || null;
      if (!doc && f.id) { try { const r = await fetch(`${ctx.cfg.drive.apiBase}?action=file&id=${encodeURIComponent(f.id)}`); doc = await r.json(); } catch { doc = null; } }
      // route by content: only essay PAPERS here (feedback JSONs are skipped)
      if (doc && Array.isArray(doc.sections) && validateEssayPaper(doc).length === 0) {
        doc.id = essayId(doc);
        if (!pubIds.has(doc.id)) staged.push(doc);
      }
    }
    status.innerHTML = `${files.length} file${files.length !== 1 ? 's' : ''} · <strong>${staged.length} new essay paper${staged.length !== 1 ? 's' : ''}</strong>`;
    if (!staged.length) { list.innerHTML = `<p class="muted">No new essay papers found (already published, or the folder holds only feedback JSONs).</p>`; return; }
    list.innerHTML = staged.map((d, i) => `
      <div class="dev-row card" data-ei="${i}">
        <div class="dev-row-head">
          <div><p class="dev-file">${isPgimPaper(d) ? '★' : '📝'} ${ctx.esc(d.paperLabel || ('Paper ' + d.paperNumber))}
            <span class="dev-kind ${isPgimPaper(d) ? 'is-pgim' : ''}">${isPgimPaper(d) ? 'PGIM PAST PAPER' : 'MOCK'}</span></p>
            <p class="muted tiny">${(d.sections || []).reduce((n, s) => n + (s.questions || []).length, 0)} questions · ${d.durationHours || 3} h${
              isPgimPaper(d) && d.year ? ' · ' + ctx.esc(String(d.sittingMonth || '')) + ' ' + d.year : ''}</p></div>
          <button class="btn btn-gold btn-sm" data-es-approve="${i}">Publish</button>
        </div><p class="dev-row-msg" data-es-msg="${i}"></p>
      </div>`).join('');
    staged.forEach((d, i) => document.querySelector(`[data-es-approve="${i}"]`).addEventListener('click', async e => {
      const msg = document.querySelector(`[data-es-msg="${i}"]`);
      e.target.disabled = true; msg.textContent = 'Publishing…'; msg.className = 'dev-row-msg muted';
      stampCourse(d, '#es-import-track', '#es-import-subject');
      try { await ctx.Backend.publishEssayPaper(d); if (typeof Essay !== 'undefined') Essay.bustPapers();
        msg.textContent = '✓ Published to Library → Essay.'; msg.className = 'dev-row-msg good';
        await refreshEssayPublished(document.getElementById('view'));
      } catch (err) { msg.textContent = err.message || String(err); msg.className = 'dev-row-msg bad'; e.target.disabled = false; }
    }));
  }

  async function pasteEssay() {
    const ta = document.getElementById('es-paste'), out = document.getElementById('es-paste-result');
    let d; try { d = JSON.parse(ta.value); } catch (e) { out.innerHTML = `<p class="bad">Invalid JSON: ${ctx.esc(e.message)}</p>`; return; }
    const errs = validateEssayPaper(d); if (errs.length) { out.innerHTML = `<p class="bad">${errs.map(ctx.esc).join('<br>')}</p>`; return; }
    d.id = essayId(d);
    stampCourse(d, '#es-import-track', '#es-import-subject');
    try { await ctx.Backend.publishEssayPaper(d); if (typeof Essay !== 'undefined') Essay.bustPapers();
      out.innerHTML = `<p class="good">✓ Published “${ctx.esc(d.paperLabel || d.id)}”.</p>`; await refreshEssayPublished(document.getElementById('view'));
    } catch (e) { out.innerHTML = `<p class="bad">${ctx.esc(e.message || e)}</p>`; }
  }


  /* ================================================================
     OSCE IMPORTER — publish spoken stations (ogr-osce-v1)
     ================================================================ */

  function validateOsce(d) {
    const e = [];
    if (!d || typeof d !== 'object') return ['File is not a JSON object.'];
    if (!d.topic) e.push('Missing "topic".');
    if (!d.scenario) e.push('Missing "scenario".');
    if (!Array.isArray(d.questions) || !d.questions.length) e.push('Missing "questions" array.');
    let marks = 0;
    (d.questions || []).forEach((q, i) => {
      if (!q.prompt) e.push(`Question ${i + 1}: missing "prompt".`);
      if (!Array.isArray(q.marking_points) || !q.marking_points.length) e.push(`Question ${i + 1}: no "marking_points".`);
      if (!(Number(q.marks) > 0)) e.push(`Question ${i + 1}: "marks" must be a positive number.`);
      marks += Number(q.marks) || 0;
    });
    if (d.total_marks && marks && Math.abs(marks - d.total_marks) > 0.01)
      e.push(`The question marks add up to ${marks}, but "total_marks" says ${d.total_marks}.`);
    return e;
  }
  /* A STATION'S ID, AND WHY IT CARRIES ITS EDITION (v144).

     Until v144 the id was 'osce-' + the topic, and publishing is an
     upsert on id. Editions require a re-made station to carry the SAME
     topic as the one it replaces — that is how the bank knows it
     supersedes it — so the second edition got the first edition's id
     and OVERWROTE it. Not archived: gone, and any past attempt pointing
     at that id would have shown the new questions in place of the ones
     the candidate actually answered. OSCE editions never worked; t136
     checked the grouping and never imported two stations of one topic.

     So an edition after the first carries it in the id. `--` because a
     slug can never contain one (runs collapse to a single hyphen), so a
     station whose topic happens to end "e2" cannot collide with this. A
     first edition keeps the plain id, so every station published before
     v144 keeps the id its attempts already point at. */
  const osceId = (d, ed) => 'osce-' + slug(d.topic || d.source_file || 'station')
    + ((Number(ed) || 1) > 1 ? '--e' + Number(ed) : '');

  /* UPDATE, OR ADD BESIDE. Same topic AND same edition as something
     already published is a correction to that station: reuse its id, so
     the upsert edits it in place. Anything else is a new row. Looking
     the row up rather than recomputing its id is what keeps stations
     imported between v136 and v144 — edition 2 under the OLD id scheme
     — updatable instead of duplicated by their next correction. */
  function resolveOsceId(d, published) {
    const key = Course.stationKey(d), ed = Course.editionOf(d);
    const same = (published || []).find(p => Course.stationKey(p) === key && Course.editionOf(p) === ed);
    return same ? same.id : osceId(d, ed);
  }

  /* Tags, then edition, then identity — IN THAT ORDER. The id depends on
     the edition, and v136's importers stamped the edition only after the
     id had been fixed. Where nothing names an edition the database
     defaults the row to 2, so that is written down here explicitly: an id
     computed for edition 1 and a row stored as edition 2 would disagree
     about which station this is. */
  async function osceIdentity(d) {
    stampCourse(d, '#os-import-track', '#os-import-subject', '#os-import-edition');
    if (!d.edition) d.edition = 2;
    const published = (await ctx.Backend.getOsceStations().catch(() => [])) || [];
    d.id = resolveOsceId(d, published);
    return d;
  }

  /* ---- collections: the bins a station is filed into ----
     The list lives in app_config so it can be changed without a deploy;
     config.js only supplies the ones a fresh deployment starts with. */
  let _osceColls = null;
  async function osceCollections(force) {
    if (_osceColls && !force) return _osceColls;
    let saved = null;
    try { saved = await ctx.Backend.getOsceCollections(); } catch {}
    _osceColls = (saved && saved.length) ? saved : (ctx.cfg.osce?.collections || []).slice();
    return _osceColls;
  }
  async function saveOsceCollections(list) {
    await ctx.Backend.saveOsceCollections(list);
    _osceColls = list;
    if (typeof OSCE !== 'undefined') { OSCE.bustCollections?.(); OSCE.bustStations(); }
    return list;
  }
  const collSlug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32);

  async function renderOsceSection(view) {
    const { esc } = ctx;
    view.innerHTML = `
      <section class="page">
        ${backLink}
        <header data-animate>
          <p class="kicker">DEVELOPER · OSCE IMPORTER</p>
          <h1 class="page-title">OSCE stations</h1>
          <p class="muted">Spoken stations in <code>ogr-osce-v1</code> JSON — a scenario, questions, marks and the
            marking points behind each. Published stations appear in the <strong>OSCE</strong> tab and in the exam
            simulator. Source folder: <code>${esc(ctx.cfg.drive.osceFolderId || '(set drive.osceFolderId)')}</code>.</p>
        </header>
        <div class="card" data-animate>
          <h3 class="card-title">🗂 Collections</h3>
          <p class="muted">The bins a station can be filed into. They appear as filters at the top of the station bank,
            in the editor, and when a station is imported. Renaming one keeps everything filed in it; removing one
            leaves its stations unfiled rather than deleting them.</p>
          <div id="os-colls"></div>
          <div class="dev-inline" style="margin-top:12px">
            <label class="wl-f"><span>Add a collection</span>
              <input type="text" id="os-coll-new" placeholder="e.g. Kandy OSCE" maxlength="40"></label>
            <button class="btn btn-ghost" id="os-coll-add" style="align-self:end">＋ Add</button>
          </div>
          <span class="dev-status" id="os-coll-msg"></span>

          <details class="dev-collapse" style="margin-top:16px">
            <summary><span class="card-title">Move stations in bulk</span><span class="dc-caret">▸</span></summary>
            <p class="muted">Use this once to file the stations that were published before collections existed — pick
              <em>Unfiled</em> as the source and <em>Common bank</em> as the destination.</p>
            <div class="dev-inline">
              <label class="wl-f"><span>Move from</span><select class="sel" id="os-move-from"></select></label>
              <label class="wl-f"><span>Into</span><select class="sel" id="os-move-to"></select></label>
              <button class="btn btn-gold" id="os-move-go" style="align-self:end">Move them</button>
            </div>
            <span class="dev-status" id="os-move-msg"></span>
          </details>
        </div>

        <div class="card" data-animate>
          <h3 class="card-title">📄 Station-writing instructions</h3>
          <p class="muted">The markdown everyone downloads from the <strong>Created OSCE</strong> bank and hands to
            Claude along with their PDF or past paper. Changing it here changes what they get — there is one copy,
            not eight forwarded ones drifting apart. Saving stamps the date, which is shown beside the download
            button so somebody who took a copy last month can see that it moved.</p>
          <textarea id="os-guide" class="dev-json" rows="18" spellcheck="false"
            placeholder="Loading the instructions…"></textarea>
          <div class="dev-inline" style="margin-top:10px">
            <button class="btn btn-gold" id="os-guide-save">💾 Publish these instructions</button>
            <button class="btn btn-ghost" id="os-guide-reset" title="Back to the copy shipped in docs/osce-json-guide.md">↺ Shipped version</button>
            <button class="btn btn-ghost" id="os-guide-dl">⬇ Download</button>
            <span class="dev-status" id="os-guide-msg"></span>
          </div>
        </div>

        <div class="card" data-animate>
          <h3 class="card-title">🗺 Exam blueprint</h3>
          <p class="muted">The thirteen modules the OSCE samples from, and the topics beneath each. The exam is nine
            stations, so there are deliberately more topics here than can appear on any one day — this is a sampling
            frame, not a checklist. The simulator builds a circuit that spans as many modules as it can, and the
            coverage map in the OSCE tab is drawn from this.</p>
          <div id="os-bp"></div>
          <div class="dev-inline" style="margin-top:12px">
            <label class="wl-f"><span>Add a module</span>
              <input type="text" id="os-bp-newmod" placeholder="e.g. Neonatology" maxlength="60"></label>
            <button class="btn btn-ghost" id="os-bp-addmod" style="align-self:end">＋ Add module</button>
            <button class="btn btn-gold" id="os-bp-save" style="align-self:end">💾 Save blueprint</button>
            <button class="btn btn-ghost" id="os-bp-reset" style="align-self:end" title="Back to the shipped blueprint">↺ Defaults</button>
          </div>
          <span class="dev-status" id="os-bp-msg"></span>
        </div>

        <div class="card" data-animate>
          <h3 class="card-title">🏷 Tag the stations</h3>
          <p class="muted">Every station needs a module and a topic before the simulator can balance a circuit around
            it. The rules run first — they read the station's title, scenario and prompts against the synonyms in the
            blueprint above, and a rule you can read is a rule you can correct. Only what the rules could not place
            confidently is sent to a model, and nothing overwrites a tag you set by hand.</p>
          <label class="dev-up-flag" style="margin:10px 0">
            <label class="dev-flag"><input type="checkbox" id="os-tag-new" checked><span></span></label>
            <span><strong>Only stations that have no tag yet</strong>
              <span class="tiny muted">— on by default. Importing ten new stations should cost ten decisions, not
              two hundred: with this ticked, everything already tagged is left completely alone and is not even
              read. Untick it only after changing the blueprint itself, when the whole bank genuinely does need
              re-matching.</span></span>
          </label>
          <div class="dev-inline">
            <button class="btn btn-gold" id="os-tag-run">Match with rules</button>
            <button class="btn btn-ghost" id="os-tag-ai" disabled>Ask AI about the leftovers</button>
            <button class="btn btn-primary" id="os-tag-save" disabled>Save the tags</button>
            <span class="dev-status" id="os-tag-msg"></span>
          </div>
          <div id="os-tag-out"></div>
        </div>

        <div class="dev-toolbar" data-animate>
          <button class="btn btn-gold" id="os-scan">Scan Drive for OSCE stations</button>
          <label class="wl-f" style="max-width:220px"><span>Import into</span>
            <select class="sel" id="os-import-coll"></select></label>
          ${/* WHICH COURSE, asked only when there is more than one. With a
                single course open the answer is forced and the control is
                one more thing to get wrong — contentTags() fills it in
                from the editor's own course either way. */''}
          <label class="wl-f" style="max-width:260px" id="os-track-wrap" hidden><span>Course</span>
            <select class="sel" id="os-import-track"></select></label>
          <label class="wl-f" style="max-width:260px" id="os-subject-wrap" hidden><span>Subject</span>
            <select class="sel" id="os-import-subject"></select></label>
          ${editionField('os-import-edition')}
          <span class="dev-status" id="os-status"></span>
        </div>
        <div id="os-list" data-animate></div>
        <div id="os-editor"></div>
        <div class="card" data-animate>
          <details class="dev-collapse" open>
            <summary><span class="card-title">Published stations (<span id="os-pub-count">…</span>) — click <em>edit</em> to change a scheme</span><span class="dc-caret">▸</span></summary>
            <div id="os-published"></div>
          </details>
        </div>
        <div class="card" data-animate>
          <details class="dev-collapse">
            <summary><span class="card-title">Paste a station manually</span><span class="dc-caret">▸</span></summary>
            <textarea id="os-paste" class="dev-textarea" placeholder='{ "topic": "HELLP Syndrome", "scenario": "…", "questions": [ … ] }'></textarea>
            <button class="btn btn-primary" id="os-paste-btn" style="margin-top:12px">Validate &amp; publish</button>
            <div id="os-paste-result"></div>
          </details>
        </div>
      </section>`;
    view.querySelector('#os-scan').addEventListener('click', scanOsce);
    view.querySelector('#os-paste-btn').addEventListener('click', pasteOsce);
    await wireOsceCollections(view);
    await wireGuide(view);
    await wireBlueprint(view);
    wireTagger(view);
    await fillCoursePicker(view, '#os-track-wrap', '#os-import-track');
    await fillSubjectPicker(view, '#os-subject-wrap', '#os-import-subject', '#os-import-track');
    await refreshOscePublished(view);
  }

  /* Fill — and reveal — a "Course" picker on an importer's toolbar.
     Hidden while there is only one course, because then it is not a
     question: contentTags() in backend.js stamps the editor's own course
     on everything they publish, so the control only earns its space once
     there is a second answer.

     EVERY COURSE, NOT THE OPEN ONES — v130, and the bug is worth keeping
     written down because the line that caused it looked obviously right.
     This used to offer Course.live(), the courses a CANDIDATE may choose.
     But the course admin page promises the opposite in as many words: "A
     course can be built and filled long before it is opened — until Open
     is ticked nobody can choose it and nothing tagged to it reaches
     anybody." FILLING IS EXACTLY WHAT THIS PICKER IS FOR, so hiding a
     course until it opens made that promise impossible to keep: a new
     course could not be selected, the picker stayed hidden because one
     live course is not a choice, and contentTags() then quietly stamped
     the EDITOR'S OWN course on the import. The content went somewhere
     real and plausible and wrong, with nothing thrown.

     This is the editor's console. It shows what exists. */
  async function fillCoursePicker(view, wrapSel, selSel) {
    const wrap = view.querySelector(wrapSel), sel = view.querySelector(selSel);
    if (!wrap || !sel || typeof Course === 'undefined') return;
    try { await Course.load(); } catch { return; }
    const all = Course.all();
    if (all.length < 2) return;
    const mine = Course.currentId();
    /* Said on the option itself. Filing into a course nobody can reach yet
       is the normal way to build one, but it should never be a surprise. */
    sel.innerHTML = all.map(t =>
      `<option value="${ctx.esc(t.id)}"${t.id === mine ? ' selected' : ''}>${ctx.esc(t.short)}${t.isLive ? '' : ' — being built'}</option>`).join('');
    wrap.hidden = false;
  }

  /** What the toolbar's course picker says, or nothing if it is not shown. */
  function pickedCourse(selSel) {
    const sel = document.querySelector(selSel);
    return (sel && !sel.closest('[hidden]')) ? (sel.value || '') : '';
  }

  /* WHICH SUBJECT, for a course that has more than one.
     A one-speciality course answers this by itself — every Part 2 O&G
     paper is about O&G, and contentTags() fills it in. A final MBBS course
     cannot: its bank holds obstetrics, medicine, surgery and the rest, and
     nothing in the FILE says which. So it is asked here, at the only
     moment somebody knows the answer.
     Without it a paper reaches the database with subject = null, which
     `fitsSubject` reads as unfiled and therefore shows under every
     subject — the right default for a tag somebody forgot, and no use at
     all as a way of separating five subjects. */
  async function fillSubjectPicker(view, wrapSel, selSel, courseSel) {
    const wrap = view.querySelector(wrapSel), sel = view.querySelector(selSel);
    if (!wrap || !sel || typeof Course === 'undefined') return;
    const draw = async () => {
      try { await Course.load(); } catch { return; }
      const id = pickedCourse(courseSel) || Course.currentId();
      const subs = (Course.byId(id)?.subjects || []);
      if (subs.length < 2) { wrap.hidden = true; sel.innerHTML = ''; return; }
      const keep = sel.value;
      sel.innerHTML = `<option value="">— choose a subject —</option>` + subs.map(x =>
        `<option value="${ctx.esc(x)}"${x === keep ? ' selected' : ''}>${ctx.esc(Course.subjectName(x))}</option>`).join('');
      wrap.hidden = false;
    };
    await draw();
    /* The subjects belong to the course, so changing the course has to
       redraw them — otherwise you file an MBBS paper under a Part 2
       subject that no longer exists on the list. */
    view.querySelector(courseSel)?.addEventListener('change', draw);
  }
  /* One place that writes both tags onto a record, because four importers
     each doing it by hand is four chances to forget one — and a forgotten
     tag does not throw, it quietly files the content nowhere. */
  function stampCourse(rec, courseSel, subjectSel, editionSel) {
    const tk = pickedCourse(courseSel); if (tk && !rec.tracks) rec.tracks = [tk];
    const sj = pickedSubject(subjectSel); if (sj && !rec.subject) rec.subject = sj;
    /* WHICH GENERATION. The database defaults a new row to the second
       edition, so this only has to speak when the editor says otherwise
       — importing a correction to a first-edition paper, say. */
    if (editionSel && !rec.edition) {
      const el = document.querySelector(editionSel);
      const n = el ? Number(el.value) : 0;
      if (n >= 1) rec.edition = n;
    }
    return rec;
  }
  /** The edition control, shown on every importer that has editions. */
  const editionField = id => `<label class="wl-f" style="max-width:150px"><span>Edition</span>
      <input type="number" min="1" step="1" class="sel" id="${id}" value="2"
        title="New content is the 2nd edition. Set 1 only to add to the original bank."></label>`;
  /** What the toolbar's subject picker says, or nothing if it is not shown. */
  function pickedSubject(selSel) {
    const sel = document.querySelector(selSel);
    return (sel && !sel.closest('[hidden]') && !sel.hidden) ? (sel.value || '') : '';
  }

  /* ---- the station-writing instructions ----
     Editing is here and downloading is in the bank, but there is only one
     document: created.js owns it, and this is a text box over the top. The
     Shipped version button re-reads docs/ rather than re-typing a default
     into this file — two copies of a 13 KB document is how they drift. */
  async function wireGuide(view) {
    const ta = view.querySelector('#os-guide'), msg = view.querySelector('#os-guide-msg');
    if (!ta || typeof Created === 'undefined') return;
    const say = (t, cls) => { if (msg) { msg.textContent = t; msg.className = 'dev-status ' + (cls || ''); } };

    try {
      const g = await Created.guide(true);
      ta.value = g.md;
      say(g.source === 'saved'
        ? 'Published version' + (g.updated_at ? ' — saved ' + new Date(g.updated_at).toLocaleString() : '')
        : 'Nobody has edited these yet — this is the copy shipped in docs/.', 'muted');
    } catch (e) { say(e.message || String(e), 'bad'); }

    view.querySelector('#os-guide-save').addEventListener('click', async e => {
      if (!ta.value.trim()) { say('Empty — that would leave everyone with nothing to download.', 'bad'); return; }
      e.target.disabled = true; say('Publishing…', 'muted');
      try {
        const g = await Created.saveGuide(ta.value, ctx.cfg.developer?.email || '');
        say('✓ Published — this is what the Created OSCE bank now hands out (' +
          new Date(g.updated_at).toLocaleString() + ').', 'good');
      } catch (err) { say(err.message || String(err), 'bad'); }
      finally { e.target.disabled = false; }
    });

    view.querySelector('#os-guide-reset').addEventListener('click', async () => {
      say('Reading the shipped copy…', 'muted');
      try { ta.value = await Created.shipped();
        say('This is the shipped copy. Nothing is published until you press Publish.', 'muted');
      } catch (err) { say(err.message || String(err), 'bad'); }
    });

    view.querySelector('#os-guide-dl').addEventListener('click', () => Created.download(ta.value));
  }

  /* ================================================================
     THE BLUEPRINT EDITOR

     Modules and topics, editable in place. Synonyms are exposed because
     they are the whole reason the tagger can be deterministic: adding
     "twin peak sign" to the Twins topic is a better fix than asking a
     model to guess again.
     ================================================================ */

  let bpDraft = null;

  async function wireBlueprint(view) {
    const { esc } = ctx;
    const host = view.querySelector('#os-bp');
    const msg = view.querySelector('#os-bp-msg');
    if (!host) return;
    bpDraft = JSON.parse(JSON.stringify(await OsceBlueprint.get(true)));

    const paint = () => {
      host.innerHTML = bpDraft.map((m, mi) => `
        <details class="dev-collapse os-bp-mod" data-mi="${mi}">
          <summary>
            <span class="card-title">${esc(m.name)} <span class="tiny muted">${(m.topics || []).length} topics</span></span>
            <span class="dc-caret">▸</span>
          </summary>
          <div class="dev-inline" style="margin:8px 0 12px">
            <label class="wl-f"><span>Module name</span>
              <input type="text" data-bp="modname" value="${esc(m.name)}" maxlength="60"></label>
            <button class="btn btn-ghost btn-sm" data-bp="delmod" style="align-self:end">Remove module</button>
          </div>
          <table class="st-fx-pdf os-bp-table"><tbody>
            ${(m.topics || []).map((t, ti) => `
              <tr data-ti="${ti}">
                <td><input type="text" data-bp="topname" value="${esc(t.name)}" maxlength="90"></td>
                <td><input type="text" data-bp="topsyn" value="${esc((t.syn || []).join(', '))}"
                      placeholder="other words a station might use, comma separated"></td>
                <td><button class="btn btn-ghost btn-sm" data-bp="deltop">✕</button></td>
              </tr>`).join('')}
          </tbody></table>
          <div class="dev-inline" style="margin-top:10px">
            <label class="wl-f"><span>Add a topic</span>
              <input type="text" data-bp="newtop" placeholder="e.g. Cord prolapse" maxlength="90"></label>
            <button class="btn btn-ghost btn-sm" data-bp="addtop" style="align-self:end">＋ Add topic</button>
          </div>
        </details>`).join('');
    };
    paint();

    const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
      || 't' + Math.random().toString(36).slice(2, 7);

    host.addEventListener('input', e => {
      const what = e.target.dataset.bp;
      const mod = bpDraft[Number(e.target.closest('[data-mi]').dataset.mi)];
      if (what === 'modname') mod.name = e.target.value;
      if (what === 'topname') mod.topics[Number(e.target.closest('[data-ti]').dataset.ti)].name = e.target.value;
      if (what === 'topsyn') mod.topics[Number(e.target.closest('[data-ti]').dataset.ti)].syn =
        e.target.value.split(',').map(s => s.trim()).filter(Boolean);
    });
    host.addEventListener('click', e => {
      const b = e.target.closest('[data-bp]'); if (!b) return;
      const what = b.dataset.bp;
      const wrap = b.closest('[data-mi]'); if (!wrap) return;
      const mi = Number(wrap.dataset.mi);
      if (what === 'delmod') {
        if (!confirm(`Remove the module “${bpDraft[mi].name}” and its topics? Stations already tagged to it keep their tag until they are re-tagged.`)) return;
        bpDraft.splice(mi, 1); paint();
      }
      if (what === 'deltop') {
        const ti = Number(b.closest('[data-ti]').dataset.ti);
        bpDraft[mi].topics.splice(ti, 1); paint();
        wrap.setAttribute('open', '');
      }
      if (what === 'addtop') {
        const inp = wrap.querySelector('[data-bp="newtop"]');
        const name = inp.value.trim(); if (!name) return;
        bpDraft[mi].topics.push({ id: slug(name), name, syn: [] });
        paint();
        host.querySelector(`[data-mi="${mi}"]`)?.setAttribute('open', '');
      }
    });

    view.querySelector('#os-bp-addmod').addEventListener('click', () => {
      const inp = view.querySelector('#os-bp-newmod');
      const name = inp.value.trim(); if (!name) return;
      bpDraft.push({ id: slug(name), name, topics: [] });
      inp.value = ''; paint();
    });
    view.querySelector('#os-bp-reset').addEventListener('click', () => {
      if (!confirm('Discard your blueprint and go back to the one that ships with AUREUM?')) return;
      bpDraft = OsceBlueprint.shipped(); paint();
      msg.innerHTML = '<span class="muted">Defaults loaded — press Save to keep them.</span>';
    });
    view.querySelector('#os-bp-save').addEventListener('click', async e => {
      e.target.disabled = true;
      try {
        const clean = bpDraft.filter(m => m.name.trim()).map(m => ({
          id: m.id, name: m.name.trim(),
          topics: (m.topics || []).filter(t => t.name.trim())
            .map(t => ({ id: t.id, name: t.name.trim(), syn: t.syn || [] }))
        }));
        await OsceBlueprint.save(clean);
        bpDraft = JSON.parse(JSON.stringify(clean));
        if (typeof Cache !== 'undefined') Cache.bust('osce-stations');
        msg.innerHTML = `<span class="good">✓ Saved — ${clean.length} modules, ${
          clean.reduce((n, m) => n + m.topics.length, 0)} topics.</span>`;
      } catch (err) { msg.innerHTML = `<span class="bad">${esc(err.message || err)}</span>`; }
      e.target.disabled = false;
    });
  }

  /* ================================================================
     THE TAGGER

     Rules first, model second, hand always. The three piles are shown
     separately because they need different attention: "confident" wants
     a glance, "unsure" wants a decision, "no match" wants either a
     synonym adding to the blueprint or a model's opinion.
     ================================================================ */

  let tagRows = [];

  function wireTagger(view) {
    const { esc } = ctx;
    const out = view.querySelector('#os-tag-out');
    const msg = view.querySelector('#os-tag-msg');
    const aiBtn = view.querySelector('#os-tag-ai');
    const saveBtn = view.querySelector('#os-tag-save');
    if (!out) return;

    const modules = () => bpDraft || [];
    const optionsFor = (mid, tid) => modules().map(m => `
      <optgroup label="${esc(m.name)}">
        ${(m.topics || []).map(t => `<option value="${esc(m.id)}/${esc(t.id)}" ${
          m.id === mid && t.id === tid ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
      </optgroup>`).join('');

    const paint = () => {
      if (!tagRows.length) { out.innerHTML = ''; return; }
      const pile = k => tagRows.filter(r => r.pile === k);
      const block = (k, title, note) => {
        const rows = pile(k);
        if (!rows.length) return '';
        return `<details class="dev-collapse" ${k === 'unsure' || k === 'none' ? 'open' : ''} style="margin-top:12px">
          <summary><span class="card-title">${title} (${rows.length})</span><span class="dc-caret">▸</span></summary>
          <p class="muted tiny">${note}</p>
          <table class="st-fx-pdf os-tag-table"><tbody>
            ${rows.map(r => `<tr data-tid="${esc(r.id)}">
              <td><strong>${esc(r.topic || r.id)}</strong>
                <span class="tiny muted">${esc(r.collection || 'unfiled')}${
                  r.why?.length ? ` · matched on “${esc(r.why.join('”, “'))}”` : ''}${
                  r.by === 'ai' ? ' · from the model' : ''}${
                  r.locked ? ' · set by hand' : ''}</span></td>
              <td><select class="sel" data-tagsel>
                    <option value="">— leave untagged —</option>
                    ${optionsFor(r.module, r.topicId)}
                  </select></td>
            </tr>`).join('')}
          </tbody></table>
        </details>`;
      };
      out.innerHTML =
        block('hand', 'Already tagged by hand', 'These are not touched by the rules or the model. Change one here if it is wrong.') +
        block('sure', 'Matched confidently', 'The rules found one clear topic. Worth a glance, rarely worth a change.') +
        block('unsure', 'Needs a decision', 'More than one topic fitted, or the evidence was thin. Pick the right one, or ask the model below.') +
        block('none', 'No match at all', 'Nothing in the blueprint matched. Either add a synonym to the blueprint above — the better fix, because it will match every future station too — or ask the model.');
      out.querySelectorAll('[data-tagsel]').forEach(sel => sel.addEventListener('change', () => {
        const id = sel.closest('[data-tid]').dataset.tid;
        const row = tagRows.find(r => r.id === id); if (!row) return;
        const [m, t] = String(sel.value).split('/');
        row.module = m || null; row.topicId = t || null; row.by = 'hand'; row.changed = true;
      }));
      saveBtn.disabled = false;
      aiBtn.disabled = !pile('unsure').length && !pile('none').length;
    };

    view.querySelector('#os-tag-run').addEventListener('click', async e => {
      e.target.disabled = true; msg.textContent = 'Reading the stations…';
      try {
        /* The rules need the SCENARIO and the prompts, which the card does
           not carry — so the full stations are pulled once, here, rather
           than on every visit to the bank. */
        const all = await ctx.Backend.getOsceStations();
        /* The blueprint tag travels on the CARD, so "which of these are new"
           is answered without fetching a single station. That is the whole
           saving: the expensive full read then runs over ten stations
           instead of two hundred, and — more importantly — the save that
           follows rewrites ten tags instead of overwriting every tag in the
           bank with a fresh rule match. */
        const newOnly = !!view.querySelector('#os-tag-new')?.checked;
        const cards = newOnly ? all.filter(c => !c.bp || !c.bp.module) : all;
        const skipped = all.length - cards.length;
        if (!cards.length) {
          msg.innerHTML = `<span class="good">Every one of the ${all.length} stations already carries a tag —
            nothing new to match. Untick the box above to re-match the whole bank.</span>`;
          tagRows = []; paint(); e.target.disabled = false; return;
        }
        const full = [];
        for (const c of cards) {
          msg.textContent = `Reading the stations… ${full.length + 1} of ${cards.length}`;
          try { full.push(await ctx.Backend.getOsceStation(c.id)); }
          catch { full.push(c); }
        }
        const mods = modules();
        tagRows = full.map(st => {
          const existing = OsceBlueprint.tagOf(st);
          if (existing && existing.by === 'hand') {
            return { id: st.id, topic: st.topic, collection: st.collection, pile: 'hand', locked: true,
              module: existing.module, topicId: existing.topic, by: 'hand' };
          }
          const s = OsceBlueprint.suggest(st, mods);
          const pile = !s.tag ? 'none' : s.confident ? 'sure' : 'unsure';
          return { id: st.id, topic: st.topic, collection: st.collection, pile,
            module: s.tag?.module || null, topicId: s.tag?.topic || null,
            why: s.why || [], by: s.tag ? 'rule' : null, changed: !!s.tag,
            hay: OsceBlueprint.hayOf(st).slice(0, 600) };
        });
        const n = k => tagRows.filter(r => r.pile === k).length;
        msg.innerHTML = `<span class="good">${n('sure')} confident · ${n('unsure')} need a decision · ${n('none')} no match · ${n('hand')} left alone${
          skipped ? ` · <b>${skipped} already tagged and untouched</b>` : ''}.</span>`;
        paint();
      } catch (err) { msg.innerHTML = `<span class="bad">${esc(err.message || err)}</span>`; }
      e.target.disabled = false;
    });

    aiBtn.addEventListener('click', async e => {
      e.target.disabled = true;
      const todo = tagRows.filter(r => r.pile === 'unsure' || r.pile === 'none');
      const mods = modules();
      const menu = mods.map(m => `${m.id}: ${m.name} [${(m.topics || []).map(t => `${t.id}=${t.name}`).join('; ')}]`).join('\n');
      let done = 0;
      try {
        const token = await ctx.Backend.getAccessToken();
        for (let i = 0; i < todo.length; i += 12) {
          const batch = todo.slice(i, i + 12);
          msg.textContent = `Asking the model… ${done} of ${todo.length}`;
          const res = await fetch(ctx.cfg.ai.apiBase, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
            body: JSON.stringify({ action: 'oscetag', modules: menu,
              stations: batch.map(r => ({ id: r.id, topic: r.topic, text: r.hay })) })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || `The tagger failed (HTTP ${res.status}).`);
          for (const got of (data.tags || [])) {
            const row = tagRows.find(r => r.id === got.id);
            if (!row || row.locked) continue;
            const m = mods.find(x => x.id === got.module);
            const t = (m?.topics || []).find(x => x.id === got.topic);
            if (!m || !t) continue;                    // a module it invented is not a module
            row.module = m.id; row.topicId = t.id; row.by = 'ai'; row.changed = true; row.pile = 'unsure';
            row.why = got.why ? [String(got.why).slice(0, 60)] : [];
          }
          done += batch.length;
        }
        msg.innerHTML = `<span class="good">✓ The model placed ${tagRows.filter(r => r.by === 'ai').length} of ${todo.length}. Check them, then save.</span>`;
        paint();
      } catch (err) { msg.innerHTML = `<span class="bad">${esc(err.message || err)}</span>`; }
      e.target.disabled = false;
    });

    saveBtn.addEventListener('click', async e => {
      e.target.disabled = true; msg.textContent = 'Saving…';
      try {
        const map = {};
        tagRows.forEach(r => {
          if (!r.changed || !r.module || !r.topicId) return;
          map[r.id] = { module: r.module, topic: r.topicId, by: r.by || 'rule', at: Date.now() };
        });
        const n = await ctx.Backend.tagOsceStations(map);
        if (typeof Cache !== 'undefined') Cache.bust('osce-stations');
        if (typeof OSCE !== 'undefined') OSCE.bustStations?.();
        msg.innerHTML = `<span class="good">✓ ${n} stations tagged.</span>`;
        tagRows.forEach(r => { if (map[r.id]) r.changed = false; });
      } catch (err) { msg.innerHTML = `<span class="bad">${esc(err.message || err)}</span>`; }
      e.target.disabled = false;
    });
  }

  async function wireOsceCollections(view) {
    const { esc } = ctx;
    const host = view.querySelector('#os-colls');
    const msg = view.querySelector('#os-coll-msg');
    const counts = {};
    try {
      ((await ctx.Backend.getOsceStations()) || []).forEach(s => {
        const c = s.collection || ''; counts[c] = (counts[c] || 0) + 1;
      });
    } catch {}

    const paint = async () => {
      const list = await osceCollections();
      host.innerHTML = `<div class="os-coll-rows">${list.map((c, i) => `
        <div class="os-coll-row" data-ci="${i}">
          <input type="text" class="os-coll-name" value="${esc(c.label)}" data-ci="${i}" maxlength="40">
          <label class="os-coll-prio" title="Which bank a circuit reaches for first. 5 is drawn before 4, and a lower band is only used when the higher one has nothing left for that module.">
            <span class="tiny muted">Priority</span>
            <select class="sel" data-cprio="${i}">
              ${[5, 4, 3, 2, 1].map(n => `<option value="${n}" ${Number(c.priority ?? (c.id === 'common' ? 1 : 3)) === n ? 'selected' : ''}>${n} / 5</option>`).join('')}
            </select>
          </label>
          <span class="muted tiny">${counts[c.id] || 0} station${(counts[c.id] || 0) === 1 ? '' : 's'} · <code>${esc(c.id)}</code></span>
          <button class="link-btn" data-cmove="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="link-btn" data-cmove="${i}" data-dir="1" ${i === list.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="link-btn qr-danger" data-cdel="${i}">✕</button>
        </div>`).join('')}</div>
        <p class="muted tiny">A circuit draws from the highest priority band that still has a station for the module it
          needs, then drops a band at a time. It never leaves a module out just because its best bank is empty.</p>
        ${counts[''] ? `<p class="muted tiny">${counts['']} station${counts[''] === 1 ? '' : 's'} not filed into any collection yet.</p>` : ''}`;

      const opts = (withAll, withUnfiled) =>
        (withAll ? `<option value="*">Every station</option>` : '') +
        (withUnfiled ? `<option value="">Unfiled (${counts[''] || 0})</option>` : '') +
        list.map(c => `<option value="${esc(c.id)}">${esc(c.label)}${counts[c.id] ? ` (${counts[c.id]})` : ''}</option>`).join('');
      const from = view.querySelector('#os-move-from'), to = view.querySelector('#os-move-to');
      const imp = view.querySelector('#os-import-coll');
      if (from) from.innerHTML = opts(true, true);
      if (to) to.innerHTML = opts(false, true);
      if (imp) {
        const def = ctx.cfg.osce?.defaultCollection || '';
        imp.innerHTML = `<option value="">Unfiled</option>` + list.map(c =>
          `<option value="${esc(c.id)}" ${c.id === def ? 'selected' : ''}>${esc(c.label)}</option>`).join('');
      }

      host.querySelectorAll('.os-coll-name').forEach(el => el.addEventListener('change', async () => {
        const l = await osceCollections(); l[Number(el.dataset.ci)].label = el.value.trim() || l[Number(el.dataset.ci)].id;
        await saveOsceCollections(l); msg.innerHTML = '<span class="good">✓ Saved.</span>'; paint();
      }));
      host.querySelectorAll('[data-cprio]').forEach(el => el.addEventListener('change', async () => {
        const l = await osceCollections();
        l[Number(el.dataset.cprio)].priority = Number(el.value);
        await saveOsceCollections(l);
        msg.innerHTML = '<span class="good">✓ Priority saved — it applies to the next circuit built.</span>';
        if (typeof OSCE !== 'undefined') OSCE.bustCollections?.();
      }));
      host.querySelectorAll('[data-cmove]').forEach(b => b.addEventListener('click', async () => {
        const i = Number(b.dataset.cmove), d = Number(b.dataset.dir);
        const l = await osceCollections();
        if (i + d < 0 || i + d >= l.length) return;
        [l[i], l[i + d]] = [l[i + d], l[i]];
        await saveOsceCollections(l); paint();
      }));
      host.querySelectorAll('[data-cdel]').forEach(b => b.addEventListener('click', async () => {
        const l = await osceCollections(); const c = l[Number(b.dataset.cdel)];
        const n = counts[c.id] || 0;
        if (!confirm(`Remove the "${c.label}" collection?` + (n ? `\n\nIts ${n} station${n === 1 ? '' : 's'} stay in the bank — they simply become unfiled.` : ''))) return;
        l.splice(Number(b.dataset.cdel), 1);
        await saveOsceCollections(l); msg.innerHTML = '<span class="good">✓ Removed.</span>'; paint();
      }));
    };
    await paint();

    view.querySelector('#os-coll-add').addEventListener('click', async () => {
      const input = view.querySelector('#os-coll-new');
      const label = input.value.trim();
      if (!label) return;
      const id = collSlug(label);
      const l = await osceCollections();
      if (!id) { msg.innerHTML = '<span class="bad">Give it a name with some letters in it.</span>'; return; }
      if (l.some(c => c.id === id)) { msg.innerHTML = '<span class="bad">There is already a collection with that name.</span>'; return; }
      l.push({ id, label });
      await saveOsceCollections(l);
      input.value = '';
      msg.innerHTML = `<span class="good">✓ Added “${ctx.esc(label)}”.</span>`;
      await paint();
    });

    view.querySelector('#os-move-go').addEventListener('click', async e => {
      const from = view.querySelector('#os-move-from').value;
      const to = view.querySelector('#os-move-to').value;
      const mm = view.querySelector('#os-move-msg');
      const list = (await ctx.Backend.getOsceStations().catch(() => [])) || [];
      const ids = from === '*' ? null : list.filter(s => (s.collection || '') === from).map(s => s.id);
      const n = from === '*' ? list.length : ids.length;
      if (!n) { mm.innerHTML = '<span class="bad">Nothing is in that collection.</span>'; return; }
      const l = await osceCollections();
      const toName = to ? (l.find(c => c.id === to)?.label || to) : 'Unfiled';
      if (!confirm(`Move ${n} station${n === 1 ? '' : 's'} into “${toName}”?`)) return;
      e.target.disabled = true; mm.textContent = `Moving ${n}…`;
      try {
        const moved = await ctx.Backend.moveOsceStations(ids, to);
        if (typeof OSCE !== 'undefined') OSCE.bustStations();
        mm.innerHTML = `<span class="good">✓ ${moved || n} station${(moved || n) === 1 ? '' : 's'} now in “${ctx.esc(toName)}”.</span>`;
        await wireOsceCollections(view);
      } catch (err) { mm.innerHTML = `<span class="bad">${ctx.esc(err.message || err)}</span>`; }
      e.target.disabled = false;
    });
  }

  /* THE TOPIC LIST, AND ONLY THE TOPIC LIST (v144).

     The second edition of the OSCE bank is written as original stations
     from primary sources, by a separate project, one topic at a time —
     see docs/OSCE-HANDOVER.md. It needs the topics, spelled EXACTLY as
     they are stored: a re-made station supersedes the old one only if
     its topic matches (Course.stationKey), and copying 595 by hand is
     how one gets a stray capital and turns into a duplicate.

     WHAT IS NOT IN IT IS THE POINT. The existing stations were written
     by other people. A topic name is not anybody's work; a scenario, a
     question or a marking point is. The cards this list is drawn from
     CARRY the scenario, so the export is built from named fields — a
     whitelist — and never by serialising a card. A field added to the
     card later cannot leak into this file by accident.

     One row per TOPIC, not per station: that is the unit the project
     writes, and a topic with both editions is one job, already done. */
  function osceTopicRows(list, cname, courses) {
    const cn = id => (courses || []).find(c => c.id === id)?.short || id || '';
    const by = new Map();
    (list || []).forEach(st => {
      const k = Course.stationKey(st); if (!k) return;
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(st);
    });
    return [...by.values()].map(group => {
      const live = group.filter(st => !Course.isArchived(st));
      const top = (live.length ? live : group).slice()
        .sort((a, b) => Course.editionOf(b) - Course.editionOf(a))[0];
      const eds = [...new Set(group.map(st => Course.editionOf(st)))].sort();
      const remade = live.some(st => Course.editionOf(st) >= 2);
      return {
        /* The stored spelling of the OLDEST edition: that is the string
           the new station has to match. */
        topic: String(group.slice().sort((a, b) => Course.editionOf(a) - Course.editionOf(b))[0].topic || '').trim(),
        collection: cname(top.collection || ''),
        course: (top.tracks || []).map(cn).join(' / '),
        subject: top.subject || '',
        editions: eds.join(' + '),
        status: remade ? 're-made' : 'to re-make'
      };
    }).sort((a, b) => (a.status === b.status ? a.topic.localeCompare(b.topic) : a.status === 'to re-make' ? -1 : 1));
  }
  function downloadOsceTopics(list, cname, courses) {
    const rows = osceTopicRows(list, cname, courses);
    const q = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const cols = ['topic', 'collection', 'course', 'subject', 'editions', 'status'];
    const csv = [cols.join(',')].concat(rows.map(r => cols.map(c => q(r[c])).join(','))).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `aureum-osce-topics-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    return csv;
  }

  async function refreshOscePublished(view) {
    const list = (await ctx.Backend.getOsceStations().catch(() => [])) || [];
    const host = view.querySelector('#os-published'); if (!host) return;
    const cnt = view.querySelector('#os-pub-count'); if (cnt) cnt.textContent = list.length;
    const colls = await osceCollections();
    const courses = await moveCourses();
    const cname = id => id ? (colls.find(c => c.id === id)?.label || id) : '—';
    host.innerHTML = list.length ? `<div class="os-topics-bar">
        <button class="btn btn-ghost btn-sm" id="os-topics-csv">⬇ Topic list for the second edition</button>
        <span class="tiny muted">Topic names only — the input for <code>docs/OSCE-HANDOVER.md</code>.
          No scenario, question or marking point leaves AUREUM in it.</span>
      </div><div class="table-scroll"><table class="table">
      <thead><tr><th>Station</th><th>Course</th><th>Collection</th><th>Questions</th><th>Edition</th><th></th></tr></thead>
      <tbody>${list.map(v => `<tr><td>${ctx.esc(v.topic || v.id)}</td>
        <td class="muted">${tagCell(v, courses)}</td>
        <td class="muted">${ctx.esc(cname(v.collection || ''))}</td>
        <td class="muted">${v.q_count != null ? v.q_count : (v.questions || []).length}</td>
        <td class="muted">${edCell(v)}</td>
        <td>${courses.length > 1 ? `<button class="link-btn" data-move="${ctx.esc(v.id)}" data-mv-table="osce_stations" data-mv-refresh="osce">move</button> ` : ''
        }<button class="link-btn" data-edit-osce="${ctx.esc(v.id)}">edit</button>
            <button class="link-btn" data-arch="${ctx.esc(v.id)}" data-arch-table="osce_stations" data-arch-to="${Course.isArchived(v) ? '0' : '1'}">${Course.isArchived(v) ? 'restore' : 'archive'}</button>
            <button class="link-btn qr-danger" data-unpub-osce="${ctx.esc(v.id)}">unpublish</button></td></tr>`).join('')}</tbody>
    </table></div>` : `<p class="muted">No OSCE stations published yet.</p>`;
    host.querySelector('#os-topics-csv')?.addEventListener('click', () =>
      downloadOsceTopics(list, cname, courses));
    /* The published list is CARDS — no questions, so the bank loads in a few
       KB. The editor needs the whole station, so it is fetched here. */
    host.querySelectorAll('[data-edit-osce]').forEach(b => b.addEventListener('click', async () => {
      const eh = view.querySelector('#os-editor');
      eh.innerHTML = '<p class="muted">Loading the station…</p>';
      eh.scrollIntoView({ behavior: 'smooth', block: 'start' });
      let st = null;
      try { st = await ctx.Backend.getOsceStation(b.dataset.editOsce); } catch {}
      if (!st) { eh.innerHTML = '<p class="bad">Could not load that station.</p>'; return; }
      osceEditor(eh, st, await osceCollections(), () => refreshOscePublished(view));
    }));
    /* THE MOVE BUTTON WAS DEAD HERE. v132 put it on all five published
       lists and wired four of them; the OSCE list rendered the button and
       listened for nothing, so it did nothing at all and said nothing
       either. t132 only asserted the button EXISTS, and drove a deck to
       prove a move works — which is exactly the gap a test that checks
       markup instead of behaviour leaves open. */
    host.querySelectorAll('[data-move]').forEach(b => b.addEventListener('click', () =>
      moveRow(view, host, b, list.find(x => x.id === b.dataset.move), courses)));
    wireArchive(view, host, 'osce');
    host.querySelectorAll('[data-unpub-osce]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Unpublish this station?')) return;
      await ctx.Backend.unpublishOsceStation(b.dataset.unpubOsce);
      if (typeof OSCE !== 'undefined') OSCE.bustStations();
      await refreshOscePublished(view);
    }));
  }

  async function scanOsce() {
    const status = document.getElementById('os-status'), list = document.getElementById('os-list');
    status.textContent = 'Scanning…'; list.innerHTML = '';
    let files = [];
    try {
      const base = ctx.cfg.drive.apiBase, fid = ctx.cfg.drive.osceFolderId || ctx.cfg.drive.essayFolderId;
      const res = await fetch(`${base}?action=list&folderId=${encodeURIComponent(fid)}`, { cache: 'no-cache' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      files = data.files || [];
    } catch (e) { status.innerHTML = `<span class="bad">${ctx.esc(e.message || e)}</span>`; return; }

    const published = (await ctx.Backend.getOsceStations().catch(() => [])) || [];
    const have = new Set(published.map(p => p.id));
    const staged = [];
    for (const f of files) {
      let doc = f.paper || f.deck || null;
      if (!doc && f.id) { try { const r = await fetch(`${ctx.cfg.drive.apiBase}?action=file&id=${encodeURIComponent(f.id)}`); doc = await r.json(); } catch { doc = null; } }
      if (doc && Array.isArray(doc.questions) && doc.scenario && validateOsce(doc).length === 0) {
        /* "Already published" means the same topic AND the same edition.
           Keyed on topic alone, a re-made station read as a duplicate of
           the one it replaces and was never offered at all. */
        const pick = Number(document.querySelector('#os-import-edition')?.value) || 2;
        const probe = { ...doc, edition: doc.edition || pick };
        if (!have.has(resolveOsceId(probe, published))) staged.push(doc);
      }
    }
    status.innerHTML = `${files.length} file${files.length !== 1 ? 's' : ''} · <strong>${staged.length} new station${staged.length !== 1 ? 's' : ''}</strong>`;
    if (!staged.length) { list.innerHTML = `<p class="muted">No new OSCE stations found in that folder.</p>`; return; }
    list.innerHTML = staged.map((d, i) => `
      <div class="dev-row card">
        <div class="dev-row-head">
          <div><p class="dev-file">🎙 ${ctx.esc(d.topic)}</p>
            <p class="muted tiny">${d.questions.length} questions · ${d.total_marks || ''} marks · ${d.station_time_min || 15} min</p></div>
          <button class="btn btn-gold btn-sm" data-os-approve="${i}">Publish</button>
        </div><p class="dev-row-msg" data-os-msg="${i}"></p>
      </div>`).join('');
    staged.forEach((d, i) => document.querySelector(`[data-os-approve="${i}"]`).addEventListener('click', async e => {
      const msg = document.querySelector(`[data-os-msg="${i}"]`);
      e.target.disabled = true; msg.textContent = 'Publishing…'; msg.className = 'dev-row-msg muted';
      try {
        // whatever the "Import into" picker says at the moment Publish is
        // pressed — so a scan can be filed row by row into different bins
        d.collection = document.getElementById('os-import-coll')?.value || '';
        /* And which course, if the toolbar is asking. An explicit answer
           always wins; with the control hidden the backend stamps the
           editor's own course. */
        delete d.id;
        await osceIdentity(d);
        await ctx.Backend.publishOsceStation(d);
        if (typeof OSCE !== 'undefined') { OSCE.bustStations(); OSCE.bustCollections?.(); }
        msg.textContent = '✓ Published to the OSCE tab.'; msg.className = 'dev-row-msg good';
        await refreshOscePublished(document.getElementById('view'));
      } catch (err) { msg.textContent = err.message || String(err); msg.className = 'dev-row-msg bad'; e.target.disabled = false; }
    }));
  }

  async function pasteOsce() {
    const ta = document.getElementById('os-paste'), out = document.getElementById('os-paste-result');
    let d; try { d = JSON.parse(ta.value); } catch (e) { out.innerHTML = `<p class="bad">Invalid JSON: ${ctx.esc(e.message)}</p>`; return; }
    const errs = validateOsce(d); if (errs.length) { out.innerHTML = `<p class="bad">${errs.map(ctx.esc).join('<br>')}</p>`; return; }
    if (d.collection == null) d.collection = document.getElementById('os-import-coll')?.value || '';
    /* A file's own "id" is not trusted: the station-writer guide asks for
       one, but an id that collides would overwrite somebody else's
       station, so AUREUM derives it. */
    delete d.id;
    try { await osceIdentity(d); await ctx.Backend.publishOsceStation(d); if (typeof OSCE !== 'undefined') OSCE.bustStations();
      out.innerHTML = `<p class="good">✓ Published “${ctx.esc(d.topic)}”.</p>`;
      await refreshOscePublished(document.getElementById('view'));
    } catch (e) { out.innerHTML = `<p class="bad">${ctx.esc(e.message || e)}</p>`; }
  }

  /* ================================================================
     OSCE EDITOR — change a published station in place

     Everything about a station is editable here: the scenario, the times,
     the pass mark, and every question with its marks and its marking
     points. Points can be added, edited, removed and reordered, and
     questions can be added or deleted outright. The marks total is
     recalculated as you type, because a scheme whose parts do not add up to
     its total marks a candidate wrongly.
     ================================================================ */

  let edit = null;                  // the station being edited, as a working copy
  let editColls = [];               // the bins it can be filed into

  let autoTotal = true;             // does total_marks track the questions?
  function osceEditor(host, station, colls, onSaved) {
    // called as (host, station, onSaved) from the older call sites
    if (typeof colls === 'function') { onSaved = colls; colls = null; }
    edit = JSON.parse(JSON.stringify(station));
    editColls = colls || (ctx.cfg.osce?.collections || []);
    autoTotal = !edit.total_marks || Number(edit.total_marks) === editorSums().marks;
    paintEditor(host, onSaved);
  }

  function editorSums() {
    const qs = edit.questions || [];
    const marks = qs.reduce((n, q) => n + (Number(q.marks) || 0), 0);
    const pts = qs.reduce((n, q) => n + (q.marking_points || []).filter(x => !/^\s*#\s+/.test(String(x || ''))).length, 0);
    return { marks, pts, qs: qs.length };
  }

  function paintEditor(host, onSaved) {
    const { esc } = ctx;
    const sum = editorSums();
    const declared = Number(edit.total_marks) || 0;
    const mismatch = declared && sum.marks !== declared;
    host.innerHTML = `
      <div class="oe" data-animate>
        <div class="oe-head">
          <div>
            <p class="kicker">EDITING</p>
            <h3>${esc(edit.topic || edit.id)}</h3>
          </div>
          <div class="oe-sums ${mismatch ? 'is-bad' : ''}">
            <span><strong>${sum.qs}</strong> questions</span>
            <span><strong>${sum.marks}</strong> marks in the questions</span>
            <span><strong>${sum.pts}</strong> marking points</span>
            ${mismatch ? `<span class="bad">total_marks says ${declared}</span>
              <button class="link-btn" id="oe-fixtotal">set it to ${sum.marks}</button>` : ''}
          </div>
        </div>

        <div class="oe-grid">
          <label class="wl-f"><span>Topic</span><input type="text" data-f="topic" value="${esc(edit.topic || '')}"></label>
          <label class="wl-f"><span>Station time (minutes)</span><input type="number" data-f="station_time_min" value="${edit.station_time_min || 15}" min="1"></label>
          <label class="wl-f"><span>Reading time (minutes)</span><input type="number" data-f="reading_time_min" value="${edit.reading_time_min || 1}" min="0"></label>
          <label class="wl-f"><span>Total marks</span><input type="number" data-f="total_marks" value="${edit.total_marks || sum.marks}" min="1"></label>
          <label class="wl-f"><span>Pass mark (%)</span><input type="number" data-f="pass_mark_percent" value="${edit.pass_mark_percent || 70}" min="1" max="100"></label>
          <label class="wl-f"><span>Pass mark (marks)</span><input type="number" data-f="pass_mark" value="${edit.pass_mark || Math.round((edit.total_marks || sum.marks) * ((edit.pass_mark_percent || 70) / 100))}" min="0"></label>
          <label class="wl-f"><span>Collection</span>
            <select class="sel" data-f="collection">
              <option value="">Unfiled</option>
              ${editColls.map(c => `<option value="${esc(c.id)}" ${c.id === (edit.collection || '') ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
            </select></label>
        </div>
        ${edit.edited_by ? `<p class="muted tiny">Last edited by <strong>${esc(edit.edited_by)}</strong>${
          edit.edited_at ? ' on ' + esc(new Date(edit.edited_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })) : ''}.</p>` : ''}
        <label class="wl-f"><span>Scenario — what the candidate reads before the clock starts</span>
          <textarea class="dev-textarea oe-scenario" data-f="scenario" rows="4">${esc(edit.scenario || '')}</textarea></label>

        <h4 class="oe-h">Questions &amp; marking scheme</h4>
        <div class="oe-qs">
          ${(edit.questions || []).map((q, qi) => `
            <div class="oe-q" data-q="${qi}">
              <div class="oe-q-head">
                <span class="oe-q-n">Q${qi + 1}</span>
                <label class="oe-q-marks">marks
                  <input type="number" data-qf="marks" data-qi="${qi}" value="${q.marks || 0}" min="0" step="0.5"></label>
                <span class="oe-q-pts">${(q.marking_points || []).length} point${(q.marking_points || []).length === 1 ? '' : 's'}</span>
                <span class="oe-q-acts">
                  <button class="link-btn" data-qmove="${qi}" data-dir="-1" ${qi === 0 ? 'disabled' : ''} title="Move up">↑</button>
                  <button class="link-btn" data-qmove="${qi}" data-dir="1" ${qi === (edit.questions.length - 1) ? 'disabled' : ''} title="Move down">↓</button>
                  <button class="link-btn qr-danger" data-qdel="${qi}" title="Delete this question">✕</button>
                </span>
              </div>
              <label class="wl-f"><span>What the examiner asks</span>
                <textarea class="dev-textarea oe-prompt" data-qf="prompt" data-qi="${qi}" rows="2">${esc(q.prompt || '')}</textarea></label>
              <label class="wl-f"><span>Information revealed before this question (optional — results, a new finding)</span>
                <textarea class="dev-textarea oe-reveal" data-qf="reveal_before" data-qi="${qi}" rows="2">${esc(q.reveal_before || '')}</textarea></label>
              <div class="oe-imgs" data-imgs="${qi}">
                <span class="oe-pts-k">Images shown with this question — a CTG, a partogram, a scan</span>
                <div class="oe-img-strip">
                  ${(q.images || []).map((im, ii) => `
                    <figure class="oe-img" data-im="${qi}:${ii}">
                      <img src="${esc(im.url || im.path || '')}" alt="${esc(im.caption || 'Image ' + (ii + 1))}" loading="lazy">
                      <input type="text" class="oe-img-cap" data-cap="${qi}:${ii}" value="${esc(im.caption || '')}"
                        placeholder="Caption (optional) — e.g. CTG on admission" maxlength="120">
                      <div class="oe-img-acts">
                        <button class="link-btn" data-immove="${qi}:${ii}" data-dir="-1" ${ii === 0 ? 'disabled' : ''} title="Move left">←</button>
                        <button class="link-btn" data-immove="${qi}:${ii}" data-dir="1" ${ii === (q.images.length - 1) ? 'disabled' : ''} title="Move right">→</button>
                        <button class="link-btn qr-danger" data-imdel="${qi}:${ii}" title="Remove this image">✕</button>
                      </div>
                    </figure>`).join('')}
                  <label class="oe-img-add">
                    <input type="file" accept="image/*" data-imadd="${qi}" hidden multiple>
                    <span>＋</span><em>Add an image</em>
                  </label>
                </div>
                <p class="dev-row-msg" data-immsg="${qi}"></p>
              </div>

              <span class="oe-pts-k">Marking points — one mark-worthy idea per line</span>
              <div class="oe-pts">
                ${(q.marking_points || []).map((pt, pi) => `
                  <div class="oe-pt">
                    <span class="oe-pt-n">${pi + 1}</span>
                    <textarea class="oe-pt-t" data-pt="${qi}:${pi}" rows="1">${esc(pt)}</textarea>
                    <button class="link-btn" data-ptmove="${qi}:${pi}" data-dir="-1" ${pi === 0 ? 'disabled' : ''}>↑</button>
                    <button class="link-btn" data-ptmove="${qi}:${pi}" data-dir="1" ${pi === (q.marking_points.length - 1) ? 'disabled' : ''}>↓</button>
                    <button class="link-btn qr-danger" data-ptdel="${qi}:${pi}">✕</button>
                  </div>`).join('')}
              </div>
              <button class="btn btn-ghost btn-sm" data-ptadd="${qi}">＋ Add a marking point</button>
            </div>`).join('')}
        </div>
        <button class="btn btn-ghost" id="oe-qadd">＋ Add a question</button>

        <div class="oe-foot">
          <span class="dev-status" id="oe-msg"></span>
          <button class="btn btn-ghost" id="oe-cancel">Cancel</button>
          <button class="btn btn-ghost" id="oe-json">⇩ Export JSON</button>
          <button class="btn btn-gold" id="oe-save">Save to the database</button>
        </div>
      </div>`;

    host.querySelector('#oe-fixtotal')?.addEventListener('click', () => {
      syncTotal(); autoTotal = true;
      const t = host.querySelector('[data-f="total_marks"]'); if (t) t.value = edit.total_marks;
      const pm = host.querySelector('[data-f="pass_mark"]'); if (pm) pm.value = edit.pass_mark;
      refreshSums(host);
    });
    host.querySelector('[data-f="total_marks"]')?.addEventListener('input', () => { autoTotal = false; });

    /* every field writes straight into the working copy */
    host.querySelectorAll('[data-f]').forEach(el => el.addEventListener('input', () => {
      const k = el.dataset.f;
      edit[k] = el.type === 'number' ? (Number(el.value) || 0) : el.value;
      if (k === 'total_marks' || k === 'pass_mark_percent') {
        edit.pass_mark = Math.round((Number(edit.total_marks) || 0) * ((Number(edit.pass_mark_percent) || 70) / 100));
      }
      refreshSums(host);
    }));
    host.querySelectorAll('[data-qf]').forEach(el => el.addEventListener('input', () => {
      const q = edit.questions[Number(el.dataset.qi)]; if (!q) return;
      const before = editorSums().marks;
      q[el.dataset.qf] = el.type === 'number' ? (Number(el.value) || 0) : el.value;
      // a total that was in step with the questions stays in step; one the
      // developer has deliberately set to something else is left alone
      if (el.dataset.qf === 'marks' && Number(edit.total_marks) === before) syncTotal();
      refreshSums(host);
    }));
    host.querySelectorAll('[data-pt]').forEach(el => el.addEventListener('input', () => {
      const [qi, pi] = el.dataset.pt.split(':').map(Number);
      edit.questions[qi].marking_points[pi] = el.value;
    }));

    const redraw = () => paintEditor(host, onSaved);

    /* ---- images on a question ----
       Uploaded the moment they are chosen, so the file is in storage before
       the station is saved and a half-finished edit cannot leave a question
       pointing at nothing. The question keeps the path and the URL only. */
    host.querySelectorAll('[data-imadd]').forEach(inp => inp.addEventListener('change', async e => {
      const qi = Number(inp.dataset.imadd);
      const q = edit.questions[qi]; if (!q) return;
      const files = [...(e.target.files || [])]; e.target.value = '';
      if (!files.length) return;
      const msg = host.querySelector(`[data-immsg="${qi}"]`);
      msg.className = 'dev-row-msg muted';
      let done = 0;
      for (const f of files) {
        msg.textContent = `Uploading ${done + 1} of ${files.length}…`;
        try {
          const small = await shrinkImage(f);
          const up = await ctx.Backend.uploadOsceImage(edit.id, small);
          (q.images = q.images || []).push({ path: up.path, url: up.url, caption: '' });
          done++;
        } catch (err) {
          msg.className = 'dev-row-msg bad';
          msg.textContent = err.message || String(err);
          break;
        }
      }
      const failed = msg.className.includes('bad') ? msg.textContent : '';
      redraw();
      // the redraw replaces the element the message was written into, so it
      // has to be put back on the fresh one
      const after = host.querySelector(`[data-immsg="${qi}"]`);
      if (after) {
        after.className = 'dev-row-msg ' + (failed ? 'bad' : 'good');
        after.textContent = failed || (done ? `✓ ${done} image${done === 1 ? '' : 's'} added.` : '');
      }
    }));
    host.querySelectorAll('[data-cap]').forEach(el => el.addEventListener('input', () => {
      const [qi, ii] = el.dataset.cap.split(':').map(Number);
      edit.questions[qi].images[ii].caption = el.value;
    }));
    host.querySelectorAll('[data-immove]').forEach(b => b.addEventListener('click', () => {
      const [qi, ii] = b.dataset.immove.split(':').map(Number);
      const d = Number(b.dataset.dir), arr = edit.questions[qi].images;
      if (ii + d < 0 || ii + d >= arr.length) return;
      [arr[ii], arr[ii + d]] = [arr[ii + d], arr[ii]]; redraw();
    }));
    host.querySelectorAll('[data-imdel]').forEach(b => b.addEventListener('click', async () => {
      const [qi, ii] = b.dataset.imdel.split(':').map(Number);
      if (!confirm('Remove this image from the question?')) return;
      const [gone] = edit.questions[qi].images.splice(ii, 1);
      redraw();
      // the file itself only goes once the removal is saved-worthy; a failure
      // here leaves an orphan in storage, which is cheaper than a broken station
      try { await ctx.Backend.deleteOsceImage(gone?.path); } catch {}
    }));

    host.querySelectorAll('[data-ptadd]').forEach(b => b.addEventListener('click', () => {
      const q = edit.questions[Number(b.dataset.ptadd)];
      (q.marking_points = q.marking_points || []).push(''); redraw();
    }));
    host.querySelectorAll('[data-ptdel]').forEach(b => b.addEventListener('click', () => {
      const [qi, pi] = b.dataset.ptdel.split(':').map(Number);
      edit.questions[qi].marking_points.splice(pi, 1); redraw();
    }));
    host.querySelectorAll('[data-ptmove]').forEach(b => b.addEventListener('click', () => {
      const [qi, pi] = b.dataset.ptmove.split(':').map(Number);
      const d = Number(b.dataset.dir), arr = edit.questions[qi].marking_points;
      if (pi + d < 0 || pi + d >= arr.length) return;
      [arr[pi], arr[pi + d]] = [arr[pi + d], arr[pi]]; redraw();
    }));
    host.querySelectorAll('[data-qdel]').forEach(b => b.addEventListener('click', () => {
      if (!confirm('Delete this question and its marking points?')) return;
      edit.questions.splice(Number(b.dataset.qdel), 1);
      edit.questions.forEach((q, i) => q.id = i + 1);
      if (autoTotal) syncTotal();
      redraw();
    }));
    host.querySelectorAll('[data-qmove]').forEach(b => b.addEventListener('click', () => {
      const qi = Number(b.dataset.qmove), d = Number(b.dataset.dir);
      if (qi + d < 0 || qi + d >= edit.questions.length) return;
      [edit.questions[qi], edit.questions[qi + d]] = [edit.questions[qi + d], edit.questions[qi]];
      edit.questions.forEach((q, i) => q.id = i + 1);
      redraw();
    }));
    host.querySelector('#oe-qadd').addEventListener('click', () => {
      (edit.questions = edit.questions || []).push({ id: edit.questions.length + 1, prompt: '', marks: 5, marking_points: [''] });
      if (autoTotal) syncTotal();
      redraw();
    });
    host.querySelector('#oe-cancel').addEventListener('click', () => { edit = null; host.innerHTML = ''; onSaved?.(); });
    host.querySelector('#oe-json').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(edit, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = (edit.id || 'osce') + '.json'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    });
    host.querySelector('#oe-save').addEventListener('click', async e => {
      const msg = host.querySelector('#oe-msg');
      // drop empty marking points and empty questions before anything is stored
      edit.questions = (edit.questions || []).filter(q => (q.prompt || '').trim());
      edit.questions.forEach((q, i) => { q.id = i + 1; q.marking_points = (q.marking_points || []).map(x => x.trim()).filter(Boolean); });
      const errs = validateOsce(edit);
      if (errs.length) { msg.innerHTML = `<span class="bad">${errs.map(ctx.esc).join('<br>')}</span>`; return; }
      e.target.disabled = true; msg.textContent = 'Saving…';
      try {
        await ctx.Backend.publishOsceStation(edit);
        if (typeof OSCE !== 'undefined') OSCE.bustStations();
        msg.innerHTML = '<span class="good">✓ Saved — live in the OSCE tab.</span>';
        setTimeout(() => { edit = null; host.innerHTML = ''; onSaved?.(); }, 900);
      } catch (err) { msg.innerHTML = `<span class="bad">${ctx.esc(err.message || err)}</span>`; e.target.disabled = false; }
    });
  }

  /* A phone photograph of a CTG is four thousand pixels wide and several
     megabytes; nothing on screen needs more than about 1600. Line work — a
     partogram, a CTG trace — is where JPEG artefacts actually cost you
     legibility, so a PNG that is already a sensible size is passed through
     untouched rather than re-encoded. */
  function shrinkImage(file, max = 1600) {
    const keepAsIs = /png/i.test(file.type) && file.size < 2 * 1024 * 1024;
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => {
        const im = new Image();
        im.onload = () => {
          if (keepAsIs && Math.max(im.width, im.height) <= max) return resolve(file);
          const scale = Math.min(1, max / Math.max(im.width, im.height));
          const c = document.createElement('canvas');
          c.width = Math.round(im.width * scale); c.height = Math.round(im.height * scale);
          const g = c.getContext('2d');
          g.imageSmoothingQuality = 'high';
          g.drawImage(im, 0, 0, c.width, c.height);
          const type = /png/i.test(file.type) ? 'image/png' : 'image/jpeg';
          c.toBlob(b => b ? resolve(new File([b], file.name.replace(/\.\w+$/, '') + (type === 'image/png' ? '.png' : '.jpg'), { type }))
                          : reject(new Error('Could not process that image.')), type, 0.86);
        };
        im.onerror = () => reject(new Error('That file is not an image the browser can open.'));
        im.src = String(fr.result);
      };
      fr.onerror = () => reject(new Error('Could not read that file.'));
      fr.readAsDataURL(file);
    });
  }

  /** Follow the questions, and keep the pass mark with them. */
  function syncTotal() {
    edit.total_marks = editorSums().marks;
    edit.pass_mark = Math.round(edit.total_marks * ((Number(edit.pass_mark_percent) || 70) / 100));
  }

  function refreshSums(host) {
    const sum = editorSums();
    const declared = Number(edit.total_marks) || 0;
    const el = host.querySelector('.oe-sums'); if (!el) return;
    el.classList.toggle('is-bad', !!(declared && sum.marks !== declared));
    el.innerHTML = `<span><strong>${sum.qs}</strong> questions</span>
      <span><strong>${sum.marks}</strong> marks in the questions</span>
      <span><strong>${sum.pts}</strong> marking points</span>
      ${declared && sum.marks !== declared
        ? `<span class="bad">total_marks says ${declared}</span>
           <button class="link-btn" id="oe-fixtotal">set it to ${sum.marks}</button>` : ''}`;
    el.querySelector('#oe-fixtotal')?.addEventListener('click', () => {
      syncTotal(); autoTotal = true;
      const t = host.querySelector('[data-f="total_marks"]'); if (t) t.value = edit.total_marks;
      const pm = host.querySelector('[data-f="pass_mark"]'); if (pm) pm.value = edit.pass_mark;
      refreshSums(host);
    });
  }

  /* ================================================================
     GROQ — a round trip, not a guess

     Speaks a sentence, then reads that same audio back. If both halves
     work, transcription and the examiner's voice work. If either fails,
     the raw error is printed — which is what was missing when a retired
     model returned 400 into a log nobody was watching.
     ================================================================ */

  async function groqCheck(view, btn) {
    const { esc } = ctx;
    const out = view.querySelector('#groq-out');
    const status = view.querySelector('#groq-status');
    btn.disabled = true; status.textContent = 'Asking Groq…';
    out.innerHTML = '';
    let d = null;
    try {
      const token = await ctx.Backend.getAccessToken();
      const res = await fetch(ctx.cfg.ai.apiBase, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ action: 'groqcheck' })
      });
      d = await res.json();
    } catch (e) { d = { error: e.message || String(e) }; }
    btn.disabled = false; status.textContent = '';

    if (!d || (d.error && !d.models)) {
      out.innerHTML = `<p class="bad">${esc(d?.error || 'No answer from the server.')}</p>`;
      return;
    }
    const row = (k, ok, txt) => `<tr class="${ok ? '' : 'bad'}"><th>${esc(k)}</th><td>${ok ? '✓' : '✗'} ${txt}</td></tr>`;
    /* Groq states what is left of the free tier on every response. Nothing
       here decides which counters matter — whatever it sent is shown, so a
       limit on audio-seconds reads the same as one on requests, and "when
       does it come back?" stops being a guess. */
    const clock = s => {
      const n = parseFloat(s);
      if (!isFinite(n)) return esc(String(s));
      const secs = /ms$/i.test(s) ? n / 1000 : /m(?!s)/i.test(s) ? n * 60 : /h/i.test(s) ? n * 3600 : n;
      return secs < 90 ? `${Math.round(secs)}s` : secs < 5400 ? `${Math.round(secs / 60)} min` : `${(secs / 3600).toFixed(1)} h`;
    };
    const quota = (label, lim) => {
      const keys = Object.keys(lim || {}).filter(k => /^remaining-/.test(k));
      if (!keys.length) return '';
      const cells = keys.map(k => {
        const what = k.replace(/^remaining-/, '');
        const reset = lim[`reset-${what}`];
        return `<li><strong>${esc(lim[k])}</strong> of ${esc(lim[`limit-${what}`] || '?')} ${esc(what)} left${
          reset ? ` · resets in ${clock(reset)}` : ''}</li>`;
      }).join('');
      return `<div class="groq-quota"><span class="tiny muted">${esc(label)}</span><ul class="tiny">${cells}</ul></div>`;
    };
    const quotas = quota('Voice', d.tts?.limits) + quota('Transcription', d.asr?.limits);
    const audio = d.tts?.ok
      ? `<div class="groq-play">
           <audio controls src="data:${esc(d.tts.mime || 'audio/wav')};base64,${d.tts.audio}"></audio>
           <span class="muted tiny">Play it. If that is a real voice and not your browser's, the voice path is live.</span>
         </div>` : '';

    out.innerHTML = `
      <table class="st-fx-pdf groq-table"><tbody>
        ${row('API key', d.key, d.key ? 'set in Cloudflare' : 'GROQ_API_KEY is missing — add it and redeploy')}
        ${row('Models offered', (d.models || []).length > 0, `${(d.models || []).length} on this account`)}
        ${row('Speech model', !!d.tts?.ok, d.tts?.ok
          ? `<code>${esc(d.tts.model)}</code>${d.tts.voice ? ` in the voice <code>${esc(d.tts.voice)}</code>` : ''} — ${d.tts.bytes.toLocaleString('en-US')} bytes of audio`
          : `<code>${esc(d.tts?.model || d.chosen?.tts || 'none found')}</code> — ${esc(d.tts?.error || 'not attempted')}${
              (d.tts?.tried || []).length ? `<br><span class="tiny muted">Voices tried: ${d.tts.tried.map(v => esc(v)).join(', ')}</span>` : ''}`)}
        ${row('Transcription', !!d.asr?.ok, d.asr?.ok
          ? (d.asr.tone
              ? `<code>${esc(d.asr.model)}</code> answered a test tone — the key, the model and the endpoint are alive. There were no words in it to hear, so fix the voice above to test it on real speech.`
              : `<code>${esc(d.asr.model)}</code> heard: “${esc(d.asr.text)}”`)
          : `<code>${esc(d.asr?.model || d.chosen?.asr || 'none found')}</code> — ${esc(d.asr?.error || 'not attempted')}`)}
      </tbody></table>
      ${audio}
      ${quotas ? `<div class="groq-quotas">${quotas}</div>` : ''}
      ${(d.models || []).length ? `<details class="dev-collapse" style="margin-top:12px">
        <summary><span>Everything this account can run (${d.models.length})</span><span class="dc-caret">▸</span></summary>
        <div class="dev-inline" style="margin-top:10px">
          <label class="wl-f"><span>Speech model</span>
            <select class="sel" id="groq-tts">${modelOpts(d.kinds?.tts?.length ? d.kinds.tts : d.models, d.saved?.ttsModel || d.chosen?.tts)}</select></label>
          <label class="wl-f"><span>Transcription model</span>
            <select class="sel" id="groq-asr">${modelOpts(d.kinds?.asr?.length ? d.kinds.asr : d.models, d.saved?.whisperModel || d.chosen?.asr)}</select></label>
          <label class="wl-f"><span>Voice name</span>
            <input type="text" id="groq-voice" list="groq-voices" value="${esc(d.saved?.voiceName || '')}" placeholder="leave blank — AUREUM finds one">
            <datalist id="groq-voices">${(d.voices || []).map(v => `<option value="${esc(v)}"></option>`).join('')}</datalist></label>
          <button class="btn btn-gold" id="groq-save" style="align-self:end">Save</button>
        </div>
        <p class="muted tiny">Pinning a model here overrides discovery. Leave them alone and AUREUM picks for itself
          each time, which is what survives the next decommissioning.
          ${(d.voices || []).length ? `Voices this model takes: ${d.voices.map(v => esc(v)).join(', ')}.` : ''}
          A voice left blank is worked out on the first call and remembered.</p>
        <p class="groq-all muted tiny">${d.models.map(m => esc(m)).join(' · ')}</p>
      </details>` : ''}`;

    out.querySelector('#groq-save')?.addEventListener('click', async e => {
      e.target.disabled = true;
      try {
        await ctx.Backend.saveGroqConfig({
          ttsModel: out.querySelector('#groq-tts').value || '',
          whisperModel: out.querySelector('#groq-asr').value || '',
          voiceName: out.querySelector('#groq-voice').value.trim()
        });
        // the voice layer stood itself down when the dead model failed; a
        // working one should not need a page reload to come back
        if (typeof OSCE !== 'undefined') OSCE.resetGroq?.();
        status.innerHTML = '<span class="good">✓ Saved — used from the next call.</span>';
      } catch (err) { status.innerHTML = `<span class="bad">${esc(err.message || err)}</span>`; }
      e.target.disabled = false;
    });
  }

  /* Every id the server grouped under this kind — and the whole list as a
     fallback, because a family it does not recognise yet must still be
     pickable by hand rather than being invisible. */
  const modelOpts = (ids, chosen) =>
    `<option value="">Let AUREUM choose</option>` +
    (ids || []).map(i =>
      `<option value="${ctx.esc(i)}" ${i === chosen ? 'selected' : ''}>${ctx.esc(i)}</option>`).join('');

  /* ================================================================
     RATES & SETTINGS — the dollar rate and the prepaid top-ups
     ================================================================ */

  async function renderSettingsSection(view) {
    const { esc } = ctx;
    const cfgw = (await ctx.Backend.getWalletConfig().catch(() => ({}))) || {};
    const rate = Number(cfgw.usdRate) > 0 ? Number(cfgw.usdRate) : 340;
    const wcfg = ctx.cfg.wallet || {};
    const ben = Object.assign({ account: '', name: '', bank: '' }, wcfg.beneficiary || {}, cfgw.beneficiary || {});
    const instantOn = (cfgw.instantActivation != null ? cfgw.instantActivation : wcfg.instantActivation) !== false;
    view.innerHTML = `
      <section class="page">
        ${backLink}
        <header data-animate>
          <p class="kicker">DEVELOPER · RATES &amp; SETTINGS</p>
          <h1 class="page-title">Rates &amp; settings</h1>
          <p class="muted">Everything the prepaid system needs from you: what a dollar costs in rupees, what a top-up
            typically is, and which payments to credit.</p>
        </header>

        ${/* THE SWITCHES, FIRST — because the one thing on this page you
              might need at short notice is turning a feature on for an
              evening, and hunting for it under the exchange rate is not
              a thing to be doing while two people wait. */''}
        <div class="card dev-switches" data-animate>
          <h3 class="card-title">⏻ Feature switches</h3>
          <p class="muted">Features that cost something to leave running, and can be turned on only when they are
            wanted. Off means nothing runs — no polling, no subscription, no lookup — not merely a hidden button.</p>
          <div id="st-switches"><p class="muted tiny">Reading the switches…</p></div>
        </div>

        <div class="card" data-animate>
          <h3 class="card-title">💱 Exchange rate</h3>
          <p class="muted">Every AI call is priced by the providers in US dollars. This is the rate used to turn that
            into rupees on a user's balance. Change it whenever the real rate moves — it applies to the whole balance
            calculation immediately, for everyone.</p>
          <div class="dev-inline">
            <label class="wl-f"><span>Sri Lankan rupees per US dollar</span>
              <input type="number" id="st-rate" value="${rate}" min="1" step="0.5"></label>
            <label class="wl-f"><span>Suggested top-up amounts (LKR, comma separated)</span>
              <input type="text" id="st-packs" value="${esc((cfgw.packs || [300, 500, 1000, 2000]).join(', '))}"></label>
          </div>
          <label class="pref-toggle" style="margin-top:12px">
            <span><strong>Enforce the prepaid balance</strong><br><span class="muted tiny">When on, a user whose balance
              reaches zero cannot use the AI features until they top up. You are never gated.</span></span>
            <label class="dev-flag"><input type="checkbox" id="st-enforce" ${cfgw.enforce ? 'checked' : ''}><span></span></label>
          </label>
          <button class="btn btn-gold" id="st-save" style="margin-top:14px">Save</button>
          <span class="dev-status" id="st-msg"></span>
          <p class="muted tiny" style="margin-top:10px">At LKR ${rate}/USD, a typical OSCE marking (~4,500 tokens) costs
            about <strong id="st-eg">—</strong>, and reading a payment slip about <strong id="st-eg2">—</strong>.</p>
        </div>

        <div class="card" data-animate>
          <h3 class="card-title">🏦 Your account &amp; instant top-ups</h3>
          <p class="muted">This is the account users are told to pay into, and the number a slip has to name before it
            credits itself. Banks print the same account with and without its leading zeros —
            <code>${esc(ben.account || '0087612781')}</code> and <code>${esc(String(ben.account || '0087612781').replace(/^0+/, ''))}</code> —
            and both are accepted.</p>
          <div class="dev-inline">
            <label class="wl-f"><span>Account number</span>
              <input type="text" id="st-acct" value="${esc(ben.account || '')}" placeholder="0087612781" inputmode="numeric"></label>
            <label class="wl-f"><span>Account name (optional)</span>
              <input type="text" id="st-acct-name" value="${esc(ben.name || '')}"></label>
            <label class="wl-f"><span>Bank (optional)</span>
              <input type="text" id="st-acct-bank" value="${esc(ben.bank || '')}" placeholder="Bank of Ceylon"></label>
          </div>
          <label class="pref-toggle" style="margin-top:12px">
            <span><strong>Credit a matching slip immediately</strong><br><span class="muted tiny">A slip showing this
              account, an amount, a transfer date and the user's own reference number is credited on upload and marked
              <em>awaiting confirmation</em>. You confirm it against your bank statement when you have time; until then
              it appears at the top of the list below.</span></span>
            <label class="dev-flag"><input type="checkbox" id="st-instant" ${instantOn ? 'checked' : ''}><span></span></label>
          </label>
          <div class="dev-inline" style="margin-top:10px">
            <label class="wl-f"><span>Hours you have to confirm it</span>
              <input type="number" id="st-instant-h" value="${Number(cfgw.instantHours) || 24}" min="1" max="168"></label>
            <label class="wl-f"><span>Largest amount credited without you (LKR)</span>
              <input type="number" id="st-auto-max" value="${Number(cfgw.autoMax) || 5000}" min="0" step="100"></label>
            <label class="wl-f"><span>Most a user can auto-credit in a day (LKR)</span>
              <input type="number" id="st-day-max" value="${Number(cfgw.autoDayMax) || 10000}" min="0" step="500"></label>
            <label class="wl-f"><span>Slips must be no older than (days)</span>
              <input type="number" id="st-max-age" value="${Number(cfgw.maxAgeDays) || 7}" min="1" max="90"></label>
          </div>
          <p class="muted tiny">The amount ceiling is the control that matters: whatever else a forged slip gets past, it
            can never be worth more than this before a human looks at it. Anything larger waits for you, exactly as it
            did before.</p>
          <label class="wl-f" style="max-width:420px;margin-top:10px"><span>Expected PDF producer (optional)</span>
            <input type="text" id="st-pdf-producer" value="${esc(cfgw.pdfProducer || '')}" placeholder="e.g. iText"></label>
          <p class="muted tiny">Your bank's slips are all generated by the same library — the BOC PDF you sent says
            <code>iText® Core 8.0.5</code>. Put a distinctive part of that here and any PDF not produced by it stops
            being auto-credited. Leave it empty to skip that check.</p>
          <p class="wl-warn" style="margin-top:12px">The match is made on the server, from the image itself — a browser
            cannot claim a slip matched when it did not. It needs <code>SUPABASE_SERVICE_KEY</code> set in Cloudflare →
            Settings → Variables and secrets. Without it every slip simply waits for approval, which is the old
            behaviour, so nothing breaks while it is missing.</p>
          <button class="btn btn-gold" id="st-acct-save" style="margin-top:6px">Save the account</button>
          <span class="dev-status" id="st-acct-msg"></span>
        </div>

        <div class="card" data-animate>
          <details class="dev-collapse" id="st-manual-wrap">
            <summary><span class="card-title">➕ Add credit by hand</span><span class="dc-caret">▸</span></summary>
            <p class="muted">For a payment you have verified some other way — the slip was unreadable, the user never
              got one, or you took the money in person. It is credited straight away and recorded as a manual entry
              with your note, so the balance always says where it came from.</p>
            <div class="dev-inline">
              <label class="wl-f"><span>User</span><select class="sel" id="st-man-user"><option>Loading…</option></select></label>
              <label class="wl-f"><span>Amount (LKR)</span><input type="number" id="st-man-amt" min="1" step="0.01" placeholder="500"></label>
            </div>
            <label class="wl-f"><span>How you verified it — kept with the entry</span>
              <input type="text" id="st-man-note" placeholder="e.g. BOC statement 19 Aug, txn 674858322438559"></label>
            <button class="btn btn-gold" id="st-man-add" style="margin-top:12px">Add the credit</button>
            <span class="dev-status" id="st-man-msg"></span>
            <div id="st-man-recent"></div>
          </details>
        </div>

        <div class="card" data-animate>
          <div class="es-inbox-head">
            <h3 class="card-title">🧾 Top-up requests</h3>
            <button class="btn btn-ghost btn-sm" id="st-refresh">↻ Refresh</button>
          </div>
          <p class="muted">Each one is a payment slip a user uploaded. Check the amount and the reference against your
            bank statement, then approve — the balance is credited the moment you do.</p>
          <div id="st-tops"><p class="muted">Loading…</p></div>
        </div>
      </section>`;

    /* ---------------- the feature switches ----------------

       Each one says what it does, what it costs while it is on, and what
       stops when it is off — because a switch whose consequence you have
       to remember is a switch you will not dare to touch. Saved the
       moment it is flipped: there is no Save button here, and a switch
       with an unsaved state is a switch that lies about what is running. */
    (async () => {
      const host = view.querySelector('#st-switches');
      if (!host || typeof Features === 'undefined') { if (host) host.innerHTML = ''; return; }
      const paint = async () => {
        await Features.load(true);
        const rows = Object.keys(Features.DEFAULTS).map(k => {
          const m = Features.META[k] || {};
          const on = Features.on(k);
          return `<div class="dev-switch ${on ? 'is-on' : 'is-off'}">
            <div class="dev-switch-head">
              <div>
                <strong>${esc(m.label || k)}</strong>
                <span class="dev-switch-pill">${on ? 'ON' : 'OFF'}</span>
              </div>
              <label class="dev-flag"><input type="checkbox" data-switch="${esc(k)}" ${on ? 'checked' : ''}><span></span></label>
            </div>
            <p class="muted tiny">${esc(m.what || '')}</p>
            <p class="muted tiny"><strong>While it is on:</strong> ${esc(m.cost || '')}</p>
            <p class="muted tiny"><strong>While it is off:</strong> ${esc(m.off || '')}</p>
            ${k === 'realStation' && on ? `<a class="link tiny" href="#/osce/real">Open the Real station page →</a>` : ''}
          </div>`;
        }).join('');
        host.innerHTML = rows + `<p class="dev-status" id="st-sw-msg"></p>
          <p class="muted tiny">A switch decides what the app does, not what the database permits. It is a cost
            control, not a lock.</p>`;
      };
      await paint();
      host.addEventListener('change', async e => {
        const b = e.target.closest('[data-switch]'); if (!b) return;
        const msg = () => host.querySelector('#st-sw-msg');
        b.disabled = true;
        if (msg()) msg().textContent = 'Saving…';
        try {
          await Features.set(b.dataset.switch, b.checked);
          await paint();
          if (msg()) msg().innerHTML = `<span class="good">✓ Saved — ${esc(Features.META[b.dataset.switch]?.label || b.dataset.switch)} is now ${Features.on(b.dataset.switch) ? 'ON' : 'OFF'} for everyone.</span>`;
        } catch (err) {
          b.checked = !b.checked; b.disabled = false;
          if (msg()) msg().innerHTML = `<span class="bad">${esc(err.message || err)}</span>`;
        }
      });
    })();

    const egs = () => {
      try {
        const r = (typeof Billing !== 'undefined') ? Billing.rateFor(ctx.cfg.ai.geminiModel) : { in: 0, out: 0 };
        const rt = Number(view.querySelector('#st-rate').value) || rate;
        const osce = ((3500 / 1e6) * (r.in || 0) + (1500 / 1e6) * (r.out || 0)) * rt;
        const slip = ((900 / 1e6) * (r.in || 0) + (120 / 1e6) * (r.out || 0)) * rt;
        view.querySelector('#st-eg').textContent = 'LKR ' + osce.toFixed(2);
        view.querySelector('#st-eg2').textContent = 'LKR ' + slip.toFixed(2);
      } catch {}
    };
    try { if (typeof Billing !== 'undefined') await Billing.loadRates(); } catch {}
    egs();
    view.querySelector('#st-rate').addEventListener('input', egs);

    view.querySelector('#st-save').addEventListener('click', async () => {
      const msg = view.querySelector('#st-msg');
      const packs = view.querySelector('#st-packs').value.split(',').map(x => Number(x.trim())).filter(x => x > 0);
      const next = Object.assign({}, cfgw, {
        usdRate: Number(view.querySelector('#st-rate').value) || 340,
        packs: packs.length ? packs : [300, 500, 1000, 2000],
        enforce: view.querySelector('#st-enforce').checked
      });
      msg.textContent = 'Saving…';
      try { await ctx.Backend.saveWalletConfig(next); if (typeof Wallet !== 'undefined') { Wallet.bustRate(); Wallet.bust(); }
        msg.innerHTML = '<span class="good">✓ Saved.</span>'; }
      catch (e) { msg.innerHTML = `<span class="bad">${ctx.esc(e.message || e)}</span>`; }
    });
    view.querySelector('#st-acct-save').addEventListener('click', async () => {
      const msg = view.querySelector('#st-acct-msg');
      const account = view.querySelector('#st-acct').value.replace(/[^\d]/g, '');
      if (account && account.length < 6) {
        msg.innerHTML = '<span class="bad">That does not look like an account number.</span>'; return;
      }
      const next = Object.assign({}, cfgw, {
        beneficiary: { account, name: view.querySelector('#st-acct-name').value.trim(),
                       bank: view.querySelector('#st-acct-bank').value.trim() },
        instantActivation: view.querySelector('#st-instant').checked,
        instantHours: Number(view.querySelector('#st-instant-h').value) || 24,
        autoMax: Number(view.querySelector('#st-auto-max').value) || 5000,
        autoDayMax: Number(view.querySelector('#st-day-max').value) || 10000,
        maxAgeDays: Number(view.querySelector('#st-max-age').value) || 7,
        pdfProducer: view.querySelector('#st-pdf-producer').value.trim()
      });
      msg.textContent = 'Saving…';
      try {
        await ctx.Backend.saveWalletConfig(next);
        if (typeof Wallet !== 'undefined') { Wallet.bustRate(); Wallet.bust(); }
        Object.assign(cfgw, next);
        msg.innerHTML = '<span class="good">✓ Saved — users see this account immediately.</span>';
      } catch (e) { msg.innerHTML = `<span class="bad">${ctx.esc(e.message || e)}</span>`; }
    });

    await wireManualCredit(view);
    view.querySelector('#st-refresh').addEventListener('click', () => paintTopUps(view));
    await paintTopUps(view);
  }

  /* Crediting somebody by hand. The list of users is only loaded when the
     section is actually opened — it is a rare action and there is no reason
     to read every profile on the way past. */
  async function wireManualCredit(view) {
    const wrap = view.querySelector('#st-manual-wrap');
    const sel = view.querySelector('#st-man-user');
    const msg = view.querySelector('#st-man-msg');
    let loaded = false;
    const load = async () => {
      if (loaded) return; loaded = true;
      try {
        const users = (await ctx.Backend.listAllUsers()) || [];
        sel.innerHTML = `<option value="">Choose a user…</option>` + users
          .slice().sort((a, b) => String(a.name || a.email).localeCompare(String(b.name || b.email)))
          .map(u => `<option value="${ctx.esc(u.id)}">${ctx.esc(u.name || u.email || u.id)}${u.name && u.email ? ` — ${ctx.esc(u.email)}` : ''}</option>`).join('');
      } catch (e) {
        loaded = false;
        sel.innerHTML = `<option value="">Could not load the users</option>`;
        msg.innerHTML = `<span class="bad">${ctx.esc(e.message || e)}</span>`;
      }
    };
    wrap.addEventListener('toggle', () => { if (wrap.open) load(); });
    if (wrap.open) await load();

    view.querySelector('#st-man-add').addEventListener('click', async e => {
      const userId = sel.value;
      const amount = Number(view.querySelector('#st-man-amt').value);
      const note = view.querySelector('#st-man-note').value.trim();
      if (!userId) { msg.innerHTML = '<span class="bad">Choose which user this is for.</span>'; return; }
      if (!(amount > 0)) { msg.innerHTML = '<span class="bad">Enter the amount to credit.</span>'; return; }
      if (!note) { msg.innerHTML = '<span class="bad">Say how you verified it — the entry is meaningless without it.</span>'; return; }
      const who = sel.options[sel.selectedIndex].textContent;
      if (!confirm(`Credit LKR ${amount.toLocaleString('en-LK')} to ${who}?\n\nThis is live money — it is spendable immediately.`)) return;
      e.target.disabled = true; msg.textContent = 'Adding…';
      try {
        await ctx.Backend.createTopUpFor(userId, { amount_lkr: amount, reference: 'manual', note });
        if (typeof Wallet !== 'undefined') Wallet.bust();
        msg.innerHTML = `<span class="good">✓ LKR ${amount.toLocaleString('en-LK')} credited to ${ctx.esc(who)}.</span>`;
        view.querySelector('#st-man-amt').value = '';
        view.querySelector('#st-man-note').value = '';
        await paintTopUps(view);
      } catch (err) { msg.innerHTML = `<span class="bad">${ctx.esc(err.message || err)}</span>`; }
      e.target.disabled = false;
    });
  }

  /* A slip may be a photo, a screenshot or the bank's own PDF. Images render
     inline; a PDF gets an embedded viewer (with a link out, because iOS will
     not render a PDF in an object tag); anything else at least downloads. */
  function slipView(src, id) {
    const kind = String(src || '').slice(5, 40);
    const dl = `<a class="btn btn-ghost btn-sm" href="${src}" download="slip-${ctx.esc(String(id))}${/pdf/i.test(kind) ? '.pdf' : /png/i.test(kind) ? '.png' : '.jpg'}" target="_blank" rel="noopener">⬇ Download / open in a new tab</a>`;
    if (/^data:image/.test(src)) return `<img src="${src}" alt="payment slip">${dl}`;
    if (/^data:application\/pdf/.test(src)) {
      return `<object data="${src}" type="application/pdf" class="st-pdf">
          <p class="muted">This browser will not display the PDF inline.</p>
        </object>${dl}`;
    }
    return `<p class="muted">A ${ctx.esc(kind.split(';')[0] || 'file')} was uploaded.</p>${dl}`;
  }

  /* What the screening saw. Shown on every row, credited or not, because the
     point of an auto-credit is that you can check it afterwards — and the
     PDF's own metadata is the strongest thing here: a bank writes a slip once
     with a server library, so an editing tool in /Producer, a second %%EOF or
     a ModDate after the CreationDate all mean somebody opened it. */
  function forensicsView(x) {
    if (!x) return '';
    const e = ctx.esc;
    const bits = [];
    if (x.risk) bits.push(`<span class="st-risk is-${e(x.risk)}">${x.risk === 'low' ? '✓ nothing suspicious'
      : x.risk === 'medium' ? '! worth a look' : '⚠ did not pass screening'}</span>`);
    if (x.docType) bits.push(`<span class="muted tiny">${e(String(x.docType).replace(/_/g, ' '))}</span>`);
    if (x.hash) bits.push(`<span class="muted tiny" title="SHA-256 of the uploaded file — the same file cannot be used twice">file ${e(x.hash.slice(0, 12))}…</span>`);
    const flags = (x.flags || []).map(f => `<li class="${f.level === 'block' ? 'no' : ''}">${e(f.text)}</li>`).join('');
    const p = x.pdf;
    const pdfRows = p ? [
      ['Produced by', p.producer || '(none)', p.editorHit],
      ['Created', p.created || '—', false],
      ['Modified', p.modified || '—', !!p.resaved],
      ['Times saved', String(p.eofCount ?? '—'), (p.eofCount || 0) > 1]
    ] : [];
    if (!bits.length && !flags && !pdfRows.length) return '';
    return `<div class="st-forensics">
      ${bits.length ? `<div class="st-fx-head">${bits.join('')}</div>` : ''}
      ${flags ? `<ul class="st-fx-flags">${flags}</ul>` : ''}
      ${pdfRows.length ? `<table class="st-fx-pdf"><tbody>${pdfRows.map(([k, v, bad]) =>
        `<tr class="${bad ? 'bad' : ''}"><th>${e(k)}</th><td>${e(v)}</td></tr>`).join('')}</tbody></table>` : ''}
      ${x.tamper?.length ? `<p class="muted tiny">Reader noted: ${e(x.tamper.join('; '))}</p>` : ''}
      <p class="muted tiny">None of this proves a payment happened — only your bank statement does. It is here so a
        forged slip has to get past more than a glance.</p>
    </div>`;
  }

  async function paintTopUps(view) {
    const host = view.querySelector('#st-tops'); if (!host) return;
    let list = [];
    try { list = (await ctx.Backend.listAllTopUps()) || []; }
    catch (e) { host.innerHTML = `<p class="bad">${ctx.esc(e.message || e)}</p>`; return; }
    if (!list.length) { host.innerHTML = `<p class="muted">No top-ups yet.</p>`; return; }
    const pending = list.filter(t => t.status === 'pending');
    /* A slip that credited itself is approved already, but nobody has looked
       at a bank statement yet. Those come first and stay visibly unfinished
       until they are confirmed — an auto-credit that is never checked is the
       whole risk of instant activation. */
    const provisional = t => t.status === 'approved' && t.extracted?.provisional && !t.extracted?.confirmed;
    const order = list.slice().sort((a, b) => (provisional(b) ? 1 : 0) - (provisional(a) ? 1 : 0));
    const nProv = list.filter(provisional).length;
    const matchRow = m => !m ? '' : `<span class="st-match">${
      [['account', 'account'], ['amount', 'amount'], ['date', 'date'], ['reference', 'reference']]
        .map(([k, label]) => `<i class="${m[k] ? 'ok' : 'no'}">${m[k] ? '✓' : '○'} ${label}</i>`).join('')}</span>`;
    host.innerHTML = `
      ${nProv ? `<p class="wl-warn">⚡ <strong>${nProv}</strong> auto-credited top-up${nProv > 1 ? 's' : ''} still to be
        checked against your bank statement. The money is already spendable — confirm or reverse each one.</p>` : ''}
      ${pending.length ? '' : '<p class="muted">Nothing is waiting for approval.</p>'}
      ${order.map(t => `
      <div class="dev-row card st-top ${t.status}${provisional(t) ? ' is-provisional' : ''}">
        <div class="dev-row-head">
          <div>
            <p class="dev-file">${provisional(t) ? '⚡' : t.status === 'approved' ? '✓' : t.status === 'declined' ? '✗' : '⏳'}
              LKR ${Number(t.amount_lkr).toLocaleString('en-LK', { minimumFractionDigits: 2 })}
              <span class="dev-kind">${ctx.esc(t.reference || 'no reference')}</span>
              ${t.extracted?.manual ? '<span class="dev-kind">added by hand</span>' : ''}
              ${t.extracted?.amountTyped ? '<span class="dev-kind st-prov">amount typed, not read from the slip</span>' : ''}
              ${provisional(t) ? '<span class="dev-kind st-prov">awaiting your confirmation</span>' : ''}</p>
            <p class="muted tiny">${ctx.esc(new Date(t.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }))}
              ${t.extracted?.date ? ' · paid ' + ctx.esc(t.extracted.date) : ''}
              ${t.extracted?.txnId ? ' · txn ' + ctx.esc(t.extracted.txnId) : ''}
              ${t.extracted?.bank ? ' · ' + ctx.esc(t.extracted.bank) : ''}
              ${t.extracted?.confidence != null ? ' · read confidence ' + Math.round(t.extracted.confidence * 100) + '%' : ''}</p>
            ${matchRow(t.extracted?.matched)}
          </div>
          ${t.status === 'pending' ? `<div class="dev-inline">
            <button class="btn btn-gold btn-sm" data-approve="${t.id}">Approve</button>
            <button class="btn btn-ghost btn-sm" data-decline="${t.id}">Decline</button></div>`
            : provisional(t) ? `<div class="dev-inline">
            <button class="btn btn-gold btn-sm" data-confirm="${t.id}">✓ Confirmed at the bank</button>
            <button class="btn btn-ghost btn-sm qr-danger" data-decline="${t.id}">Reverse it</button></div>`
            : `<span class="muted tiny">${ctx.esc(t.status)}${t.note ? ' — ' + ctx.esc(t.note) : ''}</span>`}
        </div>
        ${t.slip
          ? `<details class="dev-collapse" ${provisional(t) ? 'open' : ''}>
              <summary><span>View the slip${provisional(t) ? ' — check this against your statement' : ''}</span><span class="dc-caret">▸</span></summary>
              <div class="st-slip">${slipView(t.slip, t.id)}</div>
              ${forensicsView(t.extracted)}
            </details>`
          : `<details class="dev-collapse"><summary><span>No slip image was kept</span><span class="dc-caret">▸</span></summary>
              <p class="muted tiny">${t.extracted?.manual ? 'Added by hand, so there was never a slip.'
                : t.extracted?.slipTooLarge ? 'The file was too large to store. The details read off it are below.'
                : 'This top-up was created before slips were stored, or the upload carried no image.'}</p>
              ${forensicsView(t.extracted)}
            </details>`}
      </div>`).join('')}`;
    host.querySelectorAll('[data-confirm]').forEach(b => b.addEventListener('click', async () => {
      b.disabled = true;
      const row = list.find(x => String(x.id) === String(b.dataset.confirm));
      try {
        await ctx.Backend.setTopUpStatus(b.dataset.confirm, 'approved',
          'Confirmed against the bank statement ' + new Date().toLocaleDateString('en-GB'),
          Object.assign({}, row?.extracted, { confirmed: true, confirmedAt: Date.now() }));
        await paintTopUps(view);
      } catch (e) { alert(e.message || e); b.disabled = false; }
    }));
    host.querySelectorAll('[data-approve]').forEach(b => b.addEventListener('click', async () => {
      b.disabled = true;
      try { await ctx.Backend.setTopUpStatus(b.dataset.approve, 'approved', ''); if (typeof Wallet !== 'undefined') Wallet.bust(); await paintTopUps(view); }
      catch (e) { alert(e.message || e); b.disabled = false; }
    }));
    host.querySelectorAll('[data-decline]').forEach(b => b.addEventListener('click', async () => {
      const note = prompt('Why is it declined? (shown to the user)') || 'Could not be matched to a payment.';
      b.disabled = true;
      try { await ctx.Backend.setTopUpStatus(b.dataset.decline, 'declined', note); await paintTopUps(view); }
      catch (e) { alert(e.message || e); b.disabled = false; }
    }));
  }

  /* ================================================================
     CPD IMPORTER — publish TOG true/false volumes (ogr-cpd-v1)
     ================================================================ */

  const CPD_SCHEMAS = ['ogr-cpd-v1', 'ogr-cpd-v2'];
  function validateCpdVolume(d) {
    const e = [];
    if (!d || typeof d !== 'object') return ['File is not a JSON object.'];
    if (d.schema && !CPD_SCHEMAS.includes(d.schema))
      e.push(`Unexpected schema "${d.schema}" — expected ${CPD_SCHEMAS.join(' or ')}.`);
    if (!d.volume) e.push('Missing "volume" (e.g. "Volume 23, Issue 1").');
    if (!Array.isArray(d.sections) || !d.sections.length) e.push('Missing "sections" array.');
    let n = 0;
    (d.sections || []).forEach((sec, si) => {
      if (!sec.id) e.push(`Section ${si + 1}: missing "id".`);
      if (!sec.topic) e.push(`Section ${si + 1}: missing "topic".`);
      const qs = sec.questions || [];
      if (!qs.length) e.push(`Section ${si + 1} ("${sec.topic || sec.id}"): no questions.`);
      qs.forEach((q, qi) => {
        n++;
        const where = `Section ${si + 1} Q${qi + 1}`;
        if (!q.id) e.push(`${where}: missing "id".`);
        if (!q.stem) e.push(`${where}: missing "stem".`);
        if (!q.rationale) e.push(`${where}: missing "rationale".`);
        // v2 tags the type; an untagged question is true/false, as in v1
        const type = String(q.qtype || 'TF').toUpperCase();
        if (type !== 'TF' && type !== 'SBA') {
          e.push(`${where}: "qtype" must be TF or SBA (found "${q.qtype}").`);
          return;
        }
        if (type === 'SBA') {
          const opts = q.options;
          if (!Array.isArray(opts) || opts.length < 2) {
            e.push(`${where}: an SBA question needs an "options" array of at least 2.`);
            return;
          }
          const keys = [];
          opts.forEach((o, oi) => {
            if (typeof o === 'string') { keys.push(String.fromCharCode(65 + oi)); return; }
            if (!o || !o.key) e.push(`${where} option ${oi + 1}: missing "key".`);
            if (!o || !o.text) e.push(`${where} option ${oi + 1}: missing "text".`);
            if (o && o.key) keys.push(String(o.key).toUpperCase());
          });
          const dupes = keys.filter((k, i) => keys.indexOf(k) !== i);
          if (dupes.length) e.push(`${where}: duplicate option key${dupes.length > 1 ? 's' : ''} ${[...new Set(dupes)].join(', ')}.`);
          // an answer key that is not one of the options makes the question unmarkable
          if (typeof q.answer !== 'string' || !q.answer.trim()) {
            e.push(`${where}: an SBA "answer" must be the key of the correct option, e.g. "C".`);
          } else if (keys.length && !keys.includes(q.answer.trim().toUpperCase())) {
            e.push(`${where}: answer "${q.answer}" is not one of the options (${keys.join(', ')}).`);
          }
        } else if (typeof q.answer !== 'boolean') {
          // a true/false item is meaningless without a real boolean
          e.push(`${where}: a true/false "answer" must be true or false.`);
        }
      });
    });
    if (!n) e.push('No questions found in any section.');
    return e;
  }
  function cpdId(d) {
    const m = String(d.volume || '').match(/(\d+)\D+(\d+)/);
    return 'cpd-' + (m ? `v${m[1]}i${m[2]}` : slug(d.volume || 'volume'));
  }
  const cpdCounts = d => {
    const secs = (d.sections || []).length;
    const all = (d.sections || []).flatMap(x => x.questions || []);
    const sba = all.filter(q => String(q.qtype || 'TF').toUpperCase() === 'SBA').length;
    return { secs, qs: all.length, sba };
  };

  /* ---------------- section: courses ----------------

     THE ONE PLACE A SECOND EXAM CAN BE BORN. Until this existed, tracks
     and enrolments were real in the database and unreachable from the
     app: a course could only be created by typing SQL, which meant that
     in practice there would only ever be one, and every candidate — final
     MBBS student included — would sign up to PGIM O&G Part 2 and be
     called a registrar.

     BUILDING AND OPENING ARE DIFFERENT DECISIONS, and the form keeps them
     apart. A course that is not open can be filled with content for
     months; nobody can choose it, and nothing tagged to it reaches
     anybody. That is how a new speciality is prepared without a
     half-finished bank being visible to students. */
  const STAGES = [
    { id: 'mbbs-final', label: 'Undergraduate — final MBBS' },
    { id: 'pg-entry', label: 'Postgraduate — entry (Part 1 / selection)' },
    { id: 'pg-exit', label: 'Postgraduate — exit (Part 2 / final)' }
  ];
  const SUBJECTS = ['medicine', 'surgery', 'paediatrics', 'obgyn', 'psychiatry', 'anaesthesiology'];

  /* ================= RE-MAKE BACKLOG (v137) =================

     v136 made two editions able to coexist. The question it left
     unanswered is the one an editor actually has: of 8000+ questions,
     how many are done, what is next, and what can be put away.

     THE BAR COUNTS QUESTIONS, NOT TOPICS, because the topics are wildly
     uneven — "48 of 105 topics" feels like progress and is not one.

     AND THE POINT OF THE PAGE IS THE "READY TO PUT AWAY" QUEUE. When a
     2nd edition goes live the 1st is superseded but still live, so it is
     still offered under "also show the earlier questions". Nothing looks
     broken from any other screen — the candidate's bank already shows the
     right paper — so the old questions sit there forever unless something
     tells you they are there. This is that something. */
  let rmBacklog = null;     // last computed backlog, so the filter need not re-read
  let rmFilter = 'all';

  /** The hub's one number. Null when there is nothing to re-make. */
  async function remakePercent() {
    const papers = await ctx.Data.publishedPapers();
    const topics = (syllabus.categories || []).flatMap(c =>
      (c.sections || []).flatMap(s => (s.topics || []).map(t => ({ id: t.id, title: t.title }))));
    const b = Course.remakeBacklog(papers, topics, {});
    return b.questions.total ? b.percent : null;
  }

  async function renderRemakeSection(view) {
    const { esc } = ctx;
    view.innerHTML = `
      <section class="page">
        <header data-animate>
          ${backLink}
          <p class="kicker">DEVELOPER · RE-MAKE</p>
          <h1 class="page-title">The second edition, topic by topic</h1>
          <p class="muted">A bank is re-made one topic at a time, and while that happens both editions are
            live — a candidate is shown the newest of each. This is the editor's side of that: what is
            replaced, what is in review, what has not been started, and which superseded papers are
            still being offered and want putting away.</p>
          <label class="wl-f" id="rm-track-wrap" style="max-width:320px"><span>Course</span>
            <select class="sel" id="rm-track"></select></label>
        </header>
        <div id="rm-body" data-animate><p class="muted">Counting…</p></div>
      </section>`;
    ctx.FX.viewIn(view);
    /* v130/v133: the editor's list is all(), never live() — a course is
       filled before it is opened, and the one being built is precisely the
       one being re-made. fillCoursePicker() is that list. */
    await fillCoursePicker(view, '#rm-track-wrap', '#rm-track');
    view.querySelector('#rm-track')?.addEventListener('change', () => {
      rmFilter = 'all'; paintRemake(view);
    });
    await paintRemake(view);
  }

  async function paintRemake(view) {
    const { esc } = ctx;
    const body = view.querySelector('#rm-body'); if (!body) return;
    body.innerHTML = '<p class="muted">Counting…</p>';
    let papers = [], pending = [];
    try { papers = await ctx.Data.publishedPapers(); }
    catch (e) { body.innerHTML = `<p class="muted">Could not read the bank — ${esc(e.message || e)}</p>`; return; }
    /* A paper awaiting review is what tells IN FLIGHT from NOT STARTED.
       If this read fails the page is still right, only less specific. */
    try { pending = await ctx.Backend.listForReview(); } catch { pending = []; }

    const topics = (syllabus.categories || []).flatMap(c =>
      (c.sections || []).flatMap(s => (s.topics || []).map(t =>
        ({ id: t.id, title: t.title, section: s.title, category: c.title }))));
    const course = pickedCourse('#rm-track') || (Course.currentId && Course.currentId()) || null;
    const b = Course.remakeBacklog(papers, topics, {
      pending: pending.filter(r => r.table === 'papers'),
      fits: course ? (p => (p.tracks || []).length ? (p.tracks || []).includes(course) : true) : null
    });
    rmBacklog = b;

    const label = { empty: 'no paper yet', todo: 'not started', flight: 'in review',
      archive: 'ready to put away', done: 'done' };
    const chip = (k, n) => `<button class="chip${rmFilter === k ? ' active' : ''}" data-rmf="${k}">`
      + `${esc(label[k] || k)} <strong>${n}</strong></button>`;
    const shown = b.topics.filter(t => rmFilter === 'all' || t.state === rmFilter);

    body.innerHTML = `
      <div class="card" data-animate>
        <h3 class="card-title">Progress</h3>
        <div class="rm-bar"><span style="width:${b.percent}%"></span></div>
        <p class="rm-figure"><strong>${b.percent}%</strong> of the questions are on edition ${b.target}
          — ${b.questions.done.toLocaleString()} replaced,
          ${b.questions.left.toLocaleString()} still on the earlier edition.</p>
        <p class="tiny muted">Counted in <strong>questions</strong>, not topics: the topics are very uneven,
          so a count of topics flatters the work. ${b.counts.done + b.counts.archive} of
          ${b.topics.length - b.counts.empty} topics that have any paper are re-made.</p>
      </div>
      ${b.archivable.length ? `
      <div class="card rm-ready" data-animate>
        <h3 class="card-title">${b.archivable.length} superseded paper${b.archivable.length === 1 ? '' : 's'} still being offered</h3>
        <p class="muted">These topics have their edition ${b.target} live, and the earlier paper is still
          live too — so it is still offered under “also show the earlier questions”. Putting it away stops
          it being offered. <strong>Nothing is deleted:</strong> every mark, note and past attempt stays
          readable, which is why this is archiving and not unpublishing.</p>
        <button class="btn" id="rm-archive-all">Put away all ${b.archivable.length}</button>
      </div>` : ''}
      <div class="card" data-animate>
        <div class="chip-row">
          <button class="chip${rmFilter === 'all' ? ' active' : ''}" data-rmf="all">all <strong>${b.topics.length}</strong></button>
          ${chip('archive', b.counts.archive)}${chip('todo', b.counts.todo)}${chip('flight', b.counts.flight)}
          ${chip('done', b.counts.done)}${chip('empty', b.counts.empty)}
        </div>
        <div class="table-scroll"><table class="table">
          <thead><tr><th>Topic</th><th>State</th><th>Papers</th><th>Questions</th><th></th></tr></thead>
          <tbody>${shown.length ? shown.map(t => `
            <tr>
              <td>${esc(t.title)}${t.oddity ? `<span class="rm-odd" title="${t.oddity === 'unfiled'
                ? 'This paper has no topic at all' : 'Filed under a topic the syllabus no longer lists'}">${
                t.oddity === 'unfiled' ? 'no topic' : 'not in syllabus'}</span>` : ''}</td>
              <td><span class="rm-state rm-${t.state}">${esc(label[t.state])}</span></td>
              <td>${t.papers}${t.pending ? ` <span class="tiny muted">+${t.pending} in review</span>` : ''}</td>
              <td>${t.questions.toLocaleString()}${t.state === 'archive'
                ? ` <span class="tiny muted">(${t.oldQuestions.toLocaleString()} superseded)</span>` : ''}</td>
              <td>${t.archivable.length ? `<button class="link-btn" data-rm-arch="${esc(t.id)}">put away</button>` : ''}</td>
            </tr>`).join('') : '<tr><td colspan="5" class="muted">Nothing in this state.</td></tr>'}
          </tbody>
        </table></div>
      </div>`;

    body.querySelectorAll('[data-rmf]').forEach(btn => btn.addEventListener('click', () => {
      rmFilter = btn.dataset.rmf; paintRemake(view);
    }));
    const archive = async (ids, btn, word) => {
      if (!confirm(`Put away ${ids.length} superseded paper${ids.length === 1 ? '' : 's'}?\n\n`
        + 'They stop being offered in the bank, in mocks and under "earlier editions". '
        + 'Nothing is deleted — every mark, note and past attempt stays readable, '
        + 'and this can be undone from the papers list.')) return;
      btn.disabled = true; btn.textContent = 'Putting away…';
      try {
        await ctx.Backend.setArchived('papers', ids, true);
        MOVABLE.papers.after();
        await paintRemake(view);
      } catch (e) { alert(e.message || e); btn.disabled = false; btn.textContent = word; }
    };
    const all = body.querySelector('#rm-archive-all');
    if (all) all.addEventListener('click', () => archive(b.archivable, all, `Put away all ${b.archivable.length}`));
    body.querySelectorAll('[data-rm-arch]').forEach(btn => btn.addEventListener('click', () => {
      const t = b.topics.find(x => x.id === btn.dataset.rmArch);
      if (t && t.archivable.length) archive(t.archivable, btn, 'put away');
    }));
  }

  /* ================= SPONSORS (v139) =================

     Two jobs on one page: run the campaigns, and produce the figure a
     drug company is handed at the end of the month.

     THE APPROVAL GATE IS THE POINT OF THE FIRST HALF. NMRA rules
     restrict advertising prescription medicines to the public, so
     nothing is ever served until a named person has approved it, and
     the approver and the moment are recorded. Changing the video, the
     title, the sponsor or the length DROPS that approval — the
     database does it, not this page — because an approval that
     survives a swapped creative is theatre.

     AND THE SECOND HALF IS DELIBERATELY MODEST. "Impressions" is the
     number everyone asks for and the weakest one: a browser can be
     made to claim anything. "Doctors" is the count of distinct
     accounts, deduped once per day by a unique index in the database,
     and it is the number worth putting in front of a sponsor. Both are
     shown, labelled, in that order. */
  let adFrom = null, adTo = null;

  const adMonthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10); };
  const adToday = () => new Date().toISOString().slice(0, 10);

  async function renderAdsSection(view) {
    const { esc } = ctx;
    adFrom = adFrom || adMonthStart(); adTo = adTo || adToday();
    view.innerHTML = `
      <section class="page">
        <header data-animate>
          ${backLink}
          <p class="kicker">DEVELOPER · SPONSORS</p>
          <h1 class="page-title">Campaigns, and what the sponsor is told</h1>
          <p class="muted">A five-second message before the app opens, skippable after three.
            Shown to free accounts only, once per session. <strong>Nothing runs until you
            approve it</strong>, and changing the creative withdraws that approval.</p>
        </header>
        <div id="ad-settings" data-animate><p class="muted">Loading…</p></div>
        <div id="ad-list" data-animate><p class="muted">Loading…</p></div>
        <div class="card" data-animate>
          <details class="dev-collapse"><summary><span class="card-title">New campaign</span><span class="dc-caret">▸</span></summary>
            <div id="ad-form"></div>
          </details>
        </div>
        <div id="ad-report" data-animate><p class="muted">Loading…</p></div>
      </section>`;
    ctx.FX.viewIn(view);
    view.querySelector('#ad-form').innerHTML = adFormHTML(null);
    wireAdForm(view, view.querySelector('#ad-form'), null);
    await paintAdSettings(view);
    await paintAds(view);
    await paintAdReport(view);
  }

  /* ================= WHO SEES ONE, AND HOW OFTEN (v140) =================

     v139's rules are the right ones for candidates and between them
     they make the feature impossible to check: ads go to free accounts,
     staff are exempt, once a session, and the count dedups per day — so
     the person who built it cannot see an ad at all, and having tested
     the count once there is nothing more to learn for 24 hours.

     EVERY SWITCH HERE CHANGES WHO LOOKS, NEVER WHAT IS COUNTED. The
     per-day unique index is the basis of the figure a drug company is
     given, and nothing on this card touches it. That is what makes
     "show every time" safe to hand somebody: it is a viewing setting,
     not a counting one, and the card says so where it is chosen. */
  async function paintAdSettings(view) {
    const { esc } = ctx;
    const host = view.querySelector('#ad-settings'); if (!host) return;
    let c;
    try { c = await ctx.Backend.getAdSettings(); }
    catch (e) { host.innerHTML = `<p class="muted">${esc(e.message || e)}</p>`; return; }
    const ck = (k, on, label, why) => `
      <label class="ad-opt">
        <input type="checkbox" data-adset="${k}"${on ? ' checked' : ''}>
        <span><strong>${label}</strong><em>${why}</em></span>
      </label>`;
    host.innerHTML = `
      <div class="card">
        <h3 class="card-title">Settings</h3>
        <div class="ad-opts">
          ${ck('enabled', c.enabled, 'Show advertisements',
            'The master switch. Off means no candidate sees one, whatever is on air.')}
          ${ck('includeStaff', c.includeStaff, 'Show them to me as well (editors and admins)',
            'Off by default — staff are not the audience. Turn it on to see and assess the thing you built.')}
          ${ck('includePaid', c.includePaid, 'Show them to paying accounts too',
            'Off by default. Useful while launching, when nobody has paid yet and every view counts.')}
        </div>
        <label class="wl-f" style="max-width:420px"><span>How often one person sees an ad</span>
          <select class="sel" id="ad-freq">
            <option value="session"${c.frequency === 'session' ? ' selected' : ''}>Once per session — the normal setting</option>
            <option value="day"${c.frequency === 'day' ? ' selected' : ''}>Once a day</option>
            <option value="always"${c.frequency === 'always' ? ' selected' : ''}>Every time the app opens — for testing</option>
          </select></label>
        <p class="tiny muted"><strong>None of this changes what a sponsor is told.</strong>
          An impression is still counted once per person per campaign per day, by a unique index in the
          database. Showing an ad ten times in an afternoon is still one doctor and one impression —
          which is why “every time” is safe to leave on while you are assessing it.</p>
        <div class="qedit-btns">
          <button class="btn btn-gold btn-sm" id="ad-save">Save settings</button>
          <span class="dev-row-msg" id="ad-set-msg"></span>
        </div>
      </div>
      <div class="card">
        <h3 class="card-title">Try it</h3>
        <p class="muted">Three things that make this assessable without waiting for tomorrow.</p>
        <div class="ad-try">
          <button class="btn btn-ghost btn-sm" id="ad-sample">Create the sample campaign</button>
          <button class="btn btn-ghost btn-sm" id="ad-preview">Play one now</button>
          <button class="btn btn-ghost btn-sm" id="ad-clear">Clear my impressions for today</button>
        </div>
        <p class="tiny muted">
          <strong>Create the sample campaign</strong> puts the bundled five-second clip on air, approved,
          so there is something to watch.
          <strong>Play one now</strong> shows it to you immediately whatever the settings say, and does
          not use up your session.
          <strong>Clear my impressions</strong> deletes <em>your own</em> rows for today so the count can
          be tried again — it cannot touch anybody else's, which is deliberate: a delete-and-reinsert
          loop is exactly how the per-day index would be defeated.</p>
        <p class="dev-row-msg" id="ad-try-msg"></p>
      </div>`;

    host.querySelector('#ad-save').addEventListener('click', async e => {
      const btn = e.currentTarget, msg = host.querySelector('#ad-set-msg');
      const next = { frequency: host.querySelector('#ad-freq').value };
      host.querySelectorAll('[data-adset]').forEach(i => { next[i.dataset.adset] = i.checked; });
      btn.disabled = true;
      try {
        await ctx.Backend.saveAdSettings(next);
        /* The player caches these; a saved setting that needs a reload
           to take effect is a setting somebody will think is broken. */
        if (typeof Ads !== 'undefined') Ads.bust();
        msg.textContent = 'Saved. Takes effect immediately.';
      } catch (err) { msg.textContent = err.message || String(err); }
      btn.disabled = false;
    });

    const say = t => { const m = host.querySelector('#ad-try-msg'); if (m) m.textContent = t; };
    host.querySelector('#ad-sample').addEventListener('click', async e => {
      e.currentTarget.disabled = true;
      try {
        const c2 = await ctx.Backend.saveCampaign({ sponsor: 'AUREUM (sample)',
          title: 'Bundled test creative', mediaUrl: '/ads/sample-5s.mp4',
          durationS: 5, notes: 'Sample for testing the player. Not a real sponsor.' });
        await ctx.Backend.approveCampaign(c2.id);
        await ctx.Backend.setCampaignStatus(c2.id, 'live');
        say('Sample campaign is on air. Use “Play one now”, or open AUREUM in another window.');
        await paintAds(view);
      } catch (err) { say(err.message || String(err)); }
      e.currentTarget.disabled = false;
    });
    host.querySelector('#ad-preview').addEventListener('click', async () => {
      if (typeof Ads === 'undefined') { say('The ad player is not loaded.'); return; }
      say('Playing…');
      const shown = await Ads.maybeShow({ force: true, fresh: true });
      say(shown ? 'That is what a candidate sees.'
        : 'Nothing to play — no campaign is live and approved. Create the sample first.');
    });
    host.querySelector('#ad-clear').addEventListener('click', async e => {
      e.currentTarget.disabled = true;
      try {
        const n = await ctx.Backend.clearMyImpressionsToday();
        say(n ? `Cleared ${n} of your own impressions for today — you can be counted again.`
              : 'You had none recorded today.');
        await paintAdReport(view);
      } catch (err) { say(err.message || String(err)); }
      e.currentTarget.disabled = false;
    });
  }

  function adFormHTML(c) {
    const { esc } = ctx;
    const v = c || { sponsor: '', title: '', mediaUrl: '', posterUrl: '', durationS: 5,
      startsOn: '', endsOn: '', notes: '' };
    return `
      <div class="co-form">
        <label class="field"><span>Sponsor</span>
          <input type="text" class="sel" data-af="sponsor" value="${esc(v.sponsor || '')}" placeholder="Acme Pharmaceuticals"></label>
        <label class="field"><span>Campaign title — for your records, not shown</span>
          <input type="text" class="sel" data-af="title" value="${esc(v.title || '')}" placeholder="Iron infusion, Q1"></label>
        <label class="field"><span>Video URL</span>
          <input type="text" class="sel" data-af="mediaUrl" value="${esc(v.mediaUrl || v.media_url || '')}" placeholder="/ads/acme-q1.mp4">
          <span class="tiny muted">A file committed to this repo under <code>/ads/</code>, served by Cloudflare.
            Keep it to 5 seconds and a few hundred KB — it is in front of somebody who wants to study.
            <strong>Not a YouTube link:</strong> their terms do not allow the embedded player to serve
            your own advertising, and an embed cannot be counted reliably.</span></label>
        <label class="field"><span>Poster image — the first frame, while it loads</span>
          <input type="text" class="sel" data-af="posterUrl" value="${esc(v.posterUrl || v.poster_url || '')}" placeholder="/ads/acme-q1.jpg"></label>
        <label class="field"><span>Length, seconds</span>
          <input type="number" class="sel" data-af="durationS" min="1" max="60" value="${esc(v.durationS || v.duration_s || 5)}"></label>
        <label class="field"><span>Runs from</span>
          <input type="date" class="sel" data-af="startsOn" value="${esc(v.startsOn || v.starts_on || '')}"></label>
        <label class="field"><span>Runs until</span>
          <input type="date" class="sel" data-af="endsOn" value="${esc(v.endsOn || v.ends_on || '')}"></label>
        <label class="field"><span>Notes — what you checked before approving</span>
          <textarea class="sel" data-af="notes" rows="2" placeholder="Generic name used, no dosing claims, NMRA ref…">${esc(v.notes || '')}</textarea></label>
        <div class="qedit-btns">
          <button class="btn btn-gold btn-sm" data-ad-save>${c ? 'Save' : 'Create as draft'}</button>
          <span class="dev-row-msg" data-ad-msg></span>
        </div>
      </div>`;
  }

  function wireAdForm(view, host, c) {
    host.querySelector('[data-ad-save]')?.addEventListener('click', async e => {
      const btn = e.currentTarget, msg = host.querySelector('[data-ad-msg]');
      const get = k => host.querySelector(`[data-af="${k}"]`)?.value?.trim() || '';
      const rec = { id: c ? (c.id) : undefined, sponsor: get('sponsor'), title: get('title'),
        mediaUrl: get('mediaUrl'), posterUrl: get('posterUrl'),
        durationS: Number(get('durationS')) || 5,
        startsOn: get('startsOn') || null, endsOn: get('endsOn') || null, notes: get('notes') };
      if (!rec.sponsor || !rec.mediaUrl) { msg.textContent = 'A sponsor and a video are the minimum.'; return; }
      /* THE FIELD USED TO TAKE ANYTHING AND THE AD SIMPLY NEVER PLAYED.
         The two real mistakes, both made on the first attempt: pointing
         at the HTML the creative was BUILT from rather than the MP4 it
         was rendered to, and leaving off the leading slash so the path
         is resolved against whatever page happens to be open. Neither
         throws; the video element just fails and the candidate is let
         straight through, which is correct behaviour and completely
         silent. So it is caught here, where somebody can fix it. */
      const bad = adUrlProblem(rec.mediaUrl);
      if (bad) { msg.textContent = bad; return; }
      rec.mediaUrl = adTidyUrl(rec.mediaUrl);
      if (rec.posterUrl) rec.posterUrl = adTidyUrl(rec.posterUrl);
      btn.disabled = true;
      try { await ctx.Backend.saveCampaign(rec); msg.textContent = 'Saved.'; await paintAds(view); }
      catch (err) { msg.textContent = err.message || String(err); }
      btn.disabled = false;
    });
  }

  /** Say what is wrong with a creative URL, or nothing. */
  function adUrlProblem(u) {
    const v = String(u || '').trim();
    if (/youtube\.com|youtu\.be|vimeo\.com/i.test(v))
      return 'Not a YouTube or Vimeo link — their terms do not allow it and an embed cannot be counted. '
        + 'Commit an MP4 under /ads/ and point at that.';
    if (/\.html?($|[?#])/i.test(v))
      return 'That is the HTML the creative is built FROM, not the video. '
        + 'Render it (node ads/src/render.mjs) and use the .mp4 — e.g. /ads/ferocia-5s.mp4';
    if (!/\.(mp4|webm|mov|m4v)($|[?#])/i.test(v))
      return 'That does not look like a video file. Use a path ending in .mp4 — e.g. /ads/ferocia-5s.mp4';
    return '';
  }
  /** A bare path is relative to whatever page is open; make it absolute. */
  const adTidyUrl = u => {
    const v = String(u || '').trim();
    return (!v || /^https?:\/\//i.test(v) || v.startsWith('/')) ? v : '/' + v;
  };

  const AD_STATE = { draft: 'draft', approved: 'approved, not on air', live: 'ON AIR', ended: 'ended' };

  async function paintAds(view) {
    const { esc } = ctx;
    const host = view.querySelector('#ad-list'); if (!host) return;
    let list = [];
    try { list = await ctx.Backend.listCampaigns(); }
    catch (e) { host.innerHTML = `<p class="muted">${esc(e.message || e)}</p>`; return; }
    host.innerHTML = `
      <div class="card">
        <h3 class="card-title">Campaigns</h3>
        ${list.length ? `<div class="table-scroll"><table class="table">
          <thead><tr><th>Sponsor</th><th>State</th><th>Approved</th><th>Runs</th><th></th></tr></thead>
          <tbody>${list.map(c => {
            const approved = !!c.approved_at;
            return `<tr>
              <td>${esc(c.sponsor || '—')}<div class="muted tiny">${esc(c.title || '')}</div></td>
              <td><span class="ad-st ad-st-${esc(c.status)}">${esc(AD_STATE[c.status] || c.status)}</span></td>
              <td class="muted tiny">${approved
                ? `✓ ${esc(String(c.approved_at).slice(0, 10))}`
                : '<span class="bad">not approved</span>'}</td>
              <td class="muted tiny">${esc(c.starts_on || 'any')} → ${esc(c.ends_on || 'any')}</td>
              <td>
                ${!approved ? `<button class="link-btn" data-ad-approve="${esc(c.id)}">approve</button> ` : ''}
                ${approved && c.status !== 'live' ? `<button class="link-btn" data-ad-live="${esc(c.id)}">put on air</button> ` : ''}
                ${c.status === 'live' ? `<button class="link-btn" data-ad-stop="${esc(c.id)}">take off air</button> ` : ''}
                <button class="link-btn" data-ad-edit="${esc(c.id)}">edit</button>
              </td></tr>`;
          }).join('')}</tbody></table></div>`
          : '<p class="muted">No campaigns yet.</p>'}
      </div>`;

    host.querySelectorAll('[data-ad-approve]').forEach(b => b.addEventListener('click', async () => {
      /* The one place a human says yes. Spelling out what approving
         means is the difference between a gate and a formality. */
      if (!confirm('Approve this creative for broadcast?\n\n'
        + 'You are confirming it is appropriate for a medical audience and complies with '
        + 'NMRA rules on advertising medicines.\n\n'
        + 'Your name and the time are recorded against it. Changing the video or the sponsor '
        + 'afterwards withdraws this approval automatically.')) return;
      b.disabled = true;
      try { await ctx.Backend.approveCampaign(b.dataset.adApprove); await paintAds(view); }
      catch (e) { alert(e.message || e); b.disabled = false; }
    }));
    host.querySelectorAll('[data-ad-live]').forEach(b => b.addEventListener('click', async () => {
      b.disabled = true;
      try { await ctx.Backend.setCampaignStatus(b.dataset.adLive, 'live'); await paintAds(view); }
      catch (e) { alert(e.message || e); b.disabled = false; }
    }));
    host.querySelectorAll('[data-ad-stop]').forEach(b => b.addEventListener('click', async () => {
      b.disabled = true;
      try { await ctx.Backend.setCampaignStatus(b.dataset.adStop, 'approved'); await paintAds(view); }
      catch (e) { alert(e.message || e); b.disabled = false; }
    }));
    host.querySelectorAll('[data-ad-edit]').forEach(b => b.addEventListener('click', () => {
      const c = list.find(x => x.id === b.dataset.adEdit); if (!c) return;
      const slot = view.querySelector('#ad-form');
      slot.innerHTML = adFormHTML(c);
      wireAdForm(view, slot, c);
      slot.closest('details').open = true;
      slot.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
  }

  async function paintAdReport(view) {
    const { esc } = ctx;
    const host = view.querySelector('#ad-report'); if (!host) return;
    let rows = [];
    try { rows = await ctx.Backend.adReport(adFrom, adTo); }
    catch (e) { host.innerHTML = `<p class="muted">${esc(e.message || e)}</p>`; return; }
    const withAny = rows.filter(r => r.impressions);
    host.innerHTML = `
      <div class="card">
        <h3 class="card-title">What the sponsor is told</h3>
        <div class="ad-range">
          <label class="wl-f"><span>From</span><input type="date" class="sel" id="ad-from" value="${esc(adFrom)}"></label>
          <label class="wl-f"><span>To</span><input type="date" class="sel" id="ad-to" value="${esc(adTo)}"></label>
          <button class="btn btn-ghost btn-sm" id="ad-csv">Download CSV</button>
        </div>
        <p class="tiny muted"><strong>Doctors</strong> is the number to quote: distinct accounts, counted
          once per day each, enforced by the database rather than by the browser. <strong>Impressions</strong>
          is the same thing totalled over the period. A candidate who opens AUREUM ten times in a day
          is one doctor and one impression that day.</p>
        ${withAny.length ? `<div class="table-scroll"><table class="table">
          <thead><tr><th>Sponsor</th><th>Doctors</th><th>Impressions</th><th>Watched to the end</th><th>Approved by</th></tr></thead>
          <tbody>${withAny.map(r => `<tr>
            <td>${esc(r.sponsor || '—')}<div class="muted tiny">${esc(r.title || '')}</div></td>
            <td><strong>${r.people.toLocaleString()}</strong></td>
            <td>${r.impressions.toLocaleString()}</td>
            <td>${r.completed.toLocaleString()} <span class="tiny muted">(${r.impressions
              ? Math.round((r.completed / r.impressions) * 100) : 0}%)</span></td>
            <td class="muted tiny">${r.approvedAt ? esc(String(r.approvedAt).slice(0, 10)) : '—'}</td>
          </tr>`).join('')}</tbody></table></div>`
          : '<p class="muted">Nothing was shown in this period.</p>'}
      </div>`;
    const redraw = async () => {
      adFrom = view.querySelector('#ad-from').value || adFrom;
      adTo = view.querySelector('#ad-to').value || adTo;
      await paintAdReport(view);
    };
    view.querySelector('#ad-from')?.addEventListener('change', redraw);
    view.querySelector('#ad-to')?.addEventListener('change', redraw);
    view.querySelector('#ad-csv')?.addEventListener('click', () => downloadAdCsv(rows));
  }

  /** The thing actually e-mailed to a drug company. Per campaign, then
      per day, so they can check it against their own expectations. */
  function downloadAdCsv(rows) {
    const q = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const out = [['Sponsor', 'Campaign', 'Day', 'Doctors that day', 'Watched to the end'].map(q).join(',')];
    rows.filter(r => r.impressions).forEach(r => {
      r.byDay.forEach(d => out.push([r.sponsor, r.title, d.day, d.n, ''].map(q).join(',')));
      out.push([r.sponsor, r.title, 'TOTAL ' + adFrom + ' to ' + adTo, r.people, r.completed].map(q).join(','));
    });
    const blob = new Blob([out.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `aureum-sponsors-${adFrom}-to-${adTo}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function renderCoursesSection(view) {
    const { esc } = ctx;
    view.innerHTML = `
      <section class="page">
        <header data-animate>
          ${backLink}
          <p class="kicker">COURSES</p>
          <h1 class="page-title">The exams AUREUM prepares people for</h1>
          <p class="muted">Every piece of content belongs to one or more of these, and every candidate is on one.
            A course can be built and filled long before it is opened — until <strong>Open</strong> is ticked
            nobody can choose it and nothing tagged to it reaches anybody.</p>
        </header>
        <div id="co-list" data-animate><p class="muted">Loading…</p></div>
        <div class="card" data-animate>
          <details class="dev-collapse" id="co-new-wrap">
            <summary><span class="card-title">Open a new course</span><span class="dc-caret">▸</span></summary>
            <div id="co-form"></div>
          </details>
        </div>
      </section>`;
    ctx.FX.viewIn(view);
    await paintCourses(view);
    view.querySelector('#co-form').innerHTML = courseForm(null);
    wireCourseForm(view, view.querySelector('#co-form'), null);
  }

  function courseForm(t) {
    const { esc } = ctx;
    const v = t || { id: '', name: '', short: '', stage: 'pg-exit', speciality: '',
      subjects: [], sort: 10, isLive: false, isFree: false, positions: [], priceLkr: null, billingPeriod: 'month' };
    return `
      <div class="co-form">
        <label class="field"><span>Short code</span>
          <input type="text" class="sel" data-cf="id" value="${esc(v.id)}" placeholder="mbbs-final"
            ${t ? 'readonly' : ''}>
          <span class="tiny muted">${t ? 'The code cannot change — content is tagged with it.'
            : 'Lower case, no spaces. Content is tagged with this forever, so choose it once.'}</span></label>
        <label class="field"><span>Full name</span>
          <input type="text" class="sel" data-cf="name" value="${esc(v.name)}"
            placeholder="Final MBBS — Sri Lanka"></label>
        <label class="field"><span>Short name — what a candidate sees on a chip</span>
          <input type="text" class="sel" data-cf="short" value="${esc(v.short)}" placeholder="Final MBBS"></label>
        <label class="field"><span>Stage</span>
          <select class="sel" data-cf="stage">
            ${STAGES.map(s => `<option value="${s.id}"${v.stage === s.id ? ' selected' : ''}>${esc(s.label)}</option>`).join('')}
          </select></label>
        <label class="field"><span>Speciality — one word, or blank when the course covers several</span>
          <input type="text" class="sel" data-cf="speciality" value="${esc(v.speciality || '')}" placeholder="obgyn">
          <span class="tiny muted">When a course has one speciality, content published to it takes this as its
            subject automatically.</span></label>
        <div class="field"><span>Subjects — tick several and candidates get a subject filter in every bank</span>
          <div class="co-subs">
            ${SUBJECTS.map(s => `<label class="co-sub"><input type="checkbox" data-cf-sub="${s}"
              ${(v.subjects || []).includes(s) ? 'checked' : ''}> ${esc(s)}</label>`).join('')}
          </div></div>
        <label class="field"><span>What its candidates are called — one per line</span>
          <textarea class="dev-textarea co-pos" data-cf="positions" rows="3"
            placeholder="Registrar&#10;Senior Registrar">${esc((v.positions || []).join('\n'))}</textarea>
          <span class="tiny muted">Leave empty to use the app's own list. A final MBBS candidate is a student,
            not a registrar — this is where that is said.</span></label>
        <label class="field"><span>Order in the list</span>
          <input type="number" class="sel" data-cf="sort" value="${Number(v.sort) || 0}"></label>
        <div class="pref-toggles">
          <label class="pref-toggle">
            <span><strong>Open</strong><br><span class="muted tiny">Candidates can choose it. Leave off while
              you are still filling it with content.</span></span>
            <label class="dev-flag"><input type="checkbox" data-cf="isLive" ${v.isLive ? 'checked' : ''}><span></span></label>
          </label>
          <label class="pref-toggle">
            <span><strong>Free</strong><br><span class="muted tiny">Readable by anyone signed in, with no
              entitlement. Untick and only an <em>active</em> enrolment opens it.</span></span>
            <label class="dev-flag"><input type="checkbox" data-cf="isFree" ${v.isFree ? 'checked' : ''}><span></span></label>
          </label>
        </div>
        <div class="co-price">
          <label class="field"><span>Price in rupees — what a subscription costs</span>
            <input type="number" class="sel" data-cf="priceLkr" min="1" step="1" value="${v.priceLkr == null ? '' : esc(v.priceLkr)}" placeholder="2500">
            <span class="tiny muted">Blank means it cannot be bought. A free course is never charged for, whatever is here.
              A new price applies to new subscriptions; PayHere keeps charging existing ones what they agreed to.</span></label>
          <label class="field"><span>Charged every</span>
            <select class="sel" data-cf="billingPeriod">
              <option value="month"${v.billingPeriod !== 'year' ? ' selected' : ''}>month</option>
              <option value="year"${v.billingPeriod === 'year' ? ' selected' : ''}>year</option>
            </select></label>
        </div>
        <button class="btn btn-gold" data-cf-save>${t ? 'Save changes' : 'Create course'}</button>
        <p class="dev-row-msg" data-cf-msg></p>
      </div>`;
  }

  function wireCourseForm(view, host, existing) {
    host.querySelector('[data-cf-save]').addEventListener('click', async e => {
      const btn = e.currentTarget, msg = host.querySelector('[data-cf-msg]');
      const g = k => host.querySelector(`[data-cf="${k}"]`);
      const t = {
        id: String(g('id').value || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '-'),
        name: g('name').value.trim(),
        short: g('short').value.trim(),
        stage: g('stage').value,
        speciality: g('speciality').value.trim() || null,
        subjects: [...host.querySelectorAll('[data-cf-sub]')].filter(x => x.checked).map(x => x.dataset.cfSub),
        positions: g('positions').value.split('\n').map(s => s.trim()).filter(Boolean),
        sort: Number(g('sort').value) || 0,
        isLive: g('isLive').checked,
        isFree: g('isFree').checked,
        priceLkr: g('priceLkr').value.trim() === '' ? null : Number(g('priceLkr').value),
        billingPeriod: g('billingPeriod').value === 'year' ? 'year' : 'month'
      };
      if (t.priceLkr != null && !(t.priceLkr > 0)) {
        msg.textContent = 'A price has to be more than nothing — or leave it blank.';
        msg.className = 'dev-row-msg bad'; return;
      }
      /* A course with no id, name or short name is three blank chips and a
         bank nobody can identify. Refuse it here rather than storing it. */
      if (!t.id || !t.name || !t.short) {
        msg.textContent = 'A course needs a code, a name and a short name.';
        msg.className = 'dev-row-msg bad'; return;
      }
      if (!existing && Course.byId(t.id)) {
        msg.textContent = `There is already a course called “${t.id}”. Edit it above instead.`;
        msg.className = 'dev-row-msg bad'; return;
      }
      btn.disabled = true; msg.textContent = 'Saving…'; msg.className = 'dev-row-msg muted';
      try {
        await ctx.Backend.saveTrack(t);
        Course.bust(); await Course.load();
        msg.textContent = '✓ Saved.'; msg.className = 'dev-row-msg good';
        await paintCourses(view);
        if (!existing) {
          /* The blank form is put back for the next course — which wipes
             the message that was in it, so the confirmation is moved
             somewhere that survives the reset. */
          host.innerHTML = courseForm(null);
          wireCourseForm(view, host, null);
          const m2 = host.querySelector('[data-cf-msg]');
          m2.textContent = `✓ “${t.short}” created${t.isLive ? ' and open' : ' — tick Open when it is ready'}.`;
          m2.className = 'dev-row-msg good';
          view.querySelector('#co-new-wrap').open = false;
        }
      } catch (err) {
        msg.textContent = err.message || String(err); msg.className = 'dev-row-msg bad';
      } finally { btn.disabled = false; }
    });
  }

  async function paintCourses(view) {
    const { esc } = ctx;
    const host = view.querySelector('#co-list');
    let all = [];
    try { Course.bust(); await Course.load(); all = Course.all(); }
    catch (e) { host.innerHTML = `<p class="bad">${esc(e.message || e)}</p>`; return; }
    if (!all.length) {
      host.innerHTML = `<div class="card"><p class="muted">No courses yet — run
        <code>supabase/schema.sql</code>, which seeds the first one.</p></div>`;
      return;
    }
    host.innerHTML = all.map(t => `
      <div class="card co-card">
        <details class="dev-collapse">
          <summary>
            <span class="card-title">${esc(t.short)}
              <span class="co-pill ${t.isLive ? 'is-live' : ''}">${t.isLive ? 'Open' : 'Being built'}</span>
              ${t.isFree ? `<span class="co-pill">Free</span>` : `<span class="co-pill is-paid">Paid${t.priceLkr ? ' · LKR ' + esc(Number(t.priceLkr).toLocaleString('en-LK')) + '/' + (t.billingPeriod === 'year' ? 'yr' : 'mo') : ' · no price'}</span>`}</span>
            <span class="dc-caret">▸</span>
          </summary>
          <p class="muted">${esc(t.name)} · <code>${esc(t.id)}</code>
            ${(t.subjects || []).length ? ` · ${t.subjects.length} subjects` : ''}
            ${(t.positions || []).length ? ` · ${esc(t.positions.join(', '))}` : ''}</p>
          <div data-co-edit="${esc(t.id)}"></div>
        </details>
      </div>`).join('');
    all.forEach(t => {
      const slot = host.querySelector(`[data-co-edit="${CSS.escape(t.id)}"]`);
      slot.innerHTML = courseForm(t);
      wireCourseForm(view, slot, t);
    });
  }

  /* ================= SUBSCRIPTIONS (v149) =================
     Read-only, apart from one thing: recording a cancellation an admin made
     by hand in the PayHere portal. Live merchant APIs answer only IPs
     PayHere has whitelisted, and a Pages Function has none — so a
     candidate's "Cancel" can end up as a REQUEST, and this is where it
     waits. Until it is done in the portal, PayHere keeps charging. */
  async function renderBillingSection(view) {
    const { esc } = ctx;
    view.innerHTML = `
      <section class="page">
        <header data-animate>
          ${backLink}
          <p class="kicker">DEVELOPER · SUBSCRIPTIONS</p>
          <h1 class="page-title">Who is paying for what</h1>
          <p class="muted">Course subscriptions taken through PayHere. Prices are set on each course in
            <a href="#/dev/courses">Courses</a>. Setting up the merchant account and testing on the sandbox:
            <code>docs/PAYMENTS-SETUP.md</code>.</p>
        </header>
        <div id="bl-body" data-animate><p class="muted">Loading…</p></div>
      </section>`;
    ctx.FX.viewIn(view);
    await paintBilling(view);
  }

  async function paintBilling(view) {
    const { esc } = ctx;
    const host = view.querySelector('#bl-body');
    let rows = [];
    try { await Course.load(); rows = await ctx.Backend.listSubscriptions(); }
    catch (e) { host.innerHTML = `<div class="card"><p class="bad">${esc(e.message || e)}</p>
      <p class="muted tiny">If this says the table does not exist, run <code>supabase/schema.sql</code> (section 42).</p></div>`; return; }
    const day = iso => iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
    const live = r => (r.status === 'active' || r.status === 'cancelled') && r.currentPeriodEnd && new Date(r.currentPeriodEnd) > new Date();
    const asks = rows.filter(r => r.status === 'active' && r.cancelRequestedAt);
    const paying = rows.filter(r => r.status === 'active');
    const monthly = paying.reduce((n, r) => n + (r.period === 'year' ? r.amountLkr / 12 : r.amountLkr), 0);
    const course = id => Course.byId(id)?.short || id;
    host.innerHTML = `
      <div class="bl-stats">
        <div class="card bl-stat"><strong>${paying.length}</strong><span class="muted tiny">renewing</span></div>
        <div class="card bl-stat"><strong>${rows.filter(live).length}</strong><span class="muted tiny">with access now</span></div>
        <div class="card bl-stat"><strong>LKR ${Math.round(monthly).toLocaleString('en-LK')}</strong><span class="muted tiny">a month, renewing</span></div>
        <div class="card bl-stat ${asks.length ? 'is-warn' : ''}"><strong>${asks.length}</strong><span class="muted tiny">cancellations to finish</span></div>
      </div>
      ${asks.length ? `<div class="card bl-asks">
        <h3 class="card-title">Cancellations to finish in PayHere</h3>
        <p class="muted tiny">PayHere did not confirm these. Cancel each in the PayHere portal
          (Payments → Subscriptions, search the order id), then record it here. Until then it keeps charging.</p>
        ${asks.map(r => `<div class="bl-row" data-bl="${esc(r.id)}">
          <span><strong>${esc(r.name || r.email || r.userId)}</strong> · ${esc(course(r.trackId))}
            · <code>${esc(r.orderId)}</code>${r.gatewaySubscriptionId ? ` · PayHere <code>${esc(r.gatewaySubscriptionId)}</code>` : ''}
            <span class="muted tiny">asked ${day(r.cancelRequestedAt)}</span></span>
          <button class="btn btn-gold btn-sm" data-bl-done="${esc(r.id)}">Cancelled in PayHere ✓</button>
        </div>`).join('')}
      </div>` : ''}
      <div class="card">
        <h3 class="card-title">Every subscription</h3>
        ${rows.length ? `<div class="table-wrap"><table class="table bl-table">
          <thead><tr><th>Member</th><th>Course</th><th>Amount</th><th>Status</th><th>Access to</th><th>Order</th><th>Started</th></tr></thead>
          <tbody>${rows.map(r => `<tr>
            <td>${esc(r.name || '')}<br><span class="muted tiny">${esc(r.email || '')}</span></td>
            <td>${esc(course(r.trackId))}</td>
            <td>LKR ${esc(Number(r.amountLkr).toLocaleString('en-LK'))}/${r.period === 'year' ? 'yr' : 'mo'}</td>
            <td>${esc(r.status)}${r.cancelRequestedAt && r.status === 'active' ? ' · cancel asked' : ''}${r.mode === 'sandbox' ? ' <span class="co-pill">TEST</span>' : ''}</td>
            <td>${day(r.currentPeriodEnd)}</td>
            <td><code class="tiny">${esc(r.orderId)}</code></td>
            <td>${day(r.createdAt)}</td>
          </tr>`).join('')}</tbody></table></div>`
          : '<p class="muted">Nobody has subscribed yet.</p>'}
      </div>`;
    host.querySelectorAll('[data-bl-done]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Record this as cancelled? Do this only once it is cancelled in the PayHere portal.')) return;
      b.disabled = true;
      try { await ctx.Backend.markSubscriptionCancelled(b.dataset.blDone); await paintBilling(view); }
      catch (e) { b.disabled = false; alert(e.message || String(e)); }
    }));
  }

  async function renderCpdSection(view) {
    const { esc } = ctx;
    view.innerHTML = `
      <section class="page">
        ${backLink}
        <header data-animate>
          <p class="kicker">DEVELOPER · CPD IMPORTER</p>
          <h1 class="page-title">CPD volumes</h1>
          <p class="muted">TOG self-assessment sets in <code>ogr-cpd-v1</code> (true/false) or <code>ogr-cpd-v2</code>
            (true/false + SBA) JSON. Source folder:
            <code>${esc(ctx.cfg.drive.cpdFolderId || '(set drive.cpdFolderId)')}</code>. Published volumes appear in
            <strong>Library → CPD</strong>, for users you have granted the <strong>CPD</strong> flag in
            <a class="link" href="#/dev/users">Users &amp; access</a> and who have switched it on in their Profile.</p>
        </header>
        <div class="dev-toolbar" data-animate>
          <button class="btn btn-gold" id="cp-scan">Scan Drive for CPD volumes</button>
          <span class="dev-status" id="cp-status"></span>
        </div>
        <div id="cp-list" data-animate></div>

        <div class="card" data-animate>
          <details class="dev-collapse">
            <summary><span class="card-title">Published volumes (<span id="cp-pub-count">…</span>)</span><span class="dc-caret">▸</span></summary>
            <div id="cp-published"></div>
          </details>
        </div>

        <div class="card" data-animate>
          <details class="dev-collapse">
            <summary><span class="card-title">Paste a volume manually</span><span class="dc-caret">▸</span></summary>
            <textarea id="cp-paste" class="dev-textarea" placeholder='{ "schema": "ogr-cpd-v1", "volume": "Volume 23, Issue 1", "sections": [ … ] }'></textarea>
            <button class="btn btn-primary" id="cp-paste-btn" style="margin-top:12px">Validate &amp; publish</button>
            <div id="cp-paste-result"></div>
          </details>
        </div>
      </section>`;
    view.querySelector('#cp-scan').addEventListener('click', scanCpd);
    view.querySelector('#cp-paste-btn').addEventListener('click', pasteCpd);
    await refreshCpdPublished(view);
    ctx.FX.viewIn(view);
  }

  async function refreshCpdPublished(view) {
    const list = (await ctx.Backend.getCpdVolumes().catch(() => [])) || [];
    const host = view.querySelector('#cp-published'), count = view.querySelector('#cp-pub-count');
    if (count) count.textContent = list.length;
    if (!host) return;
    host.innerHTML = list.length ? `<div class="table-scroll"><table class="table">
      <thead><tr><th>Volume</th><th>Topics</th><th>Questions</th><th>SBA</th><th></th></tr></thead>
      <tbody>${list.map(v => { const c = cpdCounts(v); return `<tr>
        <td>${ctx.esc(v.volume || v.id)}</td><td class="muted">${c.secs}</td><td class="muted">${c.qs}</td><td class="muted">${c.sba || '—'}</td>
        <td><button class="link-btn" data-unpub-cpd="${ctx.esc(v.id)}">unpublish</button></td></tr>`; }).join('')}</tbody>
    </table></div>` : `<p class="muted">No CPD volumes published yet.</p>`;
    host.querySelectorAll('[data-unpub-cpd]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Unpublish this CPD volume? Answers already given are kept.')) return;
      await ctx.Backend.unpublishCpdVolume(b.dataset.unpubCpd);
      if (typeof CPD !== 'undefined') CPD.bustVolumes();
      await refreshCpdPublished(view);
    }));
  }

  async function scanCpd() {
    const status = document.getElementById('cp-status'), list = document.getElementById('cp-list');
    status.textContent = 'Scanning…'; list.innerHTML = '';
    let files = [];
    try {
      const base = ctx.cfg.drive.apiBase;
      const fid = ctx.cfg.drive.cpdFolderId;
      if (!fid) throw new Error('drive.cpdFolderId is not set in config.js.');
      const res = await fetch(`${base}?action=list&folderId=${encodeURIComponent(fid)}`, { cache: 'no-cache' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      files = data.files || [];
    } catch (e) { status.innerHTML = `<span class="bad">${ctx.esc(e.message || e)}</span>`; return; }

    const published = (await ctx.Backend.getCpdVolumes().catch(() => [])) || [];
    const pubIds = new Set(published.map(v => v.id));
    const staged = [], rejected = [];
    for (const f of files) {
      let doc = f.volume && typeof f.volume === 'object' ? f.volume : (f.paper || f.deck || null);
      if (!doc && f.id) { try { const r = await fetch(`${ctx.cfg.drive.apiBase}?action=file&id=${encodeURIComponent(f.id)}`); doc = await r.json(); } catch { doc = null; } }
      if (!doc || !Array.isArray(doc.sections)) continue;                 // not a CPD file at all
      if (doc.schema && !CPD_SCHEMAS.includes(doc.schema)) continue;      // someone else's schema
      const errs = validateCpdVolume(doc);
      if (errs.length) { rejected.push({ name: f.name || doc.volume || 'file', errs }); continue; }
      doc.id = cpdId(doc);
      if (!pubIds.has(doc.id)) staged.push(doc);
    }
    status.innerHTML = `${files.length} file${files.length !== 1 ? 's' : ''} · <strong>${staged.length} new volume${staged.length !== 1 ? 's' : ''}</strong>` +
      (rejected.length ? ` · <span class="bad">${rejected.length} rejected</span>` : '');
    list.innerHTML = '';
    if (rejected.length) {
      list.innerHTML += rejected.map(r => `<div class="dev-row card">
        <p class="dev-file">⚠ ${ctx.esc(r.name)}</p>
        <p class="dev-row-msg bad">${r.errs.slice(0, 6).map(ctx.esc).join('<br>')}</p></div>`).join('');
    }
    if (!staged.length) {
      list.innerHTML += `<p class="muted">No new CPD volumes found (already published, or the folder holds other schemas).</p>`;
      return;
    }
    list.innerHTML += staged.map((d, i) => { const c = cpdCounts(d); return `
      <div class="dev-row card" data-ci="${i}">
        <div class="dev-row-head">
          <div><p class="dev-file">📖 ${ctx.esc(d.volume || d.id)}</p>
            <p class="muted tiny">${c.secs} topics · ${c.qs} questions${c.sba ? ` (${c.qs - c.sba} true/false · ${c.sba} SBA)` : ''}${d.doi ? ' · DOI ' + ctx.esc(d.doi) : ''}</p>
            <p class="muted tiny">${(d.sections || []).map(x => ctx.esc(x.topic || x.id)).join(' · ')}</p></div>
          <button class="btn btn-gold btn-sm" data-cp-approve="${i}">Publish</button>
        </div><p class="dev-row-msg" data-cp-msg="${i}"></p>
      </div>`; }).join('');
    staged.forEach((d, i) => document.querySelector(`[data-cp-approve="${i}"]`).addEventListener('click', async e => {
      const msg = document.querySelector(`[data-cp-msg="${i}"]`);
      e.target.disabled = true; msg.textContent = 'Publishing…'; msg.className = 'dev-row-msg muted';
      try {
        await ctx.Backend.publishCpdVolume(d);
        if (typeof CPD !== 'undefined') CPD.bustVolumes();
        msg.textContent = '✓ Published to Library → CPD.'; msg.className = 'dev-row-msg good';
        await refreshCpdPublished(document.getElementById('view'));
      } catch (err) { msg.textContent = err.message || String(err); msg.className = 'dev-row-msg bad'; e.target.disabled = false; }
    }));
  }

  async function pasteCpd() {
    const ta = document.getElementById('cp-paste'), out = document.getElementById('cp-paste-result');
    let d; try { d = JSON.parse(ta.value); } catch (e) { out.innerHTML = `<p class="bad">Invalid JSON: ${ctx.esc(e.message)}</p>`; return; }
    const errs = validateCpdVolume(d);
    if (errs.length) { out.innerHTML = `<p class="bad">${errs.slice(0, 10).map(ctx.esc).join('<br>')}</p>`; return; }
    d.id = cpdId(d);
    try {
      await ctx.Backend.publishCpdVolume(d);
      if (typeof CPD !== 'undefined') CPD.bustVolumes();
      const c = cpdCounts(d);
      out.innerHTML = `<p class="good">✓ Published “${ctx.esc(d.volume || d.id)}” — ${c.secs} topics, ${c.qs} statements.</p>`;
      await refreshCpdPublished(document.getElementById('view'));
    } catch (e) { out.innerHTML = `<p class="bad">${ctx.esc(e.message || e)}</p>`; }
  }

  /* ---------------- Drive access ---------------- */

  async function fetchDriveIndex() {
    const base = ctx.cfg.drive.apiBase;
    // Try the live Cloudflare function first. If the SERVER answers with an
    // error, surface its real message (e.g. "GOOGLE_API_KEY is not
    // configured") — hiding it behind a generic fallback made this
    // impossible to diagnose.
    let liveError = null;
    try {
      const res = await fetch(`${base}?action=list&folderId=${encodeURIComponent(ctx.cfg.drive.folderId)}`, { cache: 'no-cache' });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return (data.files || []).map(normaliseDriveFile);
      liveError = data.error || `HTTP ${res.status}`;
    } catch (e) { liveError = 'network: ' + (e.message || e); }
    // Fallback: bundled snapshot generated at build time.
    try {
      const snap = await fetch('data/drive-index.json', { cache: 'no-cache' });
      if (snap.ok) { const data = await snap.json(); return (data.files || []).map(normaliseDriveFile); }
    } catch { /* no snapshot either */ }
    throw new Error('Drive scan failed — ' + liveError);
  }

  async function fetchDriveFile(id) {
    const base = ctx.cfg.drive.apiBase;
    const res = await fetch(`${base}?action=file&id=${encodeURIComponent(id)}`, { cache: 'no-cache' });
    if (!res.ok) throw new Error('Could not fetch file content from the Drive function.');
    return res.json();
  }

  function normaliseDriveFile(f) {
    return {
      key: f.key || f.id,
      id: f.id,
      title: f.title || f.name,
      folder: f.folder || '',
      owner: f.owner || '',
      paper: f.paper || null,                       // present in snapshot / if function inlines content
      counts: f.counts || (f.paper ? { sba: ctx.Data.countSBA(f.paper), emq: ctx.Data.countEMQ(f.paper), tf: ctx.Data.countTF(f.paper) } : null),
      classification: f.classification || null
    };
  }

  /* The station editor is used from two places now: this console, and the
     Station editor tab in the OSCE section, which candidates can reach. That
     second caller has never gone through render(), so `ctx` is empty — fill
     it in from the globals rather than requiring the console to have been
     opened first. */
  function openOsceEditor(host, station, colls, onSaved) {
    if (!ctx) ctx = { cfg: window.AUREUM_CONFIG || {}, Data: typeof Data !== 'undefined' ? Data : null,
      Backend, esc: s => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
      FX: typeof FX !== 'undefined' ? FX : { viewIn() {} } };
    return osceEditor(host, station, colls, onSaved);
  }

  /* ================= DEVELOPER · CASE DISCUSSIONS =================

     A case file is a whole long case: the vignette, the phases with what a
     complete answer to each contains, and the viva questions with their
     model answers. It is the most valuable document in the system and the
     most dangerous to get wrong, so nothing is published without passing
     validation — a case with no `expect` items cannot be marked, and a
     case with questions but no model answers marks against nothing.

     Three ways in, because the JSON comes from three places in practice:
     the shared Drive folder, a file on the iPad, or pasted straight out of
     a chat window. */

  const CASE_SCHEMA = 'aureum-case-v1';

  function validateCase(d) {
    const e = [];
    if (!d || typeof d !== 'object') return ['That is not a JSON object.'];
    if (!d.topic) e.push('No "topic".');
    if (!d.vignette) e.push('No "vignette" — the patient the candidate saw.');
    const ph = Array.isArray(d.phases) ? d.phases : [];
    if (!ph.length) e.push('No "phases" — a case with no phases cannot be run.');
    ph.forEach((p, i) => {
      if (!p.id) e.push(`Phase ${i + 1} has no "id".`);
      if (!p.ask && !p.id) e.push(`Phase ${i + 1} has nothing to ask.`);
      /* A phase with no expectations is a phase that cannot be marked — it
         would silently score zero out of zero and look like a pass. */
      if (p.id !== 'viva' && !(p.expect || []).length) {
        e.push(`Phase "${p.id || i + 1}" has no "expect" list, so nothing in it can be marked.`);
      }
    });
    const qs = Array.isArray(d.questions) ? d.questions : [];
    qs.forEach((q, i) => {
      if (!q.q) e.push(`Question ${i + 1} has no "q".`);
      if (!q.model) e.push(`Question ${i + 1} has no "model" answer to mark against.`);
    });
    if (!qs.length && ph.some(p => p.id === 'viva')) e.push('There is a viva phase but no questions to ask in it.');
    return e;
  }

  const caseId = d => String(d.id || d.topic || 'case').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

  async function renderCasesSection(view) {
    const { esc } = ctx;
    view.innerHTML = `
      <section class="page">
        ${backLink}
        <header data-animate>
          <p class="kicker">DEVELOPER · CASE IMPORTER</p>
          <h1 class="page-title">Case discussions</h1>
          <p class="muted">Long cases in <code>${CASE_SCHEMA}</code> JSON — a vignette, the phases with what a
            complete answer contains, and viva questions with model answers. Published cases appear in the
            <strong>Cases</strong> tab, for the accounts that have been granted it.
            Source folder: <code>${esc(ctx.cfg.drive.caseFolderId || '(set drive.caseFolderId)')}</code>.</p>
        </header>

        <div class="card" data-animate>
          <h3 class="card-title">📥 Import</h3>
          <div class="dev-inline">
            <button class="btn btn-gold" id="cs-scan">🔍 Scan the Drive folder</button>
            <label class="btn btn-ghost" style="cursor:pointer">📄 Choose files
              <input type="file" id="cs-files" accept="application/json,.json" multiple hidden></label>
            ${/* The last bank without them. Cases were the one importer
                  that could only ever file under the editor's own
                  course. */''}
            <label class="wl-f" style="max-width:240px" id="cs-track-wrap" hidden><span>Course</span>
              <select class="sel" id="cs-import-track"></select></label>
            <label class="wl-f" style="max-width:240px" id="cs-subject-wrap" hidden><span>Subject</span>
              <select class="sel" id="cs-import-subject"></select></label>
          </div>
          <details class="dev-collapse" style="margin-top:14px">
            <summary><span class="card-title">Or paste the JSON</span><span class="dc-caret">▸</span></summary>
            <p class="muted tiny">One case object, or an array of them.</p>
            <textarea id="cs-paste" rows="8" class="dev-json" placeholder='{ "id": "case-...", "topic": "...", ... }'></textarea>
            <button class="btn btn-ghost btn-sm" id="cs-paste-go">Stage it</button>
          </details>
          <span class="dev-status" id="cs-status"></span>
          <div id="cs-list"></div>
        </div>

        <div class="card" data-animate>
          <h3 class="card-title">📚 Published</h3>
          <div id="cs-published"><p class="muted">Loading…</p></div>
        </div>

        <details class="dev-collapse card" data-animate>
          <summary><span class="card-title">What a case file looks like</span><span class="dc-caret">▸</span></summary>
          <pre class="dev-json-ex">${esc(CASE_EXAMPLE)}</pre>
        </details>
      </section>`;
    ctx.FX?.viewIn?.(view);

    view.querySelector('#cs-scan').addEventListener('click', scanCases);
    await fillCoursePicker(view, '#cs-track-wrap', '#cs-import-track');
    await fillSubjectPicker(view, '#cs-subject-wrap', '#cs-import-subject', '#cs-import-track');
    view.querySelector('#cs-files').addEventListener('change', async e => {
      const out = [];
      for (const f of [...e.target.files]) {
        try { out.push(...asCaseArray(JSON.parse(await f.text()))); }
        catch { stageMsg(`<span class="bad">${ctx.esc(f.name)} is not valid JSON.</span>`); }
      }
      stageCases(out);
      e.target.value = '';
    });
    view.querySelector('#cs-paste-go').addEventListener('click', () => {
      const raw = view.querySelector('#cs-paste').value.trim();
      if (!raw) return;
      try { stageCases(asCaseArray(JSON.parse(raw))); }
      catch (err) { stageMsg(`<span class="bad">That is not valid JSON — ${ctx.esc(err.message)}</span>`); }
    });
    await refreshCasesPublished(view);
  }

  const asCaseArray = d => Array.isArray(d) ? d : (Array.isArray(d?.cases) ? d.cases : [d]);
  const stageMsg = html => { const el = document.getElementById('cs-status'); if (el) el.innerHTML = html; };

  async function scanCases() {
    stageMsg('Scanning…');
    document.getElementById('cs-list').innerHTML = '';
    let files = [];
    try {
      const base = ctx.cfg.drive.apiBase, fid = ctx.cfg.drive.caseFolderId;
      if (!fid) throw new Error('No caseFolderId is set in js/config.js.');
      const res = await fetch(`${base}?action=list&folderId=${encodeURIComponent(fid)}`, { cache: 'no-cache' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      files = data.files || [];
    } catch (e) { stageMsg(`<span class="bad">${ctx.esc(e.message || e)}</span>`); return; }

    const out = [];
    for (const f of files) {
      let doc = f.paper || f.deck || f.case || null;
      if (!doc && f.id) {
        try { const r = await fetch(`${ctx.cfg.drive.apiBase}?action=file&id=${encodeURIComponent(f.id)}`); doc = await r.json(); }
        catch { doc = null; }
      }
      if (doc) out.push(...asCaseArray(doc));
    }
    stageMsg(`${files.length} file${files.length !== 1 ? 's' : ''} in the folder.`);
    stageCases(out);
  }

  /** Show what was found, valid and invalid alike — a rejected case must say why. */
  async function stageCases(docs) {
    const list = document.getElementById('cs-list');
    const good = [], bad = [];
    for (const d of docs) {
      if (!d || typeof d !== 'object') continue;
      const errs = validateCase(d);
      if (errs.length) bad.push({ d, errs }); else { d.id = caseId(d); good.push(d); }
    }
    const published = (await ctx.Backend.getCases().catch(() => [])) || [];
    const have = new Set(published.map(p => p.id));

    if (!good.length && !bad.length) { list.innerHTML = '<p class="muted">Nothing to import.</p>'; return; }
    list.innerHTML = `
      ${good.map((d, i) => `
        <div class="dev-row card">
          <div class="dev-row-head">
            <div><p class="dev-file">🩺 ${ctx.esc(d.topic)}${have.has(d.id) ? ' <span class="muted tiny">· replaces the published one</span>' : ''}</p>
              <p class="muted tiny">${(d.phases || []).length} phases · ${(d.questions || []).length} viva questions ·
                ${(d.phases || []).reduce((n, p) => n + (p.expect || []).length, 0)} expected items ·
                ${d.minutes || 30} min · <code>${ctx.esc(d.id)}</code></p></div>
            <button class="btn btn-gold btn-sm" data-cs-pub="${i}">${have.has(d.id) ? 'Replace' : 'Publish'}</button>
          </div><p class="dev-row-msg" data-cs-msg="${i}"></p>
        </div>`).join('')}
      ${bad.map(b => `
        <div class="dev-row card">
          <div class="dev-row-head">
            <div><p class="dev-file">⚠️ ${ctx.esc(b.d.topic || '(no topic)')}</p>
              <p class="muted tiny">Not imported — a case that cannot be marked would score zero out of zero and look like a pass.</p></div>
          </div>
          <ul class="dev-errs">${b.errs.map(x => `<li class="bad">${ctx.esc(x)}</li>`).join('')}</ul>
        </div>`).join('')}`;

    good.forEach((d, i) => document.querySelector(`[data-cs-pub="${i}"]`).addEventListener('click', async e => {
      const msg = document.querySelector(`[data-cs-msg="${i}"]`);
      e.target.disabled = true; msg.textContent = 'Publishing…'; msg.className = 'dev-row-msg muted';
      try {
        stampCourse(d, '#cs-import-track', '#cs-import-subject');
        await ctx.Backend.publishCase(d);
        if (typeof Cases !== 'undefined') Cases.bustCases();
        msg.textContent = '✓ Published to the Cases tab.'; msg.className = 'dev-row-msg good';
        await refreshCasesPublished(document.getElementById('view'));
      } catch (err) { msg.textContent = err.message || String(err); msg.className = 'dev-row-msg bad'; e.target.disabled = false; }
    }));
  }

  async function refreshCasesPublished(view) {
    const host = (view || document).querySelector('#cs-published');
    if (!host) return;
    let list = [];
    try { list = (await ctx.Backend.getCases()) || []; }
    catch (e) { host.innerHTML = `<p class="bad">${ctx.esc(e.message || e)}</p>`; return; }
    const hub = document.getElementById('hub-cases'); if (hub) hub.textContent = list.length;
    if (!list.length) { host.innerHTML = '<p class="muted">No cases published yet.</p>'; return; }
    const courses = await moveCourses();
    host.innerHTML = `<table class="dev-table"><thead><tr><th>Case</th><th>Course</th><th>Shape</th><th></th></tr></thead>
      <tbody>${list.map(c => `<tr>
        <td><strong>${ctx.esc(c.topic || c.id)}</strong><br><span class="muted tiny">${ctx.esc(c.id)}</span></td>
        <td class="muted">${tagCell(c, courses)}</td>
        <td class="muted tiny">${c.phase_count || 0} phases · ${c.q_count || 0} questions · ${c.minutes || 30} min</td>
        <td>${courses.length > 1 ? `<button class="link-btn" data-move="${ctx.esc(c.id)}" data-mv-table="case_files" data-mv-refresh="cases">move</button> ` : ''
        }<a class="link" href="#/cases/case/${encodeURIComponent(c.id)}">Open</a>
            <button class="link qr-danger" data-cs-del="${ctx.esc(c.id)}">Remove</button></td>
      </tr>`).join('')}</tbody></table>`;
    host.querySelectorAll('[data-move]').forEach(b => b.addEventListener('click', () =>
      moveRow(view || document, host, b, list.find(x => x.id === b.dataset.move), courses)));
    host.querySelectorAll('[data-cs-del]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Remove that case? Discussions already marked against it keep their reports.')) return;
      await ctx.Backend.unpublishCase(b.dataset.csDel);
      if (typeof Cases !== 'undefined') Cases.bustCases();
      await refreshCasesPublished(view);
    }));
  }

  /* The six components a PGIM Part II long case actually runs in. A file
     may use any ids it likes and the older four-phase files still work,
     but these are the ones the stepper labels properly, so a new case
     should use them. */
  const CASE_EXAMPLE = `{
  "id": "case-anaemia-pregnancy",
  "topic": "Iron deficiency anaemia in pregnancy",
  "vignette": "26-year-old, second pregnancy, 30 weeks, Hb 8.2 g/dl on routine antenatal FBC…",
  "minutes": 30,
  "phases": [
    { "id": "history", "minutes": 8, "ask": "Present your patient.",
      "expect": ["Introduction: age, parity, POA, how the anaemia was identified",
                 "Aetiology screen: diet, PR bleeding, worms, malabsorption, family history"] },
    { "id": "summary", "minutes": 2, "ask": "Summarise the history for me.",
      "expect": ["One or two sentences: who she is, how far on, and the one problem"] },
    { "id": "examination", "minutes": 4, "ask": "What did you find on examination?",
      "expect": ["General: pallor, koilonychia, glossitis, pulse and BP",
                 "Abdominal: SFH against dates, lie and presentation, fetal heart"] },
    { "id": "problems", "minutes": 4, "ask": "Your problem list and differential diagnosis.",
      "expect": ["Problem 1: symptomatic anaemia at 30 weeks",
                 "Differential: iron deficiency, thalassaemia trait, chronic disease, blood loss"] },
    { "id": "discussion", "minutes": 10,
      "ask": "How would you investigate and manage her, and what follow-up would you arrange?",
      "expect": ["Red cell indices: MCV, MCH, MCHC",
                 "Therapeutic oral iron 100-200 mg elemental daily",
                 "Postnatal: repeat Hb, continue iron 3 months after it normalises"] },
    { "id": "viva", "minutes": 4, "ask": "Some questions to finish." }
  ],
  "questions": [
    { "phase": "viva",
      "q": "How would you differentiate iron deficiency from thalassaemia trait?",
      "model": "Both are microcytic and hypochromic, but…",
      "mustHit": ["IDA: MCV/MCH/MCHC all reduced, high RDW, pencil cells",
                  "Trait: MCHC relatively preserved, target cells"],
      "followUp": "Why check CRP alongside ferritin?" }
  ],
  "sources": ["RCOG/BSH guidance", "NICE NG201"]
}`;

  /* All five exist by here, so the move control can name any of them. */
  Object.assign(REFRESHERS, {
    papers: refreshPublished,
    osce: refreshOscePublished,
    essays: refreshEssayPublished,
    decks: refreshDecks,
    cases: refreshCasesPublished
  });

  return { render, osceEditor: openOsceEditor, validateOsce, validateCase };
})();
