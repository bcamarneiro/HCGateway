import { AppState, StyleSheet, Text, View, Modal } from 'react-native';
import React from 'react';
import { StatusBar } from 'expo-status-bar';
import {
  initialize,
  requestPermission,
  readRecords,
  insertRecords,
  deleteRecordsByUuids,
  getGrantedPermissions,
  getSdkStatus,
  SdkAvailabilityStatus,
  openHealthConnectDataManagement,
} from 'react-native-health-connect';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Toast from 'react-native-toast-message';
import axios from 'axios';
import ReactNativeForegroundService from '@supersami/rn-foreground-service';
import {requestNotifications, checkNotifications} from 'react-native-permissions';
import * as Sentry from '@sentry/react-native';
import messaging from '@react-native-firebase/messaging';
import {Notifications} from 'react-native-notifications';
import { syncAll, rememberUnreadable, storedSummary, failureReason } from './syncPages';
import { addEntry, entryFromSummary, failedEntry, lastGoodEntry, recoverHistory, shouldAlert, signedOutEntry, stalledSince } from './syncHistory';
import { buildChecks, checksDue, runChecks } from './checks';
import { storedFlag } from './storedFlag';
import { refreshFailureEndsSession, oneAtATime, checkSession, settled } from './session';
import DateTimePicker, { DateType, useDefaultStyles } from 'react-native-ui-datepicker';
import { stallAlertCopy } from './ui/copy';
import HomeScreen from './ui/HomeScreen';
import LoginScreen from './ui/LoginScreen';
import { TextButton } from './ui/parts';
import { colors, fonts, radius } from './ui/theme';


const setObj = async (key, value) => { try { const jsonValue = JSON.stringify(value); await AsyncStorage.setItem(key, jsonValue) } catch (e) { console.log(e) } }
const setPlain = async (key, value) => { try { await AsyncStorage.setItem(key, value) } catch (e) { console.log(e) } }
const get = async (key) => { try { const value = await AsyncStorage.getItem(key); if (value !== null) { try { return JSON.parse(value) } catch { return value } } } catch (e) { console.log(e) } }
const delkey = async (key, value) => { try { await AsyncStorage.removeItem(key) } catch (e) { console.log(e) } }
const getAll = async () => { try { const keys = await AsyncStorage.getAllKeys(); return keys } catch (error) { console.error(error) } }


Notifications.setNotificationChannel({
  channelId: 'push-errors',
  name: 'Push Errors',
  importance: 5,
  description: 'Alerts for push errors',
  groupId: 'push-errors',
  groupName: 'Errors',
  enableLights: true,
  enableVibration: true,
  showBadge: true,
  vibrationPattern: [200, 1000, 500, 1000, 500],
})

// Quieter than push errors: one notice when syncing has stopped for a day.
Notifications.setNotificationChannel({
  channelId: 'sync-problems',
  name: 'Sync problems',
  importance: 3,
  description: 'One notice when nothing has reached the server for a day',
})

// Crash reports go to the original author's Sentry, so they are opt-in:
// off until "Send crash reports" is switched on, at login or in Settings.
let isSentryEnabled = false;
get('sentryEnabled')
  .then(res => {
    if (res == "true") {
      Sentry.init({
        dsn: 'https://e4a201b96ea602d28e90b5e4bbe67aa6@sentry.shuchir.dev/6',
        // enableSpotlight: __DEV__,
      });
      Toast.show({
        type: 'success',
        text1: "Sentry enabled from settings",
      });
    } else {
      isSentryEnabled = false;
      Toast.show({
        type: 'info',
        text1: "Sentry is disabled",
      });
    }
  })
  .catch(err => {
    console.log(err);
    Toast.show({
      type: 'error',
      text1: "Failed to check Sentry settings",
    });
  });
ReactNativeForegroundService.register();

const requestUserPermission = async () => {
  try {
    await messaging().requestPermission();
    const token = await messaging().getToken();
    console.log('Device Token:', token);
    return token;
  } catch (error) {
    console.log('Permission or Token retrieval error:', error);
  }
};

messaging().setBackgroundMessageHandler(async remoteMessage => {
  if (remoteMessage.data.op == "PUSH") handlePush(remoteMessage.data);
  if (remoteMessage.data.op == "DEL") handleDel(remoteMessage.data);
});

messaging().onMessage(remoteMessage => {
  if (remoteMessage.data.op == "PUSH") handlePush(remoteMessage.data);
  if (remoteMessage.data.op == "DEL") handleDel(remoteMessage.data);
});

let login;
let apiBase = 'https://api.hcgateway.shuchir.dev';
let lastSync = null;
let taskDelay = 7200 * 1000; // 2 hours
let fullSyncMode = true; // Default to full 30-day sync
let syncRunning = false; // a sync is one long chain of requests now; never run two at once

