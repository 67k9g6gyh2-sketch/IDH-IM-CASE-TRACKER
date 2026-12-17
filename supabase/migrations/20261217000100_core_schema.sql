-- IDH IM Case Tracker — Phase 0 core schema (PostgreSQL 15+/Supabase)
-- Design rules:
--   * No patient identifiers. Episodes carry an institution-issued, non-identifying reference code.
--   * Curriculum is versioned; every clinical record points at the version it was logged against.
--   * Numerical exposure counts come only from VERIFIED components (see 0002_counting.sql).
--   * Status columns are changed only through SECURITY DEFINER functions (see 0003_security.sql).

create extension if not exists pgcrypto;

-- ───────────────────────────── enums ─────────────────────────────
create type app_role as enum ('resident','consultant','chief_resident','training_officer',
  'assistant_training_officer','chairman','system_admin');
create type curriculum_status as enum ('draft','under_verification','active','superseded');
create type competency_origin as enum ('annex_a','institutional');
create type section_kind as enum ('sign_symptom','disease','emergency','diagnostic_test','procedure',
  'intervention','preventive','supportive_care','transfusion_topic','rrt_option');
create type logging_channel as enum ('encounter','interpretation','procedure');
create type target_kind as enum ('numeric','not_applicable','blank_in_source','pending_institutional');
create type source_check_status as enum ('unverified','verified','disputed');
create type entry_status as enum ('draft','submitted','pending_review','partially_verified','verified',
  'returned','rejected','amendment_requested','amended_reverified');
create type component_status as enum ('claimed','verified','returned','rejected','withdrawn');
create type participation_level as enum ('observed','assisted','performed_direct','performed_indirect','independent');
create type clinical_setting as enum ('emergency_room','ward','medical_icu','surgical_icu','outpatient',
  'service_ward','subspecialty_rotation','interdepartmental_referral','community_medicine','other');
create type patient_sex as enum ('female','male','not_recorded');
create type conference_status as enum ('scheduled','draft_documentation','submitted','under_review',
  'approved','archived','rescheduled','cancelled','returned');
create type assignment_status as enum ('assigned','confirmed','declined','replaced');
create type attendance_status as enum ('expected','present','absent_excused','absent_unexcused','exempt','unverified');
create type duplicate_review_status as enum ('open','confirmed_duplicate','not_duplicate');

-- ───────────────────────────── identity & training ─────────────────────────────
create table subspecialties (
  id smallserial primary key,
  code text not null unique,            -- CARD, NUTR … (Annex A domains) or institutional codes
  name text not null unique
);

create table profiles (                 -- 1:1 with auth.users
  id uuid primary key references auth.users(id) on delete restrict,
  full_name text not null,
  email text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  deactivated_at timestamptz
);

create table user_roles (
  id bigserial primary key,
  user_id uuid not null references profiles(id),
  role app_role not null,
  valid_from date not null default current_date,
  valid_to date,
  granted_by uuid references profiles(id),
  check (valid_to is null or valid_to >= valid_from)
);
create unique index user_roles_one_open on user_roles(user_id, role) where valid_to is null;

create table training_cohorts (
  id smallserial primary key,
  name text not null unique,            -- e.g. "Batch 2026"
  start_year smallint not null
);

create table residents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references profiles(id),
  cohort_id smallint not null references training_cohorts(id),
  current_year_level smallint not null check (current_year_level between 1 and 3),
  training_start date not null,
  status text not null default 'active' check (status in ('active','on_leave','graduated','separated'))
);

create table year_level_history (
  id bigserial primary key,
  resident_id uuid not null references residents(id),
  year_level smallint not null check (year_level between 1 and 3),
  start_date date not null,
  end_date date,
  recorded_by uuid references profiles(id),
  unique (resident_id, year_level),
  check (end_date is null or end_date >= start_date)
);

