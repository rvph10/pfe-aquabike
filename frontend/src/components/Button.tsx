import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { colors, fonts, sizes } from '../theme';

type Props = {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
};

export function Button({ label, onPress, loading = false, disabled = false }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={(state) => [styles.base, isActive(state) && styles.active, disabled && styles.disabled]}
    >
      {(state) =>
        loading ? (
          <ActivityIndicator color={isActive(state) ? colors.accent : colors.primary} />
        ) : (
          <Text style={[styles.label, isActive(state) && styles.activeLabel]}>{label}</Text>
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
});
