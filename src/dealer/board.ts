import { manilaDay } from '../data/manila.js';
import { summarize } from '../data/dashboard.js';
import type { Desk, Handoff, IssueKind, Lead } from '../data/dashboard.js';
import { byId, escape, when } from '../ui/common.js';
import { policy } from './data.js';

// Same lanes, issue types, priority and deadline rules as the Central CRM Handoff Board
// (src/ui/dashboard.ts), worded for the dealer. The data comes from the unchanged summarize().
const deskLabels: Record<Desk, string> = {
  intake: 'Lead review & assignment', contact: 'Dealer contact', verification: 'Sale checks',
};
const issues: Record<IssueKind, [string, string]> = {
  'central-review': ['Waiting for Central CRM', 'Central CRM is reviewing this lead. No action is needed from you yet.'],
  unassigned: ['No dealer assigned', 'Central CRM will confirm the dealer for this lead.'],
  'first-update': ['Awaiting your first update', 'Contact the customer and record your first update on the lead.'],
  'follow-up': ['Follow-up due', 'Contact the customer and record the follow-up on the lead.'],
  'missing-follow-up': ['Interested, no follow-up date', 'Set the date of your next follow-up on the lead.'],
  verification: ['Sale needs checking', 'Central CRM is checking your sale report. Keep the proof of sale ready.'],
  attention: ['Needs attention', 'Check the reason and update the lead.'],
  unmapped: ['Work status needs checking', 'Tell Central CRM, because the lead status looks wrong.'],
};
const reasonLabels = new Map([
  ['First Contact Overdue', 'First contact is overdue'], ['Follow-up Overdue', 'Follow-up is overdue'],
  ['Assistance Needed', 'Needs help'], ['Invalid Contact', 'Invalid contact details'], ['Sale Verification', 'Sale needs checking'],
]);
const reasonLabel = (value: string | null) => reasonLabels.get(value ?? '') ?? (value?.trim() || 'Reason not recorded');
export const leadName = (lead: Lead) => lead.name ?? 'Name unavailable';
const searchText = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');
type IssueFilter = '' | IssueKind | 'overdue' | 'due-today';
type Sort = 'priority' | 'deadline';
const pageSize = 3;

function title(row: Handoff, asOf: number) {
  if (row.kinds[0] === 'first-update' && row.deadline !== null && row.deadline < asOf) {
    return row.deadline === row.lead.firstDue ? 'First update overdue' : 'Scheduled action overdue';
  }
  if (row.kinds[0] === 'follow-up' && row.deadline !== null && row.deadline < asOf) return 'Follow-up overdue';
  return issues[row.kinds[0]][0];
}

export function reviewButton(lead: Lead) {
  return '<button type="button" class="review" data-record="' + escape(lead.id) + '" aria-label="Review ' +
    escape(leadName(lead)) + '">Review</button>';
}

function card(row: Handoff, asOf: number) {
  const issue = title(row, asOf);
  const status = row.deadline !== null && row.deadline < asOf ? ' · Past due' : '';
  const reason = row.lead.attention ? reasonLabel(row.lead.reason) : '';
  const additional = row.kinds.slice(1).filter(kind => kind !== 'attention').map(kind => issues[kind][0]).join(' · ');
  return '<li><div class="lane-card-top"><strong class="lead-name">' + escape(leadName(row.lead)) +
    '</strong><span class="priority' + (row.critical ? ' critical' : '') + '">' + (row.critical ? 'Critical' : 'Review') + '</span></div>' +
    '<strong>' + escape(issue) + '</strong><dl class="lane-record"><dt>Due</dt><dd>' + escape(when(row.deadline)) + status +
    '</dd><dt>Stage</dt><dd>' + escape(row.lead.stage ?? 'Not recorded') + '</dd><dt>Latest update</dt><dd>' +
    escape(row.lead.outcome ?? 'None yet') + '</dd></dl>' +
    (additional ? '<small class="lane-extra">' + escape(additional) + '</small>' : '') +
    (reason && reason !== issue ? '<small class="lane-extra">Why it needs attention: ' + escape(reason) + '</small>' : '') +
    '<p class="lane-action">' + escape(issues[row.kinds[0]][1]) + '</p>' + reviewButton(row.lead) + '</li>';
}

export class DealerBoard {
  private queue: Handoff[] = [];
  private asOf = 0;
  private issue: IssueFilter = '';
  private critical = false;
  private sort: Sort = 'priority';
  private pages: Record<Desk, number> = { intake: 0, contact: 0, verification: 0 };
  private readonly search = byId<HTMLInputElement>('lead-search');
  private readonly issueSelect = byId<HTMLSelectElement>('issue');

