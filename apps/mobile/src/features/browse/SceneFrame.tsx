import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";
import Animated, { Extrapolation, interpolate, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { objectLabel } from "@sceneseen/api-client";
import { Text } from "../../components/Text";
import { Pressy } from "../../components/Pressy";
import { mediaUrl } from "../../config";
import { coverBox } from "@sceneseen/design-tokens/panes";
import { useNatural } from "../../lib/natural";
import { hotspotRect, type SceneFrameData } from "../../lib/browse";
import { useT } from "../../i18n";
import { color } from "../../theme";

/**
 * The scene's real frame with tappable hotspots (gold detection boxes from SceneObject.spots). It stays on screen while the page scrolls:
 * the container shrinks (UI thread) around a full-size, centred picture, so boxes always sit on the objects. Hotspots fade out and stop
 * taking touches as it collapses.
 */
export function SceneFrame({ data, fallbackUrl, width, maxH, minH, scrollY, selected, onSelect, timecode, title }: {
  data: SceneFrameData | null; fallbackUrl: string | null; width: number; maxH: number; minH: number; scrollY: SharedValue<number>;
  selected: string | null; onSelect: (id: string) => void; timecode?: string; title: string;
}) {
  const { t, locale } = useT();
  const box = useAnimatedStyle(() => ({ height: interpolate(scrollY.value, [0, maxH - minH], [maxH, minH], Extrapolation.CLAMP) }));
  const inner = useAnimatedStyle(() => ({ transform: [{ translateY: -interpolate(scrollY.value, [0, maxH - minH], [0, (maxH - minH) / 2], Extrapolation.CLAMP) }] }));
  const spots = useAnimatedStyle(() => ({ opacity: interpolate(scrollY.value, [0, (maxH - minH) * 0.5], [1, 0], Extrapolation.CLAMP) }));
  const src = mediaUrl(data?.frameUrl ?? fallbackUrl);
  const [natural, onLoad] = useNatural(src);
  return (
    <Animated.View style={[s.box, { width }, box]}>
      <Animated.View style={[{ width, height: maxH }, inner]}>
        {src ? <Image source={{ uri: src }} style={StyleSheet.absoluteFill} contentFit="cover" onLoad={onLoad} cachePolicy="memory-disk" recyclingKey={src} accessible accessibilityLabel={t("a11y.frameFor", { title })} /> : null}
        {data ? (
          <Animated.View style={[StyleSheet.absoluteFill, spots]} accessibilityLabel={t("browse.frame", { n: data.hotspots.length })}>
            {data.hotspots.map((h) => {
              const b = coverBox(h.box, natural, width, maxH);
              if (!b) return null;
              const r = hotspotRect(b, width, maxH);
              const on = h.id === selected;
              return (
                <Pressy key={h.id} label={t("browse.hotspot", { label: objectLabel(h.label, locale) })} role="button" selected={on} onPress={() => onSelect(h.id)} haptic={!on}
                  style={[s.spot, { left: r.left, top: r.top, width: r.width, height: r.height }, on ? s.on : s.off]}>
                  {on ? <View style={[s.tag, r.top < 34 ? { top: undefined, bottom: -30 } : null]}><Text variant="label" tone={color.goldInk} numberOfLines={1} style={s.tagText}>{objectLabel(h.label, locale)}</Text></View> : null}
                </Pressy>
              );
            })}
          </Animated.View>
        ) : null}
        {timecode ? <View style={s.slug} pointerEvents="none"><Text variant="time" style={s.slugText}>{timecode}</Text></View> : null}
      </Animated.View>
    </Animated.View>
  );
}
const s = StyleSheet.create({
  box: { position: "absolute", top: 0, start: 0, overflow: "hidden", backgroundColor: color.raised, zIndex: 3 },
  spot: { position: "absolute", minHeight: 0, minWidth: 0, borderRadius: 14, borderWidth: 2 },
  off: { borderColor: "rgba(243,239,232,.8)" },
  on: { borderColor: color.gold, borderWidth: 3 },
  tag: { position: "absolute", start: -3, top: -30, backgroundColor: color.gold, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, maxWidth: 220 },
  tagText: { fontWeight: "700" },
  slug: { position: "absolute", start: 8, bottom: 8, backgroundColor: "rgba(9,9,9,.78)", paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, direction: "ltr" },
  slugText: { fontSize: 11, lineHeight: 14 },
});
