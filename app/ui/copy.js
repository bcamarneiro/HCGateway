// The words of the panels under the card. Pure, like format.js: no React, no
// clock of its own. The panels only lay out what these functions return.

const {
  formatClock,
  formatCount,
  formatDay,
  formatDayTime,
  formatDuration,
  formatInterval,
  humanizeType,
  joinWords,
  reasonSentence,
  relativeTime,
} = require('./format');

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const countOf = (value) => (isNumber(value) && value > 0 ? value : 0);

// "1 record type", "3 record types".
const types = (count) => `${formatCount(count)} record ${count === 1 ? 'type' : 'types'}`;

// The apps that write into Health Connect, by package name.
const APP_NAMES = {
  'com.garmin.android.apps.connectmobile': 'Garmin Connect',
  'com.google.android.apps.fitness': 'Google Fit',
  'com.fitbit.FitbitMobile': 'Fitbit',
  'com.sec.android.app.shealth': 'Samsung Health',
  'com.withings.wiscale2': 'Withings',
  'com.google.android.apps.healthdata': 'Health Connect',
  'com.ouraring.oura': 'Oura',
  'com.whoop.android': 'WHOOP',
  'com.strava': 'Strava',
  'fi.polar.polarflow': 'Polar Flow',
  'com.huami.watch.hmwatchmanager': 'Zepp',
  'com.myfitnesspal.android': 'MyFitnessPal',
};

// The name of an app; an unknown package shows as its package name.
const appName = (packageName) => (Object.prototype.hasOwnProperty.call(APP_NAMES, packageName) ? APP_NAMES[packageName] : packageName);

// "From Garmin Connect.", "From A and B.", "From A, B and 1 more.", with the
// app that wrote the most records first. null when no app is known.
const originsSentence = (origins) => {
  const names = Object.entries(origins && typeof origins === 'object' ? origins : {})
    .filter(([name, count]) => name && countOf(count))
    .map(([name, count], index) => ({ name, count, index }))
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .map(({ name }) => appName(name));
  if (!names.length) return null;
  if (names.length <= 2) return `From ${joinWords(names)}.`;
  return `From ${names[0]}, ${names[1]} and ${formatCount(names.length - 2)} more.`;
};

const skippedSentence = (count) => (count === 1
  ? '1 unreadable record was skipped.'
  : `${formatCount(count)} unreadable records were skipped.`);

// A summary result, whichever build stored it (see storedSummary in syncPages.js).
const factsOf = (result) => {
  const sent = countOf(result.sent);
  return {
    recordType: result.recordType,
    read: isNumber(result.read) ? countOf(result.read) : sent,
    sent,
    skipped: countOf(result.skipped),
    reason: result.reason || (result.error ? 'other' : null),
    notAllowed: result.notAllowed === true,
    newestMs: isNumber(result.newestMs) ? result.newestMs : null,
    origins: result.origins,
  };
};

// Everything the Data panel says:
//   lead        what Health Connect holds and whether it all went home
//   range       the time that was read, or null
//   rows        a row per type with records or a reason, most records first:
//               { recordType, label, sub, count, problem }; `sub` and
//               `problem` are null when there is nothing to say
//   notAllowed  the sentence about types the app may not read, or null
//   empty       { label, names } for the types with nothing recorded, or null
const dataCopy = (summary, nowMs) => {
  if (!summary || typeof summary !== 'object') {
    return {
      lead: 'Nothing read yet. Sync once to see what Health Connect holds.',
      range: null,
      rows: [],
      notAllowed: null,
      empty: null,
    };
  }
  const results = (Array.isArray(summary.results) ? summary.results : []).filter((r) => r && r.recordType).map(factsOf);
  const incomplete = (r) => !!r.reason || r.sent < r.read || r.skipped > 0;

  const shown = results
    .filter((r) => !r.notAllowed && (r.read > 0 || r.reason || r.skipped > 0))
    .map((r, index) => ({ r, index }))
    .sort((a, b) => b.r.read - a.r.read || a.index - b.index)
    .map(({ r }) => r);

  const rows = shown.map((r) => {
    const latest = relativeTime(r.newestMs, nowMs);
    const sub = [originsSentence(r.origins), latest && `Latest ${latest}.`].filter(Boolean).join(' ');
    const problem = [];
    // With nothing read there is no "0 of 0" to report, only the reason.
    if (r.read > 0 && (r.reason || r.sent < r.read)) problem.push(`${formatCount(r.sent)} of ${formatCount(r.read)} went home.`);
    if (r.reason) problem.push(reasonSentence(r.reason));
    if (r.skipped) problem.push(skippedSentence(r.skipped));
    return {
      recordType: r.recordType,
      label: humanizeType(r.recordType),
      sub: sub || null,
      count: formatCount(r.read),
      problem: problem.length ? problem.join(' ') : null,
    };
  });

  const withData = shown.filter((r) => r.read > 0).length;
  const behind = shown.filter(incomplete).length;
  const holds = withData === 1 ? '1 record type has data.' : `${withData ? formatCount(withData) : 'No'} record types have data.`;
  let went = '';
  if (behind) went = ` ${formatCount(behind)} did not go home completely.`;
  else if (withData) went = ' All of it went home.';

  const from = formatDay(summary.from, nowMs, { inSentence: true });
  const to = formatDayTime(summary.to, nowMs, { inSentence: true });

  const blocked = results.filter((r) => r.notAllowed).map((r) => humanizeType(r.recordType));
  const nothing = results.filter((r) => !r.notAllowed && !shown.includes(r)).map((r) => humanizeType(r.recordType));

  return {
    lead: `${holds}${went}`,
    range: from && to ? `Read from ${from} to ${to}.` : null,
    rows,
    notAllowed: blocked.length
      ? `${types(blocked.length)} ${blocked.length === 1 ? 'is not allowed, so it stays' : 'are not allowed, so they stay'} on the phone: ${joinWords(blocked)}.`
      : null,
    empty: nothing.length
      ? {
        label: `${formatCount(nothing.length)} other record ${nothing.length === 1 ? 'type has' : 'types have'} nothing recorded.`,
        names: `${joinWords(nothing)}.`,
      }
      : null,
  };
};

