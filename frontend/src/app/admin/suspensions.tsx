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
import { isActive } from '../../components/isActive';
import { Title } from '../../components/Title';
import { colors, fonts, sizes, space, textSize } from '../../theme';
import { addDays, Day, dayOf, extendedEnd, formatRange, formatShortDate, formatTime, MAX_EXTENSION_WEEKS, toLongDate, today } from '../../utils/dates';

type Demande = {
  id: number;
  client: string;
  activite: string;
  formule: string;
  dateDebut: Day;
  dateFin: Day;
  semaines: number;
  finCarte: Day | null;
  statut: 'a_traiter' | 'acceptee' | 'refusee';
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

// B8 (UC24): the admin checks the certificate of each illness declaration, then accepts the weeks asked for or
// other weeks, which extend the card, or refuses, which leaves it unchanged.
export default function Suspensions() {
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const [treated, setTreated] = useState(false);
  const [demandes, setDemandes] = useState<Demande[]>();
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [selectedId, setSelectedId] = useState<number>();
  const [done, setDone] = useState<string>();
  const [pending, setPending] = useState<number>();

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<Demande[]>(`/suspensions/demandes?traitees=${treated}`, { signal: controller.signal }).then(
        (data) => {
          setDemandes(data);
          setLoadError(undefined);
          if (!treated) setPending(data.length);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [treated, attempt]),
  );

  const selected = demandes?.find((demande) => demande.id === selectedId) ?? demandes?.[0];

  function showTreated(value: boolean) {
    setTreated(value);
    setDemandes(undefined);
    setSelectedId(undefined);
    setDone(undefined);
  }

  // The request leaves the list at once, so that it cannot be decided twice while the list reloads.
  function decided(id: number, message: string) {
    setDone(message);
    setDemandes((list) => list?.filter((demande) => demande.id !== id));
    setSelectedId(undefined);
    setAttempt((count) => count + 1);
  }

  return (
    <StaffLayout active="demandes" pendingRequests={pending}>
      <PageHeader title="Demandes">
        <Paragraph>
          Vérifiez le certificat, puis acceptez la durée demandée ou corrigez-la. La carte n'est prolongée qu'à l'acceptation : si elle
          a expiré entre-temps, la prolongation part du jour de l'acceptation.
        </Paragraph>
      </PageHeader>

      {done !== undefined && (
        <Text role="status" style={styles.done}>
          {done}
        </Text>
      )}

      <View style={[styles.columns, wide && styles.columnsWide]}>
        <View style={[styles.side, wide && styles.sideWide]}>
          <View role="tablist" style={styles.tabs}>
            {[
              { value: false, label: `À traiter${pending === undefined ? '' : ` · ${pending}`}` },
              { value: true, label: 'Traitées' },
            ].map((tab) => {
              const current = tab.value === treated;
              return (
                <Pressable
                  key={tab.label}
                  role="tab"
                  aria-selected={current}
                  onPress={() => current || showTreated(tab.value)}
                  style={(state) => [styles.tab, current ? styles.tabActive : isActive(state) && styles.tabHovered]}
                >
                  <Text style={[styles.tabLabel, current && styles.tabLabelActive]}>{tab.label}</Text>
                </Pressable>
              );
            })}
          </View>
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
            <Paragraph>{treated ? "Aucune demande traitée pour l'instant." : 'Aucune demande à traiter.'}</Paragraph>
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
                      {demande.statut === 'a_traiter' && <Tag label="À traiter" />}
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
            {selected.statut === 'a_traiter' ? (
              <Review key={selected.id} demande={selected} onDecided={decided} />
            ) : (
              <Decision demande={selected} />
            )}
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
  if (demande.statut === 'a_traiter') {
    const received = demande.recueLe === null ? '' : ` · reçue ${receivedLabel(demande.recueLe)}`;
    return `Suspension · ${demande.activite}${received}`;
  }
  return `${demande.activite} · ${demande.statut === 'acceptee' ? `acceptée, ${plural(demande.semaines, 'semaine', 'semaines')}` : 'refusée'}`;
}

function Header({ demande }: { demande: Demande }) {
  return (
    <>
      <View style={styles.heading}>
        <Text style={styles.overline}>Demande de suspension</Text>
        <Title>{demande.client}</Title>
        {demande.recueLe !== null && <Paragraph>{`Reçue le ${instant(demande.recueLe)}`}</Paragraph>}
      </View>
      <View style={styles.facts}>
        <Fact label="Carte concernée" value={`${demande.activite} · ${demande.formule}`} />
        {demande.statut === 'a_traiter' && demande.finCarte !== null && <Fact label="Fin actuelle" value={toLongDate(demande.finCarte)} />}
        <Fact
          label="Période d'arrêt"
          value={`${formatRange(demande.dateDebut, demande.dateFin)} · ${plural(demande.semaines, 'semaine', 'semaines')}`}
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

// A photo shows in the page, so the admin reads it next to the decision. A PDF still opens in a tab.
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

function Review({ demande, onDecided }: { demande: Demande; onDecided: (id: number, message: string) => void }) {
  const [granted, setGranted] = useState(Math.min(Math.max(demande.semaines, 1), MAX_EXTENSION_WEEKS));
  const [confirmRefusal, setConfirmRefusal] = useState(false);
  const [sending, setSending] = useState<'accept' | 'refuse'>();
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

  async function decide(accepter: boolean) {
    setError(undefined);
    setSending(accepter ? 'accept' : 'refuse');
    try {
      const result = await api<{ finCarte: Day | null }>(`/suspensions/${demande.id}/decision`, {
        method: 'POST',
        body: accepter ? { accepter, semaines: granted } : { accepter },
      });
      const end = result.finCarte === null ? '' : ` La carte de ${demande.client} finit le ${toLongDate(result.finCarte)}.`;
      onDecided(demande.id, `${accepter ? 'Suspension acceptée.' : 'Suspension refusée.'}${end}`);
    } catch (failure) {
      const problem = failure as ApiError;
      // Another admin was quicker: the request leaves the list, with the reason.
      if (problem.code === 'suspension_decided') {
        onDecided(demande.id, problem.message);
        return;
      }
      setError(problem.message);
      setSending(undefined);
    }
  }

  return (
    <>
      <Header demande={demande} />

      <View style={[styles.columns, styles.reviewColumns]}>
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

        <View style={styles.decision}>
          <Text role="heading" style={styles.listTitle}>
            Prolongation accordée
          </Text>
          <View role="group" accessibilityLabel="Prolongation accordée" style={styles.stepper}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Une semaine de moins"
              disabled={granted <= 1}
              onPress={() => setGranted(granted - 1)}
              style={(state) => [styles.step, granted <= 1 ? styles.stepOff : isActive(state) && styles.stepHovered]}
            >
              <Text style={[styles.stepLabel, granted <= 1 && styles.stepLabelOff]}>−</Text>
            </Pressable>
            <Text aria-live="polite" style={styles.stepValue}>
              {plural(granted, 'semaine', 'semaines')}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Une semaine de plus"
              disabled={granted >= MAX_EXTENSION_WEEKS}
              onPress={() => setGranted(granted + 1)}
              style={(state) => [styles.step, granted >= MAX_EXTENSION_WEEKS ? styles.stepOff : isActive(state) && styles.stepHovered]}
            >
              <Text style={[styles.stepLabel, granted >= MAX_EXTENSION_WEEKS && styles.stepLabelOff]}>+</Text>
            </Pressable>
          </View>
          {granted !== demande.semaines && (
            <Text style={styles.small}>{`Le client a demandé ${plural(demande.semaines, 'semaine', 'semaines')}.`}</Text>
          )}
          {demande.finCarte !== null && (
            <View style={styles.preview}>
              <Text style={styles.factLabel}>Nouvelle fin de carte</Text>
              <Text style={styles.factValue}>{`${toLongDate(demande.finCarte)} → ${toLongDate(extendedEnd(demande.finCarte, granted))}`}</Text>
            </View>
          )}
          <Text style={styles.small}>Le certificat est supprimé dès la décision. Le client est prévenu par email s'il en a un.</Text>
        </View>
      </View>

      {error !== undefined && !confirmRefusal && (
        <Text role="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <View style={styles.actions}>
        <View style={styles.action}>
          <Button
            label="Accepter la suspension"
            loading={sending === 'accept'}
            disabled={sending !== undefined}
            onPress={() => decide(true)}
          />
        </View>
        <View style={styles.action}>
          <Button
            label="Refuser"
            variant="secondary"
            disabled={sending !== undefined}
            onPress={() => {
              setError(undefined);
              setConfirmRefusal(true);
            }}
          />
        </View>
      </View>
      {confirmRefusal && (
        <ConfirmDialog
          tone="danger"
          tag="Refus"
          title="Refuser la suspension ?"
          confirmLabel="Refuser la suspension"
          keepLabel="Garder la demande"
          busy={sending === 'refuse'}
          error={error}
          onConfirm={() => decide(false)}
          onClose={() => {
            setConfirmRefusal(false);
            setError(undefined);
          }}
        >
          <Paragraph>{`${demande.client} · ${demande.activite}`}</Paragraph>
          <Paragraph>La carte n'est pas prolongée. Le client est prévenu par email s'il en a un.</Paragraph>
        </ConfirmDialog>
      )}
    </>
  );
}

function Decision({ demande }: { demande: Demande }) {
  const accepted = demande.statut === 'acceptee';
  return (
    <>
      <Header demande={demande} />
      <View style={styles.decision}>
        <Tag label={accepted ? 'Acceptée' : 'Refusée'} tone={accepted ? 'accent' : 'neutral'} />
        <View style={styles.facts}>
          {accepted && <Fact label="Durée accordée" value={plural(demande.semaines, 'semaine', 'semaines')} />}
          {demande.finCarte !== null && <Fact label="Fin de la carte" value={toLongDate(demande.finCarte)} />}
          {demande.decideeLe !== null && (
            <Fact label="Décision" value={`Le ${instant(demande.decideeLe)}${demande.decideePar === null ? '' : `, par ${demande.decideePar}`}`} />
          )}
        </View>
      </View>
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
  listTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 17,
    textTransform: 'uppercase',
    color: colors.primary,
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
  reviewColumns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  certificate: {
    flexGrow: 1,
    flexBasis: 260,
    minHeight: 200,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s,
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt,
  },
  photo: {
    width: '100%',
    height: 420,
  },
  decision: {
    flexGrow: 1,
    flexBasis: 260,
    alignItems: 'flex-start',
    gap: space.m,
  },
  preview: {
    alignSelf: 'stretch',
    gap: space.xs,
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
  },
  tabs: {
    flexDirection: 'row',
    gap: space.xl,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  tab: {
    minHeight: 48,
    justifyContent: 'center',
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
    marginBottom: -sizes.border,
  },
  tabActive: {
    borderBottomColor: colors.primary,
  },
  tabHovered: {
    borderBottomColor: colors.border,
  },
  tabLabel: {
    fontFamily: fonts.semibold,
    fontSize: textSize.body,
    color: colors.muted,
  },
  tabLabelActive: {
    color: colors.primary,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: sizes.border,
    borderColor: colors.muted,
  },
  step: {
    width: sizes.control,
    height: sizes.control,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  stepHovered: {
    backgroundColor: colors.surfaceAlt,
  },
  stepOff: {
    backgroundColor: colors.surfaceAlt,
  },
  stepLabel: {
    fontFamily: fonts.extrabold,
    fontSize: 22,
    color: colors.primary,
  },
  stepLabelOff: {
    color: colors.muted,
  },
  stepValue: {
    minWidth: 140,
    textAlign: 'center',
    fontFamily: fonts.semibold,
    fontSize: textSize.body,
    color: colors.text,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.m,
  },
  action: {
    width: 260,
    maxWidth: '100%',
  },
});
