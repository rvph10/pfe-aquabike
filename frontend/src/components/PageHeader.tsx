import { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { colors, sizes, space } from '../theme';
import { Title } from './Title';

const WIDE = 900;

// Top of a staff screen: the title and what to know on the left, the screen's main action on the right.
export function PageHeader({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;

  return (
    <View style={[styles.header, wide && styles.headerWide]}>
      <View style={styles.text}>
        <Title>{title}</Title>
        {children}
      </View>
      {action !== undefined && <View style={[styles.action, wide && styles.actionWide]}>{action}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: space.xl,
    paddingBottom: space.xl,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  headerWide: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  text: {
    flexShrink: 1,
    maxWidth: 720,
    gap: space.m,
  },
  action: {
    width: '100%',
    maxWidth: 340,
  },
  actionWide: {
    width: 300,
  },
});
