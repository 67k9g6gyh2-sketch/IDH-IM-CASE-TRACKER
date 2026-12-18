'use client';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { isProgramReader } from '@/lib/context';
import { loadPeople, scheduleConference, type ParticipantInput, type People } from '@/lib/conferences';
import { refreshData, useLoad } from '@/lib/use-load';
import { CONFERENCE_ROLES, todayInManila } from '@/lib/labels';
import { useAppContext } from '@/components/AuthGate';
import { conferenceHref } from '@/components/ConferenceCard';
import { DutyPicker } from '@/components/DutyPicker';
import { IconX } from '@/components/icons';
import { Loaded } from '@/components/Loading';
import { EmptyState, Notice, PageHeader, btn, field } from '@/components/ui';

export function NewConferenceView() {
  const ctx = useAppContext();
  const allowed = !!ctx.resident || isProgramReader(ctx);
  const state = useLoad(() => (allowed ? loadPeople() : Promise.resolve(null)), [allowed]);
  if (!allowed) return <EmptyState title="Conferences are scheduled by residents, the Chief Resident and Training Officers" />;
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Schedule conference" subtitle="Every active resident is expected to attend; the Chief Resident records attendance on the day." />
      <Loaded state={state}>{(people) => (people ? <ScheduleForm people={people} selfResidentId={ctx.resident?.id ?? null} /> : null)}</Loaded>
    </div>
  );
}

const roleLabel = (r: string) => CONFERENCE_ROLES.find(([v]) => v === r)?.[1] ?? r;

function ScheduleForm({ people, selfResidentId }: { people: People; selfResidentId: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [typeId, setTypeId] = useState<number>(people.types[0]?.id ?? 0);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayInManila());
  const [startTime, setStartTime] = useState('13:00');
  const [endTime, setEndTime] = useState('14:00');
  const [venue, setVenue] = useState('');
  const [subspecialty, setSubspecialty] = useState('');
  const [duties, setDuties] = useState<ParticipantInput[]>(selfResidentId ? [{ role: 'primary_presenter', resident_id: selfResidentId }] : []);
  const type = people.types.find((t) => t.id === typeId);

  const nameOf = (p: ParticipantInput) =>
    p.resident_id
      ? people.residents.find((r) => r.id === p.resident_id)?.name
      : p.consultant_id
        ? people.consultants.find((c) => c.id === p.consultant_id)?.full_name
        : `${p.external_name}${p.external_affiliation ? `, ${p.external_affiliation}` : ''}`;
  const missing = useMemo(() => {
    const has = (r: string) => duties.some((d) => d.role === r);
    return [type?.requires_moderator && !has('moderator') ? 'a moderator' : null, type?.requires_reactor && !has('reactor') ? 'a reactor' : null].filter(Boolean);
  }, [duties, type]);

  const submit = () =>
    start(async () => {
      setError(null);
      const r = await scheduleConference({
        type_id: typeId,
        title,
        conference_date: date,
        start_time: startTime || undefined,
        end_time: endTime || undefined,
        venue: venue || undefined,
        organizing_subspecialty_id: subspecialty ? Number(subspecialty) : null,
        participants: duties,
      });
      if (!r.ok) return setError(r.error);
      refreshData();
      router.push(conferenceHref(r.data!.id));
    });

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div>
        <label htmlFor="type" className={field.label}>Conference type</label>
        <select id="type" className={field.input} value={typeId} onChange={(e) => setTypeId(Number(e.target.value))}>
          {people.types.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </select>
        {type ? (
          <p className={field.hint}>
            {type.is_case_based ? 'Case-based: needs a case title and diagnosis before approval. ' : ''}
            {type.requires_moderator || type.requires_reactor
              ? `Needs ${[type.requires_moderator && 'a moderator', type.requires_reactor && 'a reactor'].filter(Boolean).join(' and ')}.`
              : ''}
          </p>
        ) : null}
      </div>
      <div>
        <label htmlFor="title" className={field.label}>Title</label>
        <input id="title" className={field.input} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required placeholder="e.g. A 54-year-old with fever and cough" />
        <p className={field.hint}>No patient names, initials, hospital numbers or other identifiers.</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="date" className={field.label}>Date</label>
          <input id="date" type="date" className={field.input} value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div>
          <label htmlFor="start" className={field.label}>Start</label>
          <input id="start" type="time" className={field.input} value={startTime} onChange={(e) => setStartTime(e.target.value)} />
        </div>
        <div>
          <label htmlFor="end" className={field.label}>End</label>
          <input id="end" type="time" className={field.input} value={endTime} onChange={(e) => setEndTime(e.target.value)} />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="venue" className={field.label}>Venue</label>
          <input id="venue" className={field.input} value={venue} onChange={(e) => setVenue(e.target.value)} maxLength={120} placeholder="e.g. IM conference room" />
        </div>
        <div>
          <label htmlFor="subspecialty" className={field.label}>Organizing section (optional)</label>
          <select id="subspecialty" className={field.input} value={subspecialty} onChange={(e) => setSubspecialty(e.target.value)}>
            <option value="">General Internal Medicine</option>
            {people.subspecialties.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className={field.label}>Duties</legend>
        {duties.length ? (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {duties.map((d, i) => (
              <li key={i} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <span className="min-w-0">
                  <span className="font-semibold text-ink">{roleLabel(d.role)}</span>
                  <span className="block truncate text-muted">{nameOf(d)}</span>
                </span>
                <button type="button" aria-label={`Remove ${roleLabel(d.role)}`} className={btn.ghost} onClick={() => setDuties(duties.filter((_, j) => j !== i))}>
                  <IconX className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No duties yet.</p>
        )}
        <DutyPicker people={people} onAdd={(p) => setDuties([...duties, p])} />
        {missing.length ? <p className="text-xs text-muted">Still needed before approval: {missing.join(' and ')}. You can add duties later too.</p> : null}
      </fieldset>

      {error ? <Notice tone="bad">{error}</Notice> : null}
      <button type="submit" disabled={pending} className={`${btn.accent} w-full sm:w-auto`}>
        {pending ? 'Scheduling…' : 'Schedule conference'}
      </button>
    </form>
  );
}
