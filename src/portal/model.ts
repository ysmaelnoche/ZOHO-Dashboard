import { manilaDay } from '../data/manila.js';
import { firstContactDue, pipeline, policy, type DealerLead, type PipelineRow } from '../dealer/data.js';

const dayMs = 86_400_000;
const minuteMs = 60_000;

/** A PH Dealer Follow-ups record: one call the dealer logged. */
export interface FollowUp {
  id: string;
  leadId: string;
  created: number;
  outcome: string | null;
  remarks: string | null;
  next: number | null;
}

export type OutcomeId = 'interested' | 'later' | 'noanswer' | 'bought' | 'no' | 'invalid' | 'assist';
export interface Outcome {
  id: OutcomeId;
  /** What the dealer reads. */
  label: string;
  help: string;
  ask: string;
  /**
   * The option as Zoho displays it. Follow-ups are saved with the displayed name: the field's
   * metadata lists a different internal value for "Contacted - Follow-up Needed", and saving
   * that value stores the wrong outcome (seen Dec 22 on a TEST lead).
   */
  crm: string;
  date: 'choose' | 'auto' | 'none';
}

export const outcomes: readonly Outcome[] = [
  { id: 'interested', label: 'Interested', help: 'Wants to buy, visit or get a quote', ask: 'When will you follow up?', crm: 'Contacted - Interested', date: 'choose' },
  { id: 'later', label: 'Call back later', help: 'Only agreed on a callback', ask: 'When should you call back?', crm: 'Contacted - Follow-up Needed', date: 'choose' },
  { id: 'noanswer', label: 'No answer', help: 'Nobody picked up', ask: 'We’ll remind you to try again', crm: 'No Answer', date: 'auto' },
  { id: 'bought', label: 'Bought a unit', help: 'The sale is done', ask: 'Which unit did they buy?', crm: 'Sale Reported', date: 'none' },
  { id: 'no', label: 'Not interested', help: 'They don’t want to buy', ask: 'What did they say?', crm: 'Not Interested', date: 'none' },
  { id: 'invalid', label: 'Wrong number', help: 'The number doesn’t work', ask: 'The number doesn’t work', crm: 'Invalid Contact', date: 'none' },
  { id: 'assist', label: 'I need help from TVS', help: 'Ask the TVS team about this customer', ask: 'What do you need?', crm: 'Assistance Needed', date: 'none' },
];
export const outcomeById = (id: OutcomeId) => outcomes.find(outcome => outcome.id === id)!;
export const reasons = ['Bought another brand', 'Price too high', 'Loan not approved', 'Just asking', 'Other'] as const;

export interface Draft {
  outcome: OutcomeId;
  /** Manila date, YYYY-MM-DD. */
  day: string | null;
  unit: string;
  reason: string;
  note: string;
}

export const dayStart = (day: string) => Date.parse(day + 'T00:00:00+08:00');
export const addDays = (day: string, count: number) => manilaDay(dayStart(day) + count * dayMs);
/** Next working day. Sunday is the only day skipped; the dealer can change the date. */
export function nextWorkingDay(day: string) {
  const next = addDays(day, 1);
  return new Date(dayStart(next) + 12 * 3_600_000).getUTCDay() === 0 ? addDays(next, 1) : next;
}
/** Reminders are set for 10:00 AM Manila time. */
export const reminderTime = (day: string) => day + 'T10:00:00+08:00';

/** What still has to be filled in, in words for the dealer. Null when the draft can be saved. */
export function draftProblem(draft: Draft, today: string): string | null {
  const outcome = outcomeById(draft.outcome);
  if (outcome.date !== 'none' && draft.day !== null &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(draft.day) || Number.isNaN(dayStart(draft.day)) || draft.day <= today)) return 'Choose a date after today.';
  if (outcome.date === 'choose' && draft.day === null) return 'Choose a date.';
  if (draft.outcome === 'bought' && !draft.unit.trim()) return 'Tell us which unit they bought.';
  if (draft.outcome === 'no' && !draft.reason) return 'Choose what they said.';
  if (draft.outcome === 'no' && draft.reason === 'Other' && !draft.note.trim()) return 'Write what they said.';
  if (draft.outcome === 'assist' && !draft.note.trim()) return 'Write what you need, so TVS can help.';
  return null;
}

/** The remarks Central CRM reads. The reason and unit go here because dealers have no field for them. */
export function remarksOf(draft: Draft): string | null {
  const note = draft.note.trim();
  const lead = draft.outcome === 'bought' ? 'Unit bought: ' + draft.unit.trim()
    : draft.outcome === 'no' ? 'Reason: ' + draft.reason : '';
  return [lead, note].filter(Boolean).join('. ') || null;
}

export type ListId = 'call' | 'follow' | 'bought' | 'lost';
export type Tone = 'late' | 'new' | 'today' | 'soft' | 'good' | 'lost';
export interface Customer {
  lead: DealerLead;
  list: ListId;
  tone: Tone;
  /** Short, for rows. */
  when: string;
  /** A full phrase, for the main card. */
  status: string;
  line: string;
  /** Share of the 1-hour first-call target already used (0 to 1). Null when there is no countdown. */
  used: number | null;
  badge: string | null;
}

