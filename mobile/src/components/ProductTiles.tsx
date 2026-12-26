import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import type { Product } from '@/api/types';
import { copy } from '@/copy';
import { price, tidy } from '@/lib/format';
import { opening } from '@/lib/opening';
import { toggleSaved, useIsSaved } from '@/state/saved';
import { bright, radius, space, tiles } from '@/theme';

import { Figure } from './Figure';
import { IconButton } from './IconButton';
import { Press } from './Press';
import { Txt } from './Txt';

export type TileItem = {
  product: Product;
  /** The scan match this came from, so the brand's click is counted against the scan. */
  matchId?: string;
  badge?: string;
  below?: ReactNode;
};

/** Bright tiles, two side by side and then a wide one. They arrive one after another. */
export function ProductTiles({ items }: { items: TileItem[] }) {
  return (
    <View style={styles.grid}>
      {items.map((item, n) => (
        <Animated.View
          key={item.matchId ?? item.product.id}
          entering={FadeInDown.delay(60 * Math.min(n, 6)).springify().damping(17).stiffness(170)}
          style={n % 3 === 2 ? styles.whole : styles.half}>
          <Tile {...item} wide={n % 3 === 2} color={tiles[n % tiles.length]} />
          {item.below}
        </Animated.View>
      ))}
    </View>
  );
}

function Tile({ product, matchId, badge, wide, color }: TileItem & { wide: boolean; color: string }) {
  const saved = useIsSaved(product.id);
  const cost = price(product.price) ?? copy.product.noPrice;
  const words = (
    <>
      <Txt kind="small" tone="ink" numberOfLines={1}>
        {product.brand_name}
      </Txt>
      <Txt kind={wide ? 'heading' : 'smallStrong'} tone="ink">
        {cost}
      </Txt>
    </>
  );
  return (
    <View>
      <Press
        accessibilityRole="link"
        accessibilityLabel={`${tidy(product.title)}, ${product.brand_name ?? ''}, ${cost}`}
        to={0.97}
        onPress={(e) => {
          opening.set(product, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
          router.push({ pathname: '/product/[id]', params: { id: product.id, ...(matchId && { match: matchId }) } });
        }}
        style={[styles.tile, { backgroundColor: color }, wide ? styles.wide : styles.tall]}>
        <Figure product={product} style={wide ? styles.wideFigure : styles.tallFigure} />
        <View style={wide ? styles.wideWords : styles.tallTitle}>
          {badge && (
            <Txt kind="small" tone="ink" style={styles.badge}>
              {badge}
            </Txt>
          )}
          <Txt kind={wide ? 'heading' : 'smallStrong'} tone="ink" numberOfLines={wide ? 4 : 2}>
            {tidy(product.title)}
          </Txt>
          {wide && <View style={styles.wideFoot}>{words}</View>}
        </View>
        {!wide && <View style={[styles.tallFoot, { backgroundColor: color }]}>{words}</View>}
      </Press>
      <View style={[styles.save, wide ? styles.wideSave : styles.tallSave]}>
        <IconButton
          plate
          icon="bookmark"
          selected={saved}
          label={`${saved ? copy.product.unsave : copy.product.save}: ${tidy(product.title)}`}
          onPress={() => toggleSaved(product)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space.m, paddingHorizontal: space.m },
  half: { width: '48.4%' },
  whole: { width: '100%' },
  tile: { borderRadius: radius.l, overflow: 'hidden' },
  tall: { height: 312 },
  wide: { height: 250 },
  tallTitle: { paddingHorizontal: 14, paddingTop: 13 },
  tallFigure: { position: 'absolute', left: 8, right: 8, top: 64, bottom: 58 },
  tallFoot: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 58, paddingLeft: 14, paddingRight: 50, paddingTop: 7 },
  wideWords: { width: '50%', height: '100%', padding: 18 },
  wideFoot: { marginTop: 'auto' },
  wideFigure: { position: 'absolute', right: 10, top: 16, bottom: 0, width: '50%' },
  badge: { alignSelf: 'flex-start', backgroundColor: bright.white, borderRadius: 9, paddingHorizontal: 8, marginBottom: 5, overflow: 'hidden' },
  save: { position: 'absolute', right: 6 },
  tallSave: { bottom: 8 },
  wideSave: { top: 6 },
});
