import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts, tabularNums } from './theme';
import { dataCopy } from './copy';
import { Group, TextButton, partStyles } from './parts';

// What Health Connect holds and what of it reached the server, from the
// summary of the last sync.
export default function DataPanel({ summary, nowMs, onAllowPermissions, onOpenHealthConnect }) {
  const [showEmpty, setShowEmpty] = React.useState(false);
  const copy = dataCopy(summary, nowMs);

  return (
    <View>
      <View style={styles.intro}>
        <Text style={partStyles.lead}>{copy.lead}</Text>
        {!!copy.range && <Text style={[partStyles.note, styles.range]}>{copy.range}</Text>}
      </View>

      {copy.rows.length > 0 && (
        <Group style={styles.group}>
          {copy.rows.map((row, index) => (
            <View key={row.recordType} style={[styles.row, index > 0 && styles.rowDivider]}>
              <View style={styles.rowLine}>
                <Text style={styles.name}>{row.label}</Text>
                <Text style={styles.count}>{row.count}</Text>
              </View>
              {!!row.sub && <Text style={[partStyles.note, styles.under]}>{row.sub}</Text>}
              {!!row.problem && <Text style={[partStyles.problemNote, styles.under]}>{row.problem}</Text>}
            </View>
          ))}
        </Group>
      )}

      <View style={styles.outro}>
        {!!copy.notAllowed && (
          <View style={styles.block}>
            <Text style={partStyles.note}>{copy.notAllowed}</Text>
            <TextButton label="Allow in Health Connect" onPress={onAllowPermissions} style={partStyles.leftButton} />
          </View>
        )}

        {!!copy.empty && (
          <View style={styles.block}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showEmpty }}
              onPress={() => setShowEmpty(!showEmpty)}
              style={styles.emptyButton}
            >
              <Text style={styles.emptyLabel}>{copy.empty.label}</Text>
            </Pressable>
            {showEmpty && <Text style={[partStyles.note, styles.emptyNames]}>{copy.empty.names}</Text>}
          </View>
        )}

        <TextButton label="Open Health Connect" onPress={onOpenHealthConnect} style={partStyles.leftButton} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  intro: {
    paddingHorizontal: 4,
  },
  range: {
    marginTop: 2,
  },
  group: {
    marginTop: 12,
  },
  row: {
    paddingVertical: 12,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  rowLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  name: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 20,
    color: colors.ink,
  },
  count: {
    marginLeft: 12,
    textAlign: 'right',
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 20,
    color: colors.ink,
    fontVariant: tabularNums,
  },
  under: {
    marginTop: 2,
  },
  outro: {
    paddingHorizontal: 4,
    marginTop: 12,
    marginBottom: 20,
  },
  block: {
    marginBottom: 6,
  },
  emptyButton: {
    minHeight: 44,
    justifyContent: 'center',
  },
  emptyLabel: {
    fontFamily: fonts.medium,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.ground,
  },
  emptyNames: {
    marginBottom: 6,
  },
});