create table consultants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references profiles(id),     -- null for consultants without an account
  full_name text not null,
  subspecialty_id smallint references subspecialties(id),
  departmental_role text,
  is_active boolean not null default true
);

create table external_participants (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  affiliation text
);

create table rotations (
  id bigserial primary key,
  resident_id uuid not null references residents(id),
  service_name text not null,
  subspecialty_id smallint references subspecialties(id),
  start_date date not null,
  end_date date not null,
  check (end_date >= start_date)
);

-- ───────────────────────────── curriculum ─────────────────────────────
create table curriculum_versions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                       -- PCP-ANNEX-A-2026, IDH-IM-SUPPLEMENT-2027 …
  title text not null,
  origin competency_origin not null,
  publisher text,
  source_file_name text,
  source_file_sha256 text,
  status curriculum_status not null default 'draft',
  supersedes_id uuid references curriculum_versions(id),
  activated_by uuid references profiles(id),
  activated_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'active') = (activated_at is not null) or status = 'superseded')
);
-- at most one active Annex A version at a time (institutional supplements may run alongside)
create unique index one_active_annex_version on curriculum_versions(origin) where status = 'active' and origin = 'annex_a';

create table competency_domains (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references curriculum_versions(id),
  subspecialty_id smallint not null references subspecialties(id),
  ordinal smallint not null,
  printed_name text not null,
  source_page smallint,
  unique (version_id, subspecialty_id)
);

create table competency_sections (
  id uuid primary key default gen_random_uuid(),
  domain_id uuid not null references competency_domains(id),
  code text not null,                              -- CARD.II
  roman text not null,
  printed_title text,                              -- null where the source prints none (Oncology III)
  kind section_kind not null,
  source_page smallint not null,
  statements_label text,
  none_listed boolean not null default false,      -- e.g. Immunology IV "NONE"
  unique (domain_id, roman)
);

create table terminal_competencies (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references competency_sections(id),
  ordinal smallint not null,                       -- display order
  printed_number smallint,                         -- as printed (Geriatrics/ID print 4–6)
  text text not null,
  yl_designation text,                             -- verbatim, e.g. "YL II, III"
  yl_levels smallint[],                            -- parsed; null when none printed
  unique (section_id, ordinal)
);

create table competency_tables (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references competency_sections(id),
  ordinal smallint not null,
  label text,                                      -- "Emergency Conditions in Cardiology"
  kind section_kind not null,
  channel logging_channel not null,
  source_page smallint not null,
  unique (section_id, ordinal)
);

-- The counting unit: one printed row (or one shared cell) with one recommended minimum.
create table competency_target_groups (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references curriculum_versions(id),
  table_id uuid not null references competency_tables(id),
  code text not null,                              -- CARD.II.06
  ordinal smallint not null,
  category text,
  category_inferred boolean not null default false,
  source_text text not null,                       -- verbatim cell text (wrap-joined)
  examples text,
  target_kind target_kind not null,
  recommended_minimum integer check (recommended_minimum > 0),
  source_pages smallint[] not null,
  source_row_ref text,
  members_derived boolean not null default false,
  origin competency_origin not null default 'annex_a',
  source_check source_check_status not null default 'unverified',
  source_checked_by uuid references profiles(id),
  source_checked_at timestamptz,
  reviewer_note text,
  unique (version_id, code),
  check ((target_kind = 'numeric') = (recommended_minimum is not null))
);

create table competency_items (                    -- what residents select; always inside one group
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references competency_target_groups(id),
  code text not null,
  ordinal smallint not null,
  name text not null,
  note text,
  is_active boolean not null default true,
  unique (group_id, ordinal)
);
create unique index competency_items_code on competency_items(code, group_id);

create table competency_aliases (
  id bigserial primary key,
  item_id uuid not null references competency_items(id),
  alias text not null,
  alias_type text not null default 'derived' check (alias_type in ('derived','spelling','synonym','abbreviation')),
  unique (item_id, alias)
);

