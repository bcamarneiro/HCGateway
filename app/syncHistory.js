// The list of past sync runs the screen shows, and what is decided from it.
//
// Pure module: no React Native imports, so it runs under plain Node
// (`node --test app/syncHistory.test.js`). App.js keeps the list in storage.
//
// An entry:
//   { startedAt, finishedAt, trigger, outcome, from, to, read, sent, reads,
//     failedReads, notSent: [{ recordType, reason }], skippedRecords, failure }
// Times are in milliseconds. Like the stored summary, an entry holds counts,
// record type names and reason words only.

const { REASONS, TRIGGERS } = require('./syncPages');

const MAX_ENTRIES = 30;
const OUTCOMES = ['ok', 'partial', 'failed', 'interrupted'];

const numberOrNull = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const countOf = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);
const triggerOf = (value) => (TRIGGERS.includes(value) ? value : 'scheduled');
const reasonOf = (value) => (REASONS.includes(value) ? value : 'other');

const blank = ({ startedAt, finishedAt, trigger, from, to }) => ({
  startedAt: numberOrNull(startedAt),
  finishedAt: numberOrNull(finishedAt),
  trigger: triggerOf(trigger),
  outcome: 'ok',
  from: numberOrNull(from),
  to: numberOrNull(to),
  read: 0,
  sent: 0,
  reads: 0,
  failedReads: 0,
  notSent: [],
  skippedRecords: 0,
  failure: null,
});

// The entry for a run that reached its end, from its stored summary (what
// `storedSummary` in syncPages.js returns). 'partial' when at least one type
// has a reason. A type the app is not allowed to read has no reason: leaving
// it alone is what the run was asked to do.
const entryFromSummary = (summary) => {
  const results = Array.isArray(summary.results) ? summary.results : [];
  const notSent = results
    .filter((result) => result && result.reason)
    .map((result) => ({ recordType: result.recordType, reason: reasonOf(result.reason) }));
  return {
    ...blank(summary),
    outcome: notSent.length ? 'partial' : 'ok',
    read: countOf(summary.read),
    sent: countOf(summary.sent),
    reads: countOf(summary.reads),
    failedReads: countOf(summary.failedReads),
    notSent,
    skippedRecords: results.reduce((sum, result) => sum + countOf(result && result.skipped), 0),
  };
};

// The entry for a run that could not start or that threw. `failure` is a
// reason word (see `failureReason` in syncPages.js).
const failedEntry = ({ startedAt, finishedAt, trigger, failure, from, to }) => ({
  ...blank({ startedAt, finishedAt, trigger, from, to }),
  outcome: 'failed',
  failure: reasonOf(failure),
});

// The entry for a run that started and never reported an end: its marker
// (`{ startedAt, trigger }`) was still in storage when the app came back.
// null when the marker is not one.
const interruptedEntry = (marker) => {
  if (!marker || typeof marker !== 'object' || numberOrNull(marker.startedAt) === null) return null;
  return { ...blank({ startedAt: marker.startedAt, trigger: marker.trigger }), outcome: 'interrupted' };
};

// One entry out of storage, brought into shape; null when it is not an entry.
const cleanEntry = (entry) => {
  if (!entry || typeof entry !== 'object' || numberOrNull(entry.startedAt) === null) return null;
  if (!OUTCOMES.includes(entry.outcome)) return null;
  return {
    ...blank(entry),
    outcome: entry.outcome,
    read: countOf(entry.read),
    sent: countOf(entry.sent),
    reads: countOf(entry.reads),
    failedReads: countOf(entry.failedReads),
    notSent: (Array.isArray(entry.notSent) ? entry.notSent : [])
      .filter((item) => item && typeof item.recordType === 'string' && item.recordType)
      .map((item) => ({ recordType: item.recordType, reason: reasonOf(item.reason) })),
    skippedRecords: countOf(entry.skippedRecords),
    failure: entry.outcome === 'failed' ? reasonOf(entry.failure) : null,
  };
};

