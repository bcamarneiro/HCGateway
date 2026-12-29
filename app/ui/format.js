// Pure text helpers for the screens. No imports, no clock of their own:
// whoever calls them passes the current time in.

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// "just now", "12 minutes ago", "5 hours ago", "yesterday", "3 days ago".
// null when there is no usable time; a time in the future counts as "just now".
const relativeTime = (thenMs, nowMs) => {
  if (!isNumber(thenMs) || !isNumber(nowMs)) return null;
  const elapsed = nowMs - thenMs;
  if (elapsed < MINUTE) return 'just now';
  if (elapsed < HOUR) return `${plural(Math.floor(elapsed / MINUTE), 'minute')} ago`;
  if (elapsed < DAY) return `${plural(Math.floor(elapsed / HOUR), 'hour')} ago`;
  if (elapsed < 2 * DAY) return 'yesterday';
  return `${Math.floor(elapsed / DAY)} days ago`;
};

// 1284 → "1,284". Written by hand so it does not depend on the device locale.
const formatCount = (n) => {
  if (!isNumber(n)) return '0';
  const rounded = Math.round(n);
  const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return rounded < 0 ? `-${digits}` : digits;
};

// 7200000 → "2 hours", 5400000 → "1.5 hours", 1800000 → "30 minutes".
// null when the interval is not a positive number.
const formatInterval = (ms) => {
  if (!isNumber(ms) || ms <= 0) return null;
  if (ms >= HOUR) {
    const hours = Math.round((ms / HOUR) * 100) / 100;
    return plural(hours, 'hour');
  }
  return plural(Math.max(1, Math.round(ms / MINUTE)), 'minute');
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n) => (n < 10 ? `0${n}` : String(n));

// "09:05", on the 24-hour clock, in the phone's own time zone. Written by
// hand, like formatCount, so it does not depend on the device locale.
// null when there is no usable time.
const formatClock = (ms) => {
  if (!isNumber(ms)) return null;
  const date = new Date(ms);
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
};

const dayStart = (ms) => {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
};

// "Today", "Yesterday", "27 Dec", or "27 Dec 2025" for another year than the
// current one. With `inSentence` the two words start in lower case.
const formatDay = (ms, nowMs, { inSentence = false } = {}) => {
  if (!isNumber(ms)) return null;
  if (isNumber(nowMs)) {
    // Rounded, because a day with a clock change is not 24 hours long.
    const daysAgo = Math.round((dayStart(nowMs) - dayStart(ms)) / DAY);
    if (daysAgo === 0) return inSentence ? 'today' : 'Today';
    if (daysAgo === 1) return inSentence ? 'yesterday' : 'Yesterday';
  }
  const date = new Date(ms);
  const day = `${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return isNumber(nowMs) && new Date(nowMs).getFullYear() === date.getFullYear() ? day : `${day} ${date.getFullYear()}`;
};

// "Today, 11:01", "Yesterday, 23:10", "27 Dec, 09:00". With `inSentence`:
// "today at 11:01", "27 Dec at 09:00".
const formatDayTime = (ms, nowMs, { inSentence = false } = {}) => {
  if (!isNumber(ms)) return null;
  const day = formatDay(ms, nowMs, { inSentence });
  return inSentence ? `${day} at ${formatClock(ms)}` : `${day}, ${formatClock(ms)}`;
};

// "A", "A and B", "A, B and C".
const joinWords = (words) => {
  const list = (Array.isArray(words) ? words : []).filter(Boolean);
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
};

// The word after the "Sync every" field: "hour" when the value shown is
// exactly 1 ("1", "1.0", 1), "hours" for everything else, an empty field included.
const hourWord = (shown) => {
  const text = typeof shown === 'string' ? shown.trim() : shown;
  if (text === '' || text === null || typeof text === 'boolean') return 'hours';
  return Number(text) === 1 ? 'hour' : 'hours';
};

// Names that read badly when split word by word, or that are too long for a chip.
const TYPE_LABELS = {
  ActiveCaloriesBurned: 'Active calories',
  TotalCaloriesBurned: 'Total calories',
  Vo2Max: 'VO2 max',
  HeartRateVariabilityRmssd: 'Heart rate variability',
};

// "BasalBodyTemperature" → "Basal body temperature".
const humanizeType = (recordType) => {
  if (typeof recordType !== 'string' || !recordType) return '';
  if (TYPE_LABELS[recordType]) return TYPE_LABELS[recordType];
  const words = recordType.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

// The n record types that sent the most, as { label, sent }. Types that sent
// nothing are left out; ties keep the order they came in.
const topTypes = (results, n) => {
  if (!Array.isArray(results)) return [];
  const limit = isNumber(n) && n > 0 ? Math.floor(n) : 0;
  return results
    .filter((result) => result && isNumber(result.sent) && result.sent > 0)
    .map((result, index) => ({ result, index }))
    .sort((a, b) => b.result.sent - a.result.sent || a.index - b.index)
    .slice(0, limit)
    .map(({ result }) => ({ label: humanizeType(result.recordType), sent: result.sent }));
};

const failedTypes = (summary) => {
  if (!summary || !Array.isArray(summary.results)) return 0;
  // `reason` is today's summary; `error` is what the older build stored.
  return summary.results.filter((result) => result && (result.reason || result.error)).length;
};

// Which of the four faces the card shows.
const cardState = ({ syncing, summary, lastSyncMs } = {}) => {
  if (syncing) return 'syncing';
  if (summary && typeof summary === 'object') return failedTypes(summary) > 0 ? 'partial' : 'home';
  if (isNumber(lastSyncMs)) return 'home';
  return 'empty';
};

// Headline and subline of the card for the current state.
const cardCopy = ({ syncing, progress, summary, lastSyncMs, nowMs } = {}) => {
  const state = cardState({ syncing, summary, lastSyncMs });
  const when = relativeTime(lastSyncMs, nowMs);

  if (state === 'syncing') {
    return {
      state,
      headline: 'Taking your data home',
      subline: `${formatCount(progress && progress.sent)} records sent so far`,
    };
  }
  if (state === 'partial') {
    const failed = failedTypes(summary);
    const what = failed === 1 ? '1 record type could not be sent.' : `${failed} record types could not be sent.`;
    return {
      state,
      headline: 'Some data stayed behind',
      subline: when ? `${what} Last try ${when}.` : what,
    };
  }
  if (state === 'home') {
    return {
      state,
      headline: 'Your health data is home',
      subline: when ? `Last sync ${when}` : 'Last sync finished',
    };
  }
  return {
    state,
    headline: 'Nothing sent yet',
    subline: 'Sync now to send your records home.',
  };
};

// The line under the card: what arrived and how often the app syncs.
const afterLine = (summary, intervalMs) => {
  const interval = formatInterval(intervalMs);
  const parts = [];
  if (summary && typeof summary === 'object') parts.push(`${formatCount(summary.sent)} records arrived.`);
  if (interval) parts.push(`Syncs every ${interval}.`);
  return parts.join(' ');
};

module.exports = {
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
};
