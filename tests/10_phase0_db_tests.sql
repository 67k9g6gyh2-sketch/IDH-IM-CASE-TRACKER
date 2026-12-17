-- Phase 0 database tests. Fictional demonstration data only (no real names, codes or identifiers).
-- Run after migrations + seed on a throwaway database:  psql -v ON_ERROR_STOP=1 -f tests/10_phase0_db_tests.sql
\set QUIET on
set client_min_messages = notice;

create or replace function t_ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', label; end if;
  raise notice 'PASS: %', label;
end $$;
grant execute on function t_ok to authenticated;
create or replace function t_as(uid uuid) returns void language sql as
  $$ select set_config('request.jwt.claim.sub', uid::text, false) $$;
grant execute on function t_as to authenticated;
create or replace function item(p_code text) returns uuid language sql stable as
  $$ select id from competency_items where code = p_code $$;
grant execute on function item to authenticated;
create or replace function grp_count(p_res uuid, p_code text) returns bigint language sql stable as $$
  select verified_count from resident_group_progress(p_res, (select id from curriculum_versions where code='PCP-ANNEX-A-2026'))
  where group_code = p_code $$;
grant execute on function grp_count to authenticated;

-- ── fixture (as database owner) ──────────────────────────────────────────────
insert into auth.users(id, email) values
 ('00000000-0000-4000-8000-00000000000a','demo.resident.a@example.test'),
 ('00000000-0000-4000-8000-00000000000b','demo.resident.b@example.test'),
 ('00000000-0000-4000-8000-00000000000c','demo.consultant.c@example.test'),
 ('00000000-0000-4000-8000-00000000000d','demo.training.officer@example.test'),
 ('00000000-0000-4000-8000-00000000000e','demo.chair@example.test');
insert into profiles(id, full_name, email) select id, initcap(replace(split_part(email,'@',1),'.',' ')), email from auth.users
  on conflict (id) do update set full_name = excluded.full_name;
insert into user_roles(user_id, role) values
 ('00000000-0000-4000-8000-00000000000a','resident'),('00000000-0000-4000-8000-00000000000b','resident'),
 ('00000000-0000-4000-8000-00000000000c','consultant'),('00000000-0000-4000-8000-00000000000d','training_officer'),
 ('00000000-0000-4000-8000-00000000000e','chairman');
insert into training_cohorts(name, start_year) values ('Demo Batch', 2026);
insert into residents(id, user_id, cohort_id, current_year_level, training_start) values
 ('10000000-0000-4000-8000-00000000000a','00000000-0000-4000-8000-00000000000a',1,1,'2026-01-01'),
 ('10000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000b',1,1,'2026-01-01');
insert into year_level_history(resident_id, year_level, start_date) values
 ('10000000-0000-4000-8000-00000000000a',1,'2026-01-01'),('10000000-0000-4000-8000-00000000000b',1,'2026-01-01');
insert into consultants(id, user_id, full_name, subspecialty_id) values
 ('20000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-00000000000c','Demo Consultant C',(select id from subspecialties where code='PULM')),
 ('20000000-0000-4000-8000-00000000000f',null,'Demo Consultant F',(select id from subspecialties where code='INFD'));

-- ── T01–T02, T19: catalog ───────────────────────────────────────────────────
select t_ok((select count(*) = 15 from competency_domains), 'T01 all 15 Annex A domains are present');
select t_ok((select count(*) = 678 and sum(recommended_minimum) = 3509 and count(*) filter (where target_kind='numeric') = 675
             from competency_target_groups), 'T02 678 target groups, 675 numeric, minimums sum to 3509 (matches PDF tally)');
select t_ok((select recommended_minimum = 30 from competency_target_groups where code='PULM.II.02')
        and (select count(*) = 3 from competency_items i join competency_target_groups g on g.id=i.group_id where g.code='PULM.II.02'),
        'T02 shared target: infectious pulmonary diseases = one group of 30 with 3 members');

-- ── resident A logs a case (fast entry) ─────────────────────────────────────
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000a');
insert into clinical_episodes(id, reference_code, setting, start_date, created_by)
  values ('30000000-0000-4000-8000-000000000001','DEMO-0001','emergency_room','2026-12-01','00000000-0000-4000-8000-00000000000a');
