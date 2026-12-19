import { Tabs } from "expo-router";
import { Platform, StyleSheet, View } from "react-native";
import type { GestureResponderEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, type IconName } from "../../src/components/Icon";
import { Text } from "../../src/components/Text";
import { Pressy } from "../../src/components/Pressy";
import { color, fontFor, space } from "../../src/theme";
import { useT } from "../../src/i18n";

/** The central gold Scan tab: opens the scanner directly. */
const ScanButton = ({ onPress, accessibilityState }: { onPress?: ((e: GestureResponderEvent) => void) | null; accessibilityState?: { selected?: boolean } }) => {
  const { t } = useT();
  return (
    <View style={s.scanWrap}>
      <Pressy label={t("tabs.scan")} role="tab" selected={!!accessibilityState?.selected} onPress={(e) => onPress?.(e)} style={s.scan}>
        <Icon name="camera" size={26} tone={color.goldInk} />
      </Pressy>
      <Text variant="label" tone={color.text} style={s.label}>{t("tabs.scan")}</Text>
    </View>
  );
};

export default function TabsLayout() {
  const { t, locale } = useT();
  const insets = useSafeAreaInsets();
  const tab = (name: string, title: string, icon: IconName) => (
    <Tabs.Screen key={name} name={name} options={{ title, tabBarAccessibilityLabel: title, tabBarIcon: ({ color: c }) => <Icon name={icon} size={24} tone={String(c)} /> }} />
  );
  return (
    <Tabs screenOptions={{
      headerShown: false, tabBarActiveTintColor: color.text, tabBarInactiveTintColor: color.muted,
      animation: "fade",
      tabBarLabelStyle: { fontFamily: fontFor(locale, 600), fontSize: 11 },
      tabBarStyle: { backgroundColor: color.surface, borderTopColor: color.hair, height: 66 + insets.bottom, paddingBottom: insets.bottom + 6, paddingTop: 6 },
      sceneStyle: { backgroundColor: color.canvas },
    }}>
      {tab("index", t("tabs.home"), "home")}
      {tab("discover", t("tabs.discover"), "compass")}
      <Tabs.Screen name="scan" options={{ title: t("tabs.scan"), tabBarLabel: () => null, tabBarButton: (p) => <ScanButton {...p} />, tabBarStyle: { display: "none" } }} />
      {tab("saved", t("tabs.saved"), "bookmark")}
      {tab("profile", t("tabs.profile"), "user")}
    </Tabs>
  );
}
const s = StyleSheet.create({
  label: { fontSize: 11, lineHeight: 14, marginTop: 2, fontWeight: "600" },
  scanWrap: { flex: 1, alignItems: "center", justifyContent: "flex-start" },
  scan: { width: 60, height: 60, borderRadius: 30, backgroundColor: color.gold, alignItems: "center", justifyContent: "center", marginTop: -20, borderWidth: 4, borderColor: color.surface, ...(Platform.OS === "web" ? {} : { elevation: 4 }), marginHorizontal: space[1] },
});
