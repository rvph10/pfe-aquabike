import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Linking,
  Platform,
  Pressable,
  ScrollView,
  ScrollViewInstance,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  ViewStyle,
} from 'react-native';

import { api, ApiError } from '../../../api/client';
import { useAuth } from '../../../auth/AuthProvider';
import { useCart } from '../../../cart/CartProvider';
import { ActivityCard, summaryOf } from '../../../components/ActivityCard';
import { AppHeader } from '../../../components/AppHeader';
import { Button } from '../../../components/Button';
import { CartButtonSpacer } from '../../../components/CartButton';
import { CoverImage } from '../../../components/CoverImage';
import { LinkButton } from '../../../components/LinkButton';
import { Paragraph } from '../../../components/Paragraph';
import { ScrollArea } from '../../../components/ScrollArea';
import { Tag } from '../../../components/Tag';
import { Title } from '../../../components/Title';
import { isActive } from '../../../components/isActive';
import { ActiviteFormules, Formule } from '../../../data/formules';
import { colors, fonts, sizes, space, textSize } from '../../../theme';
import { formatPrice } from '../../../utils/prices';

const WIDE = 900;
const MAX_WIDTH = 1200;
const PHOTO = require('../../../../assets/images/bassin.jpg');
const PHOTO_RATIO = 1000 / 1250;
const MENU_WIDTH = 320;

// On the web both columns stay in sight while the page scrolls. A long list of activities or of passes scrolls on
// its own.
const sticky = (Platform.OS === 'web' ? { position: 'sticky', top: space.xl } : {}) as ViewStyle;

const paymentInfo = [
  { title: 'Payer en ligne', text: 'Par Bancontact, carte ou un autre moyen proposé, en une fois pour tout votre panier.' },
  { title: "Payer à l'accueil", text: "Tout se fait sur place : l'accueil met en place la formule de votre choix." },
  { title: 'Votre carte démarre plus tard', text: 'La validité de votre carte commence à votre première réservation.' },
];

type Me = { prenom: string | null };

