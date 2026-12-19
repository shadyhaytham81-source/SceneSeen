import { Image } from "expo-image";
import { StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from "react-native";
import { Text } from "./Text";
import { color, radius, ratio, space } from "../theme";
import { mediaUrl } from "../config";
import { useT } from "../i18n";

export interface FrameProps { uri: string | null | undefined; title: string; aspect?: number; timecode?: string; style?: StyleProp<ViewStyle>; width?: DimensionValue; fit?: "cover" | "contain"; decorative?: boolean; round?: number; bg?: string; /** Which part to keep when the picture is cropped: faces are near the top. */ focus?: "top" | "center" }
/** Every picture is a frame: radius 14, optional timecode slug on a scrim, cached by expo-image. No card chrome around it. */
export function Frame({ uri, title, aspect = ratio.frame, timecode, style, width = "100%", fit = "cover", decorative, round = radius.frame, bg = color.raised, focus = "top" }: FrameProps) {
  const { t } = useT();
  const src = mediaUrl(uri);
  return (
    <View style={[{ aspectRatio: aspect, width, backgroundColor: bg, borderRadius: round, overflow: "hidden" }, style]}>
      {src ? (
        <Image source={{ uri: src }} style={StyleSheet.absoluteFill} contentFit={fit} contentPosition={focus === "top" ? { left: "50%", top: 0 } : "center"} transition={160} cachePolicy="memory-disk" recyclingKey={src}
          accessible={!decorative} accessibilityLabel={decorative ? "" : t("a11y.frameFor", { title })} />
      ) : null}
      {timecode ? <View style={s.slug}><Text variant="time" style={s.slugText}>{timecode}</Text></View> : null}
    </View>
  );
}
const s = StyleSheet.create({
  slug: { position: "absolute", end: space[1], bottom: space[1], backgroundColor: "rgba(9,9,9,.78)", paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, direction: "ltr" },
  slugText: { fontSize: 11, lineHeight: 14 },
});
