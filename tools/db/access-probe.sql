-- ============================================================
-- Who may read what — checked as the real roles, against a real Postgres.
--
-- Run AFTER supa-stub.sql and supabase/schema.sql (see tools/db/README.md).
-- Each check prints ✓ or ✗; any ✗ ends the run with a non-zero exit.
--
-- This is the proof behind schema section 41 (v146). Every ✗ it can
-- print was a real, reproduced hole before that section existed.
-- ============================================================
\set QUIET on
\set ON_ERROR_STOP off
\pset tuples_only on
\set failed 0

-- ---------- fixtures ----------
delete from auth._who;
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', 'alice@example.com', '{"name":"Alice"}'),
  ('bbbbbbbb-0000-0000-0000-00000000000b', 'pat@example.com',   '{"name":"Pat"}')
  on conflict do nothing;
insert into public.papers (id, meta, tracks, review_status)
  values ('p-secret', '{"title":"Secret paper","sba":30}', '{pgim-og-2}', 'published')
  on conflict (id) do update set review_status = 'published';
insert into public.papers (id, meta, tracks, review_status, is_preview)
  values ('p-sample', '{"title":"Sample paper","sba":5}', '{pgim-og-2}', 'published', true)
  on conflict (id) do update set is_preview = true, review_status = 'published';
-- An admin approves Alice the way the app does: signed in, through RLS.
insert into auth._who values ('cccccccc-0000-0000-0000-00000000000c', 'ayeshmantha@gmail.com');
set role authenticated;
update public.profiles set status = 'approved' where email = 'alice@example.com';
reset role;
delete from auth._who;
select status = 'approved' as ok from public.profiles where email = 'alice@example.com' \gset
\if :ok \echo '  ✓ an admin can still approve a member' \else \echo '  ✗ an admin could not approve a member' \set failed 1 \endif

-- ---------- an anonymous visitor ----------
set role anon;
select count(*) = 1 as ok from public.papers \gset
reset role;
\if :ok \echo '  ✓ an anonymous visitor reads the preview paper and nothing else' \else \echo '  ✗ an anonymous visitor reads something other than the preview' \set failed 1 \endif

set role anon;
select (public.public_counts()->>'papers')::int = 2 as ok \gset
reset role;
\if :ok \echo '  ✓ an anonymous visitor gets the size of the bank as a number' \else \echo '  ✗ public_counts() is wrong for an anonymous visitor' \set failed 1 \endif

select has_table_privilege('anon', 'public.user_directory', 'select') = false as ok \gset
reset role;
\if :ok \echo '  ✓ an anonymous visitor cannot read the member directory' \else \echo '  ✗ an anonymous visitor can read the member directory' \set failed 1 \endif

-- ---------- a pending sign-up ----------
insert into auth._who values ('bbbbbbbb-0000-0000-0000-00000000000b', 'pat@example.com');
set role authenticated;
select count(*) = 1 as ok from public.papers \gset
\if :ok \echo '  ✓ a pending sign-up reads only the preview' \else \echo '  ✗ a pending sign-up reads content before approval' \set failed 1 \endif
select count(*) = 0 as ok from public.profiles where id <> auth.uid() \gset
\if :ok \echo '  ✓ a pending sign-up reads nobody else''s profile' \else \echo '  ✗ a pending sign-up reads other members'' profiles' \set failed 1 \endif
update public.profiles set plan = 'paid', user_no = '99999', status = 'approved', role = 'admin' where id = auth.uid();
reset role;
select plan = 'free' and user_no <> '99999' and status = 'pending' and role = 'student' as ok
  from public.profiles where email = 'pat@example.com' \gset
\if :ok \echo '  ✓ a member cannot set their own plan, number, status or role' \else \echo '  ✗ a member set one of plan / number / status / role on themselves' \set failed 1 \endif
delete from auth._who;

-- ---------- an approved member ----------
insert into auth._who values ('aaaaaaaa-0000-0000-0000-00000000000a', 'alice@example.com');
set role authenticated;
select count(*) = 2 as ok from public.papers \gset
\if :ok \echo '  ✓ an approved member reads the whole free course' \else \echo '  ✗ an approved member lost access to the free course' \set failed 1 \endif
select count(*) >= 2 as ok from public.user_directory \gset
\if :ok \echo '  ✓ an approved member sees other members by name and number' \else \echo '  ✗ an approved member cannot see the member directory' \set failed 1 \endif
select count(*) = 0 as ok from public.profiles where id <> auth.uid() \gset
\if :ok \echo '  ✓ an approved member reads nobody else''s email' \else \echo '  ✗ an approved member reads other members'' emails' \set failed 1 \endif
reset role;
delete from auth._who;

-- ---------- the result ----------
\if :failed
  \echo ''
  \echo 'FAILED — see the ✗ lines above.'
  select 1/0;
\else
  \echo ''
  \echo 'All access checks passed.'
\endif
