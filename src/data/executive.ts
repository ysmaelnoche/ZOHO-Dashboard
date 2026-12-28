import { manilaDay } from './manila.js';
import type { DealerContact, Lead, WorkflowPolicy } from './dashboard.js';
import { phPicklists } from '../live-settings.js';
import { vehicleCategories, vehicleCategory } from './vehicle-category.js';
import type { VehicleCategory } from './vehicle-category.js';

const dayMs = 86_400_000;
const midnight = (date: string) => Date.parse(date + 'T00:00:00+08:00');
const validDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(midnight(value)) && manilaDay(midnight(value)) === value;

interface ExecutiveWindow { start: number; end: number; comparison?: { start: number; end: number } }

export function executiveWindow(asOf: number, mode: string, from = '', to = '', leads: readonly Lead[] = []): ExecutiveWindow | null {
  const today = midnight(manilaDay(asOf));
  if (mode === 'all') {
    const earliest = leads.reduce((start, lead) => Math.min(start, lead.created), asOf);
    return { start: midnight(manilaDay(earliest)), end: asOf };
  }
  if (mode === 'month' || mode === 'this-month' || mode === 'last-month') {
    const month = mode === 'month' ? from : manilaDay(asOf).slice(0, 7);
    if (!validDay(month + '-01')) return null;
    const [year, number] = month.split('-').map(Number);
    const offset = mode === 'last-month' ? 1 : 0;
    const monthStart = (delta: number) => Date.UTC(year, number - 1 - offset + delta, 1) - 8 * 3_600_000;
    const start = monthStart(0);
    if (start > asOf) return null;
    const monthEnd = monthStart(1) - 1;
    const end = Math.min(monthEnd, asOf);
    const previousStart = monthStart(-1);
    return { start, end, comparison: { start: previousStart,
      end: end === monthEnd ? start - 1 : Math.min(start - 1, previousStart + end - start) } };
  }
  if (mode === 'range') {
    if (!validDay(from) || !validDay(to)) return null;
    const start = midnight(from);
    const lastDay = midnight(to);
    if (start > lastDay || lastDay > today) return null;
    const end = Math.min(lastDay + dayMs - 1, asOf);
    const duration = lastDay - start + dayMs;
    return { start, end, comparison: { start: start - duration, end: end - duration } };
  }
  const days = Number(mode);
  if (!Number.isInteger(days) || days < 1 || days > 366) return null;
  const start = today - (days - 1) * dayMs;
  return { start, end: asOf, comparison: { start: start - days * dayMs, end: asOf - days * dayMs } };
}

const category = (known: readonly string[], value: string | null, missing: string) =>
  value === null ? missing : known.includes(value) ? value : 'Other';
export const executiveStage = (known: readonly string[], value: string | null) => {
  const label = category(known, value, 'Not recorded or unrecognized');
  return label === 'Other' ? 'Not recorded or unrecognized' : label;
};
export interface ExecutiveLead {
  lead: Lead;
  first: number | null;
  metrics: Record<keyof DealerCounts, boolean>;
  outcome: string;
  priority: string;
  vehicle: VehicleCategory;
  hotNeedsAction: boolean;
  firstContactOverdue: boolean;
}
const newActivity = () => ({ created: 0, updates: 0 });
const newDealerCounts = () => ({
  assigned: 0, open: 0, updated: 0, activity: 0, awaiting: 0, opportunities: 0,
  followUps: 0, overdue: 0, missingDate: 0, sold: 0,
});
export type DealerCounts = ReturnType<typeof newDealerCounts>;
export const executiveDealerColumns: readonly [keyof DealerCounts, string][] = [
  ['assigned', 'Assigned'], ['open', 'Open'], ['updated', 'First update recorded'], ['activity', 'Activity in period'],
  ['awaiting', 'Waiting for first update'], ['opportunities', 'Opportunities'], ['followUps', 'Follow-ups needed'],
  ['overdue', 'Past due'], ['missingDate', 'No follow-up date'], ['sold', 'Sold stage'],
];
interface DealerComparison { contact: DealerContact; counts: DealerCounts }

