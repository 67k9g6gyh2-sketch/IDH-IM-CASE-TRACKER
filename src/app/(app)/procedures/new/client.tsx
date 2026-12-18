'use client';
import { useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase/browser';
import { loadFormLookups, loadMyRecentEncounters, logProcedure, must } from '@/lib/api';
import { useLoad } from '@/lib/use-load';
import { todayInManila } from '@/lib/labels';
import { useAppContext } from '@/components/AuthGate';
import { Loaded } from '@/components/Loading';
import { ProcedureForm, type ProcedureOption } from '@/components/logs/ProcedureForm';
import { EmptyState, PageHeader } from '@/components/ui';

async function loadProcedureForm(residentId: string, versionId: string) {
  const sb = supabase();
  const [lookups, encounters, items, minimums] = await Promise.all([
    loadFormLookups(residentId),
    loadMyRecentEncounters(residentId),
    sb
      .from('v_item_catalog')
      .select('item_id, item_name, domain, domain_ordinal, recommended_minimum, section_code')
      .eq('version_id', versionId)
      .eq('channel', 'procedure')
      .order('domain_ordinal')
      .order('item_name'),
    sb.from('qualifying_participation').select('min_level, section:competency_sections(code)'),
  ]);
  const minBySection = new Map(
    ((must(minimums) ?? []) as unknown as { min_level: string; section: { code: string } | null }[]).map((m) => [m.section?.code ?? '', m.min_level]),
  );
  const procedures: ProcedureOption[] = ((must(items) ?? []) as { item_id: string; item_name: string; domain: string; recommended_minimum: number | null; section_code: string }[]).map((i) => ({
    item_id: i.item_id,
    item_name: i.item_name,
    domain: i.domain,
    recommended_minimum: i.recommended_minimum,
    min_level: minBySection.get(i.section_code) ?? null,
  }));
  return { lookups, encounters, procedures };
}

export function NewProcedureView() {
  const ctx = useAppContext();
  const wanted = useSearchParams().get('encounter');
  const residentId = ctx.resident?.id ?? '';
  const versionId = ctx.curriculum?.id ?? '';
  const state = useLoad(() => loadProcedureForm(residentId, versionId), [residentId, versionId]);
  if (!residentId || !versionId) return <EmptyState title="Only residents log procedures" />;
  return (
    <Loaded state={state}>
      {({ lookups, encounters, procedures }) => {
        const initialEncounter = encounters.some((e) => e.id === wanted) ? wanted : null;
        return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Log procedure" subtitle="Record what you actually did; your consultant confirms the participation level." />
      <ProcedureForm
        procedures={procedures}
        encounters={encounters}
        consultants={lookups.consultants}
        today={todayInManila()}
        initialEncounter={initialEncounter}
        save={(input) => logProcedure(residentId, input)}
      />
    </div>
        );
      }}
    </Loaded>
  );
}
