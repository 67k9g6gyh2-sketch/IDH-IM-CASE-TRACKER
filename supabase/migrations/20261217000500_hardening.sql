-- Hardening after the first hosted deployment (Supabase security advisor, 2026-12-17).
--
-- 1. Functions were still executable by anon through the PUBLIC grant every new function gets.
--    Revoking from anon alone (migration 0400) does not remove PUBLIC. Remove PUBLIC and anon everywhere,
--    keep signed-in users on the functions the app and the RLS policies call, and take away direct access
--    to trigger functions and internal helpers (they run inside triggers or SECURITY DEFINER functions).
-- 2. Every function in public gets a fixed search_path (advisor lint 0011).

revoke execute on all functions in schema public from public;
revoke execute on all functions in schema public from anon;
grant execute on all functions in schema public to authenticated;

revoke execute on function
  rebuild_catalog_diagnosis_terms(uuid),
  _apply_encounter_details(uuid, jsonb),
  assert_reviewer(uuid, uuid),
  audit_row(),
  handle_new_user(),
  check_item_channel(),
  check_same_resident(),
  forbid_change(),
  freeze_active_curriculum()
from authenticated;

-- Supabase grants anon EXECUTE on new public functions through a schema default; remove it. The global PUBLIC
-- default cannot be removed per schema, so every later migration must revoke PUBLIC on the functions it adds
-- (test H01 fails if one is missed).
alter default privileges in schema public revoke execute on functions from anon;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('alter function %s set search_path = public', f.sig);
  end loop;
end $$;