const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', ...options });
const weekday = format({ weekday: 'short' });
const longWeekday = format({ weekday: 'long' });
const dayMonth = format({ day: 'numeric', month: 'short' });
const weekdayDay = format({ weekday: 'short', day: 'numeric', month: 'short' });
const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' });
export const timeText = (time: number) => clock.format(time);
export const dayText = (time: number) => dayMonth.format(time);
export const weekdayText = (time: number) => weekdayDay.format(time);

/** "Today, 9:05 AM", "Yesterday, 4:10 PM", "Thu, 17 Dec, 10:20 AM". */
export function momentText(time: number, now: number) {
  const day = manilaDay(time);
  const today = manilaDay(now);
  const prefix = day === today ? 'Today' : day === addDays(today, -1) ? 'Yesterday' : weekdayText(time);
  return prefix + ', ' + timeText(time);
}

function span(ms: number) {
  const minutes = Math.max(1, Math.round(ms / minuteMs));
  if (minutes < 60) return { short: minutes + ' min', long: minutes + (minutes === 1 ? ' minute' : ' minutes') };
  const hours = Math.floor(minutes / 60);
  return { short: hours + ' h', long: hours + (hours === 1 ? ' hour' : ' hours') };
}

/** Reasons that mean TVS has the next step, so the dealer should not be told to call again. */
const withTvs: Record<string, string> = {
  'Assistance Needed': 'TVS is helping',
  'Invalid Contact': 'TVS is checking the number',
};

/** Calls in a row that ended in No Answer, latest first. */
export function noAnswerStreak(history: readonly FollowUp[]) {
  let count = 0;
  for (const call of [...history].sort((a, b) => b.created - a.created)) {
    if (call.outcome !== 'No Answer') break;
    count++;
  }
  return count;
}

export const historyOf = (followUps: readonly FollowUp[], leadId: string) =>
  followUps.filter(call => call.leadId === leadId).sort((a, b) => a.created - b.created);

function describe(row: PipelineRow, history: readonly FollowUp[], now: number): Customer {
  const { lead, task, deadline } = row;
  const product = lead.customer?.product ?? null;
  const base = { lead, used: null, badge: null };
  const lineOf = (what: string) => product ? product + ', ' + what : what.charAt(0).toUpperCase() + what.slice(1);
  const last = lead.lastFollowUp ?? lead.created;

  if (task === 'sold') return { ...base, list: 'bought', tone: 'good', when: 'Last update ' + dayText(last), status: 'Sale confirmed by TVS', line: product ?? 'Unit not recorded', badge: 'Confirmed' };
  if (task === 'sale-check') return { ...base, list: 'bought', tone: 'good', when: 'Reported ' + dayText(last), status: 'TVS is checking this sale', line: product ?? 'Unit not recorded', badge: 'Checking' };
  if (task === 'lost') return { ...base, list: 'lost', tone: 'lost', when: lead.lossReason ?? 'No reason recorded', status: 'Closed by TVS', line: product ?? 'Unit not recorded', badge: dayText(last) };
  // The dealer has answered; Central CRM closes the lead and records the reason.
  if (lead.outcome === 'Not Interested') return { ...base, list: 'lost', tone: 'lost', when: 'TVS will close this', status: 'Not interested. TVS will close this customer.', line: product ?? 'Unit not recorded', badge: 'Checking' };

  const waiting = lead.attention && lead.reason !== null ? withTvs[lead.reason]
    : lead.outcome === 'Invalid Contact' ? withTvs['Invalid Contact'] : undefined;
  if (waiting && task !== 'first-contact') return { ...base, list: 'follow', tone: 'soft', when: waiting, status: waiting, line: lineOf('with TVS') };
  if (lead.outcome === 'No Answer' && noAnswerStreak(history) >= 2) {
    return { ...base, list: 'follow', tone: 'soft', when: 'With TVS', status: 'No answer twice. TVS will close this customer.', line: lineOf('no answer twice') };
  }

  if (task === 'first-contact') {
    const due = deadline ?? firstContactDue(lead);
    const total = Math.max(minuteMs, due - lead.created);
    const left = due - now;
    if (left < 0) {
      const late = span(-left);
      const old = -left >= dayMs;
      return { ...base, list: 'call', tone: 'late', used: 1, line: lineOf('new'),
        when: old ? 'Since ' + dayText(due) : late.short + ' late', status: old ? 'Waiting since ' + weekdayText(due) : late.long + ' late' };
    }
    const time = span(left);
    return { ...base, list: 'call', tone: 'new', used: Math.min(1, Math.max(0, 1 - left / total)), line: lineOf('new'),
      when: time.short + ' left', status: 'Call within ' + time.long };
  }
  if (task === 'follow-up' && deadline !== null) {
    if (deadline < now) {
      const age = now - deadline;
      const day = manilaDay(deadline);
      const sameDay = day === manilaDay(now);
      return { ...base, list: 'call', tone: 'late', used: 1, line: lineOf('follow-up'),
        when: 'Since ' + (sameDay ? timeText(deadline) : age < 6 * dayMs ? weekday.format(deadline) : dayText(deadline)),
        status: 'Follow-up was due ' + (sameDay ? 'at ' + timeText(deadline) : day === addDays(manilaDay(now), -1) ? 'yesterday' : age < 6 * dayMs ? longWeekday.format(deadline) : dayText(deadline)) };
    }
    return { ...base, list: 'call', tone: 'today', when: timeText(deadline), status: 'Follow-up today at ' + timeText(deadline), line: lineOf('follow-up') };
  }
  if (task === 'set-date') return { ...base, list: 'call', tone: 'today', when: 'No date yet', status: 'Interested, but no next call is set', line: lineOf('interested') };
  if (task === 'flagged') return { ...base, list: 'call', tone: 'late', when: 'Flagged', status: lead.reason ? 'TVS flagged this: ' + lead.reason : 'TVS flagged this customer', line: lineOf('flagged by TVS') };
  return { ...base, list: 'follow', tone: 'soft', when: deadline === null ? 'No date set' : 'Call on ' + weekdayText(deadline),
    status: deadline === null ? 'No next call is set' : 'Next call on ' + weekdayText(deadline),
    line: lineOf(lead.outcome === policy.interestedOutcome ? 'interested' : lead.outcome === 'No Answer' ? 'no answer yet' : 'follow-up') };
}

