// Run with: node --test app/syncHistory.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_ENTRIES,
  entryFromSummary,
  failedEntry,
  interruptedEntry,
  readHistory,
  addEntry,
  recoverHistory,
  lastGoodEntry,
  newestWithTrigger,
} = require('./syncHistory');
const { storedSummary } = require('./syncPages');

const HOUR = 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 29, 11, 0, 0);

const summaryOf = (results, run = {}) => storedSummary(
  { read: 0, sent: 0, reads: 4, failedReads: 1, results },
  { startedAt: T0, finishedAt: T0 + 212000, trigger: 'scheduled', from: T0 - 29 * 24 * HOUR, to: T0, ...run },
);

test('a run where every type went is "ok"', () => {
  const summary = summaryOf([
    { recordType: 'Steps', read: 40, sent: 40, skipped: [], error: null },
    { recordType: 'Height', read: 0, sent: 0, skipped: [], error: null, notAllowed: true },
  ]);
  assert.deepEqual(entryFromSummary({ ...summary, read: 40, sent: 40 }), {
    startedAt: T0, finishedAt: T0 + 212000, trigger: 'scheduled', outcome: 'ok',
    from: T0 - 29 * 24 * HOUR, to: T0, read: 40, sent: 40, reads: 4, failedReads: 1,
    notSent: [], skippedRecords: 0, failure: null,
  });
});

test('a run where one type has a reason is "partial" and names it', () => {
  const entry = entryFromSummary(summaryOf([
    { recordType: 'Steps', read: 40, sent: 40, skipped: [{}, {}], error: null },
    { recordType: 'Weight', read: 6, sent: 0, skipped: [{}], error: { message: 'Network Error', request: {} } },
  ], { trigger: 'manual' }));
  assert.equal(entry.outcome, 'partial');
  assert.equal(entry.trigger, 'manual');
  assert.deepEqual(entry.notSent, [{ recordType: 'Weight', reason: 'network' }]);
  assert.equal(entry.skippedRecords, 3);
  assert.equal(entry.failure, null);
});

test('a type that is not allowed does not make the run partial', () => {
  const entry = entryFromSummary(summaryOf([{ recordType: 'Height', read: 0, sent: 0, skipped: [], error: null, notAllowed: true }]));
  assert.equal(entry.outcome, 'ok');
});

test('a failed run carries its reason word and no counts', () => {
  const entry = failedEntry({ startedAt: T0, finishedAt: T0 + 900, trigger: 'range', failure: 'signin', from: 1, to: 2 });
  assert.equal(entry.outcome, 'failed');
  assert.equal(entry.failure, 'signin');
  assert.equal(entry.trigger, 'range');
  assert.equal(entry.sent, 0);
  assert.equal(failedEntry({ startedAt: T0, failure: 'a whole message' }).failure, 'other');
});

test('a marker becomes an interrupted entry with no end', () => {
  const entry = interruptedEntry({ startedAt: T0, trigger: 'manual' });
  assert.equal(entry.outcome, 'interrupted');
  assert.equal(entry.finishedAt, null);
  assert.equal(entry.trigger, 'manual');
  assert.equal(interruptedEntry(null), null);
  assert.equal(interruptedEntry('true'), null);
  assert.equal(interruptedEntry({ trigger: 'manual' }), null);
});

test('addEntry keeps the newest first and never more than 30', () => {
  let history = [];
  for (let k = 0; k < 40; k++) history = addEntry(history, failedEntry({ startedAt: T0 + k * HOUR, failure: 'network' }));
  assert.equal(MAX_ENTRIES, 30);
  assert.equal(history.length, 30);
  assert.equal(history[0].startedAt, T0 + 39 * HOUR);
  assert.equal(history[29].startedAt, T0 + 10 * HOUR);
});

test('addEntry sorts an older run in below a newer one, and ignores what is not an entry', () => {
  const newer = failedEntry({ startedAt: T0 + HOUR, failure: 'network' });
  const older = failedEntry({ startedAt: T0, failure: 'signin' });
  assert.deepEqual(addEntry([newer], older).map((e) => e.startedAt), [T0 + HOUR, T0]);
  assert.deepEqual(addEntry([newer], null), [newer]);
  assert.deepEqual(addEntry('nonsense', newer), [newer]);
});

test('readHistory drops what is not an entry and repairs the rest', () => {
  const history = readHistory([
    null, 'x', { outcome: 'ok' }, { startedAt: T0, outcome: 'exploded' },
    { startedAt: T0, outcome: 'partial', trigger: 'unknown', sent: '12', notSent: [{ recordType: 'Steps', reason: 'a message' }, { reason: 'network' }], failure: 'network' },
  ]);
  assert.equal(history.length, 1);
  assert.equal(history[0].trigger, 'scheduled');
  assert.equal(history[0].sent, 0);
  assert.deepEqual(history[0].notSent, [{ recordType: 'Steps', reason: 'other' }]);
  assert.equal(history[0].failure, null);
  assert.deepEqual(readHistory(undefined), []);
  assert.deepEqual(readHistory({}), []);
});

test('recoverHistory: a marker left behind becomes the newest, interrupted entry', () => {
  const stored = [failedEntry({ startedAt: T0, failure: 'network' })];
  const { history, recovered } = recoverHistory(stored, { startedAt: T0 + HOUR, trigger: 'scheduled' });
  assert.equal(recovered, true);
  assert.deepEqual(history.map((e) => e.outcome), ['interrupted', 'failed']);
});

test('recoverHistory: no marker, or a marker of a run already recorded, adds nothing', () => {
  const stored = [failedEntry({ startedAt: T0, failure: 'network' })];
  assert.deepEqual(recoverHistory(stored, undefined), { history: stored, recovered: false });
  assert.deepEqual(recoverHistory(stored, { startedAt: T0, trigger: 'scheduled' }), { history: stored, recovered: false });
  assert.deepEqual(recoverHistory(null, null), { history: [], recovered: false });
});

test('lastGoodEntry is the newest ok or partial run', () => {
  const ok = entryFromSummary(summaryOf([], { startedAt: T0, finishedAt: T0 + 1000 }));
  const partial = entryFromSummary(summaryOf([{ recordType: 'Steps', read: 1, sent: 0, skipped: [], error: new Error('x') }], { startedAt: T0 + HOUR, finishedAt: T0 + HOUR + 1000 }));
  const failed = failedEntry({ startedAt: T0 + 2 * HOUR, failure: 'network' });
  const cut = interruptedEntry({ startedAt: T0 + 3 * HOUR });
  assert.equal(lastGoodEntry([cut, failed, partial, ok]).startedAt, T0 + HOUR);
  assert.equal(lastGoodEntry([cut, failed]), null);
  assert.equal(lastGoodEntry([]), null);
});

test('newestWithTrigger finds the newest scheduled run among others', () => {
  const history = [
    failedEntry({ startedAt: T0 + 2 * HOUR, trigger: 'manual', failure: 'network' }),
    failedEntry({ startedAt: T0 + HOUR, trigger: 'scheduled', failure: 'network' }),
    failedEntry({ startedAt: T0, trigger: 'scheduled', failure: 'network' }),
  ];
  assert.equal(newestWithTrigger(history, 'scheduled').startedAt, T0 + HOUR);
  assert.equal(newestWithTrigger(history, 'range'), null);
});
