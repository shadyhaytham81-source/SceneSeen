import scene from '@assets/home-scene.jpg';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Brackets } from '@/components/Brackets';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { Logo } from '@/components/Logo';
import { Screen } from '@/components/Screen';
import { Subtitle } from '@/components/Subtitle';
import { Txt } from '@/components/Txt';
import { copy } from '@/copy';
import { useStartScan } from '@/lib/useStartScan';
import { useScans } from '@/state/scans';
import { radius, space, stage, usePalette } from '@/theme';

const JACKET = { x: 0.2, y: 0.46, w: 0.6, h: 0.36 }; // where it is in home-scene.jpg

export default function Home() {
  const c = usePalette();
  const scans = useScans();
  const { start, notice } = useStartScan();
  const [size, setSize] = useState({ width: 0, height: 0 });

  return (
    <Screen
      left={
        <View style={styles.brand}>
          <Logo />
          <Txt kind="label">{copy.appName}</Txt>
        </View>
      }
      right={<IconButton icon="bookmark" label={copy.home.openSaved} onPress={() => router.push('/saved')} />}>
      <View style={styles.hero} onLayout={(e) => setSize(e.nativeEvent.layout)}>
        <Image source={scene} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="bottom" />
        {size.width > 0 && (
          <Brackets
            target={{
              x: JACKET.x * size.width,
              // the square image is cropped from the top
              y: size.height - (1 - JACKET.y) * size.width,
              w: JACKET.w * size.width,
              h: JACKET.h * size.width,
            }}
          />
        )}
        <Subtitle overlay>{copy.home.subtitle}</Subtitle>
      </View>

      <View style={styles.intro}>
        <Txt kind="title" accessibilityRole="header">
          {copy.home.title}
        </Txt>
        <Txt tone="muted">{copy.home.body}</Txt>
      </View>
      <View style={styles.actions}>
        <Button icon="camera" label={copy.home.camera} onPress={() => start('camera')} />
        <Button icon="image" kind="secondary" label={copy.home.library} onPress={() => start('screenshot')} />
        {notice && <Txt accessibilityRole="alert">{notice}</Txt>}
      </View>

      {scans.length > 0 && (
        <View style={styles.recent}>
          <Txt kind="heading" style={{ paddingHorizontal: space.l }}>
            {copy.home.recent}
          </Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
            {scans.map((s) => (
              <Pressable
                key={s.id}
                accessibilityRole="link"
                accessibilityLabel={`${copy.home.openScan}: ${s.items.map((i) => i.item.label).join(', ')}`}
                onPress={() => router.push(`/scan/${s.id}`)}>
                <Image source={s.photo.uri} style={[styles.thumb, { backgroundColor: c.surface }]} contentFit="cover" />
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: space.m },
  hero: { marginHorizontal: space.l, aspectRatio: 1.12, borderRadius: radius.l, overflow: 'hidden', backgroundColor: stage.background },
  intro: { paddingHorizontal: space.l, paddingTop: space.l, gap: space.s },
  actions: { padding: space.l, gap: space.m },
  recent: { paddingTop: space.m, gap: space.m },
  strip: { paddingHorizontal: space.l, gap: space.m },
  thumb: { width: 132, height: 92, borderRadius: radius.m },
});
