-- A Supabase-shaped database: the roles, the auth and storage schemas,
-- and the auth.* functions RLS policies call. Enough to run schema.sql
-- for real and then act as anon / a signed-in user against it.
drop database if exists aureum;
create database aureum;
\c aureum
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
create schema auth; create schema storage; create schema extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pgcrypto;
create table auth.users (id uuid primary key default gen_random_uuid(), email text,
  raw_user_meta_data jsonb default '{}', created_at timestamptz default now());
-- whoever "is signed in" for the current test step
create table auth._who (id uuid, email text);
create or replace function auth.uid() returns uuid language sql stable as $$ select id from auth._who limit 1 $$;
-- A service-key request is told apart the way Supabase does it: by the
-- role claim in its signed token, which PostgREST puts in this setting.
-- `set request.jwt.claims = '{"role":"service_role"}'` plays the server.
create or replace function auth.role() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
                  case when exists (select 1 from auth._who) then 'authenticated' else 'anon' end) $$;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce((select jsonb_build_object('email', email) from auth._who limit 1), '{}'::jsonb) $$;
create table storage.buckets (id text primary key, name text, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[], created_at timestamptz default now());
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text,
  owner uuid, metadata jsonb, created_at timestamptz default now());
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text) returns text[] language sql immutable as $$
  select string_to_array(name, '/') $$;
-- Supabase grants table access to these roles by default; RLS is what narrows it.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
grant usage on schema public, auth, storage to anon, authenticated, service_role;
grant select on auth._who to anon, authenticated;
