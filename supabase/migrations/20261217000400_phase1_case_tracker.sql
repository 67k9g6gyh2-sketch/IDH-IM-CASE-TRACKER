-- Phase 1: clinical case tracker — atomic case logging, shared episodes, search, suggestions, dashboard data.

-- ───────────────────────────── accounts ─────────────────────────────
-- Every Supabase sign-up or invite gets a profile row (name comes from invite metadata).
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, full_name, email)
  values (new.id, coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), split_part(new.email, '@', 1)), new.email)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- The version residents log against: the active Annex A, or (before activation) the one under verification.
create or replace function current_curriculum_version() returns uuid
language sql stable as $$
  select id from curriculum_versions
  where origin = 'annex_a' and status in ('active', 'under_verification')
  order by (status = 'active') desc, created_at desc limit 1
$$;

-- who am I: one call for the app shell
create or replace function my_context() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'user_id', p.id, 'full_name', p.full_name, 'email', p.email, 'is_active', p.is_active,
    'roles', coalesce((select jsonb_agg(distinct ur.role) from user_roles ur where ur.user_id = p.id
                       and ur.valid_from <= current_date and (ur.valid_to is null or ur.valid_to >= current_date)), '[]'::jsonb),
    'resident', (select jsonb_build_object('id', r.id, 'year_level', r.current_year_level, 'cohort', c.name,
                   'training_start', r.training_start, 'status', r.status,
                   'rotation', (select jsonb_build_object('id', ro.id, 'service', ro.service_name, 'start', ro.start_date, 'end', ro.end_date)
                                from rotations ro where ro.resident_id = r.id and current_date between ro.start_date and ro.end_date
                                order by ro.start_date desc limit 1))
                 from residents r join training_cohorts c on c.id = r.cohort_id where r.user_id = p.id),
    'consultant', (select jsonb_build_object('id', co.id, 'full_name', co.full_name) from consultants co where co.user_id = p.id),
    'curriculum', (select jsonb_build_object('id', v.id, 'code', v.code, 'status', v.status)
                   from curriculum_versions v where v.id = current_curriculum_version()))
  from profiles p where p.id = auth.uid()
$$;

-- ───────────────────────────── curriculum helpers ─────────────────────────────
create or replace function norm_label(t text) returns text
language sql immutable as $$
  select btrim(regexp_replace(regexp_replace(lower(coalesce(t, '')), '\([^)]*\)', ' ', 'g'), '[^a-z0-9]+', ' ', 'g'))
$$;

alter table diagnosis_terms add column if not exists context text;
alter table diagnosis_terms add column if not exists source text not null default 'catalog'
  check (source in ('catalog', 'institutional'));

