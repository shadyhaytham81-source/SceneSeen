import { Image } from 'expo-image';
import { useState } from 'react';
import { type StyleProp, StyleSheet, type ViewStyle, View } from 'react-native';

import { cutoutUrl, imageUrl } from '@/api/client';
import type { Product } from '@/api/types';
import { radius } from '@/theme';

type Props = {
  product: Pick<Product, 'id' | 'image_url'>;
  style?: StyleProp<ViewStyle>;
  width?: number;
  /** Extra style when the photo itself is shown, e.g. a shape that suits it. */
  photoStyle?: StyleProp<ViewStyle>;
};

/**
 * The person in a product photo, without the background, standing on the bottom edge.
 * When the backend has no good cut-out for the photo, the photo itself is shown.
 */
export function Figure({ product, style, width = 700, photoStyle }: Props) {
  // Remembers which photo had no cut-out, so another product in the same place starts fresh.
  const [none, setNone] = useState<string | null>(null);
  if (!product.image_url) return <View style={style} />;
  const photo = none === product.image_url;
  return (
    <View style={[style, photo && [styles.photo, photoStyle]]}>
      <Image
        key={`${product.image_url}${photo}`}
        source={photo ? imageUrl(product.image_url, width) : cutoutUrl(product.id, product.image_url)}
        style={StyleSheet.absoluteFill}
        contentFit={photo ? 'cover' : 'contain'}
        contentPosition={photo ? 'top' : 'bottom'}
        transition={180}
        onError={() => setNone(product.image_url)}
        accessible={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({ photo: { borderRadius: radius.m, overflow: 'hidden' } });
