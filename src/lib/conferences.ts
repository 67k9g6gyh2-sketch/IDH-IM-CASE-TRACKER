// Conference records (Phase 2). Runs as the signed-in user: the database decides who may schedule, assign duties,
// edit documentation, record attendance, see files and approve.
import { supabase } from '@/lib/supabase/browser';
import { friendlyDbError } from '@/lib/validation';
import { LOAD_FAILED, must } from '@/lib/api';
import type { ActionResult } from '@/lib/types';
import type { ConferenceRole } from '@/lib/labels';

export interface ConferenceType {
  id: number;
  name: string;
  is_case_based: boolean;
  requires_moderator: boolean;
  requires_reactor: boolean;
}

export interface ConferenceRow {
  id: string;
  conference_code: string;
  title: string;
  conference_date: string;
  start_time: string | null;
  end_time: string | null;
  venue: string | null;
  status: string;
  type: { name: string } | null;
  conference_participants: { name_snapshot: string; role: { code: string; label: string } | null }[];
}

const LIST_SELECT =
  'id, conference_code, title, conference_date, start_time, end_time, venue, status, type:conference_types(name), conference_participants(name_snapshot, role:conference_participant_roles(code, label))';

/** Conferences between two dates (inclusive), earliest first. */
export async function loadConferences(from: string, to: string): Promise<ConferenceRow[]> {
  const res = await supabase()
    .from('conferences')
    .select(LIST_SELECT)
    .gte('conference_date', from)
    .lte('conference_date', to)
    .order('conference_date')
    .order('start_time', { nullsFirst: false });
  return (must(res) ?? []) as unknown as ConferenceRow[];
}

/** Most recent conferences up to a date, latest first. */
export async function loadPastConferences(before: string, limit = 60): Promise<ConferenceRow[]> {
  const res = await supabase()
    .from('conferences')
    .select(LIST_SELECT)
    .lt('conference_date', before)
    .order('conference_date', { ascending: false })
    .limit(limit);
  return (must(res) ?? []) as unknown as ConferenceRow[];
}

export interface MyConferenceRecord {
  conference_id: string;
  conference_code: string;
  title: string;
  conference_date: string;
  type: string;
  status: string;
  roles: string[];
  attendance: string | null;
  expected: boolean;
}

export async function loadMyRecord(): Promise<MyConferenceRecord[]> {
  return (must(await supabase().rpc('my_conference_record')) ?? []) as MyConferenceRecord[];
}

export interface ConferenceSummary {
  expected_conferences: number;
  attended: number;
  excused_or_exempt: number;
  unverified: number;
  attendance_pct: number | null;
  presentations: number;
  moderated: number;
  other_roles: number;
}

export async function loadConferenceSummary(residentId: string): Promise<ConferenceSummary | null> {
  const data = must(await supabase().rpc('resident_conference_summary', { p_resident: residentId }));
  return ((Array.isArray(data) ? data[0] : data) ?? null) as ConferenceSummary | null;
}

export interface ConferenceDetail {
  id: string;
  conference_code: string;
  type_id: number;
  title: string;
  conference_date: string;
  start_time: string | null;
  end_time: string | null;
  venue: string | null;
  status: string;
  created_by: string;
  case_presentation_title: string | null;
  primary_case_diagnosis: string | null;
  associated_conditions: string | null;
  deidentified_summary: string | null;
  learning_objectives: string | null;
  case_fields_not_applicable: boolean;
  not_applicable_reason: string | null;
  key_learning_points: string | null;
  reactor_recommendations: string | null;
  discussion_points: string | null;
  action_items: string | null;
  cancelled_reason: string | null;
  approved_at: string | null;
  type: ConferenceType | null;
  subspecialty: { name: string } | null;
  approver: { full_name: string } | null;
}

export interface Participant {
  id: number;
  name_snapshot: string;
  title_snapshot: string | null;
  resident_id: string | null;
  consultant_id: string | null;
  role: { code: string; label: string } | null;
}

