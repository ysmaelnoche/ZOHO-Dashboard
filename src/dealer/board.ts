import { byId, escape, when } from '../ui/common.js';
import { pipeline, type DealerLead, type Lane, type PipelineRow, type Task } from './data.js';

// The dealer's own pipeline: what needs their action, the customers they are working on, and
// their sales. Only the dealer's assigned leads; leads with Central CRM are not shown.
const lanes: Record<Lane, { title: string; note: string; empty: string }> = {
  action: { title: 'Needs your action', note: 'New leads to contact, follow-ups due today or overdue',
    empty: 'Nothing needs your action right now.' },
  progress: { title: 'Opportunities in progress', note: 'Customers you have contacted, with nothing due or overdue',
    empty: 'No customers in progress.' },
  sold: { title: 'Sold · my customers', note: 'Sales you reported and sales verified by Central CRM, all time',
    empty: 'No sales yet. A lead appears here as soon as you report the sale.' },
  lost: { title: 'Lost', note: 'Leads that did not buy, with the reason Central CRM recorded, all time',
    empty: 'No lost leads.' },
};
const tasks: Record<Task, [string, string]> = {
  'first-contact': ['Make first contact', 'Call the customer and record your first update on the lead.'],
  'follow-up': ['Follow-up due', 'Contact the customer and record the follow-up on the lead.'],
  'set-date': ['Set next follow-up date', 'The customer is interested. Set the date of your next follow-up on the lead.'],
  flagged: ['Flagged for your action', 'Check the reason and update the lead.'],
  'sale-check': ['Sale reported · being verified', 'Central CRM is verifying your sale. Keep the proof of sale ready.'],
  scheduled: ['Next follow-up scheduled', 'Follow up on the date set.'],
  'no-date': ['No follow-up date', 'Update the lead when anything changes.'],
  sold: ['Sold · verified', 'Your customer.'],
  lost: ['Lost', 'This lead is closed.'],
};
const actionParts: Partial<Record<Task, string>> = {
  'first-contact': 'new to contact', 'follow-up': 'follow-ups due', flagged: 'flagged', 'set-date': 'need a next date',
};
const soldParts: Partial<Record<Task, string>> = { 'sale-check': 'being verified', sold: 'verified' };
const reasonLabels = new Map([
  ['First Contact Overdue', 'First contact is overdue'], ['Follow-up Overdue', 'Follow-up is overdue'],
  ['Assistance Needed', 'Needs help'], ['Invalid Contact', 'Invalid contact details'], ['Sale Verification', 'Sale needs checking'],
]);
const reasonLabel = (value: string | null) => reasonLabels.get(value ?? '') ?? (value?.trim() || 'Reason not recorded');
export const leadName = (lead: DealerLead) => lead.name ?? 'Name unavailable';
const searchText = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');
const pageSize = 4;

function title(row: PipelineRow, asOf: number) {
  const late = row.deadline !== null && row.deadline < asOf;
  if (row.task === 'first-contact' && late) return 'First contact overdue';
  if (row.task === 'follow-up' && late) return 'Follow-up overdue';
  if (row.task === 'follow-up') return 'Follow-up due today';
  return tasks[row.task][0];
}

export function reviewButton(lead: DealerLead) {
  return '<button type="button" class="review" data-record="' + escape(lead.id) + '" aria-label="Review ' +
    escape(leadName(lead)) + '">Review</button>';
}

function card(row: PipelineRow, asOf: number) {
  const { lead } = row;
  const late = row.deadline !== null && row.deadline < asOf;
  const badge = row.lane === 'action' ? (row.critical ? 'Critical' : 'Due')
    : row.lane === 'sold' ? (row.task === 'sale-check' ? 'Being verified' : 'Sold')
    : row.lane === 'lost' ? lead.stage ?? 'Lost' : lead.stage ?? 'Stage not recorded';
  const customer = lead.customer;
  const facts = row.lane === 'lost'
    ? '<dt>Loss reason</dt><dd>' + escape(lead.lossReason ?? 'Not recorded') + '</dd>' +
      '<dt>Latest update</dt><dd>' + escape(lead.outcome ?? 'None yet') + '</dd>' +
      '<dt>Last update</dt><dd>' + escape(lead.lastFollowUp === null ? 'Not recorded' : when(lead.lastFollowUp)) + '</dd>'
    : row.lane === 'sold'
    ? (customer?.phone ? '<dt>Phone</dt><dd><a href="tel:' + escape(customer.phone.replace(/[^\d+]/g, '')) + '">' + escape(customer.phone) + '</a></dd>' : '') +
      (customer?.product ? '<dt>Product</dt><dd>' + escape(customer.product) + '</dd>' : '') +
      (customer?.city ? '<dt>City</dt><dd>' + escape(customer.city) + '</dd>' : '') +
      '<dt>' + (row.task === 'sale-check' ? 'Reported' : 'Last update') + '</dt><dd>' +
      escape(lead.lastFollowUp === null ? 'Not recorded' : when(lead.lastFollowUp)) + '</dd>'
    : '<dt>' + (row.lane === 'action' ? 'Due' : 'Next follow-up') + '</dt><dd>' +
      escape(row.deadline === null ? 'Not set' : when(row.deadline)) + (late ? ' · Past due' : '') + '</dd>' +
      '<dt>Latest update</dt><dd>' + escape(lead.outcome ?? 'None yet') + '</dd>';
  const reason = lead.attention && row.lane === 'action' ? '<small class="lane-extra">Why: ' + escape(reasonLabel(lead.reason)) + '</small>' : '';
  return '<li><div class="lane-card-top"><strong class="lead-name">' + escape(leadName(lead)) + '</strong><span class="priority' +
    (row.critical ? ' critical' : '') + '">' + escape(badge) + '</span></div>' +
    (row.lane === 'lost' ? '' : row.lane === 'sold' ? (row.task === 'sale-check' ? '<strong>' + escape(title(row, asOf)) + '</strong>' : '') : '<strong>' + escape(title(row, asOf)) + '</strong>') +
    '<dl class="lane-record">' + facts + '</dl>' + reason + reviewButton(lead) + '</li>';
}