create table curriculum_flags (
  id bigserial primary key,
  version_id uuid not null references curriculum_versions(id),
  flag_code text not null,
  severity text not null check (severity in ('high','medium','low')),
  location text not null,
  pages text,
  issue text not null,
  proposed_handling text not null,
  needs_decision boolean not null,
  resolution text,
  resolved_by uuid references profiles(id),
  resolved_at timestamptz,
  unique (version_id, flag_code)
);

-- searchable diagnosis vocabulary and validated mappings to catalog items (no free AI mapping)
create table diagnosis_terms (
  id uuid primary key default gen_random_uuid(),
  label text not null unique,
  icd10_code text,
  is_active boolean not null default true
);
create table competency_mappings (
  id bigserial primary key,
  diagnosis_term_id uuid not null references diagnosis_terms(id),
  item_id uuid not null references competency_items(id),
  approved_by uuid references profiles(id),
  approved_at timestamptz,
  is_active boolean not null default true,
  unique (diagnosis_term_id, item_id)
);

-- institution-approved counting rules (follow-ups, qualifying participation, cross-listing …)
create table institutional_policies (
  key text primary key,
  value jsonb not null,
  description text not null,
  approved_by uuid references profiles(id),
  approved_at timestamptz,
  effective_from date not null default current_date
);

-- minimum participation that earns procedure credit, per section (proposal until approved)
create table qualifying_participation (
  section_id uuid primary key references competency_sections(id),
  min_level participation_level not null,
  approved_by uuid references profiles(id),
  approved_at timestamptz
);

create table assessment_categories (
  id smallserial primary key,
  label text not null unique,
  ordinal smallint not null,
  is_approved boolean not null default false
);

create table age_groups (
  id smallserial primary key,
  label text not null unique,
  ordinal smallint not null
);

-- ───────────────────────────── clinical records ─────────────────────────────
create table clinical_episodes (                   -- one patient episode, shared by residents
  id uuid primary key default gen_random_uuid(),
  reference_code text not null unique,             -- institution-issued, non-identifying
  setting clinical_setting not null,
  start_date date not null,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  check (reference_code ~ '^[A-Z0-9-]{4,32}$')     -- format to be set by the hospital
);

create table resident_encounters (                 -- one resident's involvement in an episode
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references clinical_episodes(id),
  resident_id uuid not null references residents(id),
  curriculum_version_id uuid not null references curriculum_versions(id),
  encounter_date date not null,
  year_level_at_encounter smallint not null check (year_level_at_encounter between 1 and 3),
  rotation_id bigint references rotations(id),
  setting clinical_setting not null,
  resident_role text not null,
  supervising_consultant_id uuid references consultants(id),
  age_group_id smallint references age_groups(id),
  sex patient_sex not null default 'not_recorded',
  is_follow_up boolean not null default false,
  chief_complaint text,
  disposition text,
  reflection text,
  status entry_status not null default 'draft',
  client_request_id uuid not null,                 -- idempotency key from the device
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (resident_id, client_request_id)
);
create index on resident_encounters(resident_id, encounter_date);
create index on resident_encounters(supervising_consultant_id, status);
create index on resident_encounters(episode_id);

create table encounter_diagnoses (
  id bigserial primary key,
  encounter_id uuid not null references resident_encounters(id) on delete cascade,
  diagnosis_term_id uuid references diagnosis_terms(id),
  free_text text,
  is_primary boolean not null default false,
  check (diagnosis_term_id is not null or free_text is not null)
);
create unique index one_primary_dx on encounter_diagnoses(encounter_id) where is_primary;

create table encounter_competency_links (          -- resident-confirmed claim, verified per component
  id bigserial primary key,
  encounter_id uuid not null references resident_encounters(id) on delete cascade,
  item_id uuid not null references competency_items(id),
  claimed_participation participation_level,
  status component_status not null default 'claimed',
  suggested_by_mapping boolean not null default false,
  created_at timestamptz not null default now(),
  unique (encounter_id, item_id)                   -- no duplicate credit within one encounter
);
create index on encounter_competency_links(item_id, status);

