import { useCallback } from 'react';
import {
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type PressableStateCallbackType,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { playHaptic } from '@/constants/haptics';

const ReanimatedPressable = Animated.createAnimatedComponent(Pressable);

type Props = PressableProps & {
  pressScale?: number;
  haptic?: boolean;
};

export default function AnimatedPressable({
  pressScale = 0.965,
  haptic = true,
  onPressIn,
  onPressOut,
  style,
  ...props
}: Props) {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));
  const combinedStyle = useCallback((state: PressableStateCallbackType) => [
    typeof style === 'function' ? style(state) : style,
    animatedStyle,
  ], [animatedStyle, style]);

  const handlePressIn = (event: GestureResponderEvent) => {
    scale.value = withSpring(pressScale, { damping: 16, stiffness: 320 });
    if (haptic) void playHaptic('tap');
    onPressIn?.(event);
  };
  const handlePressOut = (event: GestureResponderEvent) => {
    scale.value = withSpring(1, { damping: 14, stiffness: 280 });
    onPressOut?.(event);
  };

  return (
    <ReanimatedPressable
      {...props}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={combinedStyle}
    />
  );
}
