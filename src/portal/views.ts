import { manilaDay } from '../data/manila.js';
import { escape } from '../ui/common.js';
import { icons } from './icons.js';
import { addDays, dayStart, dayText, dialable, historyOf, initials, momentText, nameOf, noAnswerStreak, nextWorkingDay, outcomeById,
  outcomes, reasons, weekdayText, type CalendarDay, type Customer, type FollowUp, type ListId, type OutcomeId } from './model.js';

export interface FormState { outcome: OutcomeId | null; day: string | null; picking: boolean; unit: string; reason: string; note: string }
export interface FormView {
  form: FormState;
  now: number;
  history: readonly FollowUp[];
  products: readonly string[];
  saving: boolean;
  error: { text: string; refresh: boolean } | null;
}

/** act + arg name the handler in main.ts. key keeps keyboard focus in place after a redraw. */
const act = (name: string, arg = '') => ' data-act="' + name + '"' + (arg ? ' data-arg="' + escape(arg) + '"' : '') + ' data-key="' + escape(name + ':' + arg) + '"';
const plural = (count: number, one: string, many: string) => count + ' ' + (count === 1 ? one : many);
const button = (label: string, action: string, className = 'button', extra = '') =>
  '<button type="button" class="' + className + '"' + action + extra + '>' + label + '</button>';

function avatar(item: Customer, size: 'big' | 'small') {
  const text = '<span class="ini">' + escape(initials(item.lead.name)) + '</span>';
  if (item.list !== 'call') return '<span class="avatar ' + size + ' tone-' + item.tone + '" aria-hidden="true">' + text + '</span>';
  // The ring fills over the 1-hour first-call target, and turns red and full when it is late.
  const circle = '<circle cx="22" cy="22" r="19.5" pathLength="100"';
  return '<span class="ring ' + size + ' tone-' + item.tone + '" aria-hidden="true"><svg viewBox="0 0 44 44">' + circle + ' class="track"/>' +
    (item.used ? circle + ' class="used" stroke-dasharray="' + Math.max(2, Math.round(item.used * 100)) + ' 100"/>' : '') + '</svg>' + text + '</span>';
}

const callLink = (item: Customer, className: string) => {
  const phone = item.lead.customer?.phone;
  return phone ? '<a class="' + className + '" href="tel:' + escape(dialable(phone)) + '">' + icons.phone + '<span>Call ' + escape(phone) + '</span></a>'
    : '<p class="' + className + ' off">No phone number</p>';
};
const textLink = (item: Customer, className = 'button line') => {
  const phone = item.lead.customer?.phone;
  return phone ? '<a class="' + className + '" href="sms:' + escape(dialable(phone)) + '">' + icons.message + 'Text</a>' : '';
};
const open = (item: Customer) => item.list === 'call' || item.list === 'follow';

export interface TodayView {
  now: number; calls: readonly Customer[]; done: number; messages: ReadonlyMap<string, string>;
  canSave: boolean; wide: boolean; selected: string | null;
}

