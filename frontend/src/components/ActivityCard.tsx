import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';

import { ActiviteFormules, Formule } from '../data/formules';
import { colors, fonts, sizes, space } from '../theme';
import { Paragraph } from './Paragraph';
import { formatPrice } from '../utils/prices';

const CHECK = 22;
const ICON = 56;

// Text symbols: the project has no icon library.
const icons: Record<string, string> = { Aquabike: '↻', 'Aquagym senior': '≈', Aquapower: '↯' };

// CSS transitions only exist on the web; React Native's style types do not know them.
const transition = (Platform.OS === 'web'
  ? { transitionProperty: 'background-color, border-color, transform', transitionDuration: '180ms' }
  : {}) as ViewStyle;

type Props = {
  activity: ActiviteFormules;
  selected: Formule | null;
  // Pressing the selected pass again unselects it.
  onSelect: (formule: Formule | null) => void;
};

// One pass per activity at most; the home page adds the whole selection to the cart at once.
export function ActivityCard({ activity, selected, onSelect }: Props) {
  const [hovered, setHovered] = useState(false);

  return (
    <View
      style={[styles.card, transition, hovered && styles.cardHovered]}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <View style={styles.header}>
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

      <View role="radiogroup" accessibilityLabel={`Formules ${activity.nom}`} style={styles.passes}>
        {activity.formules.map((formule) => {
          const checked = formule.id === selected?.id;
          return (
            <Pressable
              key={formule.id}
              accessibilityRole="radio"
              accessibilityLabel={`${formule.nom}, ${formule.prix} euros`}
              accessibilityState={{ checked }}
              onPress={() => onSelect(checked ? null : formule)}
              style={(state) => [
                styles.pass,
                transition,
                // `hovered` only exists on web.
                (state as { hovered?: boolean }).hovered === true && styles.passHovered,
                checked && styles.passChecked,
              ]}
            >
              <View style={styles.check}>{checked && <View style={styles.checkMark} />}</View>
              <Text style={[styles.passText, styles.passLabel]}>{formule.nom}</Text>
              <Text style={styles.price}>{formatPrice(formule.prix)}</Text>
            </Pressable>
          );
        })}
      </View>

    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cardHovered: {
    borderColor: colors.primary,
    transform: [{ translateY: -4 }],
  },
  header: {
    gap: space.m,
    padding: space.xxl,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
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
  passes: {
    gap: space.xs,
    padding: space.l,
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
