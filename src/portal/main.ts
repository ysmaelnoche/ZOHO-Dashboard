import { environment } from '../config.js';
import { executiveWindow } from '../data/executive.js';
import { manilaDay } from '../data/manila.js';
import { summarizePerformance, type DealerLead } from '../dealer/data.js';
import { byId, escape } from '../ui/common.js';
import { icons } from './icons.js';
import { applyDraft, callCalendar, customers, doneToday, draftProblem, historyOf, initials, interestedCount, nextWorkingDay, noAnswerStreak,
  outcomeById, productCounts, remarksOf, reminderTime, timeText, type Customer, type Draft, type FollowUp, type ListId, type OutcomeId } from './model.js';
import { customersView, customerView, helpView, logStepOne, logStepTwo, resultsView, savedLine, savedView, todayView, type FormState, type Period } from './views.js';
import { UnsureError, type PortalData, type Session } from './zoho.js';

type Tab = 'today' | 'customers' | 'help' | 'results';
type Screen = Tab | 'customer' | 'log' | 'details' | 'saved';
const tabs: readonly { id: Tab; short: string; label: string; icon: string }[] = [
  { id: 'today', short: 'Today', label: 'Today', icon: icons.today },
  { id: 'customers', short: 'Customers', label: 'Customers', icon: icons.customers },
  { id: 'help', short: 'Help', label: 'Help from TVS', icon: icons.help },
  { id: 'results', short: 'Results', label: 'Results', icon: icons.results },
];

const app = byId('app');
const bar = byId('bar');
const screenBox = byId('screen');
const tabBar = byId('tabs');
const live = byId('live');
const wideQuery = window.matchMedia('(min-width: 900px)');
/** CRM workflows need a few seconds to copy a new follow-up onto the lead. */
const workflowDelayMs = 8_000;
const refreshEveryMs = 5 * 60_000;

const emptyForm = (): FormState => ({ outcome: null, day: null, picking: false, unit: '', reason: '', note: '' });

let now = () => Date.now();
let session: Session | undefined;
let staffDealer: string | null = null;
let data: PortalData | undefined;
/** Leads the dealer just updated, shown as saved until CRM returns the same or a newer follow-up. */
const pending = new Map<string, { lead: DealerLead; call: FollowUp }>();
let loading = false;
let loadError: string | null = null;
let lastLoad = 0;

let screen: Screen = 'today';
let from: Tab = 'today';
let selected: string | null = null;
let list: ListId = 'call';
let search = '';
let period: Period = 'this-month';
let form = emptyForm();
let saving = false;
let formError: { text: string; refresh: boolean } | null = null;
let saved: { line: string; id: string } | null = null;

const leads = (): DealerLead[] => (data?.snapshot.leads ?? []).map(lead => pending.get(lead.id)?.lead ?? lead);
const followUps = (): FollowUp[] => [...data?.followUps ?? [], ...[...pending.values()].map(item => item.call)
  .filter(call => !data?.followUps?.some(existing => existing.id === call.id))];
const canSave = () => session?.kind === 'dealer';
const all = () => customers(leads(), followUps(), now());

function draft(): Draft | null {
  if (!form.outcome) return null;
  return { outcome: form.outcome, day: form.day, unit: form.unit, reason: form.reason, note: form.note };
}

