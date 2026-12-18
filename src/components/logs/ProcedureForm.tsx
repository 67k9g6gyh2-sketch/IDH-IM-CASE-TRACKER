'use client';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { caseHref } from '@/lib/base-path';
import { refreshData } from '@/lib/use-load';
import type { ActionResult } from '@/lib/types';
import type { ProcedureInput } from '@/lib/validation';
import { PARTICIPATION, PROCEDURE_PARTICIPATION, type Participation } from '@/lib/labels';
import { ChoiceChips } from '../pickers';
import { btn, cx, field, Notice } from '../ui';

export interface ProcedureOption {
  item_id: string;
  item_name: string;
  domain: string;
  recommended_minimum: number | null;
  min_level: string | null;
}

export function ProcedureForm({
  procedures,
  encounters,
  consultants,
  today,
  initialEncounter,
  save,
}: {
  procedures: ProcedureOption[];
  encounters: { id: string; label: string }[];
  consultants: { id: string; full_name: string }[];
  today: string;
  initialEncounter: string | null;
  save: (input: ProcedureInput) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [requestId] = useState(() => crypto.randomUUID());
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [itemId, setItemId] = useState('');
  const [date, setDate] = useState(today);
  const [encounter, setEncounter] = useState(initialEncounter ?? '');
  const [participation, setParticipation] = useState<Participation | null>(null);
  const [consultant, setConsultant] = useState('');
  const [attempts, setAttempts] = useState('');
  const [indication, setIndication] = useState('');
  const [outcome, setOutcome] = useState('');
  const [complications, setComplications] = useState('');
  const [reflection, setReflection] = useState('');

  const byDomain = useMemo(() => {
    const m = new Map<string, ProcedureOption[]>();
    for (const p of procedures) m.set(p.domain, [...(m.get(p.domain) ?? []), p]);
    return [...m.entries()];
  }, [procedures]);
  const chosen = procedures.find((p) => p.item_id === itemId);

  function submit() {
    setError(null);
    if (!itemId) return setError('Choose the procedure.');
    if (!participation) return setError('Choose your participation.');
    start(async () => {
      const r = await save({
        client_request_id: requestId,
        item_id: itemId,
        encounter_id: encounter || null,
        performed_on: date,
        indication,
        participation,
        supervising_consultant_id: consultant || null,
        attempts: attempts ? Number(attempts) : null,
        outcome,
        complications,
        reflection,
      });
      if (!r.ok) return setError(r.error);
      refreshData();
      router.push(encounter ? caseHref(encounter) : '/procedures');
    });
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-5" noValidate>
      <div>
        <label htmlFor="proc" className={field.label}>Procedure</label>
        <select id="proc" value={itemId} onChange={(e) => setItemId(e.target.value)} className={field.input} required>
          <option value="">Choose…</option>
          {byDomain.map(([domain, list]) => (
            <optgroup key={domain} label={domain}>
              {list.map((p) => (
                <option key={p.item_id} value={p.item_id}>
                  {p.item_name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {chosen?.min_level ? (
          <p className={field.hint}>
            Counts toward the Annex A minimum ({chosen.recommended_minimum}) when verified at “{PROCEDURE_PARTICIPATION[chosen.min_level as Participation]}” or higher (proposed rule).
          </p>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="pdate" className={field.label}>Date</label>
          <input id="pdate" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={field.input} />
        </div>
        <div>
          <label htmlFor="attempts" className={field.label}>Attempts</label>
          <input id="attempts" type="number" inputMode="numeric" min={1} max={20} value={attempts} onChange={(e) => setAttempts(e.target.value)} className={field.input} />
        </div>
      </div>
      <div>
        <label htmlFor="enc" className={field.label}>Linked case</label>
        <select id="enc" value={encounter} onChange={(e) => setEncounter(e.target.value)} className={field.input}>
          <option value="">Not linked (standalone entry)</option>
          {encounters.map((e) => (
            <option key={e.id} value={e.id}>{e.label}</option>
          ))}
        </select>
      </div>
      <div>
        <span className={field.label}>Your participation</span>
        <ChoiceChips name="Your participation" options={PARTICIPATION.map((p) => [p, PROCEDURE_PARTICIPATION[p]] as const)} value={participation} onChange={setParticipation} columns="grid-cols-1 sm:grid-cols-2" />
      </div>
      <div>
        <label htmlFor="pcons" className={field.label}>Supervising consultant</label>
        <select id="pcons" value={consultant} onChange={(e) => setConsultant(e.target.value)} className={field.input}>
          <option value="">Not applicable</option>
          {consultants.map((c) => (
            <option key={c.id} value={c.id}>{c.full_name}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="ind" className={field.label}>Indication</label>
        <input id="ind" value={indication} onChange={(e) => setIndication(e.target.value)} maxLength={300} className={field.input} />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="out" className={field.label}>Outcome</label>
          <input id="out" value={outcome} onChange={(e) => setOutcome(e.target.value)} maxLength={200} placeholder="e.g. successful, 2nd attempt" className={field.input} />
        </div>
        <div>
          <label htmlFor="comp" className={field.label}>Complications</label>
          <input id="comp" value={complications} onChange={(e) => setComplications(e.target.value)} maxLength={300} placeholder="None" className={field.input} />
        </div>
      </div>
      <div>
        <label htmlFor="prefl" className={field.label}>Reflection <span className="font-normal text-muted">(optional)</span></label>
        <textarea id="prefl" value={reflection} onChange={(e) => setReflection(e.target.value)} rows={3} maxLength={2000} className={field.textarea} />
      </div>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <button type="submit" disabled={pending} className={cx(btn.accent, 'w-full sm:w-auto')}>
        {pending ? 'Saving…' : 'Save for review'}
      </button>
    </form>
  );
}
