import { useState } from "react";
import { FlatList, StyleSheet, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
import { mediaUrl } from "../config";
import { color, radius, space } from "../theme";
import { useT } from "../i18n";

/** Product pictures on a mat that takes the picture's own aspect (no dark bands), at most 46% of the screen high. Swipe for more. */
export function ProductMat({ images, title, onIndex }: { images: string[]; title: string; onIndex?: (i: number) => void }) {
  const { t } = useT();
  const { width, height } = useWindowDimensions();
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const maxH = Math.round(height * 0.46), avail = width - space[4] * 2;
  const fit = (u: string) => { const a = ratios[u] ?? 4 / 5; const w = Math.min(avail, maxH * a); return { w, h: w / a }; };
  const boxH = Math.max(...images.map((u) => fit(u).h), 120);
  return (
    <FlatList data={images} horizontal pagingEnabled showsHorizontalScrollIndicator={false} keyExtractor={(u, i) => `${i}${u}`} style={{ height: boxH }}
      onMomentumScrollEnd={(e) => onIndex?.(Math.round(Math.abs(e.nativeEvent.contentOffset.x) / width))}
      renderItem={({ item, index }) => {
        const { w, h } = fit(item), src = mediaUrl(item);
        return (
          <View style={{ width, height: boxH, alignItems: "center", justifyContent: "center" }} accessible accessibilityRole="image" accessibilityLabel={t("product.gallery", { n: index + 1, total: images.length })}>
            <View style={[s.mat, { width: w, height: h }]}>
              {src ? <Image source={{ uri: src }} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel="" onLoad={(e) => { const { width: iw, height: ih } = e.source; if (iw && ih) setRatios((r) => (r[item] ? r : { ...r, [item]: iw / ih })); }} /> : null}
            </View>
          </View>
        );
      }} />
  );
}
const s = StyleSheet.create({ mat: { backgroundColor: color.raised, borderRadius: radius.frame, overflow: "hidden" } });
