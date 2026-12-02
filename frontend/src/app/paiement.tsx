import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { AuthLayout } from '../components/AuthLayout';
import { LinkButton } from '../components/LinkButton';
import { Paragraph } from '../components/Paragraph';
import { Tag } from '../components/Tag';
import { Title } from '../components/Title';
import { activities, passLabel } from '../data/tarifs';
import { colors, fonts, sizes, space } from '../theme';

// Recap of the chosen pass. Online payment is not connected yet.
export default function Payment() {
  const router = useRouter();
  const params = useLocalSearchParams<{ activity?: string; pass?: string }>();
  const activity = activities[Number(params.activity)];
  const pass = activity?.passes[Number(params.pass)];
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  return (
    <AuthLayout>
      <LinkButton label="Retour aux tarifs" onPress={back} />
      <Tag label="Aqualine · Paiement" />

      {activity === undefined || pass === undefined ? (
        <View style={styles.heading}>
          <Title>Formule introuvable</Title>
          <Paragraph>Retournez aux tarifs et choisissez une formule.</Paragraph>
        </View>
      ) : (
        <>
          <View style={styles.heading}>
            <Title>Paiement</Title>
            <Paragraph>Vérifiez votre formule avant de payer.</Paragraph>
          </View>
          <View style={styles.recap}>
            <Text style={styles.label}>Votre formule</Text>
            <Text style={styles.name}>
              {activity.name} · {passLabel(pass)}
            </Text>
            <Paragraph>{pass.validity === null ? 'Sans engagement' : `Valable ${pass.validity}`}</Paragraph>
            <Text style={styles.price}>{pass.price} €</Text>
          </View>
          <Paragraph>Le paiement en ligne n'est pas encore disponible. Vous pouvez payer cette formule à l'accueil.</Paragraph>
        </>
      )}
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  heading: {
    gap: space.m,
  },
  recap: {
    gap: space.xs,
    padding: space.xl,
    borderWidth: sizes.border,
    borderColor: colors.primarySoft,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  name: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    color: colors.text,
  },
  price: {
    fontFamily: fonts.extrabold,
    fontSize: 28,
    color: colors.primary,
  },
});
