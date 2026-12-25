# AUREUM · Pathway to MD — working notes for Claude

Read this before touching anything. It is the short version of what took
twenty releases to learn, and most of it is counter-intuitive.

## What this is

A static single-page app for Sri Lankan postgraduate and undergraduate
medical exam preparation. **No build step.** The files in `js/` are served
exactly as they are committed; `index.html` loads 60 `<script>` tags in a
fixed order. Cloudflare Pages serves it, Pages Functions in `functions/api/`
are the only server code, Supabase is the database.

- **Branch:** all work goes to `claude/mrcog-sba-emq-platform-a23hqb`.
  `main` is production. Never push to `main` without being asked.
- **Deploys:** Cloudflare builds the feature branch as a Preview and `main`
  as Production. Pushing is enough; there is nothing to run.

## The five rules that are easy to break

1. **One global per module.** Every file in `js/` declares one top-level
   `const` — `Backend`, `Data`, `Quiz`, `Course`, `Track`… There is no
   bundler and no module system. Two files claiming one name does not fail
   loudly: the second one throws at load, or a whole subsystem silently
   stops existing. **Grep for the name before creating a module.**

2. **Both backends must export the same list.** `js/backend.js` holds two
   implementations — `Local` (localStorage) and `Cloud` (Supabase). A
   function added to one and not the other works in testing and throws in
   production, or the reverse. The tests assert the lists match.

3. **The version stamp is in three places.** `index.html` (`?v=N`; the
   suite checks they all agree), `sw.js` (`VERSION = 'aureum-vN'`), and the newest test
   file. Bump all three together — see `/release`.

4. **A filter in the browser is never the security.** Row-level security in
   `supabase/schema.sql` decides what may be *read*. The filters in the app
   decide what is worth *showing*. They deliberately disagree about
   untagged content: the database hides it, the browser shows it. Do not
   "fix" that.

5. **Question keys are `paperId:KIND:number`**, where `number` is the
   position within that kind. Every mark, note, flag and review item is
   filed under one. Changing how questions are enumerated silently detaches
   a candidate's whole history from the questions it belongs to, with
   nothing thrown. `Data.flatten()` is the only place this is decided.

## The course model (v115–v121)

Everything a candidate sees is scoped to the **course** they are on.

| Thing | Where it lives | Keyed by course since |
|---|---|---|
| Courses, enrolments | `tracks`, `enrolments` | v115 |
| Roles (student/editor/admin) | `profiles.role` | v114 |
| Content tags | `tracks[]`, `subject` on 7 tables | v115/v117 |
| Syllabus | `curriculum` row per course | v119 |
| Blueprint | `app_config` `blueprint:<course>` | v121 |
| Banks (papers, essays, cases, OSCE) | filtered in the client | v116/v121 |

Groups are `chat_rooms` reused — one row, one membership list, one
`is_room_member()`. Since v127 a member carries a `role`, and
`is_room_admin()` is what the add/remove/rename/promote policies ask. The
maker of a group is its admin; a group is never left without one.

**The wall has three states** (v138), and `wallQuery()` in `js/tearoom.js`
is the one place that turns the open wall into a read:

- `'feed'` — the shared wall **plus every group you are in**. The default,
  and the only mode that mixes rooms.
- `null` — the shared wall **exactly** (`room_id is null`). Never "every
  post I may read": a member of three groups must not find all three in
  the wall they thought was everybody's.
- `'<id>'` — one group. A group's page always passes its own id.

**Never put a room switcher on `renderPanel`.** `wallRoom` is one piece
of module state; a second strip over it leaves one header naming the wall
you just left. v128 made this mistake and v138 made it again — t124 and
t128 both refuse it. The way into a group from the feed is the badge on
each post, which links to that group's page.

**A shared question is shown open but fetched lazily** (v143). The list
read deliberately leaves the question and rationale out — they are the
heaviest fields, and egress is the bill. `observeQuestions()` fetches
each as it comes near the screen. **Never fill on the `toggle` alone**:
a `<details open>` fires it on insertion, so every repaint would fetch
every question. A fetched one lives on the post object, so a repaint
draws it from there — no refetch, no *Loading…* flash on every like.

