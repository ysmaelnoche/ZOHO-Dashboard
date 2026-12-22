import type { DealerLead } from '../dealer/data.js';
import { applyDraft, outcomeById, remarksOf, type FollowUp } from './model.js';
import type { PortalData, Session } from './zoho.js';

// Synthetic records only. No real names, contacts or CRM IDs.
export const demoNow = Date.parse('2026-12-22T10:28:00+08:00');
const at = (value: string) => Date.parse('2026-' + value + ':00+08:00');
const dealer = { id: '900001', name: 'Sample Dealer Antipolo' };

let count = 0;
function lead(name: string, product: string, created: string, overrides: Partial<DealerLead> = {}, details: Partial<DealerLead['customer']> = {}): DealerLead {
  count++;
  const time = at(created);
  return {
    id: String(910000 + count), name, created: time, dealer, workflow: 'With Dealer', stage: 'Prospect',
    outcome: null, priority: 'Warm', enabled: true, nextDue: null, firstUpdate: null, firstDue: time + 3_600_000, lastFollowUp: null,
    attention: false, reason: null, source: 'Facebook', lossReason: null,
    customer: { phone: '0900 000 ' + String(count).padStart(4, '0'), email: null, product, payment: 'Installment', timeline: 'Within 1 month', city: 'Antipolo', ...details },
    ...overrides,
  };
}
const called = (first: string, last: string, outcome: string, overrides: Partial<DealerLead> = {}): Partial<DealerLead> =>
  ({ firstUpdate: at(first), lastFollowUp: at(last), outcome, stage: 'Sales follow-up', ...overrides });
const sold = (first: string, last: string): Partial<DealerLead> => called(first, last, 'Sale Reported', { stage: 'Sold', workflow: 'Closed' });
const lost = (first: string, last: string, outcome: string, lossReason: string): Partial<DealerLead> =>
  called(first, last, outcome, { stage: 'Not Sold', workflow: 'Closed', lossReason });

export const demoLeads: readonly DealerLead[] = [
  lead('A. Santos', 'Raider 125', '12-22T09:05'),
  lead('B. Reyes', 'Ntorq 125', '12-22T10:05', { source: 'Messenger' }, { payment: 'Cash', city: 'Taytay' }),
  lead('C. Cruz', 'King Deluxe', '12-17T10:20', called('12-17T10:50', '12-17T10:50', 'Contacted - Interested',
    { nextDue: at('12-21T10:00'), source: 'TVS website', attention: true, reason: 'Follow-up Overdue', stage: 'Opportunity' }), { city: 'Cainta' }),
  lead('D. Lim', 'Apache RTR 160', '12-19T11:00', called('12-19T11:25', '12-19T11:25', 'Contacted - Follow-up Needed', { nextDue: at('12-22T14:00'), source: 'Walk-in' }), { payment: 'Cash' }),
  lead('E. Garcia', 'iQube S', '12-22T10:20', { source: 'TVS website' }),
  lead('F. Tan', 'King Duramax+', '12-15T09:00', called('12-15T09:40', '12-22T09:10', 'Contacted - Interested', { nextDue: at('12-23T10:00'), stage: 'Opportunity' })),
  lead('G. Ramos', 'Max 4R', '12-14T13:00', called('12-14T13:35', '12-21T11:00', 'Contacted - Follow-up Needed', { nextDue: at('12-24T10:00') })),
  lead('M. Villanueva', 'Raider 125', '12-12T10:00', called('12-12T10:30', '12-19T15:00', 'No Answer', { nextDue: at('12-23T10:00') })),
  lead('N. Ocampo', 'Raider 125', '12-18T15:00', called('12-18T15:30', '12-21T09:30', 'Invalid Contact', { attention: true, reason: 'Invalid Contact' })),
  lead('H. Dela Cruz', 'Ntorq 125', '12-10T09:00', called('12-10T09:20', '12-22T08:45', 'Sale Reported', { attention: true, reason: 'Sale Verification', stage: 'Opportunity' })),
  lead('I. Bautista', 'Raider 125', '12-08T10:00', sold('12-08T10:15', '12-15T14:00')),
  lead('R. Pascual', 'iQube S', '12-02T11:00', sold('12-02T11:45', '12-07T16:00')),
  lead('J. Aquino', 'Apache RTR 160', '12-05T10:00', lost('12-05T10:30', '12-12T10:00', 'Not Interested', 'Bought another brand')),
  lead('K. Sison', 'Raider 125', '12-03T09:00', lost('12-03T12:10', '12-09T11:00', 'Not Interested', 'Loan not approved')),
  lead('P. Mendoza', 'Ntorq 125', '12-20T16:00', called('12-20T16:20', '12-21T10:30', 'Not Interested')),
  lead('S. Navarro', 'Raider 125', '11-10T10:00', sold('11-10T10:30', '11-20T10:00')),
  lead('T. Flores', 'Ntorq 125', '11-18T10:00', lost('11-18T14:30', '11-25T10:00', 'Not Interested', 'Price too high')),
];

