import { requireContext } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import { formatDate } from '@/lib/labels';
import { Card, PageHeader, btn } from '@/components/ui';
import { ThemeToggle } from '@/components/ThemeToggle';
import { signOut } from '@/app/login/actions';

export const metadata = { title: 'Profile' };

const YL = ['', 'YL I', 'YL II', 'YL III'];

export default async function ProfilePage() {
  const ctx = await requireContext();
  const supabase = await createClient();
  const history = ctx.resident
    ? ((await supabase.from('year_level_history').select('year_level, start_date, end_date').eq('resident_id', ctx.resident.id).order('start_date')).data ?? [])
    : [];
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
              {(history as { year_level: number; start_date: string; end_date: string | null }[]).map((h) => (
                <li key={h.year_level}>{YL[h.year_level]}: {formatDate(h.start_date)} – {h.end_date ? formatDate(h.end_date) : 'present'}</li>
              ))}
            </ul>
          ) : null}
        </Card>
      ) : null}
      <Card title="Appearance">
        <ThemeToggle />
      </Card>
      <form action={signOut}>
        <button type="submit" className={`${btn.secondary} w-full`}>Sign out</button>
      </form>
    </div>
  );
}
