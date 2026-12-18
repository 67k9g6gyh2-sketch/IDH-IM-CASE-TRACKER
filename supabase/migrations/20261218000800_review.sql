-- Review (validation) queue, the system administrator as an optional reviewer, and a fix to the reviewer check.
--
-- Fix: assert_reviewer compared the entry's supervising consultant with the caller's consultant record. When the entry
-- named no consultant and the caller had none either, the comparison was NULL and the check silently passed, so any
-- signed-in non-officer (another resident included) could verify such an entry. Comparisons are now NULL-safe.
--
-- New: the system administrator may review when the setting admin_can_review is true (on for the demo; the department
-- can switch it off). Nobody, administrator included, can review their own entries.

insert into system_settings(key, value) values ('admin_can_review', 'true'::jsonb) on conflict (key) do nothing;

create or replace function admin_reviews() returns boolean
language sql stable security definer set search_path = public as $$
  select has_role('system_admin')
     and coalesce((select value = 'true'::jsonb from system_settings where key = 'admin_can_review'), false)
$$;

-- may the caller review this entry? (same rule assert_reviewer enforces, without raising)
create or replace function can_review(p_resident uuid, p_supervisor uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from residents r where r.id = p_resident and r.user_id = auth.uid())
     and (coalesce(p_supervisor = current_consultant_id(), false) or is_program_officer() or admin_reviews())
$$;

