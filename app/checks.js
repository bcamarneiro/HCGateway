// The checks the screen shows: does the connection work end to end?
//
// Pure module: no React Native imports, so it runs under plain Node
// (`node --test app/checks.test.js`). `runChecks` gathers the facts through
// functions App.js hands in (the HTTP call, Health Connect, the foreground
// service); `buildChecks` turns the facts into the rows on the screen.

const { recordInstantMs } = require('./syncPages');
const { newestWithTrigger } = require('./syncHistory');
const { formatClock, formatCount, formatDayTime, formatInterval, humanizeType, joinWords, relativeTime } = require('./ui/format');

const CHECK_IDS = ['server', 'signin', 'healthConnect', 'permissions', 'schedule', 'notifications', 'latest'];
const CHECK_INTERVAL_MS = 10 * 60 * 1000; // coming back to the app checks again after this long
const LATEST_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_LATEST_READS = 3; // Health Connect has a read quota
const LATE_AFTER_INTERVALS = 3;

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

// "https://health.example.org/base" → "health.example.org".
const hostOf = (apiBase) => {
  const text = typeof apiBase === 'string' ? apiBase.trim() : '';
  const host = text.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#]/)[0].replace(/^.*@/, '');
  return host || 'The server';
};

// The server keeps each record type in a collection named after it, with the
// first letter in lower case: "HeartRate" → "heartRate".
const collectionOf = (recordType) => recordType.charAt(0).toLowerCase() + recordType.slice(1);

const fetchUrl = (apiBase, collection) => `${apiBase}/api/v2/fetch/${collection}`;

// The types whose newest record is looked up on the server: up to `limit`
// types of the last summary that sent something, newest record first.
const latestCandidates = (summary, limit = MAX_LATEST_READS) => {
  const results = summary && Array.isArray(summary.results) ? summary.results : [];
  return results
    .filter((result) => result && result.sent > 0 && isNumber(result.newestMs))
    .map((result, index) => ({ result, index }))
    .sort((a, b) => b.result.newestMs - a.result.newestMs || a.index - b.index)
    .slice(0, limit)
    .map(({ result }) => result.recordType);
};

// Whether coming back to the app should run the checks again.
const checksDue = (lastRunMs, nowMs) => !isNumber(lastRunMs) || nowMs - lastRunMs > CHECK_INTERVAL_MS;

