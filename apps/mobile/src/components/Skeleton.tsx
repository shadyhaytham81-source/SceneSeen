import { View, type DimensionValue, type StyleProp, type ViewStyle } from "react-native";
import { color, radius } from "../theme";

/** Placeholder block. Static on purpose (no looping decoration); the list announces "Loading". Hidden from screen readers. */
export function Skeleton({ width = "100%", height = 16, style }: { width?: DimensionValue; height?: DimensionValue; style?: StyleProp<ViewStyle> }) {
  return <View accessible={false} importantForAccessibility="no-hide-descendants" style={[{ width, height, backgroundColor: color.raised, borderRadius: radius.frame }, style]} />;
}
