'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { caseSchema, friendlyDbError, type CaseInput } from '@/lib/validation';
import type { ActionResult, CatalogItem, DiagnosisTerm, Suggestion } from '@/lib/types';

const SAVE_FAILED = 'The case could not be saved. Check your connection and try again; your entry is still on this screen.';

export async function searchDiagnosesAction(query: string): Promise<DiagnosisTerm[]> {
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return [];
  const supabase = await createClient();
  const { data } = await supabase.rpc('search_diagnoses', { p_query: q, p_limit: 12 });
  return (data ?? []) as DiagnosisTerm[];
}

export async function searchCatalogAction(query: string, channel: 'encounter' | 'procedure' | 'interpretation' | null): Promise<CatalogItem[]> {
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return [];
  const supabase = await createClient();
  const { data } = await supabase.rpc('search_catalog', { p_query: q, p_channel: channel, p_limit: 20 });
  return (data ?? []) as CatalogItem[];
}

export async function suggestItemsAction(termIds: string[]): Promise<Suggestion[]> {
  const ids = termIds.filter((t) => /^[0-9a-f-]{36}$/i.test(t)).slice(0, 10);
  if (ids.length === 0) return [];
  const supabase = await createClient();
  const { data } = await supabase.rpc('suggest_items', { p_term_ids: ids });
  return (data ?? []) as Suggestion[];
}

export async function saveCaseAction(input: CaseInput, encounterId: string | null): Promise<ActionResult<{ id: string }>> {
  const parsed = caseSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the highlighted fields.' };
  const supabase = await createClient();
  if (encounterId) {
    const { error } = await supabase.rpc('update_encounter', { p_encounter: encounterId, p: parsed.data });
    if (error) return { ok: false, error: friendlyDbError(error.message, SAVE_FAILED) };
    revalidatePath('/', 'layout');
    return { ok: true, data: { id: encounterId } };
  }
  const { data, error } = await supabase.rpc('log_encounter', { p: parsed.data });
  if (error || !data) return { ok: false, error: friendlyDbError(error?.message, SAVE_FAILED) };
  revalidatePath('/', 'layout');
  return { ok: true, data: { id: data as string } };
}

export async function submitCaseAction(encounterId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc('submit_encounter', { p_encounter: encounterId });
  if (error) return { ok: false, error: friendlyDbError(error.message, 'The case could not be submitted. Try again.') };
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function deleteDraftAction(encounterId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc('delete_draft_encounter', { p_encounter: encounterId });
  if (error) return { ok: false, error: friendlyDbError(error.message, 'The draft could not be deleted.') };
  revalidatePath('/', 'layout');
  redirect('/cases');
}
