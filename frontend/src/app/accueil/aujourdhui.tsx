import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, ScrollViewInstance, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { isSecretariat, useAuth } from '../../auth/AuthProvider';
import { Button } from '../../components/Button';
import { CancelSeance } from '../../components/CancelSeance';
import { ClientSearch } from '../../components/ClientSearch';
import { LinkButton } from '../../components/LinkButton';
import { PageHeader } from '../../components/PageHeader';
import { Paragraph } from '../../components/Paragraph';
import { SectionTitle } from '../../components/SectionTitle';
import { StaffLayout } from '../../components/StaffLayout';
import { Tag } from '../../components/Tag';
import { TextField } from '../../components/TextField';
import { isActive } from '../../components/isActive';
import { colors, fonts, sizes, space } from '../../theme';
import { addDays, Day, dayOf, formatDeadline, formatLongDay, formatShortDate, formatTime, isNow, today, toLongDate } from '../../utils/dates';

// Four and a half rows of 80 px: the cut row shows that the list scrolls.
const ROSTER_HEIGHT = 360;
// About four sessions and a half, for the same reason: a busy day does not push the page far down.
const SESSIONS_HEIGHT = 560;
// The screen stays open all day at the desk: bookings and cancellations made online show up within a minute.
const REFRESH_MS = 60_000;

type SeanceDuJour = {
  id: number;
  activite: string;
  debut: string;
  fin: string;
  capacite: number;
  inscrits: number;
  pointes: number;
  annulee: boolean;
};

type Jour = { jour: Day; seances: SeanceDuJour[] };

type Presence = 'non_pointe' | 'present' | 'absent';

type Inscrit = {
  reservationId: number;
  clientId: string;
  nom: string;
  prenom: string;
  presence: Presence;
  seancesRestantes: number | null;
  dateFin: string | null;
  finProche: boolean;
  reserveeLe: string;
  sansCompte: boolean;
};

// `prevenu`: a freed place is held for them until `expireLe`.
type ClientEnAttente = {
  clientId: string;
  nom: string;
  prenom: string;
  statut: 'prevenu' | 'en_attente';
  inscritLe: string;
  expireLe: string | null;
};

type SeancePresences = {
  id: number;
  activite: string;
  debut: string;
  fin: string;
  capacite: number;
  capaciteActivite: number;
  placesLibres: number;
  annulee: boolean;
  inscrits: Inscrit[];
  attente: ClientEnAttente[];
};

// The session to open first: the one going on, else the next one, else the last one of the day.
function defaultSeance(seances: SeanceDuJour[]): number | undefined {
  const open = seances.filter((seance) => !seance.annulee);
  const now = Date.now();
  return (
    open.find(isNow)?.id ??
    open.find((seance) => new Date(seance.debut).getTime() > now)?.id ??
    open[open.length - 1]?.id
  );
}

function creditLabel(inscrit: Inscrit): string {
  const seances =
    inscrit.seancesRestantes === null
      ? 'Séances illimitées'
      : `${inscrit.seancesRestantes} ${inscrit.seancesRestantes === 1 ? 'séance restante' : 'séances restantes'}`;
  return inscrit.dateFin === null ? seances : `${seances} · jusqu'au ${toLongDate(inscrit.dateFin)}`;
}

