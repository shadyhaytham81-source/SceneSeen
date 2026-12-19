import { StyleSheet } from "react-native";
import { Pressy } from "./Pressy";
import { Text } from "./Text";
import { color, radius, space } from "../theme";

/** A filter. Selected = gold (the one active choice), otherwise a hairline outline. */
export function Chip({ label, selected, onPress, role = "radio" }: { label: string; selected?: boolean; onPress: () => void; role?: "radio" | "tab" | "button" }) {
  return (
    <Pressy label={label} role={role} selected={selected} onPress={onPress} style={[s.chip, selected ? s.on : s.off]}>
      <Text variant="label" tone={selected ? color.goldInk : color.text} style={s.t}>{label}</Text>
    </Pressy>
  );
}
const s = StyleSheet.create({
  chip: { paddingHorizontal: space[4], justifyContent: "center", borderRadius: radius.pill, borderWidth: 1 },
  on: { backgroundColor: color.gold, borderColor: color.gold },
  off: { backgroundColor: "transparent", borderColor: color.hair },
  t: { fontSize: 14 },
});
