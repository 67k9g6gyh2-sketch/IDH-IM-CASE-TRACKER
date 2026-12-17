import 'server-only';
import { createClient } from '@/lib/supabase/server';
import type { DiagnosisTerm } from '@/lib/types';

const DEFAULT_ROLES = ['Admitting resident', 'Ward resident on service', 'ER resident', 'ICU resident', 'Outpatient clinic resident', 'Referral / consulting resident', 'Other'];

/** Lookup lists every logging form needs (one round trip each, in parallel). */
export async function loadFormLookups(residentId: string) {
  const supabase = await createClient();
  const [consultants, ageGroups, roles, frequent, last] = await Promise.all([
    supabase.from('consultants').select('id, full_name').eq('is_active', true).order('full_name'),
    supabase.from('age_groups').select('id, label').order('ordinal'),
    supabase.from('system_settings').select('value').eq('key', 'resident_roles').maybeSingle(),
    supabase.rpc('my_frequent_diagnoses', { p_limit: 8 }),
    supabase
      .from('resident_encounters')
      .select('setting, resident_role, supervising_consultant_id')
      .eq('resident_id', residentId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  return {
    consultants: (consultants.data ?? []) as { id: string; full_name: string }[],
    ageGroups: (ageGroups.data ?? []) as { id: number; label: string }[],
    residentRoles: Array.isArray(roles.data?.value) ? (roles.data!.value as string[]) : DEFAULT_ROLES,
    frequent: (frequent.data ?? []) as DiagnosisTerm[],
    last: (last.data ?? null) as { setting: string; resident_role: string; supervising_consultant_id: string | null } | null,
  };
}

/** The resident's encounters for "link to a case" pickers (most recent first). */
export async function loadMyRecentEncounters(residentId: string, limit = 40) {
  const supabase = await createClient();
  const { data } = await supabase
    .from('resident_encounters')
    .select('id, encounter_date, status, episode:clinical_episodes(reference_code), encounter_diagnoses(is_primary, free_text, term:diagnosis_terms(label))')
    .eq('resident_id', residentId)
    .is('archived_at', null)
    .order('encounter_date', { ascending: false })
    .limit(limit);
  return ((data ?? []) as unknown as RecentEncounterRow[]).map((e) => ({
    id: e.id,
    label: `${e.encounter_date} · ${e.episode?.reference_code ?? ''} · ${primaryDiagnosis(e.encounter_diagnoses) ?? 'no diagnosis'}`,
  }));
}

interface RecentEncounterRow {
  id: string;
  encounter_date: string;
  status: string;
  episode: { reference_code: string } | null;
  encounter_diagnoses: { is_primary: boolean; free_text: string | null; term: { label: string } | null }[];
}

export function primaryDiagnosis(dx: { is_primary: boolean; free_text: string | null; term: { label: string } | null }[] | null | undefined) {
  if (!dx || dx.length === 0) return null;
  const p = dx.find((d) => d.is_primary) ?? dx[0];
  return p.term?.label ?? p.free_text;
}
