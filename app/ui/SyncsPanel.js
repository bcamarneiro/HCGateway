import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts, tabularNums } from './theme';
import { runCopy, syncsLead } from './copy';
import { Group, TextButton, partStyles } from './parts';

const SHOWN_AT_FIRST = 10;

function Run({ entry, nowMs, first }) {
  const [open, setOpen] = React.useState(false);
  const copy = runCopy(entry, nowMs);
  const lineStyle = (line) => (line.tone === 'problem' ? partStyles.problemNote : partStyles.note);

  const body = (
    <View style={styles.run}>
      <View style={styles.runLine}>
        <Text style={styles.title}>{copy.title}</Text>
        {copy.count !== null && <Text style={styles.count}>{copy.count}</Text>}
      </View>
      {copy.lines.map((line) => (
        <Text key={line.text} style={[lineStyle(line), styles.under]}>{line.text}</Text>
      ))}
      {open && (
        <View style={styles.details}>
          {copy.details.map((line) => (
            <Text key={line.text} style={[lineStyle(line), styles.under]}>{line.text}</Text>
          ))}
        </View>
      )}
    </View>
  );

  return (
    <View style={!first && styles.divider}>
      {copy.details.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(!open)}
        >
          {body}
        </Pressable>
      ) : body}
    </View>
  );
}

// The past runs, newest first.
export default function SyncsPanel({ history, syncing, nextSyncMs, nowMs, taskDelay }) {
  const [showAll, setShowAll] = React.useState(false);
  const runs = Array.isArray(history) ? history : [];
  const shown = showAll ? runs : runs.slice(0, SHOWN_AT_FIRST);
  const lead = syncsLead({ syncing, nextSyncMs, nowMs, intervalMs: taskDelay });
  const canOpen = runs.some((entry) => entry.outcome === 'ok' || entry.outcome === 'partial');

  return (
    <View style={styles.panel}>
      <View style={styles.intro}>
        {!!lead && <Text style={partStyles.lead}>{lead}</Text>}
        {runs.length === 0 && (
          <Text style={[partStyles.note, styles.gap]}>No syncs recorded yet. They show up here from now on.</Text>
        )}
        {canOpen && <Text style={[partStyles.note, styles.gap]}>Press a sync to see what it read.</Text>}
      </View>

      {shown.length > 0 && (
        <Group style={styles.group}>
          {shown.map((entry, index) => (
            <Run key={entry.startedAt} entry={entry} nowMs={nowMs} first={index === 0} />
          ))}
        </Group>
      )}

      {runs.length > shown.length && (
        <TextButton label="Show older" onPress={() => setShowAll(true)} style={[partStyles.leftButton, styles.older]} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    marginBottom: 20,
  },
  intro: {
    paddingHorizontal: 4,
  },
  gap: {
    marginTop: 2,
  },
  group: {
    marginTop: 12,
  },
  divider: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  run: {
    paddingVertical: 12,
  },
  runLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  title: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 20,
    color: colors.ink,
    fontVariant: tabularNums,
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
  details: {
    marginTop: 6,
  },
  older: {
    marginLeft: 4,
    marginTop: 4,
  },
});
