-- Access control: row-level security on every table with personal or clinical data,
-- column-level grants so status fields change only through the workflow functions below.

-- ───────────────────────────── helpers ─────────────────────────────
create or replace function has_role(p app_role) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_roles ur join profiles pr on pr.id = ur.user_id
                 where ur.user_id = auth.uid() and ur.role = p and pr.is_active
                   and ur.valid_from <= current_date and (ur.valid_to is null or ur.valid_to >= current_date))
$$;
create or replace function is_program_reader() returns boolean   -- departmental monitoring roles
language sql stable as $$ select has_role('training_officer') or has_role('assistant_training_officer') or has_role('chief_resident') $$;
create or replace function is_program_officer() returns boolean  -- approval roles
language sql stable as $$ select has_role('training_officer') or has_role('assistant_training_officer') $$;
create or replace function current_resident_id() returns uuid
language sql stable security definer set search_path = public as $$
  select r.id from residents r join profiles p on p.id = r.user_id where r.user_id = auth.uid() and p.is_active
$$;
create or replace function current_consultant_id() returns uuid
language sql stable security definer set search_path = public as $$
  select c.id from consultants c where c.user_id = auth.uid() and c.is_active
$$;
create or replace function can_see_resident_record(p_resident uuid) returns boolean
language sql stable as $$
  select p_resident = current_resident_id() or is_program_reader()
$$;

-- ───────────────────────────── RLS ─────────────────────────────
do $$ declare t text; begin
  foreach t in array array['profiles','user_roles','training_cohorts','residents','year_level_history','consultants',
    'external_participants','rotations','subspecialties','curriculum_versions','competency_domains','competency_sections',
    'terminal_competencies','competency_tables','competency_target_groups','competency_items','competency_aliases',
    'curriculum_flags','diagnosis_terms','competency_mappings','institutional_policies','qualifying_participation',
    'assessment_categories','age_groups','clinical_episodes','resident_encounters','encounter_diagnoses',
    'encounter_competency_links','procedure_logs','diagnostic_interpretations','validation_events',
    'consultant_assessments','possible_duplicates','learning_objectives','conference_types',
    'conference_participant_roles','conferences','conference_case_links','conference_participants',
    'conference_attendance','conference_competency_links','conference_attachments','conference_evaluations',
    'notifications','notification_preferences','report_runs','audit_log','system_settings']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop; end $$;

