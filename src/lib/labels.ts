// Display labels and option lists shared by screens and server-side validation.

export const APP_TIMEZONE = 'Asia/Manila';

export function todayInManila(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: APP_TIMEZONE }).format(new Date());
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00+08:00' : iso);
  return new Intl.DateTimeFormat('en-PH', { timeZone: APP_TIMEZONE, day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

export const SETTINGS = [
  ['emergency_room', 'Emergency Room'],
  ['ward', 'Ward'],
  ['medical_icu', 'Medical ICU'],
  ['surgical_icu', 'Surgical ICU'],
  ['outpatient', 'Outpatient Department'],
  ['service_ward', 'Service Ward'],
  ['subspecialty_rotation', 'Subspecialty Rotation'],
  ['interdepartmental_referral', 'Interdepartmental Referral'],
  ['community_medicine', 'Community Medicine'],
  ['other', 'Other'],
] as const;
export type Setting = (typeof SETTINGS)[number][0];
export const SETTING_VALUES = SETTINGS.map(([v]) => v) as [Setting, ...Setting[]];
export const settingLabel = (v: string) => SETTINGS.find(([k]) => k === v)?.[1] ?? v;

/** Involvement options adapted to the activity (spec §11). Values are the database participation levels. */
export const PARTICIPATION = ['observed', 'assisted', 'performed_direct', 'performed_indirect', 'independent'] as const;
export type Participation = (typeof PARTICIPATION)[number];
export const ENCOUNTER_PARTICIPATION: Record<Participation, string> = {
  observed: 'Observed',
  assisted: 'Assisted',
  performed_direct: 'Managed, direct supervision',
  performed_indirect: 'Managed, indirect supervision',
  independent: 'Managed independently (within privileges)',
};
export const PROCEDURE_PARTICIPATION: Record<Participation, string> = {
  observed: 'Observed',
  assisted: 'Assisted',
  performed_direct: 'Performed under direct supervision',
  performed_indirect: 'Performed under indirect supervision',
  independent: 'Performed independently (within privileges)',
};

export const SEX_OPTIONS = [
  ['female', 'Female'],
  ['male', 'Male'],
  ['not_recorded', 'Not recorded'],
] as const;

export const ENTRY_STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  submitted: { label: 'Submitted', tone: 'info' },
  pending_review: { label: 'Pending review', tone: 'info' },
  partially_verified: { label: 'Partly verified', tone: 'warn' },
  verified: { label: 'Verified', tone: 'good' },
  returned: { label: 'Returned', tone: 'bad' },
  rejected: { label: 'Rejected', tone: 'bad' },
  amendment_requested: { label: 'Amendment requested', tone: 'warn' },
  amended_reverified: { label: 'Amended and re-verified', tone: 'good' },
};
export const COMPONENT_STATUS: Record<string, { label: string; tone: Tone }> = {
  claimed: { label: 'Pending review', tone: 'info' },
  verified: { label: 'Verified', tone: 'good' },
  returned: { label: 'Returned', tone: 'bad' },
  rejected: { label: 'Rejected', tone: 'bad' },
  withdrawn: { label: 'Withdrawn', tone: 'neutral' },
};
export type Tone = 'neutral' | 'info' | 'good' | 'warn' | 'bad';

export type Band = 'green' | 'blue' | 'yellow' | 'orange' | 'red' | 'gray';
export const BANDS: Record<Band, { label: string; cls: string }> = {
  green: { label: '100% or more', cls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100' },
  blue: { label: '75–99%', cls: 'bg-sky-100 text-sky-900 dark:bg-sky-900/50 dark:text-sky-100' },
  yellow: { label: '50–74%', cls: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100' },
  orange: { label: '25–49%', cls: 'bg-orange-100 text-orange-900 dark:bg-orange-900/50 dark:text-orange-100' },
  red: { label: 'Below 25%', cls: 'bg-rose-100 text-rose-900 dark:bg-rose-900/50 dark:text-rose-100' },
  gray: { label: 'No numerical target', cls: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100' },
};
export const BAR_COLOR: Record<Band, string> = {
  green: 'bg-emerald-600',
  blue: 'bg-sky-600',
  yellow: 'bg-amber-500',
  orange: 'bg-orange-500',
  red: 'bg-rose-600',
  gray: 'bg-slate-400',
};
export function bandFor(pct: number | null | undefined): Band {
  if (pct === null || pct === undefined) return 'gray';
  if (pct >= 100) return 'green';
  if (pct >= 75) return 'blue';
  if (pct >= 50) return 'yellow';
  if (pct >= 25) return 'orange';
  return 'red';
}

export const TABLE_KIND_LABEL: Record<string, string> = {
  sign_symptom: 'Sign or symptom',
  disease: 'Disease',
  emergency: 'Emergency',
  diagnostic_test: 'Diagnostic test',
  procedure: 'Procedure',
  intervention: 'Intervention',
  preventive: 'Prevention',
  supportive_care: 'Supportive care',
  transfusion_topic: 'Transfusion medicine',
  rrt_option: 'Renal replacement therapy',
};
