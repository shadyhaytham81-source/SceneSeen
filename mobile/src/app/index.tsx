import left from '@assets/people-left.webp';
import middle from '@assets/people-middle.webp';
import right from '@assets/people-right.webp';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Press } from '@/components/Press';
import { Header } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { copy } from '@/copy';
import { useStartScan } from '@/lib/useStartScan';
import { type Scan, useScans } from '@/state/scans';
import { maxWidth, radius, space, usePalette } from '@/theme';

const PEOPLE = [
  { source: left, style: { left: '-9%', bottom: -14, width: '62%', height: '72%' }, delay: 260, tilt: '-6deg' },
  { source: right, style: { right: '-11%', bottom: -22, width: '66%', height: '86%' }, delay: 360, tilt: '5deg' },
  { source: middle, style: { left: '12%', bottom: -2, width: '76%', height: '88%' }, delay: 140, tilt: '0deg' },
] as const;

export default function Home() {
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const scans = useScans();
  const { start, notice } = useStartScan();
  const people = Math.max(230, Math.min(400, window.height - insets.top - insets.bottom - 440));

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false} bounces={false}>
        <View style={{ backgroundColor: c.hero, paddingTop: insets.top }}>
          <Header
            left={
              <Txt kind="heading" style={styles.name}>
                {copy.appName}
              </Txt>
            }
            right={
              <Press accessibilityRole="link" onPress={() => router.push('/saved')} style={styles.saved}>
                <Icon name="bookmark" color={c.text} size={22} />
                <Txt kind="smallStrong">{copy.saved.title}</Txt>
              </Press>
            }
          />
          <View style={styles.column}>
            <Animated.View entering={FadeInUp.duration(420)} style={styles.words}>
              <Txt kind="display" accessibilityRole="header">
                {copy.home.title}
              </Txt>
              <Txt>{copy.home.body}</Txt>
            </Animated.View>
            <View style={[styles.people, { height: people }]} accessible={false}>
              {PEOPLE.map((p) => (
                <Animated.View
                  key={p.delay}
                  entering={SlideInDown.delay(p.delay).springify().damping(17).stiffness(120)}
                  style={[styles.person, p.style]}>
                  <Image source={p.source} style={[styles.photo, { transform: [{ rotate: p.tilt }] }]} contentFit="contain" contentPosition="bottom" />
                </Animated.View>
              ))}
            </View>
          </View>
        </View>

        <View style={[styles.panel, { backgroundColor: c.background, paddingBottom: insets.bottom + space.l }]}>
          <View style={[styles.column, styles.actions]}>
            <Button icon="camera" label={copy.home.camera} onPress={() => start('camera')} />
            <View style={styles.row}>
              <Button grow kind="sun" icon="image" label={copy.home.library} onPress={() => start('screenshot')} />
              <Button grow kind="rose" icon="video" label={copy.home.video} onPress={() => start('video')} />
            </View>
            {notice && <Txt accessibilityRole="alert">{notice}</Txt>}
            {scans.length > 0 && <Recent scans={scans} />}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

function Recent({ scans }: { scans: Scan[] }) {
  const c = usePalette();
  return (
    <Animated.View entering={FadeInDown.delay(200)} style={styles.recent}>
      <Txt kind="heading">{copy.home.recent}</Txt>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.strip}>
        {scans.map((s) => {
          const name = s.items[0]?.item.label ?? s.items[0]?.item.category ?? copy.scan.nothingTitle;
          return (
            <Press
              key={s.id}
              accessibilityRole="link"
              accessibilityLabel={`${copy.home.openScan}: ${name}`}
              onPress={() => router.push(`/scan/${s.id}`)}
              style={styles.scan}>
              <Image source={s.photo.uri} style={[styles.thumb, { backgroundColor: c.surface }]} contentFit="cover" />
              <Txt kind="small" numberOfLines={1}>
                {name}
              </Txt>
            </Press>
          );
        })}
      </ScrollView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  column: { width: '100%', maxWidth, alignSelf: 'center' },
  name: { paddingLeft: space.m },
  saved: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, paddingHorizontal: space.m },
  words: { paddingHorizontal: space.l, paddingTop: space.s, gap: space.m },
  people: { overflow: 'hidden', marginTop: space.s },
  person: { position: 'absolute' },
  photo: { width: '100%', height: '100%' },
  panel: { flexGrow: 1, borderTopLeftRadius: radius.l, borderTopRightRadius: radius.l, marginTop: -radius.l, paddingTop: space.l },
  actions: { paddingHorizontal: space.l, gap: space.m },
  row: { flexDirection: 'row', gap: space.m },
  recent: { paddingTop: space.m, gap: space.m },
  bleed: { marginHorizontal: -space.l },
  strip: { paddingHorizontal: space.l, gap: space.m },
  scan: { width: 128, gap: 6 },
  thumb: { width: 128, height: 92, borderRadius: radius.m },
});
