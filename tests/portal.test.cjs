const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { chromium } = require('playwright-core');
const { createPreviewServer } = require('../server');
const { createStagingArea } = require('../scripts/widgets.cjs');

const load = file => import(pathToFileURL(resolve(__dirname, '../app/js/portal', file)).href);
const now = Date.parse('2026-12-22T10:28:00+08:00');
const at = value => Date.parse('2026-' + value + ':00+08:00');
const base = { id: '1', name: 'A Sample', created: at('12-22T10:00'), dealer: { id: '9', name: 'D' }, workflow: 'With Dealer', stage: 'Prospect',
  outcome: null, priority: 'Warm', enabled: true, nextDue: null, firstUpdate: null, firstDue: null, lastFollowUp: null, attention: false,
  reason: null, source: null };
const contacted = { firstUpdate: at('12-20T10:00'), lastFollowUp: at('12-20T10:00'), stage: 'Sales follow-up' };
const empty = { outcome: 'interested', day: '2026-12-23', unit: '', reason: '', note: '' };
const labels = ['No Answer', 'Contacted - Interested', 'Contacted - Follow-up Needed', 'Not Interested', 'Invalid Contact', 'Assistance Needed', 'Sale Reported'];
// Zoho's own metadata: the internal value of "Follow-up Needed" is a different outcome.
const fields = { fields: [{ api_name: 'Follow_up_Outcome', pick_list_values: labels.map(label =>
  ({ display_value: label, actual_value: label === 'Contacted - Follow-up Needed' ? 'Contacted - Not Interested' : label })) }] };

async function start(t, options, root) {
  const server = createPreviewServer(root);
  await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : { channel: 'msedge' });
  t.after(() => browser.close());
  return { page: await browser.newPage(options), base: 'http://127.0.0.1:' + server.address().port };
}

test('Customers are sorted into the four lists, and the next step decides the wording', async () => {
  const { customers } = await load('model.js');
  const one = (overrides, calls = []) => customers([{ ...base, ...overrides }], calls, now)[0];
  const fresh = one({});
  assert.deepEqual([fresh.list, fresh.tone, fresh.when, fresh.status], ['call', 'new', '32 min left', 'Call within 32 minutes']);
  assert.ok(Math.abs(fresh.used - 28 / 60) < 1e-9);
  const late = one({ created: at('12-22T09:05') });
  assert.deepEqual([late.list, late.tone, late.when, late.used], ['call', 'late', '23 min late', 1]);
  assert.equal(one({ ...contacted, outcome: 'Contacted - Interested', nextDue: at('12-21T10:00') }).status, 'Follow-up was due yesterday');
  assert.deepEqual((({ list, when }) => [list, when])(one({ ...contacted, outcome: 'Contacted - Follow-up Needed', nextDue: at('12-22T14:00') })), ['call', '2:00 PM']);
  assert.equal(one({ ...contacted, outcome: 'Contacted - Interested' }).when, 'No date yet');
  assert.equal(one({ ...contacted, outcome: 'Contacted - Interested', nextDue: at('12-24T10:00') }).list, 'follow');
  // The next step is with TVS, so the dealer is not told to call again.
  for (const reason of ['Invalid Contact', 'Assistance Needed']) {
    assert.equal(one({ ...contacted, outcome: reason, attention: true, reason }).list, 'follow');
  }
  assert.deepEqual((({ list, badge }) => [list, badge])(one({ ...contacted, outcome: 'Not Interested' })), ['lost', 'Checking']);
  assert.deepEqual((({ list, badge }) => [list, badge])(one({ ...contacted, outcome: 'Sale Reported', attention: true, reason: 'Sale Verification' })), ['bought', 'Checking']);
  assert.deepEqual((({ list, badge }) => [list, badge])(one({ ...contacted, outcome: 'Sale Reported', stage: 'Sold', workflow: 'Closed' })), ['bought', 'Confirmed']);
  const call = (id, time) => ({ id, leadId: '1', created: at(time), outcome: 'No Answer', remarks: null, next: null });
  const due = { ...contacted, outcome: 'No Answer', nextDue: at('12-22T10:00') };
  assert.equal(one(due, [call('1', '12-21T10:00')]).list, 'call');
  assert.equal(one(due, [call('1', '12-21T10:00'), call('2', '12-22T10:10')]).list, 'follow');
});