  constructor() {
    const options: [IssueFilter, string][] = [['', 'All issues'], ['overdue', 'Overdue actions'], ['due-today', 'Due later today'],
      ...(Object.keys(issues) as IssueKind[]).filter(key => key !== 'unassigned')
        .map((key): [IssueFilter, string] => [key, issues[key][0]])];
    this.issueSelect.replaceChildren(...options.map(([key, label]) => new Option(label, key)));
    this.search.addEventListener('input', () => this.refresh());
    this.issueSelect.addEventListener('change', () => { this.issue = this.issueSelect.value as IssueFilter; this.refresh(); });
    byId<HTMLSelectElement>('task-sort').addEventListener('change', event => {
      this.sort = (event.target as HTMLSelectElement).value as Sort;
      this.refresh();
    });
    byId('critical-only').addEventListener('click', () => { this.critical = !this.critical; this.refresh('#critical-only'); });
    byId('lanes').addEventListener('click', event => {
      const button = (event.target as Element).closest<HTMLButtonElement>('button[data-desk]');
      if (!button) return;
      const desk = button.dataset.desk as Desk;
      const step = Number(button.dataset.step);
      this.pages[desk] += step;
      const prefix = '[data-desk="' + desk + '"]';
      this.render(prefix + '[data-step="' + step + '"]', prefix + '[data-step="' + -step + '"]');
    });
  }

  /** Work queue across all dates, like the Handoff Board. */
  load(leads: readonly Lead[], asOf: number) {
    this.queue = summarize(leads, policy, asOf, 1).queue;
    this.asOf = asOf;
    this.refresh();
    return this.queue;
  }

  rowFor(id: string) {
    return this.queue.find(row => row.lead.id === id);
  }

  describe(row: Handoff) {
    return { title: title(row, this.asOf), action: issues[row.kinds[0]][1],
      reason: row.lead.attention ? reasonLabel(row.lead.reason) : null };
  }

  private refresh(focus?: string) {
    this.pages = { intake: 0, contact: 0, verification: 0 };
    this.render(focus);
  }

  private render(focus?: string, alternate?: string) {
    const search = searchText(this.search.value);
    const deadline = (item: Handoff) => item.deadline ?? Infinity;
    const priorityOrder = (a: Handoff, b: Handoff) =>
      Number(b.critical) - Number(a.critical) || deadline(a) - deadline(b) || a.lead.created - b.lead.created;
    const today = manilaDay(this.asOf);
    const rows = this.queue.filter(row => {
      if (this.critical && !row.critical) return false;
      if (search && (!row.lead.name || !searchText(row.lead.name).includes(search))) return false;
      switch (this.issue) {
        case 'overdue': return row.deadline !== null && row.deadline < this.asOf;
        case 'due-today': return row.deadline !== null && row.deadline >= this.asOf && manilaDay(row.deadline) === today;
        case '': return true;
        default: return row.kinds.includes(this.issue);
      }
    }).sort((a, b) => this.sort === 'deadline' ? deadline(a) - deadline(b) || priorityOrder(a, b) : priorityOrder(a, b));

    byId('critical-only').setAttribute('aria-pressed', String(this.critical));
    byId('match-count').textContent = rows.length + (rows.length === 1 ? ' matching lead' : ' matching leads');
    byId('lanes').innerHTML = (Object.keys(deskLabels) as Desk[]).map(desk => {
      const label = deskLabels[desk];
      const matching = rows.filter(row => row.desk === desk);
      const from = Math.min(this.pages[desk] * pageSize, Math.max(0, matching.length - 1));
      const visible = matching.slice(from, from + pageSize);
      const critical = matching.filter(row => row.critical).length;
      const pageButton = (step: number, word: string, disabled: boolean) =>
        '<button type="button" data-desk="' + desk + '" data-step="' + step + '" aria-label="' + word + ' leads for ' + escape(label) + '"' +
        (disabled ? ' disabled' : '') + '>' + word + '</button>';
      const pager = matching.length > pageSize ? '<div class="pagination lane-pager"><span role="status">' +
        (from + 1) + '–' + (from + visible.length) + ' of ' + matching.length + '</span>' +
        pageButton(-1, 'Previous', from === 0) + pageButton(1, 'Next', from + pageSize >= matching.length) + '</div>' : '';
      const filtered = search || this.issue || this.critical;
      const empty = filtered ? 'No leads in this lane match your filters.' :
        desk === 'verification' ? 'No sale reports being checked.' : desk === 'intake' ? 'No leads with Central CRM.' : 'No leads waiting for you.';
      const content = visible.length ? '<ul>' + visible.map(row => card(row, this.asOf)).join('') + '</ul>' + pager :
        '<p class="lane-empty">' + empty + '</p>';
      return '<section aria-labelledby="desk-' + desk + '"><header class="lane-head"><h3 id="desk-' + desk + '">' + escape(label) +
        '</h3><span>' + matching.length + (matching.length === 1 ? ' lead' : ' leads') +
        (critical ? ' · <strong class="critical-text">' + critical + ' critical</strong>' : '') + '</span></header>' + content + '</section>';
    }).join('');
    if (focus) {
      const target = document.querySelector<HTMLElement>(focus);
      if (target && !target.matches(':disabled')) target.focus();
      else if (alternate) document.querySelector<HTMLElement>(alternate)?.focus();
    }
  }
}
