'use server';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { z } from 'zod';
import { requireContext, hasRole, type Role } from '@/lib/context';
import { createAdminClient } from '@/lib/supabase/admin';
import { todayInManila } from '@/lib/labels';

export type InviteState = { error?: string; message?: string };

const ROLES: Role[] = ['resident', 'consultant', 'chief_resident', 'training_officer', 'assistant_training_officer', 'chairman', 'system_admin'];

const inviteSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
    full_name: z.string().trim().min(3, 'Enter the full name.').max(120),
    roles: z.array(z.enum(ROLES as [Role, ...Role[]])).min(1, 'Choose at least one role.'),
    cohort: z.string().trim().max(60).optional(),
    year_level: z.coerce.number().int().min(1).max(3).optional(),
    training_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    subspecialty_id: z.coerce.number().int().positive().optional(),
    departmental_role: z.string().trim().max(80).optional(),
  })
  .refine((v) => !v.roles.includes('resident') || (v.cohort && v.year_level && v.training_start), {
    message: 'Residents need a cohort, year level and training start date.',
  });

async function requireAdmin() {
  const ctx = await requireContext();
  if (!hasRole(ctx, 'system_admin')) throw new Error('Only the system administrator can manage accounts.');
  return ctx;
}

export async function inviteUserAction(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const ctx = await requireAdmin();
  const parsed = inviteSchema.safeParse({
    email: formData.get('email'),
    full_name: formData.get('full_name'),
    roles: formData.getAll('roles'),
    cohort: formData.get('cohort') || undefined,
    year_level: formData.get('year_level') || undefined,
    training_start: formData.get('training_start') || undefined,
    subspecialty_id: formData.get('subspecialty_id') || undefined,
    departmental_role: formData.get('departmental_role') || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check the form.' };
  const v = parsed.data;
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch (e) {
    return { error: (e as Error).message };
  }
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? (await headers()).get('origin') ?? '';
  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(v.email, {
    data: { full_name: v.full_name },
    redirectTo: `${site}/auth/confirm?next=/set-password`,
  });
  if (inviteError || !invited?.user) {
    return { error: inviteError?.message?.includes('already') ? 'An account with that email already exists.' : 'The invitation could not be sent.' };
  }
  const userId = invited.user.id;
  // The database trigger creates the profile; make sure the name is the one entered here.
  await admin.from('profiles').upsert({ id: userId, full_name: v.full_name, email: v.email }, { onConflict: 'id' });
  const roleRows = v.roles.map((role) => ({ user_id: userId, role, granted_by: ctx.user_id }));
  const { error: roleError } = await admin.from('user_roles').insert(roleRows);
  if (roleError) return { error: 'The account was created but its roles could not be saved. Add them again.' };

  if (v.roles.includes('resident')) {
    const { data: cohort } = await admin
      .from('training_cohorts')
      .upsert({ name: v.cohort!, start_year: Number(v.training_start!.slice(0, 4)) }, { onConflict: 'name' })
      .select('id')
      .single();
    const { data: res, error: resError } = await admin
      .from('residents')
      .insert({ user_id: userId, cohort_id: cohort?.id, current_year_level: v.year_level, training_start: v.training_start })
      .select('id')
      .single();
    if (resError || !res) return { error: 'The account was created but the resident record could not be saved.' };
    await admin.from('year_level_history').insert({ resident_id: res.id, year_level: v.year_level, start_date: v.training_start, recorded_by: ctx.user_id });
  }
  if (v.roles.includes('consultant')) {
    await admin.from('consultants').insert({
      user_id: userId,
      full_name: v.full_name,
      subspecialty_id: v.subspecialty_id ?? null,
      departmental_role: v.departmental_role ?? null,
    });
  }
  revalidatePath('/admin/users');
  return { message: `Invitation sent to ${v.email}.` };
}

export async function deactivateUserAction(formData: FormData) {
  const ctx = await requireAdmin();
  const userId = String(formData.get('user_id') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(userId) || userId === ctx.user_id) return;
  const admin = createAdminClient();
  await admin.from('profiles').update({ is_active: false, deactivated_at: new Date().toISOString() }).eq('id', userId);
  await admin.from('user_roles').update({ valid_to: todayInManila() }).eq('user_id', userId).is('valid_to', null);
  await admin.from('consultants').update({ is_active: false }).eq('user_id', userId);
  await admin.auth.admin.updateUserById(userId, { ban_duration: '876000h' });
  revalidatePath('/admin/users');
}
