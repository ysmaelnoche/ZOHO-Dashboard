import type { Workbook } from 'exceljs';
import type { ExecutiveReport } from '../data/executive.js';
import { byId } from './common.js';

type ExcelLibrary = { Workbook: new () => Workbook };
const assets = new URL('../../assets/', import.meta.url);
const excel = () => (window as Window & { ExcelJS?: ExcelLibrary }).ExcelJS;

async function loadExcel(): Promise<ExcelLibrary> {
  const loaded = excel();
  if (loaded) return loaded;
  const script = document.createElement('script');
  script.src = new URL('exceljs.js', assets).href;
  try {
    await new Promise<void>((resolve, reject) => {
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Excel export library could not be loaded.'));
      document.head.append(script);
    });
    const library = excel();
    if (!library) throw new Error('Excel export library did not initialize.');
    return library;
  } finally {
    script.remove();
  }
}

async function loadLogo() {
  const response = await fetch(new URL('tvs-report-logo.png', assets));
  if (!response.ok) throw new Error('TVS report logo could not be loaded.');
  const image = new Blob([await response.arrayBuffer()], { type: 'image/png' });
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('TVS report logo could not be read.'));
    reader.readAsDataURL(image);
  });
}

export class ExecutiveExport {
  private readonly button = byId<HTMLButtonElement>('exec-export');
  private readonly status = byId('exec-export-status');
  private readonly link = byId<HTMLAnchorElement>('exec-export-download');
  private selection?: { report: ExecutiveReport; source: string };

  constructor(private readonly demo: boolean) {
    this.button.addEventListener('click', () => void this.download());
  }

  setReport(report: ExecutiveReport, source: string) {
    if (!this.selection) this.button.disabled = false;
    this.selection = { report, source };
    this.discardDownload();
  }

  private discardDownload() {
    if (this.link.hasAttribute('href')) URL.revokeObjectURL(this.link.href);
    this.link.removeAttribute('href');
    this.link.hidden = true;
    this.status.textContent = '';
  }

  private async download() {
    const selection = this.selection;
    if (!selection || this.button.disabled) return;
    this.discardDownload();
    this.button.disabled = true;
    this.status.textContent = 'Preparing Excel report…';
    try {
      const [{ Workbook }, logo, { buildExecutiveWorkbook, executiveWorkbookName }] = await Promise.all([
        loadExcel(), loadLogo(), import('../report/executive-workbook.js'),
      ]);
      const workbook = new Workbook();
      buildExecutiveWorkbook(workbook, selection.report, selection.source, this.demo, logo);
      const bytes = await workbook.xlsx.writeBuffer();
      if (selection !== this.selection || this.button.closest('[hidden]')) return;
      this.link.href = URL.createObjectURL(new Blob([bytes], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }));
      this.link.download = executiveWorkbookName(selection.report, this.demo);
      this.link.hidden = false;
      this.status.textContent = 'Excel report ready.';
      this.link.click();
    } catch {
      if (selection === this.selection) this.status.textContent = 'Could not prepare the Excel report. Try exporting again.';
    } finally {
      this.button.disabled = false;
    }
  }
}
