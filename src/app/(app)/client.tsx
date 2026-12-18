'use client';
import Link from 'next/link';
import { hasRole, isProgramReader, type AppContext } from '@/lib/context';
import { supabase } from '@/lib/supabase/browser';
import { LOAD_FAILED, must } from '@/lib/api';
import { caseHref } from '@/lib/base-path';
import { useLoad } from '@/lib/use-load';
import { bandFor, COMPONENT_STATUS, ENTRY_STATUS, formatDate } from '@/lib/labels';
import type { GroupProgress } from '@/lib/types';
import { loadConferenceSummary } from '@/lib/conferences';
import { countQueue } from '@/lib/review';
import { useAppContext } from '@/components/AuthGate';
import { NotificationsCard } from '@/components/Notifications';
import { Loaded } from '@/components/Loading';
import { Badge, BandChip, Card, EmptyState, ExposureBar, PageHeader, Stat, btn } from '@/components/ui';

const YL = ['', 'YL I', 'YL II', 'YL III'];

interface DashboardData {
  encounters_total: number;
  encounters_verified: number;
  encounters_pending: number;
  encounters_returned: number;
  drafts: number;
  procedures_verified: number;
  procedures_pending: number;
  procedures_performed: number;
  readings_verified: number;
  readings_pending: number;
  recent: { kind: 'case' | 'procedure' | 'reading'; id: string; date: string; status: string; label: string }[];
  feedback: { at: string; action: string; feedback: string; subject: string; subject_id: string; reviewer: string }[];
}

interface DomainProgress {
  domain_code: string;
  domain: string;
  numeric_targets: number;
  targets_met: number;
  completion: number | null;
  verified_units: number;
  pending_units: number;
}

export function DashboardView() {
  const ctx = useAppContext();
  if (ctx.resident && ctx.curriculum) return <ResidentDashboard ctx={ctx} />;
  return <StaffDashboard ctx={ctx} />;
}

async function loadResidentDashboard(residentId: string, version: string) {
  const sb = supabase();
  const [dash, summary, domains, groups] = await Promise.all([
    sb.rpc('resident_dashboard'),
    sb.rpc('resident_summary', { p_resident: residentId, p_version: version }),
    sb.rpc('resident_domain_progress', { p_resident: residentId, p_version: version }),
    sb.rpc('resident_group_progress', { p_resident: residentId, p_version: version }),
  ]);
  const [conferences, reviews] = await Promise.all([loadConferenceSummary(residentId), countQueue()]);
  return { dash: must(dash), summary: must(summary), domains: must(domains), groups: must(groups), conferences, reviews };
}

function ResidentDashboard({ ctx }: { ctx: AppContext }) {
  const resident = ctx.resident!;
  const state = useLoad(() => loadResidentDashboard(resident.id, ctx.curriculum!.id), [resident.id, ctx.curriculum!.id]);
  return <Loaded state={state}>{(data) => <ResidentDashboardBody ctx={ctx} {...data} />}</Loaded>;
}

