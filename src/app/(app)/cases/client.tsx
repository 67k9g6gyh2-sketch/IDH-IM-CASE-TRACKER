'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase/browser';
import { must, primaryDiagnosis } from '@/lib/api';
import { caseHref } from '@/lib/base-path';
import { useLoad } from '@/lib/use-load';
import { ENTRY_STATUS, formatDate, settingLabel } from '@/lib/labels';
import { useAppContext } from '@/components/AuthGate';
import { Loaded } from '@/components/Loading';
import { Badge, EmptyState, PageHeader, btn, cx } from '@/components/ui';

const FILTERS: [string, string, string[] | null][] = [
  ['all', 'All', null],
  ['draft', 'Drafts', ['draft']],
  ['pending', 'Pending', ['submitted', 'pending_review']],
  ['returned', 'Returned', ['returned', 'amendment_requested']],
  ['verified', 'Verified', ['verified', 'partially_verified', 'amended_reverified']],
];

interface Row {
  id: string;
  encounter_date: string;
  status: string;
  setting: string;
  year_level_at_encounter: number;
  episode: { reference_code: string } | null;
  encounter_diagnoses: { is_primary: boolean; free_text: string | null; term: { label: string } | null }[];
  encounter_competency_links: { status: string }[];
}

const pageSize = 30;

async function loadCases(residentId: string, statuses: string[] | null, page: number) {
  let query = supabase()
    .from('resident_encounters')
    .select(
      'id, encounter_date, status, setting, year_level_at_encounter, episode:clinical_episodes(reference_code), encounter_diagnoses(is_primary, free_text, term:diagnosis_terms(label)), encounter_competency_links(status)',
      { count: 'exact' },
    )
    .eq('resident_id', residentId)
    .is('archived_at', null)
    .order('encounter_date', { ascending: false })
    .order('created_at', { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (statuses) query = query.in('status', statuses);
  const res = await query;
  return { rows: (must(res) ?? []) as unknown as Row[], count: res.count ?? 0 };
}

export function CasesView() {
  const ctx = useAppContext();
  const sp = useSearchParams();
  const active = FILTERS.find(([k]) => k === sp.get('status')) ?? FILTERS[0];
  const page = Math.max(1, Number(sp.get('page')) || 1);
  const residentId = ctx.resident?.id ?? '';
  const state = useLoad(() => loadCases(residentId, active[2], page), [residentId, active[0], page]);
  if (!ctx.resident) return <EmptyState title="Case logbooks belong to residents">Reviewing residents’ cases arrives in Phase 3.</EmptyState>;
  return <Loaded state={state}>{({ rows, count }) => <CasesList rows={rows} count={count} active={active} page={page} />}</Loaded>;
}

function CasesList({ rows, count, active, page }: { rows: Row[]; count: number; active: (typeof FILTERS)[number]; page: number }) {
  const pages = Math.max(1, Math.ceil(count / pageSize));
  return (
    <div>
      <PageHeader title="Clinical cases" subtitle={`${count} ${active[0] === 'all' ? 'entries' : active[1].toLowerCase()}`} actions={<Link href="/cases/new" className={btn.accent}>Log new case</Link>} />
      <nav className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1" aria-label="Filter by status">
        {FILTERS.map(([k, label]) => (
          <Link
            key={k}
            href={k === 'all' ? '/cases' : `/cases?status=${k}`}
            aria-current={active[0] === k ? 'page' : undefined}
            className={cx('flex min-h-10 shrink-0 items-center rounded-full border px-4 text-sm font-semibold', active[0] === k ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-ink')}
          >
            {label}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState title="No cases here yet" action={<Link href="/cases/new" className={btn.accent}>Log a case</Link>} />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {rows.map((r) => {
            const st = ENTRY_STATUS[r.status] ?? { label: r.status, tone: 'neutral' as const };
            const verified = r.encounter_competency_links.filter((l) => l.status === 'verified').length;
            return (
              <li key={r.id}>
                <Link href={caseHref(r.id)} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-ink">{primaryDiagnosis(r.encounter_diagnoses) ?? 'No diagnosis yet'}</div>
                    <div className="text-xs text-muted">
                      {formatDate(r.encounter_date)} · <span className="font-mono">{r.episode?.reference_code}</span> · {settingLabel(r.setting)}
                    </div>
                    <div className="text-xs text-muted">
                      {r.encounter_competency_links.length} competencies{verified ? ` · ${verified} verified` : ''}
                    </div>
                  </div>
                  <Badge tone={st.tone}>{st.label}</Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {pages > 1 ? (
        <div className="mt-4 flex items-center justify-between text-sm">
          {page > 1 ? <Link className={btn.secondary} href={`/cases?${new URLSearchParams({ ...(active[0] !== 'all' ? { status: active[0] } : {}), page: String(page - 1) })}`}>Newer</Link> : <span />}
          <span className="text-muted">Page {page} of {pages}</span>
          {page < pages ? <Link className={btn.secondary} href={`/cases?${new URLSearchParams({ ...(active[0] !== 'all' ? { status: active[0] } : {}), page: String(page + 1) })}`}>Older</Link> : <span />}
        </div>
      ) : null}
    </div>
  );
}
