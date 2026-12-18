'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { EDITABLE, loadEncounter, loadFormLookups, saveCase, searchCatalog, searchDiagnoses, suggestItems } from '@/lib/api';
import { caseHref } from '@/lib/base-path';
import { useLoad } from '@/lib/use-load';
import { TABLE_KIND_LABEL, todayInManila, type Participation } from '@/lib/labels';
import { useAppContext } from '@/components/AuthGate';
import { Loaded } from '@/components/Loading';
import { CaseForm } from '@/components/case/CaseForm';
import { EmptyState, PageHeader, btn } from '@/components/ui';

async function loadEdit(id: string | null, residentId: string | undefined) {
  const loaded = await loadEncounter(id);
  if (!loaded || !residentId) return null;
  return { ...loaded, lookups: await loadFormLookups(residentId) };
}

export function EditCaseView() {
  const ctx = useAppContext();
  const id = useSearchParams().get('id');
  const state = useLoad(() => loadEdit(id, ctx.resident?.id), [id]);
  return <Loaded state={state}>{(data) => <EditCase residentId={ctx.resident?.id} data={data} />}</Loaded>;
}

function EditCase({ residentId, data }: { residentId: string | undefined; data: Awaited<ReturnType<typeof loadEdit>> }) {
  if (!data) {
    return <EmptyState title="Case not found" action={<Link href="/cases" className={btn.secondary}>Back to cases</Link>} />;
  }
  const { enc, catalog, lookups } = data;
  if (enc.resident_id !== residentId || !EDITABLE.includes(enc.status)) {
    return (
      <EmptyState title="This case can no longer be edited" action={<Link href={caseHref(enc.id)} className={btn.secondary}>Open the case</Link>}>
        Only your own drafts and returned cases can be changed.
      </EmptyState>
    );
  }
  const participations = enc.encounter_competency_links.map((l) => l.claimed_participation).filter(Boolean) as Participation[];
  // The case-level involvement is the most common one claimed on its items.
  const caseParticipation = participations.sort((a, b) => participations.filter((x) => x === b).length - participations.filter((x) => x === a).length)[0] ?? null;

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Edit case" subtitle="Verified competencies stay as they are; you can change everything else." />
      <CaseForm
        encounterId={enc.id}
        today={todayInManila()}
        consultants={lookups.consultants}
        ageGroups={lookups.ageGroups}
        residentRoles={lookups.residentRoles.includes(enc.resident_role) ? lookups.residentRoles : [enc.resident_role, ...lookups.residentRoles]}
        frequent={lookups.frequent}
        initial={{
          encounter_date: enc.encounter_date,
          reference_code: enc.episode?.reference_code ?? '',
          setting: enc.setting,
          resident_role: enc.resident_role,
          supervising_consultant_id: enc.supervising_consultant_id,
          age_group_id: enc.age_group_id,
          sex: enc.sex,
          is_follow_up: enc.is_follow_up,
          participation: caseParticipation,
          chief_complaint: enc.chief_complaint ?? '',
          disposition: enc.disposition ?? '',
          reflection: enc.reflection ?? '',
          diagnoses: enc.encounter_diagnoses
            .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
            .map((d) => ({ term_id: d.diagnosis_term_id, label: d.term?.label ?? d.free_text ?? '', context: d.term?.context ?? null })),
          items: enc.encounter_competency_links.map((l) => {
            const c = catalog.get(l.item_id);
            return {
              item_id: l.item_id,
              item_name: c?.item_name ?? 'Item',
              domain: c?.domain ?? '',
              detail: c ? [TABLE_KIND_LABEL[c.table_kind] ?? c.table_kind, c.recommended_minimum ? `minimum ${c.recommended_minimum}` : null].filter(Boolean).join(' · ') : '',
              suggested: l.suggested_by_mapping,
              participation: (l.claimed_participation as Participation | null) ?? null,
              locked: l.status === 'verified',
            };
          }),
        }}
        actions={{ searchDiagnoses, searchCatalog, suggest: suggestItems, save: saveCase }}
      />
    </div>
  );
}
