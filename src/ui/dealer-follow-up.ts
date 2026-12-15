import type { LeadSnapshot } from '../data/dashboard.js';
import { actionLabels, countDeadlines, planDealerFollowUps, timingLabels } from '../data/dealer-follow-up.js';
import type { DealerFollowUp } from '../data/dealer-follow-up.js';
import type { Audience, EscalationRequest, EscalationResult, ExecuteEscalation } from '../data/escalation.js';
import { quantity, renderDealerFollowUpEmail } from '../data/dealer-follow-up-email.js';
import { byId, escape, table, when } from './common.js';

const count = new Intl.NumberFormat('en-PH');
function emailDraft(group: DealerFollowUp) {
  const { dealer, items } = group;
  return '<section class="follow-up-preview-item" aria-label="' + escape(dealer.name + ' preview') + '">' +
    '<h3>' + escape(dealer.name) + '</h3><article class="follow-up-email" aria-label="Dealer email draft">' +
    renderDealerFollowUpEmail(group) + '</article>' +
    '<details><summary>View leads and deadlines</summary>' +
    table('Internal lead details', ['Lead', 'Next step', 'Deadline status', 'Manila deadline'], items.map(item =>
      [item.lead.name ?? 'Name unavailable', actionLabels[item.action], timingLabels[item.timing], when(item.deadline)])) +
    '</details></section>';
}

export class DealerFollowUpPreview {
  private readonly dialog = byId<HTMLDialogElement>('dealer-request');
  private readonly includeUpcoming = byId<HTMLInputElement>('dealer-request-upcoming');
  private readonly selectAll = byId<HTMLInputElement>('dealer-request-all');
  private readonly list = byId('dealer-request-list');
  private readonly previewButton = byId<HTMLButtonElement>('dealer-request-preview');
  private readonly status = byId('dealer-request-status');
  private readonly drafts = byId('dealer-request-drafts');
  private readonly sendActions = byId('dealer-dispatch');
  private readonly audience = byId<HTMLSelectElement>('dealer-dispatch-audience');
  private readonly reviewRecipients = byId<HTMLButtonElement>('dealer-dispatch-review');
  private readonly confirmedSend = byId<HTMLButtonElement>('dealer-dispatch-send');
  private readonly sendStatus = byId('dealer-dispatch-status');
  private readonly sendResults = byId('dealer-dispatch-results');
  private readonly selected = new Set<string>();
  private groups: DealerFollowUp[] = [];
  private confirmation?: string;
  private busy = false;

