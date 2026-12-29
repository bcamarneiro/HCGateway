// Run with: node --test app/checks.test.js
// Everything here is fake: no server, no Health Connect.
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_LATEST_READS,
  hostOf,
  collectionOf,
  fetchUrl,
  latestCandidates,
  checksDue,
  runChecks,
  buildChecks,
  problemCount,
} = require('./checks');
const { failedEntry } = require('./syncHistory');

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const NOW = at(2026, 12, 29, 11, 30);
const API = 'https://health.example.org';
const TYPES = ['Steps', 'HeartRate', 'Weight', 'SleepSession'];

const result = (recordType, sent, newestMs) => ({ recordType, read: sent, sent, skipped: 0, reason: null, notAllowed: false, newestMs, origins: {} });
const SUMMARY = {
  startedAt: NOW - HOUR, finishedAt: NOW - HOUR + 5000, trigger: 'scheduled', from: NOW - HOUR - 29 * DAY, to: NOW - HOUR,
  read: 60, sent: 60, reads: 4, failedReads: 0,
  results: [result('Steps', 40, NOW - 2 * HOUR), result('HeartRate', 15, NOW - 90 * MINUTE), result('Weight', 5, NOW - 3 * DAY), result('SleepSession', 0, null)],
};

const httpError = (status) => Object.assign(new Error(`Request failed with status code ${status}`), { request: {}, response: { status } });
const noAnswer = () => Object.assign(new Error('Network Error'), { request: {} });

// A fake world where everything works. `server` maps a collection to the ids
// it holds; tests replace single parts.
const world = (over = {}) => {
  const calls = { post: [], read: [], refresh: 0 };
  const server = over.server || { heartRate: ['hr-9'], steps: ['st-9'], weight: ['w-9'] };
  const deps = {
    apiBase: API,
    recordTypes: TYPES,
    summary: SUMMARY,
    history: [],
    post: async (url, body) => {
      calls.post.push({ url, body });
      const collection = url.split('/').pop();
      return { status: 200, data: (server[collection] || []).filter((id) => id === body.queries._id).map((id) => ({ _id: id })) };
    },
    refreshToken: async () => { calls.refresh += 1; return 'ok'; },
    getSdkStatus: async () => 'available',
    getGrantedPermissions: async () => TYPES.flatMap((recordType) => [{ accessType: 'read', recordType }, { accessType: 'write', recordType }]),
    serviceRunning: () => true,
    nextSyncMs: () => NOW + HOUR,
    notificationStatus: async () => 'granted',
    readRecords: async (type, options) => {
      calls.read.push({ type, options });
      const ids = { Steps: 'st-9', HeartRate: 'hr-9', Weight: 'w-9' };
      return { records: [{ time: new Date(NOW - 90 * MINUTE).toISOString(), metadata: { id: ids[type] } }] };
    },
    now: () => NOW,
    ...over,
  };
  delete deps.server;
  return { deps, calls };
};

test('hostOf, collectionOf and fetchUrl', () => {
  assert.equal(hostOf('https://health.example.org'), 'health.example.org');
  assert.equal(hostOf('http://health.example.org:8443/base/path?x=1'), 'health.example.org:8443');
  assert.equal(hostOf('health.example.org/'), 'health.example.org');
  assert.equal(hostOf(''), 'The server');
  assert.equal(hostOf(undefined), 'The server');
  assert.equal(collectionOf('HeartRate'), 'heartRate');
  assert.equal(collectionOf('Vo2Max'), 'vo2Max');
  assert.equal(fetchUrl(API, 'steps'), 'https://health.example.org/api/v2/fetch/steps');
});

test('latestCandidates: up to three types that sent something, newest record first', () => {
  assert.deepEqual(latestCandidates(SUMMARY), ['HeartRate', 'Steps', 'Weight']);
  assert.deepEqual(latestCandidates(SUMMARY, 2), ['HeartRate', 'Steps']);
  const many = { results: [1, 2, 3, 4, 5].map((k) => result(`Type${k}`, 1, NOW - k * HOUR)) };
  assert.deepEqual(latestCandidates(many), ['Type1', 'Type2', 'Type3']);
  assert.deepEqual(latestCandidates(null), []);
  // A summary of the older build knows no instants, so it has nothing to compare.
  assert.deepEqual(latestCandidates({ results: [{ recordType: 'Steps', sent: 10, newestMs: null }] }), []);
});

