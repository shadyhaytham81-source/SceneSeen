import alone from '@assets/people-alone.webp';
import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { bright, radius, space } from '@/theme';

import { Txt } from './Txt';

/** Empty and error states: what happened, what to do next. `person` adds somebody waiting on a bright tile. */
export function Message({ title, body, person, children }: { title: string; body?: string; person?: boolean; children?: ReactNode }) {
  return (
    <Animated.View entering={FadeInDown.springify().damping(18)} style={styles.box}>
      {person && (
        <View style={styles.tile}>
          <Image source={alone} style={styles.person} contentFit="contain" contentPosition="bottom" accessible={false} />
        </View>
      )}
      <Txt kind="title" accessibilityRole="header">
        {title}
      </Txt>
      {body && <Txt>{body}</Txt>}
      {children && <View style={styles.actions}>{children}</View>}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  box: { padding: space.l, gap: space.s },
  tile: { height: 300, borderRadius: radius.l, backgroundColor: bright.rose, overflow: 'hidden', marginBottom: space.m, alignItems: 'center', justifyContent: 'flex-end' },
  person: { width: '80%', height: 276 },
  actions: { marginTop: space.m, gap: space.m },
});
