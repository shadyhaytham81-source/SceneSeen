import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { stage } from '@/theme';

export type Rect = { x: number; y: number; w: number; h: number };

/** Four corners around whatever we are looking at. They glide when the target changes. */
export function Brackets({ target, duration = 320 }: { target: Rect; duration?: number }) {
  const still = useReducedMotion();
  const x = useSharedValue(target.x);
  const y = useSharedValue(target.y);
  const w = useSharedValue(target.w);
  const h = useSharedValue(target.h);

  useEffect(() => {
    const to = (v: number) => (still ? v : withTiming(v, { duration, easing: Easing.inOut(Easing.cubic) }));
    x.value = to(target.x);
    y.value = to(target.y);
    w.value = to(target.w);
    h.value = to(target.h);
  }, [target.x, target.y, target.w, target.h, duration, still, x, y, w, h]);

  const box = useAnimatedStyle(() => ({ left: x.value, top: y.value, width: w.value, height: h.value }));

  return (
    <Animated.View style={[styles.box, box]}>
      <View style={[styles.corner, styles.tl]} />
      <View style={[styles.corner, styles.tr]} />
      <View style={[styles.corner, styles.bl]} />
      <View style={[styles.corner, styles.br]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', pointerEvents: 'none' },
  corner: { position: 'absolute', width: 18, height: 18, borderColor: stage.bracket },
  tl: { left: 0, top: 0, borderLeftWidth: 3, borderTopWidth: 3, borderTopLeftRadius: 5 },
  tr: { right: 0, top: 0, borderRightWidth: 3, borderTopWidth: 3, borderTopRightRadius: 5 },
  bl: { left: 0, bottom: 0, borderLeftWidth: 3, borderBottomWidth: 3, borderBottomLeftRadius: 5 },
  br: { right: 0, bottom: 0, borderRightWidth: 3, borderBottomWidth: 3, borderBottomRightRadius: 5 },
});
