import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown, FadeOut, SlideInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, imageUrl, linkUrl } from '@/api/client';
import type { ProductDetail } from '@/api/types';
import { Button } from '@/components/Button';
import { Figure } from '@/components/Figure';
import { IconButton } from '@/components/IconButton';
import { Message } from '@/components/Message';
import { Press } from '@/components/Press';
import { ProductTiles } from '@/components/ProductTiles';
import { goBack, Header, Screen } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { copy } from '@/copy';
import { price, tidy } from '@/lib/format';
import { opening } from '@/lib/opening';
import { openLink } from '@/lib/openLink';
import { tick } from '@/lib/tap';
import { toggleSaved, useIsSaved } from '@/state/saved';
import { bright, maxWidth, radius, space, takeover, usePalette } from '@/theme';

/** One product. Its colour grows out of the tile that was tapped and fills the page behind it. */
export default function ProductScreen() {
  const { id, match } = useLocalSearchParams<{ id: string; match?: string }>();
  const c = usePalette();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const saved = useIsSaved(id);
  const [tapped] = useState(() => opening.get(id));
  const [detail, setDetail] = useState<ProductDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [shown, setShown] = useState<string | null>(null); // the photo chosen from the row below

  useEffect(() => {
    let here = true;
    api.product(id, tapped?.product.image_url).then(
      (d) => here && setDetail(d),
      () => here && setFailed(true),
    );
    return () => {
      here = false;
    };
  }, [id, tapped, attempt]);

  const product = detail?.product ?? tapped?.product;
  if (!product) {
    return (
      <Screen>
        {failed && (
          <Message title={copy.product.failed} body={copy.scan.offline}>
            <Button
              label={copy.scan.retry}
              onPress={() => {
                setFailed(false);
                setAttempt(attempt + 1);
              }}
            />
          </Message>
        )}
      </Screen>
    );
  }

  const images = detail?.images ?? [];
  const photo = shown ?? product.image_url;
  const colour = takeover[product.colour ?? ''] ?? bright.sky;
  const link = linkUrl(match ? `/r/${match}?product=${encodeURIComponent(id)}` : `/r/${id}`);
  const stage = Math.max(300, Math.min(480, window.height * 0.5));

  return (
    <View style={[styles.fill, { backgroundColor: c.background }]}>
      <ScrollView contentContainerStyle={styles.grow} showsVerticalScrollIndicator={false} bounces={false}>
        <View style={{ paddingTop: insets.top + 56 }}>
          <Takeover colour={colour} from={tapped?.from ?? { x: window.width / 2, y: window.height * 0.4 }} />
          <View style={[styles.column, { height: stage }]}>
            <Animated.View key={photo} entering={SlideInDown.delay(tapped ? 90 : 0).springify().damping(19).stiffness(120)} exiting={FadeOut.duration(120)} style={styles.figure}>
              <Figure product={{ id, image_url: photo }} style={styles.fill} width={900} />
            </Animated.View>
          </View>
        </View>

        <Animated.View entering={FadeInDown.delay(140).springify().damping(20)} style={[styles.sheet, { backgroundColor: c.background, paddingBottom: insets.bottom + space.xl }]}>
          <View style={[styles.column, styles.info]}>
            <Txt kind="title" accessibilityRole="header">
              {tidy(product.title)}
            </Txt>
            <View style={styles.row}>
              <Txt style={styles.fill}>{product.brand_name}</Txt>
              <Txt kind="heading">{price(product.price) ?? copy.product.noPrice}</Txt>
            </View>
            <Button icon="external" label={copy.product.shop(product.brand_name ?? copy.product.theBrand)} onPress={() => openLink(link)} />
          </View>

          {images.length > 1 && (
            <Animated.View entering={FadeIn.duration(250)} style={styles.column}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photos}>
                {images.map((src, n) => (
                  <Press
                    key={src}
                    accessibilityLabel={copy.product.photo(n + 1)}
                    accessibilityState={{ selected: src === photo }}
                    onPress={() => {
                      tick();
                      setShown(src);
                    }}
                    style={[styles.thumb, { borderColor: src === photo ? c.accent : 'transparent' }]}>
                    <Image source={imageUrl(src, 240)} style={[styles.small, { backgroundColor: c.surface }]} contentFit="cover" contentPosition="top" transition={150} />
                  </Press>
                ))}
              </ScrollView>
            </Animated.View>
          )}

          {detail && detail.similar.length > 0 && (
            <View style={[styles.column, styles.more]}>
              <Txt kind="heading" accessibilityRole="header" style={styles.heading}>
                {copy.product.similar}
              </Txt>
              <ProductTiles items={detail.similar.map((p) => ({ product: p }))} />
            </View>
          )}
        </Animated.View>
      </ScrollView>
      <View style={[styles.header, { paddingTop: insets.top }]} pointerEvents="box-none">
        <Header
          left={<IconButton plate icon="back" label={copy.back} onPress={goBack} />}
          right={
            <IconButton
              plate
              icon="bookmark"
              selected={saved}
              label={saved ? copy.product.unsave : copy.product.save}
              onPress={() => {
                tick();
                toggleSaved(product);
              }}
            />
          }
        />
      </View>
    </View>
  );
}

/** A circle of colour that grows from where the finger was until it fills the space. */
function Takeover({ colour, from }: { colour: string; from: { x: number; y: number } }) {
  const window = useWindowDimensions();
  const still = useReducedMotion();
  const grown = useSharedValue(still ? 1 : 0);
  const reach = Math.hypot(window.width, window.height);
  useEffect(() => {
    grown.set(withTiming(1, { duration: still ? 0 : 520, easing: Easing.out(Easing.cubic) }));
  }, [grown, still]);
  const circle = useAnimatedStyle(() => ({ transform: [{ scale: 0.04 + 0.96 * grown.value }] }));
  return (
    <View style={styles.clip}>
      <Animated.View
        style={[{ position: 'absolute', left: from.x - reach, top: from.y - reach, width: 2 * reach, height: 2 * reach, borderRadius: reach, backgroundColor: colour }, circle]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flexGrow: 1 },
  column: { width: '100%', maxWidth, alignSelf: 'center' },
  clip: { position: 'absolute', left: 0, right: 0, top: 0, bottom: -radius.l, overflow: 'hidden' },
  figure: { position: 'absolute', left: space.l, right: space.l, top: 0, bottom: 0 },
  sheet: { flexGrow: 1, borderTopLeftRadius: radius.l, borderTopRightRadius: radius.l, paddingTop: space.l, gap: space.l },
  info: { paddingHorizontal: space.l, gap: space.m },
  row: { flexDirection: 'row', alignItems: 'baseline', gap: space.m },
  photos: { paddingHorizontal: space.l, gap: space.s },
  thumb: { padding: 3, borderWidth: 2.5, borderRadius: radius.m + 4 },
  small: { width: 66, height: 82, borderRadius: radius.s },
  more: { gap: space.m },
  heading: { paddingHorizontal: space.l },
  header: { position: 'absolute', left: 0, right: 0, top: 0 },
});
