import React from 'react';
import {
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
import { afterLine, cardCopy, formatCount, hourWord, topTypes } from './format';
import { Group, PrimaryButton, Row, RowValue, TextButton, Toggle, partStyles, useReduceMotion } from './parts';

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
  const shownHours = hoursDraft === null ? savedHours : hoursDraft;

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
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                  maxFontSizeMultiplier={1.3}
                  style={styles.chipNumber}
                >
                  {formatCount(chip.sent)}
                </Text>
                <Text numberOfLines={3} style={styles.chipLabel}>{chip.label}</Text>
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
            value={shownHours}
            onChangeText={(text) => {
              setHoursDraft(text);
              onChangeSyncHours(text);
            }}
            onBlur={() => setHoursDraft(null)}
          />
          <Text style={styles.hoursWord}>{hourWord(shownHours)}</Text>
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
          <Toggle accessibilityLabel="Full 30-day sync" value={fullSyncMode} onValueChange={onToggleFullSync} />
        </Row>

        <Row label="Send crash reports">
          <Toggle accessibilityLabel="Send crash reports" value={sentryEnabled} onValueChange={onToggleSentry} />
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
    // Stretch, so a chip with a one-line label is as tall as one with two.
    alignItems: 'stretch',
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
    lineHeight: 16,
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
