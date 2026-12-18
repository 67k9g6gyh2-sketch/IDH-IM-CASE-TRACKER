'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { isProgramOfficer, isProgramReader, type AppContext } from '@/lib/context';
import { loadMyRecentEncounters } from '@/lib/api';
import {
  addParticipant,
  advanceConference,
  attachmentLink,
  fileLabel,
  FILE_TYPES,
  linkCase,
  loadConference,
  loadPeople,
  removeParticipant,
  reportAttendance,
  saveDocumentation,
  setAttendance,
  unlinkCase,
  uploadAttachment,
  type AttendanceRow,
  type Documentation,
  type People,
} from '@/lib/conferences';
import { caseHref } from '@/lib/base-path';
import { refreshData, useLoad } from '@/lib/use-load';
import { ATTACHMENT_KINDS, ATTENDANCE_STATUS, CONFERENCE_STATUS, formatDate, formatTime, todayInManila } from '@/lib/labels';
import type { ActionResult } from '@/lib/types';
import { useAppContext } from '@/components/AuthGate';
import { DutyPicker } from '@/components/DutyPicker';
import { Loaded } from '@/components/Loading';
import { Badge, Card, EmptyState, Notice, PageHeader, btn, cx, field } from '@/components/ui';

const EDITABLE = ['scheduled', 'draft_documentation', 'returned'];
type ConfData = NonNullable<Awaited<ReturnType<typeof loadConference>>>;

export function ConferenceView() {
  const ctx = useAppContext();
  const id = useSearchParams().get('id');
  const state = useLoad(() => loadConference(id), [id]);
  return (
    <Loaded state={state}>
      {(data) =>
        data ? (
          <ConferenceDetail ctx={ctx} data={data} />
        ) : (
          <EmptyState title="Conference not found" action={<Link href="/conferences" className={btn.secondary}>Back to conferences</Link>} />
        )
      }
    </Loaded>
  );
}

/** Runs an action, shows its error, and reloads the screen's data when it succeeds. */
function useAction() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<ActionResult<unknown>>, after?: () => void) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) return setError(r.error);
      after?.();
      refreshData();
    });
  return { pending, error, run, setError };
}

function ConferenceDetail({ ctx, data }: { ctx: AppContext; data: ConfData }) {
  const { conf, participants, attendance, attachments, caseLinks, history } = data;
  const st = CONFERENCE_STATUS[conf.status] ?? { label: conf.status, tone: 'neutral' as const };
  const organizer = conf.created_by === ctx.user_id;
  const reader = isProgramReader(ctx);
  const officer = isProgramOfficer(ctx);
  const assignedResident = !!ctx.resident && participants.some((p) => p.resident_id === ctx.resident!.id);
  const assignedConsultant = !!ctx.consultant && participants.some((p) => p.consultant_id === ctx.consultant!.id);
  const canWork = organizer || reader || assignedResident || assignedConsultant;
  const editable = EDITABLE.includes(conf.status);
  const canEditDuties = editable && (organizer || reader);
  const canEditDoc = editable && (organizer || reader || assignedResident);
  const lastFeedback = history.find((h) => h.feedback && (h.to_status === 'returned' || h.to_status === 'cancelled'));

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader
        title={conf.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={st.tone}>{st.label}</Badge>
            <span>{formatDate(conf.conference_date)}</span>
            {conf.start_time ? <span>{formatTime(conf.start_time)}{conf.end_time ? `–${formatTime(conf.end_time)}` : ''}</span> : null}
            <span className="font-mono text-xs">{conf.conference_code}</span>
          </span>
        }
      />
      <p className="-mt-2 text-sm text-muted">
        {conf.type?.name}
        {conf.subspecialty ? ` · ${conf.subspecialty.name}` : ''}
        {conf.venue ? ` · ${conf.venue}` : ''}
        {conf.approver && conf.approved_at ? ` · Approved by ${conf.approver.full_name} on ${formatDate(conf.approved_at)}` : ''}
      </p>
      {conf.status === 'returned' && lastFeedback ? <Notice tone="bad">Returned for correction: “{lastFeedback.feedback}”</Notice> : null}
      {conf.status === 'cancelled' ? <Notice tone="warn">Cancelled{conf.cancelled_reason ? `: ${conf.cancelled_reason}` : ''}. It is not counted in anyone’s expected attendance.</Notice> : null}

      <StatusActions conferenceId={conf.id} status={conf.status} canSubmit={editable && canWork && !assignedConsultant} reader={reader} officer={officer} />

      <Duties
        conferenceId={conf.id}
        participants={participants}
        canEdit={canEditDuties}
        needs={[conf.type?.requires_moderator && 'moderator', conf.type?.requires_reactor && 'reactor'].filter(Boolean) as string[]}
      />

      <DocumentationCard conf={conf} canEdit={canEditDoc} caseBased={!!conf.type?.is_case_based} />

      {assignedResident || (ctx.resident && organizer) ? (
        <CitedCases conferenceId={conf.id} residentId={ctx.resident!.id} linked={caseLinks} canEdit={editable} />
      ) : null}

      <AttendanceCard ctx={ctx} conferenceId={conf.id} date={conf.conference_date} status={conf.status} rows={attendance} reader={reader} />

      <FilesCard ctx={ctx} conferenceId={conf.id} attachments={attachments} canWork={canWork} closed={['cancelled', 'rescheduled', 'archived'].includes(conf.status)} />

      <Card title="History">
        <ul className="space-y-1 text-xs text-muted">
          {history.length === 0 ? <li>Scheduled; no status changes yet.</li> : null}
          {history.map((h, i) => (
            <li key={i}>
              {formatDate(h.created_at)} · {CONFERENCE_STATUS[h.from_status ?? '']?.label ?? h.from_status} → {CONFERENCE_STATUS[h.to_status ?? '']?.label ?? h.to_status}
              {h.feedback ? ` · “${h.feedback}”` : ''}
            </li>
          ))}
        </ul>
      </Card>
      <Link href="/conferences" className={btn.ghost}>Back to conferences</Link>
    </div>
  );
}

