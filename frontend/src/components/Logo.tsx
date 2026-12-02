import { Image } from 'react-native';

export function Logo({ height }: { height: number }) {
  return (
    <Image
      source={require('../../assets/images/logo.png')}
      accessibilityLabel="Kineline"
      style={{ height, width: height * (600 / 121) }}
      resizeMode="contain"
    />
  );
}
