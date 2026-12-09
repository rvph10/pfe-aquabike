import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api, ApiError } from '../../api/client';
import { isSecretariat, useAuth } from '../../auth/AuthProvider';
import { Button } from '../../components/Button';
import { CancelTag } from '../../components/CancelTag';
import { ClientSearch } from '../../components/ClientSearch';
import { DateField } from '../../components/DateField';
import { LinkButton } from '../../components/LinkButton';
import { PageHeader } from '../../components/PageHeader';
import { Paragraph } from '../../components/Paragraph';
import { SeanceDialog } from '../../components/SeanceDialog';
import { StaffLayout } from '../../components/StaffLayout';
import { Tag } from '../../components/Tag';
import { TextField } from '../../components/TextField';
import { Title } from '../../components/Title';
import { colors, fonts, sizes, space } from '../../theme';
import {
  adultBirthLimit,
  Day,
  dayOf,
  extendedEnd,
  formatLongDay,
  formatShortDate,
  formatTime,
  MAX_EXTENSION_WEEKS,
  toLongDate,
  today,
} from '../../utils/dates';
import { formatPrice } from '../../utils/prices';

const WIDE = 1100;
// Below this width the coming sessions are listed one under the other.
const TABLE = 640;
// Table columns sized to their longest content: "Mercredi 30 décembre", "Aquagym senior", "18h30".
const COLUMNS = [220, 180, 100].map((width) => ({ flexGrow: 0, flexShrink: 1, flexBasis: width }));
const LABELS = ['Date', 'Activité', 'Heure', 'Annulation'];
// Four and a half rows of 61 px: the cut row shows that the list scrolls.
const BOOKINGS_HEIGHT = 275;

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
  frequentation: { semaines: number; venues: number; derniereVenue: string | null };
};

const paymentMethods: Record<Payment['moyen'], string> = {
  en_ligne: 'en ligne',
  virement: 'par virement',
  qr_code: 'par QR code',
  especes: 'en espèces',
};

// B3: find a client, then see their details, passes and coming sessions.
export default function Clients() {
  const router = useRouter();
  // `chercher` changes on each press of the / key: the search starts again, with the cursor in it.
  const { id, chercher } = useLocalSearchParams<{ id?: string; chercher?: string }>();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;

  return (
    <StaffLayout active="clients">
      <View style={[styles.layout, wide && styles.layoutWide]}>
        <View style={[styles.search, wide && styles.searchWide]}>
          <ClientSearch
            key={chercher}
            selectedId={id}
            autoFocus={chercher !== undefined}
            onSelect={(client) => router.setParams({ id: client.id })}
          />
          <Button label="Créer une fiche client" variant="secondary" onPress={() => router.push('/accueil/nouveau-client')} />
        </View>
        <View style={styles.file}>
          {id === undefined ? (
            <PageHeader title="Clients">
              <Paragraph>Recherchez un client par son nom ou sa date de naissance pour ouvrir sa fiche.</Paragraph>
            </PageHeader>
          ) : (
            <ClientFile key={id} id={id} />
          )}
        </View>
      </View>
    </StaffLayout>
  );
}

