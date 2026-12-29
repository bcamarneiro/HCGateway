import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from './theme';
import { checksFooter } from './copy';
import { Group, StateDot, TextButton, partStyles } from './parts';

const STATE_WORDS = { ok: 'Fine', problem: 'Problem', waiting: 'Waiting', running: 'Checking' };

// One row per check: does the connection work end to end?
export default function ChecksPanel({ checks, running, checkedAt, nowMs, onCheckAgain, onAllowPermissions }) {
  const rows = Array.isArray(checks) ? checks : [];

  return (
    <View style={styles.panel}>
      <Group>
        {rows.map((check, index) => (
          <View key={check.id} style={[styles.row, index > 0 && styles.divider]}>
            <StateDot state={check.state} style={styles.dot} />
            <View style={styles.words}>
              <Text
                accessibilityLabel={`${STATE_WORDS[check.state] || STATE_WORDS.waiting}. ${check.title}.`}
                style={styles.title}
              >
                {check.title}
              </Text>
              <Text style={[check.state === 'problem' ? partStyles.problemNote : partStyles.note, styles.detail]}>
                {check.detail}
              </Text>
              {check.id === 'permissions' && check.state === 'problem' && (
                <TextButton label="Allow in Health Connect" onPress={onAllowPermissions} style={partStyles.leftButton} />
              )}
            </View>
          </View>
        ))}
      </Group>

      <View style={styles.footer}>
        <Text style={partStyles.note}>{checksFooter({ running, checkedAt, nowMs })}</Text>
        {!running && <TextButton label="Check again" onPress={onCheckAgain} style={partStyles.leftButton} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    marginBottom: 20,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 12,
  },
  divider: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  dot: {
    marginTop: 5,
    marginRight: 12,
  },
  words: {
    flex: 1,
  },
  title: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 20,
    color: colors.ink,
  },
  detail: {
    marginTop: 2,
  },
  footer: {
    paddingHorizontal: 4,
    marginTop: 12,
  },
});
