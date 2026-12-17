import Link from 'next/link';
import { requireContext } from '@/lib/context';
import { loadFormLookups } from '@/lib/form-data';
import { todayInManila } from '@/lib/labels';
import { CaseForm } from '@/components/case/CaseForm';
import { EmptyState, PageHeader, btn } from '@/components/ui';
import { saveCaseAction, searchCatalogAction, searchDiagnosesAction, suggestItemsAction } from '../actions';

export const metadata = { title: 'Log new case' };

export default async function NewCasePage() {
  const ctx = await requireContext();
  if (!ctx.resident) {
    return <EmptyState title="Only residents log cases" action={<Link href="/" className={btn.secondary}>Back to dashboard</Link>} />;
  }
  const lookups = await loadFormLookups(ctx.resident.id);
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
        actions={{ searchDiagnoses: searchDiagnosesAction, searchCatalog: searchCatalogAction, suggest: suggestItemsAction, save: saveCaseAction }}
      />
    </div>
  );
}
