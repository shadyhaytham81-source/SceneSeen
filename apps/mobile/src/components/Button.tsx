import { ActivityIndicator, StyleSheet } from "react-native";
import { Pressy, type PressyProps } from "./Pressy";
import { Text } from "./Text";
import { Icon, type IconName } from "./Icon";
import { color, radius, space } from "../theme";

type Kind = "primary" | "secondary" | "ghost" | "danger";
export interface ButtonProps extends Omit<PressyProps, "children" | "label"> { title: string; kind?: Kind; icon?: IconName; label?: string }
/** One gold button per view. Secondary = hairline outline (the film's ghost), ghost = text only. */
export function Button({ title, kind = "primary", icon, busy, label, style, ...p }: ButtonProps) {
  const fg = kind === "primary" ? color.goldInk : kind === "danger" ? color.stop : color.text;
  return (
    <Pressy {...p} busy={busy} label={label ?? title} style={[s.base, kinds[kind], style]}>
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={20} tone={fg} /> : null}
      <Text variant="bodyStrong" tone={fg} style={s.text}>{title}</Text>
    </Pressy>
  );
}
const s = StyleSheet.create({
  base: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space[2], paddingHorizontal: space[5], paddingVertical: space[2], borderRadius: radius.pill },
  text: { flexShrink: 1, textAlign: "center" },
});
const kinds = StyleSheet.create({
  primary: { backgroundColor: color.gold },
  secondary: { borderWidth: 1, borderColor: "rgba(255,255,255,.25)", backgroundColor: "transparent" },
  ghost: { backgroundColor: "transparent" },
  danger: { borderWidth: 1, borderColor: color.stop, backgroundColor: "transparent" },
});
