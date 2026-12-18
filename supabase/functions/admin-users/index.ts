// admin-users: invite and deactivate accounts for IDH IM Case Tracker.
//
// The browser never holds Supabase's service key. This function does: it is provided automatically to Edge Functions
// as SUPABASE_SERVICE_ROLE_KEY. Every call is checked first: the caller's own sign-in must be valid and the database
// must confirm (through has_role) that the caller is an active system administrator.
import { createClient } from 'npm:@supabase/supabase-js@2';

const ROLES = ['resident', 'consultant', 'chief_resident', 'training_officer', 'assistant_training_officer', 'chairman', 'system_admin'];
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function manilaToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });

  const url = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const authHeader = req.headers.get('Authorization') ?? '';

  // 1. Who is calling, and are they an active system administrator?
  const asCaller = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const { data: who } = await asCaller.auth.getUser();
  if (!who?.user) return reply(401, { error: 'Sign in again.' });
  const { data: isAdmin, error: roleError } = await asCaller.rpc('has_role', { p: 'system_admin' });
  if (roleError || isAdmin !== true) return reply(403, { error: 'Only the system administrator can manage accounts.' });
  const callerId = who.user.id;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: 'Invalid request.' });
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // 2. Deactivate: access ends immediately, records are kept.
  if (body.action === 'deactivate') {
    const userId = body.user_id;
    if (!isId(userId) || userId === callerId) return reply(400, { error: 'You cannot deactivate this account.' });
    await admin.from('profiles').update({ is_active: false, deactivated_at: new Date().toISOString() }).eq('id', userId);
    await admin.from('user_roles').update({ valid_to: manilaToday() }).eq('user_id', userId).is('valid_to', null);
    await admin.from('consultants').update({ is_active: false }).eq('user_id', userId);
    const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: '876000h' });
    if (error) return reply(500, { error: 'The account was marked inactive but its sign-in could not be blocked. Try again.' });
    return reply(200, { message: 'Account deactivated.' });
  }

  if (body.action !== 'invite') return reply(400, { error: 'Unknown action.' });

  // 3. Invite: validate, send the invitation email, then record roles and training details.
  const email = str(body.email, 200).toLowerCase();
  const fullName = str(body.full_name, 120);
  const roles = Array.isArray(body.roles) ? body.roles.filter((r): r is string => typeof r === 'string' && ROLES.includes(r)) : [];
  const cohort = str(body.cohort, 60);
  const yearLevel = Number(body.year_level);
  const trainingStart = body.training_start;
  const subspecialtyId = body.subspecialty_id ? Number(body.subspecialty_id) : null;
  const departmentalRole = str(body.departmental_role, 80) || null;
  const redirectTo = typeof body.redirect_to === 'string' && /^https?:\/\//.test(body.redirect_to) ? body.redirect_to : undefined;

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return reply(400, { error: 'Enter a valid email address.' });
  if (fullName.length < 3) return reply(400, { error: 'Enter the full name.' });
  if (roles.length === 0) return reply(400, { error: 'Choose at least one role.' });
  if (roles.includes('resident') && (!cohort || ![1, 2, 3].includes(yearLevel) || !isDate(trainingStart))) {
    return reply(400, { error: 'Residents need a cohort, year level and training start date.' });
  }

  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { full_name: fullName },
    redirectTo,
  });
  if (inviteError || !invited?.user) {
    return reply(400, {
      error: inviteError?.message?.toLowerCase().includes('already') ? 'An account with that email already exists.' : 'The invitation could not be sent.',
    });
  }
  const userId = invited.user.id;
  await admin.from('profiles').upsert({ id: userId, full_name: fullName, email }, { onConflict: 'id' });
  const { error: rolesError } = await admin.from('user_roles').insert(roles.map((role) => ({ user_id: userId, role, granted_by: callerId })));
  if (rolesError) return reply(500, { error: 'The account was created but its roles could not be saved. Add them again.' });

  if (roles.includes('resident')) {
    const { data: c } = await admin
      .from('training_cohorts')
      .upsert({ name: cohort, start_year: Number(String(trainingStart).slice(0, 4)) }, { onConflict: 'name' })
      .select('id')
      .single();
    const { data: res, error: resError } = await admin
      .from('residents')
      .insert({ user_id: userId, cohort_id: c?.id, current_year_level: yearLevel, training_start: trainingStart })
      .select('id')
      .single();
    if (resError || !res) return reply(500, { error: 'The account was created but the resident record could not be saved.' });
    await admin.from('year_level_history').insert({ resident_id: res.id, year_level: yearLevel, start_date: trainingStart, recorded_by: callerId });
  }
  if (roles.includes('consultant')) {
    await admin.from('consultants').insert({ user_id: userId, full_name: fullName, subspecialty_id: subspecialtyId, departmental_role: departmentalRole });
  }
  return reply(200, { message: `Invitation sent to ${email}.` });
});
