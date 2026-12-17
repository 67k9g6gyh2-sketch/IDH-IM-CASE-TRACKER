'use client';
import { useActionState } from 'react';
import { setPassword, type PasswordState } from './actions';
import { btn, field, Notice } from '@/components/ui';

export function SetPasswordForm() {
  const [state, action, pending] = useActionState<PasswordState, FormData>(setPassword, {});
  return (
    <form action={action} className="space-y-4">
      <div>
        <label htmlFor="password" className={field.label}>New password</label>
        <input id="password" name="password" type="password" minLength={10} autoComplete="new-password" required className={field.input} />
        <p className={field.hint}>At least 10 characters.</p>
      </div>
      <div>
        <label htmlFor="confirm" className={field.label}>Repeat password</label>
        <input id="confirm" name="confirm" type="password" minLength={10} autoComplete="new-password" required className={field.input} />
      </div>
      {state.error ? <Notice tone="bad">{state.error}</Notice> : null}
      <button type="submit" disabled={pending} className={`${btn.primary} w-full`}>
        {pending ? 'Saving…' : 'Save password'}
      </button>
    </form>
  );
}
