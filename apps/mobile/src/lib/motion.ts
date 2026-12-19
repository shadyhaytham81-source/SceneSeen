import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { Easing } from "react-native-reanimated";
import { ease } from "@sceneseen/design-tokens";

/** True when the user asked the system for less motion. Animations then jump to their end state. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => alive && setReduced(v)).catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => { alive = false; sub.remove(); };
  }, []);
  return reduced;
}
export const easeOut = Easing.bezier(ease.out[0], ease.out[1], ease.out[2], ease.out[3]);
export const easeInOut = Easing.bezier(ease.inOut[0], ease.inOut[1], ease.inOut[2], ease.inOut[3]);
/** Duration after the reduced-motion preference: 0 means "jump". */
export const dur = (ms: number, reduced: boolean) => (reduced ? 0 : ms);
/** Stagger delay: 42 ms per item, capped at 200 ms. */
export const stagger = (i: number, ms = 42, max = 200) => Math.min(i * ms, max);
