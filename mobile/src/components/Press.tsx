import type { ReactNode } from 'react';
import { type GestureResponderEvent, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { spring } from '@/theme';

const Base = Animated.createAnimatedComponent(Pressable);

type Props = Omit<PressableProps, 'style' | 'children' | 'onPress'> & {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: (e: GestureResponderEvent) => void;
  /** How small it gets under a finger. */
  to?: number;
};

/** Anything that can be tapped: it gives a little under the finger and springs back. */
export function Press({ children, style, to = 0.96, ...rest }: Props) {
  const scale = useSharedValue(1);
  const moving = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Base
      accessibilityRole="button"
      {...rest}
      onPressIn={() => scale.set(withSpring(to, spring))}
      onPressOut={() => scale.set(withSpring(1, spring))}
      style={[style, moving]}>
      {children}
    </Base>
  );
}
