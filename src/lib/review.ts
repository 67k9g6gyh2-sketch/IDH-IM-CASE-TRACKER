// Review (Phase 3). Who may review what is decided by the database (can_review / assert_reviewer); this file only
// loads the caller's queue and sends decisions.
import { supabase } from '@/lib/supabase/browser';
import { LOAD_FAILED, must, primaryDiagnosis } from '@/lib/api';
import type { Participation } from '@/lib/labels';
import type { ActionResult } from '@/lib/types';

export interface QueueCase {
  id: string;
  encounter_date: string;
  status: string;
  setting: string;
  resident_role: string;
  is_follow_up: boolean;
  chief_complaint: string | null;
  reflection: string | null;
  resident: string;
  year_level: number;
  reference_code: string;
  diagnosis: string | null;
  links: { id: number; item_id: string; item_name: string; domain: string; status: string; claimed_participation: Participation | null }[];
}
export interface QueueProcedure {
  id: string;
  performed_on: string;
  participation: Participation;
  attempts: number | null;
  outcome: string | null;
  encounter_id: string | null;
  item_name: string;
  resident: string;
}
export interface QueueReading {
  id: string;
  performed_on: string;
  observed: boolean;
  explained_indication: boolean;
  interpreted: boolean;
  correlated_clinically: boolean;
  encounter_id: string | null;
  item_name: string;
  resident: string;
}
export interface QueueConference {
  id: string;
  title: string;
  conference_date: string;
  status: string;
  type: { name: string } | null;
}

const residentName = (r: { user: { full_name: string } | null } | null) => r?.user?.full_name ?? 'Resident';

export async function loadQueue(includeConferences: boolean) {
  const sb = supabase();
  const queue = (must(await sb.from('v_review_queue').select('kind, entry_id').order('queued_at')) ?? []) as { kind: string; entry_id: string }[];
  const ids = (k: string) => queue.filter((q) => q.kind === k).map((q) => q.entry_id);
  const [encs, procs, reads, confs] = await Promise.all([
    ids('case').length
      ? sb
          .from('resident_encounters')
          .select(
            `id, encounter_date, status, setting, resident_role, is_follow_up, chief_complaint, reflection, year_level_at_encounter,
             resident:residents(user:profiles!residents_user_id_fkey(full_name)), episode:clinical_episodes(reference_code),
             encounter_diagnoses(is_primary, free_text, term:diagnosis_terms(label)),
             encounter_competency_links(id, item_id, status, claimed_participation)`,
          )
          .in('id', ids('case'))
          .order('encounter_date')
      : Promise.resolve({ data: [], error: null }),
    ids('procedure').length
      ? sb
          .from('procedure_logs')
          .select('id, performed_on, participation, attempts, outcome, encounter_id, item:competency_items(name), resident:residents(user:profiles!residents_user_id_fkey(full_name))')
          .in('id', ids('procedure'))
          .order('performed_on')
      : Promise.resolve({ data: [], error: null }),
    ids('reading').length
      ? sb
          .from('diagnostic_interpretations')
          .select('id, performed_on, observed, explained_indication, interpreted, correlated_clinically, encounter_id, item:competency_items(name), resident:residents(user:profiles!residents_user_id_fkey(full_name))')
          .in('id', ids('reading'))
          .order('performed_on')
      : Promise.resolve({ data: [], error: null }),
    includeConferences
      ? sb.from('conferences').select('id, title, conference_date, status, type:conference_types(name)').in('status', ['submitted', 'under_review']).order('conference_date')
      : Promise.resolve({ data: [], error: null }),
  ]);
  if ([encs, procs, reads, confs].some((r) => r.error)) throw new Error(LOAD_FAILED);

  type EncRow = {
    id: string; encounter_date: string; status: string; setting: string; resident_role: string; is_follow_up: boolean;
    chief_complaint: string | null; reflection: string | null; year_level_at_encounter: number;
    resident: { user: { full_name: string } | null } | null; episode: { reference_code: string } | null;
    encounter_diagnoses: { is_primary: boolean; free_text: string | null; term: { label: string } | null }[];
    encounter_competency_links: { id: number; item_id: string; status: string; claimed_participation: Participation | null }[];
  };
  const encRows = (encs.data ?? []) as unknown as EncRow[];
  const itemIds = [...new Set(encRows.flatMap((e) => e.encounter_competency_links.map((l) => l.item_id)))];
  const cat = itemIds.length ? must(await sb.from('v_item_catalog').select('item_id, item_name, domain').in('item_id', itemIds)) : [];
  const catalog = new Map(((cat ?? []) as { item_id: string; item_name: string; domain: string }[]).map((c) => [c.item_id, c]));

  const cases: QueueCase[] = encRows.map((e) => ({
    id: e.id,
    encounter_date: e.encounter_date,
    status: e.status,
    setting: e.setting,
    resident_role: e.resident_role,
    is_follow_up: e.is_follow_up,
    chief_complaint: e.chief_complaint,
    reflection: e.reflection,
    resident: residentName(e.resident),
    year_level: e.year_level_at_encounter,
    reference_code: e.episode?.reference_code ?? '',
    diagnosis: primaryDiagnosis(e.encounter_diagnoses),
    links: e.encounter_competency_links
      .map((l) => ({ ...l, item_name: catalog.get(l.item_id)?.item_name ?? 'Item', domain: catalog.get(l.item_id)?.domain ?? '' }))
      .sort((a, b) => a.id - b.id),
  }));
  const procedures: QueueProcedure[] = ((procs.data ?? []) as unknown as (Omit<QueueProcedure, 'item_name' | 'resident'> & { item: { name: string } | null; resident: { user: { full_name: string } | null } | null })[]).map(
    (p) => ({ ...p, item_name: p.item?.name ?? 'Procedure', resident: residentName(p.resident) }),
  );
  const readings: QueueReading[] = ((reads.data ?? []) as unknown as (Omit<QueueReading, 'item_name' | 'resident'> & { item: { name: string } | null; resident: { user: { full_name: string } | null } | null })[]).map(
    (r) => ({ ...r, item_name: r.item?.name ?? 'Test', resident: residentName(r.resident) }),
  );
  return { cases, procedures, readings, conferences: (confs.data ?? []) as unknown as QueueConference[] };
}

