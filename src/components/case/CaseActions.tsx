'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import type { ActionResult } from '@/lib/types';
import { caseEditHref } from '@/lib/base-path';
import { refreshData } from '@/lib/use-load';
import { btn, Notice } from '../ui';

export function CaseActions({
  encounterId,
  canEdit,
  canSubmit,
  canDelete,
  submit,
  remove,
}: {
  encounterId: string;
  canEdit: boolean;
  canSubmit: boolean;
  canDelete: boolean;
  submit: (id: string) => Promise<ActionResult>;
  remove: (id: string) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  if (!canEdit && !canSubmit && !canDelete) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {canSubmit ? (
          <button
            type="button"
            disabled={pending}
            className={btn.accent}
            onClick={() =>
              start(async () => {
                setError(null);
                const r = await submit(encounterId);
                if (!r.ok) setError(r.error);
                else refreshData();
              })
            }
          >
            {pending ? 'Submitting…' : 'Submit for review'}
          </button>
        ) : null}
        {canEdit ? <Link href={caseEditHref(encounterId)} className={btn.secondary}>Edit</Link> : null}
        {canDelete && !confirming ? (
          <button type="button" className={btn.danger} onClick={() => setConfirming(true)}>
            Delete draft
          </button>
        ) : null}
        {canDelete && confirming ? (
          <>
            <button
              type="button"
              disabled={pending}
              className={btn.danger}
              onClick={() =>
                start(async () => {
                  const r = await remove(encounterId);
                  if (!r.ok) setError(r.error);
                  else router.replace('/cases');
                })
              }
            >
              {pending ? 'Deleting…' : 'Yes, delete this draft'}
            </button>
            <button type="button" className={btn.ghost} onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </>
        ) : null}
      </div>
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </div>
  );
}
