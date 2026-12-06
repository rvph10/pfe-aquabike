import { useFocusEffect, useRouter } from 'expo-router';
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, PanResponder, Platform, Pressable, ScrollView, ScrollViewInstance, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api, ApiError } from '../../../api/client';
import { useAuth } from '../../../auth/AuthProvider';
import { AppHeader } from '../../../components/AppHeader';
import { Button } from '../../../components/Button';
import { CartButtonSpacer } from '../../../components/CartButton';
import { LinkButton } from '../../../components/LinkButton';
import { Paragraph } from '../../../components/Paragraph';
import { SignInPrompt } from '../../../components/SignInPrompt';
import { Tag } from '../../../components/Tag';
import { Title } from '../../../components/Title';
import { colors, fonts, sizes, space } from '../../../theme';
import { dayOf, formatShortDate, today, toLongDate } from '../../../utils/dates';
import { formatPrice } from '../../../utils/prices';

const WIDE = 900;
const MAX_WIDTH = 1200;

type Card = {
  id: number;
  activite: string;
  formule: string;
  statut: 'actif' | 'en_file' | 'en_attente_paiement';
  nbSeances: number | null;
  seancesRestantes: number | null;
  dateDebut: string | null;
  dateFin: string | null;
};

type Bought = {
  id: number;
  activite: string;
  formule: string;
  statut: Card['statut'] | 'suspendu' | 'epuise' | 'expire' | 'rembourse';
  acheteLe: string;
  moyen: 'en_ligne' | 'virement' | 'qr_code' | 'especes' | null;
  montant: number;
  seancesRestantes: number | null;
  dateFin: string | null;
};

// A used-up card stays `actif`, and an ended one until the hourly check marks it `expire`.
function isOver(card: { seancesRestantes: number | null; dateFin: string | null }): boolean {
  return card.seancesRestantes === 0 || (card.dateFin !== null && card.dateFin < today());
}

const PAYMENT_LABELS: Record<NonNullable<Bought['moyen']>, string> = {
  en_ligne: 'En ligne',
  virement: 'Virement',
  qr_code: 'QR code',
  especes: 'Espèces',
};

// `inUse`: the card bookings take a session from first for its activity. For the client, another active card
// waits its turn like a queued one.
function stateLabel(card: Bought, inUse: boolean): string {
  switch (card.statut) {
    case 'actif':
      if (card.seancesRestantes === 0) return 'Épuisée';
      if (isOver(card)) return `Expirée le ${formatShortDate(card.dateFin!)}`;
      return inUse ? 'En cours' : 'En attente';
    case 'en_file':
      return 'En attente';
    case 'en_attente_paiement':
      return 'Paiement en cours';
    case 'suspendu':
      return 'Suspendue';
    case 'epuise':
      return 'Épuisée';
    case 'expire':
      return card.dateFin === null ? 'Expirée' : `Expirée le ${formatShortDate(card.dateFin)}`;
    case 'rembourse':
      return 'Remboursée';
  }
}

// A card that has not been used yet: waiting for payment, queued, or a second card in use for the same activity.
// `afterAnother`: another waiting card of the same activity is used before it.
function waitingText(card: Card, afterAnother: boolean): string {
  if (card.statut === 'en_attente_paiement') return 'Active dès que votre paiement en ligne est confirmé.';
  const turn = afterAnother ? 'Démarre après la carte précédente.' : 'Démarre quand votre carte actuelle est épuisée ou expirée.';
  return card.dateFin === null ? turn : `${turn} Valable jusqu'au ${toLongDate(card.dateFin)}.`;
}

// The order an activity's waiting cards will be used in.
const WAITING_ORDER: Record<Card['statut'], number> = { actif: 0, en_file: 1, en_attente_paiement: 2 };

// The card in use for one activity, the one its bookings take a session from first.
type Group = { activite: string; current: Card | undefined };

const SWIPE_DISTANCE = 50;
// The phone app swaps the arrows for dots under the card, and the sick-note box for a list line.
const APP = Platform.OS !== 'web';

// Hovered on a computer, pressed on a phone. `hovered` only exists on web.
function isActive(state: { pressed: boolean; hovered?: boolean }): boolean {
  return state.pressed || state.hovered === true;
}

