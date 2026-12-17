# IDH IM Case Tracker — Phase 0 package

Clinical case logbook, competency monitoring and conference management for the Internal Medicine
residents of Iloilo Doctors' Hospital. This package is **Phase 0**: the Annex A catalog, the database
schema, the counting engine and their tests. There is no user interface yet.

## Contents

| Path | What it is |
| --- | --- |
| `data/annex_a_2026.json` | Full Annex A 2026 extraction: domains → sections → terminal competencies → tables → target groups → items, with page and row references, flags and cross-listings |
| `data/annex_a_2026_items.csv` | One row per selectable item (837 rows), with its target group and recommended minimum |
| `data/annex_a_2026_flags.csv` | The 20 verification flags |
| `supabase/migrations/` | `…0100_core_schema.sql` (48 tables), `…0200_counting.sql` (counting engine), `…0300_security.sql` (row-level security, workflow functions) |
| `supabase/seed/seed_annex_a_2026.sql` | Loads Annex A as **under verification** (not active), plus proposed default policies and lookup lists |
| `tests/` | Local Supabase stand-in, 28 database checks with fictional data, the runner and the last run's output |
| `scripts/` | Extraction pipeline: `dump_tables.py` → `build_base.py` → `build_dataset.py` → `make_seed.py` |

## Run the database tests locally

Requires PostgreSQL 15+ and `psql`. The runner creates (and drops) a database named `idh_test`.

```bash
tests/run_local.sh -h localhost -U postgres
```

Expected last line: `ALL DATABASE TESTS PASSED`. `tests/00_local_supabase_stub.sql` imitates Supabase's
`auth` schema and roles for local use only; never run it against a Supabase project.

## Apply to a Supabase project (staging first)

```bash
supabase link --project-ref <staging-ref>
supabase db push                                   # applies supabase/migrations in order
psql "$STAGING_DB_URL" -f supabase/seed/seed_annex_a_2026.sql
```

Then re-run the checks in `tests/10_phase0_db_tests.sql` against staging (they insert fictional users;
use a disposable staging database). Do not load test fixtures into production.

## Re-run the extraction

```bash
mkdir -p work && cd work
python3 -I ../scripts/dump_tables.py /path/to/Annex-A-Terminal-Competencies-2026-1.pdf tables.json > tables.txt
python3 -I ../scripts/build_base.py /path/to/Annex-A-Terminal-Competencies-2026-1.pdf tables.json base.json
python3 -I ../scripts/build_dataset.py base.json ../data
python3 -I ../scripts/make_seed.py ../data/annex_a_2026.json ../supabase/seed/seed_annex_a_2026.sql
```

Every judgement call (page-break merges, member splits, flags) is listed explicitly in
`scripts/build_dataset.py` so the Training Officer's decisions can be applied there and the seed regenerated.

## Status

Draft for Training Officer review. Counting policies in the seed are **proposals** and stay unapproved until
signed off. Annex A content © 2026 Philippine College of Physicians; confirm internal-use permission before production.
