-- Phase 3 database tests: review queue, who may review, the administrator as an optional reviewer, notifications,
-- assessments. Runs after the earlier test files on the same throwaway database (reuses their fictional users).
\set QUIET on
set client_min_messages = notice;
reset role;
insert into auth.users(id, email) values ('00000000-0000-4000-8000-0000000000ad', 'demo.admin@example.test');
insert into profiles(id, full_name, email) values ('00000000-0000-4000-8000-0000000000ad', 'Demo Admin', 'demo.admin@example.test')
  on conflict (id) do update set full_name = excluded.full_name;
insert into user_roles(user_id, role) values ('00000000-0000-4000-8000-0000000000ad', 'system_admin');
create temp table v_ids(k text primary key, v text);
grant all on v_ids to authenticated;

-- resident B submits a case with no supervising consultant named
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000b');
insert into v_ids values ('enc', log_encounter(jsonb_build_object(
  'client_request_id', gen_random_uuid(), 'reference_code', 'DEMO-0401', 'setting', 'outpatient', 'encounter_date', app_today(),
  'participation', 'performed_direct',
  'items', jsonb_build_array(jsonb_build_object('item_id', item('PULM.II.02.a')), jsonb_build_object('item_id', item('INFD.II.07'))),
  'submit', true))::text);
reset role;
insert into v_ids select 'link1', min(id)::text from encounter_competency_links where encounter_id = (select v from v_ids where k = 'enc')::uuid;
insert into v_ids select 'link2', max(id)::text from encounter_competency_links where encounter_id = (select v from v_ids where k = 'enc')::uuid;

-- ── who may review ─────────────────────────────────────────────────────────
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000a');
do $$ begin
  perform review_link((select v from v_ids where k = 'link1')::bigint, 'verify', 'performed_direct', null);
  perform t_ok(false, 'V01');
exception when insufficient_privilege then perform t_ok(true, 'V01 another resident cannot verify a case that names no supervising consultant'); end $$;
select t_ok(not exists (select 1 from v_review_queue), 'V01 and sees nothing in a review queue');
select t_as('00000000-0000-4000-8000-00000000000c');
do $$ begin
  perform review_link((select v from v_ids where k = 'link1')::bigint, 'verify', 'performed_direct', null);
  perform t_ok(false, 'V02');
exception when insufficient_privilege then perform t_ok(true, 'V02 a consultant cannot verify a case assigned to nobody (or to someone else)'); end $$;

select t_as('00000000-0000-4000-8000-0000000000ad');
select t_ok(exists (select 1 from v_review_queue where kind = 'case' and entry_id = (select v from v_ids where k = 'enc')::uuid),
        'V03 the system administrator sees the case in the review queue (admin_can_review on)');
select review_link((select v from v_ids where k = 'link1')::bigint, 'verify', 'performed_direct', null);
reset role;
select t_ok((select status = 'verified' from encounter_competency_links where id = (select v from v_ids where k = 'link1')::bigint)
        and (select status = 'partially_verified' from resident_encounters where id = (select v from v_ids where k = 'enc')::uuid),
        'V03 the administrator verifies one competency; the case becomes partially verified');

update system_settings set value = 'false'::jsonb where key = 'admin_can_review';
set role authenticated;
select t_as('00000000-0000-4000-8000-0000000000ad');
select t_ok(not exists (select 1 from v_review_queue) and not exists (select 1 from resident_encounters),
        'V04 with admin_can_review off the administrator has no review queue and reads no clinical records');
do $$ begin
  perform review_link((select v from v_ids where k = 'link2')::bigint, 'return', null, 'Add the sputum result');
  perform t_ok(false, 'V04');
exception when insufficient_privilege then perform t_ok(true, 'V04 and cannot review'); end $$;
reset role;
update system_settings set value = 'true'::jsonb where key = 'admin_can_review';

-- an administrator who is also the resident cannot review their own entry
insert into user_roles(user_id, role) values ('00000000-0000-4000-8000-00000000000b', 'system_admin');
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000b');
select t_ok(not exists (select 1 from v_review_queue where entry_id = (select v from v_ids where k = 'enc')::uuid),
        'V05 an administrator who is also a resident does not see their own entries in the queue');
do $$ begin
  perform review_link((select v from v_ids where k = 'link2')::bigint, 'verify', 'performed_direct', null);
  perform t_ok(false, 'V05');
exception when insufficient_privilege then perform t_ok(true, 'V05 and cannot verify them'); end $$;
reset role;
delete from user_roles where user_id = '00000000-0000-4000-8000-00000000000b' and role = 'system_admin';

-- ── feedback, notifications, assessments ───────────────────────────────────
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000d');   -- Training Officer
do $$ begin
  perform review_link((select v from v_ids where k = 'link2')::bigint, 'return', null, '');
  perform t_ok(false, 'V06');
exception when others then perform t_ok(sqlerrm like '%feedback is required%', 'V06 returning an item requires written feedback'); end $$;
select review_link((select v from v_ids where k = 'link2')::bigint, 'return', null, 'Add the sputum result, then resubmit.');
select record_assessment('encounter_competency_links', (select v from v_ids where k = 'link1'),
                         (select id from assessment_categories where ordinal = 4), 'Good history and examination.');
select t_as('00000000-0000-4000-8000-00000000000b');
select t_ok(exists (select 1 from notifications where kind = 'entry_returned' and payload->>'feedback' = 'Add the sputum result, then resubmit.'),
        'V07 the resident is notified of the returned item with the feedback');
select t_ok(exists (select 1 from consultant_assessments where subject_id = (select v from v_ids where k = 'link1')),
        'V08 the resident can read the assessment recorded with the verification');
do $$ begin
  perform record_assessment('encounter_competency_links', (select v from v_ids where k = 'link1'), 1::smallint, 'self');
  perform t_ok(false, 'V09');
exception when insufficient_privilege then perform t_ok(true, 'V09 residents cannot assess their own entries'); end $$;
select t_as('00000000-0000-4000-8000-00000000000a');
select t_ok(not exists (select 1 from notifications where payload->>'feedback' = 'Add the sputum result, then resubmit.'),
        'V10 other residents do not see the notification');
select t_as('00000000-0000-4000-8000-00000000000c');
select t_ok(exists (select 1 from notifications where kind = 'conference_duty' and payload->>'label' = 'Moderator'),
        'V11 a consultant assigned as moderator is notified of the duty');
reset role;
\echo 'ALL PHASE 3 DATABASE TESTS PASSED'
