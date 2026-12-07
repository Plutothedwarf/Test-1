# Somaiya Youth Parliament Registration System: Master Brief

## Product
A registration and allocation system for the Somaiya Youth Parliament, organised by the
Somaiya Debating Society. About 200 delegates, up to 50 per committee, individual
registration only. Delegates register on a public page, pay by UPI, and later receive a
committee and portfolio by email. Two admins run everything from an admin panel.
Registration runs in waves. Allocation runs in batches after enough paid registrations
exist.

Terminology is configurable. Default labels: "Committee" and "Portfolio". Store the labels
in settings and use them everywhere in the UI and emails, so they can be renamed to
match the Youth Parliament format without code changes.

## Stack
- Next.js (App Router) with TypeScript and Tailwind CSS, hosted on Vercel.
- Supabase: Postgres, Auth (Google sign-in for admins), Storage.
- Email and Google Sheet sync: a small Google Apps Script web app in the
  debsoc@somaiya.edu account. Source lives in `/apps-script/Code.gs` in this repo. It
  accepts POST requests with a shared secret and supports actions `send_email`,
  `sync_sheet`, `quota`, and `ping`.
- Scheduled jobs: GitHub Actions (`.github/workflows`) for the database keep-alive
  ping and the Sheet sync.
- Tests: Vitest for the allocation engine.

## Principles
- Everything the admin may want to change lives in the database and is editable in the
  admin panel. No hardcoded committees, portfolios, fees, weights, or email text.
- The public site never talks to the database directly. All writes go through server
  routes using the service role key. Row level security is enabled on every table with no
  public policies.
- Allocation is deterministic for a given seed, explains itself, and never runs without the
  admin pressing the button.
- Copy rule: never use em dashes in any UI text, email text, or documentation.
- Keep the UI simple, mobile friendly, and fast. Most delegates will register from a
  phone.

## Access
- Public: registration page, delegate status page (private token link), cancel.
- Admin: Google sign-in, allowed only if the email is in the admins table (two admins to
  start).
- Team members: a private token link showing only their own referral link and counts.

## Data model (tables)
- `settings`: key/value store. Event name, labels, fees (Somaiya and outside), UPI QR
  image path, registration cap, allocation weights, thresholds, reserved first-timer
  share, certificate bonus, tier visibility toggle, mailer URL, email sender name.
- `admins`: email, name.
- `committees`: name, agenda, study_guide_url, delegate_cap, sort_order, active.
- `portfolios`: committee_id, name, description, tier (`key`, `standard`, `general`), seats
  (default 1), reserved_for_first_timers (bool), sort_order, active.
- `waves`: name, status (`draft`, `open`, `closed`, `allocated`), opens_at, closes_at.
- `wave_portfolios`: wave_id, portfolio_id (which portfolios are released in each wave).
- `team_members`: name, referral_code (short), token, active.
- `registrations`: id, created_at, wave_id, name, email (unique, case insensitive),
  phone, college, is_somaiya, first_timer, past_events_count, awards_count,
  held_chair_role, experience_text, accepts_fourth_preference, certificate_path,
  certificate_status (`none`, `pending`, `approved`, `rejected`), transaction_id (unique, 12
  digits), screenshot_path, amount_due, referral_code, referred_by_dropdown, status
  (`registered`, `paid`, `allocated`, `waitlisted`, `cancelled`), status_token, consent,
  is_test, admin_notes.
- `preferences`: registration_id, rank (1 to 4), committee_id (distinct per registration),
  portfolio_id (nullable, null means any).
- `allocation_runs`: id, wave_id, seed, settings_snapshot, created_by, status (`draft`,
  `finalized`).
- `allocations`: run_id, registration_id, portfolio_id, locked (bool), reason, flags,
  released (bool).
- `email_templates`: type, subject, body_html.
- `email_log`: registration_id, type, status, error, sent_at.
- `audit_log`: admin_email, action, entity, entity_id, before, after, created_at.

## Registration form (single page, short)
1. Details: name, email, phone, college (dropdown with Somaiya options plus Other;
   Somaiya sets the Somaiya fee, and an email not ending in somaiya.edu on a Somaiya
   registration is flagged for the admin).
2. Experience: first-timer yes/no; if no, number of MUNs/YPs done; awards won
   (number); held a chair, EB, or organiser role (yes/no); one free text box "Tell us about
   your experience". Nothing more.
