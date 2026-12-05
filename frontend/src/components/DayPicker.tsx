import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, sizes, space } from '../theme';
import { addDays, Day, dayOf, formatDayNumber, formatLongDay, formatRange, formatWeekday } from '../utils/dates';

type Range = { debut: Day; fin: Day; precedent: Day | null; suivant: Day | null };

// Hovered on a computer, pressed on a phone. `hovered` only exists on web.
function isActive(state: { pressed: boolean; hovered?: boolean }): boolean {
  return state.pressed || state.hovered === true;
}

// The seven days of a planning page. A day without any lesson is closed;
// the count only follows the sessions shown (one activity or all of them).
export function DayPicker({
  range,
  seances,
  shown,
  selected,
  showCount,
  onSelect,
  onRange,
}: {
  range: Range;
  seances: { debut: string }[];
  shown: { debut: string }[];
  selected: Day;
  showCount: boolean;
  onSelect: (day: Day) => void;
  onRange: (start: Day) => void;
}) {
  const days = Array.from({ length: 7 }, (_, index) => addDays(range.debut, index));

  return (
    <>
      <View style={styles.range}>
        <Text style={styles.rangeLabel}>{formatRange(range.debut, range.fin)}</Text>
        <View style={styles.arrows}>
          <RangeButton label="Jours précédents" glyph="‹" target={range.precedent} onPress={onRange} />
          <RangeButton label="Jours suivants" glyph="›" target={range.suivant} onPress={onRange} />
        </View>
      </View>

      <View style={styles.days}>
        {days.map((date) => {
          const count = shown.filter((seance) => dayOf(seance.debut) === date).length;
          const isClosed = !seances.some((seance) => dayOf(seance.debut) === date);
          const isSelected = date === selected;
          const summary = isClosed ? 'Fermé' : count === 0 ? 'Pas de cours' : `${count} cours`;
          return (
            <Pressable
              key={date}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected, disabled: isClosed }}
              accessibilityLabel={`${formatLongDay(date)}, ${summary.toLowerCase()}`}
              disabled={isClosed}
              onPress={() => onSelect(date)}
              style={(state) => [
                styles.day,
                isClosed && styles.dayClosed,
                isSelected ? styles.daySelected : !isClosed && isActive(state) && styles.dayActive,
              ]}
            >
              <Text style={[styles.dayName, isClosed && styles.dayTextClosed, isSelected && styles.dayTextSelected]}>
                {formatWeekday(date)}
              </Text>
              <Text style={[styles.dayNumber, isClosed && styles.dayTextClosed, isSelected && styles.dayTextSelected]}>
                {formatDayNumber(date)}
              </Text>
              {showCount && <Text style={[styles.dayCount, isSelected && styles.dayTextSelected]}>{summary}</Text>}
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

function RangeButton({ label, glyph, target, onPress }: { label: string; glyph: string; target: Day | null; onPress: (day: Day) => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: target === null }}
      disabled={target === null}
      onPress={() => target !== null && onPress(target)}
      style={(state) => [styles.rangeButton, target === null ? styles.rangeButtonDisabled : isActive(state) && styles.rangeButtonActive]}
    >
      {(state) => (
        <Text style={[styles.rangeGlyph, target === null ? styles.dayTextClosed : isActive(state) && styles.rangeGlyphActive]}>{glyph}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  range: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.l,
  },
  rangeLabel: {
    flexShrink: 1,
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.text,
  },
  arrows: {
    flexDirection: 'row',
    gap: space.s,
  },
  rangeButton: {
    width: sizes.touch,
    height: sizes.touch,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: sizes.border,
    borderColor: colors.primary,
  },
  rangeButtonDisabled: {
    borderColor: colors.border,
  },
  rangeButtonActive: {
    backgroundColor: colors.primary,
  },
  rangeGlyph: {
    fontFamily: fonts.bold,
    fontSize: 24,
    lineHeight: 28,
    color: colors.primary,
  },
  rangeGlyphActive: {
    color: colors.accent,
  },
  days: {
    flexDirection: 'row',
    gap: space.s,
  },
  day: {
    flex: 1,
    minHeight: sizes.control,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: space.m,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  dayClosed: {
    backgroundColor: colors.surfaceAlt,
  },
  daySelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  dayActive: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceAlt,
  },
  dayName: {
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  dayNumber: {
    fontFamily: fonts.extrabold,
    fontSize: 24,
    color: colors.primary,
  },
  dayCount: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.muted,
  },
  dayTextClosed: {
    color: colors.muted,
  },
  dayTextSelected: {
    color: colors.surface,
  },
});