/**
 * The dealer's customers in four plain lists. The rules are the current dealer dashboard's
 * pipeline(): this only renames the lanes and moves customers whose next step is with TVS
 * (wrong number, help asked, not interested, no answer twice) out of "To call".
 */
export function customers(leads: readonly DealerLead[], followUps: readonly FollowUp[], now: number): Customer[] {
  const byLead = new Map<string, FollowUp[]>();
  for (const call of followUps) byLead.set(call.leadId, [...byLead.get(call.leadId) ?? [], call]);
  return pipeline(leads, now).map(row => describe(row, byLead.get(row.lead.id) ?? [], now));
}

/** Customers the dealer has finished today: updated today and no longer waiting for a call. */
export function doneToday(list: readonly Customer[], now: number) {
  const today = manilaDay(now);
  return list.filter(item => item.list !== 'call' && item.lead.lastFollowUp !== null &&
    item.lead.lastFollowUp <= now && manilaDay(item.lead.lastFollowUp) === today).length;
}

/** The lead as it will look once the existing CRM workflows have processed the follow-up. */
export function applyDraft(lead: DealerLead, draft: Draft, now: number): DealerLead {
  const outcome = outcomeById(draft.outcome);
  const attention: Partial<Record<OutcomeId, string>> = { bought: policy.verificationReason, invalid: 'Invalid Contact', assist: 'Assistance Needed' };
  const reason = attention[draft.outcome] ?? null;
  return { ...lead, outcome: outcome.crm, lastFollowUp: now, firstUpdate: lead.firstUpdate ?? now,
    nextDue: outcome.date !== 'none' && draft.day ? Date.parse(reminderTime(draft.day)) : null,
    attention: reason !== null, reason };
}

/** Customers in the period who are, or got past, interested. */
export function interestedCount(leads: readonly DealerLead[]) {
  return leads.filter(lead => lead.outcome === policy.interestedOutcome || lead.outcome === 'Sale Reported' ||
    lead.stage === policy.opportunityStage || lead.stage === 'Sold').length;
}

export function productCounts(leads: readonly DealerLead[], limit = 5) {
  const counts = new Map<string, number>();
  for (const lead of leads) {
    const product = lead.customer?.product?.trim();
    if (product) counts.set(product, (counts.get(product) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, limit);
}

export interface CalendarDay { day: number; count: number; state: 'past' | 'today' | 'future' }
/** Calls logged on each day of the current Manila month, and the blank cells before a Monday start. */
export function callCalendar(followUps: readonly FollowUp[], now: number) {
  const today = manilaDay(now);
  const month = today.slice(0, 7);
  const [year, number] = month.split('-').map(Number);
  const length = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const blanks = (new Date(Date.UTC(year, number - 1, 1)).getUTCDay() + 6) % 7;
  const counts = new Map<string, number>();
  for (const call of followUps) counts.set(manilaDay(call.created), (counts.get(manilaDay(call.created)) ?? 0) + 1);
  const days: CalendarDay[] = Array.from({ length }, (_, index) => {
    const date = month + '-' + String(index + 1).padStart(2, '0');
    return { day: index + 1, count: counts.get(date) ?? 0, state: date === today ? 'today' : date < today ? 'past' : 'future' };
  });
  return { blanks, days, total: days.reduce((sum, day) => sum + day.count, 0),
    label: new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', month: 'long' }).format(now) };
}

export const initials = (name: string | null) => {
  const words = (name ?? '').match(/[\p{L}\p{N}]+/gu) ?? [];
  return ((words[0]?.[0] ?? '?') + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase();
};
export const nameOf = (lead: DealerLead) => lead.name ?? 'Customer with no name';
export const dialable = (phone: string) => phone.replace(/[^\d+]/g, '');
