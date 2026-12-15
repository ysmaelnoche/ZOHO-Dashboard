import { environment } from '../config.js';
import type { Lead } from '../data/dashboard.js';
import { executiveWindow } from '../data/executive.js';
import { manilaDay } from '../data/manila.js';
import { ActivityChart } from '../ui/activity-chart.js';
import { byId, escape, table, when } from '../ui/common.js';
import { DealerBoard, leadName, reviewButton } from './board.js';
import { customers, firstContactDue, policy, summarizePerformance, type DealerPerformance, type DealerSnapshot } from './data.js';

type OpenLead = (id: string) => Promise<unknown>;

const message = byId('message');
const updated = byId('updated');
const who = byId('who');
const refresh = byId<HTMLButtonElement>('refresh');
const readError = byId<HTMLDetailsElement>('read-error');
const errorMessage = byId('error-message');
const skeleton = byId('skeleton');
const content = byId('content');
const notice = byId('crm-notice');
const banner = byId('environment');
const filters = byId<HTMLFormElement>('filters');
const period = byId<HTMLSelectElement>('period');
const source = byId<HTMLSelectElement>('source');
const month = byId<HTMLInputElement>('month');
const start = byId<HTMLInputElement>('start');
const end = byId<HTMLInputElement>('end');
const dateError = byId('date-error');
const detail = byId<HTMLDialogElement>('detail');

const board = new DealerBoard();
const trend = new ActivityChart(byId('activity-chart'));
const dealerPick = byId<HTMLSelectElement>('dealer-pick');
let snapshot: DealerSnapshot | undefined;
let readForDealer: ((id: string) => Promise<DealerSnapshot>) | undefined;
let openLead: OpenLead | undefined;
let loading = false;
let customerPage = 0;
const customerPageSize = 10;

const counts = new Intl.NumberFormat('en-PH');
const percent = new Intl.NumberFormat('en-PH', { style: 'percent', maximumFractionDigits: 0 });
const date = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' });
const fullDate = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' });
const dayClock = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const range = (from: number, to: number, compact = false) => {
  const first = fullDate.format(from);
  const last = fullDate.format(to);
  if (first === last) return compact ? date.format(from) : first;
  return compact ? date.format(from) + ' – ' + date.format(to) : first + ' – ' + last;
};
const plural = (count: number, one: string, many = one + 's') => counts.format(count) + ' ' + (count === 1 ? one : many);
const duration = (minutes: number) => {
  if (minutes < 60) return minutes + ' min';
  if (minutes < 1440) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return hours + ' h' + (rest ? ' ' + rest + ' min' : '');
  }
  return (Math.round(minutes / 144) / 10) + ' days';
};
const change = (value: number, previous: number) => {
  const difference = value - previous;
  return difference === 0 ? 'Same as prior period' :
    counts.format(Math.abs(difference)) + (difference > 0 ? ' more' : ' fewer') + ' than prior period';
};
const rate = (part: number, whole: number) => whole ? part / whole : null;

const sourceOption = (value: string | null) => value === null ? 'missing' : 'value:' + value;
const sourceLabel = (value: string | null) => value ?? 'Not recorded';

function configureSourceFilter(leads: readonly Lead[]) {
  const previous = source.value;
  const values = new Set(leads.map(lead => lead.source));
  const recorded = [...values].filter((value): value is string => value !== null).sort((a, b) => a.localeCompare(b));
  const options = [new Option('All sources', ''), ...recorded.map(value => new Option(value, sourceOption(value)))];
  if (values.has(null)) options.push(new Option('Not recorded', sourceOption(null)));
  source.replaceChildren(...options);
  source.value = options.some(option => option.value === previous) ? previous : '';
  source.disabled = options.length === 1;
}

/** Same period rules as the Executive Overview filters. */
function reportWindow(leads: readonly Lead[], asOf: number) {
  const mode = period.value;
  const today = manilaDay(asOf);
  byId('month-field').hidden = mode !== 'month';
  byId('start-field').hidden = byId('end-field').hidden = mode !== 'range';
  month.max = today.slice(0, 7);
  start.max = end.max = today;
  if (!month.value) month.value = month.max;
  if (!start.value) start.value = today.slice(0, 7) + '-01';
  if (!end.value) end.value = today;
  const window = executiveWindow(asOf, mode, mode === 'month' ? month.value : start.value, end.value, leads);
  dateError.hidden = Boolean(window);
  return window;
}

