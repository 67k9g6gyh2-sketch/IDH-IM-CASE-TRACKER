'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireContext, hasRole, isProgramOfficer } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import type { ActionResult } from '@/lib/types';

const isId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

async function requireCurator() {
  const ctx = await requireContext();
  if (!isProgramOfficer(ctx) && !hasRole(ctx, 'system_admin')) throw new Error('Only the Training Officer, assistants or the system administrator can edit mappings.');
  return ctx;
}

export async function addMappingAction(termId: string, itemId: string): Promise<ActionResult> {
  await requireCurator();
  if (!isId(termId) || !isId(itemId)) return { ok: false, error: 'Invalid selection.' };
  const supabase = await createClient();
  const { data: existing } = await supabase.from('competency_mappings').select('id').eq('diagnosis_term_id', termId).eq('item_id', itemId).maybeSingle();
  const { error } = existing
    ? await supabase.from('competency_mappings').update({ is_active: true, approved_by: null, approved_at: null }).eq('id', existing.id)
    : await supabase.from('competency_mappings').insert({ diagnosis_term_id: termId, item_id: itemId });
  if (error) return { ok: false, error: 'The mapping could not be saved.' };
  revalidatePath('/settings/mappings');
  return { ok: true };
}

export async function removeMappingAction(formData: FormData) {
  await requireCurator();
  const id = Number(formData.get('mapping_id'));
  const term = String(formData.get('term_id') ?? '');
  const supabase = await createClient();
  if (Number.isInteger(id) && id > 0) await supabase.from('competency_mappings').update({ is_active: false }).eq('id', id);
  revalidatePath('/settings/mappings');
  redirect(`/settings/mappings?term=${encodeURIComponent(term)}`);
}

export async function approveTermAction(formData: FormData) {
  const ctx = await requireCurator();
  const term = String(formData.get('term_id') ?? '');
  if (!isId(term)) return;
  const supabase = await createClient();
  await supabase
    .from('competency_mappings')
    .update({ approved_by: ctx.user_id, approved_at: new Date().toISOString() })
    .eq('diagnosis_term_id', term)
    .eq('is_active', true);
  revalidatePath('/settings/mappings');
  redirect(`/settings/mappings?term=${term}`);
}

export async function createTermAction(formData: FormData) {
  await requireCurator();
  const label = String(formData.get('label') ?? '').trim().slice(0, 120);
  const context = String(formData.get('context') ?? '').trim().slice(0, 120) || null;
  if (label.length < 2) redirect('/settings/mappings?error=label');
  const supabase = await createClient();
  const { data, error } = await supabase.from('diagnosis_terms').insert({ label, context, source: 'institutional' }).select('id').single();
  if (error || !data) redirect('/settings/mappings?error=exists');
  revalidatePath('/settings/mappings');
  redirect(`/settings/mappings?term=${data.id}`);
}
