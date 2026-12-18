'use client';
import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { loadContext } from '@/lib/context';
import { asset } from '@/lib/base-path';
import { safeNext } from '@/lib/safe-next';
import { LoginForm } from './LoginForm';

export function LoginView() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const [checking, setChecking] = useState(true);

  // Already signed in: go straight on.
  useEffect(() => {
    loadContext().then(
      (ctx) => (ctx?.is_active ? router.replace(next) : setChecking(false)),
      () => setChecking(false),
    );
  }, [next, router]);

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={asset('/icons/icon-192.png')} alt="" width={44} height={44} className="rounded-xl" />
          <div>
            <div className="text-lg font-bold text-ink">IDH IM Case Tracker</div>
            <div className="text-xs text-muted">Department of Internal Medicine · Iloilo Doctors’ Hospital</div>
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-sm" aria-busy={checking}>
          <LoginForm next={next} linkError={params.get('error') === 'link'} />
        </div>
        <p className="mt-4 text-center text-xs text-muted">
          Accounts are created by the system administrator. Do not enter patient names or hospital numbers anywhere in this app.
        </p>
      </div>
    </main>
  );
}
