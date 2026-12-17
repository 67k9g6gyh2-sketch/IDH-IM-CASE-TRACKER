import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export type Role =
  | 'resident'
  | 'consultant'
  | 'chief_resident'
  | 'training_officer'
  | 'assistant_training_officer'
  | 'chairman'
  | 'system_admin';

export interface AppContext {
  user_id: string;
  full_name: string;
  email: string;
  is_active: boolean;
  roles: Role[];
  resident: {
    id: string;
    year_level: number;
    cohort: string;
    training_start: string;
    status: string;
    rotation: { id: number; service: string; start: string; end: string } | null;
  } | null;
  consultant: { id: string; full_name: string } | null;
  curriculum: { id: string; code: string; status: string } | null;
}

/** The signed-in user's profile, roles and training details (one database call per request). */
export const getContext = cache(async (): Promise<AppContext | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase.rpc('my_context');
  if (error || !data) return null;
  return data as AppContext;
});

/** Same as getContext, but sends signed-out or deactivated users to the sign-in page. */
export async function requireContext(): Promise<AppContext> {
  const ctx = await getContext();
  if (!ctx || !ctx.is_active) redirect('/login');
  return ctx;
}

export function hasRole(ctx: AppContext, ...roles: Role[]): boolean {
  return ctx.roles.some((r) => roles.includes(r));
}

export const isProgramReader = (ctx: AppContext) =>
  hasRole(ctx, 'training_officer', 'assistant_training_officer', 'chief_resident');
export const isProgramOfficer = (ctx: AppContext) => hasRole(ctx, 'training_officer', 'assistant_training_officer');
