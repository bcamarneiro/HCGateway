// Run with: node --test app/ui/copy.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  APP_NAMES,
  appName,
  originsSentence,
  dataCopy,
  syncsLead,
  runCopy,
  checksFooter,
  problemLine,
  checksTabLabel,
} = require('./copy');
const { storedSummary } = require('../syncPages');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const at = (y, mo, d, h = 0, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s).getTime();
const NOW = at(2026, 12, 29, 11, 30);

const GARMIN = 'com.garmin.android.apps.connectmobile';
const WITHINGS = 'com.withings.wiscale2';
const FIT = 'com.google.android.apps.fitness';

const res = (recordType, read, extra = {}) => ({
  recordType, read, sent: read, skipped: 0, reason: null, notAllowed: false, newestMs: null, origins: {}, ...extra,
});
const summaryOf = (results) => ({
  startedAt: at(2026, 12, 29, 11, 1), finishedAt: at(2026, 12, 29, 11, 4), trigger: 'scheduled',
  from: at(2026, 11, 30, 11, 1), to: at(2026, 12, 29, 11, 1),
  read: 0, sent: 0, reads: 0, failedReads: 0, results,
});

test('the twelve known apps, and an unknown package as itself', () => {
  assert.equal(Object.keys(APP_NAMES).length, 12);
  assert.equal(appName(GARMIN), 'Garmin Connect');
  assert.equal(appName('com.google.android.apps.fitness'), 'Google Fit');
  assert.equal(appName('com.fitbit.FitbitMobile'), 'Fitbit');
  assert.equal(appName('com.sec.android.app.shealth'), 'Samsung Health');
  assert.equal(appName(WITHINGS), 'Withings');
  assert.equal(appName('com.google.android.apps.healthdata'), 'Health Connect');
  assert.equal(appName('com.ouraring.oura'), 'Oura');
  assert.equal(appName('com.whoop.android'), 'WHOOP');
  assert.equal(appName('com.strava'), 'Strava');
  assert.equal(appName('fi.polar.polarflow'), 'Polar Flow');
  assert.equal(appName('com.huami.watch.hmwatchmanager'), 'Zepp');
  assert.equal(appName('com.myfitnesspal.android'), 'MyFitnessPal');
  assert.equal(appName('org.example.tracker'), 'org.example.tracker');
  assert.equal(appName('toString'), 'toString');
});

test('originsSentence: one app, two apps, and more', () => {
  assert.equal(originsSentence({ [GARMIN]: 40 }), 'From Garmin Connect.');
  assert.equal(originsSentence({ [WITHINGS]: 3, [GARMIN]: 40 }), 'From Garmin Connect and Withings.');
  assert.equal(originsSentence({ [WITHINGS]: 3, [GARMIN]: 40, [FIT]: 9 }), 'From Garmin Connect, Google Fit and 1 more.');
  assert.equal(originsSentence({ [WITHINGS]: 3, [GARMIN]: 40, [FIT]: 9, 'org.example.tracker': 1 }), 'From Garmin Connect, Google Fit and 2 more.');
  assert.equal(originsSentence({ 'org.example.tracker': 2 }), 'From org.example.tracker.');
  assert.equal(originsSentence({}), null);
  assert.equal(originsSentence(undefined), null);
});

test('data: before any summary', () => {
  assert.deepEqual(dataCopy(null, NOW), {
    lead: 'Nothing read yet. Sync once to see what Health Connect holds.',
    range: null, rows: [], notAllowed: null, empty: null,
  });
});

test('data: everything went home', () => {
  const copy = dataCopy(summaryOf([
    res('Weight', 6, { origins: { [WITHINGS]: 6 }, newestMs: NOW - 26 * HOUR }),
    res('Steps', 1284, { origins: { [GARMIN]: 1200, [FIT]: 84 }, newestMs: NOW - 12 * MINUTE }),
    res('HeartRate', 310, { origins: { [GARMIN]: 310 }, newestMs: NOW - 30 * 1000 }),
    res('Height', 0),
    res('BoneMass', 0),
  ]), NOW);
  assert.equal(copy.lead, '3 record types have data. All of it went home.');
  assert.equal(copy.range, 'Read from 30 Nov to today at 11:01.');
  assert.deepEqual(copy.rows, [
    { recordType: 'Steps', label: 'Steps', sub: 'From Garmin Connect and Google Fit. Latest 12 minutes ago.', count: '1,284', problem: null },
    { recordType: 'HeartRate', label: 'Heart rate', sub: 'From Garmin Connect. Latest just now.', count: '310', problem: null },
    { recordType: 'Weight', label: 'Weight', sub: 'From Withings. Latest yesterday.', count: '6', problem: null },
  ]);
  assert.equal(copy.notAllowed, null);
  assert.deepEqual(copy.empty, { label: '2 other record types have nothing recorded.', names: 'Height and Bone mass.' });
});

