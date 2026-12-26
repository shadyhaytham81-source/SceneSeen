import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { copy } from '@/copy';
import { radius, space, tiles } from '@/theme';

/** The coloured tiles, breathing, while the products for a new choice are found. */
export function Waiting() {
  const v = useSharedValue(0.35);
  useEffect(() => {
    v.set(withRepeat(withTiming(0.75, { duration: 620 }), -1, true));
  }, [v]);
  const breathing = useAnimatedStyle(() => ({ opacity: v.value }));
  return (
    <View accessibilityLabel={copy.scan.working} style={styles.grid}>
      {[0, 1, 2].map((n) => (
        <Animated.View key={n} style={[n === 2 ? styles.wide : styles.tall, { backgroundColor: tiles[n] }, breathing]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space.m, paddingHorizontal: space.m },
  tall: { width: '48.4%', height: 312, borderRadius: radius.l },
  wide: { width: '100%', height: 250, borderRadius: radius.l },
});