The list and the poll must ask the same question, or a group's new post
appears on reload and never live. **Posting takes the room from the open
wall** — but that needs a view, so the Discuss picker under a question
and the feed's composer pass it explicitly; `undefined` still means "the
wall I am looking at".

A group's page is `js/group.js` (`Group`, **not** `GroupPaper` — that one
sits a paper). `#/group/<id>/<tab>` for wall, chat, files, papers and
members; `#/groups` lists them. **Every tab mounts the surface that already
owned that job** — a second copy of the wall is a second thing to keep in
step. Mounting one means releasing the last: `TeaRoom.releasePanel()` and
`releaseChatPanel()`.

- `js/course.js` is the module (`Course`, **not** `Track` — that name is
  the interaction logger in `js/track.js`).
- `Course.fits(row)` is the relevance filter. **Untagged content is shown**
  — unfiled is not irrelevant. `Course.fitsSubject(row, sel)` is the same
  rule one level down, for a course with several subjects.
- **A course with >1 subject must be asked which one on import** (v129).
  `contentTags()` infers `subject` only for a one-speciality course, so a
  final MBBS paper reaches the database with `subject = null` unless the
  console's subject picker wrote it. `stampCourse()` in `js/dev-console.js`
  is the one place that writes both tags — add new importers there.
  Subject ids: `obgyn`, `medicine`, `surgery`, `paediatrics`,
  `psychiatry`, `anaesthesiology`.
- Import file formats and what the validator refuses: `data/samples/`.
- **A bank's read must SELECT `tracks,subject`** — this has been the bug
  four times (v117, v121, v129, v131), and the same shape three more
  (v132 fallbacks, v137 review topic, v144 OSCE `edition` locally).
  Stamping them on write is half the job; a projection that leaves them
  out means the filter has nothing to filter on, and the content looks
  unfiled to every candidate. **Including
  the FALLBACK read** (v132): the degraded path may be slower, never
  looser.
- **There are five banks and they move together** — papers, OSCE, essays,
  flashcard decks, cases. Anything one of them gains (a picker, a filter,
  a Course column, the move control) the other four need in the same
  release; four of the last six releases were one bank catching up.
  `t132-every-bank.mjs` asks all five the same questions, and
  `t136-editions.mjs` asks them about editions.
- **A candidate's own history is course-scoped too** (v135) — mocks and
  mistake decks are stamped with `track` on write and filtered on read,
  because `loadHistory()` feeds the weakness profile that shapes the next
  mock. A row with no `track` belongs to `pgim-og-2`, the course that
  existed before courses did. A mock fetched **by id** is never filtered.
- **An admin may stand in a course that is not open** (v133) — the
  profile picker takes `{all:true}`, and the console hub has a switch.
  `live()` is the candidate's list; `all()` is the editor's. This mistake
  has now been made in three places.
- **The console lists `Course.all()`, never `Course.live()`** (v130). A
  course is *filled* before it is opened, so offering only the open ones
  makes the course you are building the one you cannot choose — and the
  picker then hides itself and `contentTags()` silently stamps the
  editor's own course instead. `live()` is for candidates.
- The three bundled files — `data/syllabus.json`, `data/manifest.json`,
  `data/blueprint.md` — each name their course in a `track` field. They
  belong to `pgim-og-2` and must not follow a candidate to another course.
- A course switch has to drop six caches. They are one function:
  `forgetCourseScoped()` in `js/course.js`. Add new course-scoped caches
  there.

## Editions and archiving (v136)

The Part 2 bank is being re-made; the old and new generations run at once.

- **`edition` is a property of a paper**, not a curriculum branch and not
  `review_status`. A 2nd-edition paper still goes draft → in_review →
  published, and sits at "2nd edition, unreviewed" for months.