// ── status changes ───────────────────────────────────────────────────────────────────────
function StatusActions({ conferenceId, status, canSubmit, reader, officer }: { conferenceId: string; status: string; canSubmit: boolean; reader: boolean; officer: boolean }) {
  const { pending, error, run } = useAction();
  const [note, setNote] = useState('');
  const [mode, setMode] = useState<'return' | 'cancel' | null>(null);
  const buttons: React.ReactNode[] = [];
  if (canSubmit) {
    buttons.push(
      <button key="submit" type="button" disabled={pending} className={btn.accent} onClick={() => run(() => advanceConference(conferenceId, 'submitted'))}>
        Submit documentation for review
      </button>,
    );
  }
  if (reader && status === 'submitted') {
    buttons.push(
      <button key="review" type="button" disabled={pending} className={btn.primary} onClick={() => run(() => advanceConference(conferenceId, 'under_review'))}>
        Start review
      </button>,
    );
  }
  if (officer && status === 'under_review') {
    buttons.push(
      <button key="approve" type="button" disabled={pending} className={btn.accent} onClick={() => run(() => advanceConference(conferenceId, 'approved'))}>
        Approve conference record
      </button>,
    );
  }
  if (reader && (status === 'under_review' || status === 'submitted')) {
    buttons.push(
      <button key="return" type="button" className={btn.secondary} onClick={() => setMode('return')}>
        Return for correction
      </button>,
    );
  }
  if (reader && !['approved', 'archived', 'cancelled', 'rescheduled'].includes(status)) {
    buttons.push(
      <button key="cancel" type="button" className={btn.danger} onClick={() => setMode('cancel')}>
        Cancel conference
      </button>,
    );
  }
  if (buttons.length === 0) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">{buttons}</div>
      {mode ? (
        <div className="space-y-2 rounded-lg border border-line p-3">
          <label htmlFor="status-note" className={field.label}>{mode === 'return' ? 'What needs correcting?' : 'Reason for cancelling'}</label>
          <textarea id="status-note" rows={2} className={field.textarea} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending || !note.trim()}
              className={mode === 'return' ? btn.primary : btn.danger}
              onClick={() => run(() => advanceConference(conferenceId, mode === 'return' ? 'returned' : 'cancelled', note.trim()), () => setMode(null))}
            >
              {mode === 'return' ? 'Return with this note' : 'Cancel the conference'}
            </button>
            <button type="button" className={btn.ghost} onClick={() => setMode(null)}>Keep as is</button>
          </div>
        </div>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </div>
  );
}