function greeting(now: number) {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', hourCycle: 'h23' }).format(now));
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

const quote = (item: Customer, messages: ReadonlyMap<string, string>) => {
  const message = messages.get(item.lead.id);
  return message ? '<p class="quote">“' + escape(message) + '”<small>' + escape((item.lead.source ? 'From ' + item.lead.source + ', ' : '') + dayText(item.lead.created)) + '</small></p>' : '';
};

const queueRow = (item: Customer, pressed: boolean | null) => '<li><button type="button" class="queue-row"' + act('open', item.lead.id) +
  (pressed === null ? '' : ' aria-pressed="' + pressed + '"') + '>' + avatar(item, 'small') + '<span class="who"><b>' + escape(nameOf(item.lead)) +
  '</b><span>' + escape(item.line) + '</span></span><span class="when tone-' + item.tone + '">' + escape(item.when) + '</span></button></li>';

export function todayView({ now, calls, done, messages, canSave, wide, selected }: TodayView) {
  const total = calls.length + done;
  const progress = total ? '<div class="progress"><p><span>Done today</span><b>' + done + ' of ' + total + '</b></p><progress max="' + total + '" value="' + done +
    '" aria-label="Customers done today"></progress></div>' : '';
  const heading = '<div class="hello"><p>' + greeting(now) + '</p><h1 tabindex="-1">' + (calls.length
    ? plural(calls.length, 'customer needs you today', 'customers need you today') : 'You’re all caught up') + '</h1></div>';
  if (!calls.length) {
    return heading + '<section class="card empty"><span class="tick">' + icons.done + '</span><p>No one is waiting for a call. New customers from TVS show up here.</p></section>' + progress;
  }
  if (wide) return heading + progress + '<ul class="queue">' + calls.map(item => queueRow(item, item.lead.id === selected)).join('') + '</ul>';
  const [first, ...rest] = calls;
  const details = [first.lead.customer?.product, first.lead.customer?.payment].filter(Boolean).join(', ');
  return heading + '<section class="card next" aria-label="Next customer"><div class="next-who">' + avatar(first, 'big') + '<div><p class="status tone-' + first.tone + '">' +
    escape(first.status) + '</p><h2><button type="button" class="plain"' + act('open', first.lead.id) + '>' + escape(nameOf(first.lead)) + '</button></h2><p>' + escape(details || 'No unit recorded') + '</p></div></div>' +
    quote(first, messages) + callLink(first, 'button') + '<div class="pair">' + textLink(first) +
    (canSave ? button(icons.check + 'Log the call', act('log', first.lead.id), 'button line') : '') + '</div></section>' +
    (rest.length ? '<section><h2 class="section-title">Also waiting</h2><ul class="queue">' + rest.map(item => queueRow(item, null)).join('') + '</ul></section>' : '') + progress;
}

const lists: readonly { id: ListId; label: string; help: string; none: string }[] = [
  { id: 'call', label: 'To call', help: 'New customers and follow-ups that are due.', none: 'No one is waiting for a call.' },
  { id: 'follow', label: 'Following up', help: 'Customers you’ve talked to, and the ones TVS is checking.', none: 'No follow-ups are planned.' },
  { id: 'bought', label: 'Bought', help: 'Sales you reported. TVS confirms each one.', none: 'No sales yet. They show up here once you log one.' },
  { id: 'lost', label: 'Didn’t buy', help: 'Customers who said no or couldn’t be reached.', none: 'None so far.' },
];

export function customersView(all: readonly Customer[], list: ListId, search: string) {
  const wanted = search.trim().toLowerCase();
  const digits = dialable(wanted);
  const found = wanted ? all.filter(({ lead }) => nameOf(lead).toLowerCase().includes(wanted) ||
    (digits.length > 2 && dialable(lead.customer?.phone ?? '').includes(digits))) : all.filter(item => item.list === list);
  const current = lists.find(item => item.id === list)!;
  const rows = found.map(item => '<li class="customer-row"><button type="button" class="customer"' + act('open', item.lead.id) + '>' +
    '<span class="avatar small tone-' + item.tone + '" aria-hidden="true"><span class="ini">' + escape(initials(item.lead.name)) + '</span></span><span class="who"><b>' + escape(nameOf(item.lead)) +
    '</b><span>' + escape(item.line) + '</span><span class="when tone-' + item.tone + '">' + escape(item.when) + '</span></span></button>' +
    (item.badge ? '<span class="badge badge-' + item.badge.toLowerCase().replace(/[^a-z]/g, '') + '">' + escape(item.badge) + '</span>'
      : open(item) && item.lead.customer?.phone ? '<a class="round" href="tel:' + escape(dialable(item.lead.customer.phone)) + '" aria-label="Call ' + escape(nameOf(item.lead)) + '">' + icons.phone + '</a>' : '') + '</li>').join('');
  return '<h1 tabindex="-1">Customers</h1><label class="search">' + icons.search + '<span class="sr">Search customers</span>' +
    '<input type="search" data-input="search" data-key="search" placeholder="Search by name or number" autocomplete="off" value="' + escape(search) + '"></label>' +
    '<div class="tiles" role="group" aria-label="Show">' + lists.map(item => '<button type="button" class="tile tile-' + item.id + '"' + act('list', item.id) +
      ' aria-pressed="' + (!wanted && item.id === list) + '"><b>' + all.filter(customer => customer.list === item.id).length + '</b><span>' + item.label + '</span></button>').join('') + '</div>' +
    '<p class="hint" id="found">' + (wanted ? plural(found.length, 'customer found', 'customers found') : current.help) + '</p>' +
    (rows ? '<ul class="customer-list">' + rows + '</ul>' : '<p class="card none">' + (wanted ? 'Check the spelling, or search by phone number.' : current.none) + '</p>');
}

const saidOf = (outcome: string | null) => outcomes.find(item => item.crm === outcome)?.label ?? outcome ?? 'Call logged';

function historyList(item: Customer, history: readonly FollowUp[] | null, now: number) {
  const { lead } = item;
  const steps = [{ title: 'Sent to you by TVS', sub: momentText(lead.created, now) + (lead.source ? ', from ' + lead.source : '') }];
  if (history) {
    for (const call of history) {
      steps.push({ title: saidOf(call.outcome), sub: momentText(call.created, now) + (call.remarks ? '. ' + call.remarks : '') });
    }
  } else if (lead.lastFollowUp !== null) steps.push({ title: saidOf(lead.outcome), sub: momentText(lead.lastFollowUp, now) });
  steps.push({ title: item.status, sub: item.list === 'call' && item.lead.firstUpdate === null ? 'Try to call within 1 hour' : '' });
  return '<section><h2 class="section-title">What happened so far</h2><ol class="history">' + steps.map(step => '<li><b>' + escape(step.title) + '</b>' +
    (step.sub ? '<span>' + escape(step.sub) + '</span>' : '') + '</li>').join('') + '</ol></section>';
}

export interface CustomerView {
  item: Customer; now: number; history: readonly FollowUp[] | null; messages: ReadonlyMap<string, string>; canSave: boolean; form: FormView | null;
}

/** The customer's details. On a computer the "How did it go?" form sits underneath. */
export function customerView({ item, now, history, messages, canSave, form }: CustomerView) {
  const { lead } = item;
  const fields: [string, string | null | undefined][] = [['How they’ll pay', lead.customer?.payment], ['When they’ll buy', lead.customer?.timeline],
    ['City', lead.customer?.city], ['Came from', lead.source], ...(lead.lossReason ? [['Why they didn’t buy', lead.lossReason] as [string, string]] : [])];
  const active = open(item);
  return '<div class="customer-page"><div class="customer-top"><div class="customer-head">' + avatar(item, 'big') + '<div><p class="status tone-' + item.tone + '">' + escape(item.status) +
    '</p><h1 tabindex="-1">' + escape(nameOf(lead)) + '</h1><p>' + escape(lead.customer?.product ?? 'No unit recorded') + '</p></div></div>' +
    (lead.customer?.phone ? '<div class="contact">' + callLink(item, 'button') + textLink(item) + '</div>' : '<p class="hint">No phone number is recorded for this customer.</p>') + '</div>' +
    quote(item, messages) + '<div class="customer-info"><dl class="card facts">' + fields.map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + escape(value ?? 'Not recorded') + '</dd></div>').join('') + '</dl>' +
    historyList(item, history, now) + '</div>' +
    (!active ? '' : !canSave ? '<p class="hint">Staff view. Only the dealer can log calls.</p>'
      : form ? '<section class="inline-form" aria-labelledby="how"><h2 id="how">How did it go?</h2>' + outcomeButtons(form.form.outcome, true) + (form.form.outcome ? formDetails(form, true) : '') + '</section>'
        : '<div class="sticky">' + button('Log the call', act('log', lead.id), 'button dark') + '</div>') + '</div>';
}

