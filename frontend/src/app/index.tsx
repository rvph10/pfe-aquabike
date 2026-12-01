import { StyleSheet, View } from 'react-native';

import { Tag } from '../components/Tag';
import { Title } from '../components/Title';
import { colors, space } from '../theme';

export default function Home() {
  return (
    <View style={styles.container}>
      <Tag label="Aqualine · Réservations" />
      <Title>Kineline</Title>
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
