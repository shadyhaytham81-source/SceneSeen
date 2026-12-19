import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import { focusRing, MIN_TARGET } from "../theme";
import { tap } from "../lib/haptics";

export interface PressyProps extends Omit<PressableProps, "style" | "children"> {
  children: ReactNode; style?: StyleProp<ViewStyle>; haptic?: boolean; label: string; role?: "button" | "link" | "tab" | "radio" | "switch" | "checkbox";
  selected?: boolean; busy?: boolean; hint?: string;
}
/** Pressable with a 44pt/48dp minimum target, a visible gold focus ring with a dark gap, and a selection tick. */
export function Pressy({ children, style, haptic = true, label, role = "button", selected, busy, disabled, onPress, onFocus, onBlur, hitSlop = 4, hint, ...p }: PressyProps) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      {...p}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!disabled, selected, busy, checked: role === "switch" || role === "checkbox" || role === "radio" ? !!selected : undefined }}
      {...(role === "switch" || role === "checkbox" || role === "radio" ? { "aria-checked": !!selected } : null)}
      disabled={disabled || busy}
      hitSlop={hitSlop}
      onFocus={(e) => { setFocused(true); onFocus?.(e); }}
      onBlur={(e) => { setFocused(false); onBlur?.(e); }}
      onPress={(e) => { if (haptic) tap(); onPress?.(e); }}
      style={({ pressed }) => ({ minHeight: MIN_TARGET, minWidth: MIN_TARGET, opacity: disabled ? 0.45 : pressed ? 0.78 : 1, ...StyleSheet.flatten(style), ...(focused ? focusRing : null) })}
    >
      {children}
    </Pressable>
  );
}