// B1 and B2 (UC18): the day's sessions, and the attendance of the chosen one, in place of the paper sheet.
// Opened from a session's screen with `jour` and `seance`: that session is shown first.
export default function Aujourdhui() {
  const params = useLocalSearchParams<{ jour?: string; seance?: string }>();
  const [day, setDay] = useState<Day>(params.jour ?? today());
  const [jour, setJour] = useState<Jour>();
  const [selected, setSelected] = useState<number | undefined>(params.seance === undefined ? undefined : Number(params.seance));
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const reload = () => setAttempt((count) => count + 1);
  const tick = useRefresh();
  const listScroll = useRef<ScrollViewInstance>(null);
  // Rows are placed within their list: the finished sessions' list starts lower in the scroll.
  const rows = useRef(new Map<number, { y: number; height: number; finished: boolean }>());
  const finishedTop = useRef(0);
  const listView = useRef({ offset: 0, height: 0 });

  // The banner or the day's default can pick a session out of the list's sight: the list scrolls to it.
  const reveal = useCallback((id: number | undefined) => {
    const row = id === undefined ? undefined : rows.current.get(id);
    const { offset, height } = listView.current;
    if (row === undefined || height === 0) return;
    const top = row.y + (row.finished ? finishedTop.current : 0);
    if (top < offset) listScroll.current?.scrollTo({ y: top, animated: true });
    else if (top + row.height > offset + height) listScroll.current?.scrollTo({ y: top + row.height - height, animated: true });
  }, []);
  useEffect(() => reveal(selected), [reveal, selected]);

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<Jour>(`/presences?jour=${day}`, { signal: controller.signal }).then(
        (data) => {
          setJour(data);
          setLoadError(undefined);
          setSelected((current) =>
            current !== undefined && data.seances.some((seance) => seance.id === current) ? current : defaultSeance(data.seances),
          );
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [day, attempt, tick]),
  );

  const showDay = (next: Day) => {
    setJour(undefined);
    setSelected(undefined);
    setDay(next);
  };

  // Sessions over go to the end of the list: the desk works on the ones to come.
  const now = Date.now();
  const seances = jour?.seances ?? [];
  const upcoming = seances.filter((seance) => new Date(seance.fin).getTime() > now);
  const finished = seances.filter((seance) => new Date(seance.fin).getTime() <= now);

  const renderSeance = (seance: SeanceDuJour, done: boolean) => {
    const current = isNow(seance) && !seance.annulee;
    const chosen = seance.id === selected;
    return (
      <Pressable
        key={seance.id}
        role="listitem"
        accessibilityRole="button"
        aria-selected={chosen}
        disabled={seance.annulee}
        onPress={() => setSelected(seance.id)}
        onLayout={(event) => {
          rows.current.set(seance.id, { ...event.nativeEvent.layout, finished: done });
          if (chosen) reveal(seance.id);
        }}
        style={(state) => [
          styles.seance,
          current && styles.seanceNow,
          chosen ? styles.seanceChosen : !seance.annulee && isActive(state) && styles.seanceHovered,
        ]}
      >
        <View style={styles.seanceTop}>
          <Text style={[styles.seanceTime, done && styles.seanceTimeDone, chosen && styles.onDark]}>
            {formatTime(seance.debut)} – {formatTime(seance.fin)}
          </Text>
          {current && <Tag label="En cours" />}
          {seance.annulee && <Tag label="Annulée" tone="neutral" />}
        </View>
        <Tag label={seance.activite} tone="soft" />
        {!seance.annulee && (
          <Text style={[styles.small, chosen && styles.onDark]}>
            {seance.inscrits}/{seance.capacite} inscrits · {seance.pointes} pointés
          </Text>
        )}
      </Pressable>
    );
  };

  return (
    <StaffLayout active="aujourdhui">
      <PageHeader title={day === today() ? "Aujourd'hui" : formatLongDay(day)}>
        {day === today() && <Paragraph>{formatLongDay(day)}</Paragraph>}
        <View style={styles.dayNav}>
          <LinkButton label="Jour précédent" onPress={() => showDay(addDays(day, -1))} />
          {day !== today() && <LinkButton label="Revenir à aujourd'hui" onPress={() => showDay(today())} />}
          <LinkButton label="Jour suivant" onPress={() => showDay(addDays(day, 1))} />
        </View>
      </PageHeader>

      {jour === undefined ? (
        loadError === undefined ? (
          <Paragraph>Chargement…</Paragraph>
        ) : (
          <Text role="alert" style={styles.error}>
            {loadError}
          </Text>
        )
      ) : jour.seances.length === 0 ? (
        <Paragraph>Aucune séance ce jour-là.</Paragraph>
      ) : (
        <>
          {day === today() && <NowBanner seances={jour.seances} selected={selected} onOpen={setSelected} />}
          <View style={styles.columns}>
            <ScrollView
              ref={listScroll}
              style={styles.listScroll}
              scrollEventThrottle={100}
              onScroll={(event) => (listView.current.offset = event.nativeEvent.contentOffset.y)}
              onLayout={(event) => {
                listView.current.height = event.nativeEvent.layout.height;
                reveal(selected);
              }}
            >
              {upcoming.length > 0 && (
                <View role="list" style={styles.list}>
                  {upcoming.map((seance) => renderSeance(seance, false))}
                </View>
              )}
              {finished.length > 0 && (
                <>
                  <View style={[styles.finishedTitle, upcoming.length > 0 && styles.finished]}>
                    <SectionTitle>Terminées</SectionTitle>
                  </View>
                  <View
                    role="list"
                    accessibilityLabel="Séances terminées"
                    style={styles.list}
                    onLayout={(event) => (finishedTop.current = event.nativeEvent.layout.y)}
                  >
                    {finished.map((seance) => renderSeance(seance, true))}
                  </View>
                </>
              )}
            </ScrollView>
            {selected !== undefined && <Attendance key={selected} seanceId={selected} tick={tick} onChanged={reload} />}
          </View>
        </>
      )}
    </StaffLayout>
  );
}

