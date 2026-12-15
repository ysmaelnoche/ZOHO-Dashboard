import type { DealerLead, DealerSnapshot } from './data.js';

// Synthetic records only. No real names, contacts or CRM IDs.
const asOf = Date.parse('2025-07-28T11:00:00+08:00');
const at = (value: string) => Date.parse('2025-07-' + value + '+08:00');

function lead(id: number, overrides: Partial<DealerLead>): DealerLead {
  return {
    id: String(900000 + id), name: 'Sample Lead ' + id, created: at('27T09:00:00'), dealerId: '900001',
    workflow: 'With Dealer', stage: 'Prospect', outcome: null, priority: null, nextDue: null, firstUpdate: null,
    firstDue: null, lastFollowUp: null, modified: null, ...overrides,
  };
}

export const demoLeads: readonly DealerLead[] = [
  lead(1, { created: at('28T08:40:00'), firstDue: at('28T09:40:00'), priority: 'Hot' }),
  lead(2, { created: at('28T10:30:00'), firstDue: at('28T11:30:00'), priority: 'Warm' }),
  lead(3, { created: at('28T07:15:00'), outcome: 'Contacted - Interested', firstUpdate: at('28T07:50:00'),
    lastFollowUp: at('28T07:50:00'), nextDue: at('28T16:00:00'), stage: 'Sales follow-up', priority: 'Hot' }),
  lead(4, { created: at('25T13:00:00'), outcome: 'Contacted - Follow-up Needed', firstUpdate: at('25T14:00:00'),
    lastFollowUp: at('26T10:00:00'), nextDue: at('27T15:00:00'), stage: 'Sales follow-up' }),
  lead(5, { created: at('24T10:00:00'), outcome: 'Contacted - Interested', firstUpdate: at('24T10:30:00'),
    lastFollowUp: at('24T10:30:00'), stage: 'Opportunity', priority: 'Warm' }),
  lead(6, { created: at('22T09:00:00'), outcome: 'No Answer', firstUpdate: at('22T10:00:00'),
    lastFollowUp: at('26T09:00:00'), nextDue: at('30T10:00:00') }),
  lead(7, { created: at('15T11:00:00'), outcome: 'Sale Reported', firstUpdate: at('15T11:20:00'),
    lastFollowUp: at('21T15:00:00'), stage: 'Opportunity' }),
  lead(8, { created: at('10T11:00:00'), outcome: 'Not Interested', firstUpdate: at('10T12:00:00'),
    lastFollowUp: at('10T12:00:00'), workflow: 'Closed', stage: 'Not Sold' }),
  lead(9, { created: at('02T11:00:00'), outcome: 'Sale Reported', firstUpdate: at('02T11:30:00'),
    lastFollowUp: at('05T11:30:00'), workflow: 'Closed', stage: 'Sold' }),
];

export const demoSnapshot: DealerSnapshot = { leads: demoLeads, asOf, hiddenFields: [] };
