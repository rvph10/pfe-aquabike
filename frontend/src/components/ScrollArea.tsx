import { ReactNode, useRef, useState } from 'react';
import { Pressable, ScrollView, ScrollViewInstance, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { isActive } from './isActive';
import { colors, sizes, space } from '../theme';

const CHEVRON = 12;
const CHEVRON_LINE = 2.5;

type Props = {
  // The title of the area. The up arrow sits on its line, so no empty strip stands above the content.
  header: ReactNode;
  // Read by screen readers on the arrows, e.g. "activités suivantes".
  downLabel: string;
  upLabel: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

// Takes at most the height its parent allows. A scrollbar alone is easy to miss: when the content does not fit, an
// arrow under it shows there is more below, another one beside the title that there is more above. Their places are
// kept, so nothing moves when they go. Pressing an arrow scrolls by most of a view, so the last line seen stays in
// sight.
export function ScrollArea({ header, downLabel, upLabel, style, children }: Props) {
  const scroll = useRef<ScrollViewInstance>(null);
  const [offset, setOffset] = useState(0);
  const [height, setHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const step = height * 0.8;
  const overflows = contentHeight > height + 1;

  return (
    <View style={[styles.root, style]}>
      <View style={[styles.header, overflows && styles.arrowLine]}>
        <View style={styles.headerContent}>{header}</View>
        {overflows && offset > 1 && (
          <Arrow up label={upLabel} onPress={() => scroll.current?.scrollTo({ y: Math.max(0, offset - step) })} />
        )}
      </View>
      <ScrollView
        ref={scroll}
        style={styles.scroll}
        scrollEventThrottle={50}
        onScroll={(event) => setOffset(event.nativeEvent.contentOffset.y)}
        onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
        onContentSizeChange={(_, size) => setContentHeight(size)}
      >
        {children}
      </ScrollView>
      {overflows && (
        <View style={[styles.footer, styles.arrowLine]}>
          {offset + height < contentHeight - 1 && (
            <Arrow label={downLabel} onPress={() => scroll.current?.scrollTo({ y: offset + step })} />
          )}
        </View>
      )}
    </View>
  );
}

// Outlined so the arrows weigh less than the content they scroll; filled on hover, like the other buttons.
function Arrow({ up = false, label, onPress }: { up?: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={(state) => [styles.arrow, isActive(state) && styles.arrowActive]}
    >
      {(state) => {
        const chevron = [styles.chevron, up ? styles.chevronUp : styles.chevronDown, isActive(state) && styles.chevronActive];
        return (
          <>
            <View style={chevron} />
            <View style={[chevron, styles.chevronSecond]} />
          </>
        );
      }}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flexShrink: 1,
    gap: space.m,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.l,
  },
  headerContent: {
    flex: 1,
  },
  arrowLine: {
    minHeight: sizes.touch,
  },
  scroll: {
    flexShrink: 1,
  },
  footer: {
    alignItems: 'flex-end',
  },
  arrow: {
    width: sizes.touch,
    height: sizes.touch,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: sizes.border,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  arrowActive: {
    backgroundColor: colors.primary,
  },
  // Two corners of a square turned by 45 degrees: the project has no icon library.
  chevron: {
    width: CHEVRON,
    height: CHEVRON,
    borderColor: colors.primary,
    borderRightWidth: CHEVRON_LINE,
    borderBottomWidth: CHEVRON_LINE,
  },
  chevronDown: {
    marginTop: -CHEVRON / 2,
    transform: [{ rotate: '45deg' }],
  },
  chevronUp: {
    marginBottom: -CHEVRON / 2,
    transform: [{ rotate: '-135deg' }],
  },
  chevronActive: {
    borderColor: colors.surface,
  },
  chevronSecond: {
    marginTop: -CHEVRON / 2,
  },
});
