const { createHash } = require('crypto');
const { createZohoAdapter } = require('./lib/data/zoho.js');
const { countDeadlines, planDealerFollowUps } = require('./lib/data/dealer-follow-up.js');
const { renderDealerFollowUpEmail } = require('./lib/data/dealer-follow-up-email.js');
const { manilaDay } = require('./lib/data/manila.js');
const { liveSettings } = require('./lib/live-settings.js');

const orgId = '60066505135';
const crmId = value => typeof value === 'string' && /^[1-9]\d{0,24}$/.test(value);
const validEmail = value => typeof value === 'string' && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(value.trim());
const emailKey = value => validEmail(value) ? value.trim().toLowerCase() : '';
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const rejected = (code, message) => ({ code, message });
const userScope = { scope: 'user' };
const auditScope = { scope: 'system' };
const auditModule = 'PH_Dealer_Escalations';

async function managerFor(crm, target, lookup) {
  try {
    if (target === 'Users') {
      const response = await crm.get('/crm/v8/users/' + lookup.id, userScope);
      const user = response.status === 200 && response.data.users && response.data.users[0];
      return user && user.id === lookup.id && user.status === 'active' ? emailKey(user.email) : '';
    }
    const response = await crm.get('/crm/v8/Contacts/' + lookup.id, { ...userScope, params: { fields: 'Email' } });
    const contact = response.status === 200 && response.data.data && response.data.data[0];
    return contact && contact.id === lookup.id ? emailKey(contact.Email) : '';
  } catch (error) {
    const status = error && (error.status || (error.response && error.response.status));
    if (status === 403 || status === 404) return '';
    throw error;
  }
}

async function recipients(crm, settings, request, snapshot) {
  const selected = new Set(request.dealerIds);
  const result = new Map();
  const managers = new Map();
  let skipped = 0;
  const selectedLeads = snapshot.leads.filter(lead => lead.dealer && selected.has(lead.dealer.id));
  for (const { dealer, items } of planDealerFollowUps({ ...snapshot, leads: selectedLeads })) {
    const work = request.includeUpcoming ? items : items.filter(item => item.timing !== 'upcoming');
    if (request.audience === 'dealer') {
      const addresses = new Set(work.map(item => emailKey(item.lead.dealerEmail)));
      if (addresses.size !== 1 || addresses.has('')) {
        skipped += work.length;
        continue;
      }
      const email = Array.from(addresses)[0];
      const group = result.get(email) || { email, names: new Set(), items: [] };
      group.names.add(dealer.name);
      group.items.push(...work);
      result.set(email, group);
      continue;
    }
    for (const item of work) {
      const lookup = item.lead.areaSalesManager;
      if (!lookup || !crmId(lookup.id)) {
        skipped++;
        continue;
      }
      if (!managers.has(lookup.id)) managers.set(lookup.id, await managerFor(crm, settings.managerTarget, lookup));
      const email = managers.get(lookup.id);
      if (!email) {
        skipped++;
        continue;
      }
      const group = result.get(email) || { email, name: lookup.name, names: new Set(), items: [] };
      group.names.add(dealer.name);
      group.items.push(item);
      result.set(email, group);
    }
  }
  const groups = Array.from(result.values(), ({ email, name, names, items }) => {
    const dealers = Array.from(names).sort();
    items.sort((a, b) => a.lead.id.localeCompare(b.lead.id));
    return { email, name: name || dealers.join(' / '), dealers, items };
  }).sort((a, b) => a.email.localeCompare(b.email));
  return { skipped, groups };
}

function apiResult(response) {
  if (!response || !response.data) return null;
  return Array.isArray(response.data.data) ? response.data.data[0] : response.data;
}

function apiErrorResult(error) {
  if (!error) return null;
  return apiResult(error.response) || apiResult(error) ||
    apiResult({ data: error.detail || error.details }) || (error.code ? error : null);
}

function auditPayload(group) {
  return group.items.map(({ lead, action, timing, deadline }) => ({
    id: lead.id, dealerId: lead.dealer.id, action, timing, deadline,
    firstUpdate: lead.firstUpdate, lastFollowUp: lead.lastFollowUp, outcome: lead.outcome,
    managerId: lead.areaSalesManager ? lead.areaSalesManager.id : null,
  }));
}