test('data: a type that did not go home completely says how much went and why', () => {
  const copy = dataCopy(summaryOf([
    res('Steps', 1284),
    res('HeartRate', 500, { sent: 250, reason: 'network' }),
    res('SleepSession', 0, { reason: 'quota' }),
  ]), NOW);
  assert.equal(copy.lead, '2 record types have data. 2 did not go home completely.');
  assert.equal(copy.rows[1].problem, '250 of 500 went home. The server did not answer.');
  assert.deepEqual(copy.rows[2], {
    recordType: 'SleepSession', label: 'Sleep session', sub: null, count: '0',
    problem: 'Health Connect asked the app to slow down.',
  });
});

test('data: every reason has its sentence', () => {
  const sentence = (reason) => dataCopy(summaryOf([res('Steps', 4, { sent: 0, reason })]), NOW).rows[0].problem;
  assert.equal(sentence('network'), '0 of 4 went home. The server did not answer.');
  assert.equal(sentence('signin'), '0 of 4 went home. The server did not accept the sign-in.');
  assert.equal(sentence('server'), '0 of 4 went home. The server refused them.');
  assert.equal(sentence('quota'), '0 of 4 went home. Health Connect asked the app to slow down.');
  assert.equal(sentence('permission'), '0 of 4 went home. The app is not allowed to read this.');
  assert.equal(sentence('other'), '0 of 4 went home. Something went wrong while reading.');
});

test('data: skipped records, singular and plural', () => {
  const copy = dataCopy(summaryOf([res('Steps', 40, { skipped: 1 }), res('HeartRate', 30, { skipped: 1200 })]), NOW);
  assert.equal(copy.rows[0].problem, '1 unreadable record was skipped.');
  assert.equal(copy.rows[1].problem, '1,200 unreadable records were skipped.');
  assert.equal(copy.lead, '2 record types have data. 2 did not go home completely.');
});

test('data: one type, and no type at all', () => {
  assert.equal(dataCopy(summaryOf([res('Steps', 4)]), NOW).lead, '1 record type has data. All of it went home.');
  const none = dataCopy(summaryOf([res('Steps', 0)]), NOW);
  assert.equal(none.lead, 'No record types have data.');
  assert.deepEqual(none.empty, { label: '1 other record type has nothing recorded.', names: 'Steps.' });
});

test('data: types that are not allowed are named, and are not rows', () => {
  const copy = dataCopy(summaryOf([
    res('Steps', 4),
    res('BloodGlucose', 0, { notAllowed: true }),
    res('BasalBodyTemperature', 0, { notAllowed: true }),
    res('Vo2Max', 0, { notAllowed: true }),
  ]), NOW);
  assert.equal(copy.rows.length, 1);
  assert.equal(copy.notAllowed, '3 record types are not allowed, so they stay on the phone: Blood glucose, Basal body temperature and VO2 max.');
  assert.equal(copy.empty, null);
  const one = dataCopy(summaryOf([res('Height', 0, { notAllowed: true })]), NOW);
  assert.equal(one.notAllowed, '1 record type is not allowed, so it stays on the phone: Height.');
});

test('data: ties keep the order of the sync, and a stored summary goes straight in', () => {
  const stored = storedSummary({ read: 8, sent: 8, reads: 2, failedReads: 0, results: [
    { recordType: 'Weight', read: 4, sent: 4, skipped: [], error: null, newestMs: NOW - HOUR, origins: { 'org.example.scale': 4 } },
    { recordType: 'Steps', read: 4, sent: 4, skipped: [], error: null, newestMs: NOW - HOUR, origins: {} },
  ] }, { startedAt: NOW - HOUR, finishedAt: NOW - HOUR, trigger: 'manual', from: at(2026, 12, 28, 9), to: at(2026, 12, 28, 17, 45) });
  const copy = dataCopy(stored, NOW);
  assert.deepEqual(copy.rows.map((row) => row.label), ['Weight', 'Steps']);
  assert.equal(copy.rows[0].sub, 'From org.example.scale. Latest 1 hour ago.');
  assert.equal(copy.rows[1].sub, 'Latest 1 hour ago.');
  assert.equal(copy.range, 'Read from yesterday to yesterday at 17:45.');
});

