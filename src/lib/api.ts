// Every read and write the app makes. All of it runs as the signed-in user: the database's row-level security and
// SECURITY DEFINER workflow functions decide what is allowed, never this file.
import { supabase } from '@/lib/supabase/browser';
import { absoluteUrl } from '@/lib/base-path';
import { caseSchema, friendlyDbError, procedureSchema, readingSchema, type CaseInput, type ProcedureInput, type ReadingInput } from '@/lib/validation';
import type { ActionResult, CatalogItem, DiagnosisTerm, Suggestion } from '@/lib/types';

const isId = (v: string | null | undefined): v is string => !!v && /^[0-9a-f-]{36}$/i.test(v);
export const LOAD_FAILED = 'This screen could not be loaded. Check your connection and try again.';

/** Throws on a failed read so the screen can show "try again" instead of an empty list. */
export function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(LOAD_FAILED);
  return res.data as T;
}

// ── search and suggestions ───────────────────────────────────────────────────────────────
export async function searchDiagnoses(query: string): Promise<DiagnosisTerm[]> {
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return [];
  const { data } = await supabase().rpc('search_diagnoses', { p_query: q, p_limit: 12 });
  return (data ?? []) as DiagnosisTerm[];
}

export async function searchCatalog(query: string, channel: CatalogItem['channel'] | null): Promise<CatalogItem[]> {
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return [];
  const { data } = await supabase().rpc('search_catalog', { p_query: q, p_channel: channel, p_limit: 20 });
  return (data ?? []) as CatalogItem[];
}

export async function suggestItems(termIds: string[]): Promise<Suggestion[]> {
  const ids = termIds.filter(isId).slice(0, 10);
  if (ids.length === 0) return [];
  const { data } = await supabase().rpc('suggest_items', { p_term_ids: ids });
  return (data ?? []) as Suggestion[];
}

// ── clinical cases ───────────────────────────────────────────────────────────────────────
const SAVE_FAILED = 'The case could not be saved. Check your connection and try again; your entry is still on this screen.';

export async function saveCase(input: CaseInput, encounterId: string | null): Promise<ActionResult<{ id: string }>> {
  const parsed = caseSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the highlighted fields.' };
  if (encounterId) {
    const { error } = await supabase().rpc('update_encounter', { p_encounter: encounterId, p: parsed.data });
    if (error) return { ok: false, error: friendlyDbError(error.message, SAVE_FAILED) };
    return { ok: true, data: { id: encounterId } };
  }
  const { data, error } = await supabase().rpc('log_encounter', { p: parsed.data });
  if (error || !data) return { ok: false, error: friendlyDbError(error?.message, SAVE_FAILED) };
  return { ok: true, data: { id: data as string } };
}

export async function submitCase(encounterId: string): Promise<ActionResult> {
  const { error } = await supabase().rpc('submit_encounter', { p_encounter: encounterId });
  if (error) return { ok: false, error: friendlyDbError(error.message, 'The case could not be submitted. Try again.') };
  return { ok: true };
}

export async function deleteDraft(encounterId: string): Promise<ActionResult> {
  const { error } = await supabase().rpc('delete_draft_encounter', { p_encounter: encounterId });
  if (error) return { ok: false, error: friendlyDbError(error.message, 'The draft could not be deleted.') };
  return { ok: true };
}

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

/** One encounter with its catalog rows, or null if it does not exist or is not visible to this user. */
export async function loadEncounter(id: string | null): Promise<{ enc: EncounterDetail; catalog: Map<string, CatalogRow> } | null> {
  if (!isId(id)) return null;
  const sb = supabase();
  const data = must(
    await sb
      .from('resident_encounters')
      .select(
        `id, resident_id, encounter_date, year_level_at_encounter, setting, resident_role, supervising_consultant_id, age_group_id, sex,
         is_follow_up, chief_complaint, disposition, reflection, status, submitted_at, created_at,
         episode:clinical_episodes(reference_code), consultant:consultants(full_name), age_group:age_groups(label),
         encounter_diagnoses(id, is_primary, free_text, diagnosis_term_id, term:diagnosis_terms(label, context)),
         encounter_competency_links(id, item_id, status, claimed_participation, suggested_by_mapping)`,
      )
      .eq('id', id)
      .maybeSingle(),
  );
  if (!data) return null;
  const enc = data as unknown as EncounterDetail;
  const itemIds = enc.encounter_competency_links.map((l) => l.item_id);
  const cat = itemIds.length
    ? must(
        await sb
          .from('v_item_catalog')
          .select('item_id, item_code, item_name, group_code, group_text, category, domain, table_kind, channel, recommended_minimum')
          .in('item_id', itemIds),
      )
    : [];
  return { enc, catalog: new Map(((cat ?? []) as CatalogRow[]).map((c) => [c.item_id, c])) };
}

