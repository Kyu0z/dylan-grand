const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = name => fs.readFileSync(path.join(__dirname, '../src', name), 'utf8');
const compiled = ts.transpileModule(read('pages/report-folio-model.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  reportDiagnostics: true,
});
assert.equal(compiled.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
const mod = { exports: {} };
new Function('module', 'exports', compiled.outputText)(mod, mod.exports);
const { reportDays, validReportPeriod, reportPreset, initialReportPeriod, sameReportPeriod, readReportMetrics, occupancyGeometry, reportMetricKeys } = mod.exports;
const sample = { from: '2026-12-01', to: '2026-12-10' };
const data = { ...sample, availableRoomNights: 88, soldNights: 18, roomRevenueVnd: 33675000, cashCollectedVnd: 37375000, noShowChargesVnd: 0, occupancyPercent: 20.45, adrVnd: 1870833, revparVnd: 382670 };

test('validates real calendar dates and exclusive 1–366 day bounds', () => {
  assert.equal(reportDays(sample), 9);
  assert.equal(validReportPeriod({ from: '2024-01-01', to: '2025-01-01' }), true);
  assert.equal(validReportPeriod({ from: '2024-01-01', to: '2025-01-02' }), false);
  assert.equal(validReportPeriod({ from: '2026-02-30', to: '2026-03-05' }), false);
  for (const to of ['', '2026-12-01', '2026-11-30']) assert.equal(validReportPeriod({ ...sample, to }), false);
});
test('presets use supplied hotel date and handle month, year and leap boundaries', () => {
  assert.deepEqual(reportPreset('today', '2026-12-31'), { from: '2026-12-31', to: '2027-01-01' });
  assert.deepEqual(reportPreset('last7', '2026-01-02'), { from: '2025-12-27', to: '2026-01-03' });
  assert.deepEqual(reportPreset('monthToDate', '2026-12-09'), sample);
  assert.deepEqual(reportPreset('lastMonth', '2024-03-01'), { from: '2024-02-01', to: '2024-03-01' });
  assert.deepEqual(reportPreset('lastMonth', '2026-01-01'), { from: '2025-12-01', to: '2026-01-01' });
});
test('keeps valid overview deep links and falls back on invalid ranges', () => {
  assert.deepEqual(initialReportPeriod({ from: '2026-11-01', to: '2026-11-09' }, '2026-12-09'), { from: '2026-11-01', to: '2026-11-09' });
  assert.deepEqual(initialReportPeriod({ from: '2020-01-01', to: '2026-12-01' }, '2026-12-09'), sample);
  assert.equal(sameReportPeriod(sample, { ...sample }), true);
  assert.equal(sameReportPeriod(sample, { ...sample, to: '2026-12-11' }), false);
});
test('all eight metrics match the API response exactly', () => {
  assert.deepEqual(readReportMetrics(data, sample), Object.fromEntries(reportMetricKeys.map(key => [key, data[key]])));
});
test('missing, non-numeric and mismatched-period responses never become fake zeros', () => {
  assert.equal(readReportMetrics(null, sample), null);
  assert.equal(readReportMetrics(data, { ...sample, to: '2026-12-11' }), null);
  for (const key of reportMetricKeys) {
    for (const value of [undefined, null, NaN, Infinity, '0']) assert.equal(readReportMetrics({ ...data, [key]: value }, sample), null);
  }
});
test('valid zeros, negative net payments and anomalous occupancy remain unchanged', () => {
  const zero = { ...sample, ...Object.fromEntries(reportMetricKeys.map(key => [key, 0])) };
  assert.equal(readReportMetrics(zero, sample).soldNights, 0);
  const unusual = { ...data, cashCollectedVnd: -300000, occupancyPercent: 125 };
  assert.equal(readReportMetrics(unusual, sample).cashCollectedVnd, -300000);
  assert.equal(readReportMetrics(unusual, sample).occupancyPercent, 125);
  assert.equal(occupancyGeometry(125), 100);
  assert.equal(occupancyGeometry(-5), 0);
  assert.equal(occupancyGeometry(0), 0);
  assert.equal(occupancyGeometry(20.45), 20.45);
});
test('page uses existing report endpoint, applied period, refresh, and loading/error handling', () => {
  const source = read('pages/business.tsx');
  const page = source.slice(source.indexOf('function Reports()'), source.indexOf('export function BusinessPage'));
  assert.match(page, /\/admin\/reports\?from=\$\{filter\.from\}&to=\$\{filter\.to\}/);
  assert.match(page, /keepPreviousData: false/);
  assert.match(page, /readReportMetrics\(d\.data, filter\)/);
  assert.match(page, /validReportPeriod\(range\)/);
  assert.match(page, /sameReportPeriod\(range, filter\)\) d\.reload/);
  assert.match(page, /ReportFolioSkeleton/);
  assert.match(page, /d\.failed/);
});
test('folio binds every real metric, uses custom date fields and separate finance definitions', () => {
  const source = read('pages/report-folio.tsx');
  for (const key of reportMetricKeys) assert.match(source, new RegExp(`metrics\\.${key}`));
  assert.match(source, /TextInput type="date"/);
  assert.match(source, /min=\{nextPickerValue\(draft\.from, false\)\}/);
  assert.match(source, /geometry > 0/);
  assert.match(source, /metrics\.cashCollectedVnd < 0/);
  assert.match(source, /not recognized accounting revenue/);
  assert.match(source, /Test transactions are not real revenue/);
  assert.match(source, /not additional cash/);
});
