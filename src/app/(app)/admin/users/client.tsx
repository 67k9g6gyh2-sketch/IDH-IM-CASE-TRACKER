'use client';
import { useState, useTransition } from 'react';
import { hasRole } from '@/lib/context';
import { supabase } from '@/lib/supabase/browser';
import { deactivateUser, must } from '@/lib/api';
import { refreshData, useLoad } from '@/lib/use-load';
import { todayInManila } from '@/lib/labels';
import { useAppContext } from '@/components/AuthGate';
import { Loaded } from '@/components/Loading';
import { Badge, Card, EmptyState, Notice, PageHeader, btn } from '@/components/ui';
import { InviteForm } from '@/components/InviteForm';

interface Row {
  id: string;
  full_name: string;
  email: string;
  is_active: boolean;
  roles: { role: string; valid_to: string | null }[];
}

async function loadAccounts() {
  const sb = supabase();
  const [accounts, subs] = await Promise.all([
    sb.from('profiles').select('id, full_name, email, is_active, roles:user_roles!user_roles_user_id_fkey(role, valid_to)').order('full_name'),
    sb.from('subspecialties').select('id, name').order('id'),
  ]);
  return { rows: (must(accounts) ?? []) as unknown as Row[], subs: (must(subs) ?? []) as { id: number; name: string }[] };
}

export function UsersView() {
  const ctx = useAppContext();
  const admin = hasRole(ctx, 'system_admin');
  const state = useLoad(() => (admin ? loadAccounts() : Promise.resolve(null)), [admin]);
  if (!admin) return <EmptyState title="System administrator access only" />;
  return <Loaded state={state}>{(data) => (data ? <Accounts selfId={ctx.user_id} {...data} /> : null)}</Loaded>;
}

function Accounts({ selfId, rows, subs }: { selfId: string } & Awaited<ReturnType<typeof loadAccounts>>) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <PageHeader title="Accounts and roles" subtitle={`${rows.length} accounts`} />
      <Card title="Invite a user">
        <InviteForm subspecialties={subs} today={todayInManila()} />
      </Card>
      <Card title="Accounts">
        {error ? <Notice tone="bad">{error}</Notice> : null}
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
              {r.is_active && r.id !== selfId ? (
                confirming === r.id ? (
                  <span className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      className={btn.danger}
                      onClick={() =>
                        start(async () => {
                          setError(null);
                          const res = await deactivateUser(r.id);
                          if (!res.ok) setError(res.error);
                          setConfirming(null);
                          refreshData();
                        })
                      }
                    >
                      {busy ? 'Deactivating…' : 'Yes, deactivate'}
                    </button>
                    <button type="button" className={btn.ghost} onClick={() => setConfirming(null)}>
                      Keep
                    </button>
                  </span>
                ) : (
                  <button type="button" className={btn.danger} onClick={() => setConfirming(r.id)}>
                    Deactivate
                  </button>
                )
              ) : null}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted">Deactivation removes access immediately and ends the person’s roles; their records are kept.</p>
      </Card>
    </div>
  );
}
