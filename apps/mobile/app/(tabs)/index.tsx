import { useEffect, useMemo } from "react";
import { Link, useRouter } from "expo-router";
import { FlatList, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { EpisodeDetail, Product, Show } from "@sceneseen/api-client";
import { timecode } from "@sceneseen/api-client";
import { Text } from "../../src/components/Text";
import { Button } from "../../src/components/Button";
import { Pressy } from "../../src/components/Pressy";
import { Reveal } from "../../src/components/Reveal";
import { Wordmark } from "../../src/components/BrandMark";
import { SceneStill } from "../../src/components/SceneStill";
import { Async, ListSkeleton, StateCard } from "../../src/components/Async";
import { ProductCard } from "../../src/components/ProductCard";
import { ShowRow } from "../../src/components/ShowRow";
import { showTitle } from "../../src/components/ShowCard";
import { Hero } from "../../src/features/home/Hero";
import { useEpisode, useHome, useRecommendations, useShow } from "../../src/lib/queries";
import { sceneFrame } from "../../src/lib/browse";
import { demo } from "../../src/lib/demo";
import { useImpressions } from "../../src/lib/impressions";
import { useT } from "../../src/i18n";
import { color, space } from "../../src/theme";

/** The featured show's most "shoppable" scene (most confirmed items) as a real frame with its real boxes, plus the other scenes for the sequence below. */
function useFeatured(show: Show | undefined) {
  const sh = useShow(show?.slug ?? "");
  const epId = sh.data?.seasons.flatMap((x) => x.episodes).find((e) => e.counts.exact > 0)?.id ?? sh.data?.seasons[0]?.episodes[0]?.id ?? "";
  const ep = useEpisode(epId);
  return useMemo(() => {
    const e: EpisodeDetail | undefined = ep.data;
    if (!e) return null;
    const scenes = e.scenes.filter((x) => x.objects.length).sort((a, b) => b.exact_count - a.exact_count || a.number - b.number);
    const lead = scenes[0];
    if (!lead) return { ep: e, lead: null, frame: null, rest: [] as typeof scenes };
    const star = lead.objects.find((o) => o.exact)?.instance_id;
    const frame = sceneFrame(lead.objects, star);
    return { ep: e, lead, frame, star: star ?? frame?.hotspots[0]?.id, rest: scenes.slice(1, 4).sort((a, b) => a.number - b.number) };
  }, [ep.data]);
}

function Rail({ title, items, first = 190 }: { title: string; items: Product[]; first?: number }) {
  return (
    <View style={s.sec}>
      <Text variant="title" accessibilityRole="header" style={s.pad}>{title}</Text>
      <FlatList horizontal data={items} keyExtractor={(p) => p.id} showsHorizontalScrollIndicator={false} contentContainerStyle={s.rail} initialNumToRender={4} windowSize={5}
        renderItem={({ item, index }) => <ProductCard product={item} width={index === 0 ? first : 128} />} />
    </View>
  );
}

export default function Home() {
  const { t, locale } = useT();
  const home = useHome();
  const recs = useRecommendations();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const featured = useFeatured(home.data?.shows[0]);
  useEffect(() => { if (home.data) demo.set({ on: !!home.data.demo }); }, [home.data]);
  useImpressions(home.data?.as_seen.map((p) => p.id) ?? []);
  const refresh = async () => { await Promise.all([home.refetch(), recs.refetch()]); };
  const f = featured;
  const hotspot = f?.frame?.hotspots.find((h) => h.id === f.star) ?? null;
  const lead = f?.lead;
  const sh = home.data?.shows[0];
  return (
    <View style={s.root}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 56, paddingBottom: space[6] + 96, gap: space[6] }} refreshControl={<RefreshControl refreshing={home.refreshing || recs.refreshing} onRefresh={() => void refresh()} tintColor={color.gold} />}>
        <Async q={home} skeleton={<ListSkeleton rows={2} />}>
          {(h) => (
            <>
              <View style={s.hero}>
                {f?.lead && f.frame ? <Hero uri={f.frame.frameUrl} width={width} hotspot={hotspot} title={sh ? showTitle(sh, locale) : ""} /> : null}
                {f?.lead ? (
                  <Text variant="time" tone={color.muted} style={[s.pad, s.cap]}>
                    {sh ? `${showTitle(sh, locale)} · ` : ""}{t("common.episodeShort", { season: f.ep.season, episode: f.ep.number })} · {timecode(f.lead.start)}
                  </Text>
                ) : null}
                <View style={s.copy}>
                  <Text variant="display" accessibilityRole="header" style={s.headline}>{t("home.tagline").split(". ").join(".\n")}</Text>
                  <Button title={t("tabs.scan")} icon="camera" onPress={() => router.push("/scan")} style={s.cta} />
                  {sh ? <Link href={{ pathname: "/shows/[slug]", params: { slug: sh.slug } }} asChild><Button title={t("home.open")} kind="ghost" style={s.quiet} /></Link> : null}
                </View>
              </View>
              {!h.shows.length ? <StateCard icon="film" title={t("home.empty")} /> : null}
              {f && f.rest.length ? (
                <View style={s.sec}>
                  <Text variant="title" accessibilityRole="header" style={s.pad}>{t("home.scenes")}</Text>
                  {f.rest.map((sc, i) => {
                    const fr = sceneFrame(sc.objects);
                    return (
                      <Reveal key={sc.id} index={i}>
                        <Link href={{ pathname: "/scenes/[id]", params: { id: sc.id } }} asChild>
                          <Pressy label={`${t("common.scene", { n: sc.number })}, ${t("show.exactItems", { n: sc.exact_count })}`} role="link" style={s.story}>
                            <SceneStill uri={fr?.frameUrl ?? sc.thumb_url} width={width - space[4] * 2} hotspots={fr?.hotspots ?? []} tagFor={fr?.hotspots.find((x) => sc.objects.find((o) => o.instance_id === x.id)?.exact)?.id} title={sc.title || t("common.scene", { n: sc.number })} />
                            <Text variant="bodyStrong" style={s.storyT}>{t("common.episodeShort", { season: f.ep.season, episode: f.ep.number })} {"·"} {t("common.scene", { n: sc.number })}</Text>
                            <Text variant="caption">{t("show.exactItems", { n: sc.exact_count })}</Text>
                          </Pressy>
                        </Link>
                      </Reveal>
                    );
                  })}
                </View>
              ) : null}
              {h.shows.length > 1 ? <View style={s.sec}><Text variant="title" accessibilityRole="header" style={s.pad}>{t("home.shows")}</Text><ShowRow items={h.shows.slice(1)} /></View> : null}
              {h.as_seen.length ? <Reveal index={1}><Rail title={t("home.asSeen")} items={h.as_seen} /></Reveal> : null}
              {recs.data?.items.length ? <Reveal index={2}><Rail title={t("home.forYou")} items={recs.data.items} first={128} /></Reveal> : null}
            </>
          )}
        </Async>
      </ScrollView>
      <View style={[s.bar, { paddingTop: insets.top + space[2] }]} pointerEvents="box-none"><Wordmark /></View>
    </View>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas },
  bar: { position: "absolute", top: 0, start: 0, end: 0, alignItems: "center", paddingBottom: space[2], backgroundColor: color.canvas, height: undefined },
  hero: { gap: space[2] },
  cap: { marginTop: 0 },
  copy: { paddingHorizontal: space[4], gap: space[3], alignItems: "stretch", marginTop: space[2] },
  headline: { fontSize: 36, lineHeight: 40 },
  cta: {},
  quiet: { alignSelf: "center" },
  story: { paddingHorizontal: space[4], gap: 2, padding: 0, minHeight: 0 },
  storyT: { marginTop: space[2] },
  sec: { gap: space[3] },
  pad: { paddingHorizontal: space[4] },
  rail: { paddingHorizontal: space[4], gap: space[4] },
});
