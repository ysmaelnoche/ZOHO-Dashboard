import type { CustomerDetails, DealerLead, DealerSnapshot } from './data.js';

// SDK 1.2 is the version the Dec 15 portal probe verified for portal users
// (getCurrentUser, getAllRecords and COQL all ran inside the portal web tab).
const sdkUrl = 'https://live.zwidgets.com/js-sdk/1.2/ZohoEmbededAppSDK.min.js';
const pageSize = 200;
// Zoho's page-number pagination stops at 2,000 records. A dealer queue is far smaller.
const maxPages = 10;
const idPattern = /^[1-9]\d{0,24}$/;

/** Fields the dashboard reads. Contact details (phone, email, address) are intentionally not used. */
export const dealerFields = [
  'Full_Name', 'Created_Time', 'Assigned_PH_Dealer_Contact', 'PH_Workflow_Stage', 'Lead_Stage', 'Lead_Source',
  'PH_Latest_Dealer_Outcome', 'Lead_Priority', 'Next_Action_Due', 'First_Dealer_Update_At',
  'PH_First_Contact_SLA_Due', 'PH_Last_Dealer_Follow_up_At', 'PH_Workflow_Enabled', 'PH_Attention_Required',
  'PH_Attention_Reason',
] as const;
/**
 * Customer details shown to the dealer (API names verified Dec 18 in Setup > API names; the
 * Dealer Pilot field permissions show Phone, Email, Address, Product, Customer Purchase
 * Timeline and Payment Preference). Optional: a hidden field just leaves its detail blank.
 */
export const customerFields = ['Phone', 'Email', 'Product', 'Payment_Preference', 'Customer_Purchase_Timeline', 'City'] as const;
/** Loss Reason (API name verified Dec 18), shown read-only to Dealer Pilot dealers since Dec 18. */
const lossField = 'Loss_Reason';
/**
 * The Dealer Pilot portal group shows a dealer the leads assigned to them whose PH Workflow
 * Stage is With Dealer or Closed (set Dec 18 at Ysma's request). The staff view applies the
 * same rule, so it shows exactly what the dealer sees.
 */
export const portalWorkflowStages = ['With Dealer', 'Closed'] as const;

export interface PortalUser { name: string | null; profile: string | null; role: string | null; portal: boolean }

interface Sdk12 {
  embeddedApp: { on(event: 'PageLoad', handler: (context: unknown) => void): void; init(): Promise<unknown> };
  CRM: {
    CONFIG: { getCurrentUser(): Promise<unknown> };
    API: {
      getAllRecords(options: { Entity: 'Leads'; sort_order: 'asc' | 'desc'; per_page: number; page: number }): Promise<unknown>;
      /** Verified in the Dec 15 probe (SDK 1.2): ZOHO.CRM.API.coql({ select_query }). */
      coql?(input: { select_query: string }): Promise<unknown>;
    };
    UI?: { Record?: { open(data: { Entity: 'Leads'; RecordID: string }): Promise<unknown> } };
  };
}

type JsonObject = Record<string, unknown>;
const object = (value: unknown): JsonObject | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null;
const has = (record: JsonObject, key: string) => Object.prototype.hasOwnProperty.call(record, key);

let ready: Promise<Sdk12> | undefined;

export function initializePortalSdk(): Promise<Sdk12> {
  ready ??= new Promise<Sdk12>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Zoho CRM did not start the dashboard in time.')), 15000);
    const script = document.createElement('script');
    script.src = sdkUrl;
    script.addEventListener('error', () => reject(new Error('The Zoho CRM SDK could not load.')), { once: true });
    script.addEventListener('load', () => {
      const sdk = (window as unknown as { ZOHO?: Sdk12 }).ZOHO;
      if (typeof sdk?.embeddedApp?.init !== 'function' || typeof sdk.CRM?.API?.getAllRecords !== 'function') {
        reject(new Error('The Zoho CRM SDK did not expose the expected widget API.'));
        return;
      }
      sdk.embeddedApp.on('PageLoad', () => {
        window.clearTimeout(timer);
        resolve(sdk);
      });
      sdk.embeddedApp.init().catch(() => reject(new Error('Zoho CRM could not initialize the dashboard.')));
    }, { once: true });
    document.head.append(script);
  }).catch(error => {
    ready = undefined;
    throw error;
  });
  return ready;
}

function nameOf(value: unknown) {
  const record = object(value);
  return typeof record?.name === 'string' && record.name.trim() ? record.name.trim() : null;
}

/** Reads the signed-in user. The Dec 15 probe saw role "Portal User" for dealer portal logins. */
export async function readPortalUser(sdk: Sdk12): Promise<PortalUser> {
  const response = object(await sdk.CRM.CONFIG.getCurrentUser());
  const user = object(Array.isArray(response?.users) ? response.users[0] : response);
  const role = nameOf(user?.role);
  const name = typeof user?.full_name === 'string' && user.full_name.trim() ? user.full_name.trim() : null;
  return { name, profile: nameOf(user?.profile), role, portal: role === 'Portal User' };
}