function outcomeButtons(chosen: OutcomeId | null, compact: boolean) {
  const main = outcomes.filter(item => item.id !== 'invalid' && item.id !== 'assist');
  const extra = outcomes.filter(item => item.id === 'invalid' || item.id === 'assist');
  return '<div class="outcomes' + (compact ? ' compact' : '') + '" role="group" aria-label="Call result">' + main.map(item => '<button type="button" class="outcome outcome-' + item.id + '"' +
    act('outcome', item.id) + ' aria-pressed="' + (chosen === item.id) + '"><span class="outcome-icon">' + icons[item.id as 'interested' | 'later' | 'noanswer' | 'bought' | 'no'] +
    '</span><span><b>' + item.label + '</b><small>' + item.help + '</small></span></button>').join('') + '</div>' +
    '<div class="extras"><span>Something else?</span>' + extra.map(item => button(item.label, act('outcome', item.id), 'chip', ' aria-pressed="' + (chosen === item.id) + '"')).join('') + '</div>';
}

const steps = (step: 1 | 2) => '<div class="steps" role="img" aria-label="Step ' + step + ' of 2"><i class="on"></i><i' + (step === 2 ? ' class="on"' : '') + '></i></div>';

export const logStepOne = (item: Customer, chosen: OutcomeId | null) => steps(1) + '<div><p class="hint">' +
  escape([nameOf(item.lead), item.lead.customer?.product].filter(Boolean).join(', ')) + '</p><h1 tabindex="-1">How did it go?</h1></div>' + outcomeButtons(chosen, false);

export const logStepTwo = (view: FormView) => steps(2) + formDetails(view, false);

const note = (icon: string, text: string) => '<p class="note">' + icon + '<span>' + text + '</span></p>';

