'use client';
import { useActionState, useState } from 'react';
import { inviteUser } from '@/lib/api';
import { refreshData } from '@/lib/use-load';
import { btn, field, Notice } from './ui';

type InviteState = { error?: string; message?: string };

async function submitInvite(_prev: InviteState, fd: FormData): Promise<InviteState> {
  const text = (k: string) => {
    const v = fd.get(k);
    return typeof v === 'string' && v.trim() ? v.trim() : undefined;
  };
  const roles = fd.getAll('roles').map(String);
  if (!text('full_name') || !text('email')) return { error: 'Enter the full name and email.' };
  if (roles.length === 0) return { error: 'Choose at least one role.' };
  const r = await inviteUser({
    email: text('email')!,
    full_name: text('full_name')!,
    roles,
    cohort: text('cohort'),
    year_level: text('year_level') ? Number(text('year_level')) : undefined,
    training_start: text('training_start'),
    subspecialty_id: text('subspecialty_id') ? Number(text('subspecialty_id')) : undefined,
    departmental_role: text('departmental_role'),
  });
  if (!r.ok) return { error: r.error };
  refreshData();
  return { message: r.data?.message ?? 'Invitation sent.' };
}

const ROLE_LABELS: [string, string][] = [
  ['resident', 'Resident'],
  ['consultant', 'Consultant'],
  ['chief_resident', 'Chief Resident'],
  ['training_officer', 'Training Officer'],
  ['assistant_training_officer', 'Assistant Training Officer'],
  ['chairman', 'Chairman'],
  ['system_admin', 'System Administrator'],
];

export function InviteForm({
  subspecialties,
  today,
}: {
  subspecialties: { id: number; name: string }[];
  today: string;
}) {
  const [state, formAction, pending] = useActionState<InviteState, FormData>(submitInvite, {});
  const [roles, setRoles] = useState<string[]>([]);
  const toggle = (r: string, on: boolean) => setRoles((cur) => (on ? [...cur, r] : cur.filter((x) => x !== r)));
  return (
    <form action={formAction} className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="full_name" className={field.label}>Full name</label>
          <input id="full_name" name="full_name" required className={field.input} />
        </div>
        <div>
          <label htmlFor="email" className={field.label}>Email</label>
          <input id="email" name="email" type="email" required className={field.input} />
        </div>
      </div>
      <fieldset>
        <legend className={field.label}>Roles</legend>
        <div className="mt-1 grid gap-1 sm:grid-cols-2">
          {ROLE_LABELS.map(([v, l]) => (
            <label key={v} className="flex min-h-11 items-center gap-3 text-sm text-ink">
              <input type="checkbox" name="roles" value={v} checked={roles.includes(v)} onChange={(e) => toggle(v, e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
              {l}
            </label>
          ))}
        </div>
      </fieldset>
      {roles.includes('resident') ? (
        <div className="grid grid-cols-1 gap-3 rounded-lg border border-line p-3 sm:grid-cols-3">
          <div>
            <label htmlFor="cohort" className={field.label}>Cohort</label>
            <input id="cohort" name="cohort" placeholder="e.g. Batch 2026" required className={field.input} />
          </div>
          <div>
            <label htmlFor="year_level" className={field.label}>Year level</label>
            <select id="year_level" name="year_level" required className={field.input} defaultValue="1">
              <option value="1">YL I</option>
              <option value="2">YL II</option>
              <option value="3">YL III</option>
            </select>
          </div>
          <div>
            <label htmlFor="training_start" className={field.label}>Training start</label>
            <input id="training_start" name="training_start" type="date" max={today} required className={field.input} />
          </div>
        </div>
      ) : null}
      {roles.includes('consultant') ? (
        <div className="grid grid-cols-1 gap-3 rounded-lg border border-line p-3 sm:grid-cols-2">
          <div>
            <label htmlFor="subspecialty_id" className={field.label}>Subspecialty</label>
            <select id="subspecialty_id" name="subspecialty_id" className={field.input}>
              <option value="">General Internal Medicine / not listed</option>
              {subspecialties.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="departmental_role" className={field.label}>Departmental role</label>
            <input id="departmental_role" name="departmental_role" placeholder="e.g. Active consultant" className={field.input} />
          </div>
        </div>
      ) : null}
      {state.error ? <Notice tone="bad">{state.error}</Notice> : null}
      {state.message ? <Notice tone="good">{state.message}</Notice> : null}
      <button type="submit" disabled={pending} className={btn.primary}>
        {pending ? 'Sending invitation…' : 'Send invitation'}
      </button>
    </form>
  );
}