let calls = 0;
const call = (leadIndex: number, created: string, outcome: string, remarks: string | null = null, next: string | null = null): FollowUp =>
  ({ id: String(920000 + ++calls), leadId: demoLeads[leadIndex].id, created: at(created), outcome, remarks, next: next === null ? null : at(next) });

export const demoFollowUps: readonly FollowUp[] = [
  call(2, '12-17T10:50', 'Contacted - Interested', 'Asked about financing terms.', '12-21T10:00'),
  call(3, '12-19T11:25', 'Contacted - Follow-up Needed', 'Coming in with a friend for a test ride.', '12-22T14:00'),
  call(5, '12-15T09:40', 'Contacted - Interested', 'Wants a quote.', '12-22T10:00'),
  call(5, '12-22T09:10', 'Contacted - Interested', 'Will visit tomorrow.', '12-23T10:00'),
  call(6, '12-14T13:35', 'Contacted - Follow-up Needed', null, '12-21T10:00'),
  call(6, '12-21T11:00', 'Contacted - Follow-up Needed', 'Comparing prices.', '12-24T10:00'),
  call(7, '12-12T10:30', 'Contacted - Interested', null, '12-19T10:00'),
  call(7, '12-19T15:00', 'No Answer', null, '12-23T10:00'),
  call(8, '12-18T15:30', 'No Answer', null, '12-21T09:00'),
  call(8, '12-21T09:30', 'Invalid Contact'),
  call(9, '12-10T09:20', 'Contacted - Interested', null, '12-21T10:00'),
  call(9, '12-22T08:45', 'Sale Reported', 'Unit bought: Ntorq 125'),
  call(10, '12-08T10:15', 'Contacted - Interested', null, '12-15T10:00'),
  call(10, '12-15T14:00', 'Sale Reported', 'Unit bought: Raider 125'),
  call(11, '12-02T11:45', 'Contacted - Interested', null, '12-07T10:00'),
  call(11, '12-07T16:00', 'Sale Reported', 'Unit bought: iQube S'),
  call(12, '12-05T10:30', 'Contacted - Follow-up Needed', null, '12-12T10:00'),
  call(12, '12-12T10:00', 'Not Interested', 'Reason: Bought another brand'),
  call(13, '12-03T12:10', 'Contacted - Interested', null, '12-09T10:00'),
  call(13, '12-09T11:00', 'Not Interested', 'Reason: Loan not approved'),
  call(14, '12-20T16:20', 'Contacted - Follow-up Needed', null, '12-21T10:00'),
  call(14, '12-21T10:30', 'Not Interested', 'Reason: Just asking'),
];
const messages = new Map([
  [demoLeads[0].id, 'Magkano po ang downpayment ng Raider?'],
  [demoLeads[1].id, 'Available po ba ang Ntorq sa red?'],
  [demoLeads[4].id, 'Where can I charge the iQube?'],
]);

/** A pretend session: saving changes this page's sample data only. */
export function demoSession(now: () => number): Extract<Session, { kind: 'dealer' }> {
  let leads = demoLeads;
  let followUps = demoFollowUps;
  return { kind: 'dealer', name: dealer.name,
    load: async (): Promise<PortalData> => ({ snapshot: { leads, asOf: now(), hiddenFields: [] }, followUps, messages }),
    save: async (leadId, _dealerId, draft) => {
      const id = String(920000 + ++calls);
      leads = leads.map(item => item.id === leadId ? applyDraft(item, draft, now()) : item);
      followUps = [...followUps, { id, leadId, created: now(), outcome: outcomeById(draft.outcome).crm, remarks: remarksOf(draft),
        next: draft.day ? Date.parse(draft.day + 'T10:00:00+08:00') : null }];
      return id;
    } };
}
