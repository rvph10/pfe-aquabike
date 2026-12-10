import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { isSecretariat, useAuth } from '../../auth/AuthProvider';
import { Button } from '../../components/Button';
import { CancelButton } from '../../components/CancelButton';
import { Chips } from '../../components/Chips';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DateField } from '../../components/DateField';
import { LinkButton } from '../../components/LinkButton';
import { NumberField } from '../../components/NumberField';
import { PageHeader } from '../../components/PageHeader';
import { Paragraph } from '../../components/Paragraph';
import { PhoneField } from '../../components/PhoneField';
import { SeanceDialog } from '../../components/SeanceDialog';
import { StaffLayout } from '../../components/StaffLayout';
import { Tabs } from '../../components/Tabs';
import { Tag } from '../../components/Tag';
import { TextField } from '../../components/TextField';
import { Title } from '../../components/Title';
import { isActive } from '../../components/isActive';
import { colors, fonts, sizes, space, textSize } from '../../theme';
import {
  adultBirthLimit,
  ageOn,
  Day,
  dayOf,
  daysBetween,
  extendedEnd,
  formatLongDay,
  formatShortDate,
  formatShortDay,
  formatTime,
  MAX_EXTENSION_WEEKS,
  toLongDate,
  today,
} from '../../utils/dates';
import { formatPrice } from '../../utils/prices';

// From this width the list and the open file sit side by side.
const WIDE = 1100;
// Below this width the coming sessions are listed one under the other.
const TABLE = 640;
// Below this width the client list drops its columns.
const LIST_TABLE = 520;
// Table columns sized to their longest content: "Mercredi 30 décembre", "Aquagym senior", "18h30".
const COLUMNS = [220, 180, 100].map((width) => ({ flexGrow: 0, flexShrink: 1, flexBasis: width }));
const LABELS = ['Date', 'Activité', 'Heure', 'Annulation'];
// Four and a half rows of 61 px: the cut row shows that the list scrolls.
const BOOKINGS_HEIGHT = 275;
const SEARCH_DELAY_MS = 250;
// The coming sessions shown on the overview; the others are under Réservations.
const OVERVIEW_BOOKINGS = 3;

type Filter = 'tous' | 'carte' | 'fin_proche' | 'absents' | 'sans_email';

type Row = {
  id: string;
  nom: string;
  prenom: string;
  dateNaissance: Day;
  sansCompte: boolean;
  actif: boolean;
  cartes: { activite: string; seancesRestantes: number | null; dateFin: Day | null }[];
  derniereVenue: string | null;
  prochaine: string | null;
  finProche: boolean;
  absent: boolean;
};

type ClientList = {
  compteurs: { tous: number; carte: number; finProche: number; absents: number; sansEmail: number };
  total: number;
  semainesAbsence: number;
  clients: Row[];
};

type Payment = { montant: number; moyen: 'en_ligne' | 'virement' | 'qr_code' | 'especes'; payeLe: string | null };

// An admin's extension of the pass: `par` is the admin's name.
type Extension = { semaines: number; motif: string; par: string; le: string };

type Card = {
  id: number;
  activite: string;
  formule: string;
  statut: 'actif' | 'en_file' | 'en_attente_paiement' | 'expire';
  nbSeances: number | null;
  seancesRestantes: number | null;
  dateDebut: string | null;
  dateFin: string | null;
  paiement: Payment | null;
  prolongations: Extension[];
};

type Booking = { id: number; seanceId: number; activite: string; debut: string; limiteAnnulation: string; seanceAnnulee: boolean };

type Visit = { seanceId: number; activite: string; debut: string; presence: 'present' | 'absent' | 'non_pointe' };

type ClientDetail = {
  id: string;
  nom: string;
  prenom: string;
  email: string | null;
  telephone: string | null;
  dateNaissance: string;
  adresse: string;
  dateInscription: string;
  actif: boolean;
  abonnements: Card[];
  reservations: Booking[];
  historique: Visit[];
  venues: number;
};

type Section = 'apercu' | 'cartes' | 'reservations' | 'historique';

// Client, card, last visit, next session.
const listColumns = [3.2, 2.8, 2, 2.2].map((grow) => ({ flexGrow: grow, flexShrink: 1, flexBasis: 0 }));

const paymentMethods: Record<Payment['moyen'], string> = {
  en_ligne: 'en ligne',
  virement: 'par virement',
  qr_code: 'par QR code',
  especes: 'en espèces',
};

const presences: Record<Visit['presence'], { label: string; tone: 'accent' | 'neutral' | 'soft' }> = {
  present: { label: 'Présent', tone: 'soft' },
  absent: { label: 'Absent', tone: 'neutral' },
  non_pointe: { label: 'Non noté', tone: 'neutral' },
};

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function cardLabel(card: Row['cartes'][number]): string {
  return `${card.activite} · ${card.seancesRestantes === null ? 'illimitée' : plural(card.seancesRestantes, 'restante', 'restantes')}`;
}

