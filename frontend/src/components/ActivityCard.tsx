import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';

import { Activity, Pass, passLabel } from '../data/tarifs';
import { colors, fonts, sizes, space } from '../theme';
import { Paragraph } from './Paragraph';

const CHECK = 22;
const ICON = 56;

// CSS transitions only exist on the web; React Native's style types do not know them.
const transition = (Platform.OS === 'web'
  ? { transitionProperty: 'background-color, border-color, transform', transitionDuration: '180ms' }
  : {}) as ViewStyle;

type Props = {
  activity: Activity;
  selected: Pass | null;
  // Absent for visitors: they can browse the passes but not pick one.
  onSelect?: (pass: Pass) => void;
};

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
            <Text style={styles.iconText}>{activity.icon}</Text>
          </View>
          <Text role="heading" style={styles.name}>
            {activity.name}
          </Text>
        </View>
        <Paragraph>{activity.tagline}</Paragraph>
      </View>

      <View style={styles.passes}>
        {activity.passes.map((pass, index) => {
          const checked = pass === selected;
          return (
            <Pressable
              key={index}
              accessibilityRole={onSelect ? 'radio' : undefined}
              accessibilityState={onSelect ? { checked } : undefined}
              onPress={onSelect ? () => onSelect(pass) : undefined}
              style={(state) => [
                styles.pass,
                transition,
                // `hovered` only exists on web.
                (state as { hovered?: boolean }).hovered === true && styles.passHovered,
                checked && styles.passChecked,
              ]}
            >
              {onSelect && <View style={styles.check}>{checked && <View style={styles.checkMark} />}</View>}
              <View style={styles.passText}>
                <Text style={styles.passLabel}>{passLabel(pass)}</Text>
                <Text style={styles.validity}>
                  {pass.validity === null ? 'Sans engagement' : `${pass.sessions === 1 ? 'Valable' : 'Valables'} ${pass.validity}`}
                </Text>
              </View>
              <Text style={styles.price}>{pass.price} €</Text>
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
  validity: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  price: {
    fontFamily: fonts.extrabold,
    fontSize: 24,
    color: colors.primary,
  },
});
