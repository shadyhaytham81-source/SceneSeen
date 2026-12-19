import { useRef } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { boxFrom, boxToRect, pointToImage, type Box4, type PxRect } from "../../lib/photoBox";
import { nudgeBox, type Nudge } from "../../lib/region";
import { useT } from "../../i18n";
import { color } from "../../theme";

const ACTIONS: Nudge[] = ["larger", "smaller", "left", "right", "up", "down"];

/**
 * "Select an area": drag a rectangle on the photo. `size` is the container, `image` where the photo sits in it (contain). The box is kept as fractions
 * of the photo, so it survives any layout change and is what the crop uses. Assistive technology cannot drag, so the box also answers the standard
 * accessibility actions (larger, smaller, move) and a screen reader starts with a centred box.
 */
export function RegionPicker({ size, image, box, onBox, disabled }: { size: { w: number; h: number }; image: PxRect; box: Box4 | null; onBox: (b: Box4 | null) => void; disabled?: boolean }) {
  const { t } = useT();
  const from = useRef<[number, number] | null>(null);
  const pan = usePanGesture({
    runOnJS: true, minDistance: 3, enabled: !disabled,
    onBegin: (e) => { from.current = pointToImage(e.x, e.y, image); },
    onUpdate: (e) => { if (from.current) onBox(boxFrom(from.current, pointToImage(e.x, e.y, image))); },
    onFinalize: () => { from.current = null; },
  });
  const r = box ? boxToRect(box, image, size.w, size.h) : null;
  return (
    <GestureDetector gesture={pan}>
      <View style={[StyleSheet.absoluteFill, s.touch]} testID="region-canvas" accessible accessibilityLabel={t("region.canvas")} accessibilityHint={t("region.hint")}
        accessibilityActions={box ? undefined : [{ name: "activate", label: t("region.select") }]} onAccessibilityAction={() => { if (!box) onBox([0.33, 0.33, 0.67, 0.67]); }}>
        {r ? (
          <View pointerEvents="none" testID="region-box" style={[s.box, { left: r.x, top: r.y, width: r.w, height: r.h }]} />
        ) : null}
        {r && box ? (
          <View accessible accessibilityRole="adjustable" accessibilityLabel={t("region.box")} style={[s.a11y, { left: r.x, top: r.y, width: r.w, height: r.h }]} pointerEvents="none"
            accessibilityActions={ACTIONS.map((name) => ({ name, label: t(`region.${name}` as const) }))}
            onAccessibilityAction={(e) => { const a = e.nativeEvent.actionName as Nudge; if (ACTIONS.includes(a)) onBox(nudgeBox(box, a)); }} />
        ) : null}
      </View>
    </GestureDetector>
  );
}
const s = StyleSheet.create({
  touch: { zIndex: 6, overflow: "hidden" },
  box: { position: "absolute", borderWidth: 2, borderColor: color.gold, borderRadius: 6, backgroundColor: "rgba(230,184,76,.14)", boxShadow: "0 0 0 4000px rgba(0,0,0,.5)" },
  a11y: { position: "absolute" },
});
