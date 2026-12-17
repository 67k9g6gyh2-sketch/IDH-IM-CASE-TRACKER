import Link from 'next/link';
import { requireContext, hasRole, isProgramOfficer } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import { TABLE_KIND_LABEL, formatDate } from '@/lib/labels';
import type { DiagnosisTerm } from '@/lib/types';
import { Badge, Card, EmptyState, Notice, PageHeader, btn, cx, field } from '@/components/ui';
import { MappingAdder } from '@/components/MappingAdder';
import { searchCatalogAction } from '../../cases/actions';
import { addMappingAction, approveTermAction, createTermAction, removeMappingAction } from './actions';

export const metadata = { title: 'Diagnosis mappings' };

interface MappingRow {
  id: number;
  item_id: string;
  approved_at: string | null;
  approver: { full_name: string } | null;
}

export default async function MappingsPage({ searchParams }: { searchParams: Promise<{ q?: string; term?: string; error?: string }> }) {
  const ctx = await requireContext();
  if (!isProgramOfficer(ctx) && !hasRole(ctx, 'system_admin')) return <EmptyState title="Training Officer access only" />;
  const sp = await searchParams;
  const supabase = await createClient();
  const q = (sp.q ?? '').trim();
  const [terms, totals, pendingTotals] = await Promise.all([
    q.length >= 2
      ? supabase.rpc('search_diagnoses', { p_query: q, p_limit: 40 })
      : supabase.from('diagnosis_terms').select('term_id:id, label, context').eq('is_active', true).order('label').limit(40),
    supabase.from('competency_mappings').select('id', { count: 'exact', head: true }).eq('is_active', true),
    supabase.from('competency_mappings').select('id', { count: 'exact', head: true }).eq('is_active', true).is('approved_at', null),
  ]);
  const termList = (terms.data ?? []) as DiagnosisTerm[];

  let selected: { id: string; label: string; context: string | null; source: string } | null = null;
  let mappings: MappingRow[] = [];
  let catalog = new Map<string, { item_name: string; domain: string; table_kind: string; group_text: string; recommended_minimum: number | null }>();
  if (sp.term && /^[0-9a-f-]{36}$/i.test(sp.term)) {
    const [t, m] = await Promise.all([
      supabase.from('diagnosis_terms').select('id, label, context, source').eq('id', sp.term).maybeSingle(),
      supabase.from('competency_mappings').select('id, item_id, approved_at, approver:profiles(full_name)').eq('diagnosis_term_id', sp.term).eq('is_active', true),
    ]);
    selected = t.data;
    mappings = (m.data ?? []) as unknown as MappingRow[];
    if (mappings.length) {
      const { data: cat } = await supabase.from('v_item_catalog').select('item_id, item_name, domain, table_kind, group_text, recommended_minimum').in('item_id', mappings.map((x) => x.item_id));
      catalog = new Map(((cat ?? []) as { item_id: string; item_name: string; domain: string; table_kind: string; group_text: string; recommended_minimum: number | null }[]).map((c) => [c.item_id, c]));
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Diagnosis → competency mappings"
        subtitle={`${totals.count ?? 0} active mappings · ${pendingTotals.count ?? 0} awaiting approval. Residents see suggestions unticked either way.`}
      />
      {sp.error ? <Notice tone="bad">{sp.error === 'exists' ? 'That diagnosis term already exists.' : 'Enter a diagnosis label.'}</Notice> : null}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="space-y-4">
          <Card title="Find a diagnosis">
            <form className="flex gap-2" action="/settings/mappings">
              <input name="q" defaultValue={q} placeholder="e.g. pneumonia, CAP" className={cx(field.input, 'mt-0')} aria-label="Search diagnoses" />
              <button className={btn.secondary} type="submit">Search</button>
            </form>
            <ul className="mt-3 max-h-[28rem] divide-y divide-line overflow-y-auto">
              {termList.map((t) => (
                <li key={t.term_id}>
                  <Link href={`/settings/mappings?${new URLSearchParams({ ...(q ? { q } : {}), term: t.term_id })}`} className={cx('block px-2 py-2 text-sm hover:bg-surface-2', sp.term === t.term_id && 'bg-accent-soft')}>
                    <span className="font-medium text-ink">{t.label}</span>
                    {t.context ? <span className="block text-xs text-muted">{t.context}</span> : null}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Add an institutional diagnosis term">
            <form action={createTermAction} className="space-y-2">
              <input name="label" required minLength={2} maxLength={120} placeholder="e.g. Community-acquired pneumonia, high risk" className={field.input} aria-label="Diagnosis label" />
              <input name="context" maxLength={120} placeholder="Context (optional), e.g. Pulmonology" className={field.input} aria-label="Context" />
              <button type="submit" className={btn.secondary}>Create term</button>
            </form>
          </Card>
        </div>

        <div>
          {selected ? (
            <Card title={selected.label}>
              <p className="mb-3 text-xs text-muted">
                {selected.context ? `${selected.context} · ` : ''}
                {selected.source === 'catalog' ? 'Built from the Annex A catalog by exact name match.' : 'Institutional term.'}
              </p>
              {mappings.length === 0 ? (
                <p className="text-sm text-muted">No competencies mapped yet.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {mappings.map((m) => {
                    const c = catalog.get(m.item_id);
                    return (
                      <li key={m.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                        <div className="min-w-0">
                          <div className="font-medium text-ink">{c?.item_name}</div>
                          <div className="text-xs text-muted">
                            {c?.domain} · {c ? TABLE_KIND_LABEL[c.table_kind] ?? c.table_kind : ''}
                            {c?.recommended_minimum ? ` · minimum ${c.recommended_minimum}` : ''}
                          </div>
                          <div className="mt-0.5">
                            {m.approved_at ? (
                              <Badge tone="good">Approved {formatDate(m.approved_at)}{m.approver ? ` by ${m.approver.full_name}` : ''}</Badge>
                            ) : (
                              <Badge tone="warn">Not yet approved</Badge>
                            )}
                          </div>
                        </div>
                        <form action={removeMappingAction}>
                          <input type="hidden" name="mapping_id" value={m.id} />
                          <input type="hidden" name="term_id" value={selected!.id} />
                          <button type="submit" className={btn.ghost}>Remove</button>
                        </form>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="mt-4">
                <MappingAdder termId={selected.id} excludeIds={mappings.map((m) => m.item_id)} search={searchCatalogAction} add={addMappingAction} />
              </div>
              {mappings.some((m) => !m.approved_at) ? (
                <form action={approveTermAction} className="mt-4">
                  <input type="hidden" name="term_id" value={selected.id} />
                  <button type="submit" className={btn.primary}>Approve these mappings</button>
                </form>
              ) : null}
            </Card>
          ) : (
            <EmptyState title="Choose a diagnosis">Pick a diagnosis on the left to review, add to or approve its suggested competencies.</EmptyState>
          )}
        </div>
      </div>
    </div>
  );
}
