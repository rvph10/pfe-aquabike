import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '../../components/Button';
import { Paragraph } from '../../components/Paragraph';
import { Title } from '../../components/Title';
import { colors, space } from '../../theme';

// The Compte tab of a visitor: the signed-in client gets their profile in its place.
export default function Account() {
  const router = useRouter();

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.page}>
      <Title>Compte</Title>
      <Paragraph>Connectez-vous pour réserver vos séances, suivre vos réservations et le solde de vos cartes.</Paragraph>
      <View style={styles.action}>
        <Button label="Se connecter" onPress={() => router.push('/login')} />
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
    gap: space.l,
    paddingHorizontal: space.xl,
    paddingVertical: space.xxxl,
  },
  action: {
    marginTop: space.s,
  },
});
