-- ============================================================
-- AUREUM · Pathway to MD — Supabase schema (v2)
-- Safe to run repeatedly: every statement is idempotent
-- (IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF EXISTS).
-- Run the whole file in the Supabase SQL Editor.
--
-- If you set this up earlier, just run it again — it only ADDS the
-- new columns/tables (exam_date, notes, sessions, curriculum,
-- AI cache & usage) without touching existing data.
-- ============================================================

-- ---------- 1) PROFILES ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text,
  email text,
  position text default 'Registrar',
  xp integer default 0,
  streak_count integer default 0,
  streak_last_day date,
  exam_date date,                       -- NEW: per-user exam date (persists across devices)
  created_at timestamptz default now()
);
-- add exam_date if the table already existed
alter table public.profiles add column if not exists exam_date date;

-- feature_flags: developer-granted per-user access to advanced features
-- (e.g. {"gemini": true, "gemini_advanced": true, "ai_flashcards": true}).
-- Empty = defaults only. Protected by the trigger below so ONLY the
-- developer can change it — users cannot self-grant AI access.
alter table public.profiles add column if not exists feature_flags jsonb default '{}'::jsonb;

-- prefs: the user's OWN self-service switches (e.g. {"simulator": true,
-- "flashcards": true}) — toggled from their Profile tab, no grant needed.
alter table public.profiles add column if not exists prefs jsonb default '{}'::jsonb;

-- status: registration approval — 'pending' (new sign-ups wait for the
-- developer), 'approved' (full access), 'denied'. The column is added with
-- default 'approved' so EXISTING users keep access, then the default flips
-- to 'pending' so every future sign-up awaits approval.
alter table public.profiles add column if not exists status text not null default 'approved';
alter table public.profiles alter column status set default 'pending';

-- ---------- 1b) ROLES ----------
-- WHY THIS EXISTS, AND WHAT IT REPLACES.
--
-- Until now, forty-one policies in this file named one email address.
-- That meant exactly one human being on Earth could publish a station,
-- edit a paper or touch the curriculum — and adding a second author
-- required editing this schema and re-running it. For one exam and one
-- author that was fine. For several specialities, each with its own
-- editors, it is the thing that makes growth impossible.
--
--   'student' — the default. Sits papers, keeps their own marks.
--   'editor'  — writes CONTENT: stations, papers, curriculum, cases,
--               decks, corrections. Cannot see money, spend, or anybody
--               else's account.
--   'admin'   — everything an editor can do, plus users, money, global
--               configuration and the developer console.
alter table public.profiles add column if not exists role text not null default 'student';
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('student', 'editor', 'admin'));

-- THE EMAIL IS KEPT AS A PERMANENT FALLBACK, ON PURPOSE.
--
-- If these helpers read the role ALONE, then the first time this file is
-- run — before any profile row says 'admin' — nobody can write anything,
-- including the person who would grant the first role. That is a locked
-- door with the key inside. The owner's address stays as a second way in
-- that no database state can take away.
--
-- SECURITY DEFINER is required, not decorative: these are called from
-- inside the policies ON public.profiles, and a function that read that
-- table under RLS would recurse. `set search_path` stops the definer's
-- rights being aimed at a table somebody else planted.
create or replace function public.is_admin() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from public.profiles where id = auth.uid()), false)
      or coalesce(auth.jwt() ->> 'email', '') = 'ayeshmantha@gmail.com';
$$;

create or replace function public.is_editor() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('editor', 'admin') from public.profiles where id = auth.uid()), false)
      or coalesce(auth.jwt() ->> 'email', '') = 'ayeshmantha@gmail.com';
$$;

-- The owner's own row is stamped admin, so the fallback above is a
-- safety net rather than the mechanism.
update public.profiles set role = 'admin'
  where lower(email) = 'ayeshmantha@gmail.com' and role is distinct from 'admin';

-- ---------- 1c) TRACKS AND ENROLMENTS ----------
-- WHAT A TRACK IS: the exam somebody is preparing for. 'pgim-og-2',
-- 'mbbs-final', 'pgim-med-1'. NOT the speciality, and NOT the collection
-- a station came from — those are different questions and all three are
-- true at once:
--
--   track      which exam is this for        pgim-og-2
--   subject    which speciality is it about  obgyn
--   collection where did it come from        PERA OSCE
--
-- THE ASYMMETRY THAT SHAPES THIS. A final MBBS candidate sits ONE exam
-- covering FIVE subjects; a Part 2 candidate sits one exam in one
-- speciality. So a person enrols in a TRACK, and `subject` filters
-- within it — which is a filter for the undergraduate and a no-op for
-- everybody else.
create table if not exists public.tracks (
  id         text primary key,            -- 'pgim-og-2'
  name       text not null,               -- 'PGIM MD (Obstetrics & Gynaecology) — Part 2'
  short      text not null,               -- 'O&G Part 2'
  stage      text not null,               -- 'mbbs-final' | 'pg-entry' | 'pg-exit'
  speciality text,                        -- 'obgyn'; null for mbbs-final (all five)
  subjects   text[] not null default '{}',-- mbbs-final: the five
  sort       int not null default 0,
  -- BUILT BUT NOT OPENED. A track can be filled with content long before
  -- anybody is allowed to choose it, which is how a new speciality is
  -- prepared without a half-empty bank being visible to students.
  is_live    boolean not null default false,
  -- FREE means readable by anyone signed in, entitlement or not. The
  -- track that exists today is free, so this whole file changes nothing
  -- for anybody until a paid track is deliberately added.
  is_free    boolean not null default false,
  created_at timestamptz not null default now()
);
-- WHAT THE PEOPLE ON THIS COURSE ARE CALLED.
--
-- "Registrar / Senior Registrar" was hard-coded in progression.js when
-- there was one exam, and it is wrong for every course that is not a PGIM
-- one: a final MBBS candidate is a student, and offering them a choice
-- between two postgraduate training grades is asking a question with no
-- true answer. The grade is decoration — it appears in the dashboard
-- greeting and on an invoice and gates nothing — but a form that cannot
-- be answered honestly is the first thing a new candidate meets.
--
-- So it belongs to the course, not to the platform. Empty means "use
-- whatever the app ships", which is what every row has until it is edited.
alter table public.tracks add column if not exists positions text[] not null default '{}';
alter table public.tracks enable row level security;
drop policy if exists "tracks read"  on public.tracks;
drop policy if exists "tracks write" on public.tracks;
-- Everyone may see the list: it is the menu you choose from.
create policy "tracks read"  on public.tracks for select using (true);
create policy "tracks write" on public.tracks for all
  using (public.is_admin()) with check (public.is_admin());

-- ENROLMENT IS NOT ENTITLEMENT, and keeping them apart is the whole of
-- the security here. Choosing a track is the candidate's own business —
-- they say what they are studying. Being allowed to READ that track's
-- content is not, or anybody could self-enrol into every speciality and
-- have the lot.
--
--   'trial'  chosen by the candidate. Sees free tracks and previews.
--   'active' granted by payment or an admin. Sees everything in it.
--   'lapsed' was active, ran out. Same sight as trial.
create table if not exists public.enrolments (
  user_id    uuid not null references auth.users(id) on delete cascade,
  track_id   text not null references public.tracks(id) on delete cascade,
  is_primary boolean not null default false,
  status     text not null default 'trial',
  valid_until timestamptz,                -- null = no expiry
  started_at timestamptz not null default now(),
  primary key (user_id, track_id)
);
alter table public.enrolments drop constraint if exists enrolments_status_check;
alter table public.enrolments add constraint enrolments_status_check
  check (status in ('trial', 'active', 'lapsed'));
-- ONE primary per person, as a constraint rather than a hope.
drop index if exists enrolments_one_primary;
create unique index enrolments_one_primary on public.enrolments (user_id) where is_primary;
create index if not exists enrolments_user_idx on public.enrolments (user_id);

alter table public.enrolments enable row level security;
drop policy if exists "enrolments own read"   on public.enrolments;
drop policy if exists "enrolments own insert" on public.enrolments;
drop policy if exists "enrolments own update" on public.enrolments;
drop policy if exists "enrolments own delete" on public.enrolments;
drop policy if exists "enrolments admin all"  on public.enrolments;
create policy "enrolments own read" on public.enrolments for select using (auth.uid() = user_id);
-- A candidate may enrol themselves, but only on TRIAL, and only in a
-- track that is open. The same shape as "topups own insert" above: you
-- may create the row, you may not create it already approved.
create policy "enrolments own insert" on public.enrolments for insert
  with check (auth.uid() = user_id and status = 'trial'
              and exists (select 1 from public.tracks t where t.id = track_id and t.is_live));
-- …and may change which one is primary, which is what the "change my
-- course" button does. The trigger below stops the status coming with it.
create policy "enrolments own update" on public.enrolments for update
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "enrolments own delete" on public.enrolments for delete using (auth.uid() = user_id);
create policy "enrolments admin all" on public.enrolments for all
  using (public.is_admin()) with check (public.is_admin());

-- THE SAME LESSON THE ROLE COLUMN TAUGHT. The row is the candidate's own
-- to update, so without this they could set their own status to 'active'
-- and take every paid track. Entitlement is granted downwards.
create or replace function public.protect_enrolment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    if new.status is distinct from old.status then new.status := old.status; end if;
    if new.valid_until is distinct from old.valid_until then new.valid_until := old.valid_until; end if;
  end if;
  return new;
end $$;
drop trigger if exists protect_enrolment on public.enrolments;
create trigger protect_enrolment before update on public.enrolments
  for each row execute function public.protect_enrolment();

-- MAY THIS PERSON READ CONTENT TAGGED WITH THESE TRACKS?
-- Editors may read everything — they cannot correct what they cannot see.
create or replace function public.can_read_tracks(t text[]) returns boolean
  language sql stable security definer set search_path = public as $$
  select public.is_editor()
      or exists (select 1 from public.tracks k where k.id = any(t) and k.is_free)
      or exists (select 1 from public.enrolments e
                 where e.user_id = auth.uid() and e.track_id = any(t)
                   and e.status = 'active'
                   and (e.valid_until is null or e.valid_until > now()));
$$;

-- Users may update their own profile row (name, position, prefs…) but any
-- attempt to change feature_flags OR status by a non-developer is silently
-- reverted — those columns are the developer's alone.
-- AND `role` ABOVE ALL. Without this line the whole scheme is theatre:
-- "own profile update" lets anybody write their own row, so anybody could
-- set their own role to 'admin' and take the platform. Privilege is
-- granted downwards by an admin, never claimed upwards by its holder.
create or replace function public.protect_feature_flags()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    if new.feature_flags is distinct from old.feature_flags then new.feature_flags := old.feature_flags; end if;
    if new.status is distinct from old.status then new.status := old.status; end if;
    if new.role is distinct from old.role then new.role := old.role; end if;
  end if;
  return new;
end $$;
drop trigger if exists protect_feature_flags on public.profiles;
create trigger protect_feature_flags before update on public.profiles
  for each row execute function public.protect_feature_flags();

alter table public.profiles enable row level security;
drop policy if exists "own profile read"   on public.profiles;
drop policy if exists "own profile insert" on public.profiles;
drop policy if exists "own profile update" on public.profiles;
drop policy if exists "profiles dev read"   on public.profiles;
drop policy if exists "profiles dev update" on public.profiles;
create policy "own profile read"   on public.profiles for select using (auth.uid() = id);
create policy "own profile insert" on public.profiles for insert with check (auth.uid() = id);
create policy "own profile update" on public.profiles for update using (auth.uid() = id);
-- the developer can list every profile (Users panel) and grant feature flags
create policy "profiles dev read" on public.profiles for select
  using (public.is_admin());
create policy "profiles dev update" on public.profiles for update
  using  (public.is_admin())
  with check (public.is_admin());

-- Avatar + cross-device notification state. `notif_seen` holds the last-seen
-- timestamps ({wall, chat}) so reading on the iPad clears the laptop too.
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists notif_seen jsonb default '{}'::jsonb;
-- every signed-in member may read another member's public card (name + avatar)
-- so the wall and chat can show who is speaking
drop policy if exists "profiles card read" on public.profiles;
create policy "profiles card read" on public.profiles for select using (auth.role() = 'authenticated');

-- ---------- 2) ATTEMPTS (completed runs) ----------
create table if not exists public.attempts (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  payload jsonb not null,
  created_at timestamptz default now()
);
create index if not exists attempts_user_idx on public.attempts (user_id, created_at desc);
alter table public.attempts enable row level security;
drop policy if exists "own attempts read"   on public.attempts;
drop policy if exists "own attempts insert" on public.attempts;
drop policy if exists "own attempts delete" on public.attempts;
create policy "own attempts read"   on public.attempts for select using (auth.uid() = user_id);
create policy "own attempts insert" on public.attempts for insert with check (auth.uid() = user_id);
create policy "own attempts delete" on public.attempts for delete using (auth.uid() = user_id);

-- ---------- 3) PAPERS (published content) ----------
create table if not exists public.papers (
  id text primary key,
  meta jsonb not null,
  updated_at timestamptz default now()
);
alter table public.papers enable row level security;
drop policy if exists "papers public read" on public.papers;
drop policy if exists "papers dev write"   on public.papers;
create policy "papers public read" on public.papers for select using (true);
create policy "papers dev write" on public.papers for all
  using  (public.is_editor())
  with check (public.is_editor());

-- ---------- 4) IN-PROGRESS SESSIONS (resume half-finished papers) ----------
create table if not exists public.sessions (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,                    -- paperId:kind:mode
  state jsonb not null,                 -- answers, index, flags, etc.
  updated_at timestamptz default now(),
  primary key (user_id, key)
);
alter table public.sessions enable row level security;
drop policy if exists "own sessions all" on public.sessions;
create policy "own sessions all" on public.sessions for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- 5) NOTES (per-question personal notes) ----------
create table if not exists public.notes (
  user_id uuid not null references auth.users(id) on delete cascade,
  question_key text not null,           -- paperId:kind:number
  body text not null,
  updated_at timestamptz default now(),
  primary key (user_id, question_key)
);
alter table public.notes enable row level security;
drop policy if exists "own notes all" on public.notes;
create policy "own notes all" on public.notes for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- 6) CUSTOM CURRICULUM (developer-added categories/sections/topics) ----------
-- A single row (id = 'default') holding the developer's additions, merged
-- on top of the static data/syllabus.json in the app.
create table if not exists public.curriculum (
  id text primary key default 'default',
  data jsonb not null default '{"categories":[]}'::jsonb,
  updated_at timestamptz default now()
);
alter table public.curriculum enable row level security;
drop policy if exists "curriculum public read" on public.curriculum;
drop policy if exists "curriculum dev write"   on public.curriculum;
create policy "curriculum public read" on public.curriculum for select using (true);
create policy "curriculum dev write" on public.curriculum for all
  using  (public.is_editor())
  with check (public.is_editor());

