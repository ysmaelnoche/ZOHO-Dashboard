import type { DealerSnapshot } from '../dealer/data.js';
import { initializePortalSdk, readDealerLeads, readDealerOptions, readLeadsForDealer, readPortalUser, type DealerOption } from '../dealer/zoho.js';
import { outcomeById, remarksOf, reminderTime, type Draft, type FollowUp } from './model.js';

/** Module and field API names verified in the portal on Dec 22, 2026 (probe v2, TEST lead). */
export const followUpModule = 'PH_Dealer_Follow_ups';
const pageSize = 200;
const maxPages = 10;
const idPattern = /^[1-9]\d{0,24}$/;
const saveTimeoutMs = 20_000;

type JsonObject = Record<string, unknown>;
const object = (value: unknown): JsonObject | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null;
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : null;
const time = (value: unknown) => {
  const parsed = typeof value === 'string' && /T\d{2}:\d{2}/.test(value) ? Date.parse(value)
    : typeof value === 'string' && /^\d{12,14}$/.test(value) ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
};

interface FollowUpApi {
  getAllRecords(options: { Entity: string; sort_order: 'asc' | 'desc'; per_page: number; page: number }): Promise<unknown>;
  insertRecord(options: { Entity: string; APIData: JsonObject; Trigger: string[] }): Promise<unknown>;
  coql?(input: { select_query: string }): Promise<unknown>;
}
type GetFields = (options: { Entity: string }) => Promise<unknown>;

/** CRM said no, so nothing was saved. */
export class NotSavedError extends Error {}
/** No clear answer from CRM: the call may or may not have been saved. */
export class UnsureError extends Error {}

export function decodeFollowUp(value: unknown): FollowUp | null {
  const record = object(value);
  const lead = object(record?.Related_Lead);
  const created = time(record?.Created_Time);
  if (!record || typeof record.id !== 'string' || typeof lead?.id !== 'string' || created === null) return null;
  return { id: record.id, leadId: lead.id, created, outcome: text(record.Follow_up_Outcome),
    remarks: text(record.Remarks), next: time(record.Next_Follow_up_At) };
}

const decodeAll = (rows: unknown[]) => rows.map(decodeFollowUp).filter((call): call is FollowUp => call !== null);

/** Every follow-up the portal shows this dealer. The portal group's own rule limits the records. */
export async function readFollowUps(getAllRecords: FollowUpApi['getAllRecords']): Promise<FollowUp[]> {
  const rows: unknown[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const body = object(await getAllRecords({ Entity: followUpModule, sort_order: 'desc', per_page: pageSize, page }));
    if (!Array.isArray(body?.data)) break;
    rows.push(...body.data);
    if (object(body.info)?.more_records !== true) break;
  }
  return decodeAll(rows);
}

async function readFollowUpsForDealer(coql: NonNullable<FollowUpApi['coql']>, dealerId: string): Promise<FollowUp[]> {
  if (!idPattern.test(dealerId)) throw new Error('Choose a valid dealer.');
  const rows: unknown[] = [];
  for (let page = 0; page < maxPages; page++) {
    const body = object(await coql({ select_query: 'select Related_Lead, Follow_up_Outcome, Next_Follow_up_At, Remarks, Created_Time from ' +
      followUpModule + " where Dealer_Contact = '" + dealerId + "' order by id limit " + pageSize + ' offset ' + page * pageSize }));
    if (!Array.isArray(body?.data)) break;
    rows.push(...body.data);
    if (object(body.info)?.more_records !== true) break;
  }
  return decodeAll(rows);
}

/**
 * Checks that Zoho still offers the outcome under this name before anything is saved, and
 * returns that displayed name. A renamed or removed option stops the save.
 */
export async function outcomeName(getFields: GetFields, wanted: string): Promise<string> {
  const body = object(await getFields({ Entity: followUpModule }));
  const field = (Array.isArray(body?.fields) ? body.fields : []).map(object).find(item => item?.api_name === 'Follow_up_Outcome');
  const options = (Array.isArray(field?.pick_list_values) ? field.pick_list_values : []).map(object);
  const match = options.find(option => option?.display_value === wanted);
  if (!match) throw new NotSavedError('Zoho no longer lists the answer “' + wanted + '”. Please tell the TVS team.');
  return wanted;
}

export function followUpRecord(leadId: string, dealerId: string, draft: Draft): JsonObject {
  if (!idPattern.test(leadId) || !idPattern.test(dealerId)) throw new NotSavedError('This customer has no valid record in Zoho.');
  const outcome = outcomeById(draft.outcome);
  const record: JsonObject = { Related_Lead: { id: leadId }, Dealer_Contact: { id: dealerId }, Follow_up_Outcome: outcome.crm };
  if (outcome.date !== 'none' && draft.day) record.Next_Follow_up_At = reminderTime(draft.day);
  const remarks = remarksOf(draft);
  if (remarks) record.Remarks = remarks;
  return record;
}

