import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts, size } from './theme';
import { checksTabLabel } from './copy';

export const TABS = [
  { id: 'data', label: 'Data' },
  { id: 'syncs', label: 'Syncs' },
  { id: 'checks', label: 'Checks' },
  { id: 'settings', label: 'Settings' },
];

// The segmented control under the card. `problems` is how many checks found
// a problem: the Checks segment then carries a dot, and says so in its label.
export default function Tabs({ selected, onSelect, problems }) {
  return (
    <View accessibilityRole="tablist" style={styles.track}>
      {TABS.map((tab) => {
        const isSelected = tab.id === selected;
        const flagged = tab.id === 'checks' && problems > 0;
        return (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityLabel={tab.id === 'checks' ? checksTabLabel(problems) : tab.label}
            accessibilityState={{ selected: isSelected }}
            onPress={() => onSelect(tab.id)}
            style={[styles.segment, isSelected && styles.segmentSelected]}
          >
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
              style={[styles.label, isSelected && styles.labelSelected]}
            >
              {tab.label}
            </Text>
            {flagged && <View style={styles.dot} />}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    backgroundColor: colors.chip,
    borderRadius: (size.touch + 6) / 2,
    padding: 3,
  },
  segment: {
    flex: 1,
    minHeight: size.touch,
    borderRadius: size.touch / 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  segmentSelected: {
    backgroundColor: colors.card,
  },
  label: {
    fontFamily: fonts.medium,
    fontSize: 14,
    color: colors.muted,
  },
  labelSelected: {
    color: colors.ink,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    marginLeft: 5,
    backgroundColor: colors.problem,
  },
});