-- ---------- 7) AI EXPLANATION CACHE (generated once, reused by everyone) ----------
create table if not exists public.ai_explanations (
  question_key text primary key,        -- paperId:kind:number
  provider text,
  body text not null,
  created_at timestamptz default now()
);
alter table public.ai_explanations enable row level security;
drop policy if exists "ai cache read"  on public.ai_explanations;
drop policy if exists "ai cache write" on public.ai_explanations;
-- any signed-in user may read/write the shared cache (the function guards content)
create policy "ai cache read"  on public.ai_explanations for select using (auth.role() = 'authenticated');
create policy "ai cache write" on public.ai_explanations for all
  using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

-- ---------- 8) AI USAGE (per-user daily counter for free-tier safety) ----------
create table if not exists public.ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  count integer not null default 0,
  primary key (user_id, day)
);
alter table public.ai_usage enable row level security;
drop policy if exists "own usage all" on public.ai_usage;
drop policy if exists "usage dev read" on public.ai_usage;
create policy "own usage all" on public.ai_usage for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- the developer can read everyone's AI usage (Users panel analytics)
create policy "usage dev read" on public.ai_usage for select
  using (public.is_admin());

-- atomically increment today's counter and return the new value
create or replace function public.bump_ai_usage(p_limit integer)
returns integer language plpgsql security definer as $$
declare v_count integer;
begin
  insert into public.ai_usage (user_id, day, count)
  values (auth.uid(), current_date, 1)
  on conflict (user_id, day) do update set count = public.ai_usage.count + 1
  returning count into v_count;
  return v_count;
end; $$;

-- ---------- 8b) AI SAVES (per-user saved chats, charts, infographics, mind maps, summaries) ----------
create table if not exists public.ai_saves (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  question_key text,                    -- paperId:kind:number (null for loose items)
  paper_title text,
  kind text not null,                   -- chat | chart | infographic | tree | mindmap | summary
  title text,
  content text,                         -- markdown / svg / html / json transcript
  mime text,
  created_at timestamptz default now()
);
create index if not exists ai_saves_user_idx on public.ai_saves (user_id, created_at desc);
create index if not exists ai_saves_q_idx on public.ai_saves (user_id, question_key);
alter table public.ai_saves enable row level security;
drop policy if exists "own ai_saves all" on public.ai_saves;
create policy "own ai_saves all" on public.ai_saves for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- 8c) QUESTION EDITS (developer flag + explanation override, shown to everyone) ----------
create table if not exists public.question_edits (
  question_key text primary key,        -- paperId:kind:number
  flagged boolean default false,
  flag_note text,
  explanation text,                     -- editor's correction / override
  updated_by text,
  updated_at timestamptz default now()
);
alter table public.question_edits enable row level security;
drop policy if exists "qedits public read" on public.question_edits;
drop policy if exists "qedits dev write"   on public.question_edits;
create policy "qedits public read" on public.question_edits for select using (true);
create policy "qedits dev write" on public.question_edits for all
  using  (public.is_editor())
  with check (public.is_editor());

-- ---------- 8d) USER QUESTION EDITS (each user's personal flag / note + simulator exclusion) ----------
-- Everyone can flag an answer they think is wrong and add a private note,
-- without touching the developer's global question_edits. The `excluded`
-- flag also tells the adaptive exam simulator to disregard a question when
-- scoring that user's performance. `resolved` is set by the developer in
-- the Question review workshop once the flag has been dealt with.
create table if not exists public.user_question_edits (
  user_id uuid not null references auth.users(id) on delete cascade,
  question_key text not null,           -- paperId:kind:number
  flagged boolean default false,
  flag_note text,
  explanation text,
  excluded boolean default false,       -- simulator: don't count this question for me
  resolved boolean default false,       -- developer has reviewed/fixed this flag
  updated_at timestamptz default now(),
  primary key (user_id, question_key)
);
alter table public.user_question_edits add column if not exists resolved boolean default false;
create index if not exists uqe_excluded_idx on public.user_question_edits (user_id) where excluded;
create index if not exists uqe_flagged_idx on public.user_question_edits (question_key) where flagged and not resolved;
alter table public.user_question_edits enable row level security;
drop policy if exists "own uqe all" on public.user_question_edits;
drop policy if exists "uqe dev read"   on public.user_question_edits;
drop policy if exists "uqe dev update" on public.user_question_edits;
create policy "own uqe all" on public.user_question_edits for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- the developer sees every user's flags (Question review workshop) and can
-- mark them resolved after fixing the question
create policy "uqe dev read" on public.user_question_edits for select
  using (public.is_editor());
create policy "uqe dev update" on public.user_question_edits for update
  using  (public.is_editor())
  with check (public.is_editor());

-- Any signed-in user can fetch the set of question keys currently flagged
-- as wrong by ANY user and not yet resolved — the simulator keeps these out
-- of new mocks until the developer fixes them. security definer so users
-- don't need read access to each other's rows; only keys are exposed.
create or replace function public.list_flagged_keys()
returns setof text language sql security definer stable as $$
  select distinct question_key from public.user_question_edits
  where flagged and not resolved
$$;

-- ---------- 8e) FLASHCARD DECKS (developer-published, everyone reads) ----------
create table if not exists public.flashcard_decks (
  id text primary key,
  meta jsonb not null,                  -- { id, title, source, cardCount, content:{topic,cards[]} }
  updated_at timestamptz default now()
);
alter table public.flashcard_decks enable row level security;
drop policy if exists "decks public read" on public.flashcard_decks;
drop policy if exists "decks dev write"   on public.flashcard_decks;
create policy "decks public read" on public.flashcard_decks for select using (true);
create policy "decks dev write" on public.flashcard_decks for all
  using  (public.is_editor())
  with check (public.is_editor());

-- ---------- 8f) FLASHCARD PROGRESS (per-user SM-2 schedule, saved card-by-card) ----------
create table if not exists public.flashcard_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  deck_id text not null,
  card_id text not null,
  due date,
  interval integer default 0,           -- days
  ease real default 2.5,                -- SM-2 ease factor
  reps integer default 0,
  lapses integer default 0,
  updated_at timestamptz default now(),
  primary key (user_id, deck_id, card_id)
);
create index if not exists fcp_due_idx on public.flashcard_progress (user_id, due);
alter table public.flashcard_progress enable row level security;
drop policy if exists "own fcp all" on public.flashcard_progress;
create policy "own fcp all" on public.flashcard_progress for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- 8g) APP CONFIG (single-row docs: the exam blueprint, etc.) ----------
create table if not exists public.app_config (
  id text primary key,                  -- e.g. 'blueprint'
  data jsonb not null,
  updated_at timestamptz default now()
);
alter table public.app_config enable row level security;
drop policy if exists "config public read" on public.app_config;
drop policy if exists "config dev write"   on public.app_config;
create policy "config public read" on public.app_config for select using (true);
create policy "config dev write" on public.app_config for all
  using  (public.is_admin())
  with check (public.is_admin());

-- ---------- 8h) MOCK RESULTS (adaptive simulator runs, per-user) ----------
create table if not exists public.mock_results (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  payload jsonb not null,               -- score, per-bucket accuracy, question keys used, excluded keys
  created_at timestamptz default now()
);
create index if not exists mock_user_idx on public.mock_results (user_id, created_at desc);
alter table public.mock_results enable row level security;
drop policy if exists "own mock all"    on public.mock_results;
drop policy if exists "own mock read"   on public.mock_results;
drop policy if exists "own mock insert" on public.mock_results;
drop policy if exists "own mock delete" on public.mock_results;
create policy "own mock read"   on public.mock_results for select using (auth.uid() = user_id);
create policy "own mock insert" on public.mock_results for insert with check (auth.uid() = user_id);
create policy "own mock delete" on public.mock_results for delete using (auth.uid() = user_id);

-- ---------- 8i) REVIEW ITEMS (wrong SBA/EMQ auto-converted into spaced review, per-user) ----------
create table if not exists public.review_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  question_key text not null,           -- paperId:kind:number
  paper_title text,
  due date,
  interval integer default 0,           -- days
  ease real default 2.5,
  reps integer default 0,
  lapses integer default 0,
  wrong_count integer default 1,
  streak integer default 0,             -- consecutive correct on review → graduate at 2
  updated_at timestamptz default now(),
  primary key (user_id, question_key)
);
alter table public.review_items add column if not exists streak integer default 0;
create index if not exists review_due_idx on public.review_items (user_id, due);
alter table public.review_items enable row level security;
drop policy if exists "own review all" on public.review_items;
create policy "own review all" on public.review_items for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- 8j) AI TOKEN USAGE (true token metering → per-user billing) ----------
-- One row per user × day × provider × model × feature, incremented by the
-- server with the EXACT token counts each API reported (Gemini
-- usageMetadata / Anthropic usage). This is the billing source of truth.
-- `feature` records WHICH mechanism spent it (tutor / coach / flashcards /
-- study_aids) so a user can see their own spend broken down by activity.
create table if not exists public.ai_token_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  provider text not null,               -- 'gemini' | 'claude'
  model text not null,                  -- exact model id that answered
  calls integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  updated_at timestamptz default now(),
  primary key (user_id, day, provider, model)
);
-- add the feature column + fold it into the primary key (safe on existing
-- data: every current row gets feature='tutor', so the wider key stays
-- unique). Guarded so re-running the whole file is idempotent.
alter table public.ai_token_usage add column if not exists feature text not null default 'tutor';
do $$
begin
  if not exists (
    select 1 from information_schema.key_column_usage
    where table_schema = 'public' and constraint_name = 'ai_token_usage_pkey' and column_name = 'feature'
  ) then
    alter table public.ai_token_usage drop constraint if exists ai_token_usage_pkey;
    alter table public.ai_token_usage add primary key (user_id, day, provider, model, feature);
  end if;
end $$;
create index if not exists atu_day_idx on public.ai_token_usage (day);
alter table public.ai_token_usage enable row level security;
drop policy if exists "own tokens read" on public.ai_token_usage;
drop policy if exists "tokens dev read" on public.ai_token_usage;
create policy "own tokens read" on public.ai_token_usage for select using (auth.uid() = user_id);
-- the developer reads everyone's metered tokens (Users panel + invoices)
create policy "tokens dev read" on public.ai_token_usage for select
  using (public.is_admin());

-- Writes happen ONLY through this RPC (no insert/update policies above), so
-- a client can never inflate or shrink its own meter. security definer +
-- auth.uid() ties the row to the verified caller. Two signatures: the
-- 5-arg one carries the feature; the old 4-arg one delegates as 'tutor'
-- so an un-migrated deployment keeps working.
create or replace function public.log_ai_tokens(p_provider text, p_model text, p_input integer, p_output integer, p_feature text)
returns void language plpgsql security definer as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.ai_token_usage (user_id, day, provider, model, feature, calls, input_tokens, output_tokens)
  values (auth.uid(), current_date, p_provider, p_model, coalesce(nullif(p_feature, ''), 'tutor'), 1,
          greatest(coalesce(p_input, 0), 0), greatest(coalesce(p_output, 0), 0))
  on conflict (user_id, day, provider, model, feature) do update
    set calls         = public.ai_token_usage.calls + 1,
        input_tokens  = public.ai_token_usage.input_tokens  + excluded.input_tokens,
        output_tokens = public.ai_token_usage.output_tokens + excluded.output_tokens,
        updated_at    = now();
end; $$;
create or replace function public.log_ai_tokens(p_provider text, p_model text, p_input integer, p_output integer)
returns void language plpgsql security definer as $$
begin
  perform public.log_ai_tokens(p_provider, p_model, p_input, p_output, 'tutor');
end; $$;

-- Eligible-user COUNTS per shared-cost split policy, so a normal user can
-- compute their 1/N share of a shared pool WITHOUT reading anyone else's
-- profile (returns only counts — no PII). security definer + stable.
create or replace function public.ai_eligible_counts()
returns jsonb language sql security definer stable as $$
  select jsonb_build_object(
    'all', greatest((select count(*) from public.profiles), 1),
    'simulator', greatest((select count(*) from public.profiles
        where coalesce((feature_flags ->> 'simulator')::boolean, false)
           or role = 'admin'
           or lower(email) = 'ayeshmantha@gmail.com'), 1),
    'dev', 1
  );
$$;

-- ---------- 8k) QUESTION STATS (empirical difficulty — every answer, all users) ----------
-- One row per question. Every scored answer anywhere (study, exam, simulator)
-- increments these via the RPC below, so difficulty stops being a text
-- heuristic and becomes measured cohort performance.
create table if not exists public.question_stats (
  question_key text primary key,        -- paperId:kind:number
  attempts integer not null default 0,
  correct integer not null default 0,
  total_time_sec bigint not null default 0,   -- summed answering time (pacing norm)
  updated_at timestamptz default now()
);
alter table public.question_stats enable row level security;
drop policy if exists "qstats read" on public.question_stats;
create policy "qstats read" on public.question_stats for select using (auth.role() = 'authenticated');
-- Batched write path: one call per finished paper, an array of
-- {k, ok, t} objects. security definer — no direct insert/update policy.
create or replace function public.bump_question_stats(p_rows jsonb)
returns void language plpgsql security definer as $$
declare r jsonb;
begin
  if auth.uid() is null then return; end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    insert into public.question_stats (question_key, attempts, correct, total_time_sec)
    values (r->>'k', 1, case when (r->>'ok')::boolean then 1 else 0 end,
            greatest(least(coalesce((r->>'t')::int, 0), 600), 0))
    on conflict (question_key) do update
      set attempts = public.question_stats.attempts + 1,
          correct  = public.question_stats.correct + excluded.correct,
          total_time_sec = public.question_stats.total_time_sec + excluded.total_time_sec,
          updated_at = now();
  end loop;
end; $$;

-- ---------- 8l) COHORT SCORES (anonymous mock percentages → percentile curve) ----------
create table if not exists public.cohort_scores (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  percent integer not null,
  day date not null default current_date
);
create index if not exists cohort_day_idx on public.cohort_scores (day);
alter table public.cohort_scores enable row level security;
drop policy if exists "cohort read"   on public.cohort_scores;
drop policy if exists "cohort insert" on public.cohort_scores;
-- every signed-in user reads the whole (anonymous in the UI) distribution
create policy "cohort read" on public.cohort_scores for select using (auth.role() = 'authenticated');
create policy "cohort insert" on public.cohort_scores for insert with check (auth.uid() = user_id);

-- ---------- 8m) QUESTION EVENTS (full interaction tracking — cohort consented) ----------
-- Batched behavioural events: views, answer changes, strike-throughs,
-- time-on-question, AI questions asked. Feeds the behaviour-insights AI
-- analysis and the empirical difficulty picture.
create table if not exists public.question_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  question_key text,
  mode text,                            -- study | exam | simulator | review
  event text not null,                  -- view | answer | change | strike | flag | ai_ask | reveal
  data jsonb,
  created_at timestamptz default now()
);
create index if not exists qev_q_idx on public.question_events (question_key, created_at desc);
create index if not exists qev_user_idx on public.question_events (user_id, created_at desc);
alter table public.question_events enable row level security;
drop policy if exists "own events insert" on public.question_events;
drop policy if exists "events dev read"   on public.question_events;
create policy "own events insert" on public.question_events for insert with check (auth.uid() = user_id);
create policy "events dev read" on public.question_events for select
  using (public.is_editor());