export function summarizeAssignments(assignments: readonly { label: string; count: number }[]) {
  const ranked = assignments.filter(row => row.count > 0)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const total = ranked.reduce((sum, row) => sum + row.count, 0);
  const slices = ranked.slice(0, 5);
  if (ranked.length > slices.length) {
    const remainder = ranked.slice(slices.length);
    slices.push({
      label: 'Other contacts (' + remainder.length + ')',
      count: remainder.reduce((sum, row) => sum + row.count, 0),
    });
  }
  return { total, slices };
}

const countStage = (counts: Map<string, number>, stage: string | null) => {
  const key = stage !== null && counts.has(stage) ? stage : 'Not recorded or unrecognized';
  counts.set(key, (counts.get(key) ?? 0) + 1);
};

export function summarizeExecutive(leads: readonly Lead[], policy: WorkflowPolicy, asOf: number,
  period: number | ExecutiveWindow) {
  const window = typeof period === 'number' ? executiveWindow(asOf, String(period)) : period;
  if (!window) throw new Error('Invalid Executive report period');
  const { start, end, comparison } = window;
  const days = Math.floor((end - start) / dayMs) + 1;
  const bucketSize = days > 7 ? Math.max(7, Math.ceil(days / 364) * 7) : 1;
  const buckets = Array.from({ length: Math.ceil(days / bucketSize) }, (_, index) => ({
    ...newActivity(), start: start + index * bucketSize * dayMs,
    end: Math.min(end, start + (index + 1) * bucketSize * dayMs - 1),
  }));
  // The trend line stays daily for up to about two months, so its shape is not lost in weekly totals.
  const trendSize = days <= 62 ? 1 : bucketSize;
  const trend = trendSize === bucketSize ? buckets : Array.from({ length: days }, (_, index) => ({
    ...newActivity(), start: start + index * dayMs, end: Math.min(end, start + (index + 1) * dayMs - 1),
  }));
  const current = newActivity();
  const previous = comparison && { ...comparison, ...newActivity() };
  const totals = { leads: 0, assigned: 0, firstUpdates: 0, openUnassigned: 0, opportunities: 0,
    followUps: 0, overdueFollowUps: 0, missingNextAction: 0 };
  const salesStages = new Map(policy.leadStages.map(stage => [stage, 0]));
  const workflowStages = new Map([...policy.activeStages, policy.closedStage].map(stage => [stage, 0]));
  const dealers = new Map<string, DealerComparison>();
  const sources = new Map<string | null, { source: string | null; current: number; previous: number }>();
  const seen = new Set<string>();
  const cohort: ExecutiveLead[] = [];
  const previousCohort: ExecutiveLead[] = [];
  const outcomes = new Map<string, number>();
  const vehicles = new Map(vehicleCategories.map(label => [label, 0]));
  const priorities = new Map([...phPicklists.leadPriority, 'Unrated', 'Other', 'Unavailable'].map(label => [label as string, 0]));

  for (const lead of leads) {
    if (lead.created > asOf || seen.has(lead.id)) continue;
    seen.add(lead.id);
    const inPeriod = lead.created >= start && lead.created <= end;
    const inPrevious = previous && lead.created >= previous.start && lead.created <= previous.end;
    if (!inPeriod && !inPrevious) continue;
    const source = sources.get(lead.source) ?? { source: lead.source, current: 0, previous: 0 };
    if (inPeriod) {
      current.created++;
      source.current++;
      buckets[Math.floor((lead.created - start) / (dayMs * bucketSize))].created++;
      if (trend !== buckets) trend[Math.floor((lead.created - start) / dayMs)].created++;
    } else if (inPrevious) {
      previous.created++;
      source.previous++;
    }
    sources.set(source.source, source);

    const first = lead.firstUpdate !== null && lead.firstUpdate <= asOf ? lead.firstUpdate : null;
    if (first !== null) {
      if (inPeriod && first >= start && first <= end) {
        current.updates++;
        buckets[Math.floor((first - start) / (dayMs * bucketSize))].updates++;
        if (trend !== buckets) trend[Math.floor((first - start) / dayMs)].updates++;
      } else if (inPrevious && first >= previous.start && first <= previous.end) {
        previous.updates++;
      }
    }

    const open = lead.enabled && lead.workflow !== null && lead.workflow !== policy.closedStage &&
      policy.activeStages.includes(lead.workflow);
    const inReview = lead.workflow === policy.reviewStage;
    const saleCheck = lead.attention && lead.reason === policy.verificationReason;
    const contacted = lead.outcome !== null && policy.contactedOutcomes.includes(lead.outcome);
    const latestFollowUp = lead.lastFollowUp !== null && lead.lastFollowUp <= asOf ? lead.lastFollowUp : null;
    const progressed = first !== null || latestFollowUp !== null || contacted;
    const recentActivity = (first !== null && first >= start && first <= end) ||
      (latestFollowUp !== null && latestFollowUp >= start && latestFollowUp <= end);
    const awaiting = open && !inReview && !saleCheck && !progressed;
    const opportunity = open && lead.stage === policy.opportunityStage;
    const followUp = open && !inReview && !saleCheck && contacted;
    const overdue = followUp && lead.nextDue !== null && lead.nextDue < asOf;
    const missingDate = followUp && lead.nextDue === null;
    const firstContactOverdue = Boolean(lead.dealer && awaiting && lead.firstDue !== null && lead.firstDue < asOf);

    const metrics = { assigned: lead.dealer !== null, open, updated: first !== null, activity: recentActivity,
      awaiting, opportunities: opportunity, followUps: followUp, overdue, missingDate, sold: lead.stage === 'Sold' };
    const priority = lead.priority === undefined ? 'Unavailable' : category(phPicklists.leadPriority, lead.priority, 'Unrated');
    const outcome = category(phPicklists.dealerOutcome, lead.outcome, 'No outcome recorded');
    const vehicle = vehicleCategory(lead.product);
    const record = { lead, first, metrics, outcome, priority, vehicle, firstContactOverdue,
      hotNeedsAction: open && priority === 'Hot' && (!lead.dealer || firstContactOverdue || overdue || missingDate) };
    if (!inPeriod) {
      previousCohort.push(record);
      continue;
    }
    cohort.push(record);
    totals.leads++;
    vehicles.set(vehicle, vehicles.get(vehicle)! + 1);
    totals.firstUpdates += Number(metrics.updated);
    totals.assigned += Number(metrics.assigned);
    totals.openUnassigned += Number(open && !lead.dealer);
    countStage(salesStages, lead.stage);
    countStage(workflowStages, lead.workflow);
    totals.opportunities += Number(opportunity);
    totals.followUps += Number(followUp);
    totals.overdueFollowUps += Number(overdue);
    totals.missingNextAction += Number(missingDate);
    if (lead.dealer) outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1);
    if (open) priorities.set(priority, (priorities.get(priority) ?? 0) + 1);

    if (!lead.dealer) continue;
    const row = dealers.get(lead.dealer.id) ?? { contact: lead.dealer, counts: newDealerCounts() };
    for (const key of Object.keys(metrics) as (keyof DealerCounts)[]) row.counts[key] += Number(metrics[key]);
    dealers.set(row.contact.id, row);
  }

  return {
    totals, dealers: [...dealers.values()], cohort, previousCohort,
    salesLabels: policy.leadStages, workflowLabels: [...policy.activeStages, policy.closedStage],
    outcomes: [...outcomes].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    vehicles: [...vehicles].map(([label, count]) => ({ label, count })),
    productRead: cohort.some(row => row.lead.product !== undefined),
    priorities: [...priorities].map(([label, count]) => ({ label, count })),
    activity: { start, end, asOf, current, previous, buckets, trend },
    sources: [...sources.values()].sort((a, b) =>
      b.current - a.current || b.previous - a.previous || (a.source ?? '').localeCompare(b.source ?? '')),
    salesStages: [...salesStages].map(([label, count]) => ({ label, count })),
    workflowStages: [...workflowStages].map(([label, count]) => ({ label, count })),
  };
}

export type ExecutiveReport = ReturnType<typeof summarizeExecutive>;
