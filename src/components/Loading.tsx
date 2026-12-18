'use client';
import type { LoadState } from '@/lib/use-load';
import { btn, Notice } from './ui';

export function PageLoading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div className="h-7 w-48 max-w-full animate-pulse rounded-md bg-surface-2" />
      <div className="h-4 w-72 max-w-full animate-pulse rounded-md bg-surface-2" />
      <div className="h-24 animate-pulse rounded-xl bg-surface-2" />
      <div className="h-24 animate-pulse rounded-xl bg-surface-2" />
    </div>
  );
}

export function LoadFailed({ message, retry }: { message: string; retry: () => void }) {
  return (
    <Notice tone="bad">
      <span className="block">{message}</span>
      <button type="button" onClick={retry} className={`${btn.secondary} mt-2`}>
        Try again
      </button>
    </Notice>
  );
}

/** Shows a skeleton until the data arrives, a retry box if it fails, then the screen. */
export function Loaded<T>({ state, children }: { state: LoadState<T>; children: (data: T) => React.ReactNode }) {
  if (state.data === undefined) return state.error ? <LoadFailed message={state.error} retry={state.reload} /> : <PageLoading />;
  return (
    <>
      {state.error ? <LoadFailed message={state.error} retry={state.reload} /> : null}
      {children(state.data)}
    </>
  );
}