- **The rule is the newest edition of each topic**, never a global switch —
  most topics are not re-made yet and a switch would hide them.
  `Course.newestEdition(rows, keyOf, earlier)` is the only place that
  decides it. **Two rows with no key are not two editions of one thing.**
- **An OSCE station's id carries its edition** (v144):
  `osce-<topic>` for the first, `osce-<topic>--e2` after. Editions need
  the SAME topic to supersede, and publishing is an upsert on id — so
  before v144 a second edition **overwrote** the first, and OSCE editions
  never worked. `--` because a slug can never contain one. The importer
  **looks up** same-topic-same-edition and reuses that row's id (a
  correction); anything else is a new row. `Course.stationKey` is the one
  definition of "the same station" — bank and importer both use it.
  The second edition is written from topic names only, by another
  project: **`docs/OSCE-HANDOVER.md`**, fed by the topic-list export,
  which is a whitelist and must never carry station content.
- **Editions are on papers and OSCE stations only** — a deliberate
  exception to "the five banks move together", because it is the SBA/EMQ
  bank and the OSCE bank that are being re-made. Essays, cases and decks
  keep the three-argument `stampCourse` and no `edition` column. If they
  are ever re-made too, they need the column, the picker, the archive
  control and a `newestEdition` call, in one release.
- **Archiving is a timestamp, not a delete.** `unpublishPaper()` deletes the
  row and `js/review.js` loads the paper to render a past attempt — so
  deleting the old bank would keep every mark and destroy the candidate's
  ability to see what they answered. Nothing about archiving narrows what
  may be **read**; it changes what is worth showing. **Never add
  `archived_at is null` to a read policy** — t136 §1 refuses it.
- A migration adds the column with the default the *existing* rows need,
  then moves the default for the new ones. Both halves, or it is wrong.
- **The re-make backlog is `#/dev/remake`** (v137) —
  `Course.remakeBacklog(papers, topics, opts)`. Progress is counted in
  **questions, not topics**: the topics are uneven enough that a topic
  count flatters the work by an order of magnitude.
- **`archivable` means superseded, never merely first-edition.** Offering
  "put away" on a not-started topic would archive the only edition it has
  — no questions for the candidate and no replacement coming. It is only
  ever non-empty once a replacement is live.

## Sponsors and the pre-roll (v139)

`js/ads.js` (`Ads`) plays one five-second message per session before the
app opens; `#/dev/ads` runs the campaigns and produces the report.

- **An advertisement never stops somebody studying.** Every failure path
  — no campaign, no network, an undecodable video, autoplay refused —
  resolves and opens the app. `maybeShow()` throws for nothing.
- **A browser can always lie about having watched.** So the claim sold is
  only "N distinct doctors, once each per day", and the **database**
  keeps it: a unique index on `(campaign_id, user_id, day)`, the server's
  date, and an insert policy filing it under the viewer's own id. The
  report leads with *Doctors*, not *Impressions*.
- **Approval is a gate.** Nothing is served unapproved, and changing the
  video, title, sponsor or length **drops the approval** by trigger. NMRA
  rules restrict advertising medicines to the public — never weaken this.
- Creatives are **self-hosted MP4** on Pages. Never a YouTube embed:
  their terms forbid it and an embed cannot be counted.
- **Who sees one is configurable** (v140) — `app_config` row `ads`:
  `enabled`, `frequency` (`session` | `day` | `always`), `includePaid`,
  `includeStaff`. Defaults reproduce v139 exactly. `Ads.bust()` after
  saving, or the player keeps the cached copy.
- **Every setting changes who LOOKS, never what is COUNTED.** The
  per-day unique index is the sponsor's number; if a testing switch
  could move it, the switch would be a way of inflating an invoice.
  That is why "every time" is safe — t140 §2 proves it.
- **Clearing impressions is editor-only and own-rows-only.** Delete and
  re-insert is how a unique index is defeated, so a candidate may not
  do it at all. Never widen that policy.
