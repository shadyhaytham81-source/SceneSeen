import { Feather } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import { color } from "../theme";

export type IconName = ComponentProps<typeof Feather>["name"];
/** Decorative by default: put the accessible name on the control that holds it. */
export function Icon({ name, size = 22, tone = color.text }: { name: IconName; size?: number; tone?: string }) {
  return <Feather name={name} size={size} color={tone} accessible={false} importantForAccessibility="no" />;
}