interface Kpi { name: string; value: string; note: string; tone?: 'critical' | 'warning' | '' }

function renderKpis(report: DealerPerformance) {
  const { current, previous } = report;
  const onTime = rate(current.onTime, current.due);
  const priorOnTime = previous ? rate(previous.onTime, previous.due) : null;
  const points = onTime !== null && priorOnTime !== null ? Math.round((onTime - priorOnTime) * 100) : null;
  const soldRate = rate(current.sold, current.received);
  const totals = report.executive.totals;
  const kpis: Kpi[] = [
    { name: 'Leads received', value: counts.format(current.received),
      note: previous ? change(current.received, previous.received) : 'All time' },
    { name: 'First contact within target', value: onTime === null ? '–' : percent.format(onTime),
      note: current.due ? current.onTime + ' of ' + plural(current.due, 'lead') + ' due for first contact' +
        (points === null ? '' : ' · ' + (points === 0 ? 'same as' : Math.abs(points) + ' pts ' + (points > 0 ? 'better than' : 'lower than')) + ' prior period') :
        'No leads due for first contact yet',
      tone: onTime !== null && onTime < 0.8 ? 'warning' : '' },
    { name: 'Typical time to first contact', value: current.medianMinutes === null ? '–' : duration(current.medianMinutes),
      note: current.contacted ? 'Median of ' + plural(current.contacted, 'contacted lead') +
        (previous?.medianMinutes != null ? ' · prior period ' + duration(previous.medianMinutes) : '') : 'No first contact recorded yet' },
    { name: 'Follow-ups in progress', value: counts.format(totals.followUps),
      note: totals.overdueFollowUps || totals.missingNextAction ?
        [totals.overdueFollowUps ? totals.overdueFollowUps + ' overdue' : '', totals.missingNextAction ? totals.missingNextAction + ' without a next date' : '']
          .filter(Boolean).join(' · ') : 'All have a next follow-up date on time',
      tone: totals.overdueFollowUps ? 'critical' : totals.missingNextAction ? 'warning' : '' },
    { name: 'Sold', value: counts.format(current.sold),
      note: (soldRate === null ? 'No leads received' : percent.format(soldRate) + ' of leads received') +
        (current.awaitingCheck ? ' · ' + plural(current.awaitingCheck, 'sale report') + ' being checked' : '') +
        (previous ? ' · ' + change(current.sold, previous.sold) : '') },
  ];
  byId('kpis').innerHTML = kpis.map(kpi => '<div class="kpi' + (kpi.tone ? ' ' + kpi.tone : '') + '"><dt>' + escape(kpi.name) +
    '</dt><dd><strong>' + escape(kpi.value) + '</strong><span>' + escape(kpi.note) + '</span></dd></div>').join('');
}

function renderActivity(report: DealerPerformance) {
  const { activity } = report.executive;
  const grouped = activity.buckets.some(bucket => date.format(bucket.start) !== date.format(bucket.end));
  byId('activity-heading').innerHTML = '<h2 id="activity-title">New leads and my first updates</h2><p>' +
    escape(range(activity.start, activity.end)) + (grouped ? ' · grouped by week' : ' · by day') + '</p>';
  const hasActivity = activity.current.created > 0 || activity.current.updates > 0;
  byId('activity-chart').hidden = !hasActivity;
  if (hasActivity) {
    trend.render(activity.buckets.map(bucket => ({ label: range(bucket.start, bucket.end, true),
      created: bucket.created, updates: bucket.updates })), grouped);
  }
  byId('activity-table').innerHTML = hasActivity ? '<details class="chart-data"><summary>Show counts by date</summary>' +
    table('Activity by date', ['Date', 'New leads', 'First updates'], activity.buckets.map(bucket =>
      [range(bucket.start, bucket.end), counts.format(bucket.created), counts.format(bucket.updates)])) + '</details>' +
    '<p class="small activity-note">First updates count leads received in this period whose first update was also recorded in it.</p>' :
    '<p class="empty">No new leads or first updates in the selected period.</p>';
}

