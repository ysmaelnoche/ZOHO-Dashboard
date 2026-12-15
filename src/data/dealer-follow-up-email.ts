import { countDeadlines, timingLabels } from './dealer-follow-up.js';
import type { DealerFollowUp } from './dealer-follow-up.js';
import { manilaDay } from './manila.js';
import { escape } from '../ui/common.js';

const count = new Intl.NumberFormat('en-PH');
const date = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' });
export const quantity = (value: number, noun: string) => count.format(value) + ' ' + noun + (value === 1 ? '' : 's');

function emailCountRow(label: string, value: number, pastDue = false) {
  if (!value) return '';
  const cell = 'padding:11px 13px;border-bottom:1px solid #e2e6ea;font-size:14px;line-height:1.4;';
  const highlight = pastDue ? 'background:#fff4f4;color:#9f1d24;font-weight:bold;' : '';
  return '<tr><th scope="row" style="' + cell + 'text-align:left;font-weight:bold;background:#f7f8fa;' + highlight + '">' +
    escape(label) + '</th><td width="22%" style="' + cell + 'text-align:right;' + highlight + '">' + count.format(value) + '</td></tr>';
}

export function renderDealerFollowUpEmail({ dealer, items }: DealerFollowUp, audience: 'dealer' | 'manager' = 'dealer',
  reference?: string, dealerNames: readonly string[] = []) {
  const outcomes = items.filter(item => item.action !== 'follow-up').length;
  const totals = countDeadlines(items);
  const urgent = totals.overdue || totals.today || totals['no-date'];
  const title = audience === 'manager' ? 'Dealer Follow-up Escalation' :
    urgent ? 'Dealer Follow-up Request' : 'Upcoming Dealer Follow-ups';
  const upcomingByDate = new Map<string, number>();
  for (const { timing, deadline } of items) {
    if (timing !== 'upcoming' || deadline === null) continue;
    const day = manilaDay(deadline);
    upcomingByDate.set(day, (upcomingByDate.get(day) ?? 0) + 1);
  }
  const rows = emailCountRow('Record a missing outcome', outcomes) +
    emailCountRow('Complete a follow-up', items.length - outcomes);
  const deadlines = emailCountRow(timingLabels.today, totals.today) +
    emailCountRow('No date recorded', totals['no-date']) +
    [...upcomingByDate].sort(([a], [b]) => a.localeCompare(b)).map(([day, total]) =>
      emailCountRow('Upcoming · ' + date.format(Date.parse(day + 'T00:00:00+08:00')), total)).join('') +
    emailCountRow(timingLabels.overdue, totals.overdue, true);
  const subhead = (label: string) => '<tr><th colspan="2" style="padding:9px 13px;background:#edf2f8;color:#253d62;' +
    'border-bottom:1px solid #e2e6ea;text-align:left;font-size:13px;line-height:1.4;">' + label + '</th></tr>';

  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" ' +
    'style="background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;line-height:1.5;color:#222;">' +
    '<tr><td style="padding:20px 12px;border:0;text-align:center;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" ' +
    'style="width:100%;max-width:620px;margin:0 auto;background:#fff;border-radius:8px;overflow:hidden;">' +
    '<tr><td style="background:#1f3f77;color:#fff;padding:22px;border-bottom:5px solid #d71920;text-align:left;">' +
    '<div style="font-size:12px;font-weight:bold;letter-spacing:1px;">TVS PHILIPPINES</div>' +
    '<h4 style="font-family:Arial,Helvetica,sans-serif;font-size:22px;line-height:1.2;margin:6px 0 0;">' + title + '</h4></td></tr>' +
    '<tr><td style="background:#fff;padding:22px;border:0;text-align:left;font-size:15px;line-height:1.55;">' +
    '<p style="margin:0 0 10px;">Hi ' + escape(dealer.name) + (audience === 'manager' ? ',' : ' team,') + '</p>' +
    '<p style="margin:0 0 18px;">' + (audience === 'manager' ? 'Please coordinate dealer follow-up for <strong>' : 'Please review <strong>') +
    quantity(items.length, 'open lead') + '</strong>' + (audience === 'manager' ? ' in your area.' :
      urgent ? ' in the Dealer Follow-up Kiosk today.' : ' in the Dealer Follow-up Kiosk.') + '</p>' +
    (dealerNames.length ? '<p style="margin:0 0 18px;"><strong>Dealers</strong> ' + escape(dealerNames.join(', ')) + '</p>' : '') +
    '<table aria-label="Dealer actions and deadlines" width="100%" cellpadding="0" cellspacing="0" border="0" ' +
    'style="width:100%;border-collapse:collapse;border:1px solid #e2e6ea;">' +
    subhead('Action needed') + rows + subhead('Deadlines in Manila time') + deadlines + '</table>' +
    '<p style="margin:18px 0 0;color:#485565;font-size:14px;line-height:1.5;">' +
    (totals.overdue ? 'Start with past-due leads. ' : '') +
    (audience === 'manager' ? 'Please identify who will handle the outstanding leads and when you expect an update.' :
      'Record the result in the kiosk and set the next date if another follow-up is needed.') + '</p>' +
    (reference ? '<p style="margin:12px 0 0;color:#485565;font-size:13px;">To acknowledge this request, reply with reference <strong>' +
      escape(reference) + '</strong>.</p>' : '') + '</td></tr>' +
    '<tr><td style="background:#f7f8fa;color:#526071;border:0;border-top:1px solid #e2e6ea;padding:14px 22px;' +
    'text-align:left;font-size:12px;">TVS Philippines Central CRM</td></tr></table></td></tr></table>';
}

