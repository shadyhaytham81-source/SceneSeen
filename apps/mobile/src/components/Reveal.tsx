import type { ReactNode } from "react";
import { type StyleProp, type ViewStyle } from "react-native";
import Animated, { FadeInDown, ReduceMotion } from "react-native-reanimated";
import { motion } from "../theme";
import { easeOut, stagger } from "../lib/motion";

/** Fade-and-rise on mount, 42 ms per item capped at 200 ms. Layout animation on the UI thread; instant with reduced motion. */
export function Reveal({ index = 0, children, style }: { index?: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <Animated.View entering={FadeInDown.delay(stagger(index, motion.stagger, motion.staggerMax)).duration(220).easing(easeOut).reduceMotion(ReduceMotion.System)} style={style}>{children}</Animated.View>;
}
