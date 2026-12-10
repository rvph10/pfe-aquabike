import { Pressable, StyleSheet, Text, View } from 'react-native';

import { isActive } from './isActive';
import { colors, fonts, sizes, space, textSize } from '../theme';
import { formatTime } from '../utils/dates';
import { availabilityLabel, SeanceStatus } from './SeanceStatus';

type Seance = {
  activite: string;
  debut: string;
  fin: string;
  placesLibres: number;
  capacite: number;
  annulee: boolean;
  reservee: boolean;
  manquants?: number | null;
};

// A session of the planning. Only an open one can be pressed; its places are written out, and `hint` says what comes next.
export function SessionSlot({ seance, open, hint, onPress }: { seance: Seance; open: boolean; hint?: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${seance.activite}, ${formatTime(seance.debut)} à ${formatTime(seance.fin)}`}
      disabled={!open}
      onPress={onPress}
      style={[styles.slot, !open && styles.slotClosed]}
    >
      {(state) => {
        const active = isActive(state);
        return (
          <>
            <View style={styles.time}>
              <Text style={[styles.start, !open && styles.closedText]}>{formatTime(seance.debut)}</Text>
              <Text style={styles.end}>à {formatTime(seance.fin)}</Text>
            </View>
            <View style={styles.slotText}>
              <Text style={[styles.activity, !open && styles.closedText]}>{seance.activite}</Text>
              <SeanceStatus seance={seance} />
              {open && <Text style={styles.hint}>{availabilityLabel(seance)}</Text>}
              {open && hint !== undefined && <Text style={styles.hint}>{hint}</Text>}
            </View>
            {open && (
              <View style={[styles.arrow, active && styles.arrowActive]}>
                <Text style={[styles.arrowGlyph, active && styles.arrowGlyphActive]}>→</Text>
              </View>
            )}
          </>
        );
      }}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  slot: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.l,
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  slotClosed: {
    backgroundColor: colors.surfaceAlt,
  },
  time: {
    width: 76,
  },
  start: {
    fontFamily: fonts.extrabold,
    fontSize: 24,
    color: colors.primary,
  },
  end: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.muted,
  },
  slotText: {
    flex: 1,
    gap: space.s,
  },
  activity: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.text,
  },
  closedText: {
    color: colors.muted,
  },
  hint: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
  },
  arrow: {
    width: sizes.touch,
    height: sizes.touch,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  arrowActive: {
    backgroundColor: colors.primary,
  },
  arrowGlyph: {
    fontFamily: fonts.bold,
    fontSize: 20,
    color: colors.primary,
  },
  arrowGlyphActive: {
    color: colors.accent,
  },
});
