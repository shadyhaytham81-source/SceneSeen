import { StyleSheet, View } from "react-native";
import type { ReactNode } from "react";
import { Text } from "./Text";
import { space } from "../theme";

/** A titled section: gold kicker (optional), tight title, optional action. The heading is announced as a header. */
export function Section({ title, kicker, sub, action, children }: { title: string; kicker?: string; sub?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <View style={s.wrap}>
      <View style={s.head}>
        <View style={s.titles}>
          {kicker ? <Text variant="kicker">{kicker}</Text> : null}
          <Text variant="title" accessibilityRole="header">{title}</Text>
          {sub ? <Text variant="caption">{sub}</Text> : null}
        </View>
        {action}
      </View>
      {children}
    </View>
  );
}
const s = StyleSheet.create({ wrap: { gap: space[3] }, head: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: space[3], paddingHorizontal: space[4] }, titles: { flexShrink: 1, gap: 2 } });