function dateChoices({ form, now }: FormView) {
  const today = manilaDay(now);
  const quick: [string, string][] = form.outcome === 'noanswer' ? [['Next working day', nextWorkingDay(today)]]
    : [['Tomorrow', addDays(today, 1)], ['In 3 days', addDays(today, 3)], ['Next week', addDays(today, 7)]];
  return '<div class="dates" role="group" aria-label="Follow-up date">' + quick.map(([label, day]) => '<button type="button" class="date"' + act('day', day) +
    ' aria-pressed="' + (!form.picking && form.day === day) + '"><b>' + label + '</b><small>' + weekdayText(dayStart(day)) + '</small></button>').join('') +
    '<button type="button" class="date"' + act('pick') + ' aria-pressed="' + form.picking + '"><b>Pick a date</b><small>' +
    (form.picking && form.day ? weekdayText(dayStart(form.day)) : 'Open calendar') + '</small></button></div>' +
    (form.picking ? '<label class="field">Date<input type="date" data-input="day" data-key="day-input" min="' + addDays(today, 1) + '" value="' + escape(form.day ?? '') + '"></label>' : '') +
    '<p class="hint">You’ll see the reminder on Today from 10:00 AM.</p>';
}

function formDetails(view: FormView, inline: boolean) {
  const { form, history, products, saving, error } = view;
  const outcome = outcomeById(form.outcome!);
  const second = outcome.id === 'noanswer' && noAnswerStreak(history) >= 1;
  const title = second ? 'That’s two calls with no answer' : outcome.ask;
  const parts: string[] = [];
  if (outcome.date === 'choose') parts.push(dateChoices(view));
  if (second) parts.push(note(icons.clock, 'TVS will check this customer and close it. You don’t need to call again.'));
  else if (outcome.id === 'noanswer') parts.push(note(icons.clock, 'If the second call also gets no answer, TVS will close this customer.'), dateChoices(view));
  if (outcome.id === 'bought') parts.push('<label class="field">Unit<input type="text" data-input="unit" data-key="unit" list="units" maxlength="100" autocomplete="off" value="' + escape(form.unit) + '"></label><datalist id="units">' +
    products.map(name => '<option value="' + escape(name) + '"></option>').join('') + '</datalist>', note(icons.info, 'TVS checks every reported sale. Keep the proof of sale ready. You’ll see it as Confirmed in Customers.'));
  if (outcome.id === 'no') parts.push('<div class="reasons" role="group" aria-label="Reason">' + reasons.map(reason => button(reason, act('reason', reason), 'chip', ' aria-pressed="' + (form.reason === reason) + '"')).join('') + '</div>');
  if (outcome.id === 'invalid') parts.push(note(icons.info, 'TVS gets a notice and will check the number.'));
  if (outcome.id === 'assist') parts.push(note(icons.info, 'TVS gets a notice about this customer. Write what you need below.'));
  const needed = outcome.id === 'assist' || (outcome.id === 'no' && form.reason === 'Other');
  parts.push('<label class="field">' + (outcome.id === 'assist' ? 'What do you need?' : needed ? 'What did they say?' : 'Anything to remember? <span>Optional</span>') +
    '<textarea rows="3" maxlength="1000" data-input="note" data-key="note" placeholder="' + (outcome.id === 'assist' ? 'For example: customer wants a test ride unit' : outcome.id === 'interested' || outcome.id === 'later' ? 'For example: will visit on Saturday' : '') + '">' + escape(form.note) + '</textarea></label>');
  if (error) parts.push('<div class="error" role="alert"><p>' + escape(error.text) + '</p>' + (error.refresh ? button('Check now', act('refresh'), 'chip') : '') + '</div>');
  parts.push(button(saving ? 'Saving…' : 'Save', act('save'), 'button' + (inline ? ' save-inline' : ''), saving ? ' disabled' : ''));
  return (inline ? '<h3>' + title + '</h3>' : '<div><p class="hint">' + outcome.label + '</p><h1 tabindex="-1">' + title + '</h1></div>') + '<div class="form-parts">' + parts.join('') + '</div>';
}

export function savedLine(outcome: OutcomeId, day: string | null) {
  if (day && outcomeById(outcome).date !== 'none') return 'We’ll remind you on ' + weekdayText(dayStart(day)) + '.';
  return { interested: '', later: '', noanswer: 'TVS will check this customer and close it.', invalid: 'TVS will check the number.', assist: 'TVS will contact you about this customer.',
    bought: 'TVS will check the sale and confirm it. You’ll see it under Bought.', no: 'TVS will close this customer with your reason.' }[outcome];
}

