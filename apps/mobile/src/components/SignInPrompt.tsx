import { Link } from "expo-router";
import { StyleSheet, View } from "react-native";
import { Button } from "./Button";
import { BrandMark } from "./BrandMark";
import { Text } from "./Text";
import type { IconName } from "./Icon";
import { useT } from "../i18n";
import { space } from "../theme";

/** Guest state for screens that need an account (saved, history): the two panes, one line, one action. No box. */
export function SignInPrompt({ text }: { icon?: IconName; text: string }) {
  const { t } = useT();
  return (
    <View style={s.wrap}>
      <BrandMark width={64} />
      <Text variant="title" style={s.line}>{text}</Text>
      <Link href="/auth" asChild><Button title={t("common.signIn")} style={s.btn} /></Link>
    </View>
  );
}
const s = StyleSheet.create({ wrap: { alignItems: "center", gap: space[4], paddingHorizontal: space[5], paddingVertical: space[6] }, line: { textAlign: "center", fontSize: 20, lineHeight: 28 }, btn: { alignSelf: "stretch" } });