async function getField(crm, moduleName, apiName) {
  const response = await crm.get('/crm/v8/settings/fields', { ...userScope, params: { module: moduleName } });
  return response.status === 200 && response.data && Array.isArray(response.data.fields)
    ? response.data.fields.find(field => field.api_name === apiName) : undefined;
}

function lookupTarget(field) {
  if (!field) return undefined;
  if (field.data_type === 'userlookup') return 'Users';
  if (field.data_type === 'lookup' && field.lookup && field.lookup.module) return field.lookup.module.api_name;
}

async function deliver(crm, settings, caller, audience, group, today) {
  const path = '/crm/v8/' + auditModule;
  const summary = { name: group.name, leads: group.items.length };
  const dispatchKey = hash([orgId, today, audience, group.email]);
  const auditRow = {
    Name: 'PH ' + audience + ' ' + today + ' ' + dispatchKey.slice(0, 12),
    Email: group.email, Dispatch_Key: dispatchKey, Request_Type: audience,
    Delivery_State: 'Pending', Lead_Count: group.items.length, Requested_By_ID: caller.id,
    Lead_Snapshot: JSON.stringify(auditPayload(group)),
  };
  let created;
  try {
    created = apiResult(await crm.post(path, { data: [auditRow], trigger: [] }, auditScope));
  } catch (error) {
    created = apiErrorResult(error);
  }
  const id = created && created.details && created.details.id;
  if (created && created.code === 'DUPLICATE_DATA') {
    const field = created.details && created.details.api_name;
    if (!field || field === 'Dispatch_Key' || field === 'Name') {
      return { ...summary, status: 'duplicate', ...(crmId(id) ? { reference: id } : {}) };
    }
  }
  if (!created || created.code !== 'SUCCESS' || !crmId(id)) return { ...summary, status: 'log-unavailable' };

  const subject = (audience === 'manager' ? 'TVS PH | Dealer follow-up escalation' : 'TVS PH | Dealer follow-up request') +
    ' | Ref ' + id;
  let sendResult;
  try {
    const content = renderDealerFollowUpEmail({ dealer: { id, name: group.name }, items: group.items },
      audience, id, audience === 'manager' ? group.dealers : []);
    sendResult = apiResult(await crm.post(path + '/' + id + '/actions/send_mail', { data: [{
      from: { email: settings.sender }, to: [{ email: group.email }], org_email: true,
      reply_to: { email: settings.replyTo || settings.sender }, subject, content, mail_format: 'html',
    }] }, auditScope));
  } catch (error) {
    sendResult = apiErrorResult(error);
  }
  const messageId = sendResult && sendResult.details && sendResult.details.message_id;
  const accepted = sendResult && sendResult.code === 'SUCCESS' && typeof messageId === 'string' && messageId;
  const explicitlyRejected = sendResult && sendResult.status === 'error' && typeof sendResult.code === 'string' &&
    ['INVALID_DATA', 'MANDATORY_NOT_FOUND', 'LIMIT_EXCEEDED', 'NO_PERMISSION', 'NOT_ALLOWED',
      'OAUTH_SCOPE_MISMATCH', 'AUTHORIZATION_FAILED'].includes(sendResult.code);
  const status = accepted ? 'accepted' : explicitlyRejected ? 'rejected' : 'unknown';
  try {
    const updated = apiResult(await crm.put(path + '/' + id, { data: [{
      Delivery_State: accepted ? 'Accepted' : explicitlyRejected ? 'Rejected' : 'Unknown',
      ...(accepted ? { Message_ID: messageId } : {}),
    }], trigger: [] }, auditScope));
    if (!updated || updated.code !== 'SUCCESS') return { ...summary, reference: id, status, logPending: true };
  } catch (error) {
    return { ...summary, reference: id, status, logPending: true };
  }
  return { ...summary, reference: id, status };
}