-- ---------- 8n) QUESTION TAGS (AI-assigned topic tags → precise selection) ----------
create table if not exists public.question_tags (
  question_key text primary key,        -- paperId:kind:number
  topic text,                           -- canonical blueprint topic / theme
  category text,
  guideline text,                       -- e.g. "GTG 72", "NICE NG201"
  tags jsonb default '[]'::jsonb,       -- extra keywords
  difficulty_est real,                  -- AI's 0-1 estimate (cold-start only)
  tagged_by text,                       -- model that produced the tag
  updated_at timestamptz default now()
);
alter table public.question_tags enable row level security;
drop policy if exists "qtags read"      on public.question_tags;
drop policy if exists "qtags dev write" on public.question_tags;
create policy "qtags read" on public.question_tags for select using (auth.role() = 'authenticated');
create policy "qtags dev write" on public.question_tags for all
  using  (public.is_editor())
  with check (public.is_editor());

-- ---------- 8o) USER DECKS (personal flashcard decks, e.g. AI cards from wrong answers) ----------
create table if not exists public.user_decks (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  meta jsonb not null,                  -- same shape as flashcard_decks.meta
  updated_at timestamptz default now(),
  primary key (user_id, id)
);
alter table public.user_decks enable row level security;
drop policy if exists "own user_decks all" on public.user_decks;
create policy "own user_decks all" on public.user_decks for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- 8p) AI SHARED USAGE (platform AI jobs billed as a shared pool) ----------
-- Batch jobs the developer runs for everyone (question tagging, behaviour
-- insights, audits) are metered here per feature × day × model, then the
-- invoice engine splits each pool's cost across the eligible users
-- (all users, or simulator users only — chosen per feature in the AI panel).
create table if not exists public.ai_shared_usage (
  feature text not null,                -- e.g. question_tagger | behaviour_insights
  day date not null,
  provider text not null,
  model text not null,
  calls integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  updated_at timestamptz default now(),
  primary key (feature, day, provider, model)
);
alter table public.ai_shared_usage enable row level security;
drop policy if exists "shared usage read" on public.ai_shared_usage;
-- all signed-in users may read (their invoice shows their share transparently)
create policy "shared usage read" on public.ai_shared_usage for select using (auth.role() = 'authenticated');
-- writes only through the RPC, and only for the developer's account
create or replace function public.log_ai_shared(p_feature text, p_provider text, p_model text, p_input integer, p_output integer)
returns void language plpgsql security definer as $$
begin
  if not public.is_admin() then return; end if;
  insert into public.ai_shared_usage (feature, day, provider, model, calls, input_tokens, output_tokens)
  values (p_feature, current_date, p_provider, p_model, 1,
          greatest(coalesce(p_input, 0), 0), greatest(coalesce(p_output, 0), 0))
  on conflict (feature, day, provider, model) do update
    set calls         = public.ai_shared_usage.calls + 1,
        input_tokens  = public.ai_shared_usage.input_tokens  + excluded.input_tokens,
        output_tokens = public.ai_shared_usage.output_tokens + excluded.output_tokens,
        updated_at    = now();
end; $$;

-- ---------- 8q) QUESTION EDIT PROPOSALS (peer review → developer approval) ----------
-- Any signed-in user can review a flagged question and PROPOSE a corrected
-- version. Nothing changes for anyone until the developer approves it in
-- the Question review workshop (which shows the flaggers' and reviewer's
-- identities). status: pending | approved | rejected.
create table if not exists public.question_edit_proposals (
  id bigint generated always as identity primary key,
  question_key text not null,           -- paperId:kind:number
  reviewer_id uuid not null references auth.users(id) on delete cascade,
  proposed jsonb not null,              -- { stem, lead, theme, options[], answer, rationale }
  note text,                            -- reviewer's reasoning / guideline cite
  status text not null default 'pending',
  decided_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists qep_status_idx on public.question_edit_proposals (status, created_at desc);
alter table public.question_edit_proposals enable row level security;
drop policy if exists "qep own insert" on public.question_edit_proposals;
drop policy if exists "qep own read"   on public.question_edit_proposals;
drop policy if exists "qep dev read"   on public.question_edit_proposals;
drop policy if exists "qep dev update" on public.question_edit_proposals;
create policy "qep own insert" on public.question_edit_proposals for insert
  with check (auth.uid() = reviewer_id);
create policy "qep own read" on public.question_edit_proposals for select using (auth.uid() = reviewer_id);
create policy "qep dev read" on public.question_edit_proposals for select
  using (public.is_editor());
create policy "qep dev update" on public.question_edit_proposals for update
  using  (public.is_editor())
  with check (public.is_editor());

-- Flagged questions WITH their (anonymous) reasons, for the peer-review tab:
-- keys + notes only — flaggers' identities are visible to the developer alone.
create or replace function public.list_flagged_details()
returns table (question_key text, notes text[]) language sql security definer stable as $$
  select question_key,
         array_remove(array_agg(distinct nullif(trim(flag_note), '')), null)
  from (
    select question_key, flag_note from public.user_question_edits where flagged and not resolved
    union all
    select question_key, flag_note from public.question_edits where flagged
  ) f
  group by question_key
$$;

-- ---------- 8r) ESSAY PAPERS (developer-published SAQ/SEQ mock papers) ----------
create table if not exists public.essay_papers (
  id text primary key,
  meta jsonb not null,                  -- { id, paperNumber, paperLabel, sections[…], … }
  updated_at timestamptz default now()
);
alter table public.essay_papers enable row level security;
drop policy if exists "essay papers read"  on public.essay_papers;
drop policy if exists "essay papers write" on public.essay_papers;
create policy "essay papers read" on public.essay_papers for select using (true);
create policy "essay papers write" on public.essay_papers for all
  using  (public.is_editor())
  with check (public.is_editor());

-- ---------- 8s) ESSAY FEEDBACK (per-user corrected-answer reports) ----------
-- The marking is done in a separate Claude project that returns a JSON
-- report (schema ogr-essay-feedback-v1); each user uploads their own here
-- (the developer's are auto-imported from Drive). One row per question code
-- per user, latest upload wins.
create table if not exists public.essay_feedback (
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null,                   -- question code, e.g. M03-Q5
  data jsonb not null,                  -- the full feedback report
  paper text,                           -- derived paper id (M03)
  percent integer,                      -- quick-access score for lists/graphs
  band text,
  created_at timestamptz default now(),
  primary key (user_id, code)
);
create index if not exists ef_user_idx on public.essay_feedback (user_id, created_at desc);
alter table public.essay_feedback enable row level security;
drop policy if exists "own essay feedback all" on public.essay_feedback;
drop policy if exists "essay feedback dev read" on public.essay_feedback;
create policy "own essay feedback all" on public.essay_feedback for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "essay feedback dev read" on public.essay_feedback for select
  using (public.is_admin());

-- ---------- 8c) Tea-room discussions (shared among approved users) ----------
-- "Discuss with friends": any question whose rationale is worth chewing over
-- at tea time is posted to a shared board. Every approved candidate can read
-- the board and reply; you can only delete your own posts/replies.
create table if not exists public.discussions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  author_name text,
  question_key text,                    -- paperId:kind:number (nullable — free topics allowed)
  paper_title text,
  answer_text text,                     -- the correct answer, for context
  rationale text,                       -- the rationale / hook being discussed
  question jsonb,                       -- FULL question snapshot (stem, options, answer, hook)
  topic text not null,                  -- the poster's prompt: "why is this the answer?"
  created_at timestamptz default now()
);
alter table public.discussions add column if not exists question jsonb;
create index if not exists disc_created_idx on public.discussions (created_at desc);
alter table public.discussions enable row level security;
drop policy if exists "discussions read" on public.discussions;
drop policy if exists "discussions insert" on public.discussions;
drop policy if exists "discussions own delete" on public.discussions;
create policy "discussions read" on public.discussions for select using (auth.role() = 'authenticated');
create policy "discussions insert" on public.discussions for insert with check (auth.uid() = user_id);
create policy "discussions own delete" on public.discussions for delete using (auth.uid() = user_id);

create table if not exists public.discussion_replies (
  id uuid primary key default gen_random_uuid(),
  discussion_id uuid not null references public.discussions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  author_name text,
  body text not null,
  created_at timestamptz default now()
);
create index if not exists disc_reply_idx on public.discussion_replies (discussion_id, created_at);

-- Reply counts are kept on the thread row by a trigger. Without this the app
-- had to read EVERY reply row just to draw "12 comments" badges — an unbounded
-- query that grew with the board. One integer column removes it entirely.
alter table public.discussions add column if not exists reply_count integer not null default 0;
create or replace function public.bump_discussion_replies()
returns trigger language plpgsql security definer as $$
begin
  if TG_OP = 'INSERT' then
    update public.discussions set reply_count = reply_count + 1 where id = new.discussion_id;
    return new;
  elsif TG_OP = 'DELETE' then
    update public.discussions set reply_count = greatest(0, reply_count - 1) where id = old.discussion_id;
    return old;
  end if;
  return null;
end; $$;
drop trigger if exists on_discussion_reply on public.discussion_replies;
create trigger on_discussion_reply
  after insert or delete on public.discussion_replies
  for each row execute function public.bump_discussion_replies();
-- backfill for boards created before the column existed
update public.discussions d
   set reply_count = (select count(*) from public.discussion_replies r where r.discussion_id = d.id)
 where d.reply_count = 0;
alter table public.discussion_replies enable row level security;
drop policy if exists "disc replies read" on public.discussion_replies;
drop policy if exists "disc replies insert" on public.discussion_replies;
drop policy if exists "disc replies own delete" on public.discussion_replies;
create policy "disc replies read" on public.discussion_replies for select using (auth.role() = 'authenticated');
create policy "disc replies insert" on public.discussion_replies for insert with check (auth.uid() = user_id);
create policy "disc replies own delete" on public.discussion_replies for delete using (auth.uid() = user_id);

-- ---------- 8c-2) Tea room v2: wall posts, reactions, threaded comments ----------
-- The board grew from a text list into a study wall: posts carry media
-- (photos, screenshots, files), comments nest one level like Facebook, and
-- reactions are counted on the row so a feed costs no extra query.
alter table public.discussions add column if not exists kind text default 'post';        -- post | question
alter table public.discussions add column if not exists media jsonb default '[]'::jsonb; -- [{url,type,name,size}]
alter table public.discussions add column if not exists reaction_count integer not null default 0;
alter table public.discussions add column if not exists edited_at timestamptz;
alter table public.discussion_replies add column if not exists parent_id uuid references public.discussion_replies(id) on delete cascade;
alter table public.discussion_replies add column if not exists media jsonb default '[]'::jsonb;
create index if not exists disc_reply_parent_idx on public.discussion_replies (parent_id);

create table if not exists public.post_reactions (
  post_id uuid not null references public.discussions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null default '👍',
  created_at timestamptz default now(),
  primary key (post_id, user_id)
);
alter table public.post_reactions enable row level security;
drop policy if exists "reactions read" on public.post_reactions;
drop policy if exists "reactions own write" on public.post_reactions;
create policy "reactions read" on public.post_reactions for select using (auth.role() = 'authenticated');
create policy "reactions own write" on public.post_reactions for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create or replace function public.bump_post_reactions()
returns trigger language plpgsql security definer as $$
begin
  if TG_OP = 'INSERT' then
    update public.discussions set reaction_count = reaction_count + 1 where id = new.post_id;
    return new;
  elsif TG_OP = 'DELETE' then
    update public.discussions set reaction_count = greatest(0, reaction_count - 1) where id = old.post_id;
    return old;
  end if;
  return null;
end; $$;
drop trigger if exists on_post_reaction on public.post_reactions;
create trigger on_post_reaction after insert or delete on public.post_reactions
  for each row execute function public.bump_post_reactions();

-- ---------- 8c-3) Chat rooms (direct + group) ----------
create table if not exists public.chat_rooms (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'group',          -- direct | group
  title text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz default now(),
  last_message_at timestamptz default now()
);
create table if not exists public.chat_members (
  room_id uuid not null references public.chat_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text,
  joined_at timestamptz default now(),
  last_read_at timestamptz default now(),
  primary key (room_id, user_id)
);
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.chat_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  author_name text,
  body text,
  media jsonb default '[]'::jsonb,
  created_at timestamptz default now()
);
create index if not exists chat_msg_idx on public.chat_messages (room_id, created_at desc);
create index if not exists chat_room_recent_idx on public.chat_rooms (last_message_at desc);

-- Membership check as SECURITY DEFINER so the policies below can reference
-- membership without chat_members' own policy recursing into itself.
create or replace function public.is_room_member(r uuid)
returns boolean language sql security definer stable as $$
  select exists (select 1 from public.chat_members m where m.room_id = r and m.user_id = auth.uid());
$$;

alter table public.chat_rooms enable row level security;
alter table public.chat_members enable row level security;
alter table public.chat_messages enable row level security;
drop policy if exists "rooms read" on public.chat_rooms;
drop policy if exists "rooms insert" on public.chat_rooms;
drop policy if exists "rooms update" on public.chat_rooms;
-- The creator must also be able to READ the row: `insert ... returning` runs
-- the SELECT policy, and at that instant no membership row exists yet — which
-- is what produced "new row violates row-level security policy".
create policy "rooms read" on public.chat_rooms for select
  using (public.is_room_member(id) or created_by = auth.uid());
create policy "rooms insert" on public.chat_rooms for insert with check (auth.uid() = created_by);
create policy "rooms update" on public.chat_rooms for update using (public.is_room_member(id));
drop policy if exists "members read" on public.chat_members;
drop policy if exists "members insert" on public.chat_members;
drop policy if exists "members own update" on public.chat_members;
drop policy if exists "members own delete" on public.chat_members;
create policy "members read" on public.chat_members for select using (public.is_room_member(room_id));
-- you may add yourself, anyone to a room you already belong to, or anyone to
-- a room you just created (own membership row isn't visible mid-statement)
create or replace function public.is_room_creator(r uuid)
returns boolean language sql security definer stable as $$
  select exists (select 1 from public.chat_rooms c where c.id = r and c.created_by = auth.uid());
$$;
create policy "members insert" on public.chat_members for insert
  with check (auth.uid() = user_id or public.is_room_member(room_id) or public.is_room_creator(room_id));
create policy "members own update" on public.chat_members for update using (auth.uid() = user_id);
create policy "members own delete" on public.chat_members for delete using (auth.uid() = user_id);
drop policy if exists "messages read" on public.chat_messages;
drop policy if exists "messages insert" on public.chat_messages;
drop policy if exists "messages own delete" on public.chat_messages;
create policy "messages read" on public.chat_messages for select using (public.is_room_member(room_id));
create policy "messages insert" on public.chat_messages for insert
  with check (auth.uid() = user_id and public.is_room_member(room_id));
create policy "messages own delete" on public.chat_messages for delete using (auth.uid() = user_id);

create or replace function public.touch_room()
returns trigger language plpgsql security definer as $$
begin
  update public.chat_rooms set last_message_at = now() where id = new.room_id;
  return new;
end; $$;
drop trigger if exists on_chat_message on public.chat_messages;
create trigger on_chat_message after insert on public.chat_messages
  for each row execute function public.touch_room();

-- ---------- 8c-4) Storage for tea-room media ----------
insert into storage.buckets (id, name, public)
  values ('tearoom', 'tearoom', true)
  on conflict (id) do nothing;