// Same page for everyone: visitors and clients fill the cart, the cart asks to sign in before ordering.
export default function Home() {
  const router = useRouter();
  const { status } = useAuth();
  const cart = useCart();
  const signedIn = status === 'signedIn';
  const [me, setMe] = useState<Me>();
  const { width, height } = useWindowDimensions();
  const columnHeight = height - 2 * space.xl;
  const wide = width >= WIDE;
  const scroll = useRef<ScrollViewInstance>(null);
  const pricesY = useRef(0);
  const [activities, setActivities] = useState<ActiviteFormules[]>();
  const [loadError, setLoadError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!signedIn) {
      setMe(undefined);
      return;
    }
    api<Me>('/me').then(setMe, () => undefined);
  }, [signedIn]);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError(undefined);
    api<ActiviteFormules[]>('/formules', { signal: controller.signal }).then(setActivities, (failure: ApiError) => {
      if (!controller.signal.aborted) setLoadError(failure.message);
    });
    return () => controller.abort();
  }, [attempt]);

  // At most one pass per activity, keyed by activity id.
  const [selection, setSelection] = useState<Record<number, Formule>>({});
  const [shownId, setShownId] = useState<number>();
  // Set when "Ajouter au panier" is pressed with nothing ticked, so the button says what is missing instead of greying out.
  const [nothingChosen, setNothingChosen] = useState(false);
  const chosen = (activities ?? []).flatMap((activity) =>
    selection[activity.id] ? [{ activity, formule: selection[activity.id] }] : [],
  );
  const select = (activity: ActiviteFormules, formule: Formule | null) => {
    setNothingChosen(false);
    setSelection((current) => {
      const next = { ...current };
      if (formule === null) delete next[activity.id];
      else next[activity.id] = formule;
      return next;
    });
  };
  const addSelection = () => {
    if (chosen.length === 0) {
      setNothingChosen(true);
      return;
    }
    chosen.forEach(({ activity, formule }) =>
      cart.add({ formuleId: formule.id, activite: activity.nom, nom: formule.nom, prix: formule.prix }),
    );
    setSelection({});
  };
  const callReception = () => Linking.openURL('tel:+3223553324');
  const card = (activity: ActiviteFormules) => (
    <ActivityCard
      key={activity.id}
      activity={activity}
      selected={selection[activity.id] ?? null}
      onSelect={(formule) => select(activity, formule)}
      wide={wide}
    />
  );

  return (
    <ScrollView ref={scroll} contentInsetAdjustmentBehavior="automatic" style={styles.root}>
      <AppHeader />

      {/* On the web onLayout only fires on size changes, so the prices position is read from the hero's bottom edge. */}
      <View
        style={styles.hero}
        onLayout={(event) => {
          const { y, height } = event.nativeEvent.layout;
          pricesY.current = y + height;
        }}
      >
        <View style={[styles.page, wide && styles.row, styles.heroInner]}>
          <View style={[styles.heroText, wide && styles.heroTextWide]}>
            <Tag label="Aqualine · Tubize" tone="plainDark" />
            <Title color={colors.surface}>{signedIn ? (me?.prenom ? `Bonjour ${me.prenom}` : 'Bonjour') : "Le sport dans l'eau"}</Title>
            <Paragraph style={styles.heroParagraph}>
              Des cours collectifs dans un bassin chauffé. Réservez votre place en ligne, annulez si besoin, prenez la place libérée.
            </Paragraph>
            <View style={styles.heroButtons}>
              <View style={styles.heroButton}>
                <Button label="Voir les tarifs" onPress={() => scroll.current?.scrollTo({ y: pricesY.current })} />
              </View>
              <View style={styles.heroButton}>
                <Button label="Voir le planning" variant="secondary" onPress={() => router.navigate('/planning')} />
              </View>
            </View>
          </View>
          <View style={[styles.heroPhoto, wide && styles.heroPhotoWide]}>
            <CoverImage source={PHOTO} aspectRatio={PHOTO_RATIO} focusY={0.75} />
          </View>
        </View>
      </View>

      <View style={styles.prices}>
        <View style={[styles.page, styles.section]}>
          <View style={[wide && styles.row, styles.intro]}>
            <View style={styles.introText}>
              <Title>Tarifs et formules</Title>
              <Paragraph>À la séance ou en formule, à vous de choisir.</Paragraph>
            </View>
            <Text style={styles.facts}>45 min par cours</Text>
          </View>

          {activities === undefined ? (
            loadError === undefined ? (
              <Paragraph>Chargement des tarifs…</Paragraph>
            ) : (
              <View style={styles.status}>
                <Text role="alert" style={styles.error}>
                  {loadError}
                </Text>
                <LinkButton label="Réessayer" onPress={() => setAttempt((count) => count + 1)} />
              </View>
            )
          ) : activities.length === 0 ? (
            <Paragraph>Aucune formule en vente pour le moment. Renseignez-vous à l'accueil.</Paragraph>
          ) : wide ? (
            <View style={styles.browser}>
              <ActivityMenu
                activities={activities}
                shownId={shownId ?? activities[0].id}
                selection={selection}
                onShow={setShownId}
                maxHeight={columnHeight}
              />
              <View style={[styles.panel, sticky, { maxHeight: columnHeight }]}>
                {card(activities.find((activity) => activity.id === shownId) ?? activities[0])}
              </View>
            </View>
          ) : (
            <View style={styles.list}>{activities.map(card)}</View>
          )}

          {activities !== undefined && activities.length > 0 && (
            <View style={[wide && styles.row, styles.summary]}>
              <View style={styles.summaryText}>
                <Text style={styles.summaryLabel}>Votre sélection</Text>
                {nothingChosen ? (
                  <Text role="alert" style={styles.error}>
                    Cochez d'abord une formule dans la liste.
                  </Text>
                ) : chosen.length === 0 ? (
                  <Paragraph>Cochez une formule par activité, puis ajoutez-les au panier en une fois.</Paragraph>
                ) : (
                  <>
                    {chosen.map(({ activity, formule }) => (
                      <Text key={activity.id} style={styles.summaryName}>
                        {activity.nom} · {formule.nom}
                      </Text>
                    ))}
                    <Text style={styles.summaryPrice}>{formatPrice(chosen.reduce((sum, c) => sum + c.formule.prix, 0))}</Text>
                  </>
                )}
              </View>
              <View style={styles.summaryButton}>
                <Button label="Ajouter au panier" onPress={addSelection} />
              </View>
            </View>
          )}

          <View style={[wide && styles.row, styles.grid]}>
            {paymentInfo.map((info) => (
              <View key={info.title} style={styles.info}>
                <Text style={styles.infoTitle}>{info.title}</Text>
                <Paragraph style={styles.infoText}>{info.text}</Paragraph>
              </View>
            ))}
          </View>
        </View>
      </View>

      <View style={styles.band}>
        <View style={[styles.page, styles.bandInner]}>
          <Text role="heading" style={styles.bandTitle}>
            Pas d'adresse email ?
          </Text>
          <Text style={styles.bandParagraph}>
            L'accueil réserve pour vous au{' '}
            <Text role="link" style={styles.bandPhone} onPress={callReception}>
              02 355 33 24
            </Text>
            .
          </Text>
        </View>
      </View>

      <View style={[styles.page, styles.footer]}>
        <Text style={styles.footerText}>Kineline · Rue du Boulet 9-15, 1480 Tubize</Text>
      </View>
      <CartButtonSpacer />
    </ScrollView>
  );
}

