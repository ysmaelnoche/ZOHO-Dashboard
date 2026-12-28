import { executiveDealerColumns, executiveStage } from '../data/executive.js';
import type { DealerCounts, ExecutiveLead, ExecutiveReport } from '../data/executive.js';
import { byId, escape, initials } from './common.js';
import { ActivityChart } from './activity-chart.js';
import { AssignmentMix } from './assignment-mix.js';
import { ExecutiveDetail } from './executive-detail.js';
import { ExecutiveExport } from './executive-export.js';
import type { Detail, OpenLead } from './executive-detail.js';

const counts = new Intl.NumberFormat('en-PH');
const date = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' });
const fullDate = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' });
const time = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' });
const percent = new Intl.NumberFormat('en-PH', { style: 'percent', maximumFractionDigits: 1 });
const formatCount = (count: number) => counts.format(count);
const range = (start: number, end: number, compact = false) => {
  const first = fullDate.format(start);
  const last = fullDate.format(end);
  if (first === last) return compact ? date.format(start) : first;
  return compact ? date.format(start) + ' – ' + date.format(end) : first + ' – ' + last;
};
const change = (value: number, previous: number) => {
  const difference = value - previous;
  return difference === 0 ? 'Same as prior period' :
    formatCount(Math.abs(difference)) + (difference > 0 ? ' more than prior period' : ' fewer than prior period');
};

export class ExecutiveOverview {
  private report?: ExecutiveReport;
  private readonly dealerResults = byId('exec-dealer-results');
  private readonly trend = new ActivityChart(byId('exec-chart'), (index, series) => this.showBucket(index, series));
  private readonly assignmentMix = new AssignmentMix();
  private readonly detail: ExecutiveDetail;
  private readonly reportExport: ExecutiveExport;
  private readonly drills = new Map<string, Detail>();
  private source = 'All sources';
  private sort: keyof DealerCounts | 'contact' = 'overdue';
  private descending = true;

