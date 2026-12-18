'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import type { EmailOtpType } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase/browser';
import { safeNext } from '@/lib/safe-next';
import { PageLoading } from '@/components/Loading';

/**
 * Email links (invitation, password reset) land here. Handles every form Supabase can send:
 * token_hash links (recommended templates), tokens in the address fragment, and ?code= (PKCE) links.
 */
export function EmailLink() {
  const router = useRouter();
  useEffect(() => {
    (async () => {
      const sb = supabase();
      const url = new URL(window.location.href);
      const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
      const tokenHash = url.searchParams.get('token_hash');
      const type = (url.searchParams.get('type') ?? hash.get('type')) as EmailOtpType | null;
      const setsPassword = type === 'invite' || type === 'recovery';
      const next = safeNext(url.searchParams.get('next'), setsPassword ? '/set-password' : '/');
      // Remove one-time tokens from the address bar and browser history right away.
      window.history.replaceState(null, '', url.pathname);

      let ok = false;
      if (hash.get('error')) ok = false;
      else if (hash.get('access_token') && hash.get('refresh_token')) {
        ok = !(await sb.auth.setSession({ access_token: hash.get('access_token')!, refresh_token: hash.get('refresh_token')! })).error;
      } else if (tokenHash && type) {
        ok = !(await sb.auth.verifyOtp({ type, token_hash: tokenHash })).error;
      } else if (url.searchParams.get('code')) {
        const { data } = await sb.auth.getSession(); // the client may already have exchanged the code
        ok = !!data.session || !(await sb.auth.exchangeCodeForSession(url.searchParams.get('code')!)).error;
      }
      router.replace(ok ? next : '/login?error=link');
    })();
  }, [router]);
  return (
    <main className="mx-auto max-w-sm px-4 py-10">
      <PageLoading label="Checking your link…" />
    </main>
  );
}