- **A wrong creative URL fails silently** (v141) — the video element
  errors, `Ads` lets the candidate through, and from every screen it
  looks like an ad system with nothing to show. `adUrlProblem()` in
  `js/dev-console.js` refuses an `.html`, a YouTube/Vimeo link and
  anything that is not a video; `adTidyUrl()` adds a missing leading
  slash rather than refusing a typo.
- **Creatives are built from HTML, not generated** — `ads/src/*.html`
  exposes `setFrame(t)`, `node ads/src/render.mjs <name>` writes frames,
  ffmpeg encodes. Text-to-video models garble short strings and a
  mis-rendered drug name is a regulatory problem. See `ads/README.md`.
- **Whether Playwright's Chromium decodes H.264 varies by build** — one
  container's could not, the next could. So tests drive playback with
  `ads/sample-5s.webm` (VP9 plays everywhere), and t139 tests the
  failure path with creatives that fail in ANY browser: a missing file
  and a non-video file. **Never test a failure path with a codec a build
  happens to lack** — t139 did, and silently stopped testing it the day
  the build changed. Send sponsors MP4.

## The rapid T/F reader (v142)

`js/rapid.js` (`Rapid`) shows a whole T/F section as one list — the
lead-in once, a line a statement, the verdict on commit. It is a second
**view of study mode**, never a third mode:

- same **session key** and same **question keys** (`paperId:TF:number`)
  as the one-at-a-time reader, so switching view keeps the answers and
  nothing downstream can tell them apart;
- the attempt is built by **`Quiz.buildAttempt`**, the one definition.
  Two builders that drifted would not throw — a candidate's history
  would quietly disagree with itself;
- **every mount re-reads the session** and the handover **awaits** the
  save. Reusing the page-load snapshot, or a fire-and-forget write,
  loses the sitting. Both were bugs in the first draft.
- **Study only.** Every statement is on screen, so a candidate can read
  ahead, and the clock belongs to one question at a time.
- A flattened TF `answer` is an **index** (0 true, 1 false), not the
  boolean the source file had. Read one as the other and every verdict
  inverts, silently, with the rationale explaining the wrong answer.
- The look is CPD's `.cpdr-*` classes, deliberately shared.

## The editor's review screen (v145)

`renderEditorSet` in `js/app.js` — one question at a time, every field
editable, a live candidate preview beside it.

