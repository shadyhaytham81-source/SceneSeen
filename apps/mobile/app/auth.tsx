import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { ApiError } from "@sceneseen/api-client";
import { Screen } from "../src/components/Screen";
import { Text } from "../src/components/Text";
import { TextField } from "../src/components/TextField";
import { Button } from "../src/components/Button";
import { Pressy } from "../src/components/Pressy";
import { api, session } from "../src/lib/api";
import { clearCache } from "../src/lib/cache";
import { success } from "../src/lib/haptics";
import { useT } from "../src/i18n";
import { color, space } from "../src/theme";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export default function Auth() {
  const { t } = useT();
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [errs, setErrs] = useState<{ email?: string; password?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const e: typeof errs = {};
    if (!EMAIL.test(email.trim())) e.email = t("auth.errEmail");
    if (password.length < 10) e.password = t("auth.errPassword");
    setErrs(e);
    if (e.email || e.password) return;
    setBusy(true);
    try {
      const body = { email: email.trim().toLowerCase(), password };
      const s = mode === "login" ? await api.auth.login(body) : await api.auth.register({ ...body, name: name.trim() || undefined });
      clearCache();
      await session.set(s);
      success();
      if (router.canGoBack()) router.back(); else router.replace("/");
    } catch (x) {
      if (x instanceof ApiError) {
        const f = (n: string) => x.fields?.find((q) => q.field === n)?.message;
        setErrs({ email: f("email"), password: f("password"), form: x.status === 404 ? t("auth.unavailable") : x.message });
      } else setErrs({ form: t("state.error") });
    } finally { setBusy(false); }
  };
  return (
    <Screen padded>
      <Text variant="display" accessibilityRole="header">{mode === "login" ? t("auth.login") : t("auth.register")}</Text>
      <Text variant="body" tone={color.muted}>{t("auth.guestNote")}</Text>
      <View style={{ gap: space[3] }}>
        {mode === "register" ? <TextField label={`${t("auth.name")} (${t("common.optional")})`} value={name} onChangeText={setName} autoComplete="name" textContentType="name" /> : null}
        <TextField label={t("auth.email")} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType="emailAddress" error={errs.email} />
        <TextField label={t("auth.password")} value={password} onChangeText={setPassword} secureTextEntry autoComplete={mode === "login" ? "current-password" : "new-password"} textContentType={mode === "login" ? "password" : "newPassword"} hint={mode === "register" ? t("auth.passwordHint") : undefined} error={errs.password} onSubmitEditing={() => void submit()} />
      </View>
      {errs.form ? <Text variant="bodyStrong" tone={color.stop} accessibilityLiveRegion="polite">{errs.form}</Text> : null}
      <Button title={mode === "login" ? t("auth.login") : t("auth.register")} busy={busy} onPress={() => void submit()} />
      <Pressy role="button" label={mode === "login" ? t("auth.switchToRegister") : t("auth.switchToLogin")} onPress={() => { setMode(mode === "login" ? "register" : "login"); setErrs({}); }} style={{ justifyContent: "center", alignItems: "center" }}>
        <Text variant="bodyStrong" tone={color.gold}>{mode === "login" ? t("auth.switchToRegister") : t("auth.switchToLogin")}</Text>
      </Pressy>
    </Screen>
  );
}