// What the screen shows about syncing. sync() runs outside the component (the
// foreground task calls it too), so the mounted screen subscribes to changes.
let syncing = false;
// Every record type the app syncs, in the order it syncs them.
const RECORD_TYPES = ["ActiveCaloriesBurned", "BasalBodyTemperature", "BloodGlucose", "BloodPressure", "BasalMetabolicRate", "BodyFat", "BodyTemperature", "BoneMass", "CyclingPedalingCadence", "CervicalMucus", "ExerciseSession", "Distance", "ElevationGained", "FloorsClimbed", "HeartRate", "HeartRateVariabilityRmssd", "Height", "Hydration", "LeanBodyMass", "MenstruationFlow", "MenstruationPeriod", "Nutrition", "OvulationTest", "OxygenSaturation", "Power", "RespiratoryRate", "RestingHeartRate", "SleepSession", "Speed", "Steps", "StepsCadence", "TotalCaloriesBurned", "Vo2Max", "Weight", "WheelchairPushes"];

const NO_PROGRESS = { read: 0, sent: 0, recordType: null, typeIndex: 0, typeTotal: 0 };
let progress = NO_PROGRESS;
// What storedSummary() in syncPages.js builds: counts, reason words and facts per type.
let lastSyncSummary = null;
// Past runs, newest first (see syncHistory.js). While a run is going its
// marker sits in storage; one that is still there at start means the app died
// in the middle of that run.
let syncHistory = [];
// What the checks found (see checks.js). A new run replaces the facts one by
// one, so the screen keeps showing the last answer until the new one is in.
let checkFacts = {};
let checksRunning = false;
let checkedAt = null;
const syncListeners = new Set();
const subscribeToSync = (listener) => {
  syncListeners.add(listener);
  return () => { syncListeners.delete(listener); };
};
const notifySync = () => { syncListeners.forEach(listener => listener()); };

Toast.show({
  type: 'info',
  text1: "Loading API Base URL...",
  autoHide: false
})
get('apiBase')
.then(res => {
  if (res) {
    apiBase = res;
    Toast.hide();
    Toast.show({
      type: "success",
      text1: "API Base URL loaded",
    })
  }
  else {
    Toast.hide();
    Toast.show({
      type: "error",
      text1: "API Base URL not found. Using default server.",
    })
  }
})

get('login')
.then(res => {
  if (res) {
    login = res;
  }
})

get('lastSync')
.then(res => {
  if (res) {
    lastSync = res;
  }
})

get('fullSyncMode')
.then(res => {
  fullSyncMode = storedFlag(res, fullSyncMode);
})

get('lastSyncSummary')
.then(res => {
  // A sync that finished while this was loading has the newer summary.
  // storedSummary() also brings a summary from the older build into today's shape.
  const stored = storedSummary(res);
  if (stored && !lastSyncSummary) {
    lastSyncSummary = stored;
    notifySync();
  }
})

// Resolves once the stored history is in memory. A sync waits for it, so the
// marker it writes is never mistaken for one left behind by an earlier run.
const historyReady = Promise.all([get('syncHistory'), get('syncMarker')])
.then(async ([stored, marker]) => {
  const { history, recovered } = recoverHistory(stored, marker);
  syncHistory = history;
  notifySync();
  if (recovered) await setObj('syncHistory', syncHistory);
  if (marker) await delkey('syncMarker');
})
.catch(err => console.log(`Could not load the sync history: ${err.message}`));

// "Alert me when syncing stops" in Settings. On until it is switched off.
let stallAlerts = true;
let lastStallAlert = null;
const alertsReady = Promise.all([get('stallAlerts'), get('lastStallAlert')])
.then(([enabled, last]) => {
  stallAlerts = storedFlag(enabled, stallAlerts);
  const lastMs = Number(last);
  if (last != null && Number.isFinite(lastMs)) lastStallAlert = lastMs;
  notifySync();
})
.catch(err => console.log(`Could not load the alert setting: ${err.message}`));

// Asked after every run that ends or fails: one notification when nothing
// has reached the server for too long, and at most one a day.
const alertIfStalled = async () => {
  try {
    await alertsReady;
    const nowMs = Date.now();
    if (!shouldAlert({ history: syncHistory, nowMs, intervalMs: taskDelay, lastAlertMs: lastStallAlert, enabled: stallAlerts })) return;
    // When no run ever worked there is no "since": the words say "yet" instead.
    const words = stallAlertCopy(lastGoodEntry(syncHistory) ? stalledSince(syncHistory) : null, nowMs);
    Notifications.postLocalNotification({
      title: words.title,
      body: words.body,
      silent: false,
      fireDate: new Date(),
      android_channel_id: 'sync-problems',
    });
    lastStallAlert = nowMs;
    await setPlain('lastStallAlert', String(nowMs));
  }
  catch (err) {
    console.log(`Could not send the alert: ${err && err.message}`);
  }
};