- **Every field a question has is on screen** — an SBA's lead-in *is* the
  question. A field shared by several questions (an EMQ theme's options,
  a T/F block's lead-in) is labelled as shared.
- **It saves on move-off and on pause**, against a **working copy**, with
  saves queued one behind another. Never reload the set before saving:
  `Data.loadPaper` is cached, so a reload hands back the pre-save copy.
  Saving does not publish (`protect_review_state`); only Submit does, and
  Submit refuses to publish over a failed save.
- **Locate a question by `flatten()`'s own rules** —
  `Data.tfBlocks`/`tfStatements`. A T/F block may keep its statements in
  `stems`; counting them any other way edits the wrong statement.
- Write a field back **under the key the source already uses**
  (`explanation` stays `explanation`).

**An OSCE marking point is a string — always.** `js/osce.js` reads them as
strings everywhere and rejects objects by design. `withPointStrings` in
`js/backend.js` converts on read and on write, in both backends. Never
write `{ text, marks }`.

## Who may read what (v146)

- **Approval is the database's decision.** `can_read_tracks()` asks
  `is_approved()`; `renderApprovalGate()` is only the screen that says so.
  A pending sign-up and an anonymous visitor read the preview paper and
  nothing else. Never let a content read policy skip `can_read_tracks()`.
- **Another member is a card, never a row.** `user_directory` (id,
  `user_no`, name, avatar) is the only cross-member read; it is closed to
  `anon`. Never re-add a policy that lets members read each other's
  `profiles` — that is every email to everybody. An admin reads emails
  through "profiles dev read", and that is the only path.
- **Anything about a person that money or rank hangs on is guarded** by
  `protect_feature_flags()` — `feature_flags`, `status`, `role`, `plan`,
  `user_no`. A new column like that goes in the same trigger, in section
  41, the same release. `plan` was added in v139 without it.
- **A signed-out page counts with `public_counts()`**, never by reading
  the bank.
- **`supabase-js` is vendored** at one exact version (`vendor/`). Never
  load it from a CDN again; upgrade by the steps in `vendor/README.md`.
- **Check access against a real Postgres** with `tools/db/` — the browser
  suite runs the local backend, which has no RLS at all.

## Signing up and resetting (v147)

- **An email link is read once, by `AuthKit.readLink()` in `route()`**,
  and becomes `#/auth/link`. Its `type` picks the screen. Never match
  links with a regex again — `type=signup` is not `type=recovery`. The
  Supabase client is created with `detectSessionInUrl: false`. If it
  reads the hash itself, it clears it, and the hashchange repaints over
  the screen.
- **One password rule: `AuthKit.strength`**, used by sign-up, reset and
  profile. The backends hold the 8–72 floor. Tests sign up with a password
  that passes the rule. `password123` is refused.
- **Errors go through `AuthKit.friendly`**, and its `kind` decides the
  next step offered (`unconfirmed` → resend, `credentials` → reset).
- **"Check your inbox" never says whether an account exists.**
- The dashboard half (SMTP, redirect URLs, templates): `docs/AUTH-SETUP.md`.

## Copying out, and T/F marks (v148)

- **What leaves for an outside model is `Ecosystem.questionText`** —
  never the answer, explanation or hook. A T/F question copies as its
  lead-in and every statement (`q.statements`, set by `flatten()`).
- **T/F is marked by the question: right − wrong, floored at 0**, blank
  0. `Quiz.tfMarks` is the only definition. Do not re-derive it in a
  reader. An attempt with T/F has `marks`/`maxMarks`/`tf`, and its
  `percent` is of marks. `correct` stays the raw count.
- `block`/`statements` on a flattened T/F item are extra fields. They must
  never feed `number`.

## Paying for a course (v149)

- **Only PayHere's signed notification grants a paid course.**
  `functions/api/pay.js?notify=1` checks `md5sig`, merchant and amount,
  then writes with the service key. The return page claims nothing. Never
  grant from the browser, from `return_url`, or from an unsigned field.
- **Members never write `subscriptions` or `payments`** (section 42). The
  server's grant passes `protect_enrolment` through `is_service()` (the
  signed role claim). Never widen that to `protect_feature_flags`.
- **The merchant secret stays on the server.** The browser gets a signed
  form. The checkout is a form POST to PayHere's page, never `payhere.js`
  in ours. `Plans` refuses to post to anything but PayHere.
- **Don't store card fields** (`card_no`, `card_holder_name`,
  `card_expiry`). They are dropped before `raw` is written.
- **"Paid" is derived** from a live subscription (`subscribed`,
  `myPlan()`), never written to `profiles.plan`.
- **A cancel PayHere did not confirm is a request**, not a cancellation.
  It waits in `#/dev/billing`, because live merchant APIs need a
  whitelisted IP, which Pages lacks. Access always runs to the paid end.
- `md5()` in pay.js is hand-written, because WebCrypto has no MD5. t149
  checks it against Node's. Don't touch it without that.
- Setup and sandbox testing: `docs/PAYMENTS-SETUP.md`.

## The shell and the colours (v150–v152)

- **The palettes are the three blocks at the top of `css/styles.css`** —
  `:root` (dark), `light`, `night` — and nowhere else. A new colour token
  goes in all three; t150 §2 checks. The names are history: `--teal` is
  THE ACCENT (violet now), `--violet` the second accent (blue), `--gold`
  the warm highlight (orange). Don't rename them: saved Appearance colours
  use them.
