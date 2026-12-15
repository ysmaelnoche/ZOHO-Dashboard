import type { Lead } from '../data/dashboard.js';
import { summarizeExecutive } from '../data/executive.js';
import { liveSettings } from '../live-settings.js';

export interface DealerSnapshot {
  leads: readonly Lead[];
  asOf: number;
  /** Requested fields the portal profile did not return. Their rules fall back as documented. */
  hiddenFields: readonly string[];
}

export const policy = liveSettings.policy;
/** First-contact target when a lead has no recorded PH First Contact SLA Due. */
export const firstContactMs = 60 * 60 * 1000;
const soldStage = 'Sold';
const lostStages = ['Not Sold', 'Lost'];
const saleReported = 'Sale Reported';

export const firstContactDue = (lead: Lead) => lead.firstDue ?? lead.created + firstContactMs;
const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
};

type Window = Parameters<typeof summarizeExecutive>[3];

/**
 * The dealer's own performance for leads received in the selected window. Built on the
 * Executive Overview calculation (same period rules, cohorts and prior-period comparison),
 * plus first-contact timing and sales conversion for one dealer.
 */
export function summarizePerformance(leads: readonly Lead[], asOf: number, window: Exclude<Window, number>) {
  const executive = summarizeExecutive(leads, policy, asOf, window);
  const measure = (rows: typeof executive.cohort) => {
    let due = 0;
    let onTime = 0;
    const minutes: number[] = [];
    let sold = 0;
    let lost = 0;
    let awaitingCheck = 0;
    for (const { lead, first } of rows) {
      const target = firstContactDue(lead);
      if (first !== null) minutes.push(Math.max(0, Math.round((first - lead.created) / 60000)));
      // A lead still in Central Review is not yet the dealer's to contact, so it is not counted as due.
      const waiting = first === null && lead.workflow === policy.reviewStage;
      if (first !== null || (target <= asOf && !waiting)) {
        due++;
        if (first !== null && first <= target) onTime++;
      }
      if (lead.stage === soldStage) sold++;
      else if (lead.stage !== null && lostStages.includes(lead.stage)) lost++;
      else if (lead.outcome === saleReported) awaitingCheck++;
    }
    return { received: rows.length, due, onTime, medianMinutes: median(minutes), contacted: minutes.length, sold, lost, awaitingCheck };
  };
  const current = measure(executive.cohort);
  const previous = executive.activity.previous ? measure(executive.previousCohort) : null;
  const soldBySource = new Map<string | null, number>();
  for (const { lead } of executive.cohort) {
    if (lead.stage === soldStage) soldBySource.set(lead.source, (soldBySource.get(lead.source) ?? 0) + 1);
  }
  const sources = executive.sources.filter(row => row.current > 0)
    .map(row => ({ source: row.source, received: row.current, sold: soldBySource.get(row.source) ?? 0 }));
  return { current, previous, executive, sources };
}
export type DealerPerformance = ReturnType<typeof summarizePerformance>;

/** Customers: the dealer's leads that Central CRM has verified as Sold, newest sale report first. */
export function customers(leads: readonly Lead[]) {
  return leads.filter(lead => lead.stage === soldStage)
    .sort((a, b) => (b.lastFollowUp ?? b.created) - (a.lastFollowUp ?? a.created) || a.id.localeCompare(b.id));
}
