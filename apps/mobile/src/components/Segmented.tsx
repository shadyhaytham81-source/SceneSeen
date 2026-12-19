import { StyleSheet, View } from "react-native";
import { Pressy } from "./Pressy";
import { Text } from "./Text";
import { color, radius, space } from "../theme";

export interface SegmentedOption<K extends string> { key: K; label: string }
/** The film's scope control: one raised track, the selected segment solid gold. */
export function Segmented<K extends string>({ options, value, onChange, label }: { options: SegmentedOption<K>[]; value: K; onChange: (k: K) => void; label: string }) {
  return (
    <View style={s.track} accessibilityRole="tablist" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressy key={o.key} label={o.label} role="tab" selected={on} onPress={() => onChange(o.key)} style={[s.seg, on && s.on]}>
            <Text variant="label" tone={on ? color.goldInk : color.text} style={s.t} numberOfLines={2}>{o.label}</Text>
          </Pressy>
        );
      })}
    </View>
  );
}
const s = StyleSheet.create({
  track: { flexDirection: "row", backgroundColor: color.raised, borderRadius: radius.pill, padding: 3 },
  seg: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: space[1] },
  on: { backgroundColor: color.gold },
  t: { textAlign: "center", fontSize: 14 },
});
