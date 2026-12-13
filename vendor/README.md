# Vendored libraries

Files here are third-party code served from AUREUM's own domain, **byte for
byte as published to npm**. Do not edit them — not even to add a comment —
or the hash below stops proving where they came from.

## `supabase-js-2.120.0.js`

The Supabase client: every sign-in, sign-up, password reset and database
read goes through it.

| | |
|---|---|
| Package | `@supabase/supabase-js@2.120.0` |
| File | `dist/umd/supabase.js` from the npm tarball |
| sha384 | `sha384-52qrr4g2otI6DO3GY9aVkrMvpcIQmZsUFXzMF3SqV/x7cWDxfdXmNBaNj1lio1MV` |
| Licence | MIT — `supabase-js-LICENSE` |

**Why it is here and not on a CDN.** Until v146 it was loaded as
`cdn.jsdelivr.net/npm/@supabase/supabase-js@2` — no exact version, no
integrity check. Every new release of the library went straight into
AUREUM's login the moment it was published, reviewed by nobody; a broken
release would have locked every candidate out, and a compromised one
would have been handed every password typed into the sign-in form. Served
from here it changes only when somebody commits a new file, and the
version is in the filename so a browser can never mix two.

**Verifying it:**

```sh
npm pack @supabase/supabase-js@2.120.0
tar xzf supabase-supabase-js-2.120.0.tgz
openssl dgst -sha384 -binary package/dist/umd/supabase.js | openssl base64 -A
openssl dgst -sha384 -binary vendor/supabase-js-2.120.0.js  | openssl base64 -A
```

The two must match.

**Upgrading:** take `dist/umd/supabase.js` from the new version's tarball,
commit it as `vendor/supabase-js-<version>.js`, change the one path in
`js/backend.js` (`SUPABASE_JS`), update this table, delete the old file,
and run the whole suite plus a real sign-in on the preview deployment.