// Adds a run that ended, one way or another, and clears its marker.
const recordRun = async (entry) => {
  syncHistory = addEntry(syncHistory, entry);
  notifySync();
  await setObj('syncHistory', syncHistory);
  await delkey('syncMarker');
};

const askForPermissions = async () => {
  const isInitialized = await initialize();

  const grantedPermissions = await requestPermission([
    { accessType: 'read', recordType: 'ActiveCaloriesBurned' },
    { accessType: 'read', recordType: 'BasalBodyTemperature' },
    { accessType: 'read', recordType: 'BloodGlucose' },
    { accessType: 'read', recordType: 'BloodPressure' },
    { accessType: 'read', recordType: 'BasalMetabolicRate' },
    { accessType: 'read', recordType: 'BodyFat' },
    { accessType: 'read', recordType: 'BodyTemperature' },
    { accessType: 'read', recordType: 'BoneMass' },
    { accessType: 'read', recordType: 'CyclingPedalingCadence' },
    { accessType: 'read', recordType: 'CervicalMucus' },
    { accessType: 'read', recordType: 'ExerciseSession' },
    { accessType: 'read', recordType: 'Distance' },
    { accessType: 'read', recordType: 'ElevationGained' },
    { accessType: 'read', recordType: 'FloorsClimbed' },
    { accessType: 'read', recordType: 'HeartRate' },
    { accessType: 'read', recordType: 'HeartRateVariabilityRmssd' },
    { accessType: 'read', recordType: 'Height' },
    { accessType: 'read', recordType: 'Hydration' },
    { accessType: 'read', recordType: 'LeanBodyMass' },
    { accessType: 'read', recordType: 'MenstruationFlow' },
    { accessType: 'read', recordType: 'MenstruationPeriod' },
    { accessType: 'read', recordType: 'Nutrition' },
    { accessType: 'read', recordType: 'OvulationTest' },
    { accessType: 'read', recordType: 'OxygenSaturation' },
    { accessType: 'read', recordType: 'Power' },
    { accessType: 'read', recordType: 'RespiratoryRate' },
    { accessType: 'read', recordType: 'RestingHeartRate' },
    { accessType: 'read', recordType: 'SleepSession' },
    { accessType: 'read', recordType: 'Speed' },
    { accessType: 'read', recordType: 'Steps' },
    { accessType: 'read', recordType: 'StepsCadence' },
    { accessType: 'read', recordType: 'TotalCaloriesBurned' },
    { accessType: 'read', recordType: 'Vo2Max' },
    { accessType: 'read', recordType: 'Weight' },
    { accessType: 'read', recordType: 'WheelchairPushes' },
    { accessType: 'write', recordType: 'ActiveCaloriesBurned' },
    { accessType: 'write', recordType: 'BasalBodyTemperature' },
    { accessType: 'write', recordType: 'BloodGlucose' },
    { accessType: 'write', recordType: 'BloodPressure' },
    { accessType: 'write', recordType: 'BasalMetabolicRate' },
    { accessType: 'write', recordType: 'BodyFat' },
    { accessType: 'write', recordType: 'BodyTemperature' },
    { accessType: 'write', recordType: 'BoneMass' },
    { accessType: 'write', recordType: 'CyclingPedalingCadence' },
    { accessType: 'write', recordType: 'CervicalMucus' },
    { accessType: 'write', recordType: 'ExerciseSession' },
    { accessType: 'write', recordType: 'Distance' },
    { accessType: 'write', recordType: 'ElevationGained' },
    { accessType: 'write', recordType: 'FloorsClimbed' },
    { accessType: 'write', recordType: 'HeartRate' },
    { accessType: 'write', recordType: 'Height' },
    { accessType: 'write', recordType: 'Hydration' },
    { accessType: 'write', recordType: 'LeanBodyMass' },
    { accessType: 'write', recordType: 'MenstruationFlow' },
    { accessType: 'write', recordType: 'MenstruationPeriod' },
    { accessType: 'write', recordType: 'Nutrition' },
    { accessType: 'write', recordType: 'OvulationTest' },
    { accessType: 'write', recordType: 'OxygenSaturation' },
    { accessType: 'write', recordType: 'Power' },
    { accessType: 'write', recordType: 'RespiratoryRate' },
    { accessType: 'write', recordType: 'RestingHeartRate' },
    { accessType: 'write', recordType: 'SleepSession' },
    { accessType: 'write', recordType: 'Speed' },
    { accessType: 'write', recordType: 'Steps' },
    { accessType: 'write', recordType: 'StepsCadence' },
    { accessType: 'write', recordType: 'TotalCaloriesBurned' },
    { accessType: 'write', recordType: 'Vo2Max' },
    { accessType: 'write', recordType: 'Weight' },
    { accessType: 'write', recordType: 'WheelchairPushes' },
  ]);

  console.log(grantedPermissions);

  if (grantedPermissions.length < 68) {
    Toast.show({
      type: 'error',
      text1: "Permissions not granted",
      text2: "Please visit settings to grant all permissions."
    })
  }
};