test('checksDue: never run, or more than ten minutes ago', () => {
  assert.equal(checksDue(null, NOW), true);
  assert.equal(checksDue(NOW - 9 * MINUTE, NOW), false);
  assert.equal(checksDue(NOW - 10 * MINUTE, NOW), false);
  assert.equal(checksDue(NOW - 10 * MINUTE - 1, NOW), true);
});

test('when everything works, every fact is good and the newest record is found', async () => {
  let clock = NOW;
  const { deps, calls } = world({ now: () => clock });
  const post = deps.post;
  deps.post = async (...args) => { clock += 184; return post(...args); };
  const seen = [];
  const facts = await runChecks({ ...deps, onFact: (f) => seen.push(Object.keys(f).length) });

  assert.deepEqual(facts.server, { answered: true, host: 'health.example.org', ms: 184 });
  assert.equal(facts.signin, 'ok');
  assert.equal(facts.healthConnect, 'available');
  assert.deepEqual(facts.permissions, { total: 4, missing: [] });
  assert.deepEqual(facts.schedule, { serviceRunning: true, nextMs: NOW + HOUR, lastScheduledMs: null });
  assert.equal(facts.notifications, 'granted');
  assert.deepEqual(facts.latest, { state: 'ok', recordType: 'HeartRate', atMs: NOW - 90 * MINUTE });
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 6, 7]);

  // One request for the server and the sign-in, with a query that matches nothing.
  assert.deepEqual(calls.post[0], { url: `${API}/api/v2/fetch/steps`, body: { queries: { _id: 'connection-check' } } });
  assert.deepEqual(calls.post[1], { url: `${API}/api/v2/fetch/heartRate`, body: { queries: { _id: 'hr-9' } } });
  assert.equal(calls.post.length, 2);
  assert.equal(calls.refresh, 0);
});

test('the newest record is read alone, newest first, up to the end of the last sync', async () => {
  const { deps, calls } = world();
  await runChecks(deps);
  assert.equal(calls.read.length, 1);
  assert.equal(calls.read[0].type, 'HeartRate');
  assert.deepEqual(calls.read[0].options, {
    timeRangeFilter: { operator: 'between', startTime: new Date(SUMMARY.to - 30 * DAY).toISOString(), endTime: new Date(SUMMARY.to).toISOString() },
    ascendingOrder: false,
    pageSize: 1,
  });
});

test('no response: the server is a problem and nothing behind it is asked', async () => {
  const { deps, calls } = world({ post: async () => { throw noAnswer(); } });
  const facts = await runChecks(deps);
  assert.deepEqual(facts.server, { answered: false, host: 'health.example.org' });
  assert.equal(facts.signin, 'unknown');
  assert.deepEqual(facts.latest, { state: 'skipped', because: 'server' });
  assert.equal(calls.refresh, 0);
  assert.equal(calls.read.length, 0);
});

test('a 403 renews the token once and asks once more', async () => {
  const statuses = [403, 200];
  const { deps, calls } = world();
  const post = deps.post;
  let asked = 0;
  deps.post = async (url, body) => {
    if (body.queries._id !== 'connection-check') return post(url, body);
    asked += 1;
    const status = statuses.shift();
    if (status !== 200) throw httpError(status);
    return { status, data: [] };
  };
  const facts = await runChecks(deps);
  assert.equal(asked, 2);
  assert.equal(calls.refresh, 1);
  assert.equal(facts.server.answered, true);
  assert.equal(facts.signin, 'ok');
});

test('a 401 that stays a 401 is a refused sign-in, after one renewal and no more', async () => {
  let asked = 0;
  const { deps, calls } = world({ post: async () => { asked += 1; throw httpError(401); } });
  const facts = await runChecks(deps);
  assert.equal(asked, 2);
  assert.equal(calls.refresh, 1);
  assert.equal(facts.server.answered, true);
  assert.equal(facts.signin, 'refused');
  assert.deepEqual(facts.latest, { state: 'skipped', because: 'signin' });
  assert.equal(calls.read.length, 0);
});

test('a renewal that throws does not stop the checks', async () => {
  const { deps } = world({ post: async () => { throw httpError(403); }, refreshToken: async () => { throw new Error('boom'); } });
  const facts = await runChecks(deps);
  assert.equal(facts.signin, 'refused');
  assert.equal(facts.notifications, 'granted');
});

test('any other HTTP status means the server answers, and says nothing about the sign-in', async () => {
  const { deps, calls } = world({ post: async () => { throw httpError(500); } });
  const facts = await runChecks(deps);
  assert.equal(facts.server.answered, true);
  assert.equal(facts.signin, 'unclear');
  assert.equal(calls.refresh, 0);
});

