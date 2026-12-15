const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { readFileSync } = require('node:fs');
const { resolve, dirname } = require('node:path');
const functionDir = resolve(process.env.ESCALATION_FUNCTION_DIR || 'dist/functions/ph_dealer_escalation');
const { dispatch } = require(resolve(functionDir, 'node_modules/tvs-ph-escalation'));

const caller = { id: '301', profile: { id: '302' } };
const context = { orgId: '60066505135', authType: 'oauth', method: 'POST', caller };
const settings = {
  mode: 'pilot', operatorIds: [caller.id], auditModule: 'PH_Dealer_Escalations',
  managerTarget: 'Users', sender: 'central@example.test', testDealerIds: ['201', '202'],
  testDealerInbox: 'dealer@example.test', testManagerInbox: 'manager@example.test',
};
const lead = (id, dealerId, overrides = {}) => ({
  id, Assigned_PH_Dealer_Contact: { id: dealerId, name: 'Dealer ' + dealerId },
  Created_Time: '2025-07-24T08:00:00+08:00', Lead_Source: null, Lead_Stage: 'Opportunity',
  PH_Workflow_Stage: 'With Dealer', PH_Workflow_Enabled: true, PH_Latest_Dealer_Outcome: null,
  Next_Action_Due: null, First_Dealer_Update_At: null, PH_First_Contact_SLA_Due: '2025-07-25T08:00:00+08:00',
  PH_Last_Dealer_Follow_up_At: null, PH_Attention_Required: false, PH_Attention_Reason: null,
  PH_Dealer_Email: 'Dealer@example.test', PH_Area_Sales_Manager: { id: '401', name: 'Test ASM' },
  ...overrides,
});

function fake() {
  const rows = [lead('101', '201'), lead('103', '202', {
    PH_Latest_Dealer_Outcome: 'Contacted - Follow-up Needed', Next_Action_Due: '2025-07-27T11:00:00+08:00',
  }), lead('104', '999'), lead('105', '201', { PH_Workflow_Stage: 'Closed' })];
  const writes = [];
  const reads = [];
  const keys = new Map();
  const api = {
    rows, reads, writes, unique: true, uncertain: false, logUnavailable: false,
    managerField: { api_name: 'PH_Area_Sales_Manager', data_type: 'userlookup' },
    managers: new Map([['401', { status: 'active', email: 'manager@example.test' }]]),
    async get(path, config) {
      assert.equal(config.scope, 'user');
      reads.push({ path, config });
      if (path === '/crm/v8/Leads') {
        assert.equal(config.params.cvid, '1234527000030478107');
        assert.ok(!config.params.fields.includes('Full_Name'));
        return { status: 200, data: { data: rows, info: { more_records: false, count: rows.length } } };
      }
      if (path.startsWith('/crm/v8/users/') || path.startsWith('/crm/v8/Contacts/')) {
        const id = path.split('/').pop();
        const recipient = api.managers.get(id);
        if (!recipient) throw { status: 404 };
        return path.includes('/users/') ? { status: 200, data: { users: [{ id, ...recipient }] } } :
          { status: 200, data: { data: [{ id, Email: recipient.email }] } };
      }
      if (path === '/crm/v8/settings/fields') {
        if (config.params.module === 'Leads') return { status: 200, data: { fields: [api.managerField] } };
        return { status: 200, data: { fields: [{ api_name: 'Dispatch_Key', unique: api.unique ? { case_sensitive: false } : null }] } };
      }
      throw Error('Unexpected CRM read ' + path);
    },
    async post(path, payload, config) {
      assert.equal(config.scope, 'system');
      writes.push({ path, payload });
      if (path === '/crm/v8/PH_Dealer_Escalations') {
        const key = payload.data[0].Dispatch_Key;
        if (keys.has(key)) throw { status: 400, details: { code: 'DUPLICATE_DATA', details: { id: keys.get(key), api_name: 'Dispatch_Key' } } };
        const id = String(501 + keys.size);
        keys.set(key, id);
        return success({ id });
      }
      assert.match(path, /^\/crm\/v8\/PH_Dealer_Escalations\/\d+\/actions\/send_mail$/);
      if (api.uncertain) throw Error('Network timeout');
      return success({ message_id: 'message-1' });
    },
    async put(path, payload, config) {
      assert.equal(config.scope, 'system');
      assert.match(path, /^\/crm\/v8\/PH_Dealer_Escalations\/\d+$/);
      writes.push({ path, payload });
      if (api.logUnavailable) throw Error('Audit update unavailable');
      return success({});
    },
  };
  return api;
}
const success = details => ({ data: { data: [{ code: 'SUCCESS', details }] } });
const selection = audience => ({ operation: 'preview', audience, dealerIds: ['201', '202'], includeUpcoming: false });

