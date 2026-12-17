import { requireContext } from '@/lib/context';
import { loadFormLookups, loadMyRecentEncounters } from '@/lib/form-data';
import { todayInManila } from '@/lib/labels';
import { ReadingForm } from '@/components/logs/ReadingForm';
import { EmptyState, PageHeader } from '@/components/ui';
import { searchCatalogAction } from '../../cases/actions';
import { logReadingAction } from '../../procedures/actions';

export const metadata = { title: 'Log test interpretation' };

export default async function NewReadingPage({ searchParams }: { searchParams: Promise<{ encounter?: string }> }) {
  const ctx = await requireContext();
  if (!ctx.resident) return <EmptyState title="Only residents log test interpretations" />;
  const sp = await searchParams;
  const [lookups, encounters] = await Promise.all([loadFormLookups(ctx.resident.id), loadMyRecentEncounters(ctx.resident.id)]);
  const initialEncounter = encounters.some((e) => e.id === sp.encounter) ? sp.encounter! : null;
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Log test interpretation" subtitle="ECG, ABG, chest x-ray, spirometry and the other Annex A tests." />
      <ReadingForm
        encounters={encounters}
        consultants={lookups.consultants}
        today={todayInManila()}
        initialEncounter={initialEncounter}
        searchCatalog={searchCatalogAction}
        save={logReadingAction}
      />
    </div>
  );
}