insert into storage.buckets (id, name, public)
  values ('avatars', 'avatars', true)
  on conflict (id) do nothing;
drop policy if exists "avatars read" on storage.objects;
drop policy if exists "avatars upload" on storage.objects;
create policy "avatars read" on storage.objects for select using (bucket_id = 'avatars');
create policy "avatars upload" on storage.objects for all
  using (bucket_id = 'avatars' and auth.role() = 'authenticated')
  with check (bucket_id = 'avatars' and auth.role() = 'authenticated');
drop policy if exists "tearoom read" on storage.objects;
drop policy if exists "tearoom upload" on storage.objects;
drop policy if exists "tearoom own delete" on storage.objects;
create policy "tearoom read" on storage.objects for select using (bucket_id = 'tearoom');
create policy "tearoom upload" on storage.objects for insert
  with check (bucket_id = 'tearoom' and auth.role() = 'authenticated');
create policy "tearoom own delete" on storage.objects for delete
  using (bucket_id = 'tearoom' and owner = auth.uid());

-- ---------- 8d) User-designed study notes (private, tag + hook indexed) ----------
-- A memory hook is meaningless without the concept it hangs on. These notes let
-- a candidate write their own study note, attach AI-style topic tags and a
-- memory hook, and find it later by searching the tags. Private to each user.
create table if not exists public.user_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text,
  hook text,                            -- the memory hook / mnemonic
  tags text[] default '{}',             -- topic tags for meaning + search
  question_key text,                    -- optional link back to a question
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists user_notes_idx on public.user_notes (user_id, updated_at desc);
alter table public.user_notes enable row level security;
drop policy if exists "own user_notes all" on public.user_notes;
create policy "own user_notes all" on public.user_notes for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- 9) Auto-create a profile row on sign-up ----------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer as $$
begin
  insert into public.profiles (id, name, email, position)
  values (new.id,
          coalesce(new.raw_user_meta_data ->> 'name', new.email),
          new.email,
          coalesce(new.raw_user_meta_data ->> 'position', 'Registrar'))
  on conflict (id) do nothing;
  return new;
end; $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- 10) CPD (TOG true/false self-assessment) ----------
-- One row per published volume, schema ogr-cpd-v1. Readable by everyone
-- (the Library only shows the section to users the developer has granted
-- the `cpd` flag AND who switched it on themselves), writable by the
-- developer alone — the same shape as essay_papers and flashcard_decks.
create table if not exists public.cpd_volumes (
  id text primary key,
  meta jsonb not null,                  -- { id, volume, doi, source, sections[…] }
  updated_at timestamptz default now()
);
alter table public.cpd_volumes enable row level security;
drop policy if exists "cpd read"  on public.cpd_volumes;
drop policy if exists "cpd write" on public.cpd_volumes;
create policy "cpd read" on public.cpd_volumes for select using (true);
create policy "cpd write" on public.cpd_volumes for all
  using  (public.is_editor())
  with check (public.is_editor());

-- Per-user answers. One row per user per question; the latest answer wins,
-- so re-doing a topic simply overwrites and the score stays truthful.
create table if not exists public.cpd_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  qkey text not null,                   -- volumeId:sectionId:questionId
  volume_id text not null,
  section_id text not null,
  answer boolean not null,              -- what the user picked
  correct boolean not null,
  answered_at timestamptz default now(),
  primary key (user_id, qkey)
);
create index if not exists cpdp_user_idx on public.cpd_progress (user_id, volume_id);

-- ogr-cpd-v2 adds SBA questions alongside true/false, so what the user picked
-- is no longer always a boolean. `choice` records the pick for every type
-- ('true'/'false' for TF, the option key for SBA) and `answer` stays for the
-- rows written before this, so existing progress is not lost.
alter table public.cpd_progress add column if not exists choice text;
alter table public.cpd_progress alter column answer drop not null;
alter table public.cpd_progress enable row level security;
drop policy if exists "own cpd progress all" on public.cpd_progress;
create policy "own cpd progress all" on public.cpd_progress for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

/* ============================================================
   v56 — OSCE stations, OSCE attempts, and the prepaid wallet
   Re-run this file after upgrading; every statement is idempotent.
   ============================================================ */