// "Aujourd'hui", "Hier", "Mar. 8 déc.", "Il y a 4 semaines", "Il y a 3 mois".
function lastVisitLabel(instant: string | null): string {
  if (instant === null) return 'Aucune venue';
  const days = daysBetween(dayOf(instant), today());
  if (days === 0) return "Aujourd'hui";
  if (days === 1) return 'Hier';
  if (days < 7) return formatShortDay(dayOf(instant));
  if (days < 60) return `Il y a ${plural(Math.floor(days / 7), 'semaine', 'semaines')}`;
  return `Il y a ${Math.floor(days / 30)} mois`;
}

function nextLabel(instant: string | null): string {
  return instant === null ? 'Aucune' : `${formatShortDay(dayOf(instant))} · ${formatTime(instant)}`;
}

// B3: the clients, filtered on what to follow up, and the file of the one chosen.
export default function Clients() {
  const router = useRouter();
  // `chercher` changes on each press of the / key: the search starts again, with the cursor in it.
  const { id, chercher } = useLocalSearchParams<{ id?: string; chercher?: string }>();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;

  return (
    <StaffLayout active="clients">
      {wide || id === undefined ? (
        <>
          <PageHeader
            title="Clients"
            action={<Button label="Nouveau client" variant="secondary" onPress={() => router.push('/accueil/nouveau-client')} />}
          >
            <Paragraph>Cherchez par nom ou date de naissance, ou choisissez qui suivre. Choisissez un client pour ouvrir sa fiche.</Paragraph>
          </PageHeader>
          <View style={[styles.layout, wide && styles.layoutWide]}>
            <View style={styles.listColumn}>
              <ClientList
                key={chercher}
                selectedId={id}
                autoFocus={chercher !== undefined}
                onSelect={(client) => router.setParams({ id: client })}
              />
            </View>
            {id !== undefined && (
              <View style={styles.fileColumn}>
                <ClientFile key={id} id={id} />
              </View>
            )}
          </View>
        </>
      ) : (
        <View style={styles.section}>
          <LinkButton label="Tous les clients" onPress={() => router.setParams({ id: undefined })} />
          <ClientFile key={id} id={id} />
        </View>
      )}
    </StaffLayout>
  );
}