// Computer only: the activities on the left, one button each, the one chosen shown in full on the right.
function ActivityMenu({
  activities,
  shownId,
  selection,
  onShow,
  maxHeight,
}: {
  activities: ActiviteFormules[];
  shownId: number;
  selection: Record<number, Formule>;
  onShow: (id: number) => void;
  maxHeight: number;
}) {
  return (
    <View style={[styles.menu, sticky, { maxHeight }]}>
      <ScrollArea
        header={<Text style={styles.summaryLabel}>Choisissez une activité</Text>}
        downLabel="Voir les activités suivantes"
        upLabel="Voir les activités précédentes"
      >
        <View role="tablist" accessibilityLabel="Activités" style={styles.menuList}>
          {activities.map((activity) => {
            const current = activity.id === shownId;
            const selected = selection[activity.id] ?? null;
            return (
              <Pressable
                key={activity.id}
                role="tab"
                aria-selected={current}
                onPress={() => onShow(activity.id)}
                style={(state) => [styles.menuItem, current ? styles.menuItemCurrent : isActive(state) && styles.menuItemHovered]}
              >
                <Text style={[styles.menuName, current && styles.menuTextCurrent]}>{activity.nom}</Text>
                <Text style={[styles.menuSummary, selected !== null && styles.menuChosen, current && styles.menuTextCurrent]}>
                  {summaryOf(activity, selected)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollArea>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  page: {
    width: '100%',
    maxWidth: MAX_WIDTH,
    alignSelf: 'center',
    paddingHorizontal: space.xl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  hero: {
    backgroundColor: colors.primary,
  },
  heroInner: {
    gap: space.xxl,
    paddingVertical: space.xxxl,
  },
  heroText: {
    gap: space.xl,
  },
  heroTextWide: {
    flex: 1,
  },
  heroParagraph: {
    maxWidth: 520,
    color: colors.surface,
  },
  heroButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.m,
  },
  heroButton: {
    width: 200,
  },
  heroPhoto: {
    height: 220,
    overflow: 'hidden',
    backgroundColor: colors.primarySoft,
  },
  heroPhotoWide: {
    flex: 1,
    height: 360,
  },
  prices: {
    backgroundColor: colors.surfaceAlt,
  },
  section: {
    gap: space.xxxl,
    paddingVertical: space.huge,
  },
  intro: {
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: space.l,
  },
  introText: {
    flexShrink: 1,
    maxWidth: 640,
    gap: space.l,
  },
  facts: {
    alignSelf: 'flex-start',
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.muted,
  },
  summary: {
    gap: space.xl,
    padding: space.xxl,
    borderWidth: sizes.border,
    borderColor: colors.primarySoft,
    backgroundColor: colors.surface,
  },
  summaryText: {
    flex: 1,
    gap: space.xs,
  },
  summaryLabel: {
    fontFamily: fonts.semibold,
    fontSize: textSize.small,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  summaryName: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.text,
  },
  summaryPrice: {
    fontFamily: fonts.extrabold,
    fontSize: 28,
    color: colors.primary,
  },
  summaryButton: {
    width: 320,
    maxWidth: '100%',
  },
  status: {
    gap: space.s,
  },
  error: {
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.error,
  },
  grid: {
    alignItems: 'stretch',
    gap: space.xl,
  },
  browser: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.xl,
  },
  menu: {
    width: MENU_WIDTH,
  },
  menuList: {
    gap: space.xs,
  },
  menuItem: {
    minHeight: sizes.control + space.l,
    justifyContent: 'center',
    gap: space.xs,
    paddingHorizontal: space.xl,
    paddingVertical: space.m,
    borderWidth: sizes.border,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  menuItemHovered: {
    borderColor: colors.primary,
  },
  menuItemCurrent: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  menuName: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.text,
  },
  menuSummary: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.muted,
  },
  menuChosen: {
    fontFamily: fonts.semibold,
    color: colors.primary,
  },
  menuTextCurrent: {
    color: colors.surface,
  },
  panel: {
    flex: 1,
  },
  list: {
    gap: space.s,
  },
  info: {
    flex: 1,
    gap: space.s,
    padding: space.xl,
    backgroundColor: colors.surface,
  },
  infoTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 15,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  infoText: {
    fontSize: textSize.body,
    lineHeight: 23,
  },
  band: {
    backgroundColor: colors.primary,
  },
  bandInner: {
    gap: space.xxl,
    paddingVertical: space.xxxl,
  },
  bandTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 28,
    lineHeight: 32,
    textTransform: 'uppercase',
    color: colors.surface,
  },
  bandParagraph: {
    fontFamily: fonts.regular,
    fontSize: 16,
    lineHeight: 25,
    color: colors.surface,
  },
  bandPhone: {
    fontFamily: fonts.semibold,
    color: colors.accent,
    textDecorationLine: 'underline',
  },
  footer: {
    paddingVertical: space.xxl,
  },
  footerText: {
    fontFamily: fonts.regular,
    fontSize: textSize.small,
    color: colors.muted,
  },
});
