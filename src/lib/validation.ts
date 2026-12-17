import { z } from 'zod';
import { PARTICIPATION, SETTING_VALUES } from './labels';

const uuid = z.string().uuid();
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep text fields under ${max} characters.`)
    .nullish()
    .transform((v) => (v ? v : null));

export const REFERENCE_CODE_RULE = 'Reference code: 4–32 letters, digits or hyphens. Never a patient name or hospital number.';

export const caseSchema = z
  .object({
    client_request_id: uuid,
    reference_code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{4,32}$/, REFERENCE_CODE_RULE),
    encounter_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the encounter date.'),
    setting: z.enum(SETTING_VALUES, { errorMap: () => ({ message: 'Choose the clinical setting.' }) }),
    resident_role: z.string().trim().min(1, 'Choose your role in the encounter.').max(80),
    supervising_consultant_id: uuid.nullable(),
    age_group_id: z.number().int().positive().nullable(),
    sex: z.enum(['female', 'male', 'not_recorded']),
    is_follow_up: z.boolean(),
    participation: z.enum(PARTICIPATION, { errorMap: () => ({ message: 'Choose your involvement in the case.' }) }),
    chief_complaint: optText(300),
    disposition: optText(200),
    reflection: optText(2000),
    diagnoses: z
      .array(z.object({ term_id: uuid.nullable(), free_text: optText(200), is_primary: z.boolean() }))
      .min(1, 'Add the primary diagnosis.')
      .max(10, 'Up to 10 diagnoses per case.'),
    items: z
      .array(z.object({ item_id: uuid, participation: z.enum(PARTICIPATION).nullable(), suggested: z.boolean() }))
      .max(40, 'Up to 40 competencies per case.'),
    submit: z.boolean(),
  })
  .refine((v) => !v.submit || v.items.length > 0, {
    message: 'Tick at least one competency before submitting (or save as a draft).',
    path: ['items'],
  });
export type CaseInput = z.input<typeof caseSchema>;

export const procedureSchema = z.object({
  client_request_id: uuid,
  item_id: uuid,
  encounter_id: uuid.nullable(),
  performed_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date.'),
  indication: optText(300),
  participation: z.enum(PARTICIPATION, { errorMap: () => ({ message: 'Choose your participation.' }) }),
  supervising_consultant_id: uuid.nullable(),
  attempts: z.number().int().min(1).max(20).nullable(),
  outcome: optText(200),
  complications: optText(300),
  reflection: optText(2000),
});
export type ProcedureInput = z.input<typeof procedureSchema>;

export const readingSchema = z
  .object({
    client_request_id: uuid,
    item_id: uuid,
    encounter_id: uuid.nullable(),
    performed_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date.'),
    observed: z.boolean(),
    explained_indication: z.boolean(),
    interpreted: z.boolean(),
    correlated_clinically: z.boolean(),
    reviewer_id: uuid.nullable(),
  })
  .refine((v) => v.observed || v.explained_indication || v.interpreted || v.correlated_clinically, {
    message: 'Tick what you actually did with this test.',
  });
export type ReadingInput = z.input<typeof readingSchema>;

/** Our own database messages are written for users; anything else becomes a generic message. */
export function friendlyDbError(message: string | undefined, fallback: string): string {
  if (!message) return fallback;
  const known = ['reference code', 'future', 'only residents', 'curriculum', 'cannot be edited', 'not your', 'link at least one',
    'does not belong', 'only unsubmitted drafts', 'channel', 'another resident'];
  if (known.some((k) => message.toLowerCase().includes(k))) return message.charAt(0).toUpperCase() + message.slice(1) + (message.endsWith('.') ? '' : '.');
  return fallback;
}
