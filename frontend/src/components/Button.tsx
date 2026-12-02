import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { colors, fonts, sizes } from '../theme';

type Props = {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'secondary';
};

export function Button({ label, onPress, loading = false, disabled = false, variant = 'primary' }: Props) {
  const secondary = variant === 'secondary';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={(state) => [
        styles.base,
        secondary && styles.secondary,
        isActive(state) && styles.active,
        disabled && styles.disabled,
      ]}
    >
      {(state) =>
        loading ? (
          <ActivityIndicator color={isActive(state) ? (secondary ? colors.surface : colors.accent) : colors.primary} />
        ) : (
          <Text
            style={[
              styles.label,
              secondary && styles.secondaryLabel,
              isActive(state) && (secondary ? styles.secondaryActiveLabel : styles.activeLabel),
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
  base: {
    height: sizes.control,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  // Outlined, for actions next to a primary button or on their own in a card.
  secondary: {
    borderWidth: sizes.border,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  active: {
    backgroundColor: colors.primary,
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
  secondaryLabel: {
    fontFamily: fonts.bold,
    letterSpacing: 0,
    textTransform: 'none',
  },
  secondaryActiveLabel: {
    color: colors.surface,
  },
});
