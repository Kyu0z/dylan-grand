const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const filename = path.join(__dirname, '../src/app/reservations/stay-journal.tsx');
const jsx = (type, props) => ({ type, props });
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename, reportDiagnostics: true, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
assert.equal(compiled.diagnostics.length, 0);
const m = { exports: {} };
new Function('require', 'module', 'exports', compiled.outputText)(name => {
  if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
  if (name === '@/components/icons') return { Icon: 'svg' };
  if (name === '@/components/ui') return { Eyebrow: 'span' };
  if (name === '@/lib/data') return { money: n => String(n), prettyDate: s => s.slice(0, 10) };
  if (name === '@/lib/live-data') return { bookingStatus: status => status };
  throw Error(name);
}, m, m.exports);
const { reservationFilters, matchesReservationFilter, canWriteReview, journalDate, StayReview, StayJournalCard, ReviewStars } = m.exports;
const booking = { status: 'CHECKED_OUT', hasReview: false, review: null, code: 'DGH-QA', roomType: { nameEn: 'Premier Twin', nameVi: 'Phòng Premier Twin' }, checkIn: '2026-11-27T00:00:00Z', checkOut: '2026-11-30T00:00:00Z', guest: { name: 'Guest' }, totalVnd: 5000000, dueVnd: 5000000 };
const review = { id: 'review', stars: 4, comment: 'A peaceful stay.', response: 'Thank you.', createdAt: '2026-12-01T00:00:00Z' };
function walk(node) {
  if (Array.isArray(node)) return node.flatMap(walk);
  if (!node || typeof node !== 'object') return [];
  if (typeof node.type === 'function') return walk(node.type(node.props));
  return [node, ...walk(node.props?.children)];
}
function text(node) {
  if (Array.isArray(node)) return node.map(text).join(' ');
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node !== 'object') return String(node);
  return text(typeof node.type === 'function' ? node.type(node.props) : node.props?.children);
}
test('all seven real booking statuses are filterable', () => {
  assert.equal(reservationFilters.length, 8);
  for (const status of reservationFilters.slice(1)) {
    assert.equal(matchesReservationFilter({ status }, 'ALL'), true);
    for (const filter of reservationFilters.slice(1)) assert.equal(matchesReservationFilter({ status }, filter), status === filter);
  }
});
test('only checked-out stays explicitly lacking a review can submit', () => {
  for (const status of reservationFilters.slice(1)) assert.equal(canWriteReview({ ...booking, status }), status === 'CHECKED_OUT');
  assert.equal(canWriteReview({ ...booking, hasReview: true }), false);
  assert.equal(canWriteReview({ ...booking, hasReview: undefined }), false);
  assert.equal(canWriteReview({ ...booking, review }), false);
});
test('private review shows text, rating and response; pending response is explicit', () => {
  const props = { booking: { ...booking, hasReview: true, review }, locale: 'en' };
  const node = StayReview(props);
  assert.match(text(node), /A peaceful stay\./);
  assert.match(text(node), /Thank you\./);
  assert.ok(walk(node).some(n => n.props?.['aria-label'] === '4 out of 5 stars'));
  assert.match(text(StayReview({ ...props, booking: { ...props.booking, review: { ...review, response: null } } })), /Awaiting hotel response/);
});
test('an already-reviewed booking missing payload never offers a second review', () => {
  const node = StayReview({ booking: { ...booking, hasReview: true }, locale: 'en', onReview: () => {} });
  assert.match(text(node), /Review details are unavailable/);
  assert.ok(!walk(node).some(n => n.type === 'button'));
});
test('review invitation and details actions are bound to the correct card', () => {
  let action = '';
  const card = StayJournalCard({ booking, locale: 'vi', onDetails: () => action = 'details', onReview: () => action = 'review' });
  const buttons = walk(card).filter(n => n.type === 'button');
  assert.equal(buttons.length, 2);
  buttons[0].props.onClick(); assert.equal(action, 'details');
  buttons[1].props.onClick(); assert.equal(action, 'review');
  assert.match(text(card), /3 đêm đặt/);
  assert.equal(StayReview({ booking: { ...booking, status: 'CONFIRMED' }, locale: 'vi', onReview: () => {} }), null);
});
test('star picker uses accessible button selection without submitting the form', () => {
  let rating = 5;
  const buttons = walk(ReviewStars({ value: 5, locale: 'en', onChange: n => rating = n })).filter(n => n.type === 'button');
  assert.equal(buttons.length, 5);
  assert.ok(buttons.every(n => n.props.type === 'button'));
  buttons[2].props.onClick(); assert.equal(rating, 3);
});
test('chapter date is deterministic across browser time zones', () => {
  assert.equal(journalDate('2026-11-27T00:00:00Z', 'en'), '27 November 2026');
  assert.equal(journalDate('invalid', 'en'), '—');
});