test('Dates, reasons and remarks follow the lead rules', async () => {
  const { draftProblem, nextWorkingDay, remarksOf, callCalendar } = await load('model.js');
  assert.equal(nextWorkingDay('2026-12-22'), '2026-12-23');
  assert.equal(nextWorkingDay('2026-12-26'), '2026-12-28');
  const problem = overrides => draftProblem({ ...empty, ...overrides }, '2026-12-22');
  assert.equal(problem({}), null);
  assert.equal(problem({ day: null }), 'Choose a date.');
  assert.equal(problem({ day: '2026-12-22' }), 'Choose a date after today.');
  assert.match(problem({ outcome: 'bought', day: null }), /which unit/);
  assert.match(problem({ outcome: 'no', day: null }), /what they said/);
  assert.match(problem({ outcome: 'no', day: null, reason: 'Other' }), /what they said/);
  assert.match(problem({ outcome: 'assist', day: null }), /what you need/);
  assert.equal(problem({ outcome: 'invalid', day: null }), null);
  assert.equal(remarksOf({ ...empty, outcome: 'no', reason: 'Price too high', note: ' Compared two shops ' }), 'Reason: Price too high. Compared two shops');
  assert.equal(remarksOf({ ...empty, outcome: 'bought', unit: 'Raider 125' }), 'Unit bought: Raider 125');
  assert.equal(remarksOf(empty), null);
  const calendar = callCalendar([{ id: '1', leadId: '1', created: at('12-22T00:10'), outcome: null, remarks: null, next: null }], now);
  assert.deepEqual([calendar.blanks, calendar.days.length, calendar.total, calendar.days[21].count, calendar.days[21].state], [1, 31, 1, 1, 'today']);
});

test('Saving sends the outcome as Zoho displays it, never the internal value', async () => {
  const { saveFollowUp } = await load('zoho.js');
  const { outcomes } = await load('model.js');
  assert.deepEqual(outcomes.map(item => item.crm).sort(), [...labels].sort());
  const sent = [];
  const api = { insertRecord: async input => { sent.push(input); return { data: [{ code: 'SUCCESS', details: { id: '77' } }] }; } };
  const draft = { ...empty, outcome: 'later', note: 'Call after lunch' };
  assert.equal(await saveFollowUp(api, async () => fields, '11', '9', draft), '77');
  assert.deepEqual(sent, [{ Entity: 'PH_Dealer_Follow_ups', Trigger: ['workflow'], APIData: { Related_Lead: { id: '11' }, Dealer_Contact: { id: '9' },
    Follow_up_Outcome: 'Contacted - Follow-up Needed', Next_Follow_up_At: '2026-12-23T10:00:00+08:00', Remarks: 'Call after lunch' } }]);
  await saveFollowUp(api, async () => fields, '11', '9', { ...empty, outcome: 'invalid' });
  assert.equal('Next_Follow_up_At' in sent[1].APIData, false);
});

test('A save that fails says whether anything was stored', async () => {
  const { saveFollowUp, NotSavedError, UnsureError } = await load('zoho.js');
  let inserts = 0;
  const run = (reply, meta = async () => fields, timeout) => saveFollowUp({ insertRecord: async () => { inserts++; return reply(); } }, meta, '11', '9', empty, timeout);
  await assert.rejects(run(() => ({})), UnsureError);
  await assert.rejects(run(() => { throw new Error('network'); }), UnsureError);
  await assert.rejects(run(() => new Promise(() => {}), undefined, 10), UnsureError);
  await assert.rejects(run(() => ({ data: [{ code: 'MANDATORY_NOT_FOUND' }] })), error => error instanceof NotSavedError && /MANDATORY_NOT_FOUND/.test(error.message));
  await assert.rejects(run(() => { throw { code: 'NO_PERMISSION' }; }), NotSavedError);
  inserts = 0;
  // A renamed answer or no connection stops before anything is sent.
  await assert.rejects(run(() => ({}), async () => ({ fields: [] })), /no longer lists/);
  await assert.rejects(run(() => ({}), async () => { throw new Error('offline'); }), NotSavedError);
  assert.equal(inserts, 0);
});

for (const width of [320, 390]) {
  test('Phone preview at ' + width + ' px: log a call from start to finish', async t => {
    const staging = createStagingArea();
    t.after(() => staging.dispose());
    const { page, base: url } = await start(t, { viewport: { width, height: 780 } }, staging.stage('portal'));
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url + '/app/widget.html');
    await page.getByRole('heading', { name: '5 customers need you today' }).waitFor();
    await page.getByText('Sample data', { exact: true }).waitFor();
    const fits = async () => assert.ok(await page.evaluate(() => [...document.querySelectorAll('#app, #screen, #bar')].every(node => node.scrollWidth <= node.clientWidth)));
    await fits();
    await page.getByRole('button', { name: 'Log the call' }).click();
    await fits();
    await page.getByRole('button', { name: /^Call back later/ }).click();
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('alert').getByText('Choose a date.').waitFor();
    await page.getByLabel(/Anything to remember/).fill('Prefers mornings');
    await page.getByRole('button', { name: /^Tomorrow/ }).click();
    assert.equal(await page.getByLabel(/Anything to remember/).inputValue(), 'Prefers mornings');
    await fits();
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('heading', { name: 'Saved' }).waitFor();
    await fits();
    await page.getByRole('button', { name: 'Back to today' }).click();
    await page.getByRole('heading', { name: '4 customers need you today' }).waitFor();
    await page.getByText('3 of 7').waitFor();
    await page.getByRole('button', { name: 'Customers', exact: true }).click();
    await page.getByRole('button', { name: /Following up/ }).click();
    await fits();
    await page.getByRole('button', { name: /C\. Cruz/ }).click();
    await page.getByText(/Prefers mornings/).waitFor();
    await fits();
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByLabel('Search customers').fill('reyes');
    await page.getByText('1 customer found').waitFor();
    await page.getByRole('button', { name: 'Help', exact: true }).click();
    await page.getByRole('heading', { name: 'Coming soon' }).waitFor();
    await page.getByRole('button', { name: 'Results' }).click();
    await page.getByRole('heading', { name: '2 customers bought a unit' }).waitFor();
    await fits();
    assert.deepEqual(errors, []);
    for (const file of ['js/dealer/main.js', 'js/ui/dashboard.js', 'js/data/escalation.js']) assert.equal((await page.request.get(url + '/app/' + file)).status(), 404);
  });
}