// A count that goes up every minute, and when the employee comes back to the browser tab.
function useRefresh(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const refresh = () => {
      if (Platform.OS !== 'web' || document.visibilityState === 'visible') setTick((count) => count + 1);
    };
    const timer = setInterval(refresh, REFRESH_MS);
    if (Platform.OS !== 'web') return () => clearInterval(timer);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return tick;
}

// What the desk needs first: the session going on, else the next one of the day. Pressed, it opens its sheet.
// Hidden while that sheet is open: it would repeat it.
function NowBanner({ seances, selected, onOpen }: { seances: SeanceDuJour[]; selected: number | undefined; onOpen: (id: number) => void }) {
  const open = seances.filter((seance) => !seance.annulee);
  const now = open.find(isNow);
  const seance = now ?? open.find((item) => new Date(item.debut).getTime() > Date.now());
  if (seance === undefined || seance.id === selected) return null;

  const summary = `${seance.activite} · ${formatTime(seance.debut)} – ${formatTime(seance.fin)} · ${seance.inscrits} inscrits sur ${seance.capacite} · ${seance.pointes} pointés`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${now === undefined ? 'Prochaine séance' : 'Séance en cours'} : ${summary}. Ouvrir la feuille de présence`}
      onPress={() => onOpen(seance.id)}
      style={(state) => [styles.banner, isActive(state) && styles.bannerActive]}
    >
      <Tag label={now === undefined ? 'Prochaine séance' : 'En cours'} />
      <Text style={styles.bannerText}>{summary}</Text>
      <Text style={styles.bannerLink}>Feuille de présence →</Text>
    </Pressable>
  );
}

function Attendance({ seanceId, tick, onChanged }: { seanceId: number; tick: number; onChanged: () => void }) {
  const { roles } = useAuth();
  const router = useRouter();
  const [seance, setSeance] = useState<SeancePresences>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [attempt, setAttempt] = useState(0);
  const isFuture = seance !== undefined && dayOf(seance.debut) > today();

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<SeancePresences>(`/presences/seances/${seanceId}`, { signal: controller.signal }).then(
        (data) => {
          setSeance(data);
          setError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setError(failure.message);
        },
      );
      return () => controller.abort();
    }, [seanceId, attempt, tick]),
  );

  const refresh = () => {
    setAttempt((count) => count + 1);
    onChanged();
  };

  const run = async (call: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await call();
      refresh();
    } catch (failure) {
      setError((failure as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  const mark = (inscrit: Inscrit, presence: Presence) =>
    run(() =>
      api(`/presences/reservations/${inscrit.reservationId}`, {
        method: 'PUT',
        body: { presence: inscrit.presence === presence ? 'non_pointe' : presence },
      }),
    );

  if (seance === undefined) {
    return error === undefined ? (
      <Paragraph>Chargement…</Paragraph>
    ) : (
      <Text role="alert" style={styles.error}>
        {error}
      </Text>
    );
  }

  const unmarked = seance.inscrits.filter((inscrit) => inscrit.presence === 'non_pointe').length;
  const shown = seance.inscrits.filter((inscrit) => matches(`${inscrit.nom} ${inscrit.prenom}`, query));

  return (
    <View style={styles.sheet}>
      <View style={styles.sheetHeading}>
        <Text role="heading" style={styles.sheetTitle}>
          {seance.activite} · {formatTime(seance.debut)}
        </Text>
        <Text style={styles.small}>
          {seance.inscrits.length}/{seance.capacite} inscrits
          {unmarked > 0 && ` · ${unmarked} à pointer`}
        </Text>
      </View>

      {!seance.annulee && new Date(seance.debut).getTime() > Date.now() && <Places seance={seance} onChanged={refresh} />}

      {isFuture && <Paragraph>Les présences se prennent à partir du jour de la séance.</Paragraph>}
      {seance.inscrits.length === 0 && <Paragraph>Personne n'est inscrit à cette séance.</Paragraph>}

      {!isFuture && unmarked > 0 && (
        <View style={styles.action}>
          <Button
            label="Tous présents"
            loading={busy}
            onPress={() => run(() => api(`/presences/seances/${seanceId}/tous-presents`, { method: 'POST' }))}
          />
        </View>
      )}

      {error !== undefined && (
        <Text role="alert" style={styles.error}>
          {error}
        </Text>
      )}

      {seance.inscrits.length > 0 && (
        <TextField label="Rechercher un inscrit" placeholder="Nom ou prénom" value={query} onChangeText={setQuery} maxLength={80} />
      )}

      {seance.inscrits.length > 0 && (
        <View style={styles.roster}>
          <View style={styles.rosterHead}>
            <Text style={styles.headCell}>Client</Text>
            <Text style={styles.headCell}>Présence</Text>
          </View>
          <ScrollView nestedScrollEnabled style={styles.rosterScroll}>
            {shown.length === 0 && <Text style={[styles.small, styles.noMatch]}>{`Aucun inscrit ne correspond à « ${query.trim()} ».`}</Text>}
            {shown.map((inscrit, index) => (
              <View key={inscrit.reservationId} style={[styles.client, index > 0 && styles.divider]}>
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel={`Fiche de ${inscrit.prenom} ${inscrit.nom}`}
                  onPress={() => router.push({ pathname: '/accueil/clients', params: { id: inscrit.clientId } })}
                  style={styles.clientText}
                >
                  {(state) => (
                    <>
                      <Text style={[styles.clientName, isActive(state) && styles.clientNameActive]}>
                        {inscrit.nom} {inscrit.prenom}
                      </Text>
                      <Text style={styles.small}>{creditLabel(inscrit)}</Text>
                      {inscrit.finProche && <Tag label="Fin de carte proche" tone="soft" />}
                    </>
                  )}
                </Pressable>
                <View role="radiogroup" accessibilityLabel={`Présence de ${inscrit.prenom} ${inscrit.nom}`} style={styles.choices}>
                  {(['present', 'absent'] as const).map((presence) => {
                    const checked = inscrit.presence === presence;
                    const tone = presence === 'present' ? presenceStyles.present : presenceStyles.absent;
                    const label = presence === 'present' ? 'Présent' : 'Absent';
                    return (
                      <Pressable
                        key={presence}
                        accessibilityRole="radio"
                        accessibilityLabel={label}
                        aria-checked={checked}
                        disabled={busy || isFuture}
                        onPress={() => mark(inscrit, presence)}
                        style={(state) => [
                          styles.choice,
                          checked ? tone.checked : !busy && !isFuture && isActive(state) && tone.hovered,
                        ]}
                      >
                        {(state) => (
                          <Text
                            style={[
                              styles.choiceLabel,
                              checked ? styles.choiceLabelChecked : !busy && !isFuture && isActive(state) && tone.label,
                            ]}
                          >
                            {label}
                          </Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))}
          </ScrollView>
        </View>
      )}

      {!seance.annulee && new Date(seance.fin).getTime() > Date.now() && <WaitingList attente={seance.attente} />}

      {dayOf(seance.debut) === today() &&
        new Date(seance.fin).getTime() > Date.now() &&
        (seance.placesLibres === 0 ? (
          <Paragraph>Séance complète : impossible d'ajouter un client sans réservation.</Paragraph>
        ) : adding ? (
          <View style={styles.walkIn}>
            <Text style={styles.label}>Client venu sans réservation</Text>
            <ClientSearch
              onSelect={(client) =>
                run(async () => {
                  await api(`/presences/seances/${seanceId}/sans-reservation`, { method: 'POST', body: { clientId: client.id } });
                  setAdding(false);
                })
              }
            />
            <LinkButton label="Annuler" onPress={() => setAdding(false)} />
          </View>
        ) : (
          <LinkButton label="Ajouter un client sans réservation" onPress={() => setAdding(true)} />
        ))}

      {isSecretariat(roles) && !seance.annulee && new Date(seance.debut).getTime() > Date.now() && (
        <CancelSeance seanceId={seance.id} inscrits={seance.inscrits.length} onCancelled={refresh} />
      )}
    </View>
  );
}

// The staff see who waits for a place, in the order places are offered; the clients never do.
function WaitingList({ attente }: { attente: ClientEnAttente[] }) {
  return (
    <View style={styles.waiting}>
      <Text role="heading" style={styles.label}>
        Liste d'attente
      </Text>
      {attente.length === 0 ? (
        <Text style={styles.small}>Personne n'attend.</Text>
      ) : (
        <View role="list">
          {attente.map((client, index) => (
            <View key={client.clientId} role="listitem" style={[styles.client, index > 0 && styles.divider]}>
              <View style={styles.clientText}>
                <Text style={styles.clientName}>
                  {index + 1}. {client.nom} {client.prenom}
                </Text>
                <Text style={styles.small}>
                  {client.statut === 'prevenu' && client.expireLe !== null
                    ? `Place proposée, réponse attendue avant ${formatDeadline(client.expireLe)}`
                    : `En attente depuis le ${formatShortDate(dayOf(client.inscritLe))}`}
                </Text>
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

// Each word of the search, in any order, case and accents ignored: "anne lambert" finds "Lambert Anne".
function matches(name: string, query: string): boolean {
  const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return plain(query).split(/\s+/).every((word) => plain(name).includes(word));
}

// Present in teal and absent in red, on hover and once marked. The word is always written out.
const presenceStyles = {
  present: StyleSheet.create({
    checked: { borderColor: colors.primary, backgroundColor: colors.primary },
    hovered: { borderColor: colors.primary, backgroundColor: colors.surfaceAlt },
    label: { color: colors.primary },
  }),
  absent: StyleSheet.create({
    checked: { borderColor: colors.error, backgroundColor: colors.error },
    hovered: { borderColor: colors.error, backgroundColor: colors.surfaceAlt },
    label: { color: colors.error },
  }),
};

// A machine out of order: one place less for this session only. When it is full, the client booked last loses
// their place, gets their session back and an email.
function Places({ seance, onChanged }: { seance: SeancePresences; onChanged: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();
  const held = seance.capacite - seance.inscrits.length - seance.placesLibres;
  const last = [...seance.inscrits].sort((a, b) => b.reserveeLe.localeCompare(a.reserveeLe))[0];

  async function change(capacite: number) {
    setBusy(true);
    setError(undefined);
    setDone(undefined);
    try {
      const result = await api<{ capacite: number; desinscrits: string[] }>(`/seances/${seance.id}/capacite`, {
        method: 'PUT',
        body: { capacite },
      });
      setConfirming(false);
      if (result.desinscrits.length > 0)
        setDone(
          `${result.desinscrits.join(', ')} : réservation annulée, séance rendue sur la carte.${last?.sansCompte ? ' Pas d\'adresse email : prévenez ce client par téléphone.' : ''}`,
        );
      onChanged();
    } catch (failure) {
      setError((failure as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  const remove = () => (seance.placesLibres > 0 ? change(seance.capacite - 1) : setConfirming(true));

  return (
    <View style={styles.places}>
      <View style={styles.placesRow}>
        <Text style={styles.placesText}>
          {seance.capacite} {seance.capacite === 1 ? 'place' : 'places'}
          {seance.capacite < seance.capaciteActivite && ` sur ${seance.capaciteActivite}`}
        </Text>
        {seance.capacite > 1 && !confirming && <LinkButton label="Retirer une place" onPress={remove} />}
        {seance.capacite < seance.capaciteActivite && !confirming && (
          <LinkButton label="Remettre une place" onPress={() => change(seance.capacite + 1)} />
        )}
      </View>
      {confirming && (
        <View style={styles.confirm}>
          <Paragraph>
            {held > 0
              ? "La séance est complète : la place gardée pour la liste d'attente sera retirée."
              : `La séance est complète : la réservation la plus récente, celle de ${last?.prenom} ${last?.nom}, sera annulée et la séance rendue sur sa carte. ${last?.sansCompte ? "Pas d'adresse email : prévenez ce client par téléphone." : 'Un mail l\'en informe.'}`}
          </Paragraph>
          <View style={styles.confirmRow}>
            <View style={styles.action}>
              <Button label="Retirer la place" variant="secondary" loading={busy} onPress={() => change(seance.capacite - 1)} />
            </View>
            <LinkButton label="Garder la place" onPress={() => setConfirming(false)} />
          </View>
        </View>
      )}
      {done !== undefined && <Text style={styles.small}>{done}</Text>}
      {error !== undefined && (
        <Text role="alert" style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  places: {
    gap: space.s,
  },
  placesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space.xl,
  },
  placesText: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
  },
  confirm: {
    gap: space.m,
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
  },
  confirmRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.l,
  },
  banner: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.l,
    padding: space.xl,
    backgroundColor: colors.primary,
  },
  bannerActive: {
    backgroundColor: colors.primaryDark,
  },
  bannerText: {
    flexGrow: 1,
    flexShrink: 1,
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.surface,
  },
  bannerLink: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    textDecorationLine: 'underline',
    color: colors.surface,
  },
  dayNav: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: space.xl,
  },
  columns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    gap: space.xl,
  },
  listScroll: {
    flexGrow: 1,
    flexBasis: 260,
    maxWidth: 360,
    maxHeight: SESSIONS_HEIGHT,
  },
  list: {
    gap: space.s,
  },
  seance: {
    gap: space.xs,
    padding: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  seanceNow: {
    borderColor: colors.primary,
    borderWidth: 2,
  },
  seanceChosen: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  seanceHovered: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceAlt,
  },
  seanceTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.s,
  },
  seanceTime: {
    fontFamily: fonts.extrabold,
    fontSize: 16,
    color: colors.primary,
  },
  seanceTimeDone: {
    color: colors.muted,
  },
  finishedTitle: {
    paddingBottom: space.s,
  },
  finished: {
    marginTop: space.l,
  },
  onDark: {
    color: colors.surface,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  sheet: {
    flexGrow: 2,
    flexBasis: 420,
    maxWidth: 720,
    gap: space.l,
  },
  sheetHeading: {
    gap: space.xs,
  },
  sheetTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 22,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  roster: {
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  rosterHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: space.m,
    paddingHorizontal: space.l,
    backgroundColor: colors.primary,
  },
  headCell: {
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: colors.surface,
  },
  rosterScroll: {
    maxHeight: ROSTER_HEIGHT,
  },
  client: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.m,
    paddingHorizontal: space.l,
  },
  // Between rows only: the frame draws the outer lines, even where the list is cut.
  divider: {
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
  },
  noMatch: {
    padding: space.l,
  },
  clientText: {
    flexGrow: 1,
    flexBasis: 220,
    gap: space.xs,
  },
  clientName: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.text,
  },
  clientNameActive: {
    color: colors.primary,
    textDecorationLine: 'underline',
  },
  choices: {
    flexDirection: 'row',
    gap: space.s,
  },
  choice: {
    minHeight: sizes.touch,
    minWidth: 96,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  choiceLabel: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
  choiceLabelChecked: {
    color: colors.surface,
  },
  action: {
    width: '100%',
    maxWidth: 340,
  },
  walkIn: {
    gap: space.m,
  },
  waiting: {
    gap: space.s,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.error,
  },
});
