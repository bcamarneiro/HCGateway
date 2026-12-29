// A token refresh can fail for two very different reasons. The server refusing
// the refresh token ends the session. The phone being offline says nothing about
// the session, and it happens every time a refresh fires with no network.
const refreshFailureEndsSession = (err) => {
  const status = err && err.response && err.response.status;
  return status === 400 || status === 401 || status === 403;
};

// The server issues a new token on every renewal and stops accepting the
// previous one at once. Two renewals side by side therefore refuse whatever
// was sent with the token of the first.
//
// oneAtATime(run) gives a function that runs `run` one at a time: a call that
// arrives while a run is under way gets that same promise, and no second run
// starts. Once the run has ended, either way, the next call starts a new one.
// `.pending()` is the promise of the run under way, or null.
const oneAtATime = (run) => {
  let pending = null;
  const call = () => {
    if (!pending) {
      const current = new Promise((resolve) => resolve(run()));
      pending = current;
      const clear = () => { if (pending === current) pending = null; };
      current.then(clear, clear);
    }
    return pending;
  };
  call.pending = () => pending;
  return call;
};

// Waits for a promise to end without caring how. null and undefined are fine.
const settled = (promise) => Promise.resolve(promise).then(() => {}, () => {});

// The `post` and `refreshToken` handed to the connection checks.
//
//   getToken()             the token in use right now
//   renew()                renews the token (already one at a time)
//   pendingRenewal()       the promise of a renewal under way, or null
//   send(url, body, token) the request itself
//
// post waits for a renewal under way, so it never goes out with a token that
// is about to be replaced, and remembers the token it sent with.
// refreshToken renews only when the token that was just refused is still the
// current one. When a renewal replaced it in the meantime, the refusal says
// nothing about the new token: it resolves to 'replaced' without a request,
// and the caller simply asks again.
const checkSession = ({ getToken, renew, pendingRenewal, send }) => {
  let sentWith;
  const post = async (url, body) => {
    await settled(pendingRenewal());
    sentWith = getToken();
    return send(url, body, sentWith);
  };
  const refreshToken = async () => {
    await settled(pendingRenewal());
    if (getToken() !== sentWith) return 'replaced';
    return renew();
  };
  return { post, refreshToken };
};

module.exports = { refreshFailureEndsSession, oneAtATime, checkSession, settled };
