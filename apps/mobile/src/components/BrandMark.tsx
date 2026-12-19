import { StyleSheet, View } from "react-native";
import { color, mark } from "../theme";
import { Text } from "./Text";

/** Rects of the mark in a box of `width`: two rounded panes, 34 : 8 : 58, height 74/118, corner 14/118. Exported for tests. */
export function markGeometry(width: number) {
  const k = width / mark.width;
  return { height: mark.height * k, r: mark.r * k, gold: { left: mark.gold.x * k, width: mark.gold.w * k }, pane: { left: mark.pane.x * k, width: mark.pane.w * k } };
}
/** The logo, drawn with plain views from the tokens. Never mirrored (direction is pinned), never recoloured. Decorative: name it where it is used. */
export function BrandMark({ width = 40, light = color.text }: { width?: number; light?: string }) {
  const g = markGeometry(width);
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width, height: g.height, direction: "ltr" }} testID="brand-mark">
      <View style={[s.pane, { left: g.gold.left, width: g.gold.width, height: g.height, borderRadius: g.r, backgroundColor: color.gold }]} />
      <View style={[s.pane, { left: g.pane.left, width: g.pane.width, height: g.height, borderRadius: g.r, backgroundColor: light }]} />
    </View>
  );
}
/** Mark + spaced wordmark (Inter 700, uppercase, .28em), as in the film's app bar. The wordmark is a name, so it stays Latin in Arabic. */
export function Wordmark({ size = 15 }: { size?: number }) {
  return (
    <View style={s.row} accessible accessibilityRole="header" accessibilityLabel="SceneSeen">
      <BrandMark width={Math.round(size * 1.7)} />
      <Text variant="label" style={{ fontFamily: "Inter_700Bold", fontSize: size, lineHeight: size * 1.3, letterSpacing: size * 0.28, color: color.text, writingDirection: "ltr" }}>SCENESEEN</Text>
    </View>
  );
}
const s = StyleSheet.create({ pane: { position: "absolute", top: 0 }, row: { flexDirection: "row", alignItems: "center", gap: 10, direction: "ltr" } });
