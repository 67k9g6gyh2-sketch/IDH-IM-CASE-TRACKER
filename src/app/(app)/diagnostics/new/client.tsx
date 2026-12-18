'use client';
import { useSearchParams } from 'next/navigation';
import { loadFormLookups, loadMyRecentEncounters, logReading, searchCatalog } from '@/lib/api';
import { useLoad } from '@/lib/use-load';
import { todayInManila } from '@/lib/labels';
import { useAppContext } from '@/components/AuthGate';
import { Loaded } from '@/components/Loading';
import { ReadingForm } from '@/components/logs/ReadingForm';
import { EmptyState, PageHeader } from '@/components/ui';

export function NewReadingView() {
  const ctx = useAppContext();
  const wanted = useSearchParams().get('encounter');
  const residentId = ctx.resident?.id ?? '';
  const state = useLoad(
    async () => (residentId ? Promise.all([loadFormLookups(residentId), loadMyRecentEncounters(residentId)]) : null),
    [residentId],
  );
  if (!residentId) return <EmptyState title="Only residents log test interpretations" />;
  return (
    <Loaded state={state}>
      {(data) => {
        if (!data) return null;
        const [lookups, encounters] = data;
        const initialEncounter = encounters.some((e) => e.id === wanted) ? wanted : null;
        return (
          <div className="mx-auto max-w-2xl">
            <PageHeader title="Log test interpretation" subtitle="ECG, ABG, chest x-ray, spirometry and the other Annex A tests." />
            <ReadingForm
              encounters={encounters}
              consultants={lookups.consultants}
              today={todayInManila()}
              initialEncounter={initialEncounter}
              searchCatalog={searchCatalog}
              save={(input) => logReading(residentId, input)}
            />
          </div>
        );
      }}
    </Loaded>
  );
}