// Bookings use the card that ends first; a card without dates has not started and comes last.
function byEnd(a: Card, b: Card): number {
  if (a.dateFin === b.dateFin) return 0;
  if (a.dateFin === null) return 1;
  if (b.dateFin === null) return -1;
  return a.dateFin.localeCompare(b.dateFin);
}

// The API lists the activities with a card in use first.
function groupByActivity(cards: Card[]): Group[] {
  const activities = [...new Set(cards.map((card) => card.activite))];
  return activities.map((activite) => ({
    activite,
    current: cards.filter((card) => card.activite === activite && card.statut === 'actif').sort(byEnd)[0],
  }));
}

// C5 (UC08): the card in use for one activity at a time, the activities in the list above, and beside it the cards
// of that activity waiting their turn.
// A visitor only reaches this tab in the app, where it invites them to sign in.
export default function MyCardsScreen() {
  const { status } = useAuth();
  return status === 'signedIn' ? <MyCards /> : <SignInPrompt text="Connectez-vous pour voir vos cartes et le nombre de séances qui vous restent." />;
}

function MyCards() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const [cards, setCards] = useState<Card[]>();
  const [history, setHistory] = useState<Bought[]>();
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  // Kept by name, so a reload stays on the same activity.
  const [selected, setSelected] = useState<string>();
  const [mainHeight, setMainHeight] = useState<number>();

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      Promise.all([
        api<Card[]>('/abonnements', { signal: controller.signal }),
        api<Bought[]>('/abonnements/historique', { signal: controller.signal }),
      ]).then(
        ([current, bought]) => {
          setCards(current);
          setHistory(bought);
          setLoadError(undefined);
        },
        (failure: ApiError) => {
          if (!controller.signal.aborted) setLoadError(failure.message);
        },
      );
      return () => controller.abort();
    }, [attempt]),
  );

  // A card that is over only shows in the history.
  const open = useMemo(() => (cards ?? []).filter((card) => !isOver(card)), [cards]);
  const groups = useMemo(() => groupByActivity(open), [open]);
  const index = Math.max(0, groups.findIndex((group) => group.activite === selected));
  const group = groups[index] as Group | undefined;
  const select = (position: number) => setSelected(groups[position]?.activite);
  // Only the activity shown, so the column stays short; the history lists every card.
  const waiting = open
    .filter((card) => card.activite === group?.activite && card !== group.current)
    .sort((a, b) => WAITING_ORDER[a.statut] - WAITING_ORDER[b.statut] || byEnd(a, b));
  const inUse = new Set(groups.map((item) => item.current?.id));

  return (
    <View style={styles.root} collapsable={false}>
      <AppHeader />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.page, styles.content]}
        contentInsetAdjustmentBehavior="automatic"
      >
        {Platform.OS === 'web' && <Title>Mes cartes</Title>}

        {loadError !== undefined && cards === undefined ? (
          <View style={styles.column}>
            <Text role="alert" style={styles.error}>
              {loadError}
            </Text>
            <LinkButton label="Réessayer" onPress={() => setAttempt((count) => count + 1)} />
          </View>
        ) : cards === undefined ? (
          <Paragraph>Chargement de vos cartes…</Paragraph>
        ) : (
          <View style={[styles.layout, wide && styles.layoutWide]}>
            <View style={[styles.column, wide && styles.main]} onLayout={(event) => setMainHeight(event.nativeEvent.layout.height)}>
              {group === undefined ? (
                <View style={styles.none}>
                  <Text style={styles.noneTitle}>Aucune carte active</Text>
                  <Paragraph>Choisissez une formule pour réserver vos séances.</Paragraph>
                </View>
              ) : (
                <>
                  {groups.length > 1 && <ActivityTabs groups={groups} selected={index} wide={wide} onSelect={select} />}
                  <Pager
                    wide={wide}
                    position={index}
                    count={groups.length}
                    previous={groups[index - 1]?.activite}
                    next={groups[index + 1]?.activite}
                    onChange={select}
                  >
                    {group.current === undefined ? <NotStartedCard activite={group.activite} /> : <ActiveCard card={group.current} />}
                  </Pager>
                </>
              )}
            </View>

            {/* On a computer the column stops at the card's height and the waiting list scrolls inside it. */}
            <View style={[styles.column, wide && styles.aside, wide && { maxHeight: mainHeight }]}>
              {waiting.length > 0 && (
                <View style={[styles.waiting, wide && styles.shrink]}>
                  <Tag label="En attente" tone="neutral" />
                  <ScrollView style={styles.shrink} contentContainerStyle={styles.waitingList}>
                    {waiting.map((card, position) => (
                      <View key={card.id} style={[styles.waitingItem, position > 0 && styles.waitingItemNext]}>
                        <Text style={styles.waitingTitle}>
                          {card.activite} · {card.formule}
                        </Text>
                        <Text style={styles.small}>{waitingText(card, position > 0)}</Text>
                      </View>
                    ))}
                  </ScrollView>
                </View>
              )}
              <Button label="Acheter une formule" onPress={() => router.navigate('/')} />
              {APP ? (
                <Pressable
                  accessibilityRole="link"
                  onPress={() => router.navigate('/declarer-maladie')}
                  style={(state) => [styles.sickRow, isActive(state) && styles.sickActive]}
                >
                  <View style={styles.sickRowText}>
                    <Text style={styles.sickRowTitle}>Déclarer une maladie</Text>
                    <Text style={styles.small}>Faites prolonger votre carte avec un certificat</Text>
                  </View>
                  <Text style={styles.chevron}>›</Text>
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="link"
                  onPress={() => router.navigate('/declarer-maladie')}
                  style={(state) => [styles.sick, isActive(state) && styles.sickActive]}
                >
                  <Text style={styles.sickTitle}>Malade ?</Text>
                  <Text style={styles.sickText}>Faites prolonger votre carte avec un certificat</Text>
                </Pressable>
              )}
            </View>
          </View>
        )}

        {history !== undefined && history.length > 0 && <History cards={history} inUse={inUse} wide={wide} />}
        <CartButtonSpacer />
      </ScrollView>
    </View>
  );
}

