# Course subscriptions through PayHere — setting it up

v149 lets a candidate pay for a course by card, monthly or yearly, through
[PayHere](https://www.payhere.lk) recurring payments. This page is the
part the code cannot do: the merchant account, the Cloudflare settings and
a test run on the sandbox.

**Do it on the sandbox first.** Nothing here touches real money until
`PAYHERE_MODE` is `live` in Cloudflare's *Production* environment.

## How it works (one paragraph)

The candidate taps **Subscribe** on `#/subscription`. The browser asks
`/api/pay` (a Pages Function) to start. The function writes a *pending*
subscription, signs the amount with the merchant secret, and returns a
form that the browser posts to PayHere's own checkout page. The candidate
pays there. PayHere then calls `/api/pay?notify=1` **server to server**.
The function checks PayHere's signature and the amount, records the
payment, and grants the course until the next charge date plus three
days. Each renewal does the same again. The page the candidate returns to
claims nothing; it reads the database and waits for that notification.

## 1. A PayHere sandbox account

1. Sign up at **https://sandbox.payhere.lk** (separate from a live account).
2. **Integrations** (left-hand menu) **→ Add Domain/App.** Enter the
   address the app is tested on, host only (no `https://`). For a
   Cloudflare preview use the **branch alias**, which stays the same for
   every push. Copy it from Cloudflare → Pages → your project →
   Deployments: it is the address under the branch name, not a
   per-deployment `abc123.<project>.pages.dev` one. Cloudflare may
   shorten a long branch name, so copy it rather than typing it.
   Approval can take up to a day.
3. Once it is approved, copy two things from **Integrations**:
   - the **Merchant ID**;
   - the **Merchant Secret** shown against that domain. *It is per
     domain:* a checkout from any other address is refused as an
     unauthorised payment request.
4. For cancelling from the app (optional): **Settings → API Keys →
   Create API Key**. Give it a name, the same domain under *Allowed
   domains*, and tick the **Subscription Management** permission. Copy
   the **App ID** and **App Secret** it shows.

**While on the sandbox, test with a course that is not Open.** Only an
admin can buy one of those. The sandbox test cards are public, so with
sandbox credentials anyone who subscribes to an *open* paid course with
one gets the course for nothing.

## 2. Cloudflare

**Pages → your project → Settings → Variables and Secrets.** Set these on
the **Preview** environment for the sandbox. Set them again with live
values on **Production** only when you go live.

| Name | Type | Value |
|---|---|---|
| `PAYHERE_MODE` | text | `sandbox` (Preview) · `live` (Production) |
| `PAYHERE_MERCHANT_ID` | text | Merchant ID |
| `PAYHERE_MERCHANT_SECRET` | **secret** | Merchant Secret for that domain |
| `PAYHERE_APP_ID` | text | App ID (optional — cancelling) |
| `PAYHERE_APP_SECRET` | **secret** | App Secret (optional) |
| `SUPABASE_URL` | text | already set for the AI functions |
| `SUPABASE_ANON_KEY` | text | already set |
| `SUPABASE_SERVICE_KEY` | **secret** | Supabase → Settings → API → `service_role`. The notification writes with it. |

The merchant secret, the app secret and the service key must **never** be
put in the repo, in `js/config.js` or anywhere in the browser.

Redeploy after changing variables. Cloudflare applies them only to new
deployments.

## 3. Supabase

Run `supabase/schema.sql` (all of it, as always). Section 42 adds:

- `tracks.price_lkr` and `tracks.billing_period`;
- the `subscriptions` and `payments` tables. A member may read their own
  rows and write none. An admin may read all of them, and may update a
  subscription to record a cancellation made by hand;
- `is_service()`, so that the payment notification's grant gets past
  `protect_enrolment`. Without it the trigger would silently undo every
  paid enrolment.

This release also fixes the schema so it can be re-run: before v149 it
stopped at `user_directory` on any database that had run v146.

## 4. Price a course

**Console → Courses.** Open the course and set **Price in rupees** and
**Charged every** (month or year). Untick **Free**. A free course is never
charged for, whatever its price says.

A course that is not **Open** can still be bought, by an **admin only**.
That is how you test the whole flow before candidates can see the course.

## 5. A test run on the sandbox

1. Open the preview at the branch-alias address from step 1, signed in as
   an admin.
2. **Profile → See plans** (or `#/subscription`) → **Subscribe**. Enter a
   mobile number and city, then **Continue to PayHere**.
3. On PayHere's sandbox page pay with a test card (any future expiry, any
   CVV):
   - Visa `4916217501611292`
   - Mastercard `5307732125531191`
   - Amex `346781005510225`

   Any other number is declined, which is how you test a failure.
4. You come back to `#/subscription`. It says *PayHere is confirming…*
   for a few seconds, then *You're subscribed*.
5. Check **Console → Subscriptions**: the row is active, marked
   **TEST**, and has a PayHere subscription id.
6. **Cancel** on `#/subscription`. On the sandbox it should cancel at
   once. Access stays until the end of the paid period.

If step 4 never resolves, the notification did not arrive or was refused.
**Cloudflare → Pages → Functions → Real-time logs** shows the reason in
the response body: `bad signature` (wrong secret for this domain),
`wrong merchant`, `amount mismatch` or `unknown order`. PayHere cannot
reach `localhost`, so the full round trip only works on a deployed
address.

## 6. Going live

1. Get the **live** merchant account approved by PayHere (business
   documents). Add the production domain under Integrations, and
   ask PayHere to enable **recurring payments**; it is not on by default.
2. Set the Production variables with live values and `PAYHERE_MODE=live`.
3. **Cancelling through the API on live.** PayHere's live merchant APIs
   only answer IP addresses they have whitelisted (email
   support@payhere.lk), and a Pages Function has no fixed IP. So on live,
   expect a candidate's **Cancel** to be recorded as a *request*. The
   candidate is told it will be done within a working day. It appears
   under **Console → Subscriptions → Cancellations to finish in PayHere**.
   Cancel it in the PayHere portal (search the order id), then press
   **Cancelled in PayHere ✓**. **Until you do, PayHere keeps charging.**
   Check that list every working day.

## What is deliberately not here

- **No card details are stored.** PayHere sends a masked number and the
  holder's name with every notification; the function drops both before
  storing anything.
- **`profiles.plan` is not written.** "Paid" (no ads, no daily question
  limit) is worked out from a live subscription, so it can't outlive one.
- **Price changes don't reach existing subscribers.** PayHere keeps
  charging what each one agreed to. Changing that would mean cancelling
  and asking them to subscribe again.
- **International cards in other currencies.** PayHere charges in LKR. A
  merchant-of-record service (e.g. Polar or Paddle) is the route if
  candidates abroad are ever a market.
