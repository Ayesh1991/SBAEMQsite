/* ============================================================
   backend.js — pluggable data layer.

   Two implementations behind one interface:
     • Cloud (Supabase) — accounts, progress, published papers,
       resume sessions, notes, custom curriculum, AI cache/usage.
       Active when AUREUM_CONFIG.supabase.url / anonKey are set.
     • Local (localStorage) — zero-config fallback for any static host.

   The app talks only to Backend.* and never needs to know which is live.
   ============================================================ */

const Backend = (() => {
  const cfg = window.AUREUM_CONFIG || {};
  const useCloud = !!(cfg.supabase && cfg.supabase.url && cfg.supabase.anonKey);
  const devEmail = (cfg.developer && cfg.developer.email || '').toLowerCase();

  /* ---------------- shared helpers ---------------- */

  async function sha256(text) {
    if (window.crypto && crypto.subtle) {
      const data = new TextEncoder().encode(text);
      const digest = await crypto.subtle.digest('SHA-256', data);
      return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
    }
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return 'fnv-' + (h >>> 0).toString(16);
  }
  function randomSalt() {
    const b = new Uint8Array(16);
    (crypto.getRandomValues ? crypto.getRandomValues(b) : b.forEach((_, i) => b[i] = (Math.random() * 256) | 0));
    return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  }
  const emailOK = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
  const norm = e => String(e || '').trim().toLowerCase();

  function blankProgress() { return { xp: 0, attempts: [], streak: { lastDay: null, count: 0 } }; }
  function applyAttempt(progress, attempt) {
    const xpGained = attempt.correct * 10 + (attempt.percent === 100 ? 25 : 0);
    progress.xp = (progress.xp || 0) + xpGained;
    const today = new Date().toISOString().slice(0, 10);
    if (progress.streak.lastDay !== today) {
      const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      progress.streak.count = progress.streak.lastDay === yesterday ? progress.streak.count + 1 : 1;
      progress.streak.lastDay = today;
    }
    attempt.id = 'att-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
    attempt.xpGained = xpGained;
    progress.attempts.unshift(attempt);
    if (progress.attempts.length > 500) progress.attempts.length = 500;
    return xpGained;
  }

  /* ---------- OSCE: a station's CARD vs the station itself ----------
     A station carries its scenario, every question and every marking point.
     The bank only needs enough to draw a card, so the counts are computed
     ONCE at publish time and stored alongside; the list then never has to
     ship the questions to tell you how many there are. */
  /* A MARKING POINT IS A STRING (v145). js/osce.js says so in as many
     words — "the temptation is to give marking_points a richer shape, an
     array of objects… would break every station already stored" — and
     reads them that way everywhere: a heading is a string that starts
     "# ", the transcript is matched against the text, the points are
     .join(' ')ed into the speech and AI-examiner hints.

     The editor's review screen wrote them back as { text, marks: 1 }.
     String() of that is "[object Object]", so a question an editor had
     touched lost its headings (they became marked points), never matched
     a spoken answer, and fed "[object Object] [object Object]" to the
     examiner. The review screen is fixed; this is the guard on both
     sides of storage so that no caller can do it again, and so that a
     station it has already happened to reads correctly from now on. */
  const pointText = p => (p && typeof p === 'object') ? String(p.text ?? '') : String(p ?? '');
  function withPointStrings(st) {
    if (!st || !Array.isArray(st.questions)) return st;
    return Object.assign({}, st, { questions: st.questions.map(q => (q && Array.isArray(q.marking_points))
      ? Object.assign({}, q, { marking_points: q.marking_points.map(pointText) }) : q) });
  }

  function withOsceCounts(meta) {
    meta = withPointStrings(meta);
    const qs = meta.questions || [];
    return Object.assign({}, meta, {
      q_count: qs.length,
      /* Section headings ("# History") carry no marks, so they are not
         points. Counting them would make the bank overstate every scheme
         that uses them. */
      points_count: qs.reduce((n, q) => n + (q.marking_points || []).filter(p => !/^\s*#\s+/.test(String(p || ''))).length, 0),
      // the FILES live in storage; this is only so the bank can show a badge
      image_count: qs.reduce((n, q) => n + (q.images || []).length, 0),
      // one lowercased blob so the bank can be searched without the structure
      search: [meta.topic, meta.scenario, ...qs.map(q => q.prompt), ...qs.flatMap(q => q.marking_points || [])]
        .join(' ').toLowerCase().slice(0, 4000)
    });
  }
  /* ---------- WHICH COURSE IS THIS CONTENT FOR? ----------

     v115 gave every content table a `tracks` column and made reading a
     decision: the policy is `is_preview or can_read_tracks(tracks)`, and
     `can_read_tracks('{}')` is true only for an editor. That was a
     deliberate choice — an untagged station showing to everybody is a
     station leaking out of a paid bank — and it was argued for on the
     grounds that it fails LOUDLY, because an editor still sees the row.

     WHAT WAS MISSING WAS THE OTHER HALF. Nothing in AUREUM ever wrote
     that column. Every publish path upserted `{ id, meta }` and the
     column kept its default of `'{}'`, so every newly published station,
     paper, deck, essay paper, volume and case would have been invisible
     to every candidate and visible only to its author — failing closed,
     and in total silence, on all new content.

     This is that other half. It runs on every publish, in both backends,
     so a piece of content cannot be created untagged by forgetting
     anything.

     AN EXISTING TAG IS NEVER OVERWRITTEN. An admin correcting somebody
     else's paediatrics station while enrolled in O&G must not quietly
     move it into their own course. The default fills a blank; it does not
     take a decision back. */
  /* ---------- A CANDIDATE'S OWN HISTORY BELONGS TO A COURSE TOO ----------
     v135. Content has been course-tagged since v115, but a candidate's
     MOCKS and the flashcard decks built from their mistakes never were —
     so switching to final MBBS showed twenty-four Part 2 mocks, a 78%
     last score earned on another exam, and mistake decks full of O&G.
     Worse than untidy: the weakness profile that shapes the next mock is
     computed from that history, so the wrong exam was steering the right
     one.

     THE COURSE THAT EXISTED BEFORE COURSES DID. A row with no track was
     written when pgim-og-2 was the only course there was. That is not a
     guess, it is a fact about this deployment's history, and it is the
     same reasoning the v119 curriculum and v121 blueprint migrations
     used two tables over. */
  const LEGACY_TRACK = 'pgim-og-2';
  async function hereTrack() {
    if (typeof Course === 'undefined') return '';
    try { await Course.load(); return Course.currentId() || ''; } catch { return ''; }
  }
  /** Keep the rows of the course this candidate is on. */
  async function onThisCourse(rows) {
    const here = await hereTrack();
    /* With no course resolved at all, filtering would empty a history
       that is not actually ambiguous. Show it. */
    if (!here) return rows;
    return (rows || []).filter(r => (r && r.track ? r.track : LEGACY_TRACK) === here);
  }
  /** Stamp the course onto something the candidate just produced. */
  async function stampTrack(rec) {
    if (rec && !rec.track) { const t = await hereTrack(); if (t) rec.track = t; }
    return rec;
  }

  async function contentTags(rec) {
    let tracks = Array.isArray(rec.tracks) ? rec.tracks.filter(Boolean)
      : (rec.tracks ? [String(rec.tracks)] : []);
    let subject = rec.subject || null;
    if (typeof Course !== 'undefined') {
      try {
        await Course.load();
        if (!tracks.length) { const id = Course.currentId(); if (id) tracks = [id]; }
        /* A one-speciality course answers `subject` by itself: every Part 2
           O&G station is about O&G. A course with five subjects cannot, so
           the field stays null and the editor is asked. */
        if (!subject && tracks.length === 1) subject = Course.byId(tracks[0])?.speciality || null;
      } catch { /* a failed read must not stop somebody publishing */ }
    }
    return { tracks, subject };
  }

  const OSCE_CARD_KEYS = ['id', 'topic', 'scenario', 'station_time_min', 'reading_time_min',
    'total_marks', 'pass_mark', 'pass_mark_percent', 'q_count', 'points_count', 'image_count', 'collection',
    // the blueprint tag travels on the card: the circuit builder and the
    // coverage map both need it, and neither should pull whole stations
    'bp', 'edited_by', 'edited_at',
    // a created station is shown with its author's name on the card — the
    // whole point of the Created OSCE bank is knowing whose station it is
    'created_by', 'created_by_name', 'created_on',
    // WHEN IT WAS PUT IN AUREUM. The row's own insert time, which is the
    // one date nobody has to remember to set — `created_on` is written by
    // whoever authored the station and is missing on most of the bank.
    'created_at',
    // WHICH EXAM AND WHICH SUBJECT. Both are columns, not meta — the
    // read policy filters on `tracks`, and a policy cannot look inside
    // jsonb it has not indexed. They travel on the card because the bank
    // filters to the candidate's course before it draws anything.
    'tracks', 'subject',
    // WHICH EDITION, AND WHETHER IT IS PUT AWAY (v144). The cloud select
    // has carried both since v136; this list was never told, so in local
    // mode every station read as edition 1 and nothing was ever archived
    // — the bank showed both editions of a re-made station, and the
    // importer could not tell a correction from a new edition. The
    // seventh time a read has dropped the column its filter needs, and
    // the first time the two backends disagreed about it.
    'edition', 'archivedAt'];
  const osceCard = m => { const o = {}; OSCE_CARD_KEYS.forEach(k => { if (m[k] != null) o[k] = m[k]; }); return o; };
  /* ---------- Case discussions: the same card/document split ----------
     A case carries every phase's expectations and every viva question WITH
     its model answer. That is exactly what must not be shipped to the bank
     page — partly for weight, and partly because the bank is browsable
     before you sit the case and the model answers are the answers. */
  function withCaseCounts(meta) {
    const ph = meta.phases || [], qs = meta.questions || [];
    return Object.assign({}, meta, {
      phase_count: ph.length,
      q_count: qs.length,
      point_count: ph.reduce((n, p) => n + (p.expect || []).length, 0)
        + qs.reduce((n, q) => n + (q.mustHit || []).length, 0),
      minutes: Number(meta.minutes) || ph.reduce((n, p) => n + (Number(p.minutes) || 0), 0) || 30,
      /* Searchable on the topic and the VIGNETTE only. Putting the model
         answers in the search blob would let the bank's own search box
         become a way to read them. */
      search: [meta.topic, meta.vignette, (meta.sources || []).join(' ')]
        .join(' ').toLowerCase().slice(0, 2000)
    });
  }
  const CASE_CARD_KEYS = ['id', 'topic', 'vignette', 'minutes', 'phase_count', 'q_count',
    'point_count', 'sources', 'collection', 'search', 'edited_by', 'edited_at',
    // which exam and which speciality — the bank filters on these before it
    // draws anything, so a card without them cannot be filtered at all
    'tracks', 'subject'];
  const caseCard = m => { const o = {}; CASE_CARD_KEYS.forEach(k => { if (m[k] != null) o[k] = m[k]; }); return o; };
  /* A discussion CARD. The revision note and the model answers are the bulk
     of one of these files, and the list page needs neither — it needs to
     know they are there. */
  const discCard = d => ({
    id: d.id, topic: d.topic || '', created: d.created || 0,
    discussedOn: d.discussedOn || '',
    phase_count: (d.phases || []).length,
    q_count: (d.questions || []).length,
    hasRevision: !!(d.revision && Object.keys(d.revision).length),
    hasSession: !!(d.session && Object.keys(d.session).length),
    slips: (d.session?.language || []).length,
    missed: (d.session?.missed || []).length,
    verdict: String(d.session?.verdict || '').slice(0, 220),
    search: [d.topic, d.vignette].join(' ').toLowerCase().slice(0, 1200)
  });

  /** A discussion row for a LIST: the score and whether it was ever marked. */
  const caseAttemptCard = a => ({
    id: a.id, case_id: a.case_id, created: a.created || 0,
    topic: a.case?.topic || '', minutes: a.case?.minutes || 0,
    status: a.status || (a.result ? 'marked' : 'unmarked'),
    result: a.result ? { percent: a.result.percent, total: a.result.total, max: a.result.max, pass: !!a.result.pass } : null
  });

  /** An attempt row for a LIST: the score, never the answers. */
  const osceAttemptCard = a => ({
    id: a.id, station_id: a.station_id, created: a.created || 0,
    topic: a.station?.topic || '', passMark: a.station?.pass_mark ?? null,
    // 'manual' = marked by a person in the room. The list keeps the two
    // apart because they are not the same evidence and averaging them
    // together would flatter or punish whichever kind you did more of.
    source: a.source || 'ai',
    examiner: a.examiner?.name || '',
    /* `partial` travels on the card, small as it is, because without it the
       list cannot tell a genuine 55% from a marking that was cut off at
       four questions of eight — and printing the second as the first is
       exactly the fault this release fixed on the report page. `pass` is
       carried through rather than coerced for the same reason: a partial
       has no verdict, and !!null would silently make it a fail. */
    /* ONE PERFORMANCE, TWO MARKERS.
       A live station that was recorded can be marked by the examiner in
       the room AND by AUREUM, from the same tape. Both attempts carry the
       same `sitting`, and the side-by-side reads it to say so — without
       it the page cannot tell one performance marked twice from two
       separate sittings, which mean quite different things. */
    sitting: a.sitting || null,
    result: { percent: a.result?.percent, total: a.result?.total, max: a.result?.max,
      pass: a.result?.pass == null ? a.result?.pass : !!a.result.pass,
      partial: a.result?.partial || null }
  });

  /* ================= LOCAL BACKEND ================= */

  const Local = (() => {
    const NS = 'aureum.';
    const read = (k, d) => { try { const v = localStorage.getItem(NS + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
    const write = (k, v) => { try { localStorage.setItem(NS + k, JSON.stringify(v)); return true; } catch { return false; } };
    const del = k => localStorage.removeItem(NS + k);
    const users = () => read('users', {});
    const sessionEmail = () => read('session', null)?.email || null;

    async function init() {}

    /* The same answer the cloud's public_counts() gives: published, not
       archived, nothing more than the numbers. */
    async function publicCounts() {
      const live = read('published', []).filter(p => (!p.review_status || p.review_status === 'published') && !p.archivedAt);
      return { papers: live.length,
        sba: live.reduce((n, p) => n + (Number(p.sba) || 0), 0),
        emq: live.reduce((n, p) => n + (Number(p.emq) || 0), 0) };
    }

    async function signUp({ name, email, password, position }) {
      name = String(name || '').trim(); email = norm(email);
      if (name.length < 2) throw new Error('Please enter your full name.');
      if (!emailOK(email)) throw new Error('Please enter a valid email address.');
      if (String(password).length < 8) throw new Error('Password must be at least 8 characters.');
      if (String(password).length > 72) throw new Error('Password must be 72 characters or fewer.');
      const all = users();
      if (all[email]) throw new Error('An account with this email already exists. Try signing in.');
      const salt = randomSalt();
      /* A user number, locally too. The credit transfer and now the Real
         station both address people by number rather than by email, so a
         local account without one cannot be invited — and local mode is
         where the two-person flow gets tested. */
      const dir = read('userdirectory', {});
      const no = String(10001 + Object.keys(dir).length);
      all[email] = { id: email, name, email, position: position || 'Registrar', userNo: no,
        salt, passHash: await sha256(salt + password), createdAt: Date.now() };
      dir[no] = { id: email, name };
      write('userdirectory', dir);
      write('users', all); write('session', { email });
      /* AN EMPTY ENROLMENT LIST, WRITTEN ON PURPOSE.
         myEnrolments() seeds anybody with no list at all onto the one
         course that existed before courses did — the local mirror of the
         cloud migration, and right for every account that predates this.
         A brand-new account does not predate anything, and seeding it
         would hand it an ACTIVE entitlement it never paid for and
         overwrite the course it just chose on the form. Writing the empty
         list is what tells the seed this account is new. */
      write('enrolments:' + email, []);
      return { user: publicUser(all[email]), needsConfirmation: false };
    }
    async function signIn(email, password) {
      email = norm(email);
      const u = users()[email];
      if (!u) throw new Error('No account found for this email. Create one first.');
      if (await sha256(u.salt + password) !== u.passHash) throw new Error('Incorrect password. Please try again.');
      write('session', { email });
      return publicUser(u);
    }
    async function signOut() { del('session'); }
    async function requestPasswordReset() { throw new Error('Password recovery by email works on the deployed (cloud) site.'); }
    /* Email links do not exist locally — an account is live the moment it
       is made — so there is nothing to accept, nothing to resend and no
       other device to sign out. They exist so the two lists match. */
    async function acceptAuthLink() { throw new Error('Email links work on the deployed (cloud) site.'); }
    async function resendVerification() {}
    async function signOutOthers() {}
    async function updatePassword(newPassword) {
      const e = sessionEmail(); const all = users();
      if (!e || !all[e]) throw new Error('Not signed in.');
      if (String(newPassword).length < 8) throw new Error('Password must be at least 8 characters.');
      if (String(newPassword).length > 72) throw new Error('Password must be 72 characters or fewer.');
      const salt = randomSalt();
      all[e].salt = salt; all[e].passHash = await sha256(salt + newPassword);
      write('users', all);
    }
    async function currentUser() {
      const email = sessionEmail(); const u = email ? users()[email] : null;
      return u ? publicUser(u) : null;
    }
    /* THE SAME RULE THE DATABASE TRIGGER ENFORCES IN THE CLOUD, here.
       A profile row is the user's own to write, so without this an editor
       could hand `{ role: 'admin' }` to their own backend and take the
       platform. The cloud was already covered by the trigger in
       schema.sql; this is the local half of the same guard, and the two
       backends have to behave the same or the rule is only as strong as
       whichever one an attacker picks. */
    const PROTECTED = ['role', 'status', 'feature_flags', 'featureFlags'];
    function guardPatch(patch, me) {
      const out = Object.assign({}, patch);
      const amAdmin = me && (me.role === 'admin' || norm(me.email) === devEmail);
      if (!amAdmin) PROTECTED.forEach(k => delete out[k]);
      return out;
    }
    async function updateProfile(patch) {
      const email = sessionEmail(); const all = users();
      if (!email || !all[email]) throw new Error('Not signed in.');
      Object.assign(all[email], guardPatch(patch, all[email])); write('users', all);
      return publicUser(all[email]);
    }

    const pKey = e => 'progress.' + e;
    async function getProgress() { const e = sessionEmail(); return e ? read(pKey(e), blankProgress()) : blankProgress(); }
    async function recordAttempt(attempt) {
      const e = sessionEmail(); const p = read(pKey(e), blankProgress());
      const xpGained = applyAttempt(p, attempt); write(pKey(e), p);
      return { xpGained, xpTotal: p.xp, streak: p.streak.count, attemptId: attempt.id };
    }
    async function getAttempt(id) { return (await getProgress()).attempts.find(a => a.id === id) || null; }
    async function addXp(points) {
      const e = sessionEmail(); if (!e || !points) return;
      const pr = read(pKey(e), blankProgress()); pr.xp = (pr.xp || 0) + points; write(pKey(e), pr);
    }
    async function resetProgress() { const e = sessionEmail(); if (e) del(pKey(e)); }

    /* The list is a CATALOGUE: light metadata only. `content` — every question
       of every paper — is fetched per paper, or in one go by the few features
       that genuinely need the whole bank. Mirrors the cloud impl exactly. */

    /* ---- OSCE stations + attempts ---- */
    async function getOsceStations() {
      const me = await currentUser().catch(() => null);
      return gateByReview(read('oscestations', []), me).map(osceCard);
    }
    async function getOsceSearchIndex() { return read('oscestations', []).map(x => ({ id: x.id, search: x.search || '' })); }
    async function getOsceStation(id) {
      const me = await currentUser().catch(() => null);
      return withPointStrings(gateByReview(read('oscestations', []), me).find(x => x.id === id) || null);
    }
    async function publishOsceStation(meta) {
      const rec = withOsceCounts(meta);
      Object.assign(rec, await contentTags(rec));
      const e = sessionEmail(); if (e) { rec.edited_by = e; rec.edited_at = Date.now(); }
      const l = read('oscestations', []); const i = l.findIndex(x => x.id === rec.id);
      /* The date it went into AUREUM, set once and never moved by a later
         edit — the cloud gets this from the row's own insert time. */
      rec.created_at = (i >= 0 && l[i].created_at) || new Date().toISOString();
      keepReviewState(rec, i >= 0 ? l[i] : null);
      if (i >= 0) l[i] = rec; else l.push(rec);
      write('oscestations', l);
      await logContent('osce_stations', rec.id, i >= 0 ? 'edited' : 'added', i >= 0 ? {} : { status: rec.review_status });
      return rec;
    }
    async function unpublishOsceStation(id) { write('oscestations', read('oscestations', []).filter(x => x.id !== id)); }
    /** Move stations into a bin. `ids` null/empty = every station. */
    async function moveOsceStations(ids, collection) {
      const want = ids && ids.length ? new Set(ids) : null;
      const l = read('oscestations', []); let n = 0;
      l.forEach(s => { if (!want || want.has(s.id)) { s.collection = collection; n++; } });
      write('oscestations', l); return n;
    }
    async function getGroqConfig() { return read('groqcfg', {}); }
    async function saveGroqConfig(c) { write('groqcfg', c); return c; }
    async function getOsceCollections() { return read('oscecollections', null); }
    async function saveOsceCollections(list) { write('oscecollections', list); return list; }
    async function getOsceGuide() { return read('osceguide', null); }
    async function saveOsceGuide(g) { write('osceguide', g); return g; }
    /* ---- the feature switches ----
       Site-wide, developer-set, everybody-read. See js/features.js for
       what they are for and why they default to off. */
    async function getFeatureSwitches() { return read('features', null); }
    async function saveFeatureSwitches(f) { write('features', f); return f; }

    /* ---- live stations ----
       Kept OUTSIDE the per-email namespace on purpose: a live station has
       two people in it, and in local mode "the other person" is the same
       browser with a different session. A per-user store would make the
       invitation invisible to the only person who could accept it. */
    const liveAll = () => read('livestations', {});
    async function findUserByNo(no) {
      const dir = read('userdirectory', {});
      const hit = dir[String(no)];
      return hit ? { id: hit.id, user_no: String(no), name: hit.name } : null;
    }
    async function createLiveStation(row) {
      const all = liveAll(); all[row.id] = Object.assign({}, row, { updated_at: Date.now() });
      write('livestations', all); return all[row.id];
    }
    async function getLiveStation(id) { return liveAll()[id] || null; }
    /* Local storage costs no egress, so the cheap read is only here to
       keep both backends exporting the same function list. */
    async function peekLiveStation(id) {
      const r = liveAll()[id];
      return r ? { id: r.id, updated_at: r.updated_at, status: r.state?.status || '' } : null;
    }
    async function saveLiveStation(id, patch) {
      const all = liveAll(); if (!all[id]) return null;
      all[id] = Object.assign({}, all[id], patch, { updated_at: Date.now() });
      write('livestations', all); return all[id];
    }
    async function dropLiveStation(id) { const all = liveAll(); delete all[id]; write('livestations', all); }
    async function myLiveStations() {
      const e = sessionEmail(); if (!e) return [];
      const me = read('users', {})[e]?.id || e;
      return Object.values(liveAll())
        .filter(r => r.examiner_id === me || r.candidate_id === me)
        .sort((x, y) => (y.updated_at || 0) - (x.updated_at || 0));
    }
    /* Local mode has no socket, but it also has no egress: reading a
       browser object costs nothing, so it can afford to look closely.
       A `storage` event carries the other tab's write the moment it
       lands — which is the whole of the two-device case on one machine —
       and a short interval covers a change made in this tab. Saying we
       are live lets the caller stand its own (network-shaped) timer down;
       here, that timer would only be re-reading the same object. */
    function watchLiveStation(lid, fn, onStatus) {
      let stopped = false, seen = '';
      const look = () => {
        if (stopped) return;
        const r = liveAll()[lid];
        if (!r) return;
        const k = String(r.updated_at || '') + '|' + JSON.stringify(r.state || {});
        if (k === seen) return;
        seen = k;
        try { fn(r); } catch {}
      };
      const onStore = e => { if (!e || !e.key || e.key === NS + 'livestations') look(); };
      const t = setInterval(look, 700);
      try { window.addEventListener('storage', onStore); } catch {}
      try { onStatus?.(true); } catch {}
      return () => {
        stopped = true; clearInterval(t);
        try { window.removeEventListener('storage', onStore); } catch {}
        try { onStatus?.(false); } catch {}
      };
    }
    async function getOsceBlueprint() { return read('osceblueprint', null); }
    async function saveOsceBlueprint(b) { write('osceblueprint', b); return b; }
    /** Write a blueprint tag onto stations without touching anything else. */
    async function tagOsceStations(map) {
      const l = read('oscestations', []); let n = 0;
      l.forEach(s => { if (map[s.id]) { s.bp = map[s.id]; n++; } });
      write('oscestations', l); return n;
    }
    async function listOsceDecks() { const e = sessionEmail(); if (!e) return []; return read('oscedecks:' + e, []); }
    async function saveOsceDeck(d) {
      const e = sessionEmail(); if (!e) return d;
      const l = read('oscedecks:' + e, []); const i = l.findIndex(x => x.id === d.id);
      if (i >= 0) l[i] = d; else l.unshift(d);
      write('oscedecks:' + e, l); return d;
    }
    async function deleteOsceDeck(id) {
      const e = sessionEmail(); if (!e) return;
      write('oscedecks:' + e, read('oscedecks:' + e, []).filter(x => x.id !== id));
    }
    /* ---- what a candidate thinks of a station ----
       One row per station the candidate has an opinion about, and no row
       at all for the ones they have not. See js/stars.js for why the two
       marks are one field and not two flags. */
    async function listOsceStars() { const e = sessionEmail(); if (!e) return []; return read('oscestars:' + e, []); }
    /* ---- highlights and ink, per document ---- */
    async function getAnnotations(doc) { const e = sessionEmail(); if (!e) return null; return read('annot:' + e, {})[doc] || null; }
    async function saveAnnotations(doc, data) {
      const e = sessionEmail(); if (!e) return null;
      const all = read('annot:' + e, {});
      if (data && (data.marks || []).length) all[doc] = data; else delete all[doc];
      write('annot:' + e, all);
      return data;
    }
    /* ---- the simulator bucket ---- */
    async function listOsceBucket() { const e = sessionEmail(); if (!e) return []; return read('oscebucket:' + e, []); }
    async function setOsceBucket(stationId, inIt) {
      const e = sessionEmail(); if (!e) return null;
      const l = read('oscebucket:' + e, []).filter(x => x.stationId !== stationId);
      if (inIt) l.push({ stationId, at: Date.now() });
      write('oscebucket:' + e, l);
      return l;
    }
    async function clearOsceBucket(ids) {
      const e = sessionEmail(); if (!e) return;
      const drop = ids && ids.length ? new Set(ids) : null;
      write('oscebucket:' + e, drop ? read('oscebucket:' + e, []).filter(x => !drop.has(x.stationId)) : []);
    }
    async function setOsceStar(stationId, mark, note) {
      const e = sessionEmail(); if (!e) return null;
      const l = read('oscestars:' + e, []).filter(x => x.stationId !== stationId);
      const row = mark ? { stationId, mark, note: note || '', at: Date.now() } : null;
      if (row) l.unshift(row);
      write('oscestars:' + e, l);
      return row;
    }
    /* ---- case discussions ----
       A case is a whole document (vignette, phases, questions with model
       answers), so the LIST is a card and the case itself is fetched only
       when one is opened — the same split as the OSCE bank, and for the
       same reason: the bank page must not download every model answer. */
    async function getCases() { return read('cases', []).map(caseCard); }
    async function getCase(id) { return read('cases', []).find(x => x.id === id) || null; }
    async function publishCase(meta) {
      const rec = withCaseCounts(meta);
      Object.assign(rec, await contentTags(rec));
      const e = sessionEmail(); if (e) { rec.edited_by = e; rec.edited_at = Date.now(); }
      const l = read('cases', []); const i = l.findIndex(x => x.id === rec.id);
      if (i >= 0) l[i] = rec; else l.push(rec);
      write('cases', l); return rec;
    }
    async function unpublishCase(id) { write('cases', read('cases', []).filter(x => x.id !== id)); }
    /* ---- case discussions already had elsewhere ----
       Personal, not published: one candidate's own record of a conversation,
       imported from their own Drive folder.

       NAMED `caseNote`, NOT `discussion`. The Tea Room already owns
       listDiscussions/getDiscussion/saveDiscussion for its message board,
       and the second set silently shadowed the first — the importer wrote
       rows nothing could read back, and the list came up empty with no
       error anywhere. The same collision as `drive` vs `driveSave`, and it
       cost the same hour. */
    async function listCaseNotes() { const e = sessionEmail(); if (!e) return []; return Object.values(read('casenotes:' + e, {})).map(discCard); }
    async function getCaseNote(id) { const e = sessionEmail(); if (!e) return null; return read('casenotes:' + e, {})[id] || null; }
    async function saveCaseNote(d) {
      const e = sessionEmail(); if (!e) return d;
      const m = read('casenotes:' + e, {}); m[d.id] = d; write('casenotes:' + e, m); return d;
    }
    async function deleteCaseNote(id) { const e = sessionEmail(); if (!e) return; const m = read('casenotes:' + e, {}); delete m[id]; write('casenotes:' + e, m); }

    async function listCaseAttempts() { const e = sessionEmail(); if (!e) return []; return Object.values(read('caseattempts:' + e, {})).map(caseAttemptCard); }
    async function getCaseAttempt(id) { const e = sessionEmail(); if (!e) return null; return read('caseattempts:' + e, {})[id] || null; }
    async function saveCaseAttempt(a) { const e = sessionEmail(); if (!e) return a; const m = read('caseattempts:' + e, {}); m[a.id] = a; write('caseattempts:' + e, m); return a; }
    async function deleteCaseAttempt(id) { const e = sessionEmail(); if (!e) return; const m = read('caseattempts:' + e, {}); delete m[id]; write('caseattempts:' + e, m); }
    /* Local mode has no object store. The tape stays in the browser's own
       IndexedDB queue instead, so nothing is silently lost — it simply is
       not in the cloud, which is true and is said on screen. */
    async function uploadCaseAudio() { return null; }
    async function getCaseAudioUrl() { return null; }
    async function sweepCaseAudio() { return 0; }

    async function listOsceAttempts() { const e = sessionEmail(); if (!e) return []; return Object.values(read('osceattempts:' + e, {})).map(osceAttemptCard); }
    async function getOsceAttempt(id) { const e = sessionEmail(); if (!e) return null; return read('osceattempts:' + e, {})[id] || null; }
    async function saveOsceAttempt(a) { const e = sessionEmail(); if (!e) return a; const m = read('osceattempts:' + e, {}); m[a.id] = a; write('osceattempts:' + e, m); return a; }
    async function deleteOsceAttempt(id) { const e = sessionEmail(); if (!e) return; const m = read('osceattempts:' + e, {}); delete m[id]; write('osceattempts:' + e, m); }

    /* Local mode has no object store, so an image is kept as a data URL. That
       is fine for one device; the cloud path puts the bytes in storage and
       keeps only a path on the question. */
    async function uploadOsceImage(stationId, file) {
      const url = await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(String(fr.result));
        fr.onerror = () => rej(new Error('Could not read that image.'));
        fr.readAsDataURL(file);
      });
      return { path: url, url };
    }
    function osceImageUrl(path) { return path || ''; }
    async function deleteOsceImage() { /* nothing to delete: the data URL went with the question */ }

    async function uploadOsceAudio(attemptId, blob) {
      const e = sessionEmail(); if (!e) return null;
      const b64 = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.readAsDataURL(blob); });
      const m = read('osceaudio:' + e, {});
      m[attemptId] = { url: b64, at: Date.now() };
      write('osceaudio:' + e, m);
      return { path: attemptId, expires: Date.now() + 24 * 3600e3 };
    }
    async function getOsceAudioUrl(attemptId) { const e = sessionEmail(); if (!e) return null; return read('osceaudio:' + e, {})[attemptId]?.url || null; }
    async function sweepOsceAudio() {
      const e = sessionEmail(); if (!e) return 0;
      const m = read('osceaudio:' + e, {}); let n = 0;
      Object.keys(m).forEach(k => { if (Date.now() - (m[k].at || 0) > 24 * 3600e3) { delete m[k]; n++; } });
      if (n) write('osceaudio:' + e, m);
      return n;
    }

    /* ---- prepaid wallet ---- */
    async function getWalletConfig() { return read('walletcfg', { usdRate: 340, minTopUp: 300, packs: [300, 500, 1000, 2000] }); }
    async function saveWalletConfig(c) { write('walletcfg', c); return c; }
    async function listMyTopUps() { const e = sessionEmail(); if (!e) return []; return read('topups:' + e, []); }
    async function createTopUp(t) { const e = sessionEmail(); if (!e) throw new Error('Sign in first.');
      const l = read('topups:' + e, []); const row = Object.assign({ id: 't-' + Date.now().toString(36), created_at: new Date().toISOString(), user_email: e }, t);
      l.push(row); write('topups:' + e, l); const all = read('topupsall', []); all.push(row); write('topupsall', all); return row; }
    async function listAllTopUps() { return read('topupsall', []); }
    /** Developer credit for someone else — no slip, approved on the spot. */
    async function createTopUpFor(userId, t) {
      const all = users();
      const u = Object.values(all).find(x => x.id === userId || x.email === userId);
      const email = u ? u.email : userId;
      const row = Object.assign({ id: 't-' + Date.now().toString(36), created_at: new Date().toISOString(),
        user_email: email, user_id: u?.id || userId, status: 'approved', manual: true }, t);
      const l = read('topups:' + email, []); l.push(row); write('topups:' + email, l);
      const list = read('topupsall', []); list.push(row); write('topupsall', list);
      return row;
    }
    async function setTopUpStatus(id, status, note, extracted) {
      const stamp = r => { r.status = status; r.note = note || ''; if (extracted) r.extracted = extracted; };
      const all = read('topupsall', []); const r = all.find(x => x.id === id); if (r) { stamp(r); write('topupsall', all); }
      if (r?.user_email) { const l = read('topups:' + r.user_email, []); const m = l.find(x => x.id === id); if (m) { stamp(m); write('topups:' + r.user_email, l); } }
      return r; }
    /* THE GATE, mirrored. The cloud enforces it in the read policy; here it
       has to be applied on the way out or local mode would show a draft to
       everybody and the tests of the gate would prove nothing.

       An editor sees everything, because content they cannot see is
       content they cannot review. */
    function gateByReview(rows, me) {
      if (me && me.isEditor) return rows;
      /* A ROW WITH NO STATUS AT ALL PREDATES THE GATE, and is published.
         This is the local mirror of what the schema does: the column is
         added with a default of 'published', so everything already in the
         bank stays visible, and only then does the default become 'draft'
         for what is written afterwards. Reading a missing value as 'draft'
         instead would empty the bank of everyone already using it —
         which is the one failure this whole release had to avoid. */
      return rows.filter(r => r.review_status == null || r.review_status === 'published');
    }
    async function getPublishedPapers() {
      const me = await currentUser().catch(() => null);
      return gateByReview(read('published', []), me).map(({ content, ...card }) => card);
    }
    /* The CONTENT reads are gated too. A card list that hides a draft but a
       content read that hands it over is not a gate — the paper page asks
       for the content by id, and an id is easy to guess. */
    async function getPaperContent(id) {
      const me = await currentUser().catch(() => null);
      const p = gateByReview(read('published', []), me).find(x => x.id === id);
      return p ? (p.content || null) : null;
    }
    async function getPaperContents() {
      const me = await currentUser().catch(() => null);
      return gateByReview(read('published', []), me).map(p => ({ id: p.id, content: p.content || null }));
    }
    /* THE REVIEW STATE SURVIVES AN EDIT. Storing locally replaces the whole
       record, so without this a reviewed paper would lose its status —
       or worse, silently drop back to draft — the moment somebody fixed a
       typo in it. A NEW record starts as a draft; an existing one keeps
       whatever it already had. The cloud gets both halves from the column
       default and an upsert that does not name the column. */
    function keepReviewState(rec, prev) {
      if (prev) {
        /* Copied through exactly, including absent — a row that predates
           the gate must not acquire a 'draft' by being edited. */
        rec.review_status = prev.review_status;
        if (prev.reviewed_by) rec.reviewed_by = prev.reviewed_by;
        if (prev.reviewed_at) rec.reviewed_at = prev.reviewed_at;
      } else if (!rec.review_status) {
        rec.review_status = 'draft';
      }
      return rec;
    }

    async function publishPaper(meta) {
      /* The same stamp as the cloud. Local mode is where the two-person
         flows get tested, and a rule that only one backend applies is a
         rule that gets tested on the wrong one. */
      Object.assign(meta, await contentTags(meta));
      const list = read('published', []); const i = list.findIndex(p => p.id === meta.id);
      keepReviewState(meta, i >= 0 ? list[i] : null);
      if (i >= 0) list[i] = meta; else list.push(meta); write('published', list);
      await logContent('papers', meta.id, i >= 0 ? 'edited' : 'added', i >= 0 ? {} : { status: meta.review_status, edition: Number(meta.edition) || 1 });
      return meta;
    }
    async function unpublishPaper(id) { write('published', read('published', []).filter(p => p.id !== id)); await logContent('papers', id, 'deleted'); }

    /* ---------- THE RECORD BEHIND A CARD (v156) ----------
       What the cloud keeps with a trigger (schema section 43), kept here by
       hand, because the panel that reads it has to be testable. */
    async function logContent(table, id, action, detail) {
      const me = await currentUser().catch(() => null);
      const log = read('contentlog', []);
      const last = log.filter(r => r.table === table && r.id === id).pop();
      if (action === 'edited' && last && last.action === 'edited' && last.actor === (me && me.id)
          && Date.now() - last.at < 36e5) last.at = Date.now();
      else log.push({ table, id, action, detail: detail || {}, actor: me ? me.id : null, at: Date.now() });
      write('contentlog', log.slice(-2000));
    }
    async function contentRecord(table, id) {
      const me = await currentUser();
      if (!me || !me.isDeveloper) throw new Error('Only the developer can open this record.');
      const t = setOf(table); if (!t) throw new Error('Unknown content table: ' + table);
      const r = read(t.key, []).find(x => x.id === id);
      if (!r) return null;
      const names = {}; Object.values(users()).forEach(u => { names[u.id] = u.name; });
      const nameOf = uid => uid ? (names[uid] || 'A former member') : '';
      const read_ = read('questionreviews', []).filter(x => x.setTable === table && x.setId === id);
      const by = {}; read_.forEach(x => { by[x.reviewedBy] = (by[x.reviewedBy] || 0) + 1; });
      const mine = k => k.startsWith(id + ':');
      const log = read('contentlog', []).filter(x => x.table === table && x.id === id);
      const added = log.find(x => x.action === 'added');
      return { id, table, title: String(t.title(r) || id), status: r.review_status || 'published',
        added: added ? added.at : null,
        reviewedAt: r.reviewed_at || null, reviewedBy: nameOf(r.reviewed_by),
        edition: Number(r.edition) || 1, archivedAt: r.archivedAt || null,
        tracks: (r.tracks || []).slice(), subject: r.subject || null,
        source: r.source || '', driveKey: r.driveKey || '',
        categoryId: r.categoryId || '', sectionId: r.sectionId || '', topicId: r.topicId || '',
        readers: Object.keys(by).map(u => ({ name: nameOf(u), n: by[u] })).sort((a, b) => b.n - a.n),
        answers: Object.entries(read('qstats', {})).reduce((n, [k, v]) => n + (mine(k) ? (v.attempts || 0) : 0), 0),
        flags: new Set((await listGlobalFlaggedKeys()).filter(mine)).size,
        history: log.slice().reverse().slice(0, 40).map(x => ({ at: x.at, who: nameOf(x.actor), action: x.action, detail: x.detail })) };
    }
    /* TAKEN BACK, NOT DELETED. The row, its marks and its editor's record
       stay; it goes to the review queue, and submitting it there is what
       puts it back in front of candidates. */
    async function withdrawSet(table, id) {
      const me = await currentUser();
      if (!me || !me.isDeveloper) throw new Error('Only the developer can unpublish a set.');
      const t = setOf(table); if (!t) throw new Error('Unknown content table: ' + table);
      const l = read(t.key, []); const r = l.find(x => x.id === id);
      if (!r) throw new Error('That set no longer exists.');
      r.review_status = 'draft'; write(t.key, l);
      await logContent(table, id, 'unpublished', { from: 'published', to: 'draft' });
      return id;
    }
    /* Where a paper sits in the syllabus. The paper's id does not change, so
       every mark and note filed under it stays attached. */
    async function refilePaper(id, place) {
      const me = await currentUser();
      if (!me || !me.isEditor) throw new Error('Only an editor can move a paper.');
      const l = read('published', []); const r = l.find(x => x.id === id);
      if (!r) throw new Error('That paper no longer exists.');
      const from = r.topicId;
      ['categoryId', 'sectionId', 'topicId'].forEach(k => { r[k] = place[k]; });
      write('published', l);
      if (from !== r.topicId) await logContent('papers', id, 'topic', { from, to: r.topicId });
      return id;
    }

    /* exam date */
    async function getExamDate() { const e = sessionEmail(); return (e && users()[e]?.examDate) || null; }
    async function setExamDate(iso) { const e = sessionEmail(); if (e) { const all = users(); all[e].examDate = iso; write('users', all); } }

    /* resume sessions */
    const sKey = e => 'sessions.' + e;
    async function saveSession(key, state) { const e = sessionEmail(); if (!e) return; const s = read(sKey(e), {}); s[key] = { state, updated: Date.now() }; write(sKey(e), s); }
    async function loadSession(key) { const e = sessionEmail(); return e ? (read(sKey(e), {})[key]?.state || null) : null; }
    async function clearSession(key) { const e = sessionEmail(); if (!e) return; const s = read(sKey(e), {}); delete s[key]; write(sKey(e), s); }
    async function listSessions() { const e = sessionEmail(); if (!e) return []; const s = read(sKey(e), {}); return Object.entries(s).map(([key, v]) => ({ key, updated: v.updated, state: v.state })); }

    /* notes */
    const nKey = e => 'notes.' + e;
    async function getNote(qk) { const e = sessionEmail(); return e ? (read(nKey(e), {})[qk] || null) : null; }
    async function saveNote(qk, body) { const e = sessionEmail(); if (!e) return; const n = read(nKey(e), {}); if (body) n[qk] = body; else delete n[qk]; write(nKey(e), n); }
    async function getNotesForPaper(prefix) { const e = sessionEmail(); if (!e) return {}; const n = read(nKey(e), {}); const out = {}; for (const k in n) if (k.startsWith(prefix)) out[k] = n[k]; return out; }

    async function listAllNotes() { const e = sessionEmail(); if (!e) return []; const n = read(nKey(e), {}); return Object.entries(n).map(([question_key, body]) => ({ question_key, body })); }

    /* custom curriculum */
    /* ---------- ONE CURRICULUM PER COURSE ----------
       Until v119 there was a single tree for the whole platform, which was
       the O&G Part 2 tree: adding "Anatomy" for a Part 1 course would have
       shown it to every Part 2 candidate as a sixth category beside
       Obstetrics and Gynaecology. A syllabus is the one thing that cannot
       be shared between exams — it IS the exam's shape.

       The legacy key is read as `pgim-og-2`'s own tree when that course has
       no row of its own, so nothing the owner added before this is lost. */
    const currKey = t => 'curriculum:' + (t || 'default');
    async function getCustomCurriculum(trackId) {
      const own = read(currKey(trackId), null);
      if (own) return own;
      /* The pre-v119 single tree belonged to the course that existed. */
      if (!trackId || trackId === 'pgim-og-2' || trackId === 'default') {
        const legacy = read('curriculum', null);
        if (legacy) return legacy;
      }
      return { categories: [] };
    }
    async function saveCustomCurriculum(data, trackId) { write(currKey(trackId), data); }

    /* AI saves (chats, charts, infographics, mind maps, summaries) */
    const aKey = e => 'aisaves.' + e;
    const newId = () => 'ai-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    async function saveAiItem(item) {
      const e = sessionEmail(); if (!e) return null;
      const list = read(aKey(e), []);
      const rec = { id: newId(), questionKey: item.questionKey || null, paperTitle: item.paperTitle || '', kind: item.kind, title: item.title || '', content: item.content || '', mime: item.mime || 'text/plain', created: Date.now() };
      list.unshift(rec); if (list.length > 1000) list.length = 1000; write(aKey(e), list); return rec;
    }
    async function saveAiChat(questionKey, messages, paperTitle) {
      const e = sessionEmail(); if (!e) return null;
      const list = read(aKey(e), []);
      const i = list.findIndex(x => x.kind === 'chat' && x.questionKey === questionKey);
      const rec = { id: i >= 0 ? list[i].id : newId(), questionKey, paperTitle: paperTitle || (i >= 0 ? list[i].paperTitle : ''), kind: 'chat', title: 'Conversation', content: JSON.stringify(messages || []), mime: 'application/json', created: i >= 0 ? list[i].created : Date.now(), updated: Date.now() };
      if (i >= 0) list[i] = rec; else list.unshift(rec); write(aKey(e), list); return rec;
    }
    async function listAiItems(questionKey) { const e = sessionEmail(); if (!e) return []; const list = read(aKey(e), []); return questionKey ? list.filter(x => x.questionKey === questionKey) : list; }
    async function deleteAiItem(id) { const e = sessionEmail(); if (!e) return; write(aKey(e), read(aKey(e), []).filter(x => x.id !== id)); }

    /* question edits (developer flag + explanation override) — global on this device */
    async function getQuestionEdit(qk) { const m = read('qedits', {}); return m[qk] || null; }
    async function saveQuestionEdit(qk, patch) {
      const m = read('qedits', {}); m[qk] = Object.assign({}, m[qk], patch, { updated: Date.now() });
      if (!m[qk].flagged && !m[qk].flag_note && !m[qk].explanation) delete m[qk];
      write('qedits', m); return m[qk] || null;
    }

    /* per-user question edits (personal flag / correction) + simulator exclusion */
    const uqKey = e => 'uqedits.' + e;
    async function getUserQuestionEdit(qk) { const e = sessionEmail(); if (!e) return null; return read(uqKey(e), {})[qk] || null; }
    async function saveUserQuestionEdit(qk, patch) {
      const e = sessionEmail(); if (!e) return null;
      const m = read(uqKey(e), {});
      m[qk] = Object.assign({}, m[qk], patch, { updated: Date.now() });
      if (!m[qk].flagged && !m[qk].flag_note && !m[qk].explanation && !m[qk].excluded) delete m[qk];
      write(uqKey(e), m); return m[qk] || null;
    }
    async function listExcludedQuestions() { const e = sessionEmail(); if (!e) return []; const m = read(uqKey(e), {}); return Object.keys(m).filter(qk => m[qk].excluded); }

    /* flashcards — decks are global (developer-published); SRS progress is per-user */
    async function getFlashcardDecks() { return read('decks', []); }
    async function publishFlashcardDeck(meta) { Object.assign(meta, await contentTags(meta)); const l = read('decks', []); const i = l.findIndex(d => d.id === meta.id); if (i >= 0) l[i] = meta; else l.push(meta); write('decks', l); return meta; }
    async function unpublishFlashcardDeck(id) { write('decks', read('decks', []).filter(d => d.id !== id)); }
    const cpKey = e => 'cardprog.' + e;
    async function getCardProgress(deckId) { const e = sessionEmail(); if (!e) return {}; return read(cpKey(e), {})[deckId] || {}; }
    async function saveCardProgress(deckId, cardId, s) { const e = sessionEmail(); if (!e) return; const m = read(cpKey(e), {}); (m[deckId] || (m[deckId] = {}))[cardId] = s; write(cpKey(e), m); }
    async function listAllCardProgress() { const e = sessionEmail(); if (!e) return {}; return read(cpKey(e), {}); }

    /* blueprint — single global doc (developer-editable) */
    /* One blueprint per course — the exam's shape transfers to no other
       exam. The unkeyed row is the pre-v121 one and is read as the course
       that existed, so an uploaded blueprint is not lost. */
    const bpKey = t => t ? 'blueprint:' + t : 'blueprint';
    async function getBlueprint(trackId) {
      const own = read(bpKey(trackId), null);
      if (own) return own;
      if (!trackId || trackId === 'pgim-og-2') return read('blueprint', null);
      return null;
    }
    async function saveBlueprint(doc, trackId) { write(bpKey(trackId), doc); return doc; }

    /* adaptive-simulator mock results — per-user */
    const mKey = e => 'mocks.' + e;
    async function saveMockResult(result) { const e = sessionEmail(); if (!e) return null; await stampTrack(result); const l = read(mKey(e), []); result.id = result.id || ('mock-' + Date.now().toString(36)); l.unshift(result); if (l.length > 200) l.length = 200; write(mKey(e), l); return result; }
    async function listMockResults() { const e = sessionEmail(); if (!e) return []; return onThisCourse(read(mKey(e), [])); }
    /* BY ID, UNFILTERED. A review link to a mock sat on another course
       should open it, not deny it exists — the list is scoped so the
       history reads as this course's; one you asked for by name is one
       you already know about. */
    async function getMockResult(id) { const e = sessionEmail(); if (!e) return null; return read(mKey(e), []).find(m => m.id === id) || null; }

    /* review queue — wrong SBA/EMQ scheduled for spaced review */
    const rvKey = e => 'review.' + e;
    async function listReviewItems() { const e = sessionEmail(); if (!e) return []; const m = read(rvKey(e), {}); return Object.entries(m).map(([question_key, s]) => ({ question_key, ...s })); }
    async function saveReviewItem(qk, s) { const e = sessionEmail(); if (!e) return; const m = read(rvKey(e), {}); m[qk] = Object.assign({}, m[qk], s, { updated: Date.now() }); write(rvKey(e), m); }
    async function removeReviewItem(qk) { const e = sessionEmail(); if (!e) return; const m = read(rvKey(e), {}); delete m[qk]; write(rvKey(e), m); }

    /* users & feature flags (developer) */
    async function listAllUsers() {
      const all = users();
      /* Enrolments travel with the account. The console has to show which
         course each person is on and whether their access is live, and
         asking per row would be one read per user on a page that lists
         every user. */
      return Object.values(all).map(u => ({ id: u.id, name: u.name, email: u.email, position: u.position, xp: read(pKey(u.email), blankProgress()).xp || 0, createdAt: u.createdAt, featureFlags: u.featureFlags || {}, role: u.role || (norm(u.email) === devEmail ? 'admin' : 'student'), status: u.status || 'approved', enrolments: read('enrolments:' + u.email, []) }));
    }
    async function setUserFeature(userId, flag, on) {
      const all = users(); const u = Object.values(all).find(x => x.id === userId || x.email === userId);
      if (!u) return; (u.featureFlags || (u.featureFlags = {}))[flag] = !!on; if (!on) delete u.featureFlags[flag];
      write('users', all);
    }
    /* self-service switches (Simulator / Flashcards) from the Profile tab */
    async function setPref(flag, on) {
      const e = sessionEmail(); if (!e) return;
      const all = users(); const u = all[e]; if (!u) return;
      (u.prefs || (u.prefs = {}))[flag] = !!on; if (!on) delete u.prefs[flag];
      write('users', all);
    }
    async function listAiUsage() { return {}; }        // local mode has no AI backend
    async function listAiTokenUsage() { return []; }   // local mode has no token meter
    async function listMyTokenUsage() { return []; }
    async function getEligibleCounts() { return { all: 1, simulator: 1, dev: 1 }; }

    /* tracking + empirical stats (local: stats aggregate on-device, events dropped) */
    async function logEvents() {}
    async function listRecentEvents() { return []; }
    async function bumpQuestionStats(rows) {
      const m = read('qstats', {});
      (rows || []).forEach(r => {
        const s = m[r.k] || (m[r.k] = { attempts: 0, correct: 0, time: 0 });
        s.attempts++; if (r.ok) s.correct++; s.time += r.t || 0;
      });
      write('qstats', m);
    }
    async function listQuestionStats() {
      const m = read('qstats', {});
      return Object.entries(m).map(([k, s]) => ({ questionKey: k, attempts: s.attempts, correct: s.correct, totalTimeSec: s.time }));
    }
    async function saveCohortScore() {}
    async function listCohortScores() { return []; }

    /* flag review — merges BOTH layers: users' personal flags AND the
       developer's global flags (question_edits), so a flag raised while
       signed in as the developer shows up in the workshop too. */
    async function listAllFlags() {
      const e = sessionEmail(); if (!e) return [];
      const m = read(uqKey(e), {});
      const out = Object.entries(m).filter(([, v]) => v.flagged && !v.resolved)
        .map(([question_key, v]) => ({ questionKey: question_key, flagNote: v.flag_note || '', userEmail: e, userName: e, updated: v.updated, resolved: !!v.resolved }));
      const g = read('qedits', {});
      Object.entries(g).filter(([, v]) => v.flagged).forEach(([qk, v]) =>
        out.push({ questionKey: qk, flagNote: v.flag_note || '', userEmail: devEmail, userName: 'Developer', updated: v.updated, resolved: false }));
      return out;
    }
    async function resolveFlags(qk) {
      const e = sessionEmail(); if (!e) return;
      const m = read(uqKey(e), {}); if (m[qk]) { m[qk].resolved = true; write(uqKey(e), m); }
      const g = read('qedits', {}); if (g[qk]?.flagged) { g[qk].flagged = false; write('qedits', g); }
    }
    async function listGlobalFlaggedKeys() {
      const e = sessionEmail(); if (!e) return [];
      const m = read(uqKey(e), {});
      const g = read('qedits', {});
      return [...new Set([
        ...Object.keys(m).filter(k => m[k].flagged && !m[k].resolved),
        ...Object.keys(g).filter(k => g[k].flagged)
      ])];
    }

    /* personal decks (AI flashcards from wrong answers) */
    const udKey = e => 'userdecks.' + e;
    async function saveUserDeck(meta) { const e = sessionEmail(); if (!e) return null; await stampTrack(meta); const l = read(udKey(e), []); const i = l.findIndex(d => d.id === meta.id); if (i >= 0) l[i] = meta; else l.push(meta); write(udKey(e), l); return meta; }
    async function listUserDecks() { const e = sessionEmail(); return e ? onThisCourse(read(udKey(e), [])) : []; }
    async function deleteUserDeck(id) { const e = sessionEmail(); if (!e) return; write(udKey(e), read(udKey(e), []).filter(d => d.id !== id)); }

    /* registration + user status (local: always open/approved) */
    async function getRegistrationOpen() { return read('regopen', true); }
    async function setRegistrationOpen(open) { write('regopen', !!open); }
    async function setUserStatus(userId, status) {
      const all = users(); const u = Object.values(all).find(x => x.id === userId || x.email === userId);
      if (u) { u.status = status; write('users', all); }
    }
    /* ---- tracks & enrolments ----
       The local store mirrors the cloud's rules, not just its shape: a
       candidate enrols themselves on TRIAL and cannot make it 'active',
       because the two backends have to behave the same or the rule is
       only as strong as whichever one is asked. */
    /* Paid-for and not yet run out — a cancelled one still counts until
       the end of what was paid. The same test the cloud makes. */
    const subLive = x => (x.status === 'active' || x.status === 'cancelled')
      && !!x.currentPeriodEnd && new Date(x.currentPeriodEnd) > new Date();
    const seedTracks = () => {
      const t = read('tracks', null);
      if (t && t.length) return t;
      const one = [{ id: 'pgim-og-2', name: 'PGIM MD (Obstetrics & Gynaecology) — Part 2',
        short: 'O&G Part 2', stage: 'pg-exit', speciality: 'obgyn', subjects: [],
        sort: 10, isLive: true, isFree: true,
        positions: ['Registrar', 'Senior Registrar'] }];
      write('tracks', one); return one;
    };
    async function listTracks() { return seedTracks().slice().sort((a, b) => (a.sort || 0) - (b.sort || 0)); }
    async function saveTrack(t) {
      const l = seedTracks(); const i = l.findIndex(x => x.id === t.id);
      if (i >= 0) l[i] = Object.assign({}, l[i], t); else l.push(t);
      write('tracks', l); return t;
    }
    const enKey = () => 'enrolments:' + (sessionEmail() || '');
    async function myEnrolments() {
      if (!sessionEmail()) return [];
      const l = read(enKey(), null);
      if (l) return l;
      /* Everyone already here is studying the one track that exists. */
      const seeded = [{ trackId: 'pgim-og-2', isPrimary: true, status: 'active', validUntil: null }];
      write(enKey(), seeded); return seeded;
    }
    async function enrol(trackId) {
      const tracks = seedTracks();
      const t = tracks.find(x => x.id === trackId);
      if (!t) throw new Error('No such course.');
      /* A CANDIDATE MAY ONLY ENROL IN AN OPEN COURSE; AN ADMIN MAY STAND
         IN ANY. The cloud says exactly this — "enrolments own insert"
         requires t.is_live, and "enrolments admin all" overrides it — and
         local mode refused everybody, which made the admin's own switch
         work in production and fail in testing. A rule only one backend
         applies is a rule that gets tested on the wrong one. */
      if (!t.isLive) {
        const me = await currentUser();
        if (!me || !me.isDeveloper) throw new Error('That course is not open yet.');
      }
      const l = await myEnrolments();
      if (!l.some(e => e.trackId === trackId)) {
        /* TRIAL, never active — the same refusal the database makes. */
        l.push({ trackId, isPrimary: false, status: 'trial', validUntil: null });
        write(enKey(), l);
      }
      return l;
    }
    async function setPrimaryTrack(trackId) {
      const l = await myEnrolments();
      if (!l.some(e => e.trackId === trackId)) await enrol(trackId);
      const l2 = await myEnrolments();
      l2.forEach(e => { e.isPrimary = e.trackId === trackId; });
      write(enKey(), l2); return l2;
    }
    async function grantEnrolment(userId, trackId, status, validUntil) {
      const me = await currentUser();
      if (!me || !me.isDeveloper) throw new Error('Only an admin may grant a course.');
      const all = users(); const u = Object.values(all).find(x => x.id === userId || x.email === userId);
      if (!u) throw new Error('No such account.');
      const k = 'enrolments:' + u.email;
      const l = read(k, []);
      const row = l.find(e => e.trackId === trackId);
      if (row) { row.status = status; row.validUntil = validUntil || null; }
      else l.push({ trackId, isPrimary: !l.length, status, validUntil: validUntil || null });
      write(k, l); return l;
    }
    /** May this account read content tagged with these tracks? */
    async function canReadTracks(list) {
      const t = (list || []);
      if (!t.length) { const me = await currentUser(); return !!(me && me.isEditor); }
      const me = await currentUser();
      if (me && me.isEditor) return true;
      const tracks = seedTracks();
      if (t.some(id => tracks.find(x => x.id === id)?.isFree)) return true;
      const mine = await myEnrolments();
      return mine.some(e => t.includes(e.trackId) && e.status === 'active'
        && (!e.validUntil || new Date(e.validUntil) > new Date()));
    }

    /* ---------- CONTENT FILED NOWHERE ----------
       v115 chose to make untagged content invisible to everyone but an
       editor, and justified it on the grounds that it fails LOUDLY —
       "an editor still sees the row and the console can say it is filed
       nowhere". This is the part that says so. Without it the choice is
       not fail-loud, it is fail-silent, which is the worst of both. */
    const TAGGED = [
      { table: 'papers', key: 'published', label: 'Paper', title: r => r.title || r.name || r.id },
      { table: 'osce_stations', key: 'oscestations', label: 'OSCE station', title: r => r.topic || r.id },
      { table: 'flashcard_decks', key: 'decks', label: 'Flashcard deck', title: r => r.title || r.name || r.id },
      { table: 'essay_papers', key: 'essaypapers', label: 'Essay paper', title: r => r.title || r.name || r.id },
      { table: 'cpd_volumes', key: 'cpdvolumes', label: 'CPD volume', title: r => r.title || r.name || r.id },
      { table: 'case_files', key: 'cases', label: 'Case', title: r => r.title || r.topic || r.id }
    ];
    async function listUntagged() {
      const me = await currentUser();
      if (!me || !me.isEditor) throw new Error('Only an editor may look for untagged content.');
      const out = [];
      TAGGED.forEach(t => read(t.key, []).forEach(r => {
        if (!(Array.isArray(r.tracks) ? r.tracks.filter(Boolean).length : 0)) {
          out.push({ table: t.table, label: t.label, id: r.id, title: String(t.title(r) || r.id) });
        }
      }));
      return out;
    }
    /** File content under a course. `ids` null/empty = every untagged row in that table. */
    /* ---------- EDITIONS AND ARCHIVING ----------
       Only papers and osce_stations carry an edition: they are the two
       banks being re-made, and the two the review flow already covers. */
    const EDITIONED = { papers: 'published', osce_stations: 'oscestations' };
    async function setEdition(table, ids, edition) {
      const me = await currentUser();
      if (!me || !me.isEditor) throw new Error("Only an editor can change a paper's edition.");
      const key = EDITIONED[table]; if (!key) throw new Error('That bank has no editions.');
      const n = Math.max(1, Number(edition) || 1);
      const want = new Set(ids || []); const l = read(key, []); let hit = 0;
      const was = {};
      l.forEach(r => { if (want.has(r.id)) { was[r.id] = Number(r.edition) || 1; r.edition = n; hit++; } });
      write(key, l);
      for (const id in was) if (was[id] !== n) await logContent(table, id, 'edition', { from: was[id], to: n });
      return hit;
    }
    /* ARCHIVING IS NOT DELETING, and the difference is a candidate's
       history: review.js loads the paper to show the questions of an
       attempt already sat. unpublishPaper() removes the row; this keeps
       it and only stops it being offered. */
    async function setArchived(table, ids, archived) {
      const me = await currentUser();
      if (!me || !me.isEditor) throw new Error('Only an editor can archive content.');
      const key = EDITIONED[table]; if (!key) throw new Error('That bank cannot be archived.');
      const stamp = archived ? new Date().toISOString() : null;
      const want = new Set(ids || []); const l = read(key, []); let hit = 0;
      l.forEach(r => { if (want.has(r.id)) { r.archivedAt = stamp; hit++; } });
      write(key, l);
      for (const id of want) await logContent(table, id, archived ? 'archived' : 'restored');
      return hit;
    }

    /* ---------- SPONSORED PRE-ROLL (v139) ----------
       The local mirror keeps the SAME rules the policies keep in the
       cloud — only a live, approved, in-date campaign is served; an
       impression is filed under the viewer's own id and only once per
       campaign per day; editing the creative drops the approval. A rule
       only one backend applies is a rule tested on the wrong one. */
    const adToday = () => new Date().toISOString().slice(0, 10);
    const adServable = c => c.status === 'live' && !!c.approved_at
      && (!c.starts_on || c.starts_on <= adToday())
      && (!c.ends_on || c.ends_on >= adToday());
    const adCard = c => ({ id: c.id, sponsor: c.sponsor, title: c.title,
      mediaUrl: c.media_url, posterUrl: c.poster_url, durationS: c.duration_s,
      tracks: c.tracks || [] });

    async function myPlan() {
      const e = sessionEmail(); if (!e) return 'free';
      /* Paying for a course is being on a paid plan — no ads. Derived, not
         stored: a stored 'paid' would outlive the subscription it came from. */
      if (subsOf(e).some(subLive)) return 'paid';
      return (read('profile:' + norm(e), {}) || {}).plan || 'free';
    }
    /* ---- subscriptions (v149) ----
       There is no PayHere here. Subscribing succeeds at once, so every
       screen around it can be driven in a test; the cloud's version goes
       through /api/pay and the gateway. The RULES are the same: a free or
       unpriced course cannot be bought, one active subscription per
       course, and cancelling keeps what was paid for. */
    const subsKey = e => 'subscriptions:' + norm(e || '');
    const subsOf = e => (e ? read(subsKey(e), []) : []);
    async function startSubscription(trackId, customer) {
      const e = sessionEmail(); if (!e) throw new Error('Please sign in again.');
      const t = seedTracks().find(x => x.id === trackId);
      if (!t) throw new Error('No such course.');
      if (t.isFree) throw new Error('This course is free — there is nothing to pay.');
      if (!(Number(t.priceLkr) > 0)) throw new Error('This course has no price yet.');
      const l = subsOf(e);
      if (l.some(x => x.trackId === trackId && x.status === 'active')) throw new Error('You already have a subscription to this course.');
      const phone = String(customer?.phone || '').replace(/[^\d+]/g, '');
      if (!/^\+?\d{9,15}$/.test(phone)) throw new Error('Please give a phone number PayHere can reach.');
      if (!String(customer?.city || '').trim()) throw new Error('Please give your city.');
      const period = t.billingPeriod === 'year' ? 'year' : 'month';
      const end = new Date(); if (period === 'year') end.setFullYear(end.getFullYear() + 1); else end.setMonth(end.getMonth() + 1);
      end.setDate(end.getDate() + 3);
      const sub = { id: 'sub-' + Math.random().toString(36).slice(2, 10), trackId, orderId: 'AUR-LOCAL' + Date.now(),
        mode: 'local', amountLkr: Number(t.priceLkr), period, status: 'active',
        currentPeriodEnd: end.toISOString(), cancelRequestedAt: null, cancelledAt: null, createdAt: new Date().toISOString() };
      l.push(sub); write(subsKey(e), l);
      /* What the payment notification does in the cloud. */
      const k = enKey(); const en = (await myEnrolments()).slice();
      const row = en.find(x => x.trackId === trackId);
      if (row) { row.status = 'active'; row.validUntil = sub.currentPeriodEnd; }
      else en.push({ trackId, isPrimary: !en.some(x => x.isPrimary), status: 'active', validUntil: sub.currentPeriodEnd });
      write(k, en);
      return { simulated: true, subscription: sub };
    }
    async function mySubscriptions() { return subsOf(sessionEmail()).slice().reverse(); }
    async function cancelSubscription(id) {
      const e = sessionEmail(); const l = subsOf(e); const s = l.find(x => x.id === id);
      if (!s) throw new Error('No such subscription.');
      if (s.status !== 'cancelled') {
        if (s.status !== 'active') throw new Error('Only an active subscription can be cancelled.');
        s.status = 'cancelled'; s.cancelledAt = new Date().toISOString(); write(subsKey(e), l);
      }
      return { status: 'cancelled', until: s.currentPeriodEnd };
    }
    async function listSubscriptions() {
      const me = await currentUser();
      if (!me || !me.isDeveloper) throw new Error('Only an admin may see subscriptions.');
      return Object.values(users()).flatMap(u => subsOf(u.email).map(x => Object.assign({}, x,
        { userId: u.id, name: u.name, email: u.email })))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    }
    async function markSubscriptionCancelled(id) {
      const me = await currentUser();
      if (!me || !me.isDeveloper) throw new Error('Only an admin may change a subscription.');
      for (const u of Object.values(users())) {
        const l = subsOf(u.email); const s = l.find(x => x.id === id);
        if (s) { s.status = 'cancelled'; s.cancelledAt = new Date().toISOString(); write(subsKey(u.email), l); return true; }
      }
      throw new Error('No such subscription.');
    }
    async function setPlan(email, plan) {
      const me = await currentUser();
      if (!me || !me.isAdmin) throw new Error('Only an admin can change a plan.');
      const k = 'profile:' + norm(email);
      const row = read(k, {}); row.plan = plan === 'paid' ? 'paid' : 'free'; write(k, row);
      return row.plan;
    }
    /** What a candidate may be shown — never a draft, never unapproved. */
    async function liveAds() { return read('ads', []).filter(adServable).map(adCard); }
    /** Every campaign, for the console. */
    async function listCampaigns() {
      const me = await currentUser();
      if (!me || !me.isEditor) throw new Error('Only an editor may manage campaigns.');
      return read('ads', []).slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    }
    async function saveCampaign(c) {
      const me = await currentUser();
      if (!me || !me.isEditor) throw new Error('Only an editor may manage campaigns.');
      const list = read('ads', []);
      const i = c.id ? list.findIndex(x => x.id === c.id) : -1;
      const now = new Date().toISOString();
      if (i < 0) {
        const row = { id: 'ad' + Date.now() + Math.random().toString(36).slice(2, 6),
          sponsor: c.sponsor || '', title: c.title || '', media_url: c.mediaUrl || '',
          poster_url: c.posterUrl || '', duration_s: Number(c.durationS) || 5,
          status: 'draft', approved_by: null, approved_at: null,
          starts_on: c.startsOn || null, ends_on: c.endsOn || null,
          tracks: c.tracks || [], notes: c.notes || '',
          created_by: sessionEmail(), created_at: now, updated_at: now };
        list.unshift(row); write('ads', list); return row;
      }
      const old = list[i];
      /* THE GATE IS NOT THEATRE. Approving a creative and then swapping
         the file is the one way it becomes one, so any change to what
         is actually shown drops the approval — the same trigger the
         cloud runs. */
      const changed = ['mediaUrl:media_url', 'posterUrl:poster_url', 'title:title',
        'sponsor:sponsor', 'durationS:duration_s']
        .some(pair => { const [k, col] = pair.split(':');
          return c[k] !== undefined && String(c[k]) !== String(old[col]); });
      Object.assign(old, {
        sponsor: c.sponsor ?? old.sponsor, title: c.title ?? old.title,
        media_url: c.mediaUrl ?? old.media_url, poster_url: c.posterUrl ?? old.poster_url,
        duration_s: Number(c.durationS ?? old.duration_s) || 5,
        starts_on: c.startsOn ?? old.starts_on, ends_on: c.endsOn ?? old.ends_on,
        tracks: c.tracks ?? old.tracks, notes: c.notes ?? old.notes, updated_at: now });
      if (changed) {
        old.approved_at = null; old.approved_by = null;
        if (old.status === 'approved' || old.status === 'live') old.status = 'draft';
      }
      write('ads', list); return old;
    }
    async function approveCampaign(id) {
      const me = await currentUser();
      if (!me || !me.isEditor) throw new Error('Only an editor can approve a campaign.');
      const list = read('ads', []); const c = list.find(x => x.id === id);
      if (!c) throw new Error('No such campaign.');
      c.approved_at = new Date().toISOString(); c.approved_by = sessionEmail();
      if (c.status === 'draft') c.status = 'approved';
      write('ads', list); return c;
    }
    async function setCampaignStatus(id, status) {
      const me = await currentUser();
      if (!me || !me.isEditor) throw new Error('Only an editor may manage campaigns.');
      const list = read('ads', []); const c = list.find(x => x.id === id);
      if (!c) throw new Error('No such campaign.');
      /* Nothing goes on air that a human has not signed off. */
      if (status === 'live' && !c.approved_at) throw new Error('Approve the creative before it goes live.');
      c.status = status; c.updated_at = new Date().toISOString();
      write('ads', list); return c;
    }
    async function recordImpression(campaignId, watchedMs, completed) {
      const e = sessionEmail(); if (!e) return false;
      const c = read('ads', []).find(x => x.id === campaignId);
      if (!c || !adServable(c)) return false;
      const rows = read('adimp', []);
      const day = adToday();
      /* The unique index, kept by hand: one per campaign per person per
         day, so a refresh loop cannot inflate what a sponsor is sold. */
      if (rows.some(r => r.campaign_id === campaignId && r.user_id === e && r.day === day)) return false;
      rows.push({ campaign_id: campaignId, user_id: e, day,
        watched_ms: Number(watchedMs) || 0, completed: !!completed,
        created_at: new Date().toISOString() });
      write('adimp', rows); return true;
    }
    async function adReport(fromDay, toDay) {
      const me = await currentUser();
      if (!me || !me.isEditor) throw new Error('Only an editor may read the report.');
      const camps = read('ads', []);
      const rows = read('adimp', []).filter(r =>
        (!fromDay || r.day >= fromDay) && (!toDay || r.day <= toDay));
      return camps.map(c => {
        const mine = rows.filter(r => r.campaign_id === c.id);
        return { id: c.id, sponsor: c.sponsor, title: c.title, status: c.status,
          approvedBy: c.approved_by || null, approvedAt: c.approved_at || null,
          impressions: mine.length,
          people: new Set(mine.map(r => r.user_id)).size,
          completed: mine.filter(r => r.completed).length,
          byDay: Object.entries(mine.reduce((m, r) => (m[r.day] = (m[r.day] || 0) + 1, m), {}))
            .sort((a, b) => a[0].localeCompare(b[0])).map(([day, n]) => ({ day, n })) };
      }).filter(r => r.impressions || r.status !== 'ended');
    }

    /* ---------- AD SETTINGS (v140) ----------
       v139 shipped a pre-roll its own author could not see. These make
       it assessable without weakening what a sponsor is told: showing
       an ad more often changes who LOOKS at one, never what is
       COUNTED — the per-day unique index is untouched by any of it. */
    async function getAdSettings() {
      const d = read('adcfg', null);
      return Object.assign({ enabled: true, frequency: 'session',
        includePaid: false, includeStaff: false }, d || {});
    }
    async function saveAdSettings(cfg) {
      const me = await currentUser();
      if (!me || !me.isEditor) throw new Error('Only an editor may change ad settings.');
      const cur = await getAdSettings();
      const next = Object.assign({}, cur, cfg || {});
      next.enabled = !!next.enabled;
      next.includePaid = !!next.includePaid;
      next.includeStaff = !!next.includeStaff;
      if (!['session', 'always', 'day'].includes(next.frequency)) next.frequency = 'session';
      write('adcfg', next); return next;
    }
    /** Test aid: drop MY OWN impressions for today so counting can be
        tried again. Never anybody else's — see section 40. */
    async function clearMyImpressionsToday() {
      const me = await currentUser();
      if (!me || !me.isEditor) throw new Error('Only an editor may clear their own impressions.');
      const e = sessionEmail(); const day = adToday();
      const rows = read('adimp', []);
      const keep = rows.filter(r => !(r.user_id === e && r.day === day));
      write('adimp', keep); return rows.length - keep.length;
    }

    async function fileUnder(table, ids, trackIds, subject) {
      const me = await currentUser();
      if (!me || !me.isEditor) throw new Error('Only an editor may file content.');
      const t = TAGGED.find(x => x.table === table);
      if (!t) throw new Error('Unknown content table: ' + table);
      const tracks = (trackIds || []).filter(Boolean);
      if (!tracks.length) throw new Error('Choose at least one course to file it under.');
      const want = ids && ids.length ? new Set(ids) : null;
      const l = read(t.key, []); let n = 0; const moved = [];
      l.forEach(r => {
        const untagged = !(Array.isArray(r.tracks) ? r.tracks.filter(Boolean).length : 0);
        if (want ? want.has(r.id) : untagged) {
          moved.push([r.id, r.tracks || []]);
          r.tracks = tracks.slice();
          if (subject) r.subject = subject;
          n++;
        }
      });
      write(t.key, l);
      if (EDITIONED[table]) for (const [id, from] of moved) await logContent(table, id, 'moved', { from, to: tracks, subject: subject || null });
      return n;
    }

    /* ---------- REVIEW BEFORE ANYBODY SITS IT ----------
       A set of questions reaches candidates only after an editor has been
       through it. Locally the status lives on the stored record; in the
       cloud it is a column with a trigger, because a check that lives only
       in the browser is not a check.

       NOTHING HERE IS WRITTEN ON PUBLISH. A new record gets 'draft' when
       it is first stored and keeps whatever it has on an edit, so fixing a
       typo in a reviewed paper does not send it back to the queue. */
    const REVIEWABLE = [
      /* `topic` is what the re-make backlog groups by (v137): a paper
         awaiting review is the evidence that a topic is IN FLIGHT rather
         than untouched, and without it that state cannot be told from
         "nobody has started". The read must carry what the view filters
         on — the bug of v117, v121, v129, v131, v132. */
      { table: 'papers', key: 'published', label: 'Paper', title: r => r.title || r.id,
        topic: r => r.topicId || (r.meta && r.meta.topicId) || '' },
      { table: 'osce_stations', key: 'oscestations', label: 'OSCE station', title: r => r.topic || r.id,
        topic: r => r.topic || '' }
    ];
    const setOf = t => REVIEWABLE.find(x => x.table === t);

    /** Sets an editor has not finished with. */
    async function listForReview() {
      const me = await currentUser();
      if (!me || !me.isEditor) throw new Error('Only an editor may review questions.');
      const out = [];
      REVIEWABLE.forEach(t => read(t.key, []).forEach(r => {
        /* Only an explicit non-published status is waiting for somebody.
           A row with none predates the gate and is already in the bank. */
        if (r.review_status && r.review_status !== 'published') {
          out.push({ table: t.table, label: t.label, id: r.id, title: String(t.title(r) || r.id),
            status: r.review_status, tracks: r.tracks || [], subject: r.subject || null,
            topicId: t.topic ? String(t.topic(r) || '') : '',
            edition: Number(r.edition) || 1,
            questionCount: countQuestions(t.table, r) });
        }
      }));
      return out;
    }
    function countQuestions(table, rec) {
      if (table === 'osce_stations') return (rec.questions || []).length;
      const c = rec.content || rec;
      return (c.sba || c.questions || []).length
        + (c.emq || c.themes || []).reduce((n, b) => n + (b.stems || []).length, 0)
        + (c.tf || c.truefalse || []).reduce((n, b) => n + (b.statements || b.stems || [b]).length, 0);
    }

    /** Record that this editor has been through these questions. */
    async function recordReviewed(table, setId, questionKeys) {
      const me = await currentUser();
      if (!me || !me.isEditor) throw new Error('Only an editor may review questions.');
      const log = read('questionreviews', []);
      const have = new Set(log.map(r => r.questionKey + '|' + r.reviewedBy));
      (questionKeys || []).forEach(qk => {
        if (have.has(qk + '|' + me.id)) return;
        log.push({ questionKey: qk, reviewedBy: me.id, setTable: table, setId, reviewedAt: Date.now() });
      });
      write('questionreviews', log);
      return log.length;
    }

    /** Finish a set: it becomes readable by candidates. */
    async function submitReview(table, setId, questionKeys) {
      const me = await currentUser();
      if (!me || !me.isEditor) throw new Error('Only an editor may review questions.');
      const t = setOf(table); if (!t) throw new Error('Unknown content table: ' + table);
      await recordReviewed(table, setId, questionKeys);
      const l = read(t.key, []);
      const rec = l.find(x => x.id === setId);
      if (!rec) throw new Error('That set no longer exists.');
      rec.review_status = 'published';
      rec.reviewed_by = me.id; rec.reviewed_at = Date.now();
      write(t.key, l);
      await logContent(table, setId, 'published');
      return rec;
    }

    /** How many questions each editor has been through. */
    async function reviewCounts() {
      const me = await currentUser();
      if (!me || !me.isEditor) throw new Error('Only an editor may see the review tally.');
      const log = read('questionreviews', []);
      const users = await listAllUsers();
      const by = {};
      log.forEach(r => { by[r.reviewedBy] = (by[r.reviewedBy] || 0) + 1; });
      return Object.keys(by).map(id => ({
        userId: id, n: by[id],
        name: users.find(u => u.id === id)?.name || id,
        email: users.find(u => u.id === id)?.email || ''
      })).sort((a, b) => b.n - a.n);
    }

    async function setUserRole(userId, role) {
      if (!['student', 'editor', 'admin'].includes(role)) throw new Error('Unknown role.');
      const all = users(); const u = Object.values(all).find(x => x.id === userId || x.email === userId);
      if (u) { u.role = role; write('users', all); }
      return role;
    }

    /* peer-review proposals (local mirror) */
    async function submitProposal(pr) {
      const e = sessionEmail(); if (!e) throw new Error('Sign in first.');
      const l = read('proposals', []);
      l.unshift({ id: Date.now(), questionKey: pr.questionKey, proposed: pr.proposed, note: pr.note || '',
        reviewerEmail: e, reviewerName: e, status: 'pending', created: Date.now() });
      write('proposals', l);
    }
    async function listMyProposals() { const e = sessionEmail(); return read('proposals', []).filter(x => x.reviewerEmail === e); }
    async function listProposals() { return read('proposals', []); }
    async function setProposalStatus(id, status) {
      const l = read('proposals', []); const x = l.find(y => y.id === id);
      if (x) { x.status = status; write('proposals', l); }
    }
    async function listFlaggedDetails() {
      const keys = await listGlobalFlaggedKeys();
      const e = sessionEmail(); const m = e ? read(uqKey(e), {}) : {};
      const g = read('qedits', {});
      return keys.map(k => ({ questionKey: k, notes: [m[k]?.flag_note, g[k]?.flag_note].filter(Boolean) }));
    }

    /* declined drive papers (never publish, never re-show) */
    async function getDeclinedPapers() { return read('declined', []); }
    async function declinePaper(key) { const l = read('declined', []); if (!l.includes(key)) l.push(key); write('declined', l); }

    /* essay papers (dev-published) + per-user essay feedback */
    async function getEssayPapers() { return read('essaypapers', []); }
    async function publishEssayPaper(meta) { Object.assign(meta, await contentTags(meta)); const l = read('essaypapers', []); const i = l.findIndex(x => x.id === meta.id); if (i >= 0) l[i] = meta; else l.push(meta); write('essaypapers', l); return meta; }
    async function unpublishEssayPaper(id) { write('essaypapers', read('essaypapers', []).filter(x => x.id !== id)); }

    /* ---- CPD (TOG true/false) ---- */
    async function getCpdVolumes() { return read('cpdvolumes', []); }
    async function publishCpdVolume(meta) {
      Object.assign(meta, await contentTags(meta));
      const l = read('cpdvolumes', []); const i = l.findIndex(x => x.id === meta.id);
      if (i >= 0) l[i] = meta; else l.push(meta); write('cpdvolumes', l); return meta;
    }
    async function unpublishCpdVolume(id) { write('cpdvolumes', read('cpdvolumes', []).filter(x => x.id !== id)); }
    const cpdKey = e => 'cpdprog.' + e;
    async function getCpdProgress() { const e = sessionEmail(); return e ? read(cpdKey(e), {}) : {}; }
    async function saveCpdAnswer(row) {
      const e = sessionEmail(); if (!e) return;
      const m = read(cpdKey(e), {}); m[row.qkey] = row; write(cpdKey(e), m);
    }
    async function resetCpdSection(volumeId, sectionId) {
      const e = sessionEmail(); if (!e) return;
      const m = read(cpdKey(e), {});
      Object.keys(m).forEach(k => { if (m[k].volume_id === volumeId && m[k].section_id === sectionId) delete m[k]; });
      write(cpdKey(e), m);
    }
    const efKey = e => 'essayfb.' + e;
    async function saveEssayFeedback(fb) {
      const e = sessionEmail(); if (!e) return null;
      const m = read(efKey(e), {}); m[fb.code] = Object.assign({ created: Date.now() }, fb); write(efKey(e), m); return m[fb.code];
    }
    async function listEssayFeedback() { const e = sessionEmail(); if (!e) return []; return Object.values(read(efKey(e), {})); }
    async function getEssayFeedback(code) { const e = sessionEmail(); if (!e) return null; return read(efKey(e), {})[code] || null; }
    async function deleteEssayFeedback(code) { const e = sessionEmail(); if (!e) return; const m = read(efKey(e), {}); delete m[code]; write(efKey(e), m); }

    /* Tea-room discussions (shared board — local mirror) */
    function discAuthor() { const e = sessionEmail(); const u = e ? users()[e] : null; return u ? (u.name || u.email) : 'You'; }
    async function addDiscussion(post) {
      const e = sessionEmail(); if (!e) throw new Error('Not signed in.');
      /* And nobody posts INTO a group they are not in. */
      if (post.roomId && !isRoomMember(post.roomId)) throw new Error('You are not in that group.');
      const list = read('disc', []);
      const row = { id: 'd' + Date.now() + Math.random().toString(36).slice(2, 6), user_id: e, author_name: discAuthor(),
        question_key: post.questionKey || null, paper_title: post.paperTitle || null, answer_text: post.answerText || null,
        rationale: post.rationale || null, question: post.question || null, topic: post.topic || '',
        kind: post.kind || (post.question ? 'question' : 'post'), media: post.media || [], reaction_count: 0,
        room_id: post.roomId || null,
        created_at: new Date().toISOString(), reply_count: 0, mine: true };
      list.unshift(row); write('disc', list); return row;
    }
    /* MY FEED (v138) — the shared wall plus every group I am in, which is
       what the wall shows when no single room is chosen. It is a THIRD
       mode, not a loosening of the other two: asking for the shared wall
       still means `room_id is null` exactly, because a member of three
       groups must not find all three mixed into the wall they thought was
       everybody's. */
    function myFeedRooms() {
      const e = sessionEmail(); if (!e) return [];
      return read('rooms', []).filter(r => (r.members || []).some(m => m.user_id === e)).map(r => r.id);
    }
    const inMyFeed = d => !d.room_id || myFeedRooms().includes(d.room_id);

    async function pollDiscussions(sinceIso, opts) {
      const e = sessionEmail(); if (!e) return { threads: [], replies: [] };
      const since = sinceIso || '';
      const replies = read('discR', {});
      const want = opts?.roomId || null;
      if (want && !isRoomMember(want)) return { threads: [], replies: [] };
      const keep = opts?.feed && !want ? inMyFeed : (d => (d.room_id || null) === want);
      return {
        threads: read('disc', []).filter(d => d.created_at > since && keep(d))
          .map(d => ({ ...d, mine: d.user_id === e })),
        replies: Object.values(replies).flat().filter(r => r.created_at > since).map(r => ({ ...r, mine: r.user_id === e }))
      };
    }
    async function listDiscussions(opts) {
      const e = sessionEmail(); const replies = read('discR', {});
      let rows = read('disc', []);
      /* The same rule as the cloud: the shared wall is the posts with NO
         room, not every post this account could read. */
      const want = opts?.roomId || null;
      /* A group's wall is unreadable to somebody who is not in it — not
         filtered out of the list afterwards, refused. */
      if (want && !isRoomMember(want)) return [];
      /* Three modes, not two: one group, the shared wall exactly, or my
         feed — the shared wall plus the groups I am in. */
      rows = (opts?.feed && !want) ? rows.filter(inMyFeed)
        : rows.filter(d => (d.room_id || null) === want);
      if (opts?.before) rows = rows.filter(d => d.created_at < opts.before);
      // mirror the cloud's slim projection so both paths behave identically
      return rows.slice(0, opts?.limit || 40).map(d => ({
        id: d.id, user_id: d.user_id, author_name: d.author_name, question_key: d.question_key,
        paper_title: d.paper_title, topic: d.topic, created_at: d.created_at,
        kind: d.kind || 'post', media: d.media || [], reaction_count: d.reaction_count || 0, room_id: d.room_id || null,
        reply_count: (replies[d.id] || []).length, mine: d.user_id === e, hasQuestion: !!d.question_key
      }));
    }
    async function getDiscussionQuestion(discId) {
      const d = read('disc', []).find(x => x.id === discId);
      return d ? { question: d.question || null, answer_text: d.answer_text || null, rationale: d.rationale || null } : null;
    }
    async function deleteDiscussion(id) { write('disc', read('disc', []).filter(d => d.id !== id)); const r = read('discR', {}); delete r[id]; write('discR', r); }
    async function listDiscussionReplies(id) { const e = sessionEmail(); return (read('discR', {})[id] || []).map(r => ({ ...r, mine: r.user_id === e })); }
    async function addDiscussionReply(id, body, opts) {
      const e = sessionEmail(); if (!e) throw new Error('Not signed in.');
      const all = read('discR', {}); const list = all[id] || (all[id] = []);
      const row = { id: 'r' + Date.now() + Math.random().toString(36).slice(2, 6), discussion_id: id, user_id: e, author_name: discAuthor(), body, parent_id: opts?.parentId || null, media: opts?.media || [], created_at: new Date().toISOString(), mine: true };
      list.push(row); write('discR', all); return row;
    }
    async function deleteDiscussionReply(id, replyId) { const all = read('discR', {}); if (all[id]) { all[id] = all[id].filter(r => r.id !== replyId); write('discR', all); } }

    /* User-designed study notes (tags + hooks) — local mirror */
    function unKey(e) { return 'unotes:' + norm(e); }
    async function listUserNotes() { const e = sessionEmail(); if (!e) return []; return read(unKey(e), []).slice().sort((a, b) => (b.updated || 0) - (a.updated || 0)); }
    async function saveUserNote(note) {
      const e = sessionEmail(); if (!e) throw new Error('Not signed in.');
      const list = read(unKey(e), []); const now = Date.now();
      if (note.id) { const i = list.findIndex(n => n.id === note.id); if (i >= 0) { list[i] = Object.assign(list[i], note, { updated: now }); write(unKey(e), list); return list[i]; } }
      const row = { id: 'n' + now + Math.random().toString(36).slice(2, 6), title: note.title || '', body: note.body || '', hook: note.hook || '', tags: note.tags || [], question_key: note.questionKey || null, created: now, updated: now };
      list.unshift(row); write(unKey(e), list); return row;
    }
    async function deleteUserNote(noteId) { const e = sessionEmail(); if (!e) return; write(unKey(e), read(unKey(e), []).filter(n => n.id !== noteId)); }

    async function getTeaConfig() { return read('teacfg', null); }
    async function saveTeaConfig(c) { write('teacfg', c || {}); return c; }

    /* Model price card (USD per 1M tokens) — local mirror */
    async function getModelPricing() { return read('aipricing', null); }
    async function saveModelPricing(t) { write('aipricing', t || {}); return t; }

    /* ---------- Tea room v2 (local mirror) ---------- */
    async function uploadTeaFile(file) {
      // local mode keeps media as a data URL so the wall still works offline
      const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
      return { url, path: '', name: file.name, type: file.type || '', size: file.size || 0 };
    }
    async function setReaction(postId, on, emoji) {
      const e = sessionEmail(); if (!e) return;
      const m = read('discRx', {}); const set = m[postId] || (m[postId] = {});
      if (on) set[e] = emoji || '👍'; else delete set[e];
      write('discRx', m);
      const list = read('disc', []); const p = list.find(x => x.id === postId);
      if (p) { p.reaction_count = Object.keys(set).length; write('disc', list); }
    }
    async function myReactions(postIds) {
      const e = sessionEmail(); const m = read('discRx', {}); const out = {};
      (postIds || []).forEach(id => { if (m[id] && m[id][e]) out[id] = m[id][e]; });
      return out;
    }
    /* ---------- A PAPER THE GROUP SITS TOGETHER ----------
       The question list is kept apart from the paper's details and handed
       over only once the clock passes the start time. In the cloud that is
       a policy; here it is the same rule written again, because a fairness
       rule that only one backend applies is a rule that gets tested on the
       wrong one. */
    const gpOpen = g => !!g && Date.now() >= new Date(g.starts_at).getTime();

    async function createGroupPaper({ roomId, title, startsAt, minutes, qkeys }) {
      const e = sessionEmail(); if (!e) throw new Error('Not signed in.');
      if (!isRoomMember(roomId)) throw new Error('You are not in that group.');
      const row = { id: 'gp' + Date.now() + Math.random().toString(36).slice(2, 6),
        room_id: roomId, title: String(title || 'Group paper'), created_by: e,
        starts_at: new Date(startsAt).toISOString(), minutes: Number(minutes) || 60,
        created_at: new Date().toISOString() };
      const all = read('grouppapers', []); all.unshift(row); write('grouppapers', all);
      const plans = read('grouppaperplans', {}); plans[row.id] = (qkeys || []).slice();
      write('grouppaperplans', plans);
      return row;
    }
    async function listGroupPapers(roomId) {
      if (!isRoomMember(roomId)) return [];
      return read('grouppapers', []).filter(g => g.room_id === roomId);
    }
    /** The questions — refused until the paper has started. */
    async function getGroupPaperPlan(paperId) {
      const g = read('grouppapers', []).find(x => x.id === paperId);
      if (!g || !isRoomMember(g.room_id)) throw new Error('That paper is not yours to open.');
      if (!gpOpen(g)) throw new Error('That paper has not started yet.');
      return read('grouppaperplans', {})[paperId] || [];
    }
    async function saveGroupAttempt(paperId, row) {
      const e = sessionEmail(); if (!e) throw new Error('Not signed in.');
      const g = read('grouppapers', []).find(x => x.id === paperId);
      if (!g || !isRoomMember(g.room_id)) throw new Error('That paper is not yours to sit.');
      if (!gpOpen(g)) throw new Error('That paper has not started yet.');
      const all = read('groupattempts', []);
      /* Submitted once. Re-sitting for a better number is not what a group
         is comparing. */
      if (all.some(a => a.paper_id === paperId && a.user_id === e)) throw new Error('You have already sat this paper.');
      const rec = { paper_id: paperId, user_id: e, score: row.score || 0, total: row.total || 0,
        percent: row.percent || 0, detail: row.detail || [], submitted_at: new Date().toISOString() };
      all.push(rec); write('groupattempts', all); return rec;
    }
    async function listGroupAttempts(paperId) {
      const g = read('grouppapers', []).find(x => x.id === paperId);
      if (!g || !isRoomMember(g.room_id)) return [];
      const who = users();
      return read('groupattempts', []).filter(a => a.paper_id === paperId)
        .map(a => ({ ...a, name: Object.values(who).find(u => u.email === a.user_id)?.name || a.user_id }))
        .sort((x, y) => y.percent - x.percent);
    }

    /* MEMBERSHIP IS THE WHOLE POINT OF A GROUP, so it is checked here and
       not only in the cloud's policies. Local mode is where these flows
       get tried out, and a privacy rule that only one backend applies is a
       privacy rule that gets tested on the wrong one. */
    function isRoomMember(roomId) {
      const e = sessionEmail(); if (!e || !roomId) return false;
      const r = read('rooms', []).find(x => x.id === roomId);
      return !!r && (r.members || []).some(m => m.user_id === e);
    }
    async function listChatRooms() {
      const e = sessionEmail(); if (!e) return [];
      return read('rooms', []).filter(r => (r.members || []).some(m => m.user_id === e));
    }
    async function createChatRoom({ title, kind, memberIds, myName }) {
      const e = sessionEmail(); if (!e) throw new Error('Not signed in.');
      // keep the roster: room names and the WhatsApp-style sender labels are
      // resolved from it, so an empty members array reads as "Direct chat"
      /* The maker is the admin, exactly as in the cloud — a group whose
         creator is an ordinary member is a group nobody can add to. */
      const members = [{ room_id: null, user_id: e, display_name: myName || null, role: 'admin', joined_at: new Date().toISOString() }]
        .concat((memberIds || []).filter(u => u && u !== e).map(u => ({ user_id: u, display_name: null, role: 'member', joined_at: new Date().toISOString() })));
      const room = { id: 'r' + Date.now() + Math.random().toString(36).slice(2, 6), kind: kind || 'group', title: title || null, created_by: e, created_at: new Date().toISOString(), last_message_at: new Date().toISOString(), members, mine: true };
      const list = read('rooms', []); list.unshift(room); write('rooms', list); return room;
    }
    /* ---------- WHO IS IN THE GROUP, AND WHO RUNS IT ----------
       The same rules the policies enforce in the cloud, applied here too. A
       rule only one backend applies is a rule that gets tested on the wrong
       one — which is the hole v124 shipped and its own test found. */
    const roomRow = roomId => read('rooms', []).find(x => x.id === roomId) || null;
    function isRoomAdmin(roomId) {
      const e = sessionEmail(); if (!e) return false;
      const r = roomRow(roomId);
      return !!r && (r.members || []).some(m => m.user_id === e && m.role === 'admin');
    }
    async function listRoomMembers(roomId) {
      const e = sessionEmail(); if (!e || !isRoomMember(roomId)) return [];
      const dir = users();
      return (roomRow(roomId)?.members || []).map(m => ({
        id: m.user_id, name: dir[norm(m.user_id)]?.name || m.display_name || m.user_id,
        userNo: dir[norm(m.user_id)]?.userNo || '', role: m.role || 'member',
        joinedAt: m.joined_at || '', me: m.user_id === e
      })).sort((a, b) => (a.role === b.role ? 0 : a.role === 'admin' ? -1 : 1));
    }
    async function addRoomMembers(roomId, userIds) {
      if (!sessionEmail()) throw new Error('Not signed in.');
      if (!isRoomAdmin(roomId)) throw new Error('Only a group admin can add members.');
      const rooms = read('rooms', []); const r = rooms.find(x => x.id === roomId);
      if (!r) throw new Error('No such group.');
      r.members = r.members || [];
      (userIds || []).filter(Boolean).forEach(u => {
        if (!r.members.some(m => m.user_id === u))
          r.members.push({ user_id: u, display_name: null, role: 'member', joined_at: new Date().toISOString() });
      });
      write('rooms', rooms);
      return listRoomMembers(roomId);
    }
    async function removeRoomMember(roomId, userId) {
      const e = sessionEmail(); if (!e) throw new Error('Not signed in.');
      if (userId !== e && !isRoomAdmin(roomId)) throw new Error('Only a group admin can remove members.');
      const rooms = read('rooms', []); const r = rooms.find(x => x.id === roomId);
      if (!r) throw new Error('No such group.');
      r.members = (r.members || []).filter(m => m.user_id !== userId);
      /* The group never goes without one — the cloud repairs this with a
         trigger, so local mode has to do the same or the two disagree. */
      if (r.members.length && !r.members.some(m => m.role === 'admin')) r.members[0].role = 'admin';
      write('rooms', rooms);
      return true;
    }
    async function setRoomMemberRole(roomId, userId, role) {
      if (!sessionEmail()) throw new Error('Not signed in.');
      if (!isRoomAdmin(roomId)) throw new Error("Only a group admin can change a member's role");
      const rooms = read('rooms', []); const r = rooms.find(x => x.id === roomId);
      const m = (r?.members || []).find(x => x.user_id === userId);
      if (!m) throw new Error('They are not in this group.');
      m.role = role === 'admin' ? 'admin' : 'member';
      write('rooms', rooms);
      return true;
    }
    async function renameRoom(roomId, title) {
      if (!sessionEmail()) throw new Error('Not signed in.');
      if (!isRoomAdmin(roomId)) throw new Error('Only a group admin can rename the group.');
      const rooms = read('rooms', []); const r = rooms.find(x => x.id === roomId);
      if (!r) throw new Error('No such group.');
      r.title = String(title || '').trim() || null;
      write('rooms', rooms);
      return true;
    }
    async function leaveRoom(roomId) {
      const e = sessionEmail(); if (!e) throw new Error('Not signed in.');
      const mem = await listRoomMembers(roomId);
      const me = mem.find(m => m.id === e);
      if (me?.role === 'admin' && mem.length > 1 && !mem.some(m => m.id !== e && m.role === 'admin'))
        throw new Error('You are the only admin — make somebody else an admin before you leave.');
      return removeRoomMember(roomId, e);
    }
    async function listChatMessages(roomId, sinceIso) {
      const e = sessionEmail();
      return (read('msgs', {})[roomId] || []).filter(m => !sinceIso || m.created_at > sinceIso).map(m => ({ ...m, mine: m.user_id === e }));
    }
    async function sendChatMessage(roomId, body, media) {
      const e = sessionEmail(); if (!e) throw new Error('Not signed in.');
      const all = read('msgs', {}); const list = all[roomId] || (all[roomId] = []);
      const row = { id: 'm' + Date.now() + Math.random().toString(36).slice(2, 6), room_id: roomId, user_id: e, author_name: discAuthor(), body: body || '', media: media || [], created_at: new Date().toISOString(), mine: true };
      list.push(row); write('msgs', all);
      const rooms = read('rooms', []); const r = rooms.find(x => x.id === roomId); if (r) { r.last_message_at = row.created_at; write('rooms', rooms); }
      return row;
    }
    async function markRoomRead() {}
    async function pollChat(sinceIso) {
      const e = sessionEmail(); const all = read('msgs', {});
      return Object.values(all).flat().filter(m => !sinceIso || m.created_at > sinceIso).map(m => ({ ...m, mine: m.user_id === e }));
    }
    async function listChatPeople() { return Object.values(users()).map(u => ({ id: u.email, name: u.name, userNo: u.userNo || '', avatar: u.avatar || '' })); }
    /* SEARCH, NOT A LIST OF CHECKBOXES. Five hundred people is not a
       picker. Names collide — there will be three Pereras — so the user
       NUMBER is searched too: it is unique, and it is what people read out
       to each other when they want to be found. */
    async function searchPeople(q) {
      const term = String(q || '').trim().toLowerCase();
      if (term.length < 2) return [];
      const me = sessionEmail();
      const digits = term.replace(/^0+/, '');
      return Object.values(users())
        .filter(u => u.email !== me)
        .filter(u => String(u.name || '').toLowerCase().includes(term)
          || (digits && String(u.userNo || '').replace(/^0+/, '').startsWith(digits)))
        .slice(0, 20)
        .map(u => ({ id: u.email, name: u.name, userNo: u.userNo || '', avatar: u.avatar || '' }));
    }
    async function listMemberCards() { const m = {}; Object.values(users()).forEach(u => m[u.email] = { name: u.name, avatar: u.avatar || '' }); return m; }
    async function uploadAvatar(file) {
      const e = sessionEmail(); if (!e) throw new Error('Not signed in.');
      const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
      const all = users(); if (all[e]) { all[e].avatar = url; write('users', all); }
      return url;
    }
    async function getNotifSeen() { const e = sessionEmail(); return e ? read('notifseen:' + norm(e), {}) : {}; }
    async function setNotifSeen(patch) { const e = sessionEmail(); if (!e) return; write('notifseen:' + norm(e), { ...read('notifseen:' + norm(e), {}), ...patch }); }

    /* AI feature registry + shared pools + tags (local mirrors) */
    async function getAiFeatures() { return read('aifeatures', {}); }
    async function saveAiFeatures(data) { write('aifeatures', data); return data; }
    async function listSharedUsage() { return []; }
    async function saveQuestionTags(rows) { const m = read('qtags', {}); (rows || []).forEach(r => m[r.questionKey] = r); write('qtags', m); }
    async function listQuestionTags() { return Object.values(read('qtags', {})); }

    /* AI (local mode has no server function — the app disables AI in local) */
    async function getAccessToken() { return null; }

    function publicUser(u) {
      /* The owner's address is the fallback here too, so a fresh local
         store is never locked out of its own developer console. */
      const role = u.role || (norm(u.email) === devEmail ? 'admin' : 'student');
      return { id: u.id, name: u.name, email: u.email, position: u.position, userNo: u.userNo || '',
        createdAt: u.createdAt, role,
        isDeveloper: role === 'admin' || norm(u.email) === devEmail,
        isEditor: role === 'editor' || role === 'admin' || norm(u.email) === devEmail,
        featureFlags: u.featureFlags || {}, prefs: u.prefs || {}, avatar: u.avatar || '',
        status: u.status || 'approved', subscribed: subsOf(u.email).some(subLive) };
    }

    return { init, signUp, signIn, signOut, requestPasswordReset, updatePassword, acceptAuthLink, resendVerification, signOutOthers, currentUser, updateProfile, publicCounts,
      getRegistrationOpen, setRegistrationOpen, setUserStatus, setUserRole,
      listTracks, saveTrack, myEnrolments, enrol, setPrimaryTrack, grantEnrolment, canReadTracks, listUntagged, fileUnder, setEdition, setArchived, contentRecord, withdrawSet, refilePaper,
      myPlan, setPlan, startSubscription, mySubscriptions, cancelSubscription, listSubscriptions, markSubscriptionCancelled, liveAds, listCampaigns, saveCampaign, approveCampaign, setCampaignStatus, recordImpression, adReport,
      getAdSettings, saveAdSettings, clearMyImpressionsToday, listForReview, submitReview, recordReviewed, reviewCounts, submitProposal, listMyProposals, listProposals, setProposalStatus, listFlaggedDetails, getDeclinedPapers, declinePaper,
      getEssayPapers, publishEssayPaper, unpublishEssayPaper, saveEssayFeedback, listEssayFeedback, getEssayFeedback, deleteEssayFeedback,
      getCpdVolumes, publishCpdVolume, unpublishCpdVolume, getCpdProgress, saveCpdAnswer, resetCpdSection,
      getProgress, recordAttempt, getAttempt, addXp, resetProgress,
      getOsceStations, getOsceStation, getOsceSearchIndex, publishOsceStation, unpublishOsceStation,
      moveOsceStations, getOsceCollections, saveOsceCollections, getOsceGuide, saveOsceGuide, getGroqConfig, saveGroqConfig,
      getFeatureSwitches, saveFeatureSwitches,
      findUserByNo, createLiveStation, getLiveStation, peekLiveStation, saveLiveStation, dropLiveStation, myLiveStations, watchLiveStation,
      getOsceBlueprint, saveOsceBlueprint, tagOsceStations, listOsceDecks, saveOsceDeck, deleteOsceDeck,
      listOsceStars, setOsceStar,
      listOsceBucket, setOsceBucket, clearOsceBucket,
      getAnnotations, saveAnnotations,
      listOsceAttempts, getOsceAttempt,
      saveOsceAttempt, deleteOsceAttempt, uploadOsceAudio, getOsceAudioUrl, sweepOsceAudio,
      /* case discussions — the SAME names in both backends, always */
      getCases, getCase, publishCase, unpublishCase,
      listCaseAttempts, getCaseAttempt, saveCaseAttempt, deleteCaseAttempt,
      uploadCaseAudio, getCaseAudioUrl, sweepCaseAudio,
      listCaseNotes, getCaseNote, saveCaseNote, deleteCaseNote,
      uploadOsceImage, osceImageUrl, deleteOsceImage,
      getWalletConfig, saveWalletConfig, listMyTopUps, createTopUp, createTopUpFor,
      listAllTopUps, setTopUpStatus,
      getPublishedPapers, getPaperContent, getPaperContents, publishPaper, unpublishPaper,
      getExamDate, setExamDate, saveSession, loadSession, clearSession, listSessions,
      getNote, saveNote, getNotesForPaper, listAllNotes, getCustomCurriculum, saveCustomCurriculum,
      saveAiItem, saveAiChat, listAiItems, deleteAiItem, getQuestionEdit, saveQuestionEdit,
      getUserQuestionEdit, saveUserQuestionEdit, listExcludedQuestions,
      getFlashcardDecks, publishFlashcardDeck, unpublishFlashcardDeck,
      getCardProgress, saveCardProgress, listAllCardProgress,
      getBlueprint, saveBlueprint, saveMockResult, listMockResults, getMockResult,
      listReviewItems, saveReviewItem, removeReviewItem, listAllUsers, setUserFeature, setPref, listAiUsage, listAiTokenUsage, listMyTokenUsage, getEligibleCounts,
      logEvents, listRecentEvents, bumpQuestionStats, listQuestionStats, saveCohortScore, listCohortScores,
      listAllFlags, resolveFlags, listGlobalFlaggedKeys, saveUserDeck, listUserDecks, deleteUserDeck,
      addDiscussion, listDiscussions, deleteDiscussion, searchPeople, createGroupPaper, listGroupPapers, getGroupPaperPlan, saveGroupAttempt, listGroupAttempts, listDiscussionReplies, addDiscussionReply, deleteDiscussionReply, pollDiscussions, getDiscussionQuestion,
      listUserNotes, saveUserNote, deleteUserNote,
      uploadTeaFile, setReaction, myReactions, listChatRooms, createChatRoom, listChatMessages, sendChatMessage, markRoomRead, pollChat, listChatPeople,
      listRoomMembers, addRoomMembers, removeRoomMember, setRoomMemberRole, renameRoom, leaveRoom,
      listMemberCards, uploadAvatar, getNotifSeen, setNotifSeen,
      getAiFeatures, saveAiFeatures, getModelPricing, saveModelPricing, getTeaConfig, saveTeaConfig, listSharedUsage, saveQuestionTags, listQuestionTags, getAccessToken };
  })();

  /* ================= SUPABASE BACKEND ================= */

  const Cloud = (() => {
    let sb = null;
    async function ensureClient() {
      if (sb) return sb;
      /* OUR OWN COPY, ONE EXACT VERSION (v146). This was
         cdn.jsdelivr.net/…/supabase-js@2 — no exact version and no
         integrity check, so every new release went straight into the
         login the moment it was published, reviewed by nobody. See
         vendor/README.md for the hash and how to upgrade. */
      if (!window.supabase) await loadScript(SUPABASE_JS);
      /* detectSessionInUrl: false (v147). The client used to read an email
         link's tokens out of the hash itself and then clear the hash —
         which fired a hashchange that repainted whatever the router had
         just drawn. The app now reads the link once (AuthKit.readLink)
         and hands it to acceptAuthLink(), so the link's type decides the
         screen and nothing races it. */
      sb = window.supabase.createClient(cfg.supabase.url, cfg.supabase.anonKey,
        { auth: { detectSessionInUrl: false, flowType: 'implicit', persistSession: true, autoRefreshToken: true } });
      return sb;
    }
    const SUPABASE_JS = 'vendor/supabase-js-2.120.0.js';
    function loadScript(src) {
      return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load Supabase library.')); document.head.appendChild(s); });
    }
    async function uid() { const { data } = await sb.auth.getUser(); return data.user ? data.user.id : null; }
    async function init() { await ensureClient(); }

    /* PostgREST silently caps every select at ~1000 rows. Any read that can
       exceed that (question tags/stats, token meters, events, cohort scores)
       MUST page through — the cap once made the tagger believe questions
       beyond row 1000 were untagged and re-bill them. `build` returns a
       fresh query (with a stable order) for each page. */
    async function pageAll(build) {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await build().range(from, from + 999);
        if (error) throw new Error(error.message);
        out.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      return out;
    }

    /* How big the bank is, for somebody who has not signed up yet (v146).
       A count, served as a count: since section 41 an anonymous visitor
       cannot read the rows, and should not have been able to. */
    async function publicCounts() {
      await ensureClient();
      const { data, error } = await sb.rpc('public_counts');
      if (error) throw new Error(error.message);
      return { papers: Number(data?.papers) || 0, sba: Number(data?.sba) || 0, emq: Number(data?.emq) || 0 };
    }

    /* Where an email link comes back to: this page, with no route, so the
       link's own #access_token=…&type=… is the whole hash. Must be on the
       project's Redirect URLs list in the Supabase dashboard. */
    const linkBack = () => location.origin + location.pathname;
    /* The same floor the local backend and every form apply. Supabase's own
       default is six; set it to 8 in the dashboard too — this is the
       browser's copy, not the security. */
    function passwordFloor(p) {
      if (String(p || '').length < 8) throw new Error('Password must be at least 8 characters.');
      if (String(p).length > 72) throw new Error('Password must be 72 characters or fewer.');
    }
    async function signUp({ name, email, password, position }) {
      await ensureClient();
      passwordFloor(password);
      /* A second sign-up for an address that already has an account comes
         back looking like a first one (no session, identities: []) and no
         email is sent. The app says the same thing either way — "if you
         already have an account, sign in" — rather than telling anybody
         who types an address whether that doctor is a member. */
      const { data, error } = await sb.auth.signUp({ email: norm(email), password,
        options: { data: { name, position: position || 'Registrar' }, emailRedirectTo: linkBack() } });
      if (error) throw new Error(error.message);
      const needsConfirmation = !data.session;      // Supabase returns no session when email confirmation is required
      if (data.session && data.user) {              // signed in immediately (confirmation off)
        try { await sb.from('profiles').upsert({ id: data.user.id, name, email: norm(email), position: position || 'Registrar' }); } catch {}
        return { user: await currentUser(), needsConfirmation: false };
      }
      return { user: null, needsConfirmation };     // must verify email before first sign-in
    }
    async function signIn(email, password) {
      await ensureClient();
      const { error } = await sb.auth.signInWithPassword({ email: norm(email), password });
      if (error) throw new Error(error.message);
      return currentUser();
    }
    async function signOut() { await ensureClient(); await sb.auth.signOut(); }
    async function requestPasswordReset(email) {
      await ensureClient();
      const { error } = await sb.auth.resetPasswordForEmail(norm(email), { redirectTo: linkBack() });
      if (error) throw new Error(error.message);
    }
    /** The tokens an email link brought (AuthKit.readLink) become a session. */
    async function acceptAuthLink(link) {
      await ensureClient();
      const { error } = link?.code
        ? await sb.auth.exchangeCodeForSession(link.code)
        : await sb.auth.setSession({ access_token: link?.access_token || '', refresh_token: link?.refresh_token || '' });
      if (error) throw new Error(error.message);
    }
    async function resendVerification(email) {
      await ensureClient();
      const { error } = await sb.auth.resend({ type: 'signup', email: norm(email), options: { emailRedirectTo: linkBack() } });
      if (error) throw new Error(error.message);
    }
    /* After a password change: every session but this one ends. Their
       access tokens live out their hour; their refresh tokens are dead. */
    async function signOutOthers() {
      await ensureClient();
      const { error } = await sb.auth.signOut({ scope: 'others' });
      if (error) throw new Error(error.message);
    }
    async function updatePassword(newPassword) {
      await ensureClient();
      passwordFloor(newPassword);
      const { error } = await sb.auth.updateUser({ password: newPassword });
      if (error) throw new Error(error.message);
    }

    async function currentUser() {
      await ensureClient();
      const { data } = await sb.auth.getUser();
      if (!data.user) return null;
      const { data: prof } = await sb.from('profiles').select('*').eq('id', data.user.id).single();
      return {
        id: data.user.id, email: data.user.email,
        name: prof?.name || data.user.user_metadata?.name || data.user.email,
        position: prof?.position || data.user.user_metadata?.position || 'Registrar',
        examDate: prof?.exam_date || null,
        createdAt: data.user.created_at,
        /* ROLE, NOT ADDRESS. `isDeveloper` used to mean "is this one
           email", which made the owner's inbox the platform's only key.
           It now means admin — by role, or by that address as the
           fallback the schema keeps so nobody can be locked out. */
        role: prof?.role || 'student',
        isDeveloper: prof?.role === 'admin' || norm(data.user.email) === devEmail,
        isEditor: prof?.role === 'editor' || prof?.role === 'admin' || norm(data.user.email) === devEmail,
        featureFlags: prof?.feature_flags || {},
        prefs: prof?.prefs || {},
        avatar: prof?.avatar_url || '',
        notifSeen: prof?.notif_seen || {},
        // the stored, unique reference — what a transfer is addressed to
        userNo: prof?.user_no || '',
        status: prof?.status || 'approved',
        subscribed: await hasLiveSubscription(data.user.id)
      };
    }
    /** One row or none, ids only — this runs with every currentUser(). A
        missing table (section 42 not run yet) is simply "not subscribed". */
    async function hasLiveSubscription(id) {
      try {
        const { data, error } = await sb.from('subscriptions').select('id')
          .eq('user_id', id).in('status', ['active', 'cancelled'])
          .gt('current_period_end', new Date().toISOString()).limit(1);
        return !error && !!(data && data.length);
      } catch { return false; }
    }
    async function updateProfile(patch) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Not signed in.');
      /* The trigger in schema.sql reverts these anyway; stripping them
         here means the write is honest rather than silently ignored —
         and it keeps the two backends behaving identically. Granting a
         role goes through setUserRole, which is an admin's call. */
      const clean = Object.assign({}, patch);
      ['role', 'status', 'feature_flags'].forEach(k => delete clean[k]);
      await sb.from('profiles').update(clean).eq('id', id);
      return currentUser();
    }

    async function getProgress() {
      await ensureClient(); const id = await uid(); if (!id) return blankProgress();
      const { data: rows } = await sb.from('attempts').select('*').eq('user_id', id).order('created_at', { ascending: false });
      const { data: prof } = await sb.from('profiles').select('xp, streak_count, streak_last_day').eq('id', id).single();
      return { xp: prof?.xp || 0, streak: { count: prof?.streak_count || 0, lastDay: prof?.streak_last_day || null }, attempts: (rows || []).map(r => ({ id: r.id, ...r.payload })) };
    }
    async function recordAttempt(attempt) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Not signed in.');
      const progress = await getProgress();
      const xpGained = applyAttempt(progress, attempt);
      await sb.from('attempts').insert({ id: attempt.id, user_id: id, payload: attempt });
      await sb.from('profiles').update({ xp: progress.xp, streak_count: progress.streak.count, streak_last_day: progress.streak.lastDay }).eq('id', id);
      return { xpGained, xpTotal: progress.xp, streak: progress.streak.count, attemptId: attempt.id };
    }
    async function getAttempt(id) {
      await ensureClient();
      const { data } = await sb.from('attempts').select('*').eq('id', id).single();
      return data ? { id: data.id, ...data.payload } : null;
    }
    async function addXp(points) {
      await ensureClient(); const id = await uid(); if (!id || !points) return;
      const { data } = await sb.from('profiles').select('xp').eq('id', id).single();
      await sb.from('profiles').update({ xp: (data?.xp || 0) + points }).eq('id', id);
    }
    async function resetProgress() {
      await ensureClient(); const id = await uid(); if (!id) return;
      await sb.from('attempts').delete().eq('user_id', id);
      await sb.from('profiles').update({ xp: 0, streak_count: 0, streak_last_day: null }).eq('id', id);
    }

    /* ---------- catalogue reads ----------
       A catalogue (the question bank, the decks, the essay papers, the CPD
       volumes) must never be able to come back as an empty list because the
       READ failed. It used to: `const { data } = await sb.from(...)` throws
       away the error, so an expired token, a dropped connection or a
       statement timeout all produced `data === null` → `[]` → "the bank is
       empty", with nothing thrown. Data.publishedPapers() then cached that
       empty list over the good one for 15 minutes, and the whole SBA/EMQ bank
       appeared to have been deleted when every row was still in the database.

       So: errors throw, and the read is paged. PostgREST returns at most
       `max_rows` (1000 by default) per request, so a single unpaged select on
       a growing bank would silently truncate as well. */
    const PAGE = 500;
    async function catalogue(what, make) {
      await ensureClient();
      const out = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await make().range(from, from + PAGE - 1);
        if (error) throw new Error(`Could not read ${what}: ${error.message || error.code || 'read failed'}`);
        out.push(...(data || []));
        if (!data || data.length < PAGE) break;
      }
      return out;
    }


    /* ---- OSCE stations + attempts ---- */
    /* The card only — the questions and the marking scheme stay in the
       database until a station is actually opened. */
    const OSCE_CARD_SELECT = 'id,topic:meta->>topic,scenario:meta->>scenario,' +
      'station_time_min:meta->station_time_min,reading_time_min:meta->reading_time_min,' +
      'total_marks:meta->total_marks,pass_mark:meta->pass_mark,pass_mark_percent:meta->pass_mark_percent,' +
      'q_count:meta->q_count,points_count:meta->points_count,image_count:meta->image_count,' +
      'collection:meta->>collection,bp:meta->bp,' +
      'edited_by:meta->>edited_by,edited_at:meta->edited_at,' +
      'created_by:meta->>created_by,created_by_name:meta->>created_by_name,created_on:meta->created_on,' +
      'created_at,tracks,subject,edition,archivedAt:archived_at';
    let osceCardsOk = true;
    async function getOsceStations() {
      if (osceCardsOk) {
        try {
          return await catalogue('the OSCE stations',
            () => sb.from('osce_stations').select(OSCE_CARD_SELECT).order('id'));
        } catch (e) {
          if (!/failed to parse|unexpected|selector|42601|PGRST100|PGRST20/i.test(String(e.message || e))) throw e;
          osceCardsOk = false;
        }
      }
      /* THE FALLBACK MUST STILL CARRY THE TAGS. This path runs when the
         server will not parse the JSON projection above — and `tracks`
         and `subject` are plain columns, which always parse. Dropping
         them here would turn a degraded read into an open one: every
         station would look unfiled, and unfiled is SHOWN. A fallback is
         allowed to be slower; it is not allowed to show a candidate
         another course's bank. */
      return (await catalogue('the OSCE stations',
        () => sb.from('osce_stations').select('id,meta,tracks,subject,edition,archived_at').order('id')))
        .map(r => ({ ...osceCard(r.meta), tracks: r.tracks || [], subject: r.subject || null,
          edition: r.edition || 1, archivedAt: r.archived_at || null }));
    }
    /* The searchable text — every prompt and every marking point — is most of
       a card's weight and is needed only if someone actually types in the box,
       so it is a separate read that most visits never make. */
    async function getOsceSearchIndex() {
      return await catalogue('the OSCE search index',
        () => sb.from('osce_stations').select('id,search:meta->>search').order('id'));
    }
    /** The whole station, fetched when one is opened. */
    async function getOsceStation(id) {
      await ensureClient();
      const { data, error } = await sb.from('osce_stations').select('meta').eq('id', id).single();
      if (error) throw new Error(`Could not load that station: ${error.message || error.code || 'read failed'}`);
      return withPointStrings(data?.meta || null);
    }
    async function publishOsceStation(meta) {
      await ensureClient();
      // stations are editable by any signed-in candidate now, so every save
      // carries its author — a wrong edit has to be attributable
      const rec = withOsceCounts(meta);
      try {
        const { data } = await sb.auth.getUser();
        if (data?.user) { rec.edited_by = data.user.email || data.user.id; rec.edited_at = Date.now(); }
      } catch { /* the save matters more than the signature */ }
      const { error } = await sb.from('osce_stations')
        .upsert(Object.assign({ id: rec.id, meta: rec }, await contentTags(rec)));
      if (error) throw new Error(error.message || 'Could not save that station.');
      return rec;
    }
    async function unpublishOsceStation(id) { await ensureClient(); await sb.from('osce_stations').delete().eq('id', id); }
    /* Move stations between bins. `ids` null/empty means every station.

       Filing 197 stations is a one-key change inside each `meta`, so doing it
       by downloading every station, editing it and writing it back would move
       roughly 8 MB in each direction to set one string. The RPC in schema.sql
       does it with jsonb_set inside Postgres — nothing leaves the database.
       Where that function is not installed yet the read-modify-write path
       still works, so this is never blocked on a migration. */
    async function moveOsceStations(ids, collection) {
      await ensureClient();
      const list = (ids && ids.length) ? ids : null;
      const { data, error } = await sb.rpc('osce_set_collection', { ids: list, coll: collection });
      if (!error) return Number(data) || 0;
      if (!/function|does not exist|PGRST202|schema cache/i.test(String(error.message || error.code))) {
        throw new Error('Could not move those stations: ' + (error.message || error.code));
      }
      // fallback: fetch, edit, write back, in pages so nothing times out.
      // catalogue() calls make() once per page, so this builds a fresh query
      // each time — a query builder cannot be re-ranged after it has run.
      const make = () => {
        const q = sb.from('osce_stations').select('id,meta').order('id');
        return list ? q.in('id', list) : q;
      };
      const rows = await catalogue('the OSCE stations', make);
      let n = 0;
      for (let i = 0; i < rows.length; i += 50) {
        const batch = rows.slice(i, i + 50)
          .map(r => ({ id: r.id, meta: Object.assign({}, r.meta, { collection }) }));
        const { error: e2 } = await sb.from('osce_stations').upsert(batch);
        if (e2) throw new Error('Could not move those stations: ' + (e2.message || e2.code));
        n += batch.length;
      }
      return n;
    }
    /* Which Groq models to use. Stored rather than compiled in, because a
       free tier retires models and following that should not need a deploy. */
    async function getGroqConfig() {
      await ensureClient();
      const { data } = await sb.from('app_config').select('data').eq('id', 'groq').single();
      return data?.data || {};
    }
    async function saveGroqConfig(c) {
      await ensureClient();
      await sb.from('app_config').upsert({ id: 'groq', data: c });
      return c;
    }
    /* ---- live stations ---- */

    /** The directory view exposes only the number and the name. */
    async function findUserByNo(no) {
      await ensureClient();
      const want = String(no || '').replace(/\D/g, '');
      if (!want) return null;
      const { data } = await sb.from('user_directory').select('id,user_no,name');
      /* Numbers are printed with and without leading zeros, so the match is
         on digits — the same rule the credit transfer already uses. */
      const hit = (data || []).find(r => String(r.user_no || '').replace(/^0+/, '') === want.replace(/^0+/, ''));
      return hit || null;
    }
    async function createLiveStation(row) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Sign in first.');
      const rec = { id: row.id, examiner_id: id, candidate_id: row.candidate_id || null,
        station_id: row.station_id, state: row.state || {}, updated_at: new Date().toISOString() };
      const { error } = await sb.from('live_stations').insert(rec);
      if (error) throw new Error(error.message || 'Could not open the station.');
      return rec;
    }
    async function getLiveStation(lid) {
      await ensureClient();
      const { data } = await sb.from('live_stations').select('*').eq('id', lid).single();
      return data || null;
    }
    /**
     * JUST ENOUGH TO KNOW WHETHER ANYTHING MOVED.
     *
     * The whole row is about 4.6 kB, because `state.sent` accumulates the
     * scenario, every question, every reveal, the marksheet and the final
     * attempt. Polled every 2.5 seconds that was 6.6 MB an hour per open
     * page — 85% of this project's entire egress — and almost all of it
     * was the same bytes over and over.
     *
     * This is ~0.2 kB. The caller reads the full row only when
     * `updated_at` has actually changed, which during a fifteen-minute
     * station is a handful of times rather than 360.
     */
    async function peekLiveStation(lid) {
      await ensureClient();
      const { data } = await sb.from('live_stations')
        .select('id,updated_at,state->>status').eq('id', lid).single();
      return data || null;
    }
    async function saveLiveStation(lid, patch) {
      await ensureClient();
      const row = Object.assign({}, patch, { updated_at: new Date().toISOString() });
      const { data, error } = await sb.from('live_stations').update(row).eq('id', lid).select().single();
      if (error) throw new Error(error.message || 'Could not update the station.');
      return data;
    }
    async function dropLiveStation(lid) { await ensureClient(); await sb.from('live_stations').delete().eq('id', lid); }
    /** Everything I am in, either side of it. RLS already limits this to me. */
    async function myLiveStations() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data } = await sb.from('live_stations').select('*')
        .or(`examiner_id.eq.${id},candidate_id.eq.${id}`)
        .order('updated_at', { ascending: false }).limit(20);
      return data || [];
    }
    /* Realtime where the project has it.
     *
     * `onStatus` is new and is the point: it reports whether the channel
     * is actually SUBSCRIBED. The caller used to poll regardless, which
     * meant a working realtime connection bought nothing and cost 6.6 MB
     * an hour alongside it. Told that realtime is live, the caller can
     * stand its poll down to a slow safety net — and be told again the
     * moment the socket drops, so the net comes back before anything is
     * missed.
     *
     * Returns an unsubscribe.
     */
    function watchLiveStation(lid, fn, onStatus) {
      try {
        const ch = sb.channel('live-' + lid)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'live_stations', filter: 'id=eq.' + lid },
            p => { try { fn(p.new || null); } catch {} })
          .subscribe(s => { try { onStatus?.(s === 'SUBSCRIBED'); } catch {} });
        return () => { try { onStatus?.(false); } catch {} try { sb.removeChannel(ch); } catch {} };
      } catch { try { onStatus?.(false); } catch {} return () => {}; }
    }

    async function getOsceCollections() {
      await ensureClient();
      const { data } = await sb.from('app_config').select('data').eq('id', 'osce').single();
      return data?.data?.collections || null;
    }
    async function saveOsceCollections(list) {
      await ensureClient();
      const { data } = await sb.from('app_config').select('data').eq('id', 'osce').single();
      await sb.from('app_config').upsert({ id: 'osce', data: Object.assign({}, data?.data, { collections: list }) });
      return list;
    }
    /* The station-writing instructions live in the same 'osce' row. They are
       markdown, they are what everyone downloads from the Created OSCE bank,
       and app_config is public-read / developer-write — which is exactly the
       rule wanted here: anybody may take a copy, only the owner may change
       the one everybody takes. A null return means nothing has been saved and
       the copy shipped in docs/ is the current one. */
    async function getOsceGuide() {
      await ensureClient();
      const { data } = await sb.from('app_config').select('data').eq('id', 'osce').single();
      return data?.data?.guide || null;
    }
    async function saveOsceGuide(g) {
      await ensureClient();
      const { data } = await sb.from('app_config').select('data').eq('id', 'osce').single();
      const { error } = await sb.from('app_config').upsert({ id: 'osce', data: Object.assign({}, data?.data, { guide: g }) });
      if (error) throw new Error(error.message || 'Could not save the instructions.');
      return g;
    }
    /* The blueprint shares the 'osce' config row with the collections, so
       each must merge rather than overwrite — saving one used to erase the
       other. */
    /* ---- the feature switches ----
       Their own app_config row rather than a corner of the 'osce' one:
       they are read by pages that have nothing to do with OSCE, and a
       switch that can only be read by fetching the blueprint and every
       collection is a switch nobody will read cheaply. */
    async function getFeatureSwitches() {
      await ensureClient();
      const { data } = await sb.from('app_config').select('data').eq('id', 'features').single();
      return data?.data || null;
    }
    async function saveFeatureSwitches(f) {
      await ensureClient();
      const { error } = await sb.from('app_config').upsert({ id: 'features', data: f });
      if (error) throw new Error(error.message || 'Could not save the switches.');
      return f;
    }
    async function getOsceBlueprint() {
      await ensureClient();
      const { data } = await sb.from('app_config').select('data').eq('id', 'osce').single();
      return data?.data?.blueprint || null;
    }
    async function saveOsceBlueprint(b) {
      await ensureClient();
      const { data } = await sb.from('app_config').select('data').eq('id', 'osce').single();
      await sb.from('app_config').upsert({ id: 'osce', data: Object.assign({}, data?.data, { blueprint: b }) });
      return b;
    }
    /* Tagging touches one key of `meta` on many rows. Read-modify-write per
       station, in small batches: the alternative is a migration for a column
       that only the blueprint cares about. */
    async function tagOsceStations(map) {
      await ensureClient();
      const ids = Object.keys(map || {});
      if (!ids.length) return 0;
      let n = 0;
      for (let i = 0; i < ids.length; i += 40) {
        const slice = ids.slice(i, i + 40);
        const { data, error } = await sb.from('osce_stations').select('id,meta').in('id', slice);
        if (error) throw new Error('Could not read the stations to tag: ' + (error.message || error.code));
        const rows = (data || []).map(r => ({ id: r.id, meta: Object.assign({}, r.meta, { bp: map[r.id] }) }));
        if (!rows.length) continue;
        const { error: e2 } = await sb.from('osce_stations').upsert(rows);
        if (e2) throw new Error('Could not save the tags: ' + (e2.message || e2.code));
        n += rows.length;
      }
      return n;
    }
    /* Flashcard decks made from an attempt. Stored beside the attempts they
       came from, one row per deck, owned by the candidate. */
    async function listOsceDecks() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data, error } = await sb.from('osce_decks').select('id,attempt_id,payload,created_at')
        .eq('user_id', id).order('created_at', { ascending: false });
      if (error) return [];
      return (data || []).map(r => Object.assign({}, r.payload, { id: r.id, attemptId: r.attempt_id,
        created: new Date(r.created_at).getTime() }));
    }
    async function saveOsceDeck(d) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Sign in first.');
      const { error } = await sb.from('osce_decks').upsert({
        id: d.id, user_id: id, attempt_id: d.attemptId || null,
        payload: Object.assign({}, d, { id: undefined, attemptId: undefined, created: undefined }) });
      if (error) throw new Error('Could not save the deck: ' + (error.message || error.code));
      return d;
    }
    async function deleteOsceDeck(did) {
      await ensureClient(); const id = await uid(); if (!id) return;
      await sb.from('osce_decks').delete().eq('id', did).eq('user_id', id);
    }
    /* ---- what a candidate thinks of a station ----
       Tiny rows, read whole: the whole point is to have every mark in hand
       when a page draws two hundred cards, so this is one request and not
       one per card. Clearing a mark DELETES the row rather than writing an
       empty one, so the table only ever holds opinions that exist. */
    /* ---- highlights and ink, per document ----
       One row, read and written whole: a document's marks are opened,
       changed and saved as a unit. */
    async function getAnnotations(doc) {
      await ensureClient(); const id = await uid(); if (!id) return null;
      const { data, error } = await sb.from('annotations').select('data')
        .eq('user_id', id).eq('doc', doc).maybeSingle();
      if (error) return null;
      return data?.data || null;
    }
    async function saveAnnotations(doc, payload) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Sign in first.');
      /* Nothing left on the page means the row goes, rather than an
         empty one sitting there for ever saying nothing. */
      if (!payload || !(payload.marks || []).length) {
        await sb.from('annotations').delete().eq('user_id', id).eq('doc', doc);
        return null;
      }
      const { error } = await sb.from('annotations')
        .upsert({ user_id: id, doc, data: payload, updated_at: new Date().toISOString() },
          { onConflict: 'user_id,doc' });
      if (error) throw new Error('Could not save your marks: ' + (error.message || error.code));
      return payload;
    }
    /* ---- the simulator bucket ----
       Ordered by when it went in, so a circuit sits them in the order
       they were collected. */
    async function listOsceBucket() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data, error } = await sb.from('osce_bucket').select('station_id,created_at')
        .eq('user_id', id).order('created_at', { ascending: true });
      if (error) return [];
      return (data || []).map(r => ({ stationId: r.station_id, at: new Date(r.created_at).getTime() }));
    }
    async function setOsceBucket(stationId, inIt) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Sign in first.');
      if (!inIt) { await sb.from('osce_bucket').delete().eq('user_id', id).eq('station_id', stationId); return null; }
      const { error } = await sb.from('osce_bucket')
        .upsert({ user_id: id, station_id: stationId }, { onConflict: 'user_id,station_id' });
      if (error) throw new Error('Could not save that: ' + (error.message || error.code));
      return true;
    }
    async function clearOsceBucket(ids) {
      await ensureClient(); const id = await uid(); if (!id) return;
      let q = sb.from('osce_bucket').delete().eq('user_id', id);
      if (ids && ids.length) q = q.in('station_id', ids);
      await q;
    }
    async function listOsceStars() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data, error } = await sb.from('osce_stars').select('station_id,mark,note,created_at').eq('user_id', id);
      if (error) return [];
      return (data || []).map(r => ({ stationId: r.station_id, mark: r.mark, note: r.note || '',
        at: new Date(r.created_at).getTime() }));
    }
    async function setOsceStar(stationId, mark, note) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Sign in first.');
      if (!mark) {
        await sb.from('osce_stars').delete().eq('user_id', id).eq('station_id', stationId);
        return null;
      }
      const row = { user_id: id, station_id: stationId, mark, note: note || '' };
      const { error } = await sb.from('osce_stars').upsert(row, { onConflict: 'user_id,station_id' });
      if (error) throw new Error('Could not save that: ' + (error.message || error.code));
      return { stationId, mark, note: note || '', at: Date.now() };
    }
    /* A list of attempts needs the score, not the answers. Selecting whole
       payloads shipped every question, every marking point and every
       transcript of every past station just to draw a row. */
    /* ---- case discussions ---- */
    async function getCases() {
      await ensureClient();
      return (await catalogue('the cases', () => sb.from('case_files').select('id,meta,tracks,subject').order('id')))
        .map(r => Object.assign(caseCard(r.meta), { tracks: r.tracks || [], subject: r.subject || null }));
    }
    async function getCase(id) {
      await ensureClient();
      const { data, error } = await sb.from('case_files').select('meta').eq('id', id).single();
      if (error) throw new Error(`Could not load that case: ${error.message || error.code || 'read failed'}`);
      return data?.meta || null;
    }
    async function publishCase(meta) {
      await ensureClient();
      const rec = withCaseCounts(meta);
      try {
        const { data } = await sb.auth.getUser();
        if (data?.user) { rec.edited_by = data.user.email || data.user.id; rec.edited_at = Date.now(); }
      } catch {}
      const { error } = await sb.from('case_files')
        .upsert(Object.assign({ id: rec.id, meta: rec }, await contentTags(rec)));
      if (error) throw new Error(error.message || 'Could not save that case.');
      return rec;
    }
    async function unpublishCase(id) { await ensureClient(); await sb.from('case_files').delete().eq('id', id); }

    async function listCaseNotes() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const light = 'id,created_at,topic:payload->>topic,discussed:payload->>discussedOn,'
        + 'phases:payload->phases,questions:payload->questions,rev:payload->revision,ses:payload->session';
      const { data, error } = await sb.from('case_discussions').select(light).eq('user_id', id).order('created_at', { ascending: false });
      if (error) throw new Error('Could not read your discussions: ' + (error.message || error.code));
      return (data || []).map(r => discCard(Object.assign({ id: r.id, created: new Date(r.created_at).getTime() },
        { topic: r.topic, discussedOn: r.discussed, phases: r.phases, questions: r.questions,
          revision: r.rev, session: r.ses })));
    }
    async function getCaseNote(did) {
      await ensureClient(); const id = await uid(); if (!id) return null;
      const { data } = await sb.from('case_discussions').select('id,payload,created_at').eq('id', did).eq('user_id', id).single();
      return data ? Object.assign({}, data.payload, { id: data.id, created: new Date(data.created_at).getTime() }) : null;
    }
    async function saveCaseNote(d) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Sign in first.');
      const { error } = await sb.from('case_discussions').upsert({ id: d.id, user_id: id, payload: d });
      if (error) throw new Error(error.message || 'Could not save that discussion.');
      return d;
    }
    async function deleteCaseNote(did) { await ensureClient(); const id = await uid(); if (!id) return; await sb.from('case_discussions').delete().eq('id', did).eq('user_id', id); }

    async function listCaseAttempts() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const light = 'id,case_id,created_at,topic:payload->case->>topic,status:payload->>status,'
        + 'percent:payload->result->percent,total:payload->result->total,max:payload->result->max,pass:payload->result->pass';
      const { data, error } = await sb.from('case_attempts').select(light).eq('user_id', id).order('created_at', { ascending: false });
      if (error) throw new Error('Could not read your case discussions: ' + (error.message || error.code));
      return (data || []).map(r => ({ id: r.id, case_id: r.case_id, created: new Date(r.created_at).getTime(),
        topic: r.topic || '', status: r.status || (r.percent == null ? 'unmarked' : 'marked'),
        result: r.percent == null ? null : { percent: r.percent, total: r.total, max: r.max, pass: !!r.pass } }));
    }
    async function getCaseAttempt(aid) {
      await ensureClient(); const id = await uid(); if (!id) return null;
      const { data } = await sb.from('case_attempts').select('id,case_id,payload,created_at').eq('id', aid).eq('user_id', id).single();
      return data ? Object.assign({}, data.payload, { id: data.id, case_id: data.case_id, created: new Date(data.created_at).getTime() }) : null;
    }
    async function saveCaseAttempt(a) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Sign in first.');
      const { error } = await sb.from('case_attempts').upsert({ id: a.id, user_id: id, case_id: a.case_id, payload: a });
      if (error) throw new Error(error.message || 'Could not save the discussion.');
      return a;
    }
    async function deleteCaseAttempt(aid) { await ensureClient(); const id = await uid(); if (!id) return; await sb.from('case_attempts').delete().eq('id', aid).eq('user_id', id); }

    /* The case tape shares the OSCE bucket. The storage policy keys on the
       first path segment being your own uid, so a `case-` prefix inside your
       own folder needs no new bucket and no new policy — and the nightly
       sweep that empties the bucket after 24 hours already covers it. */
    async function uploadCaseAudio(attemptId, blob) {
      await ensureClient(); const id = await uid(); if (!id) return null;
      const ext = /mp4|aac/.test(blob.type || '') ? 'm4a' : 'webm';
      const path = `${id}/case-${attemptId}.${ext}`;
      const { error } = await sb.storage.from(AUDIO_BUCKET).upload(path, blob, {
        cacheControl: '86400', upsert: true, contentType: blob.type || 'audio/webm' });
      if (error) throw new Error('Could not store the recording: ' + (error.message || ''));
      return { path, expires: Date.now() + AUDIO_TTL };
    }
    const getCaseAudioUrl = path => getOsceAudioUrl(path);
    const sweepCaseAudio = () => sweepOsceAudio();

    async function listOsceAttempts() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const light = 'id,station_id,created_at,topic:payload->station->>topic,passMark:payload->station->pass_mark,' +
        'source:payload->>source,examiner:payload->examiner->>name,' +
        'percent:payload->result->percent,total:payload->result->total,max:payload->result->max,pass:payload->result->pass,' +
        'partial:payload->result->partial';
      const { data, error } = await sb.from('osce_attempts').select(light).eq('user_id', id).order('created_at', { ascending: false });
      if (error) throw new Error('Could not read your OSCE attempts: ' + (error.message || error.code));
      return (data || []).map(r => ({ id: r.id, station_id: r.station_id, created: new Date(r.created_at).getTime(),
        topic: r.topic || '', passMark: r.passMark ?? null,
        source: r.source || 'ai', examiner: r.examiner || '',
        result: { percent: r.percent, total: r.total, max: r.max,
          pass: r.pass == null ? null : !!r.pass, partial: r.partial || null } }));
    }
    async function getOsceAttempt(aid) {
      await ensureClient(); const id = await uid(); if (!id) return null;
      const { data } = await sb.from('osce_attempts').select('id,station_id,payload,created_at').eq('id', aid).eq('user_id', id).single();
      return data ? Object.assign({}, data.payload, { id: data.id, station_id: data.station_id, created: new Date(data.created_at).getTime() }) : null;
    }
    async function saveOsceAttempt(a) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Sign in first.');
      const { error } = await sb.from('osce_attempts').upsert({ id: a.id, user_id: id, station_id: a.station_id, payload: a });
      if (error) throw new Error(error.message || 'Could not save the attempt.');
      return a;
    }
    async function deleteOsceAttempt(aid) { await ensureClient(); const id = await uid(); if (!id) return; await sb.from('osce_attempts').delete().eq('id', aid).eq('user_id', id); }

    /* ---- images on a station's questions ----
       The bytes go to storage and the question keeps only the path, so a
       station with six CTGs still costs the same to LIST as one with none.
       See the bucket note in supabase/schema.sql for why it is public. */
    const IMAGE_BUCKET = 'osce-images';
    const rid = () => (crypto.randomUUID?.() || String(Date.now()) + Math.random().toString(36).slice(2)).replace(/-/g, '');
    async function uploadOsceImage(stationId, file) {
      await ensureClient();
      const ext = /png/i.test(file.type) ? 'png' : /webp/i.test(file.type) ? 'webp' : /gif/i.test(file.type) ? 'gif' : 'jpg';
      const path = `${String(stationId || 'unfiled').replace(/[^a-z0-9-]/gi, '')}/${rid()}.${ext}`;
      const { error } = await sb.storage.from(IMAGE_BUCKET).upload(path, file, {
        cacheControl: '31536000', upsert: false, contentType: file.type || 'image/jpeg' });
      if (error) throw new Error('Could not upload that image: ' + (error.message || ''));
      const { data } = sb.storage.from(IMAGE_BUCKET).getPublicUrl(path);
      return { path, url: data?.publicUrl || '' };
    }
    function osceImageUrl(path) {
      if (!path) return '';
      if (/^(https?:|data:)/i.test(path)) return path;   // a URL that came in with the JSON
      try { return sb.storage.from(IMAGE_BUCKET).getPublicUrl(path).data?.publicUrl || ''; } catch { return ''; }
    }
    async function deleteOsceImage(path) {
      await ensureClient();
      if (!path || /^(https?:|data:)/i.test(path)) return;
      await sb.storage.from(IMAGE_BUCKET).remove([path]);
    }

    /* ---- the OSCE recording, kept for 24 hours ----
       Small enough to store (24 kbps opus), useful enough to keep — hearing
       yourself back is the point — but not worth paying to store forever, so
       it is swept the day after. The bucket is private and every object lives
       under the owner's uid, which the storage policy enforces. */
    const AUDIO_BUCKET = 'osce-audio';
    const AUDIO_TTL = 24 * 3600e3;
    async function uploadOsceAudio(attemptId, blob) {
      await ensureClient(); const id = await uid(); if (!id) return null;
      const ext = /mp4|aac/.test(blob.type || '') ? 'm4a' : 'webm';
      const path = `${id}/${attemptId}.${ext}`;
      const { error } = await sb.storage.from(AUDIO_BUCKET).upload(path, blob, {
        cacheControl: '86400', upsert: true, contentType: blob.type || 'audio/webm' });
      if (error) throw new Error('Could not store the recording: ' + (error.message || ''));
      return { path, expires: Date.now() + AUDIO_TTL };
    }
    /** A signed link, valid for an hour, or null once the sweep has taken it. */
    async function getOsceAudioUrl(path) {
      await ensureClient(); if (!path) return null;
      const { data, error } = await sb.storage.from(AUDIO_BUCKET).createSignedUrl(path, 3600);
      if (error) return null;
      return data?.signedUrl || null;
    }
    /** Delete this user's own recordings once they are a day old. */
    async function sweepOsceAudio() {
      await ensureClient(); const id = await uid(); if (!id) return 0;
      const { data, error } = await sb.storage.from(AUDIO_BUCKET).list(id, { limit: 200 });
      if (error || !data) return 0;
      const stale = data.filter(o => Date.now() - new Date(o.created_at || o.updated_at || 0).getTime() > AUDIO_TTL);
      if (!stale.length) return 0;
      await sb.storage.from(AUDIO_BUCKET).remove(stale.map(o => `${id}/${o.name}`));
      return stale.length;
    }

    /* ---- prepaid wallet ---- */
    async function getWalletConfig() {
      await ensureClient();
      const { data } = await sb.from('app_config').select('data').eq('id', 'wallet').single();
      return data?.data || { usdRate: 340, minTopUp: 300, packs: [300, 500, 1000, 2000] };
    }
    async function saveWalletConfig(c) { await ensureClient(); await sb.from('app_config').upsert({ id: 'wallet', data: c }); return c; }
    async function listMyTopUps() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data } = await sb.from('credit_topups').select('id,amount_lkr,reference,status,note,created_at').eq('user_id', id).order('created_at', { ascending: false });
      return data || [];
    }
    async function createTopUp(t) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Sign in first.');
      const row = { user_id: id, amount_lkr: t.amount_lkr, reference: t.reference || '', status: 'pending',
        slip: t.slip || null, extracted: t.extracted || null };
      const { data, error } = await sb.from('credit_topups').insert(row).select('id').single();
      if (error) throw new Error(error.message || 'Could not send the top-up.');
      return Object.assign(row, { id: data?.id });
    }
    async function listAllTopUps() {
      await ensureClient();
      const { data, error } = await sb.from('credit_topups').select('*').order('created_at', { ascending: false });
      if (error) throw new Error('Could not read the top-ups: ' + (error.message || error.code));
      return data || [];
    }
    /* Credit somebody else, for a payment verified outside the app — no slip
       was uploaded, or the slip was unreadable. It lands approved, marked
       `manual`, with the developer's note recording how it was verified. */
    async function createTopUpFor(userId, t) {
      await ensureClient();
      const row = { user_id: userId, amount_lkr: t.amount_lkr, reference: t.reference || '',
        status: 'approved', note: t.note || '', slip: null,
        extracted: Object.assign({ manual: true }, t.extracted || null) };
      const { data, error } = await sb.from('credit_topups').insert(row).select('id').single();
      if (error) throw new Error(error.message || 'Could not add that credit.');
      return Object.assign(row, { id: data?.id });
    }
    async function setTopUpStatus(id, status, note, extracted) {
      await ensureClient();
      const patch = { status, note: note || '' };
      if (extracted) patch.extracted = extracted;      // confirming stamps the row, it does not re-approve it
      const { error } = await sb.from('credit_topups').update(patch).eq('id', id);
      if (error) throw new Error(error.message || 'Could not update that top-up.');
    }

    /* ---------- the catalogue vs the content ----------
       `meta` holds the paper's light metadata AND `content`: every stem,
       option and rationale in it. Selecting whole rows to draw a LIST of
       papers therefore shipped the entire question bank on every cache miss —
       roughly 12 MB at 150 papers — which is what made the read slow enough
       to time out, and what quietly spent the egress budget.

       PostgREST can project individual JSON keys, so the list now asks for
       just the fields a paper card needs and `content` never leaves the
       database. If a server rejects that projection the old whole-row read is
       used instead, so this can only ever be faster, never broken. */
    const CARD_SELECT = 'id,' +
      'title:meta->>title,source:meta->>source,driveKey:meta->>driveKey,file:meta->>file,' +
      'categoryId:meta->>categoryId,sectionId:meta->>sectionId,topicId:meta->>topicId,' +
      /* `tf` joined v120 and `tracks`/`subject` are columns, not meta — the
         read policy filters on `tracks`, so a policy cannot look inside
         jsonb it has no index on. Without them on the card, the bank has
         nothing to filter by and a true/false paper shows no T/F badge. */
      'sba:meta->sba,emq:meta->emq,tf:meta->tf,tracks,subject,edition,archivedAt:archived_at,review_status';
    let cardSelectOk = true;          // set false once if the server will not project
    const numOr0 = v => (v == null || v === '') ? 0 : (Number(v) || 0);

    async function getPublishedPapers() {
      if (cardSelectOk) {
        try {
          const rows = await catalogue('the question bank',
            () => sb.from('papers').select(CARD_SELECT).order('id'));
          return rows.map(r => ({ ...r, sba: numOr0(r.sba), emq: numOr0(r.emq), tf: numOr0(r.tf) }));
        } catch (e) {
          // only a REJECTED PROJECTION falls back; a genuine read failure must surface
          if (!/failed to parse|unexpected|selector|42601|PGRST100|PGRST20/i.test(String(e.message || e))) throw e;
          cardSelectOk = false;
          console.warn('papers: JSON projection unavailable, falling back to whole rows —', e.message || e);
        }
      }
      /* Same rule as the OSCE fallback above: the tags are plain columns
         and must survive the degraded read, or the bank opens up. */
      return (await catalogue('the question bank',
        () => sb.from('papers').select('id,meta,tracks,subject,edition,archived_at,review_status').order('id')))
        .map(r => ({ ...r.meta, tracks: r.tracks || [], subject: r.subject || null, review_status: r.review_status,
          edition: r.edition || 1, archivedAt: r.archived_at || null }));
    }
    /** One paper's questions, fetched when that paper is opened. */
    async function getPaperContent(id) {
      await ensureClient();
      const { data, error } = await sb.from('papers').select('meta').eq('id', id).single();
      if (error) throw new Error(`Could not load paper "${id}": ${error.message || error.code || 'read failed'}`);
      return data?.meta?.content || null;
    }
    /** Every paper's questions in one paged read — for the features that need the whole bank. */
    async function getPaperContents() {
      return (await catalogue('the question bank',
        () => sb.from('papers').select('id,meta').order('id')))
        .map(r => ({ id: r.id, content: r.meta?.content || null }));
    }
    async function publishPaper(meta) { await ensureClient(); await sb.from('papers').upsert(Object.assign({ id: meta.id, meta }, await contentTags(meta))); return meta; }
    async function unpublishPaper(id) { await ensureClient(); await sb.from('papers').delete().eq('id', id); }

    /* exam date */
    async function getExamDate() { const u = await currentUser(); return u?.examDate || null; }
    async function setExamDate(iso) { await updateProfile({ exam_date: iso }); }

    /* resume sessions */
    async function saveSession(key, state) { await ensureClient(); const id = await uid(); if (!id) return; await sb.from('sessions').upsert({ user_id: id, key, state, updated_at: new Date().toISOString() }); }
    async function loadSession(key) { await ensureClient(); const id = await uid(); if (!id) return null; const { data } = await sb.from('sessions').select('state').eq('user_id', id).eq('key', key).single(); return data?.state || null; }
    async function clearSession(key) { await ensureClient(); const id = await uid(); if (!id) return; await sb.from('sessions').delete().eq('user_id', id).eq('key', key); }
    async function listSessions() { await ensureClient(); const id = await uid(); if (!id) return []; const { data } = await sb.from('sessions').select('key, state, updated_at').eq('user_id', id).order('updated_at', { ascending: false }); return (data || []).map(r => ({ key: r.key, updated: r.updated_at, state: r.state })); }

    /* notes */
    async function getNote(qk) { await ensureClient(); const id = await uid(); if (!id) return null; const { data } = await sb.from('notes').select('body').eq('user_id', id).eq('question_key', qk).single(); return data?.body || null; }
    async function saveNote(qk, body) { await ensureClient(); const id = await uid(); if (!id) return; if (body) await sb.from('notes').upsert({ user_id: id, question_key: qk, body, updated_at: new Date().toISOString() }); else await sb.from('notes').delete().eq('user_id', id).eq('question_key', qk); }
    async function getNotesForPaper(prefix) { await ensureClient(); const id = await uid(); if (!id) return {}; const { data } = await sb.from('notes').select('question_key, body').eq('user_id', id).like('question_key', prefix + '%'); const out = {}; (data || []).forEach(r => out[r.question_key] = r.body); return out; }
    async function listAllNotes() { await ensureClient(); const id = await uid(); if (!id) return []; const { data } = await sb.from('notes').select('question_key, body').eq('user_id', id); return data || []; }

    /* custom curriculum */
    /* One row per course, keyed by the course id. Reading falls back to
       the pre-v119 'default' row for the course that existed before there
       were courses, so an owner who added categories keeps them. */
    async function getCustomCurriculum(trackId) {
      await ensureClient();
      const ids = [trackId || 'default'];
      if (!trackId || trackId === 'pgim-og-2') ids.push('default');
      for (const id of ids) {
        const { data } = await sb.from('curriculum').select('data').eq('id', id).maybeSingle();
        if (data?.data && (data.data.categories || []).length) return data.data;
      }
      return { categories: [] };
    }
    /* THE SYLLABUS IS THE ONE THING THAT IS NOT COURSE CONTENT — not yet.
       This table holds a SINGLE row, `id = 'default'`, so it cannot be
       per-course until it is keyed by course, and tagging the one row to
       one course would leave every other course with no syllabus at all.
       `is_preview` is the column v115 added for exactly this: readable
       whatever the entitlement. Per-course curricula are their own change,
       and this line is what keeps the syllabus visible until then. */
    /* THE SYLLABUS STAYS READABLE WHATEVER THE ENTITLEMENT. It is the
       table of contents, not the content: a candidate deciding whether to
       pay has to be able to see what the course covers, and a candidate
       who cannot read their own syllabus has a broken library. The papers
       behind it are still gated by their own `tracks`. */
    async function saveCustomCurriculum(data, trackId) { await ensureClient(); await sb.from('curriculum').upsert({ id: trackId || 'default', data, is_preview: true, updated_at: new Date().toISOString() }); }

    /* AI saves (chats, charts, infographics, mind maps, summaries) */
    const newId = () => 'ai-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    function mapAi(r) { return { id: r.id, questionKey: r.question_key, paperTitle: r.paper_title, kind: r.kind, title: r.title, content: r.content, mime: r.mime, created: r.created_at }; }
    async function saveAiItem(item) {
      await ensureClient(); const id = await uid(); if (!id) return null;
      const rec = { id: newId(), user_id: id, question_key: item.questionKey || null, paper_title: item.paperTitle || '', kind: item.kind, title: item.title || '', content: item.content || '', mime: item.mime || 'text/plain' };
      try { await sb.from('ai_saves').insert(rec); } catch {}
      return mapAi(rec);
    }
    async function saveAiChat(questionKey, messages, paperTitle) {
      await ensureClient(); const id = await uid(); if (!id) return null;
      const content = JSON.stringify(messages || []);
      const { data: ex } = await sb.from('ai_saves').select('id').eq('user_id', id).eq('question_key', questionKey).eq('kind', 'chat').limit(1);
      if (ex && ex.length) { await sb.from('ai_saves').update({ content, paper_title: paperTitle || '', created_at: new Date().toISOString() }).eq('id', ex[0].id); return { id: ex[0].id }; }
      const rec = { id: newId(), user_id: id, question_key: questionKey, paper_title: paperTitle || '', kind: 'chat', title: 'Conversation', content, mime: 'application/json' };
      await sb.from('ai_saves').insert(rec); return mapAi(rec);
    }
    async function listAiItems(questionKey) {
      await ensureClient(); const id = await uid(); if (!id) return [];
      let q = sb.from('ai_saves').select('*').eq('user_id', id).order('created_at', { ascending: false });
      if (questionKey) q = q.eq('question_key', questionKey);
      const { data } = await q; return (data || []).map(mapAi);
    }
    async function deleteAiItem(id) { await ensureClient(); const u = await uid(); if (!u) return; await sb.from('ai_saves').delete().eq('id', id).eq('user_id', u); }

    /* question edits (developer flag + explanation override) */
    async function getQuestionEdit(qk) {
      await ensureClient();
      const { data } = await sb.from('question_edits').select('*').eq('question_key', qk).single();
      return data ? { flagged: !!data.flagged, flag_note: data.flag_note || '', explanation: data.explanation || '', updated: data.updated_at } : null;
    }
    async function saveQuestionEdit(qk, patch) {
      await ensureClient();
      const u = await currentUser();
      const row = Object.assign({ question_key: qk }, patch, { updated_by: u?.email || null, updated_at: new Date().toISOString() });
      await sb.from('question_edits').upsert(row);
      return getQuestionEdit(qk);
    }

    /* per-user question edits (personal flag / correction) + simulator exclusion */
    function mapUqe(d) { return d ? { flagged: !!d.flagged, flag_note: d.flag_note || '', explanation: d.explanation || '', excluded: !!d.excluded, updated: d.updated_at } : null; }
    async function getUserQuestionEdit(qk) {
      await ensureClient(); const id = await uid(); if (!id) return null;
      const { data } = await sb.from('user_question_edits').select('*').eq('user_id', id).eq('question_key', qk).single();
      return mapUqe(data);
    }
    async function saveUserQuestionEdit(qk, patch) {
      await ensureClient(); const id = await uid(); if (!id) return null;
      const row = Object.assign({ user_id: id, question_key: qk }, patch, { updated_at: new Date().toISOString() });
      await sb.from('user_question_edits').upsert(row, { onConflict: 'user_id,question_key' });
      return getUserQuestionEdit(qk);
    }
    async function listExcludedQuestions() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data } = await sb.from('user_question_edits').select('question_key').eq('user_id', id).eq('excluded', true);
      return (data || []).map(r => r.question_key);
    }

    /* flashcards — decks global (dev-published), SRS progress per-user */
    /* THE TAGS HAVE TO COME BACK, or nothing can filter on them. The write
       has stamped tracks and subject since v117 and this read asked for
       neither, so every deck reached the client looking unfiled and the
       course filter had nothing to work with. Same shape as v121's three
       banks; this is the fourth. The columns are merged ONTO the card
       because the rest of the app reads a deck, not a row. */
    async function getFlashcardDecks() {
      return (await catalogue('the flashcard decks',
        () => sb.from('flashcard_decks').select('id,meta,tracks,subject').order('id')))
        .map(r => ({ ...r.meta, tracks: r.tracks || [], subject: r.subject || null }));
    }
    async function publishFlashcardDeck(meta) { await ensureClient(); await sb.from('flashcard_decks').upsert(Object.assign({ id: meta.id, meta }, await contentTags(meta))); return meta; }
    async function unpublishFlashcardDeck(id) { await ensureClient(); await sb.from('flashcard_decks').delete().eq('id', id); }
    async function getCardProgress(deckId) {
      await ensureClient(); const id = await uid(); if (!id) return {};
      const { data } = await sb.from('flashcard_progress').select('*').eq('user_id', id).eq('deck_id', deckId);
      const out = {}; (data || []).forEach(r => out[r.card_id] = { due: r.due, interval: r.interval, ease: r.ease, reps: r.reps, lapses: r.lapses, updated: r.updated_at }); return out;
    }
    async function saveCardProgress(deckId, cardId, s) {
      await ensureClient(); const id = await uid(); if (!id) return;
      await sb.from('flashcard_progress').upsert({ user_id: id, deck_id: deckId, card_id: String(cardId), due: s.due, interval: s.interval, ease: s.ease, reps: s.reps, lapses: s.lapses || 0, updated_at: new Date().toISOString() }, { onConflict: 'user_id,deck_id,card_id' });
    }
    async function listAllCardProgress() {
      await ensureClient(); const id = await uid(); if (!id) return {};
      const { data } = await sb.from('flashcard_progress').select('deck_id,card_id,due,interval,ease,reps,lapses').eq('user_id', id);
      const out = {}; (data || []).forEach(r => { (out[r.deck_id] || (out[r.deck_id] = {}))[r.card_id] = { due: r.due, interval: r.interval, ease: r.ease, reps: r.reps, lapses: r.lapses }; }); return out;
    }

    /* blueprint — single global doc (dev-editable) */
    /* app_config rows: 'blueprint:<course>', with the bare 'blueprint' row
       read as the course that existed before courses did. */
    const bpId = t => t ? 'blueprint:' + t : 'blueprint';
    async function getBlueprint(trackId) {
      await ensureClient();
      const ids = [bpId(trackId)];
      if (!trackId || trackId === 'pgim-og-2') ids.push('blueprint');
      for (const id of ids) {
        const { data } = await sb.from('app_config').select('data').eq('id', id).maybeSingle();
        if (data?.data) return data.data;
      }
      return null;
    }
    async function saveBlueprint(doc, trackId) { await ensureClient(); await sb.from('app_config').upsert({ id: bpId(trackId), data: doc, updated_at: new Date().toISOString() }); return doc; }

    /* adaptive-simulator mock results — per-user */
    async function saveMockResult(result) {
      await ensureClient(); const id = await uid(); if (!id) return null;
      result.id = result.id || ('mock-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
      await stampTrack(result);
      await sb.from('mock_results').insert({ id: result.id, user_id: id, payload: result }); return result;
    }
    async function listMockResults() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data } = await sb.from('mock_results').select('id,payload').eq('user_id', id).order('created_at', { ascending: false });
      /* The course lives inside the payload, so the filter is here rather
         than in the query — a jsonb predicate on a column with no index
         would cost more than the page it saves. */
      return onThisCourse((data || []).map(r => ({ id: r.id, ...r.payload })));
    }
    async function getMockResult(mid) {
      await ensureClient();
      const { data } = await sb.from('mock_results').select('id,payload').eq('id', mid).single();
      return data ? { id: data.id, ...data.payload } : null;
    }

    /* review queue — wrong SBA/EMQ scheduled for spaced review */
    async function listReviewItems() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data } = await sb.from('review_items').select('*').eq('user_id', id);
      return (data || []).map(r => ({ question_key: r.question_key, paperTitle: r.paper_title, due: r.due, interval: r.interval, ease: r.ease, reps: r.reps, lapses: r.lapses, wrongCount: r.wrong_count, streak: r.streak || 0 }));
    }
    async function saveReviewItem(qk, s) {
      await ensureClient(); const id = await uid(); if (!id) return;
      await sb.from('review_items').upsert({ user_id: id, question_key: qk, paper_title: s.paperTitle || null, due: s.due, interval: s.interval || 0, ease: s.ease || 2.5, reps: s.reps || 0, lapses: s.lapses || 0, wrong_count: s.wrongCount || 1, streak: s.streak || 0, updated_at: new Date().toISOString() }, { onConflict: 'user_id,question_key' });
    }
    async function removeReviewItem(qk) { await ensureClient(); const id = await uid(); if (!id) return; await sb.from('review_items').delete().eq('user_id', id).eq('question_key', qk); }

    /* users & feature flags (developer — RLS "profiles dev read/update" policies) */
    async function listAllUsers() {
      await ensureClient();
      const { data } = await sb.from('profiles').select('id,name,email,position,xp,created_at,feature_flags,prefs,status,role').order('created_at', { ascending: true });
      /* One read for every enrolment on the platform rather than one per
         user: the console lists every account on one page, and a query
         per row is how a user list becomes a minute long. */
      let enr = [];
      try { const r = await sb.from('enrolments').select('user_id,track_id,is_primary,status,valid_until'); enr = r.data || []; }
      catch { /* an older database without the table still lists its users */ }
      const byUser = {};
      enr.forEach(e => (byUser[e.user_id] = byUser[e.user_id] || []).push({
        trackId: e.track_id, isPrimary: !!e.is_primary, status: e.status, validUntil: e.valid_until }));
      return (data || []).map(r => ({ id: r.id, name: r.name, email: r.email, position: r.position, xp: r.xp || 0, createdAt: r.created_at, featureFlags: r.feature_flags || {}, prefs: r.prefs || {}, status: r.status || 'approved', role: r.role || 'student', enrolments: byUser[r.id] || [] }));
    }
    async function setUserFeature(userId, flag, on) {
      await ensureClient();
      const { data } = await sb.from('profiles').select('feature_flags').eq('id', userId).single();
      const flags = Object.assign({}, data?.feature_flags);
      if (on) flags[flag] = true; else delete flags[flag];
      await sb.from('profiles').update({ feature_flags: flags }).eq('id', userId);
    }
    /* self-service switches (Simulator / Flashcards) — the user's own row */
    async function setPref(flag, on) {
      await ensureClient(); const id = await uid(); if (!id) return;
      const { data } = await sb.from('profiles').select('prefs').eq('id', id).single();
      const prefs = Object.assign({}, data?.prefs);
      if (on) prefs[flag] = true; else delete prefs[flag];
      await sb.from('profiles').update({ prefs }).eq('id', id);
    }
    /* AI usage per user (developer — "usage dev read" policy). Returns
       { userId: { total, today } } aggregated from the daily counters. */
    async function listAiUsage() {
      await ensureClient();
      const { data } = await sb.from('ai_usage').select('user_id, day, count');
      const today = new Date().toISOString().slice(0, 10);
      const out = {};
      (data || []).forEach(r => {
        const u = out[r.user_id] || (out[r.user_id] = { total: 0, today: 0 });
        u.total += r.count || 0;
        if (r.day === today) u.today += r.count || 0;
      });
      return out;
    }

    /* tracking + empirical stats */
    async function logEvents(batch) {
      await ensureClient(); const id = await uid(); if (!id || !batch?.length) return;
      await sb.from('question_events').insert(batch.map(e => ({ user_id: id, question_key: e.question_key, mode: e.mode, event: e.event, data: e.data })));
    }
    async function bumpQuestionStats(rows) {
      await ensureClient(); const id = await uid(); if (!id || !rows?.length) return;
      await sb.rpc('bump_question_stats', { p_rows: rows });
    }
    /* latest tracked events (developer — behaviour-insights analysis) */
    async function listRecentEvents(limit = 1500) {
      await ensureClient();
      const { data } = await sb.from('question_events')
        .select('question_key, mode, event, data, created_at')
        .order('created_at', { ascending: false }).limit(limit);
      return data || [];
    }
    async function listQuestionStats() {
      await ensureClient();
      const rows = await pageAll(() => sb.from('question_stats')
        .select('question_key, attempts, correct, total_time_sec').order('question_key'));
      return rows.map(r => ({ questionKey: r.question_key, attempts: r.attempts, correct: r.correct, totalTimeSec: r.total_time_sec }));
    }
    async function saveCohortScore(percent) {
      await ensureClient(); const id = await uid(); if (!id) return;
      await sb.from('cohort_scores').insert({ user_id: id, percent: Math.round(percent) });
    }
    async function listCohortScores(days = 120) {
      await ensureClient();
      const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
      const rows = await pageAll(() => sb.from('cohort_scores').select('user_id, percent, day').gte('day', cutoff).order('id'));
      return rows.map(r => ({ userId: r.userId ?? r.user_id, percent: r.percent, day: r.day }));
    }

    /* flag review workshop (developer — "uqe dev read/update" policies).
       Merges BOTH layers: users' personal flags (user_question_edits) AND
       the developer's own global flags (question_edits) — QEdit routes a
       signed-in developer's flag to the global layer, so without this merge
       the developer's flags would never appear in the workshop. */
    async function listAllFlags() {
      await ensureClient();
      const { data, error } = await sb.from('user_question_edits')
        .select('user_id, question_key, flag_note, resolved, updated_at')
        .eq('flagged', true).order('updated_at', { ascending: false });
      if (error) throw new Error(error.message);
      const who = await whoIs();
      const out = (data || []).map(r => ({ questionKey: r.question_key, flagNote: r.flag_note || '',
        userName: who[r.user_id]?.name || '', userEmail: who[r.user_id]?.email || r.user_id,
        updated: r.updated_at, resolved: !!r.resolved }));
      const { data: glob } = await sb.from('question_edits')
        .select('question_key, flag_note, updated_by, updated_at').eq('flagged', true);
      (glob || []).forEach(r => out.push({ questionKey: r.question_key, flagNote: r.flag_note || '',
        userName: 'Developer (global flag)', userEmail: r.updated_by || devEmail,
        updated: r.updated_at, resolved: false }));
      return out;
    }
    async function resolveFlags(qk) {
      await ensureClient();
      await sb.from('user_question_edits').update({ resolved: true }).eq('question_key', qk).eq('flagged', true);
      // clear the developer's global flag too (its "resolved" IS unflagging);
      // the note stays on the record for history
      await sb.from('question_edits').update({ flagged: false }).eq('question_key', qk).eq('flagged', true);
    }
    /* keys flagged as wrong by ANYONE (users via the RPC, developer via the
       public-readable global layer) — kept out of new mocks until resolved */
    async function listGlobalFlaggedKeys() {
      await ensureClient();
      const { data } = await sb.rpc('list_flagged_keys');
      const { data: glob } = await sb.from('question_edits').select('question_key').eq('flagged', true);
      return [...new Set([...(data || []), ...(glob || []).map(r => r.question_key)])];
    }

    /* personal decks (AI flashcards from wrong answers) */
    async function saveUserDeck(meta) {
      await ensureClient(); const id = await uid(); if (!id) return null;
      await stampTrack(meta);
      await sb.from('user_decks').upsert({ user_id: id, id: meta.id, meta, updated_at: new Date().toISOString() }, { onConflict: 'user_id,id' });
      return meta;
    }
    async function listUserDecks() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data } = await sb.from('user_decks').select('meta').eq('user_id', id);
      return onThisCourse((data || []).map(r => r.meta));
    }
    async function deleteUserDeck(deckId) {
      await ensureClient(); const id = await uid(); if (!id) return;
      await sb.from('user_decks').delete().eq('user_id', id).eq('id', deckId);
    }

    /* Tea-room discussions (shared board — RLS: read all, write/delete own) */
    async function discAuthorName() {
      const { data } = await sb.auth.getUser();
      if (!data?.user) return 'A friend';
      const { data: prof } = await sb.from('profiles').select('name').eq('id', data.user.id).single();
      return prof?.name || data.user.user_metadata?.name || (data.user.email || '').split('@')[0] || 'A friend';
    }
    async function addDiscussion(post) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Not signed in.');
      const row = { user_id: id, author_name: await discAuthorName(), question_key: post.questionKey || null,
        paper_title: post.paperTitle || null, answer_text: post.answerText || null, rationale: post.rationale || null,
        question: post.question || null, topic: post.topic || '',
        kind: post.kind || (post.question ? 'question' : 'post'), media: post.media || [],
        /* null is the wall everybody shares; a room id keeps the post to
           that group. The insert policy refuses a room you are not in. */
        room_id: post.roomId || null };
      const { data, error } = await sb.from('discussions').insert(row).select().single();
      if (error) throw error;
      return { ...data, mine: true, reply_count: 0 };
    }
    /* Incremental poll for live chat: only rows newer than `sinceIso`, so a
       quiet board costs two near-empty queries and the tea room stays live
       without anyone reloading the tab. */
    async function pollDiscussions(sinceIso, opts) {
      await ensureClient(); const id = await uid(); if (!id) return { threads: [], replies: [] };
      const since = sinceIso || new Date(Date.now() - 60000).toISOString();
      /* The poll must ask the same question the list asked, or the feed
         loads merged and then only ever updates with the shared wall —
         a group's new post would appear on reload and never live. */
      const base = sb.from('discussions').select(DISC_COLS);
      const scoped = (opts?.feed && !opts?.roomId)
        ? onFeed(base, await myRoomIds()) : onWall(base, opts?.roomId);
      const [t, r] = await Promise.all([
        scoped.gt('created_at', since).order('created_at', { ascending: true }).limit(80),
        sb.from('discussion_replies').select('id,discussion_id,user_id,author_name,body,created_at').gt('created_at', since).order('created_at', { ascending: true }).limit(200)
      ]);
      return {
        threads: (t.data || []).map(x => ({ ...x, mine: x.user_id === id, hasQuestion: !!x.question_key })),
        replies: (r.data || []).map(x => ({ ...x, mine: x.user_id === id }))
      };
    }
    /* EGRESS: the list ships only what a card needs. The question snapshot and
       rationale are the heaviest fields and are collapsed in the UI anyway, so
       they are fetched lazily per thread (getDiscussionQuestion) instead of
       being broadcast for every row. Reply counts come from the trigger-kept
       column, so drawing badges costs nothing. */
    const DISC_COLS = 'id,user_id,author_name,question_key,paper_title,topic,created_at,reply_count,kind,media,reaction_count,room_id';
    /* WHICH WALL. Asking for the shared one must mean `room_id is null`
       and not "everything readable": a member of three groups would
       otherwise see all three mixed into the wall they thought was
       everybody's. */
    const onWall = (q, roomId) => roomId ? q.eq('room_id', roomId) : q.is('room_id', null);
    /* MY FEED (v138) — the shared wall plus every group I am in. A third
       mode, deliberately: `feed` is the only thing that mixes rooms, and
       asking for the shared wall still means `room_id is null` exactly.
       RLS already refuses a group this account is not in, so the id list
       is what makes the query cheap, not what makes it safe. */
    async function myRoomIds() {
      const id = await uid(); if (!id) return [];
      const { data } = await sb.from('chat_members').select('room_id').eq('user_id', id);
      return [...new Set((data || []).map(m => m.room_id).filter(Boolean))];
    }
    const onFeed = (q, ids) => ids.length
      ? q.or('room_id.is.null,room_id.in.(' + ids.join(',') + ')')
      : q.is('room_id', null);

    async function listDiscussions(opts) {
      await ensureClient(); const id = await uid();
      const limit = opts?.limit || 40;
      let base = sb.from('discussions').select(DISC_COLS);
      let q = ((opts?.feed && !opts?.roomId)
        ? onFeed(base, await myRoomIds())
        : onWall(base, opts?.roomId))
        .order('created_at', { ascending: false }).limit(limit);
      if (opts?.before) q = q.lt('created_at', opts.before);          // "load older" paging
      const { data } = await q;
      return (data || []).map(r => ({ ...r, mine: r.user_id === id, hasQuestion: !!r.question_key }));
    }
    /** The heavy part of one thread, fetched only when a reader opens it. */
    async function getDiscussionQuestion(discId) {
      await ensureClient();
      const { data } = await sb.from('discussions').select('question,answer_text,rationale').eq('id', discId).single();
      return data || null;
    }
    async function deleteDiscussion(discId) { await ensureClient(); const id = await uid(); if (!id) return; await sb.from('discussions').delete().eq('id', discId).eq('user_id', id); }
    async function listDiscussionReplies(discId) {
      await ensureClient(); const id = await uid();
      const { data } = await sb.from('discussion_replies').select('*').eq('discussion_id', discId).order('created_at', { ascending: true });
      return (data || []).map(r => ({ ...r, mine: r.user_id === id }));
    }
    async function addDiscussionReply(discId, body, opts) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Not signed in.');
      const { data, error } = await sb.from('discussion_replies').insert({ discussion_id: discId, user_id: id, author_name: await discAuthorName(), body, parent_id: opts?.parentId || null, media: opts?.media || [] }).select().single();
      if (error) throw error;
      return { ...data, mine: true };
    }
    async function deleteDiscussionReply(discId, replyId) { await ensureClient(); const id = await uid(); if (!id) return; await sb.from('discussion_replies').delete().eq('id', replyId).eq('user_id', id); }

    /* User-designed study notes (tags + hooks) — RLS own-all */
    async function listUserNotes() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data } = await sb.from('user_notes').select('*').eq('user_id', id).order('updated_at', { ascending: false });
      return (data || []).map(r => ({ id: r.id, title: r.title, body: r.body, hook: r.hook, tags: r.tags || [], question_key: r.question_key, created: r.created_at, updated: r.updated_at }));
    }
    async function saveUserNote(note) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Not signed in.');
      const row = { user_id: id, title: note.title || '', body: note.body || '', hook: note.hook || '', tags: note.tags || [], question_key: note.questionKey || null, updated_at: new Date().toISOString() };
      if (note.id) { const { data, error } = await sb.from('user_notes').update(row).eq('id', note.id).eq('user_id', id).select().single(); if (error) throw error; return data; }
      const { data, error } = await sb.from('user_notes').insert(row).select().single(); if (error) throw error; return data;
    }
    async function deleteUserNote(noteId) { await ensureClient(); const id = await uid(); if (!id) return; await sb.from('user_notes').delete().eq('id', noteId).eq('user_id', id); }

    /* Tea-room platform settings (poll cadence, upload cap, switches). */
    async function getTeaConfig() {
      await ensureClient();
      const { data } = await sb.from('app_config').select('data').eq('id', 'tearoom').single();
      return data?.data || null;
    }
    async function saveTeaConfig(c) {
      await ensureClient();
      const { error } = await sb.from('app_config').upsert({ id: 'tearoom', data: c || {}, updated_at: new Date().toISOString() });
      if (error) throw new Error('Could not save: ' + error.message);
      return c;
    }

    /* Model price card (USD per 1M tokens), stored in app_config so every
       device and every invoice prices from the same table. */
    async function getModelPricing() {
      await ensureClient();
      const { data } = await sb.from('app_config').select('data').eq('id', 'model_pricing').single();
      return data?.data || null;
    }
    async function saveModelPricing(t) {
      await ensureClient();
      const { error } = await sb.from('app_config').upsert({ id: 'model_pricing', data: t || {}, updated_at: new Date().toISOString() });
      if (error) throw new Error('Could not save rates: ' + error.message);
      return t;
    }

    /* ---------- Tea room v2: media, reactions, threaded comments, chat ---------- */

    /** Upload a photo/screenshot/file to the public tearoom bucket. */
    async function uploadTeaFile(file) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Not signed in.');
      const safe = String(file.name || 'file').replace(/[^\w.\-]+/g, '_').slice(-60);
      const path = `${id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safe}`;
      const { error } = await sb.storage.from('tearoom').upload(path, file, { cacheControl: '3600', upsert: false });
      if (error) throw new Error('Upload failed: ' + error.message);
      const { data } = sb.storage.from('tearoom').getPublicUrl(path);
      return { url: data.publicUrl, path, name: file.name, type: file.type || '', size: file.size || 0 };
    }

    async function setReaction(postId, on, emoji) {
      await ensureClient(); const id = await uid(); if (!id) return;
      if (on) await sb.from('post_reactions').upsert({ post_id: postId, user_id: id, emoji: emoji || '👍' }, { onConflict: 'post_id,user_id' });
      else await sb.from('post_reactions').delete().eq('post_id', postId).eq('user_id', id);
    }
    async function myReactions(postIds) {
      await ensureClient(); const id = await uid(); if (!id || !postIds?.length) return {};
      const { data } = await sb.from('post_reactions').select('post_id,emoji').eq('user_id', id).in('post_id', postIds);
      const m = {}; (data || []).forEach(r => m[r.post_id] = r.emoji || '👍'); return m;
    }

    /* ---- chat ---- */
    async function listChatRooms() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data: mine } = await sb.from('chat_members').select('room_id,last_read_at').eq('user_id', id);
      const ids = (mine || []).map(m => m.room_id);
      if (!ids.length) return [];
      const readAt = {}; (mine || []).forEach(m => readAt[m.room_id] = m.last_read_at);
      const [{ data: rooms }, { data: members }] = await Promise.all([
        sb.from('chat_rooms').select('*').in('id', ids).order('last_message_at', { ascending: false }),
        sb.from('chat_members').select('room_id,user_id,display_name').in('room_id', ids)
      ]);
      const byRoom = {}; (members || []).forEach(m => (byRoom[m.room_id] || (byRoom[m.room_id] = [])).push(m));
      return (rooms || []).map(r => ({ ...r, members: byRoom[r.id] || [], lastReadAt: readAt[r.id], mine: r.created_by === id }));
    }
    async function createChatRoom({ title, kind, memberIds, myName }) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Not signed in.');
      const { data: room, error } = await sb.from('chat_rooms')
        .insert({ kind: kind || 'group', title: title || null, created_by: id }).select().single();
      if (error) throw new Error('Could not create the room: ' + error.message);
      // Own membership FIRST: the policies that let you add other people check
      // membership (or creatorship) of the room, and a multi-row insert cannot
      // see its own earlier rows.
      /* THE MAKER IS THE ADMIN. A group whose creator is an ordinary member
         is a group nobody can add to — the insert policy asks for an admin,
         and there would not be one. */
      const { error: meErr } = await sb.from('chat_members')
        .insert({ room_id: room.id, user_id: id, display_name: myName || null, role: 'admin' });
      if (meErr) throw new Error('Could not join the room: ' + meErr.message);
      const others = (memberIds || []).filter(u => u && u !== id).map(u => ({ room_id: room.id, user_id: u, role: 'member' }));
      if (others.length) {
        const { error: oErr } = await sb.from('chat_members').insert(others);
        if (oErr) throw new Error('Room made, but adding members failed: ' + oErr.message);
      }
      return room;
    }
    /* ---------- WHO IS IN THE GROUP, AND WHO RUNS IT ---------- */
    async function listRoomMembers(roomId) {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data, error } = await sb.from('chat_members')
        .select('user_id,display_name,role,joined_at').eq('room_id', roomId)
        .order('role', { ascending: true }).order('joined_at', { ascending: true });
      if (error) throw error;
      /* The membership row carries the name it was added under; the
         directory has the current one and the user number people read out
         to each other. */
      let dir = {};
      try {
        const { data: d } = await sb.from('user_directory').select('id,name,user_no')
          .in('id', (data || []).map(m => m.user_id));
        (d || []).forEach(p => dir[p.id] = p);
      } catch { /* the display name still stands on its own */ }
      return (data || []).map(m => ({
        id: m.user_id, name: dir[m.user_id]?.name || m.display_name || 'Member',
        userNo: dir[m.user_id]?.user_no || '', role: m.role || 'member',
        joinedAt: m.joined_at, me: m.user_id === id
      }));
    }
    async function addRoomMembers(roomId, userIds) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Not signed in.');
      const rows = (userIds || []).filter(Boolean).map(u => ({ room_id: roomId, user_id: u, role: 'member' }));
      if (!rows.length) return [];
      /* upsert, because adding somebody who is already in is not an error
         worth showing anybody — it is the same end state. */
      const { error } = await sb.from('chat_members').upsert(rows, { onConflict: 'room_id,user_id', ignoreDuplicates: true });
      if (error) throw new Error(/row-level security/i.test(error.message)
        ? 'Only a group admin can add members.' : error.message);
      return listRoomMembers(roomId);
    }
    async function removeRoomMember(roomId, userId) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Not signed in.');
      const { error } = await sb.from('chat_members').delete().eq('room_id', roomId).eq('user_id', userId);
      if (error) throw new Error(/row-level security/i.test(error.message)
        ? 'Only a group admin can remove members.' : error.message);
      return true;
    }
    async function setRoomMemberRole(roomId, userId, role) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Not signed in.');
      const { error } = await sb.from('chat_members')
        .update({ role: role === 'admin' ? 'admin' : 'member' }).eq('room_id', roomId).eq('user_id', userId);
      /* The trigger's own words are better than anything generic here. */
      if (error) throw new Error(error.message || 'Could not change that role.');
      return true;
    }
    async function renameRoom(roomId, title) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Not signed in.');
      const { error } = await sb.from('chat_rooms').update({ title: String(title || '').trim() || null }).eq('id', roomId);
      if (error) throw new Error(/row-level security/i.test(error.message)
        ? 'Only a group admin can rename the group.' : error.message);
      return true;
    }
    /* LEAVING IS REFUSED HERE FIRST, not because the browser is the rule —
       the database repairs this either way by handing the group to the
       next member — but because having it quietly change hands is a worse
       surprise than being told to pick somebody. */
    async function leaveRoom(roomId) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Not signed in.');
      const mem = await listRoomMembers(roomId);
      const me = mem.find(m => m.id === id);
      if (me?.role === 'admin' && mem.length > 1 && !mem.some(m => m.id !== id && m.role === 'admin'))
        throw new Error('You are the only admin — make somebody else an admin before you leave.');
      const { error } = await sb.from('chat_members').delete().eq('room_id', roomId).eq('user_id', id);
      if (error) throw error;
      return true;
    }
    async function listChatMessages(roomId, sinceIso) {
      await ensureClient();
      let q = sb.from('chat_messages').select('*').eq('room_id', roomId).order('created_at', { ascending: false }).limit(60);
      if (sinceIso) q = q.gt('created_at', sinceIso);
      const { data } = await q;
      const id = await uid();
      return (data || []).reverse().map(m => ({ ...m, mine: m.user_id === id }));
    }
    async function sendChatMessage(roomId, body, media) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Not signed in.');
      const { data, error } = await sb.from('chat_messages')
        .insert({ room_id: roomId, user_id: id, author_name: await discAuthorName(), body: body || '', media: media || [] })
        .select().single();
      if (error) throw error;
      return { ...data, mine: true };
    }
    async function markRoomRead(roomId) {
      await ensureClient(); const id = await uid(); if (!id) return;
      await sb.from('chat_members').update({ last_read_at: new Date().toISOString() }).eq('room_id', roomId).eq('user_id', id);
    }
    /** One cheap poll for the chat badge: newest message time per room. */
    async function pollChat(sinceIso) {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data: mine } = await sb.from('chat_members').select('room_id').eq('user_id', id);
      const ids = (mine || []).map(m => m.room_id);
      if (!ids.length) return [];
      const { data } = await sb.from('chat_messages')
        .select('id,room_id,user_id,author_name,body,created_at')
        .in('room_id', ids).gt('created_at', sinceIso || new Date(Date.now() - 60000).toISOString())
        .order('created_at', { ascending: true }).limit(120);
      return (data || []).map(m => ({ ...m, mine: m.user_id === id }));
    }
    /** Everyone who could be added to a room, with their avatar. */
    /* ---------- A PAPER THE GROUP SITS TOGETHER ----------
       The plan lives in its own table so a POLICY can compare the clock to
       the start time. Asking early does not return an empty list to be
       filtered — the rows never leave the database. */
    async function createGroupPaper({ roomId, title, startsAt, minutes, qkeys }) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Sign in first.');
      const { data, error } = await sb.from('group_papers')
        .insert({ room_id: roomId, title: String(title || 'Group paper'), created_by: id,
          starts_at: new Date(startsAt).toISOString(), minutes: Number(minutes) || 60 })
        .select().single();
      if (error) throw new Error(error.message || 'Could not set that paper.');
      const { error: e2 } = await sb.from('group_paper_plan')
        .insert({ paper_id: data.id, qkeys: (qkeys || []).slice() });
      if (e2) throw new Error(e2.message || 'Could not save the questions.');
      return data;
    }
    async function listGroupPapers(roomId) {
      await ensureClient();
      const { data } = await sb.from('group_papers').select('*')
        .eq('room_id', roomId).order('starts_at', { ascending: false });
      return data || [];
    }
    async function getGroupPaperPlan(paperId) {
      await ensureClient();
      const { data, error } = await sb.from('group_paper_plan')
        .select('qkeys').eq('paper_id', paperId).maybeSingle();
      if (error) throw new Error(error.message || 'Could not open that paper.');
      /* No row means the policy refused it, which at this point means the
         paper has not started. Saying so is kinder than an empty paper. */
      if (!data) throw new Error('That paper has not started yet.');
      return data.qkeys || [];
    }
    async function saveGroupAttempt(paperId, row) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Sign in first.');
      const { data, error } = await sb.from('group_paper_attempts')
        .insert({ paper_id: paperId, user_id: id, score: row.score || 0, total: row.total || 0,
          percent: row.percent || 0, detail: row.detail || [] })
        .select().single();
      if (error) {
        if (/duplicate key/i.test(error.message || '')) throw new Error('You have already sat this paper.');
        throw new Error(error.message || 'Could not save your paper.');
      }
      return data;
    }
    async function listGroupAttempts(paperId) {
      await ensureClient();
      const { data } = await sb.from('group_paper_attempts')
        .select('paper_id,user_id,score,total,percent,submitted_at').eq('paper_id', paperId);
      let cards = {};
      try { cards = await listMemberCards(); } catch {}
      return (data || []).map(a => ({ ...a, name: cards[a.user_id]?.name || 'A member' }))
        .sort((x, y) => y.percent - x.percent);
    }

    /* ANOTHER MEMBER IS A CARD, NOT A ROW (v146). These read `profiles`
       directly, which "profiles card read" allowed for every column of
       every member — email included — to anybody signed in; the email
       was used here only as a fallback name. user_directory is the view
       that exposes id, number, name and avatar and nothing else, and it
       is all a chat list or a face on the wall needs. */
    const cardName = p => p.name || (p.user_no ? 'Member ' + p.user_no : 'A member');
    /* Who wrote a flag or a proposal: the name from the directory for any
       editor; the email only where the database already shows it to the
       reader — an admin, through "profiles dev read". An editor sees a
       name and a number, which is all a correction needs. */
    async function whoIs() {
      const who = {};
      const { data: cards } = await sb.from('user_directory').select('id,name,user_no');
      (cards || []).forEach(p => who[p.id] = { name: cardName(p) });
      const { data: rows } = await sb.from('profiles').select('id,email');
      (rows || []).forEach(p => { if (who[p.id]) who[p.id].email = p.email; else who[p.id] = { name: '', email: p.email }; });
      return who;
    }
    async function listChatPeople() {
      await ensureClient(); const id = await uid();
      const { data } = await sb.from('user_directory').select('id,name,avatar_url,user_no').neq('id', id).limit(200);
      return (data || []).map(p => ({ id: p.id, name: cardName(p),
        userNo: p.user_no || '', avatar: p.avatar_url || '' }));
    }
    /* Searched through user_directory, which is the view that exposes id,
       number and name and nothing else — the right amount to know about
       somebody you are about to add to a group. */
    async function searchPeople(q) {
      await ensureClient(); const id = await uid();
      const term = String(q || '').trim();
      if (term.length < 2) return [];
      const digits = term.replace(/^0+/, '');
      const { data } = await sb.from('user_directory')
        .select('id,user_no,name')
        .or(`name.ilike.%${term.replace(/[%,()]/g, '')}%,user_no.ilike.${digits.replace(/[%,()]/g, '')}%`)
        .limit(20);
      return (data || []).filter(p => p.id !== id)
        .map(p => ({ id: p.id, name: p.name || p.user_no, userNo: p.user_no || '', avatar: '' }));
    }
    /** Name + avatar for everyone, so the wall and chat can show faces. */
    async function listMemberCards() {
      await ensureClient();
      const { data } = await sb.from('user_directory').select('id,name,avatar_url,user_no').limit(300);
      const m = {};
      (data || []).forEach(p => m[p.id] = { name: cardName(p), avatar: p.avatar_url || '' });
      return m;
    }

    /* ---- profile picture ---- */
    async function uploadAvatar(file) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Not signed in.');
      const ext = (file.name || '').split('.').pop().replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'jpg';
      const path = `${id}/avatar-${Date.now()}.${ext}`;
      const { error } = await sb.storage.from('avatars').upload(path, file, { upsert: true, cacheControl: '3600' });
      if (error) throw new Error('Upload failed: ' + error.message);
      const { data } = sb.storage.from('avatars').getPublicUrl(path);
      await sb.from('profiles').update({ avatar_url: data.publicUrl }).eq('id', id);
      return data.publicUrl;
    }

    /* ---- cross-device notification state ----
       Seen marks live on the profile row, so reading on one device clears the
       badge on every other. */
    async function getNotifSeen() {
      await ensureClient(); const id = await uid(); if (!id) return {};
      const { data } = await sb.from('profiles').select('notif_seen').eq('id', id).single();
      return data?.notif_seen || {};
    }
    async function setNotifSeen(patch) {
      await ensureClient(); const id = await uid(); if (!id) return;
      const cur = await getNotifSeen();
      await sb.from('profiles').update({ notif_seen: { ...cur, ...patch } }).eq('id', id);
    }

    /* AI feature registry (app_config), shared pools, question tags */
    async function getAiFeatures() {
      await ensureClient();
      const { data } = await sb.from('app_config').select('data').eq('id', 'ai_features').single();
      return data?.data || {};
    }
    async function saveAiFeatures(cfgData) {
      await ensureClient();
      await sb.from('app_config').upsert({ id: 'ai_features', data: cfgData, updated_at: new Date().toISOString() });
      return cfgData;
    }
    async function listSharedUsage() {
      await ensureClient();
      const rows = await pageAll(() => sb.from('ai_shared_usage')
        .select('feature, day, provider, model, calls, input_tokens, output_tokens')
        .order('feature').order('day').order('provider').order('model'));
      return rows.map(r => ({ feature: r.feature, day: r.day, provider: r.provider, model: r.model,
        calls: r.calls || 0, inputTokens: r.input_tokens || 0, outputTokens: r.output_tokens || 0 }));
    }
    async function saveQuestionTags(rows) {
      await ensureClient(); if (!rows?.length) return;
      const { error } = await sb.from('question_tags').upsert(rows.map(r => ({
        question_key: r.questionKey, topic: r.topic || '', category: r.category || '',
        guideline: r.guideline || '', tags: r.tags || [], difficulty_est: r.difficulty ?? null,
        tagged_by: r.taggedBy || '', updated_at: new Date().toISOString()
      })));
      if (error) throw new Error('Could not save tags: ' + error.message);
    }
    async function listQuestionTags() {
      await ensureClient();
      const rows = await pageAll(() => sb.from('question_tags')
        .select('question_key, topic, category, guideline, tags, difficulty_est').order('question_key'));
      return rows.map(r => ({ questionKey: r.question_key, topic: r.topic, category: r.category,
        guideline: r.guideline, tags: r.tags || [], difficulty: r.difficulty_est }));
    }

    /* registration control + user approval status (dev-only writes: the
       protect trigger reverts non-dev changes to profiles.status) */
    async function getRegistrationOpen() {
      await ensureClient();
      const { data } = await sb.from('app_config').select('data').eq('id', 'registration').single();
      return data?.data?.open !== false;
    }
    async function setRegistrationOpen(open) {
      await ensureClient();
      await sb.from('app_config').upsert({ id: 'registration', data: { open: !!open }, updated_at: new Date().toISOString() });
    }
    /* ---- tracks & enrolments ---- */
    async function listTracks() {
      await ensureClient();
      const cols = 'id,name,short,stage,speciality,subjects,sort,is_live,is_free,positions';
      let { data, error } = await sb.from('tracks').select(cols + ',price_lkr,billing_period').order('sort');
      /* The price columns arrive with schema section 42. Until it has been
         run, asking for them fails the whole read — and with it every
         course in the app — so the fallback asks for what was there before.
         Prices are the only thing it can lose. */
      if (error) ({ data, error } = await sb.from('tracks').select(cols).order('sort'));
      if (error) throw new Error(error.message || 'Could not read the courses.');
      return (data || []).map(r => ({ id: r.id, name: r.name, short: r.short, stage: r.stage,
        speciality: r.speciality, subjects: r.subjects || [], sort: r.sort || 0,
        isLive: !!r.is_live, isFree: !!r.is_free, positions: r.positions || [],
        priceLkr: r.price_lkr == null ? null : Number(r.price_lkr), billingPeriod: r.billing_period || 'month' }));
    }
    async function saveTrack(t) {
      await ensureClient();
      const row = { id: t.id, name: t.name, short: t.short, stage: t.stage,
        speciality: t.speciality || null, subjects: t.subjects || [], sort: t.sort || 0,
        is_live: !!t.isLive, is_free: !!t.isFree, positions: t.positions || [] };
      /* Only when given, so a course saved from a screen that knows nothing
         of prices does not wipe one — and so saving works before section 42. */
      if (t.priceLkr !== undefined) row.price_lkr = t.priceLkr == null || t.priceLkr === '' ? null : Number(t.priceLkr);
      if (t.billingPeriod !== undefined) row.billing_period = t.billingPeriod === 'year' ? 'year' : 'month';
      const { error } = await sb.from('tracks').upsert(row);
      if (error) throw new Error(error.message || 'Could not save the course.');
      return t;
    }
    async function myEnrolments() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data } = await sb.from('enrolments')
        .select('track_id,is_primary,status,valid_until').eq('user_id', id);
      return (data || []).map(r => ({ trackId: r.track_id, isPrimary: !!r.is_primary,
        status: r.status, validUntil: r.valid_until }));
    }
    /** Enrol yourself. TRIAL only — the database refuses anything else. */
    async function enrol(trackId) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Sign in first.');
      const { error } = await sb.from('enrolments')
        .insert({ user_id: id, track_id: trackId, status: 'trial' });
      if (error && !/duplicate key/i.test(error.message || '')) {
        throw new Error(error.message || 'That course is not open yet.');
      }
      return myEnrolments();
    }
    async function setPrimaryTrack(trackId) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Sign in first.');
      const mine = await myEnrolments();
      if (!mine.some(e => e.trackId === trackId)) await enrol(trackId);
      /* Clear then set: the unique index allows exactly one primary, so
         the old one has to go first or the write is rejected. */
      await sb.from('enrolments').update({ is_primary: false }).eq('user_id', id).eq('is_primary', true);
      const { error } = await sb.from('enrolments')
        .update({ is_primary: true }).eq('user_id', id).eq('track_id', trackId);
      if (error) throw new Error(error.message || 'Could not change the course.');
      return myEnrolments();
    }
    /** Grant or withdraw paid access. Admin only — the database agrees. */
    async function grantEnrolment(userId, trackId, status, validUntil) {
      await ensureClient();
      if (!['trial', 'active', 'lapsed'].includes(status)) throw new Error('Unknown status.');
      const { error } = await sb.from('enrolments').upsert({
        user_id: userId, track_id: trackId, status, valid_until: validUntil || null
      }, { onConflict: 'user_id,track_id' });
      if (error) throw new Error(error.message || 'Could not grant the course.');
      return status;
    }
    async function canReadTracks(list) {
      await ensureClient();
      const { data, error } = await sb.rpc('can_read_tracks', { t: list || [] });
      if (error) return false;
      return !!data;
    }

    /* ---------- CONTENT FILED NOWHERE ----------
       The loud half of v115's fail-closed choice: an editor can find every
       row that no candidate can see, and file it in one action. Editors
       read everything (can_read_tracks returns true for is_editor), so
       these selects reach the rows a candidate's would not.

       The title comes out of `meta` and the id out of the column, so a
       listing of two hundred strays does not ship two hundred stations. */
    const TAGGED = [
      { table: 'papers', label: 'Paper', title: 'meta->>title' },
      { table: 'osce_stations', label: 'OSCE station', title: 'meta->>topic' },
      { table: 'flashcard_decks', label: 'Flashcard deck', title: 'meta->>title' },
      { table: 'essay_papers', label: 'Essay paper', title: 'meta->>title' },
      { table: 'cpd_volumes', label: 'CPD volume', title: 'meta->>title' },
      { table: 'case_files', label: 'Case', title: 'meta->>title' }
    ];
    async function listUntagged() {
      await ensureClient();
      const out = [];
      for (const t of TAGGED) {
        try {
          const { data, error } = await sb.from(t.table)
            .select('id,title:' + t.title).eq('tracks', '{}').order('id').limit(500);
          if (error) continue;   // a table this deployment has not created yet
          (data || []).forEach(r => out.push({ table: t.table, label: t.label,
            id: r.id, title: String(r.title || r.id) }));
        } catch { /* one missing table must not hide the others */ }
      }
      return out;
    }
    /** File content under a course. `ids` null/empty = every untagged row in that table. */
    const EDITIONED = ['papers', 'osce_stations'];
    async function setEdition(table, ids, edition) {
      await ensureClient();
      if (!EDITIONED.includes(table)) throw new Error('That bank has no editions.');
      if (!(ids || []).length) return 0;
      const { data, error } = await sb.from(table)
        .update({ edition: Math.max(1, Number(edition) || 1) }).in('id', ids).select('id');
      if (error) throw new Error(/row-level security|Only an editor/i.test(error.message || '')
        ? "Only an editor can change a paper's edition." : error.message);
      return (data || []).length;
    }
    async function setArchived(table, ids, archived) {
      await ensureClient();
      if (!EDITIONED.includes(table)) throw new Error('That bank cannot be archived.');
      if (!(ids || []).length) return 0;
      const { data, error } = await sb.from(table)
        .update({ archived_at: archived ? new Date().toISOString() : null }).in('id', ids).select('id');
      if (error) throw new Error(/row-level security|Only an editor/i.test(error.message || '')
        ? 'Only an editor can archive content.' : error.message);
      return (data || []).length;
    }

    /* ---------- SPONSORED PRE-ROLL (v139) ----------
       Every rule below is ALSO a policy in section 39: this code is the
       convenient path, not the enforcement. The read returns only live,
       approved, in-date campaigns because the policy returns only those;
       the impression is deduped by a unique index, not by this function
       checking first. */
    const adCard = c => ({ id: c.id, sponsor: c.sponsor, title: c.title,
      mediaUrl: c.media_url, posterUrl: c.poster_url, durationS: c.duration_s,
      tracks: c.tracks || [] });

    async function myPlan() {
      await ensureClient(); const id = await uid(); if (!id) return 'free';
      /* Paying for a course is being on a paid plan. Derived from the
         subscription rather than written to profiles.plan by the payment
         notification — a stored 'paid' would outlive the subscription. */
      if (await hasLiveSubscription(id)) return 'paid';
      const { data } = await sb.from('profiles').select('plan').eq('id', id).maybeSingle();
      return (data && data.plan) || 'free';
    }
    /* ---- subscriptions (v149) ----
       Starting and cancelling go through /api/pay, which holds the merchant
       secret and writes with the service key. The browser only ever READS
       a subscription — schema section 42 gives it no way to write one. */
    async function payCall(body) {
      const token = await getAccessToken();
      if (!token) throw new Error('Please sign in again.');
      let res;
      try {
        res = await fetch('/api/pay', { method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify(body) });
      } catch { throw new Error('Could not reach the payment service. Check your connection.'); }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'The payment service refused (' + res.status + ').');
      return j;
    }
    /** Returns { action, fields } — the form the page posts to PayHere. */
    async function startSubscription(trackId, customer) {
      await ensureClient();
      return payCall({ action: 'start', trackId, customer });
    }
    const subRow = r => ({ id: r.id, trackId: r.track_id, orderId: r.order_id, mode: r.mode,
      amountLkr: Number(r.amount_lkr), period: r.period, status: r.status,
      currentPeriodEnd: r.current_period_end, cancelRequestedAt: r.cancel_requested_at,
      cancelledAt: r.cancelled_at, createdAt: r.created_at, userId: r.user_id,
      gatewaySubscriptionId: r.gateway_subscription_id || null });
    async function mySubscriptions() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data, error } = await sb.from('subscriptions').select('*')
        .eq('user_id', id).order('created_at', { ascending: false });
      if (error) return [];
      return (data || []).map(subRow);
    }
    async function cancelSubscription(id) {
      await ensureClient();
      return payCall({ action: 'cancel', id });
    }
    async function listSubscriptions() {
      await ensureClient();
      const { data, error } = await sb.from('subscriptions').select('*')
        .order('created_at', { ascending: false }).limit(500);
      if (error) throw new Error(error.message || 'Could not read subscriptions.');
      const rows = (data || []).map(subRow);
      const ids = [...new Set(rows.map(r => r.userId))];
      const who = {};
      if (ids.length) {
        /* An admin's read, under "profiles dev read" — the one path to an
           email (v146) — and only for the people in this list. The email is
           what PayHere's portal is searched by when a cancel is finished
           by hand; the number is what the rest of the app calls a member. */
        const { data: ps } = await sb.from('profiles').select('id,user_no,name,email').in('id', ids);
        (ps || []).forEach(p => { who[p.id] = p; });
      }
      return rows.map(r => Object.assign(r, { name: who[r.userId]?.name || '', email: who[r.userId]?.email || '',
        userNo: who[r.userId]?.user_no || '' }));
    }
    /** After cancelling by hand in the PayHere portal: record it here. */
    async function markSubscriptionCancelled(id) {
      await ensureClient();
      const now = new Date().toISOString();
      const { error } = await sb.from('subscriptions')
        .update({ status: 'cancelled', cancelled_at: now, updated_at: now }).eq('id', id);
      if (error) throw new Error(error.message || 'Could not record the cancellation.');
      return true;
    }
    async function setPlan(userId, plan) {
      await ensureClient();
      const { error } = await sb.from('profiles')
        .update({ plan: plan === 'paid' ? 'paid' : 'free' }).eq('id', userId);
      if (error) throw new Error(error.message || 'Could not change the plan.');
      return plan;
    }
    async function liveAds() {
      await ensureClient();
      /* No status filter here on purpose: the POLICY decides what is
         servable, so a campaign that slips through would be a hole in
         the database, not in this line. The filter is belt and braces. */
      const { data, error } = await sb.from('ad_campaigns')
        .select('id,sponsor,title,media_url,poster_url,duration_s,tracks')
        .eq('status', 'live').not('approved_at', 'is', null).limit(20);
      if (error) return [];
      return (data || []).map(adCard);
    }
    async function listCampaigns() {
      await ensureClient();
      const { data, error } = await sb.from('ad_campaigns').select('*')
        .order('created_at', { ascending: false }).limit(200);
      if (error) throw new Error(/row-level security/i.test(error.message || '')
        ? 'Only an editor may manage campaigns.' : error.message);
      return data || [];
    }
    async function saveCampaign(c) {
      await ensureClient(); const id = await uid();
      const row = { sponsor: c.sponsor || '', title: c.title || '',
        media_url: c.mediaUrl || null, poster_url: c.posterUrl || null,
        duration_s: Number(c.durationS) || 5,
        starts_on: c.startsOn || null, ends_on: c.endsOn || null,
        tracks: c.tracks || [], notes: c.notes || null };
      if (c.id) {
        /* The approval is dropped by the trigger, not here — the rule
           lives next to the data it protects. */
        const { data, error } = await sb.from('ad_campaigns').update(row).eq('id', c.id).select().single();
        if (error) throw new Error(error.message); return data;
      }
      const { data, error } = await sb.from('ad_campaigns')
        .insert({ ...row, status: 'draft', created_by: id }).select().single();
      if (error) throw new Error(/row-level security/i.test(error.message || '')
        ? 'Only an editor may manage campaigns.' : error.message);
      return data;
    }
    async function approveCampaign(cid) {
      await ensureClient(); const id = await uid();
      const { data, error } = await sb.from('ad_campaigns')
        .update({ approved_at: new Date().toISOString(), approved_by: id, status: 'approved' })
        .eq('id', cid).select().single();
      if (error) throw new Error(/Only an editor|row-level security/i.test(error.message || '')
        ? 'Only an editor can approve a campaign.' : error.message);
      return data;
    }
    async function setCampaignStatus(cid, status) {
      await ensureClient();
      if (status === 'live') {
        const { data: c } = await sb.from('ad_campaigns').select('approved_at').eq('id', cid).single();
        if (!c || !c.approved_at) throw new Error('Approve the creative before it goes live.');
      }
      const { data, error } = await sb.from('ad_campaigns').update({ status }).eq('id', cid).select().single();
      if (error) throw new Error(error.message);
      return data;
    }
    async function recordImpression(campaignId, watchedMs, completed) {
      await ensureClient(); const id = await uid(); if (!id) return false;
      /* THE DUPLICATE IS EXPECTED, not exceptional: the same candidate
         opening the app twice in a day hits the unique index every
         time, and that is the index doing its job. Swallow 23505 and
         let anything else be quiet too — a sponsor's tally is never
         worth an error in front of a candidate. */
      const { error } = await sb.from('ad_impressions').insert({
        campaign_id: campaignId, user_id: id,
        watched_ms: Math.round(Number(watchedMs) || 0), completed: !!completed });
      return !error;
    }
    async function adReport(fromDay, toDay) {
      await ensureClient();
      const { data: camps, error: e1 } = await sb.from('ad_campaigns')
        .select('id,sponsor,title,status,approved_by,approved_at').limit(200);
      if (e1) throw new Error(/row-level security/i.test(e1.message || '')
        ? 'Only an editor may read the report.' : e1.message);
      let q = sb.from('ad_impressions').select('campaign_id,user_id,day,completed').limit(50000);
      if (fromDay) q = q.gte('day', fromDay);
      if (toDay) q = q.lte('day', toDay);
      const { data: imps } = await q;
      return (camps || []).map(c => {
        const mine = (imps || []).filter(r => r.campaign_id === c.id);
        return { id: c.id, sponsor: c.sponsor, title: c.title, status: c.status,
          approvedBy: c.approved_by || null, approvedAt: c.approved_at || null,
          impressions: mine.length,
          people: new Set(mine.map(r => r.user_id)).size,
          completed: mine.filter(r => r.completed).length,
          byDay: Object.entries(mine.reduce((m, r) => (m[r.day] = (m[r.day] || 0) + 1, m), {}))
            .sort((a, b) => a[0].localeCompare(b[0])).map(([day, n]) => ({ day, n })) };
      });
    }

    /* ---------- AD SETTINGS (v140) ----------
       app_config is public-read and developer-write, which is exactly
       the shape wanted: the player reads these on every open and only
       an editor can change them. */
    async function getAdSettings() {
      await ensureClient();
      const base = { enabled: true, frequency: 'session', includePaid: false, includeStaff: false };
      try {
        const { data } = await sb.from('app_config').select('data').eq('id', 'ads').maybeSingle();
        return Object.assign(base, (data && data.data) || {});
      } catch { return base; }
    }
    async function saveAdSettings(cfg) {
      await ensureClient();
      const cur = await getAdSettings();
      const next = Object.assign({}, cur, cfg || {});
      next.enabled = !!next.enabled;
      next.includePaid = !!next.includePaid;
      next.includeStaff = !!next.includeStaff;
      if (!['session', 'always', 'day'].includes(next.frequency)) next.frequency = 'session';
      const { error } = await sb.from('app_config').upsert({ id: 'ads', data: next });
      if (error) throw new Error(/row-level security/i.test(error.message || '')
        ? 'Only an editor may change ad settings.' : error.message);
      return next;
    }
    async function clearMyImpressionsToday() {
      await ensureClient(); const id = await uid(); if (!id) return 0;
      const day = new Date().toISOString().slice(0, 10);
      /* The policy allows exactly this and nothing wider: own rows,
         editor only. A failure here means the policy is doing its job. */
      const { data, error } = await sb.from('ad_impressions').delete()
        .eq('user_id', id).eq('day', day).select('id');
      if (error) throw new Error('Only an editor may clear their own impressions.');
      return (data || []).length;
    }

    async function fileUnder(table, ids, trackIds, subject) {
      await ensureClient();
      if (!TAGGED.some(x => x.table === table)) throw new Error('Unknown content table: ' + table);
      const tracks = (trackIds || []).filter(Boolean);
      if (!tracks.length) throw new Error('Choose at least one course to file it under.');
      const patch = { tracks };
      if (subject) patch.subject = subject;
      let q = sb.from(table).update(patch);
      q = (ids && ids.length) ? q.in('id', ids) : q.eq('tracks', '{}');
      const { data, error } = await q.select('id');
      if (error) throw new Error(error.message || 'Could not file that content.');
      return (data || []).length;
    }

    /* ---------- REVIEW BEFORE ANYBODY SITS IT ----------
       The status is a column with a trigger behind it: a non-editor's
       update cannot move it, whatever the client sends. Nothing writes it
       on publish — the column default marks a new row 'draft', and an
       upsert that does not name the column leaves it alone on update. */
    const REVIEWABLE = [
      /* `topic` joined in v137 for the re-make backlog — see the local
         list for why a projection that drops it breaks the IN FLIGHT
         state silently. */
      /* Every kind counted: a paper of pure T/F used to read "0 questions". */
      { table: 'papers', label: 'Paper', title: 'meta->>title', count: 'meta->sba', more: ',emq:meta->emq,tf:meta->tf',
        topic: 'meta->>topicId' },
      { table: 'osce_stations', label: 'OSCE station', title: 'meta->>topic', count: 'meta->q_count',
        topic: 'topic' }
    ];

    async function listForReview() {
      await ensureClient();
      const out = [];
      for (const t of REVIEWABLE) {
        try {
          const { data, error } = await sb.from(t.table)
            .select(`id,title:${t.title},status:review_status,tracks,subject,n:${t.count}${t.more || ''},topicId:${t.topic},edition`)
            .neq('review_status', 'published').order('id').limit(500);
          if (error) continue;
          (data || []).forEach(r => out.push({ table: t.table, label: t.label, id: r.id,
            title: String(r.title || r.id), status: r.status, tracks: r.tracks || [], subject: r.subject || null,
            topicId: String(r.topicId || ''), edition: Number(r.edition) || 1,
            questionCount: numOr0(r.n) + numOr0(r.emq) + numOr0(r.tf) }));
        } catch { /* one missing table must not hide the others */ }
      }
      return out;
    }

    /* ---------- THE RECORD BEHIND A CARD (v156) ----------
       Read when the developer opens it, never with the bank: six reads for
       one paper is nothing, and six per card would be the egress bill.
       `updated_at` on papers is only ever set by its default, so it is the
       day the row was added; nothing has written it since. */
    async function contentRecord(table, id) {
      await ensureClient();
      const osce = table === 'osce_stations';
      if (!osce && table !== 'papers') throw new Error('Unknown content table: ' + table);
      const { data: r, error } = await sb.from(table).select(
        'id,review_status,reviewed_by,reviewed_at,edition,archived_at,tracks,subject,'
        + (osce ? 'added:created_at,title:meta->>topic'
          : 'added:updated_at,title:meta->>title,source:meta->>source,driveKey:meta->>driveKey,'
            + 'categoryId:meta->>categoryId,sectionId:meta->>sectionId,topicId:meta->>topicId'))
        .eq('id', id).maybeSingle();
      if (error) throw new Error(error.message || 'Could not read that record.');
      if (!r) return null;
      const keys = id.replace(/[\\%_]/g, c => '\\' + c) + ':%';
      const quiet = q => Promise.resolve(q).catch(() => ({ data: null }));
      const [who, seen, stats, theirs, ours, log] = await Promise.all([
        whoIs().catch(() => ({})),
        quiet(sb.from('question_reviews').select('reviewed_by').eq('set_table', table).eq('set_id', id).limit(1000)),
        quiet(sb.from('question_stats').select('attempts').like('question_key', keys).limit(1000)),
        quiet(sb.from('user_question_edits').select('question_key').eq('flagged', true).not('resolved', 'is', true).like('question_key', keys).limit(1000)),
        quiet(sb.from('question_edits').select('question_key').eq('flagged', true).like('question_key', keys).limit(1000)),
        quiet(sb.from('content_log').select('at,actor,action,detail').eq('set_table', table).eq('set_id', id)
          .order('at', { ascending: false }).limit(40))
      ]);
      const nameOf = u => u ? (who[u]?.name || 'A former member') : '';
      const by = {}; (seen.data || []).forEach(x => { by[x.reviewed_by] = (by[x.reviewed_by] || 0) + 1; });
      return { id, table, title: r.title || id, status: r.review_status, added: r.added || null,
        reviewedAt: r.reviewed_at || null, reviewedBy: nameOf(r.reviewed_by),
        edition: Number(r.edition) || 1, archivedAt: r.archived_at || null,
        tracks: r.tracks || [], subject: r.subject || null, source: r.source || '', driveKey: r.driveKey || '',
        categoryId: r.categoryId || '', sectionId: r.sectionId || '', topicId: r.topicId || '',
        readers: Object.keys(by).map(u => ({ name: nameOf(u), n: by[u] })).sort((a, b) => b.n - a.n),
        answers: (stats.data || []).reduce((n, x) => n + (Number(x.attempts) || 0), 0),
        flags: new Set([...(theirs.data || []), ...(ours.data || [])].map(x => x.question_key)).size,
        /* null, not []: the history table arrives with schema section 43,
           and "nothing recorded" is a different thing from "nothing happened". */
        history: log.data ? log.data.map(x => ({ at: x.at, who: nameOf(x.actor), action: x.action, detail: x.detail || {} })) : null };
    }
    async function withdrawSet(table, id) {
      await ensureClient();
      if (!REVIEWABLE.some(x => x.table === table)) throw new Error('Unknown content table: ' + table);
      const { data, error } = await sb.from(table).update({ review_status: 'draft' }).eq('id', id).select('id,review_status');
      if (error) throw new Error(error.message || 'Could not unpublish that set.');
      /* The trigger ignores a status change from anybody who may not make
         one, without an error, so the answer is read rather than assumed. */
      if (!(data || []).length || data[0].review_status !== 'draft') throw new Error('The database did not allow that.');
      return id;
    }
    async function refilePaper(id, place) {
      await ensureClient();
      const { data, error } = await sb.from('papers').select('meta').eq('id', id).single();
      if (error) throw new Error(error.message || 'Could not read that paper.');
      const meta = Object.assign({}, data.meta, { categoryId: place.categoryId, sectionId: place.sectionId, topicId: place.topicId });
      const { data: done, error: e2 } = await sb.from('papers').update({ meta }).eq('id', id).select('id');
      if (e2 || !(done || []).length) throw new Error((e2 && e2.message) || 'The database did not allow that.');
      return id;
    }

    async function recordReviewed(table, setId, questionKeys) {
      await ensureClient();
      const id = await uid(); if (!id) throw new Error('Sign in first.');
      const rows = (questionKeys || []).map(qk => ({ question_key: qk, reviewed_by: id,
        set_table: table, set_id: setId }));
      if (!rows.length) return 0;
      /* The pair is the primary key, so a question gone over twice is not
         two payments. Ignoring the duplicate is the whole point. */
      const { error } = await sb.from('question_reviews').upsert(rows, { onConflict: 'question_key,reviewed_by', ignoreDuplicates: true });
      if (error) throw new Error(error.message || 'Could not record the review.');
      return rows.length;
    }

    async function submitReview(table, setId, questionKeys) {
      await ensureClient();
      if (!REVIEWABLE.some(x => x.table === table)) throw new Error('Unknown content table: ' + table);
      const id = await uid();
      await recordReviewed(table, setId, questionKeys);
      const { error } = await sb.from(table)
        .update({ review_status: 'published', reviewed_by: id, reviewed_at: new Date().toISOString() })
        .eq('id', setId);
      if (error) throw new Error(error.message || 'Could not submit the review.');
      return { id: setId, review_status: 'published' };
    }

    async function reviewCounts() {
      await ensureClient();
      /* PAGED, because this is the number an editor is paid by. One request
         returns at most 1000 rows, so the whole team's tally stopped
         growing at its thousandth question, with nothing thrown (v154). */
      const data = await pageAll(() => sb.from('question_reviews').select('reviewed_by')
        .order('question_key').order('reviewed_by'));
      const by = {};
      data.forEach(r => { by[r.reviewed_by] = (by[r.reviewed_by] || 0) + 1; });
      /* An editor cannot list accounts, so names come from the directory;
         reading them from listAllUsers showed every colleague as an id. */
      let who = {};
      try { who = await whoIs(); } catch { /* the counts still stand */ }
      return Object.keys(by).map(id => ({
        userId: id, n: by[id],
        name: who[id]?.name || 'A former editor',
        email: who[id]?.email || ''
      })).sort((a, b) => b.n - a.n);
    }

    /** Promote or demote somebody. Admin only — the database enforces it
        too, in the profiles trigger, because a check that lives only in
        the browser is not a check. */
    async function setUserRole(userId, role) {
      await ensureClient();
      if (!['student', 'editor', 'admin'].includes(role)) throw new Error('Unknown role.');
      const { error } = await sb.from('profiles').update({ role }).eq('id', userId);
      if (error) throw new Error(error.message || 'Could not change the role.');
      return role;
    }
    async function setUserStatus(userId, status) {
      await ensureClient();
      await sb.from('profiles').update({ status }).eq('id', userId);
    }

    /* peer-review proposals: any user proposes, the developer decides */
    async function submitProposal(pr) {
      await ensureClient(); const id = await uid(); if (!id) throw new Error('Sign in first.');
      const { error } = await sb.from('question_edit_proposals')
        .insert({ question_key: pr.questionKey, reviewer_id: id, proposed: pr.proposed, note: pr.note || '' });
      if (error) throw new Error(error.message);
    }
    async function listMyProposals() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data } = await sb.from('question_edit_proposals').select('id, question_key, proposed, note, status, created_at')
        .eq('reviewer_id', id).order('created_at', { ascending: false });
      return (data || []).map(r => ({ id: r.id, questionKey: r.question_key, proposed: r.proposed, note: r.note, status: r.status, created: r.created_at }));
    }
    async function listProposals() {
      await ensureClient();
      const { data, error } = await sb.from('question_edit_proposals')
        .select('id, question_key, reviewer_id, proposed, note, status, created_at')
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      const who = await whoIs();
      return (data || []).map(r => ({ id: r.id, questionKey: r.question_key, proposed: r.proposed, note: r.note || '',
        status: r.status, created: r.created_at,
        reviewerName: who[r.reviewer_id]?.name || '', reviewerEmail: who[r.reviewer_id]?.email || r.reviewer_id }));
    }
    async function setProposalStatus(id, status) {
      await ensureClient();
      await sb.from('question_edit_proposals').update({ status, decided_at: new Date().toISOString() }).eq('id', id);
    }
    /* flagged questions + anonymous reasons for the peer-review tab */
    async function listFlaggedDetails() {
      await ensureClient();
      const { data } = await sb.rpc('list_flagged_details');
      return (data || []).map(r => ({ questionKey: r.question_key, notes: r.notes || [] }));
    }

    /* declined drive papers: never publish, never re-show in scans */
    async function getDeclinedPapers() {
      await ensureClient();
      const { data } = await sb.from('app_config').select('data').eq('id', 'declined_papers').single();
      return data?.data?.keys || [];
    }
    async function declinePaper(key) {
      await ensureClient();
      const keys = await getDeclinedPapers();
      if (!keys.includes(key)) keys.push(key);
      await sb.from('app_config').upsert({ id: 'declined_papers', data: { keys }, updated_at: new Date().toISOString() });
    }

    /* essay papers (dev-published, everyone reads) */
    async function getEssayPapers() {
      /* `tracks` and `subject` are columns beside `meta`, so they have to be
         selected and folded in or the bank cannot tell which course an
         essay paper belongs to. */
      return (await catalogue('the essay papers',
        () => sb.from('essay_papers').select('id,meta,tracks,subject').order('id')))
        .map(r => Object.assign({}, r.meta, { tracks: r.tracks || [], subject: r.subject || null }));
    }
    async function publishEssayPaper(meta) { await ensureClient(); await sb.from('essay_papers').upsert(Object.assign({ id: meta.id, meta }, await contentTags(meta))); return meta; }
    async function unpublishEssayPaper(id) { await ensureClient(); await sb.from('essay_papers').delete().eq('id', id); }

    /* ---- CPD (TOG true/false) ---- */
    async function getCpdVolumes() {
      return (await catalogue('the CPD volumes', () => sb.from('cpd_volumes').select('id,meta').order('id'))).map(r => r.meta);
    }
    async function publishCpdVolume(meta) { await ensureClient(); await sb.from('cpd_volumes').upsert(Object.assign({ id: meta.id, meta }, await contentTags(meta))); return meta; }
    async function unpublishCpdVolume(id) { await ensureClient(); await sb.from('cpd_volumes').delete().eq('id', id); }
    async function getCpdProgress() {
      await ensureClient(); const id = await uid(); if (!id) return {};
      const { data } = await sb.from('cpd_progress').select('qkey,volume_id,section_id,answer,correct').eq('user_id', id);
      const m = {}; (data || []).forEach(r => m[r.qkey] = r); return m;
    }
    async function saveCpdAnswer(row) {
      await ensureClient(); const id = await uid(); if (!id) return;
      await sb.from('cpd_progress').upsert({ user_id: id, ...row });
    }
    async function resetCpdSection(volumeId, sectionId) {
      await ensureClient(); const id = await uid(); if (!id) return;
      await sb.from('cpd_progress').delete().eq('user_id', id).eq('volume_id', volumeId).eq('section_id', sectionId);
    }
    /* per-user essay feedback */
    async function saveEssayFeedback(fb) {
      await ensureClient(); const id = await uid(); if (!id) return null;
      const row = { user_id: id, code: fb.code, data: fb, paper: fb.paper || String(fb.code || '').split('-')[0], percent: fb.score?.percent ?? null, band: fb.score?.band ?? null, created_at: new Date().toISOString() };
      await sb.from('essay_feedback').upsert(row, { onConflict: 'user_id,code' });
      return fb;
    }
    async function listEssayFeedback() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const { data } = await sb.from('essay_feedback').select('data, created_at').eq('user_id', id).order('created_at', { ascending: false });
      return (data || []).map(r => Object.assign({ created: r.created_at }, r.data));
    }
    async function getEssayFeedback(code) {
      await ensureClient(); const id = await uid(); if (!id) return null;
      const { data } = await sb.from('essay_feedback').select('data').eq('user_id', id).eq('code', code).single();
      return data?.data || null;
    }
    async function deleteEssayFeedback(code) {
      await ensureClient(); const id = await uid(); if (!id) return;
      await sb.from('essay_feedback').delete().eq('user_id', id).eq('code', code);
    }

    /* True token meter, one row per user × day × provider × model
       (developer — "tokens dev read" policy; users see only their own rows).
       Feeds the Users panel cost columns and the invoice generator. */
    async function listAiTokenUsage() {
      await ensureClient();
      const rows = await pageAll(() => sb.from('ai_token_usage')
        .select('user_id, day, provider, model, feature, calls, input_tokens, output_tokens')
        .order('day').order('user_id').order('provider').order('model'));
      return rows.map(r => ({ userId: r.user_id, day: r.day, provider: r.provider, model: r.model, feature: r.feature || 'tutor',
        calls: r.calls || 0, inputTokens: r.input_tokens || 0, outputTokens: r.output_tokens || 0 }));
    }
    /* the signed-in user's OWN metered tokens (RLS "own tokens read"); the
       eq() is belt-and-braces on top of the row-level policy. */
    async function listMyTokenUsage() {
      await ensureClient(); const id = await uid(); if (!id) return [];
      const rows = await pageAll(() => sb.from('ai_token_usage')
        .select('day, provider, model, feature, calls, input_tokens, output_tokens')
        .eq('user_id', id).order('day'));
      return rows.map(r => ({ userId: id, day: r.day, provider: r.provider, model: r.model, feature: r.feature || 'tutor',
        calls: r.calls || 0, inputTokens: r.input_tokens || 0, outputTokens: r.output_tokens || 0 }));
    }
    /* eligible-user counts per shared-split policy (no PII) for a user's own
       share of the shared pools */
    async function getEligibleCounts() {
      await ensureClient();
      try { const { data } = await sb.rpc('ai_eligible_counts'); return data || { all: 1, simulator: 1, dev: 1 }; }
      catch { return { all: 1, simulator: 1, dev: 1 }; }
    }

    /* AI auth token for the Cloudflare function */
    async function getAccessToken() { await ensureClient(); const { data } = await sb.auth.getSession(); return data.session?.access_token || null; }

    return { init, signUp, signIn, signOut, requestPasswordReset, updatePassword, acceptAuthLink, resendVerification, signOutOthers, currentUser, updateProfile, publicCounts,
      getRegistrationOpen, setRegistrationOpen, setUserStatus, setUserRole,
      listTracks, saveTrack, myEnrolments, enrol, setPrimaryTrack, grantEnrolment, canReadTracks, listUntagged, fileUnder, setEdition, setArchived, contentRecord, withdrawSet, refilePaper,
      myPlan, setPlan, startSubscription, mySubscriptions, cancelSubscription, listSubscriptions, markSubscriptionCancelled, liveAds, listCampaigns, saveCampaign, approveCampaign, setCampaignStatus, recordImpression, adReport,
      getAdSettings, saveAdSettings, clearMyImpressionsToday, listForReview, submitReview, recordReviewed, reviewCounts, submitProposal, listMyProposals, listProposals, setProposalStatus, listFlaggedDetails, getDeclinedPapers, declinePaper,
      getEssayPapers, publishEssayPaper, unpublishEssayPaper, saveEssayFeedback, listEssayFeedback, getEssayFeedback, deleteEssayFeedback,
      getCpdVolumes, publishCpdVolume, unpublishCpdVolume, getCpdProgress, saveCpdAnswer, resetCpdSection,
      getProgress, recordAttempt, getAttempt, addXp, resetProgress,
      getOsceStations, getOsceStation, getOsceSearchIndex, publishOsceStation, unpublishOsceStation,
      moveOsceStations, getOsceCollections, saveOsceCollections, getOsceGuide, saveOsceGuide, getGroqConfig, saveGroqConfig,
      getFeatureSwitches, saveFeatureSwitches,
      findUserByNo, createLiveStation, getLiveStation, peekLiveStation, saveLiveStation, dropLiveStation, myLiveStations, watchLiveStation,
      getOsceBlueprint, saveOsceBlueprint, tagOsceStations, listOsceDecks, saveOsceDeck, deleteOsceDeck,
      listOsceStars, setOsceStar,
      listOsceBucket, setOsceBucket, clearOsceBucket,
      getAnnotations, saveAnnotations,
      listOsceAttempts, getOsceAttempt,
      saveOsceAttempt, deleteOsceAttempt, uploadOsceAudio, getOsceAudioUrl, sweepOsceAudio,
      /* case discussions — the SAME names in both backends, always */
      getCases, getCase, publishCase, unpublishCase,
      listCaseAttempts, getCaseAttempt, saveCaseAttempt, deleteCaseAttempt,
      uploadCaseAudio, getCaseAudioUrl, sweepCaseAudio,
      listCaseNotes, getCaseNote, saveCaseNote, deleteCaseNote,
      uploadOsceImage, osceImageUrl, deleteOsceImage,
      getWalletConfig, saveWalletConfig, listMyTopUps, createTopUp, createTopUpFor,
      listAllTopUps, setTopUpStatus,
      getPublishedPapers, getPaperContent, getPaperContents, publishPaper, unpublishPaper,
      getExamDate, setExamDate, saveSession, loadSession, clearSession, listSessions,
      getNote, saveNote, getNotesForPaper, listAllNotes, getCustomCurriculum, saveCustomCurriculum,
      saveAiItem, saveAiChat, listAiItems, deleteAiItem, getQuestionEdit, saveQuestionEdit,
      getUserQuestionEdit, saveUserQuestionEdit, listExcludedQuestions,
      getFlashcardDecks, publishFlashcardDeck, unpublishFlashcardDeck,
      getCardProgress, saveCardProgress, listAllCardProgress,
      getBlueprint, saveBlueprint, saveMockResult, listMockResults, getMockResult,
      listReviewItems, saveReviewItem, removeReviewItem, listAllUsers, setUserFeature, setPref, listAiUsage, listAiTokenUsage, listMyTokenUsage, getEligibleCounts,
      logEvents, listRecentEvents, bumpQuestionStats, listQuestionStats, saveCohortScore, listCohortScores,
      listAllFlags, resolveFlags, listGlobalFlaggedKeys, saveUserDeck, listUserDecks, deleteUserDeck,
      addDiscussion, listDiscussions, deleteDiscussion, searchPeople, createGroupPaper, listGroupPapers, getGroupPaperPlan, saveGroupAttempt, listGroupAttempts, listDiscussionReplies, addDiscussionReply, deleteDiscussionReply, pollDiscussions, getDiscussionQuestion,
      listUserNotes, saveUserNote, deleteUserNote,
      uploadTeaFile, setReaction, myReactions, listChatRooms, createChatRoom, listChatMessages, sendChatMessage, markRoomRead, pollChat, listChatPeople,
      listRoomMembers, addRoomMembers, removeRoomMember, setRoomMemberRole, renameRoom, leaveRoom,
      listMemberCards, uploadAvatar, getNotifSeen, setNotifSeen,
      getAiFeatures, saveAiFeatures, getModelPricing, saveModelPricing, getTeaConfig, saveTeaConfig, listSharedUsage, saveQuestionTags, listQuestionTags, getAccessToken };
  })();

  const impl = useCloud ? Cloud : Local;
  return Object.assign({ mode: useCloud ? 'cloud' : 'local' }, impl);
})();
