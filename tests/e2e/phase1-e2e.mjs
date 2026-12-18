// Phase 1–3 end-to-end test: a real browser drives the running app against a local Supabase stack.
// Fictional demonstration data only. Run in CI after `supabase start`, `npm run build` and serving the static `out/` folder.
// Writes screenshots and results to e2e-output/.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { chromium, devices } from 'playwright';

const APP = process.env.APP_URL ?? 'http://localhost:3000';
const OUT = 'e2e-output';
const PASSWORD = 'Demo-Password-2026!';
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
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
  const resident2User = await makeUser('demo.resident2.e2e@example.test', 'Demo Resident Two E2E', ['resident']);
  await must(
    admin.from('residents').insert({ user_id: resident2User, cohort_id: cohort.id, current_year_level: 1, training_start: daysAgo(200) }),
    'resident 2',
  );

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

    // ── Phase 3: the consultant reviews each activity on its own ──────────
    await cpage.goto(`${APP}/validation`);
    await cpage.getByRole('heading', { name: 'Validation' }).waitFor();
    const caseCard = cpage.locator('section').filter({ hasText: 'E2E-0001' });
    await caseCard.waitFor();
    await cpage.screenshot({ path: `${OUT}/11-validation-desktop.png`, fullPage: true });
    await caseCard.getByRole('group', { name: /^Review / }).first().getByRole('button', { name: 'Verify' }).click();
    await caseCard.getByRole('button', { name: 'Confirm verification' }).click();
    await caseCard.getByText('Verified', { exact: true }).waitFor();
    await caseCard.getByRole('group', { name: /^Review / }).nth(1).waitFor(); // two items left once the list reloads
    await caseCard.getByRole('group', { name: /^Review / }).nth(2).waitFor({ state: 'detached' });
    await caseCard.getByRole('group', { name: /^Review / }).first().getByRole('button', { name: 'Return' }).click();
    await caseCard.getByLabel('Feedback for the resident').fill('Add the chest x-ray reading, then resubmit.');
    await caseCard.getByRole('button', { name: 'Return to resident' }).click();
    await caseCard.getByText('Returned', { exact: true }).waitFor();
    const procCard = cpage.locator('section').filter({ hasText: 'Endotracheal intubation' });
    await procCard.getByRole('button', { name: 'Verify' }).click();
    await procCard.getByRole('button', { name: 'Confirm verification' }).click();
    await procCard.waitFor({ state: 'detached' });
    const readCard = cpage.locator('section').filter({ hasText: 'Arterial Blood Gas' });
    await readCard.getByRole('button', { name: 'Verify' }).click();
    await readCard.getByLabel('Assessment (optional)').selectOption({ index: 4 });
    await readCard.getByRole('button', { name: 'Confirm verification' }).click();
    await readCard.waitFor({ state: 'detached' });
    const linkStates = await must(admin.from('encounter_competency_links').select('status').eq('encounter_id', encs[0].id).order('id'), 'links after review');
    check(linkStates.map((l) => l.status).join(',') === 'verified,returned,claimed', 'Consultant verifies one competency and returns another with feedback; the third stays pending');
    const encAfter = await must(admin.from('resident_encounters').select('status').eq('id', encs[0].id).single(), 'encounter after review');
    check(encAfter.status === 'partially_verified', 'The case becomes partly verified');
    const procAfter = await must(admin.from('procedure_logs').select('status, verified_participation').eq('resident_id', resident.id).single(), 'procedure after review');
    check(procAfter.status === 'verified' && procAfter.verified_participation === 'assisted', 'Procedure verified at the participation the consultant saw');
    const readAfter = await must(admin.from('diagnostic_interpretations').select('id, status').eq('resident_id', resident.id).single(), 'reading after review');
    const assess = await must(admin.from('consultant_assessments').select('id').eq('subject_id', readAfter.id), 'assessment');
    check(readAfter.status === 'verified' && assess.length === 1, 'Test interpretation verified with an optional assessment');
    await page.goto(`${APP}/`);
    await page.getByText(/Returned: .*Add the chest x-ray reading/).waitFor();
    check(true, 'The resident sees the returned item and the feedback on the dashboard');

    // ── Phase 2: a resident schedules and documents a conference ──────────
    await page.goto(`${APP}/conferences/new`);
    await page.getByRole('heading', { name: 'Schedule conference' }).waitFor();
    await page.getByLabel('Conference type').selectOption({ label: 'Case Conference' });
    await page.getByLabel('Title', { exact: true }).fill('E2E demo case conference: fever and cough');
    await page.getByLabel('Duty').selectOption('moderator');
    await page.getByLabel('Person').selectOption({ label: 'Demo Consultant E2E' });
    await page.getByRole('button', { name: 'Add duty' }).click();
    await page.getByLabel('Duty').selectOption('reactor');
    await page.getByLabel('Person').selectOption('external');
    await page.getByLabel('Name', { exact: true }).fill('Dr. Demo Reactor');
    await page.getByRole('button', { name: 'Add duty' }).click();
    await page.screenshot({ path: `${OUT}/12-schedule-conference-phone.png`, fullPage: true });
    await page.getByRole('button', { name: 'Schedule conference' }).click();
    await page.waitForURL(/\/conferences\/view\/\?id=[0-9a-f-]{36}$/);
    const confUrl = page.url();
    const confId = new URL(confUrl).searchParams.get('id');
    await page.getByLabel('Case presentation title').fill('Fever and cough in a demo adult');
    await page.getByLabel('Primary case diagnosis').fill('Community-acquired pneumonia');
    await page.getByLabel('Key learning points').fill('Demo learning points only.');
    await page.getByRole('button', { name: 'Save documentation' }).click();
    await page.getByText('Saved.').waitFor();
    await page.getByLabel('File', { exact: true }).setInputFiles({ name: 'demo-slides.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% demo file, no patient data\n%%EOF\n') });
    await page.getByLabel(/I confirm this file has no patient names/).check();
    await page.getByRole('button', { name: 'Upload file' }).click();
    await page.getByText('demo-slides.pdf').waitFor();
    await page.getByRole('button', { name: 'I attended' }).click();
    await page.getByText('Reported, awaiting check').waitFor();
    await page.getByRole('button', { name: 'Submit documentation for review' }).click();
    await page.getByText('Submitted for review').first().waitFor();
    await page.screenshot({ path: `${OUT}/13-conference-phone.png`, fullPage: true });
    check((await overflow()) <= 1, 'Conference page fits the phone screen');
    check(true, 'Resident schedules a conference, documents it, uploads a file, reports attendance and submits');

    // Training Officer records attendance and approves
    const office = await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: 'light' });
    const opage = await office.newPage();
    openPages.push(opage);
    await signIn(opage, 'demo.officer.e2e@example.test');
    await opage.goto(`${APP}/validation`);
    await opage.getByRole('link', { name: /E2E demo case conference/ }).click();
    await opage.waitForURL(confUrl);
    const mark = opage.getByRole('group', { name: 'Attendance for Demo Resident E2E' });
    await mark.getByRole('button', { name: 'Present' }).click();
    await opage.getByText('1 present').waitFor();
    await opage.getByRole('button', { name: 'Start review' }).click();
    await opage.getByRole('button', { name: 'Approve conference record' }).click();
    await opage.getByText('Approved', { exact: true }).first().waitFor();
    await opage.screenshot({ path: `${OUT}/14-conference-approved-desktop.png`, fullPage: true });
    const conf = await must(admin.from('conferences').select('status, conference_code').eq('id', confId).single(), 'conference');
    const parts = await must(admin.from('conference_participants').select('name_snapshot').eq('conference_id', confId), 'participants');
    const summary = await must(admin.rpc('resident_conference_summary', { p_resident: resident.id }), 'conference summary');
    check(conf.status === 'approved' && parts.length === 3, `One official record (${conf.conference_code}) with presenter, moderator and reactor as separate duties`);
    check(summary[0].attended === 1 && summary[0].presentations === 1, 'Resident record: one conference attended and one presentation, once approved');

    // Private files (acceptance test 20)
    const attRow = await must(admin.from('conference_attachments').select('storage_path').eq('conference_id', confId).single(), 'attachment');
    const pub = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/conference-files/${attRow.storage_path}`);
    check(pub.status >= 400, `Private file: the public address is refused (${pub.status})`);
    const stranger = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const noLink = await stranger.storage.from('conference-files').createSignedUrl(attRow.storage_path, 60);
    await stranger.auth.signInWithPassword({ email: 'demo.resident2.e2e@example.test', password: PASSWORD });
    const otherLink = await stranger.storage.from('conference-files').createSignedUrl(attRow.storage_path, 60);
    check(!!noLink.error && !!otherLink.error, 'Private file: no link for signed-out visitors or for a resident without a duty in the conference');
    const ownLink = await anonClient.storage.from('conference-files').createSignedUrl(attRow.storage_path, 60);
    const dl = ownLink.data ? await fetch(ownLink.data.signedUrl) : null;
    check(dl?.status === 200 && (await dl.text()).startsWith('%PDF'), 'Private file: the presenter gets a short-lived link that works');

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
