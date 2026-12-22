const { copyFileSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');

const root = resolve(__dirname, '..');
const dependencies = resolve(root, 'node_modules');
const output = resolve(root, 'app', 'assets');
mkdirSync(output, { recursive: true });

for (const [source, target] of [
  ['chart.js/dist/chart.umd.min.js', 'chart.js'],
  ['exceljs/dist/exceljs.min.js', 'exceljs.js'],
]) {
  const script = readFileSync(resolve(dependencies, source), 'utf8');
  writeFileSync(resolve(output, target), script.replace(/\r?\n\/\/# sourceMappingURL=.*\s*$/, '\n'));
}

for (const [source, target] of [
  ['chart.js/LICENSE.md', 'chart-license.txt'],
  ['exceljs/LICENSE', 'exceljs-license.txt'],
  ['@kurkle/color/LICENSE', 'chart-color-license.txt'],
  ['@fontsource-variable/manrope/LICENSE', 'manrope-license.txt'],
  ['@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2', 'manrope.woff2'],
  ['@fontsource-variable/manrope/files/manrope-latin-ext-wght-normal.woff2', 'manrope-extended.woff2'],
  ['@fontsource-variable/atkinson-hyperlegible-next/LICENSE', 'atkinson-license.txt'],
  ['@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2', 'atkinson.woff2'],
  ['@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-ext-wght-normal.woff2', 'atkinson-extended.woff2'],
]) {
  copyFileSync(resolve(dependencies, source), resolve(output, target));
}

copyFileSync(resolve(root, 'docs', 'tvs logo.png'), resolve(output, 'tvs-report-logo.png'));
