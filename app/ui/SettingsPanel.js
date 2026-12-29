import React from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, fonts, tabularNums } from './theme';
import { hourWord } from './format';
import { Group, Row, RowValue, TextButton, Toggle, partStyles } from './parts';

// The settings rows, as they were on the old screen.
export default function SettingsPanel({
  taskDelay,
  apiBase,
  fullSyncMode,
  showSyncWarning,
  sentryEnabled,
  stallAlerts,
  dateRangeApplied,
  dateRangeLabel,
  onChangeApiBase,
  onChangeSyncHours,
  onToggleFullSync,
  onCancelSyncWarning,
  onConfirmSyncWarning,
  onToggleSentry,
  onToggleStallAlerts,
  onOpenDateRange,
  onLogout,
}) {
  // What is being typed in "Sync every". null means: show the saved interval.
  const [hoursDraft, setHoursDraft] = React.useState(null);
  const savedHours = (taskDelay / (1000 * 60 * 60)).toString();
  const shownHours = hoursDraft === null ? savedHours : hoursDraft;

  return (
    <View>
      <Group>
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

        <Row wrapLabel label="Alert me when syncing stops">
          <Toggle accessibilityLabel="Alert me when syncing stops" value={!!stallAlerts} onValueChange={onToggleStallAlerts} />
        </Row>

        <Row label="Send crash reports">
          <Toggle accessibilityLabel="Send crash reports" value={sentryEnabled} onValueChange={onToggleSentry} />
        </Row>

        <Row label="Sync a date range" onPress={onOpenDateRange}>
          <RowValue>{dateRangeApplied && dateRangeLabel ? dateRangeLabel : 'Select dates'}</RowValue>
        </Row>
      </Group>

      <TextButton label="Log out" tone="muted" onPress={onLogout} style={styles.logout} />
    </View>
  );
}

const styles = StyleSheet.create({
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