async function dispatch(crm, context, settings, request) {
  if (context.orgId !== orgId || context.authType !== 'oauth' || context.method !== 'POST' ||
    !context.caller || !crmId(context.caller.id)) return rejected('denied', 'This request is outside the approved Zoho environment.');
  if (!settings || !['pilot', 'enabled'].includes(settings.mode)) return rejected('disabled', 'Sending is off in Zoho.');
  const profiles = Array.isArray(settings.profileIds) ? settings.profileIds : [];
  const operators = Array.isArray(settings.operatorIds) ? settings.operatorIds : [];
  const profile = context.caller.profile && context.caller.profile.id;
  if (!operators.includes(context.caller.id) && !profiles.includes(profile)) return rejected('denied', 'You are not approved to send from Daily Operations.');
  if (!request || !['preview', 'send'].includes(request.operation) || !['dealer', 'manager'].includes(request.audience) ||
    typeof request.includeUpcoming !== 'boolean' || !Array.isArray(request.dealerIds) || !request.dealerIds.length ||
    request.dealerIds.length > 20 || !request.dealerIds.every(crmId)) return rejected('invalid', 'Select 1 to 20 dealer contacts.');
  if (request.audience === 'manager' && !['Users', 'Contacts'].includes(settings.managerTarget))
    return rejected('manager-setup', 'Confirm which CRM module the Area Sales Manager lookup points to.');
  if (settings.mode === 'pilot' && (!Array.isArray(settings.testDealerIds) ||
    !request.dealerIds.every(id => settings.testDealerIds.includes(id)))) {
    return rejected('pilot-restriction', 'Select only the configured test dealer during the pilot.');
  }
  if (!validEmail(settings.sender) || (settings.replyTo && !validEmail(settings.replyTo)) ||
    settings.auditModule !== auditModule)
    return rejected('setup', 'Configure the verified sender and the PH request log in Zoho.');
  if (request.audience === 'manager') {
    const field = await getField(crm, 'Leads', 'PH_Area_Sales_Manager');
    if (lookupTarget(field) !== settings.managerTarget)
      return rejected('manager-setup', 'The configured manager target does not match the Area Sales Manager field metadata this user can read.');
  }

  const leads = await createZohoAdapter((path, options) => crm.get(path, { ...options, ...userScope }),
    liveSettings, { dispatch: request.audience, maxPages: 20 }).load();
  const { groups, skipped } = await recipients(crm, settings, request, leads);
  if (!groups.length) return { ...rejected('no-recipients', 'No eligible leads have a verified recipient for this selection.'), skipped };
  if (groups.length > 8 || groups.some(group => JSON.stringify(auditPayload(group)).length > 30000))
    return rejected('batch-limit', 'Select fewer dealers to keep the request within Zoho’s limits.');
  if (settings.mode === 'pilot') {
    const inbox = emailKey(request.audience === 'dealer' ? settings.testDealerInbox : settings.testManagerInbox);
    if (!inbox || groups.some(group => group.email !== inbox))
      return rejected('pilot-restriction', 'A recipient does not match the approved test inbox.');
  }
  const today = manilaDay(leads.asOf);
  const confirmation = hash([context.caller.id, settings.mode, settings.sender, settings.replyTo, today, request.audience, skipped,
    groups.map(group => [group.email, group.name, group.dealers, auditPayload(group)])]);
  if (request.operation === 'preview') return { code: 'preview', confirmation, skipped, pilot: settings.mode === 'pilot',
    recipients: groups.map(group => ({ name: group.name, email: group.email, leads: group.items.length, dealers: group.dealers,
      missingOutcomes: group.items.filter(item => item.action !== 'follow-up').length, pastDue: countDeadlines(group.items).overdue })) };
  if (request.confirmation !== confirmation) return rejected('changed', 'The request changed. Recheck recipients and counts before sending.');
  const key = await getField(crm, auditModule, 'Dispatch_Key');
  if (!key || !key.unique || (key.unique !== true && typeof key.unique.case_sensitive !== 'boolean'))
    return rejected('setup', 'The request log needs a unique Dispatch Key before sending.');

  const results = [];
  for (const group of groups) {
    if (manilaDay(Date.now()) !== today) {
      results.push({ name: group.name, leads: group.items.length, status: 'day-changed' });
      continue;
    }
    results.push(await deliver(crm, settings, context.caller, request.audience, group, today));
  }
  return { code: 'complete', results, skipped };
}

module.exports = { dispatch };
