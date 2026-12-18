# IDH IM Case Tracker

Clinical case logbook, Annex A competency tracker and (from Phase 2) academic conference records for the
Internal Medicine residents of Iloilo Doctors' Hospital.

| Phase | Status |
| --- | --- |
| 0 — Annex A extraction, schema, counting engine | Done (draft for Training Officer review) |
| 1 — Clinical case tracker | Built; demo at https://67k9g6gyh2-sketch.github.io/IDH-IM-CASE-TRACKER/ (fictional data only) |
| 2 — Conferences, attendance, academic calendar, private files | Built (see "Phase 2 and 3 contents") |
| 3 — Consultant validation, feedback, notifications | Built |
| 4 — Monitoring and reports · 5 — Production preparation | Not started |

Counting rules marked *proposed* (follow-ups, cross-listed conditions, procedure participation minimums,
interpretation credit) are stored as settings and stay unapproved until the Training Officer signs them off.

## Phase 1 contents

- Sign-in (email and password), invitations and password reset, deactivation; roles enforced in the database.
- Fast case entry built for phones: reference code, setting, role, consultant, age group, diagnosis search
  (abbreviations such as CAP, GERD, DKA), involvement, and Annex A competencies suggested **unticked**.
  Detailed mode adds chief complaint, disposition, reflection and per-item involvement.
- Drafts, edit, submit for review, delete unsubmitted drafts; re-sending the same entry never creates a copy.
- Procedure logbook and diagnostic interpretation logbook, linked to a case or standalone.
- Resident dashboard, competency gaps (colour bands = numerical exposure only), profile, light/dark mode.
- Training Officer screen to review, add and approve diagnosis → competency mappings.
- System administrator screen to invite users, assign roles and deactivate accounts.
- Installable on phones (web app manifest); no records are cached on the device.

## Phase 2 and 3 contents

- **Conferences:** schedule (residents, Chief Resident, Training Officers); duties as separate rows (presenters,
  moderators, reactors, attending of the case, external guests) with name snapshots; documentation with
  de-identification prompts; submit → review → approval by the Training Officer; return with a note; cancel.
- **Attendance:** every active resident is expected; the Chief Resident or Training Officer records present, excused,
  absent or exempt; consultant attendance is recorded apart from duties; residents report attendance with a
  reflection, which counts only once confirmed. Cancelled conferences are never counted.
- **Files:** private bucket; uploads require a de-identification confirmation; downloads use two-minute signed links
  issued only to the organizer, assigned participants and the Chief Resident / Training Officers.
- **Academic calendar** (month view) and each resident's **conference record** (presentations, attendance).
  Citing a case in a conference never adds clinical credit.
- **Validation queue:** consultants see entries naming them; the Training Officer and assistants see all; each
  competency, procedure and test reading is verified, returned or rejected on its own (feedback required to return
  or reject; the verified participation is recorded for procedures). An optional assessment uses the proposed
  five-level scale. Nobody can review their own entries.
- **System administrator as reviewer:** on by default for the demo (`admin_can_review`, Settings → Administration).
  When off, administrators read no clinical records, as in the original design.
- **Updates:** residents are told on the dashboard when an item is returned or rejected (with the feedback) or a case is
  fully verified; anyone given a conference duty is told about it. No email is sent.

## Repository layout

| Path | What it is |
| --- | --- |
| `src/` | Next.js (App Router) application exported as a static site: TypeScript, Tailwind CSS |
| `supabase/functions/admin-users/` | Edge Function that invites and deactivates accounts (holds the service key) |
| `supabase/migrations/` | Database schema, counting engine, security, Phase 1 functions |
| `supabase/seed/seed_annex_a_2026.sql` | Annex A 2026 catalog (loaded as *under verification*) |
| `supabase/config.toml` | Local Supabase settings used by `supabase start` and CI |
| `data/` | Annex A extraction: JSON, item list, verification flags |
| `tests/` | Database tests (`run_local.sh`) and the end-to-end browser test (`e2e/`) |
| `scripts/` | Extraction pipeline from the Annex A PDF |
| `.github/workflows/ci.yml` | Builds, tests and drives the app on every push (results: `ci-results` branch); publishes `main` to GitHub Pages |

