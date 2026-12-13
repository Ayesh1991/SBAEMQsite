# Sign-up and password reset — the settings code cannot make

The flow in `js/auth-kit.js` and `js/app.js` (v147) assumes these
settings in the **Supabase dashboard**. None of them can be set from the
repo, and several of them matter more than anything in the code.

## 1. Custom SMTP — do this first

**Authentication → Emails → SMTP Settings.** Supabase's built-in mailer
is for testing only: it sends just a few emails an hour for the whole
project, and only to addresses in your own organisation unless you set a
custom provider. On launch day the confirmation emails stop arriving, and
from the candidate's side that looks like the site is broken.

Use any transactional provider (Resend, Postmark, Amazon SES, Brevo,
SendGrid). Send from your own domain (`no-reply@yourdomain`) with SPF,
DKIM and DMARC set. Without those, Gmail files the email as spam, and a
reset link in spam is a support ticket.

Once SMTP is set: **Authentication → Rate Limits** → raise *emails sent
per hour* to match the provider's plan.

## 2. URLs

**Authentication → URL Configuration.**

- **Site URL**: the production address, e.g. `https://yourdomain/`.
- **Redirect URLs**: add each address the app is served from, with the
  path, so that `emailRedirectTo` / `redirectTo` (always
  `origin + pathname`) is accepted:
  - `https://yourdomain/**`
  - `https://*.<your-pages-project>.pages.dev/**` (Cloudflare preview builds)
  - `http://127.0.0.1:8907/**` (local testing, optional)

  An address that is not on this list makes Supabase quietly send people
  to the Site URL instead.

## 3. Passwords

**Authentication → Providers → Email** (some of these are under
*Authentication → Policies*, depending on dashboard version):

| Setting | Value | Why |
|---|---|---|
| Minimum password length | **8** | The app's floor. Supabase defaults to 6, and the server's floor is the real one. |
| Password requirements | letters and digits | Matches what the meter asks for. |
| Leaked password protection | **On** (Pro plan) | Checks HaveIBeenPwned. The app's own list only stops the commonest passwords. |
| Secure email change | On | Both the old and new address must confirm. |
| Confirm email | **On** | Without it, anybody can sign up as anybody. |
| Email OTP expiry | 3600 s | The emails say "expires after an hour". |

## 4. Email templates

**Authentication → Emails → Templates.** Paste these in:

- *Confirm signup* → `supabase/email-templates/confirm-signup.html`
  Subject: **Confirm your AUREUM account**
- *Reset password* → `supabase/email-templates/reset-password.html`
  Subject: **Reset your AUREUM password**

Both use `{{ .ConfirmationURL }}`. Keep it: the app reads the link's own
`type=signup` / `type=recovery` to choose which screen to show.

## 5. Bots (later, if sign-ups get spammed)

**Authentication → Attack Protection → CAPTCHA** with Cloudflare
Turnstile. This needs a site key in `js/config.js` and a widget on the
sign-up form, which is a small code change. Approval already stops a bot
account from reading anything (v146), so for now spam costs inbox noise,
not content.

## How the flow fits together

| The candidate… | What they see | Code |
|---|---|---|
| signs up | strength meter, email-typo hint, then "Confirm your email" with **Open Gmail** and a 60-second **Resend** | `renderAuth`, `showVerifyNotice` |
| clicks the confirmation link | "Email confirmed". The course they picked is claimed here. | `renderAuthLink` → `renderEmailConfirmed` |
| tries to sign in unconfirmed | plain words + **Resend verification email** | `AuthKit.friendly` kind `unconfirmed` |
| gets the password wrong | plain words + **Reset my password**, email carried over | kind `credentials` |
| asks for a reset | "If an account exists…", worded the same either way, so no one can use it to check whether an address has an account | `showSent` |
| clicks the reset link | meter, confirm, "sign out every other device" (on) | `renderResetPassword` |
| clicks an expired/used link | "This link has expired" + send a fresh one, either kind | `renderLinkProblem` |

The tokens are taken out of the address bar and the history as soon as
the page reads them (`#/auth/link`). The Supabase client no longer reads
the URL itself (`detectSessionInUrl: false`).
