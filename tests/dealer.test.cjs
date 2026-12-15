const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { chromium } = require('playwright-core');
const { createPreviewServer } = require('../server');
const { createStagingArea } = require('../scripts/widgets.cjs');

const load = file => import(pathToFileURL(resolve(__dirname, '../app/js/dealer', file)).href);

async function start(t, options = {}, root) {
  const server = createPreviewServer(root);
  await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : { channel: 'msedge' });
  t.after(() => browser.close());
  return { page: await browser.newPage({ viewport: { width: 360, height: 780 }, ...options }), base: 'http://127.0.0.1:' + server.address().port };
}

test('Dealer counts follow the 1-hour first-contact target and Manila follow-up dates', async () => {
  const { summarizeDealer } = await load('data.js');
  const { demoSnapshot } = await load('mock.js');
  const { metrics, actions, byOutcome } = summarizeDealer(demoSnapshot.leads, demoSnapshot.asOf);
  assert.deepEqual(metrics, { total: 9, open: 6, newToday: 3, notContacted: 2, pastTarget: 1,
    followOverdue: 1, followToday: 1, noNextDate: 1, salesThisMonth: 2 });
  assert.deepEqual(actions.map(action => action.lead.name + ':' + action.kind), [
    'Sample Lead 1:first-late', 'Sample Lead 4:follow-late', 'Sample Lead 2:first-due',
    'Sample Lead 3:follow-today', 'Sample Lead 5:no-next-date', 'Sample Lead 6:upcoming',
  ]);
  assert.equal(byOutcome.reduce((sum, row) => sum + row.count, 0), 9);
  assert.equal(byOutcome[0].label, 'No update yet');
});

test('Without an SLA due time the first-contact target is one hour after creation', async () => {
  const { summarizeDealer } = await load('data.js');
  const asOf = Date.parse('2025-07-28T11:00:00+08:00');
  const base = { id: '1', name: 'A', dealerId: null, workflow: 'With Dealer', stage: null, outcome: null, priority: null,
    nextDue: null, firstUpdate: null, firstDue: null, lastFollowUp: null, modified: null };
  const late = summarizeDealer([{ ...base, created: asOf - 61 * 60000 }], asOf);
  const fresh = summarizeDealer([{ ...base, created: asOf - 59 * 60000 }], asOf);
  assert.equal(late.metrics.pastTarget, 1);
  assert.equal(fresh.metrics.pastTarget, 0);
  assert.equal(fresh.metrics.notContacted, 1);
});

test('Portal reader pages through getAllRecords, reports hidden fields and fails closed on mixed dealers', async () => {
  const { readDealerLeads } = await load('zoho.js');
  const row = (id, dealer) => ({ id, Created_Time: '2025-07-20T09:00:00+08:00', Full_Name: 'Lead ' + id,
    Assigned_PH_Dealer_Contact: { id: dealer, name: 'Dealer' }, PH_Latest_Dealer_Outcome: null, Next_Action_Due: null });
  const calls = [];
  const pages = { 1: { data: [row('11', '900'), row('12', '900')], info: { more_records: true } },
    2: { data: [row('13', '900')], info: { more_records: false } } };
  const snapshot = await readDealerLeads(async options => { calls.push(options); return pages[options.page]; });
  assert.deepEqual(calls.map(call => [call.Entity, call.page, call.per_page]), [['Leads', 1, 200], ['Leads', 2, 200]]);
  assert.equal(snapshot.leads.length, 3);
  assert.ok(snapshot.hiddenFields.includes('PH_First_Contact_SLA_Due'));
  assert.ok(!snapshot.hiddenFields.includes('Next_Action_Due'));

  const empty = await readDealerLeads(async () => ({}));
  assert.equal(empty.leads.length, 0);

  await assert.rejects(readDealerLeads(async () => ({ data: [row('21', '900'), row('22', '901')], info: { more_records: false } })),
    /more than one dealer/);
  await assert.rejects(readDealerLeads(async () => { throw { code: 'NO_PERMISSION' }; }), /NO_PERMISSION/);
});

