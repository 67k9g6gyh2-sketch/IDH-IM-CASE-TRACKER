import { requireContext } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import { loadFormLookups, loadMyRecentEncounters } from '@/lib/form-data';
import { todayInManila } from '@/lib/labels';
import { ProcedureForm, type ProcedureOption } from '@/components/logs/ProcedureForm';
import { EmptyState, PageHeader } from '@/components/ui';
import { logProcedureAction } from '../actions';

export const metadata = { title: 'Log procedure' };

export default async function NewProcedurePage({ searchParams }: { searchParams: Promise<{ encounter?: string }> }) {
  const ctx = await requireContext();
  if (!ctx.resident || !ctx.curriculum) return <EmptyState title="Only residents log procedures" />;
  const sp = await searchParams;
  const supabase = await createClient();
  const [lookups, encounters, items, minimums] = await Promise.all([
    loadFormLookups(ctx.resident.id),
    loadMyRecentEncounters(ctx.resident.id),
    supabase
      .from('v_item_catalog')
      .select('item_id, item_name, domain, domain_ordinal, recommended_minimum, section_code')
      .eq('version_id', ctx.curriculum.id)
      .eq('channel', 'procedure')
      .order('domain_ordinal')
      .order('item_name'),
    supabase.from('qualifying_participation').select('min_level, section:competency_sections(code)'),
  ]);
  const minBySection = new Map(
    ((minimums.data ?? []) as unknown as { min_level: string; section: { code: string } | null }[]).map((m) => [m.section?.code ?? '', m.min_level]),
  );
  const procedures: ProcedureOption[] = ((items.data ?? []) as { item_id: string; item_name: string; domain: string; recommended_minimum: number | null; section_code: string }[]).map((i) => ({
    item_id: i.item_id,
    item_name: i.item_name,
    domain: i.domain,
    recommended_minimum: i.recommended_minimum,
    min_level: minBySection.get(i.section_code) ?? null,
  }));
  const initialEncounter = encounters.some((e) => e.id === sp.encounter) ? sp.encounter! : null;
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Log procedure" subtitle="Record what you actually did; your consultant confirms the participation level." />
      <ProcedureForm
        procedures={procedures}
        encounters={encounters}
        consultants={lookups.consultants}
        today={todayInManila()}
        initialEncounter={initialEncounter}
        save={logProcedureAction}
      />
    </div>
  );
}
