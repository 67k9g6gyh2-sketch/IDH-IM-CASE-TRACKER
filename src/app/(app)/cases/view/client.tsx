'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase/browser';
import { deleteDraft, EDITABLE, LOAD_FAILED, loadEncounter, submitCase } from '@/lib/api';
import { useLoad } from '@/lib/use-load';
import { useAppContext } from '@/components/AuthGate';
import { Loaded } from '@/components/Loading';
import { COMPONENT_STATUS, ENCOUNTER_PARTICIPATION, ENTRY_STATUS, PROCEDURE_PARTICIPATION, TABLE_KIND_LABEL, formatDate, settingLabel, type Participation } from '@/lib/labels';
import { Badge, Card, EmptyState, Notice, PageHeader, btn } from '@/components/ui';
import { CaseActions } from '@/components/case/CaseActions';

const YL = ['', 'YL I', 'YL II', 'YL III'];

async function loadCase(id: string | null) {
  const loaded = await loadEncounter(id);
  if (!loaded || !id) return null;
  const { enc, catalog } = loaded;
  const sb = supabase();
  const linkIds = enc.encounter_competency_links.map((l) => String(l.id));
  const [procedures, readings, linkEvents, caseEvents, duplicates] = await Promise.all([
    sb.from('procedure_logs').select('id, performed_on, participation, verified_participation, status, item:competency_items(name)').eq('encounter_id', id),
    sb.from('diagnostic_interpretations').select('id, performed_on, interpreted, correlated_clinically, status, item:competency_items(name)').eq('encounter_id', id),
    linkIds.length
      ? sb.from('validation_events').select('subject_id, action, feedback, created_at').eq('subject_table', 'encounter_competency_links').in('subject_id', linkIds).order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    sb.from('validation_events').select('action, from_status, to_status, feedback, created_at').eq('subject_table', 'resident_encounters').eq('subject_id', id).order('created_at', { ascending: false }),
    sb.from('possible_duplicates').select('id').or(`encounter_a.eq.${id},encounter_b.eq.${id}`).eq('status', 'open'),
  ]);
  if ([procedures, readings, linkEvents, caseEvents, duplicates].some((r) => r.error)) throw new Error(LOAD_FAILED);
  return { enc, catalog, procedures, readings, linkEvents, caseEvents, duplicates };
}

export function CaseView() {
  const ctx = useAppContext();
  const id = useSearchParams().get('id');
  const state = useLoad(() => loadCase(id), [id]);
  return (
    <Loaded state={state}>
      {(data) =>
        data ? (
          <CaseDetail ctx={ctx} {...data} />
        ) : (
          <EmptyState title="Case not found" action={<Link href="/cases" className={btn.secondary}>Back to cases</Link>}>
            It may have been deleted, or it belongs to another resident.
          </EmptyState>
        )
      }
    </Loaded>
  );
}