- **Never write a colour as a literal** in a component. Text is a token;
  a tint is `rgba(var(--teal-rgb), .12)`; a faint border or fill is
  `--edge-rgb`, never `rgba(255,255,255,.08)`, which vanishes in light.
  Text on `--grad`/`--solid` is `--on-grad`; on a bright accent fill,
  `--on-accent`; on a fixed deep gradient, `#fff`. The paper reader, print
  sheets and the ad player are deliberately fixed-colour.
- **Every theme is held to WCAG AA by measurement.** `node
  tools/contrast-audit.mjs light|dark|night [width]`. Measure a grey
  against the lightest surface it sits on. Don't dim text with `opacity`.
  The audit also fails on a page that did not open or drew the wrong
  theme (it once passed both); never remove that, or t152 §6, which
  proves it can fail.
- **One list of links, three shapes.** `renderNav` writes `#nav-links`;
  the stylesheet makes it a sidebar (≥1024px), a sheet (below), or a
  sign-in button. `#tabbar` is the phone's bottom menu and must hold
  nothing that list lacks. `body.nav-focus` hides it while something is
  being sat; add a new sitting route to that regex.
- **Anything fixed or sticky measures from `--side-w`, `--top-h` and
  `--dock-b`**, never a literal, or it lands under the menu.
- **Light is the default theme.** `picked` marks a real choice. A stored
  `aureum.theme` alone is not one: old versions wrote their default there.

## The candidate's pages (v153)

- **An icon is `Icon.svg('name')`** (`js/icon.js`), never an emoji or a
  glyph. An unknown name draws the "more" bars; t153 §8 catches it.
- **"Carry on" is `unfinishedSet()`** in `js/app.js`. It must read
  `Data.myPapers(true)`, or it offers a set from another course. A
  `:fresh` session is its own sitting, never the full deck's Resume.
- **`.quiz-foot` is fixed to the bottom on a phone** and raises
  `--dock-b`. Anything floating follows that variable.
- **One rule per component name.** `.os-card` had two, 750 lines apart,
  and the later one silently won. Grep the stylesheet before naming.
- **The exam date goes through `paintDays`/`examWords`**: a date gone by
  shows no number.

## The Editor area (v154)

- **A set is drawn in the candidate's frame** (`.quiz-head`,
  `.palette-cell`, `.quiz-foot`). Its rules are one block in the
  stylesheet, "THE EDITOR AREA"; there used to be two, and they disagreed.
- **Moving to a question is not reading it.** Only `accept()` adds to
  `seen`, because `seen` is what an editor is credited for.
- **`reviewCounts()` is paged** and names people through `whoIs()`. Any
  read that can pass 1000 rows goes through `pageAll()` with a full order.
- **A state that needs a press** is audited as `'#/route@@selector'`.

## The Developer area (v155)

- **`GROUPS` in `js/dev-console.js` is the one list of sections**: the hub's
  cards, the tabs and the page titles all come from it. Each section opens
  with `frame(id, lead, tech)`; never write its heading by hand.
- **"Needs you" on the hub is a promise.** A section that can hold work for
  a person calls `need()` in `renderHub`. A read that fails must say so.
- **One name, one function per file.** Two called `wireTagger` left the
  AI page's question tagger dead, and nothing threw. t155 §4 checks.
- **Tables become cards by container width** (`@container`), and
  `labelCells()` copies each column's name onto its cells. Use `.table`
  inside `.table-scroll`, with a `<thead>`, and it works by itself.
- **Console styles are scoped under `.dc`**, in one block at the end of the
  stylesheet, "THE DEVELOPER AREA". On the hub they are `.dh-*`.

## Managing a set, the queue and the charts (v156)

- **`js/set-admin.js` (`SetAdmin`) is the one menu for a set.** A list draws
  `SetAdmin.button(...)` and calls `SetAdmin.wire`. Admins only, never
  editors: `contentRecord` and `withdrawSet` refuse as well.
- **Unpublish is `withdrawSet()`** (back to draft). `unpublishPaper()`
  DELETES the row, and its buttons say Delete. Never swap the two.
