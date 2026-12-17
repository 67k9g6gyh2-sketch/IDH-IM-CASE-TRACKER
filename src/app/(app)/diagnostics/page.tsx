import Link from 'next/link';
import { requireContext } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import { COMPONENT_STATUS, formatDate } from '@/lib/labels';
import { Badge, EmptyState, PageHeader, btn } from '@/components/ui';

export const metadata = { title: 'Diagnostic interpretation logbook' };

interface Row {
  id: string;
  performed_on: string;
  observed: boolean;
  explained_indication: boolean;
  interpreted: boolean;
  correlated_clinically: boolean;
  status: string;
  encounter_id: string | null;
  item: { name: string } | null;
}

export default async function DiagnosticsPage() {
  const ctx = await requireContext();
  if (!ctx.resident) return <EmptyState title="Interpretation logbooks belong to residents" />;
  const supabase = await createClient();
  const { data } = await supabase
    .from('diagnostic_interpretations')
    .select('id, performed_on, observed, explained_indication, interpreted, correlated_clinically, status, encounter_id, item:competency_items(name)')
    .eq('resident_id', ctx.resident.id)
    .order('performed_on', { ascending: false })
    .limit(200);
  const rows = (data ?? []) as unknown as Row[];
  return (
    <div>
      <PageHeader
        title="Diagnostic interpretation logbook"
        subtitle="Credit needs your own interpretation and clinical correlation, verified by a consultant."
        actions={<Link href="/diagnostics/new" className={btn.accent}>Log interpretation</Link>}
      />
      {rows.length === 0 ? (
        <EmptyState title="No interpretations logged yet" action={<Link href="/diagnostics/new" className={btn.accent}>Log an interpretation</Link>} />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {rows.map((r) => {
            const st = COMPONENT_STATUS[r.status] ?? { label: r.status, tone: 'neutral' as const };
            const did = [r.observed && 'observed', r.explained_indication && 'explained indication', r.interpreted && 'interpreted', r.correlated_clinically && 'correlated']
              .filter(Boolean)
              .join(', ');
            return (
              <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="font-medium text-ink">{r.item?.name}</div>
                  <div className="text-xs text-muted">{formatDate(r.performed_on)} · {did}</div>
                  {r.encounter_id ? <Link href={`/cases/${r.encounter_id}`} className="text-xs font-semibold text-accent">Open linked case</Link> : null}
                </div>
                <Badge tone={st.tone}>{st.label}</Badge>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
