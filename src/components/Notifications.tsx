'use client';
import Link from 'next/link';
import { caseHref } from '@/lib/base-path';
import { loadNotifications, markNotificationsRead, type AppNotification } from '@/lib/review';
import { refreshData, useLoad } from '@/lib/use-load';
import { formatDate } from '@/lib/labels';
import { conferenceHref } from './ConferenceCard';
import { Card } from './ui';

function describe(n: AppNotification): { text: string; href: string | null } {
  const p = n.payload;
  switch (n.kind) {
    case 'entry_returned':
      return { text: `Returned: ${p.label ?? 'an entry'}${p.feedback ? ` — “${p.feedback}”` : ''}`, href: p.encounter_id ? caseHref(p.encounter_id) : null };
    case 'entry_rejected':
      return { text: `Not credited: ${p.label ?? 'an entry'}${p.feedback ? ` — “${p.feedback}”` : ''}`, href: p.encounter_id ? caseHref(p.encounter_id) : null };
    case 'case_verified':
      return { text: 'A case of yours was fully verified.', href: p.encounter_id ? caseHref(p.encounter_id) : null };
    case 'conference_duty':
      return { text: `${p.label ?? 'Duty'}: ${p.title ?? 'conference'}${p.date ? ` on ${formatDate(p.date)}` : ''}`, href: p.conference_id ? conferenceHref(p.conference_id) : null };
    default:
      return { text: n.kind.replace(/_/g, ' '), href: null };
  }
}

/** Latest in-app updates (returned entries, verified cases, conference duties). Nothing is emailed. */
export function NotificationsCard() {
  const state = useLoad(() => loadNotifications(8), []);
  const items = state.data ?? [];
  if (items.length === 0) return null;
  const unread = items.filter((n) => !n.read_at).map((n) => n.id);
  return (
    <Card
      title="Updates for you"
      action={
        unread.length ? (
          <button type="button" className="text-sm font-semibold text-accent" onClick={async () => { await markNotificationsRead(unread); refreshData(); }}>
            Mark all read
          </button>
        ) : null
      }
    >
      <ul className="divide-y divide-line">
        {items.map((n) => {
          const d = describe(n);
          const body = (
            <>
              <span className={n.read_at ? 'text-muted' : 'font-medium text-ink'}>{d.text}</span>
              <span className="block text-xs text-muted">{formatDate(n.created_at)}</span>
            </>
          );
          return (
            <li key={n.id} className="py-2 text-sm">
              {d.href ? <Link href={d.href} className="block">{body}</Link> : body}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
