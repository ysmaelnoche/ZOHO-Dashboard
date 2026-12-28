import { environment } from './config.js';
import type { LeadSnapshot } from './data/dashboard.js';
import type { ExecuteEscalation } from './data/escalation.js';
import { createZohoAdapter } from './data/zoho.js';
import { centralCrmView, emailSendingEnabled, liveSettings } from './live-settings.js';
import { manilaDay } from './data/manila.js';
import { byId, when } from './ui/common.js';
import { initializeZoho } from './zoho.js';

const refresh = byId<HTMLButtonElement>('refresh');
const filters = byId<HTMLFormElement>('filters');
const period = byId<HTMLSelectElement>('period');
const source = byId<HTMLSelectElement>('source');
const skeleton = byId('loading-skeleton');
const message = byId('message');
const banner = byId('environment');
const updated = byId('updated');
const progress = byId<HTMLProgressElement>('read-progress');
const retry = byId<HTMLButtonElement>('retry');
const readError = byId<HTMLDetailsElement>('read-error');
const errorMessage = byId('error-message');
const isDemo = environment === 'mock';
const switchView = document.querySelector<HTMLAnchorElement>('#switch-view');
const detail = document.querySelector<HTMLDialogElement>('#detail');
const dealerRequest = document.querySelector<HTMLDialogElement>('#dealer-request');
const executiveFilters = document.querySelector('#exec-filters') as HTMLElement | null;
const executiveDetail = document.querySelector<HTMLDialogElement>('#exec-detail');

let snapshot: LeadSnapshot | undefined;
let openLead: ((id: string) => Promise<boolean>) | undefined;
let openRequest: ((id: string) => Promise<boolean>) | undefined;
let executeEscalation: ExecuteEscalation | undefined;
let loading = false;

interface Pane {
  content: HTMLElement;
  skeleton: HTMLElement;
  /** Controls outside the content that show and hide with it. */
  actions?: HTMLElement;
  navigation: HTMLElement;
  links: HTMLAnchorElement[];
  selection?: string;
  matchCount?: number;
  render(snapshot: LeadSnapshot): number | void;
}

function createPane(kind: 'daily' | 'executive', content: string, render: Pane['render']): Pane {
  const navigation = byId(kind + '-navigation');
  return { content: byId(content), skeleton: byId(kind + '-skeleton'), navigation,
    links: Array.from(navigation.querySelectorAll('a')), render };
}

function showContent(pane: Pane, visible: boolean) {
  pane.content.hidden = !visible;
  if (pane.actions) pane.actions.hidden = !visible;
}

async function loadDailyPane() {
  const [{ Board }, { summarize }, { DealerFollowUpPreview }] = await Promise.all([
    import('./ui/dashboard.js'), import('./data/dashboard.js'), import('./ui/dealer-follow-up.js'),
  ]);
  const board = new Board();
  new DealerFollowUpPreview(() => snapshot, () => executeEscalation, () => openRequest);
  return createPane('daily', 'content', ({ leads, policy, asOf }) =>
    board.render(summarize(leads, policy, asOf, Number(period.value)), asOf, leads, openLead));
}

async function loadExecutivePane() {
  const [{ ExecutiveOverview }, { summarizeExecutive, executiveWindow }] = await Promise.all([
    import('./ui/executive.js'), import('./data/executive.js'),
  ]);
  const board = new ExecutiveOverview(() => openLead, isDemo);
  const read = (id: string) => byId<HTMLInputElement>(id).value;
  const pane = createPane('executive', 'executive-content', ({ leads, policy, asOf }) => {
    const mode = read('exec-period');
    const today = manilaDay(asOf);
    const month = byId<HTMLInputElement>('exec-month');
    const start = byId<HTMLInputElement>('exec-start');
    const end = byId<HTMLInputElement>('exec-end');
    month.max = today.slice(0, 7);
    start.max = end.max = today;
    if (!month.value && mode !== 'month') month.value = month.max;
    if (mode !== 'range') {
      if (!start.value) start.value = today.slice(0, 7) + '-01';
      if (!end.value) end.value = today;
    }
    const window = executiveWindow(asOf, mode, mode === 'month' ? month.value : start.value, end.value, leads);
    byId('exec-date-error').hidden = Boolean(window);
    showContent(pane, Boolean(window));
    if (!window) return;
    const report = summarizeExecutive(leads, policy, asOf, window);
    board.render(report, source.selectedOptions[0]?.textContent ?? 'All sources');
    return report.totals.leads;
  });
  pane.actions = byId('exec-export-actions');
  return pane;
}