// Gathers the facts, one after the other, and resolves to them. Never throws:
// a fact that cannot be had is recorded as unknown. `onFact(facts)` is called
// after each one with everything gathered so far.
//
//   post(url, body)          resolves to { status, data }; rejects like axios
//   refreshToken()           asks the server for a new token
//   getSdkStatus()           resolves to 'available', 'update' or 'missing'
//   getGrantedPermissions()  resolves to [{ accessType, recordType }]
//   serviceRunning()         whether the foreground service runs
//   nextSyncMs()             when the sync task runs next, if known
//   notificationStatus()     resolves to 'granted' or anything else
//   readRecords(type, opts)  Health Connect's read
//   isSyncing()              whether a sync runs right now
//   now()                    the clock
const runChecks = async ({
  apiBase,
  recordTypes,
  summary,
  history,
  post,
  refreshToken,
  getSdkStatus,
  getGrantedPermissions,
  serviceRunning,
  nextSyncMs,
  notificationStatus,
  readRecords,
  isSyncing = () => false,
  now = Date.now,
  onFact = () => {},
}) => {
  const facts = {};
  const set = (id, fact) => {
    facts[id] = fact;
    onFact({ ...facts });
  };
  const quietly = async (job, fallback) => {
    try { return await job(); } catch { return fallback; }
  };
  // The HTTP status of the answer (null when none came) and its body.
  const ask = async (collection, id) => {
    try {
      const response = await post(fetchUrl(apiBase, collection), { queries: { _id: id } });
      return { status: response.status, data: response.data };
    } catch (err) {
      const status = err && err.response && err.response.status;
      return { status: isNumber(status) ? status : null };
    }
  };
  const refused = (status) => status === 401 || status === 403;

  // 1. Server and sign-in, in one request: a query that matches nothing.
  const host = hostOf(apiBase);
  const askedAt = now();
  let answer = await ask('steps', 'connection-check');
  const ms = Math.max(0, Math.round(now() - askedAt));
  if (answer.status === null) {
    set('server', { answered: false, host });
    set('signin', 'unknown');
  } else {
    set('server', { answered: true, host, ms });
    if (refused(answer.status)) {
      // The token may simply have run out: renew it once and ask once more.
      await quietly(refreshToken);
      answer = await ask('steps', 'connection-check');
    }
    if (answer.status === 200) set('signin', 'ok');
    else set('signin', refused(answer.status) ? 'refused' : 'unclear');
  }

  // 2. Health Connect.
  const sdk = await quietly(getSdkStatus, 'unknown');
  set('healthConnect', ['available', 'update', 'missing'].includes(sdk) ? sdk : 'unknown');

  // 3. Permissions: which of the app's record types may be read.
  if (facts.healthConnect !== 'available') {
    set('permissions', 'skipped');
  } else {
    const granted = await quietly(getGrantedPermissions, null);
    if (!Array.isArray(granted)) {
      set('permissions', 'unknown');
    } else {
      const readable = new Set(granted.filter((p) => p && p.accessType === 'read').map((p) => p.recordType));
      set('permissions', { total: recordTypes.length, missing: recordTypes.filter((type) => !readable.has(type)) });
    }
  }

  // 4. Scheduled syncs.
  const lastScheduled = newestWithTrigger(history, 'scheduled');
  set('schedule', {
    serviceRunning: !!(await quietly(serviceRunning, false)),
    nextMs: await quietly(nextSyncMs, null),
    lastScheduledMs: lastScheduled ? lastScheduled.startedAt : null,
  });

  // 5. Notifications.
  const status = await quietly(notificationStatus, 'unknown');
  set('notifications', status === 'granted' ? 'granted' : status === 'unknown' ? 'unknown' : 'off');

  // 6. Latest record is home: the newest record of a type the last sync sent,
  // looked up on the server by its id.
  const latest = async () => {
    if (isSyncing()) return { state: 'syncing' };
    if (!facts.server.answered) return { state: 'skipped', because: 'server' };
    if (facts.signin !== 'ok') return { state: 'skipped', because: 'signin' };
    if (facts.healthConnect !== 'available') return { state: 'skipped', because: 'healthConnect' };
    // Only what the last sync could have sent: a record written after it is
    // not late, it is waiting for the next sync.
    const endMs = (summary && (summary.to || summary.finishedAt)) || now();
    const timeRangeFilter = {
      operator: 'between',
      startTime: new Date(endMs - LATEST_WINDOW_MS).toISOString(),
      endTime: new Date(endMs).toISOString(),
    };
    let failedReads = 0;
    for (const recordType of latestCandidates(summary, MAX_LATEST_READS)) {
      let record;
      try {
        const page = await readRecords(recordType, { timeRangeFilter, ascendingOrder: false, pageSize: 1 });
        record = page && page.records && page.records[0];
      } catch {
        failedReads += 1;
        continue;
      }
      const id = record && record.metadata && record.metadata.id;
      if (!id) continue;
      const found = await ask(collectionOf(recordType), id);
      if (found.status !== 200 || !Array.isArray(found.data)) return { state: 'unknown' };
      return { state: found.data.length ? 'ok' : 'missing', recordType, atMs: recordInstantMs(record) };
    }
    return { state: failedReads ? 'unknown' : 'none' };
  };
  set('latest', await quietly(latest, { state: 'unknown' }));

  return facts;
};

const NOT_CHECKED = 'This could not be checked.';

