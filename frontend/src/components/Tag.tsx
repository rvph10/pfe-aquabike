import { StyleSheet, Text } from 'react-native';

import { colors, fonts, space } from '../theme';

// `soft` and `neutral` are for statuses ("Dernières places", "Complet"), always written out, never color alone.
// `danger` marks a confirmation that removes or cancels something.
type Tone = 'accent' | 'soft' | 'neutral' | 'danger';

export function Tag({ label, tone = 'accent' }: { label: string; tone?: Tone }) {
  return <Text style={[styles.tag, tones[tone]]}>{label}</Text>;
}

const styles = StyleSheet.create({
  tag: {
    alignSelf: 'flex-start',
    paddingHorizontal: space.s,
    paddingVertical: space.xs,
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
});

const tones = StyleSheet.create({
  accent: {
    backgroundColor: colors.accent,
    color: colors.primary,
  },
  soft: {
    backgroundColor: colors.primarySoft,
    color: colors.primaryDark,
  },
  // White so it still shows on the grey of a closed session.
  neutral: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    color: colors.muted,
  },
  danger: {
    backgroundColor: colors.error,
    color: colors.surface,
  },
});
