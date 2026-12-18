-- Phase 2 database tests: conference scheduling, duties, attendance, documentation workflow, files, history.
-- Runs after the Phase 0 and Phase 1 tests on the same throwaway database (reuses their fictional users):
--   ...0a / ...0b residents A and B, ...0c consultant C, ...0d Training Officer, ...0e Chairman.
\set QUIET on
set client_min_messages = notice;
reset role;
create temp table c_ids(k text primary key, v uuid);
grant all on c_ids to authenticated;
-- the Phase 0 tests already recorded conferences for these residents: compare against where they started
select attended as a_att0, presentations as a_pres0 from resident_conference_summary('10000000-0000-4000-8000-00000000000a') \gset
select expected_conferences as b_exp0 from resident_conference_summary('10000000-0000-4000-8000-00000000000b') \gset

-- ── scheduling ──────────────────────────────────────────────────────────────
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000a');
insert into c_ids values ('conf1', create_conference(jsonb_build_object(
  'type_id', (select id from conference_types where name = 'Case Conference'),
  'title', 'Demo case conference: fever and cough', 'conference_date', app_today() - 1, 'start_time', '13:00', 'end_time', '14:00',
  'venue', 'Demo function room',
  'participants', jsonb_build_array(
     jsonb_build_object('role', 'primary_presenter', 'resident_id', '10000000-0000-4000-8000-00000000000a'),
     jsonb_build_object('role', 'moderator', 'consultant_id', '20000000-0000-4000-8000-00000000000c'),
     jsonb_build_object('role', 'reactor', 'external_name', 'Dr. Demo Visiting Reactor', 'external_affiliation', 'Demo Medical Center')))));
reset role;
select t_ok((select conference_code ~ '^CONF-\d{8}-\d{2}$' and created_by = '00000000-0000-4000-8000-00000000000a' and status = 'scheduled'
             from conferences where id = (select v from c_ids where k = 'conf1')),
        'C01 a resident schedules a conference; it gets one official code');
select t_ok((select count(*) = 3 from conference_participants where conference_id = (select v from c_ids where k = 'conf1'))
        and exists (select 1 from conference_participants cp join conference_participant_roles r on r.id = cp.role_id
                    where cp.conference_id = (select v from c_ids where k = 'conf1') and r.code = 'moderator'
                      and cp.name_snapshot = 'Demo Consultant C')
        and exists (select 1 from conference_participants cp where cp.conference_id = (select v from c_ids where k = 'conf1')
                      and cp.external_id is not null and cp.name_snapshot = 'Dr. Demo Visiting Reactor'),
        'C02 presenter, moderator and reactor are separate rows with name snapshots (external reactor included)');
select t_ok((select count(*) = 2 and bool_and(expected) and bool_and(status = 'expected') from conference_attendance
             where conference_id = (select v from c_ids where k = 'conf1')),
        'C03 every active resident is expected to attend; nobody is marked present yet');

set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000b');
do $$ begin
  perform add_conference_participant((select v from c_ids where k = 'conf1'), jsonb_build_object('role', 'co_presenter',
    'resident_id', '10000000-0000-4000-8000-00000000000b'));
  perform t_ok(false, 'C04');
exception when insufficient_privilege then perform t_ok(true, 'C04 another resident cannot assign duties on a conference they did not organize'); end $$;
do $$ begin
  perform set_attendance((select v from c_ids where k = 'conf1'), '10000000-0000-4000-8000-00000000000b', null, 'present');
  perform t_ok(false, 'C05');
exception when insufficient_privilege then perform t_ok(true, 'C05 residents cannot mark attendance, even their own'); end $$;
select report_attendance((select v from c_ids where k = 'conf1'), 'Learned the approach to fever with cough.');
reset role;
select t_ok((select status = 'unverified' and reflection is not null from conference_attendance
             where conference_id = (select v from c_ids where k = 'conf1') and resident_id = '10000000-0000-4000-8000-00000000000b'),
        'C06 a resident reports attendance with a reflection; it waits for verification');

-- ── attendance recorded by the Training Officer ─────────────────────────────
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000d');
select set_attendance((select v from c_ids where k = 'conf1'), '10000000-0000-4000-8000-00000000000a', null, 'present');
select set_attendance((select v from c_ids where k = 'conf1'), '10000000-0000-4000-8000-00000000000b', null, 'absent_excused');
select set_attendance((select v from c_ids where k = 'conf1'), null, '20000000-0000-4000-8000-00000000000c', 'present');
reset role;
select t_ok((select count(*) = 3 from conference_attendance where conference_id = (select v from c_ids where k = 'conf1')
               and verified_by = '00000000-0000-4000-8000-00000000000d')
        and (select not expected and status = 'present' from conference_attendance
             where conference_id = (select v from c_ids where k = 'conf1') and consultant_id = '20000000-0000-4000-8000-00000000000c'),
        'C07 attendance is verified by the Training Officer; consultant attendance is recorded apart from the moderator duty');

