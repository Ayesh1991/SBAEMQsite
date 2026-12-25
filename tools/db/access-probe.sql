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

-- ---------- paying for a course (v149) ----------
insert into public.tracks (id, name, short, stage, is_live, is_free, price_lkr, billing_period)
  values ('paid-test', 'A paid course', 'Paid', 'pg-exit', true, false, 2500, 'month')
  on conflict (id) do update set is_free = false, is_live = true, price_lkr = 2500;
insert into public.papers (id, meta, tracks, review_status)
  values ('p-paid', '{"title":"Paid paper","sba":10}', '{paid-test}', 'published')
  on conflict (id) do update set review_status = 'published';

insert into auth._who values ('aaaaaaaa-0000-0000-0000-00000000000a', 'alice@example.com');
set role authenticated;
insert into public.enrolments (user_id, track_id, status) values (auth.uid(), 'paid-test', 'trial');
update public.enrolments set status = 'active', valid_until = now() + interval '1 year'
  where user_id = auth.uid() and track_id = 'paid-test';
select count(*) = 0 as ok from public.papers where id = 'p-paid' \gset
\if :ok \echo '  ✓ a member cannot make their own paid enrolment active' \else \echo '  ✗ a member granted themselves a paid course' \set failed 1 \endif
\set ON_ERROR_STOP off
insert into public.subscriptions (user_id, track_id, order_id, amount_lkr, status)
  values (auth.uid(), 'paid-test', 'AUR-forged', 1, 'active');
insert into public.payments (user_id, order_id, payment_id, amount, status_code)
  values (auth.uid(), 'AUR-forged', 'pay-forged', 1, 2);
reset role;
select (select count(*) from public.subscriptions where order_id = 'AUR-forged') = 0
   and (select count(*) from public.payments where payment_id = 'pay-forged') = 0 as ok \gset
\if :ok \echo '  ✓ a member cannot write a subscription or a payment' \else \echo '  ✗ a member wrote their own subscription or payment' \set failed 1 \endif
delete from auth._who;

-- The server, as the payment notification runs it: the service key.
set request.jwt.claims = '{"role":"service_role"}';
set role service_role;
insert into public.subscriptions (user_id, track_id, order_id, amount_lkr, status, current_period_end)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', 'paid-test', 'AUR-real', 2500, 'active', now() + interval '33 days');
insert into public.enrolments (user_id, track_id, status, valid_until)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', 'paid-test', 'active', now() + interval '33 days')
  on conflict (user_id, track_id) do update set status = excluded.status, valid_until = excluded.valid_until;
reset role;
reset request.jwt.claims;
select status = 'active' and valid_until > now() as ok from public.enrolments
  where user_id = 'aaaaaaaa-0000-0000-0000-00000000000a' and track_id = 'paid-test' \gset
\if :ok \echo '  ✓ the payment notification can grant a paid course' \else \echo '  ✗ protect_enrolment reverted the server''s grant' \set failed 1 \endif

insert into auth._who values ('aaaaaaaa-0000-0000-0000-00000000000a', 'alice@example.com');
set role authenticated;
select count(*) = 1 as ok from public.papers where id = 'p-paid' \gset
\if :ok \echo '  ✓ a paying member reads the paid course' \else \echo '  ✗ a paying member cannot read what they paid for' \set failed 1 \endif
select count(*) = 1 as ok from public.subscriptions \gset
\if :ok \echo '  ✓ a member reads their own subscription' \else \echo '  ✗ a member cannot read their own subscription' \set failed 1 \endif
update public.subscriptions set status = 'active', current_period_end = now() + interval '10 years';
select current_period_end < now() + interval '1 year' as ok from public.subscriptions where order_id = 'AUR-real' \gset
\if :ok \echo '  ✓ a member cannot extend their own subscription' \else \echo '  ✗ a member extended their own subscription' \set failed 1 \endif
reset role;
delete from auth._who;

insert into auth._who values ('bbbbbbbb-0000-0000-0000-00000000000b', 'pat@example.com');
set role authenticated;
select count(*) = 0 as ok from public.subscriptions \gset
\if :ok \echo '  ✓ a member reads nobody else''s subscription' \else \echo '  ✗ a member reads other members'' subscriptions' \set failed 1 \endif
reset role;
delete from auth._who;

insert into auth._who values ('cccccccc-0000-0000-0000-00000000000c', 'ayeshmantha@gmail.com');
set role authenticated;
select count(*) >= 1 as ok from public.subscriptions \gset
\if :ok \echo '  ✓ an admin reads every subscription' \else \echo '  ✗ an admin cannot read subscriptions' \set failed 1 \endif
reset role;
delete from auth._who;

-- ---------- the history of a set (v156, section 43) ----------
insert into auth._who values ('cccccccc-0000-0000-0000-00000000000c', 'ayeshmantha@gmail.com');
set role authenticated;
insert into public.papers (id, meta, tracks) values ('p-log', '{"title":"Logged","topicId":"a"}', '{pgim-og-2}')
  on conflict (id) do nothing;
update public.papers set review_status = 'published' where id = 'p-log';
update public.papers set tracks = '{paid-test}' where id = 'p-log';
update public.papers set archived_at = now() where id = 'p-log';
update public.papers set meta = '{"title":"Logged","topicId":"b"}' where id = 'p-log';
update public.papers set meta = '{"title":"Logged again","topicId":"b"}' where id = 'p-log';
update public.papers set meta = '{"title":"Logged thrice","topicId":"b"}' where id = 'p-log';
update public.papers set review_status = 'draft' where id = 'p-log';
delete from public.papers where id = 'p-log';
select string_agg(action, ',' order by id) = 'added,published,moved,archived,topic,edited,unpublished,deleted' as ok
  from public.content_log where set_id = 'p-log' and actor = 'cccccccc-0000-0000-0000-00000000000c' \gset
\if :ok \echo '  ✓ every change to a set is written down, with who made it' \else \echo '  ✗ the history of a set has a hole in it' \set failed 1 \endif
delete from public.content_log;
update public.content_log set action = 'nothing';
reset role;
select count(*) >= 8 and count(*) filter (where action = 'nothing') = 0 as ok from public.content_log \gset
\if :ok \echo '  ✓ not even an admin can rewrite the history' \else \echo '  ✗ the history can be edited through the API' \set failed 1 \endif
delete from auth._who;

insert into auth._who values ('aaaaaaaa-0000-0000-0000-00000000000a', 'alice@example.com');
set role authenticated;
select count(*) = 0 as ok from public.content_log \gset
\if :ok \echo '  ✓ a member cannot read the history' \else \echo '  ✗ a member can read who changed what' \set failed 1 \endif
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
