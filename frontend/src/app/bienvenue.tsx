import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { CoverImage } from '../components/CoverImage';
import { LinkButton } from '../components/LinkButton';
import { Logo } from '../components/Logo';
import { Paragraph } from '../components/Paragraph';
import { Title } from '../components/Title';
import { useWelcome } from '../welcome/WelcomeProvider';
import { colors, space } from '../theme';

const PHOTO = require('../../assets/images/bassin.jpg');
const PHOTO_RATIO = 1000 / 1250;

// First launch of the app: most people are already clients of the centre and sign in; the others look around first.
export default function Welcome() {
  const router = useRouter();
  const { markSeen } = useWelcome();
  const { bottom } = useSafeAreaInsets();

  return (
    <View style={styles.root}>
      {/* The photo runs under the notch. */}
      <View style={styles.photo}>
        <CoverImage source={PHOTO} aspectRatio={PHOTO_RATIO} focusY={0.72} />
        <View style={styles.logo}>
          <Logo height={28} />
        </View>
      </View>

      <View style={[styles.content, { paddingBottom: space.xl + bottom }]}>
        <View style={styles.text}>
          <Title>Réservez votre séance</Title>
          <Paragraph>
            Aquabike, aquagym senior et aquapower au centre de Tubize. Réservez, annulez et suivez votre carte depuis votre téléphone.
          </Paragraph>
        </View>
        <View style={styles.actions}>
          <Button label="Se connecter" onPress={() => router.push('/login')} />
          {/* The guard then leaves this screen for the planning. */}
          <LinkButton label="Découvrir le planning sans compte" onPress={markSeen} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  photo: {
    flex: 1,
    overflow: 'hidden',
    justifyContent: 'flex-end',
    backgroundColor: colors.primarySoft,
  },
  logo: {
    alignSelf: 'flex-start',
    paddingTop: space.l,
    paddingHorizontal: space.xl,
    backgroundColor: colors.surface,
  },
  content: {
    gap: space.xxl,
    paddingTop: space.l,
    paddingHorizontal: space.xl,
  },
  text: {
    gap: space.m,
  },
  actions: {
    gap: space.s,
  },
});
