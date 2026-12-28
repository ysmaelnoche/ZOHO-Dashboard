/// <reference types="node" />
import type { Workbook, Worksheet } from 'exceljs';
import { executiveDealerColumns } from '../data/executive.js';
import type { DealerCounts, ExecutiveReport } from '../data/executive.js';
import { manilaDay } from '../data/manila.js';
import { centralCrmView } from '../live-settings.js';

const navy = 'FF142B4A';
const ink = 'FF000000';
const white = 'FFFFFFFF';
const rule = { style: 'thin' as const, color: { argb: 'FFD6D6D6' } };
const headerFill = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: navy } };
const bodyFont = { name: 'Calibri', size: 11, color: { argb: ink } };
const headerFont = { ...bodyFont, bold: true, color: { argb: white } };
const margins = { left: .5, right: .5, top: .5, bottom: .5, header: .2, footer: .2 };
const date = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium' });
const timestamp = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' });
type SheetRow = readonly (string | number)[];

export function executiveWorkbookName(report: ExecutiveReport, demo: boolean) {
  const { start, end, previous } = report.activity;
  const first = manilaDay(start);
  const last = manilaDay(end);
  const dates = previous ? (first === last ? first : `${first}_to_${last}`) : `all-time_through_${last}`;
  return `TVS-PH-${demo ? 'DEMO-' : ''}Executive-Report_${dates}.xlsx`;
}

function line(sheet: Worksheet, row: number, text: string, height: number, firstColumn = 1) {
  sheet.mergeCells(row, firstColumn, row, sheet.columns.length);
  const cell = sheet.getCell(row, firstColumn);
  cell.value = text;
  cell.font = bodyFont;
  cell.alignment = { vertical: 'middle', wrapText: true, indent: 1 };
  sheet.getRow(row).height = height;
  return cell;
}

function titleBand(sheet: Worksheet, row: number, title: string) {
  const cell = line(sheet, row, title, 32);
  cell.font = { ...headerFont, size: 19 };
  cell.fill = headerFill;
}

function heading(sheet: Worksheet, headings: readonly string[], { height = 23, totalColumn = 2, dealer = false } = {}) {
  const header = sheet.addRow([...headings]);
  header.height = height;
  header.eachCell((cell, column) => {
    cell.fill = headerFill;
    cell.font = headerFont;
    const total = !dealer && column === totalColumn;
    cell.alignment = { vertical: 'middle', wrapText: true, indent: column === 1 || total ? 1 : 0,
      horizontal: total ? 'right' : dealer && column > 1 ? 'center' : 'left' };
  });
  return header.number;
}

function countRow(sheet: Worksheet, values: SheetRow, { height = 22, total = false, dealer = false } = {}) {
  const row = sheet.addRow([...values]);
  row.height = height;
  row.eachCell({ includeEmpty: true }, (cell, column) => {
    const numeric = typeof cell.value === 'number';
    cell.font = total || numeric ? { ...bodyFont, bold: true } : bodyFont;
    cell.alignment = { vertical: 'middle', horizontal: numeric ? (dealer ? 'center' : 'right') : 'left', wrapText: !numeric,
      indent: column === 1 || (numeric && !dealer) ? 1 : 0 };
    cell.border = { bottom: rule };
    if (numeric) cell.numFmt = '#,##0';
  });
  return row;
}

