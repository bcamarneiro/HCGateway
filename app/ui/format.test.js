const test = require('node:test');
const assert = require('node:assert/strict');
const {
  formatClock,
  formatDay,
  formatDayTime,
  joinWords,
  relativeTime,
  formatCount,
  formatInterval,
  hourWord,
  humanizeType,
  topTypes,
  cardState,
  cardCopy,
  afterLine,
} = require('./format');

const NOW = Date.UTC(2025, 0, 15, 12, 0, 0);
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

test('relativeTime: under a minute is "just now"', () => {
  assert.equal(relativeTime(NOW, NOW), 'just now');
  assert.equal(relativeTime(NOW - 59 * SECOND, NOW), 'just now');
});

test('relativeTime: minutes, singular and plural', () => {
  assert.equal(relativeTime(NOW - 60 * SECOND, NOW), '1 minute ago');
  assert.equal(relativeTime(NOW - 12 * MINUTE, NOW), '12 minutes ago');
  assert.equal(relativeTime(NOW - 59 * MINUTE - 59 * SECOND, NOW), '59 minutes ago');
});

test('relativeTime: hours, singular and plural', () => {
  assert.equal(relativeTime(NOW - HOUR, NOW), '1 hour ago');
  assert.equal(relativeTime(NOW - 5 * HOUR, NOW), '5 hours ago');
  assert.equal(relativeTime(NOW - 23 * HOUR - 59 * MINUTE, NOW), '23 hours ago');
});

test('relativeTime: a day back is "yesterday", then days', () => {
  assert.equal(relativeTime(NOW - DAY, NOW), 'yesterday');
  assert.equal(relativeTime(NOW - 47 * HOUR, NOW), 'yesterday');
  assert.equal(relativeTime(NOW - 2 * DAY, NOW), '2 days ago');
  assert.equal(relativeTime(NOW - 3 * DAY - 5 * HOUR, NOW), '3 days ago');
});

test('relativeTime: a time in the future counts as "just now"', () => {
  assert.equal(relativeTime(NOW + 10 * MINUTE, NOW), 'just now');
});

test('relativeTime: null without a usable time', () => {
  assert.equal(relativeTime(undefined, NOW), null);
  assert.equal(relativeTime(null, NOW), null);
  assert.equal(relativeTime(NaN, NOW), null);
  assert.equal(relativeTime(Infinity, NOW), null);
  assert.equal(relativeTime('2025-01-15', NOW), null);
});

test('formatCount: comma thousands', () => {
  assert.equal(formatCount(0), '0');
  assert.equal(formatCount(96), '96');
  assert.equal(formatCount(999), '999');
  assert.equal(formatCount(1284), '1,284');
  assert.equal(formatCount(1234567), '1,234,567');
});

test('formatCount: "0" for anything that is not a finite number', () => {
  assert.equal(formatCount(undefined), '0');
  assert.equal(formatCount(null), '0');
  assert.equal(formatCount(NaN), '0');
  assert.equal(formatCount(Infinity), '0');
  assert.equal(formatCount('1284'), '0');
});

test('formatInterval: hours', () => {
  assert.equal(formatInterval(2 * HOUR), '2 hours');
  assert.equal(formatInterval(HOUR), '1 hour');
  assert.equal(formatInterval(1.5 * HOUR), '1.5 hours');
});

test('formatInterval: under an hour is given in minutes', () => {
  assert.equal(formatInterval(30 * MINUTE), '30 minutes');
  assert.equal(formatInterval(MINUTE), '1 minute');
});

test('formatInterval: null when there is no positive interval', () => {
  assert.equal(formatInterval(0), null);
  assert.equal(formatInterval(-HOUR), null);
  assert.equal(formatInterval(undefined), null);
  assert.equal(formatInterval(NaN), null);
});

test('hourWord: "hour" only when the value shown is exactly 1', () => {
  assert.equal(hourWord('1'), 'hour');
  assert.equal(hourWord(1), 'hour');
  assert.equal(hourWord('1.0'), 'hour');
  assert.equal(hourWord('1.'), 'hour');
  assert.equal(hourWord(' 1 '), 'hour');
});

test('hourWord: "hours" for every other value', () => {
  assert.equal(hourWord('2'), 'hours');
  assert.equal(hourWord('1.5'), 'hours');
  assert.equal(hourWord('0.5'), 'hours');
  assert.equal(hourWord('10'), 'hours');
  assert.equal(hourWord('0'), 'hours');
  assert.equal(hourWord(24), 'hours');
});

test('hourWord: "hours" while the field is empty or not a number', () => {
  assert.equal(hourWord(''), 'hours');
  assert.equal(hourWord('   '), 'hours');
  assert.equal(hourWord('abc'), 'hours');
  assert.equal(hourWord(undefined), 'hours');
  assert.equal(hourWord(null), 'hours');
  assert.equal(hourWord(true), 'hours');
});

