'use client';
import { useState, useTransition } from 'react';
import { refreshData } from '@/lib/use-load';
import type { ActionResult, CatalogItem } from '@/lib/types';
import { CatalogSearch } from './pickers';
import { Notice } from './ui';

export function MappingAdder({
  termId,
  excludeIds,
  search,
  add,
}: {
  termId: string;
  excludeIds: string[];
  search: (q: string, channel: CatalogItem['channel'] | null) => Promise<CatalogItem[]>;
  add: (termId: string, itemId: string) => Promise<ActionResult>;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <CatalogSearch
        search={search}
        channel="encounter"
        excludeIds={excludeIds}
        label="Add a competency to this diagnosis"
        placeholder={pending ? 'Saving…' : 'Search the catalog to add a competency'}
        onPick={(item) =>
          start(async () => {
            setError(null);
            const r = await add(termId, item.item_id);
            if (!r.ok) setError(r.error);
            refreshData();
          })
        }
      />
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </div>
  );
}
