import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, sizes, space, textSize } from '../theme';
import { isActive } from './isActive';

// Views of the same thing, side by side under a line: the current one underlined.
export function Tabs<T extends string | boolean>({
  tabs,
  value,
  onChange,
}: {
  tabs: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View role="tablist" style={styles.tabs}>
      {tabs.map((tab) => {
        const current = tab.value === value;
        return (
          <Pressable
            key={String(tab.value)}
            role="tab"
            aria-selected={current}
            onPress={() => current || onChange(tab.value)}
            style={(state) => [styles.tab, current ? styles.current : isActive(state) && styles.hovered]}
          >
            <Text style={[styles.label, current && styles.labelCurrent]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: space.xl,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  tab: {
    minHeight: 48,
    justifyContent: 'center',
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
    marginBottom: -sizes.border,
  },
  current: {
    borderBottomColor: colors.primary,
  },
  hovered: {
    borderBottomColor: colors.border,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: textSize.body,
    color: colors.muted,
  },
  labelCurrent: {
    color: colors.primary,
  },
});
