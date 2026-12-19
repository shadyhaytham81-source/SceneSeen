import { StyleSheet, View } from "react-native";
import { Text } from "./Text";
import { Icon } from "./Icon";
import { useT } from "../i18n";
import { color, radius, space } from "../theme";

/** Gold solid pill with a check: only ever rendered from an `exact` record. */
export function ExactPill() {
  const { t } = useT();
  return (
    <View style={[s.pill, s.exact]} accessible accessibilityLabel={t("label.exact")}>
      <Icon name="check" size={14} tone={color.goldInk} />
      <Text variant="label" tone={color.goldInk} style={s.t}>{t("label.exactMatch")}</Text>
    </View>
  );
}
/** Small outlined "Demo": the catalogue is demonstration data, so its confirmations are not real endorsements. */
export function DemoPill() {
  const { t } = useT();
  return (
    <View style={s.demo} accessible accessibilityLabel={t("demo.pill")}>
      <Text variant="label" style={s.demoT}>{t("demo.pill")}</Text>
    </View>
  );
}
/** Teal text pill: Similar. Nothing else is teal. */
export function SimilarPill({ text }: { text?: string }) {
  const { t } = useT();
  return (
    <View style={[s.pill, s.similar]} accessible accessibilityLabel={text ?? t("label.similar")}>
      <Text variant="label" tone={color.teal} style={s.t}>{text ?? t("label.similar")}</Text>
    </View>
  );
}
const s = StyleSheet.create({
  pill: { flexDirection: "row", alignItems: "center", gap: space[1], alignSelf: "flex-start", paddingHorizontal: space[3], paddingVertical: 4, borderRadius: radius.pill },
  exact: { backgroundColor: color.gold },
  demo: { alignSelf: "flex-start", paddingHorizontal: space[2], paddingVertical: 2, borderRadius: radius.pill, borderWidth: 1, borderColor: color.muted },
  demoT: { fontSize: 11, lineHeight: 14 },
  similar: { backgroundColor: color.tealDeep, borderWidth: 1, borderColor: "rgba(146,201,197,.4)" },
  t: { fontSize: 13, lineHeight: 18 },
});
