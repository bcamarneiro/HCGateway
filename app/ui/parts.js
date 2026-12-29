import React from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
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
// `wrapLabel` is for a long label next to a small control: the label wraps
// instead of pushing the control off the row.
export function Row({ label, children, first, below, onPress, flush, wrapLabel }) {
  const line = (
    <View style={[styles.rowLine, flush && styles.rowLineFlush]}>
      <Text style={[styles.rowLabel, wrapLabel && styles.rowLabelWrap]}>{label}</Text>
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
  return <Text style={styles.rowValue}>{children}</Text>;
}

// The small round mark in front of a check. The colour is never alone: the
// row next to it says the same in words. 'ok' is filled in the ground colour,
// 'problem' in the problem colour, 'waiting' is grey and 'running' a grey ring.
export function StateDot({ state, style }) {
  return (
    <View
      accessible={false}
      importantForAccessibility="no"
      style={[
        styles.stateDot,
        state === 'ok' && styles.stateDotOk,
        state === 'problem' && styles.stateDotProblem,
        state === 'running' && styles.stateDotRunning,
        style,
      ]}
    />
  );
}

// true, false, or null while the system has not answered yet.
export function useReduceMotion() {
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

const TOGGLE_WIDTH = 42;
const TOGGLE_HEIGHT = 24;
const TOGGLE_INSET = 2;
const TOGGLE_THUMB = 20;
const TOGGLE_TRAVEL = TOGGLE_WIDTH - TOGGLE_THUMB - 2 * TOGGLE_INSET;
const TOGGLE_MS = 140;
// Grows the 42x24 pill to a 50x44 touch target.
const TOGGLE_HIT_SLOP = { top: 10, bottom: 10, left: 4, right: 4 };

// The on/off pill. The thumb slides and the "on" colour fades in over the
// "off" track, both on the native driver; with reduced motion they jump.
export function Toggle({ value, onValueChange, disabled, accessibilityLabel }) {
  const on = !!value;
  const reduceMotion = useReduceMotion();
  const position = React.useRef(new Animated.Value(on ? 1 : 0)).current;
  const shown = React.useRef(on);

  React.useEffect(() => {
    if (shown.current === on) return undefined;
    shown.current = on;
    // Only animate once the system has said motion is fine.
    if (reduceMotion !== false) {
      position.setValue(on ? 1 : 0);
      return undefined;
    }
    const slide = Animated.timing(position, { toValue: on ? 1 : 0, duration: TOGGLE_MS, useNativeDriver: true });
    slide.start();
    return () => slide.stop();
  }, [on, reduceMotion, position]);

  const thumbX = position.interpolate({ inputRange: [0, 1], outputRange: [0, TOGGLE_TRAVEL] });

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: on, disabled: !!disabled }}
      disabled={disabled}
      hitSlop={TOGGLE_HIT_SLOP}
      onPress={() => { if (onValueChange) onValueChange(!on); }}
      style={[styles.toggle, disabled && styles.disabled]}
    >
      <Animated.View style={[styles.toggleOn, { opacity: position }]} />
      <Animated.View style={[styles.toggleThumb, { transform: [{ translateX: thumbX }] }]} />
    </Pressable>
  );
}

export const partStyles = StyleSheet.create({
  // The sentence that opens a panel.
  lead: {
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 21,
    color: colors.ink,
  },
  // Quiet text under a title or a lead.
  note: {
    fontFamily: fonts.regular,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.muted,
  },
  // The same size, for something that went wrong.
  problemNote: {
    fontFamily: fonts.regular,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.problem,
  },
  // A text button that starts at the left edge of the text above it.
  leftButton: {
    alignSelf: 'flex-start',
    alignItems: 'flex-start',
    paddingHorizontal: 0,
  },
  // Shared by the text inputs that sit at the right of a row.
  rowInput: {
    flex: 1,
    minWidth: 0,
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

  toggle: {
    width: TOGGLE_WIDTH,
    height: TOGGLE_HEIGHT,
    borderRadius: TOGGLE_HEIGHT / 2,
    backgroundColor: colors.switchOff,
    overflow: 'hidden',
  },
  toggleOn: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: TOGGLE_HEIGHT / 2,
    backgroundColor: colors.ground,
  },
  toggleThumb: {
    position: 'absolute',
    top: TOGGLE_INSET,
    left: TOGGLE_INSET,
    width: TOGGLE_THUMB,
    height: TOGGLE_THUMB,
    borderRadius: TOGGLE_THUMB / 2,
    backgroundColor: colors.card,
  },

  stateDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.switchOff,
  },
  stateDotOk: {
    backgroundColor: colors.ground,
  },
  stateDotProblem: {
    backgroundColor: colors.problem,
  },
  stateDotRunning: {
    backgroundColor: 'transparent',
    borderWidth: 2,
    borderColor: colors.switchOff,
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
    // Said out loud, because the web preview would shrink it otherwise.
    flexShrink: 0,
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.ink,
  },
  rowLabelWrap: {
    flexShrink: 1,
    marginRight: 12,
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