3. Preferences: rank 4 different committees. Under each, one portfolio dropdown listing
   only portfolios released in the current wave for that committee, plus "Any portfolio".
   No free typing. Required checkbox: "I understand I may be allotted my 4th
   preference." Tier labels are hidden from delegates unless the setting says otherwise.
4. Optional certificate upload with this note: "Won an award or held a notable role?
   Upload your certificate or a photo from the award. Verified uploads improve your
   chance at in-demand portfolios. Uploading is optional and your registration is
   complete without it."
5. Payment: show the fee that applies, the QR image from settings, a field for the 12 digit
   UPI transaction ID, and a screenshot upload. Compress images in the browser before
   upload. Accept JPG, PNG, PDF for the certificate, with a size limit.
6. Referral: read `?ref=CODE` from the URL, keep it in localStorage so it survives
   navigation, store it with the registration. Include an optional "Who told you about us?"
   dropdown of team members as a fallback. The link code wins if both exist.
7. Consent checkbox for storing contact details. A hidden honeypot field that rejects
   bots silently. Duplicate emails are rejected with a friendly message. Duplicate
   transaction IDs are accepted but flagged for the admin.

When registrations reach the setting `registration_cap`, new registrants join the waitlist
automatically.

## Status flow
`registered` (form submitted) then `paid` (admin verified the transaction ID against the
bank statement) then `allocated` then released by email. Branches: `waitlisted`,
`cancelled`. A delegate can cancel from their status page. Cancellation frees the seat and
the admin sees a one click "promote from waitlist" suggestion. Refund tracking is manual
in `admin_notes`.

## Waves and the allocation gate
A wave releases a chosen set of portfolios. The admin panel has a helper to release a
percentage of seats per tier, so later waves keep Key and Standard seats in reserve. Only
paid registrations from the wave that are not yet locked take part. The Run Allocation
button stays locked until the thresholds in settings are met (minimum total paid, minimum
paid per committee by first choice). The admin can override with a confirmation.

## Allocation engine
Pure TypeScript module with no database calls, fully unit tested.

Score (all weights in settings): first-timer scores 0. Otherwise
`min(past_events, cap) x w_events + min(awards, cap) x w_awards + held_chair_role x w_role + approved_certificate x w_cert`.
Defaults: events 2 (cap 10), awards 3 (cap 5), role 4, certificate 3.

Cost matrix (lower is better), delegates against seat slots (a portfolio with n seats
expands into n slots):
- Exact portfolio pick at preference rank r: base cost 0, 2, 4, 6 for ranks 1 to 4.
- "Any portfolio" in a ranked committee: base cost for that rank plus 1. A different
  portfolio in a ranked committee: plus 3.
- Portfolio in a committee the delegate did not rank: cost 40, always flagged.
- Key tier: subtract `score x w_merit` (default 0.5). First-timers get +15 on Key slots.
- Standard slots marked `reserved_for_first_timers` accept first-timers only. The
  share of reserved Standard seats is a setting (default 30 percent), applied by the
  Portfolios admin screen.
- Carry-over boost: a delegate who ended with rank 3 or worse, or was waitlisted, in an
  earlier wave gets minus 3 on every slot.
- Seeded tie-break: add a random value in [0, 0.1) from a seeded generator for every
  delegate and slot pair. Store the seed so a run can be reproduced exactly.

Solver: minimum cost bipartite matching (Hungarian algorithm). Surplus delegates match
to dummy slots and are reported as unplaced.

Committee balance loop: after a solve, if any committee exceeds the balance tolerance
(settings, default average fill plus 5), reduce that committee's open slots to the tolerance
and solve again, up to 5 iterations.

