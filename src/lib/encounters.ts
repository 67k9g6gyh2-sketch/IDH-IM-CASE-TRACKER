import 'server-only';
import { createClient } from '@/lib/supabase/server';

export interface EncounterDetail {
  id: string;
  resident_id: string;
  encounter_date: string;
  year_level_at_encounter: number;
  setting: string;
  resident_role: string;
  supervising_consultant_id: string | null;
  age_group_id: number | null;
  sex: 'female' | 'male' | 'not_recorded';
  is_follow_up: boolean;
  chief_complaint: string | null;
  disposition: string | null;
  reflection: string | null;
  status: string;
  submitted_at: string | null;
  created_at: string;
  episode: { reference_code: string } | null;
  consultant: { full_name: string } | null;
  age_group: { label: string } | null;
  encounter_diagnoses: { id: number; is_primary: boolean; free_text: string | null; diagnosis_term_id: string | null; term: { label: string; context: string | null } | null }[];
  encounter_competency_links: { id: number; item_id: string; status: string; claimed_participation: string | null; suggested_by_mapping: boolean }[];
}

export interface CatalogRow {
  item_id: string;
  item_code: string;
  item_name: string;
  group_code: string;
  group_text: string;
  category: string | null;
  domain: string;
  table_kind: string;
  channel: string;
  recommended_minimum: number | null;
}

export async function loadEncounter(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from('resident_encounters')
    .select(
      `id, resident_id, encounter_date, year_level_at_encounter, setting, resident_role, supervising_consultant_id, age_group_id, sex,
       is_follow_up, chief_complaint, disposition, reflection, status, submitted_at, created_at,
       episode:clinical_episodes(reference_code), consultant:consultants(full_name), age_group:age_groups(label),
       encounter_diagnoses(id, is_primary, free_text, diagnosis_term_id, term:diagnosis_terms(label, context)),
       encounter_competency_links(id, item_id, status, claimed_participation, suggested_by_mapping)`,
    )
    .eq('id', id)
    .maybeSingle();
  if (!data) return null;
  const enc = data as unknown as EncounterDetail;
  const itemIds = enc.encounter_competency_links.map((l) => l.item_id);
  const { data: cat } = itemIds.length
    ? await supabase.from('v_item_catalog').select('item_id, item_code, item_name, group_code, group_text, category, domain, table_kind, channel, recommended_minimum').in('item_id', itemIds)
    : { data: [] };
  const catalog = new Map(((cat ?? []) as CatalogRow[]).map((c) => [c.item_id, c]));
  return { enc, catalog };
}

export const EDITABLE = ['draft', 'returned', 'amendment_requested'];
