export type Audience = 'dealer' | 'manager';
export interface EscalationRequest {
  audience: Audience;
  dealerIds: string[];
  includeUpcoming: boolean;
  operation: 'preview' | 'send';
  confirmation?: string;
}
export type ExecuteEscalation = (request: EscalationRequest) => Promise<EscalationResult>;

export interface Recipient {
  name: string;
  email: string;
  leads: number;
  dealers: string[];
  missingOutcomes: number;
  pastDue: number;
}
const receiptStates = ['accepted', 'rejected', 'unknown', 'duplicate', 'log-unavailable', 'day-changed'] as const;
interface Receipt {
  name: string;
  leads: number;
  status: typeof receiptStates[number];
  reference?: string;
  logPending?: boolean;
}
export type EscalationResult =
  | { code: 'preview'; confirmation: string; skipped: number; pilot: boolean; recipients: Recipient[] }
  | { code: 'complete'; skipped: number; results: Receipt[] }
  | { code: 'error'; message: string };

type Post = (path: string, body: EscalationRequest) => Promise<unknown>;
const path = '/crm/v8/functions/ph_dealer_escalation/actions/execute?auth_type=oauth';
const object = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const nonnegative = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const crmId = (value: unknown) => typeof value === 'string' && /^[1-9]\d{0,24}$/.test(value);

function isRecipient(value: unknown): value is Recipient {
  const row = object(value);
  return Boolean(row && typeof row.name === 'string' && typeof row.email === 'string' &&
    Array.isArray(row.dealers) && row.dealers.every(name => typeof name === 'string') &&
    nonnegative(row.leads) && row.leads > 0 && nonnegative(row.missingOutcomes) && row.missingOutcomes <= row.leads &&
    nonnegative(row.pastDue) && row.pastDue <= row.leads);
}

function isReceipt(value: unknown): value is Receipt {
  const row = object(value);
  return Boolean(row && typeof row.name === 'string' && nonnegative(row.leads) &&
    receiptStates.some(state => state === row.status) &&
    (row.reference === undefined || crmId(row.reference)) &&
    (row.logPending === undefined || typeof row.logPending === 'boolean'));
}

export function createEscalationClient(post: Post): ExecuteEscalation {
  return async request => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const response = await Promise.race([
        post(path, request),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error('Escalation timed out.')), 65000);
        }),
      ]) as { status?: number; data?: { code?: string; details?: { output?: unknown } } };
      if (response.status !== 200 || response.data?.code?.toLowerCase() !== 'success') throw new Error('Invalid function response');
      const output = response.data.details?.output;
      const result = object(typeof output === 'string' ? JSON.parse(output) : output);
      if (request.operation === 'preview' && result?.code === 'preview' && nonnegative(result.skipped) &&
        typeof result.confirmation === 'string' && /^[a-f0-9]{64}$/.test(result.confirmation) &&
        typeof result.pilot === 'boolean' && Array.isArray(result.recipients) && result.recipients.length > 0 &&
        result.recipients.every(isRecipient)) {
        return { code: 'preview', confirmation: result.confirmation, skipped: result.skipped, pilot: result.pilot, recipients: result.recipients };
      }
      if (request.operation === 'send' && result?.code === 'complete' && nonnegative(result.skipped) &&
        Array.isArray(result.results) && result.results.length > 0 && result.results.every(isReceipt)) {
        return { code: 'complete', skipped: result.skipped, results: result.results };
      }
      if (typeof result?.message === 'string') return { code: 'error', message: result.message };
      throw new Error('Unrecognized function result');
    } catch {
      return { code: 'error', message: request.operation === 'send'
        ? 'Zoho did not confirm this send. Check the request log before trying again.'
        : 'Could not check recipients. Verify that the Zoho escalation function is configured for this widget.' };
    } finally {
      clearTimeout(timeout);
    }
  };
}
