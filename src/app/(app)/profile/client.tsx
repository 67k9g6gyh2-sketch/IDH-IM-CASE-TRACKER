'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase/browser';
import { must, signOut } from '@/lib/api';
import { useLoad } from '@/lib/use-load';
import { formatDate } from '@/lib/labels';
import { useAppContext } from '@/components/AuthGate';
import { Card, PageHeader, btn } from '@/components/ui';
import { ThemeToggle } from '@/components/ThemeToggle';

const YL = ['', 'YL I', 'YL II', 'YL III'];

export function ProfileView() {
  const ctx = useAppContext();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const residentId = ctx.resident?.id;
  const { data: history = [] } = useLoad(
    async () =>
      residentId
        ? ((must(await supabase().from('year_level_history').select('year_level, start_date, end_date').eq('resident_id', residentId).order('start_date')) ?? []) as {
            year_level: number;
            start_date: string;
            end_date: string | null;
          }[])
        : [],
    [residentId],
  );
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title={ctx.full_name} subtitle={ctx.email} />
      <Card title="Roles">
        <p className="text-sm capitalize text-ink">{ctx.roles.map((r) => r.replace(/_/g, ' ')).join(', ') || 'None assigned'}</p>
      </Card>
      {ctx.resident ? (
        <Card title="Training">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-xs text-muted">Year level</dt><dd className="text-ink">{YL[ctx.resident.year_level]}</dd></div>
            <div><dt className="text-xs text-muted">Cohort</dt><dd className="text-ink">{ctx.resident.cohort}</dd></div>
            <div><dt className="text-xs text-muted">Training start</dt><dd className="text-ink">{formatDate(ctx.resident.training_start)}</dd></div>
            <div><dt className="text-xs text-muted">Current rotation</dt><dd className="text-ink">{ctx.resident.rotation?.service ?? '—'}</dd></div>
          </dl>
          {history.length ? (
            <ul className="mt-3 space-y-1 text-xs text-muted">
              {history.map((h) => (
                <li key={h.year_level}>{YL[h.year_level]}: {formatDate(h.start_date)} – {h.end_date ? formatDate(h.end_date) : 'present'}</li>
              ))}
            </ul>
          ) : null}
        </Card>
      ) : null}
      <Card title="Appearance">
        <ThemeToggle />
      </Card>
      <button
        type="button"
        disabled={leaving}
        className={`${btn.secondary} w-full`}
        onClick={async () => {
          setLeaving(true);
          await signOut();
          router.replace('/login');
        }}
      >
        {leaving ? 'Signing out…' : 'Sign out'}
      </button>
    </div>
  );
}