insert into resident_encounters(id, episode_id, resident_id, curriculum_version_id, encounter_date, year_level_at_encounter,
  setting, resident_role, supervising_consultant_id, client_request_id)
values ('40000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-00000000000a',
  (select id from curriculum_versions where code='PCP-ANNEX-A-2026'),'2026-12-01',1,'emergency_room','admitting resident',
  '20000000-0000-4000-8000-00000000000c','50000000-0000-4000-8000-000000000001');
-- one encounter, several competencies: pneumonia + pulmonary TB (same shared group), plus ID pneumonia, severe pneumonia, ARF, sepsis
insert into encounter_competency_links(encounter_id, item_id) select '40000000-0000-4000-8000-000000000001', item(c)
  from unnest(array['PULM.II.02.a','PULM.II.02.b','INFD.II.07','PULM.IIE.02','PULM.II.04.a','INFD.IIE.01']) c;
insert into diagnostic_interpretations(id, resident_id, encounter_id, item_id, performed_on, interpreted, correlated_clinically, reviewer_id, client_request_id)
  values ('60000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-00000000000a','40000000-0000-4000-8000-000000000001',
          item('PULM.III.01'),'2026-12-01',true,true,'20000000-0000-4000-8000-00000000000c','50000000-0000-4000-8000-000000000002');
insert into procedure_logs(id, resident_id, encounter_id, item_id, performed_on, participation, supervising_consultant_id, client_request_id)
  values ('70000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-00000000000a','40000000-0000-4000-8000-000000000001',
          item('PULM.IV.02'),'2026-12-01','performed_direct','20000000-0000-4000-8000-00000000000c','50000000-0000-4000-8000-000000000003');

-- T05: the same submission replayed (network retry) is refused by the idempotency key
do $$ begin
  insert into resident_encounters(episode_id, resident_id, curriculum_version_id, encounter_date, year_level_at_encounter, setting, resident_role, client_request_id)
  values ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-00000000000a',(select id from curriculum_versions where code='PCP-ANNEX-A-2026'),
          '2026-12-01',1,'emergency_room','admitting resident','50000000-0000-4000-8000-000000000001');
  perform t_ok(false, 'T05 replayed submission refused');
exception when unique_violation then perform t_ok(true, 'T05 replayed submission refused (same client_request_id)'); end $$;
-- a link of the wrong kind is refused (procedure item through the encounter channel)
do $$ begin
  insert into encounter_competency_links(encounter_id, item_id) values ('40000000-0000-4000-8000-000000000001', item('PULM.IV.02'));
  perform t_ok(false, 'channel check');
exception when check_violation then perform t_ok(true, 'Channel check: a procedure item cannot be claimed as an encounter link'); end $$;

select submit_encounter('40000000-0000-4000-8000-000000000001');
-- T07: submitted but unverified activity does not count
select t_ok(grp_count('10000000-0000-4000-8000-00000000000a','PULM.II.02') = 0
        and (select pending_count from resident_group_progress('10000000-0000-4000-8000-00000000000a',
             (select id from curriculum_versions where code='PCP-ANNEX-A-2026')) where group_code='PULM.II.02') = 1,
        'T07 pending activity shows as pending (1) and adds 0 to verified totals');
-- self-validation is blocked
do $$ begin
  perform review_link((select id from encounter_competency_links where item_id = item('PULM.II.02.a')), 'verify');
  perform t_ok(false, 'self-validation');
exception when insufficient_privilege then perform t_ok(true, 'Residents cannot validate their own activities'); end $$;
-- a status column cannot be written directly
do $$ begin
  update encounter_competency_links set status = 'verified' where encounter_id = '40000000-0000-4000-8000-000000000001';
  perform t_ok(false, 'direct status write');
exception when insufficient_privilege then perform t_ok(true, 'Status cannot be set by direct UPDATE (column privileges)'); end $$;

