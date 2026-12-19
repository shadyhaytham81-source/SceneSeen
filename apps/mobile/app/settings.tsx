import { useState } from "react";
import { Switch, View } from "react-native";
import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { Screen, Pad } from "../src/components/Screen";
import { Text } from "../src/components/Text";
import { Button } from "../src/components/Button";
import { Chip } from "../src/components/Chip";
import { Confirm } from "../src/components/Confirm";
import { api, session, useSession } from "../src/lib/api";
import { clearCache } from "../src/lib/cache";
import { useDemo } from "../src/lib/demo";
import { clearHeld } from "../src/lib/scanStore";
import { setHaptics, setLocale, usePrefs } from "../src/lib/prefs";
import { useT } from "../src/i18n";
import { color, space } from "../src/theme";

export default function Settings() {
  const { t } = useT();
  const prefs = usePrefs();
  const { user } = useSession();
  const router = useRouter();
  const demo = useDemo();
  const [dialog, setDialog] = useState<null | "clear" | "delete">(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const changeLocale = (l: "en" | "ar") => {
    void setLocale(l);
    if (user) void api.me.update({ locale: l }).then((me) => session.setUser(me)).catch(() => {});
  };
  const clearHistory = async () => {
    setBusy(true);
    try {
      clearHeld();
      if (user) {
        for (;;) {
          const page = await api.me.scans({ limit: 50 });
          if (!page.items.length) break;
          await Promise.all(page.items.map((s) => api.me.deleteScan(s.id)));
        }
      }
      clearCache(); setMsg(t("settings.historyCleared"));
    } catch (e) { setMsg(e instanceof Error ? e.message : t("state.error")); } finally { setBusy(false); setDialog(null); }
  };
  const deleteAccount = async () => {
    setBusy(true);
    try { await api.me.remove(); await session.clear(); clearCache(); clearHeld(); setDialog(null); router.replace("/"); }
    catch (e) { setMsg(e instanceof Error ? e.message : t("state.error")); setDialog(null); } finally { setBusy(false); }
  };
  return (
    <Screen padded>
      <View style={{ gap: space[2] }}>
        <Text variant="heading" accessibilityRole="header">{t("settings.language")}</Text>
        <View style={{ flexDirection: "row", gap: space[2] }} accessibilityRole="radiogroup">
          <Chip label={t("settings.english")} selected={prefs.locale === "en"} onPress={() => changeLocale("en")} />
          <Chip label={t("settings.arabic")} selected={prefs.locale === "ar"} onPress={() => changeLocale("ar")} />
        </View>
        {prefs.needsReload ? <Text variant="caption" tone={color.gold} accessibilityLiveRegion="polite">{t("settings.reloadNote")}</Text> : null}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space[3] }}>
        <View style={{ flex: 1 }}>
          <Text variant="heading" nativeID="hap">{t("settings.haptics")}</Text>
          <Text variant="caption">{t("settings.hapticsBody")}</Text>
        </View>
        <Switch value={prefs.haptics} onValueChange={(v) => void setHaptics(v)} accessibilityLabel={t("settings.haptics")} trackColor={{ true: color.gold, false: color.raised }} thumbColor={color.text} ios_backgroundColor={color.raised} {...({ activeThumbColor: color.text } as object)} />
      </View>
      <View style={{ gap: space[2] }}>
        <Text variant="heading" accessibilityRole="header">{t("settings.data")}</Text>
        <Text variant="caption">{t("settings.clearHistoryBody")}</Text>
        <Button title={t("settings.clearHistory")} kind="secondary" onPress={() => setDialog("clear")} />
        {user ? (<><Text variant="caption">{t("settings.deleteBody")}</Text><Button title={t("settings.deleteAccount")} kind="danger" onPress={() => setDialog("delete")} /></>) : null}
        {msg ? <Text variant="bodyStrong" tone={color.go} accessibilityLiveRegion="polite">{msg}</Text> : null}
      </View>
      {demo ? <Pad><Text variant="caption">{t("demo.line")}</Text></Pad> : null}
      <Pad><Text variant="caption">{t("settings.about", { version: Constants.expoConfig?.version ?? "1.0.0" })}</Text></Pad>
      <Confirm visible={dialog === "clear"} title={t("settings.clearConfirmTitle")} body={t("settings.clearConfirmBody")} confirmLabel={t("settings.clearHistory")} busy={busy} onCancel={() => setDialog(null)} onConfirm={() => void clearHistory()} />
      <Confirm visible={dialog === "delete"} danger title={t("settings.deleteConfirmTitle")} body={t("settings.deleteConfirmBody")} confirmLabel={t("settings.deleteAccount")} busy={busy} onCancel={() => setDialog(null)} onConfirm={() => void deleteAccount()} />
    </Screen>
  );
}
