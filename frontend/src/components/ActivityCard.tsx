import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';

import { ActiviteFormules, Formule } from '../data/formules';
import { colors, fonts, sizes, space } from '../theme';
import { Paragraph } from './Paragraph';
import { ScrollArea } from './ScrollArea';
import { formatPrice } from '../utils/prices';

const TILE_WIDTH = 230;
const TILE_HEIGHT = 128;

// CSS transitions only exist on the web; React Native's style types do not know them.
const transition = (Platform.OS === 'web'
  ? { transitionProperty: 'background-color, border-color', transitionDuration: '180ms' }
  : {}) as ViewStyle;

type Props = {
  activity: ActiviteFormules;
  // Left out for staff accounts: they sell from the Vente screen.
  onAdd?: (formule: Formule) => void;
  wide: boolean;
};

// "4 formules · dès 39 €".
export function summaryOf(activity: ActiviteFormules): string {
  const count = activity.formules.length;
  const lowest = Math.min(...activity.formules.map((formule) => formule.prix));
  return count === 1 ? `1 formule · ${formatPrice(lowest)}` : `${count} formules · dès ${formatPrice(lowest)}`;
}

// Each pass goes to the cart in one press; on the website the cart then opens.
// On a computer the home page shows one activity at a time. Its passes scroll inside the card when they do not fit.
// On a phone the activities are a folded list, so the page stays short however many there are.
export function ActivityCard({ activity, onAdd, wide }: Props) {
  const [open, setOpen] = useState(false);

  const passes = (
    <View role="list" accessibilityLabel={`Formules ${activity.nom}`} style={wide ? styles.tiles : styles.passes}>
      {activity.formules.map((formule) => (
        <Pass key={formule.id} formule={formule} tile={wide} onAdd={onAdd} />
      ))}
    </View>
  );

  if (wide) {
    return (
      <View style={[styles.card, styles.panel]}>
        <ScrollArea
          header={
            <View style={styles.panelHeader}>
              <Text role="heading" style={styles.name}>
                {activity.nom}
              </Text>
              {activity.description !== null && <Paragraph>{activity.description}</Paragraph>}
            </View>
          }
          downLabel="Voir les formules suivantes"
          upLabel="Voir les formules précédentes"
        >
          {passes}
        </ScrollArea>
      </View>
    );
  }

  const summary = summaryOf(activity);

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
          <Text style={styles.summary}>{summary}</Text>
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

function Pass({ formule, tile, onAdd }: { formule: Formule; tile: boolean; onAdd: ((formule: Formule) => void) | undefined }) {
  const text = (
    <>
      <Text style={[styles.passLabel, !tile && styles.passText]}>{formule.nom}</Text>
      <Text style={styles.price}>{formatPrice(formule.prix)}</Text>
    </>
  );

  if (onAdd === undefined) {
    return (
      <View role="listitem" style={tile ? styles.tile : styles.pass}>
        {text}
      </View>
    );
  }

  return (
    <Pressable
      role="listitem"
      accessibilityRole="button"
      accessibilityLabel={`Ajouter ${formule.nom}, ${formule.prix} euros, au panier`}
      onPress={() => onAdd(formule)}
      style={(state) => [
        tile ? styles.tile : styles.pass,
        transition,
        // `hovered` only exists on web.
        (state as { hovered?: boolean }).hovered === true && styles.passHovered,
      ]}
    >
      {text}
      <Text style={[styles.add, tile && styles.addTile]}>Ajouter</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  panel: {
    flexShrink: 1,
    padding: space.xxl,
  },
  panelHeader: {
    gap: space.m,
  },
  name: {
    flexShrink: 1,
    fontFamily: fonts.extrabold,
    fontSize: 28,
    lineHeight: 34,
    color: colors.primary,
  },
  tiles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignContent: 'flex-start',
    gap: space.m,
  },
  tile: {
    width: TILE_WIDTH,
    minHeight: TILE_HEIGHT,
    gap: space.s,
    padding: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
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
  add: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
    textDecorationLine: 'underline',
  },
  addTile: {
    marginTop: 'auto',
  },
});