/** How many entries wait for the caller's review (for dashboards and the menu). */
export async function countQueue(): Promise<number> {
  const { count } = await supabase().from('v_review_queue').select('entry_id', { count: 'exact', head: true });
  return count ?? 0;
}

export async function loadAssessmentCategories() {
  const data = must(await supabase().from('assessment_categories').select('id, label, ordinal, is_approved').order('ordinal'));
  return (data ?? []) as { id: number; label: string; ordinal: number; is_approved: boolean }[];
}

export type Decision = 'verify' | 'return' | 'reject';
const REVIEW_FAILED = 'The decision could not be saved. Try again.';

function reviewError(message: string | undefined) {
  if (!message) return REVIEW_FAILED;
  if (/feedback is required/i.test(message)) return 'Write feedback for the resident when you return or reject an item.';
  if (/own activities/i.test(message)) return 'You cannot review your own entries.';
  if (/not an assigned reviewer/i.test(message)) return 'You are not the reviewer assigned to this entry.';
  if (/state the participation/i.test(message)) return 'Choose the participation level you verified.';
  if (/encounter is/i.test(message)) return 'This case is no longer waiting for review.';
  return REVIEW_FAILED;
}

export async function reviewItem(
  kind: 'link' | 'procedure' | 'reading',
  id: string | number,
  decision: Decision,
  opts: { participation?: Participation | null; feedback?: string; assessment?: { category: number; comments?: string } | null },
): Promise<ActionResult> {
  const sb = supabase();
  const feedback = opts.feedback?.trim() || null;
  const { error } =
    kind === 'link'
      ? await sb.rpc('review_link', { p_link: id, p_action: decision, p_participation: opts.participation ?? null, p_feedback: feedback })
      : kind === 'procedure'
        ? await sb.rpc('review_procedure', { p_id: id, p_action: decision, p_verified_participation: decision === 'verify' ? opts.participation ?? null : null, p_feedback: feedback })
        : await sb.rpc('review_interpretation', { p_id: id, p_action: decision, p_feedback: feedback });
  if (error) return { ok: false, error: reviewError(error.message) };
  if (decision === 'verify' && opts.assessment) {
    const table = kind === 'link' ? 'encounter_competency_links' : kind === 'procedure' ? 'procedure_logs' : 'diagnostic_interpretations';
    const a = await sb.rpc('record_assessment', { p_subject_table: table, p_subject_id: String(id), p_category: opts.assessment.category, p_comments: opts.assessment.comments ?? null });
    if (a.error) return { ok: false, error: 'Verified, but the assessment could not be saved.' };
  }
  return { ok: true };
}

// ── notifications ─────────────────────────────────────────────────────────────────────────
export interface AppNotification {
  id: number;
  kind: string;
  payload: { label?: string; feedback?: string | null; encounter_id?: string | null; conference_id?: string; title?: string; date?: string; subject_table?: string };
  read_at: string | null;
  created_at: string;
}

export async function loadNotifications(limit = 8): Promise<AppNotification[]> {
  const data = must(await supabase().from('notifications').select('id, kind, payload, read_at, created_at').order('created_at', { ascending: false }).limit(limit));
  return (data ?? []) as AppNotification[];
}

export async function markNotificationsRead(ids: number[]) {
  if (ids.length) await supabase().from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids);
}

// ── settings ──────────────────────────────────────────────────────────────────────────────
export async function loadAdminCanReview(): Promise<boolean> {
  const { data } = await supabase().from('system_settings').select('value').eq('key', 'admin_can_review').maybeSingle();
  return data?.value === true;
}

export async function setAdminCanReview(on: boolean): Promise<ActionResult> {
  const { error, count } = await supabase().from('system_settings').update({ value: on }, { count: 'exact' }).eq('key', 'admin_can_review');
  return error || count === 0 ? { ok: false, error: 'The setting could not be saved.' } : { ok: true };
}