export class DealerBoard {
  private rows: PipelineRow[] = [];
  private asOf = 0;
  private pages: Record<Lane, number> = { action: 0, progress: 0, sold: 0, lost: 0 };
  private readonly search = byId<HTMLInputElement>('lead-search');

  constructor() {
    this.search.addEventListener('input', () => this.refresh());
    byId('lanes').addEventListener('click', event => {
      const button = (event.target as Element).closest<HTMLButtonElement>('button[data-lane]');
      if (!button) return;
      const lane = button.dataset.lane as Lane;
      const step = Number(button.dataset.step);
      this.pages[lane] += step;
      const prefix = '[data-lane="' + lane + '"]';
      this.render(prefix + '[data-step="' + step + '"]', prefix + '[data-step="' + -step + '"]');
    });
  }

  /** The dealer's pipeline across all dates. */
  load(leads: readonly DealerLead[], asOf: number) {
    this.rows = pipeline(leads, asOf);
    this.asOf = asOf;
    this.refresh();
    return this.rows;
  }

  rowFor(id: string) {
    return this.rows.find(row => row.lead.id === id);
  }

  describe(row: PipelineRow) {
    return { title: title(row, this.asOf), action: tasks[row.task][1],
      reason: row.lead.attention && row.lane === 'action' ? reasonLabel(row.lead.reason) : null };
  }

  private refresh(focus?: string) {
    this.pages = { action: 0, progress: 0, sold: 0, lost: 0 };
    this.render(focus);
  }

  private render(focus?: string, alternate?: string) {
    const search = searchText(this.search.value);
    const rows = search ? this.rows.filter(row => row.lead.name && searchText(row.lead.name).includes(search)) : this.rows;
    byId('match-count').textContent = search ? rows.length + (rows.length === 1 ? ' matching lead' : ' matching leads') : '';
    byId('lanes').innerHTML = (Object.keys(lanes) as Lane[]).map(lane => {
      const { title: label, note, empty } = lanes[lane];
      const matching = rows.filter(row => row.lane === lane);
      const from = Math.min(this.pages[lane] * pageSize, Math.max(0, matching.length - 1));
      const visible = matching.slice(from, from + pageSize);
      const critical = matching.filter(row => row.critical).length;
      const parts = lane === 'action' ? actionParts : lane === 'sold' ? soldParts : {};
      const breakdown = matching.length ? (Object.keys(parts) as Task[])
        .map(task => [matching.filter(row => row.task === task).length, parts[task]] as const)
        .filter(([count]) => count > 0).map(([count, words]) => count + ' ' + words).join(' · ') : '';
      const pageButton = (step: number, word: string, disabled: boolean) =>
        '<button type="button" data-lane="' + lane + '" data-step="' + step + '" aria-label="' + word + ' leads for ' + escape(label) + '"' +
        (disabled ? ' disabled' : '') + '>' + word + '</button>';
      const pager = matching.length > pageSize ? '<div class="pagination lane-pager"><span role="status">' +
        (from + 1) + '–' + (from + visible.length) + ' of ' + matching.length + '</span>' +
        pageButton(-1, 'Previous', from === 0) + pageButton(1, 'Next', from + pageSize >= matching.length) + '</div>' : '';
      const content = visible.length ? '<ul>' + visible.map(row => card(row, this.asOf)).join('') + '</ul>' + pager :
        '<p class="lane-empty">' + (search ? 'No leads in this lane match your search.' : empty) + '</p>';
      return '<section class="lane-' + lane + '" aria-labelledby="lane-' + lane + '"><header class="lane-head"><h3 id="lane-' + lane + '">' +
        escape(label) + '</h3><span class="lane-count">' + matching.length +
        (critical ? ' · <strong class="critical-text">' + critical + ' critical</strong>' : '') + '</span>' +
        '<small class="lane-note">' + escape(note) + '</small>' +
        (breakdown ? '<small class="lane-breakdown">' + escape(breakdown) + '</small>' : '') + '</header>' + content + '</section>';
    }).join('');
    if (focus) {
      const target = document.querySelector<HTMLElement>(focus);
      if (target && !target.matches(':disabled')) target.focus();
      else if (alternate) document.querySelector<HTMLElement>(alternate)?.focus();
    }
  }
}