// The sentence above the list of runs.
const syncsLead = ({ syncing, nextSyncMs, nowMs, intervalMs } = {}) => {
  if (syncing) return 'A sync is running now.';
  const interval = formatInterval(intervalMs);
  const parts = [];
  if (isNumber(nextSyncMs) && isNumber(nowMs) && nextSyncMs > nowMs) parts.push(`Next sync around ${formatClock(nextSyncMs)}.`);
  if (interval) parts.push(`It runs every ${interval}.`);
  return parts.join(' ');
};

const TRIGGER_WORDS = { scheduled: 'Scheduled.', manual: 'Started by hand.' };

// One run of the history as the Syncs panel shows it:
//   title    "Today, 11:01"
//   count    records sent, or null when the run did not get that far
//   lines    what is under the title: [{ text, tone }], tone 'muted' or 'problem'
//   details  what opens when the row is pressed, same shape; may be empty
const runCopy = (entry, nowMs) => {
  const tone = (text, problem) => ({ text, tone: problem ? 'problem' : 'muted' });
  const ended = entry.outcome === 'ok' || entry.outcome === 'partial';
  const notSent = Array.isArray(entry.notSent) ? entry.notSent.filter((item) => item && item.recordType) : [];

  let how = TRIGGER_WORDS[entry.trigger] || TRIGGER_WORDS.scheduled;
  if (entry.trigger === 'range') {
    const from = formatDay(entry.from, nowMs, { inSentence: true });
    const to = formatDay(entry.to, nowMs, { inSentence: true });
    how = from && to ? `Date range, ${from} to ${to}.` : 'Date range.';
  }
  const took = ended && isNumber(entry.finishedAt) ? formatDuration(entry.finishedAt - entry.startedAt) : null;

  const lines = [tone(took ? `${how} Took ${took}.` : how)];
  if (entry.outcome === 'partial') {
    lines.push(tone(`${types(notSent.length)} did not go home.`, true));
  } else if (entry.outcome === 'interrupted') {
    lines.push(tone('Stopped before the end.', true));
  } else if (entry.outcome === 'failed') {
    lines.push(tone(`Could not start. ${reasonSentence(entry.failure)}`, true));
  }

  const details = [];
  if (ended) {
    const from = formatDayTime(entry.from, nowMs, { inSentence: true });
    const to = formatDayTime(entry.to, nowMs, { inSentence: true });
    if (from && to) details.push(tone(`Read from ${from} to ${to}.`));
    const reads = countOf(entry.reads);
    const failed = countOf(entry.failedReads);
    if (reads) {
      const calls = `${formatCount(reads)} read ${reads === 1 ? 'call' : 'calls'}`;
      details.push(tone(failed ? `${calls}, ${formatCount(failed)} failed.` : `${calls}, none failed.`));
    }
    for (const item of notSent) {
      details.push(tone(`${humanizeType(item.recordType)} did not go home. ${reasonSentence(item.reason)}`, true));
    }
    if (countOf(entry.skippedRecords)) details.push(tone(skippedSentence(entry.skippedRecords), true));
  }

  return {
    title: formatDayTime(entry.startedAt, nowMs),
    count: ended ? formatCount(entry.sent) : null,
    lines,
    details,
  };
};

// The line under the list of checks.
const checksFooter = ({ running, checkedAt, nowMs } = {}) => {
  if (running) return 'Checking…';
  const when = relativeTime(checkedAt, nowMs);
  return when ? `Checked ${when}.` : 'Not checked yet.';
};

// The sentence under the card when a check has a problem; null when none has.
// The one notification sent when syncing has stopped. `sinceMs` is when
// something last reached the server, or the start of the oldest run on
// record when nothing ever did. The title reads as a sentence with every
// form relativeTime gives: "Syncing stopped yesterday", "Syncing stopped
// 3 days ago", "Syncing stopped 5 hours ago".
const stallAlertCopy = (sinceMs, nowMs) => {
  const since = relativeTime(sinceMs, nowMs);
  if (!since) {
    return {
      title: 'Syncing is not working',
      body: 'Nothing has reached home yet. Open the app to see why.',
    };
  }
  return {
    title: `Syncing stopped ${since}`,
    body: 'Nothing has reached home since then. Open the app to see why.',
  };
};

const problemLine = (count) => {
  if (!countOf(count)) return null;
  return count === 1 ? '1 check found a problem.' : `${formatCount(count)} checks found a problem.`;
};

// What a screen reader says for the Checks tab.
const checksTabLabel = (count) => {
  if (!countOf(count)) return 'Checks';
  return count === 1 ? 'Checks, 1 problem' : `Checks, ${formatCount(count)} problems`;
};

module.exports = {
  APP_NAMES,
  appName,
  originsSentence,
  dataCopy,
  syncsLead,
  runCopy,
  checksFooter,
  problemLine,
  checksTabLabel,
  stallAlertCopy,
};
