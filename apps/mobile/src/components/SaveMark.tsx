import { useEffect } from "react";
import { StyleSheet } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from "react-native-reanimated";
import { Icon } from "./Icon";
import { color, motion } from "../theme";
import { useReducedMotion } from "../lib/motion";

/** Corner bookmark that appears only when saved. A 150 ms pop on change, UI thread; not animated for reduced motion. */
export function SaveMark({ saved }: { saved: boolean }) {
  const v = useSharedValue(saved ? 1 : 0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) { v.value = saved ? 1 : 0; return; }
    v.value = saved ? withSequence(withTiming(1.25, { duration: motion.save / 2 }), withTiming(1, { duration: motion.save / 2 })) : withTiming(0, { duration: motion.save / 2 });
  }, [saved, reduced, v]);
  const st = useAnimatedStyle(() => ({ opacity: Math.min(1, v.value), transform: [{ scale: v.value || 0.01 }] }));
  return <Animated.View pointerEvents="none" style={[s.pin, st]}><Icon name="bookmark" size={16} tone={color.goldInk} /></Animated.View>;
}
const s = StyleSheet.create({ pin: { position: "absolute", top: 8, end: 8, width: 28, height: 28, borderRadius: 14, backgroundColor: color.gold, alignItems: "center", justifyContent: "center" } });
