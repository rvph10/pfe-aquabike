import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, ViewStyle } from 'react-native';

import { ActiviteFormules, Formule } from '../data/formules';
import { colors, fonts, sizes, space } from '../theme';
import { Paragraph } from './Paragraph';
import { formatPrice } from '../utils/prices';

const CHECK = 22;
const ICON = 56;
const HEADER_WIDTH = 320;
const TILE_WIDTH = 230;
const TILE_HEIGHT = 128;
// Two rows of passes; the others scroll inside the band, so one activity never pushes the next ones far down.
const TILES_MAX_HEIGHT = 2 * TILE_HEIGHT + space.m + 2 * space.xxl;

// Text symbols: the project has no icon library.
const icons: Record<string, string> = { Aquabike: '↻', 'Aquagym senior': '≈', Aquapower: '↯' };

// CSS transitions only exist on the web; React Native's style types do not know them.
const transition = (Platform.OS === 'web'
  ? { transitionProperty: 'background-color, border-color', transitionDuration: '180ms' }
  : {}) as ViewStyle;

type Props = {
  activity: ActiviteFormules;
  selected: Formule | null;
  // Pressing the selected pass again unselects it.
  onSelect: (formule: Formule | null) => void;
  wide: boolean;
};

// One pass per activity at most; the home page adds the whole selection to the cart at once.
// On a computer each activity is a full-width band whose passes wrap, so more activities or passes never
// squeeze the others. On a phone the activities are a folded list, so the page stays short however many there are.
export function ActivityCard({ activity, selected, onSelect, wide }: Props) {
  const [hovered, setHovered] = useState(false);
  const [open, setOpen] = useState(false);

  const passes = (
    <View role="radiogroup" accessibilityLabel={`Formules ${activity.nom}`} style={wide ? styles.tiles : styles.passes}>
      {activity.formules.map((formule) => (
        <Pass key={formule.id} formule={formule} checked={formule.id === selected?.id} tile={wide} onSelect={onSelect} />
      ))}
    </View>
  );

  if (wide) {
    return (
      <View
        style={[styles.card, styles.band, transition, hovered && styles.cardHovered]}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
      >
        <View style={styles.bandHeader}>
          <View style={styles.title}>
            <View style={styles.icon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Text style={styles.iconText}>{icons[activity.nom] ?? activity.nom[0]}</Text>
            </View>
            <Text role="heading" style={styles.name}>
              {activity.nom}
            </Text>
          </View>
          {activity.description !== null && <Paragraph>{activity.description}</Paragraph>}
        </View>
        <ScrollView style={styles.tilesScroll}>{passes}</ScrollView>
      </View>
    );
  }

  const count = activity.formules.length;
  const lowest = Math.min(...activity.formules.map((formule) => formule.prix));
  const summary =
    selected !== null
      ? `Choisie : ${selected.nom} · ${formatPrice(selected.prix)}`
      : count === 1
        ? `1 formule · ${formatPrice(lowest)}`
        : `${count} formules · dès ${formatPrice(lowest)}`;

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${activity.nom}, ${summary}`}
        aria-expanded={open}
        onPress={() => setOpen(!open)}
        style={(state) => [
          styles.toggle,
          transition,
          (state as { hovered?: boolean }).hovered === true && styles.passHovered,
        ]}
      >
        <View style={styles.toggleText}>
          <Text role="heading" style={styles.toggleName}>
            {activity.nom}
          </Text>
          <Text style={[styles.summary, selected !== null && styles.summaryChosen]}>{summary}</Text>
        </View>
        <Text style={styles.toggleAction}>{open ? 'Masquer' : 'Voir'}</Text>
      </Pressable>
      {open && (
        <View style={styles.folded}>
          {activity.description !== null && <Paragraph style={styles.foldedDescription}>{activity.description}</Paragraph>}
          {passes}
        </View>
      )}
    </View>
  );
}

function Pass({
  formule,
  checked,
  tile,
  onSelect,
}: {
  formule: Formule;
  checked: boolean;
  tile: boolean;
  onSelect: (formule: Formule | null) => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={`${formule.nom}, ${formule.prix} euros`}
      aria-checked={checked}
      onPress={() => onSelect(checked ? null : formule)}
      style={(state) => [
        tile ? styles.tile : styles.pass,
        transition,
        // `hovered` only exists on web.
        (state as { hovered?: boolean }).hovered === true && styles.passHovered,
        checked && styles.passChecked,
      ]}
    >
      <View style={styles.check}>{checked && <View style={styles.checkMark} />}</View>
      {tile ? (
        <View style={styles.tileText}>
          <Text style={styles.passLabel}>{formule.nom}</Text>
          <Text style={styles.price}>{formatPrice(formule.prix)}</Text>
        </View>
      ) : (
        <>
          <Text style={[styles.passText, styles.passLabel]}>{formule.nom}</Text>
          <Text style={styles.price}>{formatPrice(formule.prix)}</Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cardHovered: {
    borderColor: colors.primary,
  },
  band: {
    flexDirection: 'row',
  },
  bandHeader: {
    width: HEADER_WIDTH,
    gap: space.m,
    padding: space.xxl,
    borderRightWidth: sizes.border,
    borderRightColor: colors.border,
  },
  title: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.l,
  },
  icon: {
    width: ICON,
    height: ICON,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceAlt,
  },
  iconText: {
    fontFamily: fonts.bold,
    fontSize: 24,
    color: colors.primary,
  },
  name: {
    flexShrink: 1,
    fontFamily: fonts.extrabold,
    fontSize: 28,
    lineHeight: 34,
    color: colors.primary,
  },
  tilesScroll: {
    flex: 1,
    maxHeight: TILES_MAX_HEIGHT,
  },
  tiles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignContent: 'flex-start',
    gap: space.m,
    padding: space.xxl,
  },
  tile: {
    width: TILE_WIDTH,
    minHeight: TILE_HEIGHT,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.m,
    padding: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  tileText: {
    flex: 1,
    gap: space.s,
  },
  toggle: {
    minHeight: sizes.control + space.l,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.xl,
    paddingVertical: space.m,
  },
  toggleText: {
    flex: 1,
    gap: space.xs,
  },
  toggleName: {
    fontFamily: fonts.extrabold,
    fontSize: 22,
    lineHeight: 28,
    color: colors.primary,
  },
  summary: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.muted,
  },
  summaryChosen: {
    fontFamily: fonts.semibold,
    color: colors.primary,
  },
  toggleAction: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
    textDecorationLine: 'underline',
  },
  folded: {
    gap: space.m,
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
    paddingTop: space.l,
  },
  foldedDescription: {
    paddingHorizontal: space.xl,
  },
  passes: {
    gap: space.xs,
    padding: space.l,
    paddingTop: 0,
  },
  pass: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: 'transparent',
  },
  passHovered: {
    backgroundColor: colors.surfaceAlt,
  },
  passChecked: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceAlt,
  },
  check: {
    width: CHECK,
    height: CHECK,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  checkMark: {
    width: CHECK / 2,
    height: CHECK / 2,
    backgroundColor: colors.primary,
  },
  passText: {
    flex: 1,
  },
  passLabel: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
  },
  price: {
    fontFamily: fonts.extrabold,
    fontSize: 24,
    color: colors.primary,
  },
});