## Run locally

Requires Node 20+, Docker and the Supabase CLI.

```bash
npm install
supabase start                      # local Postgres + Auth, applies migrations and the Annex A seed
supabase status -o env              # copy API_URL and ANON_KEY into .env.local (see .env.example)
npm run dev                         # http://localhost:3000
```

Create the first administrator once, from the Supabase dashboard (Authentication → Add user), then in SQL:

```sql
insert into user_roles(user_id, role) select id, 'system_admin' from auth.users where email = 'admin@example.org';
```

Everyone else is invited from **Settings → Accounts and roles** inside the app.

## How it is hosted

The app is a **static site**: `npm run build` writes plain HTML and JavaScript to `out/`. The browser talks straight
to Supabase as the signed-in user, so every permission is enforced by the database (row-level security and the
workflow functions), never by the page. The only operation that needs Supabase's service key, inviting and
deactivating accounts, runs in the `admin-users` Edge Function, which first checks that the caller is a system
administrator. The page cannot send HTTP security headers on GitHub Pages, so it sets a content security policy in a
meta tag and refuses to run inside a frame.

**Current demo:** GitHub Pages (`gh-pages` branch, published by CI after every green run on `main`) with the Supabase
project `idh-im-case-tracker` in Singapore. Fictional demonstration data only until the hospital approves the privacy,
consent, data-retention and security arrangements.

To host it elsewhere (a hospital web server, any static host): build with `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY` and, if served from a sub-folder, `NEXT_PUBLIC_BASE_PATH`; copy `out/` to the server.

### Supabase settings (dashboard)

1. Authentication → Sign In / Providers: turn off **Allow new users to sign up**, keep the **Email** provider on
   (turning the provider off also blocks sign-in).
2. Authentication → URL Configuration: Site URL = the app address
   (`https://67k9g6gyh2-sketch.github.io/IDH-IM-CASE-TRACKER`); add `<app address>/auth/confirm/**` to Redirect URLs.
3. Authentication → Emails: in the **Invite user** and **Reset password** templates use the link
   `{{ .SiteURL }}/auth/confirm/?token_hash={{ .TokenHash }}&type=invite&next=/set-password`
   (`type=recovery` in the reset template). Supabase's built-in mailer only delivers to members of the Supabase
   organisation and is rate-limited; set up custom SMTP before inviting real users.
4. Database: migrations in `supabase/migrations/`, then `supabase/seed/seed_annex_a_2026.sql`; Edge Function:
   `supabase functions deploy admin-users`.

## Tests

```bash
tests/run_local.sh -h localhost -U postgres     # database: Phase 0 + Phase 1 checks on a throwaway database
npm run test:e2e                                # browser test; needs the app running against local Supabase
```

`tests/00_local_supabase_stub.sql` imitates Supabase's `auth` schema for the throwaway database only; never run it
against a Supabase project.

## Re-run the Annex A extraction

```bash
mkdir -p work && cd work
python3 -I ../scripts/dump_tables.py /path/to/Annex-A-Terminal-Competencies-2026-1.pdf tables.json > tables.txt
python3 -I ../scripts/build_base.py /path/to/Annex-A-Terminal-Competencies-2026-1.pdf tables.json base.json
python3 -I ../scripts/build_dataset.py base.json ../data
python3 -I ../scripts/make_seed.py ../data/annex_a_2026.json ../supabase/seed/seed_annex_a_2026.sql
```

Every judgement call (page-break merges, member splits, flags) is listed in `scripts/build_dataset.py`.

## Privacy

This is an educational logbook, not a medical record. It stores no patient names, birth dates, hospital numbers,
addresses, contact details or photographs; cases are identified only by a department-issued reference code.
Production use requires the hospital's approval of privacy, retention and security arrangements.
Annex A content © 2026 Philippine College of Physicians.
