'use client';
import { useSignedIn } from '@/components/AuthGate';
import { LoadFailed, PageLoading } from '@/components/Loading';
import { SetPasswordForm } from './SetPasswordForm';

export default function SetPasswordPage() {
  const state = useSignedIn();
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-5 shadow-sm">
        {state.status === 'ready' ? (
          <>
            <h1 className="text-lg font-bold text-ink">Set your password</h1>
            <p className="mb-4 mt-1 text-sm text-muted">Signed in as {state.ctx.email}</p>
            <SetPasswordForm />
          </>
        ) : state.status === 'error' ? (
          <LoadFailed message={state.message} retry={() => window.location.reload()} />
        ) : (
          <PageLoading />
        )}
      </div>
    </main>
  );
}
