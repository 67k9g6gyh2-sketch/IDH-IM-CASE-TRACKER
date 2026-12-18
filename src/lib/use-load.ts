'use client';
import { useEffect, useRef, useState } from 'react';

const REFRESH_EVENT = 'idh:refresh';

/** Ask every open screen to load its data again (after a save, submit or delete). */
export function refreshData() {
  window.dispatchEvent(new Event(REFRESH_EVENT));
}

export interface LoadState<T> {
  data: T | undefined;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

/** Loads data for a screen in the browser; reloads when `deps` change or refreshData() is called. */
export function useLoad<T>(fn: () => Promise<T>, deps: React.DependencyList): LoadState<T> {
  const [state, setState] = useState<{ data: T | undefined; error: string | null; loading: boolean }>({ data: undefined, error: null, loading: true });
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    const onRefresh = () => setTick((t) => t + 1);
    window.addEventListener(REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(REFRESH_EVENT, onRefresh);
  }, []);

  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    fnRef.current().then(
      (data) => alive && setState({ data, error: null, loading: false }),
      (e: unknown) =>
        alive && setState((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : 'This screen could not be loaded.' })),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  return { ...state, reload: () => setTick((t) => t + 1) };
}