function CaseDetail({ ctx, enc, catalog, procedures, readings, linkEvents, caseEvents, duplicates }: { ctx: ReturnType<typeof useAppContext> } & NonNullable<Awaited<ReturnType<typeof loadCase>>>) {
  const feedbackByLink = new Map<string, { action: string; feedback: string | null; created_at: string }>();
  for (const ev of (linkEvents.data ?? []) as { subject_id: string; action: string; feedback: string | null; created_at: string }[]) {
    if (!feedbackByLink.has(ev.subject_id)) feedbackByLink.set(ev.subject_id, ev);
  }
  const isOwner = ctx.resident?.id === enc.resident_id;
  const st = ENTRY_STATUS[enc.status] ?? { label: enc.status, tone: 'neutral' as const };
  const editable = isOwner && EDITABLE.includes(enc.status);
  const primary = enc.encounter_diagnoses.find((d) => d.is_primary) ?? enc.encounter_diagnoses[0];

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader
        title={primary ? primary.term?.label ?? primary.free_text ?? 'Case' : 'Case'}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={st.tone}>{st.label}</Badge>
            <span>{formatDate(enc.encounter_date)}</span>
            <span className="font-mono">{enc.episode?.reference_code}</span>
            <span>{YL[enc.year_level_at_encounter]}</span>
          </span>
        }
      />
      {(duplicates.data ?? []).length > 0 ? (
        <Notice tone="warn">
          This may duplicate another of your entries for the same reference code within a day. It stays as entered; the Chief Resident reviews possible duplicates.
        </Notice>
      ) : null}
      {enc.status === 'returned' || enc.status === 'amendment_requested' ? (
        <Notice tone="bad">Your consultant returned this case. Read the feedback below, edit, then submit again.</Notice>
      ) : null}

      {isOwner ? (
        <CaseActions
          encounterId={enc.id}
          canEdit={editable}
          canSubmit={editable && enc.encounter_competency_links.length > 0}
          canDelete={isOwner && enc.status === 'draft' && !enc.submitted_at}
          submit={submitCase}
          remove={deleteDraft}
        />
      ) : null}

      <Card title="Encounter">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
          <Item label="Setting" value={settingLabel(enc.setting)} />
          <Item label="Your role" value={enc.resident_role} />
          <Item label="Supervising consultant" value={enc.consultant?.full_name ?? 'Not applicable'} />
          <Item label="Age group" value={enc.age_group?.label ?? '—'} />
          <Item label="Sex" value={enc.sex === 'not_recorded' ? '—' : enc.sex === 'female' ? 'Female' : 'Male'} />
          <Item label="Follow-up" value={enc.is_follow_up ? 'Yes' : 'No'} />
          {enc.chief_complaint ? <Item label="Chief complaint" value={enc.chief_complaint} wide /> : null}
          {enc.disposition ? <Item label="Disposition" value={enc.disposition} wide /> : null}
        </dl>
      </Card>

      <Card title="Diagnoses">
        <ul className="space-y-1 text-sm">
          {enc.encounter_diagnoses
            .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
            .map((d) => (
              <li key={d.id} className="text-ink">
                {d.term?.label ?? d.free_text}
                {d.is_primary ? <span className="ml-2 text-xs font-semibold text-accent">Primary</span> : null}
                {d.term?.context ? <span className="block text-xs text-muted">{d.term.context}</span> : null}
              </li>
            ))}
        </ul>
      </Card>

      <Card title="Annex A competencies claimed">
        {enc.encounter_competency_links.length === 0 ? (
          <p className="text-sm text-muted">None yet. Edit the case to tick competencies.</p>
        ) : (
          <ul className="divide-y divide-line">
            {enc.encounter_competency_links.map((l) => {
              const c = catalog.get(l.item_id);
              const s = COMPONENT_STATUS[l.status] ?? { label: l.status, tone: 'neutral' as const };
              const fb = feedbackByLink.get(String(l.id));
              return (
                <li key={l.id} className="py-2.5 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-ink">{c?.item_name ?? 'Item'}</div>
                      <div className="text-xs text-muted">
                        {c?.domain} · {c ? TABLE_KIND_LABEL[c.table_kind] ?? c.table_kind : ''}
                        {c?.recommended_minimum ? ` · minimum ${c.recommended_minimum}` : ''}
                        {l.claimed_participation ? ` · ${ENCOUNTER_PARTICIPATION[l.claimed_participation as Participation]}` : ''}
                      </div>
                    </div>
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </div>
                  {fb?.feedback ? <p className="mt-1 rounded-md bg-surface-2 px-2 py-1 text-xs text-ink">Consultant: “{fb.feedback}”</p> : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card
        title="Procedures in this case"
        action={isOwner ? <Link href={`/procedures/new?encounter=${enc.id}`} className="text-sm font-semibold text-accent">Add procedure</Link> : null}
      >
        {(procedures.data ?? []).length === 0 ? (
          <p className="text-sm text-muted">None logged.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {((procedures.data ?? []) as unknown as { id: string; performed_on: string; participation: Participation; status: string; item: { name: string } | null }[]).map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                <div>
                  <div className="font-medium text-ink">{p.item?.name}</div>
                  <div className="text-xs text-muted">{PROCEDURE_PARTICIPATION[p.participation]} · {formatDate(p.performed_on)}</div>
                </div>
                <Badge tone={(COMPONENT_STATUS[p.status]?.tone ?? 'neutral')}>{COMPONENT_STATUS[p.status]?.label ?? p.status}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card
        title="Test interpretations in this case"
        action={isOwner ? <Link href={`/diagnostics/new?encounter=${enc.id}`} className="text-sm font-semibold text-accent">Add interpretation</Link> : null}
      >
        {(readings.data ?? []).length === 0 ? (
          <p className="text-sm text-muted">None logged.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {((readings.data ?? []) as unknown as { id: string; performed_on: string; interpreted: boolean; correlated_clinically: boolean; status: string; item: { name: string } | null }[]).map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                <div>
                  <div className="font-medium text-ink">{r.item?.name}</div>
                  <div className="text-xs text-muted">
                    {[r.interpreted ? 'Interpreted' : null, r.correlated_clinically ? 'correlated clinically' : null].filter(Boolean).join(', ') || 'Observed'} · {formatDate(r.performed_on)}
                  </div>
                </div>
                <Badge tone={(COMPONENT_STATUS[r.status]?.tone ?? 'neutral')}>{COMPONENT_STATUS[r.status]?.label ?? r.status}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {enc.reflection ? (
        <Card title="Reflection">
          <p className="whitespace-pre-wrap text-sm text-ink">{enc.reflection}</p>
        </Card>
      ) : null}

      <Card title="History">
        <ul className="space-y-1 text-xs text-muted">
          <li>Created {formatDate(enc.created_at)}</li>
          {((caseEvents.data ?? []) as { action: string; to_status: string | null; feedback: string | null; created_at: string }[]).map((e, i) => (
            <li key={i}>
              {formatDate(e.created_at)} · {e.action === 'submit' ? 'Submitted' : e.action} → {ENTRY_STATUS[e.to_status ?? '']?.label ?? e.to_status}
              {e.feedback ? ` · “${e.feedback}”` : ''}
            </li>
          ))}
        </ul>
      </Card>

      <Link href="/cases" className={btn.ghost}>Back to cases</Link>
    </div>
  );
}

function Item({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={wide ? 'col-span-2 sm:col-span-3' : undefined}>
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 text-ink">{value}</dd>
    </div>
  );
}