create or replace function assert_reviewer(p_resident uuid, p_supervisor uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if exists (select 1 from residents r where r.id = p_resident and r.user_id = auth.uid()) then
    raise exception 'residents cannot validate their own activities' using errcode = '42501'; end if;
  if not (coalesce(p_supervisor = current_consultant_id(), false) or is_program_officer() or admin_reviews()) then
    raise exception 'not an assigned reviewer for this entry' using errcode = '42501'; end if;
end $$;

-- the reviewing administrator must be able to read the entries it reviews
create or replace function can_see_resident_record(p_resident uuid) returns boolean
language sql stable set search_path = public as $$
  select p_resident = current_resident_id() or is_program_reader() or admin_reviews()
$$;

drop policy enc_read on resident_encounters;
create policy enc_read on resident_encounters for select to authenticated using (
  resident_id = current_resident_id() or supervising_consultant_id = current_consultant_id() or is_program_reader()
  or admin_reviews());

drop policy episode_read on clinical_episodes;
create policy episode_read on clinical_episodes for select to authenticated using (
  created_by = auth.uid() or is_program_reader() or admin_reviews() or exists (
    select 1 from resident_encounters e where e.episode_id = clinical_episodes.id
      and (e.resident_id = current_resident_id() or e.supervising_consultant_id = current_consultant_id())));

-- everything waiting for the caller's review (row-level security still applies underneath)
create or replace view v_review_queue with (security_invoker = true) as
  select 'case'::text as kind, e.id as entry_id, e.resident_id, e.encounter_date as entry_date, e.status::text as status,
         e.supervising_consultant_id as reviewer_consultant_id, coalesce(e.submitted_at, e.created_at) as queued_at
    from resident_encounters e
   where e.status in ('submitted', 'pending_review', 'partially_verified') and e.archived_at is null
     and can_review(e.resident_id, e.supervising_consultant_id)
  union all
  select 'procedure', p.id, p.resident_id, p.performed_on, p.status::text, p.supervising_consultant_id, p.created_at
    from procedure_logs p
   where p.status = 'claimed' and can_review(p.resident_id, p.supervising_consultant_id)
  union all
  select 'reading', d.id, d.resident_id, d.performed_on, d.status::text, d.reviewer_id, d.created_at
    from diagnostic_interpretations d
   where d.status = 'claimed' and can_review(d.resident_id, d.reviewer_id);

grant select on v_review_queue to authenticated;
revoke all on v_review_queue from anon;

revoke execute on function admin_reviews(), can_review(uuid, uuid) from public, anon;
grant execute on function admin_reviews(), can_review(uuid, uuid) to authenticated;

-- ───────────────────────────── consultant assessment (optional, alongside a verification) ─────────────────────────────
-- The five-level scale is the department's proposed list (assessment_categories.is_approved = false until approved).
create or replace function record_assessment(p_subject_table text, p_subject_id text, p_category smallint, p_comments text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare res uuid; sup uuid; itm uuid; new_id bigint;
begin
  if p_subject_table = 'encounter_competency_links' then
    select e.resident_id, e.supervising_consultant_id, l.item_id into res, sup, itm
      from encounter_competency_links l join resident_encounters e on e.id = l.encounter_id where l.id = p_subject_id::bigint;
  elsif p_subject_table = 'procedure_logs' then
    select resident_id, supervising_consultant_id, item_id into res, sup, itm from procedure_logs where id = try_uuid(p_subject_id);
  elsif p_subject_table = 'diagnostic_interpretations' then
    select resident_id, reviewer_id, item_id into res, sup, itm from diagnostic_interpretations where id = try_uuid(p_subject_id);
  else
    raise exception 'unknown subject';
  end if;
  if res is null then raise exception 'entry not found'; end if;
  perform assert_reviewer(res, sup);
  if not exists (select 1 from assessment_categories where id = p_category) then raise exception 'unknown assessment category'; end if;
  insert into consultant_assessments(resident_id, item_id, subject_table, subject_id, category_id, assessed_by, comments)
    values (res, itm, p_subject_table, p_subject_id, p_category, auth.uid(), nullif(left(btrim(coalesce(p_comments, '')), 1000), ''))
    returning id into new_id;
  return new_id;
end $$;

-- ───────────────────────────── in-app notifications ─────────────────────────────
-- Residents hear when an entry is returned or rejected (with the feedback) and when a whole case is verified;
-- anyone assigned a conference duty hears about it. Nothing is emailed from here.
create or replace function notify_on_review() returns trigger
language plpgsql security definer set search_path = public as $$
declare usr uuid; enc uuid; label text;
begin
  if new.subject_table = 'encounter_competency_links' and new.to_status in ('returned', 'rejected') then
    select r.user_id, e.id, i.name into usr, enc, label from encounter_competency_links l
      join resident_encounters e on e.id = l.encounter_id join residents r on r.id = e.resident_id
      join competency_items i on i.id = l.item_id where l.id = new.subject_id::bigint;
  elsif new.subject_table = 'procedure_logs' and new.to_status in ('returned', 'rejected') then
    select r.user_id, p.encounter_id, i.name into usr, enc, label from procedure_logs p
      join residents r on r.id = p.resident_id join competency_items i on i.id = p.item_id where p.id = try_uuid(new.subject_id);
  elsif new.subject_table = 'diagnostic_interpretations' and new.to_status in ('returned', 'rejected') then
    select r.user_id, d.encounter_id, i.name into usr, enc, label from diagnostic_interpretations d
      join residents r on r.id = d.resident_id join competency_items i on i.id = d.item_id where d.id = try_uuid(new.subject_id);
  elsif new.subject_table = 'resident_encounters' and new.to_status in ('verified', 'amended_reverified') then
    select r.user_id, e.id into usr, enc from resident_encounters e join residents r on r.id = e.resident_id
     where e.id = try_uuid(new.subject_id);
    label := 'Case verified';
  else
    return new;
  end if;
  if usr is not null and usr is distinct from new.reviewer_id then
    insert into notifications(user_id, kind, payload) values (usr,
      case when new.subject_table = 'resident_encounters' then 'case_verified' else 'entry_' || new.to_status end,
      jsonb_build_object('subject_table', new.subject_table, 'subject_id', new.subject_id, 'encounter_id', enc,
                         'label', label, 'feedback', new.feedback));
  end if;
  return new;
end $$;
create trigger trg_notify_on_review after insert on validation_events for each row execute function notify_on_review();

create or replace function notify_on_duty() returns trigger
language plpgsql security definer set search_path = public as $$
declare usr uuid; c conferences; role_label text;
begin
  select user_id into usr from residents where id = new.resident_id;
  if usr is null then select user_id into usr from consultants where id = new.consultant_id; end if;
  if usr is null or usr = auth.uid() then return new; end if;
  select * into c from conferences where id = new.conference_id;
  select label into role_label from conference_participant_roles where id = new.role_id;
  insert into notifications(user_id, kind, payload) values (usr, 'conference_duty',
    jsonb_build_object('conference_id', c.id, 'title', c.title, 'date', c.conference_date, 'label', role_label));
  return new;
end $$;
create trigger trg_notify_on_duty after insert on conference_participants for each row execute function notify_on_duty();

revoke execute on function record_assessment(text, text, smallint, text), notify_on_review(), notify_on_duty() from public, anon;
revoke execute on function notify_on_review(), notify_on_duty() from authenticated;
grant execute on function record_assessment(text, text, smallint, text) to authenticated;
