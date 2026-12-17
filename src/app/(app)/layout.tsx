import { requireContext, hasRole, isProgramReader, type AppContext } from '@/lib/context';
import { AppShell, type NavItem } from '@/components/AppShell';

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

const YL = ['', 'YL I', 'YL II', 'YL III'];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext();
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
    <AppShell user={{ name: ctx.full_name, detail }} sidebar={sidebar} bottom={bottom} canLog={!!ctx.resident} banner={banner}>
      {children}
    </AppShell>
  );
}