-- reference data: readable by every signed-in user; writable by curriculum managers while not active
do $$ declare t text; begin
  foreach t in array array['subspecialties','training_cohorts','curriculum_versions','competency_domains',
    'competency_sections','terminal_competencies','competency_tables','competency_target_groups','competency_items',
    'competency_aliases','curriculum_flags','diagnosis_terms','competency_mappings','institutional_policies',
    'qualifying_participation','assessment_categories','age_groups','conference_types','conference_participant_roles']
  loop
    execute format('grant select on %I to authenticated', t);
    execute format('create policy read_all on %I for select to authenticated using (true)', t);
    execute format('grant insert, update on %I to authenticated', t);
    execute format('create policy manage on %I for all to authenticated
                    using (has_role(''system_admin'') or is_program_officer())
                    with check (has_role(''system_admin'') or is_program_officer())', t);
  end loop; end $$;

-- people directory: names/roles visible to signed-in users (needed for pickers); edits by admin
grant select on profiles, residents, consultants, external_participants, user_roles, year_level_history, rotations to authenticated;
create policy own_or_directory on profiles for select to authenticated using (true);
create policy admin_manage on profiles for all to authenticated using (has_role('system_admin')) with check (has_role('system_admin'));
create policy read_dir on residents for select to authenticated using (true);
create policy admin_manage on residents for all to authenticated using (has_role('system_admin')) with check (has_role('system_admin'));
create policy read_dir on consultants for select to authenticated using (true);
create policy manage on consultants for all to authenticated using (has_role('system_admin') or is_program_officer())
  with check (has_role('system_admin') or is_program_officer());
create policy read_dir on external_participants for select to authenticated using (true);
create policy add_external on external_participants for insert to authenticated with check (true);
grant insert on external_participants, user_roles, residents, consultants, profiles to authenticated;
grant update (full_name, is_active, deactivated_at) on profiles to authenticated;
create policy own_roles on user_roles for select to authenticated using (user_id = auth.uid() or has_role('system_admin') or is_program_officer());
create policy admin_roles on user_roles for insert to authenticated with check (has_role('system_admin'));
create policy history_read on year_level_history for select to authenticated using (can_see_resident_record(resident_id));
create policy rotation_read on rotations for select to authenticated using (can_see_resident_record(resident_id));
create policy rotation_manage on rotations for all to authenticated using (is_program_reader()) with check (is_program_reader());
grant insert, update on rotations to authenticated;

-- clinical episodes: visible to the residents who logged them and to program readers
grant select, insert on clinical_episodes to authenticated;
create policy episode_read on clinical_episodes for select to authenticated using (
  created_by = auth.uid() or is_program_reader() or exists (
    select 1 from resident_encounters e where e.episode_id = clinical_episodes.id
      and (e.resident_id = current_resident_id() or e.supervising_consultant_id = current_consultant_id())));
create policy episode_insert on clinical_episodes for insert to authenticated with check (
  created_by = auth.uid() and current_resident_id() is not null);

-- resident encounters
grant select, insert on resident_encounters to authenticated;
grant update (encounter_date, rotation_id, setting, resident_role, supervising_consultant_id, age_group_id, sex,
              is_follow_up, chief_complaint, disposition, reflection, updated_at) on resident_encounters to authenticated;
create policy enc_read on resident_encounters for select to authenticated using (
  resident_id = current_resident_id() or supervising_consultant_id = current_consultant_id() or is_program_reader());
create policy enc_insert on resident_encounters for insert to authenticated with check (
  resident_id = current_resident_id() and status = 'draft' and archived_at is null
  and year_level_at_encounter = (select current_year_level from residents where id = current_resident_id()));
create policy enc_update on resident_encounters for update to authenticated
  using (resident_id = current_resident_id() and status in ('draft','returned','amendment_requested'))
  with check (resident_id = current_resident_id());

grant select, insert, delete on encounter_diagnoses to authenticated;
create policy dx_read on encounter_diagnoses for select to authenticated using (
  exists (select 1 from resident_encounters e where e.id = encounter_id));
create policy dx_write on encounter_diagnoses for all to authenticated using (
  exists (select 1 from resident_encounters e where e.id = encounter_id and e.resident_id = current_resident_id()
          and e.status in ('draft','returned','amendment_requested')))
  with check (exists (select 1 from resident_encounters e where e.id = encounter_id and e.resident_id = current_resident_id()
          and e.status in ('draft','returned','amendment_requested')));

grant select, insert, delete on encounter_competency_links to authenticated;
grant update (claimed_participation) on encounter_competency_links to authenticated;
create policy link_read on encounter_competency_links for select to authenticated using (
  exists (select 1 from resident_encounters e where e.id = encounter_id));
create policy link_write on encounter_competency_links for all to authenticated using (
  status in ('claimed','returned') and exists (select 1 from resident_encounters e where e.id = encounter_id
     and e.resident_id = current_resident_id() and e.status in ('draft','returned','amendment_requested')))
  with check (status = 'claimed' and exists (select 1 from resident_encounters e where e.id = encounter_id
     and e.resident_id = current_resident_id() and e.status in ('draft','returned','amendment_requested')));

grant select, insert on procedure_logs, diagnostic_interpretations to authenticated;
grant update (performed_on, indication, participation, supervising_consultant_id, attempts, outcome, complications, reflection)
  on procedure_logs to authenticated;
grant update (performed_on, observed, explained_indication, interpreted, correlated_clinically, reviewer_id)
  on diagnostic_interpretations to authenticated;
create policy proc_read on procedure_logs for select to authenticated using (
  can_see_resident_record(resident_id) or supervising_consultant_id = current_consultant_id());
create policy proc_insert on procedure_logs for insert to authenticated with check (
  resident_id = current_resident_id() and status = 'claimed' and verified_participation is null);
create policy proc_update on procedure_logs for update to authenticated
  using (resident_id = current_resident_id() and status in ('claimed','returned'))
  with check (resident_id = current_resident_id());
create policy interp_read on diagnostic_interpretations for select to authenticated using (
  can_see_resident_record(resident_id) or reviewer_id = current_consultant_id());
create policy interp_insert on diagnostic_interpretations for insert to authenticated with check (
  resident_id = current_resident_id() and status = 'claimed');
create policy interp_update on diagnostic_interpretations for update to authenticated
  using (resident_id = current_resident_id() and status in ('claimed','returned'))
  with check (resident_id = current_resident_id());

grant select on validation_events, possible_duplicates, consultant_assessments, learning_objectives to authenticated;
create policy ve_read on validation_events for select to authenticated using (reviewer_id = auth.uid() or is_program_reader()
  or (subject_table = 'resident_encounters' and exists (select 1 from resident_encounters e where e.id::text = subject_id))
  or (subject_table = 'encounter_competency_links' and exists (select 1 from encounter_competency_links l where l.id::text = subject_id))
  or (subject_table = 'procedure_logs' and exists (select 1 from procedure_logs p where p.id::text = subject_id))
  or (subject_table = 'diagnostic_interpretations' and exists (select 1 from diagnostic_interpretations d where d.id::text = subject_id)));
create policy dup_read on possible_duplicates for select to authenticated using (can_see_resident_record(resident_id));
create policy assess_read on consultant_assessments for select to authenticated using (can_see_resident_record(resident_id) or assessed_by = auth.uid());
create policy lo_read on learning_objectives for select to authenticated using (can_see_resident_record(resident_id));
grant insert, update on learning_objectives to authenticated;
create policy lo_manage on learning_objectives for all to authenticated using (is_program_officer()) with check (is_program_officer());

-- conferences: one shared official record, readable by the department
grant select, insert on conferences to authenticated;
grant update (title, conference_date, start_time, end_time, venue, organizing_subspecialty_id, case_presentation_title,
  primary_case_diagnosis, associated_conditions, deidentified_summary, learning_objectives, case_fields_not_applicable,
  not_applicable_reason, key_learning_points, reactor_recommendations, discussion_points, action_items) on conferences to authenticated;
create policy conf_read on conferences for select to authenticated using (true);
create policy conf_insert on conferences for insert to authenticated with check (
  created_by = auth.uid() and status = 'scheduled' and approved_at is null
  and (is_program_reader() or current_resident_id() is not null));
create policy conf_edit on conferences for update to authenticated using (
  status in ('scheduled','draft_documentation','returned') and (created_by = auth.uid() or is_program_reader() or exists (
    select 1 from conference_participants cp where cp.conference_id = conferences.id and cp.resident_id = current_resident_id())))
  with check (true);

grant select, insert, delete on conference_participants, conference_case_links, conference_competency_links to authenticated;
grant select, insert on conference_attendance to authenticated;
grant update (expected, reflection) on conference_attendance to authenticated;
create policy cp_read on conference_participants for select to authenticated using (true);
create policy cp_write on conference_participants for all to authenticated using (
  exists (select 1 from conferences c where c.id = conference_id and c.status in ('scheduled','draft_documentation','returned')
          and (c.created_by = auth.uid() or is_program_reader())))
  with check (assignment_status = 'assigned' and exists (select 1 from conferences c where c.id = conference_id
          and c.status in ('scheduled','draft_documentation','returned') and (c.created_by = auth.uid() or is_program_reader())));
create policy ca_read on conference_attendance for select to authenticated using (
  resident_id = current_resident_id() or consultant_id = current_consultant_id() or is_program_reader()
  or exists (select 1 from conferences c where c.id = conference_id and c.created_by = auth.uid()));
create policy ca_write on conference_attendance for all to authenticated using (
  exists (select 1 from conferences c where c.id = conference_id and c.status in ('scheduled','draft_documentation','returned')
          and (c.created_by = auth.uid() or is_program_reader())))
  with check (status in ('expected','unverified') and verified_at is null and exists (select 1 from conferences c
          where c.id = conference_id and (c.created_by = auth.uid() or is_program_reader())));
create policy ccl_read on conference_case_links for select to authenticated using (
  exists (select 1 from resident_encounters e where e.id = encounter_id));      -- link visible only with the encounter
create policy ccl_write on conference_case_links for insert to authenticated with check (
  exists (select 1 from resident_encounters e where e.id = encounter_id and e.resident_id = current_resident_id()));
create policy ccomp_read on conference_competency_links for select to authenticated using (true);
create policy ccomp_write on conference_competency_links for insert to authenticated with check (
  exists (select 1 from conferences c where c.id = conference_id and (c.created_by = auth.uid() or is_program_reader())));

-- attachments: metadata row-gated; storage bucket policies must mirror conf_attach_read (see docs)
grant select, insert on conference_attachments to authenticated;
create policy conf_attach_read on conference_attachments for select to authenticated using (
  is_program_reader() or uploaded_by = auth.uid() or exists (
    select 1 from conference_participants cp where cp.conference_id = conference_attachments.conference_id
      and (cp.resident_id = current_resident_id() or cp.consultant_id = current_consultant_id())));
create policy conf_attach_insert on conference_attachments for insert to authenticated with check (uploaded_by = auth.uid());
grant select, insert on conference_evaluations to authenticated;
create policy ce_rw on conference_evaluations for all to authenticated using (evaluator_id = auth.uid() or is_program_reader())
  with check (evaluator_id = auth.uid());

-- personal admin tables
grant select, update (read_at) on notifications to authenticated;
create policy notif_own on notifications for select to authenticated using (user_id = auth.uid());
create policy notif_mark on notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update on notification_preferences to authenticated;
create policy np_own on notification_preferences for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert on report_runs to authenticated;
create policy rr_own on report_runs for all to authenticated using (generated_by = auth.uid() or is_program_officer())
  with check (generated_by = auth.uid());
grant select on audit_log to authenticated;
create policy audit_read on audit_log for select to authenticated using (is_program_officer() or has_role('system_admin'));
grant select on system_settings to authenticated;
create policy settings_read on system_settings for select to authenticated using (true);
create policy settings_admin on system_settings for all to authenticated using (has_role('system_admin')) with check (has_role('system_admin'));
grant insert, update on system_settings to authenticated;

grant select on v_verified_credit, v_pending_claims to authenticated;
grant usage on all sequences in schema public to authenticated;

-- ───────────────────────────── workflow functions ─────────────────────────────
create or replace function submit_encounter(p_encounter uuid) returns entry_status
language plpgsql security definer set search_path = public as $$
declare e resident_encounters; new_status entry_status;
begin
  select * into e from resident_encounters where id = p_encounter for update;
  if e.resident_id is distinct from current_resident_id() then raise exception 'not your encounter' using errcode = '42501'; end if;
  if e.status not in ('draft','returned','amendment_requested') then raise exception 'cannot submit from %', e.status; end if;
  if not exists (select 1 from encounter_competency_links where encounter_id = p_encounter) then
    raise exception 'link at least one competency before submitting'; end if;
  new_status := 'pending_review';
  update encounter_competency_links set status = 'claimed' where encounter_id = p_encounter and status = 'returned';
  update resident_encounters set status = new_status, submitted_at = now(), updated_at = now() where id = p_encounter;
  insert into validation_events(subject_table, subject_id, reviewer_id, action, from_status, to_status)
    values ('resident_encounters', p_encounter::text, auth.uid(), 'submit', e.status::text, new_status::text);
  perform flag_possible_duplicates(p_encounter);
  return new_status;
end $$;

-- reviewer may act on an encounter if they are its supervising consultant or a program officer,
-- and never on their own record
create or replace function assert_reviewer(p_resident uuid, p_supervisor uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if exists (select 1 from residents r where r.id = p_resident and r.user_id = auth.uid()) then
    raise exception 'residents cannot validate their own activities' using errcode = '42501'; end if;
  if not (p_supervisor = current_consultant_id() or is_program_officer()) then
    raise exception 'not an assigned reviewer for this entry' using errcode = '42501'; end if;
end $$;

create or replace function review_link(p_link bigint, p_action text, p_participation participation_level default null,
                                       p_feedback text default null) returns component_status
language plpgsql security definer set search_path = public as $$
declare l encounter_competency_links; e resident_encounters; s component_status;
        n_total int; n_ver int; n_ret int; n_rej int; enc_status entry_status;
begin
  select * into l from encounter_competency_links where id = p_link for update;
  select * into e from resident_encounters where id = l.encounter_id for update;
  perform assert_reviewer(e.resident_id, e.supervising_consultant_id);
  if e.status not in ('pending_review','partially_verified','submitted') then raise exception 'encounter is %', e.status; end if;
  s := case p_action when 'verify' then 'verified' when 'return' then 'returned' when 'reject' then 'rejected'
       else null end::component_status;
  if s is null then raise exception 'unknown action %', p_action; end if;
  if s in ('returned','rejected') and coalesce(btrim(p_feedback),'') = '' then raise exception 'feedback is required'; end if;
  update encounter_competency_links set status = s where id = p_link;
  insert into validation_events(subject_table, subject_id, reviewer_id, action, from_status, to_status, verified_participation, feedback)
    values ('encounter_competency_links', p_link::text, auth.uid(), p_action, l.status::text, s::text, p_participation, p_feedback);
  select count(*), count(*) filter (where status='verified'), count(*) filter (where status='returned'),
         count(*) filter (where status='rejected')
    into n_total, n_ver, n_ret, n_rej from encounter_competency_links where encounter_id = e.id and status <> 'withdrawn';
  enc_status := case
    when n_ver = n_total then (case when exists (select 1 from validation_events where subject_table='resident_encounters'
                    and subject_id = e.id::text and to_status = 'amendment_requested') then 'amended_reverified' else 'verified' end)
    when n_rej = n_total then 'rejected'
    when n_ver + n_ret + n_rej = n_total and n_ver = 0 then 'returned'
    when n_ver > 0 then 'partially_verified'
    else 'pending_review' end;
  if enc_status is distinct from e.status then
    update resident_encounters set status = enc_status, updated_at = now() where id = e.id;
    insert into validation_events(subject_table, subject_id, reviewer_id, action, from_status, to_status)
      values ('resident_encounters', e.id::text, auth.uid(), p_action, e.status::text, enc_status::text);
  end if;
  return s;
end $$;

create or replace function review_procedure(p_id uuid, p_action text, p_verified_participation participation_level,
                                            p_feedback text default null) returns component_status
language plpgsql security definer set search_path = public as $$
declare p procedure_logs; s component_status;
begin
  select * into p from procedure_logs where id = p_id for update;
  perform assert_reviewer(p.resident_id, p.supervising_consultant_id);
  s := case p_action when 'verify' then 'verified' when 'return' then 'returned' when 'reject' then 'rejected' end::component_status;
  if s is null then raise exception 'unknown action %', p_action; end if;
  if s = 'verified' and p_verified_participation is null then raise exception 'state the participation you verified'; end if;
  update procedure_logs set status = s, verified_participation = p_verified_participation where id = p_id;
  insert into validation_events(subject_table, subject_id, reviewer_id, action, from_status, to_status, verified_participation, feedback)
    values ('procedure_logs', p_id::text, auth.uid(), p_action, p.status::text, s::text, p_verified_participation, p_feedback);
  return s;
end $$;

create or replace function review_interpretation(p_id uuid, p_action text, p_feedback text default null) returns component_status
language plpgsql security definer set search_path = public as $$
declare d diagnostic_interpretations; s component_status;
begin
  select * into d from diagnostic_interpretations where id = p_id for update;
  perform assert_reviewer(d.resident_id, d.reviewer_id);
  s := case p_action when 'verify' then 'verified' when 'return' then 'returned' when 'reject' then 'rejected' end::component_status;
  if s is null then raise exception 'unknown action %', p_action; end if;
  update diagnostic_interpretations set status = s where id = p_id;
  insert into validation_events(subject_table, subject_id, reviewer_id, action, from_status, to_status, feedback)
    values ('diagnostic_interpretations', p_id::text, auth.uid(), p_action, d.status::text, s::text, p_feedback);
  return s;
end $$;

-- promotion changes the current year level only; history and records stay untouched
create or replace function promote_resident(p_resident uuid, p_new_level smallint, p_effective date) returns void
language plpgsql security definer set search_path = public as $$
declare cur smallint;
begin
  if not is_program_officer() then raise exception 'only the Training Officer or assistants can promote' using errcode = '42501'; end if;
  select current_year_level into cur from residents where id = p_resident for update;
  if p_new_level <> cur + 1 then raise exception 'promotion must be to the next year level'; end if;
  update year_level_history set end_date = p_effective - 1 where resident_id = p_resident and end_date is null;
  insert into year_level_history(resident_id, year_level, start_date, recorded_by) values (p_resident, p_new_level, p_effective, auth.uid());
  update residents set current_year_level = p_new_level where id = p_resident;
end $$;

create or replace function verify_attendance(p_attendance bigint, p_status attendance_status) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_program_reader() then raise exception 'only the Chief Resident or Training Officers verify attendance' using errcode = '42501'; end if;
  update conference_attendance set status = p_status, verified_by = auth.uid(), verified_at = now() where id = p_attendance;
  insert into validation_events(subject_table, subject_id, reviewer_id, action, to_status)
    values ('conference_attendance', p_attendance::text, auth.uid(), 'verify', p_status::text);
end $$;

create or replace function advance_conference(p_conf uuid, p_to conference_status, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare c conferences; t conference_types;
begin
  select * into c from conferences where id = p_conf for update;
  select * into t from conference_types where id = c.type_id;
  if p_to = 'approved' then
    if not is_program_officer() then raise exception 'approval is by the Training Officer or a designee' using errcode = '42501'; end if;
    if c.status <> 'under_review' then raise exception 'conference must be under review'; end if;
    if t.is_case_based and not c.case_fields_not_applicable
       and (c.case_presentation_title is null or c.primary_case_diagnosis is null) then
      raise exception 'case presentation title and case diagnosis are required'; end if;
    if t.requires_moderator and not exists (select 1 from conference_participants cp join conference_participant_roles r
       on r.id = cp.role_id where cp.conference_id = p_conf and r.code = 'moderator') then
      raise exception 'moderator not recorded'; end if;
    if t.requires_reactor and not exists (select 1 from conference_participants cp join conference_participant_roles r
       on r.id = cp.role_id where cp.conference_id = p_conf and r.code = 'reactor') then
      raise exception 'reactor not recorded'; end if;
    update conferences set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = p_conf;
  elsif p_to in ('under_review','returned') then
    if not is_program_reader() then raise exception 'review is by the Chief Resident or Training Officers' using errcode = '42501'; end if;
    update conferences set status = p_to where id = p_conf;
  elsif p_to in ('draft_documentation','submitted') then
    if not (c.created_by = auth.uid() or is_program_reader() or exists (select 1 from conference_participants cp
            where cp.conference_id = p_conf and cp.resident_id = current_resident_id())) then
      raise exception 'not an organizer or assigned resident' using errcode = '42501'; end if;
    update conferences set status = p_to where id = p_conf;
  elsif p_to in ('cancelled','rescheduled','archived') then
    if not is_program_reader() then raise exception 'not permitted' using errcode = '42501'; end if;
    update conferences set status = p_to, cancelled_reason = coalesce(p_note, cancelled_reason),
           archived_at = case when p_to = 'archived' then now() end where id = p_conf;
  end if;
  insert into validation_events(subject_table, subject_id, reviewer_id, action, from_status, to_status, feedback)
    values ('conferences', p_conf::text, auth.uid(), case when p_to = 'approved' then 'approve' else 'submit' end,
            c.status::text, p_to::text, p_note);
end $$;

-- chairman and dashboards: aggregates only (no row-level clinical access)
create or replace function department_domain_summary(p_version uuid)
returns table (domain text, residents int, mean_numerical_completion numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (has_role('chairman') or is_program_reader()) then raise exception 'not permitted' using errcode = '42501'; end if;
  return query
  with per as (
    select r.id rid, x.domain, avg(x.completion) filter (where x.target_kind = 'numeric') c
    from residents r cross join lateral resident_group_progress(r.id, p_version) x
    where r.status = 'active' group by r.id, x.domain)
  select per.domain, count(distinct per.rid)::int, round(avg(per.c), 1) from per group by per.domain order by 1;
end $$;

revoke all on function submit_encounter, review_link, review_procedure, review_interpretation, promote_resident,
  verify_attendance, advance_conference, department_domain_summary, flag_possible_duplicates from public;
grant execute on function submit_encounter, review_link, review_procedure, review_interpretation, promote_resident,
  verify_attendance, advance_conference, department_domain_summary, resident_group_progress, resident_summary,
  resident_conference_summary
  to authenticated;
