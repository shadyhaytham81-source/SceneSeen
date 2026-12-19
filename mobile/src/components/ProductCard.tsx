import { Image } from 'expo-image';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { imageUrl } from '@/api/client';
import type { Product } from '@/api/types';
import { copy } from '@/copy';
import { price } from '@/lib/format';
import { toggleSaved, useIsSaved } from '@/state/saved';
import { radius, space, usePalette } from '@/theme';

import { IconButton } from './IconButton';
import { Txt } from './Txt';

type Props = {
  product: Product;
  /** The scan match this came from, so the brand's click is counted against the scan. */
  matchId?: string;
  badge?: string;
  /** Shown under the price. */
  children?: ReactNode;
};

export function ProductCard({ product, matchId, badge, children }: Props) {
  const c = usePalette();
  const saved = useIsSaved(product.id);
  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="link"
        onPress={() => router.push({ pathname: '/product/[id]', params: { id: product.id, ...(matchId && { match: matchId }) } })}
        style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>
        <Image
          source={imageUrl(product.image_url, 500)}
          style={[styles.image, { backgroundColor: c.surface }]}
          contentFit="cover"
          contentPosition="top"
          transition={150}
        />
        {badge && (
          <View style={[styles.badge, { backgroundColor: badge === 'Similar' ? '#59D9CC' : c.accent }]}>
            <Txt kind="smallStrong" tone="onAccent">
              {badge}
            </Txt>
          </View>
        )}
        <Txt kind="smallStrong" numberOfLines={2} style={styles.title}>
          {product.title}
        </Txt>
        <Txt kind="small" tone="muted" numberOfLines={1}>
          {product.brand_name}
        </Txt>
        <Txt kind="small">{price(product.price) ?? copy.product.noPrice}</Txt>
      </Pressable>
      {children}
      <View style={styles.save}>
        <IconButton
          plate
          icon="bookmark"
          selected={saved}
          label={`${saved ? copy.product.unsave : copy.product.save}: ${product.title}`}
          onPress={() => toggleSaved(product)}
        />
      </View>
    </View>
  );
}

export function ProductGrid({ children }: { children: ReactNode }) {
  return <View style={styles.grid}>{children}</View>;
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space.l, paddingHorizontal: space.l },
  card: { width: '48%' },
  image: { width: '100%', aspectRatio: 3 / 4, borderRadius: radius.m },
  title: { marginTop: 10, marginBottom: 2 },
  badge: { position: 'absolute', left: 8, top: 8, borderRadius: radius.s, paddingHorizontal: 8, paddingVertical: 2 },
  save: { position: 'absolute', right: 2, top: 2 },
});
