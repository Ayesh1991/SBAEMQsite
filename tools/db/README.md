# Checking the database's access rules for real

`npm test` drives the app in a browser against the **local** backend,
which has no row-level security at all. So it cannot tell you who the
*database* lets read what — and that is exactly where AUREUM's security
lives (rule 4 in `CLAUDE.md`).

This folder checks it against a real Postgres, as the real roles.

| File | What it is |
|---|---|
| `supa-stub.sql` | Makes a Postgres look like Supabase: the `anon` / `authenticated` roles, `auth.users`, `auth.uid()`, `auth.role()`, `auth.jwt()`, a minimal `storage` schema, and Supabase's default grants. |
| `access-probe.sql` | Acts as an anonymous visitor, a pending sign-up and an approved member, and checks what each can read and change. Prints ✓/✗; exits non-zero on any ✗. |

```sh
psql -v ON_ERROR_STOP=1 -f tools/db/supa-stub.sql          # creates database `aureum`
psql -d aureum -v ON_ERROR_STOP=1 -f supabase/schema.sql   # the real schema, unmodified
psql -d aureum -f tools/db/access-probe.sql                # the checks
```

Run the schema twice if you like — it is meant to be re-runnable, and that
is worth knowing too.

**Run superuser `psql` with care:** a superuser bypasses RLS entirely, which
is why every check here does `set role anon` / `set role authenticated`
first. A probe that forgets will happily "pass" a test that should fail —
that happened once while writing v139's checks.

Written for v146, when this found that an anonymous visitor could read the
whole free course, that approval was enforced only in the browser, that
every member could read every other member's email, and that two columns
(`plan`, `user_no`) could be set by their own holder.
