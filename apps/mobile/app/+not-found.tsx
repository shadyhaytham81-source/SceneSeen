import { Link } from "expo-router";
import { Screen, Pad } from "../src/components/Screen";
import { StateCard } from "../src/components/Async";
import { Text } from "../src/components/Text";
import { useT } from "../src/i18n";
import { color } from "../src/theme";

export default function NotFound() {
  const { t } = useT();
  return (
    <Screen top>
      <StateCard icon="compass" title={t("state.notFound")} body={t("state.notFoundBody")} />
      <Pad><Link href="/" accessibilityRole="link" accessibilityLabel={t("tabs.home")} style={{ minHeight: 44, textAlign: "center", paddingVertical: 12 }}><Text variant="bodyStrong" tone={color.gold}>{t("tabs.home")}</Text></Link></Pad>
    </Screen>
  );
}
