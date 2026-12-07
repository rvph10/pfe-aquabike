import { ReactNode, useEffect, useRef } from 'react';
import { Animated, Easing, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { colors, space } from '../theme';

const DURATION = 220;
// The native driver animates on the UI thread; it does not exist on the web.
const useNativeDriver = Platform.OS !== 'web';

// A box above the dimmed page, like the cart. It rises and grows slightly while the page dims; a long
// content scrolls inside it. Escape closes it. A tap on the page closes it only when `backdropLabel`
// names that tap: a form does not lose what was typed on a stray click.
export function Dialog({
  label,
  maxWidth,
  backdropLabel,
  onClose,
  children,
}: {
  label: string;
  maxWidth: number;
  backdropLabel?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const shown = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(shown, { toValue: 1, duration: DURATION, easing: Easing.out(Easing.cubic), useNativeDriver }).start();
  }, [shown]);

  const backdrop = shown.interpolate({ inputRange: [0, 1], outputRange: [0, 0.45] });
  const rise = shown.interpolate({ inputRange: [0, 1], outputRange: [space.xxl, 0] });
  const grow = shown.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] });

  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose}>
      <View style={styles.layer}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdrop }]}>
          {backdropLabel !== undefined && <Pressable accessibilityLabel={backdropLabel} style={StyleSheet.absoluteFill} onPress={onClose} />}
        </Animated.View>
        <Animated.View
          role="dialog"
          aria-modal
          accessibilityLabel={label}
          style={[styles.dialog, { maxWidth, opacity: shown, transform: [{ translateY: rise }, { scale: grow }] }]}
        >
          <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  layer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.xl,
  },
  // The cart's dimmed page.
  backdrop: {
    backgroundColor: colors.primaryDark,
  },
  dialog: {
    width: '100%',
    maxHeight: '100%',
    backgroundColor: colors.surface,
  },
  content: {
    gap: space.l,
    padding: space.xxl,
  },
});
