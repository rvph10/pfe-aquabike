import { StyleSheet, Text } from 'react-native';

import { colors, fonts, space } from '../theme';

// Lemon `accent` only for what asks the client to act ("Place à confirmer"), so it stands out.
// `plain` is the eyebrow above a title, `plainDark` the same on a teal section. `success` is a done status ("Réservée"), `warning` a change made by the centre,
// `soft` and `neutral` the other statuses ("Dernières places", "Complet"), always written out, never color alone.
// `danger` marks a confirmation that removes or cancels something.
type Tone = 'accent' | 'plain' | 'plainDark' | 'success' | 'warning' | 'soft' | 'neutral' | 'danger';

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
  // No padding, so the eyebrow lines up with the title under it.
  plain: {
    paddingHorizontal: 0,
    color: colors.primary,
  },
  plainDark: {
    paddingHorizontal: 0,
    color: colors.accent,
  },
  success: {
    backgroundColor: colors.primary,
    color: colors.surface,
  },
  warning: {
    backgroundColor: colors.warning,
    color: colors.surface,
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
