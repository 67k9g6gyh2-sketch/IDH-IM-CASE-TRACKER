'use client';
import { useId, useState, useTransition } from 'react';
import type { Decision } from '@/lib/review';
import { PARTICIPATION, PROCEDURE_PARTICIPATION, ENCOUNTER_PARTICIPATION, type Participation } from '@/lib/labels';
import type { ActionResult } from '@/lib/types';
import { refreshData } from '@/lib/use-load';
import { btn, cx, field, Notice } from './ui';

export interface Category {
  id: number;
  label: string;
}

/**
 * Verify, return or reject one activity. Return and reject need written feedback; verifying a procedure needs the
 * participation level the reviewer actually saw. An assessment is optional and recorded with the verification.
 */
export function ReviewControls({
  label,
  participation,
  needsParticipation,
  procedureScale,
  categories,
  submit,
}: {
  label: string;
  participation?: Participation | null;
  needsParticipation?: boolean;
  procedureScale?: boolean;
  categories: Category[];
  submit: (decision: Decision, opts: { participation?: Participation | null; feedback?: string; assessment?: { category: number; comments?: string } | null }) => Promise<ActionResult>;
}) {
  const uid = useId();
  const [mode, setMode] = useState<Decision | null>(null);
  const [feedback, setFeedback] = useState('');
  const [level, setLevel] = useState<Participation | ''>(participation ?? '');
  const [category, setCategory] = useState('');
  const [comments, setComments] = useState('');
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Decision | null>(null);
  const scale = procedureScale ? PROCEDURE_PARTICIPATION : ENCOUNTER_PARTICIPATION;

  const send = () =>
    start(async () => {
      setError(null);
      const r = await submit(mode!, {
        participation: level || null,
        feedback,
        assessment: mode === 'verify' && category ? { category: Number(category), comments } : null,
      });
      if (!r.ok) return setError(r.error);
      setDone(mode);
      setMode(null);
      refreshData();
    });

  if (done) {
    return <p className="mt-2 text-sm font-semibold text-muted">{done === 'verify' ? 'Verified' : done === 'return' ? 'Returned' : 'Rejected'} — saved.</p>;
  }
  return (
    <div className="mt-2">
      <div className="flex flex-wrap gap-2" role="group" aria-label={`Review ${label}`}>
        {(['verify', 'return', 'reject'] as const).map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={mode === d}
            onClick={() => setMode(mode === d ? null : d)}
            className={cx(
              'min-h-10 rounded-lg border px-3 text-sm font-semibold',
              mode === d ? 'border-accent bg-accent-soft text-accent' : d === 'reject' ? 'border-rose-300 text-rose-700 dark:border-rose-800 dark:text-rose-300' : 'border-line text-ink',
            )}
          >
            {d === 'verify' ? 'Verify' : d === 'return' ? 'Return' : 'Reject'}
          </button>
        ))}
      </div>
      {mode ? (
        <div className="mt-2 space-y-2 rounded-lg border border-line p-3">
          {mode === 'verify' && (needsParticipation || participation) ? (
            <div>
              <label className={field.label} htmlFor={`lvl-${uid}`}>Participation you verified</label>
              <select id={`lvl-${uid}`} className={field.input} value={level} onChange={(e) => setLevel(e.target.value as Participation)}>
                <option value="">Choose…</option>
                {PARTICIPATION.map((p) => (
                  <option key={p} value={p}>{scale[p]}</option>
                ))}
              </select>
            </div>
          ) : null}
          {mode === 'verify' && categories.length ? (
            <div>
              <label className={field.label} htmlFor={`cat-${uid}`}>Assessment (optional)</label>
              <select id={`cat-${uid}`} className={field.input} value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">No assessment</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
              {category ? (
                <input aria-label="Assessment comment" className={field.input} placeholder="Comment (optional)" value={comments} onChange={(e) => setComments(e.target.value)} maxLength={1000} />
              ) : null}
              <p className={field.hint}>Proposed five-level scale, pending department approval. It describes this activity, not overall competence.</p>
            </div>
          ) : null}
          {mode !== 'verify' ? (
            <div>
              <label className={field.label} htmlFor={`fb-${uid}`}>Feedback for the resident</label>
              <textarea id={`fb-${uid}`} rows={2} className={field.textarea} value={feedback} onChange={(e) => setFeedback(e.target.value)} maxLength={1000}
                placeholder={mode === 'return' ? 'What should be corrected before resubmitting?' : 'Why this cannot be credited'} />
            </div>
          ) : null}
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <button
            type="button"
            disabled={pending || (mode !== 'verify' && !feedback.trim()) || (mode === 'verify' && !!needsParticipation && !level)}
            onClick={send}
            className={mode === 'reject' ? btn.danger : btn.primary}
          >
            {pending ? 'Saving…' : mode === 'verify' ? 'Confirm verification' : mode === 'return' ? 'Return to resident' : 'Reject'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