-- ── T09: resident B sees none of resident A's records ───────────────────────
select t_as('00000000-0000-4000-8000-00000000000b');
select t_ok((select count(*) = 0 from resident_encounters) and (select count(*) = 0 from encounter_competency_links)
        and (select count(*) = 0 from procedure_logs) and (select count(*) = 0 from diagnostic_interpretations)
        and (select count(*) = 0 from clinical_episodes) and (select count(*) = 0 from v_verified_credit),
        'T09 resident B cannot read resident A''s encounters, links, procedures, interpretations or episodes');
do $$ begin
  insert into resident_encounters(episode_id, resident_id, curriculum_version_id, encounter_date, year_level_at_encounter, setting, resident_role, client_request_id)
  values ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-00000000000a',(select id from curriculum_versions where code='PCP-ANNEX-A-2026'),
          '2026-12-02',1,'ward','x',gen_random_uuid());
  perform t_ok(false, 'T09 write as other resident');
exception when insufficient_privilege then perform t_ok(true, 'T09 resident B cannot create records in resident A''s name'); end $$;

-- ── T06: consultant validates components individually ──────────────────────
select t_as('00000000-0000-4000-8000-00000000000c');
select review_link(l.id, 'verify', 'performed_direct', null) from encounter_competency_links l
  where l.encounter_id = '40000000-0000-4000-8000-000000000001';
select review_interpretation('60000000-0000-4000-8000-000000000001', 'verify', 'Correct reading of acute respiratory acidosis.');
select review_procedure('70000000-0000-4000-8000-000000000001', 'return', null, 'Please clarify: were you the operator or assisting?');
reset role;
select t_ok(grp_count('10000000-0000-4000-8000-00000000000a','PULM.III.01') = 1
        and grp_count('10000000-0000-4000-8000-00000000000a','PULM.IV.02') = 0,
        'T06 ABG interpretation verified (counts 1) while returned intubation counts 0');
-- T03 / T04
select t_ok(grp_count('10000000-0000-4000-8000-00000000000a','PULM.II.02') = 1,
        'T03 pneumonia + pulmonary TB in one encounter add 1, not 2, to the shared target of 30');
select t_ok(grp_count('10000000-0000-4000-8000-00000000000a','INFD.II.07') = 1 and grp_count('10000000-0000-4000-8000-00000000000a','PULM.IIE.02') = 1
        and grp_count('10000000-0000-4000-8000-00000000000a','PULM.II.04') = 1 and grp_count('10000000-0000-4000-8000-00000000000a','INFD.IIE.01') = 1,
        'T04 one encounter counts once toward each of 5 distinct targets');
select t_ok((select status = 'verified' from resident_encounters where id = '40000000-0000-4000-8000-000000000001'),
        'Encounter status rolls up to verified when all its links are verified');

-- follow-up of the same episode (next day) by the same resident: warning raised, no extra count
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000a');
insert into resident_encounters(id, episode_id, resident_id, curriculum_version_id, encounter_date, year_level_at_encounter,
  setting, resident_role, supervising_consultant_id, is_follow_up, client_request_id)
values ('40000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-00000000000a',
  (select id from curriculum_versions where code='PCP-ANNEX-A-2026'),'2026-12-02',1,'ward','ward resident',
  '20000000-0000-4000-8000-00000000000c',true,'50000000-0000-4000-8000-000000000004');
insert into encounter_competency_links(encounter_id, item_id) values ('40000000-0000-4000-8000-000000000002', item('PULM.II.02.a'));
select submit_encounter('40000000-0000-4000-8000-000000000002');
select t_ok((select count(*) = 1 from possible_duplicates), 'T05 possible duplicate flagged for review (not merged or deleted)');
select t_as('00000000-0000-4000-8000-00000000000c');
select review_link(id, 'verify') from encounter_competency_links where encounter_id = '40000000-0000-4000-8000-000000000002';
reset role;
select t_ok(grp_count('10000000-0000-4000-8000-00000000000a','PULM.II.02') = 1,
        'T05 verified follow-up of the same episode does not raise the count (policy: distinct episode)');

