# Somaiya Youth Parliament: Registration and Allocation System

Delegate registration, UPI payment verification, wave based portfolio allocation and email
delivery for the Somaiya Debating Society. Built with Next.js (App Router), TypeScript,
Tailwind CSS and Supabase, hosted on Vercel, with a Google Apps Script mailer.

`CLAUDE.md` is the master brief. Read it first.

## What is inside

| Path | What |
| --- | --- |
| `app/(public)` | Registration page `/`, delegate status page `/status/TOKEN`, team page `/team/TOKEN` |
| `app/admin` | Google sign-in and the admin panel (Dashboard, Registrations, Committees and Portfolios, Waves, Allocation, Emails, Team and Leaderboard, Settings, Audit log, Tools) |
| `app/api` | `register`, `qr`, `health`, `cron/keepalive`, `cron/sheet-sync`, `admin/export` |
| `lib/allocation` | Pure allocation engine (Hungarian solver, scoring, balance loop) with Vitest tests |
| `lib/server` | Server only helpers. The Supabase service key is used only here |
| `supabase/migrations` | Database schema, RLS, storage bucket, default settings and email templates |
| `apps-script/Code.gs` | Mailer and Google Sheet sync web app |
| `.github/workflows` | Keep-alive (every 2 days), Sheet sync (every 6 hours), CI (typecheck and tests) |

## 1. Put the code on GitHub

1. Unzip this folder.
2. Atharva creates a **private** GitHub repo (no README, no .gitignore).
3. In a terminal inside the folder:

```bash
git init -b main
```

```bash
git add -A
```

```bash
git commit -m "Initial import"
```

```bash
git remote add origin https://github.com/OWNER/REPO.git
```

```bash
git push -u origin main
```

Invite the builder under repo Settings, Collaborators.

## 2. Supabase (free plan)

1. Create a project at supabase.com under Atharva's account. Pick the Mumbai region (`ap-south-1`) if offered.
2. **SQL Editor**: open `supabase/migrations/20261207000001_init.sql`, paste the whole file and click Run. It is safe to run again.
3. Still in the SQL editor, add the two admins (their Google account emails):

```sql
insert into admins (email, name) values
  ('first.admin@somaiya.edu', 'First Admin'),
  ('second.admin@somaiya.edu', 'Second Admin');
```

4. **Project Settings, API**: copy the Project URL, the `anon` public key and the `service_role` key. The service role key is a secret.
5. Storage: the migration creates a private bucket called `uploads`. Check it exists under Storage. Do not make it public.

## 3. Google sign-in for admins

1. Go to console.cloud.google.com, create a project (for example "SYP Admin").
2. **APIs and Services, OAuth consent screen**: User type External (or Internal if your Workspace allows), app name, support email. Add the two admin emails as test users if the app stays in Testing mode.
3. **Credentials, Create credentials, OAuth client ID**, type Web application.
   - Authorized redirect URI: `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback` (shown in Supabase under Authentication, Providers, Google).
4. Copy the Client ID and Client secret.
5. Supabase, **Authentication, Providers, Google**: enable, paste both values, save.
6. Supabase, **Authentication, URL Configuration**:
   - Site URL: your Vercel URL, for example `https://syp.vercel.app`
   - Redirect URLs: add `http://localhost:3000/auth/callback` and `https://YOUR-VERCEL-URL/auth/callback`

Anyone can complete Google sign-in, but only emails in the `admins` table get into the panel. Everyone else sees "Access refused".

## 4. Mailer and Sheet sync (Apps Script, from debsoc@somaiya.edu)

1. Sign in to Google as **debsoc@somaiya.edu** and open script.google.com, click New project. Name it "SYP Mailer".
2. Delete the sample code, paste all of `apps-script/Code.gs`, save.
3. Optional but tidy: Project Settings, tick "Show appsscript.json", then replace its content with `apps-script/appsscript.json`.
4. **Project Settings, Script Properties**, add:
   - `SHARED_SECRET`: a long random string (for example from a password manager). The same value goes into `MAILER_SECRET` below.
   - `SHEET_ID` (optional): the ID of an existing Google Sheet to sync into. If left empty, the first sync creates a Sheet in the debsoc Drive and stores its ID.
5. In the editor, choose the function `authorize` and click Run. Approve the permissions (send email, Sheets). If Google warns the app is unverified, click Advanced, then Go to SYP Mailer.
6. **Deploy, New deployment**, type Web app:
   - Execute as: **Me (debsoc@somaiya.edu)**
   - Who has access: **Anyone**
   - Deploy, then copy the Web app URL (ends in `/exec`).
7. When you change `Code.gs` later, use Deploy, Manage deployments, Edit, New version, so the URL stays the same.

If the college Workspace blocks Apps Script web apps or "Anyone" access, stop and tell Atharva: the mailer cannot work from that account until IT allows it.

Quotas: a Workspace account can send about 1,500 emails a day through Apps Script (a personal Gmail about 100). The admin panel shows the remaining quota.

## 5. Run it locally

You need Node.js 20 or newer.

```bash
npm install
```

