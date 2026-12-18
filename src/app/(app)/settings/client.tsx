'use client';
import Link from 'next/link';
import { hasRole, isProgramOfficer } from '@/lib/context';
import { useAppContext } from '@/components/AuthGate';
import { Card, PageHeader, btn } from '@/components/ui';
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
        </Card>
      ) : null}
      <p className="text-xs text-muted">Notification preferences arrive with reminders in Phase 2.</p>
    </div>
  );
}