-- ── T17: returned procedure corrected and re-verified keeps its history ────
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000a');
update procedure_logs set participation = 'assisted' where id = '70000000-0000-4000-8000-000000000001';
select t_as('00000000-0000-4000-8000-00000000000c');
select review_procedure('70000000-0000-4000-8000-000000000001', 'verify', 'assisted', 'Assisted intubation confirmed.');
reset role;
select t_ok((select count(*) >= 3 from audit_log where table_name = 'procedure_logs' and row_id = '70000000-0000-4000-8000-000000000001')
        and (select count(*) = 2 from validation_events where subject_table='procedure_logs'),
        'T17 corrected record keeps its revision history (audit rows + 2 review events)');
select t_ok(grp_count('10000000-0000-4000-8000-00000000000a','PULM.IV.02') = 0,
        'Assisted intubation is verified but does not meet the proposed "performed under direct supervision" minimum');

-- ── T08: promotion preserves history and cumulative counts ─────────────────
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000d');
select promote_resident('10000000-0000-4000-8000-00000000000a', 2::smallint, '2027-01-01');
reset role;
select t_ok((select current_year_level = 2 from residents where id = '10000000-0000-4000-8000-00000000000a')
        and (select count(*) = 2 from year_level_history where resident_id = '10000000-0000-4000-8000-00000000000a')
        and (select year_level_at_encounter = 1 from resident_encounters where id = '40000000-0000-4000-8000-000000000001')
        and grp_count('10000000-0000-4000-8000-00000000000a','PULM.II.02') = 1
        and (select yl1 = 1 from resident_group_progress('10000000-0000-4000-8000-00000000000a',
             (select id from curriculum_versions where code='PCP-ANNEX-A-2026')) where group_code='PULM.II.02'),
        'T08 promotion to YL II keeps history, the YL I tag on old encounters and cumulative counts');

-- ── T19: non-numerical competencies stay out of percentages ────────────────
select t_ok((select numeric_targets = 675 and qualitative_targets = 3
             from resident_summary('10000000-0000-4000-8000-00000000000a',(select id from curriculum_versions where code='PCP-ANNEX-A-2026')))
        and (select bool_and(completion is null) from resident_group_progress('10000000-0000-4000-8000-00000000000a',
             (select id from curriculum_versions where code='PCP-ANNEX-A-2026')) where target_kind <> 'numeric'),
        'T19 N/A and blank targets are excluded from the completion average (675 numeric, 3 qualitative)');
select t_ok((select round(avg(least(x.verified_count::numeric / x.recommended_minimum, 1) * 100), 1) = s.numerical_exposure_completion
             from resident_group_progress('10000000-0000-4000-8000-00000000000a',(select id from curriculum_versions where code='PCP-ANNEX-A-2026')) x,
                  resident_summary('10000000-0000-4000-8000-00000000000a',(select id from curriculum_versions where code='PCP-ANNEX-A-2026')) s
             where x.target_kind = 'numeric' group by s.numerical_exposure_completion),
        'Overall completion = mean of capped per-target ratios (recomputed independently)');

-- ── Conferences: T10–T16 ────────────────────────────────────────────────────
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000a');
insert into conferences(id, conference_code, type_id, title, conference_date, created_by, case_presentation_title, primary_case_diagnosis)
values ('80000000-0000-4000-8000-000000000001','DEMO-CC-2027-001',(select id from conference_types where name='Case Conference'),
  'Department of Internal Medicine Case Conference (demonstration)','2027-01-15','00000000-0000-4000-8000-00000000000a',
  'Acute Respiratory Failure in a Patient with Severe Community-Acquired Pneumonia','Community-Acquired Pneumonia');
insert into conference_participants(conference_id, role_id, resident_id, name_snapshot) values
 ('80000000-0000-4000-8000-000000000001',(select id from conference_participant_roles where code='primary_presenter'),'10000000-0000-4000-8000-00000000000a','Demo Resident A');
insert into conference_participants(conference_id, role_id, consultant_id, name_snapshot) values
 ('80000000-0000-4000-8000-000000000001',(select id from conference_participant_roles where code='moderator'),'20000000-0000-4000-8000-00000000000c','Demo Consultant C'),
 ('80000000-0000-4000-8000-000000000001',(select id from conference_participant_roles where code='reactor'),'20000000-0000-4000-8000-00000000000c','Demo Consultant C'),
 ('80000000-0000-4000-8000-000000000001',(select id from conference_participant_roles where code='reactor'),'20000000-0000-4000-8000-00000000000f','Demo Consultant F');
