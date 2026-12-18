import type { DealerLead, DealerSnapshot } from './data.js';

// Synthetic records only. No real names, contacts or CRM IDs.
const asOf = Date.parse('2025-07-28T11:00:00+08:00');
const at = (value: string) => Date.parse('2025-' + value + '+08:00');
const dealer = { id: '900001', name: 'Demo Dealer' };

function lead(id: number, overrides: Partial<DealerLead>): DealerLead {
  return {
    id: String(900000 + id), name: 'Sample Lead ' + id, created: at('07-27T09:00:00'), dealer,
    workflow: 'With Dealer', stage: 'Prospect', outcome: null, priority: 'Warm', enabled: true, nextDue: null,
    firstUpdate: null, firstDue: null, lastFollowUp: null, attention: false, reason: null, source: 'Demo website',
    ...overrides,
  };
}
const contacted = (created: string, minutes: number, overrides: Partial<DealerLead> = {}) => {
  const time = at(created);
  return { created: time, firstDue: time + 3_600_000, firstUpdate: time + minutes * 60_000,
    lastFollowUp: time + minutes * 60_000, ...overrides };
};

export const demoLeads: readonly DealerLead[] = [
  // Today: one past the 1-hour target, one still within it, one already contacted.
  lead(1, { created: at('07-28T08:40:00'), firstDue: at('07-28T09:40:00'), priority: 'Hot', attention: true, reason: 'First Contact Overdue' }),
  lead(2, { created: at('07-28T10:30:00'), firstDue: at('07-28T11:30:00'), source: 'Demo social' }),
  lead(3, { ...contacted('07-28T07:15:00', 35), outcome: 'Contacted - Interested', stage: 'Sales follow-up',
    nextDue: at('07-28T16:00:00'), priority: 'Hot' }),
  // Earlier this week.
  lead(4, { ...contacted('07-25T13:00:00', 50), outcome: 'Contacted - Follow-up Needed', stage: 'Sales follow-up',
    nextDue: at('07-27T15:00:00'), attention: true, reason: 'Follow-up Overdue' }),
  lead(5, { ...contacted('07-24T10:00:00', 25), outcome: 'Contacted - Interested', stage: 'Opportunity', source: 'Demo social' }),
  lead(6, { ...contacted('07-22T09:00:00', 140), outcome: 'No Answer', nextDue: at('07-30T10:00:00') }),
  lead(7, { ...contacted('07-23T11:00:00', 20), outcome: 'Sale Reported', stage: 'Opportunity', attention: true,
    reason: 'Sale Verification', lastFollowUp: at('07-26T15:00:00') }),
  lead(8, { created: at('07-26T09:00:00'), workflow: 'Central Review', priority: 'Cold' }),
  // Earlier in July.
  lead(9, { ...contacted('07-15T11:00:00', 30), outcome: 'Sale Reported', stage: 'Sold', workflow: 'Closed',
    lastFollowUp: at('07-21T15:00:00'), customer: { phone: '0900 000 0009', email: 'sample9@example.test', product: 'Demo model',
      payment: 'Cash', timeline: 'Within 1 month', city: 'Demo City' } }),
  lead(10, { ...contacted('07-10T11:00:00', 95), outcome: 'Not Interested', stage: 'Not Sold', workflow: 'Closed',
    lossReason: 'Demo reason' }),
  lead(11, { ...contacted('07-03T14:00:00', 40), outcome: 'Sale Reported', stage: 'Sold', workflow: 'Closed',
    lastFollowUp: at('07-12T10:00:00'), source: 'Demo social' }),
  lead(12, { ...contacted('07-08T09:30:00', 15), outcome: 'Invalid Contact', stage: 'Lost', workflow: 'Closed' }),
  // June, for the prior-period comparison.
  lead(13, { ...contacted('06-12T10:00:00', 45), outcome: 'Sale Reported', stage: 'Sold', workflow: 'Closed',
    lastFollowUp: at('06-20T11:00:00') }),
  lead(14, { ...contacted('06-18T16:00:00', 180), outcome: 'Not Interested', stage: 'Not Sold', workflow: 'Closed' }),
  lead(15, { ...contacted('06-25T09:00:00', 55), outcome: 'Contacted - Follow-up Needed', stage: 'Sales follow-up',
    nextDue: at('08-02T10:00:00'), source: 'Demo social' }),
];

export const demoSnapshot: DealerSnapshot = { leads: demoLeads, asOf, hiddenFields: [] };