-- Diagnosis vocabulary derived from the catalog (disease and emergency items), mapped to every catalog item
-- with the same name. Deterministic, no AI; mappings stay unapproved until the Training Officer signs off.
create or replace function rebuild_catalog_diagnosis_terms(p_version uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with items as (
    select i.id, i.name, norm_label(i.name) as k, coalesce(g.category, t.label, s.printed_title) as ctx
    from competency_items i
    join competency_target_groups g on g.id = i.group_id
    join competency_tables t on t.id = g.table_id
    join competency_sections s on s.id = t.section_id
    where g.version_id = p_version and t.kind in ('disease', 'emergency') and norm_label(i.name) <> ''),
  per_key as (
    select k, min(name) as label, case when count(distinct ctx) = 1 then min(ctx) end as ctx from items group by k)
  insert into diagnosis_terms(label, context, source)
  select label, ctx, 'catalog' from per_key
  on conflict (label) do update set context = excluded.context;

  insert into competency_mappings(diagnosis_term_id, item_id)
  select d.id, i.id
  from diagnosis_terms d
  join competency_items i on norm_label(i.name) = norm_label(d.label)
  join competency_target_groups g on g.id = i.group_id
  join competency_tables t on t.id = g.table_id
  where g.version_id = p_version and t.kind in ('disease', 'emergency') and d.source = 'catalog'
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
select rebuild_catalog_diagnosis_terms(current_curriculum_version()) where current_curriculum_version() is not null;

-- Catalog search for the pickers. Every word typed must appear in the item name, its category, its printed
-- row text or its aliases ("tuberculosis pulmonary" finds the ID item printed as "Pulmonary").
create or replace function search_catalog(p_query text, p_channel logging_channel default null, p_limit int default 25)
returns table (item_id uuid, item_code text, item_name text, group_code text, group_text text, category text,
               domain text, table_kind section_kind, channel logging_channel, target_kind target_kind,
               recommended_minimum int, matched_alias text)
language sql stable as $$
  with q as (select lower(btrim(coalesce(p_query, ''))) as s,
                    array_remove(string_to_array(lower(btrim(coalesce(p_query, ''))), ' '), '') as toks),
  cand as (
    select i.id, i.code, i.name, g.code as gcode, g.source_text, g.category, sp.name as domain, t.kind, t.channel,
           g.target_kind, g.recommended_minimum,
           lower(i.name || ' ' || coalesce(g.category, '') || ' ' || g.source_text || ' ' ||
                 coalesce((select string_agg(a.alias, ' ') from competency_aliases a where a.item_id = i.id), '')) as hay
    from competency_items i
    join competency_target_groups g on g.id = i.group_id and g.version_id = current_curriculum_version()
    join competency_tables t on t.id = g.table_id
    join competency_sections s on s.id = t.section_id
    join competency_domains d on d.id = s.domain_id
    join subspecialties sp on sp.id = d.subspecialty_id
    where i.is_active and (p_channel is null or t.channel = p_channel))
  select c.id, c.code, c.name, c.gcode, c.source_text, c.category, c.domain, c.kind, c.channel, c.target_kind,
         c.recommended_minimum,
         (select min(a.alias) from competency_aliases a where a.item_id = c.id and lower(a.alias) like '%' || (select s from q) || '%')
  from cand c
  where length((select s from q)) >= 2
    and not exists (select 1 from unnest((select toks from q)) tok where c.hay not like '%' || tok || '%')
  order by (lower(c.name) like (select s from q) || '%') desc, (lower(c.name) like '%' || (select s from q) || '%') desc,
           length(c.name), c.name
  limit greatest(1, least(p_limit, 50))
$$;

-- Diagnosis search over the vocabulary, its context and the names/aliases of mapped items ("CAP", "GERD").
create or replace function search_diagnoses(p_query text, p_limit int default 15)
returns table (term_id uuid, label text, context text, mapped_items int)
language sql stable as $$
  with q as (select lower(btrim(coalesce(p_query, ''))) as s,
                    array_remove(string_to_array(lower(btrim(coalesce(p_query, ''))), ' '), '') as toks),
  cand as (
    select d.id, d.label, d.context,
           (select count(*)::int from competency_mappings m where m.diagnosis_term_id = d.id and m.is_active) as n,
           lower(d.label || ' ' || coalesce(d.context, '') || ' ' || coalesce((
             select string_agg(coalesce(a.alias, '') , ' ')
             from competency_mappings m join competency_aliases a on a.item_id = m.item_id
             where m.diagnosis_term_id = d.id and m.is_active), '')) as hay
    from diagnosis_terms d where d.is_active)
  select c.id, c.label, c.context, c.n from cand c
  where length((select s from q)) >= 2
    and not exists (select 1 from unnest((select toks from q)) tok where c.hay not like '%' || tok || '%')
  order by (lower(c.label) like (select s from q) || '%') desc, (lower(c.label) like '%' || (select s from q) || '%') desc,
           length(c.label), c.label
  limit greatest(1, least(p_limit, 50))
$$;

-- Suggestions for the chosen diagnoses. Shown unticked; the resident confirms what actually happened.
create or replace function suggest_items(p_term_ids uuid[])
returns table (item_id uuid, item_code text, item_name text, group_code text, group_text text, domain text,
               table_kind section_kind, recommended_minimum int, approved boolean, from_term uuid)
language sql stable as $$
  select distinct on (i.id) i.id, i.code, i.name, g.code, g.source_text, sp.name, t.kind, g.recommended_minimum,
         m.approved_at is not null, m.diagnosis_term_id
  from competency_mappings m
  join competency_items i on i.id = m.item_id and i.is_active
  join competency_target_groups g on g.id = i.group_id and g.version_id = current_curriculum_version()
  join competency_tables t on t.id = g.table_id and t.channel = 'encounter'
  join competency_sections s on s.id = t.section_id
  join competency_domains d on d.id = s.domain_id
  join subspecialties sp on sp.id = d.subspecialty_id
  where m.is_active and m.diagnosis_term_id = any(p_term_ids)
  order by i.id
$$;

-- The resident's own frequent and recent diagnoses, for one-tap selection.
create or replace function my_frequent_diagnoses(p_limit int default 8)
returns table (term_id uuid, label text, context text, uses bigint, last_used date)
language sql stable as $$
  select d.id, d.label, d.context, count(*), max(e.encounter_date)
  from encounter_diagnoses x
  join resident_encounters e on e.id = x.encounter_id and e.resident_id = current_resident_id() and e.archived_at is null
  join diagnosis_terms d on d.id = x.diagnosis_term_id
  group by d.id, d.label, d.context
  order by max(e.encounter_date) desc, count(*) desc
  limit greatest(1, least(p_limit, 20))
$$;

-- ───────────────────────────── case logging ─────────────────────────────
-- "Today" in the hospital's time zone (the database itself runs on UTC).
create or replace function app_today() returns date
language sql stable as $$
  select (now() at time zone coalesce((select value #>> '{}' from system_settings where key = 'app_timezone'), 'Asia/Manila'))::date
$$;

-- Year level on a given date (history first, then the current level).
create or replace function resident_year_level_on(p_resident uuid, p_date date) returns smallint
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select year_level from year_level_history where resident_id = p_resident and start_date <= p_date
       and (end_date is null or end_date >= p_date) order by start_date desc limit 1),
    (select current_year_level from residents where id = p_resident))
$$;

-- Replace the diagnoses and claimed items of an editable encounter from a JSON payload.
create or replace function _apply_encounter_details(p_encounter uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid; bad int; part participation_level;
begin
  select curriculum_version_id into v from resident_encounters where id = p_encounter;
  delete from encounter_diagnoses where encounter_id = p_encounter;
  insert into encounter_diagnoses(encounter_id, diagnosis_term_id, free_text, is_primary)
  select p_encounter, nullif(x->>'term_id', '')::uuid, nullif(btrim(x->>'free_text'), ''), coalesce((x->>'is_primary')::boolean, false)
  from jsonb_array_elements(coalesce(p->'diagnoses', '[]'::jsonb)) x
  where nullif(x->>'term_id', '') is not null or nullif(btrim(x->>'free_text'), '') is not null;

  select count(*) into bad from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) x
  where not exists (select 1 from competency_items i join competency_target_groups g on g.id = i.group_id
                    where i.id = (x->>'item_id')::uuid and g.version_id = v);
  if bad > 0 then raise exception 'an item does not belong to this curriculum version' using errcode = '22023'; end if;

  part := nullif(p->>'participation', '')::participation_level;
  -- remove unverified claims no longer selected; keep verified ones untouched
  delete from encounter_competency_links l where l.encounter_id = p_encounter and l.status in ('claimed', 'returned')
    and l.item_id not in (select (x->>'item_id')::uuid from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) x);
  insert into encounter_competency_links(encounter_id, item_id, claimed_participation, suggested_by_mapping)
  select p_encounter, (x->>'item_id')::uuid, coalesce(nullif(x->>'participation', '')::participation_level, part),
         coalesce((x->>'suggested')::boolean, false)
  from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) x
  on conflict (encounter_id, item_id) do update
    set claimed_participation = excluded.claimed_participation,
        status = case when encounter_competency_links.status = 'returned' then 'claimed' else encounter_competency_links.status end;