function bars(rows: readonly { label: string; count: number }[], empty: string) {
  const visible = rows.filter(row => row.count > 0);
  const max = Math.max(1, ...visible.map(row => row.count));
  return visible.map(row => '<li><span class="bar-label">' + escape(row.label) + '</span><span class="bar-track" aria-hidden="true"><span style="width:' +
    Math.round(row.count / max * 100) + '%"></span></span><strong>' + counts.format(row.count) + '</strong></li>').join('') ||
    '<li class="empty">' + escape(empty) + '</li>';
}

function renderResults(report: DealerPerformance, scope: string) {
  const { executive } = report;
  byId('results-scope').textContent = scope + ' · where each lead stands now';
  byId('stages').innerHTML = bars(executive.salesStages, 'No leads in this period.');
  byId('outcomes').innerHTML = bars(executive.outcomes, 'No leads in this period.');
  byId('sources').innerHTML = report.sources.length ? table('Lead sources', ['Source', 'Received', 'Sold', 'Sold rate'],
    report.sources.map(row => [sourceLabel(row.source), counts.format(row.received), counts.format(row.sold),
      percent.format(row.sold / row.received)])) : '<p class="empty">No leads in this period.</p>';
}

function renderCustomers(leads: readonly Lead[]) {
  const list = customers(leads);
  const pages = Math.max(1, Math.ceil(list.length / customerPageSize));
  customerPage = Math.min(customerPage, pages - 1);
  const from = customerPage * customerPageSize;
  const visible = list.slice(from, from + customerPageSize);
  byId('customers-note').textContent = plural(list.length, 'customer') +
    ' · all time · leads Central CRM has verified as Sold. Open a customer to see their contact details.';
  byId('customer-list').innerHTML = visible.map(lead => '<li><div><strong class="lead-name">' + escape(leadName(lead)) +
    '</strong><span class="muted small">Lead received ' + escape(fullDate.format(lead.created)) +
    (lead.lastFollowUp !== null ? ' · last update ' + escape(fullDate.format(lead.lastFollowUp)) : '') +
    ' · ' + escape(sourceLabel(lead.source)) + '</span></div>' + reviewButton(lead) + '</li>').join('') ||
    '<li class="empty">No sold customers yet. Leads appear here once Central CRM verifies the sale.</li>';
  byId('customer-pager').innerHTML = list.length > customerPageSize ? '<span role="status">' + (from + 1) + '–' +
    (from + visible.length) + ' of ' + list.length + '</span>' +
    '<button type="button" class="chip" data-customers="-1"' + (customerPage === 0 ? ' disabled' : '') + '>Previous</button>' +
    '<button type="button" class="chip" data-customers="1"' + (customerPage >= pages - 1 ? ' disabled' : '') + '>Next</button>' : '';
}

function render() {
  if (!snapshot) {
    reportWindow([], Date.now());
    return;
  }
  const { asOf } = snapshot;
  const leads = source.value === '' ? snapshot.leads : snapshot.leads.filter(lead => sourceOption(lead.source) === source.value);
  const sourceText = source.selectedOptions[0]?.textContent ?? 'All sources';
  board.load(leads, asOf);
  renderCustomers(leads);
  const window = reportWindow(snapshot.leads, asOf);
  for (const id of ['performance', 'activity', 'results']) byId(id).hidden = !window;
  if (!window) return;
  const report = summarizePerformance(leads, asOf, window);
  const { activity } = report.executive;
  const scope = (period.value === 'all' ? 'All time' : 'Leads received ' + range(activity.start, activity.end)) + ' · ' + sourceText;
  byId('performance-scope').textContent = scope + (activity.previous ?
    ' · compared with ' + range(activity.previous.start, activity.previous.end) : '');
  renderKpis(report);
  renderActivity(report);
  renderResults(report, scope);
}

