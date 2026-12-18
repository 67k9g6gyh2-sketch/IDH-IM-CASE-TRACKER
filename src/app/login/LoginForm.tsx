'use client';
import { useActionState, useState } from 'react';
import { useRouter } from 'next/navigation';
import { sendPasswordReset, signIn } from '@/lib/api';
import { btn, field, Notice } from '@/components/ui';

type AuthFormState = { error?: string; message?: string };

export function LoginForm({ next, linkError }: { next: string; linkError: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<'signin' | 'reset'>('signin');
  const [signInState, signInAction, signingIn] = useActionState<AuthFormState, FormData>(async (_prev, fd) => {
    const r = await signIn(String(fd.get('email') ?? ''), String(fd.get('password') ?? ''));
    if (!r.ok) return { error: r.error };
    router.replace(next);
    return {};
  }, {});
  const [resetState, resetAction, resetting] = useActionState<AuthFormState, FormData>(async (_prev, fd) => {
    const r = await sendPasswordReset(String(fd.get('email') ?? ''));
    return r.ok ? { message: r.data?.message } : { error: r.error };
  }, {});

  if (mode === 'reset') {
    return (
      <form action={resetAction} className="space-y-4">
        <div>
          <label htmlFor="email" className={field.label}>Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required className={field.input} />
        </div>
        {resetState.error ? <Notice tone="bad">{resetState.error}</Notice> : null}
        {resetState.message ? <Notice tone="good">{resetState.message}</Notice> : null}
        <button type="submit" disabled={resetting} className={`${btn.primary} w-full`}>
          {resetting ? 'Sending…' : 'Send reset link'}
        </button>
        <button type="button" onClick={() => setMode('signin')} className={`${btn.ghost} w-full`}>
          Back to sign in
        </button>
      </form>
    );
  }

  return (
    <form action={signInAction} className="space-y-4">
      {linkError ? <Notice tone="warn">That sign-in link has expired or was already used. Sign in, or request a new link.</Notice> : null}
      <div>
        <label htmlFor="email" className={field.label}>Email</label>
        <input id="email" name="email" type="email" autoComplete="username" required className={field.input} />
      </div>
      <div>
        <label htmlFor="password" className={field.label}>Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required className={field.input} />
      </div>
      {signInState.error ? <Notice tone="bad">{signInState.error}</Notice> : null}
      <button type="submit" disabled={signingIn} className={`${btn.primary} w-full`}>
        {signingIn ? 'Signing in…' : 'Sign in'}
      </button>
      <button type="button" onClick={() => setMode('reset')} className={`${btn.ghost} w-full`}>
        Forgot password?
      </button>
    </form>
  );
}
