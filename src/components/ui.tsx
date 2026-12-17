// Small presentational building blocks shared by server and client components.
import Link from 'next/link';
import { BANDS, BAR_COLOR, type Band, type Tone } from '@/lib/labels';

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ');
}

export const btn = {
  primary:
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-brand-ink shadow-sm hover:opacity-90 disabled:opacity-50',
  accent:
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white shadow-sm hover:opacity-90 disabled:opacity-50 dark:text-[#0a1120]',
  secondary:
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line bg-surface px-4 text-sm font-semibold text-ink hover:bg-surface-2 disabled:opacity-50',
  danger:
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-rose-300 bg-surface px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950',
  ghost: 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold text-accent hover:bg-accent-soft',
};

export const field = {
  label: 'block text-sm font-semibold text-ink',
  hint: 'mt-1 text-xs text-muted',
  input:
    'mt-1 block min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-ink placeholder:text-muted focus:border-accent focus:outline-none',
  textarea:
    'mt-1 block w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink placeholder:text-muted focus:border-accent focus:outline-none',
};

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">{title}</h1>
        {subtitle ? <div className="mt-1 text-sm text-muted">{subtitle}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function Card({ title, action, children, className }: { title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-xl border border-line bg-surface p-4 shadow-sm', className)}>
      {title ? (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wide text-muted">{title}</h2>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

const TONE: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
  info: 'bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-100',
  good: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-100',
  warn: 'bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-100',
  bad: 'bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-100',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={cx('inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold', TONE[tone])}>{children}</span>;
}

export function BandChip({ band, children }: { band: Band; children?: React.ReactNode }) {
  return (
    <span className={cx('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold', BANDS[band].cls)}>
      {children ?? BANDS[band].label}
    </span>
  );
}

/** Numerical exposure bar. Always paired with a text value so colour is never the only signal. */
export function ExposureBar({ pct, band }: { pct: number | null; band: Band }) {
  const width = pct === null ? 0 : Math.max(2, Math.min(100, pct));
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" role="presentation">
      <div className={cx('h-full rounded-full', BAR_COLOR[band])} style={{ width: `${width}%` }} />
    </div>
  );
}

export function Stat({ label, value, sub, href }: { label: string; value: React.ReactNode; sub?: React.ReactNode; href?: string }) {
  const body = (
    <>
      <div className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-1 text-2xl font-bold text-ink">{value}</div>
      {sub ? <div className="mt-0.5 text-xs text-muted">{sub}</div> : null}
    </>
  );
  const cls = 'block rounded-xl border border-line bg-surface p-3 shadow-sm';
  return href ? (
    <Link href={href} className={cx(cls, 'hover:border-accent')}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line bg-surface p-6 text-center">
      <p className="font-semibold text-ink">{title}</p>
      {children ? <div className="mt-1 text-sm text-muted">{children}</div> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Notice({ tone = 'info', children }: { tone?: Tone; children: React.ReactNode }) {
  return <div className={cx('rounded-lg px-3 py-2 text-sm', TONE[tone])}>{children}</div>;
}

export function ComingLater({ phase, title, children }: { phase: number; title: string; children?: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title={title} />
      <EmptyState title={`Arrives in Phase ${phase}`}>{children}</EmptyState>
    </div>
  );
}