function show(next: DealerSnapshot) {
  snapshot = next;
  customerPage = 0;
  configureSourceFilter(next.leads);
  filters.hidden = false;
  content.hidden = false;
  render();
  const hidden = byId('hidden-fields');
  hidden.hidden = !next.hiddenFields.length;
  hidden.textContent = next.hiddenFields.length
    ? 'Some lead fields are not visible to your portal profile (' + next.hiddenFields.join(', ') + '). Counts that need them may be lower.' : '';
  const time = document.createElement('time');
  time.dateTime = new Date(next.asOf).toISOString();
  time.textContent = dayClock.format(next.asOf) + ' PHT';
  updated.replaceChildren('As of ', time);
  updated.hidden = false;
}

function field(label: string, value: string) {
  return '<dt>' + escape(label) + '</dt><dd>' + escape(value) + '</dd>';
}

function review(id: string) {
  const lead = snapshot?.leads.find(item => item.id === id);
  if (!lead) return;
  const row = board.rowFor(id);
  const status = row ? board.describe(row) : null;
  const first = lead.firstUpdate;
  const target = firstContactDue(lead);
  byId('detail-title').textContent = leadName(lead);
  byId('detail-body').innerHTML = (status ? '<p class="detail-status' + (row?.critical ? ' critical-text' : '') + '"><strong>' +
    escape(status.title) + '</strong> · ' + escape(status.action) + '</p>' : '') +
    '<dl class="detail-fields">' +
    (row ? field('Due', when(row.deadline)) : '') +
    (status?.reason ? field('Why it needs attention', status.reason) : '') +
    field('Sales stage', lead.stage ?? 'Not recorded') +
    field('Latest update', lead.outcome ?? 'None yet') +
    field('Priority', lead.priority === undefined ? 'Not visible' : lead.priority ?? 'Unrated') +
    field('Lead source', sourceLabel(lead.source)) +
    field('Received', when(lead.created)) +
    (first === null && lead.workflow === policy.reviewStage ? '' : field('First contact target', when(target))) +
    field('First update', first === null ? 'Not yet recorded' : when(first) + (first <= target ? ' · within target' : ' · after target')) +
    field('Last follow-up', lead.lastFollowUp === null ? 'Not yet recorded' : when(lead.lastFollowUp)) +
    field('Next follow-up', lead.nextDue === null ? 'Not set' : when(lead.nextDue)) +
    '</dl>' + (openLead ? '<button type="button" class="button" data-open="' + escape(lead.id) + '">Open lead</button>' : '') +
    '<p id="open-status" class="small" role="status"></p>';
  if (!detail.open) detail.showModal();
}

async function loadDemo(text: string) {
  const { demoSnapshot } = await import('./mock.js');
  show(demoSnapshot);
  message.textContent = text;
  banner.textContent = 'DEMO DATA';
  banner.hidden = false;
}

async function load() {
  if (loading || environment === 'inactive') return;
  loading = true;
  refresh.disabled = true;
  readError.hidden = true;
  skeleton.hidden = false;
  content.hidden = true;
  message.textContent = 'Loading your leads…';
  try {
    if (environment === 'mock') {
      await loadDemo('Synthetic data loaded.');
      return;
    }
    const { initializePortalSdk, readPortalUser, readDealerLeads, readDealerOptions, readLeadsForDealer } = await import('./zoho.js');
    const sdk = await initializePortalSdk();
    const user = await readPortalUser(sdk);
    who.textContent = user.name ? 'Signed in as ' + user.name : '';
    who.hidden = !user.name;
    const record = sdk.CRM.UI?.Record;
    if (record?.open) openLead = id => record.open({ Entity: 'Leads', RecordID: id });
    banner.textContent = 'LIVE · READ ONLY';
    banner.hidden = false;
    if (!user.portal) {
      // Staff in CRM: real numbers for one chosen dealer, read with a filter on that dealer only.
      const coql = sdk.CRM.API.coql;
      if (typeof coql !== 'function') throw new Error('This Zoho CRM SDK cannot read a single dealer\'s leads.');
      const query = coql.bind(sdk.CRM.API);
      notice.hidden = false;
      filters.hidden = true;
      const dealers = await readDealerOptions(query);
      readForDealer = id => readLeadsForDealer(query, id);
      dealerPick.replaceChildren(new Option(dealers.length ? 'Choose a dealer' : 'No dealers have leads yet', ''),
        ...dealers.map(dealer => new Option(dealer.name + ' (' + dealer.leads + (dealer.leads === 1 ? ' lead)' : ' leads)'), dealer.id)));
      dealerPick.disabled = !dealers.length;
      message.textContent = 'Choose a dealer to see their dashboard.';
      return;
    }
    const next = await readDealerLeads(options => sdk.CRM.API.getAllRecords(options));
    show(next);
    message.textContent = next.leads.length ? 'Your leads are up to date.' : 'No leads are assigned to you yet.';
  } catch (error) {
    content.hidden = true;
    message.textContent = 'Could not load your leads. Try Refresh.';
    errorMessage.textContent = error instanceof Error ? error.message : 'Unknown error.';
    readError.hidden = false;
  } finally {
    skeleton.hidden = true;
    refresh.disabled = false;
    loading = false;
  }
}