Output per delegate: portfolio, a one line reason (for example "Preference 2, first-timer
reserved seat, seeded draw"), and flags: placed at rank 3 or 4, placed off list, Key seat won
by a score gap under the threshold, same college clusters above a setting, committee
under or over filled, unplaced. The experience mix per committee is shown as an
information panel, not enforced.

Admin workflow: run produces a draft. The admin can swap two delegates, move a
delegate, lock rows, and re-run around locked rows. Finalizing locks the run. Nothing is
visible to delegates until the admin releases allocations, which triggers emails.

## Referrals
Team members get an auto generated short code. Their link is the registration page URL
with `?ref=CODE`. The admin Leaderboard shows per member: total registrations, paid, and
allocated, sorted by paid. The admin can reassign a registration to another member. Each
member gets a private page at `/team/TOKEN` showing only their own link and counts.

## Emails (through the Apps Script mailer)
Templates with placeholders: `{{name}}`, `{{committee}}`, `{{portfolio}}`, `{{agenda}}`,
`{{study_guide_link}}`, `{{event_name}}`, `{{status_link}}`, `{{amount}}`. Types:
registration confirmation, payment verified, allocation, reminder, cancellation. Study
guides are sent as a Drive link per committee, never as attachments. Sending is throttled,
logged per registration, never sends the same type twice, can retry failures one by one,
has a test send to the admin, and a corrected allocation resends only to the changed
delegates. The mailer shows remaining daily quota in the admin panel.

## Admin panel pages
Dashboard (fill bars, status counts, experience mix, threshold gate), Registrations
(search, filter, edit, add manually, mark Paid, thumbnail of the payment screenshot beside
the transaction ID that opens full size on click, certificate review queue with Approve and
Reject, admin notes), Committees and Portfolios (add, edit, remove, tier, seats, reserved
flag, study guide link, agenda), Waves, Allocation, Emails, Team and Leaderboard, Settings
(fees, QR image, labels, weights, thresholds), Audit log, Tools (export CSV, sync to Sheet
now, load rehearsal data, delete rehearsal data).

## Security and hosting
RLS on everything, service role only on the server, admin routes check the allowlist on
every request, storage buckets private with signed URLs generated for admins only, rate
limiting not required beyond the honeypot. The database keep-alive runs a real query
every 2 days through GitHub Actions, with a second free external monitor as backup.

## Rehearsal mode
A Tools button creates about 200 fake registrations flagged `is_test` with varied
experience, preferences, colleges, and some cancellations, and a button deletes them all.
Test rows never trigger real emails.

---

## Implementation notes (kept in sync with the code)
These notes record decisions made while building, so future sessions stay consistent.

- Folder map:
  - `app/(public)`: registration page (`/`), `/status/[token]`, `/team/[token]`.
  - `app/admin`: login, denied, and the panel under `app/admin/(panel)`.
  - `app/api`: public `register`, `qr`, `health`; protected `cron/*`; admin `admin/*` (exports, file view).
  - `lib/allocation`: the pure engine (`engine.ts`, `hungarian.ts`, `rng.ts`, `score.ts`) with tests in `lib/allocation/__tests__`.
  - `lib/server`: server only helpers (Supabase service client, auth, settings, mailer, email, audit, gate, data loaders).
  - `supabase/migrations`: SQL schema, RLS, storage bucket, seed settings and email templates.
  - `apps-script/Code.gs`: the mailer and Sheet sync web app.
- Every admin server action calls `requireAdmin()` first and writes to `audit_log` via `audit()`.
- The service role key is used only in `lib/server/supabase.ts`, which imports `server-only`.
- The UPI QR image is stored in the private bucket and streamed by `/api/qr`, so the public
  page never needs a signed URL.
- Extra columns beyond the brief: `registrations.flags` (text array, admin warnings such as
  duplicate transaction ID or Somaiya email mismatch), `registrations.carry_over` and
  `registrations.was_waitlisted` (feed the carry-over boost), `allocations.needs_resend`
  (corrected allocations), `allocations.rank` and `allocations.score` (display).
- Email sending is client driven in batches: the admin page calls a server action that sends
  one batch (default 20, throttled) and the page repeats until done, so no request hits the
  Vercel time limit.
- Test rows (`is_test = true`) are logged as `skipped_test` and never reach the mailer.
- Carry-over boost is implemented literally (minus `carry_over_boost` on every slot). A uniform
  offset only affects placed versus unplaced and which occupants survive balance trimming; it
  cannot change which of two seats a delegate gets. The tests document this behaviour.
- Allocation pool: paid registrations of the wave plus paid registrations from earlier waves
  (or with no wave). Finalizing sets placed delegates to `allocated` and marks unplaced and
  rank 3 or worse as `carry_over`.
- One draft run per wave. Running again replaces the draft. A wave with a finalized run takes
  corrections on that run (swap, move); released rows get `needs_resend`.
- Cancellation deletes the delegate's allocation rows, which frees the seat for later runs.
- `transaction_id` is not a unique constraint, because the brief also says duplicates are
  accepted and flagged. The check constraint enforces 12 digits.
- Deploy checklist and environment setup live in README.md.
