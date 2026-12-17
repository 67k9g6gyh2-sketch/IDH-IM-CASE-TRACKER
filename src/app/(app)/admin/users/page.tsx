import { requireContext, hasRole } from '@/lib/context';
import { createClient } from '@/lib/supabase/server';
import { todayInManila } from '@/lib/labels';
import { Badge, Card, EmptyState, PageHeader, btn } from '@/components/ui';
import { InviteForm } from '@/components/InviteForm';
import { deactivateUserAction, inviteUserAction } from './actions';

export const metadata = { title: 'Accounts' };

interface Row {
  id: string;
  full_name: string;
  email: string;
  is_active: boolean;
  roles: { role: string; valid_to: string | null }[];
}

export default async function UsersPage() {
  const ctx = await requireContext();
  if (!hasRole(ctx, 'system_admin')) return <EmptyState title="System administrator access only" />;
  const supabase = await createClient();
  const [{ data }, { data: subs }] = await Promise.all([
    supabase.from('profiles').select('id, full_name, email, is_active, roles:user_roles!user_roles_user_id_fkey(role, valid_to)').order('full_name'),
    supabase.from('subspecialties').select('id, name').order('id'),
  ]);
  const rows = (data ?? []) as unknown as Row[];
  return (
    <div className="space-y-4">
      <PageHeader title="Accounts and roles" subtitle={`${rows.length} accounts`} />
      <Card title="Invite a user">
        <InviteForm action={inviteUserAction} subspecialties={(subs ?? []) as { id: number; name: string }[]} today={todayInManila()} />
      </Card>
      <Card title="Accounts">
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                <div className="font-medium text-ink">{r.full_name}</div>
                <div className="text-xs text-muted">{r.email}</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {r.roles.filter((x) => !x.valid_to).map((x) => (
                    <Badge key={x.role}>{x.role.replace(/_/g, ' ')}</Badge>
                  ))}
                  {!r.is_active ? <Badge tone="bad">Deactivated</Badge> : null}
                </div>
              </div>
              {r.is_active && r.id !== ctx.user_id ? (
                <form action={deactivateUserAction}>
                  <input type="hidden" name="user_id" value={r.id} />
                  <button type="submit" className={btn.danger}>Deactivate</button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted">Deactivation removes access immediately and ends the person’s roles; their records are kept.</p>
      </Card>
    </div>
  );
}