// On a phone the activities stay on one line that scrolls sideways, so many of them do not push the card down.
function ActivityTabs({
  groups,
  selected,
  wide,
  onSelect,
}: {
  groups: Group[];
  selected: number;
  wide: boolean;
  onSelect: (position: number) => void;
}) {
  const scroll = useRef<ScrollViewInstance>(null);
  const offsets = useRef(new Map<number, number>());

  // Keeps the selected activity in view when the arrows or a swipe change it.
  useEffect(() => {
    if (!wide) scroll.current?.scrollTo({ x: Math.max(0, (offsets.current.get(selected) ?? 0) - space.xl), animated: true });
  }, [selected, wide]);

  const tabs = groups.map((group, position) => (
    <ActivityTab
      key={group.activite}
      group={group}
      selected={position === selected}
      onPress={() => onSelect(position)}
      onLayout={(event) => offsets.current.set(position, event.nativeEvent.layout.x)}
    />
  ));

  return wide ? (
    <View role="tablist" accessibilityLabel="Vos activités" style={styles.activities}>
      {tabs}
    </View>
  ) : (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      role="tablist"
      accessibilityLabel="Vos activités"
      style={styles.activitiesScroll}
      contentContainerStyle={styles.activitiesRow}
    >
      {tabs}
    </ScrollView>
  );
}

function ActivityTab({
  group,
  selected,
  onPress,
  onLayout,
}: {
  group: Group;
  selected: boolean;
  onPress: () => void;
  onLayout: (event: LayoutChangeEvent) => void;
}) {
  const left = group.current?.seancesRestantes;
  return (
    <Pressable
      role="tab"
      aria-selected={selected}
      accessibilityLabel={left == null ? group.activite : `${group.activite}, ${left} ${left === 1 ? 'séance restante' : 'séances restantes'}`}
      onPress={onPress}
      onLayout={onLayout}
      style={(state) => [styles.activityTab, selected ? styles.activityTabSelected : isActive(state) && styles.activityTabActive]}
    >
      <Text style={[styles.activityTabLabel, selected && styles.activityTabLabelSelected]}>
        {group.activite}
        {left != null && ` · ${left}`}
      </Text>
    </Pressable>
  );
}

