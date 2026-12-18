import { summarize, type Lead } from '../data/dashboard.js';
import { summarizeExecutive } from '../data/executive.js';
import { liveSettings } from '../live-settings.js';

/** The customer's contact and interest details, as the dealer sees them on the lead. */
export interface CustomerDetails {
  phone: string | null;
  email: string | null;
  product: string | null;
  payment: string | null;
  timeline: string | null;
  city: string | null;
}
/** A lead with the customer details the portal profile shows. Absent when a field is hidden. */
export interface DealerLead extends Lead {
  customer?: CustomerDetails;
  /** Loss Reason, which Central CRM records when a lead is lost. Absent when the field is hidden. */
  lossReason?: string | null;
}

export interface DealerSnapshot {
  leads: readonly DealerLead[];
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
type Window = Parameters<typeof summarizeExecutive>[3];

/**
 * The dealer's own performance for leads received in the selected window. Built on the
 * Executive Overview calculation (same period rules, cohorts and prior-period comparison),
 * as plain counts for one dealer.
 */
export function summarizePerformance(leads: readonly Lead[], asOf: number, window: Exclude<Window, number>) {
  const executive = summarizeExecutive(leads, policy, asOf, window);
  const measure = (rows: typeof executive.cohort) => {
    let contacted = 0;
    let waiting = 0;
    let waitingLate = 0;
    let sold = 0;
    let lost = 0;
    let awaitingCheck = 0;
    for (const { lead, metrics } of rows) {
      // Same rules as the Executive Overview columns "First update recorded" and
      // "Waiting for first update", so the counts reconcile with management's view.
      if (metrics.updated) contacted++;
      if (metrics.awaiting) {
        waiting++;
        if (firstContactDue(lead) < asOf) waitingLate++;
      }
      if (lead.stage === soldStage) sold++;
      else if (lead.stage !== null && lostStages.includes(lead.stage)) lost++;
      else if (lead.outcome === saleReported) awaitingCheck++;
    }
    return { received: rows.length, contacted, waiting, waitingLate, sold, lost, awaitingCheck };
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

export type Lane = 'action' | 'progress' | 'sold' | 'lost';
export type Task = 'first-contact' | 'follow-up' | 'set-date' | 'flagged' | 'sale-check' | 'scheduled' | 'no-date' | 'sold' | 'lost';
export interface PipelineRow {
  lead: DealerLead;
  lane: Lane;
  task: Task;
  /** When the dealer's next step is due: first-contact target or next follow-up. */
  deadline: number | null;
  critical: boolean;
}

/**
 * The dealer's own pipeline across all dates: what needs their action now, the customers they
 * are working on, their sales (reported and being verified, or verified Sold) and the leads they
 * lost (Lead Stage Not Sold or Lost). Leads with Central CRM (Central Review) and other closed
 * leads are left out. The action rules are the Handoff Board's (summarize()), so the
 * first-contact count matches "Waiting for your first contact" and the follow-up counts match
 * the Executive Overview.
 */
export function pipeline(leads: readonly DealerLead[], asOf: number): PipelineRow[] {
  const handoffs = new Map(summarize(leads, policy, asOf, 1).queue.map(row => [row.lead.id, row]));
  const rows: PipelineRow[] = [];
  for (const lead of leads) {
    if (lead.stage === soldStage) {
      rows.push({ lead, lane: 'sold', task: 'sold', deadline: null, critical: false });
      continue;
    }
    if (lead.stage !== null && lostStages.includes(lead.stage)) {
      rows.push({ lead, lane: 'lost', task: 'lost', deadline: null, critical: false });
      continue;
    }
    const finished = !lead.enabled || lead.workflow === policy.closedStage;
    if (finished || lead.workflow === policy.reviewStage) continue;
    const handoff = handoffs.get(lead.id);
    const kinds = handoff?.kinds ?? [];
    // A sale the dealer reported belongs with their sales while Central CRM verifies it.
    if (kinds.includes('verification') || lead.outcome === saleReported) {
      rows.push({ lead, lane: 'sold', task: 'sale-check', deadline: null, critical: false });
      continue;
    }
    const firstContact = kinds.includes('first-update');
    const deadline = firstContact ? handoff?.deadline ?? firstContactDue(lead) : handoff ? handoff.deadline : lead.nextDue;
    const overdue = deadline !== null && deadline < asOf;
    const flagged = lead.attention && !kinds.includes('verification');
    const task: Task | null = firstContact ? 'first-contact' : kinds.includes('follow-up') ? 'follow-up'
      : flagged ? 'flagged' : kinds.includes('missing-follow-up') ? 'set-date' : null;
    if (task) rows.push({ lead, lane: 'action', task, deadline, critical: overdue || lead.attention });
    else rows.push({ lead, lane: 'progress', task: lead.nextDue === null ? 'no-date' : 'scheduled',
      deadline: lead.nextDue, critical: false });
  }
  const due = (row: PipelineRow) => row.deadline ?? Infinity;
  const stageRank = (row: PipelineRow) => row.lead.stage === policy.opportunityStage ? 0 : 1;
  const latest = (row: PipelineRow) => row.lead.lastFollowUp ?? row.lead.created;
  const order: Record<Lane, (a: PipelineRow, b: PipelineRow) => number> = {
    action: (a, b) => Number(b.critical) - Number(a.critical) || due(a) - due(b) || a.lead.created - b.lead.created,
    progress: (a, b) => stageRank(a) - stageRank(b) || due(a) - due(b) || a.lead.created - b.lead.created,
    // Sales being verified first, then verified sales, newest first.
    lost: (a, b) => latest(b) - latest(a) || a.lead.id.localeCompare(b.lead.id),
    sold: (a, b) => Number(b.task === 'sale-check') - Number(a.task === 'sale-check') || latest(b) - latest(a) || a.lead.id.localeCompare(b.lead.id),
  };
  const lanes: Lane[] = ['action', 'progress', 'sold', 'lost'];
  return lanes.flatMap(lane => rows.filter(row => row.lane === lane).sort(order[lane]));
}
