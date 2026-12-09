import { ReactNode, useEffect, useRef } from 'react';
import { PressableInstance, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, space } from '../theme';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { Tag } from './Tag';

const MAX_WIDTH = 480;

type Props = {
  // Above the title: what kind of action it is ("Désactivation", "Annulation").
  tag: string;
  title: string;
  // `danger`: the action removes or cancels something. The tag and the confirm button turn red.
  tone?: 'default' | 'danger';
  confirmLabel: string;
  keepLabel: string;
  busy: boolean;
  // The failure of the last attempt, shown above the buttons so it can be retried.
  error?: string;
  onConfirm: () => void;
  onClose: () => void;
  // What the action does, in a sentence or two, and what it concerns.
  children: ReactNode;
};

// Every confirmation of the site, above the dimmed page. Escape or a tap on the page closes it without a change.
// For a destructive action the focus starts on the keep button: a reflex Enter changes nothing.
export function ConfirmDialog({ tag, title, tone = 'default', confirmLabel, keepLabel, busy, error, onConfirm, onClose, children }: Props) {
  const danger = tone === 'danger';
  const keep = useRef<PressableInstance>(null);

  useEffect(() => {
    if (!danger) return;
    // After the dialog's own focus handling, which focuses the dialog itself.
    const timer = setTimeout(() => keep.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, [danger]);

  // Closing during the request would hide its outcome.
  const close = () => {
    if (!busy) onClose();
  };

  return (
    <Dialog label={title} maxWidth={MAX_WIDTH} backdropLabel={keepLabel} onClose={close}>
      <Tag label={tag} tone={danger ? 'danger' : 'accent'} />
      <Text role="heading" style={styles.title}>
        {title}
      </Text>
      {children}
      {error !== undefined && (
        <Text role="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <View style={styles.actions}>
        <Button label={confirmLabel} variant={danger ? 'danger' : 'primary'} loading={busy} onPress={onConfirm} />
        <Button ref={keep} label={keepLabel} variant="secondary" disabled={busy} onPress={close} />
      </View>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: fonts.extrabold,
    fontSize: 30,
    lineHeight: 32,
    textTransform: 'uppercase',
    color: colors.primary,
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