// Resolves to 'ok', 'refused', 'offline' or 'none' (no refresh token stored).
const renewToken = async () => {
  let refreshToken = await get('refreshToken');
  if (!refreshToken) return 'none';
  try {
    let response = await axios.post(`${apiBase}/api/v2/refresh`, {
      refresh: refreshToken
    });
    if ('token' in response.data) {
      await setPlain('login', response.data.token)
      login = response.data.token;
      await setPlain('refreshToken', response.data.refresh);
      Toast.show({
        type: 'success',
        text1: "Token refreshed successfully",
      })
      return 'ok';
    }
    else {
      Toast.show({
        type: 'error',
        text1: "Token refresh failed",
        text2: response.data.error
      })
      login = null;
      delkey('login');
      return 'refused';
    }
  }

  catch (err) {
    Toast.show({
      type: 'error',
      text1: "Token refresh failed",
      text2: err.message
    })
    // Being offline is not a logout: keep the token and let the next refresh try again.
    if (!refreshFailureEndsSession(err)) {
      console.log(`Token refresh could not reach the server, keeping the session: ${err.message}`);
      return 'offline';
    }
    console.log(`Token refresh refused by the server: ${err.message}`);
    login = null;
    delkey('login');
    return 'refused';
  }
}

// One renewal at a time. The server replaces the token on every renewal and
// stops accepting the previous one at once, so a second renewal next to the
// first would refuse whatever was sent in between. A call that arrives while
// one is under way gets that same promise.
const refreshTokenFunc = oneAtATime(renewToken);

// What the connection checks ask the server with: they wait for a renewal
// under way, and renew after a refusal only when the refused token is still
// the current one.
const checkRequests = checkSession({
  getToken: () => login,
  renew: refreshTokenFunc,
  pendingRenewal: refreshTokenFunc.pending,
  send: (url, body, token) => axios.post(url, body, {
    headers: {
      "Authorization": `Bearer ${token}`
    },
    timeout: 15000
  }),
});

// The stored token, or a new one from the refresh token when the stored one is gone.
// Earlier builds deleted the token whenever a refresh failed offline, which left the
// app at the login screen with a refresh token that still worked.
const restoreLogin = async () => {
  const stored = await get('login');
  if (stored) return stored;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 10000));
    if (await refreshTokenFunc() !== 'offline') break;
  }
  return login;
}

// The start of the foreground service that is under way or done, or null.
// The login effect can run twice in a row, and the service counts its starts:
// two starts would need two stops, and logging out sends one.
let serviceStart = null;
const startService = () => {
  if (!serviceStart) {
    const attempt = Promise.resolve()
      .then(() => ReactNativeForegroundService.start({
        id: 1244,
        title: 'HCGateway Sync Service',
        message: 'HCGateway is working in the background to sync your data.',
        icon: 'ic_launcher',
        setOnlyAlertOnce: true,
        color: '#000000',
      }))
      .then(() => console.log('Foreground service started'));
    serviceStart = attempt;
    attempt.catch(err => {
      console.log(`Could not start the sync service: ${err && err.message}`);
      // Let the next sign-in or app start try again.
      if (serviceStart === attempt) serviceStart = null;
    });
  }
  return serviceStart;
};

// The record types Health Connect lets the app read right now, or undefined
// when it would not say (then every type is tried, as before).
const readableTypes = async () => {
  try {
    const granted = await getGrantedPermissions();
    return granted.filter(p => p.accessType === 'read').map(p => p.recordType);
  } catch (err) {
    console.log(`Could not list the granted permissions: ${err.message}`);
    return undefined;
  }
};

// The moment the foreground task syncs next, when the task exists.
const nextSyncMs = () => {
  try {
    const task = ReactNativeForegroundService.get_task('hcgateway_sync');
    return task ? task.nextExecutionTime : null;
  } catch {
    return null;
  }
};

// Gathers the facts behind the Checks panel. Never two runs at once.
const runAllChecks = async () => {
  if (checksRunning || !login) return;
  checksRunning = true;
  notifySync();
  try {
    await runChecks({
      apiBase,
      recordTypes: RECORD_TYPES,
      summary: lastSyncSummary,
      history: syncHistory,
      post: checkRequests.post,
      refreshToken: checkRequests.refreshToken,
      getSdkStatus: async () => {
        const status = await getSdkStatus();
        if (status === SdkAvailabilityStatus.SDK_AVAILABLE) return 'available';
        if (status === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) return 'update';
        return 'missing';
      },
      getGrantedPermissions: async () => {
        await initialize();
        return getGrantedPermissions();
      },
      serviceRunning: () => ReactNativeForegroundService.is_running(),
      nextSyncMs,
      notificationStatus: async () => (await checkNotifications()).status,
      readRecords: async (recordType, options) => {
        await initialize();
        return readRecords(recordType, options);
      },
      isSyncing: () => syncing,
      onFact: (facts) => {
        checkFacts = { ...checkFacts, ...facts };
        notifySync();
      },
    });
  }
  catch (err) {
    console.log(`Checks failed: ${err && err.message}`);
  }
  finally {
    checksRunning = false;
    checkedAt = Date.now();
    notifySync();
  }
};