end $$;

-- One call creates (or re-uses) the episode, the encounter, its diagnoses and claims. Safe to retry:
-- the same client_request_id returns the encounter already created instead of a second copy.
create or replace function log_encounter(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare r uuid := current_resident_id(); v uuid := current_curriculum_version(); ep uuid; enc uuid;
        req uuid := (p->>'client_request_id')::uuid; code text := upper(btrim(p->>'reference_code'));
        d date := coalesce((p->>'encounter_date')::date, app_today());
begin
  if r is null then raise exception 'only residents can log cases' using errcode = '42501'; end if;
  if v is null then raise exception 'no curriculum version is available for logging'; end if;
  if req is null then raise exception 'client_request_id is required' using errcode = '22023'; end if;
  select id into enc from resident_encounters where resident_id = r and client_request_id = req;
  if enc is not null then return enc; end if;                         -- replayed request
  if d > app_today() then raise exception 'encounter date cannot be in the future' using errcode = '22023'; end if;
  if code is null or code !~ '^[A-Z0-9-]{4,32}$' then
    raise exception 'reference code must be 4–32 letters, digits or hyphens' using errcode = '22023'; end if;

  insert into clinical_episodes(reference_code, setting, start_date, created_by)
  values (code, (p->>'setting')::clinical_setting, d, auth.uid())
  on conflict (reference_code) do nothing returning id into ep;
  if ep is null then select id into ep from clinical_episodes where reference_code = code; end if;

  begin
    insert into resident_encounters(episode_id, resident_id, curriculum_version_id, encounter_date, year_level_at_encounter,
      rotation_id, setting, resident_role, supervising_consultant_id, age_group_id, sex, is_follow_up,
      chief_complaint, disposition, reflection, client_request_id)
    values (ep, r, v, d, resident_year_level_on(r, d),
      (select id from rotations where resident_id = r and d between start_date and end_date order by start_date desc limit 1),
      (p->>'setting')::clinical_setting, coalesce(nullif(btrim(p->>'resident_role'), ''), 'not stated'),
      nullif(p->>'supervising_consultant_id', '')::uuid, nullif(p->>'age_group_id', '')::smallint,
      coalesce(nullif(p->>'sex', ''), 'not_recorded')::patient_sex, coalesce((p->>'is_follow_up')::boolean, false),
      nullif(btrim(p->>'chief_complaint'), ''), nullif(btrim(p->>'disposition'), ''), nullif(btrim(p->>'reflection'), ''), req)
    returning id into enc;
  exception when unique_violation then                                -- two retries racing: return the winner
    select id into enc from resident_encounters where resident_id = r and client_request_id = req;
    return enc;
  end;
  perform _apply_encounter_details(enc, p);
  if coalesce((p->>'submit')::boolean, false) then perform submit_encounter(enc); end if;
  return enc;
end $$;

-- Edit a draft, returned or amendment-requested encounter (same payload shape as log_encounter).
create or replace function update_encounter(p_encounter uuid, p jsonb) returns entry_status
language plpgsql security definer set search_path = public as $$
declare e resident_encounters; d date;
begin
  select * into e from resident_encounters where id = p_encounter for update;
  if e.resident_id is distinct from current_resident_id() then raise exception 'not your encounter' using errcode = '42501'; end if;
  if e.status not in ('draft', 'returned', 'amendment_requested') then
    raise exception 'a % entry cannot be edited', e.status using errcode = '42501'; end if;
  d := coalesce((p->>'encounter_date')::date, e.encounter_date);
  if d > app_today() then raise exception 'encounter date cannot be in the future' using errcode = '22023'; end if;
  update resident_encounters set
    encounter_date = d, year_level_at_encounter = resident_year_level_on(e.resident_id, d),
    setting = coalesce((p->>'setting')::clinical_setting, setting),
    resident_role = coalesce(nullif(btrim(p->>'resident_role'), ''), resident_role),
    supervising_consultant_id = nullif(p->>'supervising_consultant_id', '')::uuid,
    age_group_id = nullif(p->>'age_group_id', '')::smallint,
    sex = coalesce(nullif(p->>'sex', ''), 'not_recorded')::patient_sex,
    is_follow_up = coalesce((p->>'is_follow_up')::boolean, false),
    chief_complaint = nullif(btrim(p->>'chief_complaint'), ''), disposition = nullif(btrim(p->>'disposition'), ''),
    reflection = nullif(btrim(p->>'reflection'), ''), updated_at = now()
  where id = p_encounter;
  perform _apply_encounter_details(p_encounter, p);
  if coalesce((p->>'submit')::boolean, false) then return submit_encounter(p_encounter); end if;
  return e.status;
end $$;

-- Drafts can be discarded by their owner; anything submitted is kept.
create or replace function delete_draft_encounter(p_encounter uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e resident_encounters;
begin
  select * into e from resident_encounters where id = p_encounter for update;
  if e.resident_id is distinct from current_resident_id() then raise exception 'not your encounter' using errcode = '42501'; end if;
  if e.status <> 'draft' or e.submitted_at is not null then raise exception 'only unsubmitted drafts can be deleted' using errcode = '42501'; end if;
  update procedure_logs set encounter_id = null where encounter_id = p_encounter and status = 'claimed';
  update diagnostic_interpretations set encounter_id = null where encounter_id = p_encounter and status = 'claimed';
  delete from resident_encounters where id = p_encounter;
end $$;

-- Flat view of the catalog for screens (one row per selectable item)
create or replace view v_item_catalog with (security_invoker = true) as
  select i.id as item_id, i.code as item_code, i.name as item_name, i.note, g.id as group_id, g.code as group_code,
         g.source_text as group_text, g.category, g.target_kind, g.recommended_minimum, g.version_id,
         t.kind as table_kind, t.label as table_label, t.channel, s.code as section_code, sp.code as domain_code,
         sp.name as domain, d.ordinal as domain_ordinal
  from competency_items i
  join competency_target_groups g on g.id = i.group_id
  join competency_tables t on t.id = g.table_id
  join competency_sections s on s.id = t.section_id
  join competency_domains d on d.id = s.domain_id
  join subspecialties sp on sp.id = d.subspecialty_id;
grant select on v_item_catalog to authenticated;

-- ───────────────────────────── dashboard data ─────────────────────────────
create or replace function resident_domain_progress(p_resident uuid, p_version uuid)
returns table (domain_code text, domain text, ordinal smallint, numeric_targets int, targets_met int,
               completion numeric, verified_units bigint, pending_units bigint)
language sql stable security invoker as $$
  select sp.code, sp.name, d.ordinal,
         count(*) filter (where x.target_kind = 'numeric')::int,
         count(*) filter (where x.target_kind = 'numeric' and x.verified_count >= x.recommended_minimum)::int,
         round(avg(least(x.verified_count::numeric / x.recommended_minimum, 1) * 100) filter (where x.target_kind = 'numeric'), 1),
         sum(x.verified_count), sum(x.pending_count)
  from resident_group_progress(p_resident, p_version) x
  join competency_target_groups g on g.id = x.group_id
  join competency_tables t on t.id = g.table_id
  join competency_sections s on s.id = t.section_id
  join competency_domains d on d.id = s.domain_id
  join subspecialties sp on sp.id = d.subspecialty_id
  group by sp.code, sp.name, d.ordinal
  order by d.ordinal
$$;

-- Counts for the resident dashboard (RLS applies: a resident only ever sees their own rows).
create or replace function resident_dashboard(p_resident uuid default null) returns jsonb
language sql stable security invoker as $$
  with r as (select coalesce(p_resident, current_resident_id()) as id),
  enc as (select * from resident_encounters where resident_id = (select id from r) and archived_at is null)
  select jsonb_build_object(
    'encounters_total', (select count(*) from enc where status <> 'draft'),
    'encounters_verified', (select count(*) from enc where status in ('verified', 'partially_verified', 'amended_reverified')),
    'encounters_pending', (select count(*) from enc where status in ('submitted', 'pending_review')),
    'encounters_returned', (select count(*) from enc where status in ('returned', 'amendment_requested')),
    'drafts', (select count(*) from enc where status = 'draft'),
    'procedures_verified', (select count(*) from procedure_logs where resident_id = (select id from r) and status = 'verified'),
    'procedures_pending', (select count(*) from procedure_logs where resident_id = (select id from r) and status = 'claimed'),
    'procedures_performed', (select count(*) from procedure_logs where resident_id = (select id from r) and status = 'verified'
                               and coalesce(verified_participation, participation) in ('performed_direct', 'performed_indirect', 'independent')),
    'readings_verified', (select count(*) from diagnostic_interpretations where resident_id = (select id from r) and status = 'verified'),
    'readings_pending', (select count(*) from diagnostic_interpretations where resident_id = (select id from r) and status = 'claimed'),
    'recent', coalesce((select jsonb_agg(u.x order by u.x->>'at' desc) from (
        select x from (
          select jsonb_build_object('kind', 'case', 'id', e.id, 'at', e.created_at, 'date', e.encounter_date, 'status', e.status,
                                    'label', coalesce((select coalesce(dt.label, ed.free_text) from encounter_diagnoses ed
                                      left join diagnosis_terms dt on dt.id = ed.diagnosis_term_id
                                      where ed.encounter_id = e.id order by ed.is_primary desc limit 1), 'Case ' || ce.reference_code)) as x
          from enc e join clinical_episodes ce on ce.id = e.episode_id
          union all
          select jsonb_build_object('kind', 'procedure', 'id', pl.id, 'at', pl.created_at, 'date', pl.performed_on, 'status', pl.status, 'label', i.name)
          from procedure_logs pl join competency_items i on i.id = pl.item_id where pl.resident_id = (select id from r)
          union all
          select jsonb_build_object('kind', 'reading', 'id', di.id, 'at', di.created_at, 'date', di.performed_on, 'status', di.status, 'label', i.name)
          from diagnostic_interpretations di join competency_items i on i.id = di.item_id where di.resident_id = (select id from r)
        ) a order by a.x->>'at' desc limit 8) u), '[]'::jsonb),
    'feedback', coalesce((select jsonb_agg(f order by f->>'at' desc) from (
        select jsonb_build_object('at', ve.created_at, 'action', ve.action, 'feedback', ve.feedback, 'subject', ve.subject_table,
                                  'subject_id', ve.subject_id, 'reviewer', pr.full_name) f
        from validation_events ve join profiles pr on pr.id = ve.reviewer_id
        where ve.feedback is not null and ve.reviewer_id <> auth.uid()
        order by ve.created_at desc limit 5) s), '[]'::jsonb))
$$;

grant execute on function app_today, my_context, current_curriculum_version, norm_label, search_catalog, search_diagnoses, suggest_items,
  my_frequent_diagnoses, log_encounter, update_encounter, delete_draft_encounter, resident_domain_progress,
  resident_dashboard, resident_year_level_on to authenticated;
revoke all on function rebuild_catalog_diagnosis_terms, _apply_encounter_details from public, authenticated;

-- procedure / interpretation links to a draft that gets deleted are released, not lost
alter table procedure_logs drop constraint if exists procedure_logs_encounter_id_fkey,
  add constraint procedure_logs_encounter_id_fkey foreign key (encounter_id) references resident_encounters(id) on delete set null;
alter table diagnostic_interpretations drop constraint if exists diagnostic_interpretations_encounter_id_fkey,
  add constraint diagnostic_interpretations_encounter_id_fkey foreign key (encounter_id) references resident_encounters(id) on delete set null;

-- proposed lists for case entry (to be approved, decision D7)
insert into system_settings(key, value) values
 ('app_timezone', '"Asia/Manila"'),
 ('resident_roles', '["Admitting resident","Ward resident on service","ER resident","ICU resident","Outpatient clinic resident","Referral / consulting resident","Other"]')
on conflict (key) do nothing;

-- Supabase grants new objects to the signed-out (anon) role by default. Signed-out visitors get nothing here.
revoke execute on all functions in schema public from anon;
revoke all on v_item_catalog, v_verified_credit, v_pending_claims from anon;
alter default privileges in schema public revoke execute on functions from anon;
alter default privileges in schema public revoke all on tables from anon;