test('humanizeType: splits the words and keeps sentence case', () => {
  assert.equal(humanizeType('BasalBodyTemperature'), 'Basal body temperature');
  assert.equal(humanizeType('HeartRate'), 'Heart rate');
  assert.equal(humanizeType('Steps'), 'Steps');
  assert.equal(humanizeType('SleepSession'), 'Sleep session');
});

test('humanizeType: short labels for the calorie types', () => {
  assert.equal(humanizeType('ActiveCaloriesBurned'), 'Active calories');
  assert.equal(humanizeType('TotalCaloriesBurned'), 'Total calories');
});

test('humanizeType: names that need a hand, and empty input', () => {
  assert.equal(humanizeType('Vo2Max'), 'VO2 max');
  assert.equal(humanizeType('HeartRateVariabilityRmssd'), 'Heart rate variability');
  assert.equal(humanizeType(undefined), '');
  assert.equal(humanizeType(''), '');
});

test('topTypes: the highest senders first, humanized', () => {
  const results = [
    { recordType: 'Distance', sent: 96, error: false },
    { recordType: 'HeartRate', sent: 731, error: false },
    { recordType: 'Weight', sent: 2, error: false },
    { recordType: 'Steps', sent: 412, error: false },
  ];
  assert.deepEqual(topTypes(results, 3), [
    { label: 'Heart rate', sent: 731 },
    { label: 'Steps', sent: 412 },
    { label: 'Distance', sent: 96 },
  ]);
});

test('topTypes: leaves out types that sent nothing', () => {
  const results = [
    { recordType: 'Steps', sent: 0 },
    { recordType: 'Weight', sent: 4 },
    { recordType: 'Height' },
  ];
  assert.deepEqual(topTypes(results, 3), [{ label: 'Weight', sent: 4 }]);
});

test('topTypes: ties keep the input order', () => {
  const results = [
    { recordType: 'Weight', sent: 5 },
    { recordType: 'Height', sent: 9 },
    { recordType: 'Steps', sent: 5 },
    { recordType: 'Power', sent: 5 },
  ];
  assert.deepEqual(topTypes(results, 3).map((t) => t.label), ['Height', 'Weight', 'Steps']);
});

test('topTypes: tolerates missing or malformed input', () => {
  assert.deepEqual(topTypes(undefined, 3), []);
  assert.deepEqual(topTypes(null, 3), []);
  assert.deepEqual(topTypes('Steps', 3), []);
  assert.deepEqual(topTypes([null, undefined, 7], 3), []);
  assert.deepEqual(topTypes([{ recordType: 'Steps', sent: 1 }], 0), []);
});

test('cardState: syncing wins over everything else', () => {
  const summary = { finishedAt: NOW, read: 1, sent: 1, results: [{ recordType: 'Steps', sent: 1, error: true }] };
  assert.equal(cardState({ syncing: true, summary, lastSyncMs: NOW }), 'syncing');
  assert.equal(cardState({ syncing: true }), 'syncing');
});

test('cardState: partial when a record type ended with an error', () => {
  const summary = {
    finishedAt: NOW,
    results: [
      { recordType: 'Steps', sent: 4, error: false },
      { recordType: 'Weight', sent: 0, error: true },
    ],
  };
  assert.equal(cardState({ syncing: false, summary, lastSyncMs: NOW }), 'partial');
});

test('cardState: home after a clean sync, or with only an earlier sync time', () => {
  const summary = { finishedAt: NOW, results: [{ recordType: 'Steps', sent: 4, error: false }] };
  assert.equal(cardState({ syncing: false, summary, lastSyncMs: NOW }), 'home');
  assert.equal(cardState({ syncing: false, summary: null, lastSyncMs: NOW - DAY }), 'home');
});

test('cardState: empty when nothing was ever synced', () => {
  assert.equal(cardState({ syncing: false, summary: null, lastSyncMs: null }), 'empty');
  assert.equal(cardState({ syncing: false, summary: undefined, lastSyncMs: NaN }), 'empty');
  assert.equal(cardState({}), 'empty');
  assert.equal(cardState(), 'empty');
});

test('cardCopy: the words for each state', () => {
  assert.deepEqual(cardCopy({ syncing: true, progress: { read: 2000, sent: 1284 }, nowMs: NOW }), {
    state: 'syncing',
    headline: 'Taking your data home',
    subline: '1,284 records sent so far',
  });

  const clean = { finishedAt: NOW - 12 * MINUTE, results: [{ recordType: 'Steps', sent: 4, error: false }] };
  assert.deepEqual(cardCopy({ summary: clean, lastSyncMs: clean.finishedAt, nowMs: NOW }), {
    state: 'home',
    headline: 'Your health data is home',
    subline: 'Last sync 12 minutes ago',
  });

  assert.deepEqual(cardCopy({ nowMs: NOW }), {
    state: 'empty',
    headline: 'Nothing sent yet',
    subline: 'Sync now to send your records home.',
  });
});