// ── duties ───────────────────────────────────────────────────────────────────────────────
function Duties({ conferenceId, participants, canEdit, needs }: { conferenceId: string; participants: ConfData['participants']; canEdit: boolean; needs: string[] }) {
  const { pending, error, run } = useAction();
  const [people, setPeople] = useState<People | null>(null);
  const [adding, setAdding] = useState(false);
  const missing = needs.filter((n) => !participants.some((p) => p.role?.code === n));
  return (
    <Card title="Duties" action={canEdit && !adding ? <button type="button" className="text-sm font-semibold text-accent" onClick={async () => { setAdding(true); setPeople(await loadPeople()); }}>Add duty</button> : null}>
      {participants.length === 0 ? <p className="text-sm text-muted">No duties assigned yet.</p> : null}
      <ul className="divide-y divide-line">
        {participants.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <div className="min-w-0">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted">{p.role?.label}</div>
              <div className="font-medium text-ink">{p.name_snapshot}</div>
              {p.title_snapshot ? <div className="text-xs text-muted">{p.title_snapshot}</div> : null}
            </div>
            {canEdit ? (
              <button type="button" disabled={pending} className={btn.ghost} onClick={() => run(() => removeParticipant(p.id))}>
                Remove
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {missing.length ? <p className="mt-2 text-xs text-muted">This conference type needs a {missing.join(' and a ')} before approval.</p> : null}
      {adding ? (
        <div className="mt-3">
          {people ? <DutyPicker people={people} busy={pending} onAdd={(p) => run(() => addParticipant(conferenceId, p))} /> : <p className="text-sm text-muted">Loading people…</p>}
          <button type="button" className={`${btn.ghost} mt-1`} onClick={() => setAdding(false)}>Done</button>
        </div>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </Card>
  );
}

// ── documentation ────────────────────────────────────────────────────────────────────────
const DOC_FIELDS: [keyof Documentation, string, number, string?][] = [
  ['case_presentation_title', 'Case presentation title', 1],
  ['primary_case_diagnosis', 'Primary case diagnosis', 1],
  ['associated_conditions', 'Associated conditions', 2],
  ['deidentified_summary', 'De-identified case summary', 4, 'No names, initials, hospital numbers, exact dates of birth or identifiable photos.'],
  ['learning_objectives', 'Learning objectives', 3],
  ['key_learning_points', 'Key learning points', 3],
  ['reactor_recommendations', 'Reactor recommendations', 3],
  ['discussion_points', 'Discussion points', 3],
  ['action_items', 'Action items', 2],
];
const CASE_FIELDS: (keyof Documentation)[] = ['case_presentation_title', 'primary_case_diagnosis', 'associated_conditions', 'deidentified_summary'];

function DocumentationCard({ conf, canEdit, caseBased }: { conf: ConfData['conf']; canEdit: boolean; caseBased: boolean }) {
  const { pending, error, run } = useAction();
  const [saved, setSaved] = useState(false);
  const [doc, setDoc] = useState<Documentation>({
    title: conf.title,
    venue: conf.venue,
    case_presentation_title: conf.case_presentation_title,
    primary_case_diagnosis: conf.primary_case_diagnosis,
    associated_conditions: conf.associated_conditions,
    deidentified_summary: conf.deidentified_summary,
    learning_objectives: conf.learning_objectives,
    case_fields_not_applicable: conf.case_fields_not_applicable,
    not_applicable_reason: conf.not_applicable_reason,
    key_learning_points: conf.key_learning_points,
    reactor_recommendations: conf.reactor_recommendations,
    discussion_points: conf.discussion_points,
    action_items: conf.action_items,
  });
  const set = (k: keyof Documentation, v: string | boolean) => {
    setSaved(false);
    setDoc({ ...doc, [k]: v });
  };
  const visible = DOC_FIELDS.filter(([k]) => !(doc.case_fields_not_applicable && CASE_FIELDS.includes(k)));

  if (!canEdit) {
    const filled = visible.filter(([k]) => conf[k]);
    return (
      <Card title="Documentation">
        {conf.case_fields_not_applicable ? <p className="mb-2 text-xs text-muted">Case fields not applicable: {conf.not_applicable_reason}</p> : null}
        {filled.length === 0 ? (
          <p className="text-sm text-muted">No documentation yet.</p>
        ) : (
          <dl className="space-y-3 text-sm">
            {filled.map(([k, label]) => (
              <div key={k}>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
                <dd className="mt-0.5 whitespace-pre-wrap text-ink">{String(conf[k])}</dd>
              </div>
            ))}
          </dl>
        )}
      </Card>
    );
  }
  return (
    <Card title="Documentation">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => saveDocumentation(conf.id, doc), () => setSaved(true));
        }}
      >
        <div>
          <label htmlFor="doc-title" className={field.label}>Title</label>
          <input id="doc-title" className={field.input} value={doc.title ?? ''} onChange={(e) => set('title', e.target.value)} maxLength={200} />
        </div>
        {caseBased ? (
          <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
            <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={doc.case_fields_not_applicable} onChange={(e) => set('case_fields_not_applicable', e.target.checked)} />
            The case fields do not apply to this session
          </label>
        ) : null}
        {doc.case_fields_not_applicable ? (
          <div>
            <label htmlFor="doc-na" className={field.label}>Why not?</label>
            <input id="doc-na" className={field.input} value={doc.not_applicable_reason ?? ''} onChange={(e) => set('not_applicable_reason', e.target.value)} maxLength={300} />
          </div>
        ) : null}
        {visible.map(([k, label, rows, hint]) => (
          <div key={k}>
            <label htmlFor={`doc-${k}`} className={field.label}>{label}</label>
            {rows === 1 ? (
              <input id={`doc-${k}`} className={field.input} value={(doc[k] as string | null) ?? ''} onChange={(e) => set(k, e.target.value)} maxLength={300} />
            ) : (
              <textarea id={`doc-${k}`} rows={rows} className={field.textarea} value={(doc[k] as string | null) ?? ''} onChange={(e) => set(k, e.target.value)} maxLength={4000} />
            )}
            {hint ? <p className={field.hint}>{hint}</p> : null}
          </div>
        ))}
        {error ? <Notice tone="bad">{error}</Notice> : null}
        {saved && !error ? <Notice tone="good">Saved.</Notice> : null}
        <button type="submit" disabled={pending} className={btn.primary}>{pending ? 'Saving…' : 'Save documentation'}</button>
      </form>
    </Card>
  );
}

// ── cited cases (academic link only) ─────────────────────────────────────────────────────
function CitedCases({ conferenceId, residentId, linked, canEdit }: { conferenceId: string; residentId: string; linked: string[]; canEdit: boolean }) {
  const { pending, error, run } = useAction();
  const state = useLoad(() => loadMyRecentEncounters(residentId, 60), [residentId]);
  const [pick, setPick] = useState('');
  return (
    <Card title="Case presented">
      <p className="mb-2 text-xs text-muted">Cite your own logged case. This is an academic link only: it adds no clinical case credit.</p>
      <Loaded state={state}>
        {(mine) => {
          const byId = new Map(mine.map((e) => [e.id, e.label]));
          return (
            <div className="space-y-2">
              <ul className="space-y-1 text-sm">
                {linked.map((id) => (
                  <li key={id} className="flex items-center justify-between gap-2">
                    <Link href={caseHref(id)} className="truncate font-medium text-accent">{byId.get(id) ?? 'Linked case'}</Link>
                    {canEdit && byId.has(id) ? (
                      <button type="button" className={btn.ghost} disabled={pending} onClick={() => run(() => unlinkCase(conferenceId, id))}>Unlink</button>
                    ) : null}
                  </li>
                ))}
                {linked.length === 0 ? <li className="text-muted">No case cited.</li> : null}
              </ul>
              {canEdit && mine.length ? (
                <div className="flex gap-2">
                  <select aria-label="Choose one of your cases" className={cx(field.input, 'mt-0')} value={pick} onChange={(e) => setPick(e.target.value)}>
                    <option value="">Choose one of your cases…</option>
                    {mine.filter((e) => !linked.includes(e.id)).map((e) => (
                      <option key={e.id} value={e.id}>{e.label}</option>
                    ))}
                  </select>
                  <button type="button" className={btn.secondary} disabled={!pick || pending} onClick={() => run(() => linkCase(conferenceId, pick), () => setPick(''))}>Cite</button>
                </div>
              ) : null}
              {error ? <Notice tone="bad">{error}</Notice> : null}
            </div>
          );
        }}
      </Loaded>
    </Card>
  );
}

// ── attendance ───────────────────────────────────────────────────────────────────────────
const MARKS: [string, string][] = [
  ['present', 'Present'],
  ['absent_excused', 'Excused'],
  ['absent_unexcused', 'Absent'],
  ['exempt', 'Exempt'],
];

function AttendanceCard({ ctx, conferenceId, date, status, rows, reader }: { ctx: AppContext; conferenceId: string; date: string; status: string; rows: AttendanceRow[]; reader: boolean }) {
  const { pending, error, run } = useAction();
  const open = !['cancelled', 'rescheduled'].includes(status);
  const started = date <= todayInManila();
  const mine = ctx.resident ? rows.find((r) => r.resident_id === ctx.resident!.id) : undefined;
  const [reflection, setReflection] = useState(mine?.reflection ?? '');
  const [people, setPeople] = useState<People | null>(null);
  const [consultant, setConsultant] = useState('');
  const residents = rows.filter((r) => r.resident_id);
  const consultants = rows.filter((r) => r.consultant_id);
  const present = rows.filter((r) => r.status === 'present').length;

  return (
    <Card title="Attendance" action={reader ? <span className="text-xs text-muted">{present} present</span> : null}>
      {!open ? <p className="text-sm text-muted">No attendance is kept for a cancelled or rescheduled conference.</p> : null}

      {open && ctx.resident ? (
        <div className="mb-4 space-y-2 rounded-lg border border-line p-3">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="font-semibold text-ink">Your attendance</span>
            <Badge tone={ATTENDANCE_STATUS[mine?.status ?? 'expected']?.tone ?? 'neutral'}>{ATTENDANCE_STATUS[mine?.status ?? 'expected']?.label}</Badge>
          </div>
          {started ? (
            <>
              <label htmlFor="reflection" className={field.label}>Reflection (optional)</label>
              <textarea id="reflection" rows={2} className={field.textarea} value={reflection} onChange={(e) => setReflection(e.target.value)} maxLength={2000} placeholder="What will you do differently?" />
              <button type="button" disabled={pending} className={btn.secondary} onClick={() => run(() => reportAttendance(conferenceId, reflection))}>
                {mine && mine.status !== 'expected' ? 'Save reflection' : 'I attended'}
              </button>
              <p className={field.hint}>The Chief Resident or Training Officer confirms attendance; only confirmed attendance counts.</p>
            </>
          ) : (
            <p className={field.hint}>You can report attendance from the conference date.</p>
          )}
        </div>
      ) : null}

      {open && reader ? (
        <div className="space-y-3">
          <ul className="divide-y divide-line">
            {residents.map((r) => (
              <li key={r.id} className="py-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate font-medium text-ink">
                    {r.name_snapshot}
                    {!r.expected ? <span className="ml-1 text-xs text-muted">(not expected)</span> : null}
                  </span>
                  <Badge tone={ATTENDANCE_STATUS[r.status]?.tone ?? 'neutral'}>{ATTENDANCE_STATUS[r.status]?.label ?? r.status}</Badge>
                </div>
                {r.reflection ? <p className="mt-1 text-xs text-muted">“{r.reflection}”</p> : null}
                <div className="mt-1 flex flex-wrap gap-1" role="group" aria-label={`Attendance for ${r.name_snapshot}`}>
                  {MARKS.map(([v, l]) => (
                    <button
                      key={v}
                      type="button"
                      disabled={pending || (!started && v !== 'exempt' && v !== 'absent_excused')}
                      aria-pressed={r.status === v}
                      onClick={() => run(() => setAttendance(conferenceId, { resident_id: r.resident_id! }, v))}
                      className={cx('min-h-9 rounded-full border px-3 text-xs font-semibold disabled:opacity-40', r.status === v ? 'border-accent bg-accent-soft text-accent' : 'border-line text-ink')}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          <div>
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Consultants present</div>
            {consultants.length === 0 ? <p className="text-sm text-muted">None recorded.</p> : null}
            <ul className="space-y-1 text-sm">
              {consultants.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2">
                  <span className="text-ink">{c.name_snapshot}</span>
                  <Badge tone={ATTENDANCE_STATUS[c.status]?.tone ?? 'neutral'}>{ATTENDANCE_STATUS[c.status]?.label ?? c.status}</Badge>
                </li>
              ))}
            </ul>
            {started ? (
              <div className="mt-2 flex gap-2">
                <select
                  aria-label="Consultant attending"
                  className={cx(field.input, 'mt-0')}
                  value={consultant}
                  onFocus={async () => !people && setPeople(await loadPeople())}
                  onChange={(e) => setConsultant(e.target.value)}
                >
                  <option value="">Add a consultant who attended…</option>
                  {people?.consultants.filter((c) => !consultants.some((x) => x.consultant_id === c.id)).map((c) => (
                    <option key={c.id} value={c.id}>{c.full_name}</option>
                  ))}
                </select>
                <button type="button" className={btn.secondary} disabled={!consultant || pending} onClick={() => run(() => setAttendance(conferenceId, { consultant_id: consultant }, 'present'), () => setConsultant(''))}>
                  Add
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      {open && !reader && !ctx.resident ? <p className="text-sm text-muted">Attendance is recorded by the Chief Resident and Training Officers.</p> : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </Card>
  );
}

// ── files ────────────────────────────────────────────────────────────────────────────────
function FilesCard({ ctx, conferenceId, attachments, canWork, closed }: { ctx: AppContext; conferenceId: string; attachments: ConfData['attachments']; canWork: boolean; closed: boolean }) {
  const { pending, error, run, setError } = useAction();
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState('slides');
  const [attested, setAttested] = useState(false);
  const [inputKey, setInputKey] = useState(0);
  const open = async (path: string) => {
    const url = await attachmentLink(path);
    if (url) window.open(url, '_blank', 'noopener');
    else setError('This file could not be opened. You may not have access to it.');
  };
  return (
    <Card title="Files">
      {!canWork ? (
        <p className="text-sm text-muted">Files are visible to the organizer, the assigned participants and the Chief Resident and Training Officers.</p>
      ) : (
        <div className="space-y-3">
          {attachments.length === 0 ? <p className="text-sm text-muted">No files yet.</p> : null}
          <ul className="divide-y divide-line">
            {attachments.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-medium text-ink">{fileLabel(a.storage_path)}</div>
                  <div className="text-xs text-muted">
                    {ATTACHMENT_KINDS.find(([v]) => v === a.kind)?.[1] ?? a.kind} · {a.uploader?.full_name ?? '—'} · {formatDate(a.uploaded_at)}
                  </div>
                </div>
                <button type="button" className={btn.secondary} onClick={() => open(a.storage_path)}>Open</button>
              </li>
            ))}
          </ul>
          {!closed ? (
            <form
              className="space-y-2 rounded-lg border border-line p-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!file) return;
                run(() => uploadAttachment(conferenceId, ctx.user_id, file, kind, attested), () => {
                  setFile(null);
                  setAttested(false);
                  setInputKey((k) => k + 1);
                });
              }}
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor="file" className={field.label}>File</label>
                  <input key={inputKey} id="file" type="file" accept={FILE_TYPES} className="mt-1 block w-full text-sm text-ink" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                </div>
                <div>
                  <label htmlFor="kind" className={field.label}>Kind</label>
                  <select id="kind" className={field.input} value={kind} onChange={(e) => setKind(e.target.value)}>
                    {ATTACHMENT_KINDS.map(([v, l]) => (
                      <option key={v} value={v}>{l}</option>
                    ))}
                  </select>
                </div>
              </div>
              <label className="flex items-start gap-3 text-sm text-ink">
                <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--accent)]" checked={attested} onChange={(e) => setAttested(e.target.checked)} />
                I confirm this file has no patient names, initials, hospital numbers, dates of birth or identifiable photos.
              </label>
              <button type="submit" disabled={pending || !file || !attested} className={btn.secondary}>{pending ? 'Uploading…' : 'Upload file'}</button>
              <p className={field.hint}>PDF, PowerPoint, Word, Excel, PNG or JPEG, up to 20 MB. Files are private; links expire after two minutes.</p>
            </form>
          ) : null}
        </div>
      )}
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </Card>
  );
}
