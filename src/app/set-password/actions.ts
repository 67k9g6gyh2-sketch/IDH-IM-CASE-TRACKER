'use server';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export type PasswordState = { error?: string };

export async function setPassword(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  const password = String(formData.get('password') ?? '');
  const confirm = String(formData.get('confirm') ?? '');
  if (password.length < 10) return { error: 'Use at least 10 characters.' };
  if (password !== confirm) return { error: 'The two passwords do not match.' };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: 'The password could not be saved. Open the link from your email again.' };
  redirect('/');
}