test('Health Connect that needs an update skips the permissions and the record', async () => {
  let asked = 0;
  const { deps, calls } = world({ getSdkStatus: async () => 'update', getGrantedPermissions: async () => { asked += 1; return []; } });
  const facts = await runChecks(deps);
  assert.equal(facts.healthConnect, 'update');
  assert.equal(facts.permissions, 'skipped');
  assert.deepEqual(facts.latest, { state: 'skipped', because: 'healthConnect' });
  assert.equal(asked, 0);
  assert.equal(calls.read.length, 0);
});

test('permissions: only read permissions of the app\'s own types count', async () => {
  const { deps } = world({ getGrantedPermissions: async () => [
    { accessType: 'read', recordType: 'Steps' },
    { accessType: 'write', recordType: 'HeartRate' },
    { accessType: 'read', recordType: 'SomethingElse' },
    { accessType: 'read', recordType: 'Weight' },
  ] });
  const facts = await runChecks(deps);
  assert.deepEqual(facts.permissions, { total: 4, missing: ['HeartRate', 'SleepSession'] });
});

test('facts that throw are unknown, and the rest still gets checked', async () => {
  const boom = async () => { throw new Error('boom'); };
  const { deps } = world({ getSdkStatus: boom, notificationStatus: boom, serviceRunning: () => { throw new Error('boom'); } });
  const facts = await runChecks(deps);
  assert.equal(facts.healthConnect, 'unknown');
  assert.equal(facts.permissions, 'skipped');
  assert.equal(facts.notifications, 'unknown');
  assert.equal(facts.schedule.serviceRunning, false);
  assert.equal(facts.signin, 'ok');
});

test('schedule: the newest scheduled run comes from the history', async () => {
  const history = [
    failedEntry({ startedAt: NOW - HOUR, trigger: 'manual', failure: 'network' }),
    failedEntry({ startedAt: NOW - 5 * HOUR, trigger: 'scheduled', failure: 'network' }),
  ];
  const { deps } = world({ history, serviceRunning: () => false, nextSyncMs: () => undefined });
  const facts = await runChecks(deps);
  assert.deepEqual(facts.schedule, { serviceRunning: false, nextMs: undefined, lastScheduledMs: NOW - 5 * HOUR });
});

test('while a sync runs the newest record is not looked up', async () => {
  const { deps, calls } = world({ isSyncing: () => true });
  const facts = await runChecks(deps);
  assert.deepEqual(facts.latest, { state: 'syncing' });
  assert.equal(calls.read.length, 0);
  assert.equal(calls.post.length, 1);
});

test('a record the server does not have is "missing"', async () => {
  const { deps } = world({ server: { steps: ['st-9'] } });
  const facts = await runChecks(deps);
  assert.deepEqual(facts.latest, { state: 'missing', recordType: 'HeartRate', atMs: NOW - 90 * MINUTE });
});

test('a read that fails moves on to the next candidate', async () => {
  const { deps, calls } = world();
  const read = deps.readRecords;
  deps.readRecords = async (type, options) => {
    if (type === 'HeartRate') { calls.read.push({ type, options }); throw new Error('ARGUMENT_VALIDATION_ERROR'); }
    return read(type, options);
  };
  const facts = await runChecks(deps);
  assert.deepEqual(calls.read.map((c) => c.type), ['HeartRate', 'Steps']);
  assert.equal(facts.latest.state, 'ok');
  assert.equal(facts.latest.recordType, 'Steps');
});

test('never more than three reads, however many types sent something', async () => {
  const summary = { ...SUMMARY, results: [1, 2, 3, 4, 5, 6].map((k) => result(`Type${k}`, 1, NOW - k * HOUR)) };
  let reads = 0;
  const { deps } = world({ summary, readRecords: async () => { reads += 1; throw new Error('quota'); } });
  const facts = await runChecks(deps);
  assert.equal(MAX_LATEST_READS, 3);
  assert.equal(reads, 3);
  assert.deepEqual(facts.latest, { state: 'unknown' });
});

test('no candidates, or candidates with no record left, is "none"', async () => {
  const empty = world({ summary: null });
  assert.deepEqual((await runChecks(empty.deps)).latest, { state: 'none' });
  assert.equal(empty.calls.read.length, 0);
  const gone = world({ readRecords: async () => ({ records: [] }) });
  assert.deepEqual((await runChecks(gone.deps)).latest, { state: 'none' });
});

