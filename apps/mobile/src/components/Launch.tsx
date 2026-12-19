import { useEffect, useMemo, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import { paneState } from "@sceneseen/design-tokens/panes";
import { Panes } from "./Panes";
import { color, motion } from "../theme";
import { easeOut, useReducedMotion } from "../lib/motion";

/**
 * Logo reveal, once per launch: the two panes of the mark slide together (420 ms) over the canvas, then the veil fades (160 ms).
 * It sits above an already mounted app that is interactive at once (pointerEvents none): nothing waits for it.
 */
export function Launch() {
  const { width: W, height: H } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [done, setDone] = useState(false);
  const veil = useSharedValue(1);
  const end = useMemo(() => paneState("mark", { W, H, frame: { x: 0, y: 0, w: W, h: H }, capture: { x: 0, y: 0, d: 0 } }), [W, H]);
  const initial = useMemo(() => ({ gold: { ...end.gold, x: end.gold.x - W * 0.22, opacity: 0 }, light: { ...end.light, x: end.light.x + W * 0.22, opacity: 0 } }), [end, W]);
  useEffect(() => {
    if (reduced) { setDone(true); return; }
    veil.value = withDelay(motion.logo + 40, withTiming(0, { duration: 160, easing: easeOut }, (fin) => { if (fin) runOnJS(setDone)(true); }));
  }, [reduced, veil]);
  const style = useAnimatedStyle(() => ({ opacity: veil.value }));
  if (done) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, s.veil, style]} pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" testID="launch">
      <View style={StyleSheet.absoluteFill}><Panes state="mark" W={W} H={H} frame={{ x: 0, y: 0, w: W, h: H }} capture={{ x: 0, y: 0, d: 0 }} initial={initial} ms={motion.logo} /></View>
    </Animated.View>
  );
}
const s = StyleSheet.create({ veil: { backgroundColor: color.canvas, zIndex: 100 } });
