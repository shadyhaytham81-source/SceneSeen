import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { platform } from '@/api/platform';
import { api, imageUrl, linkUrl } from '@/api/client';
import type { ProductDetail } from '@/api/types';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { Message } from '@/components/Message';
import { ProductCard, ProductGrid } from '@/components/ProductCard';
import { Screen } from '@/components/Screen';
import { Txt } from '@/components/Txt';
import { copy } from '@/copy';
import { price } from '@/lib/format';
import { openLink } from '@/lib/openLink';
import { toggleSaved, useIsSaved } from '@/state/saved';
import { maxWidth, radius, space, usePalette } from '@/theme';

export default function ProductScreen() {
  const { id, match } = useLocalSearchParams<{ id: string; match?: string }>();
  const c = usePalette();
  const saved = useIsSaved(id);
  const window = useWindowDimensions();
  const [detail, setDetail] = useState<ProductDetail | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    let current = true;
    setFailed(false);
    api.product(id, match).then(
      (d) => current && setDetail(d),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [id, match]);
  useEffect(load, [load]);

  if (failed) {
    return (
      <Screen>
        <Message title={copy.product.failed} body={copy.scan.offline}>
          <Button label={copy.scan.retry} onPress={load} />
        </Message>
      </Screen>
    );
  }
  if (!detail) return <Screen>{null}</Screen>;

  const { product, images, similar } = detail;
  const photoWidth = Math.min(window.width, maxWidth) * (images.length > 1 ? 0.78 : 1) - space.l * (images.length > 1 ? 1 : 2);
  const link = linkUrl(match && !platform ? `/r/${match}?product=${encodeURIComponent(product.id)}` : detail.link);

  return (
    <Screen
      right={
        <IconButton
          icon="bookmark"
          selected={saved}
          label={saved ? copy.product.unsave : copy.product.save}
          onPress={() => toggleSaved(product)}
        />
      }
      footer={<Button icon="external" label={copy.product.shop(product.brand_name ?? copy.product.theBrand)} onPress={() => openLink(link)} />}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photos}>
        {images.map((src) => (
          <Image
            key={src}
            source={imageUrl(src, 900)}
            style={{ width: photoWidth, aspectRatio: 3 / 4, borderRadius: radius.l, backgroundColor: c.surface }}
            contentFit="cover"
            transition={150}
          />
        ))}
      </ScrollView>
      <View style={styles.info}>
        <Txt tone="muted">{product.brand_name}</Txt>
        <Txt kind="title" accessibilityRole="header">
          {product.title}
        </Txt>
        <Txt kind="label">{price(product.price) ?? copy.product.noPrice}</Txt>
      </View>
      {similar.length > 0 && (
        <>
          <Txt kind="heading" accessibilityRole="header" style={styles.heading}>
            {copy.product.similar}
          </Txt>
          <ProductGrid>
            {similar.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </ProductGrid>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  photos: { paddingHorizontal: space.l, gap: space.m },
  info: { padding: space.l, gap: space.xs },
  heading: { paddingHorizontal: space.l, paddingTop: space.m, paddingBottom: space.m },
});
