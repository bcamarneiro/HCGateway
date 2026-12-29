import React from 'react';
import {
  AccessibilityInfo,
  Animated,
  Image,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { colors, fonts, radius, space, tabularNums } from './theme';
import { afterLine, cardCopy, formatCount, topTypes } from './format';
import { Group, PrimaryButton, Row, RowValue, TextButton, ThemedSwitch, partStyles } from './parts';

const DOTS = [0, 1, 2, 3, 4];
const DIM = 0.35;
const STEP_MS = 160;

// true, false, or null while the system has not answered yet.
function useReduceMotion() {
  const [reduce, setReduce] = React.useState(null);
  React.useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => { if (alive) setReduce(!!value); })
      .catch(() => { if (alive) setReduce(true); });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => setReduce(!!value));
    return () => {
      alive = false;
      if (subscription && subscription.remove) subscription.remove();
    };
  }, []);
  return reduce;
}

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
    dots.forEach((dot) => dot.setValue(DIM));
    const loop = Animated.loop(
      Animated.sequence([
        ...dots.map((dot) => Animated.timing(dot, { toValue: 1, duration: STEP_MS, useNativeDriver: true })),
        Animated.delay(STEP_MS * 2),
        Animated.parallel(
          dots.map((dot) => Animated.timing(dot, { toValue: DIM, duration: STEP_MS, useNativeDriver: true })),
        ),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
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

export default function HomeScreen({
  syncing,
  progress,
  summary,
  lastSyncMs,
  now,
  taskDelay,
  apiBase,
  fullSyncMode,
  showSyncWarning,
  sentryEnabled,
  dateRangeApplied,
  dateRangeLabel,
  onSync,
  onChangeApiBase,
  onChangeSyncHours,
  onToggleFullSync,
  onCancelSyncWarning,
  onConfirmSyncWarning,
  onToggleSentry,
  onOpenDateRange,
  onLogout,
}) {
  const nowMs = useNow(now);
  // What is being typed in "Sync every". null means: show the saved interval.
  const [hoursDraft, setHoursDraft] = React.useState(null);

  const copy = cardCopy({ syncing, progress, summary, lastSyncMs, nowMs });
  const after = afterLine(summary, taskDelay);
  const chips = topTypes(summary && summary.results, 3);
  const savedHours = (taskDelay / (1000 * 60 * 60)).toString();

  let buttonLabel = 'Sync now';
  if (syncing) buttonLabel = 'Syncing…';
  else if (dateRangeApplied) buttonLabel = 'Sync selected dates';

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.card}>
        <Text style={styles.appLabel}>HCGateway</Text>
        <Text style={styles.headline}>{copy.headline}</Text>
        <Text style={styles.subline}>{copy.subline}</Text>
        <Way moving={!!syncing} />
        <PrimaryButton onGround label={buttonLabel} disabled={!!syncing} onPress={onSync} />
      </View>

      {!!after && <Text style={styles.after}>{after}</Text>}
      {!after && <View style={styles.afterGap} />}

      {chips.length > 0 && (
        <View style={styles.chips}>
          {[0, 1, 2].map((slot) => {
            const chip = chips[slot];
            // An empty slot keeps the three-column width.
            if (!chip) return <View key={slot} style={styles.chipSlot} />;
            return (
              <View key={slot} style={[styles.chipSlot, styles.chip]}>
                <Text numberOfLines={1} style={styles.chipNumber}>{formatCount(chip.sent)}</Text>
                <Text numberOfLines={1} style={styles.chipLabel}>{chip.label}</Text>
              </View>
            );
          })}
        </View>
      )}

      <Group style={styles.settings}>
        <Row first flush label="Server">
          <TextInput
            accessibilityLabel="Server"
            style={partStyles.rowInput}
            placeholder="https://"
            placeholderTextColor={colors.placeholder}
            underlineColorAndroid="transparent"
            defaultValue={apiBase}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            onChangeText={onChangeApiBase}
          />
        </Row>

        <Row flush label="Sync every">
          <TextInput
            accessibilityLabel="Sync every, in hours"
            style={[partStyles.rowInput, styles.hoursInput]}
            underlineColorAndroid="transparent"
            keyboardType="numeric"
            value={hoursDraft === null ? savedHours : hoursDraft}
            onChangeText={(text) => {
              setHoursDraft(text);
              onChangeSyncHours(text);
            }}
            onBlur={() => setHoursDraft(null)}
          />
          <Text style={styles.hoursWord}>hours</Text>
        </Row>

        <Row
          label="Full 30-day sync"
          below={showSyncWarning && (
            <View style={styles.warning}>
              <Text style={styles.warningText}>
                Warning: Incremental sync only syncs data since the last sync. You may miss data if the app stops abruptly.
              </Text>
              <View style={styles.warningButtons}>
                <TextButton label="Cancel" tone="muted" onPress={onCancelSyncWarning} />
                <TextButton label="Continue" tone="ground" onPress={onConfirmSyncWarning} />
              </View>
            </View>
          )}
        >
          <ThemedSwitch accessibilityLabel="Full 30-day sync" value={fullSyncMode} onValueChange={onToggleFullSync} />
        </Row>

        <Row label="Send crash reports">
          <ThemedSwitch accessibilityLabel="Send crash reports" value={sentryEnabled} onValueChange={onToggleSentry} />
        </Row>

        <Row label="Sync a date range" onPress={onOpenDateRange}>
          <RowValue>{dateRangeApplied && dateRangeLabel ? dateRangeLabel : 'Select dates'}</RowValue>
        </Row>
      </Group>

      <TextButton label="Log out" tone="muted" onPress={onLogout} style={styles.logout} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.paper,
  },
  content: {
    paddingHorizontal: space.screen,
    // The status bar is drawn over the app, so the content starts below it.
    paddingTop: (StatusBar.currentHeight || 24) + 10,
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

  after: {
    marginTop: 12,
    marginBottom: 16,
    textAlign: 'center',
    fontFamily: fonts.regular,
    fontSize: 13.5,
    color: colors.muted,
    fontVariant: tabularNums,
  },
  afterGap: {
    height: 16,
  },

  chips: {
    flexDirection: 'row',
    gap: 8,
  },
  chipSlot: {
    flex: 1,
  },
  chip: {
    backgroundColor: colors.chip,
    borderRadius: radius.chip,
    paddingTop: 11,
    paddingHorizontal: 12,
    paddingBottom: 10,
  },
  chipNumber: {
    fontFamily: fonts.semiBold,
    fontSize: 23,
    color: colors.ink,
    fontVariant: tabularNums,
  },
  chipLabel: {
    fontFamily: fonts.regular,
    fontSize: 12.5,
    color: colors.muted,
  },

  settings: {
    marginTop: 14,
  },
  hoursInput: {
    fontVariant: tabularNums,
  },
  hoursWord: {
    marginLeft: 5,
    fontFamily: fonts.medium,
    fontSize: 15,
    color: colors.ground,
  },
  warning: {
    paddingBottom: 6,
  },
  warningText: {
    fontFamily: fonts.regular,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.muted,
  },
  warningButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginRight: -12,
  },

  logout: {
    alignSelf: 'center',
    marginTop: 18,
    marginBottom: 28,
  },
});