// `trigger` says who started it: 'scheduled' (the foreground task), 'manual'
// (the button) or 'range' (the button with a date range applied).
const sync = async ({ trigger = 'scheduled', customStartTime, customEndTime } = {}) => {
  if (syncRunning) {
    console.log("Sync already running, skipping this one.");
    return;
  }
  syncRunning = true;
  syncing = true;
  progress = NO_PROGRESS;
  notifySync();
  const startedAt = Date.now();
  try {
    let entry;
    try {
      await historyReady;
      await setObj('syncMarker', { startedAt, trigger });
      entry = await runSync({ trigger, customStartTime, customEndTime, startedAt });
    }
    catch (err) {
      // Health Connect would not initialise, or something nobody expected.
      console.log(`Sync failed: ${err && err.message}`);
      // The error no longer leaves sync(), so hand it to Sentry here (a no-op while Sentry is off).
      Sentry.captureException(err);
      entry = failedEntry({ startedAt, finishedAt: Date.now(), trigger, failure: failureReason(err) });
    }
    if (entry) {
      await recordRun(entry);
      await alertIfStalled();
    }
    else {
      // Nobody is signed in: not a run, so no entry and no alert. Only the
      // marker written above has to go.
      await delkey('syncMarker');
    }
  }
  finally {
    syncRunning = false;
    syncing = false;
    notifySync();
  }
  // With the app on screen, look again now that there is something new to compare.
  if (AppState.currentState === 'active') runAllChecks();
}

// Runs one sync and resolves to its history entry, or to null when nobody is
// signed in. Throws when it cannot go on.
const runSync = async ({ trigger, customStartTime, customEndTime, startedAt }) => {
  const refreshed = login ? null : await refreshTokenFunc();
  if (!login) {
    console.log("Not logged in, skipping this sync.");
    // Offline is not the same as refused: the saved sign-in may still be good.
    // And with no saved sign-in at all there is nothing to record (null).
    return signedOutEntry({ refreshed, startedAt, finishedAt: Date.now(), trigger });
  }
  const isInitialized = await initialize();
  console.log("Syncing data...");
  Toast.show({
    type: 'info',
    text1: customStartTime ? "Syncing from custom time..." : "Syncing data...",
  })
  
  const currentTime = new Date().toISOString();
  
  let startTime;
  if (customStartTime) {
    startTime = customStartTime;
  } else if (fullSyncMode) {
    startTime = String(new Date(new Date().setDate(new Date().getDate() - 29)).toISOString());
  } else {
    if (lastSync) 
      startTime = lastSync;
    else 
      startTime = String(new Date(new Date().setDate(new Date().getDate() - 29)).toISOString());
  }
  
  if (!customStartTime) {
    await setPlain('lastSync', currentTime);
    lastSync = currentTime;
  }

  const recordTypes = RECORD_TYPES;
  
  // The time range must stay identical across the pages of one type, so the
  // end of the window is fixed here, once, for the whole sync.
  const timeRangeFilter = {
    operator: "between",
    startTime: startTime,
    endTime: customEndTime ? customEndTime : currentTime
  };
  console.log(`Reading records from ${timeRangeFilter.startTime} to ${timeRangeFilter.endTime}`);

  // Instants earlier syncs found unreadable: read around them, so they are
  // not paid for again in failed read calls (Health Connect has a read quota).
  const knownUnreadable = await get('unreadableRecords');

  // A type the app may not read is left alone instead of failing its read.
  const allowedTypes = await readableTypes();

  const summary = await syncAll({
    recordTypes,
    allowedTypes,
    timeRangeFilter,
    knownUnreadable,
    readRecords,
    sendBatch: async (recordType, batch) => {
      // A renewal under way is about to replace the token: let it land first.
      await settled(refreshTokenFunc.pending());
      return axios.post(`${apiBase}/api/v2/sync/${recordType}`, {
        data: batch
      }, {
        headers: {
          "Authorization": `Bearer ${login}`
        },
        timeout: 120000
      });
    },
    onType: ({ recordType, index, total }) => {
      progress = { ...progress, recordType, typeIndex: index, typeTotal: total };
      notifySync();
    },
    onProgress: ({ read, sent }) => {
      progress = { ...progress, read, sent };
      notifySync();
      try {
        ReactNativeForegroundService.update({
          id: 1244,
          title: 'HCGateway Sync Progress',
          message: `HCGateway is currently syncing... [${sent}/${read}]`,
          icon: 'ic_launcher',
          setOnlyAlertOnce: true,
          color: '#000000',
          progress: {
            max: read,
            curr: sent,
          }
        })
      }
      catch {}
    },
  });

  await setObj('unreadableRecords', rememberUnreadable(knownUnreadable, summary.results));

  // Counts, reason words and facts only: no record contents and no error messages are kept.
  lastSyncSummary = storedSummary(summary, {
    startedAt,
    finishedAt: Date.now(),
    trigger,
    from: Date.parse(timeRangeFilter.startTime),
    to: Date.parse(timeRangeFilter.endTime),
  });
  notifySync();
  await setObj('lastSyncSummary', lastSyncSummary);

  console.log(`Sync finished: ${summary.sent}/${summary.read} records sent, ${summary.reads} read calls (${summary.failedReads} failed)`);
  summary.results.filter(r => r.error).forEach(r => console.log(`Sync error for ${r.recordType}: ${r.error.message}`));

  try {
    ReactNativeForegroundService.update({
      id: 1244,
      title: 'HCGateway Sync Progress',
      message: `HCGateway is working in the background to sync your data.`,
      icon: 'ic_launcher',
      setOnlyAlertOnce: true,
      color: '#000000',
    })
  }
  catch {}

  return entryFromSummary(lastSyncSummary);
}