function ResidentDashboardBody({ ctx, dash, summary, domains, groups, conferences, reviews }: { ctx: AppContext } & Awaited<ReturnType<typeof loadResidentDashboard>>) {
  const resident = ctx.resident!;
  const d = (dash ?? {}) as Partial<DashboardData>;
  const s = (Array.isArray(summary) ? summary[0] : summary) as
    | { numeric_targets: number; targets_met: number; numerical_exposure_completion: number | null; qualitative_targets: number; pending_components: number }
    | undefined;
  const domainRows = (domains ?? []) as DomainProgress[];
  // Prioritized unmet targets: most encounters still needed first, then lowest completion.
  const outstanding = ((groups ?? []) as GroupProgress[])
    .filter((g) => g.target_kind === 'numeric' && (g.remaining ?? 0) > 0)
    .sort((a, b) => (b.remaining ?? 0) - (a.remaining ?? 0) || (a.completion ?? 0) - (b.completion ?? 0))
    .slice(0, 6);
  const overall = s?.numerical_exposure_completion ?? 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Hello, ${ctx.full_name.split(' ')[0]}`}
        subtitle={
          <>
            {YL[resident.year_level]} · {resident.cohort}
            {resident.rotation ? <> · Rotation: {resident.rotation.service}</> : null}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Link href="/cases/new" className={btn.accent}>Log New Case</Link>
        <Link href="/procedures/new" className={btn.secondary}>Log Procedure</Link>
        <Link href="/conferences/new" className={btn.secondary}>Add Conference</Link>
        <Link href="/competencies?show=unmet" className={btn.secondary}>View Competency Gaps</Link>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Clinical encounters" value={d.encounters_total ?? 0} sub={`${d.encounters_verified ?? 0} verified`} href="/cases" />
        <Stat label="Pending review" value={d.encounters_pending ?? 0} sub={`${d.drafts ?? 0} drafts`} href="/cases?status=pending" />
        <Stat label="Returned to you" value={d.encounters_returned ?? 0} sub="need correction" href="/cases?status=returned" />
        <Stat
          label="Numerical exposure"
          value={`${overall}%`}
          sub={`${s?.targets_met ?? 0} of ${s?.numeric_targets ?? 0} targets met`}
          href="/competencies"
        />
        <Stat label="Procedures" value={d.procedures_verified ?? 0} sub={`${d.procedures_performed ?? 0} performed · ${d.procedures_pending ?? 0} pending`} href="/procedures" />
        <Stat label="Test interpretations" value={d.readings_verified ?? 0} sub={`${d.readings_pending ?? 0} pending`} href="/diagnostics" />
        <Stat label="Conferences attended" value={conferences?.attended ?? 0} sub={conferences?.attendance_pct == null ? 'no attendance recorded yet' : `${conferences.attendance_pct}% of expected`} href="/conferences?tab=mine" />
        <Stat label="Cases presented" value={conferences?.presentations ?? 0} sub={`${conferences?.moderated ?? 0} moderated`} href="/conferences?tab=mine" />
      </div>
      {reviews > 0 ? (
        <Link href="/validation" className="block rounded-xl border border-accent bg-accent-soft px-4 py-3 text-sm font-semibold text-accent">
          {reviews} {reviews === 1 ? 'entry is' : 'entries are'} waiting for your review →
        </Link>
      ) : null}
      <NotificationsCard />
      <p className="text-xs text-muted">
        Numerical exposure counts consultant-verified cases against Annex A recommended minimums. It is not a measure of competence or readiness to graduate.
      </p>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="Subspecialty progress" action={<Link href="/competencies" className="text-sm font-semibold text-accent">All targets</Link>}>
          <ul className="space-y-2.5">
            {domainRows.map((r) => {
              const band = bandFor(r.completion);
              return (
                <li key={r.domain_code}>
                  <Link href={`/competencies?domain=${r.domain_code}`} className="block">
                    <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                      <span className="font-medium text-ink">{r.domain}</span>
                      <span className="tabular-nums text-muted">
                        {r.completion ?? 0}% · {r.targets_met}/{r.numeric_targets}
                      </span>
                    </div>
                    <ExposureBar pct={r.completion} band={band} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>

        <div className="space-y-4">
          <Card title="Outstanding exposure" action={<Link href="/competencies?show=unmet" className="text-sm font-semibold text-accent">Gaps</Link>}>
            {outstanding.length === 0 ? (
              <p className="text-sm text-muted">No numerical targets outstanding.</p>
            ) : (
              <ul className="divide-y divide-line">
                {outstanding.map((g) => (
                  <li key={g.group_id} className="flex items-start justify-between gap-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-ink">{g.source_text}</div>
                      <div className="text-xs text-muted">{g.domain}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <BandChip band={g.status_band}>{g.verified_count}/{g.recommended_minimum}</BandChip>
                      <div className="mt-0.5 text-xs text-muted">{g.remaining} to go</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Latest consultant feedback">
            {(d.feedback ?? []).length === 0 ? (
              <p className="text-sm text-muted">No feedback yet. It appears here when a consultant verifies or returns your entries.</p>
            ) : (
              <ul className="space-y-3">
                {(d.feedback ?? []).map((f, i) => (
                  <li key={i} className="text-sm">
                    <div className="text-ink">“{f.feedback}”</div>
                    <div className="text-xs text-muted">
                      {f.reviewer} · {formatDate(f.at)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Recent activity">
            {(d.recent ?? []).length === 0 ? (
              <EmptyState title="Nothing logged yet" action={<Link href="/cases/new" className={btn.accent}>Log your first case</Link>} />
            ) : (
              <ul className="divide-y divide-line">
                {(d.recent ?? []).map((r) => {
                  const st = r.kind === 'case' ? ENTRY_STATUS[r.status] : COMPONENT_STATUS[r.status];
                  const href = r.kind === 'case' ? caseHref(r.id) : r.kind === 'procedure' ? '/procedures' : '/diagnostics';
                  return (
                    <li key={`${r.kind}-${r.id}`}>
                      <Link href={href} className="flex items-center justify-between gap-3 py-2 text-sm">
                        <div className="min-w-0">
                          <div className="truncate font-medium text-ink">{r.label}</div>
                          <div className="text-xs text-muted">
                            {r.kind === 'case' ? 'Case' : r.kind === 'procedure' ? 'Procedure' : 'Test reading'} · {formatDate(r.date)}
                          </div>
                        </div>
                        {st ? <Badge tone={st.tone}>{st.label}</Badge> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

async function loadStaffDashboard(ctx: AppContext) {
  const sb = supabase();
  const [enc, proc, read, dept, reviews] = await Promise.all([
    ctx.consultant
      ? sb.from('resident_encounters').select('id', { count: 'exact', head: true })
          .eq('supervising_consultant_id', ctx.consultant.id).in('status', ['submitted', 'pending_review', 'partially_verified'])
      : null,
    ctx.consultant
      ? sb.from('procedure_logs').select('id', { count: 'exact', head: true }).eq('supervising_consultant_id', ctx.consultant.id).eq('status', 'claimed')
      : null,
    ctx.consultant
      ? sb.from('diagnostic_interpretations').select('id', { count: 'exact', head: true }).eq('reviewer_id', ctx.consultant.id).eq('status', 'claimed')
      : null,
    (isProgramReader(ctx) || hasRole(ctx, 'chairman')) && ctx.curriculum
      ? sb.rpc('department_domain_summary', { p_version: ctx.curriculum.id })
      : null,
    hasRole(ctx, 'consultant', 'training_officer', 'assistant_training_officer', 'system_admin') ? countQueue() : Promise.resolve(null),
  ]);
  if ([enc, proc, read, dept].some((r) => r?.error)) throw new Error(LOAD_FAILED);
  return {
    review: ctx.consultant ? { cases: enc?.count ?? 0, procedures: proc?.count ?? 0, readings: read?.count ?? 0 } : null,
    waiting: reviews,
    dept: (dept?.data ?? []) as { domain: string; residents: number; mean_numerical_completion: number | null }[],
  };
}

function StaffDashboard({ ctx }: { ctx: AppContext }) {
  const state = useLoad(() => loadStaffDashboard(ctx), [ctx.user_id]);
  return (
    <div className="space-y-4">
      <PageHeader title={`Hello, ${ctx.full_name.split(' ')[0]}`} subtitle={ctx.roles.map((r) => r.replace(/_/g, ' ')).join(', ')} />
      <Loaded state={state}>{(data) => <StaffCards ctx={ctx} {...data} />}</Loaded>
    </div>
  );
}

function StaffCards({ ctx, review, dept, waiting }: { ctx: AppContext } & Awaited<ReturnType<typeof loadStaffDashboard>>) {
  const cards: React.ReactNode[] = [<NotificationsCard key="updates" />];
  if (waiting !== null) {
    cards.push(
      <Card key="queue" title="Review queue">
        <p className="mb-3 text-sm text-ink">
          {waiting === 0 ? 'Nothing is waiting for your review.' : `${waiting} ${waiting === 1 ? 'entry is' : 'entries are'} waiting for your review.`}
        </p>
        <Link href="/validation" className={btn.primary}>Open the review queue</Link>
      </Card>,
    );
  }
  if (review) {
    cards.push(
      <Card key="consultant" title="Entries naming you as reviewer">
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Cases" value={review.cases} />
          <Stat label="Procedures" value={review.procedures} />
          <Stat label="Test readings" value={review.readings} />
        </div>
        <p className="mt-3 text-sm text-muted">Counts include entries still open for review.</p>
      </Card>,
    );
  }
  if (isProgramReader(ctx) || hasRole(ctx, 'chairman')) {
    cards.push(
      <Card key="dept" title="Department: mean numerical exposure by domain">
        {dept.length === 0 ? (
          <p className="text-sm text-muted">No active residents yet.</p>
        ) : (
          <ul className="space-y-2.5">
            {dept.map((r) => (
              <li key={r.domain}>
                <div className="mb-1 flex justify-between text-sm">
                  <span className="text-ink">{r.domain}</span>
                  <span className="tabular-nums text-muted">{r.mean_numerical_completion ?? 0}% · {r.residents} residents</span>
                </div>
                <ExposureBar pct={r.mean_numerical_completion} band={bandFor(r.mean_numerical_completion)} />
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-sm text-muted">Resident heatmap, portfolios and reports arrive in Phase 4.</p>
      </Card>,
    );
  }
  if (hasRole(ctx, 'system_admin')) {
    cards.push(
      <Card key="admin" title="Administration">
        <Link href="/admin/users" className={btn.primary}>Manage accounts</Link>
      </Card>,
    );
  }
  return cards.length > 1 ? <>{cards}</> : <EmptyState title="No role assigned yet">Ask the system administrator to assign your role.</EmptyState>;
}
