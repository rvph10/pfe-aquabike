import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet } from 'react-native';

import { colors, radius, space } from '../theme';

// A square that pops in, then a check that draws itself. Skipped when the system asks for reduced motion.
export function SuccessMark() {
  const box = useRef(new Animated.Value(0)).current;
  const check = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const useNativeDriver = Platform.OS !== 'web';
    // The check starts during the bounce: waiting for the spring to settle takes almost two seconds.
    const animation = Animated.parallel([
      Animated.spring(box, { toValue: 1, friction: 5, tension: 90, useNativeDriver }),
      Animated.timing(check, { toValue: 1, delay: 250, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver }),
    ]);
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) {
        box.setValue(1);
        check.setValue(1);
      } else {
        animation.start();
      }
    });
    return () => animation.stop();
  }, [box, check]);

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.mark, { opacity: box, transform: [{ scale: box.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }]}
    >
      <Animated.View
        style={[
          styles.check,
          {
            opacity: check,
            transform: [{ rotate: '-45deg' }, { scale: check.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }],
          },
        ]}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  mark: {
    width: 76,
    height: 76,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    // Round in the app, square on the website.
    borderRadius: Platform.OS === 'web' ? 0 : radius.l * 3,
  },
  check: {
    width: 34,
    height: 18,
    marginTop: -space.s,
    borderLeftWidth: 5,
    borderBottomWidth: 5,
    borderColor: colors.accent,
  },
});
