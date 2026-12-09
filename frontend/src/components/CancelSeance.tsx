import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { colors, fonts, sizes, space } from '../theme';
import { ConfirmDialog } from './ConfirmDialog';
import { LinkButton } from './LinkButton';
import { Paragraph } from './Paragraph';
import { TextField } from './TextField';

type Motif = 'prof_malade' | 'chlore' | 'trop_peu_inscrits' | 'autre';

const motifs: { key: Motif; label: string }[] = [
  { key: 'prof_malade', label: 'Professeur malade' },
  { key: 'chlore', label: 'Problème de chlore' },
  { key: 'trop_peu_inscrits', label: "Trop peu d'inscrits" },
  { key: 'autre', label: 'Autre motif' },
];

// B5 (UC22): the secretary or the admin cancels the session with a reason, from its screen or from the day's
// attendance. Booked clients get their session back and an email.
export function CancelSeance({ seanceId, inscrits, onCancelled }: { seanceId: number; inscrits: number; onCancelled: () => void }) {
  const [open, setOpen] = useState(false);
  const [motif, setMotif] = useState<Motif>();
  const [precision, setPrecision] = useState('');
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);

  const cancel = async () => {
    if (motif === undefined) {
      setError('Choisissez un motif.');
      return;
    }
    if (motif === 'autre' && precision.trim() === '') {
      setError('Précisez le motif.');
      return;
    }
    setSending(true);
    setError(undefined);
    try {
      await api(`/seances/${seanceId}/annulation`, { method: 'POST', body: { motif, precision: motif === 'autre' ? precision : null } });
      onCancelled();
    } catch (failure) {
      setError((failure as ApiError).message);
      setSending(false);
    }
  };

  return (
    <>
      <LinkButton
        label="Annuler la séance"
        onPress={() => {
          setError(undefined);
          setOpen(true);
        }}
      />
      {open && (
        <ConfirmDialog
          tone="danger"
          tag="Annulation"
          title="Annuler la séance ?"
          confirmLabel="Annuler la séance"
          keepLabel="Garder la séance"
          busy={sending}
          error={error}
          onConfirm={cancel}
          onClose={() => setOpen(false)}
        >
          <View role="radiogroup" accessibilityLabel="Motif de l'annulation" style={styles.motifs}>
            {motifs.map((item) => {
              const checked = item.key === motif;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="radio"
                  aria-checked={checked}
                  onPress={() => {
                    setMotif(item.key);
                    setError(undefined);
                  }}
                  style={[styles.motif, checked && styles.motifChecked]}
                >
                  <Text style={[styles.motifLabel, checked && styles.motifLabelChecked]}>{item.label}</Text>
                </Pressable>
              );
            })}
          </View>
          {motif === 'autre' && <TextField label="Précisez le motif" value={precision} onChangeText={setPrecision} maxLength={200} />}
          <Paragraph>
            {inscrits === 0
              ? "Personne n'est inscrit à cette séance."
              : inscrits === 1
                ? "1 inscrit sera prévenu par email. La séance lui est rendue sur sa carte."
                : `${inscrits} inscrits seront prévenus par email. La séance leur est rendue sur leur carte.`}
          </Paragraph>
        </ConfirmDialog>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  motifs: {
    gap: space.s,
  },
  motif: {
    minHeight: sizes.control,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  motifChecked: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  motifLabel: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
  motifLabelChecked: {
    color: colors.surface,
  },
});
