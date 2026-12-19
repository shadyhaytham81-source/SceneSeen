import { StyleSheet, View } from "react-native";
import { Link } from "expo-router";
import type { ScanSummary } from "@sceneseen/api-client";
import { Screen, Pad } from "../src/components/Screen";
import { Text } from "../src/components/Text";
import { Frame } from "../src/components/Frame";
import { Pressy } from "../src/components/Pressy";
import { Icon } from "../src/components/Icon";
import { Async, StateCard } from "../src/components/Async";
import { SignInPrompt } from "../src/components/SignInPrompt";
import { showTitle } from "../src/components/ShowCard";
import { api, useSession } from "../src/lib/api";
import { mutate, useQuery } from "../src/lib/cache";
import { useT, type Key } from "../src/i18n";
import { color, radius, space } from "../src/theme";

export default function History() {
  const { t, locale } = useT();
  const { user } = useSession();
  const key = user ? `history:${user.id}` : null;
  const q = useQuery(key, () => api.me.scans({ limit: 50 }), { staleMs: 10_000 });
  const remove = async (s: ScanSummary) => {
    if (!key) return;
    mutate<{ items: ScanSummary[]; total: number }>(key, (d) => ({ total: Math.max(0, (d?.total ?? 1) - 1), items: (d?.items ?? []).filter((x) => x.id !== s.id) }));
    try { await api.me.deleteScan(s.id); } catch { void q.refetch(); }
  };
  return (
    <Screen onRefresh={user ? q.refetch : undefined} refreshing={q.refreshing}>
      {!user ? <SignInPrompt icon="clock" text={t("history.guest")} /> : (
        <Async q={q}>
          {(d) => d.items.length ? (
            <Pad gap={space[2]}>{d.items.map((s) => {
              const title = s.episode ? `${showTitle(s.episode.show, locale)} · ${t("common.episodeShort", { season: s.episode.season, episode: s.episode.number })}` : t("result.unknown");
              const outcome = t(`history.outcome.${s.outcome}` as Key);
              return (
                <View key={s.id} style={st.row}>
                  <Link href={{ pathname: "/scan/[id]", params: { id: s.id } }} asChild>
                    <Pressy role="link" label={`${title}, ${outcome}, ${t("history.items", { n: s.items })}, ${new Date(s.created_at).toLocaleDateString(locale)}`} style={st.main}>
                      <Frame uri={s.scene?.thumb_url ?? s.episode?.show.poster_url} title={title} width={88} decorative />
                      <View style={{ flex: 1 }}>
                        <Text variant="bodyStrong" numberOfLines={2}>{title}</Text>
                        <Text variant="caption">{outcome} · {t("history.items", { n: s.items })}</Text>
                        <Text variant="time" tone={color.muted}>{new Date(s.created_at).toLocaleDateString(locale)}</Text>
                      </View>
                    </Pressy>
                  </Link>
                  <Pressy label={t("history.delete")} onPress={() => void remove(s)} style={st.del}><Icon name="trash-2" tone={color.muted} /></Pressy>
                </View>
              );
            })}</Pad>
          ) : <StateCard icon="clock" title={t("history.empty")} body={t("history.emptyBody")} />}
        </Async>
      )}
    </Screen>
  );
}
const st = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", backgroundColor: color.surface, borderRadius: radius.card, paddingEnd: space[1] },
  main: { flex: 1, flexDirection: "row", gap: space[3], alignItems: "center", padding: space[2] },
  del: { alignItems: "center", justifyContent: "center" },
});