export interface AttendanceRow {
  id: number;
  resident_id: string | null;
  consultant_id: string | null;
  name_snapshot: string;
  expected: boolean;
  status: string;
  reflection: string | null;
}

export interface Attachment {
  id: string;
  storage_path: string;
  kind: string;
  uploaded_at: string;
  uploader: { full_name: string } | null;
}

export async function loadConference(id: string | null) {
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const sb = supabase();
  const conf = must(
    await sb
      .from('conferences')
      .select(
        `id, conference_code, type_id, title, conference_date, start_time, end_time, venue, status, created_by,
         case_presentation_title, primary_case_diagnosis, associated_conditions, deidentified_summary, learning_objectives,
         case_fields_not_applicable, not_applicable_reason, key_learning_points, reactor_recommendations, discussion_points,
         action_items, cancelled_reason, approved_at,
         type:conference_types(id, name, is_case_based, requires_moderator, requires_reactor),
         subspecialty:subspecialties(name), approver:profiles!conferences_approved_by_fkey(full_name)`,
      )
      .eq('id', id)
      .maybeSingle(),
  );
  if (!conf) return null;
  const [participants, attendance, attachments, caseLinks, history] = await Promise.all([
    sb.from('conference_participants').select('id, name_snapshot, title_snapshot, resident_id, consultant_id, role:conference_participant_roles(code, label)').eq('conference_id', id).order('role_id'),
    sb.from('conference_attendance').select('id, resident_id, consultant_id, name_snapshot, expected, status, reflection').eq('conference_id', id).order('name_snapshot'),
    sb.from('conference_attachments').select('id, storage_path, kind, uploaded_at, uploader:profiles!conference_attachments_uploaded_by_fkey(full_name)').eq('conference_id', id).order('uploaded_at'),
    sb.from('conference_case_links').select('encounter_id').eq('conference_id', id),
    sb.from('validation_events').select('action, from_status, to_status, feedback, created_at').eq('subject_table', 'conferences').eq('subject_id', id).order('created_at', { ascending: false }),
  ]);
  if ([participants, attendance, attachments, caseLinks, history].some((r) => r.error)) throw new Error(LOAD_FAILED);
  return {
    conf: conf as unknown as ConferenceDetail,
    participants: (participants.data ?? []) as unknown as Participant[],
    attendance: (attendance.data ?? []) as AttendanceRow[],
    attachments: (attachments.data ?? []) as unknown as Attachment[],
    caseLinks: (caseLinks.data ?? []).map((r) => r.encounter_id as string),
    history: (history.data ?? []) as { action: string; from_status: string | null; to_status: string | null; feedback: string | null; created_at: string }[],
  };
}

export interface People {
  residents: { id: string; name: string; year_level: number }[];
  consultants: { id: string; full_name: string; subspecialty: string | null }[];
  types: ConferenceType[];
  subspecialties: { id: number; name: string }[];
}

