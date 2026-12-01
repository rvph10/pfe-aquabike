import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { api } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { LinkButton } from '../components/LinkButton';
import { Paragraph } from '../components/Paragraph';
import { Tag } from '../components/Tag';
import { Title } from '../components/Title';
import { colors, space } from '../theme';

type Me = { prenom: string | null };

export default function Home() {
  const { signOut } = useAuth();
  const [me, setMe] = useState<Me>();

  useEffect(() => {
    api<Me>('/me').then(setMe, () => undefined);
  }, []);

  return (
    <View style={styles.container}>
      <Tag label="Aqualine · Réservations" />
      <Title>{me?.prenom ? `Bonjour ${me.prenom}` : 'Bonjour'}</Title>
      <Paragraph>Vos séances arrivent bientôt ici.</Paragraph>
      <LinkButton label="Se déconnecter" onPress={signOut} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    gap: space.xl,
    padding: space.xxl,
    backgroundColor: colors.surface,
  },
});
