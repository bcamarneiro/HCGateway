import React from 'react';
import {
  Animated,
  Image,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { colors, fonts, radius, space, tabularNums } from './theme';
import { afterLine, cardCopy } from './format';
import { problemLine } from './copy';
import { PrimaryButton, useReduceMotion } from './parts';
import Tabs from './Tabs';
import DataPanel from './DataPanel';
import SyncsPanel from './SyncsPanel';
import ChecksPanel from './ChecksPanel';
import SettingsPanel from './SettingsPanel';

const DOTS = [0, 1, 2, 3, 4];
const DIM = 0.35;
const STEP_MS = 160;

// Phone at the left, house at the right, five dots on the way. While `moving`
// the dots light up one after the other, from the phone to the house.
function Way({ moving }) {
  const reduceMotion = useReduceMotion();
  const dots = React.useRef(DOTS.map(() => new Animated.Value(1))).current;
  // Only animate once the system has said motion is fine.
  const animate = moving && reduceMotion === false;

  React.useEffect(() => {
    if (!animate) {
      dots.forEach((dot) => dot.setValue(1));
      return undefined;
    }
    // Not Animated.loop: it resets its children before each pass, and a reset
    // puts every value back to the one it was created with, which is "lit".
    // Each pass is a fresh sequence instead, restarted from its own callback.
    let alive = true;
    let pass = null;
    const run = () => {
      dots.forEach((dot) => dot.setValue(DIM));
      pass = Animated.sequence([
        ...dots.map((dot) => Animated.timing(dot, { toValue: 1, duration: STEP_MS, useNativeDriver: true })),
        Animated.delay(STEP_MS * 2),
      ]);
      pass.start(({ finished }) => {
        if (finished && alive) run();
      });
    };
    run();
    return () => {
      alive = false;
      if (pass) pass.stop();
      dots.forEach((dot) => dot.setValue(1));
    };
  }, [animate, dots]);

  return (
    <View style={styles.way} accessible={false} importantForAccessibility="no-hide-descendants">
      <Image source={require('../assets/way-phone.png')} style={styles.wayPhone} />
      <View style={styles.wayDots}>
        {dots.map((dot, index) => (
          <Animated.View key={DOTS[index]} style={[styles.dot, { opacity: dot }]} />
        ))}
      </View>
      <Image source={require('../assets/way-house.png')} style={styles.wayHouse} />
    </View>
  );
}

// Re-renders about once a minute so "12 minutes ago" keeps up, unless the
// caller fixes the time with the `now` prop.
function useNow(fixed) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (fixed !== undefined) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 30 * 1000);
    return () => clearInterval(timer);
  }, [fixed]);
  return fixed !== undefined ? fixed : Math.max(now, Date.now());
}

// The card is the one loud thing. Under it: one sentence about what arrived,
// one more only when a check found a problem, and four quiet panels.
// `initialTab` is for previews; the screen itself always opens on Data.
export default function HomeScreen({
  syncing,
  progress,
  summary,
  lastSyncMs,
  history,
  nextSyncMs,
  checks,
  checksRunning,
  checkedAt,
  now,
  initialTab = 'data',
  taskDelay,
  dateRangeApplied,
  onSync,
  onCheckAgain,
  onAllowPermissions,
  onOpenHealthConnect,
  ...settings
}) {
  const nowMs = useNow(now);
  const [tab, setTab] = React.useState(initialTab);

  const copy = cardCopy({ syncing, progress, summary, lastSyncMs, history, nowMs, intervalMs: taskDelay });
  const after = afterLine(summary, taskDelay, { nextSyncMs, nowMs });
  const problems = (Array.isArray(checks) ? checks : []).filter((check) => check.state === 'problem').length;
  const problem = problemLine(problems);

  let buttonLabel = 'Sync now';
  if (syncing) buttonLabel = 'Syncing…';
  else if (dateRangeApplied) buttonLabel = 'Sync selected dates';

  return (
    <View style={styles.frame}>
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.card}>
        <Text style={styles.appLabel}>HCGateway</Text>
        <Text style={styles.headline}>{copy.headline}</Text>
        <Text style={styles.subline}>{copy.subline}</Text>
        {!!copy.detail && <Text style={[styles.subline, styles.sublineDetail]}>{copy.detail}</Text>}
        <Way moving={!!syncing} />
        <PrimaryButton onGround label={buttonLabel} disabled={!!syncing} onPress={onSync} />
      </View>

      <View style={styles.lines}>
        {!!after && <Text style={styles.after}>{after}</Text>}
        {!!problem && (
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Opens Checks"
            onPress={() => setTab('checks')}
            style={styles.problemButton}
          >
            <Text style={styles.problem}>{problem}</Text>
          </Pressable>
        )}
      </View>

      <Tabs selected={tab} onSelect={setTab} problems={problems} />

      <View style={styles.panel}>
        {tab === 'data' && (
          <DataPanel
            summary={summary}
            nowMs={nowMs}
            onAllowPermissions={onAllowPermissions}
            onOpenHealthConnect={onOpenHealthConnect}
          />
        )}
        {tab === 'syncs' && (
          <SyncsPanel history={history} syncing={syncing} nextSyncMs={nextSyncMs} nowMs={nowMs} taskDelay={taskDelay} />
        )}
        {tab === 'checks' && (
          <ChecksPanel
            checks={checks}
            running={checksRunning}
            checkedAt={checkedAt}
            nowMs={nowMs}
            onCheckAgain={onCheckAgain}
            onAllowPermissions={onAllowPermissions}
          />
        )}
        {tab === 'settings' && (
          <SettingsPanel taskDelay={taskDelay} dateRangeApplied={dateRangeApplied} {...settings} />
        )}
      </View>
    </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  // The status bar is drawn over the app. The frame keeps that strip clear, so
  // what scrolls never passes under the clock and the icons.
  frame: {
    flex: 1,
    backgroundColor: colors.paper,
    paddingTop: StatusBar.currentHeight || 24,
  },
  screen: {
    flex: 1,
  },
  content: {
    paddingHorizontal: space.screen,
    paddingTop: 10,
  },

  card: {
    backgroundColor: colors.ground,
    borderRadius: radius.card,
    paddingTop: 20,
    paddingHorizontal: 22,
    paddingBottom: 22,
  },
  appLabel: {
    fontFamily: fonts.medium,
    fontSize: 14,
    color: colors.card,
    opacity: 0.85,
    marginBottom: 10,
  },
  headline: {
    fontFamily: fonts.semiBold,
    fontSize: 29,
    lineHeight: 33,
    letterSpacing: -0.4,
    color: colors.card,
  },
  subline: {
    marginTop: 6,
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.card,
    opacity: 0.9,
    fontVariant: tabularNums,
  },

  way: {
    height: 58,
    marginTop: 16,
    marginBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
  },
  wayPhone: {
    width: 32,
    height: 48,
  },
  wayHouse: {
    width: 52,
    height: 48,
  },
  wayDots: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: colors.dot,
  },

  sublineDetail: {
    marginTop: 2,
  },

  lines: {
    paddingTop: 12,
    paddingBottom: 14,
    paddingHorizontal: 4,
    alignItems: 'center',
  },
  after: {
    textAlign: 'center',
    fontFamily: fonts.regular,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.muted,
    fontVariant: tabularNums,
  },
  problemButton: {
    minHeight: 44,
    justifyContent: 'center',
    marginBottom: -8,
  },
  problem: {
    textAlign: 'center',
    fontFamily: fonts.medium,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.problem,
  },

  panel: {
    marginTop: 14,
  },
});