-- ── documentation, submission, review, approval ─────────────────────────────
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000a');
update conferences set case_presentation_title = 'Fever and cough in a demo patient', primary_case_diagnosis = 'Community-acquired pneumonia',
       key_learning_points = 'Demo learning points' where id = (select v from c_ids where k = 'conf1');
select advance_conference((select v from c_ids where k = 'conf1'), 'submitted');
select t_as('00000000-0000-4000-8000-00000000000b');
do $$ begin
  update conferences set title = 'changed by someone else' where id = (select v from c_ids where k = 'conf1');
  perform t_ok((select title from conferences where id = (select v from c_ids where k = 'conf1')) <> 'changed by someone else',
               'C08 a submitted conference cannot be edited, and never by an unrelated resident');
end $$;
select t_as('00000000-0000-4000-8000-00000000000d');
select advance_conference((select v from c_ids where k = 'conf1'), 'under_review');
select advance_conference((select v from c_ids where k = 'conf1'), 'approved');
reset role;
select t_ok((select status = 'approved' and approved_by = '00000000-0000-4000-8000-00000000000d' from conferences
             where id = (select v from c_ids where k = 'conf1')),
        'C09 documentation → submitted → under review → approved by the Training Officer');

-- ── history, cancellations, no clinical credit ──────────────────────────────
select t_ok((select attended = :a_att0 + 1 and presentations = :a_pres0 + 1
             from resident_conference_summary('10000000-0000-4000-8000-00000000000a')),
        'C10 resident A gains one conference attended and one presentation once it is approved');
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000a');
select t_ok(exists (select 1 from my_conference_record() where conference_id = (select v from c_ids where k = 'conf1')
                     and roles = array['Primary presenter'] and attendance = 'present'),
        'C11 a resident sees their own presentation and attendance history');
reset role;

set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000d');
insert into c_ids values ('conf2', create_conference(jsonb_build_object(
  'type_id', (select id from conference_types where name = 'Journal Club'), 'title', 'Demo journal club', 'conference_date', app_today() + 7)));
select advance_conference((select v from c_ids where k = 'conf2'), 'cancelled', 'Demo cancellation');
reset role;
select t_ok((select expected_conferences = :b_exp0 from resident_conference_summary('10000000-0000-4000-8000-00000000000b')),
        'C12 cancelled conferences and excused absences do not count as expected attendance');

select count(*) as before from v_verified_credit \gset
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000a');
insert into conference_case_links(conference_id, encounter_id)
  select (select v from c_ids where k = 'conf1'), id from resident_encounters
   where resident_id = '10000000-0000-4000-8000-00000000000a' limit 1;
reset role;
select t_ok((select count(*) from v_verified_credit) = :before
        and exists (select 1 from conference_case_links where conference_id = (select v from c_ids where k = 'conf1')),
        'C13 citing a case in a conference adds no clinical credit');

-- ── files: metadata and storage objects follow the same permission check ────
set role authenticated;
select t_as('00000000-0000-4000-8000-00000000000a');
insert into storage.objects(bucket_id, name, owner)
  values ('conference-files', (select v from c_ids where k = 'conf1')::text || '/demo-slides.pdf', '00000000-0000-4000-8000-00000000000a');
insert into conference_attachments(conference_id, storage_path, kind, deidentified_attested, uploaded_by)
  values ((select v from c_ids where k = 'conf1'), (select v from c_ids where k = 'conf1')::text || '/demo-slides.pdf', 'slides', true,
          '00000000-0000-4000-8000-00000000000a');
select t_as('00000000-0000-4000-8000-00000000000b');
select t_ok(not exists (select 1 from conference_attachments where conference_id = (select v from c_ids where k = 'conf1'))
        and not exists (select 1 from storage.objects where bucket_id = 'conference-files'),
        'C14 a resident with no duty in the conference cannot see its files or their records');
do $$ begin
  insert into storage.objects(bucket_id, name, owner)
    values ('conference-files', (select v from c_ids where k = 'conf1')::text || '/sneaky.pdf', '00000000-0000-4000-8000-00000000000b');
  perform t_ok(false, 'C15');
exception when insufficient_privilege then perform t_ok(true, 'C15 nor upload files to it'); end $$;
select t_as('00000000-0000-4000-8000-00000000000d');
select t_ok((select count(*) = 1 from conference_attachments where conference_id = (select v from c_ids where k = 'conf1'))
        and (select count(*) = 1 from storage.objects where bucket_id = 'conference-files'),
        'C16 the Training Officer can see the conference files');
reset role;
select t_ok((select not public from storage.buckets where id = 'conference-files'), 'C17 the conference file bucket is private');
\echo 'ALL PHASE 2 DATABASE TESTS PASSED'