// Arrows beside the card on a computer, under it on a phone, where the card can also be swiped.
function Pager({
  wide,
  position,
  count,
  previous,
  next,
  onChange,
  children,
}: {
  wide: boolean;
  position: number;
  count: number;
  previous: string | undefined;
  next: string | undefined;
  onChange: (position: number) => void;
  children: ReactNode;
}) {
  const latest = useRef({ position, count, onChange });
  latest.current = { position, count, onChange };
  const swipe = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, move) => Math.abs(move.dx) > 10 && Math.abs(move.dx) > Math.abs(move.dy),
      onPanResponderRelease: (_, move) => {
        const { position: current, count: total, onChange: change } = latest.current;
        if (move.dx <= -SWIPE_DISTANCE && current < total - 1) change(current + 1);
        if (move.dx >= SWIPE_DISTANCE && current > 0) change(current - 1);
      },
    }),
  ).current;

  if (count < 2) return children;

  const back = <Arrow direction="previous" target={previous} onPress={() => onChange(position - 1)} />;
  const forward = <Arrow direction="next" target={next} onPress={() => onChange(position + 1)} />;
  const counter = (
    <Text style={styles.counter}>
      Carte {position + 1} sur {count}
    </Text>
  );

  return wide ? (
    <View style={styles.pager}>
      <View style={styles.pagerRow}>
        {back}
        <View style={styles.pagerCard}>{children}</View>
        {forward}
      </View>
      {counter}
    </View>
  ) : (
    <View style={styles.pager}>
      <View {...swipe.panHandlers}>{children}</View>
      {APP ? (
        <View role="tablist" accessibilityLabel={`Carte ${position + 1} sur ${count}`} style={styles.dots}>
          {Array.from({ length: count }, (_, dot) => (
            <Pressable
              key={dot}
              role="tab"
              aria-selected={dot === position}
              accessibilityLabel={`Carte ${dot + 1} sur ${count}`}
              onPress={() => onChange(dot)}
              hitSlop={space.s}
              style={styles.dotTouch}
            >
              <View style={[styles.dot, dot === position && styles.dotSelected]} />
            </Pressable>
          ))}
        </View>
      ) : (
        <View style={styles.pagerControls}>
          {back}
          {counter}
          {forward}
        </View>
      )}
    </View>
  );
}