test('Local dealer preview is phone-sized, labelled as demo, and filters next actions', async t => {
  const staging = createStagingArea();
  t.after(() => staging.dispose());
  const { page, base } = await start(t, { viewport: { width: 320, height: 760 } }, staging.stage('dealer'));
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/app/widget.html');
  await page.getByText('Synthetic data loaded.', { exact: true }).waitFor();
  await page.getByText('DEMO DATA', { exact: true }).waitFor();
  assert.equal(await page.locator('#metrics .metric').count(), 5);
  assert.equal(await page.locator('#action-list .action').count(), 6);
  await page.getByRole('button', { name: 'Overdue' }).click();
  assert.equal(await page.locator('#action-list .action').count(), 2);
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  assert.equal(await page.locator('#action-list .action').count(), 3);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  assert.equal((await page.request.get(base + '/app/js/ui/dashboard.js')).status(), 404);
  assert.equal((await page.request.get(base + '/app/js/data/escalation.js')).status(), 404);
  assert.deepEqual(errors, []);
});

for (const portal of [true, false]) {
  test('Embedded tab ' + (portal ? 'loads a portal user\'s own leads' : 'loads no CRM data for staff users'), async t => {
    const { page, base } = await start(t, { viewport: { width: 375, height: 760 }, isMobile: true, hasTouch: true });
    await page.clock.setFixedTime(new Date('2025-07-28T11:00:00+08:00'));
    const widget = 'https://widget.example.test';
    const sdk = 'https://live.zwidgets.com/js-sdk/1.2/ZohoEmbededAppSDK.min.js';
    const rows = [
      { id: '1234567890123456791', Full_Name: '<Sample> Lead', Created_Time: '2025-07-28T09:00:00+08:00',
        Assigned_PH_Dealer_Contact: { id: '1234567890123456700', name: 'Fixture dealer' }, PH_Latest_Dealer_Outcome: null,
        PH_First_Contact_SLA_Due: '2025-07-28T10:00:00+08:00', Next_Action_Due: null },
    ];
    await page.route('**/*', async route => {
      const url = route.request().url();
      if (url === base + '/host') return route.fulfill({ contentType: 'text/html',
        body: '<iframe title="Dashboard" style="width:100%;height:700px;border:0" src="' + widget + '/dealer.html"></iframe>' });
      if (url === sdk) return route.fulfill({ contentType: 'text/javascript', body: `
        let handler;
        window.ZOHO = { embeddedApp: { on: (event, fn) => { handler = fn; }, init: async () => { setTimeout(() => handler({}), 0); } },
          CRM: { CONFIG: { getCurrentUser: async () => ({ users: [{ full_name: 'Fixture User',
            role: { name: ${JSON.stringify(portal ? 'Portal User' : 'CEO')} }, profile: { name: 'Fixture' } }] }) },
            API: { getAllRecords: async options => { window.reads = (window.reads || 0) + 1;
              return { data: ${JSON.stringify(rows)}, info: { more_records: false } }; } },
            UI: { Record: { open: async input => { window.opened = input; return true; } } } } };` });
      if (url.startsWith(widget + '/')) return route.fulfill({ response: await page.request.get(base + '/app' + url.slice(widget.length)) });
      return route.abort();
    });
    await page.goto(base + '/host');
    const frame = page.frameLocator('iframe');
    if (portal) {
      await frame.getByText('Your leads are up to date.').waitFor();
      await frame.getByText('LIVE · READ ONLY').waitFor();
      await frame.getByText('<Sample> Lead').waitFor();
      await frame.getByText('First contact is past the 1-hour target').waitFor();
      await frame.getByRole('button', { name: 'Open' }).click();
      assert.deepEqual(await page.frames()[1].evaluate(() => window.opened), { Entity: 'Leads', RecordID: '1234567890123456791' });
    } else {
      await frame.getByText('This tab is for dealer portal users').waitFor();
      assert.equal(await page.frames()[1].evaluate(() => window.reads ?? 0), 0);
      await frame.getByRole('button', { name: 'Show sample data' }).click();
      await frame.getByText('DEMO DATA').waitFor();
    }
  });
}
