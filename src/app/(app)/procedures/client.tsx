'use client';
import Link from 'next/link';
import { supabase } from '@/lib/supabase/browser';
import { must } from '@/lib/api';
import { caseHref } from '@/lib/base-path';
import { useLoad } from '@/lib/use-load';
import { useAppContext } from '@/components/AuthGate';
import { Loaded } from '@/components/Loading';
import { COMPONENT_STATUS, PROCEDURE_PARTICIPATION, formatDate, type Participation } from '@/lib/labels';
import { Badge, EmptyState, PageHeader, btn } from '@/components/ui';

interface Row {
  id: string;
  performed_on: string;
  participation: Participation;
  verified_participation: Participation | null;
  status: string;
  attempts: number | null;
  outcome: string | null;
  encounter_id: string | null;
  item: { name: string } | null;
}

async function loadProcedures(residentId: string) {
  const res = await supabase()
    .from('procedure_logs')
    .select('id, performed_on, participation, verified_participation, status, attempts, outcome, encounter_id, item:competency_items(name)')
    .eq('resident_id', residentId)
    .order('performed_on', { ascending: false })
    .limit(200);
  return (must(res) ?? []) as unknown as Row[];
}

export function ProceduresView() {
  const ctx = useAppContext();
  const residentId = ctx.resident?.id ?? '';
  const state = useLoad(() => loadProcedures(residentId), [residentId]);
  if (!ctx.resident) return <EmptyState title="Procedure logbooks belong to residents" />;
  return <Loaded state={state}>{(rows) => <ProcedureList rows={rows} />}</Loaded>;
}

function ProcedureList({ rows }: { rows: Row[] }) {
  return (
    <div>
      <PageHeader
        title="Procedure logbook"
        subtitle="Observed, assisted and performed procedures are kept apart; only verified entries count."
        actions={<Link href="/procedures/new" className={btn.accent}>Log procedure</Link>}
      />
      {rows.length === 0 ? (
        <EmptyState title="No procedures logged yet" action={<Link href="/procedures/new" className={btn.accent}>Log a procedure</Link>} />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {rows.map((r) => {
            const st = COMPONENT_STATUS[r.status] ?? { label: r.status, tone: 'neutral' as const };
            return (
              <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="font-medium text-ink">{r.item?.name}</div>
                  <div className="text-xs text-muted">
                    {formatDate(r.performed_on)} · {PROCEDURE_PARTICIPATION[r.verified_participation ?? r.participation]}
                    {r.verified_participation && r.verified_participation !== r.participation ? ' (as verified)' : ''}
                    {r.attempts ? ` · ${r.attempts} attempt${r.attempts > 1 ? 's' : ''}` : ''}
                  </div>
                  {r.encounter_id ? <Link href={caseHref(r.encounter_id)} className="text-xs font-semibold text-accent">Open linked case</Link> : null}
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