/* ---- OSCE stations: published by the developer, read by everyone ---- */
create table if not exists public.osce_stations (
  id   text primary key,
  meta jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.osce_stations enable row level security;
drop policy if exists "osce stations read"  on public.osce_stations;
drop policy if exists "osce stations write" on public.osce_stations;
create policy "osce stations read" on public.osce_stations for select using (true);
create policy "osce stations write" on public.osce_stations for all
  using  (public.is_editor())
  with check (public.is_editor());

/* ---- one candidate's attempt at one station ---- */
create table if not exists public.osce_attempts (
  id         text primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  station_id text not null,
  payload    jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists osce_attempts_user_idx on public.osce_attempts (user_id, created_at desc);
alter table public.osce_attempts enable row level security;
drop policy if exists "osce attempts own" on public.osce_attempts;
create policy "osce attempts own" on public.osce_attempts for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

/* ---- prepaid top-ups ----
   A row is created by the payer and approved by the site owner. The payer may
   INSERT and READ their own rows but must never be able to UPDATE one — that
   is what stops "pending" being edited into "approved". Only the owner can
   change a status, which is why the balance can be trusted. */
create table if not exists public.credit_topups (
  id         bigserial primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  amount_lkr numeric(12,2) not null check (amount_lkr > 0),
  reference  text default '',
  status     text not null default 'pending' check (status in ('pending','approved','declined')),
  note       text default '',
  slip       text,              -- a small data: URL of the slip, for the approver
  extracted  jsonb,             -- what the reader pulled off it
  created_at timestamptz not null default now()
);
create index if not exists credit_topups_user_idx on public.credit_topups (user_id, created_at desc);
alter table public.credit_topups enable row level security;
drop policy if exists "topups own read"   on public.credit_topups;
drop policy if exists "topups own insert" on public.credit_topups;
drop policy if exists "topups dev all"    on public.credit_topups;
create policy "topups own read"   on public.credit_topups for select using (auth.uid() = user_id);
create policy "topups own insert" on public.credit_topups for insert
  with check (auth.uid() = user_id and status = 'pending');
create policy "topups dev all"    on public.credit_topups for all
  using  (public.is_admin())
  with check (public.is_admin());

/* ============================================================
   v58 — OSCE recordings, kept for 24 hours
   ============================================================ */

/* A private bucket. Every object lives under the owner's uid, and the policy
   below is what enforces it — one candidate can never reach another's tape. */
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('osce-audio', 'osce-audio', false, 26214400,
        array['audio/webm','audio/mp4','audio/aac','audio/ogg','audio/mpeg'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "osce audio own" on storage.objects;
create policy "osce audio own" on storage.objects for all
  to authenticated
  using      (bucket_id = 'osce-audio' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'osce-audio' and (storage.foldername(name))[1] = auth.uid()::text);

/* The app sweeps a user's own recordings older than a day whenever they open
   the OSCE tab, which is enough on its own. If pg_cron is enabled on your
   project, uncomment this to sweep server-side as well — then a recording is
   removed on time even for someone who never comes back.

     create extension if not exists pg_cron;
     select cron.schedule('osce-audio-sweep', '17 3 * * *', $$
       delete from storage.objects
        where bucket_id = 'osce-audio'
          and created_at < now() - interval '24 hours';
     $$);
*/


/* ============================================================
   v59 — OSCE collections
   ------------------------------------------------------------
   A station's bin ("Common bank", "Pera OSCE", …) is one string
   inside its `meta`, so filing a station needs no new column and
   no migration of the rows themselves.

   Filing the whole bank at once is the exception: doing it from
   the browser would mean downloading every station, changing one
   key and writing it all back — megabytes each way to set a
   string. This function does it inside Postgres instead, so the
   "move everything to the Common bank" button costs one call and
   no egress. Pass ids => null to move every station.

   The app falls back to read-modify-write if this function is not
   installed, so running it is an optimisation, not a requirement.
   ============================================================ */

create or replace function public.osce_set_collection(ids text[], coll text)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare n integer;
begin
  update osce_stations
     set meta = jsonb_set(meta, '{collection}', to_jsonb(coll), true)
   where ids is null or id = any(ids);
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.osce_set_collection(text[], text) from public;
grant execute on function public.osce_set_collection(text[], text) to authenticated;


/* ============================================================
   v59 — the OSCE editor moves into the OSCE tab
   ------------------------------------------------------------
   Stations were developer-write-only. The editor is now a tab any
   signed-in candidate can open, so the policy has to let them
   save — but "anyone may edit" and "anyone may delete the bank"
   are very different risks, so they are separated here:

     • insert / update — any signed-in user. Improving a marking
       scheme is the point of opening it up.
     • delete          — the developer alone. A curated bank of
       200 stations must not be removable by one wrong click.

   Every save stamps edited_by / edited_at into the station's meta,
   so a bad edit is attributable and can be put back by hand.
   ============================================================ */

drop policy if exists "osce stations write"  on public.osce_stations;
drop policy if exists "osce stations edit"   on public.osce_stations;
drop policy if exists "osce stations add"    on public.osce_stations;
drop policy if exists "osce stations remove" on public.osce_stations;

create policy "osce stations add" on public.osce_stations for insert
  to authenticated with check (true);

create policy "osce stations edit" on public.osce_stations for update
  to authenticated using (true) with check (true);

create policy "osce stations remove" on public.osce_stations for delete
  to authenticated using (public.is_editor());


/* ============================================================
   v62 — images on OSCE questions
   ------------------------------------------------------------
   A station question can carry a CTG, a partogram, a scan or a
   photograph. The FILES do not live in the station's JSON — a
   base64 CTG inside `meta` would be downloaded by every read of
   the bank, which is the exact cost the card projection was
   built to avoid. The question stores a path; the bytes live
   here.

   The bucket is public-read on purpose. These are teaching
   images shown to every candidate sitting the station, and a
   public object means the runner, the scheme dialog, the editor
   and the printed sheet can all just use the URL — no signing
   round-trip in the middle of a timed station, and nothing that
   expires while somebody is looking at it. Paths carry a random
   id, and Supabase does not allow listing a public bucket
   without credentials, so an object is only reachable by someone
   who has been given its exact URL.

   If you would rather they were private: set `public` to false
   below and swap getPublicUrl for createSignedUrl in
   js/backend.js (uploadOsceImage / osceImageUrl).

   Writes follow the station-editing rule set in v59 — any
   signed-in candidate may add one, only the developer may
   delete.
   ============================================================ */

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('osce-images', 'osce-images', true, 8388608,
        array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update set
  public = true,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "osce images read"   on storage.objects;
drop policy if exists "osce images add"    on storage.objects;
drop policy if exists "osce images remove" on storage.objects;

create policy "osce images read" on storage.objects for select
  using (bucket_id = 'osce-images');

create policy "osce images add" on storage.objects for insert
  to authenticated with check (bucket_id = 'osce-images');

create policy "osce images remove" on storage.objects for delete
  to authenticated
  using (bucket_id = 'osce-images' and public.is_editor());

/* ============================================================
   v72 — OSCE flashcard decks

   A deck is built from ONE attempt: the points that were missed, turned
   into at most fifteen cards. It belongs to the candidate who sat the
   station and to nobody else, so the policy is the same "own rows only"
   shape as osce_attempts.

   The blueprint itself needs no table — it is one key inside the
   existing app_config row with id 'osce', beside the collections.
   ============================================================ */
create table if not exists public.osce_decks (
  id         text primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  attempt_id text,
  payload    jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists osce_decks_user_idx on public.osce_decks (user_id, created_at desc);
alter table public.osce_decks enable row level security;
drop policy if exists "osce decks own" on public.osce_decks;
create policy "osce decks own" on public.osce_decks for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

/* ============================================================
   v73 — a real user number, and credit sent between users

   The reference on a bank slip was derived from the last five digits of
   the user's UUID. That was fine for "put this in the remark field" — a
   human reads it and the developer checks it. It is NOT fine as the
   address for a transfer of money: two UUIDs can end in the same five
   digits, and the wrong person would be credited.

   So the number becomes real: stored, unique, allocated once.
   ============================================================ */
create sequence if not exists public.user_no_seq start 10001;
alter table public.profiles add column if not exists user_no text;
-- existing rows keep a number for ever once given one
update public.profiles set user_no = lpad(nextval('public.user_no_seq')::text, 5, '0')
  where user_no is null;
alter table public.profiles alter column user_no set default lpad(nextval('public.user_no_seq')::text, 5, '0');
create unique index if not exists profiles_user_no_key on public.profiles (user_no);

/* Anyone signed in may look up the NUMBER and NAME of another user — that
   is what makes "send 500 to 10042" possible to confirm before sending.
   Nothing else about the row is exposed.
   DROPPED first: section 41 redefines this view with one more column, and
   `create or replace view` may add columns but never remove them — so on
   any database that has run section 41, re-running this file stopped
   here with "cannot drop columns from view". Section 41 puts it back. */
drop view if exists public.user_directory;
create or replace view public.user_directory as
  select id, user_no, name from public.profiles where user_no is not null;
grant select on public.user_directory to authenticated;

/* A transfer is two rows in the ledger: a negative one for the sender and
   a positive one for the receiver. Keeping it in the same table means the
   balance arithmetic, the statement and the passbook all keep working
   with no change — a transfer simply reads as a debit or a credit.

   The positive-amount check therefore has to go; the amount must still be
   non-zero, and the server is what refuses an overdraft. */
do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'public.credit_topups'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) ilike '%amount_lkr > 0%' limit 1;
  if c is not null then execute format('alter table public.credit_topups drop constraint %I', c); end if;
end $$;
alter table public.credit_topups drop constraint if exists credit_topups_amount_nonzero;
alter table public.credit_topups add constraint credit_topups_amount_nonzero check (amount_lkr <> 0);

-- who the other side of a transfer was, for the passbook
alter table public.credit_topups add column if not exists kind text default 'topup';
alter table public.credit_topups add column if not exists counterparty text;
alter table public.credit_topups add column if not exists transfer_id text;
create index if not exists credit_topups_transfer_idx on public.credit_topups (transfer_id);

/* A user may still only INSERT a pending top-up for themselves. Transfers
   are written by the server with the service key, which bypasses RLS —
   deliberately, because the balance check that authorises them cannot be
   done in the browser. */
drop policy if exists "topups own insert" on public.credit_topups;
create policy "topups own insert" on public.credit_topups for insert
  with check (auth.uid() = user_id and status = 'pending' and amount_lkr > 0 and coalesce(kind,'topup') = 'topup');

/* ============================================================
   v76 — case-based discussion (PGIM Part II long case)
   Re-run this file after upgrading; every statement is idempotent.
   ============================================================ */

/* ---- the case files: published by the developer, read by everyone ----
   Same shape as osce_stations for the same reason — one document per case,
   fetched whole only when a case is opened. */
create table if not exists public.case_files (
  id   text primary key,
  meta jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.case_files enable row level security;
drop policy if exists "cases read"  on public.case_files;
drop policy if exists "cases write" on public.case_files;
create policy "cases read" on public.case_files for select using (true);
create policy "cases write" on public.case_files for all
  using      (public.is_editor())
  with check (public.is_editor());

/* ---- one candidate's discussion of one case ----
   Written BEFORE marking as well as after: a discussion that could not be
   marked is still a discussion that happened, and the row is what lets the
   OSCE tab list it as awaiting marking rather than pretending it never was. */
create table if not exists public.case_attempts (
  id         text primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  case_id    text not null,
  payload    jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists case_attempts_user_idx on public.case_attempts (user_id, created_at desc);
alter table public.case_attempts enable row level security;
drop policy if exists "case attempts own" on public.case_attempts;
create policy "case attempts own" on public.case_attempts for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

/* The case tape reuses the osce-audio bucket under the same uid folder
   (`<uid>/case-<attempt>.webm`), so the existing storage policy and the
   nightly 24-hour sweep both already cover it. Nothing to add here — this
   note exists so the absence is deliberate rather than an oversight. */

/* ============================================================
   v78 — discussions already had elsewhere
   Re-run this file after upgrading; every statement is idempotent.
   ============================================================ */

/* One candidate's record of a case they discussed somewhere else, imported
   as aureum-case-v2 JSON. PRIVATE, unlike case_files: a case_file is
   published material everyone sits, whereas this is the record of one
   person's own conversation, including where they went wrong. */
create table if not exists public.case_discussions (
  id         text primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  payload    jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists case_discussions_user_idx on public.case_discussions (user_id, created_at desc);
alter table public.case_discussions enable row level security;
drop policy if exists "case discussions own" on public.case_discussions;
create policy "case discussions own" on public.case_discussions for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);


/* ============================================================
   v83 — the Created OSCE bank
   Re-run this file after upgrading; every statement is idempotent.
   ------------------------------------------------------------
   Candidates write stations for each other and import them into
   one bin. Nothing here creates a table: a created station is an
   ordinary row in osce_stations whose meta.collection is
   'created', which is exactly what makes every existing feature
   work on it unchanged.

   Insert and update were already open to any signed-in user
   (v59). The one thing that was NOT possible is the thing this
   bank needs: the author taking their own station back out. The
   first version of a station is usually wrong and its author is
   the person who finds out, and until now the only way to remove
   it was to ask the site owner.

   So delete is widened by exactly one case, and no further:

     • the site owner, as before — able to remove anything;
     • otherwise, only a row that IS in the created bin AND was
       stamped with this user's own id when it was imported.

   Both conditions are required. The second alone would let a
   forged meta.created_by reach a curated station; the first alone
   is what we already had. A station somebody else wrote, and every
   station in Common bank / Pera / Galle / SLCOG / PGIM recalls,
   stays as undeletable as it is today.

   Attempts are untouched by a withdrawal — osce_attempts has no
   foreign key to osce_stations, deliberately, so a candidate's
   marks survive the station being taken down.
   ============================================================ */

drop policy if exists "osce stations remove" on public.osce_stations;

create policy "osce stations remove" on public.osce_stations for delete
  to authenticated using (
    public.is_editor()
    or (
      meta ->> 'collection' = 'created'
      and meta ->> 'created_by' = auth.uid()::text
    )
  );


/* ============================================================
   v86 — Real station: a live OSCE between two people
   Re-run this file after upgrading; every statement is idempotent.
   ------------------------------------------------------------
   One person holds the scheme and marks; the other sits the
   station on their own device, in the same room or not. The
   examiner sends the scenario, then each question, reveal and
   image as they reach it. The candidate never receives the
   marking points — that is the whole reason this is a push
   rather than simply sharing the station.

   ONE ROW IS THE WHOLE SESSION. Not a row per message: a live
   station is a small object that changes often, and a candidate
   who reloads mid-station must get back everything already sent.
   A single jsonb row read on a poll gives that for one round
   trip; a message table would need a query, an ordering and a
   watermark to do the same job worse.

   WHO MAY DO WHAT

     • the examiner owns the row: creates it, sends into it,
       starts and ends it;
     • the candidate may read it, and may update it — which is
       how accepting and leaving work.

   The candidate's update right is deliberately not narrowed to
   particular keys. Postgres row-level security gates rows, not
   fields, and expressing "may change status but nothing else"
   would mean a trigger comparing old and new for every key. The
   pair are practising together by invitation; the honest limit
   here is that a candidate can only reach a session they were
   themselves invited to, and the marks never live in this table
   at all — they stay in the examiner's own marksheet until the
   attempt is written. There is nothing here worth forging.
   ============================================================ */

create table if not exists public.live_stations (
  id           text primary key,
  examiner_id  uuid not null references auth.users(id) on delete cascade,
  candidate_id uuid references auth.users(id) on delete set null,
  station_id   text not null,
  state        jsonb not null default '{}'::jsonb,
  updated_at   timestamptz not null default now()
);
create index if not exists live_stations_cand_idx on public.live_stations (candidate_id, updated_at desc);
create index if not exists live_stations_exam_idx on public.live_stations (examiner_id, updated_at desc);

alter table public.live_stations enable row level security;
drop policy if exists "live read"   on public.live_stations;
drop policy if exists "live add"    on public.live_stations;
drop policy if exists "live write"  on public.live_stations;
drop policy if exists "live remove" on public.live_stations;

create policy "live read" on public.live_stations for select
  to authenticated using (auth.uid() = examiner_id or auth.uid() = candidate_id);

create policy "live add" on public.live_stations for insert
  to authenticated with check (auth.uid() = examiner_id);

create policy "live write" on public.live_stations for update
  to authenticated using (auth.uid() = examiner_id or auth.uid() = candidate_id)
  with check (auth.uid() = examiner_id or auth.uid() = candidate_id);

create policy "live remove" on public.live_stations for delete
  to authenticated using (auth.uid() = examiner_id);

/* Realtime, where the project has it enabled. The app polls as well and
   does not depend on this — a live station that only updated every couple
   of seconds would still work — so a project without realtime loses
   nothing but the immediacy. */
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'live_stations'
    ) then
      alter publication supabase_realtime add table public.live_stations;
    end if;
  end if;
end $$;

/* A finished station is of no further use to anybody: the marks live in the
   attempt, and what was sent was only ever a way of getting the questions
   across. Sweeping keeps the table at the size of what is happening now. */
create or replace function public.sweep_live_stations()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from public.live_stations where updated_at < now() - interval '12 hours';
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.sweep_live_stations() from public;
grant execute on function public.sweep_live_stations() to authenticated;

/* ============================================================
   v99 — what a candidate thinks of a station

   Two judgements, one field. A candidate marks a station ★ because it is
   worth coming back to in the last week before the exam, or ↓ because it
   is not worth fifteen minutes of a practice circuit. They are ends of
   one axis, never both at once, so they are one value and not two flags —
   which also means clearing one cannot leave the other behind.

   No row means no opinion, and that is the common case: a bank of two
   hundred stations should not carry two hundred rows per candidate to say
   nothing about any of them. Clearing a mark deletes the row.
   ============================================================ */
create table if not exists public.osce_stars (
  user_id    uuid not null references auth.users(id) on delete cascade,
  station_id text not null,
  mark       text not null check (mark in ('star', 'low')),
  note       text not null default '',
  created_at timestamptz not null default now(),
  primary key (user_id, station_id)
);
create index if not exists osce_stars_user_idx on public.osce_stars (user_id);
alter table public.osce_stars enable row level security;
drop policy if exists "osce stars own" on public.osce_stars;
create policy "osce stars own" on public.osce_stars for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

/* ============================================================
   v103 — the simulator bucket

   A cart. Stations are dropped into it while browsing the bank and then
   sat together as one circuit, which is how people actually revise: you
   come across four stations worth doing over a morning, and you want
   them kept until the morning.

   Separate from osce_stars rather than a third value of its own `mark`,
   because a station can perfectly well be starred AND queued — they are
   different questions ("worth coming back to" and "doing next"), and one
   row per user per station could only answer one of them.

   `at` orders the bucket, so a circuit sits them in the order they were
   collected rather than in whatever order the database returns.
   ============================================================ */
create table if not exists public.osce_bucket (
  user_id    uuid not null references auth.users(id) on delete cascade,
  station_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, station_id)
);
create index if not exists osce_bucket_user_idx on public.osce_bucket (user_id, created_at);
alter table public.osce_bucket enable row level security;
drop policy if exists "osce bucket own" on public.osce_bucket;
create policy "osce bucket own" on public.osce_bucket for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

/* ============================================================
   v104 — highlights and ink, per person

   What somebody marks on a scheme is theirs. Two candidates reading the
   same station will highlight different lines, and neither should see
   the other's — so this is one row per user per document, and the RLS
   says exactly that.

   `doc` is what is being annotated ('osce:ST-12'), not a foreign key:
   the same store then works for an essay question or a case without a
   second table, and an annotation whose subject has been unpublished is
   simply never asked for rather than deleted by a cascade nobody
   noticed.

   `data` is the whole annotation set as one JSON document — highlights
   and strokes together. They are read and written as a unit (you open a
   document, you mark it, it saves), so a row per mark would be a great
   many rows and a great many requests to show one page.
   ============================================================ */
create table if not exists public.annotations (
  user_id    uuid not null references auth.users(id) on delete cascade,
  doc        text not null,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, doc)
);
create index if not exists annotations_user_idx on public.annotations (user_id, updated_at desc);
alter table public.annotations enable row level security;
drop policy if exists "annotations own" on public.annotations;
create policy "annotations own" on public.annotations for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);


-- ---------- 30) TRACKS ON CONTENT ----------
-- Three columns on every content table:
--
--   tracks[]    which exams this is for. An ARRAY, because one good SBA
--               on pre-eclampsia serves final MBBS and Part 1 both, and
--               content copied into two places is content corrected in
--               one of them and left wrong in the other.
--   subject     which speciality it is about — the filter a final MBBS
--               candidate needs and a Part 2 candidate does not.
--   is_preview  readable by anybody, entitlement or not. This is the
--               sample that lets somebody see what they would be paying
--               for before they pay for it.
alter table public.papers add column if not exists tracks     text[] not null default '{}';
alter table public.papers add column if not exists subject    text;
alter table public.papers add column if not exists is_preview boolean not null default false;
create index if not exists papers_tracks_idx on public.papers using gin (tracks);
alter table public.curriculum add column if not exists tracks     text[] not null default '{}';
alter table public.curriculum add column if not exists subject    text;
alter table public.curriculum add column if not exists is_preview boolean not null default false;
create index if not exists curriculum_tracks_idx on public.curriculum using gin (tracks);
alter table public.flashcard_decks add column if not exists tracks     text[] not null default '{}';
alter table public.flashcard_decks add column if not exists subject    text;
alter table public.flashcard_decks add column if not exists is_preview boolean not null default false;
create index if not exists flashcard_decks_tracks_idx on public.flashcard_decks using gin (tracks);
alter table public.essay_papers add column if not exists tracks     text[] not null default '{}';
alter table public.essay_papers add column if not exists subject    text;
alter table public.essay_papers add column if not exists is_preview boolean not null default false;
create index if not exists essay_papers_tracks_idx on public.essay_papers using gin (tracks);
alter table public.cpd_volumes add column if not exists tracks     text[] not null default '{}';
alter table public.cpd_volumes add column if not exists subject    text;
alter table public.cpd_volumes add column if not exists is_preview boolean not null default false;
create index if not exists cpd_volumes_tracks_idx on public.cpd_volumes using gin (tracks);
alter table public.osce_stations add column if not exists tracks     text[] not null default '{}';
alter table public.osce_stations add column if not exists subject    text;
alter table public.osce_stations add column if not exists is_preview boolean not null default false;
create index if not exists osce_stations_tracks_idx on public.osce_stations using gin (tracks);
alter table public.case_files add column if not exists tracks     text[] not null default '{}';
alter table public.case_files add column if not exists subject    text;
alter table public.case_files add column if not exists is_preview boolean not null default false;
create index if not exists case_files_tracks_idx on public.case_files using gin (tracks);

-- READING IS NOW A DECISION, not `using (true)`.
--
-- UNTAGGED CONTENT IS INVISIBLE to everyone but an editor — deliberately.
-- The alternative, showing it to all, means a station published without a
-- track silently leaks out of a paid bank. Failing closed is right here,
-- and it fails LOUDLY: an editor still sees the row and the console can
-- say it is filed nowhere.
--
-- BOTH HALVES OF THAT ARE NOW BUILT, and until v117 only this one was.
-- Nothing in AUREUM wrote `tracks`: every publish path upserted
-- `{ id, meta }`, the column kept this default of '{}', and so every
-- newly published paper, station, deck, essay paper, volume and case
-- would have been visible to its author and to nobody else — failing
-- closed, and in silence, on all new content. v117 adds the writer
-- (contentTags() in js/backend.js, on every publish path in both
-- backends) and the loudness (listUntagged()/fileUnder(), surfaced in the
-- developer console). The policy below is unchanged, because the rule was
-- right; what was missing was everything that made it true.
drop policy if exists "papers public read" on public.papers;
create policy "papers public read" on public.papers for select
  using (is_preview or public.can_read_tracks(tracks));
drop policy if exists "curriculum public read" on public.curriculum;
create policy "curriculum public read" on public.curriculum for select
  using (is_preview or public.can_read_tracks(tracks));
drop policy if exists "decks public read" on public.flashcard_decks;
create policy "decks public read" on public.flashcard_decks for select
  using (is_preview or public.can_read_tracks(tracks));
drop policy if exists "essay papers read" on public.essay_papers;
create policy "essay papers read" on public.essay_papers for select
  using (is_preview or public.can_read_tracks(tracks));
drop policy if exists "cpd read" on public.cpd_volumes;
create policy "cpd read" on public.cpd_volumes for select
  using (is_preview or public.can_read_tracks(tracks));
drop policy if exists "osce stations read" on public.osce_stations;
create policy "osce stations read" on public.osce_stations for select
  using (is_preview or public.can_read_tracks(tracks));
drop policy if exists "cases read" on public.case_files;
create policy "cases read" on public.case_files for select
  using (is_preview or public.can_read_tracks(tracks));

-- ---------- 31) THE FIRST TRACK ----------
-- Everything in the bank today is PGIM O&G Part 2, and everyone with an
-- account is preparing for it. After this runs, every one of them sees
-- exactly what they saw before.
--
-- IT IS SEEDED FREE ON PURPOSE. The machinery above is live from the
-- moment this file runs, but nothing is behind it until a track is
-- deliberately made paid. Shipping the mechanism and flipping the switch
-- are two decisions, and they should not be made on the same day.
insert into public.tracks (id, name, short, stage, speciality, sort, is_live, is_free, positions)
values ('pgim-og-2', 'PGIM MD (Obstetrics & Gynaecology) — Part 2', 'O&G Part 2',
        'pg-exit', 'obgyn', 10, true, true, '{Registrar,"Senior Registrar"}')
on conflict (id) do nothing;
-- And for the row that already exists from an earlier run of this file:
-- the two grades it has always offered, now owned by the course.
update public.tracks set positions = '{Registrar,"Senior Registrar"}'
  where id = 'pgim-og-2' and positions = '{}';

update public.papers set tracks = '{pgim-og-2}', subject = 'obgyn' where tracks = '{}';
update public.flashcard_decks set tracks = '{pgim-og-2}', subject = 'obgyn' where tracks = '{}';
update public.essay_papers set tracks = '{pgim-og-2}', subject = 'obgyn' where tracks = '{}';
update public.cpd_volumes set tracks = '{pgim-og-2}', subject = 'obgyn' where tracks = '{}';
update public.osce_stations set tracks = '{pgim-og-2}', subject = 'obgyn' where tracks = '{}';
update public.case_files set tracks = '{pgim-og-2}', subject = 'obgyn' where tracks = '{}';

-- THE SYLLABUS IS NOT COURSE CONTENT, and tagging it to one course was a
-- mistake in v115. `curriculum` holds a SINGLE row, id = 'default', so it
-- cannot be per-course until it is keyed by course — and while it is
-- tagged 'pgim-og-2', a candidate on any other course reads no syllabus at
-- all, which is a silent hole rather than a refusal they can see.
--
-- `is_preview` is the column added for precisely this: readable whatever
-- the entitlement. Per-course curricula are their own change; this keeps
-- the syllabus visible to everybody until then, and saveCustomCurriculum()
-- writes the same flag so an edit cannot undo it.
update public.curriculum set is_preview = true, tracks = '{}', subject = null;

-- ---------- 32) ONE CURRICULUM PER COURSE ----------
-- v117 made this table's single row `id = 'default'` readable by everybody,
-- which was right while there was one syllabus. There cannot be one
-- syllabus: it IS the exam's shape. A final MBBS paper classified against
-- Obstetrics and Gynaecology is misfiled, and a Part 1 tree with Anatomy
-- and Physiology in it would show those to every Part 2 candidate as two
-- more categories beside the ten they actually sit.
--
-- So the row key becomes the COURSE id, and the tree a candidate sees is
-- their own course's. The bundled data/syllabus.json is the base for
-- 'pgim-og-2' alone and says so in its own `track` field; every other
-- course starts from an empty tree, which is the honest state of a course
-- whose syllabus nobody has written yet.
--
-- THE OWNER'S OWN ADDITIONS ARE NOT LOST. Whatever was in 'default' was
-- added to the one course that existed, so it becomes that course's tree.
-- 'default' is left where it is as the fallback the app still reads when no
-- course can be resolved at all.
insert into public.curriculum (id, data, is_preview)
  select 'pgim-og-2', data, true from public.curriculum where id = 'default'
