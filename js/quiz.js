/* ============================================================
   quiz.js — the SBA / EMQ runner.

   Modes:
     • 'exam'  — timed (optional), feedback at the end, navigator + flags.
     • 'study' — no timer; answer/rationale/hook revealed instantly,
                 with a navigator, per-question notes, and an
                 "Explore with AI" panel under the explanation.

   Extras added in v3:
     • Autosave to Backend so a half-finished paper can be resumed.
     • Per-question notes (Backend.saveNote / getNote).
     • Study-mode question navigator.
     • AI.attach() hook under the study-mode explanation.
   ============================================================ */

const Quiz = (() => {
  let state = null;
  const LETTERS = 'ABCDEFGHIJKLMNOPQRST';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, ch =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  /**
   * container, loaded ({meta, paper, path}), questions (flattened list),
   * opts: { mode, kind, timeLimitMinutes, sessionKey, resume, onFinish, onQuit }
   */
  function start(container, loaded, questions, opts) {
    const resume = opts.resume || null;
    state = {
      container, loaded, questions,
      mode: opts.mode === 'study' ? 'study' : 'exam',
      kind: opts.kind,
      sessionKey: opts.sessionKey || null,
      answers: resume?.answers?.length === questions.length ? resume.answers.slice() : new Array(questions.length).fill(null),
      revealed: resume?.revealed?.length === questions.length ? resume.revealed.slice() : new Array(questions.length).fill(false),
      flags: new Set(resume?.flags || []),
      index: Math.min(resume?.index || 0, questions.length - 1),
      startedAt: Date.now(),
      elapsedBase: resume?.elapsedBase || 0,
      onFinish: opts.onFinish,
      onQuit: opts.onQuit,
      /* Offered only where there is another view to go to — study-mode
         T/F. Absent everywhere else, so the button is not drawn. */
      onSwitch: opts.onSwitch || null,
      timeLimitSec: state_timeLimit(opts),
      timerId: null,
      remaining: resume?.remaining != null ? resume.remaining : null,
      notes: {},
      saveTimer: null,
      simulator: !!opts.simulator,                 // adaptive-mock mode: real per-question keys + exclude control
      flawed: new Set(resume?.flawed || []),       // indices the candidate marked as flawed (not scored)
      // CBT extras: per-question dwell time (pacing + empirical difficulty)
      // and per-question struck-out options (real exam elimination technique)
      qTime: resume?.qTime?.length === questions.length ? resume.qTime.slice() : new Array(questions.length).fill(0),
      qEnter: Date.now(),
      strikes: questions.map((_, i) => new Set(resume?.strikes?.[i] || [])),
      // idle guard (simulator mocks): pause the clock if the candidate walks away
      lastActive: Date.now(), idlePaused: false, idleId: null
    };
    if (state.mode === 'exam' && state.timeLimitSec > 0 && state.remaining == null) state.remaining = state.timeLimitSec;
    if (state.mode === 'exam' && state.remaining != null) state.timerId = setInterval(tick, 1000);

    document.addEventListener('keydown', onKey);
    // any tap/click inside the runner counts as "still here"
    state._touch = () => { if (state) state.lastActive = Date.now(); };
    container.addEventListener('pointerdown', state._touch, { passive: true });
    startIdleGuard();

    // load any saved notes for this paper+kind, then render
    const prefix = notePrefix();
    if (Backend.getNotesForPaper) {
      Backend.getNotesForPaper(prefix).then(map => {
        for (const k in map) { const n = Number(k.split(':').pop()); if (!isNaN(n)) state.notes[n] = map[k]; }
        render();
      }).catch(render);
    } else render();
  }

  function state_timeLimit(opts) {
    if (opts.mode === 'study') return 0;
    return Number.isFinite(opts.timeLimitMinutes) ? opts.timeLimitMinutes * 60 : 0;
  }

  function destroy() {
    if (state?.timerId) clearInterval(state.timerId);
    if (state?.saveTimer) clearTimeout(state.saveTimer);
    stopIdleGuard();
    if (state?.container && state._touch) state.container.removeEventListener('pointerdown', state._touch);
    document.removeEventListener('keydown', onKey);
    state = null;
  }

  /* ---------------- idle guard — "Are you still there?" ----------------
     Long dwell on a mock question is ambiguous: it can mean a genuinely
     hard question OR that the candidate walked away for tea. Counting
     walk-away time as "thinking" corrupts the empirical-difficulty signal
     and their own pacing stats, so after 2 minutes of no interaction on a
     single question we freeze the clock and ask. The overlay stays until
     they confirm; only then does the timer resume — the away-time is
     discarded, never charged to the question. Simulator (mock) mode only. */
  const IDLE_LIMIT_SEC = 120;
  function startIdleGuard() {
    stopIdleGuard();
    if (!state || !state.simulator) return;
    state.idleId = setInterval(() => {
      if (!state || state.idlePaused) return;
      if (Math.round((Date.now() - state.lastActive) / 1000) >= IDLE_LIMIT_SEC) pauseForIdle();
    }, 5000);
  }
  function stopIdleGuard() { if (state?.idleId) { clearInterval(state.idleId); state.idleId = null; } }

  function pauseForIdle() {
    if (!state || state.idlePaused) return;
    bankTime();                                            // bank the genuine up-to-2-min
    state.idlePaused = true;
    if (state.timerId) { clearInterval(state.timerId); state.timerId = null; }   // freeze exam clock
    track('idle_pause', { onQuestion: state.index });
    showIdleOverlay();
  }
  function resumeFromIdle() {
    if (!state || !state.idlePaused) return;
    state.idlePaused = false;
    state.qEnter = Date.now();                             // discard away-time — clock restarts now
    state.lastActive = Date.now();
    state.container.querySelector('#idle-overlay')?.remove();
    if (state.mode === 'exam' && state.remaining != null) state.timerId = setInterval(tick, 1000);
    startIdleGuard();
    track('idle_resume', {});
  }
  function showIdleOverlay() {
    if (state.container.querySelector('#idle-overlay')) return;
    const ov = document.createElement('div');
    ov.id = 'idle-overlay';
    ov.className = 'idle-overlay';
    ov.innerHTML = `
      <div class="idle-card" role="dialog" aria-modal="true" aria-labelledby="idle-title">
        <div class="idle-icon">${Icon.svg('clock')}</div>
        <h3 id="idle-title">Are you still there?</h3>
        <p class="muted">Your paper is paused so a break doesn't count against your timing. The clock stays frozen until you're ready.</p>
        <button class="btn btn-gold" id="idle-resume">I'm back — resume the clock</button>
      </div>`;
    state.container.appendChild(ov);
    ov.querySelector('#idle-resume').addEventListener('click', resumeFromIdle);
  }

  function tick() {
    state.remaining -= 1;
    const t = state.container.querySelector('#quiz-timer');
    if (t) { t.textContent = fmtTime(state.remaining); t.classList.toggle('timer-low', state.remaining <= 60); }
    if (state.remaining <= 0) submit(true);
  }
  function fmtTime(sec) { sec = Math.max(0, sec); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }

  /* ---------------- persistence (resume) ---------------- */

  function notePrefix() { return `${state.loaded.meta.id}:${state.kind}:`; }
  // In the simulator each question keeps its ORIGINAL key (paperId:kind:number)
  // so notes / AI / flawed-exclusions map back to the real question across mocks.
  function questionKey(i) { return state.questions[i]._qkey || `${state.loaded.meta.id}:${state.kind}:${state.questions[i].number}`; }

  // bank the time spent on the current question before leaving it
  function bankTime() {
    if (!state) return;
    state.qTime[state.index] += Math.round((Date.now() - state.qEnter) / 1000);
    state.qEnter = Date.now();
  }
  const track = (event, data) => { try { if (typeof Track !== 'undefined') Track.log(event, questionKey(state.index), state.simulator ? 'simulator' : state.mode, data); } catch {} };

  function snapshot() {
    return {
      answers: state.answers, revealed: state.revealed, flags: [...state.flags], flawed: [...state.flawed],
      qTime: state.qTime, strikes: state.strikes.map(s => [...s]),
      index: state.index, remaining: state.remaining,
      mode: state.mode, kind: state.kind,
      paperTitle: state.loaded.paper.topic || state.loaded.meta.title,
      answered: state.answers.filter(a => a !== null).length, total: state.questions.length,
      savedAt: Date.now()
    };
  }
  function autosave() {
    if (!state.sessionKey || !Backend.saveSession) return;
    if (state.saveTimer) clearTimeout(state.saveTimer);
    const snap = snapshot();
    state.saveTimer = setTimeout(() => { Backend.saveSession(state.sessionKey, snap).catch(() => {}); }, 600);
  }

  /* ---------------- keyboard ---------------- */

  function onKey(e) {
    if (!state || e.metaKey || e.ctrlKey || e.altKey) return;
    state.lastActive = Date.now();
    if (/^(input|textarea|select)$/i.test(document.activeElement?.tagName || '')) return;
    const q = state.questions[state.index];
    if (e.key === 'ArrowRight') return go(1);
    if (e.key === 'ArrowLeft') return go(-1);
    if (e.key.toLowerCase() === 'f' && state.mode === 'exam') return toggleFlag();
    const idx = LETTERS.indexOf(e.key.toUpperCase());
    const num = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : -1;
    const pick = idx >= 0 ? idx : num;
    if (pick >= 0 && pick < q.options.length) choose(pick);
  }

  /* ---------------- render ---------------- */

  function render() {
    if (!state) return;
    const { questions, index, mode } = state;
    const q = questions[index];
    const answered = state.answers.filter(a => a !== null).length;
    const total = questions.length;
    const hasNote = !!state.notes[q.number];

    state.container.innerHTML = `
      <div class="quiz-shell" data-animate>
        <header class="quiz-head">
          <button type="button" class="quiz-exit" id="quiz-quit" aria-label="Leave this set" title="Leave this set">${Icon.svg('back')}</button>
          <div class="quiz-head-say">
            <h1 class="quiz-title">${esc(state.loaded.paper.topic || state.loaded.meta.title)}</h1>
            <p class="quiz-crumb">${esc([state.loaded.path.category?.title, state.loaded.path.topic?.title].filter(Boolean).join(', '))}</p>
          </div>
          <div class="quiz-head-right">
            ${state.onSwitch ? `<button type="button" class="btn btn-glass btn-sm" id="quiz-rapid"
              title="Show the whole T/F section as one list">${Icon.svg('list')} Show as a list</button>` : ''}
            <span class="quiz-mode">${({ TF: 'T/F' })[q.kind] || q.kind}, ${mode === 'study' ? 'study' : 'exam'} mode</span>
            ${mode === 'exam' && state.timeLimitSec ? `<div class="quiz-timer" id="quiz-timer" role="timer" aria-label="Time left">${fmtTime(state.remaining)}</div>` : ''}
          </div>
          <div class="quiz-progressbar"><span style="width:${(answered / total) * 100}%"></span></div>
        </header>

        <div class="quiz-body">
          <main class="quiz-question" id="quiz-question">
            <div class="q-top">
              <p class="q-number">Question ${index + 1} of ${total}</p>
              <div class="q-tools">
                ${mode === 'exam' ? `<button type="button" class="q-tool ${state.flags.has(index) ? 'flag-on' : ''}" id="quiz-flag" aria-pressed="${state.flags.has(index)}">${Icon.svg('flag')}${state.flags.has(index) ? 'Flagged' : 'Flag'}</button>` : ''}
                ${state.simulator ? `<button type="button" class="q-tool ${state.flawed.has(index) ? 'flawed-on' : ''}" id="quiz-flawed" aria-pressed="${state.flawed.has(index)}" title="Leave this question out of your score if it is flawed or below standard">${Icon.svg('warn')}${state.flawed.has(index) ? 'Left out' : 'Flawed'}</button>` : ''}
                <button type="button" class="q-tool ${hasNote ? 'note-on' : ''}" id="quiz-note">${Icon.svg('note')}${hasNote ? 'Your note' : 'Note'}</button>
              </div>
            </div>
            <div id="q-note"></div>
            ${q.kind === 'EMQ' && q.theme ? `
              <div class="emq-theme"><h3>${esc(q.theme)}</h3>${q.instruction ? `<p>${esc(q.instruction)}</p>` : ''}</div>` : ''}
            ${/* A TRUE/FALSE LEAD-IN GOES ABOVE ITS STATEMENT, because that
                  is the sentence the statement completes — "Regarding
                  pre-eclampsia:" then "Proteinuria is required for
                  diagnosis". Printed underneath it reads as an
                  afterthought, and on the fifth statement of a block the
                  candidate has lost the thing they are answering about. */''}
            ${q.kind === 'TF' && q.lead ? `<p class="q-tf-lead">${esc(q.lead)}</p>` : ''}
            <p class="q-stem">${esc(q.stem)}</p>
            ${q.kind !== 'TF' && q.lead ? `<p class="q-lead">${esc(q.lead)}</p>` : ''}
            <div class="q-options ${q.kind === 'EMQ' ? 'q-options-emq' : ''}${q.kind === 'TF' ? ' q-options-tf' : ''}" id="q-options">
              ${q.options.map((opt, i) => optionHTML(q, i, opt)).join('')}
            </div>
            <div id="q-feedback"></div>
          </main>

          ${navigatorHTML()}
        </div>

        <footer class="quiz-foot">
          <button class="btn btn-ghost" id="quiz-prev" ${index === 0 ? 'disabled' : ''}>Previous</button>
          <div class="quiz-foot-mid">${mode === 'study' ? '<span class="study-score" id="study-score"></span>' : ''}</div>
          ${index < total - 1
            ? `<button class="btn btn-primary" id="quiz-next">Next question</button>`
            : `<button class="btn btn-primary" id="quiz-submit">${mode === 'study' ? 'Finish and see your score' : 'Submit paper'}</button>`}
        </footer>
      </div>`;

    state.container.querySelector('#q-options').addEventListener('click', e => {
      const st = e.target.closest('[data-strike]');
      if (st) { e.stopPropagation(); toggleStrike(Number(st.dataset.strike)); return; }
      const btn = e.target.closest('.q-option'); if (btn && !btn.disabled) choose(Number(btn.dataset.idx));
    });
    state.container.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => goto(Number(b.dataset.goto))));
    state.container.querySelector('#quiz-prev')?.addEventListener('click', () => go(-1));
    state.container.querySelector('#quiz-next')?.addEventListener('click', () => go(1));
    state.container.querySelector('#quiz-submit')?.addEventListener('click', () => submit(false));
    state.container.querySelector('#quiz-flag')?.addEventListener('click', toggleFlag);
    state.container.querySelector('#quiz-flawed')?.addEventListener('click', toggleFlawed);
    state.container.querySelector('#quiz-note').addEventListener('click', toggleNoteEditor);
    state.container.querySelector('#quiz-rapid')?.addEventListener('click', async () => {
      /* Same session key, so the answers already given come straight
         across — switching view is not starting again. The save must
         LAND before the other reader reads it. */
      await autosaveNow();
      const f = state.onSwitch; destroy(); if (f) f();
    });
    state.container.querySelector('#quiz-quit').addEventListener('click', () => {
      const keep = confirm('Exit this set? Your progress is saved — you can resume it later from the paper page.');
      if (keep) { autosaveNow(); const q = state.onQuit; destroy(); q(); }
    });

    if (state.mode === 'study') updateStudyScore();
    if (state.revealed[index]) showFeedback();
    /* On a phone the list is one strip above the question: bring the current
       number into it. Sideways only — scrollIntoView would move the page. */
    const strip = state.container.querySelector('.palette-grid'), cur = strip?.querySelector('.current');
    if (cur && strip.scrollWidth > strip.clientWidth) strip.scrollLeft = cur.offsetLeft - strip.clientWidth / 2 + cur.offsetWidth / 2;
    FX.questionSwap(state.container.querySelector('#quiz-question'), 1);
  }

  function optionHTML(q, i, opt) {
    const chosen = state.answers[state.index] === i;
    const revealed = state.revealed[state.index];
    const struck = state.strikes[state.index].has(i);
    let cls = 'q-option';
    if (chosen) cls += ' selected';
    if (struck && !revealed) cls += ' struck';
    if (revealed) { if (i === q.answer) cls += ' correct'; else if (chosen) cls += ' incorrect'; }
    const letter = q.preLettered ? '' : `<span class="q-letter">${LETTERS[i]}</span>`;
    /* ELIMINATION NEEDS SOMETHING TO ELIMINATE. Striking one of two options
       is just answering, with an extra step and no record of it, so the
       scissors are not offered on a true/false statement. */
    const canStrike = q.kind !== 'TF';
    const mark = revealed ? (i === q.answer ? `<span class="opt-mark good">${Icon.svg('check')}</span>` : (chosen ? `<span class="opt-mark bad">${Icon.svg('cross')}</span>` : '')) : '';
    // CBT elimination: strike out options you've ruled out (exam mode only)
    const strike = (!revealed && state.mode === 'exam' && canStrike)
      ? `<span class="q-strikebtn" data-strike="${i}" title="${struck ? 'Un-strike' : 'Strike out this option (elimination)'}" role="button">${Icon.svg('strike')}</span>` : '';
    return `<button class="${cls}" data-idx="${i}" ${revealed ? 'disabled' : ''}>${letter}<span class="q-text">${esc(opt)}</span>${mark}${strike}</button>`;
  }

  const answeredWords = () => `${state.answers.filter(a => a !== null).length} answered`;
  /* The count and the bar, wherever an answer lands. Study mode used to
     move neither until the next question was drawn. */
  function paintProgress() {
    const done = state.answers.filter(a => a !== null).length;
    const bar = state.container.querySelector('.quiz-progressbar span'), n = state.container.querySelector('#nav-answered');
    if (bar) bar.style.width = (done / state.questions.length) * 100 + '%';
    if (n) n.textContent = answeredWords();
  }

  function navigatorHTML() {
    return `
      <aside class="quiz-side">
        <div class="palette-card">
          <h2>Questions <span id="nav-answered">${answeredWords()}</span></h2>
          <div class="palette-grid">
            ${state.questions.map((_, i) => {
              const studyDone = state.mode === 'study' && state.revealed[i];
              const studyCorrect = studyDone && state.answers[i] === state.questions[i].answer;
              return `
              <button class="palette-cell
                ${i === state.index ? 'current' : ''}
                ${state.answers[i] !== null ? 'done' : ''}
                ${studyDone ? (studyCorrect ? 'pal-correct' : 'pal-wrong') : ''}
                ${state.flags.has(i) ? 'flagged' : ''}
                ${state.notes[state.questions[i].number] ? 'noted' : ''}"
                data-goto="${i}" aria-label="Go to question ${i + 1}">${i + 1}</button>`; }).join('')}
          </div>
          <div class="palette-legend">
            ${state.mode === 'study'
              ? '<span><i class="dot dot-correct"></i>Correct</span><span><i class="dot dot-wrong"></i>Wrong</span>'
              : '<span><i class="dot dot-done"></i>Answered</span>'}
            ${state.mode === 'exam' ? '<span><i class="dot dot-flag"></i>Flagged</span>' : ''}
            <span><i class="dot dot-note"></i>Note</span>
          </div>
        </div>
        <p class="quiz-hint">Keys: <kbd>A–H</kbd> answer · <kbd>←</kbd><kbd>→</kbd> move${state.mode === 'exam' ? ' · <kbd>F</kbd> flag' : ''}</p>
      </aside>`;
  }

  /* ---------------- interactions ---------------- */

  function toggleStrike(i) {
    const s = state.strikes[state.index];
    const on = !s.has(i);
    if (on) s.add(i); else s.delete(i);
    track('strike', { opt: i, on });
    const q = state.questions[state.index];
    const wrap = state.container.querySelector('#q-options');
    if (wrap) wrap.innerHTML = q.options.map((opt, oi) => optionHTML(q, oi, opt)).join('');
    autosave();
  }

  function choose(idx) {
    if (state.revealed[state.index]) return;
    const prev = state.answers[state.index];
    state.answers[state.index] = idx;
    state.strikes[state.index].delete(idx);          // picking an option un-strikes it
    track(prev == null ? 'answer' : 'change', { chosen: idx, from: prev, t: state.qTime[state.index] + Math.round((Date.now() - state.qEnter) / 1000) });

    if (state.mode === 'study') {
      state.revealed[state.index] = true;
      const q0 = state.questions[state.index];
      track('reveal', { correct: idx === q0.answer });
      const wrap = state.container.querySelector('#q-options');
      const q = state.questions[state.index];
      wrap.innerHTML = q.options.map((opt, i) => optionHTML(q, i, opt)).join('');
      showFeedback();
      updateStudyScore();
      const cell = state.container.querySelector(`[data-goto="${state.index}"]`);
      cell?.classList.add('done', state.answers[state.index] === q.answer ? 'pal-correct' : 'pal-wrong');
      FX.pulse(wrap.querySelector('.q-option.correct'));
    } else {
      state.container.querySelectorAll('.q-option').forEach((b, i) => b.classList.toggle('selected', i === idx));
      state.container.querySelector(`[data-goto="${state.index}"]`)?.classList.add('done');
      FX.pulse(state.container.querySelector('.q-option.selected'));
      if (state.index < state.questions.length - 1) setTimeout(() => { if (state && state.answers[state.index] === idx) go(1); }, 300);
    }
    paintProgress();
    autosave();
  }

  function showFeedback() {
    const i = state.index, q = state.questions[i];
    const chosen = state.answers[i];
    const isCorrect = chosen === q.answer;
    const box = state.container.querySelector('#q-feedback');
    box.innerHTML = `
      <div class="feedback ${isCorrect ? 'fb-correct' : 'fb-wrong'}">
        <p class="fb-verdict">${isCorrect ? 'Correct.' : 'Not quite.'} The answer is
          ${q.preLettered ? esc(q.options[q.answer]) : LETTERS[q.answer] + '. ' + esc(q.options[q.answer])}</p>
        ${q.rationale ? `<p class="fb-rationale">${esc(q.rationale)}</p>` : ''}
        ${q.hook ? `<p class="fb-hook"><strong>Hook:</strong> ${esc(q.hook)}</p>` : ''}
        ${q.reference ? `<p class="fb-ref">§ ${esc(q.reference)}</p>` : ''}
        <div class="qedit-slot"></div>
        <div class="ai-slot" id="ai-slot"></div>
      </div>`;
    if (!isCorrect) FX.shake(box.querySelector('.feedback'));

    // developer flag / edit-explanation controls (and any correction, shown to all)
    if (typeof QEdit !== "undefined") {
      QEdit.mount(box.querySelector('.qedit-slot'), {
        questionKey: questionKey(i), rationale: q.rationale || '',
        paperTitle: state.loaded.paper.topic || state.loaded.meta.title,
        answerText: (q.preLettered ? '' : LETTERS[q.answer] + '. ') + q.options[q.answer],
        question: snapshotQuestion(q)
      });
    }

    // mount the Explore-with-AI panel
    if (typeof AI !== "undefined" && (window.AUREUM_CONFIG?.ai?.enabled)) {
      AI.attach(box.querySelector('#ai-slot'), aiContext(i));
    }
  }

  /** A portable copy of a question — everything needed to re-render it
      elsewhere (the tea room shares the WHOLE question, not just the answer). */
  function snapshotQuestion(q) {
    return {
      kind: q.kind, theme: q.theme || '', instruction: q.instruction || '',
      stem: q.stem, lead: q.lead || '', options: q.options || [], answer: q.answer,
      preLettered: !!q.preLettered, rationale: q.rationale || '', hook: q.hook || '', reference: q.reference || '',
      /* A T/F statement travels with its whole question, so a copy for an
         outside model is the lead-in and all five, not one line of it. */
      ...(Array.isArray(q.statements) && q.statements.length ? { statements: q.statements.slice() } : {})
    };
  }

  function aiContext(i) {
    const q = state.questions[i];
    return {
      questionKey: questionKey(i),
      kind: q.kind, theme: q.theme || '', stem: q.stem, lead: q.lead || '',
      options: q.options, answer: q.answer, chosen: state.answers[i],
      rationale: q.rationale || '', hook: q.hook || '', reference: q.reference || '',
      paperTitle: state.loaded.paper.topic || state.loaded.meta.title, preLettered: q.preLettered
    };
  }

  function updateStudyScore() {
    const done = state.revealed.filter(Boolean).length;
    let correct = 0;
    state.revealed.forEach((r, i) => { if (r && state.answers[i] === state.questions[i].answer) correct++; });
    const el = state.container.querySelector('#study-score');
    if (!el) return;
    if (!done) { el.innerHTML = 'Pick an answer to see the explanation'; return; }
    /* T/F is marked by the question, so the running score says marks. */
    if (state.questions.some(q => q.kind === 'TF')) {
      const m = tfMarks(state.questions.map((q, i) => state.revealed[i] && q.kind === 'TF'
        ? { kind: 'TF', block: tfBlockKey(questionKey(i), q), chosen: state.answers[i], isCorrect: state.answers[i] === q.answer }
        : null).filter(Boolean));
      el.innerHTML = `${correct}/${done} right · <strong>${m.marks}</strong> mark${m.marks === 1 ? '' : 's'} so far`;
      el.title = TF_RULE;
      return;
    }
    el.innerHTML = `Score so far: <strong>${correct}/${done}</strong>`;
  }

  /* ---------------- notes ---------------- */

  function toggleNoteEditor() {
    const host = state.container.querySelector('#q-note');
    if (host.dataset.open === '1') { host.dataset.open = '0'; host.innerHTML = ''; return; }
    host.dataset.open = '1';
    const q = state.questions[state.index];
    const existing = state.notes[q.number] || '';
    host.innerHTML = `
      <div class="note-editor">
        <label>Your note for this question</label>
        <textarea id="note-text" placeholder="Jot a reminder, a mnemonic, why you got it wrong…">${esc(existing)}</textarea>
        <div class="note-actions">
          <button class="btn btn-primary btn-sm" id="note-save">Save note</button>
          ${existing ? '<button class="btn btn-ghost btn-sm" id="note-del">Delete</button>' : ''}
        </div>
      </div>`;
    host.querySelector('#note-save').addEventListener('click', async () => {
      const body = host.querySelector('#note-text').value.trim();
      state.notes[q.number] = body || undefined;
      if (!body) delete state.notes[q.number];
      try { await Backend.saveNote(questionKey(state.index), body); } catch {}
      host.dataset.open = '0'; host.innerHTML = '';
      render();
    });
    host.querySelector('#note-del')?.addEventListener('click', async () => {
      delete state.notes[q.number];
      try { await Backend.saveNote(questionKey(state.index), ''); } catch {}
      host.dataset.open = '0'; host.innerHTML = '';
      render();
    });
  }

  /* ---------------- navigation ---------------- */

  function toggleFlag() {
    const on = !state.flags.has(state.index);
    if (on) state.flags.add(state.index); else state.flags.delete(state.index);
    track('flag', { on });
    autosave(); render();
  }
  // Simulator: mark a question as flawed/below-standard so it is disregarded when
  // scoring this run. Persisted (excluded) so future adaptive selection avoids it too.
  function toggleFlawed() {
    const i = state.index, on = !state.flawed.has(i);
    if (on) state.flawed.add(i); else state.flawed.delete(i);
    track('flawed', { on });
    try { Backend.saveUserQuestionEdit?.(questionKey(i), { excluded: on }); } catch {}
    autosave(); render();
  }
  function go(d) { goto(state.index + d); }
  function goto(i) {
    if (i >= 0 && i < state.questions.length && i !== state.index) {
      const dwell = state.qTime[state.index] + Math.round((Date.now() - state.qEnter) / 1000);
      if (dwell >= 2) track('dwell', { t: dwell, answered: state.answers[state.index] != null });
      bankTime();
      state.index = i; autosave(); render();
    }
  }

  /* Returns the write, because switching view re-READS the session
     immediately afterwards and a fire-and-forget save can lose that
     race — taking this sitting's answers with it. */
  function autosaveNow() {
    if (!(state?.sessionKey && Backend.saveSession)) return Promise.resolve();
    return Backend.saveSession(state.sessionKey, snapshot()).catch(() => {});
  }

  function submit(timedOut) {
    const { questions, answers } = state;
    if (state.mode === 'exam') {
      const unanswered = answers.filter(a => a === null).length;
      if (!timedOut && unanswered > 0 && !confirm(`${unanswered} question${unanswered > 1 ? 's' : ''} unanswered. Submit anyway?`)) return;
    }
    bankTime();                                        // close the last question's clock
    let correct = 0, scored = 0;
    const detail = questions.map((q, i) => {
      const ok = answers[i] === q.answer;
      const excluded = state.flawed.has(i);            // simulator: flawed questions don't count
      if (!excluded) { scored++; if (ok) correct++; }
      return { chosen: answers[i], correct: q.answer, isCorrect: ok, excluded, qkey: questionKey(i), bucket: q.bucket || '', area: q.area || '', kind: q.kind, timeSec: state.qTime[i] || 0,
        ...(q.kind === 'TF' ? { block: tfBlockKey(questionKey(i), q) } : {}) };
    });
    // feed the cohort-wide empirical difficulty meter (fire-and-forget)
    try {
      const rows = detail.filter(d => d.chosen != null && !d.excluded).map(d => ({ k: d.qkey, ok: d.isCorrect, t: d.timeSec }));
      if (rows.length && Backend.bumpQuestionStats) Backend.bumpQuestionStats(rows).catch(() => {});
    } catch {}
    try { if (typeof Track !== 'undefined') Track.flush(); } catch {}
    const attempt = buildAttempt({
      loaded: state.loaded, kind: state.kind, studyMode: state.mode === 'study',
      total: questions.length, scored, correct, detail,
      startedAt: state.startedAt, timedOut: !!timedOut
    });
    if (state.simulator) {
      attempt.simulator = true;
      attempt.excludedKeys = [...state.flawed].map(i => questionKey(i));
    }
    // clear the resume session — the paper is finished
    if (state.sessionKey && Backend.clearSession) Backend.clearSession(state.sessionKey).catch(() => {});
    const finish = state.onFinish;
    destroy();
    finish(attempt);
  }

  /* ONE DEFINITION OF AN ATTEMPT, because there are now two things that
     produce one: this module, and the rapid T/F reader in js/rapid.js.
     An attempt is read by the history, the weakness profile that shapes
     the next mock, the marksheet and the review page, so two builders
     that drifted apart would show up as a candidate's history quietly
     disagreeing with itself rather than as anything throwing. */
  /* T/F MARKING (v148) — the exam's rule, decided here and nowhere else.
     A T/F question is a lead-in and (usually) five statements. Each
     statement: +1 right, −1 wrong, 0 left blank. The QUESTION's mark is
     the sum, but never below nought: 3 right 2 wrong is 1, 4 right 1
     wrong is 3, 2 right 3 wrong is 0 — not −1. So a bad question costs
     that question, and nothing from the next one.
     `block` groups the statements of one question. It carries the paper
     (see tfBlockKey) because a mock draws statements from many papers,
     and block 0 of one paper is not block 0 of another. */
  const TF_RULE = 'True/false: +1 for each right statement, −1 for each wrong one, 0 if left blank — and a question never scores below 0.';
  function tfBlockKey(qkey, q) {
    const paper = String(qkey || '').split(':TF:')[0];
    return paper + '#' + (q && q.block != null ? q.block : 'n' + (q?.number ?? ''));
  }
  function tfMarks(detail) {
    const by = new Map();
    (detail || []).forEach(d => {
      if (!d || d.kind !== 'TF' || d.excluded) return;
      const k = d.block != null ? d.block : (d.qkey || Math.random());
      const b = by.get(k) || { block: k, size: 0, right: 0, wrong: 0, blank: 0, mark: 0 };
      b.size++;
      if (d.chosen == null) b.blank++; else if (d.isCorrect) b.right++; else b.wrong++;
      by.set(k, b);
    });
    const blocks = [...by.values()];
    blocks.forEach(b => { b.mark = Math.max(0, b.right - b.wrong); });
    return { blocks, marks: blocks.reduce((n, b) => n + b.mark, 0), max: blocks.reduce((n, b) => n + b.size, 0) };
  }

  function buildAttempt(a) {
    const meta = a.loaded.meta, path = a.loaded.path || {};
    const scored = a.scored || 0;
    /* With T/F in it, the percentage is of MARKS: T/F by tfMarks, every
       other question one mark if right. With none, this is exactly the
       old correct/scored. `correct` stays the raw count of right answers
       — the history, XP and the weakness profile read it as that. */
    const detail = a.detail || [];
    const tf = tfMarks(detail);
    let marking = null, percent = Math.round((a.correct / (scored || 1)) * 100);
    if (tf.blocks.length) {
      const other = detail.filter(d => d && d.kind !== 'TF' && !d.excluded);
      const marks = other.filter(d => d.isCorrect).length + tf.marks;
      const maxMarks = other.length + tf.max;
      percent = Math.round((marks / (maxMarks || 1)) * 100);
      marking = { marks, maxMarks, tf: tf.blocks.map(({ block, size, right, wrong, blank, mark }) => ({ block, size, right, wrong, blank, mark })) };
    }
    return {
      paperId: meta.id, paperTitle: a.loaded.paper.topic || meta.title,
      kind: a.kind, studyMode: !!a.studyMode,
      categoryId: meta.categoryId, categoryTitle: path.category?.title || '',
      topicId: meta.topicId, topicTitle: path.topic?.title || '',
      date: new Date().toISOString(),
      durationSec: Math.round((Date.now() - a.startedAt) / 1000),
      timedOut: !!a.timedOut, total: a.total, scored, correct: a.correct,
      percent, detail: a.detail, ...(marking || {})
    };
  }

  return { start, destroy, LETTERS, esc, snapshotQuestion, buildAttempt, tfMarks, tfBlockKey, TF_RULE };
})();
