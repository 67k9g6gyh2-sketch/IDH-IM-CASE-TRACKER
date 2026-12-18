'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { caseHref } from '@/lib/base-path';
import { refreshData } from '@/lib/use-load';
import type { ActionResult, CatalogItem } from '@/lib/types';
import type { ReadingInput } from '@/lib/validation';
import { CatalogSearch } from '../pickers';
import { IconX } from '../icons';
import { btn, cx, field, Notice } from '../ui';

const STEPS = [
  ['observed', 'Observed the test being done or read'],
  ['explained_indication', 'Explained its indication'],
  ['interpreted', 'Interpreted the findings myself'],
  ['correlated_clinically', 'Correlated the findings with the patient'],
] as const;
type Step = (typeof STEPS)[number][0];

export function ReadingForm({
  encounters,
  consultants,
  today,
  initialEncounter,
  searchCatalog,
  save,
}: {
  encounters: { id: string; label: string }[];
  consultants: { id: string; full_name: string }[];
  today: string;
  initialEncounter: string | null;
  searchCatalog: (q: string, channel: CatalogItem['channel'] | null) => Promise<CatalogItem[]>;
  save: (input: ReadingInput) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [requestId] = useState(() => crypto.randomUUID());
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [test, setTest] = useState<CatalogItem | null>(null);
  const [date, setDate] = useState(today);
  const [encounter, setEncounter] = useState(initialEncounter ?? '');
  const [reviewer, setReviewer] = useState('');
  const [steps, setSteps] = useState<Record<Step, boolean>>({ observed: false, explained_indication: false, interpreted: false, correlated_clinically: false });

  function submit() {
    setError(null);
    if (!test) return setError('Choose the test.');
    start(async () => {
      const r = await save({ client_request_id: requestId, item_id: test.item_id, encounter_id: encounter || null, performed_on: date, reviewer_id: reviewer || null, ...steps });
      if (!r.ok) return setError(r.error);
      refreshData();
      router.push(encounter ? caseHref(encounter) : '/diagnostics');
    });
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-5" noValidate>
      <div>
        <span className={field.label}>Test</span>
        {test ? (
          <div className="mt-1 flex items-start justify-between gap-2 rounded-lg border border-accent/40 bg-accent-soft px-3 py-2">
            <div className="text-sm">
              <div className="font-medium text-ink">{test.item_name}</div>
              <div className="text-xs text-muted">{test.domain}{test.category ? ` · ${test.category}` : ''}{test.recommended_minimum ? ` · minimum ${test.recommended_minimum}` : ''}</div>
            </div>
            <button type="button" onClick={() => setTest(null)} className="rounded-md p-2 text-muted" aria-label="Change test"><IconX /></button>
          </div>
        ) : (
          <div className="mt-1">
            <CatalogSearch search={searchCatalog} channel="interpretation" excludeIds={[]} onPick={setTest} label="Search tests" placeholder="e.g. ABG, chest x-ray, ECG" />
          </div>
        )}
        <p className={field.hint}>The same test is listed under several domains (for example ABG under Pulmonology, Nephrology and Toxicology). Pick the one this reading was for.</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="rdate" className={field.label}>Date</label>
          <input id="rdate" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={field.input} />
        </div>
        <div>
          <label htmlFor="rrev" className={field.label}>Verifying consultant</label>
          <select id="rrev" value={reviewer} onChange={(e) => setReviewer(e.target.value)} className={field.input}>
            <option value="">Choose…</option>
            {consultants.map((c) => (
              <option key={c.id} value={c.id}>{c.full_name}</option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="renc" className={field.label}>Linked case</label>
        <select id="renc" value={encounter} onChange={(e) => setEncounter(e.target.value)} className={field.input}>
          <option value="">Not linked (standalone entry)</option>
          {encounters.map((e) => (
            <option key={e.id} value={e.id}>{e.label}</option>
          ))}
        </select>
      </div>
      <fieldset>
        <legend className={field.label}>What you did</legend>
        <div className="mt-1 space-y-1">
          {STEPS.map(([k, label]) => (
            <label key={k} className="flex min-h-11 items-center gap-3 text-sm text-ink">
              <input type="checkbox" checked={steps[k]} onChange={(e) => setSteps((s) => ({ ...s, [k]: e.target.checked }))} className="h-5 w-5 accent-[var(--accent)]" />
              {label}
            </label>
          ))}
        </div>
        <p className={field.hint}>Credit needs interpretation and clinical correlation, verified by a consultant (proposed rule). Requesting a test earns nothing by itself.</p>
      </fieldset>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <button type="submit" disabled={pending} className={cx(btn.accent, 'w-full sm:w-auto')}>
        {pending ? 'Saving…' : 'Save for review'}
      </button>
    </form>
  );
}
