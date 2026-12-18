// Phase 1 end-to-end test: a real browser drives the running app against a local Supabase stack.
// Fictional demonstration data only. Run in CI after `supabase start`, `npm run build` and serving the static `out/` folder.
// Writes screenshots and results to e2e-output/.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { chromium, devices } from 'playwright';

const APP = process.env.APP_URL ?? 'http://localhost:3000';
const OUT = 'e2e-output';
const PASSWORD = 'Demo-Password-2026!';
mkdirSync(OUT, { recursive: true });

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const results = [];
const timings = {};

async function must(promise, what) {
  const { data, error } = await promise;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}
function check(cond, label) {
  results.push({ label, ok: !!cond });
  console.log(`${cond ? 'PASS' : 'FAIL'}: ${label}`);
  if (!cond) throw new Error(`FAIL: ${label}`);
}
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

async function makeUser(email, fullName, roles) {
  const data = await must(
    admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: fullName } }),
    `create ${email}`,
  );
  const id = data.user.id;
  await must(admin.from('user_roles').insert(roles.map((role) => ({ user_id: id, role }))), `roles ${email}`);
  return id;
}

async function signIn(page, email) {
  await page.goto(`${APP}/`);
  await page.waitForURL(/\/login/);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  try {
    await page.waitForURL(`${APP}/`, { timeout: 20000 });
  } catch (e) {
    console.log('sign-in did not reach the dashboard; now at', page.url());
    console.log((await page.locator('body').innerText()).slice(0, 1500));
    throw e;
  }
}