for (const portal of [true, false]) {
  test('Inside Zoho, ' + (portal ? 'a dealer saves one follow-up even when Save is pressed twice' : 'staff can look at one dealer but cannot save'), async t => {
    const { page, base: url } = await start(t, { viewport: { width: 1200, height: 800 } });
    const widget = 'https://widget.example.test';
    const rows = [{ id: '1234567890123456791', First_Name: null, Last_Name: '<Sample> Lead', Created_Time: new Date(Date.now() - 1_200_000).toISOString(),
      Assigned_PH_Dealer_Contact: { id: '1234567890123456700', name: 'Fixture dealer' }, PH_Latest_Dealer_Outcome: null, PH_Workflow_Stage: 'With Dealer',
      PH_First_Contact_SLA_Due: null, Next_Action_Due: null, Phone: '0900 000 0001', Your_Message: 'Is <b>red</b> available?' }];
    await page.route('**/*', async route => {
      const target = route.request().url();
      if (target === url + '/host') return route.fulfill({ contentType: 'text/html', body: '<iframe style="width:1180px;height:760px;border:0" src="' + widget + '/portal.html"></iframe>' });
      if (target.endsWith('ZohoEmbededAppSDK.min.js')) return route.fulfill({ contentType: 'text/javascript', body: `
        let handler; window.inserts = []; const rows = ${JSON.stringify(rows)};
        window.ZOHO = { embeddedApp: { on: (event, fn) => { handler = fn; }, init: async () => { setTimeout(() => handler({}), 0); } }, CRM: {
          CONFIG: { getCurrentUser: async () => ({ users: [{ full_name: 'Fixture', role: { name: ${JSON.stringify(portal ? 'Portal User' : 'CEO')} } }] }) },
          META: { getFields: async () => (${JSON.stringify(fields)}) },
          API: { getAllRecords: async ({ Entity }) => ({ data: Entity === 'Leads' ? rows : [], info: { more_records: false } }),
            insertRecord: async input => { window.inserts.push(input); await new Promise(done => setTimeout(done, 200)); return { data: [{ code: 'SUCCESS', details: { id: '5' } }] }; },
            coql: async ({ select_query }) => ({ data: select_query.includes('from Leads') ? rows.map(row => ({ ...row, 'Assigned_PH_Dealer_Contact.Full_Name': 'Fixture dealer' })) : [], info: { more_records: false } }) } } };` });
      if (target.startsWith(widget + '/')) return route.fulfill({ response: await page.request.get(url + '/app' + target.slice(widget.length)) });
      return route.abort();
    });
    await page.goto(url + '/host');
    const frame = page.frameLocator('iframe');
    const inserts = () => page.frames()[1].evaluate(() => window.inserts);
    if (!portal) {
      await frame.getByRole('heading', { name: 'Staff view' }).waitFor();
      await frame.getByLabel('Dealer').selectOption({ label: 'Fixture dealer (1)' });
      await frame.getByText('Staff view. Only the dealer can log calls.').waitFor();
      assert.equal(await frame.getByRole('button', { name: 'Save' }).count(), 0);
      assert.deepEqual(await inserts(), []);
      return;
    }
    await frame.getByRole('heading', { name: '<Sample> Lead' }).waitFor();
    await frame.getByText('Is <b>red</b> available?').waitFor();
    await frame.getByRole('button', { name: /^Interested/ }).click();
    await frame.getByRole('button', { name: /^Tomorrow/ }).click();
    await frame.getByRole('button', { name: 'Save' }).dblclick();
    await frame.getByText('We’ll remind you on').first().waitFor();
    const sent = await inserts();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].APIData.Follow_up_Outcome, 'Contacted - Interested');
    await frame.getByRole('heading', { name: 'You’re all caught up' }).waitFor();
    assert.equal(await frame.getByText('Sample data').count(), 0);
  });
}