const codeOf = (value: unknown) => {
  const code = object(value)?.code;
  return typeof code === 'string' && /^[A-Z_]{2,50}$/.test(code) ? code : null;
};

/** Creates one PH Dealer Follow-ups record. The existing CRM workflows then update the lead. */
export async function saveFollowUp(api: Pick<FollowUpApi, 'insertRecord'>, getFields: GetFields, leadId: string, dealerId: string,
  draft: Draft, timeoutMs = saveTimeoutMs): Promise<string> {
  const record = followUpRecord(leadId, dealerId, draft);
  let name: string;
  try {
    name = await outcomeName(getFields, record.Follow_up_Outcome as string);
  } catch (error) {
    throw error instanceof NotSavedError ? error : new NotSavedError('Zoho could not be reached. Check your connection.');
  }
  record.Follow_up_Outcome = name;
  let response: unknown;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    response = await Promise.race([
      api.insertRecord({ Entity: followUpModule, APIData: record, Trigger: ['workflow'] }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new UnsureError('Zoho did not answer in time.')), timeoutMs); }),
    ]);
  } catch (error) {
    const code = codeOf(error) ?? codeOf(Array.isArray(object(error)?.data) ? (object(error)!.data as unknown[])[0] : null);
    if (code) throw new NotSavedError('Zoho did not accept this (' + code + ').');
    throw new UnsureError('We could not confirm that this was saved.');
  } finally {
    clearTimeout(timer);
  }
  const rows = object(response)?.data;
  const row = object(Array.isArray(rows) ? rows[0] : null);
  if (row?.code === 'SUCCESS') return String(object(row.details)?.id ?? '');
  const code = codeOf(row) ?? codeOf(response);
  if (code) throw new NotSavedError('Zoho did not accept this (' + code + ').');
  throw new UnsureError('We could not confirm that this was saved.');
}

export interface PortalData {
  snapshot: DealerSnapshot;
  /** Null when this portal profile cannot read follow-ups; history and the calendar are then left out. */
  followUps: readonly FollowUp[] | null;
  /** What the customer asked, by lead ID (Requirement Details). */
  messages: ReadonlyMap<string, string>;
}
export type Session =
  | { kind: 'dealer'; name: string | null; load(): Promise<PortalData>; save(leadId: string, dealerId: string, draft: Draft): Promise<string> }
  | { kind: 'staff'; dealers: DealerOption[]; load(dealerId: string): Promise<PortalData> };

const optional = <T>(read: Promise<T>) => read.catch(() => null);

export async function openSession(): Promise<Session> {
  const sdk = await initializePortalSdk();
  const user = await readPortalUser(sdk);
  const api = sdk.CRM.API as unknown as FollowUpApi;
  if (!user.portal) {
    const coql = sdk.CRM.API.coql?.bind(sdk.CRM.API);
    if (!coql) throw new Error('This Zoho CRM SDK cannot read a single dealer’s leads.');
    return { kind: 'staff', dealers: await readDealerOptions(coql), load: async dealerId => {
      const [snapshot, followUps] = await Promise.all([readLeadsForDealer(coql, dealerId), optional(readFollowUpsForDealer(coql, dealerId))]);
      return { snapshot, followUps, messages: new Map() };
    } };
  }
  const getFields: GetFields = options => {
    const meta = (sdk.CRM as unknown as { META?: { getFields?: GetFields } }).META;
    if (typeof meta?.getFields !== 'function') throw new NotSavedError('This Zoho CRM SDK cannot check the answers.');
    return meta.getFields(options);
  };
  return { kind: 'dealer', name: user.name,
    load: async () => {
      const messages = new Map<string, string>();
      const [snapshot, followUps] = await Promise.all([
        readDealerLeads(async options => {
          const response = await sdk.CRM.API.getAllRecords(options);
          const rows = object(response)?.data;
          for (const row of Array.isArray(rows) ? rows.map(object) : []) {
            const message = text(row?.Your_Message);
            if (typeof row?.id === 'string' && message) messages.set(row.id, message);
          }
          return response;
        }),
        optional(readFollowUps(options => api.getAllRecords(options))),
      ]);
      return { snapshot, followUps, messages };
    },
    save: (leadId, dealerId, draft) => saveFollowUp(api, getFields, leadId, dealerId, draft) };
}
