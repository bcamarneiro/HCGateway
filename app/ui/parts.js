import React from 'react';
import { StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { colors, fonts, radius, size } from './theme';

// The pill button. `onGround` is the white one that sits on the blue card.
export function PrimaryButton({ label, onPress, disabled, onGround, style }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      activeOpacity={0.8}
      disabled={disabled}
      onPress={onPress}
      style={[styles.primary, onGround ? styles.primaryOnGround : styles.primaryOnPaper, disabled && styles.disabled, style]}
    >
      <Text style={[styles.primaryLabel, { color: onGround ? colors.ground : colors.card }]}>{label}</Text>
    </TouchableOpacity>
  );
}

// A button that is only words. `tone` is 'ground' or 'muted'.
export function TextButton({ label, onPress, tone = 'ground', style, labelStyle }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      activeOpacity={0.6}
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
      onPress={onPress}
      style={[styles.textButton, style]}
    >
      <Text style={[styles.textButtonLabel, { color: tone === 'muted' ? colors.muted : colors.ground }, labelStyle]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

// The white rounded box that holds settings rows or inputs.
export function Group({ children, style }) {
  return <View style={[styles.group, style]}>{children}</View>;
}

// One row of a group: a label at the left, whatever is passed at the right.
// `first` leaves out the hairline above; `below` renders under the row, inside
// the same block. With `onPress` the whole row is a button. `flush` drops the
// vertical padding, for rows whose right side is a full-height text input.
export function Row({ label, children, first, below, onPress, flush }) {
  const line = (
    <View style={[styles.rowLine, flush && styles.rowLineFlush]}>
      <Text style={styles.rowLabel}>{label}</Text>
      {children}
    </View>
  );
  return (
    <View style={!first && styles.rowDivider}>
      {onPress ? (
        <TouchableOpacity accessibilityRole="button" activeOpacity={0.6} onPress={onPress}>
          {line}
        </TouchableOpacity>
      ) : line}
      {below}
    </View>
  );
}

// The value at the right of a row, when it is plain text.
export function RowValue({ children }) {
  return <Text numberOfLines={1} style={styles.rowValue}>{children}</Text>;
}

export function ThemedSwitch({ value, onValueChange, accessibilityLabel }) {
  return (
    <Switch
      accessibilityLabel={accessibilityLabel}
      value={!!value}
      onValueChange={onValueChange}
      trackColor={{ false: colors.switchOff, true: colors.ground }}
      thumbColor={colors.card}
    />
  );
}

export const partStyles = StyleSheet.create({
  // Shared by the text inputs that sit at the right of a row.
  rowInput: {
    flex: 1,
    minHeight: 48,
    marginLeft: 12,
    paddingVertical: 0,
    paddingHorizontal: 0,
    textAlign: 'right',
    fontFamily: fonts.medium,
    fontSize: 15,
    color: colors.ground,
  },
});

const styles = StyleSheet.create({
  primary: {
    height: size.buttonHeight,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  primaryOnGround: {
    backgroundColor: colors.card,
  },
  primaryOnPaper: {
    backgroundColor: colors.ground,
  },
  primaryLabel: {
    fontFamily: fonts.semiBold,
    fontSize: 16,
  },
  disabled: {
    opacity: 0.7,
  },

  textButton: {
    minHeight: size.touch,
    minWidth: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  textButtonLabel: {
    fontFamily: fonts.medium,
    fontSize: 15,
  },

  group: {
    backgroundColor: colors.card,
    borderRadius: radius.group,
    paddingHorizontal: 16,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  rowLine: {
    minHeight: 48,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowLineFlush: {
    paddingVertical: 0,
  },
  rowLabel: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.ink,
  },
  rowValue: {
    flexShrink: 1,
    marginLeft: 12,
    textAlign: 'right',
    fontFamily: fonts.medium,
    fontSize: 15,
    color: colors.ground,
  },
});
