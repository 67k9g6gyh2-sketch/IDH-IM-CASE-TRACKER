-- Phase 1 database tests: case logging, shared episodes, search, suggestions, dashboard data.
-- Runs after 10_phase0_db_tests.sql on the same throwaway database (reuses its fictional users).
\set QUIET on
set client_min_messages = notice;

-- ── catalog-derived vocabulary and search ──────────────────────────────────
select t_ok((select count(*) > 300 from diagnosis_terms where source = 'catalog'),
        'P01 diagnosis vocabulary built from catalog disease and emergency items');
select t_ok((select count(*) = 3 from competency_mappings m join diagnosis_terms d on d.id = m.diagnosis_term_id where d.label = 'Dyslipidemia'),
        'P01 "Dyslipidemia" maps to its Cardiology, Endocrinology and Clinical Nutrition targets');
select t_ok((select count(*) = 0 from competency_mappings where approved_at is not null),
        'P01 catalog-derived mappings start unapproved');

set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000b');
select t_ok(exists (select 1 from search_catalog('pneumonia') where item_code = 'PULM.II.02.a'),
        'P02 catalog search finds pulmonology pneumonia');
select t_ok((select count(*) >= 3 from search_catalog('abg', 'interpretation')) and
            not exists (select 1 from search_catalog('abg', 'interpretation') where channel <> 'interpretation'),
        'P02 channel filter: ABG search in the interpretation log returns only interpretation items');
select t_ok(exists (select 1 from search_diagnoses('GERD') where label like 'Acid-related diseases%')
        and exists (select 1 from search_diagnoses('CAP') where label = 'Pneumonia')
        and exists (select 1 from search_diagnoses('myelofibrosis') where label like 'Myeloproliferative%'),
        'P03 diagnosis search matches abbreviations and corrected spellings (GERD, CAP, myelofibrosis)');
select t_ok(exists (select 1 from search_catalog('tuberculosis pulmonary') where item_code = 'INFD.II.39')
        and exists (select 1 from search_diagnoses('hypertension primary') where label = 'Primary' and context = 'Hypertension'),
        'P03 word search uses category context (ID "Pulmonary" under Tuberculosis; Nephrology "Primary" hypertension)');
select t_ok((select count(*) from search_catalog('a')) = 0, 'P03 one-letter queries return nothing');
select t_ok(exists (select 1 from suggest_items(array(select term_id from search_diagnoses('Pneumonia') where label = 'Pneumonia')) where item_code = 'PULM.II.02.a')
        and not exists (select 1 from suggest_items(array(select term_id from search_diagnoses('Pneumonia') where label = 'Pneumonia')) where approved),
        'P04 suggestions for "Pneumonia" include the shared pulmonology target and are flagged unapproved');

-- ── logging ─────────────────────────────────────────────────────────────────
create temp table ids(k text primary key, v uuid);
grant all on ids to authenticated;
insert into ids values ('b1', log_encounter(jsonb_build_object(
  'client_request_id','90000000-0000-4000-8000-000000000001','reference_code','demo-0101','encounter_date', app_today() - 1,
  'setting','ward','resident_role','Ward resident on service','supervising_consultant_id','20000000-0000-4000-8000-00000000000c',
  'participation','performed_direct',
  'diagnoses', jsonb_build_array(jsonb_build_object('term_id',(select term_id from search_diagnoses('Pneumonia') where label='Pneumonia'),'is_primary',true)),
  'items', jsonb_build_array(jsonb_build_object('item_id', item('PULM.II.02.a'),'suggested',true), jsonb_build_object('item_id', item('INFD.II.07'))))));
select t_ok((select v from ids where k='b1') = log_encounter(jsonb_build_object(
  'client_request_id','90000000-0000-4000-8000-000000000001','reference_code','DEMO-0101','setting','ward')),
  'P05 a replayed save returns the same encounter instead of a copy');
select t_ok((select count(*) = 1 from resident_encounters) and (select count(*) = 2 from encounter_competency_links)
        and (select status = 'draft' and year_level_at_encounter = 1 and reference_code = 'DEMO-0101'
             from resident_encounters e join clinical_episodes c on c.id = e.episode_id),
        'P05 one draft with 2 claims; reference code stored upper-case; year level taken on the encounter date');

-- shared episode: resident B logs the patient resident A logged as DEMO-0001
insert into ids values ('b2', log_encounter(jsonb_build_object(
  'client_request_id','90000000-0000-4000-8000-000000000002','reference_code','DEMO-0001','encounter_date', app_today() - 2,
  'setting','medical_icu','resident_role','ICU resident','participation','assisted',
  'items', jsonb_build_array(jsonb_build_object('item_id', item('PULM.IIE.02'))))));
reset role;
select t_ok((select count(*) = 1 from clinical_episodes where reference_code = 'DEMO-0001')
        and (select count(distinct resident_id) = 2 from resident_encounters e join clinical_episodes c on c.id = e.episode_id where c.reference_code = 'DEMO-0001'),
        'P06 two residents on one patient share one episode and keep separate encounters');
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000b');
select t_ok((select count(*) = 2 from resident_encounters), 'P06 resident B still sees only B''s own encounters');

