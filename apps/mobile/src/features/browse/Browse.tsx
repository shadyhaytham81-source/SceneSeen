import { useEffect, useMemo, useState } from "react";
import { FlatList, Share, StyleSheet, useWindowDimensions, View } from "react-native";
import { Link, Stack } from "expo-router";
import Animated, { useAnimatedScrollHandler, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { money, objectLabel, timecode, type EpisodeDetail, type Scene, type SceneObject } from "@sceneseen/api-client";
import { Text } from "../../components/Text";
import { Frame } from "../../components/Frame";
import { Chip } from "../../components/Chip";
import { Button } from "../../components/Button";
import { Pressy } from "../../components/Pressy";
import { Icon } from "../../components/Icon";
import { Segmented } from "../../components/Segmented";
import { ProductGrid } from "../../components/ProductRow";
import { Async, StateCard, ListSkeleton } from "../../components/Async";
import { showTitle } from "../../components/ShowCard";
import { SceneFrame } from "./SceneFrame";
import { ExactCard } from "../results/ExactCard";
import { ObjectSelector } from "../results/ObjectSelector";
import { SimilarPill } from "../../components/Pills";
import { api } from "../../lib/api";
import { useQuery } from "../../lib/cache";
import { useEpisode, useShow } from "../../lib/queries";
import { useSaved } from "../../lib/saved";
import { useImpressions } from "../../lib/impressions";
import { openStore } from "../../lib/shop";
import { filterByKind, kindsOf, mergeGroups, productsOf, sceneFrame, timelineSegments, type Scope } from "../../lib/browse";
import type { Key } from "../../i18n";
import { WEB_URL } from "../../config";
import { useT } from "../../i18n";
import { color, radius, space } from "../../theme";

/** Series scope: every episode of the show (capped), through one cached query. */
function useSeries(slug: string, enabled: boolean) {
  const show = useShow(enabled ? slug : "");
  const ids = show.data?.seasons.flatMap((x) => x.episodes.map((e) => e.id)).slice(0, 12) ?? [];
  const q = useQuery(enabled && show.data ? `series:${slug}:${ids.join(",")}` : null, () => Promise.all(ids.map((id) => api.discover.episode(id, "mobile"))), { staleMs: 120_000 });
  return { q, show };
}

/**
 * Scene / Episode / Series browsing under one collapsing scene frame (frames 43 and 46 of the film).
 * The frame, with its real hotspots, stays visible while the products below are explored.
 */
export function Browse({ episodeId, sceneId, initialScope = "scene" }: { episodeId: string; sceneId?: string; initialScope?: Scope }) {
  const ep = useEpisode(episodeId);
  return <Async q={ep} skeleton={<ListSkeleton rows={2} />}>{(e) => <BrowseBody ep={e} sceneId={sceneId} initialScope={initialScope} />}</Async>;
}

function BrowseBody({ ep, sceneId, initialScope }: { ep: EpisodeDetail; sceneId?: string; initialScope: Scope }) {
  const { t, locale } = useT();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => { scrollY.value = e.contentOffset.y; });
  const maxH = Math.round((width * 9) / 16), minH = 76; // 16:9, uncropped, so the boxes sit on the objects
  const firstWithItems = ep.scenes.find((x) => x.objects.length) ?? ep.scenes[0];
  const [scope, setScope] = useState<Scope>(initialScope);
  const [sid, setSid] = useState<string | undefined>(sceneId ?? firstWithItems?.id);
  const [obj, setObj] = useState<string | null>(null);
  const [cat, setCat] = useState<string | null>(null);
  const saved = useSaved();
  const scene: Scene | undefined = ep.scenes.find((x) => x.id === sid) ?? firstWithItems;
  const series = useSeries(ep.show.slug, scope === "series");
  useEffect(() => { setObj(null); }, [sid]);
  useEffect(() => { setCat(null); }, [scope, sid]);

  const group = useMemo(() => {
    if (scope === "scene") return productsOf(scene?.objects ?? []);
    if (scope === "episode") return productsOf(ep.scenes.flatMap((x) => x.objects));
    return mergeGroups((series.q.data ?? []).map((e) => productsOf(e.scenes.flatMap((x) => x.objects))));
  }, [scope, scene, ep, series.q.data]);
  const kinds = useMemo(() => kindsOf(group), [group]);
  const shown = filterByKind(group, cat);
  const exactList = shown.filter((p) => group.labels[p.id] === "exact");
  const similarList = shown.filter((p) => group.labels[p.id] !== "exact");
  const lead = obj ?? scene?.objects.find((o) => o.exact)?.instance_id ?? null; // open on an Exact item when there is one
  const frame = useMemo(() => sceneFrame(scene?.objects ?? [], lead), [scene, lead]);
  const selected = lead && frame?.hotspots.some((h) => h.id === lead) ? lead : frame?.hotspots[0]?.id ?? scene?.objects[0]?.instance_id ?? null;
  const selObj = scene?.objects.find((o) => o.instance_id === selected) ?? null;
  const loadingSeries = scope === "series" && !series.q.data && !series.q.error;

  useImpressions(shown.filter((p) => group.labels[p.id] === "exact").map((p) => p.id), { episode_id: ep.id, scene_id: scope === "scene" ? scene?.id : undefined, label: "exact" });
  useImpressions(shown.filter((p) => group.labels[p.id] === "similar").map((p) => p.id), { episode_id: ep.id, scene_id: scope === "scene" ? scene?.id : undefined, label: "similar" });

  const count = [exactList.length ? t("browse.nExact", { n: exactList.length }) : "", similarList.length ? t("browse.nSimilar", { n: similarList.length }) : ""].filter(Boolean).join(" \u00b7 ");
  const epShort = t("common.episodeShort", { season: ep.season, episode: ep.number });
  const share = () => void Share.share({ message: `${showTitle(ep.show, locale)} ${epShort}`, url: scene ? `${WEB_URL}/scenes/${scene.id}` : `${WEB_URL}/shows/${ep.show.slug}` }).catch(() => {});
  const segs = timelineSegments(ep.scenes, ep.duration);

  const selProduct = selObj?.exact?.product ?? null;
  const isSaved = selProduct ? saved.ids.has(selProduct.id) : false;
  const objects = scene?.objects ?? [];
  const head = (
    <View style={s.pad}>
      <View style={s.titleRow}>
        <View style={s.grow}>
          <Link href={{ pathname: "/shows/[slug]", params: { slug: ep.show.slug } }} asChild>
            <Pressy label={showTitle(ep.show, locale)} role="link" style={s.titleLink}>
              <Text variant="title" accessibilityRole="header" numberOfLines={2}>{showTitle(ep.show, locale)}</Text>
            </Pressy>
          </Link>
          <Text variant="caption">{epShort}{scene ? ` \u00b7 ${t("common.scene", { n: scene.number })}` : ""}</Text>
        </View>
        {selProduct ? (
          <Pressy label={`${isSaved ? t("common.saved") : t("common.save")}: ${selProduct.title}`} role="button" selected={isSaved} onPress={() => void saved.toggle(selProduct, { label: "exact" }).catch(() => {})} style={s.icon}>
            <Icon name="bookmark" tone={isSaved ? color.gold : color.text} />
          </Pressy>
        ) : null}
        <Pressy label={t("browse.share")} onPress={share} style={s.icon}><Icon name="share" /></Pressy>
      </View>
    </View>
  );
  const grid = (items: typeof shown) => <ProductGrid items={items} labels={group.labels} episodeId={ep.id} />;
  return (
    <View style={s.root}>
      <Stack.Screen options={{ title: epShort }} />
      <SceneFrame data={frame} fallbackUrl={scene?.thumb_url ?? null} width={width} maxH={maxH} minH={minH} scrollY={scrollY} selected={selected} onSelect={(id) => setObj(id)} timecode={scene ? timecode(scene.start) : undefined} title={scene?.title || ep.title} />
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingTop: maxH + space[3], paddingBottom: insets.bottom + 96, gap: space[4] }} keyboardShouldPersistTaps="handled">
        <View style={s.pad}>
          {objects.length > 1 ? <ObjectSelector objects={objects} selected={selected ?? objects[0]!.instance_id} onSelect={(id) => setObj(id)} /> : null}
          {selObj ? <ObjectPanel key={selObj.instance_id} object={selObj} episodeId={ep.id} /> : null}
        </View>
        {head}
        {ep.scenes.length > 1 ? (
          <View style={s.gap}>
            <FlatList horizontal data={ep.scenes} keyExtractor={(x) => x.id} showsHorizontalScrollIndicator={false} contentContainerStyle={s.rail} initialNumToRender={5} windowSize={5} accessibilityLabel={t("browse.scenes")}
              renderItem={({ item: x }) => {
                const on = x.id === scene?.id;
                return (
                  <Pressy label={`${t("common.scene", { n: x.number })}, ${x.title}, ${timecode(x.start)}`} role="button" selected={on} onPress={() => setSid(x.id)} style={[s.thumb, on && s.thumbOn]}>
                    <Frame uri={x.thumb_url} title={x.title} width={112} timecode={timecode(x.start)} decorative round={10} />
                  </Pressy>
                );
              }} />
            <View style={s.timeline} accessible={false} accessibilityLabel={t("browse.timeline")} testID="timeline">
              {segs.map((g) => {
                const sc = ep.scenes.find((x) => x.id === g.id)!;
                return (
                  <Pressy key={g.id} label={`${t("common.scene", { n: sc.number })}, ${timecode(sc.start)}`} role="button" haptic={false} selected={g.id === scene?.id} onPress={() => setSid(g.id)} hitSlop={0}
                    style={[s.seg, { left: `${g.left * 100}%`, width: `${Math.max(g.width * 100, 1.2)}%` }]}>
                    <View style={[s.bar, g.id === scene?.id && s.barOn]} />
                  </Pressy>
                );
              })}
            </View>
          </View>
        ) : null}
        <View style={s.pad}>
          <Segmented label={t("browse.scope")} value={scope} onChange={setScope} options={[{ key: "scene", label: t("browse.scene") }, { key: "episode", label: t("browse.episode") }, { key: "series", label: t("browse.series") }]} />
          <Text variant="caption" accessibilityLiveRegion="polite">{loadingSeries ? t("common.loading") : count}</Text>
          {kinds.length ? (
            <FlatList horizontal data={[{ id: "", count: group.products.length }, ...kinds]} keyExtractor={(c) => c.id || "all"} showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips} accessibilityRole="radiogroup" style={s.bleed}
              renderItem={({ item }) => <Chip label={item.id ? kindLabel(item.id, t, locale) : t("browse.all")} selected={(cat ?? "") === item.id} onPress={() => setCat(item.id || null)} />} />
          ) : null}
        </View>
        {loadingSeries ? <ListSkeleton rows={1} ratio={4 / 5} /> : series.q.error && scope === "series" ? <StateCard icon="alert-triangle" title={t("state.error")} action={t("common.retry")} onAction={() => void series.q.refetch()} />
          : shown.length ? (
            <View style={s.gap}>
              {exactList.length ? <>{exactList.length && similarList.length ? <Text variant="heading" accessibilityRole="header" style={s.groupH}>{t("browse.exactGroup")}</Text> : null}{grid(exactList)}</> : null}
              {similarList.length ? (
                <>
                  <View style={s.groupHead}><Text variant="heading" accessibilityRole="header">{t("browse.similarGroup")}</Text><SimilarPill /></View>
                  {grid(similarList)}
                  <Text variant="caption" style={s.groupH}>{t("result.similarFoot")}</Text>
                </>
              ) : null}
            </View>
          ) : <StateCard icon="film" title={t("browse.none")} />}
      </Animated.ScrollView>
    </View>
  );
}