  constructor(getSnapshot: () => LeadSnapshot | undefined, private readonly getExecute: () => ExecuteEscalation | undefined,
    private readonly getOpenRequest: () => ((id: string) => Promise<boolean>) | undefined) {
    byId('analysis').addEventListener('click', event => {
      if (!(event.target instanceof Element) || !event.target.closest('#request-dealer-follow-up')) return;
      const snapshot = getSnapshot();
      if (!snapshot) return;
      this.groups = planDealerFollowUps(snapshot);
      this.selected.clear();
      this.includeUpcoming.checked = false;
      this.audience.value = 'dealer';
      this.sendActions.hidden = !this.getExecute();
      byId('dealer-request-mode').textContent = this.sendActions.hidden ? 'Preview only. Email sending is off.' :
        'Review recipients and confirm before Zoho sends email.';
      this.renderList();
      this.dialog.showModal();
      this.dialog.scrollTop = 0;
    });
    this.includeUpcoming.addEventListener('change', () => this.renderList());
    this.selectAll.addEventListener('change', () => {
      this.selected.clear();
      if (this.selectAll.checked) for (const group of this.eligible()) this.selected.add(group.dealer.id);
      this.list.querySelectorAll<HTMLInputElement>('input').forEach(input => { input.checked = this.selectAll.checked; });
      this.syncSelection();
    });
    this.list.addEventListener('change', event => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement)) return;
      if (input.checked) this.selected.add(input.value);
      else this.selected.delete(input.value);
      this.syncSelection();
    });
    this.previewButton.addEventListener('click', () => {
      this.drafts.innerHTML = '<h3 tabindex="-1">Email drafts</h3><p>Review the message and lead details for each selected dealer contact.</p>' +
        this.eligible().filter(group => this.selected.has(group.dealer.id)).map(emailDraft).join('');
      this.drafts.hidden = false;
      this.drafts.querySelector('h3')?.focus();
    });
    this.audience.addEventListener('change', () => this.clearConfirmation());
    this.reviewRecipients.addEventListener('click', () => void this.dispatch('preview'));
    this.confirmedSend.addEventListener('click', () => void this.dispatch('send'));
    this.dialog.addEventListener('cancel', event => { if (this.busy) event.preventDefault(); });
    this.dialog.addEventListener('close', () => {
      this.groups = [];
      this.selected.clear();
      this.list.replaceChildren();
      this.drafts.replaceChildren();
      this.clearConfirmation();
    });
  }

  private eligible() {
    return this.includeUpcoming.checked ? this.groups :
      this.groups.map(group => ({ ...group, items: group.items.filter(item => item.timing !== 'upcoming') }))
        .filter(group => group.items.length);
  }

  private renderList() {
    const eligible = this.eligible();
    const visible = new Set(eligible.map(({ dealer }) => dealer.id));
    for (const id of this.selected) if (!visible.has(id)) this.selected.delete(id);
    this.list.innerHTML = eligible.length ? eligible.map(({ dealer, items }) => {
      const totals = countDeadlines(items);
      const missing = items.filter(item => item.action !== 'follow-up').length;
      const summary = Object.entries(totals).filter(([, value]) => value).map(([key, value]) =>
        count.format(value) + ' ' + timingLabels[key as keyof typeof timingLabels].toLowerCase()).join(' · ');
      return '<li><label><input type="checkbox" value="' + escape(dealer.id) + '"' +
        (this.selected.has(dealer.id) ? ' checked' : '') + '><span><strong>' + escape(dealer.name) +
        '</strong><small>' + count.format(missing) + ' missing outcomes · ' + quantity(items.length - missing, 'follow-up') +
        '</small><small>' + escape(summary) + '</small></span><strong>' + quantity(items.length, 'lead') + '</strong></label></li>';
    }).join('') : '<li class="empty">' + (this.groups.length ? 'Only upcoming work matches. Include upcoming follow-ups to see it.' :
      'No assigned leads need an outcome or a scheduled follow-up.') + '</li>';
    this.includeUpcoming.disabled = !this.groups.some(group => group.items.some(item => item.timing === 'upcoming'));
    this.syncSelection();
  }

  private syncSelection() {
    const eligible = this.eligible();
    const selected = eligible.filter(group => this.selected.has(group.dealer.id));
    this.selectAll.checked = eligible.length > 0 && selected.length === eligible.length;
    this.selectAll.disabled = !eligible.length;
    this.selectAll.indeterminate = selected.length > 0 && selected.length < eligible.length;
    this.previewButton.disabled = !selected.length;
    this.reviewRecipients.disabled = !selected.length;
    this.clearConfirmation();
    this.status.textContent = quantity(selected.length, 'dealer contact') + ' selected · ' +
      quantity(selected.reduce((total, group) => total + group.items.length, 0), 'lead');
    this.drafts.hidden = true;
    this.drafts.replaceChildren();
  }

  private clearConfirmation() {
    this.confirmation = undefined;
    this.confirmedSend.hidden = true;
    this.sendStatus.textContent = '';
    this.sendResults.replaceChildren();
  }

  private async dispatch(operation: EscalationRequest['operation']) {
    const execute = this.getExecute();
    if (!execute || this.busy || !this.selected.size || (operation === 'send' && !this.confirmation)) return;
    const request = { operation, audience: this.audience.value as Audience, dealerIds: [...this.selected],
      includeUpcoming: this.includeUpcoming.checked, confirmation: this.confirmation };
    this.clearConfirmation();
    const controls = Array.from(this.dialog.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input,button,select'));
    const enabled = controls.filter(control => !control.disabled);
    this.busy = true;
    this.sendActions.setAttribute('aria-busy', 'true');
    enabled.forEach(control => { control.disabled = true; });
    this.sendStatus.textContent = operation === 'send' ? 'Submitting to Zoho…' : 'Checking current leads and recipients…';
    try {
      this.showDispatchResult(await execute(request));
    } finally {
      this.busy = false;
      this.sendActions.removeAttribute('aria-busy');
      enabled.forEach(control => { control.disabled = false; });
      if (!this.confirmedSend.hidden) this.confirmedSend.focus();
      else this.reviewRecipients.focus();
    }
  }

  private showDispatchResult(result: EscalationResult) {
    if (result.code === 'error') {
      this.sendStatus.textContent = result.message;
      return;
    }
    const omitted = result.skipped ? ' · ' + quantity(result.skipped, 'lead') + ' skipped because the recipient could not be verified' : '';
    if (result.code === 'preview') {
      this.confirmation = result.confirmation;
      this.sendStatus.textContent = (result.pilot ? 'Test send · ' : '') + quantity(result.recipients.length, 'recipient') + omitted;
      this.sendResults.innerHTML = table('Verified email recipients', ['Recipient', 'Verified address', 'Dealers', 'Leads', 'Needs attention'],
        result.recipients.map(row => [row.name, row.email, row.dealers.join(', '), count.format(row.leads),
          count.format(row.missingOutcomes) + ' missing outcomes · ' + count.format(row.pastDue) + ' past due']));
      this.confirmedSend.textContent = result.pilot ? 'Confirm and send test email' : 'Confirm and send';
      this.confirmedSend.hidden = false;
      return;
    }
    const statuses = {
      accepted: 'Accepted by Zoho', rejected: 'Rejected by Zoho', unknown: 'Send outcome unknown',
      duplicate: 'Already logged today', 'log-unavailable': 'Log unavailable. Email withheld.',
      'day-changed': 'Manila date changed. Email withheld.',
    };
    this.sendStatus.textContent = 'Batch finished' + omitted + '. Review results before sending again.';
    this.sendResults.innerHTML = table('Request results', ['Recipient', 'Leads', 'Status', 'Request reference'],
      result.results.map(row => [row.name, count.format(row.leads),
        (statuses[row.status] ?? 'Check request log') + (row.logPending ? ' · log update pending' : ''), row.reference ?? '—']));
    const open = this.getOpenRequest();
    if (!open) return;
    const cells = this.sendResults.querySelectorAll<HTMLTableCellElement>('tbody td:last-child');
    result.results.forEach((row, index) => {
      if (!row.reference) return;
      const reference = row.reference;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'review';
      button.textContent = 'Open request';
      button.setAttribute('aria-label', 'Open request ' + reference);
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          if (await open(reference)) return;
          throw new Error('Zoho could not open the request');
        } catch {
          this.sendStatus.textContent = 'Zoho could not open the request. Look up reference ' + reference + ' in PH Dealer Escalations.';
        } finally {
          button.disabled = false;
        }
      });
      cells[index]?.append(' ', button);
    });
  }
}