do $$ begin
  perform log_encounter(jsonb_build_object('client_request_id', gen_random_uuid(), 'reference_code','DEMO-0102',
    'encounter_date', app_today() + 1, 'setting','ward'));
  perform t_ok(false, 'P07 future date');
exception when invalid_parameter_value then perform t_ok(true, 'P07 future encounter dates are refused'); end $$;
do $$ begin
  perform log_encounter(jsonb_build_object('client_request_id', gen_random_uuid(), 'reference_code','Juan Dela Cruz', 'setting','ward'));
  perform t_ok(false, 'P07 name as code');
exception when invalid_parameter_value then perform t_ok(true, 'P07 a name typed as the reference code is refused (format check)'); end $$;

-- edit, submit, lock
select update_encounter((select v from ids where k='b1'), jsonb_build_object(
  'encounter_date', app_today() - 1, 'setting','ward','resident_role','Ward resident on service','participation','performed_direct',
  'supervising_consultant_id','20000000-0000-4000-8000-00000000000c',
  'diagnoses', jsonb_build_array(jsonb_build_object('term_id',(select term_id from search_diagnoses('Pneumonia') where label='Pneumonia'),'is_primary',true)),
  'items', jsonb_build_array(jsonb_build_object('item_id', item('PULM.II.02.a'))), 'submit', true));
select t_ok((select status = 'pending_review' from resident_encounters where id = (select v from ids where k='b1'))
        and (select count(*) = 1 from encounter_competency_links where encounter_id = (select v from ids where k='b1')),
        'P08 editing removed the unticked claim and submitting sent the case for review');
do $$ begin
  perform update_encounter((select v from ids where k='b1'), '{"setting":"ward"}'::jsonb);
  perform t_ok(false, 'P08 lock');
exception when insufficient_privilege then perform t_ok(true, 'P08 a case under review cannot be edited by the resident'); end $$;
do $$ begin
  perform delete_draft_encounter((select v from ids where k='b1'));
  perform t_ok(false, 'P09 delete submitted');
exception when insufficient_privilege then perform t_ok(true, 'P09 submitted cases cannot be deleted'); end $$;
select delete_draft_encounter((select v from ids where k='b2'));
select t_ok((select count(*) = 1 from resident_encounters), 'P09 an unsubmitted draft can be discarded by its owner');

-- dashboard data
insert into procedure_logs(resident_id, item_id, performed_on, participation, supervising_consultant_id, client_request_id)
values ('10000000-0000-4000-8000-00000000000b', item('PULM.IV.06'), app_today() - 1, 'performed_direct',
        '20000000-0000-4000-8000-00000000000c', gen_random_uuid());
select t_ok((select (d->>'encounters_pending')::int = 1 and (d->>'drafts')::int = 0 and (d->>'procedures_pending')::int = 1
                    and jsonb_array_length(d->'recent') = 2 from resident_dashboard() d),
        'P10 dashboard counts: 1 case pending review, 1 procedure pending, 2 recent items');
select t_ok((select count(*) = 15 from resident_domain_progress(current_resident_id(), current_curriculum_version())),
        'P10 progress is reported for all 15 domains');
select t_ok((select (c->>'full_name') is not null and (c->'roles') ? 'resident' and (c->'resident'->>'year_level')::int = 1
             from my_context() c), 'P11 app context returns the signed-in user, roles and year level');
select t_ok(exists (select 1 from my_frequent_diagnoses() where label = 'Pneumonia'), 'P12 recent diagnoses offered for one-tap entry');

-- other residents' data stays private through every new function
select t_as('00000000-0000-4000-8000-00000000000a');
select t_ok((select (d->>'encounters_pending')::int = 0 and (d->>'procedures_pending')::int = 0 from resident_dashboard('10000000-0000-4000-8000-00000000000b') d)
        and not exists (select 1 from my_frequent_diagnoses() where label = 'Pneumonia'),
        'P13 resident A cannot read resident B''s dashboard or diagnoses');

-- consultants cannot log cases
select t_as('00000000-0000-4000-8000-00000000000c');
do $$ begin
  perform log_encounter(jsonb_build_object('client_request_id', gen_random_uuid(), 'reference_code','DEMO-0103', 'setting','ward'));
  perform t_ok(false, 'P14');
exception when insufficient_privilege then perform t_ok(true, 'P14 only residents can log cases'); end $$;
reset role;
select t_ok(resident_year_level_on('10000000-0000-4000-8000-00000000000a', '2026-06-01') = 1
        and resident_year_level_on('10000000-0000-4000-8000-00000000000a', '2027-02-01') = 2,
        'P15 year level is read from history by date (YL I before promotion, YL II after)');
select t_ok((select count(*) = 837 from v_item_catalog) and (select count(*) = 30 from (select distinct group_id from v_item_catalog where channel = 'procedure') x),
        'P16 item catalog view lists all 837 items (30 procedure targets)');
\echo 'ALL PHASE 1 DATABASE TESTS PASSED'
