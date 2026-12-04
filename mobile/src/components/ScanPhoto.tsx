import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import type { DetectedItem } from '@/api/types';
import { spread } from '@/lib/spread';
import { maxWidth, stage } from '@/theme';

import { Brackets, type Rect } from './Brackets';
import { ItemTag } from './ItemTag';
import { Subtitle } from './Subtitle';

type Props = {
  photo: { uri: string; width: number; height: number };
  working: boolean;
  subtitle?: string;
  items: DetectedItem[];
  selected: number;
  onSelect: (index: number) => void;
};

const MIN_FRAME = 56;
const TAG = 40; // tap area of a number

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

export function ScanPhoto({ photo, working, subtitle, items, selected, onSelect }: Props) {
  const window = useWindowDimensions();
  const ratio = photo.width / photo.height;
  const fullWidth = Math.min(window.width, maxWidth);
  const height = Math.min(fullWidth / ratio, window.height * 0.5);
  const width = height * ratio;

  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => setStep((s) => (s + 1) % SEARCH.length), 1000);
    return () => clearInterval(timer);
  }, [working]);

  const current = items[selected];
  const box = working ? SEARCH[step] : current?.box;
  const target = box && roomy({ x: box.x * width, y: box.y * height, w: box.w * width, h: box.h * height });

  // Each number sits on its item; items close together get theirs nudged apart so both can be tapped.
  const tags = spread(
    items.map(({ box: b }) => ({ x: (b.x + b.w / 2) * width, y: (b.y + b.h / 2) * height })),
    TAG,
    width,
    height,
  );

  return (
    <View style={styles.stage}>
      <View style={{ width, height }}>
        <Image source={photo.uri} style={StyleSheet.absoluteFill} contentFit="cover" />
        {target && <Brackets target={target} duration={working ? 900 : 320} />}
        {items.length > 1 &&
          items.map((item, i) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={`${i + 1}: ${item.label ?? item.category}`}
              accessibilityState={{ selected: i === selected }}
              onPress={() => onSelect(i)}
              style={[styles.hit, { left: tags[i].x - TAG / 2, top: tags[i].y - TAG / 2 }]}>
              <ItemTag number={i + 1} on={i === selected} />
            </Pressable>
          ))}
      </View>
      {subtitle && <Subtitle>{subtitle}</Subtitle>}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { backgroundColor: stage.background, alignItems: 'center', overflow: 'hidden' },
  hit: { position: 'absolute', width: TAG, height: TAG, alignItems: 'center', justifyContent: 'center' },
});
