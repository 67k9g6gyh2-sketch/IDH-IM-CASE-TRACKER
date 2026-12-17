#!/usr/bin/env bash
# Rebuild a throwaway local database and run the Phase 0 tests. Usage: tests/run_local.sh [psql connection args]
set -euo pipefail
cd "$(dirname "$0")/.."
P="psql ${*:--h /tmp/pg -U postgres} -v ON_ERROR_STOP=1 -q -At"
$P -c "drop database if exists idh_test" && $P -c "create database idh_test"
for f in tests/00_local_supabase_stub.sql supabase/migrations/*.sql supabase/seed/seed_annex_a_2026.sql tests/10_phase0_db_tests.sql; do
  $P -d idh_test -f "$f"
done