on conflict (id) do nothing;
update public.curriculum set is_preview = true where is_preview is not true;

-- ---------- 33) ONE BLUEPRINT PER COURSE ----------
-- A blueprint is the SHAPE OF ONE EXAM: how many SBAs, how many EMQs, how
-- long, and what each topic is worth. None of that transfers. A final MBBS
-- mock built from the Part 2 weights is a Part 2 paper wearing another
-- name, and an anatomy candidate handed thirty O&G SBAs has been given
-- somebody else's exam.
--
-- So app_config gains one row per course, 'blueprint:<course id>', and the
-- blueprint that was uploaded for the one course that existed becomes that
-- course's own. The bare 'blueprint' row stays as the fallback the app
-- reads when no course can be resolved, so nothing uploaded is lost.
--
-- The bundled data/blueprint.md names its course in its own front matter
-- (`track: pgim-og-2`) and is the fallback for that course alone — without
-- that, every new course would silently inherit Part 2's paper shape, which
-- is the failure this release exists to prevent.
insert into public.app_config (id, data)
  select 'blueprint:pgim-og-2', data from public.app_config where id = 'blueprint'
on conflict (id) do nothing;

-- Everybody who already has an account is already studying for it.
insert into public.enrolments (user_id, track_id, is_primary, status)
  select id, 'pgim-og-2', true, 'active' from public.profiles
on conflict (user_id, track_id) do nothing;

-- ---------- 34) REVIEW BEFORE ANYBODY SITS IT ----------
-- A set of questions reaches candidates only after an editor has been
-- through it. That is the point of having editors at all, and it is the
-- work they will be paid for, so it is counted per person per question.
--
-- THE MIGRATION IS THE DANGEROUS PART of this whole release. Two hundred
-- stations and every paper are already in front of people; if they landed
-- as 'draft' the bank would go dark for everybody until somebody had
-- clicked through all of it. So the column is ADDED with a default of
-- 'published' — which is what every existing row then holds — and the
-- default is changed to 'draft' immediately afterwards, for everything
-- written from now on.
--
-- Both statements are safe to re-run: `add column if not exists` does
-- nothing the second time, so an existing row is never pushed back to
-- 'published', and setting the default again changes nothing.
alter table public.papers        add column if not exists review_status text not null default 'published';
alter table public.papers        alter column review_status set default 'draft';
alter table public.osce_stations add column if not exists review_status text not null default 'published';
alter table public.osce_stations alter column review_status set default 'draft';

alter table public.papers        add column if not exists reviewed_by uuid references auth.users(id) on delete set null;
alter table public.papers        add column if not exists reviewed_at timestamptz;
alter table public.osce_stations add column if not exists reviewed_by uuid references auth.users(id) on delete set null;
alter table public.osce_stations add column if not exists reviewed_at timestamptz;

do $$ begin
  alter table public.papers add constraint papers_review_status_ck
    check (review_status in ('draft', 'in_review', 'published'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.osce_stations add constraint osce_review_status_ck
    check (review_status in ('draft', 'in_review', 'published'));
exception when duplicate_object then null; end $$;

create index if not exists papers_review_idx on public.papers (review_status);
create index if not exists osce_review_idx   on public.osce_stations (review_status);

-- PUBLISHING IS NOT A COLUMN THE AUTHOR WRITES. Nothing in the app sends
-- `review_status` on a publish — the column default does the work on
-- insert, and an upsert that does not name the column leaves it alone on
-- update. So fixing a typo in a reviewed paper does not send it back to
-- the queue, and no author can mark their own work published by sending a
-- field. The only route is submitReview(), which is editor-only.
create or replace function public.protect_review_state() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if not public.is_editor() then
    new.review_status := old.review_status;
    new.reviewed_by   := old.reviewed_by;
    new.reviewed_at   := old.reviewed_at;
  end if;
  return new;
end $$;
drop trigger if exists papers_protect_review on public.papers;
create trigger papers_protect_review before update on public.papers
  for each row execute function public.protect_review_state();
drop trigger if exists osce_protect_review on public.osce_stations;
create trigger osce_protect_review before update on public.osce_stations
  for each row execute function public.protect_review_state();

-- WHAT AN EDITOR GETS CREDIT FOR, one row per question they have been
-- through. The primary key is the pair, so going over the same question
-- twice is not two payments, and a second editor re-reviewing it is still
-- credited for the work they did. The count is a consequence of the work
-- and nobody can edit the number itself.
create table if not exists public.question_reviews (
  question_key text not null,
  reviewed_by  uuid not null references auth.users(id) on delete cascade,
  set_table    text not null,
  set_id       text not null,
  reviewed_at  timestamptz not null default now(),
  primary key (question_key, reviewed_by)
);
create index if not exists question_reviews_by_idx on public.question_reviews (reviewed_by);
alter table public.question_reviews enable row level security;
drop policy if exists "reviews own insert" on public.question_reviews;
drop policy if exists "reviews read"       on public.question_reviews;
-- An editor records their own work and nobody else's.
create policy "reviews own insert" on public.question_reviews for insert
  with check (reviewed_by = auth.uid() and public.is_editor());
-- Readable by editors: the tally is what a payment conversation runs on,
-- and an editor who cannot see their own count cannot check it.
create policy "reviews read" on public.question_reviews for select
  using (public.is_editor());

-- THE GATE. Candidates read published sets; editors read everything,
-- because content they cannot see is content they cannot review.
drop policy if exists "papers public read" on public.papers;
create policy "papers public read" on public.papers for select
  using ((is_preview or public.can_read_tracks(tracks))
         and (review_status = 'published' or public.is_editor()));
drop policy if exists "osce stations read" on public.osce_stations;
create policy "osce stations read" on public.osce_stations for select
  using ((is_preview or public.can_read_tracks(tracks))
         and (review_status = 'published' or public.is_editor()));

-- ---------- 35) THE WALL BELONGS TO A GROUP ----------
-- Chat has been private per group since 8c-3: chat_rooms, chat_members and
-- is_room_member() already keep a conversation to the people in it. The
-- WALL never was — every post went to everybody, which is the whole of
-- "at the moment all the users are in the tea room".
--
-- A GROUP IS A chat_room. Not a second kind of object beside it: the same
-- row, the same membership, the same RLS helper. A group you can chat in
-- but not post to, or post to but not chat in, is two things to create and
-- two places to add somebody.
--
-- NULL MEANS EVERYBODY, which is how every existing post survives. The
-- shared wall does not disappear — it becomes the room everyone is in, and
-- a group wall is the same thing addressed to fewer people.
alter table public.discussions add column if not exists room_id uuid
  references public.chat_rooms(id) on delete cascade;
create index if not exists discussions_room_idx on public.discussions (room_id, created_at desc);

-- Reading one post, as a question the replies and reactions can ask too.
-- SECURITY DEFINER so the policies below do not recurse through
-- discussions' own policy.
create or replace function public.can_read_post(d uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.discussions p
     where p.id = d
       and (p.room_id is null or public.is_room_member(p.room_id)));
$$;

drop policy if exists "discussions read"   on public.discussions;
drop policy if exists "discussions insert" on public.discussions;
-- A post with no room is the shared wall; a post with one is the group's,
-- and a non-member cannot read it at all. This is privacy, not a filter:
-- the rows never leave the database.
create policy "discussions read" on public.discussions for select
  using (auth.role() = 'authenticated'
         and (room_id is null or public.is_room_member(room_id)));
-- And nobody posts INTO a group they are not in.
create policy "discussions insert" on public.discussions for insert
  with check (auth.uid() = user_id
              and (room_id is null or public.is_room_member(room_id)));

drop policy if exists "disc replies read"   on public.discussion_replies;
drop policy if exists "disc replies insert" on public.discussion_replies;
create policy "disc replies read" on public.discussion_replies for select
  using (auth.role() = 'authenticated' and public.can_read_post(discussion_id));
create policy "disc replies insert" on public.discussion_replies for insert
  with check (auth.uid() = user_id and public.can_read_post(discussion_id));

-- A reaction is a fact about a post, so it is readable exactly when the
-- post is. Leaving this open would leak which posts exist and how popular
-- they are, which is most of what a private group is hiding.
drop policy if exists "reactions read" on public.post_reactions;
create policy "reactions read" on public.post_reactions for select
  using (auth.role() = 'authenticated' and public.can_read_post(post_id));

-- FINDING SOMEBODY TO ADD. Names collide and a list of five hundred
-- checkboxes is not a picker, so a group is built by searching — by name
-- or by the user number, which is unique and is what people read out to
-- each other.
--
-- Nothing is needed here: public.user_directory is a VIEW over profiles
-- exposing id, user_no and name and nothing else, already granted to
-- authenticated. A view takes no policy of its own — writing one here
-- would simply fail when this file is run — and the grant is exactly the
-- access a search needs.

-- ---------- 36) A PAPER THE GROUP SITS TOGETHER ----------
-- A group designs a paper from the blueprint, sets a time, and everybody
-- sits the SAME questions at that time, alone. Afterwards the group sees
-- everyone's marks beside each other.
--
-- THE WHOLE DIFFICULTY IS FAIRNESS, and it is one sentence: a paper that
-- can be opened early is not an assessment. So the question list is not a
-- column on a row the group can read — it is its own table, and the policy
-- that guards it compares the clock to the start time. The rows do not
-- leave the database before then, whatever the client asks for. A check in
-- the browser would be a countdown anybody could skip with a console.
create table if not exists public.group_papers (
  id          uuid primary key default gen_random_uuid(),
  room_id     uuid not null references public.chat_rooms(id) on delete cascade,
  title       text not null,
  created_by  uuid references auth.users(id) on delete set null,
  starts_at   timestamptz not null,
  minutes     int not null default 60,
  created_at  timestamptz not null default now()
);
create index if not exists group_papers_room_idx on public.group_papers (room_id, starts_at desc);

-- The questions. A separate table for one reason: so the TIME can gate it.
create table if not exists public.group_paper_plan (
  paper_id uuid primary key references public.group_papers(id) on delete cascade,
  qkeys    text[] not null default '{}'
);

create table if not exists public.group_paper_attempts (
  paper_id     uuid not null references public.group_papers(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  score        int not null default 0,
  total        int not null default 0,
  percent      numeric(5,2) not null default 0,
  detail       jsonb not null default '[]'::jsonb,
  submitted_at timestamptz not null default now(),
  primary key (paper_id, user_id)
);

alter table public.group_papers        enable row level security;
alter table public.group_paper_plan    enable row level security;
alter table public.group_paper_attempts enable row level security;

-- Has this paper started? SECURITY DEFINER so the plan's policy can ask
-- without being able to read the paper row through its own policy.
create or replace function public.group_paper_open(p uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.group_papers g
                  where g.id = p and now() >= g.starts_at);
$$;
create or replace function public.group_paper_room(p uuid)
returns uuid language sql security definer stable set search_path = public as $$
  select g.room_id from public.group_papers g where g.id = p;
$$;

drop policy if exists "group papers read"   on public.group_papers;
drop policy if exists "group papers write"  on public.group_papers;
-- The group knows a paper exists, what it is called and when it starts.
-- That is the invitation, and it has to be visible beforehand or nobody
-- turns up.
create policy "group papers read" on public.group_papers for select
  using (public.is_room_member(room_id));
create policy "group papers write" on public.group_papers for insert
  with check (public.is_room_member(room_id) and created_by = auth.uid());

drop policy if exists "group plan read"  on public.group_paper_plan;
drop policy if exists "group plan write" on public.group_paper_plan;
-- AND THE QUESTIONS ONLY AFTER IT HAS STARTED. This is the line between a
-- mock and an assessment.
create policy "group plan read" on public.group_paper_plan for select
  using (public.is_room_member(public.group_paper_room(paper_id))
         and public.group_paper_open(paper_id));
-- Whoever set the paper writes the plan once, before it opens.
create policy "group plan write" on public.group_paper_plan for insert
  with check (public.is_room_member(public.group_paper_room(paper_id)));

drop policy if exists "group attempts read"  on public.group_paper_attempts;
drop policy if exists "group attempts write" on public.group_paper_attempts;
-- The marks are the point of sitting it together, so the whole group reads
-- them. A score is not an answer: knowing somebody got 72% tells you
-- nothing about which questions they got right.
create policy "group attempts read" on public.group_paper_attempts for select
  using (public.is_room_member(public.group_paper_room(paper_id)));
create policy "group attempts write" on public.group_paper_attempts for insert
  with check (user_id = auth.uid()
              and public.is_room_member(public.group_paper_room(paper_id))
              and public.group_paper_open(paper_id));
-- No update policy, deliberately: a mark is submitted once. Re-sitting the
-- same paper for a better number is not what a group is comparing.

-- ============================================================
-- 37) GROUPS HAVE AN OWNER (v127)
--
-- Until now every member of a group was equally powerful: the insert
-- policy let ANY member add ANYBODY, and the delete policy let you remove
-- only yourself. So nobody could be taken out of a group, and anyone in it
-- could put anyone else in. That is survivable for three friends revising
-- together and not survivable for a group that sits papers and compares
-- marks.
--
-- A ROLE, NOT A SECOND TABLE. The admin of a group is a member with a
-- different role, which means every existing membership row, policy and
-- helper keeps working and there is no second place that has to agree
-- about who is in the group.
--
-- THE MIGRATION IS THE DANGEROUS PART, and it is the same shape as v123's.
-- Adding the column with a default of 'member' would leave every group that
-- already exists with NO admin — frozen, nobody able to add anyone ever
-- again. So the column is added, then the creator of each room is promoted,
-- and then any room still without an admin (its creator left, or the row
-- predates created_by) hands it to the member who joined first. Re-running
-- this file is safe: each step only moves rows that are not already right.
-- ============================================================

