import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, SlideInDown, useAnimatedStyle, useReducedMotion, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Option } from '@/api/types';
import { copy } from '@/copy';
import { tick } from '@/lib/tap';
import { maxWidth, space, spring, usePalette } from '@/theme';

import { Button } from './Button';
import { Figure } from './Figure';
import { Press } from './Press';
import { Txt } from './Txt';

const LEAVE = 430; // ms the answer is celebrated before the products come

type Props = { options: Option[]; onPick: (type: string) => void; onSkip: () => void };

/** "Pick the closest one": people wearing each type stand in a row. The chosen one hops, the others step down. */
export function Question({ options, onPick, onSkip }: Props) {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const [chosen, setChosen] = useState<string | null>(null);

  const choose = (type: string) => {
    if (chosen) return;
    tick();
    setChosen(type);
    setTimeout(() => onPick(type), LEAVE);
  };

  return (
    <View style={styles.fill}>
      <View style={styles.stage}>
        {options.map((o, n) => (
          <Animated.View key={o.type} entering={SlideInDown.delay(80 + 90 * n).springify().damping(17).stiffness(130)} style={[styles.place, n > 0 && styles.close]}>
            <Person option={o} state={chosen === null ? 'waiting' : chosen === o.type ? 'chosen' : 'leaving'} onPress={() => choose(o.type)} />
          </Animated.View>
        ))}
      </View>
      <View style={[styles.floor, { backgroundColor: c.background, paddingBottom: insets.bottom + space.m }]}>
        <Animated.View entering={FadeInDown.delay(220)} style={styles.names}>
          {options.map((o) => (
            <Press key={o.type} onPress={() => choose(o.type)} style={[styles.name, { backgroundColor: chosen === o.type ? c.accent : c.surface }]}>
              <Txt kind="label" numberOfLines={2} style={[styles.word, { color: chosen === o.type ? c.onAccent : c.text }]}>
                {copy.types[o.type] ?? o.type}
              </Txt>
            </Press>
          ))}
        </Animated.View>
        <Button kind="quiet" label={copy.ask.skip} onPress={onSkip} />
      </View>
    </View>
  );
}

function Person({ option, state, onPress }: { option: Option; state: 'waiting' | 'chosen' | 'leaving'; onPress: () => void }) {
  const still = useReducedMotion();
  const moving = useAnimatedStyle(() => {
    if (still || state === 'waiting') return { transform: [{ translateY: 0 }, { scale: 1 }] };
    return state === 'chosen'
      ? { transform: [{ translateY: withSpring(-14, spring) }, { scale: withSpring(1.05, spring) }] }
      : { transform: [{ translateY: withDelay(40, withTiming(420, { duration: 320 })) }, { scale: 1 }] };
  }, [state, still]);
  return (
    <Animated.View style={[styles.fill, moving]}>
      {/* The name below is the button a screen reader finds. */}
      <Press onPress={onPress} accessible={false} style={styles.fill}>
        <Figure product={option.product} style={styles.fill} photoStyle={styles.card} />
      </Press>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stage: { flex: 1, minHeight: 220, maxHeight: 420, marginTop: 'auto', width: '100%', maxWidth, alignSelf: 'center', flexDirection: 'row', paddingHorizontal: 2, paddingTop: 20, overflow: 'hidden' },
  place: { flex: 1 },
  close: { marginLeft: -22 },
  card: { flex: 0, width: '88%', aspectRatio: 0.7, marginTop: 'auto', marginBottom: space.m, alignSelf: 'center' },
  floor: { paddingTop: space.m },
  names: { width: '100%', maxWidth, alignSelf: 'center', flexDirection: 'row', gap: space.s, paddingHorizontal: space.m, paddingBottom: space.xs },
  name: { flex: 1, minHeight: 56, borderRadius: 20, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  word: { textAlign: 'center' },
});