test('data: a summary from the older build still gives rows', () => {
  const copy = dataCopy({ finishedAt: NOW - HOUR, read: 12, sent: 10, results: [
    { recordType: 'Steps', sent: 10, error: false },
    { recordType: 'Weight', sent: 0, error: true },
  ] }, NOW);
  assert.equal(copy.lead, '1 record type has data. 1 did not go home completely.');
  assert.equal(copy.range, null);
  assert.deepEqual(copy.rows, [
    { recordType: 'Steps', label: 'Steps', sub: null, count: '10', problem: null },
    { recordType: 'Weight', label: 'Weight', sub: null, count: '0', problem: 'Something went wrong while reading.' },
  ]);
});

test('syncs lead: next run, running, and unknown', () => {
  const next = at(2026, 12, 29, 13, 1);
  assert.equal(syncsLead({ nextSyncMs: next, nowMs: NOW, intervalMs: 2 * HOUR }), 'Next sync around 13:01. It runs every 2 hours.');
  assert.equal(syncsLead({ syncing: true, nextSyncMs: next, nowMs: NOW, intervalMs: 2 * HOUR }), 'A sync is running now.');
  assert.equal(syncsLead({ nextSyncMs: null, nowMs: NOW, intervalMs: HOUR }), 'It runs every 1 hour.');
  assert.equal(syncsLead({ nextSyncMs: NOW - 1, nowMs: NOW, intervalMs: HOUR }), 'It runs every 1 hour.');
});

const entry = (extra) => ({
  startedAt: at(2026, 12, 29, 11, 1), finishedAt: at(2026, 12, 29, 11, 4, 32), trigger: 'scheduled', outcome: 'ok',
  from: at(2026, 11, 30, 11, 1), to: at(2026, 12, 29, 11, 1), read: 1600, sent: 1600, reads: 41, failedReads: 0,
  notSent: [], skippedRecords: 0, failure: null, ...extra,
});

test('run: a scheduled run that went well', () => {
  assert.deepEqual(runCopy(entry(), NOW), {
    title: 'Today, 11:01',
    count: '1,600',
    lines: [{ text: 'Scheduled. Took 3 min 32 s.', tone: 'muted' }],
    details: [
      { text: 'Read from 30 Nov at 11:01 to today at 11:01.', tone: 'muted' },
      { text: '41 read calls, none failed.', tone: 'muted' },
    ],
  });
});

test('run: titles for yesterday and for an older day', () => {
  assert.equal(runCopy(entry({ startedAt: at(2026, 12, 28, 23, 10), finishedAt: at(2026, 12, 28, 23, 11) }), NOW).title, 'Yesterday, 23:10');
  assert.equal(runCopy(entry({ startedAt: at(2026, 12, 27, 9, 0), finishedAt: at(2026, 12, 27, 9, 1) }), NOW).title, '27 Dec, 09:00');
});

test('run: started by hand, and with a date range', () => {
  const byHand = runCopy(entry({ trigger: 'manual', finishedAt: at(2026, 12, 29, 11, 1, 48) }), NOW);
  assert.equal(byHand.lines[0].text, 'Started by hand. Took 48 s.');
  const range = runCopy(entry({ trigger: 'range', from: at(2026, 12, 1), to: at(2026, 12, 5), finishedAt: at(2026, 12, 29, 11, 3) }), NOW);
  assert.equal(range.lines[0].text, 'Date range, 1 Dec to 5 Dec. Took 2 min.');
});

test('run: a partial run counts the types and lists them when opened', () => {
  const copy = runCopy(entry({
    outcome: 'partial', sent: 1290, reads: 44, failedReads: 3, skippedRecords: 2,
    notSent: [{ recordType: 'HeartRate', reason: 'network' }, { recordType: 'SleepSession', reason: 'quota' }],
  }), NOW);
  assert.equal(copy.count, '1,290');
  assert.deepEqual(copy.lines[1], { text: '2 record types did not go home.', tone: 'problem' });
  assert.deepEqual(copy.details.slice(1), [
    { text: '44 read calls, 3 failed.', tone: 'muted' },
    { text: 'Heart rate did not go home. The server did not answer.', tone: 'problem' },
    { text: 'Sleep session did not go home. Health Connect asked the app to slow down.', tone: 'problem' },
    { text: '2 unreadable records were skipped.', tone: 'problem' },
  ]);
  const one = runCopy(entry({ outcome: 'partial', notSent: [{ recordType: 'Steps', reason: 'server' }] }), NOW);
  assert.equal(one.lines[1].text, '1 record type did not go home.');
});

test('run: an interrupted run has no number and no duration', () => {
  assert.deepEqual(runCopy(entry({ outcome: 'interrupted', finishedAt: null, from: null, to: null, sent: 0, reads: 0 }), NOW), {
    title: 'Today, 11:01',
    count: null,
    lines: [{ text: 'Scheduled.', tone: 'muted' }, { text: 'Stopped before the end.', tone: 'problem' }],
    details: [],
  });
});

