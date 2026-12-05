import { useEffect, useRef } from 'react';
import { Animated, Easing, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, space } from '../theme';
import { dayOf, formatLongDay, formatTime } from '../utils/dates';
import { Button } from './Button';
import { Tag } from './Tag';

const MAX_WIDTH = 440;
const DURATION = 220;
// The native driver animates on the UI thread; it does not exist on the web.
const useNativeDriver = Platform.OS !== 'web';

type Props = {
  tag: string;
  title: string;
  confirmLabel: string;
  activite: string;
  debut: string;
  fin?: string;
  // What happens to the pass of the client.
  note: string;
  keepLabel: string;
  busy: boolean;
  // The failure of the last attempt, shown above the buttons so it can be retried.
  error?: string;
  onConfirm: () => void;
  onClose: () => void;
};

// Confirms a booking or its cancellation above the page, like the cart: a tap on the dimmed page
// or Escape closes it without a change. It rises and grows slightly while the page dims.
export function SeanceDialog({ tag, title, confirmLabel, activite, debut, fin, note, keepLabel, busy, error, onConfirm, onClose }: Props) {
  const shown = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(shown, { toValue: 1, duration: DURATION, easing: Easing.out(Easing.cubic), useNativeDriver }).start();
  }, [shown]);

  const backdrop = shown.interpolate({ inputRange: [0, 1], outputRange: [0, 0.45] });
  const rise = shown.interpolate({ inputRange: [0, 1], outputRange: [space.xxl, 0] });
  const grow = shown.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] });
  // Closing during the request would hide its outcome.
  const close = () => {
    if (!busy) onClose();
  };

  return (
    <Modal transparent visible animationType="none" onRequestClose={close}>
      <View style={styles.layer}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdrop }]}>
          <Pressable accessibilityLabel={keepLabel} style={StyleSheet.absoluteFill} onPress={close} />
        </Animated.View>
        <Animated.View
          role="dialog"
          aria-modal
          accessibilityLabel={title}
          style={[styles.dialog, { opacity: shown, transform: [{ translateY: rise }, { scale: grow }] }]}
        >
          <Tag label={tag} />
          <Text role="heading" style={styles.title}>
            {title}
          </Text>
          <View style={styles.recap}>
            <Tag label={activite} tone="soft" />
            <Text style={styles.strong}>{formatLongDay(dayOf(debut))}</Text>
            <Text style={styles.text}>
              {formatTime(debut)}
              {fin !== undefined && ` à ${formatTime(fin)}`}
            </Text>
          </View>
          <Text style={styles.text}>{note}</Text>
          {error !== undefined && (
            <Text role="alert" style={styles.error}>
              {error}
            </Text>
          )}
          <View style={styles.actions}>
            <Button label={confirmLabel} loading={busy} onPress={onConfirm} />
            <Button label={keepLabel} variant="secondary" disabled={busy} onPress={close} />
          </View>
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
    maxWidth: MAX_WIDTH,
    gap: space.l,
    padding: space.xxl,
    backgroundColor: colors.surface,
  },
  title: {
    fontFamily: fonts.extrabold,
    fontSize: 30,
    lineHeight: 32,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  recap: {
    gap: space.xs,
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
  },
  strong: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
  },
  text: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.text,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
  actions: {
    gap: space.m,
  },
});