create table procedure_logs (
  id uuid primary key default gen_random_uuid(),
  resident_id uuid not null references residents(id),
  encounter_id uuid references resident_encounters(id),
  item_id uuid not null references competency_items(id),
  performed_on date not null,
  indication text,
  participation participation_level not null,
  verified_participation participation_level,
  supervising_consultant_id uuid references consultants(id),
  attempts smallint check (attempts > 0),
  outcome text,
  complications text,
  reflection text,
  status component_status not null default 'claimed',
  client_request_id uuid not null,
  created_at timestamptz not null default now(),
  unique (resident_id, client_request_id)
);
create unique index procedure_once_per_encounter on procedure_logs(encounter_id, item_id) where encounter_id is not null;

create table diagnostic_interpretations (
  id uuid primary key default gen_random_uuid(),
  resident_id uuid not null references residents(id),
  encounter_id uuid references resident_encounters(id),
  item_id uuid not null references competency_items(id),
  performed_on date not null,
  observed boolean not null default false,
  explained_indication boolean not null default false,
  interpreted boolean not null default false,
  correlated_clinically boolean not null default false,
  reviewer_id uuid references consultants(id),
  status component_status not null default 'claimed',
  client_request_id uuid not null,
  created_at timestamptz not null default now(),
  unique (resident_id, client_request_id)
);
create unique index interpretation_once_per_encounter on diagnostic_interpretations(encounter_id, item_id) where encounter_id is not null;

create table validation_events (                   -- append-only review history
  id bigserial primary key,
  subject_table text not null check (subject_table in ('resident_encounters','encounter_competency_links',
    'procedure_logs','diagnostic_interpretations','conferences','conference_attendance')),
  subject_id text not null,
  reviewer_id uuid not null references profiles(id),
  action text not null check (action in ('verify','return','reject','request_amendment','reverify','approve','submit')),
  from_status text,
  to_status text,
  verified_participation participation_level,
  feedback text,
  created_at timestamptz not null default now()
);
create index on validation_events(subject_table, subject_id);

create table consultant_assessments (
  id bigserial primary key,
  resident_id uuid not null references residents(id),
  item_id uuid references competency_items(id),
  subject_table text,
  subject_id text,
  category_id smallint not null references assessment_categories(id),
  assessed_by uuid not null references profiles(id),
  comments text,
  created_at timestamptz not null default now()
);

create table possible_duplicates (                 -- warnings only; never auto-merged or deleted
  id bigserial primary key,
  resident_id uuid not null references residents(id),
  encounter_a uuid not null references resident_encounters(id),
  encounter_b uuid not null references resident_encounters(id),
  reason text not null,
  status duplicate_review_status not null default 'open',
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  unique (encounter_a, encounter_b),
  check (encounter_a < encounter_b)
);

create table learning_objectives (
  id bigserial primary key,
  resident_id uuid not null references residents(id),
  group_id uuid references competency_target_groups(id),
  objective text not null,
  review_on date,
  created_by uuid not null references profiles(id),
  closed_at timestamptz
);

-- ───────────────────────────── academic conferences ─────────────────────────────
create table conference_types (
  id smallserial primary key,
  name text not null unique,
  is_case_based boolean not null,
  requires_moderator boolean not null default false,
  requires_reactor boolean not null default false,
  is_active boolean not null default true
);

create table conference_participant_roles (
  id smallserial primary key,
  code text not null unique,
  label text not null
);

