import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, TextInput, TextInputInstance, View } from 'react-native';

import { colors, fonts, radius, space } from '../theme';

const CODE_LENGTH = 6;

type Props = {
  value: string;
  onChange: (code: string) => void;
  // Called once the sixth digit is typed or pasted, so the code is checked without a button.
  onComplete: (code: string) => void;
  invalid: boolean;
  disabled: boolean;
};

// Six boxes over one real field: the number pad, the code offered above the keyboard and pasting all work as usual.
// The boxes shake when the code is refused.
export function CodeInput({ value, onChange, onComplete, invalid, disabled }: Props) {
  const input = useRef<TextInputInstance>(null);
  const shake = useRef(new Animated.Value(0)).current;
  const [focused, setFocused] = useState(false);

  // Focused a moment after it appears: Android ignores a focus asked during the screen change.
  const focusSoon = () => setTimeout(() => input.current?.focus(), 150);

  useEffect(() => {
    const timer = focusSoon();
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!invalid) return;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) return;
      Animated.sequence(
        [10, -10, 7, -7, 0].map((toValue) => Animated.timing(shake, { toValue, duration: 50, useNativeDriver: true })),
      ).start();
    });
    const timer = focusSoon();
    return () => clearTimeout(timer);
  }, [invalid, shake]);

  const change = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, CODE_LENGTH);
    onChange(digits);
    if (digits.length === CODE_LENGTH) onComplete(digits);
  };

  return (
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
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={CODE_LENGTH}
        caretHidden
        selectionColor="transparent"
        underlineColorAndroid="transparent"
        accessibilityLabel="Code à 6 chiffres"
        // Nearly invisible but still touchable, so a long press offers to paste.
        style={styles.input}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  boxes: {
    flexDirection: 'row',
    gap: space.s,
  },
  box: {
    flex: 1,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: radius.m,
    backgroundColor: colors.surfaceAlt,
  },
  boxCurrent: {
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  boxInvalid: {
    borderColor: colors.error,
  },
  digit: {
    fontFamily: fonts.extrabold,
    fontSize: 26,
    color: colors.text,
  },
  input: {
    ...StyleSheet.absoluteFill,
    opacity: 0.02,
    // Android greys a field that cannot be edited, here while the code is checked.
    backgroundColor: 'transparent',
    color: 'transparent',
  },
});
