import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getContext } from '@/lib/context';
import { safeNext } from '@/lib/safe-next';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const sp = await searchParams;
  const ctx = await getContext();
  if (ctx?.is_active) redirect(safeNext(sp.next));
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon-192.png" alt="" width={44} height={44} className="rounded-xl" />
          <div>
            <div className="text-lg font-bold text-ink">IDH IM Case Tracker</div>
            <div className="text-xs text-muted">Department of Internal Medicine · Iloilo Doctors’ Hospital</div>
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
          <LoginForm next={safeNext(sp.next)} linkError={sp.error === 'link'} />
        </div>
        <p className="mt-4 text-center text-xs text-muted">
          Accounts are created by the system administrator. Do not enter patient names or hospital numbers anywhere in this app.
        </p>
      </div>
    </main>
  );
}