create table conferences (
  id uuid primary key default gen_random_uuid(),
  conference_code text not null unique,
  type_id smallint not null references conference_types(id),
  title text not null,
  conference_date date not null,
  start_time time,
  end_time time,
  venue text,
  organizing_subspecialty_id smallint references subspecialties(id),
  status conference_status not null default 'scheduled',
  case_presentation_title text,
  primary_case_diagnosis text,
  associated_conditions text,
  deidentified_summary text,
  learning_objectives text,
  case_fields_not_applicable boolean not null default false,
  not_applicable_reason text,
  key_learning_points text,
  reactor_recommendations text,
  discussion_points text,
  action_items text,
  rescheduled_from_id uuid references conferences(id),
  cancelled_reason text,
  created_by uuid not null references profiles(id),
  approved_by uuid references profiles(id),
  approved_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  check (end_time is null or start_time is null or end_time > start_time),
  check ((status in ('approved','archived')) = (approved_at is not null) or status in ('rescheduled','cancelled'))
);
create index on conferences(conference_date);

create table conference_case_links (               -- academic link only: never creates clinical credit
  conference_id uuid not null references conferences(id),
  encounter_id uuid not null references resident_encounters(id),
  primary key (conference_id, encounter_id)
);

create table conference_participants (             -- assigned duties (not attendance)
  id bigserial primary key,
  conference_id uuid not null references conferences(id),
  role_id smallint not null references conference_participant_roles(id),
  resident_id uuid references residents(id),
  consultant_id uuid references consultants(id),
  external_id uuid references external_participants(id),
  name_snapshot text not null,                     -- name/title as at the conference date
  title_snapshot text,
  assignment_status assignment_status not null default 'assigned',
  confirmed_by uuid references profiles(id),
  confirmed_at timestamptz,
  check (num_nonnulls(resident_id, consultant_id, external_id) = 1)
);
create unique index conf_role_resident on conference_participants(conference_id, role_id, resident_id) where resident_id is not null;
create unique index conf_role_consultant on conference_participants(conference_id, role_id, consultant_id) where consultant_id is not null;

create table conference_attendance (               -- actual attendance, verified separately
  id bigserial primary key,
  conference_id uuid not null references conferences(id),
  resident_id uuid references residents(id),
  consultant_id uuid references consultants(id),
  external_id uuid references external_participants(id),
  name_snapshot text not null,
  expected boolean not null default false,
  status attendance_status not null default 'unverified',
  reflection text,
  verified_by uuid references profiles(id),
  verified_at timestamptz,
  check (num_nonnulls(resident_id, consultant_id, external_id) = 1)
);
create unique index conf_att_resident on conference_attendance(conference_id, resident_id) where resident_id is not null;
create unique index conf_att_consultant on conference_attendance(conference_id, consultant_id) where consultant_id is not null;

create table conference_competency_links (         -- educational link; no clinical exposure credit
  conference_id uuid not null references conferences(id),
  item_id uuid not null references competency_items(id),
  primary key (conference_id, item_id)
);

create table conference_attachments (
  id uuid primary key default gen_random_uuid(),
  conference_id uuid not null references conferences(id),
  storage_path text not null unique,               -- private bucket object key
  kind text not null check (kind in ('slides','program','attendance_sheet','case_summary','evaluation_form','other')),
  deidentified_attested boolean not null,
  uploaded_by uuid not null references profiles(id),
  uploaded_at timestamptz not null default now(),
  check (deidentified_attested)
);

create table conference_evaluations (
  id bigserial primary key,
  conference_id uuid not null references conferences(id),
  evaluator_id uuid not null references profiles(id),
  responses jsonb not null,
  created_at timestamptz not null default now(),
  unique (conference_id, evaluator_id)
);