// At either end the arrow keeps its place, so the card does not move.
function Arrow({ direction, target, onPress }: { direction: 'previous' | 'next'; target: string | undefined; onPress: () => void }) {
  if (target === undefined) return <View style={styles.arrowSpace} />;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${direction === 'previous' ? 'Carte précédente' : 'Carte suivante'} : ${target}`}
      onPress={onPress}
      style={(state) => [styles.arrow, isActive(state) && styles.arrowActive]}
    >
      {(state) => (
        <Text style={[styles.arrowLabel, isActive(state) && styles.arrowLabelActive]}>
          {direction === 'previous' ? '‹' : '›'}
        </Text>
      )}
    </Pressable>
  );
}

// An activity whose only card has not started yet (paid online, or waiting for payment).
function NotStartedCard({ activite }: { activite: string }) {
  return (
    <View style={styles.card}>
      <Tag label="Pas encore active" tone="soft" />
      <Text style={styles.activity}>{activite}</Text>
      <Text style={styles.onPrimary}>Votre carte apparaît ici dès qu'elle démarre.</Text>
    </View>
  );
}

// A table on a computer; on a phone each card on its own lines.
function History({ cards, inUse, wide }: { cards: Bought[]; inUse: Set<number | undefined>; wide: boolean }) {
  return (
    <View style={styles.history}>
      <Text role="heading" style={styles.sectionTitle}>
        Historique
      </Text>
      {wide ? (
        <View role="table">
          <View role="row" style={[styles.historyRow, styles.historyHead]}>
            <Text role="columnheader" style={[styles.historyHeader, styles.cellFormula]}>
              Formule
            </Text>
            <Text role="columnheader" style={[styles.historyHeader, styles.cell]}>
              Achetée le
            </Text>
            <Text role="columnheader" style={[styles.historyHeader, styles.cell]}>
              Paiement
            </Text>
            <Text role="columnheader" style={[styles.historyHeader, styles.cellState]}>
              État
            </Text>
            <Text role="columnheader" style={[styles.historyHeader, styles.cellAmount]}>
              Montant
            </Text>
          </View>
          {cards.map((card) => (
            <View key={card.id} role="row" style={styles.historyRow}>
              <Text role="cell" style={[styles.historyFormula, styles.cellFormula]}>
                {card.activite} · {card.formule}
              </Text>
              <Text role="cell" style={[styles.historyText, styles.cell]}>
                {formatShortDate(dayOf(card.acheteLe))}
              </Text>
              <Text role="cell" style={[styles.historyText, styles.cell]}>
                {card.moyen === null ? '' : PAYMENT_LABELS[card.moyen]}
              </Text>
              <Text role="cell" style={[styles.historyText, styles.cellState]}>
                {stateLabel(card, inUse.has(card.id))}
              </Text>
              <Text role="cell" style={[styles.historyAmount, styles.cellAmount]}>
                {formatPrice(card.montant)}
              </Text>
            </View>
          ))}
        </View>
      ) : (
        <View>
          {cards.map((card) => (
            <View key={card.id} style={[styles.historyRow, styles.historyItem]}>
              <View style={styles.historyDetails}>
                <Text style={styles.historyFormula}>
                  {card.activite} · {card.formule}
                </Text>
                <Text style={styles.small}>
                  Achetée le {formatShortDate(dayOf(card.acheteLe))}
                  {card.moyen !== null && ` · ${PAYMENT_LABELS[card.moyen]}`}
                </Text>
                <Text style={styles.historyState}>{stateLabel(card, inUse.has(card.id))}</Text>
              </View>
              <Text style={styles.historyAmount}>{formatPrice(card.montant)}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function ActiveCard({ card }: { card: Card }) {
  const unlimited = card.nbSeances === null || card.seancesRestantes === null;

  return (
    <View style={styles.card}>
      <Tag label="Active" />
      <Text style={styles.activity}>{card.activite}</Text>
      <Text style={styles.onPrimary}>{card.formule}</Text>

      {unlimited ? (
        <Text style={[styles.onPrimary, styles.unlimited]}>Séances illimitées</Text>
      ) : (
        <>
          <View style={styles.count}>
            <Text style={styles.remaining}>{card.seancesRestantes}</Text>
            <Text style={styles.countLabel}>
              {card.seancesRestantes === 1 ? 'séance restante' : 'séances restantes'} sur {card.nbSeances}
            </Text>
          </View>
          <View
            style={styles.bar}
            accessibilityLabel={`${card.seancesRestantes} séances restantes sur ${card.nbSeances}`}
            importantForAccessibility="no-hide-descendants"
          >
            {Array.from({ length: card.nbSeances! }, (_, index) => (
              <View key={index} style={[styles.segment, index < card.seancesRestantes! && styles.segmentLeft]} />
            ))}
          </View>
        </>
      )}

      <Text style={[styles.onPrimary, styles.validity]}>
        {card.dateFin === null ? 'Démarre à votre première réservation.' : `Valable jusqu'au ${toLongDate(card.dateFin)}`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  scroll: {
    flex: 1,
  },
  page: {
    width: '100%',
    maxWidth: MAX_WIDTH,
    alignSelf: 'center',
    paddingHorizontal: space.xl,
  },
  content: {
    gap: space.xl,
    paddingTop: Platform.OS === 'web' ? space.xxxl : space.l,
    paddingBottom: space.huge,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.error,
  },
  layout: {
    gap: space.xl,
  },
  layoutWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  column: {
    gap: space.m,
  },
  main: {
    flex: 1.3,
  },
  aside: {
    flex: 1,
  },
  none: {
    gap: space.s,
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  noneTitle: {
    fontFamily: fonts.bold,
    fontSize: 17,
    color: colors.text,
  },
  card: {
    gap: space.s,
    padding: space.xxl,
    backgroundColor: colors.primary,
  },
  activity: {
    marginTop: space.s,
    fontFamily: fonts.extrabold,
    fontSize: 22,
    textTransform: 'uppercase',
    color: colors.surface,
  },
  onPrimary: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.surface,
  },
  unlimited: {
    marginTop: space.m,
    fontFamily: fonts.extrabold,
    fontSize: 22,
    color: colors.accent,
  },
  count: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: space.m,
    marginTop: space.m,
  },
  remaining: {
    fontFamily: fonts.extrabold,
    fontSize: 88,
    lineHeight: 88,
    color: colors.accent,
  },
  countLabel: {
    fontFamily: fonts.regular,
    fontSize: 18,
    color: colors.surface,
  },
  bar: {
    flexDirection: 'row',
    gap: 6,
    marginTop: space.m,
  },
  segment: {
    flex: 1,
    height: 12,
    backgroundColor: colors.primaryDark,
  },
  segmentLeft: {
    backgroundColor: colors.accent,
  },
  validity: {
    marginTop: space.m,
  },
  activities: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.s,
  },
  activitiesScroll: {
    flexGrow: 0,
    marginHorizontal: -space.xl,
  },
  activitiesRow: {
    gap: space.s,
    paddingHorizontal: space.xl,
  },
  activityTab: {
    minHeight: sizes.touch,
    justifyContent: 'center',
    paddingHorizontal: space.l,
    borderWidth: sizes.border,
    borderColor: colors.primary,
  },
  activityTabSelected: {
    backgroundColor: colors.primary,
  },
  activityTabActive: {
    backgroundColor: colors.surfaceAlt,
  },
  activityTabLabel: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.primary,
  },
  activityTabLabelSelected: {
    fontFamily: fonts.bold,
    color: colors.surface,
  },
  pager: {
    gap: space.s,
  },
  pagerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
  },
  pagerCard: {
    flex: 1,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: space.xs,
  },
  dotTouch: {
    padding: space.xs,
  },
  dot: {
    width: 8,
    height: 8,
    backgroundColor: colors.border,
  },
  dotSelected: {
    width: 22,
    backgroundColor: colors.primary,
  },
  pagerControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  counter: {
    alignSelf: 'center',
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.muted,
  },
  arrow: {
    width: sizes.touch,
    height: sizes.touch,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: sizes.border,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  arrowActive: {
    backgroundColor: colors.primary,
  },
  arrowSpace: {
    width: sizes.touch,
    height: sizes.touch,
  },
  arrowLabel: {
    fontFamily: fonts.bold,
    fontSize: 26,
    lineHeight: 28,
    color: colors.primary,
  },
  arrowLabelActive: {
    color: colors.accent,
  },
  sectionTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 17,
    lineHeight: 20,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  history: {
    gap: space.s,
    marginTop: space.xl,
  },
  historyHead: {
    paddingVertical: space.s,
    borderBottomColor: colors.primary,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.l,
    paddingVertical: space.m,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  historyItem: {
    alignItems: 'flex-start',
  },
  historyHeader: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    color: colors.muted,
  },
  historyDetails: {
    flex: 1,
    gap: space.xs,
  },
  historyFormula: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
  },
  historyText: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.muted,
  },
  historyState: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.text,
  },
  historyAmount: {
    fontFamily: fonts.bold,
    fontSize: 15,
    color: colors.text,
  },
  cellFormula: {
    flex: 2.2,
  },
  cell: {
    flex: 1,
  },
  cellState: {
    flex: 1.4,
  },
  cellAmount: {
    flex: 0.6,
    textAlign: 'right',
  },
  waiting: {
    gap: space.m,
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.border,
  },
  waitingList: {
    gap: space.m,
  },
  shrink: {
    flexShrink: 1,
    minHeight: 0,
  },
  waitingItem: {
    gap: space.xs,
  },
  waitingItemNext: {
    paddingTop: space.m,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  waitingTitle: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.text,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 22,
    color: colors.muted,
  },
  sick: {
    gap: space.xs,
    paddingVertical: space.l,
    paddingHorizontal: space.xl,
    borderWidth: 2,
    borderColor: colors.primary,
  },
  sickRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingVertical: space.m,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  sickRowText: {
    flex: 1,
    gap: 2,
  },
  sickRowTitle: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.text,
  },
  chevron: {
    fontFamily: fonts.semibold,
    fontSize: 22,
    color: colors.muted,
  },
  sickActive: {
    backgroundColor: colors.surfaceAlt,
  },
  sickTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 16,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  sickText: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
    textDecorationLine: 'underline',
  },
});
