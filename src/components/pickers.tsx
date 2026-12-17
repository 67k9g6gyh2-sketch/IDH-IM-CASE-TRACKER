'use client';
import { useEffect, useRef, useState } from 'react';
import type { CatalogItem, DiagnosisTerm } from '@/lib/types';
import { TABLE_KIND_LABEL } from '@/lib/labels';
import { IconSearch } from './icons';
import { cx, field } from './ui';

/** Debounced async search with stale-result protection. */
function useSearch<T>(query: string, run: (q: string) => Promise<T[]>, delay = 220) {
  const [results, setResults] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    const mine = ++seq.current;
    setLoading(true);
    const t = setTimeout(() => {
      run(q)
        .then((r) => {
          if (seq.current === mine) setResults(r);
        })
        .catch(() => {
          if (seq.current === mine) setResults([]);
        })
        .finally(() => {
          if (seq.current === mine) setLoading(false);
        });
    }, delay);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);
  return { results, loading };
}

export function DiagnosisSearch({
  search,
  onPick,
  onFreeText,
  excludeIds,
  autoFocus,
}: {
  search: (q: string) => Promise<DiagnosisTerm[]>;
  onPick: (t: DiagnosisTerm) => void;
  onFreeText: (text: string) => void;
  excludeIds: string[];
  autoFocus?: boolean;
}) {
  const [q, setQ] = useState('');
  const { results, loading } = useSearch(q, search);
  const shown = results.filter((r) => !excludeIds.includes(r.term_id));
  return (
    <div>
      <div className="relative">
        <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search diagnosis, e.g. CAP, DKA, stroke"
          aria-label="Search diagnosis"
          autoComplete="off"
          autoFocus={autoFocus}
          className={cx(field.input, 'mt-0 pl-10')}
        />
      </div>
      {q.trim().length >= 2 ? (
        <ul className="mt-1 max-h-72 overflow-y-auto rounded-lg border border-line bg-surface shadow-sm" role="listbox" aria-label="Matching diagnoses">
          {shown.map((t) => (
            <li key={t.term_id}>
              <button
                type="button"
                onClick={() => {
                  onPick(t);
                  setQ('');
                }}
                className="flex min-h-11 w-full flex-col items-start px-3 py-2 text-left hover:bg-surface-2"
              >
                <span className="text-sm font-medium text-ink">{t.label}</span>
                {t.context ? <span className="text-xs text-muted">{t.context}</span> : null}
              </button>
            </li>
          ))}
          {!loading && shown.length === 0 ? <li className="px-3 py-2 text-sm text-muted">No catalog match.</li> : null}
          <li className="border-t border-line">
            <button
              type="button"
              onClick={() => {
                onFreeText(q.trim());
                setQ('');
              }}
              className="flex min-h-11 w-full items-center px-3 text-left text-sm font-semibold text-accent hover:bg-surface-2"
            >
              Use “{q.trim()}” as typed (no suggestions)
            </button>
          </li>
        </ul>
      ) : null}
    </div>
  );
}

export function CatalogSearch({
  search,
  channel,
  onPick,
  excludeIds,
  placeholder,
  label,
}: {
  search: (q: string, channel: CatalogItem['channel'] | null) => Promise<CatalogItem[]>;
  channel: CatalogItem['channel'] | null;
  onPick: (item: CatalogItem) => void;
  excludeIds: string[];
  placeholder: string;
  label: string;
}) {
  const [q, setQ] = useState('');
  const { results, loading } = useSearch(q, (text) => search(text, channel));
  const shown = results.filter((r) => !excludeIds.includes(r.item_id));
  return (
    <div>
      <div className="relative">
        <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={placeholder}
          aria-label={label}
          autoComplete="off"
          className={cx(field.input, 'mt-0 pl-10')}
        />
      </div>
      {q.trim().length >= 2 ? (
        <ul className="mt-1 max-h-80 overflow-y-auto rounded-lg border border-line bg-surface shadow-sm" aria-label="Matching competencies">
          {shown.map((it) => (
            <li key={it.item_id}>
              <button
                type="button"
                onClick={() => {
                  onPick(it);
                  setQ('');
                }}
                className="flex min-h-11 w-full flex-col items-start px-3 py-2 text-left hover:bg-surface-2"
              >
                <span className="text-sm font-medium text-ink">{it.item_name}</span>
                <span className="text-xs text-muted">
                  {it.domain} · {TABLE_KIND_LABEL[it.table_kind] ?? it.table_kind}
                  {it.category ? ` · ${it.category}` : ''}
                  {it.recommended_minimum ? ` · minimum ${it.recommended_minimum}` : ''}
                </span>
              </button>
            </li>
          ))}
          {!loading && shown.length === 0 ? <li className="px-3 py-2 text-sm text-muted">No match in the Annex A catalog.</li> : null}
          {loading ? <li className="px-3 py-2 text-sm text-muted">Searching…</li> : null}
        </ul>
      ) : null}
    </div>
  );
}

/** Large tap-target radio group used for short option lists. */
export function ChoiceChips<T extends string | number>({
  name,
  options,
  value,
  onChange,
  columns,
}: {
  name: string;
  options: readonly (readonly [T, string])[];
  value: T | null;
  onChange: (v: T) => void;
  columns?: string;
}) {
  return (
    <div role="radiogroup" aria-label={name} className={cx('mt-1 grid gap-2', columns ?? 'grid-cols-2 sm:grid-cols-3')}>
      {options.map(([v, label]) => {
        const active = v === value;
        return (
          <button
            key={String(v)}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(v)}
            className={cx(
              'min-h-11 rounded-lg border px-3 py-2 text-left text-sm font-medium',
              active ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-ink hover:bg-surface-2',
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
