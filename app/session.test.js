const test = require('node:test');
const assert = require('node:assert');
const { refreshFailureEndsSession, oneAtATime, checkSession } = require('./session');

test('a network error keeps the session', () => {
  const err = new Error('Network Error');
  assert.strictEqual(refreshFailureEndsSession(err), false);
});

test('a timeout keeps the session', () => {
  const err = Object.assign(new Error('timeout of 0ms exceeded'), { code: 'ECONNABORTED' });
  assert.strictEqual(refreshFailureEndsSession(err), false);
});

test('a server error keeps the session', () => {
  const err = Object.assign(new Error('Request failed with status code 502'), { response: { status: 502 } });
  assert.strictEqual(refreshFailureEndsSession(err), false);
});

test('the server refusing the refresh token ends the session', () => {
  const err = Object.assign(new Error('Request failed with status code 403'), { response: { status: 403 } });
  assert.strictEqual(refreshFailureEndsSession(err), true);
});

test('a malformed refresh request ends the session', () => {
  const err = Object.assign(new Error('Request failed with status code 400'), { response: { status: 400 } });
  assert.strictEqual(refreshFailureEndsSession(err), true);
});

test('no error object keeps the session', () => {
  assert.strictEqual(refreshFailureEndsSession(undefined), false);
});

// A promise whose end the test decides.
const deferred = () => {
  let resolve; let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const tick = () => new Promise((resolve) => setImmediate(resolve));

test('oneAtATime: two concurrent calls make one request and get the same result', async () => {
  const gate = deferred();
  let requests = 0;
  const renew = oneAtATime(() => { requests += 1; return gate.promise; });
  assert.strictEqual(renew.pending(), null);
  const first = renew();
  const second = renew();
  assert.strictEqual(first, second);
  assert.strictEqual(renew.pending(), first);
  gate.resolve('ok');
  assert.deepStrictEqual(await Promise.all([first, second]), ['ok', 'ok']);
  assert.strictEqual(requests, 1);
});

test('oneAtATime: a later call makes a new request', async () => {
  let requests = 0;
  const renew = oneAtATime(async () => { requests += 1; return `ok ${requests}`; });
  assert.strictEqual(await renew(), 'ok 1');
  assert.strictEqual(renew.pending(), null);
  assert.strictEqual(await renew(), 'ok 2');
  assert.strictEqual(requests, 2);
});

test('oneAtATime: a renewal that failed does not stick', async () => {
  let requests = 0;
  const renew = oneAtATime(async () => {
    requests += 1;
    if (requests === 1) throw new Error('Network Error');
    return 'ok';
  });
  await assert.rejects(renew(), /Network Error/);
  assert.strictEqual(renew.pending(), null);
  assert.strictEqual(await renew(), 'ok');
  assert.strictEqual(requests, 2);
});

test('oneAtATime: a renewal that throws at once is a rejection, and does not stick either', async () => {
  let requests = 0;
  const renew = oneAtATime(() => {
    requests += 1;
    if (requests === 1) throw new Error('broken');
    return 'ok';
  });
  await assert.rejects(renew(), /broken/);
  assert.strictEqual(await renew(), 'ok');
});

// A stand-in for the app: a token, a renewal that replaces it, and the
// requests that went out.
const fakeApp = () => {
  const app = { token: 'token-1', renewals: 0, sent: [], gate: null };
  app.renew = oneAtATime(async () => {
    app.renewals += 1;
    if (app.gate) await app.gate.promise;
    app.token = `token-${app.renewals + 1}`;
    return 'ok';
  });
  app.session = checkSession({
    getToken: () => app.token,
    renew: app.renew,
    pendingRenewal: app.renew.pending,
    send: async (url, body, token) => { app.sent.push({ url, body, token }); return { status: 200, data: [] }; },
  });
  return app;
};

test('checkSession: refused with a token that has since been replaced, no renewal', async () => {
  const app = fakeApp();
  await app.session.post('https://example.org/api/v2/fetch/steps', {});
  assert.strictEqual(app.sent[0].token, 'token-1');
  // The scheduled renewal replaces the token while the answer is on its way.
  await app.renew();
  assert.strictEqual(app.renewals, 1);
  assert.strictEqual(await app.session.refreshToken(), 'replaced');
  assert.strictEqual(app.renewals, 1);
  // Asking again goes out with the new token.
  await app.session.post('https://example.org/api/v2/fetch/steps', {});
  assert.strictEqual(app.sent[1].token, 'token-2');
});

test('checkSession: refused with the current token, exactly one renewal', async () => {
  const app = fakeApp();
  await app.session.post('https://example.org/api/v2/fetch/steps', {});
  assert.strictEqual(await app.session.refreshToken(), 'ok');
  assert.strictEqual(app.renewals, 1);
  await app.session.post('https://example.org/api/v2/fetch/steps', {});
  assert.strictEqual(app.sent[1].token, 'token-2');
});

test('checkSession: refused while a renewal is under way, it waits and does not renew again', async () => {
  const app = fakeApp();
  await app.session.post('https://example.org/api/v2/fetch/steps', {});
  app.gate = deferred();
  const scheduled = app.renew();
  const asked = app.session.refreshToken();
  await tick();
  assert.strictEqual(app.renewals, 1);
  app.gate.resolve();
  assert.strictEqual(await asked, 'replaced');
  await scheduled;
  assert.strictEqual(app.renewals, 1);
});

test('checkSession: post waits for the renewal under way and goes out with the new token', async () => {
  const app = fakeApp();
  app.gate = deferred();
  const scheduled = app.renew();
  const posted = app.session.post('https://example.org/api/v2/fetch/steps', { queries: { _id: 'connection-check' } });
  await tick();
  assert.strictEqual(app.sent.length, 0);
  app.gate.resolve();
  const response = await posted;
  await scheduled;
  assert.strictEqual(response.status, 200);
  assert.strictEqual(app.sent.length, 1);
  assert.strictEqual(app.sent[0].token, 'token-2');
  assert.deepStrictEqual(app.sent[0].body, { queries: { _id: 'connection-check' } });
});

test('checkSession: post still goes out when the renewal under way fails', async () => {
  const app = fakeApp();
  const failing = deferred();
  const renew = oneAtATime(() => failing.promise);
  const session = checkSession({
    getToken: () => app.token,
    renew,
    pendingRenewal: renew.pending,
    send: async (url, body, token) => ({ status: 200, token }),
  });
  const under = renew();
  const posted = session.post('https://example.org/api/v2/fetch/steps', {});
  failing.reject(new Error('Network Error'));
  await assert.rejects(under);
  assert.strictEqual((await posted).token, 'token-1');
});
