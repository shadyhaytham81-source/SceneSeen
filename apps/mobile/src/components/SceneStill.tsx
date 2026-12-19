import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";
import { objectLabel } from "@sceneseen/api-client";
import { Text } from "./Text";
import { mediaUrl } from "../config";
import { coverBox } from "@sceneseen/design-tokens/panes";
import { useNatural } from "../lib/natural";
import { hotspotRect, type Hotspot } from "../lib/browse";
import { useT } from "../i18n";
import { color } from "../theme";

/** A real scene frame (16:9, never cropped) with the objects that were observed in it outlined in gold. Picture only: wrap it in the control that opens the scene. */
export function SceneStill({ uri, width, hotspots, tagFor, title }: { uri: string | null; width: number; hotspots: Hotspot[]; tagFor?: string; title: string }) {
  const { t, locale } = useT();
  const h = Math.round((width * 9) / 16), src = mediaUrl(uri);
  const [natural, onLoad] = useNatural(src);
  return (
    <View style={[s.box, { width, height: h }]} accessible accessibilityRole="image" accessibilityLabel={t("a11y.frameFor", { title })}>
      {src ? <Image source={{ uri: src }} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel="" onLoad={onLoad} cachePolicy="memory-disk" recyclingKey={src} /> : null}
      {hotspots.map((sp) => {
        const b = coverBox(sp.box, natural, width, h);
        if (!b) return null;
        const r = hotspotRect(b, width, h, 0);
        return (
          <View key={sp.id} pointerEvents="none" style={[s.spot, { left: r.left, top: r.top, width: r.width, height: r.height }]}>
            {tagFor === sp.id ? <View style={[s.tag, r.top < 34 ? { top: undefined, bottom: -30 } : null]}><Text variant="label" tone={color.goldInk} numberOfLines={1}>{objectLabel(sp.label, locale)}</Text></View> : null}
          </View>
        );
      })}
    </View>
  );
}
const s = StyleSheet.create({
  box: { backgroundColor: color.raised, overflow: "hidden", direction: "ltr" },
  spot: { position: "absolute", borderRadius: 12, borderWidth: 2, borderColor: color.gold },
  tag: { position: "absolute", left: -2, top: -30, backgroundColor: color.gold, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, maxWidth: 220 },
});