const newestFirst = (entries) => entries
  .map((entry, index) => ({ entry, index }))
  .sort((a, b) => b.entry.startedAt - a.entry.startedAt || a.index - b.index)
  .map(({ entry }) => entry)
  .slice(0, MAX_ENTRIES);

// The usable entries out of a stored list, newest first, at most 30.
const readHistory = (stored) => newestFirst((Array.isArray(stored) ? stored : []).map(cleanEntry).filter(Boolean));

// The history with one more run: newest first, capped at 30.
const addEntry = (history, entry) => {
  const clean = cleanEntry(entry);
  const list = readHistory(history);
  return clean ? newestFirst([clean, ...list]) : list;
};

// What the app starts with: the stored history, plus an 'interrupted' entry
// when a marker was left behind. `recovered` says whether one was added, so
// the caller knows to save the list and clear the marker.
const recoverHistory = (stored, marker) => {
  const history = readHistory(stored);
  const entry = interruptedEntry(marker);
  // A marker whose run did make it into the history was only not cleared.
  if (!entry || history.some((known) => known.startedAt === entry.startedAt)) return { history, recovered: false };
  return { history: addEntry(history, entry), recovered: true };
};

const worked = (entry) => entry.outcome === 'ok' || entry.outcome === 'partial';

// The newest run that reached the server at all ('ok' or 'partial'), or null.
const lastGoodEntry = (history) => readHistory(history).find(worked) || null;

// The newest run with the given trigger, or null.
const newestWithTrigger = (history, trigger) => readHistory(history).find((entry) => entry.trigger === trigger) || null;

// What a sync that found no token in memory leaves in the history.
// `refreshed` is what the token refresh answered:
//   'none'    no refresh token is stored: nobody is signed in, on purpose.
//             That is not a run, so there is no entry (null).
//   'offline' the server could not be reached: a failed run, reason 'network'.
//   anything else ('refused'): the server turned the saved sign-in down, a
//             failed run with reason 'signin'.
const signedOutEntry = ({ refreshed, startedAt, finishedAt, trigger } = {}) => {
  if (refreshed === 'none') return null;
  return failedEntry({ startedAt, finishedAt, trigger, failure: refreshed === 'offline' ? 'network' : 'signin' });
};

const DAY_MS = 24 * 60 * 60 * 1000;
const isMs = (value) => typeof value === 'number' && Number.isFinite(value);

// Since when nothing reached the server: the end of the newest run that
// worked, or, when no run ever worked, the start of the oldest run on record.
// null with an empty history: nothing has been tried, so nothing has stopped.
const stalledSince = (history) => {
  const entries = readHistory(history);
  const good = lastGoodEntry(entries);
  if (good) return isMs(good.finishedAt) ? good.finishedAt : good.startedAt;
  const oldest = entries[entries.length - 1];
  return oldest && isMs(oldest.startedAt) ? oldest.startedAt : null;
};

// Whether to tell the owner that syncing stopped: alerts are on, nothing
// reached the server for 24 hours or three intervals (whichever is longer),
// and the last alert, if any, is at least 24 hours old.
const shouldAlert = ({ history, nowMs, intervalMs, lastAlertMs, enabled } = {}) => {
  if (!enabled || !isMs(nowMs)) return false;
  const since = stalledSince(history);
  if (since === null) return false;
  const limit = Math.max(DAY_MS, isMs(intervalMs) && intervalMs > 0 ? 3 * intervalMs : 0);
  if (nowMs - since <= limit) return false;
  if (isMs(lastAlertMs) && nowMs - lastAlertMs < DAY_MS) return false;
  return true;
};

module.exports = {
  MAX_ENTRIES,
  signedOutEntry,
  stalledSince,
  shouldAlert,
  entryFromSummary,
  failedEntry,
  interruptedEntry,
  readHistory,
  addEntry,
  recoverHistory,
  lastGoodEntry,
  newestWithTrigger,
};