function ClientList({ selectedId, autoFocus, onSelect }: { selectedId?: string; autoFocus: boolean; onSelect: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState('');
  const [filter, setFilter] = useState<Filter>('tous');
  const [list, setList] = useState<ClientList>();
  const [loadError, setLoadError] = useState<string>();
  const [listWidth, setListWidth] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setSearched(query.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  // Reloaded on focus: coming back from a sale shows the new card.
  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<ClientList>(`/clients/liste?filtre=${filter}&q=${encodeURIComponent(searched)}`, { signal: controller.signal }).then(
        (data) => {
          setList(data);
          setLoadError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [filter, searched]),
  );

  const counts = list?.compteurs;
  const count = (value: number | undefined) => (value === undefined ? '' : ` · ${value}`);
  const table = listWidth >= LIST_TABLE;

  return (
    <View style={styles.section}>
      <Chips
        label="Afficher"
        options={[
          { value: 'tous', label: `Tous${count(counts?.tous)}` },
          { value: 'carte', label: `Carte en cours${count(counts?.carte)}` },
          { value: 'fin_proche', label: `Fin de carte proche${count(counts?.finProche)}` },
          { value: 'absents', label: `Absents depuis ${list?.semainesAbsence ?? 3} semaines${count(counts?.absents)}` },
          { value: 'sans_email', label: `Sans email${count(counts?.sansEmail)}` },
        ]}
        value={filter}
        onChange={setFilter}
      />
      <TextField
        label="Rechercher un client"
        value={query}
        onChangeText={setQuery}
        placeholder="Nom ou jj/mm/aaaa"
        autoCorrect={false}
        autoFocus={autoFocus}
      />
      {loadError !== undefined && (
        <Text role="alert" style={styles.error}>
          {loadError}
        </Text>
      )}
      {list === undefined ? (
        loadError === undefined && <Paragraph>Chargement…</Paragraph>
      ) : list.clients.length === 0 ? (
        <Paragraph>Aucun client trouvé.</Paragraph>
      ) : (
        <View role="table" style={styles.list} onLayout={(event) => setListWidth(event.nativeEvent.layout.width)}>
          {table && (
            <View role="row" style={[styles.listRow, styles.listHead]}>
              {['Client', 'Carte', 'Dernière venue', 'Prochaine'].map((label, index) => (
                <Text key={label} role="columnheader" style={[styles.headCell, styles.listHeadCell, listColumns[index]]}>
                  {label}
                </Text>
              ))}
            </View>
          )}
          <ScrollView nestedScrollEnabled style={styles.listScroll}>
            {list.clients.map((row, index) => (
              <ClientRow key={row.id} row={row} table={table} selected={row.id === selectedId} first={index === 0} onPress={() => onSelect(row.id)} />
            ))}
          </ScrollView>
        </View>
      )}
      {list !== undefined && list.total > 0 && (
        <Text style={styles.small}>
          {list.total > list.clients.length
            ? `${list.total} clients · ${list.clients.length} affichés. Cherchez par nom pour trouver les autres.`
            : plural(list.total, 'client', 'clients')}
        </Text>
      )}
    </View>
  );
}

function ClientRow({ row, table, selected, first, onPress }: { row: Row; table: boolean; selected: boolean; first: boolean; onPress: () => void }) {
  const on = selected && styles.onPrimary;
  const who = [`${ageOn(row.dateNaissance, today())} ans`, row.sansCompte && 'sans email', !row.actif && 'désactivé'].filter(Boolean).join(' · ');
  const cards =
    row.cartes.length === 0 ? (
      <Text style={[styles.small, on]}>Aucune carte</Text>
    ) : (
      row.cartes.map((card) => (
        <Text key={card.activite} style={[styles.cellText, row.finProche && styles.warning, on]}>
          {cardLabel(card)}
        </Text>
      ))
    );
  const lastVisit = <Text style={[styles.cellText, row.absent && styles.warning, on]}>{lastVisitLabel(row.derniereVenue)}</Text>;
  const next = <Text style={[row.prochaine === null ? styles.small : styles.cellText, on]}>{nextLabel(row.prochaine)}</Text>;

  return (
    <Pressable
      role="row"
      accessibilityLabel={`${row.nom} ${row.prenom}`}
      aria-selected={selected}
      onPress={onPress}
      style={(state) => [
        table ? styles.listRow : styles.listItem,
        !first && styles.divider,
        selected ? styles.rowSelected : isActive(state) && styles.rowHovered,
      ]}
    >
      <View style={[styles.listCell, table && listColumns[0]]}>
        <Text style={[styles.name, on]}>{`${row.nom} ${row.prenom}`}</Text>
        <Text style={[styles.small, on]}>{who}</Text>
      </View>
      {table ? (
        <>
          <View style={[styles.listCell, listColumns[1]]}>{cards}</View>
          <View style={[styles.listCell, listColumns[2]]}>{lastVisit}</View>
          <View style={[styles.listCell, listColumns[3]]}>{next}</View>
        </>
      ) : (
        <View style={styles.listCell}>
          {cards}
          <Text style={[styles.small, on]}>
            {`Dernière venue : ${lastVisitLabel(row.derniereVenue)} · Prochaine : ${nextLabel(row.prochaine)}`}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

function ClientFile({ id }: { id: string }) {
  const router = useRouter();
  const { roles } = useAuth();
  const [client, setClient] = useState<ClientDetail>();
  const [section, setSection] = useState<Section>('apercu');
  const [editing, setEditing] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [confirming, setConfirming] = useState<Booking>();
  const [busy, setBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string>();
  const [bookingsWidth, setBookingsWidth] = useState(0);
  const [extended, setExtended] = useState<string>();

  // Reloaded on focus: coming back from a sale shows the new pass.
  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      api<ClientDetail>(`/clients/${id}`, { signal: controller.signal }).then(
        (data) => {
          setClient(data);
          setLoadError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [id, attempt]),
  );

  if (client === undefined) {
    return loadError === undefined ? (
      <Paragraph>Chargement de la fiche…</Paragraph>
    ) : (
      <View style={styles.section}>
        <Text role="alert" style={styles.error}>
          {loadError}
        </Text>
        <LinkButton label="Réessayer" onPress={() => setAttempt((count) => count + 1)} />
      </View>
    );
  }

  async function cancel(booking: Booking) {
    setBusy(true);
    setCancelError(undefined);
    try {
      await api(`/clients/${id}/reservations/${booking.id}`, { method: 'DELETE' });
      setConfirming(undefined);
      setAttempt((count) => count + 1);
    } catch (e) {
      setCancelError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  // Only the secretary and the admin unbook a client, until the session starts. The student at the desk does not.
  const cancelArea = (booking: Booking) =>
    booking.seanceAnnulee || new Date(booking.debut) <= new Date() ? (
      <Tag label={booking.seanceAnnulee ? 'Annulée par le centre' : 'En cours'} tone="neutral" />
    ) : !isSecretariat(roles) ? null : (
      <CancelButton
        label="Annuler la réservation"
        onPress={() => {
          setCancelError(undefined);
          setConfirming(booking);
        }}
      />
    );
  const active = client.abonnements.filter((card) => cardStatus(card) === 'Active');
  const others = client.abonnements.filter((card) => cardStatus(card) !== 'Active');
  const column = (index: number) => (index === LABELS.length - 1 ? styles.colFill : COLUMNS[index]);
  const onExtended = isSecretariat(roles)
    ? (message: string) => {
        setExtended(message);
        setAttempt((count) => count + 1);
      }
    : undefined;

  const details = [
    { label: 'Naissance', value: `${toLongDate(client.dateNaissance)} · ${ageOn(client.dateNaissance, today())} ans` },
    { label: 'Téléphone', value: client.telephone ?? 'Non renseigné' },
    { label: 'Email', value: client.email ?? 'Aucun' },
    { label: 'Adresse', value: client.adresse },
  ];

  const bookingList = (bookings: Booking[], scroll: boolean) => {
    const rows =
      bookingsWidth >= TABLE ? (
        bookings.map((booking, index) => (
          <View key={booking.id} style={[styles.tableRow, index > 0 && styles.divider]}>
            <View style={[styles.cell, column(0)]}>
              <Text style={styles.strong}>{formatLongDay(dayOf(booking.debut))}</Text>
            </View>
            <View style={[styles.cell, column(1)]}>
              <Tag label={booking.activite} tone="soft" />
            </View>
            <View style={[styles.cell, column(2)]}>
              <Text style={styles.bookingText}>{formatTime(booking.debut)}</Text>
            </View>
            <View style={[styles.cell, column(3)]}>{cancelArea(booking)}</View>
          </View>
        ))
      ) : (
        bookings.map((booking, index) => (
          <View key={booking.id} style={[styles.booking, index > 0 && styles.divider]}>
            <Tag label={booking.activite} tone="soft" />
            <Text style={styles.strong}>
              {formatLongDay(dayOf(booking.debut))} · {formatTime(booking.debut)}
            </Text>
            {cancelArea(booking)}
          </View>
        ))
      );
    return (
      <View style={styles.bookings} onLayout={(event) => setBookingsWidth(event.nativeEvent.layout.width)}>
        {bookingsWidth >= TABLE && (
          <View style={[styles.tableRow, styles.tableHead]}>
            {LABELS.map((label, index) => (
              <Text key={label} style={[styles.headCell, column(index)]}>
                {label}
              </Text>
            ))}
          </View>
        )}
        {scroll ? (
          <ScrollView nestedScrollEnabled style={styles.bookingsScroll}>
            {rows}
          </ScrollView>
        ) : (
          rows
        )}
      </View>
    );
  };

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <View style={styles.heading}>
          <Title>{`${client.prenom} ${client.nom}`}</Title>
          <Tag label={`Client depuis ${client.dateInscription.slice(0, 4)}`} tone="soft" />
        </View>
        {client.actif && (
          <View style={styles.headerButtons}>
            <View style={styles.headerButton}>
              <Button label="Vendre une formule" onPress={() => router.push({ pathname: '/accueil/vente', params: { client: client.id } })} />
            </View>
            <View style={styles.headerButton}>
              <Button
                label="Réserver une séance"
                variant="secondary"
                onPress={() => router.push({ pathname: '/accueil/reservation', params: { client: client.id } })}
              />
            </View>
          </View>
        )}
      </View>

      {!client.actif && (
        <View style={styles.notice}>
          <Tag label="Désactivé" tone="neutral" />
          <Text style={styles.noticeText}>Ce client ne peut plus se connecter, réserver ni acheter.</Text>
        </View>
      )}

      {client.email === null && (
        <View style={styles.notice}>
          <Tag label="Sans compte" tone="soft" />
          <Text style={styles.noticeText}>Pas d'adresse email : l'accueil réserve et annule pour ce client.</Text>
        </View>
      )}

      {editing ? (
        <EditDetails
          client={client}
          canChangeEmail={isSecretariat(roles)}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setAttempt((count) => count + 1);
          }}
        />
      ) : (
        <View style={styles.details}>
          {details.map((detail) => (
            <View key={detail.label} style={styles.detail}>
              <Text style={styles.detailLabel}>{detail.label}</Text>
              <Text style={styles.detailValue}>{detail.value}</Text>
            </View>
          ))}
          <View style={styles.detailLink}>
            <LinkButton label="Modifier les coordonnées" onPress={() => setEditing(true)} />
          </View>
        </View>
      )}

      <Tabs
        tabs={[
          { value: 'apercu', label: 'Aperçu' },
          { value: 'cartes', label: `Cartes · ${client.abonnements.length}` },
          { value: 'reservations', label: `Réservations · ${client.reservations.length}` },
          { value: 'historique', label: 'Historique' },
        ]}
        value={section}
        onChange={setSection}
      />

      {extended !== undefined && (
        <Text role="status" style={styles.done}>
          {extended}
        </Text>
      )}

      {section === 'apercu' && (
        <>
          {active.length === 0 ? (
            <Paragraph>Aucune carte en cours.</Paragraph>
          ) : (
            <View style={styles.cards}>
              {active.map((card) => (
                <CardSummary key={card.id} card={card} onExtended={onExtended} />
              ))}
            </View>
          )}
          {others.length > 0 && <LinkButton label={`Voir ${othersSummary(others)}`} onPress={() => setSection('cartes')} />}
          <Text role="heading" style={styles.subtitle}>
            Prochaines réservations
          </Text>
          {client.reservations.length === 0 ? (
            <Paragraph>Aucune séance réservée.</Paragraph>
          ) : (
            <>
              {bookingList(client.reservations.slice(0, OVERVIEW_BOOKINGS), false)}
              {client.reservations.length > OVERVIEW_BOOKINGS && (
                <LinkButton label={`Voir les ${client.reservations.length} réservations`} onPress={() => setSection('reservations')} />
              )}
            </>
          )}
          <View style={styles.footer}>
            <Text style={styles.small}>{`${plural(client.venues, 'venue', 'venues')} ces 3 derniers mois`}</Text>
            {isSecretariat(roles) && <Deactivation client={client} onChanged={() => setAttempt((count) => count + 1)} />}
          </View>
        </>
      )}

      {section === 'cartes' &&
        (client.abonnements.length === 0 ? (
          <Paragraph>Aucune carte.</Paragraph>
        ) : (
          <View style={styles.cards}>
            {[...active, ...others].map((card) => (
              <CardSummary key={card.id} card={card} onExtended={onExtended} />
            ))}
          </View>
        ))}

      {section === 'reservations' &&
        (client.reservations.length === 0 ? <Paragraph>Aucune séance réservée.</Paragraph> : bookingList(client.reservations, true))}

      {section === 'historique' &&
        (client.historique.length === 0 ? (
          <Paragraph>Aucune séance passée.</Paragraph>
        ) : (
          <View style={styles.bookings}>
            {client.historique.map((visit, index) => (
              <View key={visit.seanceId} style={[styles.visit, index > 0 && styles.divider]}>
                <View style={styles.visitText}>
                  <Text style={styles.strong}>{`${formatLongDay(dayOf(visit.debut))} · ${formatTime(visit.debut)}`}</Text>
                  <Text style={styles.small}>{visit.activite}</Text>
                </View>
                <Tag label={presences[visit.presence].label} tone={presences[visit.presence].tone} />
              </View>
            ))}
          </View>
        ))}

      {confirming !== undefined && (
        <SeanceDialog
          tone="danger"
          tag="Annulation"
          title={'Annuler cette réservation ?'}
          confirmLabel="Oui, annuler"
          activite={confirming.activite}
          debut={confirming.debut}
          note={`La séance revient sur la carte ${confirming.activite} de ${client.prenom} ${client.nom}.`}
          keepLabel="Garder la réservation"
          busy={busy}
          error={cancelError}
          onConfirm={() => cancel(confirming)}
          onClose={() => {
            setConfirming(undefined);
            setCancelError(undefined);
          }}
        />
      )}
    </View>
  );
}

// UC19: only the secretary and the admin deactivate the client.
function Deactivation({ client, onChanged }: { client: ClientDetail; onChanged: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const coming = client.reservations.filter((booking) => !booking.seanceAnnulee && new Date(booking.debut) > new Date()).length;

  async function setActif(actif: boolean) {
    setBusy(true);
    setError(undefined);
    try {
      await api(`/clients/${client.id}/actif`, { method: 'PUT', body: { actif } });
      setConfirming(false);
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.recordActions}>
      {client.actif ? (
        <LinkButton
          label="Désactiver le client"
          onPress={() => {
            setError(undefined);
            setConfirming(true);
          }}
        />
      ) : (
        <LinkButton label="Réactiver le client" onPress={() => setActif(true)} />
      )}
      {confirming && (
        <ConfirmDialog
          tone="danger"
          tag="Désactivation"
          title={`Désactiver ${client.prenom} ${client.nom} ?`}
          confirmLabel="Désactiver le client"
          keepLabel="Garder le client actif"
          busy={busy}
          error={error}
          onConfirm={() => setActif(false)}
          onClose={() => {
            setConfirming(false);
            setError(undefined);
          }}
        >
          <Paragraph>
            {coming === 0
              ? 'Le client ne pourra plus se connecter, réserver ni acheter.'
              : `Le client ne pourra plus se connecter, réserver ni acheter. ${coming === 1 ? 'Sa séance à venir sera annulée' : `Ses ${coming} séances à venir seront annulées`} pour libérer les places.`}
          </Paragraph>
        </ConfirmDialog>
      )}
      {error !== undefined && !confirming && (
        <Text role="alert" style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

// The email is the sign-in address: changing it hands over the account, so the front desk student cannot.
function EditDetails({
  client,
  canChangeEmail,
  onCancel,
  onSaved,
}: {
  client: ClientDetail;
  canChangeEmail: boolean;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [prenom, setPrenom] = useState(client.prenom);
  const [nom, setNom] = useState(client.nom);
  const [dateNaissance, setDateNaissance] = useState<string | null>(client.dateNaissance);
  const [telephone, setTelephone] = useState(client.telephone ?? '');
  const [adresse, setAdresse] = useState(client.adresse);
  const [email, setEmail] = useState(client.email ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [sending, setSending] = useState(false);

  async function save() {
    if (sending) return;
    const found: Record<string, string> = {};
    if (prenom.trim() === '') found.prenom = 'Indiquez le prénom.';
    if (nom.trim() === '') found.nom = 'Indiquez le nom.';
    if (dateNaissance === null) found.dateNaissance = 'Indiquez la date de naissance.';
    if (adresse.trim() === '') found.adresse = "Indiquez l'adresse.";
    if (client.email !== null && email.trim() === '') found.email = "L'email sert à se connecter : il peut être corrigé, pas retiré.";
    else if (email.trim() !== '' && !/^\S+@\S+\.\S+$/.test(email.trim())) found.email = 'Indiquez une adresse email valide.';
    setErrors(found);
    setFormError(undefined);
    if (Object.keys(found).length > 0) return;

    setSending(true);
    try {
      await api(`/clients/${client.id}`, {
        method: 'PUT',
        body: { prenom: prenom.trim(), nom: nom.trim(), dateNaissance, telephone: telephone.trim(), adresse: adresse.trim(), email: email.trim() === '' ? null : email.trim() },
      });
      onSaved();
    } catch (e) {
      const failure = e as ApiError;
      if (failure.code === 'email_taken') setErrors({ email: failure.message });
      else setFormError(failure.message);
      setSending(false);
    }
  }

  return (
    <View style={styles.form}>
      <View style={styles.formRow}>
        <View style={styles.formCell}>
          <TextField onSubmitEditing={save} label="Prénom" value={prenom} onChangeText={setPrenom} maxLength={80} error={errors.prenom} />
        </View>
        <View style={styles.formCell}>
          <TextField onSubmitEditing={save} label="Nom" value={nom} onChangeText={setNom} maxLength={80} error={errors.nom} />
        </View>
      </View>
      <View style={styles.formRow}>
        <View style={styles.formCell}>
          <DateField
            label="Date de naissance"
            value={dateNaissance}
            onChange={setDateNaissance}
            maximumDate={adultBirthLimit()}
            initialDate={client.dateNaissance}
            error={errors.dateNaissance}
          />
        </View>
        <View style={styles.formCell}>
          <PhoneField label="Téléphone (facultatif)" value={telephone} onChange={setTelephone} onSubmitEditing={save} />
        </View>
      </View>
      <TextField onSubmitEditing={save} label="Adresse" value={adresse} onChangeText={setAdresse} maxLength={200} error={errors.adresse} />
      {canChangeEmail ? (
        <TextField
          label={client.email === null ? 'Email (facultatif)' : 'Email'}
          onSubmitEditing={save}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          maxLength={256}
          error={errors.email}
        />
      ) : (
        <View style={styles.readOnly}>
          <Text style={styles.fieldLabel}>Email</Text>
          <Text style={styles.detailValue}>{client.email ?? 'Aucun'}</Text>
          <Text style={styles.small}>Seuls la secrétaire et l'administrateur peuvent ajouter ou changer l'adresse email.</Text>
        </View>
      )}
      {formError !== undefined && (
        <Text role="alert" style={styles.error}>
          {formError}
        </Text>
      )}
      <View style={styles.formRow}>
        <View style={styles.formCell}>
          <Button label="Enregistrer" loading={sending} onPress={save} />
        </View>
        <View style={[styles.formCell, styles.formCancel]}>
          <LinkButton label="Annuler" onPress={onCancel} />
        </View>
      </View>
    </View>
  );
}

type CardStatus = 'Active' | 'Prochaine carte' | 'À payer' | 'Épuisée' | 'Terminée';

// A used-up pass stays `actif`: a cancelled booking gives it a session back.
// An ended pass becomes `expire` within the hour.
function cardStatus(card: Card): CardStatus {
  if (card.statut === 'en_file') return 'Prochaine carte';
  if (card.statut === 'en_attente_paiement') return 'À payer';
  if (card.statut === 'expire' || (card.dateFin !== null && card.dateFin < today())) return 'Terminée';
  return card.seancesRestantes === 0 ? 'Épuisée' : 'Active';
}

// "les 7 autres cartes (6 prochaines cartes, 1 à payer)"
function othersSummary(cards: Card[]): string {
  const kinds: [CardStatus, string, string][] = [
    ['Prochaine carte', 'prochaine carte', 'prochaines cartes'],
    ['À payer', 'à payer', 'à payer'],
    ['Épuisée', 'épuisée', 'épuisées'],
    ['Terminée', 'terminée', 'terminées'],
  ];
  const parts = kinds
    .map(([status, one, many]) => {
      const count = cards.filter((card) => cardStatus(card) === status).length;
      return count === 0 ? null : `${count} ${count === 1 ? one : many}`;
    })
    .filter((part) => part !== null);
  const head = cards.length === 1 ? "l'autre carte" : `les ${cards.length} autres cartes`;
  return `${head} (${parts.join(', ')})`;
}

function weeksLabel(weeks: number): string {
  return `${weeks} ${weeks === 1 ? 'semaine' : 'semaines'}`;
}

// `onExtended` is given to the secretary and admins only.
function CardSummary({ card, onExtended }: { card: Card; onExtended?: (message: string) => void }) {
  const [extending, setExtending] = useState(false);
  const status = cardStatus(card);
  const remaining =
    card.seancesRestantes === null
      ? 'Séances illimitées'
      : `${card.seancesRestantes} ${card.seancesRestantes === 1 ? 'séance restante' : 'séances restantes'}`;
  // A pass not started yet has no end date: its period starts at its first booking.
  const dateFin = card.statut === 'actif' || card.statut === 'expire' ? card.dateFin : null;

  return (
    <View style={styles.card}>
      <View style={styles.cardTags}>
        <Tag label={card.activite} tone="soft" />
        <Tag label={status} tone={status === 'Active' ? 'accent' : 'neutral'} />
      </View>
      <Text style={styles.cardTitle}>{card.formule}</Text>
      <Text style={styles.small}>
        {remaining}
        {card.dateFin !== null
          ? ` · jusqu'au ${toLongDate(card.dateFin)}`
          : card.statut === 'actif' && ' · démarre à la première réservation'}
      </Text>
      {card.paiement !== null && (
        <Text style={styles.small}>
          Payée {formatPrice(card.paiement.montant)} {paymentMethods[card.paiement.moyen]}
          {card.paiement.payeLe !== null && ` le ${toLongDate(dayOf(card.paiement.payeLe))}`}
        </Text>
      )}
      {card.prolongations.map((extension, index) => (
        <Text key={index} style={styles.small}>
          {`Prolongée de ${weeksLabel(extension.semaines)} le ${formatShortDate(dayOf(extension.le))} par ${extension.par} : ${extension.motif}`}
        </Text>
      ))}
      {onExtended !== undefined &&
        dateFin !== null &&
        (extending ? (
          <ExtendForm
            card={card}
            dateFin={dateFin}
            onCancel={() => setExtending(false)}
            onExtended={(message) => {
              setExtending(false);
              onExtended(message);
            }}
          />
        ) : (
          <LinkButton label="Prolonger" onPress={() => setExtending(true)} />
        ))}
    </View>
  );
}

function ExtendForm({
  card,
  dateFin,
  onCancel,
  onExtended,
}: {
  card: Card;
  dateFin: Day;
  onCancel: () => void;
  onExtended: (message: string) => void;
}) {
  const [weeks, setWeeks] = useState('');
  const [motif, setMotif] = useState('');
  const [errors, setErrors] = useState<{ weeks?: string; motif?: string }>({});
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const granted = /^\d+$/.test(weeks) && Number(weeks) >= 1 && Number(weeks) <= MAX_EXTENSION_WEEKS ? Number(weeks) : null;

  async function extend() {
    if (sending) return;
    const found: { weeks?: string; motif?: string } = {};
    if (granted === null) found.weeks = `Indiquez une durée de 1 à ${MAX_EXTENSION_WEEKS} semaines.`;
    if (motif.trim() === '') found.motif = 'Indiquez le motif de la prolongation.';
    setErrors(found);
    setError(undefined);
    if (granted === null || found.motif !== undefined) return;

    setSending(true);
    try {
      const result = await api<{ dateFin: Day }>(`/abonnements/${card.id}/prolongations`, {
        method: 'POST',
        body: { semaines: granted, motif: motif.trim() },
      });
      onExtended(`Carte ${card.activite} prolongée de ${weeksLabel(granted)}, jusqu'au ${toLongDate(result.dateFin)}.`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Une erreur est survenue. Réessayez.');
      setSending(false);
    }
  }

  return (
    <View style={styles.extendForm}>
      <View style={styles.preview}>
        <Text style={styles.detailLabel}>Fin de la carte</Text>
        <Text style={styles.previewDates}>
          <Text style={styles.previousEnd}>{toLongDate(dateFin)}</Text>
          {' → '}
          <Text style={styles.newEnd}>{granted === null ? '…' : toLongDate(extendedEnd(dateFin, granted))}</Text>
        </Text>
      </View>
      <NumberField
        label="Durée"
        value={weeks}
        onChange={setWeeks}
        min={1}
        max={MAX_EXTENSION_WEEKS}
        unit="semaines"
        onSubmitEditing={extend}
        error={errors.weeks}
      />
      <TextField onSubmitEditing={extend} label="Motif" value={motif} onChangeText={setMotif} maxLength={200} error={errors.motif} />
      <Text style={styles.note}>Le client est prévenu par email et par SMS, selon ses coordonnées.</Text>
      {error !== undefined && (
        <Text role="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <View style={styles.formRow}>
        <View style={styles.formCell}>
          <Button label="Prolonger la carte" loading={sending} onPress={extend} />
        </View>
        <View style={[styles.formCell, styles.formCancel]}>
          <LinkButton label="Annuler" onPress={onCancel} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  recordActions: {
    gap: space.s,
  },
  form: {
    gap: space.l,
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
  },
  extendForm: {
    gap: space.m,
    marginTop: space.s,
  },
  // As on the suspension screen: the current end struck through, the new one in bold.
  preview: {
    gap: space.xs,
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
  },
  previewDates: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.text,
  },
  previousEnd: {
    color: colors.muted,
    textDecorationLine: 'line-through',
  },
  newEnd: {
    fontFamily: fonts.bold,
    color: colors.primary,
  },
  note: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    lineHeight: 20,
    color: colors.muted,
  },
  done: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
  formRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.l,
  },
  formCell: {
    flexGrow: 1,
    flexBasis: 220,
  },
  readOnly: {
    gap: space.xs,
  },
  // Same as the label of TextField.
  fieldLabel: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
  formCancel: {
    justifyContent: 'center',
  },
  layout: {
    gap: space.xxl,
  },
  layoutWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  listColumn: {
    flex: 1,
    minWidth: 0,
  },
  fileColumn: {
    width: 480,
  },
  list: {
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  // Light, so that the chosen row, in the primary colour, stands apart from it.
  listHead: {
    backgroundColor: colors.surfaceAlt,
    borderBottomWidth: sizes.border,
    borderBottomColor: colors.border,
  },
  listHeadCell: {
    paddingHorizontal: space.m,
    color: colors.primary,
  },
  listScroll: {
    maxHeight: 620,
  },
  listRow: {
    flexDirection: 'row',
    minHeight: sizes.touch,
  },
  listItem: {
    minHeight: sizes.touch,
  },
  listCell: {
    justifyContent: 'center',
    gap: 2,
    paddingVertical: space.s,
    paddingHorizontal: space.m,
  },
  rowSelected: {
    backgroundColor: colors.primary,
  },
  rowHovered: {
    backgroundColor: colors.surfaceAlt,
  },
  onPrimary: {
    color: colors.surface,
  },
  name: {
    fontFamily: fonts.bold,
    fontSize: textSize.body,
    color: colors.text,
  },
  cellText: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.text,
  },
  warning: {
    fontFamily: fonts.semibold,
    color: colors.warning,
  },
  detailLink: {
    flexBasis: '100%',
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.m,
    paddingTop: space.l,
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
  },
  visit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.m,
    paddingHorizontal: space.l,
  },
  visitText: {
    flex: 1,
    gap: 2,
  },
  section: {
    gap: space.xl,
  },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: space.m,
  },
  heading: {
    flexShrink: 1,
    alignItems: 'flex-start',
    gap: space.s,
  },
  headerButtons: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 300,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.m,
  },
  headerButton: {
    flexGrow: 1,
    flexBasis: 220,
  },
  notice: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.s,
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
  },
  noticeText: {
    flexShrink: 1,
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.text,
  },
  details: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xl,
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  detail: {
    flexBasis: 180,
    flexGrow: 1,
    gap: space.xs,
  },
  detailLabel: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.muted,
  },
  detailValue: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
  },
  subtitle: {
    fontFamily: fonts.extrabold,
    fontSize: 17,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  cards: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.m,
  },
  card: {
    flexBasis: 260,
    flexGrow: 1,
    gap: space.xs,
    padding: space.l,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  cardTags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.s,
  },
  cardTitle: {
    marginTop: space.xs,
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  bookings: {
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  bookingsScroll: {
    maxHeight: BOOKINGS_HEIGHT,
  },
  tableRow: {
    flexDirection: 'row',
  },
  // Between rows only: the frame draws the outer lines, even where the list is cut.
  divider: {
    borderTopWidth: sizes.border,
    borderTopColor: colors.border,
  },
  tableHead: {
    backgroundColor: colors.primary,
  },
  headCell: {
    paddingVertical: space.m,
    paddingHorizontal: space.l,
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: colors.surface,
  },
  cell: {
    justifyContent: 'center',
    paddingVertical: space.s,
    paddingHorizontal: space.l,
  },
  // The last column takes the space left; on a narrow file every column shrinks a little.
  colFill: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 140,
  },
  strong: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
  },
  booking: {
    gap: space.xs,
    paddingVertical: space.m,
    paddingHorizontal: space.l,
  },
  bookingText: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.text,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.error,
  },
});