alter table public.chat_members add column if not exists role text not null default 'member';

-- the creator of a room is its admin
update public.chat_members m set role = 'admin'
  from public.chat_rooms c
 where c.id = m.room_id and c.created_by = m.user_id and m.role <> 'admin';

-- A ROOM WITH NO ADMIN CAN NEVER GAIN ONE, so it must not be possible to
-- have one. Where the creator is gone, the earliest member takes it.
update public.chat_members m set role = 'admin'
 where m.role <> 'admin'
   and not exists (select 1 from public.chat_members a
                    where a.room_id = m.room_id and a.role = 'admin')
   and (m.room_id, m.user_id) in (
     select x.room_id, x.user_id from public.chat_members x
      where x.room_id = m.room_id
      order by x.joined_at asc nulls last, x.user_id asc limit 1);

create or replace function public.is_room_admin(r uuid)
returns boolean language sql security definer stable as $$
  select exists (select 1 from public.chat_members m
                  where m.room_id = r and m.user_id = auth.uid() and m.role = 'admin');
$$;

-- ---------- who may add, remove and promote ----------
drop policy if exists "members insert" on public.chat_members;
-- An admin adds people. The creator is covered separately because at the
-- instant the room is made their own membership row does not exist yet.
create policy "members insert" on public.chat_members for insert
  with check (public.is_room_admin(room_id) or public.is_room_creator(room_id));

drop policy if exists "members own update" on public.chat_members;
drop policy if exists "members update" on public.chat_members;
-- Your own row carries last_read_at and your display name, so you must be
-- able to write it. The ROLE on that row is a different matter — see the
-- trigger, which is what stops you promoting yourself.
create policy "members update" on public.chat_members for update
  using (auth.uid() = user_id or public.is_room_admin(room_id))
  with check (auth.uid() = user_id or public.is_room_admin(room_id));

create or replace function public.protect_member_role()
returns trigger language plpgsql security definer as $$
begin
  if new.role is distinct from old.role and not public.is_room_admin(old.room_id) then
    raise exception 'Only a group admin can change a member''s role';
  end if;
  return new;
end $$;
drop trigger if exists protect_member_role on public.chat_members;
create trigger protect_member_role before update on public.chat_members
  for each row execute function public.protect_member_role();

drop policy if exists "members own delete" on public.chat_members;
drop policy if exists "members delete" on public.chat_members;
-- You may always leave. An admin may remove anybody.
create policy "members delete" on public.chat_members for delete
  using (auth.uid() = user_id or public.is_room_admin(room_id));

-- A GROUP MUST ALWAYS HAVE AN ADMIN. One with members but no admin is one
-- nobody can ever add to, rename or moderate again, and the person who
-- caused it would not find out until somebody tried.
--
-- REPAIRED, NOT REFUSED. A trigger that raises would also fire on the
-- cascade from deleting an account, so closing an account could be blocked
-- by a group that account happened to administer — a rule about study
-- groups is not allowed to hold somebody's account hostage. So the last
-- admin leaving hands the group to the member who joined first, which
-- cannot fail and cannot leave the invariant broken.
--
-- The app refuses it first, with the remedy in the message, so this fires
-- only on paths the UI does not drive. That is not a browser filter
-- standing in for a rule: the rule holds here regardless, and the dialog
-- only spares somebody a surprise.
create or replace function public.heir_to_the_group()
returns trigger language plpgsql security definer as $$
begin
  -- the whole room is going: nothing left to administer
  if not exists (select 1 from public.chat_rooms c where c.id = old.room_id) then
    return null;
  end if;
  if old.role = 'admin'
     and not exists (select 1 from public.chat_members x
                      where x.room_id = old.room_id and x.role = 'admin')
  then
    update public.chat_members m set role = 'admin'
     where (m.room_id, m.user_id) in (
       select x.room_id, x.user_id from public.chat_members x
        where x.room_id = old.room_id
        order by x.joined_at asc nulls last, x.user_id asc limit 1);
  end if;
  return null;
end $$;
drop trigger if exists protect_last_admin on public.chat_members;
drop trigger if exists heir_to_the_group on public.chat_members;
create trigger heir_to_the_group after delete on public.chat_members
  for each row execute function public.heir_to_the_group();

-- ---------- renaming, and who may ----------
drop policy if exists "rooms update" on public.chat_rooms;
-- Was: any member. Renaming the group out from under everybody is an
-- admin's job, and it is the same button that promotes people.
create policy "rooms update" on public.chat_rooms for update
  using (public.is_room_admin(id)) with check (public.is_room_admin(id));

-- ---------- an admin clears up after anybody ----------
-- A wall nobody can moderate is a wall that keeps whatever is put on it.
-- These widen DELETE only; nothing here lets an admin read or write a thing
-- they could not already.
drop policy if exists "discussions own delete" on public.discussions;
create policy "discussions own delete" on public.discussions for delete
  using (auth.uid() = user_id or (room_id is not null and public.is_room_admin(room_id)));

drop policy if exists "disc replies own delete" on public.discussion_replies;
create policy "disc replies own delete" on public.discussion_replies for delete
  using (auth.uid() = user_id
         or exists (select 1 from public.discussions d
                     where d.id = discussion_id and d.room_id is not null
                       and public.is_room_admin(d.room_id)));

drop policy if exists "messages own delete" on public.chat_messages;
create policy "messages own delete" on public.chat_messages for delete
  using (auth.uid() = user_id or public.is_room_admin(room_id));

-- ============================================================
-- 38) EDITIONS, AND ARCHIVING WITHOUT DELETING (v136)
--
-- The O&G Part 2 bank holds 8000+ SBA and EMQ written before the review
-- flow existed. They are being re-made from the sources, reviewed, and
-- published alongside — and the old ones must stay sittable until their
-- replacement is ready, or the bank empties while the work is done.
--
-- EDITION IS NOT review_status. That column answers "has a human checked
-- this"; this one answers "which generation of the content is it". A
-- second-edition paper still goes draft → in_review → published, and
-- most of the new work will sit at "2nd edition, not yet reviewed" for
-- months — a state one column could not express.
--
-- THE MIGRATION IS v123'S SHAPE. Add the column defaulting to 1 so every
-- row that already exists becomes the first edition, THEN move the
-- default to 2 so everything imported from now on is the second. A third
-- edition one day means bumping that default again, deliberately.
--
-- ARCHIVED IS A TIMESTAMP, NOT A DELETE, and not a review status either.
-- unpublishPaper() removes the row, and js/review.js and the simulator
-- both load the paper to render the questions of an attempt somebody
-- already sat — so deleting the old bank would keep every mark and
-- destroy every candidate's ability to see what they answered. An
-- archived row stays readable for exactly that reason: the database is
-- asked "may this be read", and the answer is still yes. What changes is
-- whether it is worth SHOWING, and that is the client's filter.
-- ============================================================

alter table public.papers         add column if not exists edition integer not null default 1;
alter table public.papers         alter column edition set default 2;
alter table public.osce_stations  add column if not exists edition integer not null default 1;
alter table public.osce_stations  alter column edition set default 2;

alter table public.papers         add column if not exists archived_at timestamptz;
alter table public.osce_stations  add column if not exists archived_at timestamptz;

do $$ begin
  alter table public.papers add constraint papers_edition_ck check (edition >= 1);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.osce_stations add constraint osce_edition_ck check (edition >= 1);
exception when duplicate_object then null; end $$;

-- Finding the live rows of a course is the commonest read there is.
create index if not exists papers_live_idx on public.papers (archived_at, edition);
create index if not exists osce_live_idx on public.osce_stations (archived_at, edition);

-- WHO MAY ARCHIVE. The same hand that may publish: an editor. Nothing
-- here widens what anybody may READ — an archived row is readable by
-- exactly the people it was readable by before, which is the whole point
-- of archiving rather than deleting.
create or replace function public.protect_edition()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.edition is distinct from old.edition
      or new.archived_at is distinct from old.archived_at)
     and not public.is_editor() then
    raise exception 'Only an editor can change a paper''s edition or archive it';
  end if;
  return new;
end $$;
drop trigger if exists protect_paper_edition on public.papers;
create trigger protect_paper_edition before update on public.papers
  for each row execute function public.protect_edition();
drop trigger if exists protect_osce_edition on public.osce_stations;
create trigger protect_osce_edition before update on public.osce_stations
  for each row execute function public.protect_edition();

-- ============================================================
-- 39) SPONSORED PRE-ROLL, AND AN IMPRESSION THAT CAN BE DEFENDED (v139)
--
-- Supabase costs real money every month and the sponsors are drug
-- companies, so the number handed to them has to survive being
-- questioned. A BROWSER CAN ALWAYS LIE about having watched a video —
-- that is not fixable in a static app, and pretending otherwise would be
-- the dishonest part. What IS enforceable here is the SHAPE of the
-- number, and it is enforced by the database rather than by the client:
--
--   * one impression per candidate per campaign PER DAY — a unique
--     index, so a refresh loop cannot inflate it and neither can a
--     client that has been tampered with;
--   * only a campaign that is approved AND live AND inside its dates;
--   * only from a signed-in account, filed under that account's own id;
--   * stamped with the SERVER's clock, never a time the client sent.
--
-- So the claim a sponsor is sold is "N distinct doctors, once each per
-- day" — which is true, and is the claim the schema can keep.
--
-- APPROVAL IS A GATE, NOT A NOTE. NMRA rules restrict advertising
-- prescription medicines to the public, so no campaign is ever served
-- until a named human has approved it; the approver and the moment are
-- recorded, and ANY edit to the creative drops the approval. A sponsor
-- who swaps the video after sign-off gets their campaign taken off air,
-- not grandfathered in.
-- ============================================================

create table if not exists public.ad_campaigns (
  id            uuid primary key default gen_random_uuid(),
  sponsor       text not null,
  title         text not null,
  media_url     text,                       -- self-hosted MP4 on Pages
  poster_url    text,
  duration_s    integer not null default 5,
  -- draft -> approved -> live -> ended. Only 'live' is ever served, and
  -- only while approved_at is set.
  status        text not null default 'draft',
  approved_by   uuid references auth.users(id),
  approved_at   timestamptz,
  starts_on     date,
  ends_on       date,
  tracks        text[] default '{}',        -- course targeting; empty = all
  notes         text,
  created_by    uuid references auth.users(id),
  created_at    timestamptz default now(),
  updated_at    timestamptz default now()
);
do $$ begin
  alter table public.ad_campaigns add constraint ad_status_ck
    check (status in ('draft', 'approved', 'live', 'ended'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.ad_campaigns add constraint ad_duration_ck
    check (duration_s between 1 and 60);
exception when duplicate_object then null; end $$;

create table if not exists public.ad_impressions (
  id          bigserial primary key,
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  -- THE SERVER'S DAY, not the client's. A device with its clock wound
  -- back would otherwise be a fresh impression every time.
  day         date not null default (now() at time zone 'utc')::date,
  watched_ms  integer not null default 0,
  completed   boolean not null default false,
  created_at  timestamptz default now()
);
-- THE DEDUP. This single index is what makes the monthly figure mean
-- "distinct doctors" instead of "times a page loaded".
create unique index if not exists ad_impressions_once_a_day
  on public.ad_impressions (campaign_id, user_id, day);
create index if not exists ad_impressions_report_idx
  on public.ad_impressions (campaign_id, day);

alter table public.ad_campaigns   enable row level security;
alter table public.ad_impressions enable row level security;

-- WHAT A CANDIDATE MAY SEE: a campaign that is live, approved, and in
-- date. Not drafts, not approved-but-not-live, not expired.
drop policy if exists ad_campaigns_read_live on public.ad_campaigns;
create policy ad_campaigns_read_live on public.ad_campaigns for select
  using (
    status = 'live' and approved_at is not null
    and (starts_on is null or starts_on <= (now() at time zone 'utc')::date)
    and (ends_on   is null or ends_on   >= (now() at time zone 'utc')::date)
  );
drop policy if exists ad_campaigns_editor_all on public.ad_campaigns;
create policy ad_campaigns_editor_all on public.ad_campaigns for all
  using (public.is_editor()) with check (public.is_editor());

-- A candidate records their OWN impression and nobody else's, and can
-- never read the tally — the report is the editor's.
drop policy if exists ad_impressions_insert_own on public.ad_impressions;
create policy ad_impressions_insert_own on public.ad_impressions for insert
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.ad_campaigns c
                where c.id = campaign_id and c.status = 'live' and c.approved_at is not null)
  );
drop policy if exists ad_impressions_editor_read on public.ad_impressions;
create policy ad_impressions_editor_read on public.ad_impressions for select
  using (public.is_editor());

-- APPROVAL IS DROPPED BY ANY EDIT TO WHAT GETS SHOWN. Approving a
-- creative and then swapping the file is the one way an approval gate
-- becomes theatre, so the gate closes itself.
create or replace function public.ad_reapprove() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if (new.media_url  is distinct from old.media_url)
  or (new.poster_url is distinct from old.poster_url)
  or (new.title      is distinct from old.title)
  or (new.sponsor    is distinct from old.sponsor)
  or (new.duration_s is distinct from old.duration_s) then
    new.approved_at := null;
    new.approved_by := null;
    if new.status in ('approved', 'live') then new.status := 'draft'; end if;
  end if;
  -- Nobody marks their own approval by writing the column directly.
  if new.approved_at is distinct from old.approved_at and new.approved_at is not null
     and not public.is_editor() then
    raise exception 'Only an editor can approve a campaign';
  end if;
  return new;
end $$;
drop trigger if exists ad_reapprove_t on public.ad_campaigns;
create trigger ad_reapprove_t before update on public.ad_campaigns
  for each row execute function public.ad_reapprove();

-- WHO SEES ADS: free accounts. A paid candidate seeing advertising is
-- the complaint that follows a paid tier, so the flag exists before the
-- tier does and the player reads it from day one.
alter table public.profiles add column if not exists plan text not null default 'free';
do $$ begin
  alter table public.profiles add constraint profiles_plan_ck
    check (plan in ('free', 'paid'));
exception when duplicate_object then null; end $$;