export const EDITABLE = ['draft', 'returned', 'amendment_requested'];

const DEFAULT_ROLES = ['Admitting resident', 'Ward resident on service', 'ER resident', 'ICU resident', 'Outpatient clinic resident', 'Referral / consulting resident', 'Other'];

/** Lookup lists every logging form needs (in parallel). */
export async function loadFormLookups(residentId: string) {
  const sb = supabase();
  const [consultants, ageGroups, roles, frequent, last] = await Promise.all([
    sb.from('consultants').select('id, full_name').eq('is_active', true).order('full_name'),
    sb.from('age_groups').select('id, label').order('ordinal'),
    sb.from('system_settings').select('value').eq('key', 'resident_roles').maybeSingle(),
    sb.rpc('my_frequent_diagnoses', { p_limit: 8 }),
    sb
      .from('resident_encounters')
      .select('setting, resident_role, supervising_consultant_id')
      .eq('resident_id', residentId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const value = (must(roles) as { value?: unknown } | null)?.value;
  return {
    consultants: must(consultants) as { id: string; full_name: string }[],
    ageGroups: must(ageGroups) as { id: number; label: string }[],
    residentRoles: Array.isArray(value) ? (value as string[]) : DEFAULT_ROLES,
    frequent: (frequent.data ?? []) as DiagnosisTerm[],
    last: (last.data ?? null) as { setting: string; resident_role: string; supervising_consultant_id: string | null } | null,
  };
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

/** The resident's encounters for "link to a case" pickers (most recent first). */
export async function loadMyRecentEncounters(residentId: string, limit = 40) {
  const data = must(
    await supabase()
      .from('resident_encounters')
      .select('id, encounter_date, status, episode:clinical_episodes(reference_code), encounter_diagnoses(is_primary, free_text, term:diagnosis_terms(label))')
      .eq('resident_id', residentId)
      .is('archived_at', null)
      .order('encounter_date', { ascending: false })
      .limit(limit),
  );
  return ((data ?? []) as unknown as RecentEncounterRow[]).map((e) => ({
    id: e.id,
    label: `${e.encounter_date} · ${e.episode?.reference_code ?? ''} · ${primaryDiagnosis(e.encounter_diagnoses) ?? 'no diagnosis'}`,
  }));
}

// ── procedures and test interpretations ──────────────────────────────────────────────────
export async function logProcedure(residentId: string, input: ProcedureInput): Promise<ActionResult> {
  const parsed = procedureSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the form.' };
  const { error } = await supabase().from('procedure_logs').insert({ ...parsed.data, resident_id: residentId });
  // 23505 = this exact submission was already saved (a retried request): treat as success.
  if (error && error.code !== '23505') {
    return { ok: false, error: friendlyDbError(error.message, 'The procedure could not be saved. Try again; your entry is still on this screen.') };
  }
  return { ok: true };
}

export async function logReading(residentId: string, input: ReadingInput): Promise<ActionResult> {
  const parsed = readingSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the form.' };
  const { error } = await supabase().from('diagnostic_interpretations').insert({ ...parsed.data, resident_id: residentId });
  if (error && error.code !== '23505') {
    return { ok: false, error: friendlyDbError(error.message, 'The interpretation could not be saved. Try again; your entry is still on this screen.') };
  }
  return { ok: true };
}

// ── diagnosis → competency mappings (Training Officer) ───────────────────────────────────
export async function addMapping(termId: string, itemId: string): Promise<ActionResult> {
  if (!isId(termId) || !isId(itemId)) return { ok: false, error: 'Invalid selection.' };
  const sb = supabase();
  const { data: existing } = await sb.from('competency_mappings').select('id').eq('diagnosis_term_id', termId).eq('item_id', itemId).maybeSingle();
  const { error } = existing
    ? await sb.from('competency_mappings').update({ is_active: true, approved_by: null, approved_at: null }).eq('id', existing.id)
    : await sb.from('competency_mappings').insert({ diagnosis_term_id: termId, item_id: itemId });
  if (error) return { ok: false, error: 'The mapping could not be saved.' };
  return { ok: true };
}

export async function removeMapping(mappingId: number): Promise<ActionResult> {
  if (!Number.isInteger(mappingId) || mappingId <= 0) return { ok: false, error: 'Invalid selection.' };
  const { error } = await supabase().from('competency_mappings').update({ is_active: false }).eq('id', mappingId);
  return error ? { ok: false, error: 'The mapping could not be removed.' } : { ok: true };
}

export async function approveTerm(termId: string, userId: string): Promise<ActionResult> {
  if (!isId(termId)) return { ok: false, error: 'Invalid selection.' };
  const { error } = await supabase()
    .from('competency_mappings')
    .update({ approved_by: userId, approved_at: new Date().toISOString() })
    .eq('diagnosis_term_id', termId)
    .eq('is_active', true);
  return error ? { ok: false, error: 'The approval could not be saved.' } : { ok: true };
}

export async function createTerm(label: string, context: string): Promise<ActionResult<{ id: string }>> {
  const l = label.trim().slice(0, 120);
  const c = context.trim().slice(0, 120) || null;
  if (l.length < 2) return { ok: false, error: 'Enter a diagnosis label.' };
  const { data, error } = await supabase().from('diagnosis_terms').insert({ label: l, context: c, source: 'institutional' }).select('id').single();
  if (error || !data) return { ok: false, error: 'That diagnosis term already exists.' };
  return { ok: true, data: { id: data.id as string } };
}

// ── accounts (system administrator) ──────────────────────────────────────────────────────
// Creating and deactivating sign-ins needs Supabase's service key, which never reaches the browser: the
// admin-users Edge Function holds it and checks that the caller is a system administrator.
export interface InviteInput {
  email: string;
  full_name: string;
  roles: string[];
  cohort?: string;
  year_level?: number;
  training_start?: string;
  subspecialty_id?: number;
  departmental_role?: string;
}

async function callAdmin(body: Record<string, unknown>): Promise<ActionResult<{ message?: string }>> {
  const { data, error } = await supabase().functions.invoke('admin-users', { body });
  if (error) {
    let message = 'The request could not be completed. Try again.';
    try {
      const detail = await (error as { context?: Response }).context?.json();
      if (detail?.error) message = String(detail.error);
    } catch {
      /* keep the generic message */
    }
    return { ok: false, error: message };
  }
  return { ok: true, data: { message: (data as { message?: string } | null)?.message } };
}

export function inviteUser(input: InviteInput) {
  return callAdmin({ action: 'invite', ...input, redirect_to: absoluteUrl('/auth/confirm/?next=/set-password') });
}

export function deactivateUser(userId: string) {
  return callAdmin({ action: 'deactivate', user_id: userId });
}

// ── sign-in ──────────────────────────────────────────────────────────────────────────────
export async function signIn(email: string, password: string): Promise<ActionResult> {
  const e = email.trim().toLowerCase();
  if (!e || !password) return { ok: false, error: 'Enter your email and password.' };
  const { error } = await supabase().auth.signInWithPassword({ email: e, password });
  if (error) return { ok: false, error: 'The email or password is incorrect, or the account is not active.' };
  return { ok: true };
}

export async function sendPasswordReset(email: string): Promise<ActionResult<{ message: string }>> {
  const e = email.trim().toLowerCase();
  if (!e) return { ok: false, error: 'Enter the email address on your account.' };
  await supabase().auth.resetPasswordForEmail(e, { redirectTo: absoluteUrl('/auth/confirm/?next=/set-password') });
  // Same reply whether or not the account exists, so the form cannot be used to discover accounts.
  return { ok: true, data: { message: 'If that address has an account, a reset link is on its way. Check your email.' } };
}

export async function setPassword(password: string, confirm: string): Promise<ActionResult> {
  if (password.length < 10) return { ok: false, error: 'Use at least 10 characters.' };
  if (password !== confirm) return { ok: false, error: 'The two passwords do not match.' };
  const { error } = await supabase().auth.updateUser({ password });
  if (error) return { ok: false, error: 'The password could not be saved. Open the link from your email again.' };
  return { ok: true };
}

export async function signOut() {
  await supabase().auth.signOut();
}
