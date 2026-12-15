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

const window = async mode => {
  const { executiveWindow } = await import(pathToFileURL(resolve(__dirname, '../app/js/data/executive.js')).href);
  const { demoSnapshot } = await load('mock.js');
  return executiveWindow(demoSnapshot.asOf, mode, '', '', demoSnapshot.leads);
};

test('Dealer performance uses Executive periods, the first-contact target and Central CRM verified sales', async () => {
  const { summarizePerformance } = await load('data.js');
  const { demoSnapshot } = await load('mock.js');
  const { leads, asOf } = demoSnapshot;
  const month = summarizePerformance(leads, asOf, await window('this-month'));
  // Lead 2 is not due yet and lead 8 is still in Central Review, so neither counts as due.
  assert.deepEqual(month.current, { received: 12, due: 10, onTime: 7, medianMinutes: 35, contacted: 9, sold: 2, lost: 2, awaitingCheck: 1 });
  assert.deepEqual(month.previous, { received: 3, due: 3, onTime: 2, medianMinutes: 55, contacted: 3, sold: 1, lost: 1, awaitingCheck: 0 });
  assert.deepEqual(month.sources, [{ source: 'Demo website', received: 9, sold: 1 }, { source: 'Demo social', received: 3, sold: 1 }]);
  const week = summarizePerformance(leads, asOf, await window('7'));
  assert.equal(week.current.received, 8);
  assert.equal(week.previous.received, 1);
  assert.deepEqual([week.executive.totals.followUps, week.executive.totals.overdueFollowUps, week.executive.totals.missingNextAction], [3, 1, 1]);
  const all = summarizePerformance(leads, asOf, await window('all'));
  assert.equal(all.previous, null);
  assert.deepEqual([all.current.received, all.current.sold, all.current.medianMinutes], [15, 3, 43]);
});

test('Without an SLA due time the first-contact target is one hour after creation', async () => {
  const { summarizePerformance } = await load('data.js');
  const asOf = Date.parse('2025-07-28T11:00:00+08:00');
  const base = { id: '1', name: 'A', dealer: { id: '9', name: 'D' }, workflow: 'With Dealer', stage: 'Prospect', outcome: null,
    priority: 'Warm', enabled: true, nextDue: null, firstUpdate: null, firstDue: null, lastFollowUp: null, attention: false,
    reason: null, source: null };
  const span = { start: asOf - 86_400_000, end: asOf };
  assert.equal(summarizePerformance([{ ...base, created: asOf - 61 * 60000 }], asOf, span).current.due, 1);
  assert.equal(summarizePerformance([{ ...base, created: asOf - 59 * 60000 }], asOf, span).current.due, 0);
  const created = asOf - 3 * 3_600_000;
  const late = summarizePerformance([{ ...base, created, firstUpdate: created + 61 * 60000 }], asOf, span).current;
  assert.deepEqual([late.due, late.onTime, late.medianMinutes], [1, 0, 61]);
});

