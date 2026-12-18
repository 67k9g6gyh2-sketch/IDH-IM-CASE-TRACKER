'use client';
import { createContext, useContext, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { loadContext, hasRole, isProgramReader, type AppContext } from '@/lib/context';
import { supabase } from '@/lib/supabase/browser';
import { AppShell, type NavItem } from './AppShell';
import { LoadFailed, PageLoading } from './Loading';

const Ctx = createContext<AppContext | null>(null);

/** The signed-in user's context. Only usable inside <AuthGate>, which renders nothing else until it is loaded. */
export function useAppContext(): AppContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAppContext used outside AuthGate');
  return ctx;
}

type GateState = { status: 'loading' } | { status: 'ready'; ctx: AppContext } | { status: 'error'; message: string };

/** Hook for pages outside the app frame (set password): the signed-in context, or a redirect to sign in. */
export function useSignedIn(): GateState {
  const router = useRouter();
  const pathname = usePathname() ?? '/';
  const [state, setState] = useState<GateState>({ status: 'loading' });

  useEffect(() => {
    let alive = true;
    loadContext().then(
      async (ctx) => {
        if (!alive) return;
        if (!ctx || !ctx.is_active) {
          if (ctx && !ctx.is_active) await supabase().auth.signOut();
          const here = pathname.replace(/(.)\/$/, '$1') + window.location.search;
          router.replace(here === '/' ? '/login' : `/login?next=${encodeURIComponent(here)}`);
          return;
        }
        setState({ status: 'ready', ctx });
      },
      (e: Error) => alive && setState({ status: 'error', message: e.message }),
    );
    const { data: sub } = supabase().auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') router.replace('/login');
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
    // Runs once per mount: moving between pages inside the app keeps the loaded context.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return state;
}

const YL = ['', 'YL I', 'YL II', 'YL III'];

function navFor(ctx: AppContext): { sidebar: NavItem[]; bottom: NavItem[] } {
  const resident = !!ctx.resident;
  const reviewer = hasRole(ctx, 'consultant', 'training_officer', 'assistant_training_officer');
  const program = isProgramReader(ctx);
  const chairman = hasRole(ctx, 'chairman');
  const admin = hasRole(ctx, 'system_admin');

  const sidebar: NavItem[] = [{ href: '/', label: 'Dashboard', icon: 'home' }];
  if (resident) {
    sidebar.push(
      { href: '/cases', label: 'Clinical Cases', icon: 'cases' },
      { href: '/procedures', label: 'Procedures', icon: 'procedure' },
      { href: '/diagnostics', label: 'Diagnostic Tests', icon: 'test' },
    );
  }
  if (!admin || resident || reviewer || program || chairman) {
    sidebar.push(
      { href: '/conferences', label: 'Conferences', icon: 'conference', phase: 2 },
      { href: '/calendar', label: 'Academic Calendar', icon: 'calendar', phase: 2 },
    );
  }
  if (resident) sidebar.push({ href: '/competencies', label: 'Competencies', icon: 'target' });
  if (reviewer || program) sidebar.push({ href: '/validation', label: 'Validation', icon: 'check', phase: 3 });
  if (program || chairman) sidebar.push({ href: '/residents', label: 'Residents', icon: 'people', phase: 4 });
  if (admin) sidebar.push({ href: '/admin/users', label: 'Accounts', icon: 'people' });
  if (resident || program || chairman) sidebar.push({ href: '/reports', label: 'Reports', icon: 'report', phase: 4 });
  sidebar.push({ href: '/settings', label: 'Settings', icon: 'settings' });

  const bottom: NavItem[] = [
    { href: '/', label: 'Home', icon: 'home' },
    ...(resident ? [{ href: '/cases', label: 'Cases', icon: 'cases' } as NavItem] : []),
    { href: '/conferences', label: 'Conferences', icon: 'conference' },
    resident
      ? { href: '/competencies', label: 'Competencies', icon: 'target' }
      : reviewer || program
        ? { href: '/validation', label: 'Validation', icon: 'check' }
        : admin
          ? { href: '/admin/users', label: 'Accounts', icon: 'people' }
          : { href: '/settings', label: 'Settings', icon: 'settings' },
    { href: '/profile', label: 'Profile', icon: 'user' },
  ];
  return { sidebar, bottom };
}

/** Wraps every signed-in screen: sends visitors to sign in, loads the user's context, draws the app frame. */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const state = useSignedIn();
  if (state.status === 'error') {
    return (
      <main className="mx-auto max-w-md px-4 py-10">
        <LoadFailed message={state.message} retry={() => window.location.reload()} />
      </main>
    );
  }
  if (state.status === 'loading') {
    return (
      <main className="mx-auto max-w-3xl px-4 py-8">
        <PageLoading label="Signing you in…" />
      </main>
    );
  }
  const ctx = state.ctx;
  const { sidebar, bottom } = navFor(ctx);
  const detail = ctx.resident
    ? `${YL[ctx.resident.year_level]} · ${ctx.resident.cohort}`
    : ctx.roles.map((r) => r.replace(/_/g, ' ')).join(', ') || 'No role assigned';
  const banner =
    ctx.curriculum?.status === 'under_verification'
      ? 'Annex A 2026 is still under Training Officer verification. Entries are saved and reviewed normally; totals become official once the catalog is activated.'
      : !ctx.curriculum
        ? 'No curriculum version is loaded yet. Ask the system administrator to load Annex A.'
        : null;
  return (
    <Ctx.Provider value={ctx}>
      <AppShell user={{ name: ctx.full_name, detail }} sidebar={sidebar} bottom={bottom} canLog={!!ctx.resident} banner={banner}>
        {children}
      </AppShell>
    </Ctx.Provider>
  );
}
