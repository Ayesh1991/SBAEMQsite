/* ============================================================
   flashcards.js — spaced-repetition flashcards.

   • Decks are published by the developer (mirroring the paper
     pipeline, but a separate table) and cached on-device to spare
     Supabase egress.
   • Each card's schedule is per-user (SM-2), and is saved the moment
     a card is graded — so progress persists mid-deck ("halfway
     saving"), never only at the end.

   Card JSON: { id, question, answer, keyPoint, ... }
   Deck JSON: { topic, cards: [ card, … ] }
   ============================================================ */

const Flashcards = (() => {
  const esc = Quiz.esc;
  const DECKS_KEY = 'flashcard-decks';
  const DECKS_TTL = 15 * 60 * 1000;
  const today = () => new Date().toISOString().slice(0, 10);
  const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const isDue = st => !st || !st.due || st.due <= today();

  /* THE DECKS OF THE COURSE YOU ARE ON. Until v131 every published deck
     reached every candidate, whichever exam they were sitting — the one
     bank that never got the v116/v121 course filter. Untagged decks are
     still SHOWN, the same rule as everywhere else: unfiled is not
     irrelevant.
     A PERSONAL DECK IS NEVER FILTERED. Cards you made from your own wrong
     answers are yours, and hiding them because nobody tagged them with a
     course would be taking your own notes away from you. */
  async function decks(subject) {
    const loader = () => Backend.getFlashcardDecks().then(r => r || []);
    let published = await ((typeof Cache !== 'undefined')
      ? Cache.wrap(DECKS_KEY, DECKS_TTL, loader, { keepIfEmptied: true })
      : loader());
    try {
      await Course.load();
      published = published.filter(d => Course.fits(d) && Course.fitsSubject(d, subject || ''));
    } catch { /* a course that will not load must not empty the bank */ }
    /* THE DECKS BUILT FROM YOUR OWN MISTAKES DO NOT LIVE HERE — v134.
       They used to be merged in at the top of this list, which put a
       deck named after mock #7 beside the published revision decks and
       made the library look like a mixture of somebody's study material
       and their errors. They belong to the paper that produced them, so
       they stay on My mistakes, under Theory, where the rest of that
       work is. Flashcards.mine() is how that page asks for them. */
    return published;
  }
  /** The decks a candidate generated from their own wrong answers. */
  async function mine() {
    try { return ((await Backend.listUserDecks?.()) || []).filter(d => /^deck-ai-/.test(d.id)); }
    catch { return []; }
  }
  function bustDecks() { if (typeof Cache !== 'undefined') Cache.bust(DECKS_KEY); }

  /* ---------- SM-2 scheduling (4-button, day granularity) ---------- */

  function schedule(prev, grade) {
    // grade: 'again' | 'hard' | 'good' | 'easy'
    let ease = prev?.ease ?? 2.5;
    let reps = prev?.reps ?? 0;
    let lapses = prev?.lapses ?? 0;
    let interval;
    if (grade === 'again') {
      ease = Math.max(1.3, ease - 0.2); reps = 0; lapses += 1; interval = 0;         // reappears today
    } else if (grade === 'hard') {
      ease = Math.max(1.3, ease - 0.15);
      interval = reps === 0 ? 1 : Math.max(1, Math.round((prev?.interval || 1) * 1.2));
      reps += 1;
    } else if (grade === 'easy') {
      ease = ease + 0.15;
      interval = reps === 0 ? 4 : Math.round((prev?.interval || 1) * ease * 1.3);
      reps += 1;
    } else { // good
      interval = reps === 0 ? 1 : reps === 1 ? 6 : Math.round((prev?.interval || 1) * ease);
      reps += 1;
    }
    return { ease: Math.round(ease * 1000) / 1000, reps, lapses, interval, due: addDays(today(), interval) };
  }

  function deckStats(deck, prog) {
    let due = 0, learned = 0, fresh = 0, reviewDue = 0;
    for (const c of deck.content.cards) {
      const st = prog[c.id];
      if (!st) { fresh++; due++; }                       // new card: counts as something to do
      else {
        if ((st.reps || 0) > 0) learned++;
        if (isDue(st)) { due++; if ((st.reps || 0) > 0) reviewDue++; }   // reviewDue = learned & past its date
      }
    }
    return { total: deck.content.cards.length, due, learned, fresh, reviewDue };
  }

  /* ---------- deck list (#/cards) ---------- */

  function deckCardHTML(d, st) {
    const pct = st.total ? Math.round((st.learned / st.total) * 100) : 0;
    return `
      <a class="fc-deck" href="#/cards/${encodeURIComponent(d.id)}">
        <div class="fc-deck-top">
          ${Icon.tile('cards')}
          ${st.reviewDue ? `<span class="fc-due-badge">${st.reviewDue} to review</span>`
            : st.fresh ? `<span class="fc-new-badge">${st.fresh} new</span>`
            : `<span class="fc-done-badge">Up to date</span>`}
        </div>
        <h3 class="fc-deck-title">${esc(d.title)}</h3>
        <p class="fc-deck-source muted">${esc(d.source || '')}</p>
        <div class="fc-deck-meter"><span style="width:${pct}%"></span></div>
        <div class="fc-deck-foot">
          <span>${st.total} card${st.total === 1 ? '' : 's'}, ${st.learned} learned</span>
          <span class="fc-deck-go">Study ${Icon.svg('next')}</span>
        </div>
      </a>`;
  }
  function groupLetter(title) {
    const c = String(title || '').trim().charAt(0).toUpperCase();
    return /[A-Z]/.test(c) ? c : '#';
  }

  /* A re-render, not a hide: every number on this page — decks, cards due,
     total cards, and each filter chip — counts the decks on screen. */
  function wireSubjects(body, view, user) {
    body.querySelector('.tk-subs')?.addEventListener('click', e => {
      const b = e.target.closest('[data-sub]'); if (!b) return;
      if ((b.dataset.sub || '') === deckSubject) return;
      deckSubject = b.dataset.sub || '';
      renderList(view, user);
    });
  }

  /* Which subject the deck list is showing. Outside the render so opening
     a deck and coming back does not throw the choice away. */
  let deckSubject = '';
  async function renderList(view, user) {
    view.innerHTML = `
      <section class="page">
        <header data-animate>
          <h1 class="page-title">Flashcards</h1>
          <p class="muted">Each card comes back just before you would forget it. Your progress is saved after every card.</p>
        </header>
        <div id="fc-body"><p class="muted">Loading your decks…</p></div>
      </section>`;

    const [list, allProg] = await Promise.all([
      decks(deckSubject).catch(() => []),
      Backend.listAllCardProgress ? Backend.listAllCardProgress().catch(() => ({})) : Promise.resolve({})
    ]);
    const body = view.querySelector('#fc-body');
    let subjectBar = '';
    try { await Course.load(); subjectBar = Course.subjectBar ? Course.subjectBar(deckSubject) : ''; } catch {}
    /* AN EMPTY LIST HAS TWO CAUSES AND THEY NEED DIFFERENT SENTENCES.
       "No decks published yet" is a lie when there are decks and a chip is
       hiding them, and it sends somebody to the importer to fix a filter. */
    if (!list.length) {
      body.innerHTML = `${subjectBar}<div class="fc-empty card">${Icon.tile('cards')}
        ${deckSubject
          ? `<p>No decks under ${esc(Course.subjectName(deckSubject))} yet.</p>
             <p class="muted tiny">Choose <strong>All subjects</strong> above to see the rest.</p>`
          : `<p>No decks published yet.</p>
             <p class="muted tiny">Import flashcard JSON from the Developer tab to build your first deck.</p>`}
      </div>`;
      wireSubjects(body, view, user);
      return;
    }

    // stats + sortable model
    const rows = list.map(d => ({ d, st: deckStats(d, allProg[d.id] || {}) }))
      .sort((a, b) => a.d.title.localeCompare(b.d.title));
    const totalDue = rows.reduce((n, r) => n + r.st.due, 0);
    const totalCards = rows.reduce((n, r) => n + r.st.total, 0);

    body.innerHTML = `
      <div class="fc-summary" data-animate>
        <div class="stat-tile">${Icon.tile('cards', 'violet')}<div><strong>${rows.length}</strong><span>${rows.length === 1 ? 'Deck' : 'Decks'}</span></div></div>
        <div class="stat-tile">${Icon.tile('repeat', totalDue ? 'orange' : 'green')}<div><strong>${totalDue}</strong><span>Due now</span></div></div>
        <div class="stat-tile">${Icon.tile('list', 'blue')}<div><strong>${totalCards}</strong><span>Cards in all</span></div></div>
      </div>
      <div class="lib-search" data-animate>
        <span class="lib-search-ico">${Icon.svg('search')}</span>
        <input type="search" id="fc-search" placeholder="Search decks by name" autocomplete="off">
      </div>
      <div class="lib-filters" id="fc-filters" data-animate>
        <button class="filter-chip active" data-f="all">All <span>${rows.length}</span></button>
        <button class="filter-chip" data-f="due">Reviews due <span>${rows.filter(r => r.st.reviewDue).length}</span></button>
        <button class="filter-chip" data-f="progress">In progress <span>${rows.filter(r => r.st.learned && r.st.learned < r.st.total).length}</span></button>
        <button class="filter-chip" data-f="fresh">Not started <span>${rows.filter(r => !r.st.learned).length}</span></button>
      </div>
      <div id="fc-results" class="lib-results" hidden></div>
      <div id="fc-groups"></div>`;
    /* Drawn above the summary, because the counts in it are counts of the
       decks the chip has left. */
    if (subjectBar) body.insertAdjacentHTML('afterbegin', subjectBar);
    wireSubjects(body, view, user);

    const groupsEl = body.querySelector('#fc-groups');
    const resultsEl = body.querySelector('#fc-results');
    const filtersEl = body.querySelector('#fc-filters');
    const searchEl = body.querySelector('#fc-search');
    let filter = 'all';

    const passFilter = r => filter === 'all' ? true
      : filter === 'due' ? r.st.reviewDue > 0
      : filter === 'progress' ? (r.st.learned > 0 && r.st.learned < r.st.total)
      : /* fresh */ r.st.learned === 0;

    function drawGroups() {
      const shown = rows.filter(passFilter);
      if (!shown.length) { groupsEl.innerHTML = `<p class="muted lib-empty">No decks match this filter.</p>`; return; }
      const groups = {};
      shown.forEach(r => (groups[groupLetter(r.d.title)] || (groups[groupLetter(r.d.title)] = [])).push(r));
      const letters = Object.keys(groups).sort((a, b) => a === '#' ? 1 : b === '#' ? -1 : a.localeCompare(b));
      groupsEl.innerHTML = letters.map(L => `
        <details class="chapter-section fc-group" open>
          <summary><span class="cs-caret">${Icon.svg('chevron')}</span><span class="cs-title">${L}</span><span class="cs-count">${groups[L].length}</span></summary>
          <div class="cs-body"><div class="fc-deck-grid">${groups[L].map(r => deckCardHTML(r.d, r.st)).join('')}</div></div>
        </details>`).join('');
    }

    function drawSearch(q) {
      const hits = rows.filter(r => r.d.title.toLowerCase().includes(q) || (r.d.source || '').toLowerCase().includes(q));
      resultsEl.innerHTML = hits.length
        ? `<p class="muted lib-results-count">${hits.length} deck${hits.length > 1 ? 's' : ''} matching “${esc(q)}”</p><div class="fc-deck-grid">${hits.map(r => deckCardHTML(r.d, r.st)).join('')}</div>`
        : `<p class="muted">No decks match “${esc(q)}”.</p>`;
    }

    filtersEl.addEventListener('click', e => {
      const btn = e.target.closest('.filter-chip'); if (!btn) return;
      filtersEl.querySelectorAll('.filter-chip').forEach(b => b.classList.toggle('active', b === btn));
      filter = btn.dataset.f; drawGroups();
    });
    searchEl.addEventListener('input', () => {
      const q = searchEl.value.trim().toLowerCase();
      if (!q) { resultsEl.hidden = true; groupsEl.hidden = false; filtersEl.hidden = false; return; }
      groupsEl.hidden = true; filtersEl.hidden = true; resultsEl.hidden = false; drawSearch(q);
    });

    drawGroups();
    if (typeof gsap !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.fromTo('.fc-group', { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.45, stagger: 0.05, ease: 'power2.out' });
    }
  }

  /* ---------- study session (#/cards/:id) ---------- */

  async function renderDeck(view, deckId, user) {
    /* BOTH LISTS. The library and the mistake decks are shown in
       different places since v134, but a deck is SAT the same way
       wherever it was opened from — and the mistake decks are reached
       from My mistakes, so looking only in the library would have made
       every one of them "no longer published". */
    const list = (await decks().catch(() => [])).concat(await mine());
    const deck = list.find(d => d.id === deckId);
    if (!deck) { view.innerHTML = `<section class="page narrow"><p class="muted">That deck is no longer published. <a class="link" href="#/cards">Back to decks</a></p></section>`; return; }

    const prog = (Backend.getCardProgress ? await Backend.getCardProgress(deckId).catch(() => ({})) : {}) || {};
    // queue: due cards first, then new ones; keep original order within groups
    const dueCards = deck.content.cards.filter(c => isDue(prog[c.id]));
    const queue = (dueCards.length ? dueCards : deck.content.cards.slice()).map(c => c.id);
    const studyAhead = dueCards.length === 0;

    const s = { queue, i: 0, done: 0, again: 0, good: 0, revealed: false, total: queue.length, prog, studyAhead };

    function card() { return deck.content.cards.find(c => c.id === s.queue[s.i]); }

    /* --- navigation + flip (buttons, keys, gestures all land here) --- */
    const revealCard = () => {
      s.revealed = true;
      view.querySelector('#fc-card')?.classList.add('is-flipped');
      const g = view.querySelector('#fc-grades'); if (g) g.hidden = false;
    };
    const flipToggle = () => view.querySelector('#fc-card')?.classList.toggle('is-flipped');
    const flip = () => { if (!card()) return; if (!s.revealed) revealCard(); else flipToggle(); };
    function nav(d) {
      const j = s.i + d;
      if (j < 0 || j >= s.queue.length) return;
      s.i = j; s.revealed = false;
      paintCard();
    }

    function paintFrame() {
      view.innerHTML = `
        <section class="page narrow fc-study">
          <header class="fc-study-head" data-animate>
            <a class="back-link" href="#/cards">${Icon.svg('back')} All decks</a>
            <div class="fc-study-titles">
              <h1 class="fc-study-title">${esc(deck.title)}</h1>
              ${s.studyAhead ? `<span class="fc-ahead-chip">Nothing is due today, so this is extra practice</span>` : ''}
            </div>
          </header>
          <div class="fc-progress"><span id="fc-fill"></span></div>
          <p class="fc-counter" id="fc-counter"></p>
          <div id="fc-stage"></div>
          <div class="fc-ai" id="fc-ai">
            <button class="fc-ai-tab" id="fc-ai-tab" aria-expanded="false"><span>Ask the AI tutor about this card</span></button>
            <div class="fc-ai-panel" id="fc-ai-panel" hidden></div>
          </div>
        </section>`;
      // Gesture control, attached once to the persistent stage element:
      // swipe left/right = next/back card, swipe up/down = flip, tap = flip.
      const stage = view.querySelector('#fc-stage');
      let tX = 0, tY = 0, tT = 0;
      stage.addEventListener('touchstart', e => {
        const t = e.touches[0]; tX = t.clientX; tY = t.clientY; tT = Date.now();
      }, { passive: true });
      stage.addEventListener('touchend', e => {
        if (Date.now() - tT > 600) return;                       // slow drag ≠ swipe
        const t = e.changedTouches[0];
        const dx = t.clientX - tX, dy = t.clientY - tY;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          // Swipe left = next. If you've already seen the answer, a swipe-next
          // grades the card Easy by default (the confident "got it, move on"
          // gesture) — so flowing through a deck by swiping records real
          // progress. Swipe right still just steps back without grading.
          if (dx < 0 && s.revealed) grade('easy'); else nav(dx < 0 ? 1 : -1);
        } else if (Math.abs(dy) > 48 && Math.abs(dy) > Math.abs(dx) * 1.5) flip();
      }, { passive: true });
      wireAi();
      paintCard();
    }

    /* --- AI tutor, docked at the foot of the card ---
       A card you are drilling wants your whole attention, so the tutor stays
       a single closed strip until you ask for it; nothing about the card
       moves when it opens, because the strip lives below the grade buttons.
       Wired once against the persistent frame — the panel is re-pointed at
       whichever card is on screen rather than rebuilt with the stage. */
    function wireAi() {
      const tab = view.querySelector('#fc-ai-tab');
      const panel = view.querySelector('#fc-ai-panel');
      if (!tab || !panel || tab.dataset.wired === '1') return;
      tab.dataset.wired = '1';
      tab.addEventListener('click', () => {
        const opening = panel.hidden;
        panel.hidden = !opening;
        tab.setAttribute('aria-expanded', String(opening));
        tab.classList.toggle('is-open', opening);
        if (opening) { openAi(); panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
        else panel.innerHTML = '';
      });
    }

    /** Point the tutor at the card currently on screen. */
    function openAi() {
      const panel = view.querySelector('#fc-ai-panel');
      const c = card();
      if (!panel || !c || typeof AI === 'undefined') return;
      panel.dataset.card = c.id;
      // A flashcard has one "option" — its answer — so the tutor reads it as a
      // question with a known correct response and explains around it.
      AI.attach(panel, {
        questionKey: `card:${deckId}:${c.id}`,
        kind: 'CARD', theme: deck.title || '', stem: c.question, lead: '',
        options: [c.answer], answer: 0, chosen: null, preLettered: true,
        rationale: c.keyPoint || '', hook: c.keyPoint || '', paperTitle: deck.title || 'Flashcards'
      });
    }

    /** Called after every card change: keep an open tutor in step. */
    function refreshAi() {
      const panel = view.querySelector('#fc-ai-panel');
      const c = card();
      if (!panel || panel.hidden || !c || panel.dataset.card === c.id) return;
      panel.innerHTML = '';
      openAi();
    }

    function paintCard() {
      const c = card();
      const fill = view.querySelector('#fc-fill');
      const counter = view.querySelector('#fc-counter');
      const stage = view.querySelector('#fc-stage');
      if (fill) fill.style.width = Math.min(100, (s.total ? (s.done / s.total) * 100 : 0)) + '%';
      if (counter) counter.innerHTML = `Card <strong>${Math.min(s.i + 1, s.queue.length)}</strong> of ${s.queue.length} · <span class="good">${s.good} known</span> · <span class="bad">${s.again} to review</span>`;

      if (!c) return paintComplete();
      const st = s.prog[c.id];
      const meta = st && st.reps ? `seen ${st.reps} time${st.reps === 1 ? '' : 's'}` : 'new card';
      stage.innerHTML = `
        <div class="fc-card ${s.revealed ? 'is-flipped' : ''}" id="fc-card" data-animate>
          <div class="fc-card-inner">
            <div class="fc-face fc-front">
              <span class="fc-face-tag">Question, ${esc(meta)}</span>
              <div class="fc-qtext">${md(c.question)}</div>
              <button class="btn btn-gold fc-reveal" id="fc-reveal">Show answer</button>
            </div>
            <div class="fc-face fc-back">
              <span class="fc-face-tag">Answer</span>
              <div class="fc-atext">${md(c.answer)}</div>
              ${c.keyPoint ? `<div class="fc-keypoint">${md(c.keyPoint)}</div>` : ''}
            </div>
          </div>
        </div>
        <div class="fc-nav" id="fc-nav">
          <button class="btn btn-ghost btn-sm" id="fc-prev" ${s.i === 0 ? 'disabled' : ''} title="Previous card (←, or swipe right)">Back</button>
          <button class="btn btn-ghost btn-sm" id="fc-flip" title="Flip the card (Space, tap, or swipe up/down)">Flip</button>
          <button class="btn btn-ghost btn-sm" id="fc-next" ${s.i >= s.queue.length - 1 ? 'disabled' : ''} title="Next card (→, or swipe left)">Next</button>
        </div>
        <div class="fc-grades" id="fc-grades" ${s.revealed ? '' : 'hidden'}>
          <button class="fc-grade fc-again" data-g="again"><strong>Again</strong><span>&lt;1d</span></button>
          <button class="fc-grade fc-hard"  data-g="hard"><strong>Hard</strong><span>${previewInterval(st, 'hard')}</span></button>
          <button class="fc-grade fc-good"  data-g="good"><strong>Good</strong><span>${previewInterval(st, 'good')}</span></button>
          <button class="fc-grade fc-easy"  data-g="easy"><strong>Easy</strong><span>${previewInterval(st, 'easy')}</span></button>
        </div>
        <p class="fc-hint muted tiny">Tap the card or press <kbd>Space</kbd> to flip. Swipe or use <kbd>←</kbd> <kbd>→</kbd> to move. Press <kbd>1</kbd> to <kbd>4</kbd> to grade.</p>`;

      // After the answer is shown, tapping the card flips it back and forth
      // (question ↔ answer) as often as you like; the grade buttons stay put.
      view.querySelector('#fc-reveal')?.addEventListener('click', revealCard);
      view.querySelector('#fc-card')?.addEventListener('click', e => {
        if (e.target.closest('button')) return;
        flip();
      });
      view.querySelector('#fc-prev')?.addEventListener('click', () => nav(-1));
      view.querySelector('#fc-next')?.addEventListener('click', () => nav(1));
      view.querySelector('#fc-flip')?.addEventListener('click', flip);
      view.querySelectorAll('#fc-grades .fc-grade').forEach(b => b.addEventListener('click', () => grade(b.dataset.g)));
      if (typeof gsap !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        gsap.fromTo('#fc-card', { opacity: 0, y: 18, scale: 0.98 }, { opacity: 1, y: 0, scale: 1, duration: 0.35, ease: 'power2.out' });
      }
      refreshAi();
    }

    function previewInterval(st, g) { const n = schedule(st, g).interval; return n <= 0 ? '<1d' : n === 1 ? '1d' : n < 30 ? n + 'd' : Math.round(n / 30) + 'mo'; }

    async function grade(g) {
      const c = card(); if (!c) return;
      const next = schedule(s.prog[c.id], g);
      s.prog[c.id] = next;
      try { await Backend.saveCardProgress(deckId, c.id, next); } catch { /* saved locally in memory at least */ }
      if (g === 'again') { s.again++; s.queue.push(c.id); s.total++; }   // requeue at end this session
      else s.good++;
      s.done++; s.i++; s.revealed = false;
      paintCard();
    }

    function paintComplete() {
      const stage = view.querySelector('#fc-stage');
      view.querySelector('#fc-fill').style.width = '100%';
      const ai = view.querySelector('#fc-ai');           // no card left to ask about
      if (ai) { ai.hidden = true; view.querySelector('#fc-ai-panel').innerHTML = ''; }
      const stats = deckStats(deck, s.prog);
      stage.innerHTML = `
        <div class="fc-complete card" data-animate>
          <div class="fc-complete-ring">${Icon.svg('check')}</div>
          <h2>Deck complete</h2>
          <p class="muted">${s.good} known · ${s.again} sent back for review this session.</p>
          <div class="fc-complete-stats">
            <div><strong>${stats.learned}</strong><span>Cards learned</span></div>
            <div><strong>${stats.due}</strong><span>Still due</span></div>
            <div><strong>${stats.total}</strong><span>In deck</span></div>
          </div>
          <div class="fc-complete-actions">
            ${stats.due ? `<button class="btn btn-gold" id="fc-again-round">Review the ${stats.due} still due</button>` : ''}
            <a class="btn btn-ghost" href="#/cards">Back to decks</a>
          </div>
        </div>`;
      if (typeof FX !== 'undefined') FX.confetti?.(stage.querySelector('.fc-complete'));
      view.querySelector('#fc-again-round')?.addEventListener('click', () => renderDeck(view, deckId, user));
    }

    // keyboard: Space/Enter/↑/↓ flip · ←/→ back/next · 1–4 grade
    function onKey(e) {
      if (/^(input|textarea|select)$/i.test(document.activeElement?.tagName || '')) return;
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault(); flip(); return;
      }
      if (e.key === 'ArrowLeft') { e.preventDefault(); nav(-1); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); nav(1); return; }
      if (s.revealed && /^[1-4]$/.test(e.key)) { e.preventDefault(); grade(['again', 'hard', 'good', 'easy'][Number(e.key) - 1]); }
    }
    document.addEventListener('keydown', onKey);
    const stop = () => { document.removeEventListener('keydown', onKey); window.removeEventListener('hashchange', stop); };
    window.addEventListener('hashchange', stop);

    paintFrame();
  }

  /* ---------- minimal markdown (bold + line breaks) ---------- */
  function md(s) {
    let h = esc(s);
    h = h.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    h = h.replace(/\n{2,}/g, '</p><p>').replace(/\n/g, '<br>');
    return '<p>' + h + '</p>';
  }

  return { renderList, renderDeck, bustDecks, decks, mine, schedule, deckStats };
})();
