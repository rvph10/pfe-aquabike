import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { colors, space } from '../theme';
import { Button } from './Button';
import { Paragraph } from './Paragraph';

// In the app a visitor sees every tab: those that need an account invite them to sign in. The tab's header names it.
export function SignInPrompt({ text }: { text: string }) {
  const router = useRouter();

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.page} contentInsetAdjustmentBehavior="automatic">
      <Paragraph>{text}</Paragraph>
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
    paddingVertical: space.xl,
  },
  action: {
    marginTop: space.s,
  },
});
