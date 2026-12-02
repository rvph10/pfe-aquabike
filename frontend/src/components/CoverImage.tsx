import { useState } from 'react';
import { Image, ImageSourcePropType, LayoutChangeEvent, StyleSheet, View } from 'react-native';

type Props = {
  source: ImageSourcePropType;
  aspectRatio: number;
  // Vertical anchor of the crop, like CSS `background-position: center <focusY * 100>%`.
  focusY: number;
};

// React Native's `resizeMode="cover"` always crops around the centre; this keeps a chosen part visible.
export function CoverImage({ source, aspectRatio, focusY }: Props) {
  const [box, setBox] = useState({ width: 0, height: 0 });

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setBox({ width, height });
  };

  const width = Math.max(box.width, box.height * aspectRatio);
  const height = width / aspectRatio;

  return (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout}>
      {box.width > 0 && (
        <Image
          source={source}
          accessibilityIgnoresInvertColors
          style={{
            position: 'absolute',
            width,
            height,
            left: (box.width - width) / 2,
            top: (box.height - height) * focusY,
          }}
        />
      )}
    </View>
  );
}
