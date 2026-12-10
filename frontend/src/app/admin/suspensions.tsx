import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api, ApiError, apiBlob } from '../../api/client';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { LinkButton } from '../../components/LinkButton';
import { PageHeader } from '../../components/PageHeader';
import { Paragraph } from '../../components/Paragraph';
import { StaffLayout } from '../../components/StaffLayout';
import { Tag } from '../../components/Tag';
import { Title } from '../../components/Title';
import { colors, fonts, sizes, space, textSize } from '../../theme';
import { addDays, Day, dayOf, formatRange, formatShortDate, formatTime, toLongDate, today } from '../../utils/dates';

type Demande = {
  id: number;
  client: string;
  activite: string;
  formule: string;
  dateDebut: Day;
  dateFin: Day;
  semaines: number;
  finCarte: Day | null;
  statut: 'acceptee' | 'refusee';
  recueLe: string | null;
  consentementLe: string | null;
  certificat: string | null;
  decideeLe: string | null;
  decideePar: string | null;
};

const WIDE = 900;

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function instant(value: string): string {
  return `${formatShortDate(dayOf(value))} à ${formatTime(value)}`;
}

// B8 (UC24): the illness declarations and their certificates. The cards are already extended: refusing one takes the
// weeks back.
export default function Suspensions() {
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const [demandes, setDemandes] = useState<Demande[]>();
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [selectedId, setSelectedId] = useState<number>();
  const [done, setDone] = useState<string>();

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<Demande[]>('/suspensions/demandes', { signal: controller.signal }).then(
        (data) => {
          setDemandes(data);
          setLoadError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [attempt]),
  );

  const selected = demandes?.find((demande) => demande.id === selectedId) ?? demandes?.[0];

  function refused(message: string) {
    setDone(message);
    setAttempt((count) => count + 1);
  }

  return (
    <StaffLayout active="demandes">
      <PageHeader title="Demandes">
        <Paragraph>
          La carte d'un client malade est prolongée dès qu'il envoie son certificat. Si le certificat n'est pas valable, refusez-le : la
          prolongation est annulée.
        </Paragraph>
      </PageHeader>

      {done !== undefined && (
        <Text role="status" style={styles.done}>
          {done}
        </Text>
      )}

      <View style={[styles.columns, wide && styles.columnsWide]}>
        <View style={[styles.side, wide && styles.sideWide]}>
          {demandes === undefined ? (
            loadError === undefined ? (
              <Paragraph>Chargement…</Paragraph>
            ) : (
              <View style={styles.side}>
                <Text role="alert" style={styles.error}>
                  {loadError}
                </Text>
                <LinkButton label="Réessayer" onPress={() => setAttempt((count) => count + 1)} />
              </View>
            )
          ) : demandes.length === 0 ? (
            <Paragraph>Aucune demande pour l'instant.</Paragraph>
          ) : (
            <View style={styles.list}>
              {demandes.map((demande) => {
                const current = demande.id === selected?.id;
                return (
                  <Pressable
                    key={demande.id}
                    accessibilityRole="button"
                    aria-pressed={current}
                    onPress={() => setSelectedId(demande.id)}
                    style={[styles.item, current && styles.itemCurrent]}
                  >
                    <View style={styles.itemTop}>
                      <Text style={[styles.itemName, current && styles.onPrimary]}>{demande.client}</Text>
                      {demande.statut === 'refusee' && <Tag label="Refusée" tone="neutral" />}
                    </View>
                    <Text style={[styles.itemDetail, current && styles.onPrimary]}>{summary(demande)}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        {selected !== undefined && (
          <View style={styles.main}>
            <Detail key={selected.id} demande={selected} onRefused={refused} />
          </View>
        )}
      </View>
    </StaffLayout>
  );
}

// "aujourd'hui à 9h12", "hier à 14h12", "le 3 déc. 2026".
function receivedLabel(value: string): string {
  const day = dayOf(value);
  if (day === today()) return `aujourd'hui à ${formatTime(value)}`;
  if (day === addDays(today(), -1)) return `hier à ${formatTime(value)}`;
  return `le ${formatShortDate(day)}`;
}

function summary(demande: Demande): string {
  return `${demande.activite}${demande.recueLe === null ? '' : ` · reçue ${receivedLabel(demande.recueLe)}`}`;
}

function Header({ demande }: { demande: Demande }) {
  return (
    <>
      <View style={styles.heading}>
        <Text style={styles.overline}>Déclaration de maladie</Text>
        <Title>{demande.client}</Title>
        {demande.recueLe !== null && <Paragraph>{`Reçue le ${instant(demande.recueLe)}`}</Paragraph>}
      </View>
      <View style={styles.facts}>
        <Fact label="Carte concernée" value={`${demande.activite} · ${demande.formule}`} />
        {demande.finCarte !== null && <Fact label="Fin de la carte" value={toLongDate(demande.finCarte)} />}
        <Fact label="Période d'arrêt" value={formatRange(demande.dateDebut, demande.dateFin)} />
        <Fact
          label="Prolongation"
          value={demande.statut === 'refusee' ? 'Annulée' : plural(demande.semaines, 'semaine', 'semaines')}
        />
        {demande.consentementLe !== null && (
          <Fact label="Consentement RGPD" value={`Donné le ${formatShortDate(dayOf(demande.consentementLe))}`} />
        )}
      </View>
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

// A photo shows in the page, so it is read next to the declaration. A PDF still opens in a tab.
function CertificatePhoto({ demandeId }: { demandeId: number }) {
  const [uri, setUri] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    apiBlob(`/suspensions/${demandeId}/certificat`, { signal: controller.signal }).then(
      (file) => {
        url = URL.createObjectURL(file);
        setUri(url);
      },
      (failure: ApiError) => {
        if (!controller.signal.aborted) setError(failure.message);
      },
    );
    return () => {
      controller.abort();
      if (url !== undefined) URL.revokeObjectURL(url);
    };
  }, [demandeId]);

  if (error !== undefined) {
    return (
      <Text role="alert" style={styles.error}>
        {error}
      </Text>
    );
  }
  if (uri === undefined) return <Text style={styles.small}>Chargement du certificat…</Text>;
  return <Image source={{ uri }} resizeMode="contain" accessibilityLabel="Photo du certificat médical" style={styles.photo} />;
}

function Detail({ demande, onRefused }: { demande: Demande; onRefused: (message: string) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const [fileError, setFileError] = useState<string>();

  async function openCertificate() {
    setFileError(undefined);
    // Opened at once, while the click still counts: a tab opened after the download would be blocked.
    const tab = window.open('', '_blank');
    if (tab === null) {
      setFileError("Votre navigateur a bloqué l'ouverture. Autorisez les fenêtres pour ce site, puis réessayez.");
      return;
    }
    try {
      const file = await apiBlob(`/suspensions/${demande.id}/certificat`);
      tab.location.href = URL.createObjectURL(file);
    } catch (failure) {
      tab.close();
      setFileError((failure as ApiError).message);
    }
  }

  async function refuse() {
    setError(undefined);
    setSending(true);
    try {
      const result = await api<{ finCarte: Day }>(`/suspensions/${demande.id}/refus`, { method: 'POST' });
      onRefused(`Certificat refusé. La carte de ${demande.client} finit le ${toLongDate(result.finCarte)}.`);
    } catch (failure) {
      const problem = failure as ApiError;
      // Someone else was quicker: the list reloads and shows the refusal.
      if (problem.code === 'suspension_decided') {
        onRefused(problem.message);
        return;
      }
      setError(problem.message);
      setSending(false);
    }
  }

  if (demande.statut === 'refusee') {
    return (
      <>
        <Header demande={demande} />
        <View style={styles.refusal}>
          <Tag label="Refusée" tone="neutral" />
          {demande.decideeLe !== null && (
            <Paragraph>{`Le ${instant(demande.decideeLe)}${demande.decideePar === null ? '' : `, par ${demande.decideePar}`}`}</Paragraph>
          )}
        </View>
      </>
    );
  }

  return (
    <>
      <Header demande={demande} />

      <View style={styles.certificate}>
        {demande.certificat === null ? (
          <Text style={styles.small}>Le certificat a été supprimé : il n'est gardé que 3 mois.</Text>
        ) : (
          <>
            <Text style={styles.factValue}>{demande.certificat === 'application/pdf' ? 'Certificat PDF' : 'Certificat (photo)'}</Text>
            {Platform.OS === 'web' && demande.certificat !== 'application/pdf' && <CertificatePhoto demandeId={demande.id} />}
            {Platform.OS === 'web' ? (
              <LinkButton label="Ouvrir le certificat" onPress={openCertificate} />
            ) : (
              <Text style={styles.small}>Ouvrez le certificat depuis un ordinateur.</Text>
            )}
          </>
        )}
        {fileError !== undefined && (
          <Text role="alert" style={styles.error}>
            {fileError}
          </Text>
        )}
      </View>

      <View style={styles.refuse}>
        <Button
          label="Refuser le certificat"
          variant="secondary"
          onPress={() => {
            setError(undefined);
            setConfirming(true);
          }}
        />
      </View>
      {confirming && (
        <ConfirmDialog
          tone="danger"
          tag="Refus"
          title="Refuser ce certificat ?"
          confirmLabel="Refuser le certificat"
          keepLabel="Garder la prolongation"
          busy={sending}
          error={error}
          onConfirm={refuse}
          onClose={() => {
            setConfirming(false);
            setError(undefined);
          }}
        >
          <Paragraph>{`${demande.client} · ${demande.activite}`}</Paragraph>
          <Paragraph>
            {`La carte perd ${demande.semaines === 1 ? 'la semaine ajoutée' : `les ${demande.semaines} semaines ajoutées`}. Les séances réservées après sa nouvelle date de fin sont annulées, et le certificat est supprimé. Le client est prévenu par email.`}
          </Paragraph>
        </ConfirmDialog>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  heading: {
    maxWidth: 720,
    gap: space.m,
  },
  overline: {
    fontFamily: fonts.bold,
    fontSize: textSize.small,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  done: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    lineHeight: 20,
    color: colors.muted,
  },
  columns: {
    gap: space.xxl,
  },
  columnsWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  side: {
    gap: space.m,
  },
  sideWide: {
    width: 320,
  },
  main: {
    flex: 1,
    minWidth: 0,
    gap: space.xl,
  },
  list: {
    borderWidth: sizes.border,
    borderColor: colors.border,
    borderBottomWidth: 0,
  },
  item: {
    minHeight: sizes.touch,
    gap: space.xs,
    paddingVertical: space.m,
    paddingHorizontal: space.l,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  itemTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.s,
  },
  itemCurrent: {
    backgroundColor: colors.primary,
  },
  itemName: {
    flexShrink: 1,
    fontFamily: fonts.bold,
    fontSize: textSize.body,
    color: colors.text,
  },
  itemDetail: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.muted,
  },
  onPrimary: {
    color: colors.surface,
  },
  facts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xl,
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  fact: {
    flexGrow: 1,
    flexBasis: 180,
    gap: space.xs,
  },
  factLabel: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.muted,
  },
  factValue: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
  },
  certificate: {
    minHeight: 200,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s,
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
  refusal: {
    alignItems: 'flex-start',
    gap: space.m,
  },
  refuse: {
    width: 260,
    maxWidth: '100%',
  },
  photo: {
    width: '100%',
    height: 420,
  },
});
