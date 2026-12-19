import { Text as RNText, type TextProps } from "react-native";
import { textStyle, type Variant } from "../theme";
import { usePrefs } from "../lib/prefs";

export interface Props extends TextProps { variant?: Variant; tone?: string }
/** All copy goes through here: the family follows the language (Inter / IBM Plex Sans Arabic), Arabic gets no tracking. */
export function Text({ variant = "body", tone, style, ...p }: Props) {
  const { locale } = usePrefs();
  return <RNText maxFontSizeMultiplier={1.6} {...p} style={[textStyle(variant, locale), tone ? { color: tone } : null, style]} />;
}