/** What the selected hotspot is. Exact: the film's Exact card. Otherwise a quiet row with the look-alike (teal "Similar") or a plain note. Real records only. */
function ObjectPanel({ object, episodeId }: { object: SceneObject; episodeId: string }) {
  const { t, locale } = useT();
  if (object.exact) return <ExactCard exact={object.exact} episodeId={episodeId} />;
  const product = object.similar[0]?.product ?? null;
  const price = product ? money(product.price, product.currency, locale) : null;
  return (
    <View style={s.panel} testID="object-panel">
      <Frame uri={product?.image_url ?? object.crop_url} title={object.label} aspect={1} width={56} decorative round={10} />
      <View style={s.grow}>
        <Text variant="label" tone={product ? color.teal : color.muted}>{product ? t("label.similar") : objectLabel(object.label, locale)}</Text>
        <Text variant="bodyStrong" numberOfLines={2}>{product?.title ?? (object.brand_known ? object.brand_known.brand : t("result.unknownItem"))}</Text>
        {price ? <Text variant="price">{price}</Text> : null}
      </View>
    </View>
  );
}
export function kindLabel(id: string, t: (k: Key) => string, locale: string): string {
  const key = `kinds.${id}` as Key;
  const known = t(key);
  return known !== key ? known : objectLabel(id.charAt(0).toUpperCase() + id.slice(1), locale);
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas },
  pad: { paddingHorizontal: space[4], gap: space[3] },
  gap: { gap: space[2] },
  grow: { flex: 1, gap: 2 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: space[2] },
  titleLink: { minHeight: 0, justifyContent: "center" },
  icon: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  rail: { gap: space[2], paddingHorizontal: space[4] },
  thumb: { padding: 2, borderRadius: 12, borderWidth: 2, borderColor: "transparent", minHeight: 0 }, thumbOn: { borderColor: color.gold },
  timeline: { marginHorizontal: space[4], height: 44, position: "relative" },
  seg: { position: "absolute", top: 0, height: 44, alignItems: "stretch", justifyContent: "center", minWidth: 0, paddingHorizontal: 1 },
  bar: { height: 8, borderRadius: 4, backgroundColor: color.hair }, barOn: { backgroundColor: color.gold },
  chips: { gap: space[2], paddingHorizontal: space[4] },
  bleed: { marginHorizontal: -space[4] },
  panel: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: space[3], padding: space[3], borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.hair },
  groupH: { paddingHorizontal: space[4] },
  groupHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space[2], paddingHorizontal: space[4], flexWrap: "wrap" },
});