function renderBar(items: readonly Customer[]) {
  const dealer = data?.snapshot.leads.find(lead => lead.dealer)?.dealer?.name ?? (session?.kind === 'dealer' ? session.name : null);
  const inside = !tabs.some(tab => tab.id === screen);
  const title = screen === 'customer' ? 'Customer' : screen === 'saved' ? '' : 'Log the call';
  bar.className = 'bar' + (inside && screen !== 'saved' ? ' inside' : '');
  bar.innerHTML = '<img class="logo" src="./assets/tvs-report-logo.png" alt="TVS Motor">' +
    (inside && screen !== 'saved' ? '<div class="back-row"><button type="button" class="icon-button" data-act="back" data-key="back" aria-label="Back">' + icons.back + '</button><b>' + title + '</b></div>' : '') +
    '<div class="dealer">' + (environment === 'mock' ? '<span class="sample">Sample data</span>' : '') +
    (session?.kind === 'staff' ? '<label class="staff"><span class="sr">Dealer</span><select data-input="dealer" data-key="dealer"><option value="">Choose a dealer</option>' +
      session.dealers.map(item => '<option value="' + escape(item.id) + '"' + (item.id === staffDealer ? ' selected' : '') + '>' + escape(item.name) + ' (' + item.leads + ')</option>').join('') + '</select></label>'
      : dealer ? '<span class="dealer-name">' + escape(dealer) + '</span><span class="avatar tiny" aria-hidden="true">' + escape(initials(dealer)) + '</span>' : '') +
    '<button type="button" class="icon-button" data-act="refresh" data-key="refresh" aria-label="Refresh"' + (loading ? ' disabled' : '') + '>' + icons.refresh + '</button></div>';
  tabBar.hidden = !data;
  app.classList.toggle('no-tabs', !data || inside);
  const current = inside ? from : screen;
  const calls = items.filter(item => item.list === 'call').length;
  tabBar.innerHTML = tabs.map(tab => '<button type="button" data-act="go" data-arg="' + tab.id + '" data-key="go:' + tab.id + '"' + (tab.id === current ? ' aria-current="page"' : '') + '>' + tab.icon +
    '<span class="short">' + tab.short + '</span><span class="long">' + tab.label + '</span>' + (tab.id === 'help' ? '<small class="long">Soon</small>' : '') +
    (tab.id === 'today' && calls ? '<span class="sr">, ' + calls + ' waiting</span>' : '') + '</button>').join('');
}

function results() {
  const asOf = now();
  const rows = leads();
  const window = executiveWindow(asOf, period, '', '', rows)!;
  const report = summarizePerformance(rows, asOf, window);
  const cohort = report.executive.cohort.map(item => item.lead as DealerLead);
  const difference = report.previous ? report.current.sold - report.previous.sold : 0;
  // The Executive rule compares with the same number of days one period earlier.
  const before = period === '1' ? 'this time yesterday' : 'this time last month';
  const month = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', month: 'long' }).format(asOf);
  return resultsView({ period, title: period === '1' ? 'Customers sent today' : period === 'all' ? 'All customers so far' : 'Customers sent in ' + month,
    sold: report.current.sold, checking: report.current.awaitingCheck,
    comparison: report.previous && difference ? Math.abs(difference) + (difference > 0 ? ' more' : ' fewer') + ' than ' + before : null,
    funnel: [{ label: 'Sent to you by TVS', count: report.current.received }, { label: 'You called', count: report.current.contacted },
      { label: 'Interested', count: interestedCount(cohort) }, { label: 'Bought', count: report.current.sold }],
    calendar: data?.followUps ? callCalendar(followUps(), asOf) : null, products: productCounts(cohort) });
}

function screenHtml(items: readonly Customer[]): string {
  const calls = items.filter(item => item.list === 'call');
  const wide = wideQuery.matches;
  if (!data) return '';
  const item = items.find(customer => customer.lead.id === selected);
  const messages = data.messages;
  const formView = () => ({ form, now: now(), history: item ? historyOf(followUps(), item.lead.id) : [], products: productCounts(data!.snapshot.leads, 50).map(row => row.name), saving, error: formError });
  const page = (customer: Customer) => customerView({ item: customer, now: now(), history: data!.followUps ? historyOf(followUps(), customer.lead.id) : null, messages,
    canSave: canSave(), form: wide ? formView() : null });
  switch (screen) {
    case 'today': {
      const queue = todayView({ now: now(), calls, done: doneToday(items, now()), messages, canSave: canSave(), wide, selected });
      if (!wide) return queue;
      const banner = saved ? '<p class="toast">' + icons.check + '<span><b>Saved.</b> ' + escape(saved.line) + '</span></p>' : '';
      return '<div class="split"><div class="side">' + queue + '</div><div class="panel">' + banner + (item ? '<div class="card">' + page(item) + '</div>' : '') + '</div></div>';
    }
    case 'customers': return customersView(items, list, search);
    case 'help': return helpView();
    case 'results': return results();
    case 'customer': return item ? (wide ? '<div class="card single">' + page(item) + '</div>' : page(item)) : '';
    case 'log': return item ? logStepOne(item, form.outcome) : '';
    case 'details': return item && form.outcome ? logStepTwo(formView()) : '';
    case 'saved': return savedView(saved?.line ?? '', calls[0]);
  }
}

