import { supabase } from '@/lib/supabase/browser';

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

/**
 * The signed-in user's profile, roles and training details, or null when nobody is signed in.
 * Throws only when the database cannot be reached, so callers can offer a retry instead of a sign-out.
 */
export async function loadContext(): Promise<AppContext | null> {
  const sb = supabase();
  const {
    data: { session },
  } = await sb.auth.getSession();
  if (!session) return null;
  const { data, error } = await sb.rpc('my_context');
  if (error) {
    if (error.code === 'PGRST301' || /jwt/i.test(error.message)) return null; // expired or revoked session
    throw new Error('The database could not be reached. Check your connection and try again.');
  }
  return (data as AppContext | null) ?? null;
}

export function hasRole(ctx: AppContext, ...roles: Role[]): boolean {
  return ctx.roles.some((r) => roles.includes(r));
}

export const isProgramReader = (ctx: AppContext) =>
  hasRole(ctx, 'training_officer', 'assistant_training_officer', 'chief_resident');
export const isProgramOfficer = (ctx: AppContext) => hasRole(ctx, 'training_officer', 'assistant_training_officer');