test('Dealer and manager dispatch resolve recipients again, reserve audit rows, and suppress repeats', async () => {
  const api = fake();
  for (const [audience, address, title] of [
    ['dealer', 'dealer@example.test', 'Dealer Follow-up Request'],
    ['manager', 'manager@example.test', 'Dealer Follow-up Escalation'],
  ]) {
    const request = selection(audience);
    const preview = await dispatch(api, context, settings, request);
    assert.equal(preview.code, 'preview');
    assert.equal(preview.pilot, true);
    assert.deepEqual(preview.recipients.map(item => [item.email, item.leads]), [[address, 2]]);
    const oldWrites = api.writes.length;
    const send = { ...request, operation: 'send', confirmation: preview.confirmation };
    const receipt = await dispatch(api, context, settings, send);
    assert.equal(receipt.results[0].status, 'accepted');
    const [reservation, message, log] = api.writes.slice(oldWrites);
    assert.deepEqual(JSON.parse(reservation.payload.data[0].Lead_Snapshot).map(item => item.id), ['101', '103']);
    assert.equal(reservation.payload.data[0].Requested_By_ID, caller.id);
    assert.deepEqual(reservation.payload.trigger, []);
    assert.equal(message.payload.data[0].to[0].email, address);
    assert.match(message.payload.data[0].content, new RegExp(title));
    assert.match(message.payload.data[0].content, /acknowledge this request/);
    assert.equal(log.payload.data[0].Delivery_State, 'Accepted');
    const duplicate = await dispatch(api, context, settings, send);
    assert.equal(duplicate.results[0].status, 'duplicate');
    assert.equal(duplicate.results[0].reference, receipt.results[0].reference);
  }
  assert.equal(api.writes.filter(item => item.path.endsWith('/actions/send_mail')).length, 2);
  assert.ok(api.reads.some(item => item.path === '/crm/v8/users/401'));
});

test('Manager metadata mismatch blocks routing and Contacts split leads by verified mailbox', async () => {
  const api = fake();
  api.managerField = { api_name: 'PH_Area_Sales_Manager', data_type: 'lookup', lookup: { module: { api_name: 'Contacts' } } };
  const request = selection('manager');
  const wrongTarget = await dispatch(api, context, settings, request);
  assert.equal(wrongTarget.code, 'manager-setup');
  assert.equal(api.reads.some(read => read.path.startsWith('/crm/v8/users/')), false);
  api.rows[1].PH_Area_Sales_Manager = { id: '402', name: 'Second ASM' };
  api.rows.push(lead('106', '201', { PH_Area_Sales_Manager: { id: '403', name: 'Unavailable ASM' } }));
  api.managers.set('402', { email: 'other-manager@example.test' });
  const split = { ...settings, mode: 'enabled', managerTarget: 'Contacts' };
  const preview = await dispatch(api, context, split, request);
  assert.equal(preview.skipped, 1);
  assert.deepEqual(preview.recipients.map(row => [row.email, row.dealers, row.leads, row.pastDue]), [
    ['manager@example.test', ['Dealer 201'], 1, 1], ['other-manager@example.test', ['Dealer 202'], 1, 1],
  ]);
  const receipt = await dispatch(api, context, split, { ...request, operation: 'send', confirmation: preview.confirmation });
  assert.equal(receipt.results.length, 2);
  const messages = api.writes.filter(item => item.path.endsWith('/actions/send_mail'));
  for (const [index, expectedDealer] of ['Dealer 201', 'Dealer 202'].entries()) {
    assert.match(messages[index].payload.data[0].content, new RegExp(expectedDealer));
    assert.ok(!messages[index].payload.data[0].content.includes(index ? 'Dealer 201' : 'Dealer 202'));
  }
});

test('Concurrent confirmation reserves one send and exposes audit update failures', async () => {
  const api = fake();
  api.logUnavailable = true;
  const request = selection('dealer');
  const preview = await dispatch(api, context, settings, request);
  const send = { ...request, operation: 'send', confirmation: preview.confirmation };
  const results = (await Promise.all([dispatch(api, context, settings, send), dispatch(api, context, settings, send)]))
    .map(result => result.results[0]);
  assert.deepEqual(results.map(row => row.status).sort(), ['accepted', 'duplicate']);
  assert.equal(results.find(row => row.status === 'accepted').logPending, true);
  assert.equal(api.writes.filter(item => item.path.endsWith('/actions/send_mail')).length, 1);
});

