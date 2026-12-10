import { Platform, StyleSheet, Text } from 'react-native';

import { colors, fonts, textSize } from '../theme';

// One announcement for the whole form; the fields' own messages are read when the cursor reaches them.
export function ErrorSummary({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <Text role="alert" style={styles.summary}>
      {count === 1 ? 'Un champ est à corriger.' : `${count} champs sont à corriger.`}
    </Text>
  );
}

// Brings the first field marked invalid to the middle of the screen, clear of a button fixed at the bottom, and puts
// the cursor in it. Called once the errors show.
export function focusFirstError() {
  if (Platform.OS !== 'web') return;
  requestAnimationFrame(() => {
    // The screens under this one stay in the page, hidden.
    const field = [...document.querySelectorAll<HTMLElement>('[aria-invalid="true"]')].find((found) => found.offsetParent !== null);
    field?.scrollIntoView({ block: 'center' });
    field?.focus({ preventScroll: true });
  });
}

const styles = StyleSheet.create({
  summary: {
    fontFamily: fonts.semibold,
    fontSize: textSize.small,
    color: colors.error,
  },
});