/** Choices for the schedule form: active residents and consultants, conference types, subspecialties. */
export async function loadPeople(): Promise<People> {
  const sb = supabase();
  const [res, cons, types, subs] = await Promise.all([
    sb.from('residents').select('id, current_year_level, status, user:profiles!residents_user_id_fkey(full_name, is_active)').eq('status', 'active'),
    sb.from('consultants').select('id, full_name, is_active, subspecialty:subspecialties(name)').eq('is_active', true).order('full_name'),
    sb.from('conference_types').select('id, name, is_case_based, requires_moderator, requires_reactor').eq('is_active', true).order('id'),
    sb.from('subspecialties').select('id, name').order('id'),
  ]);
  const residents = ((must(res) ?? []) as unknown as { id: string; current_year_level: number; user: { full_name: string; is_active: boolean } | null }[])
    .filter((r) => r.user?.is_active)
    .map((r) => ({ id: r.id, name: r.user!.full_name, year_level: r.current_year_level }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const consultants = ((must(cons) ?? []) as unknown as { id: string; full_name: string; subspecialty: { name: string } | null }[]).map((c) => ({
    id: c.id,
    full_name: c.full_name,
    subspecialty: c.subspecialty?.name ?? null,
  }));
  return { residents, consultants, types: (must(types) ?? []) as ConferenceType[], subspecialties: (must(subs) ?? []) as { id: number; name: string }[] };
}

// ── writes ─────────────────────────────────────────────────────────────────────────────
export interface ParticipantInput {
  role: ConferenceRole;
  resident_id?: string;
  consultant_id?: string;
  external_name?: string;
  external_affiliation?: string;
}

export interface ScheduleInput {
  type_id: number;
  title: string;
  conference_date: string;
  start_time?: string;
  end_time?: string;
  venue?: string;
  organizing_subspecialty_id?: number | null;
  participants: ParticipantInput[];
}

const fail = (message: string | undefined, fallback: string): ActionResult<never> => ({ ok: false, error: friendlyConferenceError(message, fallback) });

function friendlyConferenceError(message: string | undefined, fallback: string) {
  if (!message) return fallback;
  const known = ['enter ', 'choose ', 'only ', 'conference is', 'attendance can', 'approval is', 'review is', 'moderator not', 'reactor not',
    'case presentation title', 'not an organizer', 'not permitted', 'participant not found'];
  if (known.some((k) => message.toLowerCase().includes(k))) return message.charAt(0).toUpperCase() + message.slice(1) + (message.endsWith('.') ? '' : '.');
  return friendlyDbError(message, fallback);
}

export async function scheduleConference(input: ScheduleInput): Promise<ActionResult<{ id: string }>> {
  if (!input.title.trim()) return { ok: false, error: 'Enter a title.' };
  if (!input.conference_date) return { ok: false, error: 'Enter the conference date.' };
  if (input.start_time && input.end_time && input.end_time <= input.start_time) return { ok: false, error: 'The end time must be after the start time.' };
  const { data, error } = await supabase().rpc('create_conference', { p: input });
  if (error || !data) return fail(error?.message, 'The conference could not be scheduled. Try again.');
  return { ok: true, data: { id: data as string } };
}

export async function addParticipant(conferenceId: string, p: ParticipantInput): Promise<ActionResult> {
  const { error } = await supabase().rpc('add_conference_participant', { p_conf: conferenceId, p });
  return error ? fail(error.message, 'The duty could not be added.') : { ok: true };
}

export async function removeParticipant(id: number): Promise<ActionResult> {
  const { error, count } = await supabase().from('conference_participants').delete({ count: 'exact' }).eq('id', id);
  if (error || count === 0) return { ok: false, error: 'The duty could not be removed. Only the organizer can change duties before submission.' };
  return { ok: true };
}

export type Documentation = Pick<
  ConferenceDetail,
  | 'title'
  | 'venue'
  | 'case_presentation_title'
  | 'primary_case_diagnosis'
  | 'associated_conditions'
  | 'deidentified_summary'
  | 'learning_objectives'
  | 'case_fields_not_applicable'
  | 'not_applicable_reason'
  | 'key_learning_points'
  | 'reactor_recommendations'
  | 'discussion_points'
  | 'action_items'
>;

export async function saveDocumentation(conferenceId: string, doc: Documentation): Promise<ActionResult> {
  const clean = Object.fromEntries(
    Object.entries(doc).map(([k, v]) => [k, typeof v === 'string' ? v.trim().slice(0, 4000) || null : v]),
  ) as Documentation;
  if (!clean.title) return { ok: false, error: 'Enter a title.' };
  if (clean.case_fields_not_applicable && !clean.not_applicable_reason) return { ok: false, error: 'Say why the case fields do not apply.' };
  const { error, count } = await supabase().from('conferences').update(clean, { count: 'exact' }).eq('id', conferenceId);
  if (error || count === 0) return { ok: false, error: 'The documentation could not be saved. It may already be submitted, or you are not its organizer or presenter.' };
  return { ok: true };
}

export async function advanceConference(conferenceId: string, to: string, note?: string): Promise<ActionResult> {
  const { error } = await supabase().rpc('advance_conference', { p_conf: conferenceId, p_to: to, p_note: note ?? null });
  return error ? fail(error.message, 'The status could not be changed. Try again.') : { ok: true };
}

export async function setAttendance(conferenceId: string, who: { resident_id?: string; consultant_id?: string }, status: string): Promise<ActionResult> {
  const { error } = await supabase().rpc('set_attendance', {
    p_conf: conferenceId,
    p_resident: who.resident_id ?? null,
    p_consultant: who.consultant_id ?? null,
    p_status: status,
  });
  return error ? fail(error.message, 'Attendance could not be saved.') : { ok: true };
}

export async function reportAttendance(conferenceId: string, reflection: string): Promise<ActionResult> {
  const { error } = await supabase().rpc('report_attendance', { p_conf: conferenceId, p_reflection: reflection });
  return error ? fail(error.message, 'Your attendance could not be saved.') : { ok: true };
}

export async function linkCase(conferenceId: string, encounterId: string): Promise<ActionResult> {
  const { error } = await supabase().from('conference_case_links').insert({ conference_id: conferenceId, encounter_id: encounterId });
  if (error && error.code !== '23505') return { ok: false, error: 'The case could not be linked.' };
  return { ok: true };
}

export async function unlinkCase(conferenceId: string, encounterId: string): Promise<ActionResult> {
  const { error } = await supabase().from('conference_case_links').delete().eq('conference_id', conferenceId).eq('encounter_id', encounterId);
  return error ? { ok: false, error: 'The case link could not be removed.' } : { ok: true };
}

// ── files: private bucket, short-lived signed links ───────────────────────────────────────
export const FILE_BUCKET = 'conference-files';
export const FILE_TYPES = '.pdf,.pptx,.docx,.xlsx,.png,.jpg,.jpeg';
const MAX_BYTES = 20 * 1024 * 1024;

export async function uploadAttachment(conferenceId: string, userId: string, file: File, kind: string, attested: boolean): Promise<ActionResult> {
  if (!attested) return { ok: false, error: 'Confirm that the file has no patient names, hospital numbers or identifiable photos.' };
  if (file.size > MAX_BYTES) return { ok: false, error: 'Files can be up to 20 MB.' };
  const safe = file.name.replace(/[^A-Za-z0-9._-]+/g, '-').slice(-80) || 'file';
  const path = `${conferenceId}/${crypto.randomUUID()}-${safe}`;
  const sb = supabase();
  const up = await sb.storage.from(FILE_BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false });
  if (up.error) {
    return { ok: false, error: /mime|type/i.test(up.error.message) ? 'That file type is not accepted. Use PDF, PowerPoint, Word, Excel, PNG or JPEG.' : 'The file could not be uploaded. Only the organizer, assigned participants and reviewers can add files.' };
  }
  const { error } = await sb.from('conference_attachments').insert({ conference_id: conferenceId, storage_path: path, kind, deidentified_attested: true, uploaded_by: userId });
  if (error) return { ok: false, error: 'The file was uploaded but could not be recorded. Try again.' };
  return { ok: true };
}

/** A download link valid for two minutes, issued only if the database allows this user to see the file. */
export async function attachmentLink(path: string): Promise<string | null> {
  const { data } = await supabase().storage.from(FILE_BUCKET).createSignedUrl(path, 120);
  return data?.signedUrl ?? null;
}

export const fileLabel = (path: string) => path.split('/').pop()?.replace(/^[0-9a-f-]{36}-/, '') ?? path;
