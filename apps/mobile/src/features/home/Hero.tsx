import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import Animated, { FadeIn, ReduceMotion } from "react-native-reanimated";
import { objectLabel } from "@sceneseen/api-client";
import { coverBox, paneState } from "@sceneseen/design-tokens/panes";
import { Panes } from "../../components/Panes";
import { Text } from "../../components/Text";
import { mediaUrl } from "../../config";
import { useNatural } from "../../lib/natural";
import { hotspotRect, type Hotspot } from "../../lib/browse";
import { useReducedMotion } from "../../lib/motion";
import { useT } from "../../i18n";
import { color, motion } from "../../theme";

let played = false;

/**
 * The home picture: the featured show's real frame, uncropped (16:9), and the real gold box + object tag from `spots[]` travelling in once per launch:
 * the viewfinder outline closes onto the object (the same Panes as the scanner). Later visits show it at rest.
 */
export function Hero({ uri, width, hotspot, title }: { uri: string | null; width: number; hotspot: Hotspot | null; title: string }) {
  const { t, locale } = useT();
  const reduced = useReducedMotion();
  const h = Math.round((width * 9) / 16);
  const first = useMemo(() => !played, []);
  if (first) played = true;
  const frame = { x: 0, y: 0, w: width, h };
  const cap = { x: width / 2, y: h / 2, d: 8 };
  const initial = useMemo(() => paneState("viewfinder", { W: width, H: h, frame, capture: cap }), [width, h]); // eslint-disable-line react-hooks/exhaustive-deps
  const src = mediaUrl(uri);
  const [natural, onLoad] = useNatural(src);
  const hb = hotspot ? coverBox(hotspot.box, natural, width, h) : null;
  const r = hb ? hotspotRect(hb, width, h, 0) : null;
  return (
    <View style={{ width, height: h, backgroundColor: color.raised, direction: "ltr" }} testID="home-hero">
      {src ? <Image source={{ uri: src }} style={StyleSheet.absoluteFill} contentFit="cover" onLoad={onLoad} cachePolicy="memory-disk" accessible accessibilityLabel={t("a11y.frameFor", { title })} /> : null}
      {hotspot && hb ? (
        <>
          <Panes state="found" W={width} H={h} frame={frame} capture={cap} box={hb} initial={first ? initial : undefined} ms={motion.logo} reduced={reduced} />
          {r ? (
            <Animated.View pointerEvents="none" entering={FadeIn.delay(first ? motion.logo - 60 : 0).duration(first ? 160 : 0).reduceMotion(ReduceMotion.System)}
              style={[s.tag, { left: r.left - 2, top: r.top < 34 ? r.top + r.height + 4 : r.top - 30 }]}>
              <Text variant="label" tone={color.goldInk} numberOfLines={1}>{objectLabel(hotspot.label, locale)}</Text>
            </Animated.View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
const s = StyleSheet.create({ tag: { position: "absolute", backgroundColor: color.gold, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, maxWidth: 240 } });
