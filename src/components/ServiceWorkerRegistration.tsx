'use client';
import { useEffect } from 'react';
import { asset } from '@/lib/base-path';

/** Registers the minimal service worker that makes the app installable. It caches no records. */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if ('serviceWorker' in navigator && window.isSecureContext) {
      navigator.serviceWorker.register(asset('/sw.js'), { scope: asset('/') }).catch(() => undefined);
    }
  }, []);
  return null;
}