-- ───────────────────────────── administration ─────────────────────────────
create table notifications (
  id bigserial primary key,
  user_id uuid not null references profiles(id),
  kind text not null,
  payload jsonb not null default '{}',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create table notification_preferences (
  user_id uuid not null references profiles(id),
  kind text not null,
  enabled boolean not null default true,
  primary key (user_id, kind)
);
create table report_runs (
  id bigserial primary key,
  report_kind text not null,
  parameters jsonb not null,
  curriculum_version_id uuid references curriculum_versions(id),
  generated_by uuid not null references profiles(id),
  generated_at timestamptz not null default now(),
  row_count integer,
  storage_path text
);
create table audit_log (                           -- append-only row history for key tables
  id bigserial primary key,
  actor_id uuid,
  action text not null,
  table_name text not null,
  row_id text not null,
  old_data jsonb,
  new_data jsonb,
  at timestamptz not null default now()
);
create index on audit_log(table_name, row_id);
create table system_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references profiles(id),
  updated_at timestamptz not null default now()
);

-- ───────────────────────────── integrity triggers ─────────────────────────────
-- an item can only be logged through the channel its table declares
create or replace function check_item_channel() returns trigger language plpgsql as $$
declare ch logging_channel; expected logging_channel;
begin
  select t.channel into ch from competency_items i
    join competency_target_groups g on g.id = i.group_id
    join competency_tables t on t.id = g.table_id where i.id = new.item_id;
  expected := case tg_table_name when 'encounter_competency_links' then 'encounter'
                                 when 'procedure_logs' then 'procedure'
                                 else 'interpretation' end;
  if ch is distinct from expected then
    raise exception 'item % is logged through the % channel, not %', new.item_id, ch, expected
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger trg_links_channel before insert or update of item_id on encounter_competency_links
  for each row execute function check_item_channel();
create trigger trg_proc_channel before insert or update of item_id on procedure_logs
  for each row execute function check_item_channel();
create trigger trg_interp_channel before insert or update of item_id on diagnostic_interpretations
  for each row execute function check_item_channel();

-- a procedure or interpretation tied to an encounter must belong to the same resident
create or replace function check_same_resident() returns trigger language plpgsql as $$
begin
  if new.encounter_id is not null and not exists (
      select 1 from resident_encounters e where e.id = new.encounter_id and e.resident_id = new.resident_id) then
    raise exception 'encounter belongs to another resident' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger trg_proc_owner before insert or update on procedure_logs for each row execute function check_same_resident();
create trigger trg_interp_owner before insert or update on diagnostic_interpretations for each row execute function check_same_resident();

-- generic audit trail
create or replace function audit_row() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log(actor_id, action, table_name, row_id, old_data, new_data)
  values (auth.uid(), tg_op, tg_table_name,
          coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id', '?'),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
do $$ declare t text; begin
  foreach t in array array['resident_encounters','encounter_competency_links','procedure_logs',
    'diagnostic_interpretations','conferences','conference_participants','conference_attendance',
    'competency_target_groups','competency_items','curriculum_versions','user_roles','residents','year_level_history']
  loop execute format('create trigger trg_audit_%1$s after insert or update or delete on %1$s
                       for each row execute function audit_row()', t);
  end loop; end $$;

-- validation_events and audit_log are append-only
create or replace function forbid_change() returns trigger language plpgsql as $$
begin raise exception '% is append-only', tg_table_name using errcode = 'insufficient_privilege'; end $$;
create trigger trg_validation_append_only before update or delete on validation_events for each row execute function forbid_change();
create trigger trg_audit_append_only before update or delete on audit_log for each row execute function forbid_change();

-- curriculum rows are frozen once the version is active
create or replace function freeze_active_curriculum() returns trigger language plpgsql as $$
declare st curriculum_status;
begin
  select status into st from curriculum_versions where id = coalesce(new.version_id, old.version_id);
  if st in ('active','superseded') and (tg_op = 'DELETE' or
     row(new.target_kind, new.recommended_minimum, new.source_text, new.table_id)
       is distinct from row(old.target_kind, old.recommended_minimum, old.source_text, old.table_id)) then
    raise exception 'curriculum version is %; publish a new version instead', st using errcode = 'insufficient_privilege';
  end if;
  return coalesce(new, old);
end $$;
create trigger trg_freeze_groups before update or delete on competency_target_groups
  for each row execute function freeze_active_curriculum();
