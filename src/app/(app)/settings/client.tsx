'use client';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { hasRole, isProgramOfficer } from '@/lib/context';
import { loadAdminCanReview, setAdminCanReview } from '@/lib/review';
import { refreshData, useLoad } from '@/lib/use-load';
import { useAppContext } from '@/components/AuthGate';
import { Card, Notice, PageHeader, btn } from '@/components/ui';
import { ThemeToggle } from '@/components/ThemeToggle';

export function SettingsView() {
  const ctx = useAppContext();
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="Settings" />
      <Card title="Appearance">
        <ThemeToggle />
      </Card>
      {isProgramOfficer(ctx) || hasRole(ctx, 'system_admin') ? (
        <Card title="Curriculum">
          <p className="mb-3 text-sm text-muted">Review and approve which Annex A competencies are suggested for each diagnosis.</p>
          <Link href="/settings/mappings" className={btn.secondary}>Diagnosis → competency mappings</Link>
        </Card>
      ) : null}
      {hasRole(ctx, 'system_admin') ? (
        <Card title="Administration">
          <Link href="/admin/users" className={btn.secondary}>Accounts and roles</Link>
          <AdminReviewSetting />
        </Card>
      ) : null}
      <p className="text-xs text-muted">Updates (returned entries, verified cases, conference duties) appear on your dashboard. Email reminders are not set up.</p>
    </div>
  );
}

function AdminReviewSetting() {
  const state = useLoad(loadAdminCanReview, []);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const on = state.data === true;
  return (
    <div className="mt-4 border-t border-line pt-4">
      <label className="flex items-start gap-3 text-sm text-ink">
        <input
          type="checkbox"
          className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--accent)]"
          checked={on}
          disabled={pending || state.data === undefined}
          onChange={(e) =>
            start(async () => {
              setError(null);
              const r = await setAdminCanReview(e.target.checked);
              if (!r.ok) setError(r.error);
              refreshData();
            })
          }
        />
        <span>
          <span className="font-semibold">System administrators may review entries</span>
          <span className="block text-xs text-muted">
            When on, administrators can read residents’ entries and verify, return or reject them like a Training Officer. Nobody can review their own entries.
          </span>
        </span>
      </label>
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </div>
  );
}