test('run: a failed run says it could not start and why', () => {
  const failed = (failure, trigger = 'scheduled') => runCopy(entry({ outcome: 'failed', failure, trigger, from: null, to: null, sent: 0, reads: 0 }), NOW);
  assert.deepEqual(failed('network'), {
    title: 'Today, 11:01',
    count: null,
    lines: [{ text: 'Scheduled.', tone: 'muted' }, { text: 'Could not start. The server did not answer.', tone: 'problem' }],
    details: [],
  });
  assert.equal(failed('signin', 'manual').lines[0].text, 'Started by hand.');
  assert.equal(failed('signin').lines[1].text, 'Could not start. The server did not accept the sign-in.');
  assert.equal(failed('other', 'range').lines[0].text, 'Date range.');
});

test('run: one read call is singular', () => {
  assert.equal(runCopy(entry({ reads: 1 }), NOW).details[1].text, '1 read call, none failed.');
});

test('checks footer, the line under the card, and the tab label', () => {
  assert.equal(checksFooter({ running: true, checkedAt: NOW, nowMs: NOW }), 'Checking…');
  assert.equal(checksFooter({ checkedAt: NOW - 3 * MINUTE, nowMs: NOW }), 'Checked 3 minutes ago.');
  assert.equal(checksFooter({ checkedAt: NOW, nowMs: NOW }), 'Checked just now.');
  assert.equal(checksFooter({ checkedAt: null, nowMs: NOW }), 'Not checked yet.');
  assert.equal(problemLine(0), null);
  assert.equal(problemLine(1), '1 check found a problem.');
  assert.equal(problemLine(3), '3 checks found a problem.');
  assert.equal(checksTabLabel(0), 'Checks');
  assert.equal(checksTabLabel(1), 'Checks, 1 problem');
  assert.equal(checksTabLabel(2), 'Checks, 2 problems');
});

test('no sentence is glued with dots, dashes or arrows, and none shouts', () => {
  const texts = [];
  const data = dataCopy(summaryOf([
    res('Steps', 1284, { origins: { [GARMIN]: 1200, [FIT]: 84, [WITHINGS]: 1 }, newestMs: NOW - HOUR, sent: 3, reason: 'server', skipped: 2 }),
    res('Height', 0), res('Vo2Max', 0, { notAllowed: true }),
  ]), NOW);
  texts.push(data.lead, data.range, data.notAllowed, data.empty.label, data.empty.names);
  data.rows.forEach((row) => texts.push(row.sub, row.problem));
  const run = runCopy(entry({ outcome: 'partial', notSent: [{ recordType: 'Steps', reason: 'signin' }], skippedRecords: 1, trigger: 'range' }), NOW);
  [...run.lines, ...run.details].forEach((line) => texts.push(line.text));
  texts.push(syncsLead({ nextSyncMs: NOW + HOUR, nowMs: NOW, intervalMs: HOUR }), problemLine(2), checksFooter({ checkedAt: NOW, nowMs: NOW }));
  for (const text of texts) {
    assert.ok(!/[·•–—→←]| - |->/.test(text), text);
    assert.ok(!/\b[A-Z]{4,}\b/.test(text.replace('WHOOP', '')), text);
    assert.ok(/[.…]$/.test(text), text);
  }
});

test('stallAlertCopy: says when syncing stopped, in every form of relative time', () => {
  const { stallAlertCopy } = require('./copy');
  const now = new Date(2026, 0, 14, 11, 30).getTime();
  const DAY = 24 * HOUR;
  assert.deepEqual(stallAlertCopy(now - 26 * HOUR, now), {
    title: 'Syncing stopped yesterday',
    body: 'Nothing has reached home since then. Open the app to see why.',
  });
  assert.equal(stallAlertCopy(now - 2 * DAY, now).title, 'Syncing stopped 2 days ago');
  assert.equal(stallAlertCopy(now - 3 * DAY - HOUR, now).title, 'Syncing stopped 3 days ago');
  // The alert never fires this early, but the words still hold.
  assert.equal(stallAlertCopy(now - 5 * HOUR, now).title, 'Syncing stopped 5 hours ago');
  assert.equal(stallAlertCopy(now - HOUR, now).title, 'Syncing stopped 1 hour ago');
});

test('stallAlertCopy: with no known time it says so without one', () => {
  const { stallAlertCopy } = require('./copy');
  const now = new Date(2026, 0, 14, 11, 30).getTime();
  const none = {
    title: 'Syncing is not working',
    body: 'Nothing has reached home yet. Open the app to see why.',
  };
  assert.deepEqual(stallAlertCopy(null, now), none);
  assert.deepEqual(stallAlertCopy(undefined, now), none);
  assert.deepEqual(stallAlertCopy(now - HOUR, NaN), none);
});