const edition = document.body.dataset.edition;
const [dailyPane, executivePane] = await Promise.all([
  edition === 'executive' ? undefined : loadDailyPane(),
  edition === 'daily' ? undefined : loadExecutivePane(),
]);
const panes = [dailyPane, executivePane].filter(pane => pane !== undefined);
let active = panes[0];

const sourceOption = (value: string | null) => value === null ? 'missing' : 'value:' + value;

function syncSkeleton() {
  skeleton.hidden = !loading;
  for (const pane of panes) pane.skeleton.hidden = pane !== active;
}

function configureSourceFilter(current: LeadSnapshot) {
  const previous = source.value;
  const values = new Set(current.leads.map(lead => lead.source));
  const recorded = [...values].filter((value): value is string => value !== null).sort((a, b) => a.localeCompare(b));
  const options = [new Option('All sources', ''), ...recorded.map(value => new Option(value, sourceOption(value)))];
  if (values.has(null)) options.push(new Option('Not recorded', sourceOption(null)));
  source.replaceChildren(...options);
  source.value = options.some(option => option.value === previous) ? previous : '';
  source.disabled = options.length === 1;
}

function render() {
  if (executiveFilters) {
    const mode = byId<HTMLSelectElement>('exec-period').value;
    byId('exec-month-field').hidden = mode !== 'month';
    byId('exec-start-field').hidden = byId('exec-end-field').hidden = mode !== 'range';
  }
  if (!snapshot) return;
  const current = snapshot;
  for (const pane of panes) showContent(pane, pane === active &&
    (pane !== executivePane || byId('exec-date-error').hidden));
  const selection = JSON.stringify([source.value, ...(active === executivePane && executiveFilters ?
    Array.from(executiveFilters.querySelectorAll('select,input'), item => (item as HTMLInputElement).value) : [period.value])]);
  if (selection !== active.selection) {
    const leads = source.value === '' ? current.leads : current.leads.filter(lead => sourceOption(lead.source) === source.value);
    active.matchCount = active.render({ ...current, leads }) ?? undefined;
    active.selection = selection;
  }
  if (active === executivePane && active.matchCount !== undefined) {
    const count = active.matchCount;
    message.textContent = count.toLocaleString('en-PH') + (count === 1 ? ' lead matches' : ' leads match') + ' these filters.';
  } else if (active === executivePane) {
    message.textContent = 'Choose a reporting period to view results.';
  } else {
    message.textContent = isDemo ? 'Synthetic data loaded.' :
      current.leads.length === 0 ? 'No leads in ' + centralCrmView.name + ' are visible to this user.' :
      current.leads.length + (current.leads.length === 1 ? ' lead loaded' : ' leads loaded');
  }
  const time = document.createElement('time');
  time.dateTime = new Date(current.asOf).toISOString();
  time.textContent = when(current.asOf);
  updated.replaceChildren('As of ', time);
  updated.hidden = false;
}

