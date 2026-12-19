import { useState } from "react";
import { StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { Text } from "./Text";
import { usePrefs } from "../lib/prefs";
import { color, fontFor, MIN_TARGET, radius, space } from "../theme";

export interface TextFieldProps extends TextInputProps { label: string; error?: string | null; hint?: string }
export function TextField({ label, error, hint, style, onFocus, onBlur, ...p }: TextFieldProps) {
  const [focused, setFocused] = useState(false);
  const { locale } = usePrefs();
  return (
    <View style={s.wrap}>
      <Text variant="label" nativeID={`${label}-l`}>{label}</Text>
      <TextInput accessibilityLabel={label} accessibilityHint={hint} placeholderTextColor={color.muted}
        onFocus={(e) => { setFocused(true); onFocus?.(e); }} onBlur={(e) => { setFocused(false); onBlur?.(e); }}
        style={[s.input, { fontFamily: fontFor(locale, 400) }, focused && { borderColor: color.gold, borderWidth: 2 }, error ? { borderColor: color.stop } : null, p.multiline ? s.multi : null, style]} {...p} />
      {error ? <Text variant="caption" tone={color.stop} accessibilityLiveRegion="polite">{error}</Text> : hint ? <Text variant="caption">{hint}</Text> : null}
    </View>
  );
}
const s = StyleSheet.create({
  wrap: { gap: space[1] },
  input: { minHeight: MIN_TARGET + 4, borderWidth: 1, borderColor: color.hair, backgroundColor: color.surface, borderRadius: radius.card, paddingHorizontal: space[3], color: color.text, fontSize: 16, textAlign: "auto" },
  multi: { minHeight: 120, paddingTop: space[3], textAlignVertical: "top" },
});