test('cardCopy: partial counts the failed types, singular and plural', () => {
  const one = { finishedAt: NOW - HOUR, results: [{ recordType: 'Steps', sent: 0, error: true }] };
  assert.equal(
    cardCopy({ summary: one, lastSyncMs: one.finishedAt, nowMs: NOW }).subline,
    '1 record type could not be sent. Last try 1 hour ago.',
  );

  const three = {
    finishedAt: NOW - 3 * MINUTE,
    results: [
      { recordType: 'Steps', sent: 0, error: true },
      { recordType: 'Weight', sent: 0, error: true },
      { recordType: 'Height', sent: 0, error: true },
      { recordType: 'Power', sent: 9, error: false },
    ],
  };
  const copy = cardCopy({ summary: three, lastSyncMs: three.finishedAt, nowMs: NOW });
  assert.equal(copy.headline, 'Some data stayed behind');
  assert.equal(copy.subline, '3 record types could not be sent. Last try 3 minutes ago.');
});

test('afterLine: what arrived and how often the app syncs', () => {
  assert.equal(afterLine({ sent: 1284 }, 2 * HOUR), '1,284 records arrived. Syncs every 2 hours.');
  assert.equal(afterLine(null, 2 * HOUR), 'Syncs every 2 hours.');
  assert.equal(afterLine(undefined, 30 * MINUTE), 'Syncs every 30 minutes.');
  assert.equal(afterLine(null, 0), '');
});

test('cardState: a type with a reason word makes the card partial, like the old error flag did', () => {
  const summary = { finishedAt: NOW, read: 5, sent: 3, results: [
    { recordType: 'Steps', read: 3, sent: 3, reason: null },
    { recordType: 'Weight', read: 2, sent: 0, reason: 'network' },
  ] };
  assert.equal(cardState({ syncing: false, summary, lastSyncMs: NOW }), 'partial');
  assert.equal(cardCopy({ summary, lastSyncMs: NOW, nowMs: NOW }).subline, '1 record type could not be sent. Last try just now.');
});

// Clock and day. These use the time zone of the machine, as the phone does,
// so the instants are built with the local-time constructor.
const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const TODAY = at(2026, 12, 29, 11, 30);

test('formatClock: 24-hour clock with two digits each', () => {
  assert.equal(formatClock(at(2026, 12, 29, 9, 5)), '09:05');
  assert.equal(formatClock(at(2026, 12, 29, 23, 10)), '23:10');
  assert.equal(formatClock(at(2026, 12, 29, 0, 0)), '00:00');
  assert.equal(formatClock(null), null);
  assert.equal(formatClock(NaN), null);
});

test('formatDay: today and yesterday go by the calendar day, not by 24 hours', () => {
  assert.equal(formatDay(at(2026, 12, 29, 0, 1), TODAY), 'Today');
  assert.equal(formatDay(at(2026, 12, 28, 23, 59), TODAY), 'Yesterday');
  assert.equal(formatDay(at(2026, 12, 28, 0, 0), TODAY), 'Yesterday');
  assert.equal(formatDay(at(2026, 12, 27, 23, 59), TODAY), '27 Dec');
});

test('formatDay: another year is written out, and a sentence gets lower case', () => {
  assert.equal(formatDay(at(2025, 12, 27), TODAY), '27 Dec 2025');
  assert.equal(formatDay(at(2026, 1, 5), TODAY), '5 Jan');
  assert.equal(formatDay(at(2026, 12, 29, 8), TODAY, { inSentence: true }), 'today');
  assert.equal(formatDay(at(2026, 12, 28, 8), TODAY, { inSentence: true }), 'yesterday');
  assert.equal(formatDay(at(2026, 12, 1, 8), TODAY, { inSentence: true }), '1 Dec');
  assert.equal(formatDay(undefined, TODAY), null);
});

test('formatDayTime: the three shapes of a run title', () => {
  assert.equal(formatDayTime(at(2026, 12, 29, 11, 1), TODAY), 'Today, 11:01');
  assert.equal(formatDayTime(at(2026, 12, 28, 23, 10), TODAY), 'Yesterday, 23:10');
  assert.equal(formatDayTime(at(2026, 12, 27, 9, 0), TODAY), '27 Dec, 09:00');
  assert.equal(formatDayTime(at(2026, 12, 29, 11, 1), TODAY, { inSentence: true }), 'today at 11:01');
  assert.equal(formatDayTime(at(2026, 12, 27, 9, 0), TODAY, { inSentence: true }), '27 Dec at 09:00');
  assert.equal(formatDayTime(null, TODAY), null);
});

test('joinWords: one, two and more', () => {
  assert.equal(joinWords([]), '');
  assert.equal(joinWords(['Steps']), 'Steps');
  assert.equal(joinWords(['Steps', 'Weight']), 'Steps and Weight');
  assert.equal(joinWords(['Steps', 'Weight', 'Height']), 'Steps, Weight and Height');
});