export function buildExecutiveWorkbook(workbook: Workbook, report: ExecutiveReport, source: string, demo: boolean, logo: string) {
  const { activity, totals } = report;
  const allTime = activity.previous === undefined;
  const dates = manilaDay(activity.start) === manilaDay(activity.end)
    ? date.format(activity.start) : `${date.format(activity.start)} to ${date.format(activity.end)}`;
  const period = allTime ? `All time (${dates})` : dates;
  const asOf = `${timestamp.format(activity.asOf)} PHT${demo ? ' · DEMO DATA' : ''}`;
  workbook.creator = 'TVS Philippines';
  workbook.title = 'TVS Philippines Executive Lead Report';
  workbook.subject = `${period} | ${source}`;
  workbook.created = new Date(activity.asOf);

  const summary = workbook.addWorksheet('Executive summary', {
    views: [{ showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1, margins },
  });
  summary.columns = [{ width: 34 }, { width: 12 }, { width: 45 }];
  summary.getRow(1).height = 38;
  const logoId = workbook.addImage({ base64: logo, extension: 'png' });
  summary.addImage(logoId, { tl: { col: .84, row: .2 }, ext: { width: 148, height: 30 }, editAs: 'oneCell' });
  titleBand(summary, 2, 'Executive Lead Report');
  const metadata = [
    ['Reporting period', `${period} (Manila)`], ['Lead source', source], ['CRM snapshot', asOf], ['CRM view', centralCrmView.name],
  ];
  metadata.forEach(([label, value], index) => {
    const row = 3 + index;
    const cell = summary.getCell(row, 1);
    cell.value = label;
    cell.font = { ...bodyFont, bold: true };
    cell.alignment = { vertical: 'middle', indent: 1 };
    line(summary, row, value, 22, 2);
  });
  summary.addRow([]).height = 10;
  heading(summary, ['Lead pipeline', 'Total', 'Notes']);
  const pipeline: SheetRow[] = [
    ['Total leads', totals.leads, 'Created in the reporting period.'],
    ['Currently assigned', totals.assigned, ''],
    ['No dealer on record', totals.leads - totals.assigned, 'Includes open and closed leads.'],
    ['Open leads without a dealer', totals.openUnassigned, ''],
    ['First update on record', totals.firstUpdates, 'At the time of the CRM snapshot.'],
    ['First update in period', activity.current.updates, 'Recorded within these dates.'],
    ['Active opportunities', totals.opportunities, ''],
  ];
  for (const row of pipeline) countRow(summary, row, { total: row[0] === 'Total leads' });
  summary.addRow([]).height = 10;
  heading(summary, ['Vehicle category', 'Total', 'Notes']);
  if (report.productRead || !totals.leads) {
    const notes = ['Two-wheelers, by product name.', 'Three-wheelers, by product name.', 'Product is blank or not on the model list.'];
    report.vehicles.forEach(({ label, count }, index) => countRow(summary, [label, count, notes[index]]));
  } else {
    line(summary, summary.rowCount + 1, 'Zoho did not return the product field.', 22);
  }
  summary.addRow([]).height = 10;
  heading(summary, ['Follow-up priorities', 'Total', 'Notes']);
  const followUps: SheetRow[] = [
    ['Follow-ups needed', totals.followUps, ''],
    ['Overdue follow-ups', totals.overdueFollowUps, ''],
    ['Follow-ups without a date', totals.missingNextAction, ''],
    ['Hot leads needing action', report.cohort.filter(row => row.hotNeedsAction).length,
      'Unassigned Hot leads or Hot leads with an overdue or unscheduled action.'],
  ];
  for (const row of followUps) countRow(summary, row, { height: row[2] ? 30 : 22 });
  line(summary, summary.rowCount + 1,
    'Scope excludes dealer-created leads. Assignment, stage and priority reflect the CRM snapshot.', 28);

  const detailSheet = (name: string, widths: number[], landscape = false) => {
    const sheet = workbook.addWorksheet(name, {
      views: [{ state: 'frozen', xSplit: landscape ? 1 : 0, ySplit: 5, showGridLines: false }],
      pageSetup: { paperSize: 9, orientation: landscape ? 'landscape' : 'portrait', fitToPage: true,
        fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:5', margins },
    });
    sheet.columns = widths.map(width => ({ width }));
    titleBand(sheet, 1, name);
    line(sheet, 2, `${period} (Manila)${demo ? ' · DEMO DATA' : ''}`, 22);
    line(sheet, 3, `${centralCrmView.name} · ${source}`, 26);
    sheet.getRow(4).height = 9;
    return sheet;
  };

  const dealerSheet = detailSheet('Dealer performance', [29, 11, 9, 13, 13, 14, 13, 14, 10, 13, 11], true);
  const dealers = [...report.dealers].sort((a, b) => b.counts.overdue - a.counts.overdue ||
    b.counts.assigned - a.counts.assigned || a.contact.name.localeCompare(b.contact.name) || a.contact.id.localeCompare(b.contact.id));
  const nameCounts = new Map<string, number>();
  for (const { contact } of dealers) nameCounts.set(contact.name, (nameCounts.get(contact.name) ?? 0) + 1);
  const namePositions = new Map<string, number>();
  const dealerRows = dealers.map(({ contact, counts }) => {
    const position = (namePositions.get(contact.name) ?? 0) + 1;
    namePositions.set(contact.name, position);
    const name = (nameCounts.get(contact.name) ?? 0) > 1 ? `${contact.name} (contact ${position})` : contact.name;
    return [name, ...executiveDealerColumns.map(([key]) => counts[key])];
  });
  const dealerTotals = executiveDealerColumns.map(([key]) => dealers.reduce((sum, row) => sum + row.counts[key], 0));
  const dealerLabels: Partial<Record<keyof DealerCounts, string>> = {
    awaiting: 'Awaiting update', followUps: 'Follow-ups', overdue: 'Overdue',
  };
  const dealerHeader = heading(dealerSheet, ['Dealer contact', ...executiveDealerColumns.map(([key, label]) =>
    dealerLabels[key] ?? label)], { height: 36, dealer: true });
  for (const row of dealerRows) countRow(dealerSheet, row, { height: 30, dealer: true });
  countRow(dealerSheet, ['Total assigned leads', ...dealerTotals], { height: 25, total: true, dealer: true });
  if (dealerRows.length) {
    dealerSheet.autoFilter = { from: { row: dealerHeader, column: 1 },
      to: { row: dealerHeader + dealerRows.length, column: dealerSheet.columns.length } };
  }
  line(dealerSheet, dealerSheet.rowCount + 1,
    'Counts use the current dealer contact. Follow-up columns can overlap. Sold stage reflects the CRM label.', 23);

  const breakdown = detailSheet('Lead breakdowns', [31, 43, 13]);
  heading(breakdown, ['Breakdown', 'Category', 'Total'], { totalColumn: 3 });
  const group = (title: string, rows: readonly { label: string; count: number }[]) => {
    if (!rows.length) {
      countRow(breakdown, [title, 'No matching leads', 0], { height: 19 });
      return;
    }
    rows.forEach(({ label, count }, index) => {
      const row = countRow(breakdown, [index === 0 ? title : '', label, count], { height: 19 });
      if (index === 0) row.getCell(1).font = { ...bodyFont, bold: true };
    });
    countRow(breakdown, ['', 'Subtotal', rows.reduce((sum, row) => sum + row.count, 0)], { height: 19, total: true });
  };
  group('Lead source', report.sources.filter(row => row.current > 0).map(row => ({ label: row.source ?? 'Not recorded', count: row.current })));
  group('Current sales stage', report.salesStages);
  group('Current work status', report.workflowStages);
  group('Outcome (assigned leads)', report.outcomes);
  group('Priority (open leads)', report.priorities.filter(row => row.count > 0 || !['Other', 'Unavailable'].includes(row.label)));
  line(breakdown, breakdown.rowCount + 1, 'Sale Reported and Sold stage require separate verification.', 23);
}