async function exerciseEntry(entry, audience) {
  const api = fake();
  const runtime = new Module(entry, module);
  runtime.filename = entry;
  runtime.paths = Module._nodeModulePaths(dirname(entry));
  runtime.require = name => name === 'zrc' ? { ZRC: api } : Module.prototype.require.call(runtime, name);
  runtime._compile(readFileSync(entry, 'utf8'), entry);
  const config = { api_name: 'PH_Dealer_Escalation_Settings', value: JSON.stringify(settings) };
  const parameters = {
    user: JSON.stringify(caller), organization: JSON.stringify({ id: context.orgId }), variables: JSON.stringify([config]),
    request: JSON.stringify({ method: 'POST', auth_type: 'oauth', body: JSON.stringify(selection(audience)) }),
  };
  let output;
  const basicIO = { getParameter: key => parameters[key], write: data => { output = JSON.parse(data); } };
  await runtime.exports({}, basicIO);
  assert.equal(output.code, 'preview');
  const inbox = audience === 'dealer' ? settings.testDealerInbox : settings.testManagerInbox;
  assert.equal(output.recipients[0].email, inbox);
  assert.equal(api.writes.length, 0);
  const confirmation = output.confirmation;
  parameters.request = JSON.stringify({ method: 'POST', auth_type: 'oauth', body: JSON.stringify({
    ...selection(audience), operation: 'send', confirmation,
  }) });
  await runtime.exports({}, basicIO);
  assert.equal(output.results[0].status, 'accepted');
  const sent = api.writes.find(item => item.path.endsWith('/actions/send_mail'));
  assert.equal(sent.payload.data[0].to[0].email, inbox);
  parameters.user = JSON.stringify({ id: '999' });
  await runtime.exports({}, basicIO);
  assert.equal(output.code, 'denied');
}

test('The packaged Zoho entry point uses authenticated basicIO context and returns an SDK-compatible response', async () => {
  await exerciseEntry(resolve(functionDir, 'ph_dealer_escalation.js'), 'dealer');
});

test('The editor-ready function needs only Zoho ZRC and handles dealer and manager dispatch', async () => {
  const uploadDir = resolve(process.env.ESCALATION_UPLOAD_DIR || 'dist/functions/upload');
  const script = resolve(uploadDir, 'ph_dealer_escalation.js');
  await exerciseEntry(script, 'dealer');
  await exerciseEntry(script, 'manager');
});

test('Disabled, unauthorized, wrong recipient, changed data and missing unique audit configuration send no mail', async () => {
  const api = fake();
  const request = selection('dealer');
  assert.equal((await dispatch(api, context, {}, request)).code, 'disabled');
  assert.equal((await dispatch(api, { ...context, authType: 'apikey' }, settings, request)).code, 'denied');
  assert.equal((await dispatch(api, { ...context, caller: { id: '999' } }, settings, request)).code, 'denied');
  assert.equal((await dispatch(api, context, settings, { ...request, dealerIds: ['999'] })).code, 'pilot-restriction');
  const preview = await dispatch(api, context, settings, request);
  assert.equal(api.writes.length, 0);
  const send = { ...request, operation: 'send', confirmation: preview.confirmation };
  api.unique = false;
  assert.equal((await dispatch(api, context, settings, send)).code, 'setup');
  api.rows[0].PH_Dealer_Email = 'real@example.test';
  assert.equal((await dispatch(api, context, settings, send)).code, 'pilot-restriction');
  api.rows[0].PH_Dealer_Email = 'dealer@example.test';
  api.rows[0].PH_Workflow_Stage = 'Closed';
  assert.equal((await dispatch(api, context, settings, send)).code, 'changed');
  assert.equal(api.writes.length, 0);
});

test('A send timeout remains unknown in the audit log and a repeat does not send again', async () => {
  const api = fake();
  api.uncertain = true;
  const request = selection('dealer');
  const preview = await dispatch(api, context, settings, request);
  const send = { ...request, operation: 'send', confirmation: preview.confirmation };
  const result = await dispatch(api, context, settings, send);
  assert.equal(result.results[0].status, 'unknown');
  assert.equal(api.writes[2].payload.data[0].Delivery_State, 'Unknown');
  assert.equal((await dispatch(api, context, settings, send)).results[0].status, 'duplicate');
  assert.equal(api.writes.filter(item => item.path.endsWith('/actions/send_mail')).length, 1);
});
