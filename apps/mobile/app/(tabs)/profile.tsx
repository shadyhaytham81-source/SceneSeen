import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Link, useRouter } from "expo-router";
import { Screen, Pad } from "../../src/components/Screen";
import { Text } from "../../src/components/Text";
import { Button } from "../../src/components/Button";
import { Pressy } from "../../src/components/Pressy";
import { BrandMark } from "../../src/components/BrandMark";
import { Icon, type IconName } from "../../src/components/Icon";
import { api, session, useSession } from "../../src/lib/api";
import { clearCache } from "../../src/lib/cache";
import { useDemo } from "../../src/lib/demo";
import { useT, type Key } from "../../src/i18n";
import { color, space } from "../../src/theme";
import type { ComponentProps } from "react";

type Href = ComponentProps<typeof Link>["href"];
/** Typed routes are generated when the dev server starts, so a brand-new route is cast until then. */
const DIAG = "/diagnostics" as Href;
const ROWS: { href: Href; icon: IconName; label: Key }[] = [
  { href: "/history", icon: "clock", label: "profile.history" },
  { href: "/settings", icon: "settings", label: "profile.settings" },
  { href: "/privacy", icon: "shield", label: "profile.privacy" },
];

export default function Profile() {
  const { t } = useT();
  const { user } = useSession();
  const router = useRouter();
  const demo = useDemo();
  // Diagnostics is a developer tool: a visible row in development, otherwise only a long press on the logo (not announced to assistive tech).
  const [secret, setSecret] = useState(false);
  const showDiag = __DEV__ || secret;
  const signOut = async () => {
    const rt = session.refreshToken();
    if (rt) await api.auth.logout(rt).catch(() => {});
    await session.clear(); clearCache();
  };
  return (
    <Screen top gap={space[5]}>
      <Pad gap={space[4]}>
        <Text variant="display" accessibilityRole="header">{t("profile.title")}</Text>
        <View style={s.who}>
          <Pressable onLongPress={() => { setSecret(true); router.push(DIAG); }} delayLongPress={1500} accessible={false} importantForAccessibility="no"><BrandMark width={44} /></Pressable>
          <View style={{ flex: 1 }}>
            <Text variant="heading" numberOfLines={1}>{user ? user.name || user.email : t("guest.profile")}</Text>
            {user ? <Text variant="caption" numberOfLines={1}>{user.email}</Text> : null}
          </View>
        </View>
        {user ? <Button title={t("common.signOut")} kind="secondary" onPress={() => void signOut()} /> : <Button title={t("common.signIn")} onPress={() => router.push("/auth")} />}
      </Pad>
      <View style={s.list}>
        {ROWS.map((r) => (
          <Link key={r.label} href={r.href} asChild>
            <Pressy role="link" label={t(r.label)} style={s.row}>
              <Icon name={r.icon} tone={color.muted} /><Text variant="bodyStrong" style={{ flex: 1 }}>{t(r.label)}</Text><Icon name="chevron-right" tone={color.muted} />
            </Pressy>
          </Link>
        ))}
      </View>
      {showDiag ? (
        <View style={s.list}>
          <Link href={DIAG} asChild>
            <Pressy role="link" label="Diagnostics" style={s.row}>
              <Icon name="settings" tone={color.muted} /><Text variant="bodyStrong" style={{ flex: 1 }}>Diagnostics</Text><Icon name="chevron-right" tone={color.muted} />
            </Pressy>
          </Link>
        </View>
      ) : null}
      {demo ? <Pad><Text variant="caption">{t("demo.line")}</Text></Pad> : null}
    </Screen>
  );
}
const s = StyleSheet.create({
  who: { flexDirection: "row", alignItems: "center", gap: space[3] },
  list: { marginHorizontal: space[4], borderBottomWidth: 1, borderBottomColor: color.hair },
  row: { flexDirection: "row", alignItems: "center", gap: space[3], paddingVertical: space[3], borderTopWidth: 1, borderTopColor: color.hair, minHeight: 56 },
});
