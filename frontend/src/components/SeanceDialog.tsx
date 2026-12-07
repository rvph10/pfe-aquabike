import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts, space } from '../theme';
import { dayOf, formatLongDay, formatTime } from '../utils/dates';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { Tag } from './Tag';

const MAX_WIDTH = 440;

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

// Confirms a booking or its cancellation above the page: a tap on the dimmed page or Escape closes it without a change.
export function SeanceDialog({ tag, title, confirmLabel, activite, debut, fin, note, keepLabel, busy, error, onConfirm, onClose }: Props) {
  // Closing during the request would hide its outcome.
  const close = () => {
    if (!busy) onClose();
  };

  return (
    <Dialog label={title} maxWidth={MAX_WIDTH} backdropLabel={keepLabel} onClose={close}>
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
