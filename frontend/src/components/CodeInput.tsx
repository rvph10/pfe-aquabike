import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, TextInput, TextInputInstance, View } from 'react-native';

import { colors, fonts, sizes, space } from '../theme';

const CODE_LENGTH = 6;

type Props = {
  value: string;
  onChange: (code: string) => void;
  // Called once the sixth digit is typed or pasted, so the code is checked without a button.
  onComplete: (code: string) => void;
  invalid: boolean;
  disabled: boolean;
};

// Six boxes over one real field, like in the app: the browser's code suggestion and pasting work as usual.
// The boxes shake when the code is refused.
export function CodeInput({ value, onChange, onComplete, invalid, disabled }: Props) {
  const input = useRef<TextInputInstance>(null);
  const shake = useRef(new Animated.Value(0)).current;
  const [focused, setFocused] = useState(false);

  // autoFocus has no effect when this field replaces the email field: the focus is asked once it is shown.
  const focusSoon = () => setTimeout(() => input.current?.focus(), 50);

  useEffect(() => {
    const timer = focusSoon();
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!invalid) return;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) return;
      Animated.sequence(
        [10, -10, 7, -7, 0].map((toValue) => Animated.timing(shake, { toValue, duration: 50, useNativeDriver: false })),
      ).start();
    });
    const timer = focusSoon();
    return () => clearTimeout(timer);
  }, [invalid, shake]);

  const change = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, CODE_LENGTH);
    onChange(digits);
    if (digits.length === CODE_LENGTH && digits !== value) onComplete(digits);
  };

  return (
    <View style={styles.container}>
      <Text style={styles.label}>Code à 6 chiffres</Text>
      <Pressable accessible={false} onPress={() => input.current?.focus()}>
        <Animated.View style={[styles.boxes, { transform: [{ translateX: shake }] }]} importantForAccessibility="no-hide-descendants">
          {Array.from({ length: CODE_LENGTH }, (_, index) => {
            const current = focused && !disabled && index === Math.min(value.length, CODE_LENGTH - 1);
            return (
              <View key={index} style={[styles.box, current && styles.boxCurrent, invalid && styles.boxInvalid]}>
                <Text style={styles.digit}>{value[index] ?? ''}</Text>
              </View>
            );
          })}
        </Animated.View>
        <TextInput
          ref={input}
          value={value}
          onChangeText={change}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          editable={!disabled}
          keyboardType="number-pad"
          inputMode="numeric"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          maxLength={CODE_LENGTH}
          accessibilityLabel="Code à 6 chiffres"
          style={styles.input}
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: space.s,
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.primary,
  },
  boxes: {
    flexDirection: 'row',
    gap: space.s,
  },
  box: {
    flex: 1,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: sizes.border,
    borderColor: colors.muted,
    backgroundColor: colors.surface,
  },
  // Drawn inside the box, like the focus contour of the other fields.
  boxCurrent: {
    borderColor: colors.primary,
    outlineStyle: 'solid',
    outlineWidth: sizes.focus,
    outlineColor: colors.primary,
    outlineOffset: -sizes.focus,
  },
  boxInvalid: {
    borderColor: colors.error,
    outlineColor: colors.error,
  },
  digit: {
    fontFamily: fonts.extrabold,
    fontSize: 26,
    color: colors.text,
  },
  // Over the boxes and invisible: a click anywhere focuses it, and the browser fills it from a code suggestion.
  input: {
    ...StyleSheet.absoluteFill,
    opacity: 0,
    color: 'transparent',
  },
});
