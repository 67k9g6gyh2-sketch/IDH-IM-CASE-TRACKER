'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { hasRole, isProgramOfficer } from '@/lib/context';
import { supabase } from '@/lib/supabase/browser';
import { addMapping, approveTerm, createTerm, must, removeMapping, searchCatalog } from '@/lib/api';
import { refreshData, useLoad } from '@/lib/use-load';
import { TABLE_KIND_LABEL, formatDate } from '@/lib/labels';
import type { DiagnosisTerm } from '@/lib/types';
import { useAppContext } from '@/components/AuthGate';
import { Loaded } from '@/components/Loading';
import { Badge, Card, EmptyState, Notice, PageHeader, btn, cx, field } from '@/components/ui';
import { MappingAdder } from '@/components/MappingAdder';

interface MappingRow {
  id: number;
  item_id: string;
  approved_at: string | null;
  approver: { full_name: string } | null;
}

interface CatalogEntry {
  item_id: string;
  item_name: string;
  domain: string;
  table_kind: string;
  group_text: string;
  recommended_minimum: number | null;
}
type CatalogMap = Map<string, CatalogEntry>;

const isId = (v: string | undefined): v is string => !!v && /^[0-9a-f-]{36}$/i.test(v);

async function loadMappings(q: string, term: string | undefined) {
  const sb = supabase();
  const [terms, totals, pendingTotals] = await Promise.all([
    q.length >= 2
      ? sb.rpc('search_diagnoses', { p_query: q, p_limit: 40 })
      : sb.from('diagnosis_terms').select('term_id:id, label, context').eq('is_active', true).order('label').limit(40),
    sb.from('competency_mappings').select('id', { count: 'exact', head: true }).eq('is_active', true),
    sb.from('competency_mappings').select('id', { count: 'exact', head: true }).eq('is_active', true).is('approved_at', null),
  ]);
  const termList = (must(terms) ?? []) as DiagnosisTerm[];
  let selected: { id: string; label: string; context: string | null; source: string } | null = null;
  let mappings: MappingRow[] = [];
  let catalog: CatalogMap = new Map();
  if (isId(term)) {
    const [t, m] = await Promise.all([
      sb.from('diagnosis_terms').select('id, label, context, source').eq('id', term).maybeSingle(),
      sb.from('competency_mappings').select('id, item_id, approved_at, approver:profiles(full_name)').eq('diagnosis_term_id', term).eq('is_active', true),
    ]);
    selected = must(t);
    mappings = (must(m) ?? []) as unknown as MappingRow[];
    if (mappings.length) {
      const cat = must(await sb.from('v_item_catalog').select('item_id, item_name, domain, table_kind, group_text, recommended_minimum').in('item_id', mappings.map((x) => x.item_id)));
      catalog = new Map(((cat ?? []) as CatalogEntry[]).map((c) => [c.item_id, c]));
    }
  }
  return { termList, totals: totals.count ?? 0, pending: pendingTotals.count ?? 0, selected, mappings, catalog };
}

export function MappingsView() {
  const ctx = useAppContext();
  const params = useSearchParams();
  const q = (params.get('q') ?? '').trim();
  const term = params.get('term') ?? undefined;
  const allowed = isProgramOfficer(ctx) || hasRole(ctx, 'system_admin');
  const state = useLoad(() => (allowed ? loadMappings(q, term) : Promise.resolve(null)), [q, term, allowed]);
  if (!allowed) return <EmptyState title="Training Officer access only" />;
  return <Loaded state={state}>{(data) => (data ? <Mappings q={q} term={term} userId={ctx.user_id} {...data} /> : null)}</Loaded>;
}

function Mappings({
  q,
  term,
  userId,
  termList,
  totals,
  pending,
  selected,
  mappings,
  catalog,
}: { q: string; term: string | undefined; userId: string } & NonNullable<Awaited<ReturnType<typeof loadMappings>>>) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState(q);
  const [label, setLabel] = useState('');
  const [context, setContext] = useState('');
  const href = (next: { q?: string; term?: string }) => {
    const p = new URLSearchParams();
    if (next.q) p.set('q', next.q);
    if (next.term) p.set('term', next.term);
    const s = p.toString();
    return s ? `/settings/mappings?${s}` : '/settings/mappings';
  };
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) setError(r.error ?? 'That did not work. Try again.');
      refreshData();
    });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Diagnosis → competency mappings"
        subtitle={`${totals} active mappings · ${pending} awaiting approval. Residents see suggestions unticked either way.`}
      />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="space-y-4">
          <Card title="Find a diagnosis">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                router.push(href({ q: search.trim() }));
              }}
            >
              <input name="q" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. pneumonia, CAP" className={cx(field.input, 'mt-0')} aria-label="Search diagnoses" />
              <button className={btn.secondary} type="submit">Search</button>
            </form>
            <ul className="mt-3 max-h-[28rem] divide-y divide-line overflow-y-auto">
              {termList.map((t) => (
                <li key={t.term_id}>
                  <Link href={href({ q, term: t.term_id })} className={cx('block px-2 py-2 text-sm hover:bg-surface-2', term === t.term_id && 'bg-accent-soft')}>
                    <span className="font-medium text-ink">{t.label}</span>
                    {t.context ? <span className="block text-xs text-muted">{t.context}</span> : null}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Add an institutional diagnosis term">
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                start(async () => {
                  setError(null);
                  const r = await createTerm(label, context);
                  if (!r.ok) return setError(r.error);
                  setLabel('');
                  setContext('');
                  router.push(href({ q, term: r.data?.id }));
                });
              }}
            >
              <input name="label" value={label} onChange={(e) => setLabel(e.target.value)} required minLength={2} maxLength={120} placeholder="e.g. Community-acquired pneumonia, high risk" className={field.input} aria-label="Diagnosis label" />
              <input name="context" value={context} onChange={(e) => setContext(e.target.value)} maxLength={120} placeholder="Context (optional), e.g. Pulmonology" className={field.input} aria-label="Context" />
              <button type="submit" disabled={busy} className={btn.secondary}>Create term</button>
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
                        <button type="button" disabled={busy} className={btn.ghost} onClick={() => run(() => removeMapping(m.id))}>
                          Remove
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="mt-4">
                <MappingAdder termId={selected.id} excludeIds={mappings.map((m) => m.item_id)} search={searchCatalog} add={addMapping} />
              </div>
              {mappings.some((m) => !m.approved_at) ? (
                <button type="button" disabled={busy} className={`${btn.primary} mt-4`} onClick={() => run(() => approveTerm(selected!.id, userId))}>
                  Approve these mappings
                </button>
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
