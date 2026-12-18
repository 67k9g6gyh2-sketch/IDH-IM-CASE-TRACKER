'use client';
import Link from 'next/link';
import type { ConferenceRow } from '@/lib/conferences';
import { CONFERENCE_STATUS, formatDate, formatTime } from '@/lib/labels';
import { Badge } from './ui';

export const conferenceHref = (id: string) => `/conferences/view?id=${encodeURIComponent(id)}`;

/** One conference in a list: date, title, type, duties at a glance, status. */
export function ConferenceItem({ c, showDate = true }: { c: ConferenceRow; showDate?: boolean }) {
  const st = CONFERENCE_STATUS[c.status] ?? { label: c.status, tone: 'neutral' as const };
  const presenters = c.conference_participants.filter((p) => p.role?.code === 'primary_presenter' || p.role?.code === 'co_presenter');
  const moderators = c.conference_participants.filter((p) => p.role?.code === 'moderator');
  return (
    <li>
      <Link href={conferenceHref(c.id)} className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-surface-2">
        <div className="min-w-0">
          <div className="font-medium text-ink">{c.title}</div>
          <div className="text-xs text-muted">
            {showDate ? <>{formatDate(c.conference_date)} · </> : null}
            {c.start_time ? <>{formatTime(c.start_time)} · </> : null}
            {c.type?.name}
            {c.venue ? <> · {c.venue}</> : null}
          </div>
          {presenters.length || moderators.length ? (
            <div className="mt-0.5 text-xs text-muted">
              {presenters.length ? <>Presenter: {presenters.map((p) => p.name_snapshot).join(', ')}</> : null}
              {presenters.length && moderators.length ? ' · ' : ''}
              {moderators.length ? <>Moderator: {moderators.map((p) => p.name_snapshot).join(', ')}</> : null}
            </div>
          ) : null}
        </div>
        <Badge tone={st.tone}>{st.label}</Badge>
      </Link>
    </li>
  );
}
