'use client';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { ActionResult, CatalogItem, DiagnosisTerm, Suggestion } from '@/lib/types';
import { caseHref } from '@/lib/base-path';
import { refreshData } from '@/lib/use-load';
import type { CaseInput } from '@/lib/validation';
import { ENCOUNTER_PARTICIPATION, PARTICIPATION, SETTINGS, SEX_OPTIONS, TABLE_KIND_LABEL, type Participation } from '@/lib/labels';
import { CatalogSearch, ChoiceChips, DiagnosisSearch } from '../pickers';
import { IconX } from '../icons';
import { btn, cx, field, Notice } from '../ui';

export interface PickedDiagnosis {
  term_id: string | null;
  label: string;
  context: string | null;
}
export interface PickedItem {
  item_id: string;
  item_name: string;
  domain: string;
  detail: string;
  suggested: boolean;
  participation: Participation | null;
  locked?: boolean; // already verified: cannot be removed
}
export interface CaseFormInitial {
  encounter_date: string;
  reference_code: string;
  setting: string;
  resident_role: string;
  supervising_consultant_id: string | null;
  age_group_id: number | null;
  sex: 'female' | 'male' | 'not_recorded';
  is_follow_up: boolean;
  participation: Participation | null;
  chief_complaint: string;
  disposition: string;
  reflection: string;
  diagnoses: PickedDiagnosis[];
  items: PickedItem[];
}

export interface CaseFormProps {
  encounterId: string | null;
  initial: CaseFormInitial;
  today: string;
  consultants: { id: string; full_name: string }[];
  ageGroups: { id: number; label: string }[];
  residentRoles: string[];
  frequent: DiagnosisTerm[];
  actions: {
    searchDiagnoses: (q: string) => Promise<DiagnosisTerm[]>;
    searchCatalog: (q: string, channel: CatalogItem['channel'] | null) => Promise<CatalogItem[]>;
    suggest: (termIds: string[]) => Promise<Suggestion[]>;
    save: (input: CaseInput, encounterId: string | null) => Promise<ActionResult<{ id: string }>>;
  };
}

const PARTICIPATION_OPTIONS = PARTICIPATION.map((p) => [p, ENCOUNTER_PARTICIPATION[p]] as const);

