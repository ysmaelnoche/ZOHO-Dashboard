import { manilaDay } from '../data/manila.js';

/** One lead as the signed-in dealer can see it in the CRM portal. */
export interface DealerLead {
  id: string;
  name: string | null;
  created: number;
  dealerId: string | null;
  workflow: string | null;
  stage: string | null;
  outcome: string | null;
  priority: string | null;
  nextDue: number | null;
  firstUpdate: number | null;
  firstDue: number | null;
  lastFollowUp: number | null;
  modified: number | null;
}

export interface DealerSnapshot {
  leads: readonly DealerLead[];
  asOf: number;
  /** Requested fields the portal profile did not return. Their rules fall back as documented. */
  hiddenFields: readonly string[];
}

/** Supplied PH picklist labels (docs/CRM_METADATA_CHECKLIST.md). */
export const dealerPolicy = {
  closedWorkflow: 'Closed',
  closedStages: ['Sold', 'Not Sold', 'Lost'],
  doneOutcomes: ['Not Interested', 'Invalid Contact', 'Sale Reported'],
  contactedOutcomes: ['Contacted - Interested', 'Contacted - Follow-up Needed'],
  saleOutcome: 'Sale Reported',
  soldStage: 'Sold',
  outcomeOrder: ['No Answer', 'Contacted - Interested', 'Contacted - Follow-up Needed', 'Need Assistance',
    'Sale Reported', 'Not Interested', 'Invalid Contact'],
  /** First-contact target when the lead has no recorded SLA due time. */
  firstContactMs: 60 * 60 * 1000,
  upcomingDays: 7,
} as const;

export type ActionKind = 'first-late' | 'follow-late' | 'first-due' | 'follow-today' | 'no-next-date' | 'upcoming';

export interface NextAction {
  lead: DealerLead;
  kind: ActionKind;
  due: number | null;
  late: boolean;
}

const actionRank: Record<ActionKind, number> = {
  'first-late': 0, 'follow-late': 1, 'first-due': 2, 'follow-today': 3, 'no-next-date': 4, upcoming: 5,
};

export const actionLabel: Record<ActionKind, string> = {
  'first-late': 'First contact is past the 1-hour target',
  'follow-late': 'Follow-up is overdue',
  'first-due': 'Make first contact',
  'follow-today': 'Follow-up due today',
  'no-next-date': 'Interested: set the next follow-up date',
  upcoming: 'Upcoming follow-up',
};

const has = (list: readonly string[], value: string | null) => value !== null && list.includes(value);

export function isOpen(lead: DealerLead) {
  return lead.workflow !== dealerPolicy.closedWorkflow && !has(dealerPolicy.closedStages, lead.stage) &&
    !has(dealerPolicy.doneOutcomes, lead.outcome);
}

export function isSale(lead: DealerLead) {
  return lead.outcome === dealerPolicy.saleOutcome || lead.stage === dealerPolicy.soldStage;
}

export function summarizeDealer(leads: readonly DealerLead[], asOf: number) {
  const today = manilaDay(asOf);
  const month = today.slice(0, 7);
  const upcomingLimit = Date.parse(today + 'T00:00:00+08:00') + (dealerPolicy.upcomingDays + 1) * 86_400_000;
  const metrics = {
    total: leads.length, open: 0, newToday: 0, notContacted: 0, pastTarget: 0,
    followOverdue: 0, followToday: 0, noNextDate: 0, salesThisMonth: 0,
  };
  const actions: NextAction[] = [];
  const outcomes = new Map<string, number>();

  for (const lead of leads) {
    const outcomeLabel = lead.outcome ?? 'No update yet';
    outcomes.set(outcomeLabel, (outcomes.get(outcomeLabel) ?? 0) + 1);
    if (manilaDay(lead.created) === today) metrics.newToday++;
    if (isSale(lead) && manilaDay(lead.lastFollowUp ?? lead.modified ?? lead.created).slice(0, 7) === month) {
      metrics.salesThisMonth++;
    }
    if (!isOpen(lead)) continue;
    metrics.open++;

    const contacted = lead.firstUpdate !== null || lead.lastFollowUp !== null || lead.outcome !== null;
    if (!contacted) {
      metrics.notContacted++;
      const due = lead.firstDue ?? lead.created + dealerPolicy.firstContactMs;
      const late = due < asOf;
      if (late) metrics.pastTarget++;
      actions.push({ lead, kind: late ? 'first-late' : 'first-due', due, late });
      continue;
    }
    const due = lead.nextDue;
    if (due === null) {
      if (has(dealerPolicy.contactedOutcomes, lead.outcome)) {
        metrics.noNextDate++;
        actions.push({ lead, kind: 'no-next-date', due: null, late: false });
      }
      continue;
    }
    if (due < asOf) {
      metrics.followOverdue++;
      actions.push({ lead, kind: 'follow-late', due, late: true });
    } else if (manilaDay(due) === today) {
      metrics.followToday++;
      actions.push({ lead, kind: 'follow-today', due, late: false });
    } else if (due < upcomingLimit) {
      actions.push({ lead, kind: 'upcoming', due, late: false });
    }
  }

  actions.sort((a, b) => actionRank[a.kind] - actionRank[b.kind] ||
    (a.due ?? a.lead.created) - (b.due ?? b.lead.created) || a.lead.id.localeCompare(b.lead.id));
  const order = dealerPolicy.outcomeOrder as readonly string[];
  const byOutcome = [...outcomes].map(([label, count]) => ({ label, count })).sort((a, b) => {
    const rank = (label: string) => label === 'No update yet' ? -1 : order.includes(label) ? order.indexOf(label) : order.length;
    return rank(a.label) - rank(b.label) || a.label.localeCompare(b.label);
  });
  return { metrics, actions, byOutcome, today };
}
export type DealerReport = ReturnType<typeof summarizeDealer>;