const handlePush = async (message) => {
  const isInitialized = await initialize();
  
  let data = JSON.parse(message.data);
  console.log(data);

  insertRecords(data)
  .then((ids) => {
    console.log("Records inserted successfully: ", { ids });
  })
  .catch((error) => {
    Notifications.postLocalNotification({
      body: "Error: " + error.message,
      title: `Push failed for ${data[0].recordType}`,
      silent: false,
      category: "Push Errors",
      fireDate: new Date(),
      android_channel_id: 'push-errors',
    });
  })
}

const handleDel = async (message) => {
  const isInitialized = await initialize();
  
  let data = JSON.parse(message.data);
  console.log(data);

  deleteRecordsByUuids(data.recordType, data.uuids, data.uuids)
  axios.delete(`${apiBase}/api/v2/sync/${data.recordType}`, {
    data: {
      uuid: data.uuids,
    },
    headers: {
      "Authorization": `Bearer ${login}`
    }
  })
}
  

export default Sentry.wrap(function App() {
  const [, forceUpdate] = React.useReducer(x => x + 1, 0);
  const [form, setForm] = React.useState(null);
  const [showSyncWarning, setShowSyncWarning] = React.useState(false);
  const [customStartDate, setcustomStartDate] = React.useState(new Date());
  const [customEndDate, setcustomEndDate] = React.useState(new Date());
  const [useCustomDates, setUseCustomDates] = React.useState(false);
  const [showDatePickerModal, setShowDatePickerModal] = React.useState(false);
  const defaultCalStyles = useDefaultStyles();

  React.useEffect(() => subscribeToSync(forceUpdate), []);

  // Coming back to the app checks again, unless the last look is recent.
  React.useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && checksDue(checkedAt, Date.now())) runAllChecks();
    });
    return () => subscription.remove();
  }, []);

  const loginFunc = async () => {
    Toast.show({
      type: 'info',
      text1: "Logging in...",
      autoHide: false
    })

    try {
    let fcmToken = await requestUserPermission();
    form.fcmToken = fcmToken;
    let response = await axios.post(`${apiBase}/api/v2/login`, form);
    if ('token' in response.data) {
      await setPlain('login', response.data.token);
      login = response.data.token;
      await setPlain('refreshToken', response.data.refresh);
      forceUpdate();
      Toast.hide();
      Toast.show({
        type: 'success',
        text1: "Logged in successfully",
      })
      askForPermissions();
    }
    else {
      Toast.hide();
      Toast.show({
        type: 'error',
        text1: "Login failed",
        text2: response.data.error
      })
    }
    }

    catch (err) {
      Toast.hide();
      Toast.show({
        type: 'error',
        text1: "Login failed",
        text2: err.message
      })
    }
  }

  React.useEffect(() => {
    requestNotifications(['alert']).then(({status, settings}) => {
      console.log(status, settings)
    });

    restoreLogin()
    .then(async res => {
      if (res) {
        login = res;
        // Read the stored interval before registering the task; registering
        // first pins it to the default forever.
        const storedDelay = Number(await get('taskDelay'));
        if (Number.isFinite(storedDelay) && storedDelay > 0) taskDelay = storedDelay;

        ReactNativeForegroundService.add_task(() => sync(), {
          delay: taskDelay,
          onLoop: true,
          taskId: 'hcgateway_sync',
          onError: e => console.log(`Error logging:`, e),
        });

        ReactNativeForegroundService.add_task(() => refreshTokenFunc(), {
          delay: 10800 * 1000,
          onLoop: true,
          taskId: 'refresh_token',
          onError: e => console.log(`Error logging:`, e),
        });

        const started = startService();

        forceUpdate()
        // The first checks wait for two things. The history, because the
        // scheduled-syncs check reads it. And the service, because it only
        // counts as running once start() is past its first native call: asked
        // earlier, the check would report a service that is in fact starting.
        // A start that failed still lets the checks run, and they then say,
        // truthfully, that the service is not running.
        Promise.all([started.catch(() => {}), historyReady]).then(() => runAllChecks());
      }
    })
  }, [login])

  const formatDateToISOString = (date) => {
    if (!date) return null;
    const midnightDate = new Date(date);
    midnightDate.setHours(0, 0, 0, 0);
    return midnightDate.toISOString();
  };

  const formatDateToReadable = (date) => {
    if (!date) return 'Not selected';
    return date.toLocaleDateString();
  };

  const changeApiBase = (text) => {
    apiBase = text;
    setPlain('apiBase', text);
  };

  const changeSyncInterval = (text) => {
    const hours = Number(text);
    // Clearing the field mid-edit yields Number('') === 0, which
    // registers a 0ms loop.
    if (!Number.isFinite(hours) || hours <= 0) return;
    taskDelay = hours * 60 * 60 * 1000;
    setPlain('taskDelay', String(taskDelay));
    ReactNativeForegroundService.update_task(() => sync(), {
      delay: taskDelay,
      taskId: 'hcgateway_sync',
    })
    Toast.show({
      type: 'success',
      text1: `Sync interval updated to ${hours} ${hours === 1 ? 'hour' : 'hours'}`,
    })
  };

  // The logged-in and logged-out toggles report to different Sentry projects.
  const toggleSentryLoggedIn = async (value) => {
    if (value) {
      Sentry.init({
        dsn: 'https://0e831d625e3149f83c56fc44d13003b7@o4508755575701504.ingest.de.sentry.io/4509136718004304',
        tracesSampleRate: 1.0,
      });
      Toast.show({
        type: 'success',
        text1: "Sentry enabled",
      });
      isSentryEnabled = true;
      forceUpdate();
    } else {
      Sentry.close();
      Toast.show({
        type: 'success',
        text1: "Sentry disabled",
      });
      isSentryEnabled = false;
      forceUpdate();
    }
    await setPlain('sentryEnabled', value.toString());
  };

  const toggleSentryLoggedOut = async (value) => {
    if (value) {
      Sentry.init({
        dsn: 'https://e4a201b96ea602d28e90b5e4bbe67aa6@sentry.shuchir.dev/6',
      });
      Toast.show({
        type: 'success',
        text1: "Sentry enabled",
      });
      isSentryEnabled = true;
      forceUpdate();
    } else {
      Sentry.close();
      Toast.show({
        type: 'success',
        text1: "Sentry disabled",
      });
      isSentryEnabled = false;
      forceUpdate();
    }
    await setPlain('sentryEnabled', value.toString());
  };

  const toggleStallAlerts = async (value) => {
    stallAlerts = !!value;
    forceUpdate();
    await setPlain('stallAlerts', String(stallAlerts));
  };

  const toggleFullSync = async (value) => {
    if (!value) {
      setShowSyncWarning(true);
    } else {
      fullSyncMode = value;
      await setPlain('fullSyncMode', value.toString());
      Toast.show({
        type: 'info',
        text1: "Sync mode updated",
        text2: "Will sync full 30 days of data"
      });
      forceUpdate();
    }
  };

  const confirmIncrementalSync = async () => {
    fullSyncMode = false;
    await setPlain('fullSyncMode', 'false');
    setShowSyncWarning(false);
    Toast.show({
      type: 'info',
      text1: "Sync mode updated",
      text2: "Will only sync data since last sync"
    });
    forceUpdate();
  };

  const syncNow = () => {
    if (!useCustomDates) {
      sync({ trigger: 'manual' });
    }
    else if (customStartDate && customEndDate) {
      sync({
        trigger: 'range',
        customStartTime: formatDateToISOString(customStartDate),
        customEndTime: formatDateToISOString(customEndDate),
      });
    }
  };

  const logout = async () => {
    login = null;
    // Nothing may sync or refresh the token for an account that has left.
    ReactNativeForegroundService.remove_task('hcgateway_sync');
    ReactNativeForegroundService.remove_task('refresh_token');
    // Stop the service once a start that is still under way has landed, so
    // the stop is not overtaken by it. Signing in again starts it afresh.
    // stopAll() and not stop(): the service counts its starts, and a process
    // that Android restarted can hold one more than this code made, which a
    // single stop() would leave running with nobody signed in.
    // Not awaited: a service that will not stop must not keep the owner signed in.
    const starting = serviceStart;
    serviceStart = null;
    Promise.resolve(starting)
      .catch(() => {})
      .then(() => ReactNativeForegroundService.stopAll())
      .catch(err => console.log(`Could not stop the sync service: ${err && err.message}`));
    // Both tokens go, and they are gone before the screen changes: the effect
    // that follows would otherwise use the refresh token to sign in again.
    // The marker goes too, so the next start does not report an interrupted run.
    // History, summary, server address and settings stay.
    await Promise.all([delkey('login'), delkey('refreshToken'), delkey('syncMarker')]);
    Toast.show({
      type: 'success',
      text1: "Logged out successfully",
    })
    forceUpdate();
  };

  // The card's "last sync": when the last sync finished, or, before any
  // summary exists, the stored start of the last sync.
  const lastSyncMs = lastSyncSummary && Number.isFinite(lastSyncSummary.finishedAt)
    ? lastSyncSummary.finishedAt
    : (lastSync ? Date.parse(lastSync) : null);

  return (
    <View style={styles.container}>
      {login &&
        <HomeScreen
          syncing={syncing}
          progress={progress}
          summary={lastSyncSummary}
          lastSyncMs={lastSyncMs}
          taskDelay={taskDelay}
          apiBase={apiBase}
          fullSyncMode={fullSyncMode}
          showSyncWarning={showSyncWarning}
          sentryEnabled={isSentryEnabled}
          dateRangeApplied={useCustomDates}
          dateRangeLabel={`${formatDateToReadable(customStartDate)} to ${formatDateToReadable(customEndDate)}`}
          history={syncHistory}
          nextSyncMs={nextSyncMs()}
          checks={buildChecks({ facts: checkFacts, running: checksRunning, nowMs: Date.now(), intervalMs: taskDelay })}
          checksRunning={checksRunning}
          checkedAt={checkedAt}
          onCheckAgain={runAllChecks}
          stallAlerts={stallAlerts}
          onToggleStallAlerts={toggleStallAlerts}
          onAllowPermissions={() => {
            // The checks read the permissions again once the system screen closes.
            askForPermissions()
              .catch(err => console.log(`Could not ask for permissions: ${err && err.message}`))
              .then(runAllChecks);
          }}
          onOpenHealthConnect={() => {
            try { openHealthConnectDataManagement(); }
            catch (err) { console.log(`Could not open Health Connect: ${err && err.message}`); }
          }}
          onSync={syncNow}
          onChangeApiBase={changeApiBase}
          onChangeSyncHours={text => {
            changeSyncInterval(text);
            // Nothing else re-renders here, and the screen shows the interval.
            forceUpdate();
          }}
          onToggleFullSync={toggleFullSync}
          onCancelSyncWarning={() => {
            setShowSyncWarning(false);
          }}
          onConfirmSyncWarning={confirmIncrementalSync}
          onToggleSentry={toggleSentryLoggedIn}
          onOpenDateRange={() => setShowDatePickerModal(true)}
          onLogout={logout}
        />
      }
      {!login &&
        <LoginScreen
          apiBase={apiBase}
          sentryEnabled={isSentryEnabled}
          onChangeUsername={text => setForm({ ...form, username: text })}
          onChangePassword={text => setForm({ ...form, password: text })}
          onChangeApiBase={changeApiBase}
          onToggleSentry={toggleSentryLoggedOut}
          onLogin={() => {
            loginFunc()
          }}
        />
      }

      <Modal
        visible={!!login && showDatePickerModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowDatePickerModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Select date range</Text>

            <DateTimePicker
              mode="range"
              maxDate={new Date()}
              startDate={customStartDate}
              endDate={customEndDate}
              onChange={(...dates) => {
                setUseCustomDates(true);
                if (dates[0].startDate) setcustomStartDate(dates[0].startDate);
                if (dates[0].endDate) setcustomEndDate(dates[0].endDate);
              }}
              styles={defaultCalStyles}
            />

            <View style={styles.modalButtons}>
              <TextButton
                label="Cancel"
                tone="muted"
                onPress={() => setShowDatePickerModal(false)}
              />
              <TextButton
                label="Apply"
                tone="ground"
                onPress={() => {
                  setUseCustomDates(true);
                  setShowDatePickerModal(false);
                }}
              />
            </View>
          </View>
        </View>
      </Modal>

    <StatusBar style="dark" />
    <Toast />
    </View>
  );
});;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.paper,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(27, 26, 58, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },

  modalContent: {
    backgroundColor: colors.card,
    borderRadius: radius.group,
    paddingTop: 20,
    paddingHorizontal: 20,
    paddingBottom: 8,
    width: '90%',
    maxHeight: '80%',
  },

  modalTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 18,
    color: colors.ink,
    marginBottom: 15,
    textAlign: 'center',
  },

  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 8,
  },
});