```bash
cp .env.example .env.local
```

Fill in `.env.local`:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key (secret) |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` locally, the Vercel URL in production |
| `MAILER_URL` | Apps Script web app URL (or set it in admin Settings) |
| `MAILER_SECRET` | Same value as the `SHARED_SECRET` Script Property |
| `CRON_SECRET` | Any long random string, used by GitHub Actions |

```bash
npm run dev
```

Open http://localhost:3000/admin and sign in with an admin Google account.

Checks:

```bash
npm test
```

```bash
npm run typecheck
```

## 6. Deploy on Vercel (Hobby plan)

1. Atharva signs in to vercel.com with GitHub, clicks Add New, Project, imports the repo. Framework: Next.js (detected). No build settings to change.
2. Before the first deploy, open **Environment Variables** and add every variable from the table above, with `NEXT_PUBLIC_SITE_URL` set to the production URL (for example `https://syp.vercel.app`). Apply them to Production and Preview.
3. Deploy. Every push to `main` deploys automatically, so the builder does not need a Vercel account.
4. If you change `NEXT_PUBLIC_*` variables later, redeploy (they are baked in at build time).
5. Add the production URL to Supabase Authentication, URL Configuration (step 3.6).

## 7. Scheduled jobs (GitHub Actions)

In the GitHub repo, Settings, Secrets and variables, Actions, add repository secrets:

- `SITE_URL`: the production URL, no trailing slash
- `CRON_SECRET`: the same value as in Vercel

Then open the Actions tab and run **Database keep-alive** and **Google Sheet sync** once by hand (Run workflow) to confirm they pass. Keep-alive runs every 2 days, Sheet sync every 6 hours. GitHub pauses schedules in repos with no activity for 60 days, so check the Actions tab once a month.

Backup monitor: create a free monitor (for example UptimeRobot or Better Stack) that requests `https://YOUR-URL/api/health` every few hours. That route runs a small real query too.

## 8. First run in the admin panel

1. **Settings**: event name, labels, fees, Somaiya college list, refund policy, contact email, registration cap, thresholds, weights. Upload the UPI QR image.
2. **Committees and Portfolios**: add committees (agenda, Drive study guide link, cap) and portfolios (tier, seats). Click "Apply first-timer share" to mark reserved Standard seats.
3. **Waves**: create Wave 1, release portfolios (use the percentage helper to keep Key and Standard seats in reserve), then Open it.
4. **Team and Leaderboard**: add team members, share their referral links and private pages.
5. **Tools**: send a test email, then follow the rehearsal in the launch checklist below.

## How allocation works (short version)

- Pool: paid registrations of the wave, plus paid but unplaced delegates from earlier waves.
- Score (experienced delegates only): capped events and awards, role and approved certificate, weights from Settings.
- Cost per delegate and seat: preference rank, exact pick vs any vs different portfolio, off list 40, merit discount and first-timer penalty on Key seats, reserved Standard seats for first-timers only, carry-over boost, and a seeded tie-break under 0.1.
- Minimum cost matching (Hungarian), then a committee balance loop (average fill plus tolerance, up to 5 passes) and committee caps.
- Every delegate gets a one line reason and flags. Same seed and same data give the same result.
- Draft, then swap, move, lock and re-run around locks, then Finalize, then Release (emails go out in throttled batches).

Note on the carry-over boost: the brief defines it as minus 3 on every seat. Because it is the same for every seat, it decides who gets a seat at all when seats are short (and who keeps one when the balance loop trims a committee). It does not change which seat a delegate gets when everyone can be placed. To make it stronger, raise the setting, or change it in `lib/allocation/engine.ts` to apply only to ranked committees.

## Launch checklist

1. Mailer works from debsoc@somaiya.edu and the quota shows in the admin panel.
2. Rehearsal: Tools, Load rehearsal data, Allocation, run twice with the same seed, confirm identical results, review flags, discard the draft, then Tools, Delete rehearsal data.
3. Real committees, portfolios, tiers, fees and QR image entered. Wave 1 portfolios released.
4. Thresholds set. Registration cap set.
5. Email templates edited and test sent to both admins.
6. Keep-alive workflow has run at least once, and the external monitor is added.
7. Both admins can log in, and no other account can.
8. One real registration tested end to end from a phone, ideally with a small real payment, then cancelled.
9. Team member codes created and links shared.
10. Refund policy written in Settings (shown on the registration page).
11. Once a month, check the GitHub Actions tab so scheduled jobs are still running.

## Security notes

- Row level security is on for every table with no policies. Only the server (service role) reads or writes.
- The browser uses the anon key only for admin Google sign-in.
- Every admin page, action and admin API route checks the `admins` allowlist on each request.
- Uploads live in a private bucket. Admins see them through signed URLs that expire in 15 minutes. The UPI QR image is streamed by `/api/qr`.
- Bots are stopped by a hidden honeypot field. Test rows never trigger emails.
- Upload limit: Vercel accepts request bodies up to about 4.5 MB. Screenshots are compressed in the browser; keep the certificate limit at 3 MB or less.