test('a server that fails on the lookup leaves the record unknown, not missing', async () => {
  const { deps } = world();
  const post = deps.post;
  deps.post = async (url, body) => {
    if (body.queries._id === 'connection-check') return post(url, body);
    throw httpError(500);
  };
  assert.deepEqual((await runChecks(deps)).latest, { state: 'unknown' });
});

// The rows.

const GOOD = {
  server: { answered: true, host: 'health.example.org', ms: 184 },
  signin: 'ok',
  healthConnect: 'available',
  permissions: { total: 35, missing: [] },
  schedule: { serviceRunning: true, nextMs: at(2026, 12, 29, 13, 1), lastScheduledMs: NOW - 30 * MINUTE },
  notifications: 'granted',
  latest: { state: 'ok', recordType: 'HeartRate', atMs: at(2026, 12, 29, 10, 58) },
};
const rows = (facts, options = {}) => buildChecks({ facts, nowMs: NOW, intervalMs: 2 * HOUR, ...options });
const rowOf = (facts, id, options) => rows(facts, options).find((check) => check.id === id);

test('buildChecks: all good, in order, with the words of each row', () => {
  assert.deepEqual(rows(GOOD), [
    { id: 'server', title: 'Server answers', state: 'ok', detail: 'health.example.org answered in 184 ms.' },
    { id: 'signin', title: 'Signed in', state: 'ok', detail: 'The server accepts this phone.' },
    { id: 'healthConnect', title: 'Health Connect is available', state: 'ok', detail: 'The app can ask it for your records.' },
    { id: 'permissions', title: 'Permissions', state: 'ok', detail: 'All 35 record types are allowed.' },
    { id: 'schedule', title: 'Scheduled syncs', state: 'ok', detail: 'The sync service is running. Next sync around 13:01.' },
    { id: 'notifications', title: 'Notifications', state: 'ok', detail: 'Allowed.' },
    { id: 'latest', title: 'Latest record is home', state: 'ok', detail: 'Heart rate from today at 10:58 is on the server.' },
  ]);
  assert.equal(problemCount(rows(GOOD)), 0);
});

test('buildChecks: the server does not answer', () => {
  const facts = { ...GOOD, server: { answered: false, host: 'health.example.org' }, signin: 'unknown', latest: { state: 'skipped', because: 'server' } };
  assert.deepEqual(rowOf(facts, 'server'), {
    id: 'server', title: 'Server does not answer', state: 'problem',
    detail: 'health.example.org gave no answer. Check the address in Settings and that the phone is online.',
  });
  assert.deepEqual(rowOf(facts, 'signin'), { id: 'signin', title: 'Sign-in', state: 'waiting', detail: 'Not checked, because the server did not answer.' });
  assert.deepEqual(rowOf(facts, 'latest'), { id: 'latest', title: 'Latest record', state: 'waiting', detail: 'Not checked, because the server did not answer.' });
  assert.equal(problemCount(rows(facts)), 1);
});

test('buildChecks: a slow answer is written with its thousands separator', () => {
  assert.equal(rowOf({ ...GOOD, server: { ...GOOD.server, ms: 12840 } }, 'server').detail, 'health.example.org answered in 12,840 ms.');
});

test('buildChecks: a refused sign-in', () => {
  assert.deepEqual(rowOf({ ...GOOD, signin: 'refused' }, 'signin'), {
    id: 'signin', title: 'Not signed in', state: 'problem', detail: 'The server refused the saved sign-in. Log out and log in again.',
  });
  assert.equal(rowOf({ ...GOOD, signin: 'unclear' }, 'signin').state, 'waiting');
});

test('buildChecks: Health Connect problems', () => {
  assert.equal(rowOf({ ...GOOD, healthConnect: 'update' }, 'healthConnect').title, 'Health Connect needs an update');
  assert.equal(rowOf({ ...GOOD, healthConnect: 'update' }, 'healthConnect').state, 'problem');
  assert.equal(rowOf({ ...GOOD, healthConnect: 'missing' }, 'healthConnect').title, 'Health Connect is not installed');
  assert.equal(rowOf({ ...GOOD, healthConnect: 'unknown' }, 'healthConnect').state, 'waiting');
  assert.equal(rowOf({ ...GOOD, permissions: 'skipped' }, 'permissions').state, 'waiting');
});

