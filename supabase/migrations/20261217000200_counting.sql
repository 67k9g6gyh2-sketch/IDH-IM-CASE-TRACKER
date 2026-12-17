-- Counting engine. All official totals come from these definitions; reports and dashboards call them.
--
-- Rules (spec §9–10, §31; proposals marked * await institutional approval):
--   1. The counting unit is the target group (one printed row / shared cell), never the member item.
--   2. Encounter channel: a resident earns at most ONE count per group per counting unit, however many
--      member items of that group the encounter links. *Counting unit = distinct clinical episode
--      (policy 'follow_up_counting' = 'distinct_episode'); 'each_encounter' counts follow-ups separately.
--   3. Only components with status 'verified' inside an encounter that is not draft/rejected/archived count.
--   4. Procedure channel: verified logs whose verified participation meets the section minimum*.
--   5. Interpretation channel: verified entries where the resident interpreted AND correlated clinically*.
--   6. Conference links never add clinical exposure (they are not read here at all).
--   7. Completion per numeric group = min(verified / minimum, 1). Overall = mean over numeric groups.
--      N/A and blank-in-source groups are excluded from every percentage.

create or replace function policy_text(p_key text, p_default text) returns text
language sql stable as $$
  select coalesce((select value #>> '{}' from institutional_policies where key = p_key), p_default)
$$;

create or replace function participation_rank(p participation_level) returns int
language sql immutable as $$
  select array_position(enum_range(null::participation_level), p)
$$;

-- one row per verified, credit-earning activity, already mapped to its target group
create or replace view v_verified_credit with (security_invoker = true) as
  -- encounter channel
  select e.resident_id, g.id as group_id,
         case when policy_text('follow_up_counting','distinct_episode') = 'each_encounter'
              then e.id::text else e.episode_id::text end as credit_unit,
         e.encounter_date as activity_date, e.year_level_at_encounter as year_level, 'encounter'::logging_channel as channel
  from encounter_competency_links l
  join resident_encounters e on e.id = l.encounter_id
  join competency_items i on i.id = l.item_id
  join competency_target_groups g on g.id = i.group_id
  where l.status = 'verified'
    and e.status in ('verified','partially_verified','amended_reverified')
    and e.archived_at is null
  union all
  -- procedure channel
  select p.resident_id, g.id, p.id::text, p.performed_on,
         coalesce(e.year_level_at_encounter, ylh.year_level), 'procedure'
  from procedure_logs p
  join competency_items i on i.id = p.item_id
  join competency_target_groups g on g.id = i.group_id
  join competency_tables t on t.id = g.table_id
  left join qualifying_participation q on q.section_id = t.section_id
  left join resident_encounters e on e.id = p.encounter_id
  left join year_level_history ylh on ylh.resident_id = p.resident_id
       and p.performed_on >= ylh.start_date and (ylh.end_date is null or p.performed_on <= ylh.end_date)
  where p.status = 'verified'
    and participation_rank(coalesce(p.verified_participation, p.participation))
        >= participation_rank(coalesce(q.min_level, 'performed_direct'))
  union all
  -- interpretation channel
  select d.resident_id, g.id, d.id::text, d.performed_on,
         coalesce(e.year_level_at_encounter, ylh.year_level), 'interpretation'
  from diagnostic_interpretations d
  join competency_items i on i.id = d.item_id
  join competency_target_groups g on g.id = i.group_id
  left join resident_encounters e on e.id = d.encounter_id
  left join year_level_history ylh on ylh.resident_id = d.resident_id
       and d.performed_on >= ylh.start_date and (ylh.end_date is null or d.performed_on <= ylh.end_date)
  where d.status = 'verified' and d.interpreted and d.correlated_clinically;

-- claims not yet verified (shown as "logged / pending", never in official totals)
create or replace view v_pending_claims with (security_invoker = true) as
  select e.resident_id, i.group_id, count(distinct e.episode_id) as pending_units
  from encounter_competency_links l
  join resident_encounters e on e.id = l.encounter_id
  join competency_items i on i.id = l.item_id
  where l.status = 'claimed' and e.archived_at is null and e.status not in ('rejected')
  group by 1, 2;

-- per resident × group progress
create or replace function resident_group_progress(p_resident uuid, p_version uuid)
returns table (group_id uuid, group_code text, domain text, section_code text, category text,
               source_text text, target_kind target_kind, recommended_minimum int,
               verified_count bigint, pending_count bigint, remaining int, completion numeric,
               status_band text, last_verified date, yl1 bigint, yl2 bigint, yl3 bigint)
language sql stable security invoker as $$
  with credit as (
    select c.group_id, count(distinct c.credit_unit) as n, max(c.activity_date) as last_date,
           count(distinct c.credit_unit) filter (where c.year_level = 1) as y1,
           count(distinct c.credit_unit) filter (where c.year_level = 2) as y2,
           count(distinct c.credit_unit) filter (where c.year_level = 3) as y3
    from v_verified_credit c where c.resident_id = p_resident group by c.group_id)
  select g.id, g.code, s2.name, s.code, g.category, g.source_text, g.target_kind, g.recommended_minimum,
         coalesce(c.n, 0), coalesce(pc.pending_units, 0),
         case when g.target_kind = 'numeric' then greatest(g.recommended_minimum - coalesce(c.n, 0), 0)::int end,
         case when g.target_kind = 'numeric'
              then round(least(coalesce(c.n, 0)::numeric / g.recommended_minimum, 1) * 100, 1) end,
         case when g.target_kind <> 'numeric' then 'gray'
              when coalesce(c.n,0) >= g.recommended_minimum then 'green'
              when coalesce(c.n,0)::numeric / g.recommended_minimum >= 0.75 then 'blue'
              when coalesce(c.n,0)::numeric / g.recommended_minimum >= 0.50 then 'yellow'
              when coalesce(c.n,0)::numeric / g.recommended_minimum >= 0.25 then 'orange'
              else 'red' end,
         c.last_date, coalesce(c.y1,0), coalesce(c.y2,0), coalesce(c.y3,0)
  from competency_target_groups g
  join competency_tables t on t.id = g.table_id
  join competency_sections s on s.id = t.section_id
  join competency_domains d on d.id = s.domain_id
  join subspecialties s2 on s2.id = d.subspecialty_id
  left join credit c on c.group_id = g.id
  left join v_pending_claims pc on pc.group_id = g.id and pc.resident_id = p_resident
  where g.version_id = p_version
$$;

-- headline metrics, each labelled separately (no composite "competence" score is produced)
create or replace function resident_summary(p_resident uuid, p_version uuid)
returns table (numeric_targets int, targets_met int, numerical_exposure_completion numeric,
               qualitative_targets int, pending_components bigint)
language sql stable security invoker as $$
  select count(*) filter (where target_kind = 'numeric')::int,
         count(*) filter (where target_kind = 'numeric' and verified_count >= recommended_minimum)::int,
         round(avg(least(verified_count::numeric / recommended_minimum, 1) * 100) filter (where target_kind = 'numeric'), 1),
         count(*) filter (where target_kind <> 'numeric')::int,
         sum(pending_count)
  from resident_group_progress(p_resident, p_version)
$$;

-- duplicate warnings: same resident, same reference code, encounter dates within 1 day
create or replace function flag_possible_duplicates(p_encounter uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into possible_duplicates(resident_id, encounter_a, encounter_b, reason)
  select e.resident_id, least(e.id, o.id), greatest(e.id, o.id),
         'same reference code; dates ' || o.encounter_date || ' and ' || e.encounter_date
  from resident_encounters e
  join resident_encounters o on o.resident_id = e.resident_id and o.id <> e.id
       and o.episode_id = e.episode_id and abs(o.encounter_date - e.encounter_date) <= 1
       and o.archived_at is null
  where e.id = p_encounter
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- conference participation (academic portfolio). Attendance % uses only conferences the resident was
-- expected to attend; cancelled/rescheduled conferences, approved absences and exemptions leave the denominator.
create or replace function resident_conference_summary(p_resident uuid, p_from date default null, p_to date default null)
returns table (expected_conferences bigint, attended bigint, excused_or_exempt bigint, unverified bigint,
               attendance_pct numeric, presentations bigint, moderated bigint, other_roles bigint)
language sql stable security invoker as $$
  with att as (
    select a.status, a.expected, c.status as cstatus from conference_attendance a
    join conferences c on c.id = a.conference_id
    where a.resident_id = p_resident
      and (p_from is null or c.conference_date >= p_from) and (p_to is null or c.conference_date <= p_to)),
  roles as (
    select r.code from conference_participants cp
    join conference_participant_roles r on r.id = cp.role_id
    join conferences c on c.id = cp.conference_id
    where cp.resident_id = p_resident and c.status in ('approved','archived')
      and (p_from is null or c.conference_date >= p_from) and (p_to is null or c.conference_date <= p_to))
  select count(*) filter (where expected and cstatus not in ('cancelled','rescheduled') and status not in ('absent_excused','exempt')),
         count(*) filter (where status = 'present' and cstatus in ('approved','archived')),
         count(*) filter (where status in ('absent_excused','exempt')),
         count(*) filter (where status in ('unverified','expected') and cstatus not in ('cancelled','rescheduled')),
         round(100.0 * count(*) filter (where expected and status = 'present' and cstatus in ('approved','archived'))
               / nullif(count(*) filter (where expected and cstatus not in ('cancelled','rescheduled')
                                         and status not in ('absent_excused','exempt')), 0), 1),
         (select count(*) from roles where code in ('primary_presenter','co_presenter')),
         (select count(*) from roles where code = 'moderator'),
         (select count(*) from roles where code not in ('primary_presenter','co_presenter','moderator'))
  from att
$$;