-- ============================================================
-- 40) MAKING THE AD SYSTEM ASSESSABLE (v140)
--
-- v139 shipped a pre-roll that the person who built it CANNOT SEE: ads
-- go to free accounts, staff are exempt, and it shows once a session.
-- Sound rules for candidates, and between them they make the feature
-- impossible to check. Worse, the dedup is per day, so having tested
-- the count once there is nothing more to learn for 24 hours.
--
-- The settings themselves need no table — app_config is public-read and
-- developer-write, which is exactly the shape wanted: the player must
-- read them on every open, and only an editor may change them.
--
-- WHAT DOES NEED A POLICY is clearing an impression so the count can be
-- tested again. It is deliberately the narrowest possible: an editor
-- may delete THEIR OWN rows and nobody else's. Not candidates — a
-- delete-and-reinsert loop is exactly how the unique index would be
-- defeated, and the index is the whole basis of the number sold to a
-- sponsor. Not other people's rows either, so no amount of this can
-- change what a drug company is told about real viewers.
-- ============================================================

drop policy if exists ad_impressions_editor_clear_own on public.ad_impressions;
create policy ad_impressions_editor_clear_own on public.ad_impressions for delete
  using (user_id = auth.uid() and public.is_editor());

-- ============================================================
-- 41) WHO MAY READ WHAT, AND WHAT ANYBODY MAY SEE OF ANYBODY ELSE (v146)
--
-- An audit of sign-up found the gate was in the browser and nowhere else.
-- Every one of these was reproduced against a real Postgres with
-- Supabase's roles before it was changed — see t146.
--
--   * AN ANONYMOUS VISITOR COULD READ THE WHOLE FREE COURSE. Every content
--     policy is `is_preview or can_read_tracks(tracks)`, applied to every
--     role, and can_read_tracks let a free course through without asking
--     who was reading. pgim-og-2 is free, the anon key is public in
--     js/config.js, so the published Part 2 bank — answers, rationales,
--     marking schemes — was one REST call away from anybody. Section 1b's
--     own note says what was meant: `is_preview` is "readable by anybody";
--     everything else needs an entitled member. A free course now means
--     free to an approved member, not free to the internet.
--
--   * APPROVAL WAS A SCREEN, NOT A RULE. "Awaiting approval" is drawn by
--     the app, but nothing in the database looked at `status`, so a
--     pending account read everything with its own token. Rule 4: a filter
--     in the browser is never the security. can_read_tracks now requires
--     an approved account, which is exactly what the app already shows —
--     nobody who can use AUREUM today loses anything.
--
--   * EVERY MEMBER'S EMAIL WAS READABLE BY EVERY MEMBER. "profiles card
--     read" opened every column of every profile to anyone signed in —
--     email, status, role, plan, exam date — while user_directory's own
--     comment says "Nothing else about the row is exposed". The policy is
--     gone; a member's card (name, number, avatar) comes from the view.
--
--   * AND THE VIEW WAS OPEN TO THE INTERNET. It was granted to
--     `authenticated`, but Supabase grants every new view to `anon` by
--     default and nothing revoked it: names and user numbers of every
--     member, without signing in.
--
--   * TWO COLUMNS A USER COULD SET ON THEMSELVES. `plan` (v139 — the paid
--     tier; setting it to 'paid' switched the ads off and will unlock
--     whatever paid gates) and `user_no`, the number money is sent to. A
--     member could take a number the sequence had not reached, and the
--     sign-up that later drew it would fail on the unique index.
-- ============================================================

create or replace function public.is_approved() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce((select status = 'approved' from public.profiles where id = auth.uid()), false);
$$;

create or replace function public.can_read_tracks(t text[]) returns boolean
  language sql stable security definer set search_path = public as $$
  select public.is_editor()
      or (public.is_approved() and (
              exists (select 1 from public.tracks k where k.id = any(t) and k.is_free)
           or exists (select 1 from public.enrolments e
                      where e.user_id = auth.uid() and e.track_id = any(t)
                        and e.status = 'active'
                        and (e.valid_until is null or e.valid_until > now()))));
$$;

-- The landing page shows how big the bank is to somebody deciding whether
-- to sign up. That is a NUMBER, so it is served as one — a count, not the
-- rows — and it is the only thing about the bank an anonymous visitor
-- gets. The cast is guarded so one malformed count cannot break the page.
create or replace function public.public_counts() returns json
  language sql stable security definer set search_path = public as $$
  select json_build_object(
    'papers', count(*),
    'sba', coalesce(sum(case when meta->>'sba' ~ '^\d+$' then (meta->>'sba')::int else 0 end), 0),
    'emq', coalesce(sum(case when meta->>'emq' ~ '^\d+$' then (meta->>'emq')::int else 0 end), 0))
  from public.papers
  where review_status = 'published' and archived_at is null
    and exists (select 1 from public.tracks k where k.id = any(papers.tracks) and k.is_live);
$$;
grant execute on function public.public_counts() to anon, authenticated;

-- A member's card: name, number, avatar. Nothing else, and only to members.
drop policy if exists "profiles card read" on public.profiles;
create or replace view public.user_directory as
  select id, user_no, name, avatar_url from public.profiles where user_no is not null;
revoke all on public.user_directory from anon;
grant select on public.user_directory to authenticated;

-- Granted downwards by an admin, never claimed upwards by its holder —
-- now including plan and user_no. Redefined HERE, not in section 1:
-- this file runs top to bottom on a fresh database, and section 1 runs
-- before either column exists — a trigger that named them there would
-- fail the first profile update of the run.
create or replace function public.protect_feature_flags()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    if new.feature_flags is distinct from old.feature_flags then new.feature_flags := old.feature_flags; end if;
    if new.status  is distinct from old.status  then new.status  := old.status;  end if;
    if new.role    is distinct from old.role    then new.role    := old.role;    end if;
    if new.plan    is distinct from old.plan    then new.plan    := old.plan;    end if;
    if new.user_no is distinct from old.user_no then new.user_no := old.user_no; end if;
  end if;
  return new;
end $$;

-- And on the way IN. The sign-up trigger always makes the row first, so
-- this should never matter — which is exactly when a hole goes unnoticed.
-- A row a user inserts for themselves starts where everybody starts.
drop policy if exists "own profile insert" on public.profiles;
create policy "own profile insert" on public.profiles for insert
  with check (auth.uid() = id and role = 'student' and status = 'pending' and plan = 'free');

-- ============================================================
-- 42) PAYING FOR A COURSE (v149)
--
-- A subscription is bought through PayHere. The order of trust:
--
--   * The BROWSER asks to start. It never sees the merchant secret, and
--     it never writes a subscription, a payment or an entitlement — it has
--     no policy to do so. Everything below is written by the server
--     (functions/api/pay.js) with the service key.
--   * PAYHERE says a payment happened, signed with the merchant secret.
--     The server checks the signature and the amount, then grants the
--     enrolment. That notification is the only thing that grants.
--   * The return page the candidate lands on after paying says NOTHING
--     about whether they paid. It only shows what the database now holds.
--
-- The price is on the course, because the course is what is bought.
-- ============================================================

alter table public.tracks add column if not exists price_lkr numeric(10,2);
alter table public.tracks add column if not exists billing_period text not null default 'month';
alter table public.tracks drop constraint if exists tracks_billing_period_check;
alter table public.tracks add constraint tracks_billing_period_check
  check (billing_period in ('month', 'year'));
alter table public.tracks drop constraint if exists tracks_price_positive;
alter table public.tracks add constraint tracks_price_positive
  check (price_lkr is null or price_lkr > 0);

-- THE SERVER, and only the server. A request made with the service key
-- carries role 'service_role' in its signed token; a candidate's token
-- cannot say that. Used for ONE thing: letting the payment notification
-- grant an enrolment past protect_enrolment, which otherwise reverts any
-- status change not made by an admin — and the server is not an admin,
-- it has no auth.uid() at all.
create or replace function public.is_service() returns boolean
  language sql stable set search_path = public as $$
  select coalesce(auth.role(), '') = 'service_role';
$$;

create or replace function public.protect_enrolment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.is_service()) then
    if new.status is distinct from old.status then new.status := old.status; end if;
    if new.valid_until is distinct from old.valid_until then new.valid_until := old.valid_until; end if;
  end if;
  return new;
end $$;

create table if not exists public.subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  track_id    text not null references public.tracks(id) on delete restrict,
  order_id    text not null unique,            -- ours: 'AUR-…', sent to PayHere
  gateway     text not null default 'payhere',
  mode        text not null default 'sandbox', -- which PayHere took the money
  amount_lkr  numeric(10,2) not null,
  period      text not null default 'month',
  status      text not null default 'pending',
  gateway_subscription_id text,                -- PayHere's, once it has one
  current_period_end timestamptz,              -- what the enrolment was granted to
  cancel_requested_at timestamptz,             -- asked, and the gateway did not confirm
  cancelled_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.subscriptions drop constraint if exists subscriptions_status_check;
alter table public.subscriptions add constraint subscriptions_status_check
  check (status in ('pending', 'active', 'cancelled', 'failed', 'lapsed', 'completed'));
alter table public.subscriptions drop constraint if exists subscriptions_mode_check;
alter table public.subscriptions add constraint subscriptions_mode_check
  check (mode in ('sandbox', 'live'));
alter table public.subscriptions drop constraint if exists subscriptions_period_check;
alter table public.subscriptions add constraint subscriptions_period_check
  check (period in ('month', 'year'));
create index if not exists subscriptions_user_idx on public.subscriptions (user_id);
create index if not exists subscriptions_gateway_idx on public.subscriptions (gateway_subscription_id);

create table if not exists public.payments (
  id              uuid primary key default gen_random_uuid(),
  subscription_id uuid references public.subscriptions(id) on delete set null,
  user_id         uuid references auth.users(id) on delete set null,
  order_id        text not null,
  payment_id      text not null unique,        -- PayHere's; a re-sent notification is the same row
  amount          numeric(10,2),
  currency        text,
  status_code     int,
  message_type    text,
  method          text,
  raw             jsonb not null default '{}', -- what PayHere sent, card fields removed
  created_at      timestamptz not null default now()
);
create index if not exists payments_user_idx on public.payments (user_id);

-- READ: your own, or an admin. WRITE: nobody through the API — there is
-- no insert, update or delete policy for a member, so RLS refuses them.
-- An admin may update a subscription, which is how a cancellation made
-- by hand in the PayHere portal is recorded here.
alter table public.subscriptions enable row level security;
alter table public.payments enable row level security;
drop policy if exists "subscriptions own read"     on public.subscriptions;
drop policy if exists "subscriptions admin read"   on public.subscriptions;
drop policy if exists "subscriptions admin update" on public.subscriptions;
drop policy if exists "payments own read"          on public.payments;
drop policy if exists "payments admin read"        on public.payments;
create policy "subscriptions own read" on public.subscriptions for select using (auth.uid() = user_id);
create policy "subscriptions admin read" on public.subscriptions for select using (public.is_admin());
create policy "subscriptions admin update" on public.subscriptions for update
  using (public.is_admin()) with check (public.is_admin());
create policy "payments own read" on public.payments for select using (auth.uid() = user_id);
create policy "payments admin read" on public.payments for select using (public.is_admin());

-- ---------- 43) WHAT HAPPENED TO A SET, AND WHO DID IT (v156) ----------
-- The developer's menu on a paper answers "when was this published, who
-- read it, which edition is it" from the row. What the row cannot say is
-- what happened BEFORE its present state: a second review overwrites the
-- first, and a paper moved between courses remembers only where it is now.
--
-- WRITTEN BY A TRIGGER, not by the app. The app has six ways to change a
-- paper and will grow more; a history that depends on each of them
-- remembering to write it is a history with holes. Nobody can add to it,
-- correct it or clear it through the API, because there is no policy that
-- lets them.
create table if not exists public.content_log (
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  set_table text not null,
  set_id    text not null,
  actor     uuid,                 -- no foreign key: a log must never be able
                                  -- to refuse the write it is recording
  action    text not null,
  detail    jsonb not null default '{}'
);
create index if not exists content_log_set_idx on public.content_log (set_table, set_id, at desc);
alter table public.content_log enable row level security;
drop policy if exists "content log admin read" on public.content_log;
create policy "content log admin read" on public.content_log for select using (public.is_admin());

create or replace function public.log_content_change() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  who uuid := auth.uid();
  sid text;
begin
  if tg_op = 'DELETE' then
    insert into content_log (set_table, set_id, actor, action, detail)
      values (tg_table_name, old.id, who, 'deleted',
              jsonb_build_object('title', coalesce(old.meta->>'title', old.meta->>'topic')));
    return old;
  end if;
  sid := new.id;
  if tg_op = 'INSERT' then
    insert into content_log (set_table, set_id, actor, action, detail)
      values (tg_table_name, sid, who, 'added',
              jsonb_build_object('status', new.review_status, 'edition', new.edition));
    return new;
  end if;

  if new.review_status is distinct from old.review_status then
    insert into content_log (set_table, set_id, actor, action, detail)
      values (tg_table_name, sid, who,
              case when new.review_status = 'published' then 'published'
                   when old.review_status = 'published' then 'unpublished'
                   else 'status' end,
              jsonb_build_object('from', old.review_status, 'to', new.review_status));
  end if;
  if new.tracks is distinct from old.tracks or new.subject is distinct from old.subject then
    insert into content_log (set_table, set_id, actor, action, detail)
      values (tg_table_name, sid, who, 'moved',
              jsonb_build_object('from', to_jsonb(old.tracks), 'to', to_jsonb(new.tracks),
                                 'subject', new.subject));
  end if;
  if new.edition is distinct from old.edition then
    insert into content_log (set_table, set_id, actor, action, detail)
      values (tg_table_name, sid, who, 'edition',
              jsonb_build_object('from', old.edition, 'to', new.edition));
  end if;
  if (new.archived_at is null) <> (old.archived_at is null) then
    insert into content_log (set_table, set_id, actor, action)
      values (tg_table_name, sid, who, case when new.archived_at is null then 'restored' else 'archived' end);
  end if;
  if new.meta is distinct from old.meta then
    if new.meta->>'topicId' is distinct from old.meta->>'topicId' then
      insert into content_log (set_table, set_id, actor, action, detail)
        values (tg_table_name, sid, who, 'topic',
                jsonb_build_object('from', old.meta->>'topicId', 'to', new.meta->>'topicId'));
    end if;
    -- The editor's screen saves on every pause, so an afternoon's work is
    -- hundreds of updates. One line an hour per person says the same thing.
    if (new.meta - 'topicId' - 'sectionId' - 'categoryId')
       is distinct from (old.meta - 'topicId' - 'sectionId' - 'categoryId') then
      update content_log set at = now()
        where id = (select l.id from content_log l
                     where l.set_table = tg_table_name and l.set_id = sid and l.action = 'edited'
                       and l.actor is not distinct from who and l.at > now() - interval '1 hour'
                     order by l.at desc limit 1);
      if not found then
        insert into content_log (set_table, set_id, actor, action)
          values (tg_table_name, sid, who, 'edited');
      end if;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.log_content_change() from public, anon, authenticated;

drop trigger if exists papers_log on public.papers;
create trigger papers_log after insert or update or delete on public.papers
  for each row execute function public.log_content_change();
drop trigger if exists osce_log on public.osce_stations;
create trigger osce_log after insert or update or delete on public.osce_stations
  for each row execute function public.log_content_change();
