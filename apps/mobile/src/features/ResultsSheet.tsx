import { useEffect, type ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from "react-native-reanimated";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { Pressy } from "../components/Pressy";
import { Icon } from "../components/Icon";
import { useT } from "../i18n";
import { color, motion, spring } from "../theme";
import { dur, easeOut } from "../lib/motion";

export interface Detents { hidden: number; half: number; full: number }
/** Nearest detent after a release, projecting the finger's velocity 0.18 s ahead (so a flick goes further than a drag). Pure, exported for tests. */
export function settle(y: number, vy: number, d: Detents): "hidden" | "half" | "full" {
  "worklet";
  const p = y + vy * 0.18;
  const cand: ["hidden" | "half" | "full", number][] = [["full", d.full], ["half", d.half], ["hidden", d.hidden]];
  let best = cand[0]!;
  for (const c of cand) if (Math.abs(c[1] - p) < Math.abs(best[1] - p)) best = c;
  return best[0];
}

/**
 * The results sheet: rises on a 300 ms spring (damping 30, minimal overshoot), drag handle, half / full detents with velocity,
 * a plain button for everything the pan does (screen readers, keyboards), and an accessible close.
 * `y` (top edge of the sheet, from the top of the stage) is owned by the caller so the captured picture can follow it on the UI thread.
 */
export function ResultsSheet({ y, detents, open, onClose, reduced, children, label }: { y: SharedValue<number>; detents: Detents; open: boolean; onClose: () => void; reduced: boolean; children: ReactNode; label: string }) {
  const { t } = useT();
  const start = useSharedValue(0);
  const snapped = useSharedValue<"hidden" | "half" | "full">("hidden");
  const go = (to: "hidden" | "half" | "full", vy = 0) => {
    "worklet";
    snapped.value = to;
    const target = detents[to];
    y.value = reduced ? withTiming(target, { duration: 0 }) : withSpring(target, { ...spring.sheet, velocity: vy, overshootClamping: false });
  };
  useEffect(() => {
    snapped.value = open ? "half" : "hidden";
    y.value = reduced ? withTiming(open ? detents.half : detents.hidden, { duration: dur(motion.sheet, true) }) : open ? withSpring(detents.half, spring.sheet) : withTiming(detents.hidden, { duration: 220, easing: easeOut });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, detents.half, detents.hidden, reduced]);

  const pan = usePanGesture({
    activeOffsetY: [-8, 8], failOffsetX: [-24, 24],
    onActivate: () => { "worklet"; start.value = y.value; },
    onUpdate: (e) => { "worklet"; y.value = Math.min(detents.hidden, Math.max(detents.full - 24, start.value + e.translationY)); },
    onDeactivate: (e) => {
      "worklet";
      const to = settle(y.value, e.velocityY, detents);
      go(to, e.velocityY);
      if (to === "hidden") scheduleOnRN(onClose);
    },
  });
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const toggle = () => { const to = snapped.value === "full" ? "half" : "full"; snapped.value = to; y.value = reduced ? withTiming(detents[to], { duration: 0 }) : withSpring(detents[to], spring.sheet); };
  return (
    <Animated.View style={[s.sheet, { height: detents.hidden - detents.full + 24 }, style]} accessibilityViewIsModal={false} accessible={false} testID="results-sheet" pointerEvents={open ? "auto" : "none"}>
      <GestureDetector gesture={pan}>
        <View style={s.top}>
          <Pressy label={t("scan.sheetResize")} hint={label} onPress={toggle} style={s.grabHit}><View style={s.grab} /></Pressy>
          <Pressy label={t("scan.sheetClose")} onPress={onClose} style={s.close}><Icon name="x" size={20} tone={color.muted} /></Pressy>
        </View>
      </GestureDetector>
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: detents.half - detents.full + 48 }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={() => { if (snapped.value === "half") { snapped.value = "full"; y.value = withSpring(detents.full, spring.sheet); } }}>
        {children}
      </ScrollView>
    </Animated.View>
  );
}
const s = StyleSheet.create({
  sheet: { position: "absolute", zIndex: 10, start: 0, end: 0, top: 0, backgroundColor: color.surface, borderTopLeftRadius: 30, borderTopRightRadius: 30, overflow: "hidden", borderTopWidth: 1, borderColor: color.hair },
  top: { alignItems: "center", justifyContent: "center", minHeight: 48 },
  grabHit: { height: 48, width: 120, alignItems: "center", justifyContent: "center" },
  grab: { width: 48, height: 5, borderRadius: 4, backgroundColor: "rgba(255,255,255,.22)" },
  close: { position: "absolute", end: 8, top: 2, alignItems: "center", justifyContent: "center" },
  content: { paddingHorizontal: 20, paddingTop: 4 },
});
