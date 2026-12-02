import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Linking, ScrollView, ScrollViewInstance, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { api } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { ActivityCard } from '../components/ActivityCard';
import { Button } from '../components/Button';
import { CoverImage } from '../components/CoverImage';
import { LinkButton } from '../components/LinkButton';
import { Logo } from '../components/Logo';
import { Paragraph } from '../components/Paragraph';
import { Tag } from '../components/Tag';
import { Title } from '../components/Title';
import { activities, Activity, Pass, passLabel } from '../data/tarifs';
import { colors, fonts, sizes, space } from '../theme';

const WIDE = 900;
const MAX_WIDTH = 1200;
const PHOTO = require('../../assets/images/bassin.jpg');
const PHOTO_RATIO = 1000 / 1250;

const paymentInfo = [
  { title: 'Payer en ligne', text: 'Par Bancontact ou carte. La formule est active dès le paiement.' },
  { title: "Payer à l'accueil", text: "En espèces ou par QR code. La formule est active dès l'encaissement." },
  { title: "Acheter à l'avance", text: 'La nouvelle formule démarre quand la précédente est épuisée ou expirée.' },
];

type Me = { prenom: string | null };

// Same page for everyone: visitors browse the prices, signed-in clients pick a pass and go to payment.
export default function Home() {
  const router = useRouter();
  const { status, signOut } = useAuth();
  const signedIn = status === 'signedIn';
  const [me, setMe] = useState<Me>();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const scroll = useRef<ScrollViewInstance>(null);
  const pricesY = useRef(0);
  const [choice, setChoice] = useState<{ activity: Activity; pass: Pass } | null>(null);

  useEffect(() => {
    if (!signedIn) {
      setMe(undefined);
      setChoice(null);
      return;
    }
    api<Me>('/me').then(setMe, () => undefined);
  }, [signedIn]);

  const signIn = () => router.push('/login');
  const goToPayment = (activity: Activity, pass: Pass) =>
    router.push({
      pathname: '/paiement',
      params: { activity: activities.indexOf(activity), pass: activity.passes.indexOf(pass) },
    });
  const callReception = () => Linking.openURL('tel:+3223553324');

  return (
    <ScrollView ref={scroll} style={styles.root}>
      <View style={[styles.header, wide && styles.headerWide]}>
        <View style={[styles.row, styles.page]}>
          <Logo height={wide ? 32 : 24} />
          <View style={styles.headerActions}>
            {wide && <LinkButton label="Retour au site" onPress={() => Linking.openURL('https://www.kineline.be')} />}
            {signedIn && (
              <LinkButton label={wide ? 'Déclarer une maladie' : 'Malade ?'} onPress={() => router.push('/declarer-maladie')} />
            )}
            {signedIn ? (
              <LinkButton label="Se déconnecter" onPress={signOut} />
            ) : (
              <View style={styles.headerButton}>
                <Button label="Se connecter" onPress={signIn} />
              </View>
            )}
          </View>
        </View>
      </View>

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
            <Tag label="Aqualine · Tubize" />
            <Title color={colors.surface}>{signedIn ? (me?.prenom ? `Bonjour ${me.prenom}` : 'Bonjour') : "Le sport dans l'eau"}</Title>
            <Paragraph style={styles.heroParagraph}>
              Aquabike, aquagym senior et aquapower dans un bassin chauffé. Réservez votre place en ligne, annulez si besoin, prenez la place libérée.
            </Paragraph>
            <View style={styles.heroButton}>
              <Button label="Voir les tarifs" onPress={() => scroll.current?.scrollTo({ y: pricesY.current })} />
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
              <Title>Tarifs & abonnements</Title>
              <Paragraph>Trois activités. À la séance ou en formule, à vous de choisir.</Paragraph>
            </View>
            <Text style={styles.facts}>45 min par cours</Text>
          </View>

          <View role={signedIn ? 'radiogroup' : undefined} accessibilityLabel="Formules" style={[wide && styles.row, styles.grid]}>
            {activities.map((activity) => (
              <ActivityCard
                key={activity.name}
                activity={activity}
                selected={choice?.activity === activity ? choice.pass : null}
                onSelect={signedIn ? (pass) => setChoice({ activity, pass }) : undefined}
              />
            ))}
          </View>

          <View style={[wide && styles.row, styles.summary]}>
            <View style={styles.summaryText}>
              <Text style={styles.summaryLabel}>Votre formule</Text>
              {!signedIn ? (
                <Paragraph>Connectez-vous pour choisir une formule et la payer en ligne.</Paragraph>
              ) : choice === null ? (
                <Paragraph>Choisissez une formule dans la liste.</Paragraph>
              ) : (
                <>
                  <Text style={styles.summaryName}>
                    {choice.activity.name} · {passLabel(choice.pass)}
                  </Text>
                  <Text style={styles.summaryPrice}>{choice.pass.price} €</Text>
                </>
              )}
            </View>
            <View style={styles.summaryButton}>
              {signedIn ? (
                <Button
                  label="Continuer vers le paiement"
                  onPress={() => choice && goToPayment(choice.activity, choice.pass)}
                  disabled={choice === null}
                />
              ) : (
                <Button label="Se connecter pour choisir" onPress={signIn} />
              )}
            </View>
          </View>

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
    </ScrollView>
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
  header: {
    paddingVertical: space.m,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerWide: {
    paddingVertical: space.l,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xxl,
    marginLeft: 'auto',
  },
  headerButton: {
    width: 170,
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
    fontSize: 13,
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
  grid: {
    alignItems: 'stretch',
    gap: space.xl,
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
    fontSize: 15,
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
    fontSize: 13,
    color: colors.muted,
  },
});