/** Redraws the page. `moved` means a new screen: start at the top and move focus to its heading. */
function render(moved = false) {
  const items = data ? all() : [];
  const wide = wideQuery.matches;
  if (wide && screen === 'today') {
    const calls = items.filter(item => item.list === 'call');
    if (!calls.some(item => item.lead.id === selected)) {
      selected = calls[0]?.lead.id ?? null;
      resetForm();
    }
  }
  // Steps that only exist on a phone fold back into the page when the window gets wider.
  if (wide && (screen === 'log' || screen === 'details')) screen = 'customer';
  if (wide && screen === 'saved') screen = 'today';
  if (data && ['customer', 'log', 'details'].includes(screen) && !items.some(item => item.lead.id === selected)) screen = from;
  const active = document.activeElement as HTMLElement | null;
  const key = moved ? null : active?.dataset?.key;
  const field = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active : null;
  const caret = field && field.type !== 'date' ? [field.selectionStart, field.selectionEnd] as const : null;
  const top = screenBox.scrollTop;
  renderBar(items);
  screenBox.dataset.screen = screen;
  screenBox.innerHTML = (loadError ? '<div class="error" role="alert"><p><b>We couldn’t load your customers.</b> Check your connection, then try again.</p><details><summary>Details for TVS</summary><p>' +
    escape(loadError) + '</p></details><button type="button" class="chip" data-act="refresh" data-key="retry">Try again</button></div>' : '') +
    (data ? screenHtml(items) : loadError ? '' : session?.kind === 'staff' && !loading
      ? '<section class="card"><h1 tabindex="-1">Staff view</h1><p>Choose a dealer at the top to see what they see. You can look, but only the dealer can log calls.</p></section>'
      : '<p class="loading" role="status">Loading your customers…</p>');
  if (moved) {
    screenBox.scrollTop = 0;
    screenBox.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    return;
  }
  screenBox.scrollTop = top;
  if (!key) return;
  const target = app.querySelector<HTMLElement>('[data-key="' + CSS.escape(key) + '"]');
  target?.focus({ preventScroll: true });
  if (caret && caret[0] !== null && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) target.setSelectionRange(caret[0], caret[1]);
}

function resetForm() {
  form = emptyForm();
  formError = null;
}

const show = (next: Screen) => {
  screen = next;
  if (next === 'today' || next === 'customers' || next === 'help' || next === 'results') from = next;
  render(true);
};

function openCustomer(id: string) {
  saved = null;
  if (selected !== id) resetForm();
  selected = id;
  if (wideQuery.matches && screen === 'today') {
    render();
    screenBox.querySelector<HTMLElement>('.panel h1')?.focus({ preventScroll: true });
    return;
  }
  if (screen === 'saved') from = 'today';
  show('customer');
}

function chooseOutcome(id: OutcomeId) {
  const today = manilaDay(now());
  const lead = leads().find(item => item.id === selected);
  const second = id === 'noanswer' && noAnswerStreak(historyOf(followUps(), selected ?? '')) >= 1;
  form = { ...form, outcome: id, picking: false, reason: id === 'no' ? form.reason : '', unit: id === 'bought' ? form.unit || (lead?.customer?.product ?? '') : '',
    day: id === 'noanswer' && !second ? nextWorkingDay(today) : null };
  formError = null;
  if (wideQuery.matches) render();
  else show('details');
}

async function save() {
  const current = draft();
  const lead = leads().find(item => item.id === selected);
  if (!current || !lead || saving || session?.kind !== 'dealer') return;
  const problem = draftProblem(current, manilaDay(now()));
  if (problem || !lead.dealer) {
    formError = { text: problem ?? 'This customer has no dealer in Zoho. Please tell the TVS team.', refresh: false };
    render();
    return;
  }
  saving = true;
  formError = null;
  render();
  try {
    const id = await session.save(lead.id, lead.dealer.id, current);
    const time = now();
    pending.set(lead.id, { lead: applyDraft(lead, current, time), call: { id, leadId: lead.id, created: time, outcome: outcomeById(current.outcome).crm, remarks: remarksOf(current),
      next: current.day && outcomeById(current.outcome).date !== 'none' ? Date.parse(reminderTime(current.day)) : null } });
    saved = { id: lead.id, line: savedLine(current.outcome, current.day) };
    saving = false;
    live.textContent = 'Saved. ' + saved.line;
    resetForm();
    if (wideQuery.matches) {
      selected = null;
      show(from === 'customers' ? 'customers' : 'today');
    } else show('saved');
    window.setTimeout(() => void load(true), workflowDelayMs);
  } catch (error) {
    saving = false;
    const unsure = error instanceof UnsureError;
    formError = { refresh: unsure, text: unsure ? 'We’re not sure this was saved. Check before you save again, so it isn’t logged twice.'
      : 'This was not saved. ' + (error instanceof Error ? error.message : 'Please try again.') };
    render();
  }
}

