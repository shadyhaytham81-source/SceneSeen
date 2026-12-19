import type { ReactNode } from "react";
import { RefreshControl, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color, space } from "../theme";

export interface ScreenProps { children: ReactNode; onRefresh?: () => Promise<unknown> | void; refreshing?: boolean; top?: boolean; gap?: number; style?: StyleProp<ViewStyle>; padded?: boolean }
/** Canvas ground, safe-area aware, optional pull to refresh. `top` adds the status-bar inset on screens without a header. */
export function Screen({ children, onRefresh, refreshing = false, top = false, gap = space[5], style, padded = false }: ScreenProps) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={s.root}
      contentContainerStyle={[{ paddingTop: top ? insets.top + space[3] : space[3], paddingBottom: insets.bottom + space[6], gap }, padded && s.padded, style]}
      keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="never"
      refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={color.gold} colors={[color.gold]} progressBackgroundColor={color.raised} /> : undefined}
    >
      {children}
    </ScrollView>
  );
}
export const Pad = ({ children, gap = space[3] }: { children: ReactNode; gap?: number }) => <View style={{ paddingHorizontal: space[4], gap }}>{children}</View>;
const s = StyleSheet.create({ root: { flex: 1, backgroundColor: color.canvas }, padded: { paddingHorizontal: space[4] } });