test('buildChecks: missing permissions are counted and named', () => {
  const facts = { ...GOOD, permissions: { total: 35, missing: ['HeartRateVariabilityRmssd', 'BasalBodyTemperature', 'Vo2Max'] } };
  assert.deepEqual(rowOf(facts, 'permissions'), {
    id: 'permissions', title: 'Permissions', state: 'problem',
    detail: '32 of 35 record types are allowed. Not allowed: Heart rate variability, Basal body temperature and VO2 max.',
  });
});

test('buildChecks: the sync service is not running', () => {
  assert.deepEqual(rowOf({ ...GOOD, schedule: { ...GOOD.schedule, serviceRunning: false } }, 'schedule'), {
    id: 'schedule', title: 'Scheduled syncs', state: 'problem', detail: 'The sync service is not running. Open the app again to start it.',
  });
});

test('buildChecks: the newest scheduled run is older than three intervals', () => {
  const late = { ...GOOD, schedule: { ...GOOD.schedule, lastScheduledMs: NOW - 7 * HOUR } };
  assert.deepEqual(rowOf(late, 'schedule'), {
    id: 'schedule', title: 'Scheduled syncs', state: 'problem', detail: 'The last scheduled sync was 7 hours ago. It should run every 2 hours.',
  });
  const justInTime = { ...GOOD, schedule: { ...GOOD.schedule, lastScheduledMs: NOW - 6 * HOUR } };
  assert.equal(rowOf(justInTime, 'schedule').state, 'ok');
  // No scheduled run recorded yet is not a problem.
  assert.equal(rowOf({ ...GOOD, schedule: { ...GOOD.schedule, lastScheduledMs: null } }, 'schedule').state, 'ok');
});

test('buildChecks: an unknown or past next run leaves that sentence out', () => {
  assert.equal(rowOf({ ...GOOD, schedule: { ...GOOD.schedule, nextMs: null } }, 'schedule').detail, 'The sync service is running.');
  assert.equal(rowOf({ ...GOOD, schedule: { ...GOOD.schedule, nextMs: NOW - 1000 } }, 'schedule').detail, 'The sync service is running.');
});

test('buildChecks: notifications off', () => {
  assert.deepEqual(rowOf({ ...GOOD, notifications: 'off' }, 'notifications'), {
    id: 'notifications', title: 'Notifications', state: 'problem',
    detail: 'Notifications are off, so the app cannot tell you when syncing stops.',
  });
});

test('buildChecks: the newest record is not home, and the ways of waiting', () => {
  const missing = { ...GOOD, latest: { state: 'missing', recordType: 'SleepSession', atMs: at(2026, 12, 28, 23, 10) } };
  assert.deepEqual(rowOf(missing, 'latest'), {
    id: 'latest', title: 'Latest record is not home yet', state: 'problem',
    detail: 'Sleep session from yesterday at 23:10 is not on the server. Sync now.',
  });
  assert.equal(rowOf({ ...GOOD, latest: { state: 'syncing' } }, 'latest').detail, 'Checked when the sync ends.');
  assert.equal(rowOf({ ...GOOD, latest: { state: 'none' } }, 'latest').detail, 'Nothing to compare yet.');
  assert.equal(rowOf({ ...GOOD, latest: { state: 'unknown' } }, 'latest').detail, 'This could not be checked.');
  for (const state of ['syncing', 'none', 'unknown']) assert.equal(rowOf({ ...GOOD, latest: { state } }, 'latest').state, 'waiting');
});

test('buildChecks: a fact that is not there yet is running during a run and waiting otherwise', () => {
  const some = { server: GOOD.server, signin: 'ok' };
  const during = rows(some, { running: true });
  assert.deepEqual(during.map((check) => check.state), ['ok', 'ok', 'running', 'running', 'running', 'running', 'running']);
  assert.equal(during[2].detail, 'Checking…');
  assert.equal(during[2].title, 'Health Connect');
  const before = rows({});
  assert.deepEqual(before.map((check) => check.state), Array(7).fill('waiting'));
  assert.equal(before[0].detail, 'Not checked yet.');
  assert.equal(buildChecks().length, 7);
});

test('every row has words for its state, whatever the state', () => {
  const all = [GOOD, {}, { ...GOOD, server: { answered: false, host: 'x' }, signin: 'refused', healthConnect: 'missing', notifications: 'off' }];
  for (const facts of all) {
    for (const check of rows(facts)) {
      assert.ok(check.title && check.detail, `${check.id} has a title and a detail`);
      assert.ok(['ok', 'problem', 'waiting', 'running'].includes(check.state));
    }
  }
});