/** Reads everything again. A quiet load keeps the current page if it fails. */
async function load(quiet = false) {
  if (loading || saving || !session || (session.kind === 'staff' && !staffDealer)) return;
  loading = true;
  if (!quiet) render();
  const dealer = staffDealer;
  try {
    const next = session.kind === 'staff' ? await session.load(dealer!) : await session.load();
    if (dealer !== staffDealer) return;
    data = next;
    lastLoad = Date.now();
    loadError = null;
    for (const [id, item] of pending) {
      const lead = next.snapshot.leads.find(row => row.id === id);
      // CRM's clock and this device's can differ a little.
      if (!lead || (lead.lastFollowUp !== null && lead.lastFollowUp >= item.call.created - 120_000 && lead.outcome === item.call.outcome)) pending.delete(id);
    }
    if (!quiet) live.textContent = 'Updated at ' + timeText(now());
  } catch (error) {
    if (!quiet || !data) {
      data = undefined;
      loadError = error instanceof Error ? error.message : 'Unknown error.';
    }
  } finally {
    loading = false;
    // Never redraw under someone who is typing.
    if (!quiet || !(document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLInputElement)) render();
    if (dealer !== staffDealer) void load();
  }
}

app.addEventListener('click', event => {
  const target = (event.target as Element).closest<HTMLElement>('[data-act]');
  if (!target || saving) return;
  const arg = target.dataset.arg ?? '';
  switch (target.dataset.act) {
    case 'go': saved = null; show(arg as Tab); break;
    case 'open': openCustomer(arg); break;
    case 'log': if (selected !== arg) { selected = arg; resetForm(); } show('log'); break;
    case 'back': show(screen === 'details' ? 'log' : screen === 'log' && from === 'customers' ? 'customer' : from); break;
    case 'list': list = arg as ListId; search = ''; render(); break;
    case 'period': period = arg as Period; render(); break;
    case 'outcome': chooseOutcome(arg as OutcomeId); break;
    case 'day': form = { ...form, day: arg, picking: false }; formError = null; render(); break;
    case 'pick': form = { ...form, picking: true }; render(); app.querySelector<HTMLElement>('[data-input="day"]')?.focus(); break;
    case 'reason': form = { ...form, reason: arg }; formError = null; render(); break;
    case 'save': void save(); break;
    case 'refresh': formError = null; void (session ? load() : start()); break;
  }
});

app.addEventListener('input', event => {
  const target = event.target as HTMLInputElement;
  switch (target.dataset.input) {
    case 'search': search = target.value; render(); break;
    case 'note': form.note = target.value; break;
    case 'unit': form.unit = target.value; break;
    case 'day': form.day = target.value || null; break;
  }
});
app.addEventListener('change', event => {
  const target = event.target as HTMLSelectElement;
  if (target.dataset.input !== 'dealer') return;
  staffDealer = target.value || null;
  data = undefined;
  loadError = null;
  selected = null;
  screen = from = 'today';
  resetForm();
  render();
  void load();
});
wideQuery.addEventListener('change', () => render());

// Keeps the countdown rings and times right, and picks up new customers.
window.setInterval(() => {
  if (!data || saving || document.hidden) return;
  if (Date.now() - lastLoad > refreshEveryMs) void load(true);
  else if (!(document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLInputElement)) render();
}, 30_000);

async function start() {
  loading = true;
  loadError = null;
  render();
  try {
    if (environment === 'mock') {
      const { demoNow, demoSession } = await import('./mock.js');
      const opened = Date.now();
      now = () => demoNow + (Date.now() - opened);
      session = demoSession(now);
    } else {
      const { openSession } = await import('./zoho.js');
      session = await openSession();
    }
  } catch (error) {
    loadError = error instanceof Error ? error.message : 'Unknown error.';
  }
  loading = false;
  render();
  await load();
}

if (environment === 'inactive') screenBox.innerHTML = '<p class="loading">Open this page from the dealer portal.</p>';
else void start();
