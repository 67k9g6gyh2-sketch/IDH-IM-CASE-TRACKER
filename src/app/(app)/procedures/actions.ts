'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { requireContext } from '@/lib/context';
import { friendlyDbError, procedureSchema, readingSchema, type ProcedureInput, type ReadingInput } from '@/lib/validation';
import type { ActionResult } from '@/lib/types';

export async function logProcedureAction(input: ProcedureInput): Promise<ActionResult> {
  const ctx = await requireContext();
  if (!ctx.resident) return { ok: false, error: 'Only residents can log procedures.' };
  const parsed = procedureSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the form.' };
  const supabase = await createClient();
  const { error } = await supabase.from('procedure_logs').insert({ ...parsed.data, resident_id: ctx.resident.id });
  // 23505 = this exact submission was already saved (a retried request): treat as success.
  if (error && error.code !== '23505') {
    return { ok: false, error: friendlyDbError(error.message, 'The procedure could not be saved. Try again; your entry is still on this screen.') };
  }
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function logReadingAction(input: ReadingInput): Promise<ActionResult> {
  const ctx = await requireContext();
  if (!ctx.resident) return { ok: false, error: 'Only residents can log test interpretations.' };
  const parsed = readingSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the form.' };
  const supabase = await createClient();
  const { error } = await supabase.from('diagnostic_interpretations').insert({ ...parsed.data, resident_id: ctx.resident.id });
  if (error && error.code !== '23505') {
    return { ok: false, error: friendlyDbError(error.message, 'The interpretation could not be saved. Try again; your entry is still on this screen.') };
  }
  revalidatePath('/', 'layout');
  return { ok: true };
}
