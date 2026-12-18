'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { isProgramReader } from '@/lib/context';
import { loadConferenceSummary, loadConferences, loadMyRecord, loadPastConferences } from '@/lib/conferences';
import { useLoad } from '@/lib/use-load';
import { ATTENDANCE_STATUS, CONFERENCE_STATUS, formatDate, todayInManila } from '@/lib/labels';
import { useAppContext } from '@/components/AuthGate';
import { ConferenceItem, conferenceHref } from '@/components/ConferenceCard';
import { Loaded } from '@/components/Loading';
import { Badge, EmptyState, PageHeader, Stat, btn, cx } from '@/components/ui';

const TABS = [
  ['upcoming', 'Upcoming'],
  ['past', 'Past'],
  ['mine', 'My record'],
] as const;

function addDays(iso: string, days: number) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function ConferencesView() {
  const ctx = useAppContext();
  const tab = TABS.find(([k]) => k === useSearchParams().get('tab'))?.[0] ?? 'upcoming';
  const canSchedule = !!ctx.resident || isProgramReader(ctx);
  return (
    <div>
      <PageHeader
        title="Conferences"
        subtitle="One official record per conference: duties, documentation, attendance and files."
        actions={canSchedule ? <Link href="/conferences/new" className={btn.accent}>Schedule conference</Link> : null}
      />
      <nav className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1" aria-label="Conference lists">
        {TABS.filter(([k]) => k !== 'mine' || ctx.resident).map(([k, label]) => (
          <Link
            key={k}
            href={k === 'upcoming' ? '/conferences' : `/conferences?tab=${k}`}
            aria-current={tab === k ? 'page' : undefined}
            className={cx('flex min-h-10 shrink-0 items-center rounded-full border px-4 text-sm font-semibold', tab === k ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-ink')}
          >
            {label}
          </Link>
        ))}
        <Link href="/calendar" className="flex min-h-10 shrink-0 items-center rounded-full border border-line bg-surface px-4 text-sm font-semibold text-ink">
          Calendar
        </Link>
      </nav>
      {tab === 'mine' && ctx.resident ? <MyRecord residentId={ctx.resident.id} /> : <ConferenceList past={tab === 'past'} />}
    </div>
  );
}

function ConferenceList({ past }: { past: boolean }) {
  const today = todayInManila();
  const state = useLoad(() => (past ? loadPastConferences(today) : loadConferences(today, addDays(today, 120))), [past, today]);
  return (
    <Loaded state={state}>
      {(rows) =>
        rows.length === 0 ? (
          <EmptyState title={past ? 'No past conferences yet' : 'Nothing scheduled in the next four months'} />
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {rows.map((c) => (
              <ConferenceItem key={c.id} c={c} />
            ))}
          </ul>
        )
      }
    </Loaded>
  );
}

function MyRecord({ residentId }: { residentId: string }) {
  const state = useLoad(() => Promise.all([loadMyRecord(), loadConferenceSummary(residentId)]), [residentId]);
  return (
    <Loaded state={state}>
      {([rows, s]) => (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Attended" value={s?.attended ?? 0} sub={`of ${s?.expected_conferences ?? 0} expected`} />
            <Stat label="Attendance" value={s?.attendance_pct == null ? '—' : `${s.attendance_pct}%`} sub={`${s?.excused_or_exempt ?? 0} excused or exempt`} />
            <Stat label="Presentations" value={s?.presentations ?? 0} sub="approved conferences" />
            <Stat label="Moderated" value={s?.moderated ?? 0} sub={`${s?.other_roles ?? 0} other duties`} />
          </div>
          <p className="text-xs text-muted">
            Attendance counts once the Chief Resident or Training Officer records it and the conference is approved. Presentations never add clinical case credit.
          </p>
          {rows.length === 0 ? (
            <EmptyState title="No conference record yet" />
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
              {rows.map((r) => {
                const att = r.attendance ? ATTENDANCE_STATUS[r.attendance] : null;
                const st = CONFERENCE_STATUS[r.status];
                return (
                  <li key={r.conference_id}>
                    <Link href={conferenceHref(r.conference_id)} className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-surface-2">
                      <div className="min-w-0">
                        <div className="font-medium text-ink">{r.title}</div>
                        <div className="text-xs text-muted">
                          {formatDate(r.conference_date)} · {r.type}
                          {st && r.status !== 'approved' ? ` · ${st.label}` : ''}
                        </div>
                        {r.roles.length ? <div className="text-xs font-semibold text-accent">{r.roles.join(', ')}</div> : null}
                      </div>
                      {att ? <Badge tone={att.tone}>{att.label}</Badge> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </Loaded>
  );
}
