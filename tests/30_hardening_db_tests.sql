-- Hardening checks (migration 0500). Runs after the Phase 0 and Phase 1 tests on the same throwaway database.
-- t_ok, t_as, item and grp_count are test helpers created by the earlier test files, not app functions.
\set QUIET on
set client_min_messages = notice;
reset role;

select t_ok(bad is null, 'H01 no public-schema function is executable without signing in' || coalesce(' (still open: ' || bad || ')', ''))
from (select string_agg(p.oid::regprocedure::text, ', ') as bad
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname not in ('t_ok', 't_as', 'item', 'grp_count')
        and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') -- extension functions (pgcrypto
        and has_function_privilege('anon', p.oid, 'execute')) x;                             -- lives in public only in tests)

select t_ok(not exists (
          select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public'
            and p.proname in ('assert_reviewer', 'audit_row', 'handle_new_user', 'check_item_channel', 'check_same_resident',
                              'forbid_change', 'freeze_active_curriculum', 'rebuild_catalog_diagnosis_terms', '_apply_encounter_details')
            and has_function_privilege('authenticated', p.oid, 'execute')),
        'H02 trigger functions and internal helpers cannot be called directly by signed-in users');

select t_ok((select bool_and(has_function_privilege('authenticated', p.oid, 'execute'))
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public'
               and p.proname in ('my_context', 'log_encounter', 'update_encounter', 'submit_encounter', 'search_catalog',
                                 'search_diagnoses', 'suggest_items', 'resident_dashboard', 'has_role', 'can_see_resident_record',
                                 'review_link', 'review_procedure', 'review_interpretation')),
        'H03 signed-in users keep the functions the app and the access policies call');

select t_ok(bad is null, 'H04 every public-schema function has a fixed search_path' || coalesce(' (missing: ' || bad || ')', ''))
from (select string_agg(p.oid::regprocedure::text, ', ') as bad
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prokind = 'f' and p.proname not in ('t_ok', 't_as', 'item', 'grp_count')
        and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')) x;

-- triggers still fire for a signed-in resident after the revokes (check_item_channel, check_same_resident, audit_row)
create temp table h_ids(v uuid);
grant all on h_ids to authenticated;
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000b');
insert into h_ids select log_encounter(jsonb_build_object(
  'client_request_id', gen_random_uuid(), 'reference_code', 'DEMO-0301', 'setting', 'ward',
  'items', jsonb_build_array(jsonb_build_object('item_id', (select id from competency_items where code = 'PULM.II.02.a')))));
select t_ok((select count(*) = 1 from encounter_competency_links where encounter_id = (select v from h_ids)),
        'H05 a resident can still log a case; integrity triggers still run');
reset role;
select t_ok(exists (select 1 from audit_log where table_name = 'resident_encounters' and row_id = (select v::text from h_ids)),
        'H05 audit trigger still records the change');
\echo 'ALL HARDENING DATABASE TESTS PASSED'