- **`content_log` is written only by its trigger** (section 43). It has no
  write policy and no foreign key on `actor`: a log must never be able to
  refuse the write it records.
- **Moving a set never changes its id**, so the question keys stay put.
- **The queue is grouped by course in `renderEditorReview`**, and
  `listForReview()` must keep returning `tracks` and `subject`.
- **Every chart goes through `Charts`** (`timeline`, `spread`, `calendar`,
  `ring`). One hue, the pass line in the text colour, and always a tooltip,
  arrow keys and a table. Do not draw a chart by hand in a page.
- **A coverage level's colour is `--lv` / `--lv-fill`**, set once per level.

## Adding a console section

A section needs its name in **three** places: `GROUPS` and the dispatch in
`js/dev-console.js`, *and* the route regex in `js/app.js` (the
`^#/dev(?:/(papers|cards|…))?$` list). Miss the second and the link
renders the hub — nothing throws and nothing says why. v137 made exactly
this mistake.

## Testing

First time on a machine: `npm install` (Playwright only — nothing in `js/`
is built), then `npx playwright install chromium`.

```bash
npm run serve                                  # leave running (Node, no python)
npm test                                       # all 57 files, summarised
node tools/tests/t135-history-by-course.mjs    # one release file
```

Each file prints `fails=0` and exits non-zero on failure. `/suite` runs
them all. The files resolve Playwright through `tools/tests/browser.mjs`,
so they work on a laptop and in a container alike — never reintroduce an
absolute path to a browser or a module. **Full details and the hard-won gotchas are in
`tools/tests/README.md` — read it before writing a test.** The short list:

- An accessor like `Annotate._marks()` returns the module's **own** array.
  `pop()` destroys the evidence you were about to assert on.
- `page.goto(...?r=random)` reloads and destroys any stubs.
- Signing in via `Backend.signIn()` does not repaint the nav — reload first.
- The developer console sits behind a passkey; set
  `sessionStorage['aureum-passkey'] = '1'` rather than trying to type it.
- Only the **newest** release test carries the version literal. Older ones
  assert that every asset agrees with the service worker instead.

## Releasing

Use `/release` — it does the whole ritual. By hand it is: bump the three
version places, run the full suite, commit with a message that explains
*why*, push, and build the zip with `git archive`.

**Commit messages carry the reasoning, not the diff.** The diff is already
in the commit. Say what was wrong, what rule it broke, and what was decided
— that is the only record of why the code is shaped this way.

## Secrets

Public and safe to commit, deliberately in `js/config.js`: the Supabase
anon key, the Google client ID and API key. Everything else —
`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`,
`SUPABASE_SERVICE_KEY`, `PASS_KEY` — lives **only** as a Cloudflare secret
and must never appear in the repo.

## Where things are

| Area | File |
|---|---|
| Router, pages, nav, auth, profile, library | `js/app.js` |
| Both backends + RLS-facing calls | `js/backend.js` |
| Developer console (all sections) | `js/dev-console.js` |
| Papers, syllabus, flatten/validate | `js/data.js` |
| Icons | `js/icon.js` |
| Sitting a paper | `js/quiz.js` |
| The rapid T/F reader | `js/rapid.js` |
| Adaptive mocks | `js/simulator.js`, `js/blueprint.js` |
| OSCE bank and stations | `js/osce.js` |
| Course scoping | `js/course.js` |
| Sign-in helpers (password rule, errors, links) | `js/auth-kit.js` |
| Sponsored pre-roll | `js/ads.js` |
| A set's developer menu | `js/set-admin.js` |
| Charts | `js/charts.js` |
| Course subscriptions (page / server) | `js/plans.js` / `functions/api/pay.js` |
| A group's page (wall/chat/files/papers) | `js/group.js` |
| Colour contrast audit (every theme held to AA) | `tools/contrast-audit.mjs` |
| Schema, RLS, migrations | `supabase/schema.sql` |

The roadmap and phase plan: `docs/PHASES.md`.
