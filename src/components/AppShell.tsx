'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ICONS, IconPlus, type IconName } from './icons';
import { cx } from './ui';
import { asset } from '@/lib/base-path';

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  phase?: number; // arrives in a later phase: shown with a tag
}

function isActive(pathname: string, href: string) {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(href + '/');
}

function addTarget(pathname: string): { href: string; label: string } | null {
  // Never float over a form that is already open.
  if (pathname.endsWith('/new') || pathname.endsWith('/edit') || pathname.startsWith('/settings') || pathname.startsWith('/admin')) return null;
  if (pathname.startsWith('/procedures')) return { href: '/procedures/new', label: 'Log procedure' };
  if (pathname.startsWith('/diagnostics')) return { href: '/diagnostics/new', label: 'Log test reading' };
  if (pathname.startsWith('/conferences') || pathname.startsWith('/calendar')) return { href: '/conferences/new', label: 'Add conference' };
  if (pathname.startsWith('/validation')) return null;
  return { href: '/cases/new', label: 'Log new case' };
}

export function AppShell({
  user,
  sidebar,
  bottom,
  canLog,
  banner,
  children,
}: {
  user: { name: string; detail: string };
  sidebar: NavItem[];
  bottom: NavItem[];
  canLog: boolean;
  banner?: string | null;
  children: React.ReactNode;
}) {
  // Static export adds a trailing slash to every address; compare without it.
  const pathname = (usePathname() ?? '/').replace(/(.)\/$/, '$1');
  const add = canLog ? addTarget(pathname) : null;

  return (
    <div className="min-h-dvh lg:flex">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-line bg-surface lg:flex">
        <Link href="/" className="flex items-center gap-2 px-5 py-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={asset('/icons/icon-192.png')} alt="" width={32} height={32} className="rounded-lg" />
          <span className="text-sm font-bold leading-tight text-ink">IDH IM<br />Case Tracker</span>
        </Link>
        <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="Main">
          {sidebar.map((item) => {
            const Icon = ICONS[item.icon];
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'mb-0.5 flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium',
                  active ? 'bg-accent-soft text-accent' : 'text-ink hover:bg-surface-2',
                )}
              >
                <Icon />
                <span className="flex-1">{item.label}</span>
                {item.phase ? <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-muted dark:bg-slate-800">Phase {item.phase}</span> : null}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-line px-5 py-3 text-xs">
          <div className="font-semibold text-ink">{user.name}</div>
          <div className="text-muted">{user.detail}</div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-surface/95 px-4 py-2.5 backdrop-blur lg:hidden">
          <Link href="/" className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={asset('/icons/icon-192.png')} alt="" width={28} height={28} className="rounded-md" />
            <span className="text-sm font-bold text-ink">IDH IM Case Tracker</span>
          </Link>
          <span className="truncate pl-3 text-xs text-muted">{user.detail}</span>
        </header>

        {banner ? (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
            {banner}
          </div>
        ) : null}

        <main className="mx-auto w-full min-w-0 max-w-5xl px-4 pb-28 pt-5 lg:px-8 lg:pb-10">{children}</main>

        {/* Floating add button (contextual) */}
        {add ? (
          <Link
            href={add.href}
            aria-label={add.label}
            className="fixed bottom-20 right-4 z-30 flex h-14 items-center gap-2 rounded-full bg-accent px-5 text-sm font-bold text-white shadow-lg lg:bottom-6 lg:right-8 dark:text-[#0a1120]"
            style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
          >
            <IconPlus className="h-6 w-6" />
            <span>{add.label}</span>
          </Link>
        ) : null}

        {/* Mobile bottom navigation */}
        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-20 grid border-t border-line bg-surface lg:hidden"
          style={{ gridTemplateColumns: `repeat(${bottom.length}, minmax(0, 1fr))`, paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          {bottom.map((item) => {
            const Icon = ICONS[item.icon];
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cx('flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 text-center text-[10.5px] font-semibold leading-tight tracking-tight', active ? 'text-accent' : 'text-muted')}
              >
                <Icon />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