function time(value: unknown, field: string): number | null {
  if (value === null || value === undefined || value === '') return null;
  // REST and getAllRecords give ISO 8601 with an offset. COQL gives some date-time fields
  // (seen Dec 15 on PH_First_Contact_SLA_Due) as epoch milliseconds in a string.
  const parsed = typeof value === 'string' && /T\d{2}:\d{2}/.test(value) ? Date.parse(value)
    : typeof value === 'string' && /^\d{12,14}$/.test(value) ? Number(value)
    : typeof value === 'number' && Number.isInteger(value) && value > 1e11 ? value : NaN;
  if (!Number.isFinite(parsed)) throw new Error('CRM returned an unexpected date in ' + field + ' (' + JSON.stringify(value).slice(0, 40) + ').');
  return parsed;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

/**
 * Maps a portal record onto the same Lead shape the Central CRM dashboards use, so the
 * Handoff Board and Executive calculations run unchanged. A field the portal profile hides
 * falls back as noted and is reported in hiddenFields.
 */
export function decodeDealerLead(record: JsonObject): DealerLead {
  if (typeof record.id !== 'string' || !idPattern.test(record.id)) throw new Error('CRM returned an invalid lead ID.');
  const created = time(record.Created_Time, 'Created_Time');
  if (created === null) throw new Error('CRM omitted the lead creation time.');
  const lookup = object(record.Assigned_PH_Dealer_Contact);
  // CRM shows a lead as First Name + Last Name. COQL's Full_Name can be stale after a name
  // edit (seen Dec 15), so the two name parts win when Last Name (mandatory) is present.
  const parts = [record.First_Name, record.Last_Name].filter(part => typeof part === 'string' && part.trim()) as string[];
  const fullName = (text(record.Last_Name) ? parts.map(part => part.trim()).join(' ') : null) ?? text(record.Full_Name);
  return {
    id: record.id, name: fullName, created,
    dealer: typeof lookup?.id === 'string' && idPattern.test(lookup.id)
      ? { id: lookup.id, name: typeof lookup.name === 'string' && lookup.name ? lookup.name : 'Your dealership' } : null,
    workflow: text(record.PH_Workflow_Stage), stage: text(record.Lead_Stage),
    outcome: text(record.PH_Latest_Dealer_Outcome),
    priority: has(record, 'Lead_Priority') ? text(record.Lead_Priority) : undefined,
    // Every lead in the dealer portal is a PH workflow lead; a hidden flag must not empty the board.
    enabled: typeof record.PH_Workflow_Enabled === 'boolean' ? record.PH_Workflow_Enabled : true,
    nextDue: time(record.Next_Action_Due, 'Next_Action_Due'),
    firstUpdate: time(record.First_Dealer_Update_At, 'First_Dealer_Update_At'),
    firstDue: time(record.PH_First_Contact_SLA_Due, 'PH_First_Contact_SLA_Due'),
    lastFollowUp: time(record.PH_Last_Dealer_Follow_up_At, 'PH_Last_Dealer_Follow_up_At'),
    attention: record.PH_Attention_Required === true,
    reason: text(record.PH_Attention_Reason), source: text(record.Lead_Source),
    customer: customerFields.some(field => has(record, field)) ? customerOf(record) : undefined,
    lossReason: has(record, lossField) ? text(record[lossField]) : undefined,
  };
}

function customerOf(record: JsonObject): CustomerDetails {
  return { phone: text(record.Phone), email: text(record.Email), product: text(record.Product),
    payment: text(record.Payment_Preference), timeline: text(record.Customer_Purchase_Timeline), city: text(record.City) };
}

type GetAllRecords = Sdk12['CRM']['API']['getAllRecords'];

/**
 * Reads every lead the signed-in portal user can see. The portal's own visibility
 * rule (Assigned PH Dealer Contact) is the authorization boundary; the widget adds
 * no filter of its own. As a fail-closed check, leads assigned to more than one
 * dealer contact stop the dashboard instead of being shown.
 */
export async function readDealerLeads(getAllRecords: GetAllRecords): Promise<DealerSnapshot> {
  const asOf = Date.now();
  const leads: DealerLead[] = [];
  const seen = new Set<string>();
  const present = new Set<string>();
  const finish = (): DealerSnapshot => {
    const dealers = new Set(leads.map(lead => lead.dealer?.id).filter(id => id !== undefined));
    if (dealers.size > 1) {
      throw new Error('Leads for more than one dealer were returned, so the dashboard is hidden. Please tell the Central CRM team.');
    }
    const hiddenFields = leads.length ? dealerFields.filter(field => !present.has(field)) : [];
    return { leads, asOf, hiddenFields };
  };
  for (let page = 1; page <= maxPages; page++) {
    let response: unknown;
    try {
      response = await getAllRecords({ Entity: 'Leads', sort_order: 'desc', per_page: pageSize, page });
    } catch (error) {
      const code = object(error)?.code;
      throw new Error('CRM could not read your leads' + (typeof code === 'string' && /^[A-Z_]{2,50}$/.test(code) ? ' (' + code + ')' : '') + '. Page ' + page + '.');
    }
    const body = object(response);
    // The SDK answers an empty module with no data array (HTTP 204).
    if (!body || body.data === undefined || body.data === '') return finish();
    if (!Array.isArray(body.data)) throw new Error('CRM returned an unexpected response on page ' + page + '.');
    for (const value of body.data) {
      const record = object(value);
      if (!record) throw new Error('CRM returned an unexpected lead record.');
      for (const field of dealerFields) if (has(record, field)) present.add(field);
      const lead = decodeDealerLead(record);
      if (seen.has(lead.id)) continue;
      seen.add(lead.id);
      if (lead.created <= asOf) leads.push(lead);
    }
    if (object(body.info)?.more_records !== true) return finish();
  }
  throw new Error('More than ' + maxPages * pageSize + ' leads were returned. Please tell the Central CRM team.');
}

type Coql = (input: { select_query: string }) => Promise<unknown>;
const coqlPage = 200;
// COQL pages up to 10,000 records for one criteria (Zoho Query API overview).
const coqlMaxPages = 50;
const dealerName = 'Assigned_PH_Dealer_Contact.Full_Name';

async function coqlRows(coql: Coql, query: string, what: string) {
  const rows: JsonObject[] = [];
  for (let page = 0; page < coqlMaxPages; page++) {
    let response: unknown;
    try {
      response = await coql({ select_query: query + ' limit ' + coqlPage + ' offset ' + page * coqlPage });
    } catch (error) {
      const code = object(error)?.code;
      throw new Error('CRM could not read ' + what + (typeof code === 'string' && /^[A-Z_]{2,50}$/.test(code) ? ' (' + code + ')' : '') + '.');
    }
    const body = object(response);
    if (!body || body.data === undefined || body.data === '') return rows;
    if (!Array.isArray(body.data)) throw new Error('CRM returned an unexpected response for ' + what + '.');
    for (const value of body.data) {
      const record = object(value);
      if (!record) throw new Error('CRM returned an unexpected record for ' + what + '.');
      rows.push(record);
    }
    if (object(body.info)?.more_records !== true) return rows;
  }
  throw new Error('Too many records for ' + what + '. Please tell the Central CRM team.');
}

export interface DealerOption { id: string; name: string; leads: number }

/** Staff only: the dealer contacts that have leads assigned, for choosing whose dashboard to view. */
export async function readDealerOptions(coql: Coql): Promise<DealerOption[]> {
  const rows = await coqlRows(coql, 'select Assigned_PH_Dealer_Contact, ' + dealerName +
    ', PH_Workflow_Stage from Leads where Assigned_PH_Dealer_Contact is not null order by id', 'dealer contacts');
  const dealers = new Map<string, DealerOption>();
  for (const row of rows) {
    const id = object(row.Assigned_PH_Dealer_Contact)?.id;
    if (typeof id !== 'string' || !idPattern.test(id)) continue;
    const stage = text(row.PH_Workflow_Stage);
    if (stage === null || !(portalWorkflowStages as readonly string[]).includes(stage)) continue;
    const option = dealers.get(id) ?? { id, name: text(row[dealerName]) ?? 'Dealer ' + id, leads: 0 };
    option.leads++;
    dealers.set(id, option);
  }
  return [...dealers.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/**
 * Staff only: one dealer's leads, read with a COQL filter on Assigned PH Dealer Contact,
 * so the dashboard shows exactly what that dealer sees. The same single-dealer check as
 * the portal reader applies: any lead for another contact stops the dashboard.
 */
export async function readLeadsForDealer(coql: Coql, dealerId: string): Promise<DealerSnapshot> {
  if (!idPattern.test(dealerId)) throw new Error('Choose a valid dealer.');
  const asOf = Date.now();
  const rows = await coqlRows(coql, 'select ' + [...dealerFields, ...customerFields, lossField, 'First_Name', 'Last_Name', dealerName].join(', ') +
    " from Leads where Assigned_PH_Dealer_Contact = '" + dealerId + "' order by id", 'this dealer\'s leads');
  const leads: DealerLead[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const lookup = object(row.Assigned_PH_Dealer_Contact);
    const lead = decodeDealerLead({ ...row, Assigned_PH_Dealer_Contact: lookup && { ...lookup, name: text(row[dealerName]) } });
    if (lead.dealer?.id !== dealerId) {
      throw new Error('A lead for another dealer was returned, so the dashboard is hidden.');
    }
    if (seen.has(lead.id)) throw new Error('CRM paging returned a duplicate lead, so the dashboard is hidden.');
    seen.add(lead.id);
    // Same visibility as the dealer's portal group (see portalWorkflowStages).
    const visible = lead.workflow !== null && (portalWorkflowStages as readonly string[]).includes(lead.workflow);
    if (visible && lead.created <= asOf) leads.push(lead);
  }
  return { leads, asOf, hiddenFields: [] };
}