export const savedView = (line: string, next: Customer | undefined) => '<div class="saved"><span class="tick">' + icons.done + '</span><h1 tabindex="-1">Saved</h1><p>' + escape(line) + '</p>' +
  (next ? '<section class="card"><p class="hint">Next customer</p><div class="next-who">' + avatar(next, 'small') + '<div><h2>' + escape(nameOf(next.lead)) + '</h2><p class="status tone-' + next.tone + '">' + escape(next.status) +
    '</p></div></div>' + button('Go to next customer', act('open', next.lead.id)) + '</section>' : '') + button('Back to today', act('go', 'today'), 'button quiet') + '</div>';

export const helpView = () => '<h1 tabindex="-1">Help from TVS</h1><section class="card soon"><span class="soon-icon">' + icons.headset + '</span><h2>Coming soon</h2>' +
  '<p>You’ll be able to send these to the TVS service team and follow the answer here:</p><ul><li>Warranty claims</li><li>Parts requests</li><li>Customer concerns</li></ul></section>' +
  '<p class="hint">Need help with a customer today? Open the customer, choose Log the call, then “I need help from TVS”.</p>';

export type Period = '1' | 'this-month' | 'all';
export interface ResultsView {
  period: Period; title: string; sold: number; checking: number; comparison: string | null;
  funnel: readonly { label: string; count: number }[];
  calendar: { blanks: number; days: readonly CalendarDay[]; total: number; label: string } | null;
  products: readonly { name: string; count: number }[];
}

export function resultsView({ period, title, sold, checking, comparison, funnel, calendar, products }: ResultsView) {
  const largest = Math.max(1, ...funnel.map(item => item.count));
  const top = Math.max(1, ...products.map(item => item.count));
  const shade = (count: number) => count === 0 ? 0 : count === 1 ? 1 : count === 2 ? 2 : count === 3 ? 3 : 4;
  const periods: [Period, string][] = [['1', 'Today'], ['this-month', 'This month'], ['all', 'All time']];
  return '<h1 tabindex="-1">Your results</h1><div class="periods" role="group" aria-label="Period">' + periods.map(([id, label]) =>
    '<button type="button"' + act('period', id) + ' aria-pressed="' + (id === period) + '">' + label + '</button>').join('') + '</div><div class="results">' +
    '<section class="summary" aria-labelledby="sum"><div><p>' + escape(title) + '</p><h2 id="sum">' + (sold ? plural(sold, 'customer bought a unit', 'customers bought a unit') : 'No confirmed sales yet') + '</h2>' +
    [checking ? plural(checking, 'sale is', 'sales are') + ' being checked by TVS' : null, comparison].filter(Boolean).map(line => '<p class="pill">' + escape(line!) + '</p>').join('') + '</div><ul class="funnel">' +
    funnel.map((item, index) => '<li><p><span>' + item.label + '</span><b>' + item.count + '</b></p><i><i class="step-' + index + '" style="width:' + Math.round(item.count / largest * 100) + '%"></i></i></li>').join('') + '</ul></section>' +
    (calendar ? '<section class="card" aria-labelledby="cal"><header><h2 id="cal">Calls you logged</h2><p>' + calendar.total + ' in ' + calendar.label + '</p></header><div class="calendar">' +
      ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => '<span aria-hidden="true">' + day + '</span>').join('') + '<span></span>'.repeat(calendar.blanks) +
      calendar.days.map(day => '<span class="day shade-' + shade(day.count) + ' ' + day.state + '"' + (day.state === 'future' ? '' : ' title="' + plural(day.count, 'call', 'calls') + '"') + '>' + day.day +
        (day.count ? '<span class="sr">, ' + plural(day.count, 'call', 'calls') + '</span>' : '') + '</span>').join('') +
      '</div><p class="legend" aria-hidden="true">Fewer<i class="shade-1"></i><i class="shade-2"></i><i class="shade-3"></i><i class="shade-4"></i>More</p></section>' : '') +
    '<section class="card" aria-labelledby="ask"><h2 id="ask">What your customers ask for</h2>' + (products.length ? '<ul class="products">' + products.map((item, index) =>
      '<li><span>' + escape(item.name) + '</span><i><i' + (index ? '' : ' class="first"') + ' style="width:' + Math.round(item.count / top * 100) + '%"></i></i><b>' + item.count + '</b></li>').join('') +
      '</ul><p class="hint">Useful for planning which units to keep in stock.</p>' : '<p class="hint">No units recorded in this period.</p>') + '</section></div>';
}