test('Customers are the dealer\'s Sold leads, newest first, and the queue uses the Handoff Board lanes', async () => {
  const { customers } = await load('data.js');
  const { demoSnapshot } = await load('mock.js');
  assert.deepEqual(customers(demoSnapshot.leads).map(lead => lead.name), ['Sample Lead 9', 'Sample Lead 11', 'Sample Lead 13']);
  const { summarize } = await import(pathToFileURL(resolve(__dirname, '../app/js/data/dashboard.js')).href);
  const { policy } = await load('data.js');
  const queue = summarize(demoSnapshot.leads, policy, demoSnapshot.asOf, 1).queue;
  const lanes = desk => queue.filter(row => row.desk === desk).map(row => row.lead.name.replace('Sample Lead ', '')).sort();
  assert.deepEqual(lanes('intake'), ['8']);
  assert.deepEqual(lanes('contact'), ['1', '2', '3', '4', '5'].sort());
  assert.deepEqual(lanes('verification'), ['7']);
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

test('Staff view reads one dealer with a COQL filter on that dealer and rejects any other dealer\'s lead', async () => {
  const { readDealerOptions, readLeadsForDealer } = await load('zoho.js');
  const row = (id, dealer, name = 'Dealer ' + dealer) => ({ id, Created_Time: '2025-07-20T09:00:00+08:00', Full_Name: 'Lead ' + id,
    Assigned_PH_Dealer_Contact: { id: dealer }, 'Assigned_PH_Dealer_Contact.Full_Name': name });
  const queries = [];
  const options = await readDealerOptions(async ({ select_query }) => {
    queries.push(select_query);
    return select_query.endsWith('offset 0') ? { data: [row('1', '901', 'B dealer'), row('2', '900', 'A dealer'), row('3', '901', 'B dealer')], info: { more_records: true } }
      : { data: [row('4', '900', 'A dealer')], info: { more_records: false } };
  });
  assert.deepEqual(options, [{ id: '900', name: 'A dealer', leads: 2 }, { id: '901', name: 'B dealer', leads: 2 }]);
  assert.equal(queries.length, 2);
  assert.match(queries[0], /^select Assigned_PH_Dealer_Contact, Assigned_PH_Dealer_Contact\.Full_Name from Leads where Assigned_PH_Dealer_Contact is not null order by id limit 200 offset 0$/);
  assert.match(queries[1], /limit 200 offset 200$/);
  const snapshot = await readLeadsForDealer(async ({ select_query }) => {
    assert.match(select_query, /from Leads where Assigned_PH_Dealer_Contact = '900' order by id limit 200 offset 0$/);
    return { data: [row('11', '900', 'A dealer'), { ...row('12', '900', 'A dealer'), PH_First_Contact_SLA_Due: '1793797320000' }], info: { more_records: false } };
  }, '900');
  assert.equal(snapshot.leads[1].firstDue, 1793797320000);
  const { decodeDealerLead } = await load('zoho.js');
  assert.equal(decodeDealerLead({ ...row('14', '900'), Full_Name: 'Ana Ana', First_Name: 'Ana', Last_Name: 'Cruz' }).name, 'Ana Cruz');
  assert.deepEqual(snapshot.leads.map(lead => [lead.id, lead.dealer.id, lead.dealer.name]), [['11', '900', 'A dealer'], ['12', '900', 'A dealer']]);
  await assert.rejects(readLeadsForDealer(async () => ({ data: [row('11', '900'), row('13', '901')], info: { more_records: false } }), '900'),
    /another dealer/);
  await assert.rejects(readLeadsForDealer(async () => ({}), "900' or id is not null"), /valid dealer/);
});

test('Local dealer preview is phone-sized, labelled as demo, and filters like the Executive and Handoff boards', async t => {
  const staging = createStagingArea();
  t.after(() => staging.dispose());
  const { page, base } = await start(t, { viewport: { width: 320, height: 760 } }, staging.stage('dealer'));
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/app/widget.html');
  await page.getByText('Synthetic data loaded.', { exact: true }).waitFor();
  await page.getByText('DEMO DATA', { exact: true }).waitFor();
  assert.equal(await page.locator('#kpis .kpi').count(), 5);
  const kpi = name => page.locator('#kpis .kpi').filter({ has: page.locator('dt').getByText(name, { exact: true }) }).locator('strong').textContent();
  assert.equal(await kpi('Leads received'), '8');
  assert.equal(await kpi('First contact within target'), '67%');
  await page.locator('#period').selectOption('this-month');
  assert.equal(await kpi('Leads received'), '12');
  assert.equal(await kpi('First contact within target'), '70%');
  assert.equal(await kpi('Sold'), '2');
  await page.locator('#period').selectOption('range');
  await page.locator('#start').fill('2025-07-29');
  await page.locator('#start').dispatchEvent('change');
  await page.locator('#date-error').waitFor();
  await page.locator('#period').selectOption('all');
  assert.equal(await kpi('Leads received'), '15');
  assert.equal(await page.locator('#lanes > section').count(), 3);
  assert.equal(await page.locator('#match-count').textContent(), '7 matching leads');
  await page.getByRole('button', { name: 'Critical only' }).click();
  assert.equal(await page.locator('#match-count').textContent(), '3 matching leads');
  await page.getByRole('button', { name: 'Critical only' }).click();
  await page.locator('#source').selectOption({ label: 'Demo social' });
  assert.equal(await kpi('Leads received'), '4');
  assert.equal(await page.locator('#customer-list li').count(), 1);
  await page.locator('#source').selectOption('');
  assert.equal(await page.locator('#customer-list li').count(), 3);
  await page.locator('#customer-list button[data-record]').first().click();
  await page.locator('#detail-title', { hasText: 'Sample Lead 9' }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  assert.equal((await page.request.get(base + '/app/js/ui/dashboard.js')).status(), 404);
  assert.equal((await page.request.get(base + '/app/js/data/escalation.js')).status(), 404);
  assert.equal((await page.request.get(base + '/app/js/data/dealer-follow-up.js')).status(), 404);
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
        PH_First_Contact_SLA_Due: '2025-07-28T10:00:00+08:00', Next_Action_Due: null, PH_Workflow_Stage: 'With Dealer' },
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
              return { data: ${JSON.stringify(rows)}, info: { more_records: false } }; },
              coql: async ({ select_query }) => { (window.queries ||= []).push(select_query);
                const rows = ${JSON.stringify(rows)}.map(row => ({ ...row,
                  Assigned_PH_Dealer_Contact: { id: row.Assigned_PH_Dealer_Contact.id },
                  'Assigned_PH_Dealer_Contact.Full_Name': row.Assigned_PH_Dealer_Contact.name }));
                return { data: rows, info: { more_records: false } }; } },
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
      await frame.getByText('First update overdue').waitFor();
      await frame.getByRole('button', { name: 'Review <Sample> Lead' }).first().click();
      await frame.getByRole('button', { name: 'Open lead' }).click();
      assert.deepEqual(await page.frames()[1].evaluate(() => window.opened), { Entity: 'Leads', RecordID: '1234567890123456791' });
    } else {
      await frame.getByText('Staff view: choose a dealer').waitFor();
      await frame.locator('#dealer-pick').selectOption({ label: 'Fixture dealer (1 lead)' });
      await frame.getByText("Showing Fixture dealer's dashboard, exactly as they see it.").waitFor();
      await frame.getByText('<Sample> Lead').first().waitFor();
      assert.equal(await page.frames()[1].evaluate(() => window.reads ?? 0), 0);
      const queries = await page.frames()[1].evaluate(() => window.queries);
      assert.match(queries[1], /where Assigned_PH_Dealer_Contact = '1234567890123456700' order by id limit 200 offset 0$/);
      assert.equal(await frame.getByText('DEMO DATA').count(), 0);
    }
  });
}
