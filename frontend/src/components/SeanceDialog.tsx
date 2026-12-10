import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts, space, textSize } from '../theme';
import { dayOf, formatLongDay, formatTime } from '../utils/dates';
import { ConfirmDialog } from './ConfirmDialog';
import { Tag } from './Tag';

type Props = {
  tag: string;
  title: string;
  tone?: 'default' | 'danger';
  confirmLabel: string;
  activite: string;
  debut: string;
  fin?: string;
  // What happens to the pass of the client.
  note: string;
  keepLabel: string;
  busy: boolean;
  error?: string;
  onConfirm: () => void;
  onClose: () => void;
};

// Confirms a booking or its cancellation, with the session it concerns.
export function SeanceDialog({ activite, debut, fin, note, ...dialog }: Props) {
  return (
    <ConfirmDialog {...dialog}>
      <View style={styles.recap}>
        <Tag label={activite} tone="soft" />
        <Text style={styles.strong}>{formatLongDay(dayOf(debut))}</Text>
        <Text style={styles.text}>
          {formatTime(debut)}
          {fin !== undefined && ` à ${formatTime(fin)}`}
        </Text>
      </View>
      <Text style={styles.text}>{note}</Text>
    </ConfirmDialog>
  );
}

const styles = StyleSheet.create({
  recap: {
    gap: space.xs,
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
  },
  strong: {
    fontFamily: fonts.semibold,
    fontSize: textSize.body,
    color: colors.text,
  },
  text: {
    fontFamily: fonts.regular,
    fontSize: textSize.body,
    color: colors.text,
  },
});
