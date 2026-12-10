import { Ref } from 'react';
import { ActivityIndicator, Pressable, PressableInstance, StyleSheet, Text } from 'react-native';

import { colors, fonts, sizes } from '../theme';

type Props = {
  ref?: Ref<PressableInstance>;
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  // `danger`: red, for the button that confirms a removal or a cancellation.
  variant?: 'primary' | 'secondary' | 'danger';
};

export function Button({ ref, label, onPress, loading = false, disabled = false, variant = 'primary' }: Props) {
  const secondary = variant === 'secondary';
  const danger = variant === 'danger';

  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      aria-disabled={disabled || loading}
      aria-busy={loading}
      disabled={disabled || loading}
      onPress={onPress}
      style={(state) => [
        styles.base,
        secondary && styles.secondary,
        danger && styles.danger,
        isActive(state) && (danger ? styles.dangerActive : styles.active),
        disabled && styles.disabled,
      ]}
    >
      {(state) =>
        loading ? (
          <ActivityIndicator color={danger ? (isActive(state) ? colors.error : colors.surface) : isActive(state) ? colors.accent : colors.primary} />
        ) : (
          <Text
            style={[
              styles.label,
              danger && styles.dangerLabel,
              isActive(state) && (danger ? styles.dangerActiveLabel : styles.activeLabel),
            ]}
          >
            {label}
          </Text>
        )
      }
    </Pressable>
  );
}

// `hovered` only exists on web.
function isActive(state: { pressed: boolean; hovered?: boolean }) {
  return state.pressed || state.hovered === true;
}

const styles = StyleSheet.create({
  // The border is there from the start, so the hover outline does not move the label.
  base: {
    height: sizes.control,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: colors.accent,
  },
  // Outlined, for actions next to a primary button or on their own in a card.
  secondary: {
    borderWidth: sizes.border,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  // Dark with a lemon outline, so the button stays visible on the teal sections too.
  active: {
    borderWidth: 2,
    borderColor: colors.accent,
    backgroundColor: colors.primaryDark,
  },
  danger: {
    backgroundColor: colors.error,
  },
  // Inverted like the other buttons: white with a red outline.
  dangerActive: {
    borderColor: colors.error,
    backgroundColor: colors.surface,
  },
  disabled: {
    opacity: 0.5,
  },
  label: {
    fontFamily: fonts.extrabold,
    fontSize: 15,
    letterSpacing: 0.75,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  activeLabel: {
    color: colors.accent,
  },
  dangerLabel: {
    color: colors.surface,
  },
  dangerActiveLabel: {
    color: colors.error,
  },
});
