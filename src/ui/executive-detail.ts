import type { ExecutiveLead } from '../data/executive.js';
import { byId, escape, table, when } from './common.js';

export type OpenLead = (id: string) => Promise<boolean>;
export interface Detail {
  title: string;
  scope: string;
  rows: () => ExecutiveLead[];
  breakdown?: 'source' | 'outcome' | 'overdue' | 'intake' | 'product';
  context?: string;
  asOf: number;
  priorSources?: readonly { source: string | null; current: number; previous: number }[];
}

const count = new Intl.NumberFormat('en-PH');
const pageSize = 20;
const days = 86_400_000;

export class ExecutiveDetail {
  private readonly dialog = byId<HTMLDialogElement>('exec-detail');
  private readonly body = byId('exec-detail-body');
  private detail?: Detail;
  private rows: ExecutiveLead[] = [];
  private page = 0;

  constructor(private readonly getOpenLead: () => OpenLead | undefined) {
    this.body.addEventListener('click', event => {
      if (!(event.target instanceof Element)) return;
      const target = event.target.closest<HTMLButtonElement>('button');
      if (!target) return;
      if (target.dataset.detailPage) {
        const step = Number(target.dataset.detailPage);
        this.page += step;
        this.render();
        const next = this.body.querySelector<HTMLButtonElement>('[data-detail-page="' + step + '"]:not(:disabled)');
        (next ?? this.body.querySelector<HTMLButtonElement>('[data-detail-page]:not(:disabled)'))?.focus();
      } else if (target.dataset.leadIndex !== undefined) {
        const row = this.rows[this.page * pageSize + Number(target.dataset.leadIndex)];
        const open = this.getOpenLead();
        if (!row || !open) return;
        target.disabled = true;
        const feedback = byId('exec-record-status');
        void open(row.lead.id).then(result => {
          feedback.textContent = result ? 'Lead opened in CRM.' : 'CRM could not open this lead.';
        }, () => { feedback.textContent = 'CRM could not open this lead.'; })
          .finally(() => { target.disabled = false; });
      }
    });
  }

  show(detail: Detail) {
    this.detail = detail;
    this.rows = detail.rows().slice().sort((a, b) => b.lead.created - a.lead.created);
    this.page = 0;
    byId('exec-detail-title').textContent = detail.title;
    this.render();
    if (!this.dialog.open) this.dialog.showModal();
  }

  private breakdown(detail: Detail) {
    if (!detail.breakdown) return '';
    if (detail.breakdown === 'source' && detail.priorSources) {
      return '<details open><summary>Lead sources by period</summary>' + table('Lead sources by period',
        ['Lead source', 'Selected period', 'Prior period'], detail.priorSources.map(row =>
          [row.source ?? 'Not recorded', count.format(row.current), count.format(row.previous)])) + '</details>';
    }
    if (!this.rows.length) return '';
    const rollup = (label: string, key: (row: ExecutiveLead) => string) => {
      const groups = new Map<string, number>();
      for (const row of this.rows) {
        const value = key(row);
        groups.set(value, (groups.get(value) ?? 0) + 1);
      }
      const sorted = [...groups].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      return '<details open><summary>' + escape(label) + '</summary>' +
        table(label, [label, 'Leads'], sorted.map(([name, total]) => [name, count.format(total)])) + '</details>';
    };
    if (detail.breakdown === 'source' || detail.breakdown === 'outcome') {
      const perSource = rollup('By lead source', row => row.lead.source ?? 'Not recorded');
      return detail.breakdown === 'source' ? perSource : perSource +
        rollup('By assigned dealer contact', row => row.lead.dealer?.name ?? 'Unassigned');
    }
    if (detail.breakdown === 'product') return rollup('By product name', row => row.lead.product ?? 'Not recorded');
    const overdue = detail.breakdown === 'overdue';
    return rollup(overdue ? 'How long overdue' : 'Time since intake', row => {
      const age = (detail.asOf - (overdue ? row.lead.nextDue! : row.lead.created)) / days;
      return age < 1 ? 'Under 1 day' : age < 3 ? '1–2 days' : age < 8 ? '3–7 days' : '8 days or more';
    });
  }

  private render() {
    if (!this.detail) return;
    const start = this.page * pageSize;
    const visible = this.rows.slice(start, start + pageSize);
    const hasOpen = Boolean(this.getOpenLead());
    this.body.innerHTML = '<p>' + escape(this.detail.scope) + '</p><p class="executive-detail-count" role="status">' +
      count.format(this.rows.length) + (this.rows.length === 1 ? ' matching lead' : ' matching leads') + '</p>' +
      (this.detail.context ? '<p>' + escape(this.detail.context) + '</p>' : '') + this.breakdown(this.detail) +
      (visible.length ? '<h3>Matching leads</h3><ul class="executive-records">' + visible.map((row, index) =>
        this.record(row, index, hasOpen)).join('') + '</ul><p id="exec-record-status" role="status"></p>' +
        (this.rows.length > pageSize ? '<div class="pagination"><span>' + (start + 1) + '–' + (start + visible.length) +
          ' of ' + count.format(this.rows.length) + '</span><button type="button" data-detail-page="-1"' +
          (start === 0 ? ' disabled' : '') + '>Previous</button><button type="button" data-detail-page="1"' +
          (start + pageSize >= this.rows.length ? ' disabled' : '') + '>Next</button></div>' : '') :
        '<p>No leads match these filters.</p>');
  }

  private record(row: ExecutiveLead, index: number, hasOpen: boolean) {
    const { lead } = row;
    const due = row.metrics.overdue ? ' · Follow-up due ' + when(lead.nextDue) :
      row.firstContactOverdue ? ' · First contact due ' + when(lead.firstDue) :
      row.metrics.missingDate ? ' · No follow-up date' : '';
    return '<li><div><strong>' + escape(lead.name ?? 'Lead ' + lead.id) + '</strong><small>' +
      escape([lead.dealer?.name ?? 'Unassigned', lead.source ?? 'Source not recorded', row.priority, row.outcome].join(' · ') + due) +
      '</small></div>' + (hasOpen ? '<button class="review" data-lead-index="' + index + '" type="button">Open in CRM</button>' : '') + '</li>';
  }
}
