import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, withTiming, ZoomIn } from 'react-native-reanimated';

import { spotlightUrl } from '@/api/client';
import type { DetectedItem } from '@/api/types';
import { spread } from '@/lib/spread';
import { bright, maxWidth, radius, space, usePalette } from '@/theme';

import { Brackets, type Rect } from './Brackets';
import { Txt } from './Txt';

export type Photo = { uri: string; width: number; height: number };

const TAP = 44;
const MIN_FRAME = 64;

// Where the brackets wander while the scan runs (fractions of the photo).
const SEARCH: Rect[] = [
  { x: 0.1, y: 0.14, w: 0.42, h: 0.46 },
  { x: 0.48, y: 0.2, w: 0.4, h: 0.5 },
  { x: 0.28, y: 0.34, w: 0.46, h: 0.5 },
];

/** Small items get a wider frame, so the corners never close into a box. */
function roomy({ x, y, w, h }: Rect): Rect {
  const dx = Math.max(0, MIN_FRAME - w) / 2;
  const dy = Math.max(0, MIN_FRAME - h) / 2;
  return { x: x - dx, y: y - dy, w: w + 2 * dx, h: h + 2 * dy };
}

type Props = { photo: Photo; working: boolean; items: DetectedItem[]; onSelect: (index: number) => void };

/** The scan as it was taken. While it is being looked at, a frame searches it; then every garment gets a number to tap. */
export function ScanPhoto({ photo, working, items, onSelect }: Props) {
  const c = usePalette();
  const window = useWindowDimensions();
  const ratio = photo.width / photo.height;
  const height = Math.min((Math.min(window.width, maxWidth) - 2 * space.l) / ratio, window.height * (working ? 0.6 : 0.42));
  const width = height * ratio;

  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => setStep((s) => (s + 1) % SEARCH.length), 900);
    return () => clearInterval(timer);
  }, [working]);

  const box = SEARCH[step];
  const dots = spread(
    items.map(({ box: b }) => ({ x: (b.x + b.w / 2) * width, y: (b.y + b.h / 2) * height })),
    TAP,
    width,
    height,
  );

  return (
    <View style={[styles.photo, { width, height, backgroundColor: c.surface }]}>
      {photo.uri !== '' && <Image source={photo.uri} style={StyleSheet.absoluteFill} contentFit="cover" />}
      {working ? (
        <Brackets target={roomy({ x: box.x * width, y: box.y * height, w: box.w * width, h: box.h * height })} duration={760} />
      ) : (
        items.map((item, i) => (
          <Animated.View key={item.id} entering={ZoomIn.delay(120 + 70 * i).springify()} style={[styles.hit, { left: dots[i].x - TAP / 2, top: dots[i].y - TAP / 2 }]}>
            <Pressable accessibilityRole="button" accessibilityLabel={item.label ?? item.category} onPress={() => onSelect(i)} style={styles.fill}>
              <View style={styles.dot}>
                <Txt kind="smallStrong" style={styles.number}>
                  {i + 1}
                </Txt>
              </View>
            </Pressable>
          </Animated.View>
        ))
      )}
    </View>
  );
}

type SpotlightProps = { photo: Photo; scanId?: string; item: DetectedItem; maxWidth: number; maxHeight: number };

/** The whole scan with one garment standing out: the colour drains from everything else. Without an outline: a dot on it. */
export function ScanSpotlight({ photo, scanId, item, maxWidth: w, maxHeight: h }: SpotlightProps) {
  const still = useReducedMotion();
  const [found, setFound] = useState<boolean | null>(scanId ? null : false);
  const scale = Math.min(w / photo.width, h / photo.height);
  const width = photo.width * scale;
  const height = photo.height * scale;
  const { box } = item;
  const fade = useAnimatedStyle(() => ({ opacity: still ? Number(found === true) : withTiming(found ? 1 : 0, { duration: 700 }) }), [found, still]);
  return (
    <View style={{ width, height, borderRadius: radius.m, overflow: 'hidden' }}>
      <Image source={photo.uri} style={StyleSheet.absoluteFill} contentFit="fill" accessible={false} />
      {scanId && found !== false && (
        <Animated.View style={[StyleSheet.absoluteFill, fade]}>
          <Image source={spotlightUrl(scanId, item.id)} style={StyleSheet.absoluteFill} contentFit="fill" accessible={false} onLoad={() => setFound(true)} onError={() => setFound(false)} />
        </Animated.View>
      )}
      {found === false && <View style={[styles.mark, { left: (box.x + box.w / 2) * width - 7, top: (box.y + box.h / 2) * height - 7 }]} />}
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { alignSelf: 'center', borderRadius: radius.l, overflow: 'hidden' },
  hit: { position: 'absolute', width: TAP, height: TAP },
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 28, height: 28, borderRadius: 14, borderWidth: 2.5, borderColor: bright.white, backgroundColor: bright.ink, alignItems: 'center', justifyContent: 'center' },
  number: { fontSize: 13, lineHeight: 17, color: bright.white },
  mark: { position: 'absolute', width: 14, height: 14, borderRadius: 7, borderWidth: 3, borderColor: bright.white, backgroundColor: bright.ink },
});
