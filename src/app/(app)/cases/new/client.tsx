'use client';
import Link from 'next/link';
import { loadFormLookups, saveCase, searchCatalog, searchDiagnoses, suggestItems } from '@/lib/api';
import { useLoad } from '@/lib/use-load';
import { todayInManila } from '@/lib/labels';
import { useAppContext } from '@/components/AuthGate';
import { Loaded } from '@/components/Loading';
import { CaseForm } from '@/components/case/CaseForm';
import { EmptyState, PageHeader, btn } from '@/components/ui';

export function NewCaseView() {
  const ctx = useAppContext();
  const residentId = ctx.resident?.id;
  const state = useLoad(() => (residentId ? loadFormLookups(residentId) : Promise.resolve(null)), [residentId]);
  if (!residentId) {
    return <EmptyState title="Only residents log cases" action={<Link href="/" className={btn.secondary}>Back to dashboard</Link>} />;
  }
  return <Loaded state={state}>{(lookups) => (lookups ? <NewCase lookups={lookups} /> : null)}</Loaded>;
}

function NewCase({ lookups }: { lookups: Awaited<ReturnType<typeof loadFormLookups>> }) {
  const today = todayInManila();
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Log new case" subtitle="Routine cases take about 30 seconds: code, setting, diagnosis, involvement, tick competencies." />
      <CaseForm
        encounterId={null}
        today={today}
        consultants={lookups.consultants}
        ageGroups={lookups.ageGroups}
        residentRoles={lookups.residentRoles}
        frequent={lookups.frequent}
        initial={{
          encounter_date: today,
          reference_code: '',
          setting: lookups.last?.setting ?? '',
          resident_role: lookups.last?.resident_role ?? '',
          supervising_consultant_id: lookups.last?.supervising_consultant_id ?? null,
          age_group_id: null,
          sex: 'not_recorded',
          is_follow_up: false,
          participation: null,
          chief_complaint: '',
          disposition: '',
          reflection: '',
          diagnoses: [],
          items: [],
        }}
        actions={{ searchDiagnoses, searchCatalog, suggest: suggestItems, save: saveCase }}
      />
    </div>
  );
}
