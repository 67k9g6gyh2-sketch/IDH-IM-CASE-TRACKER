-- Phase 2: conference management. One official record per conference; duties (presenter, moderator, reactor …) and
-- actual attendance are separate rows; files live in a private storage bucket behind the same permission check.
-- A conference never adds clinical exposure credit, even when it cites a resident's encounter.

-- ───────────────────────────── helpers ─────────────────────────────
create or replace function try_uuid(t text) returns uuid
language sql immutable set search_path = public as $$
  select case when t ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then t::uuid end
$$;

-- organizer, assigned participant or department reviewer: may see the conference's files and working record
create or replace function can_work_on_conference(p_conf uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_program_reader() or exists (select 1 from conferences c where c.id = p_conf and c.created_by = auth.uid())
      or exists (select 1 from conference_participants cp where cp.conference_id = p_conf
                   and (cp.resident_id = current_resident_id()
                        or coalesce(cp.consultant_id = current_consultant_id(), false)))
$$;

create or replace function participant_snapshot(p_resident uuid, p_consultant uuid, out name text, out title text)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_resident is not null then
    select pr.full_name, 'Resident, YL ' || (array['I','II','III'])[r.current_year_level]
      into name, title from residents r join profiles pr on pr.id = r.user_id where r.id = p_resident;
  elsif p_consultant is not null then
    select c.full_name, coalesce(c.departmental_role, s.name, 'Consultant')
      into name, title from consultants c left join subspecialties s on s.id = c.subspecialty_id where c.id = p_consultant;
  end if;
  if name is null then raise exception 'participant not found'; end if;
end $$;

-- ───────────────────────────── participants ─────────────────────────────
-- p: {role, resident_id | consultant_id | external_name (+ external_affiliation)}
create or replace function add_conference_participant(p_conf uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare c conferences; role_id smallint; res uuid; con uuid; ext uuid; snap record; new_id bigint;
begin
  select * into c from conferences where id = p_conf;
  if c.id is null then raise exception 'conference not found'; end if;
  if not (c.created_by = auth.uid() or is_program_reader()) then
    raise exception 'only the organizer or the Chief Resident / Training Officers can assign duties' using errcode = '42501'; end if;
  if c.status not in ('scheduled', 'draft_documentation', 'returned') then raise exception 'conference is %', c.status; end if;
  select id into role_id from conference_participant_roles where code = p->>'role';
  if role_id is null then raise exception 'unknown conference role'; end if;
  res := try_uuid(p->>'resident_id');
  con := try_uuid(p->>'consultant_id');
  if res is null and con is null then
    if coalesce(btrim(p->>'external_name'), '') = '' then raise exception 'choose a resident, a consultant or enter a name'; end if;
    insert into external_participants(full_name, affiliation)
      values (left(btrim(p->>'external_name'), 120), nullif(left(btrim(coalesce(p->>'external_affiliation', '')), 120), ''))
      returning id into ext;
    insert into conference_participants(conference_id, role_id, external_id, name_snapshot, title_snapshot)
      values (p_conf, role_id, ext, left(btrim(p->>'external_name'), 120), nullif(btrim(coalesce(p->>'external_affiliation', '')), ''))
      returning id into new_id;
  else
    select * into snap from participant_snapshot(res, con);
    insert into conference_participants(conference_id, role_id, resident_id, consultant_id, name_snapshot, title_snapshot)
      values (p_conf, role_id, res, case when res is null then con end, snap.name, snap.title)
      on conflict do nothing
      returning id into new_id;
  end if;
  return new_id;
end $$;

-- ───────────────────────────── scheduling ─────────────────────────────
-- p: {type_id, title, conference_date, start_time, end_time, venue, organizing_subspecialty_id, participants: [...]}
-- Every active resident is expected to attend; the Chief Resident can mark exemptions later.
create or replace function create_conference(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare d date := (p->>'conference_date')::date; code text; n int; conf uuid; part jsonb;
begin
  if not (is_program_reader() or current_resident_id() is not null) then
    raise exception 'only residents, the Chief Resident and Training Officers schedule conferences' using errcode = '42501'; end if;
  if d is null then raise exception 'enter the conference date'; end if;
  if coalesce(btrim(p->>'title'), '') = '' then raise exception 'enter a title'; end if;
  if not exists (select 1 from conference_types where id = (p->>'type_id')::smallint and is_active) then
    raise exception 'choose a conference type'; end if;
  select count(*) + 1 into n from conferences where conference_date = d;
  loop
    code := 'CONF-' || to_char(d, 'YYYYMMDD') || '-' || lpad(n::text, 2, '0');
    exit when not exists (select 1 from conferences where conference_code = code);
    n := n + 1;
  end loop;
  insert into conferences(conference_code, type_id, title, conference_date, start_time, end_time, venue,
                          organizing_subspecialty_id, created_by)
  values (code, (p->>'type_id')::smallint, left(btrim(p->>'title'), 200), d, nullif(p->>'start_time', '')::time,
          nullif(p->>'end_time', '')::time, nullif(left(btrim(coalesce(p->>'venue', '')), 120), ''),
          nullif(p->>'organizing_subspecialty_id', '')::smallint, auth.uid())
  returning id into conf;
  for part in select * from jsonb_array_elements(coalesce(p->'participants', '[]'::jsonb)) loop
    perform add_conference_participant(conf, part);
  end loop;
  insert into conference_attendance(conference_id, resident_id, name_snapshot, expected, status)
    select conf, r.id, pr.full_name, true, 'expected'
      from residents r join profiles pr on pr.id = r.user_id
     where r.status = 'active' and pr.is_active;
  return conf;
end $$;

-- ───────────────────────────── attendance ─────────────────────────────
-- Recorded by the Chief Resident or Training Officers (resident or consultant; consultants are never "expected").
create or replace function set_attendance(p_conf uuid, p_resident uuid, p_consultant uuid, p_status attendance_status)
returns void language plpgsql security definer set search_path = public as $$
declare c conferences; snap record; att bigint;
begin
  if not is_program_reader() then raise exception 'attendance is recorded by the Chief Resident or Training Officers' using errcode = '42501'; end if;
  select * into c from conferences where id = p_conf;
  if c.id is null then raise exception 'conference not found'; end if;
  if c.status in ('cancelled', 'rescheduled') then raise exception 'conference is %', c.status; end if;
  if c.conference_date > app_today() and p_status not in ('exempt', 'absent_excused') then
    raise exception 'attendance can be recorded on or after the conference date'; end if;
  if num_nonnulls(p_resident, p_consultant) <> 1 then raise exception 'choose one resident or consultant'; end if;
  select * into snap from participant_snapshot(p_resident, p_consultant);
  if p_resident is not null then
    select id into att from conference_attendance where conference_id = p_conf and resident_id = p_resident;
  else
    select id into att from conference_attendance where conference_id = p_conf and consultant_id = p_consultant;
  end if;
  if att is null then
    insert into conference_attendance(conference_id, resident_id, consultant_id, name_snapshot, expected, status)
      values (p_conf, p_resident, p_consultant, snap.name, false, 'unverified') returning id into att;
  end if;
  update conference_attendance set status = p_status, verified_by = auth.uid(), verified_at = now() where id = att;
  insert into validation_events(subject_table, subject_id, reviewer_id, action, to_status)
    values ('conference_attendance', att::text, auth.uid(), 'verify', p_status::text);
end $$;

-- A resident reports their own attendance (and an optional reflection); it waits for the Chief Resident.
create or replace function report_attendance(p_conf uuid, p_reflection text default null) returns void
language plpgsql security definer set search_path = public as $$
declare c conferences; me uuid := current_resident_id(); att conference_attendance; snap record;
begin
  if me is null then raise exception 'only residents report their attendance' using errcode = '42501'; end if;
  select * into c from conferences where id = p_conf;
  if c.id is null or c.status in ('cancelled', 'rescheduled') then raise exception 'conference is not open for attendance'; end if;
  if c.conference_date > app_today() then raise exception 'attendance can be reported on or after the conference date'; end if;
  select * into att from conference_attendance where conference_id = p_conf and resident_id = me;
  if att.id is null then
    select * into snap from participant_snapshot(me, null);
    insert into conference_attendance(conference_id, resident_id, name_snapshot, expected, status, reflection)
      values (p_conf, me, snap.name, false, 'unverified', nullif(btrim(coalesce(p_reflection, '')), ''));
  else
    if att.verified_at is not null and att.status <> 'unverified' then
      update conference_attendance set reflection = nullif(btrim(coalesce(p_reflection, '')), '') where id = att.id;
    else
      update conference_attendance set status = 'unverified', reflection = nullif(btrim(coalesce(p_reflection, '')), '')
       where id = att.id;
    end if;
  end if;
end $$;

-- residents may no longer change "expected" directly (exemptions go through set_attendance)
revoke update (expected, reflection) on conference_attendance from authenticated;

-- ───────────────────────────── case links and files ─────────────────────────────
create policy ccl_delete on conference_case_links for delete to authenticated using (
  exists (select 1 from resident_encounters e where e.id = encounter_id and e.resident_id = current_resident_id()));

drop policy conf_attach_read on conference_attachments;
create policy conf_attach_read on conference_attachments for select to authenticated using (
  uploaded_by = auth.uid() or can_work_on_conference(conference_id));
drop policy conf_attach_insert on conference_attachments;
create policy conf_attach_insert on conference_attachments for insert to authenticated with check (
  uploaded_by = auth.uid() and can_work_on_conference(conference_id)
  and split_part(storage_path, '/', 1) = conference_id::text);

-- private bucket: no public URL works; downloads use short-lived signed links issued after the same check
-- (older local Storage schemas lack the limit columns until Storage's own migrations run; the hosted one has them)
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets'
               and column_name = 'allowed_mime_types') then
    insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
    values ('conference-files', 'conference-files', false, 20971520, array[
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'image/png', 'image/jpeg'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
  else
    insert into storage.buckets(id, name) values ('conference-files', 'conference-files') on conflict (id) do nothing;
  end if;
end $$;

create policy conference_files_read on storage.objects for select to authenticated using (
  bucket_id = 'conference-files' and can_work_on_conference(try_uuid(split_part(name, '/', 1))));
create policy conference_files_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'conference-files' and can_work_on_conference(try_uuid(split_part(name, '/', 1))));

-- ───────────────────────────── list views ─────────────────────────────
-- the caller's own conference record: duties and attendance (acceptance test 14)
create or replace function my_conference_record()
returns table (conference_id uuid, conference_code text, title text, conference_date date, type text, status text,
               roles text[], attendance text, expected boolean)
language sql stable security invoker set search_path = public as $$
  select c.id, c.conference_code, c.title, c.conference_date, t.name, c.status::text,
         array(select r.label from conference_participants cp join conference_participant_roles r on r.id = cp.role_id
                where cp.conference_id = c.id and cp.resident_id = current_resident_id() order by r.id),
         a.status::text, coalesce(a.expected, false)
    from conferences c
    join conference_types t on t.id = c.type_id
    left join conference_attendance a on a.conference_id = c.id and a.resident_id = current_resident_id()
   where current_resident_id() is not null
     and (a.id is not null or exists (select 1 from conference_participants cp
                                       where cp.conference_id = c.id and cp.resident_id = current_resident_id()))
   order by c.conference_date desc
$$;

-- ───────────────────────────── grants ─────────────────────────────
revoke execute on function try_uuid(text), can_work_on_conference(uuid), participant_snapshot(uuid, uuid),
  add_conference_participant(uuid, jsonb), create_conference(jsonb), set_attendance(uuid, uuid, uuid, attendance_status),
  report_attendance(uuid, text), my_conference_record() from public, anon;
grant execute on function try_uuid(text), can_work_on_conference(uuid), add_conference_participant(uuid, jsonb),
  create_conference(jsonb), set_attendance(uuid, uuid, uuid, attendance_status), report_attendance(uuid, text),
  my_conference_record() to authenticated;
