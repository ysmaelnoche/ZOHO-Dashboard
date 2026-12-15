import type { DealerContact, Lead, LeadSnapshot } from './dashboard.js';
import { manilaDay } from './manila.js';

export const timingLabels = {
  overdue: 'Past due',
  today: 'Due today',
  'no-date': 'No date',
  upcoming: 'Upcoming',
} as const;
export const actionLabels = {
  'first-outcome': 'Contact the lead and record an outcome',
  'record-outcome': 'Record the outcome of the dealer update',
  'follow-up': 'Follow up and record the result',
} as const;

export interface DealerFollowUpItem {
  lead: Lead;
  action: keyof typeof actionLabels;
  timing: keyof typeof timingLabels;
  deadline: number | null;
}

export interface DealerFollowUp {
  dealer: DealerContact;
  items: DealerFollowUpItem[];
}

export function countDeadlines(items: readonly DealerFollowUpItem[]) {
  const totals = { overdue: 0, today: 0, 'no-date': 0, upcoming: 0 };
  for (const item of items) totals[item.timing]++;
  return totals;
}

const timingOrder = { overdue: 0, today: 1, 'no-date': 2, upcoming: 3 };

export function planDealerFollowUps({ leads, policy, asOf }: LeadSnapshot): DealerFollowUp[] {
  const today = manilaDay(asOf);
  const dealers = new Map<string, DealerFollowUp>();
  const seen = new Set<string>();
  for (const lead of leads) {
    if (lead.created > asOf || seen.has(lead.id)) continue;
    seen.add(lead.id);
    if (!lead.dealer || !lead.enabled || lead.workflow !== 'With Dealer' ||
      (lead.attention && lead.reason === policy.verificationReason)) continue;
    const outcome = lead.outcome?.trim() || null;
    if (outcome !== null && !policy.contactedOutcomes.includes(outcome)) continue;
    const dealerUpdated = [lead.firstUpdate, lead.lastFollowUp].some(time => time !== null && time <= asOf);
    const action = outcome !== null ? 'follow-up' : dealerUpdated ? 'record-outcome' : 'first-outcome';
    const deadline = action === 'first-outcome' ? lead.firstDue : lead.nextDue;
    const timing = deadline === null ? 'no-date' : deadline < asOf ? 'overdue' :
      manilaDay(deadline) === today ? 'today' : 'upcoming';
    const group = dealers.get(lead.dealer.id) ?? { dealer: lead.dealer, items: [] };
    group.items.push({ lead, action, timing, deadline });
    dealers.set(lead.dealer.id, group);
  }

  const groups = [...dealers.values()].map(group => {
    group.items.sort((a, b) => timingOrder[a.timing] - timingOrder[b.timing] ||
      (a.deadline ?? 0) - (b.deadline ?? 0) || a.lead.created - b.lead.created);
    return { group, counts: countDeadlines(group.items) };
  });
  groups.sort((a, b) => b.counts.overdue - a.counts.overdue || b.counts.today - a.counts.today ||
    b.counts['no-date'] - a.counts['no-date'] || b.group.items.length - a.group.items.length ||
    a.group.dealer.name.localeCompare(b.group.dealer.name));
  return groups.map(({ group }) => group);
}