async function load() {
  if (environment === 'inactive' || loading) return;
  loading = true;
  refresh.disabled = true;
  source.disabled = true;
  filters.setAttribute('aria-busy', 'true');
  message.textContent = isDemo ? 'Loading demo data…' : 'Loading ' + centralCrmView.name + '…';
  progress.hidden = false;
  retry.hidden = true;
  readError.hidden = true;
  readError.open = false;
  errorMessage.textContent = '';
  snapshot = undefined;
  for (const pane of panes) {
    pane.selection = undefined;
    showContent(pane, false);
  }
  syncSkeleton();
  updated.hidden = true;
  detail?.close();
  dealerRequest?.close();
  executiveDetail?.close();
  try {
    if (isDemo) {
      const { mockAdapter } = await import('./data/mock.js');
      snapshot = await mockAdapter.load();
    } else {
      const { sdk, zrc } = await initializeZoho();
      if (emailSendingEnabled && dailyPane && typeof zrc.post === 'function') {
        const { createEscalationClient } = await import('./data/escalation.js');
        const post = zrc.post.bind(zrc);
        executeEscalation = createEscalationClient(post);
      }
      snapshot = await createZohoAdapter((path, options) => zrc.get(path, options), liveSettings, { executive: Boolean(executivePane) }).load();
      if (sdk.CRM?.UI?.Record?.open) {
        const record = sdk.CRM.UI.Record;
        openLead = id => record.open({ Entity: 'Leads', RecordID: id });
        openRequest = id => record.open({ Entity: 'PH_Dealer_Escalations', RecordID: id });
      }
    }
    configureSourceFilter(snapshot);
    render();
  } catch (error) {
    snapshot = undefined;
    for (const pane of panes) showContent(pane, false);
    source.replaceChildren(new Option('All sources', ''));
    source.disabled = true;
    message.textContent = isDemo ? 'Could not load demo leads. Try again.' : 'Could not load leads from Zoho CRM. Try again.';
    if (error instanceof Error && error.message) {
      errorMessage.textContent = error.message;
      readError.hidden = false;
    }
    retry.hidden = false;
  } finally {
    progress.hidden = true;
    filters.removeAttribute('aria-busy');
    refresh.disabled = false;
    loading = false;
    syncSkeleton();
  }
}

filters.addEventListener('submit', event => event.preventDefault());
filters.addEventListener('change', render);
refresh.addEventListener('click', () => void load());
retry.addEventListener('click', () => void load());

function syncView() {
  const previous = active;
  active = panes.find(pane => pane.links.some(link => link.hash === location.hash)) ?? panes[0];
  const executive = active === executivePane;
  const current = active.links.find(link => link.hash === location.hash) ?? active.links[0];
  for (const pane of panes) {
    pane.navigation.hidden = pane !== active;
    for (const link of pane.links) {
      if (link === current) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }
  if (switchView) {
    switchView.textContent = executive ? 'Daily Operations' : 'Executive Overview';
    switchView.href = executive ? '#overview' : '#executive';
  }
  byId('workspace-title').textContent = executive ? 'Executive Overview' : 'Daily Operations';
  const title = byId('dashboard-title');
  title.textContent = executive ? 'Philippine sales & dealer performance' : 'CRM handoff board';
  period.closest('label')!.hidden = executive;
  if (executiveFilters) executiveFilters.hidden = !executive;
  if (active !== previous) {
    syncSkeleton();
    detail?.close();
    dealerRequest?.close();
    executiveDetail?.close();
    render();
    if (snapshot && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const view = active.content;
      for (const animation of view.getAnimations()) animation.cancel();
      view.animate([{ opacity: .65 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
    }
  }
}

window.addEventListener('hashchange', () => {
  syncView();
  if (location.hash === '#executive' || location.hash === '#overview') {
    byId('dashboard-title').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  } else if (location.hash) {
    document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' });
  }
});
syncView();

if (environment !== 'inactive') {
  banner.textContent = isDemo ? 'DEMO DATA' : 'LIVE · READ ONLY';
  banner.classList.toggle('sample', isDemo);
  banner.hidden = false;
  void load();
} else {
  filters.hidden = true;
  message.textContent = 'Open the widget in Zoho CRM or start the local synthetic preview.';
}
