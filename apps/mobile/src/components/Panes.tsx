import { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { cancelAnimation, interpolateColor, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming, type SharedValue } from "react-native-reanimated";
import { paneState, type PaneState, type Panes as PaneRects, type Rect } from "@sceneseen/design-tokens/panes";
import { color } from "../theme";
import { easeOut, easeInOut } from "../lib/motion";

export interface PanesProps {
  state: PaneState;
  W: number; H: number;
  frame: { x: number; y: number; w: number; h: number };
  capture: { x: number; y: number; d: number };
  /** Detection box (fractions of the frame) for state "found". */
  box?: readonly [number, number, number, number];
  /** Rects the panes start from (launch). Default: the first state, instantly. */
  initial?: PaneRects;
  /** Duration of the move into `state`, ms. */
  ms?: number;
  reduced?: boolean;
  /** Sweep period (one way) while searching. */
  sweepMs?: number;
}
interface RectSV { x: SharedValue<number>; y: SharedValue<number>; w: SharedValue<number>; h: SharedValue<number>; r: SharedValue<number>; o: SharedValue<number>; fill: SharedValue<number> }
const useRect = (r: Rect): RectSV => ({ x: useSharedValue(r.x), y: useSharedValue(r.y), w: useSharedValue(r.w), h: useSharedValue(r.h), r: useSharedValue(r.r), o: useSharedValue(r.opacity), fill: useSharedValue(r.filled ? 1 : 0) });

/**
 * The two panes (brand mark, viewfinder, shutter, searching, found, unknown) as two Animated.Views. All motion is
 * transform/opacity/size on the UI thread; JS only sets targets, so re-rendering never runs per frame. Retargeting is interruptible.
 * The sweep exists only while state === "searching" (the request is really running).
 */
export function Panes({ state, W, H, frame, capture, box, initial, ms = 190, reduced = false, sweepMs = 900 }: PanesProps) {
  const target = (st: PaneState) => paneState(st, { W, H, frame, capture, box });
  const first = useRef(initial ?? target(state)).current;
  const gold = useRect(first.gold), light = useRect(first.light);
  const sweep = useSharedValue(0), amp = useSharedValue(0);
  const key = `${state}|${W}|${H}|${frame.x},${frame.y},${frame.w},${frame.h}|${capture.x},${capture.y},${capture.d}|${box?.join(",") ?? ""}`;

  useEffect(() => {
    const t = target(state), d = reduced ? 0 : ms, cfg = { duration: d, easing: easeOut };
    for (const [sv, r] of [[gold, t.gold], [light, t.light]] as const) {
      sv.x.value = withTiming(r.x, cfg); sv.y.value = withTiming(r.y, cfg); sv.w.value = withTiming(r.w, cfg); sv.h.value = withTiming(r.h, cfg);
      sv.r.value = withTiming(r.r, cfg); sv.o.value = withTiming(r.opacity, cfg); sv.fill.value = withTiming(r.filled ? 1 : 0, cfg);
    }
    if (state === "searching" && !reduced) {
      amp.value = withTiming(frame.w - t.gold.w, cfg);
      sweep.value = 0;
      sweep.value = withRepeat(withSequence(withTiming(1, { duration: sweepMs, easing: easeInOut }), withTiming(0, { duration: sweepMs, easing: easeInOut })), -1);
    } else { cancelAnimation(sweep); amp.value = withTiming(0, { duration: d, easing: easeOut }); sweep.value = withTiming(0, { duration: d }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reduced]);

  const goldStyle = useAnimatedStyle(() => ({
    left: gold.x.value + sweep.value * amp.value, top: gold.y.value, width: gold.w.value, height: gold.h.value, borderRadius: gold.r.value, opacity: gold.o.value,
    backgroundColor: interpolateColor(gold.fill.value, [0, 1], ["rgba(242,181,68,0)", color.gold]), borderWidth: 3 * (1 - gold.fill.value), borderColor: color.gold,
  }));
  const lightStyle = useAnimatedStyle(() => ({
    left: light.x.value, top: light.y.value, width: light.w.value, height: light.h.value, borderRadius: light.r.value, opacity: light.o.value,
    backgroundColor: interpolateColor(light.fill.value, [0, 1], ["rgba(243,239,232,0)", color.text]),
  }));
  const cornerStyle = useAnimatedStyle(() => ({ opacity: 1 - light.fill.value }));
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" testID={`panes-${state}`}>
      <Animated.View style={[s.abs, lightStyle]}>
        <Animated.View style={[StyleSheet.absoluteFill, cornerStyle]}>
          <Corner pos="tl" /><Corner pos="tr" /><Corner pos="bl" /><Corner pos="br" />
        </Animated.View>
      </Animated.View>
      <Animated.View style={[s.abs, goldStyle]} />
    </View>
  );
}
/** One of the four quiet white framing corners (the outline of the light pane). */
function Corner({ pos }: { pos: "tl" | "tr" | "bl" | "br" }) {
  const t = pos[0] === "t", l = pos[1] === "l";
  return <View style={[s.corner, t ? { top: 0, borderTopWidth: 2.5 } : { bottom: 0, borderBottomWidth: 2.5 }, l ? { left: 0, borderLeftWidth: 2.5 } : { right: 0, borderRightWidth: 2.5 },
    { borderTopLeftRadius: t && l ? 14 : 0, borderTopRightRadius: t && !l ? 14 : 0, borderBottomLeftRadius: !t && l ? 14 : 0, borderBottomRightRadius: !t && !l ? 14 : 0 }]} />;
}
const s = StyleSheet.create({ abs: { position: "absolute" }, corner: { position: "absolute", width: 34, height: 34, borderColor: color.text } });