  constructor(getOpenLead: () => OpenLead | undefined, demo: boolean) {
    this.detail = new ExecutiveDetail(getOpenLead);
    this.reportExport = new ExecutiveExport(demo);
    byId('executive-content').addEventListener('click', event => {
      if (!(event.target instanceof Element)) return;
      const key = event.target.closest<HTMLButtonElement>('button[data-exec-drill]')?.dataset.execDrill;
      const detail = key ? this.drills.get(key) : undefined;
      if (detail) this.detail.show(detail);
    });
    this.dealerResults.addEventListener('click', event => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLButtonElement>('button[data-column]');
      if (!button) return;
      const column = button.dataset.column as typeof this.sort;
      this.descending = this.sort === column ? !this.descending : column !== 'contact';
      this.sort = column;
      this.renderDealers(false);
      this.dealerResults.querySelector<HTMLButtonElement>('[data-column="' + column + '"]')?.focus({ preventScroll: true });
    });
  }

  private scopeText(report: ExecutiveReport) {
    const { start, end, previous } = report.activity;
    return previous ? 'Leads created ' + range(start, end) : 'All time';
  }

  private register(title: string, rows: Detail['rows'], options: Partial<Omit<Detail, 'title' | 'rows'>> = {}, key?: string) {
    const report = this.report!;
    const id = key ?? 'metric-' + this.drills.size;
    this.drills.set(id, { title, rows, asOf: report.activity.asOf,
      scope: this.scopeText(report) + ' · ' + this.source, ...options });
    return id;
  }

  private button(id: string, label: string, count: number) {
    return '<button class="executive-drill-count' + (count ? '' : ' zero') + '" type="button" data-exec-drill="' + escape(id) +
      '" aria-label="' + escape(label + ' · ' + formatCount(count)) + '">' + formatCount(count) + '</button>';
  }

  render(report: ExecutiveReport, source = 'All sources') {
    this.report = report;
    this.source = source;
    this.reportExport.setReport(report, source);
    this.drills.clear();
    const { totals, activity, cohort } = report;
    const activityScope = this.periodScope(activity.start, activity.end, 'Created in CRM');
    const intakeLabel = activity.previous ? 'New leads' : 'Total leads';
    const newLeads = this.register(intakeLabel, () => cohort,
      { scope: activityScope, breakdown: 'source', priorSources: activity.previous ? report.sources : undefined });
    const headline: [string, number, string, string][] = [
      [intakeLabel, activity.current.created, activity.previous ? change(activity.current.created, activity.previous.created) : 'All time', newLeads],
      ['Open leads without a dealer', totals.openUnassigned, this.scopeText(report),
        this.register('Open leads without a dealer', () => cohort.filter(row => row.metrics.open && !row.metrics.assigned), { breakdown: 'intake' })],
      ['Active opportunities', totals.opportunities, 'Current Opportunity stage',
        this.register('Active opportunities', () => cohort.filter(row => row.metrics.opportunities))],
      ['Overdue follow-ups', totals.overdueFollowUps,
        formatCount(totals.followUps) + ' need follow-up · ' + formatCount(totals.missingNextAction) + ' have no date',
        this.register('Overdue follow-ups', () => cohort.filter(row => row.metrics.overdue), { breakdown: 'overdue' })],
    ];
    const context = (title: string, count: number, select: (row: ExecutiveLead) => boolean) =>
      this.button(this.register(title, () => cohort.filter(select)), title, count);
    byId('exec-scorecard').innerHTML =
      '<header class="section-head"><h2>Sales workflow at a glance</h2><p>' + formatCount(totals.leads) +
      (totals.leads === 1 ? ' lead' : ' leads') + ' in PH - Central CRM Leads · ' + this.scopeText(report) + ' · ' + escape(this.source) +
      '. This view excludes leads marked as dealer-created.</p></header>' +
      (!cohort.length ? '<p class="empty">No leads match the selected reporting period and lead source.</p>' : '') +
      '<dl class="executive-kpis">' + headline.map(([label, count, note, id]) =>
        '<div><dt>' + label + '</dt><dd><button type="button" class="executive-metric-button" data-exec-drill="' + id +
        '" aria-label="' + escape('View ' + label + ' · ' + formatCount(count)) + '"><strong>' + formatCount(count) +
        '</strong><span>View leads</span></button><span>' + escape(note) + '</span></dd></div>').join('') +
        '</dl><p class="executive-context executive-facts"><span>' + context('Currently assigned', totals.assigned, row => row.metrics.assigned) +
        ' currently assigned</span> <span>' + context('No dealer on record', totals.leads - totals.assigned, row => !row.metrics.assigned) +
        ' with no dealer on record</span> <span>' + context('First update on record', totals.firstUpdates, row => row.metrics.updated) +
        ' with a first update on record</span></p>';

    this.renderVehicles(report);
    this.renderDealers();
    this.renderStages(report);
    this.renderActivity(activity);
    this.renderLeadBreakdowns(report);
  }

  private renderDealers(updateMix = true) {
    if (!this.report) return;
    const { activity, dealers, cohort } = this.report;
    const rows = [...dealers];
    const sort = this.sort;
    const direction = this.descending ? -1 : 1;
    rows.sort((a, b) => {
      const comparison = sort === 'contact' ? a.contact.name.localeCompare(b.contact.name) : a.counts[sort] - b.counts[sort];
      return direction * comparison || b.counts.awaiting - a.counts.awaiting || a.contact.name.localeCompare(b.contact.name);
    });
    const heading = (key: typeof this.sort, label: string) => {
      const order = this.sort === key ? ' aria-sort="' + (this.descending ? 'descending' : 'ascending') + '"' : '';
      return '<th scope="col"' + order + '><button type="button" data-column="' + key + '">' + label + '</button></th>';
    };
    const scopeText = this.scopeText(this.report);
    const names = new Map<string, number>();
    for (const row of rows) names.set(row.contact.name, (names.get(row.contact.name) ?? 0) + 1);
    if (updateMix) this.assignmentMix.render(rows.map(({ contact, counts }) => ({
      label: (names.get(contact.name) ?? 0) > 1 ? contact.name + ' · …' + contact.id.slice(-6) : contact.name,
      count: counts.assigned, id: contact.id,
    })), (label, members) =>
      this.register('Assigned leads · ' + label, () => cohort.filter(row => members.has(row.lead.dealer?.id ?? ''))));
    this.dealerResults.innerHTML = '<p class="executive-context">' + scopeText + ' · ' +
      formatCount(rows.length) + (rows.length === 1 ? ' assigned contact' : ' assigned contacts') + ' · Activity ' +
      range(activity.start, activity.end) + '</p>' +
      (rows.length ? '<p class="executive-scroll-note">Scroll across to see all columns.</p>' +
        '<div class="table-scroll" tabindex="0" role="region" aria-label="Dealer comparison table">' +
        '<table class="executive-dealer-table"><thead><tr>' + heading('contact', 'Dealer contact') +
        executiveDealerColumns.map(([key, label]) => heading(key, label)).join('') + '</tr></thead><tbody>' +
        rows.map(row => '<tr><th scope="row" data-initials="' + escape(initials(row.contact.name)) + '">' + escape(row.contact.name) +
          ((names.get(row.contact.name) ?? 0) > 1 ? '<small>Contact …' + escape(row.contact.id.slice(-6)) + '</small>' : '') +
          '</th>' + executiveDealerColumns.map(([key, label]) => {
            const title = row.contact.name + ' · ' + label;
            const id = this.register(title, () => cohort.filter(item => item.lead.dealer?.id === row.contact.id && item.metrics[key]),
              { breakdown: key === 'overdue' ? 'overdue' : undefined,
                context: key === 'activity' ? 'Activity recorded ' + range(activity.start, activity.end) : undefined },
              'dealer-' + row.contact.id + '-' + key);
            return '<td' + (key === 'overdue' && row.counts[key] ? ' class="critical-text"' : '') + '>' +
              this.button(id, title, row.counts[key]) + '</td>';
          }).join('') + '</tr>').join('') + '</tbody></table></div>' +
        '<details class="executive-definitions"><summary>How to read the dealer table</summary>' +
        '<p>Every column uses the same leads and their current assigned contact. Assigned includes closed leads. ' +
        'Open counts leads with the PH workflow on in New, Central Review or With Dealer. Opportunities use the same open population.</p>' +
        '<p>First update counts leads with a recorded timestamp. Waiting for first update excludes leads with other recorded dealer progress, ' +
        'leads in Central Review and leads flagged for sale checks. Activity in period counts leads with a first update or ' +
        'latest follow-up recorded during the reporting period. Each lead counts once, under its current assigned contact.</p>' +
        '<p>Follow-ups cover open leads marked Interested or Follow-up Needed outside Central Review and sale checks. ' +
        'Past due and No follow-up date are subsets of this group. Sold stage is the current CRM label.</p></details>' :
        '<p class="empty">No leads with an assigned dealer contact match these filters.</p>');
  }

  private renderVehicles(report: ExecutiveReport) {
    const { cohort, vehicles, productRead } = report;
    byId('exec-vehicles').innerHTML =
      '<header class="section-head"><h2>Leads by vehicle category</h2><p>Based on the product name on each lead · ' +
      this.scopeText(report) + '</p></header>' +
      (!cohort.length ? '<p class="empty">No leads match this selection.</p>' :
        !productRead ? '<p class="empty">Zoho did not return the product field for this selection.</p>' : this.vehicleMix(vehicles, cohort)) +
      '<p class="executive-context">Private Mobility covers two-wheelers. Commercial Vehicles covers three-wheelers. ' +
      'Not classified means the product is blank or not on the model list.</p>';
  }

  private vehicleMix(groups: ExecutiveReport['vehicles'], rows: ExecutiveLead[]) {
    let from = 0;
    const slices = groups.map(({ label, count }, index) => {
      const title = 'Vehicle category · ' + label;
      const share = count / rows.length;
      const slice = { index, label, count, share, start: from,
        button: this.button(this.register(title, () => rows.filter(row => row.vehicle === label), { breakdown: 'product' }), title, count) };
      from += share;
      return slice;
    });
    return '<div class="vehicle-mix"><div class="vehicle-ring"><svg viewBox="0 0 120 120" aria-hidden="true">' +
      slices.filter(slice => slice.count).map(({ index, label, count, share, start }) =>
        '<circle class="vehicle-' + index + '" cx="60" cy="60" r="50" pathLength="100" stroke-dasharray="' +
        (share < 1 ? Math.max(.4, share * 100 - .8) : 100) + ' 100" stroke-dashoffset="' + -start * 100 + '"><title>' +
        escape(label) + ' · ' + formatCount(count) + ' · ' + percent.format(share) + '</title></circle>').join('') +
      '</svg><div class="assignment-total"><strong>' + formatCount(rows.length) + '</strong><span>' +
      (rows.length === 1 ? 'Lead' : 'Leads') + '</span></div></div><dl class="vehicle-legend">' +
      slices.map(({ index, label, share, button }) => '<div><dt class="vehicle-' + index + '">' + escape(label) + '</dt><dd>' +
        button + '<span class="executive-share">' + percent.format(share) + '</span></dd></div>').join('') + '</dl></div>';
  }

  /** Stages in the order a lead moves through them, then the ones outside that path. Darker means more leads. */
  private pipeline(groups: { label: string; count: number }[], rows: ExecutiveLead[], category: (row: ExecutiveLead) => string,
    dimension: string, path: number) {
    if (!rows.length) return '<p class="empty">No leads match this selection.</p>';
    return '<dl class="executive-pipeline">' + groups.map(({ label, count }, index) => {
      const title = dimension + ' · ' + label;
      const share = count / rows.length;
      const shade = count === 0 ? 0 : share < .15 ? 1 : share < .35 ? 2 : share < .6 ? 3 : 4;
      return '<div class="shade-' + shade + (index < path ? ' on-path' : '') + (index < path - 1 ? ' leads-on' : '') + '"><dt>' +
        escape(label) + '</dt><dd>' + this.button(this.register(title, () => rows.filter(row => category(row) === label)), title, count) +
        '</dd></div>';
    }).join('') + '</dl>';
  }

  private renderStages(report: ExecutiveReport) {
    byId('exec-stages').innerHTML =
      '<header class="section-head"><h2>Where leads stand now</h2><p>Current CRM classifications · ' + this.scopeText(report) + '</p></header>' +
      '<div class="stage-groups"><div><h3>Sales stage</h3>' + this.pipeline(report.salesStages, report.cohort,
        row => executiveStage(report.salesLabels, row.lead.stage), 'Sales stage',
        report.salesStages.findIndex(stage => stage.label === 'Sold') + 1) +
      '</div><div><h3>Work status</h3>' + this.pipeline(report.workflowStages, report.cohort,
        row => executiveStage(report.workflowLabels, row.lead.workflow), 'Work status',
        report.workflowStages.findIndex(stage => stage.label === 'Closed') + 1) + '</div></div>' +
      '<p class="executive-context">Sold, Not Sold and Lost are recorded sales stages. Sale verification is tracked separately.</p>';
  }

  private outcomeBars(groups: { label: string; count: number }[], rows: ExecutiveLead[]) {
    if (!rows.length) return '<p class="empty">No leads match this selection.</p>';
    const largest = Math.max(1, ...groups.map(group => group.count));
    return '<dl class="executive-distribution">' + groups.map(({ label, count }) => {
      const title = 'Outcome · ' + label;
      const id = this.register(title, () => rows.filter(row => row.outcome === label), { breakdown: 'outcome' });
      return '<div><dt>' + escape(label) + '</dt><dd>' + this.button(id, title, count) +
        '<span class="executive-share">' + percent.format(count / rows.length) + '</span>' +
        '<span class="distribution-track" aria-hidden="true"><span' + (count === largest ? ' class="largest"' : '') +
        ' style="--share:' + count / rows.length * 100 + '%"></span></span></dd></div>';
    }).join('') + '</dl>';
  }

  private priorityMix(report: ExecutiveReport, open: ExecutiveLead[]) {
    if (!open.length) return '<p class="empty">No open leads match this selection.</p>';
    if (open.every(row => row.priority === 'Unavailable')) {
      return '<p class="empty">Zoho did not return the priority field for this selection.</p>';
    }
    const ratings = report.priorities.filter(row => row.count || !['Other', 'Unavailable'].includes(row.label))
      .map(({ label, count }) => ({
        label, count, tone: label.toLowerCase(), share: percent.format(count / open.length),
        drill: this.register('Priority · ' + label, () => open.filter(row => row.priority === label)),
      }));
    return '<div class="priority-strip" aria-hidden="true">' + ratings.filter(rating => rating.count)
      .map(({ tone, count }) => '<span data-rating="' + tone + '" style="--rating-count:' + count + '"></span>').join('') +
      '</div><ul class="priority-legend" aria-label="Open leads by rating">' + ratings.map(({ label, count, tone, share, drill }) =>
        '<li><button type="button" data-exec-drill="' + drill + '" data-rating="' + tone + '" aria-label="' +
        escape('Priority · ' + label + ' · ' + formatCount(count) + ' · ' + share) + '">' +
        '<span class="priority-label"><span class="priority-key" aria-hidden="true"></span>' + escape(label) + '</span>' +
        '<strong>' + formatCount(count) + '</strong><span class="priority-share">' + share + '</span></button></li>').join('') + '</ul>';
  }

  private renderLeadBreakdowns(report: ExecutiveReport) {
    const assigned = report.cohort.filter(row => row.metrics.assigned);
    byId('exec-outcomes').innerHTML =
      '<header class="section-head"><h2>Follow-up outcomes</h2><p>Latest recorded dealer outcome for each of ' +
      formatCount(assigned.length) + ' currently assigned leads · ' + this.scopeText(report) +
      '</p></header>' + this.outcomeBars(report.outcomes, assigned) +
      '<p class="executive-context breakdown-footer">Includes closed leads. Sale Reported is a dealer outcome. Verified sales are tracked separately.</p>';
    const open = report.cohort.filter(row => row.metrics.open);
    const hot = open.filter(row => row.hotNeedsAction);
    const totalHot = report.priorities.find(row => row.label === 'Hot')?.count ?? 0;
    const hotId = this.register('Hot leads needing action', () => hot, {
      context: 'Hot leads without a dealer, with overdue first contact or follow-up, or with a required follow-up date missing.',
    });
    byId('exec-priority').innerHTML =
      '<header class="section-head"><h2>Lead priority</h2><p>Current rating for ' + formatCount(open.length) +
      ' open leads · ' + this.scopeText(report) + '</p></header>' + this.priorityMix(report, open) +
      (open.some(row => row.priority !== 'Unavailable') ? '<p class="executive-context breakdown-footer priority-action">' +
        this.button(hotId, 'Hot leads needing action', hot.length) +
        (totalHot ? ' of ' + formatCount(totalHot) + ' hot leads need action' : ' hot leads need action') + '</p>' : '');
  }

  private periodScope(start: number, end: number, basis: string) {
    return basis + ' · ' + range(start, end) + ' (Manila) · ' + this.source;
  }

  private activityDetails(start: number, end: number, updates: boolean, prior = false) {
    const label = updates ? 'First dealer updates' : 'New leads';
    const basis = updates ? 'First update recorded' : 'Created in CRM';
    const report = this.report!;
    const cohort = prior ? report.previousCohort : report.cohort;
    return { title: label + ' · ' + range(start, end),
      rows: () => cohort.filter(row => {
        const at = updates ? row.first : row.lead.created;
        return at !== null && at >= start && at <= end;
      }),
      scope: this.periodScope(start, end, basis), asOf: report.activity.asOf, breakdown: 'source' as const };
  }

  private showBucket(index: number, series: number) {
    const bucket = this.report?.activity.trend[index];
    if (bucket) this.detail.show(this.activityDetails(bucket.start, bucket.end, series === 1));
  }

  private renderActivity(activity: ExecutiveReport['activity']) {
    const { previous } = activity;
    // Today is still running, so the prior period stops at the same time of day. Say so, or its count looks short.
    const sameTime = previous && activity.end === activity.asOf && (activity.end - previous.end) % 86_400_000 === 0;
    const action = (start: number, end: number, updates: boolean, count: number, prior = false) => {
      const detail = this.activityDetails(start, end, updates, prior);
      return this.button(this.register(detail.title, detail.rows, detail), detail.title, count);
    };
    byId('exec-trend-heading').innerHTML =
      '<header class="section-head"><h2>New leads and dealer update activity</h2>' +
      '<p>' + range(activity.start, activity.end) + (previous ? ' compared with ' + range(previous.start, previous.end) : '') +
      (sameTime ? ', both up to ' + time.format(activity.end) : '') + ' · Manila time</p></header>' +
      '<div class="table-scroll" tabindex="0" role="region" aria-label="' + (previous ? 'Activity period comparison' : 'All-time activity') + '"><table>' +
      '<thead><tr><th scope="col">Activity</th><th scope="col">' + (previous ? 'Selected period' : 'All time') + '</th>' +
      (previous ? '<th scope="col">Prior period</th>' : '') + '</tr></thead>' +
      '<tbody><tr><th scope="row">New leads</th><td>' + action(activity.start, activity.end, false, activity.current.created) +
      '</td>' + (previous ? '<td>' + action(previous.start, previous.end, false, previous.created, true) + '</td>' : '') +
      '</tr><tr><th scope="row">First updates</th><td>' +
      action(activity.start, activity.end, true, activity.current.updates) + '</td>' +
      (previous ? '<td>' + action(previous.start, previous.end, true, previous.updates, true) + '</td>' : '') + '</tr></tbody></table></div>';
    const hasActivity = activity.current.created > 0 || activity.current.updates > 0;
    byId('exec-chart').hidden = !hasActivity;
    if (hasActivity) {
      this.trend.render(activity.trend.map(point => ({ label: range(point.start, point.end, true),
        created: point.created, updates: point.updates })));
    }
    byId('exec-trend-table').innerHTML =
      (hasActivity ?
        '<details class="executive-definitions"><summary>Activity by date</summary>' +
        '<div class="table-scroll" tabindex="0" role="region" aria-label="Activity by date"><table><thead><tr>' +
        '<th scope="col">Manila dates</th><th scope="col">New leads</th><th scope="col">First updates</th>' +
        '</tr></thead><tbody>' + activity.buckets.map(bucket =>
          '<tr><th scope="row">' + range(bucket.start, bucket.end) + '</th><td>' +
          action(bucket.start, bucket.end, false, bucket.created) + '</td><td>' +
          action(bucket.start, bucket.end, true, bucket.updates) + '</td></tr>').join('') + '</tbody></table></div></details>' :
        '<p class="empty">No new leads or first updates in the selected period.</p>') +
      '<p class="executive-context">Each period counts leads added to CRM during that period. First updates count when they were also recorded within that period.</p>';
  }
}
