# IDH IM Case Tracker

Clinical case logbook, Annex A competency tracker and (from Phase 2) academic conference records for the
Internal Medicine residents of Iloilo Doctors' Hospital.

| Phase | Status |
| --- | --- |
| 0 — Annex A extraction, schema, counting engine | Done (draft for Training Officer review) |
| 1 — Clinical case tracker | Built on branch `phase-1`; see "Phase 1 contents" |
| 2 — Conferences · 3 — Validation · 4 — Monitoring and reports · 5 — Production preparation | Not started |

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

## Repository layout

| Path | What it is |
| --- | --- |
| `src/` | Next.js (App Router) application: TypeScript, Tailwind CSS |
| `supabase/migrations/` | Database schema, counting engine, security, Phase 1 functions |
| `supabase/seed/seed_annex_a_2026.sql` | Annex A 2026 catalog (loaded as *under verification*) |
| `supabase/config.toml` | Local Supabase settings used by `supabase start` and CI |
| `data/` | Annex A extraction: JSON, item list, verification flags |
| `tests/` | Database tests (`run_local.sh`) and the end-to-end browser test (`e2e/`) |
| `scripts/` | Extraction pipeline from the Annex A PDF |
| `.github/workflows/ci.yml` | Builds, tests and drives the app on every push; results go to the `ci-results` branch |

## Run locally

Requires Node 20+, Docker and the Supabase CLI.

```bash
npm install
supabase start                      # local Postgres + Auth, applies migrations and the Annex A seed
supabase status -o env              # copy API_URL, ANON_KEY, SERVICE_ROLE_KEY into .env.local (see .env.example)
npm run dev                         # http://localhost:3000
```

Create the first administrator once, from the Supabase dashboard (Authentication → Add user), then in SQL:

```sql
insert into user_roles(user_id, role) select id, 'system_admin' from auth.users where email = 'admin@example.org';
```

Everyone else is invited from **Settings → Accounts and roles** inside the app.

## Deploy (staging first)

1. Create a Supabase project (region and data-protection arrangements approved by the hospital), then
   `supabase link --project-ref <ref>` and `supabase db push`, then run `supabase/seed/seed_annex_a_2026.sql`.
2. In Supabase Auth settings: turn off "Allow new users to sign up" but keep the Email provider enabled (turning the
   provider off also blocks sign-in); set Site URL to the app address; add
   `<app>/auth/confirm` to redirect URLs; edit the **Invite** and **Reset password** email templates so the link is
   `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/set-password`
   (use `type=recovery` in the reset template).
3. Deploy the Next.js app (for example Vercel, or a hospital server running `npm run build && npm start`) with the
   four variables in `.env.example`. `SUPABASE_SERVICE_ROLE_KEY` must only ever be set on the server.

GitHub Pages cannot host this app: it needs a server and a database.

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
