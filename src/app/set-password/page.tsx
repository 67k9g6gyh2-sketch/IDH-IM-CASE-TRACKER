import type { Metadata } from 'next';
import { requireContext } from '@/lib/context';
import { SetPasswordForm } from './SetPasswordForm';

export const metadata: Metadata = { title: 'Set password' };

export default async function SetPasswordPage() {
  const ctx = await requireContext();
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-5 shadow-sm">
        <h1 className="text-lg font-bold text-ink">Set your password</h1>
        <p className="mb-4 mt-1 text-sm text-muted">Signed in as {ctx.email}</p>
        <SetPasswordForm />
      </div>
    </main>
  );
}