filters.addEventListener('change', () => {
  customerPage = 0;
  render();
});
filters.addEventListener('submit', event => event.preventDefault());
refresh.addEventListener('click', () => {
  if (readForDealer && dealerPick.value) void loadDealer();
  else void load();
});
dealerPick.addEventListener('change', () => void loadDealer());

/** Staff view: loads the chosen dealer's own leads only. */
async function loadDealer() {
  const id = dealerPick.value;
  if (!readForDealer || loading) return;
  if (!id) {
    content.hidden = true;
    filters.hidden = true;
    snapshot = undefined;
    message.textContent = 'Choose a dealer to see their dashboard.';
    return;
  }
  loading = true;
  dealerPick.disabled = refresh.disabled = true;
  readError.hidden = true;
  skeleton.hidden = false;
  content.hidden = true;
  const name = dealerPick.selectedOptions[0]?.textContent?.replace(/ \(\d+ leads?\)$/, '') ?? 'this dealer';
  message.textContent = 'Loading ' + name + '\'s leads…';
  try {
    const next = await readForDealer(id);
    if (dealerPick.value !== id) return;
    source.value = '';
    show(next);
    message.textContent = 'Showing ' + name + '\'s dashboard, exactly as they see it.';
  } catch (error) {
    content.hidden = true;
    snapshot = undefined;
    message.textContent = 'Could not load this dealer\'s leads. Try Refresh.';
    errorMessage.textContent = error instanceof Error ? error.message : 'Unknown error.';
    readError.hidden = false;
  } finally {
    skeleton.hidden = true;
    dealerPick.disabled = refresh.disabled = false;
    loading = false;
  }
}
content.addEventListener('click', event => {
  const target = event.target as Element;
  const record = target.closest<HTMLButtonElement>('button[data-record]');
  if (record) {
    review(record.dataset.record!);
    return;
  }
  const page = target.closest<HTMLButtonElement>('button[data-customers]');
  if (page && snapshot) {
    customerPage += Number(page.dataset.customers);
    const leads = source.value === '' ? snapshot.leads : snapshot.leads.filter(lead => sourceOption(lead.source) === source.value);
    renderCustomers(leads);
    byId('customer-pager').querySelector<HTMLButtonElement>('button[data-customers="' + page.dataset.customers + '"]:not(:disabled)')?.focus();
  }
});
detail.addEventListener('click', event => {
  const button = (event.target as Element).closest<HTMLButtonElement>('button[data-open]');
  if (!button || !openLead) return;
  const status = detail.querySelector('#open-status');
  openLead(button.dataset.open!).catch(() => {
    if (status) status.textContent = 'This lead could not be opened here. Find it in the Leads tab.';
  });
});

if (environment === 'inactive') {
  refresh.hidden = true;
  filters.hidden = true;
  message.textContent = 'Open this tab in the dealer portal, or start the local synthetic preview.';
} else {
  void load();
}
