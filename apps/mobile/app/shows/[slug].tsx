import { useState } from "react";
import { FlatList, StyleSheet, useWindowDimensions, View } from "react-native";
import { Link, Stack, useLocalSearchParams } from "expo-router";
import { timecode } from "@sceneseen/api-client";
import { Screen, Pad } from "../../src/components/Screen";
import { Text } from "../../src/components/Text";
import { Frame } from "../../src/components/Frame";
import { Chip } from "../../src/components/Chip";
import { Button } from "../../src/components/Button";
import { Pressy } from "../../src/components/Pressy";
import { Reveal } from "../../src/components/Reveal";
import { Async } from "../../src/components/Async";
import { showTitle } from "../../src/components/ShowCard";
import { useEpisode, useShow } from "../../src/lib/queries";
import { sceneFrame } from "../../src/lib/browse";
import { useT } from "../../src/i18n";
import { color, space } from "../../src/theme";

export default function ShowScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { t, locale } = useT();
  const { width } = useWindowDimensions();
  const q = useShow(String(slug));
  const [pick, setPick] = useState<number | null>(null);
  const leadEp = q.data?.seasons.flatMap((x) => x.episodes).find((e) => e.counts.exact > 0) ?? q.data?.seasons[0]?.episodes[0];
  const epq = useEpisode(leadEp?.id ?? "");
  // The header picture is a real frame where the subject is fully in view (the one with the most confirmed items), not a raw thumbnail.
  const best = [...(epq.data?.scenes ?? [])].sort((a, b) => b.exact_count - a.exact_count).map((sc) => sceneFrame(sc.objects)).find(Boolean);
  return (
    <Screen onRefresh={q.refetch} refreshing={q.refreshing} gap={space[4]}>
      <Async q={q}>
        {(show) => {
          const season = show.seasons.find((x) => x.number === (pick ?? show.seasons[0]?.number)) ?? show.seasons[0];
          const title = showTitle(show, locale);
          const lead = show.seasons.flatMap((x) => x.episodes).find((e) => e.thumb_url);
          return (
            <>
              <Stack.Screen options={{ title }} />
              {lead ? <Frame uri={best?.frameUrl ?? lead.thumb_url} title={title} width={width} round={0} decorative /> : null}
              <Pad gap={space[2]}>
                <Text variant="kicker">{t(`kind.${show.kind}`)}{show.year ? ` · ${show.year}` : ""}</Text>
                <Text variant="display" accessibilityRole="header">{title}</Text>
                {show.synopsis ? <Text variant="body" tone={color.muted} numberOfLines={5}>{show.synopsis}</Text> : null}
                {lead ? <Link href={{ pathname: "/episodes/[id]", params: { id: lead.id } }} asChild><Button title={t("home.open")} style={s.cta} /></Link> : null}
              </Pad>
              {show.seasons.length > 1 ? (
                <FlatList horizontal data={show.seasons} keyExtractor={(x) => String(x.number)} showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips} accessibilityRole="radiogroup" accessibilityLabel={t("show.seasons")}
                  renderItem={({ item: x }) => <Chip label={t("show.season", { n: x.number })} selected={x.number === season?.number} onPress={() => setPick(x.number)} />} />
              ) : null}
              <Pad gap={space[4]}>
                {season?.episodes.map((e, i) => (
                  <Reveal key={e.id} index={i}>
                    <Link href={{ pathname: "/episodes/[id]", params: { id: e.id } }} asChild>
                      <Pressy role="link" label={`${t("common.episodeShort", { season: e.season, episode: e.number })}, ${e.title}, ${t("show.scenes", { n: e.counts.scenes })}, ${t("show.exactItems", { n: e.counts.exact })}`} style={s.ep}>
                        <Frame uri={e.thumb_url} title={e.title} width="38%" timecode={e.duration ? timecode(e.duration) : undefined} decorative />
                        <View style={s.epText}>
                          <Text variant="label">{t("common.episodeShort", { season: e.season, episode: e.number })}</Text>
                          <Text variant="bodyStrong" numberOfLines={2}>{e.title}</Text>
                          <Text variant="caption">{t("show.exactItems", { n: e.counts.exact })}</Text>
                        </View>
                      </Pressy>
                    </Link>
                  </Reveal>
                ))}
              </Pad>
            </>
          );
        }}
      </Async>
    </Screen>
  );
}
const s = StyleSheet.create({
  cta: { alignSelf: "flex-start", marginTop: space[2] },
  chips: { paddingHorizontal: space[4], gap: space[2] },
  ep: { flexDirection: "row", gap: space[3], alignItems: "center", padding: 0 },
  epText: { flex: 1, gap: 2 },
});