insert into conference_case_links values ('80000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001');
insert into conference_competency_links values ('80000000-0000-4000-8000-000000000001', item('PULM.II.02.a'));
insert into conference_attendance(conference_id, resident_id, name_snapshot, expected) values
 ('80000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-00000000000a','Demo Resident A',true);
insert into conference_attendance(conference_id, consultant_id, name_snapshot, expected) values
 ('80000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-00000000000c','Demo Consultant C',true),
 ('80000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-00000000000f','Demo Consultant F',true);
do $$ begin
  insert into conferences(conference_code, type_id, title, conference_date, created_by)
  values ('DEMO-CC-2027-001',(select id from conference_types where name='Case Conference'),'dup','2027-01-15','00000000-0000-4000-8000-00000000000a');
  perform t_ok(false, 'T10');
exception when unique_violation then perform t_ok(true, 'T10 one conference = one official record (duplicate conference code refused)'); end $$;
select advance_conference('80000000-0000-4000-8000-000000000001','submitted');
select t_as('00000000-0000-4000-8000-00000000000d');
select advance_conference('80000000-0000-4000-8000-000000000001','under_review');
select verify_attendance(id, 'present') from conference_attendance where resident_id is not null or consultant_id = '20000000-0000-4000-8000-00000000000c';
select verify_attendance(id, 'absent_excused') from conference_attendance where consultant_id = '20000000-0000-4000-8000-00000000000f';
select advance_conference('80000000-0000-4000-8000-000000000001','approved');
reset role;
select t_ok((select count(*) = 4 from conference_participants where conference_id = '80000000-0000-4000-8000-000000000001')
        and (select count(*) = 2 from conference_participants cp join conference_participant_roles r on r.id = cp.role_id
             where r.code = 'reactor'),
        'T11–T12 multiple participants; moderator and two reactors stored as separate rows');
select t_ok((select status = 'absent_excused' from conference_attendance where consultant_id = '20000000-0000-4000-8000-00000000000f')
        and exists (select 1 from conference_participants where consultant_id = '20000000-0000-4000-8000-00000000000f'),
        'T13 assigned reactor recorded as absent: assignment and attendance are separate');
select t_ok(grp_count('10000000-0000-4000-8000-00000000000a','PULM.II.02') = 1,
        'T15 presenting the case at conference adds no clinical encounter credit');

-- T16: a cancelled conference leaves the expected-attendance denominator
insert into conferences(id, conference_code, type_id, title, conference_date, created_by, status, cancelled_reason)
values ('80000000-0000-4000-8000-000000000002','DEMO-JC-2027-001',(select id from conference_types where name='Journal Club'),
  'Journal Club (demonstration)','2027-01-22','00000000-0000-4000-8000-00000000000d','cancelled','Holiday');
insert into conference_attendance(conference_id, resident_id, name_snapshot, expected)
  values ('80000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-00000000000a','Demo Resident A',true);
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000a');
select t_ok((select expected_conferences = 1 and attended = 1 and attendance_pct = 100.0 and presentations = 1
             from resident_conference_summary('10000000-0000-4000-8000-00000000000a')),
        'T14 & T16 resident sees 1 presentation, 1/1 expected attended; the cancelled conference is excluded');

-- chairman: aggregates only
select t_as('00000000-0000-4000-8000-00000000000e');
select t_ok((select count(*) = 0 from resident_encounters) and (select count(*) = 15 from department_domain_summary(
             (select id from curriculum_versions where code='PCP-ANNEX-A-2026'))),
        'Chairman reads departmental aggregates but no individual clinical rows');
reset role;

-- curriculum freeze after activation
update curriculum_versions set status = 'active', activated_at = now() where code = 'PCP-ANNEX-A-2026';
do $$ begin
  update competency_target_groups set recommended_minimum = 31 where code = 'PULM.II.02';
  perform t_ok(false, 'freeze');
exception when insufficient_privilege then perform t_ok(true, 'Active curriculum targets cannot be edited in place (new version required)'); end $$;
\echo 'ALL DATABASE TESTS PASSED'
