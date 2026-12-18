'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { isProgramReader } from '@/lib/context';
import { loadConferences, type ConferenceRow } from '@/lib/conferences';
import { useAppContext } from '@/components/AuthGate';
import { useLoad } from '@/lib/use-load';
import { formatDate, todayInManila } from '@/lib/labels';
import { ConferenceItem, conferenceHref } from '@/components/ConferenceCard';
import { Loaded } from '@/components/Loading';
import { EmptyState, PageHeader, btn, cx } from '@/components/ui';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function monthBounds(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(y, m, 0));
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const shift = (delta: number) => {
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  };
  return { first: iso(first), last: iso(last), startWeekday: first.getUTCDay(), days: last.getUTCDate(), prev: shift(-1), next: shift(1), y, m };
}

export function CalendarView() {
  const ctx = useAppContext();
  const canSchedule = !!ctx.resident || isProgramReader(ctx);
  const today = todayInManila();
  const wanted = useSearchParams().get('m');
  const ym = wanted && /^\d{4}-\d{2}$/.test(wanted) ? wanted : today.slice(0, 7);
  const b = monthBounds(ym);
  const state = useLoad(() => loadConferences(b.first, b.last), [b.first, b.last]);
  const monthName = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(b.y, b.m - 1, 1)));

  return (
    <div>
      <PageHeader
        title="Academic calendar"
        subtitle="Conferences by month. Cancelled conferences stay visible but are not counted for attendance."
        actions={canSchedule ? <Link href="/conferences/new" className={btn.accent}>Schedule conference</Link> : null}
      />
      <div className="mb-3 flex items-center justify-between gap-2">
        <Link href={`/calendar?m=${b.prev}`} className={btn.secondary} aria-label="Previous month">‹</Link>
        <h2 className="text-base font-bold text-ink">{monthName}</h2>
        <Link href={`/calendar?m=${b.next}`} className={btn.secondary} aria-label="Next month">›</Link>
      </div>
      <Loaded state={state}>
        {(rows) => <Month rows={rows} b={b} today={today} />}
      </Loaded>
    </div>
  );
}

function Month({ rows, b, today }: { rows: ConferenceRow[]; b: ReturnType<typeof monthBounds>; today: string }) {
  const byDay = new Map<string, ConferenceRow[]>();
  for (const r of rows) byDay.set(r.conference_date, [...(byDay.get(r.conference_date) ?? []), r]);
  const cells: (string | null)[] = [...Array(b.startWeekday).fill(null), ...Array.from({ length: b.days }, (_, i) => `${b.first.slice(0, 8)}${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <div className="grid grid-cols-7 border-b border-line text-center text-xs font-semibold text-muted">
          {WEEKDAYS.map((d) => (
            <div key={d} className="py-2">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((day, i) => {
            const items = day ? byDay.get(day) ?? [] : [];
            return (
              <div key={i} className={cx('min-h-14 border-b border-r border-line p-1 text-xs sm:min-h-20', i % 7 === 6 && 'border-r-0', !day && 'bg-surface-2')}>
                {day ? (
                  <>
                    <div className={cx('mb-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full font-semibold', day === today ? 'bg-accent text-white dark:text-[#0a1120]' : 'text-ink')}>
                      {Number(day.slice(8))}
                    </div>
                    {items.slice(0, 2).map((c) => (
                      <Link key={c.id} href={conferenceHref(c.id)} className={cx('mb-0.5 block truncate rounded px-1 py-0.5', c.status === 'cancelled' ? 'bg-surface-2 text-muted line-through' : 'bg-accent-soft text-accent')} title={c.title}>
                        <span className="hidden sm:inline">{c.title}</span>
                        <span className="sm:hidden">●</span>
                      </Link>
                    ))}
                    {items.length > 2 ? <div className="text-muted">+{items.length - 2}</div> : null}
                  </>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
      {rows.length === 0 ? (
        <EmptyState title="No conferences this month" />
      ) : (
        <div className="space-y-3">
          {[...byDay.entries()].map(([day, items]) => (
            <section key={day}>
              <h3 className="mb-1 text-sm font-semibold text-ink">{formatDate(day)}</h3>
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
                {items.map((c) => (
                  <ConferenceItem key={c.id} c={c} showDate={false} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