// One row per check, in order: { id, state, title, detail }, with `state` one
// of 'ok', 'problem', 'waiting', 'running'. A fact that is not there yet is
// 'running' while the checks run and 'waiting' otherwise.
const buildChecks = ({ facts = {}, running = false, nowMs, intervalMs } = {}) => {
  const known = facts || {};
  const row = (id, title, build) => {
    if (known[id] === undefined || known[id] === null) {
      return { id, state: running ? 'running' : 'waiting', title, detail: running ? 'Checking…' : 'Not checked yet.' };
    }
    return { id, title, ...build(known[id]) };
  };
  const ok = (title, detail) => ({ state: 'ok', title, detail });
  const problem = (title, detail) => ({ state: 'problem', title, detail });
  const waiting = (detail) => ({ state: 'waiting', detail });

  return [
    row('server', 'Server', (server) => (server.answered
      ? ok('Server answers', `${server.host} answered in ${formatCount(server.ms)} ms.`)
      : problem('Server does not answer', `${server.host} gave no answer. Check the address in Settings and that the phone is online.`))),

    row('signin', 'Sign-in', (signin) => {
      if (signin === 'ok') return ok('Signed in', 'The server accepts this phone.');
      if (signin === 'refused') return problem('Not signed in', 'The server refused the saved sign-in. Log out and log in again.');
      if (signin === 'unknown') return waiting('Not checked, because the server did not answer.');
      return waiting('Not checked, because the server answered with an error.');
    }),

    row('healthConnect', 'Health Connect', (sdk) => {
      if (sdk === 'available') return ok('Health Connect is available', 'The app can ask it for your records.');
      if (sdk === 'update') return problem('Health Connect needs an update', 'Update Health Connect in the Play Store, then open the app again.');
      if (sdk === 'missing') return problem('Health Connect is not installed', 'Install Health Connect from the Play Store, then open the app again.');
      return waiting(NOT_CHECKED);
    }),

    row('permissions', 'Permissions', (permissions) => {
      if (permissions === 'skipped') return waiting('Not checked, because Health Connect is not available.');
      if (!permissions || !Array.isArray(permissions.missing)) return waiting(NOT_CHECKED);
      const { total, missing } = permissions;
      if (!missing.length) return { state: 'ok', detail: `All ${formatCount(total)} record types are allowed.` };
      return {
        state: 'problem',
        detail: `${formatCount(total - missing.length)} of ${formatCount(total)} record types are allowed. Not allowed: ${joinWords(missing.map(humanizeType))}.`,
      };
    }),

    row('schedule', 'Scheduled syncs', (schedule) => {
      if (!schedule.serviceRunning) {
        return { state: 'problem', detail: 'The sync service is not running. Open the app again to start it.' };
      }
      const interval = formatInterval(intervalMs);
      if (interval && isNumber(schedule.lastScheduledMs) && nowMs - schedule.lastScheduledMs > LATE_AFTER_INTERVALS * intervalMs) {
        return {
          state: 'problem',
          detail: `The last scheduled sync was ${relativeTime(schedule.lastScheduledMs, nowMs)}. It should run every ${interval}.`,
        };
      }
      const next = isNumber(schedule.nextMs) && schedule.nextMs > nowMs ? ` Next sync around ${formatClock(schedule.nextMs)}.` : '';
      return { state: 'ok', detail: `The sync service is running.${next}` };
    }),

    row('notifications', 'Notifications', (notifications) => {
      if (notifications === 'granted') return { state: 'ok', detail: 'Allowed.' };
      if (notifications === 'off') return { state: 'problem', detail: 'Notifications are off, so the app cannot tell you when syncing stops.' };
      return waiting(NOT_CHECKED);
    }),

    row('latest', 'Latest record', (latest) => {
      const what = `${humanizeType(latest.recordType)} from ${formatDayTime(latest.atMs, nowMs, { inSentence: true }) || 'the last sync'}`;
      if (latest.state === 'ok') return ok('Latest record is home', `${what} is on the server.`);
      if (latest.state === 'missing') return problem('Latest record is not home yet', `${what} is not on the server. Sync now.`);
      if (latest.state === 'syncing') return waiting('Checked when the sync ends.');
      if (latest.state === 'none') return waiting('Nothing to compare yet.');
      if (latest.state === 'skipped' && latest.because === 'server') return waiting('Not checked, because the server did not answer.');
      if (latest.state === 'skipped' && latest.because === 'signin') return waiting('Not checked, because the phone is not signed in.');
      if (latest.state === 'skipped') return waiting('Not checked, because Health Connect is not available.');
      return waiting(NOT_CHECKED);
    }),
  ];
};

// How many of the rows are a problem.
const problemCount = (checks) => (Array.isArray(checks) ? checks : []).filter((check) => check && check.state === 'problem').length;

module.exports = {
  CHECK_IDS,
  CHECK_INTERVAL_MS,
  MAX_LATEST_READS,
  hostOf,
  collectionOf,
  fetchUrl,
  latestCandidates,
  checksDue,
  runChecks,
  buildChecks,
  problemCount,
};