function ClientFile({ id }: { id: string }) {
  const router = useRouter();
  const { roles } = useAuth();
  const [client, setClient] = useState<ClientDetail>();
  const [editing, setEditing] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [confirming, setConfirming] = useState<Booking>();
  const [busy, setBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string>();
  const [bookingsWidth, setBookingsWidth] = useState(0);
  const [showOthers, setShowOthers] = useState(false);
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
      <CancelTag
        onPress={() => {
          setCancelError(undefined);
          setConfirming(booking);
        }}
      />
    );
  // The front desk mostly needs the passes in use; the others stay folded.
  const active = client.abonnements.filter((card) => cardStatus(card) === 'Active');
  const others = client.abonnements.filter((card) => cardStatus(card) !== 'Active');
  const column = (index: number) => (index === LABELS.length - 1 ? styles.colFill : COLUMNS[index]);
  const onExtended = isSecretariat(roles)
    ? (message: string) => {
        setExtended(message);
        setAttempt((count) => count + 1);
      }
    : undefined;

  const { frequentation } = client;
  const details = [
    { label: 'Date de naissance', value: toLongDate(client.dateNaissance) },
    { label: 'Téléphone', value: client.telephone ?? 'Non renseigné' },
    { label: 'Adresse', value: client.adresse },
    { label: 'Email', value: client.email ?? 'Aucun' },
    { label: 'Client depuis le', value: toLongDate(client.dateInscription) },
    {
      label: 'Dernière venue',
      value: frequentation.derniereVenue === null ? 'Aucune' : toLongDate(dayOf(frequentation.derniereVenue)),
    },
    {
      label: 'Fréquentation',
      value: `${frequentation.venues} ${frequentation.venues === 1 ? 'séance' : 'séances'} en ${weeksLabel(frequentation.semaines)}`,
    },
  ];

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <View style={styles.heading}>
          <Text style={styles.overline}>Fiche client</Text>
          <Title>{`${client.prenom} ${client.nom}`}</Title>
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
        </View>
      )}
      {!editing && (
        <RecordActions
          client={client}
          canDeactivate={isSecretariat(roles)}
          onEdit={() => setEditing(true)}
          onChanged={() => setAttempt((count) => count + 1)}
        />
      )}

      <Text role="heading" style={styles.subtitle}>
        Prochaines séances
      </Text>
      {client.reservations.length === 0 ? (
        <Paragraph>Aucune séance réservée.</Paragraph>
      ) : (
        <View style={styles.bookings} onLayout={(event) => setBookingsWidth(event.nativeEvent.layout.width)}>
          {bookingsWidth >= TABLE ? (
            <>
              <View style={[styles.tableRow, styles.tableHead]}>
                {LABELS.map((label, index) => (
                  <Text key={label} style={[styles.headCell, column(index)]}>
                    {label}
                  </Text>
                ))}
              </View>
              <ScrollView nestedScrollEnabled style={styles.bookingsScroll}>
                {client.reservations.map((booking, index) => (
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
                ))}
              </ScrollView>
            </>
          ) : (
            <ScrollView nestedScrollEnabled style={styles.bookingsScroll}>
              {client.reservations.map((booking, index) => (
                <View key={booking.id} style={[styles.booking, index > 0 && styles.divider]}>
                  <Tag label={booking.activite} tone="soft" />
                  <Text style={styles.strong}>
                    {formatLongDay(dayOf(booking.debut))} · {formatTime(booking.debut)}
                  </Text>
                  {cancelArea(booking)}
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      )}

      <Text role="heading" style={styles.subtitle}>
        Abonnements
      </Text>
      {extended !== undefined && (
        <Text role="status" style={styles.done}>
          {extended}
        </Text>
      )}
      {client.abonnements.length === 0 ? (
        <Paragraph>Aucun abonnement en cours.</Paragraph>
      ) : (
        <>
          {active.length === 0 ? (
            <Paragraph>Aucune formule active.</Paragraph>
          ) : (
            <View style={styles.cards}>
              {active.map((card) => (
                <CardSummary key={card.id} card={card} onExtended={onExtended} />
              ))}
            </View>
          )}
          {others.length > 0 && (
            <>
              <LinkButton
                label={showOthers ? 'Masquer les autres formules' : `Voir ${othersSummary(others)}`}
                onPress={() => setShowOthers(!showOthers)}
              />
              {showOthers && (
                <View style={styles.cards}>
                  {others.map((card) => (
                    <CardSummary key={card.id} card={card} onExtended={onExtended} />
                  ))}
                </View>
              )}
            </>
          )}
        </>
      )}

      {confirming !== undefined && (
        <SeanceDialog
          tag="Annulation"
          title={'Annuler cette séance ?'}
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

// UC19: every employee changes the details; only the secretary and the admin deactivate the client.
function RecordActions({
  client,
  canDeactivate,
  onEdit,
  onChanged,
}: {
  client: ClientDetail;
  canDeactivate: boolean;
  onEdit: () => void;
  onChanged: () => void;
}) {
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
      {confirming ? (
        <View style={styles.confirm}>
          <Paragraph>
            {coming === 0
              ? 'Le client ne pourra plus se connecter, réserver ni acheter.'
              : `Le client ne pourra plus se connecter, réserver ni acheter. ${coming === 1 ? 'Sa séance à venir sera annulée' : `Ses ${coming} séances à venir seront annulées`} pour libérer les places.`}
          </Paragraph>
          <View style={styles.formRow}>
            <View style={styles.formCell}>
              <Button label="Confirmer la désactivation" variant="secondary" loading={busy} onPress={() => setActif(false)} />
            </View>
            <View style={[styles.formCell, styles.formCancel]}>
              <LinkButton label="Garder le client actif" onPress={() => setConfirming(false)} />
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.bookingActions}>
          <LinkButton label="Modifier les coordonnées" onPress={onEdit} />
          {canDeactivate &&
            (client.actif ? (
              <LinkButton label="Désactiver le client" onPress={() => setConfirming(true)} />
            ) : (
              <LinkButton label="Réactiver le client" onPress={() => setActif(true)} />
            ))}
        </View>
      )}
      {error !== undefined && (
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
          <TextField label="Prénom" value={prenom} onChangeText={setPrenom} maxLength={80} error={errors.prenom} />
        </View>
        <View style={styles.formCell}>
          <TextField label="Nom" value={nom} onChangeText={setNom} maxLength={80} error={errors.nom} />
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
          <TextField label="Téléphone (facultatif)" value={telephone} onChangeText={setTelephone} keyboardType="phone-pad" maxLength={20} />
        </View>
      </View>
      <TextField label="Adresse" value={adresse} onChangeText={setAdresse} maxLength={200} error={errors.adresse} />
      {canChangeEmail ? (
        <TextField
          label={client.email === null ? 'Email (facultatif)' : 'Email'}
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

type CardStatus = 'Active' | 'En attente' | 'À payer' | 'Épuisée' | 'Terminée';

// A used-up pass stays `actif`: a cancelled booking gives it a session back.
// An ended pass becomes `expire` within the hour.
function cardStatus(card: Card): CardStatus {
  if (card.statut === 'en_file') return 'En attente';
  if (card.statut === 'en_attente_paiement') return 'À payer';
  if (card.statut === 'expire' || (card.dateFin !== null && card.dateFin < today())) return 'Terminée';
  return card.seancesRestantes === 0 ? 'Épuisée' : 'Active';
}

// "les 7 autres formules (6 en attente, 1 à payer)"
function othersSummary(cards: Card[]): string {
  const kinds: [CardStatus, string, string][] = [
    ['En attente', 'en attente', 'en attente'],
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
  const head = cards.length === 1 ? "l'autre formule" : `les ${cards.length} autres formules`;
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
      <TextField
        label="Durée (semaines)"
        value={weeks}
        onChangeText={setWeeks}
        keyboardType="number-pad"
        inputMode="numeric"
        maxLength={2}
        error={errors.weeks}
      />
      <TextField label="Motif" value={motif} onChangeText={setMotif} maxLength={200} error={errors.motif} />
      <Text style={styles.note}>Le client est prévenu par email s'il en a un.</Text>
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
  confirm: {
    gap: space.m,
    padding: space.l,
    backgroundColor: colors.surfaceAlt,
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
    fontSize: 13,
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
  search: {
    gap: space.m,
  },
  searchWide: {
    width: 340,
  },
  file: {
    flex: 1,
    minWidth: 0,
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
    gap: space.s,
  },
  overline: {
    fontFamily: fonts.bold,
    fontSize: 13,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  headerButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.m,
  },
  headerButton: {
    width: 260,
    maxWidth: '100%',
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
    fontSize: 13,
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
  bookingActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.l,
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
