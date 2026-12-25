/* ============================================================
   set-admin.js — the developer's menu on a question set (v156).

   One small button on each card, and a panel beside the page with what the
   card cannot say: when the set was published, who read it and when, which
   edition it is, how much it is used, and everything that has happened to
   it. Move, edition, archive and unpublish are done from the same place.

   WHO SEES IT is decided by the caller (admins only), and that is only
   tidiness. What decides is the database: contentRecord reads rows a
   candidate's session is refused, and content_log is admin-only.

   UNPUBLISH HERE IS NOT DELETE. It sends the set back to the review queue,
   where submitting it publishes it again. The row stays, so an attempt
   already sat can still be opened by an editor and comes back whole.
   Deleting for good stays in the console, on purpose further away.
   ============================================================ */

const SetAdmin = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const day = t => t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const when = t => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  const plural = (n, one) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
  const courseName = id => { const c = Course.byId?.(id); return (c && (c.short || c.name)) || id; };

  const button = (table, id, title) =>
    `<button type="button" class="sa-open" data-set-admin="${esc(table)}" data-set-id="${esc(id)}"
      aria-label="Developer options for ${esc(title)}" title="Developer options">${Icon.svg('dots')}</button>`;

  let dlg = null, changed = false, onChange = null;

  /* The pages that draw the button hand over what to do after a change. */
  function wire(host, after) {
    host.addEventListener('click', e => {
      const b = e.target.closest('[data-set-admin]');
      if (!b || !host.contains(b)) return;
      e.preventDefault(); e.stopPropagation();
      open(b.dataset.setAdmin, b.dataset.setId, after);
    });
  }

  async function open(table, id, after) {
    close();
    changed = false; onChange = after || null;
    dlg = document.createElement('dialog');
    dlg.className = 'sa-panel';
    dlg.setAttribute('aria-label', 'Developer options');
    dlg.innerHTML = '<div class="sa-in"><p class="muted">Reading the record…</p></div>';
    document.body.appendChild(dlg);
    const mine = dlg;
    /* A click on the backdrop lands on the dialog itself, not on its contents. */
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', () => {
      mine.remove(); if (dlg === mine) dlg = null;
      const go = changed && onChange; changed = false; if (go) go();
    });
    dlg.showModal();
    await paint(table, id);
  }
  function close() { if (dlg) { if (dlg.open) dlg.close(); else dlg.remove(); dlg = null; } }

  function statusOf(r) {
    if (r.archivedAt) return ['Archived', 'is-off'];
    if (r.status === 'published') return ['Published', 'is-on'];
    return [r.status === 'in_review' ? 'Part-read by an editor' : 'Waiting for review', 'is-wait'];
  }

  /* THE DAY IT REACHED CANDIDATES. The history knows; before the history
     existed, submitting a review was what published a set; and before
     reviews existed, a set was live the moment it was added. */
  function publishedOn(r) {
    if (r.status !== 'published') return ['Not published now', ''];
    const last = (r.history || []).find(h => h.action === 'published');
    if (last) return [day(last.at), ''];
    if (r.reviewedAt) return [day(r.reviewedAt), ''];
    return [day(r.added) || 'Date not recorded', 'It went live when it was added, before sets were reviewed.'];
  }

  const SAID = {
    added: () => 'Added to the bank', edited: () => 'Questions or details edited',
    published: () => 'Reviewed and published', unpublished: () => 'Unpublished',
    status: d => d.to === 'in_review' ? 'Review started' : 'Review status changed',
    archived: () => 'Archived', restored: () => 'Restored from the archive', deleted: () => 'Deleted',
    edition: d => `Marked as the ${nth(Number(d.to) || 1)} edition`,
    topic: d => `Moved to the topic ${topicName(d.to)}`,
    moved: d => `Filed under ${(d.to || []).map(courseName).join(', ') || 'no course'}${d.subject ? ', ' + Course.subjectName(d.subject) : ''}`
  };
  let trees = [];
  function topicName(id) {
    for (const t of trees) for (const c of t.categories || []) for (const s of c.sections || []) {
      const x = (s.topics || []).find(y => y.id === id); if (x) return x.title;
    }
    return id || 'none';
  }

  async function paint(table, id, said) {
    const box = dlg && dlg.querySelector('.sa-in'); if (!box) return;
    const here = dlg;
    let r, card = null;
    try {
      try { await Course.load(); } catch { /* ids are shown instead */ }
      r = await Backend.contentRecord(table, id);
      if (table === 'papers') card = (await Data.publishedPapers()).find(p => p.id === id) || null;
      const need = new Set([...(r?.tracks || []).slice(0, 1), ...(r ? [] : [''])]);
      trees = (await Promise.all([...need].map(t => Data.syllabusFor(t).catch(() => null)))).filter(Boolean);
    } catch (e) {
      if (dlg !== here) return;
      box.innerHTML = `${head('Developer options', '')}<p class="bad">${esc(e.message || e)}</p>`;
      wireClose(box); return;
    }
    if (dlg !== here) return;
    if (!r) {
      box.innerHTML = `${head(card ? card.title : id, '')}
        <p>This set is part of the site's own files, so it has no publishing record and cannot be moved or archived from here.</p>`;
      wireClose(box); return;
    }
    const [word, tone] = statusOf(r);
    const [pub, pubNote] = publishedOn(r);
    const path = card ? Data.topicPath(r.categoryId, r.sectionId, r.topicId) : null;
    const counts = card ? [['SBA', card.sba], ['EMQ', card.emq], ['T/F', card.tf]].filter(x => x[1]).map(x => `${x[1]} ${x[0]}`).join(', ') : '';
    const row = (k, v, note) => v ? `<div><dt>${k}</dt><dd>${v}${note ? `<small>${note}</small>` : ''}</dd></div>` : '';
    const act = (id_, icon, label, cls = '') => `<button type="button" class="sa-act ${cls}" data-act="${id_}" aria-expanded="false">${Icon.svg(icon)}<span>${label}</span></button>`;
    const topic = topicName(r.topicId);

    box.innerHTML = `
      ${head(r.title, `<span class="sa-state ${tone}">${word}</span>`)}
      ${said ? `<p class="sa-said" role="status">${esc(said)}</p>` : ''}
      <div class="sa-acts">
        ${act('move', 'folder', 'Move')}
        ${act('edition', 'copy', 'Edition')}
        ${act('archive', 'archive', r.archivedAt ? 'Restore' : 'Archive')}
        ${r.status === 'published' ? act('hide', 'hide', 'Unpublish', 'is-warn')
          : `<a class="sa-act" href="#/editor/review/${encodeURIComponent(table)}/${encodeURIComponent(id)}" data-leave>${Icon.svg('edit')}<span>Review and publish</span></a>`}
      </div>
      <div class="sa-form" hidden></div>

      <h3>Publishing</h3>
      <dl class="sa-facts">
        ${row('Published', pub, pubNote)}
        ${row('Reviewed', r.reviewedAt ? day(r.reviewedAt) : 'Not reviewed')}
        ${row('Reviewed by', r.reviewedAt ? esc(r.reviewedBy || 'Not recorded') : '')}
        ${row('Questions read by', r.readers.map(x => `${esc(x.name)} (${x.n})`).join(', '))}
        ${row('Added to the bank', day(r.added))}
        ${row('Edition', nth(r.edition))}
        ${row('Archived', day(r.archivedAt))}
      </dl>

      <h3>Where it sits</h3>
      <dl class="sa-facts">
        ${row('Course', r.tracks.length ? esc(r.tracks.map(courseName).join(', ')) : '<span class="bad">No course set</span>')}
        ${row('Subject', r.subject ? esc(Course.subjectName(r.subject)) : '')}
        ${table === 'papers' ? row('Topic', r.topicId ? esc(path?.topic?.title || topic) : 'No topic set') : ''}
      </dl>

      <h3>Content and use</h3>
      <dl class="sa-facts">
        ${row('Questions', counts)}
        ${row('Answers given', plural(r.answers, 'answer'))}
        ${row('Open flags', r.flags ? `<a href="#/editor/flagged" data-leave>${plural(r.flags, 'question')} to look at</a>` : 'None')}
        ${row('Source', esc(r.source))}
        ${row('Set ID', `<code>${esc(r.id)}</code>`)}
      </dl>

      <h3>History</h3>
      ${r.history === null ? '<p class="muted">The history starts once the newest <code>schema.sql</code> has been run in Supabase.</p>'
        : r.history.length ? `<ol class="sa-log">${r.history.map(h => `<li><strong>${esc((SAID[h.action] || (() => h.action))(h.detail || {}))}</strong>
            <span>${when(h.at)}${h.who ? `, ${esc(h.who)}` : ''}</span></li>`).join('')}</ol>`
          : '<p class="muted">Nothing recorded yet. Changes from now on are listed here.</p>'}`;
    wireClose(box);
    box.querySelectorAll('[data-leave]').forEach(a => a.addEventListener('click', () => { changed = false; close(); }));
    box.querySelector('.sa-acts').addEventListener('click', e => {
      const b = e.target.closest('[data-act]'); if (b) form(b, box, table, r);
    });
  }
  const head = (title, state) => `<header class="sa-head"><div>${state}<h2>${esc(title)}</h2></div>
    <button type="button" class="sa-x" aria-label="Close">${Icon.svg('cross')}</button></header>`;
  const wireClose = box => box.querySelector('.sa-x').addEventListener('click', () => dlg?.close());

  /* ---------------- the four actions ---------------- */

  function form(btn, box, table, r) {
    const f = box.querySelector('.sa-form'), which = btn.dataset.act;
    const again = btn.getAttribute('aria-expanded') === 'true';
    box.querySelectorAll('[data-act]').forEach(b => b.setAttribute('aria-expanded', 'false'));
    f.hidden = again; f.innerHTML = '';
    if (again) return;
    btn.setAttribute('aria-expanded', 'true');
    const foot = (label, cls = 'btn-primary') => `<div class="sa-go"><button type="button" class="btn ${cls}" data-go>${label}</button>
      <button type="button" class="btn btn-ghost" data-no>Cancel</button></div><p class="sa-msg" role="status"></p>`;
    const run = fn => {
      f.querySelector('[data-no]').addEventListener('click', () => { f.hidden = true; btn.setAttribute('aria-expanded', 'false'); btn.focus(); });
      f.querySelector('[data-go]').addEventListener('click', async e => {
        const msg = f.querySelector('.sa-msg');
        e.target.disabled = true; msg.className = 'sa-msg'; msg.textContent = 'Saving…';
        try {
          const said = await fn();
          changed = true; forget(table);
          await paint(table, r.id, said);
        } catch (err) { msg.className = 'sa-msg bad'; msg.textContent = err.message || String(err); e.target.disabled = false; }
      });
    };

    if (which === 'archive') {
      const back = !!r.archivedAt;
      f.innerHTML = `<p>${back ? 'Put it back in the bank. Candidates on its course see it again.'
        : 'Candidates stop being offered it, in the library and in mocks. Every mark, note and past attempt stays readable. You can restore it from Developer, Papers.'}</p>${foot(back ? 'Restore it' : 'Archive it')}`;
      run(async () => { const n = await Backend.setArchived(table, [r.id], !back);
        if (!n) throw new Error('The database did not allow that.'); return back ? 'Restored.' : 'Archived.'; });
    } else if (which === 'hide') {
      f.innerHTML = `<p>It leaves the library now and goes back to the editors' queue. It stays off until somebody reviews and publishes it again.
        Until then, candidates who have sat it keep their marks but cannot open the questions. To keep those readable, archive it instead.</p>${foot('Unpublish it', 'sa-danger')}`;
      run(async () => { await Backend.withdrawSet(table, r.id); return 'Unpublished. It is in the editors’ queue.'; });
    } else if (which === 'edition') {
      f.innerHTML = `<label class="sa-f"><span>Edition</span><select class="sel" data-ed>${Array.from({ length: Math.max(5, r.edition + 1) }, (_, i) =>
        `<option value="${i + 1}"${i + 1 === r.edition ? ' selected' : ''}>${nth(i + 1)} edition</option>`).join('')}</select></label>
        <p class="muted">Candidates are shown the newest published edition of each topic.</p>${foot('Save edition')}`;
      run(async () => { const n = Number(f.querySelector('[data-ed]').value);
        if (!await Backend.setEdition(table, [r.id], n)) throw new Error('The database did not allow that.');
        return `Marked as the ${nth(n)} edition.`; });
    } else move(f, table, r, foot, run);
    f.querySelector('select,button')?.focus();
  }

  /* COURSE AND TOPIC TOGETHER, because the library draws a paper under its
     topic. Moving only the course leaves a paper pointing at a topic the new
     course does not have, and it appears nowhere, with nothing to say so. */
  function move(f, table, r, foot, run) {
    const courses = Course.all(), now = r.tracks[0] || '';
    const opts = (list, sel) => list.map(([v, t]) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(t)}</option>`).join('');
    f.innerHTML = `
      <label class="sa-f"><span>Course</span><select class="sel" data-c>${now ? '' : '<option value="">Choose a course</option>'}${opts(courses.map(c =>
        [c.id, (c.short || c.name) + (c.isLive ? '' : ' (not open yet)')]), now)}</select></label>
      <label class="sa-f" data-sw hidden><span>Subject</span><select class="sel" data-s></select></label>
      ${table === 'papers' ? '<label class="sa-f"><span>Topic</span><select class="sel" data-t></select></label><p class="muted" data-tn hidden></p>' : ''}
      ${r.tracks.length > 1 ? `<p class="muted">It is in ${esc(r.tracks.map(courseName).join(' and '))} now. Choosing a different course leaves it in that one only.</p>` : ''}
      ${foot('Move it')}`;
    const c = f.querySelector('[data-c]'), s = f.querySelector('[data-s]'), t = f.querySelector('[data-t]'), tn = f.querySelector('[data-tn]');
    let tree = null, turn = 0;
    const fill = async () => {
      const subs = courses.find(x => x.id === c.value)?.subjects || [];
      f.querySelector('[data-sw]').hidden = subs.length < 2;
      s.innerHTML = subs.length < 2 ? '' : opts([['', 'Choose a subject'], ...subs.map(x => [x, Course.subjectName(x)])], subs.includes(r.subject) ? r.subject : '');
      if (!t) return;
      const mine = ++turn; tree = null; t.disabled = true; t.innerHTML = '<option value="">Loading topics…</option>';
      const got = c.value ? await Data.syllabusFor(c.value).catch(() => null) : null;
      if (mine !== turn) return;
      tree = got;
      const cats = (got?.categories || []).filter(x => (x.sections || []).some(y => (y.topics || []).length));
      let has = false;
      const body = cats.map(x => x.sections.map(y => (y.topics || []).length ? `<optgroup label="${esc(x.title)}: ${esc(y.title)}">${y.topics.map(z => {
        const on = !has && z.id === r.topicId && y.id === r.sectionId; if (on) has = true;
        return `<option value="${esc([x.id, y.id, z.id].join('|'))}"${on ? ' selected' : ''}>${esc(z.title)}</option>`; }).join('')}</optgroup>` : '').join('')).join('');
      t.innerHTML = (has ? '' : `<option value="">${cats.length ? 'Choose a topic' : 'No topics yet'}</option>`) + body;
      t.disabled = !cats.length;
      tn.hidden = !!cats.length || !c.value;
      tn.textContent = 'This course has no syllabus yet, so the library cannot show the paper until topics are added in Developer, Courses.';
    };
    c.addEventListener('change', fill); fill();
    run(async () => {
      if (!c.value) throw new Error('Choose a course first.');
      if (!f.querySelector('[data-sw]').hidden && !s.value) throw new Error('Choose a subject. This course has several.');
      if (t && !tree) throw new Error('The topics are still loading. Try again in a moment.');
      if (t && !t.disabled && !t.value) throw new Error('Choose a topic, or the library has nowhere to show it.');
      if (c.value !== now || (s.value && s.value !== r.subject)) {
        /* A one-subject course is its own speciality; the old course's
           subject must not follow the set into it. */
        const only = courses.find(x => x.id === c.value);
        if (!await Backend.fileUnder(table, [r.id], [c.value], s.value || only?.speciality || null)) throw new Error('The database did not allow that.');
      }
      if (t && t.value) {
        const [categoryId, sectionId, topicId] = t.value.split('|');
        if (topicId !== r.topicId || sectionId !== r.sectionId) await Backend.refilePaper(r.id, { categoryId, sectionId, topicId });
      }
      return `Moved to ${courseName(c.value)}.`;
    });
  }

  /* Every cached listing the set could be sitting in. */
  function forget(table) {
    if (table === 'osce_stations') { try { OSCE.bustStations?.(); OSCE.bustCollections?.(); } catch { /* not loaded */ } return; }
    Data.bustPapers?.();
    if (typeof Cache !== 'undefined') { Cache.bust('sim-qindex'); Cache.bust('coverage-index'); }
  }

  return { button, wire, open, close };
})();
