import { useState } from "react";
import { View } from "react-native";
import { Screen } from "../src/components/Screen";
import { Text } from "../src/components/Text";
import { TextField } from "../src/components/TextField";
import { Button } from "../src/components/Button";
import { Chip } from "../src/components/Chip";
import { Icon } from "../src/components/Icon";
import { api, useSession } from "../src/lib/api";
import { useT, type Key } from "../src/i18n";
import { color, radius, space } from "../src/theme";

type Topic = "viewer" | "brand" | "production" | "press" | "privacy";
const TOPICS: Topic[] = ["viewer", "brand", "production", "press", "privacy"];
const POINTS: Key[] = ["privacy.photos", "privacy.account", "privacy.usage", "privacy.device"];

export default function Privacy() {
  const { t } = useT();
  const { user } = useSession();
  const [topic, setTopic] = useState<Topic>("viewer");
  const [name, setName] = useState(user?.name ?? ""); const [email, setEmail] = useState(user?.email ?? ""); const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "sent" | "invalid">("idle");
  const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    if (!name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || !message.trim()) { setState("invalid"); return; }
    setState("busy"); setErr(null);
    try { await api.discover.contact({ topic, name: name.trim(), email: email.trim(), message: message.trim() }); setState("sent"); setMessage(""); }
    catch (e) { setErr(e instanceof Error ? e.message : t("state.error")); setState("idle"); }
  };
  return (
    <Screen padded>
      <Text variant="title" accessibilityRole="header">{t("privacy.collectTitle")}</Text>
      <View style={{ gap: space[2] }}>
        {POINTS.map((k) => (
          <View key={k} style={{ flexDirection: "row", gap: space[3], backgroundColor: color.surface, padding: space[3], borderRadius: radius.card }}>
            <Icon name={k === "privacy.photos" ? "image" : k === "privacy.account" ? "user" : k === "privacy.usage" ? "bar-chart-2" : "smartphone"} tone={color.gold} />
            <Text variant="body" style={{ flex: 1 }}>{t(k)}</Text>
          </View>
        ))}
      </View>
      <Text variant="title" accessibilityRole="header">{t("privacy.contactTitle")}</Text>
      {state === "sent" ? <Text variant="bodyStrong" tone={color.go} accessibilityLiveRegion="polite">{t("privacy.sent")}</Text> : null}
      <View style={{ gap: space[1] }}>
        <Text variant="label">{t("privacy.topic")}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space[2] }} accessibilityRole="radiogroup">
          {TOPICS.map((x) => <Chip key={x} label={t(`privacy.topic.${x}` as Key)} selected={topic === x} onPress={() => setTopic(x)} />)}
        </View>
      </View>
      <TextField label={t("privacy.name")} value={name} onChangeText={setName} autoComplete="name" />
      <TextField label={t("privacy.email")} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
      <TextField label={t("privacy.message")} value={message} onChangeText={setMessage} multiline maxLength={2000} />
      {state === "invalid" ? <Text variant="caption" tone={color.stop} accessibilityLiveRegion="polite">{t("privacy.errFields")}</Text> : null}
      {err ? <Text variant="caption" tone={color.stop} accessibilityLiveRegion="polite">{err}</Text> : null}
      <Button title={t("common.send")} busy={state === "busy"} onPress={() => void send()} />
    </Screen>
  );
}
