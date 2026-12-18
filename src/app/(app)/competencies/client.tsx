'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase/browser';
import { must } from '@/lib/api';
import { useLoad } from '@/lib/use-load';
import { useAppContext } from '@/components/AuthGate';
import { Loaded } from '@/components/Loading';
import { BANDS, formatDate, type Band } from '@/lib/labels';
import type { GroupProgress } from '@/lib/types';
import { BandChip, EmptyState, ExposureBar, PageHeader, cx } from '@/components/ui';

const SHOW = [
  ['all', 'All targets'],
  ['unmet', 'Unmet'],
  ['met', 'Met'],
  ['none', 'No numerical target'],
] as const;

async function loadProgress(residentId: string, versionId: string) {
  const sb = supabase();
  const [progress, domains] = await Promise.all([
    sb.rpc('resident_group_progress', { p_resident: residentId, p_version: versionId }),
    sb.from('subspecialties').select('code, name').order('id'),
  ]);
  return { all: (must(progress) ?? []) as GroupProgress[], domainRows: (must(domains) ?? []) as { code: string; name: string }[] };
}

export function CompetenciesView() {
  const ctx = useAppContext();
  const params = useSearchParams();
  const sp = { show: params.get('show') ?? undefined, domain: params.get('domain') ?? undefined };
  const residentId = ctx.resident?.id ?? '';
  const versionId = ctx.curriculum?.id ?? '';
  const state = useLoad(() => loadProgress(residentId, versionId), [residentId, versionId]);
  if (!residentId || !versionId) return <EmptyState title="Competency tracking is for residents">Departmental views arrive in Phase 4.</EmptyState>;
  return <Loaded state={state}>{(data) => <Competencies sp={sp} {...data} />}</Loaded>;
}

function Competencies({ sp, all, domainRows }: { sp: { show?: string; domain?: string } } & Awaited<ReturnType<typeof loadProgress>>) {
  const show = SHOW.find(([k]) => k === sp.show)?.[0] ?? 'all';
  const codeByName = new Map(domainRows.map((d) => [d.name, d.code]));
  const filtered = all.filter((g) => {
    if (sp.domain && codeByName.get(g.domain) !== sp.domain) return false;
    if (show === 'unmet') return g.target_kind === 'numeric' && (g.remaining ?? 0) > 0;
    if (show === 'met') return g.target_kind === 'numeric' && (g.remaining ?? 1) === 0;
    if (show === 'none') return g.target_kind !== 'numeric';
    return true;
  });
  // Unmet list is prioritized: most encounters still needed first.
  if (show === 'unmet') filtered.sort((a, b) => (b.remaining ?? 0) - (a.remaining ?? 0) || (a.completion ?? 0) - (b.completion ?? 0));
  const byDomain = new Map<string, GroupProgress[]>();
  for (const g of filtered) byDomain.set(g.domain, [...(byDomain.get(g.domain) ?? []), g]);
  const query = (k: string, d?: string) => {
    const p = new URLSearchParams();
    if (k !== 'all') p.set('show', k);
    if (d) p.set('domain', d);
    const s = p.toString();
    return s ? `/competencies?${s}` : '/competencies';
  };

  return (
    <div>
      <PageHeader
        title="Competency gaps"
        subtitle="Verified qualifying cases against Annex A 2026 recommended minimums, cumulative across residency."
      />
      <div className="mb-3 flex flex-wrap gap-2">
        {SHOW.map(([k, label]) => (
          <Link
            key={k}
            href={query(k, sp.domain)}
            aria-current={show === k ? 'page' : undefined}
            className={cx('flex min-h-10 items-center rounded-full border px-4 text-sm font-semibold', show === k ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-ink')}
          >
            {label}
          </Link>
        ))}
        {sp.domain ? (
          <Link href={query(show)} className="flex min-h-10 items-center rounded-full border border-line bg-surface px-4 text-sm font-semibold text-accent">
            All domains ✕
          </Link>
        ) : null}
      </div>
      <div className="mb-4 flex flex-wrap gap-1.5 text-xs" aria-label="Colour key">
        {(Object.keys(BANDS) as Band[]).map((b) => (
          <BandChip key={b} band={b} />
        ))}
        <span className="self-center text-muted">Colours show numerical exposure only, not clinical competence.</span>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="Nothing to show for this filter" />
      ) : (
        <div className="space-y-3">
          {[...byDomain.entries()].map(([domain, groups]) => {
            const numeric = groups.filter((g) => g.target_kind === 'numeric');
            const met = numeric.filter((g) => (g.remaining ?? 1) === 0).length;
            return (
              <details key={domain} open={!!sp.domain || byDomain.size === 1} className="group rounded-xl border border-line bg-surface">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
                  <span className="font-semibold text-ink">{domain}</span>
                  <span className="text-xs text-muted">
                    {met}/{numeric.length} met · {groups.length} shown
                  </span>
                </summary>
                <ul className="divide-y divide-line border-t border-line">
                  {groups.map((g) => (
                    <li key={g.group_id} className="px-4 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-ink">{g.source_text}</div>
                          <div className="text-xs text-muted">
                            {g.group_code}
                            {g.category ? ` · ${g.category}` : ''}
                          </div>
                        </div>
                        <BandChip band={g.status_band}>
                          {g.target_kind === 'numeric' ? `${g.verified_count}/${g.recommended_minimum}` : g.target_kind === 'not_applicable' ? 'N/A' : 'No number'}
                        </BandChip>
                      </div>
                      {g.target_kind === 'numeric' ? (
                        <div className="mt-2 space-y-1">
                          <ExposureBar pct={g.completion} band={g.status_band} />
                          <div className="flex flex-wrap gap-x-4 text-xs text-muted">
                            <span>{g.completion ?? 0}%</span>
                            <span>{g.remaining} remaining</span>
                            <span>YL I {g.yl1} · YL II {g.yl2} · YL III {g.yl3}</span>
                            {g.pending_count ? <span>{g.pending_count} pending review</span> : null}
                            {g.last_verified ? <span>Last verified {formatDate(g.last_verified)}</span> : null}
                          </div>
                        </div>
                      ) : (
                        <p className="mt-1 text-xs text-muted">
                          {g.target_kind === 'not_applicable' ? 'Qualitative competency (N/A in Annex A).' : 'No number printed in Annex A; awaiting Training Officer decision.'}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}
        </div>
      )}
    </div>
  );
}