export function CaseForm({ encounterId, initial, today, consultants, ageGroups, residentRoles, frequent, actions }: CaseFormProps) {
  const router = useRouter();
  const [requestId] = useState(() => crypto.randomUUID());
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [detailed, setDetailed] = useState(!!(initial.chief_complaint || initial.disposition || initial.reflection));

  const [date, setDate] = useState(initial.encounter_date);
  const [code, setCode] = useState(initial.reference_code);
  const [setting, setSetting] = useState(initial.setting);
  const [role, setRole] = useState(initial.resident_role);
  const [consultant, setConsultant] = useState(initial.supervising_consultant_id ?? '');
  const [ageGroup, setAgeGroup] = useState<number | null>(initial.age_group_id);
  const [sex, setSex] = useState(initial.sex);
  const [followUp, setFollowUp] = useState(initial.is_follow_up);
  const [participation, setParticipation] = useState<Participation | null>(initial.participation);
  const [chiefComplaint, setChiefComplaint] = useState(initial.chief_complaint);
  const [disposition, setDisposition] = useState(initial.disposition);
  const [reflection, setReflection] = useState(initial.reflection);
  const [diagnoses, setDiagnoses] = useState<PickedDiagnosis[]>(initial.diagnoses);
  const [items, setItems] = useState<PickedItem[]>(initial.items);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);

  const termIds = useMemo(() => diagnoses.map((d) => d.term_id).filter((x): x is string => !!x), [diagnoses]);
  const termKey = termIds.join(',');
  useEffect(() => {
    let live = true;
    if (termIds.length === 0) {
      setSuggestions([]);
      return;
    }
    actions.suggest(termIds).then((s) => {
      if (live) setSuggestions(s);
    }).catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termKey]);

  const itemIds = items.map((i) => i.item_id);
  const unpickedSuggestions = suggestions.filter((s) => !itemIds.includes(s.item_id));

  function addDiagnosis(d: PickedDiagnosis) {
    setDiagnoses((cur) => (d.term_id && cur.some((c) => c.term_id === d.term_id) ? cur : [...cur, d]));
  }
  function toggleSuggestion(s: Suggestion, on: boolean) {
    setItems((cur) =>
      on
        ? [...cur, { item_id: s.item_id, item_name: s.item_name, domain: s.domain, detail: detailFor(s.table_kind, s.group_text, s.item_name, s.recommended_minimum), suggested: true, participation: null }]
        : cur.filter((i) => i.item_id !== s.item_id || i.locked),
    );
  }
  function addCatalogItem(c: CatalogItem) {
    setItems((cur) => [
      ...cur,
      { item_id: c.item_id, item_name: c.item_name, domain: c.domain, detail: detailFor(c.table_kind, c.group_text, c.item_name, c.recommended_minimum), suggested: false, participation: null },
    ]);
  }

  function save(submit: boolean) {
    setError(null);
    if (!participation) {
      setError('Choose your involvement in the case.');
      return;
    }
    const input: CaseInput = {
      client_request_id: requestId,
      reference_code: code,
      encounter_date: date,
      setting: setting as CaseInput['setting'],
      resident_role: role,
      supervising_consultant_id: consultant || null,
      age_group_id: ageGroup,
      sex,
      is_follow_up: followUp,
      participation,
      chief_complaint: chiefComplaint,
      disposition,
      reflection,
      diagnoses: diagnoses.map((d, i) => ({ term_id: d.term_id, free_text: d.term_id ? null : d.label, is_primary: i === 0 })),
      items: items.map((i) => ({ item_id: i.item_id, participation: detailed ? i.participation : null, suggested: i.suggested })),
      submit,
    };
    startTransition(async () => {
      const res = await actions.save(input, encounterId);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      refreshData();
      router.push(caseHref(res.data?.id ?? encounterId ?? ''));
    });
  }

  // Group suggestions by domain for scanning.
  const suggestionGroups = useMemo(() => {
    const m = new Map<string, Suggestion[]>();
    for (const s of unpickedSuggestions) m.set(s.domain, [...(m.get(s.domain) ?? []), s]);
    return [...m.entries()];
  }, [unpickedSuggestions]);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(true);
      }}
      className="space-y-6"
      noValidate
    >
      {/* 1. When and where */}
      <fieldset className="space-y-4">
        <legend className="mb-2 text-sm font-bold uppercase tracking-wide text-muted">Encounter</legend>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="date" className={field.label}>Date</label>
            <input id="date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required className={field.input} />
          </div>
          <div>
            <label htmlFor="code" className={field.label}>Reference code</label>
            <input
              id="code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="off"
              maxLength={32}
              placeholder="e.g. W3-1207-02"
              required
              disabled={!!encounterId}
              className={cx(field.input, 'font-mono uppercase')}
            />
          </div>
        </div>
        <p className={field.hint}>Use the department’s non-identifying code. Never a patient name, initials, birth date or hospital number.</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="setting" className={field.label}>Clinical setting</label>
            <select id="setting" value={setting} onChange={(e) => setSetting(e.target.value)} className={field.input} required>
              <option value="">Choose…</option>
              {SETTINGS.map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="role" className={field.label}>Your role</label>
            <select id="role" value={role} onChange={(e) => setRole(e.target.value)} className={field.input} required>
              <option value="">Choose…</option>
              {residentRoles.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="consultant" className={field.label}>Supervising consultant</label>
            <select id="consultant" value={consultant} onChange={(e) => setConsultant(e.target.value)} className={field.input}>
              <option value="">Not applicable</option>
              {consultants.map((c) => (
                <option key={c.id} value={c.id}>{c.full_name}</option>
              ))}
            </select>
            <p className={field.hint}>This consultant will see the case in their review queue.</p>
          </div>
        </div>
        <div>
          <span className={field.label}>Age group</span>
          <ChoiceChips name="Age group" options={ageGroups.map((a) => [a.id, a.label] as const)} value={ageGroup} onChange={setAgeGroup} columns="grid-cols-4" />
        </div>
        <div>
          <span className={field.label}>Sex <span className="font-normal text-muted">(when relevant)</span></span>
          <ChoiceChips name="Sex" options={SEX_OPTIONS} value={sex} onChange={setSex} columns="grid-cols-3" />
        </div>
        <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
          <input type="checkbox" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
          Follow-up of a patient I already logged
        </label>
      </fieldset>

      {/* 2. Diagnoses */}
      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-bold uppercase tracking-wide text-muted">Diagnoses</legend>
        {diagnoses.length > 0 ? (
          <ul className="space-y-2">
            {diagnoses.map((d, i) => (
              <li key={(d.term_id ?? d.label) + i} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-ink">
                    {d.label}
                    {i === 0 ? <span className="ml-2 text-xs font-semibold text-accent">Primary</span> : null}
                  </div>
                  <div className="text-xs text-muted">{d.term_id ? d.context ?? 'Annex A catalog' : 'Typed diagnosis (no suggestions)'}</div>
                </div>
                <button type="button" onClick={() => setDiagnoses((cur) => cur.filter((_, j) => j !== i))} className="rounded-md p-2 text-muted hover:bg-surface-2" aria-label={`Remove ${d.label}`}>
                  <IconX />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <DiagnosisSearch
          search={actions.searchDiagnoses}
          excludeIds={termIds}
          onPick={(t) => addDiagnosis({ term_id: t.term_id, label: t.label, context: t.context })}
          onFreeText={(text) => text && addDiagnosis({ term_id: null, label: text, context: null })}
          autoFocus={!encounterId}
        />
        {diagnoses.length === 0 && frequent.length > 0 ? (
          <div>
            <div className="mb-1 text-xs font-semibold text-muted">Your recent diagnoses</div>
            <div className="flex flex-wrap gap-2">
              {frequent.map((t) => (
                <button key={t.term_id} type="button" onClick={() => addDiagnosis({ term_id: t.term_id, label: t.label, context: t.context })} className="min-h-10 rounded-full border border-line bg-surface px-3 text-sm text-ink hover:border-accent">
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </fieldset>

      {/* 3. Involvement */}
      <fieldset>
        <legend className="mb-2 text-sm font-bold uppercase tracking-wide text-muted">Your involvement</legend>
        <ChoiceChips name="Your involvement" options={PARTICIPATION_OPTIONS} value={participation} onChange={setParticipation} columns="grid-cols-1 sm:grid-cols-2" />
        <p className={field.hint}>Your consultant confirms this when reviewing. Procedures and test interpretations are logged from the saved case.</p>
      </fieldset>

      {/* 4. Competencies */}
      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-bold uppercase tracking-wide text-muted">Annex A competencies</legend>
        {suggestionGroups.length > 0 ? (
          <div className="rounded-xl border border-line bg-surface-2 p-3">
            <p className="mb-2 text-xs text-muted">
              Suggested from the diagnoses (catalog name match, pending Training Officer approval). Tick only what applied to this patient.
            </p>
            {suggestionGroups.map(([domain, list]) => (
              <div key={domain} className="mb-2 last:mb-0">
                <div className="text-xs font-bold uppercase tracking-wide text-muted">{domain}</div>
                <ul>
                  {list.map((s) => (
                    <li key={s.item_id}>
                      <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5">
                        <input type="checkbox" checked={false} onChange={(e) => toggleSuggestion(s, e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--accent)]" />
                        <span className="text-sm">
                          <span className="font-medium text-ink">{s.item_name}</span>
                          <span className="block text-xs text-muted">{detailFor(s.table_kind, s.group_text, s.item_name, s.recommended_minimum)}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : null}

        {items.length > 0 ? (
          <ul className="space-y-2" aria-label="Competencies claimed for this case">
            {items.map((i) => (
              <li key={i.item_id} className="rounded-lg border border-accent/40 bg-accent-soft px-3 py-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 text-sm">
                    <div className="font-medium text-ink">{i.item_name}</div>
                    <div className="text-xs text-muted">{i.domain} · {i.detail}</div>
                  </div>
                  {i.locked ? (
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Verified</span>
                  ) : (
                    <button type="button" onClick={() => setItems((cur) => cur.filter((x) => x.item_id !== i.item_id))} className="rounded-md p-2 text-muted hover:bg-surface" aria-label={`Remove ${i.item_name}`}>
                      <IconX />
                    </button>
                  )}
                </div>
                {detailed && !i.locked ? (
                  <select
                    value={i.participation ?? ''}
                    onChange={(e) => setItems((cur) => cur.map((x) => (x.item_id === i.item_id ? { ...x, participation: (e.target.value || null) as Participation | null } : x)))}
                    aria-label={`Involvement for ${i.item_name}`}
                    className={cx(field.input, 'min-h-10 text-sm')}
                  >
                    <option value="">Same as the case</option>
                    {PARTICIPATION.map((p) => (
                      <option key={p} value={p}>{ENCOUNTER_PARTICIPATION[p]}</option>
                    ))}
                  </select>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No competencies ticked yet.</p>
        )}

        <CatalogSearch
          search={actions.searchCatalog}
          channel="encounter"
          excludeIds={itemIds}
          onPick={addCatalogItem}
          label="Add another competency"
          placeholder="Add a sign, emergency or preventive activity…"
        />
      </fieldset>

      {/* 5. Detailed mode */}
      <div>
        <button type="button" onClick={() => setDetailed((v) => !v)} className={btn.ghost} aria-expanded={detailed}>
          {detailed ? 'Hide details' : 'Add details (optional)'}
        </button>
        {detailed ? (
          <div className="mt-2 space-y-3">
            <div>
              <label htmlFor="cc" className={field.label}>Chief complaint</label>
              <input id="cc" value={chiefComplaint} onChange={(e) => setChiefComplaint(e.target.value)} maxLength={300} className={field.input} />
            </div>
            <div>
              <label htmlFor="dispo" className={field.label}>Patient disposition</label>
              <input id="dispo" value={disposition} onChange={(e) => setDisposition(e.target.value)} maxLength={200} placeholder="e.g. discharged improved, transferred to ICU" className={field.input} />
            </div>
            <div>
              <label htmlFor="refl" className={field.label}>Educational reflection</label>
              <textarea id="refl" value={reflection} onChange={(e) => setReflection(e.target.value)} rows={4} maxLength={2000} className={field.textarea} />
              <p className={field.hint}>Do not include names, dates of birth or other identifiers.</p>
            </div>
          </div>
        ) : null}
      </div>

      {error ? <Notice tone="bad">{error}</Notice> : null}

      <div className="sticky bottom-16 z-10 -mx-4 flex gap-2 border-t border-line bg-bg/95 px-4 py-3 backdrop-blur lg:static lg:mx-0 lg:border-0 lg:bg-transparent lg:px-0">
        <button type="button" onClick={() => save(false)} disabled={pending} className={cx(btn.secondary, 'flex-1 sm:flex-none')}>
          {pending ? 'Saving…' : 'Save draft'}
        </button>
        <button type="submit" disabled={pending} className={cx(btn.accent, 'flex-1 sm:flex-none')}>
          {pending ? 'Saving…' : 'Submit for review'}
        </button>
      </div>
    </form>
  );
}

function detailFor(kind: string, groupText: string, itemName: string, minimum: number | null) {
  const parts = [TABLE_KIND_LABEL[kind] ?? kind];
  if (groupText && groupText !== itemName) parts.push(`shared target: ${groupText.length > 60 ? groupText.slice(0, 57) + '…' : groupText}`);
  if (minimum) parts.push(`minimum ${minimum}`);
  return parts.join(' · ');
}
