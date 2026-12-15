import { environment } from '../config.js';
import { byId, escape } from '../ui/common.js';
import { actionLabel, summarizeDealer, type DealerReport, type DealerSnapshot, type NextAction } from './data.js';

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
const actionList = byId('action-list');
const openStatus = byId('open-status');
const chips = Array.from(document.querySelectorAll<HTMLButtonElement>('.chip'));

let report: DealerReport | undefined;
let openLead: OpenLead | undefined;
let filter: 'all' | 'late' | 'today' = 'all';
let loading = false;
let asOfTime = 0;

const clock = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' });
const dayClock = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' });
const dateOnly = (time: number) => day.format(time);

function dueText(action: NextAction, asOf: number) {
  if (action.due === null) return 'No next date set';
  const sameDay = dateOnly(action.due) === dateOnly(asOf);
  const label = sameDay ? 'today ' + clock.format(action.due) : dayClock.format(action.due);
  if (!action.late) return 'Due ' + label;
  const minutes = Math.max(1, Math.round((asOf - action.due) / 60000));
  const late = minutes < 60 ? minutes + ' min' : minutes < 1440 ? Math.round(minutes / 60) + ' h' : Math.round(minutes / 1440) + ' d';
  return late + ' late · was due ' + label;
}

function renderMetrics(current: DealerReport) {
  const { metrics } = current;
  const tiles: [string, number, string, string][] = [
    ['New today', metrics.newToday, 'Leads received today', ''],
    ['Not yet contacted', metrics.notContacted,
      metrics.pastTarget ? metrics.pastTarget + ' past the 1-hour target' : 'All within the 1-hour target',
      metrics.pastTarget ? 'critical' : ''],
    ['Follow-ups overdue', metrics.followOverdue, 'Next action date has passed', metrics.followOverdue ? 'critical' : ''],
    ['Follow-ups due today', metrics.followToday, 'Still due later today', metrics.followToday ? 'warning' : ''],
    ['Sales this month', metrics.salesThisMonth, 'Sale reported or marked Sold', ''],
  ];
  byId('metrics').innerHTML = tiles.map(([name, value, note, tone]) =>
    '<li class="metric ' + tone + '"><span class="metric-name">' + escape(name) + '</span><strong>' + value +
    '</strong><span class="metric-note">' + escape(note) + '</span></li>').join('');
}

function renderActions(current: DealerReport, asOf: number) {
  const visible = current.actions.filter(action =>
    filter === 'all' ? true : filter === 'late' ? action.late : action.due !== null && dateOnly(action.due) === current.today);
  for (const chip of chips) chip.setAttribute('aria-pressed', String(chip.dataset.filter === filter));
  if (!visible.length) {
    actionList.innerHTML = '<li class="empty">' + (current.actions.length ? 'Nothing in this filter.' : 'No actions waiting. Nice work.') + '</li>';
    return;
  }
  actionList.innerHTML = visible.map(action => {
    const tone = action.late ? 'critical' : action.kind === 'follow-today' || action.kind === 'first-due' ? 'warning' : '';
    const lead = action.lead;
    const details = [lead.outcome ?? 'No update yet', lead.priority ? lead.priority + ' priority' : null]
      .filter(Boolean).join(' · ');
    return '<li class="action ' + tone + '"><div><strong class="lead-name">' + escape(lead.name ?? 'Name unavailable') +
      '</strong><span class="action-kind">' + escape(actionLabel[action.kind]) + '</span><span class="muted">' +
      escape(dueText(action, asOf)) + '</span><span class="muted small">' + escape(details) + '</span></div>' +
      (openLead ? '<button type="button" class="button quiet" data-open="' + escape(lead.id) + '">Open</button>' : '') + '</li>';
  }).join('');
}

function renderStatus(current: DealerReport) {
  const max = Math.max(1, ...current.byOutcome.map(row => row.count));
  byId('status-note').textContent = current.metrics.total + (current.metrics.total === 1 ? ' lead' : ' leads') +
    ' assigned to you · ' + current.metrics.open + ' still open';
  byId('status-list').innerHTML = current.byOutcome.map(row =>
    '<li><span class="bar-label">' + escape(row.label) + '</span><span class="bar-track" aria-hidden="true"><span style="width:' +
    Math.round(row.count / max * 100) + '%"></span></span><strong>' + row.count + '</strong></li>').join('') ||
    '<li class="empty">No leads assigned yet.</li>';
}

function show(snapshot: DealerSnapshot) {
  report = summarizeDealer(snapshot.leads, snapshot.asOf);
  renderMetrics(report);
  renderActions(report, snapshot.asOf);
  renderStatus(report);
  const hidden = byId('hidden-fields');
  hidden.hidden = !snapshot.hiddenFields.length;
  hidden.textContent = snapshot.hiddenFields.length
    ? 'Some lead fields are not visible to your portal profile (' + snapshot.hiddenFields.join(', ') + '). Counts that need them may be lower.' : '';
  content.hidden = false;
  const time = document.createElement('time');
  time.dateTime = new Date(snapshot.asOf).toISOString();
  time.textContent = dayClock.format(snapshot.asOf) + ' PHT';
  updated.replaceChildren('As of ', time);
  updated.hidden = false;
  asOfTime = snapshot.asOf;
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
    const { initializePortalSdk, readPortalUser, readDealerLeads } = await import('./zoho.js');
    const sdk = await initializePortalSdk();
    const user = await readPortalUser(sdk);
    who.textContent = user.name ? 'Signed in as ' + user.name : '';
    who.hidden = !user.name;
    if (!user.portal) {
      notice.hidden = false;
      refresh.hidden = true;
      message.textContent = 'No leads loaded.';
      return;
    }
    banner.textContent = 'LIVE · READ ONLY';
    banner.hidden = false;
    const snapshot = await readDealerLeads(options => sdk.CRM.API.getAllRecords(options));
    const record = sdk.CRM.UI?.Record;
    if (record?.open) openLead = id => record.open({ Entity: 'Leads', RecordID: id });
    show(snapshot);
    message.textContent = snapshot.leads.length ? 'Your leads are up to date.' : 'No leads are assigned to you yet.';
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

for (const chip of chips) chip.addEventListener('click', () => {
  filter = (chip.dataset.filter as typeof filter) ?? 'all';
  if (report) renderActions(report, asOfTime);
});

actionList.addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-open]');
  if (!button || !openLead) return;
  openStatus.textContent = '';
  openLead(button.dataset.open!).catch(() => {
    openStatus.textContent = 'This lead could not be opened here. Find it in the Leads tab.';
  });
});

refresh.addEventListener('click', () => void load());
byId('preview').addEventListener('click', () => {
  notice.hidden = true;
  void loadDemo('Sample data only. These are not real leads.');
});

if (environment === 'inactive') {
  refresh.hidden = true;
  message.textContent = 'Open this tab in the dealer portal, or start the local synthetic preview.';
} else {
  void load();
}