async function main() {
  // ── fixture ───────────────────────────────────────────────────────────────
  const profileCheck = async (id) => (await must(admin.from('profiles').select('full_name').eq('id', id).single(), 'profile')).full_name;
  const residentUser = await makeUser('demo.resident.e2e@example.test', 'Demo Resident E2E', ['resident']);
  check((await profileCheck(residentUser)) === 'Demo Resident E2E', 'Sign-up trigger creates the profile from the invitation name');
  const consultantUser = await makeUser('demo.consultant.e2e@example.test', 'Demo Consultant E2E', ['consultant']);
  await makeUser('demo.officer.e2e@example.test', 'Demo Training Officer E2E', ['training_officer']);
  const cohort = await must(admin.from('training_cohorts').insert({ name: 'E2E Demo Batch', start_year: 2026 }).select('id').single(), 'cohort');
  const resident = await must(
    admin.from('residents').insert({ user_id: residentUser, cohort_id: cohort.id, current_year_level: 1, training_start: daysAgo(200) }).select('id').single(),
    'resident',
  );
  await must(admin.from('year_level_history').insert({ resident_id: resident.id, year_level: 1, start_date: daysAgo(200) }), 'history');
  await must(admin.from('consultants').insert({ user_id: consultantUser, full_name: 'Demo Consultant E2E' }), 'consultant');

  // Preflight through the API (separates sign-in and database problems from screen problems)
  const anonClient = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const signed = await anonClient.auth.signInWithPassword({ email: 'demo.resident.e2e@example.test', password: PASSWORD });
  console.log('preflight sign-in:', signed.error ? signed.error.message : 'ok');
  const ctxCall = await anonClient.rpc('my_context');
  console.log('preflight my_context:', ctxCall.error ? JSON.stringify(ctxCall.error) : JSON.stringify(ctxCall.data).slice(0, 400));
  check(!signed.error && !ctxCall.error && ctxCall.data?.resident?.year_level === 1, 'API sign-in works and my_context returns the resident');

  const browser = await chromium.launch();
  const openPages = [];
  try {
    // ── resident on a phone ────────────────────────────────────────────────
    const phone = await browser.newContext({ ...devices['iPhone 13'], colorScheme: 'light' });
    const page = await phone.newPage();
    openPages.push(page);
    page.on('console', (m) => { if (m.type() === 'error') console.log('browser console error:', m.text()); });
    const consoleErrors = [];
    page.on('pageerror', (e) => consoleErrors.push(String(e)));

    await page.goto(`${APP}/`);
    await page.waitForURL(/\/login/);
    check(page.url().includes('/login'), 'Signed-out visitors are sent to the sign-in page');
    await page.screenshot({ path: `${OUT}/01-login-phone.png` });

    await signIn(page, 'demo.resident.e2e@example.test');
    await page.getByRole('heading', { name: /Hello, Demo/ }).waitFor();
    check(true, 'Resident signs in and reaches the dashboard');
    await page.screenshot({ path: `${OUT}/02-dashboard-phone.png`, fullPage: true });
    const overflow = async () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check((await overflow()) <= 1, 'Dashboard fits the phone screen (no sideways scrolling)');

    // Fast case entry (scripted; measures the app, not a person)
    const t0 = Date.now();
    await page.goto(`${APP}/cases/new`);
    await page.getByRole('heading', { name: 'Log new case' }).waitFor();
    timings.case_form_load_ms = Date.now() - t0;
    await page.getByLabel('Reference code').fill('E2E-0001');
    await page.getByLabel('Clinical setting').selectOption('emergency_room');
    await page.getByLabel('Your role').selectOption({ label: 'ER resident' });
    await page.getByLabel('Supervising consultant').selectOption({ label: 'Demo Consultant E2E' });
    await page.getByRole('radio', { name: '60–79' }).click();
    const tSearch = Date.now();
    await page.getByLabel('Search diagnosis').fill('CAP');
    const dx = page.locator('ul[aria-label="Matching diagnoses"] button').filter({ hasText: /^Pneumonia$/ });
    await dx.first().waitFor();
    timings.diagnosis_search_ms = Date.now() - tSearch;
    await dx.first().click();
    const suggestion = page.locator('label').filter({ hasText: 'shared target: Pneumonia, Tuberculosis' });
    await suggestion.first().waitFor();
    timings.suggestions_ms = Date.now() - tSearch;
    check(!(await suggestion.first().getByRole('checkbox').isChecked()), 'Suggested competencies start unticked');
    await suggestion.first().getByRole('checkbox').click();
    await page.getByRole('radio', { name: 'Managed, direct supervision' }).click();
    await page.getByLabel('Add another competency').fill('acute chronic pneumonia');
    await page.locator('ul[aria-label="Matching competencies"] button').filter({ hasText: /^Acute and Chronic pneumonia/ }).first().click();
    await page.getByLabel('Add another competency').fill('fever');
    await page.locator('ul[aria-label="Matching competencies"] button').filter({ hasText: /^Fever/ }).filter({ hasText: 'Infectious Diseases' }).first().click();
    await page.screenshot({ path: `${OUT}/03-case-form-phone.png`, fullPage: true });
    const tSave = Date.now();
    await page.getByRole('button', { name: 'Submit for review' }).click();
    await page.waitForURL(/\/cases\/view\/\?id=[0-9a-f-]{36}$/);
    await page.getByText('Pending review').first().waitFor();
    timings.submit_ms = Date.now() - tSave;
    timings.case_entry_total_ms = Date.now() - t0;
    const caseUrl = page.url();
    check(true, `Case submitted from a phone in ${(timings.case_entry_total_ms / 1000).toFixed(1)} s of scripted entry`);
    await page.screenshot({ path: `${OUT}/04-case-detail-phone.png`, fullPage: true });

    // Procedure from the case
    await page.getByRole('link', { name: 'Add procedure' }).click();
    await page.getByRole('heading', { name: 'Log procedure' }).waitFor();
    await page.getByLabel('Procedure', { exact: true }).selectOption({ label: 'Endotracheal intubation (emergency setting)' });
    await page.getByRole('radio', { name: 'Assisted' }).click();
    await page.getByLabel('Supervising consultant').selectOption({ label: 'Demo Consultant E2E' });
    await page.screenshot({ path: `${OUT}/05-procedure-form-phone.png`, fullPage: true });
    await page.getByRole('button', { name: 'Save for review' }).click();
    await page.waitForURL(caseUrl);
    await page.getByText('Endotracheal intubation (emergency setting)').waitFor();
    check(true, 'Procedure logged from the case without re-entering it');

    // Test interpretation from the case
    await page.getByRole('link', { name: 'Add interpretation' }).click();
    await page.getByLabel('Search tests').fill('abg');
    await page.locator('ul[aria-label="Matching competencies"] button').filter({ hasText: /^Arterial Blood Gas \(ABG\)/ }).first().click();
    await page.getByLabel('Interpreted the findings myself').check();
    await page.getByLabel('Correlated the findings with the patient').check();
    await page.getByLabel('Verifying consultant').selectOption({ label: 'Demo Consultant E2E' });
    await page.getByRole('button', { name: 'Save for review' }).click();
    await page.waitForURL(caseUrl);
    await page.getByText('Arterial Blood Gas (ABG)').waitFor();
    check(true, 'Test interpretation logged from the case');

    // A draft can be saved and discarded
    await page.goto(`${APP}/cases/new`);
    await page.getByLabel('Reference code').fill('E2E-0002');
    await page.getByLabel('Clinical setting').selectOption('ward');
    await page.getByLabel('Your role').selectOption({ label: 'Ward resident on service' });
    await page.getByLabel('Search diagnosis').fill('DKA');
    await page.locator('ul[aria-label="Matching diagnoses"] button').filter({ hasText: /^DKA/ }).first().click();
    await page.getByRole('radio', { name: 'Assisted' }).click();
    await page.getByRole('button', { name: 'Save draft' }).click();
    await page.waitForURL(/\/cases\/view\/\?id=[0-9a-f-]{36}$/);
    await page.getByText('Draft').first().waitFor();
    await page.getByRole('button', { name: 'Delete draft' }).click();
    await page.getByRole('button', { name: 'Yes, delete this draft' }).click();
    await page.waitForURL(/\/cases\/$/);
    check(true, 'Draft saved without competencies, then discarded by its owner');

    await page.goto(`${APP}/`);
    await page.getByRole('heading', { name: /Hello, Demo/ }).waitFor();
    await page.screenshot({ path: `${OUT}/06-dashboard-after-phone.png`, fullPage: true });
    await page.goto(`${APP}/competencies?show=unmet&domain=PULM`);
    await page.getByRole('heading', { name: 'Competency gaps' }).waitFor();
    await page.screenshot({ path: `${OUT}/07-competencies-phone.png`, fullPage: true });
    check((await overflow()) <= 1, 'Competency gaps page fits the phone screen');
    await page.goto(`${APP}/procedures/new`);
    check((await page.getByRole('link', { name: 'Log procedure' }).count()) === 0, 'No floating add button covers an open form');
    check(consoleErrors.length === 0, `No browser errors on the resident pages${consoleErrors.length ? ': ' + consoleErrors.join(' | ') : ''}`);

    // ── database state ─────────────────────────────────────────────────────
    const encs = await must(admin.from('resident_encounters').select('id, status, year_level_at_encounter, episode:clinical_episodes(reference_code)').eq('resident_id', resident.id), 'encounters');
    check(encs.length === 1 && encs[0].status === 'pending_review' && encs[0].episode.reference_code === 'E2E-0001' && encs[0].year_level_at_encounter === 1,
      'Database holds one case pending review (draft was deleted), tagged YL I');
    const links = await must(admin.from('encounter_competency_links').select('id, status, claimed_participation').eq('encounter_id', encs[0].id), 'links');
    check(links.length === 3 && links.every((l) => l.status === 'claimed' && l.claimed_participation === 'performed_direct'),
      'Three competencies claimed with the chosen involvement, none counted before review');
    const procs = await must(admin.from('procedure_logs').select('participation, encounter_id').eq('resident_id', resident.id), 'procedures');
    check(procs.length === 1 && procs[0].participation === 'assisted' && procs[0].encounter_id === encs[0].id, 'Procedure stored as assisted and linked to the case');
    const reads = await must(admin.from('diagnostic_interpretations').select('interpreted, correlated_clinically').eq('resident_id', resident.id), 'readings');
    check(reads.length === 1 && reads[0].interpreted && reads[0].correlated_clinically, 'Interpretation stored with interpreted + correlated');
    const audit = await must(admin.from('audit_log').select('id').eq('table_name', 'resident_encounters'), 'audit');
    check(audit.length >= 3, 'Audit log recorded the case changes');

    // ── consultant sees the entries naming them ───────────────────────────
    const desk = await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: 'light' });
    const cpage = await desk.newPage();
    openPages.push(cpage);
    await signIn(cpage, 'demo.consultant.e2e@example.test');
    await cpage.getByText('Entries naming you as reviewer').waitFor();
    const statText = await cpage.locator('section').filter({ hasText: 'Entries naming you as reviewer' }).innerText();
    console.log('consultant card:', statText.replace(/\s+/g, ' '));
    check(/cases\s*1\b/i.test(statText) && /procedures\s*1\b/i.test(statText) && /test readings\s*1\b/i.test(statText), 'Consultant dashboard counts 1 case, 1 procedure, 1 reading to review');
    await cpage.screenshot({ path: `${OUT}/08-consultant-desktop.png`, fullPage: true });
    const blocked = await cpage.goto(`${APP}/cases/new`);
    await cpage.getByText('Only residents log cases').waitFor();
    check(blocked?.ok(), 'Consultants are told case logging is for residents');

    // ── desktop and dark mode views of the resident dashboard ─────────────
    const dark = await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: 'dark' });
    const dpage = await dark.newPage();
    openPages.push(dpage);
    await signIn(dpage, 'demo.resident.e2e@example.test');
    await dpage.getByRole('heading', { name: /Hello, Demo/ }).waitFor();
    await dpage.screenshot({ path: `${OUT}/09-dashboard-desktop-dark.png`, fullPage: true });
    await dpage.goto(caseUrl);
    await dpage.screenshot({ path: `${OUT}/10-case-desktop-dark.png`, fullPage: true });
  } catch (e) {
    for (const [i, p] of openPages.entries()) {
      try {
        console.log(`failure page ${i}: ${p.url()}`);
        await p.screenshot({ path: `${OUT}/failure-${i}.png`, fullPage: true });
      } catch {}
    }
    throw e;
  } finally {
    await browser.close();
    writeFileSync(`${OUT}/results.json`, JSON.stringify({ results, timings }, null, 2));
  }
}

main()
  .then(() => {
    console.log('ALL PHASE 1 END-TO-END CHECKS PASSED');
    console.log(JSON.stringify(timings));
  })
  .catch((e) => {
    console.error(e);
    writeFileSync(`${OUT}/results.json`, JSON.stringify({ results, timings, error: String(e) }, null, 2));
    process.exit(1);
  });
