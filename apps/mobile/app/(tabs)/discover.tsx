import { useState } from "react";
import { FlatList, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Link } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "../../src/components/Text";
import { TextField } from "../../src/components/TextField";
import { Chip } from "../../src/components/Chip";
import { ProductCard } from "../../src/components/ProductCard";
import { ErrorState, StateCard } from "../../src/components/Async";
import { Skeleton } from "../../src/components/Skeleton";
import { Pressy } from "../../src/components/Pressy";
import { Icon } from "../../src/components/Icon";
import { ShowRow } from "../../src/components/ShowRow";
import { showTitle } from "../../src/components/ShowCard";
import { useDebounced, usePaged, useQuery } from "../../src/lib/cache";
import { api } from "../../src/lib/api";
import { useFacets } from "../../src/lib/queries";
import { useT, type Key } from "../../src/i18n";
import { color, space } from "../../src/theme";

const SORTS = ["new", "price", "-price", "title"] as const;
type Sort = (typeof SORTS)[number];

export default function Discover() {
  const { t, locale } = useT();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 350);
  const [umbrella, setUmbrella] = useState<string | null>(null);
  const [type, setType] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [sort, setSort] = useState<Sort>("new");
  const facets = useFacets();
  const search = useQuery(q.length >= 2 ? `search:${q}` : null, () => api.discover.search(q), { staleMs: 60_000 });
  const key = JSON.stringify([q, umbrella, type, sort]);
  const list = usePaged(key, (offset) => api.discover.products({ q: q || undefined, umbrella: umbrella ?? undefined, type: type ?? undefined, sort, limit: 20, offset }));
  const sr = search.data;

  const umbrellas = facets.data?.umbrellas ?? [];
  const shortName = (u: { id: string; name: string }) => { const k = `cat.${u.id}` as Key; const v = t(k); return v !== k ? v : u.name.split(",")[0]!; };
  const visible = expanded ? umbrellas : umbrellas.slice(0, 6);
  const sortLabel = t(`discover.sort.${sort}` as Key);
  const header = (
    <View style={s.head}>
      <Text variant="display" accessibilityRole="header">{t("discover.title")}</Text>
      <TextField label={t("common.search")} placeholder={t("discover.searchHint")} value={text} onChangeText={setText} returnKeyType="search" autoCorrect={false} clearButtonMode="while-editing" />
      <View style={s.filters}>
        <ScrollView horizontal={!expanded} showsHorizontalScrollIndicator={false} contentContainerStyle={[s.chips, expanded && s.wrapChips]} accessibilityRole="radiogroup" style={s.grow}>
          <Chip label={t("discover.all")} selected={!umbrella} onPress={() => { setUmbrella(null); setType(null); }} />
          {visible.map((u) => <Chip key={u.id} label={shortName(u)} selected={umbrella === u.id} onPress={() => { setUmbrella(u.id); setType(null); }} />)}
          {umbrellas.length > 6 ? <Chip label={expanded ? t("discover.less") : t("discover.more")} role="button" onPress={() => setExpanded((v) => !v)} /> : null}
        </ScrollView>
      </View>
      <Pressy label={t("discover.sortBy", { name: sortLabel })} role="button" onPress={() => setSort(SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length]!)} style={s.sort}>
        <Icon name="sliders" size={16} tone={color.muted} /><Text variant="label" tone={color.text}>{t("discover.sortBy", { name: sortLabel })}</Text>
      </Pressy>
      {sr && (sr.shows.length || sr.episodes.length || sr.brands.length) ? (
        <View style={s.found}>
          {sr.shows.length ? <><Text variant="heading">{t("discover.shows")}</Text><View style={s.bleed}><ShowRow items={sr.shows} /></View></> : null}
          {sr.episodes.length ? (
            <><Text variant="heading">{t("discover.episodes")}</Text>
              {sr.episodes.slice(0, 6).map((e) => (
                <Link key={e.id} href={{ pathname: "/episodes/[id]", params: { id: e.id } }} asChild>
                  <Pressy label={`${showTitle(e.show, locale)}, ${t("common.episodeShort", { season: e.season, episode: e.number })}, ${e.title}`} role="link" style={s.ep}>
                    <Text variant="bodyStrong" numberOfLines={2}>{e.title}</Text>
                    <Text variant="caption">{showTitle(e.show, locale)} {"·"} {t("common.episodeShort", { season: e.season, episode: e.number })}</Text>
                  </Pressy>
                </Link>
              ))}</>
          ) : null}
          {sr.brands.length ? (
            <><Text variant="heading">{t("discover.brands")}</Text>
              <View style={s.wrap}>{sr.brands.slice(0, 8).map((b) => (
                <Link key={b.id} href={{ pathname: "/brands/[slug]", params: { slug: b.slug } }} asChild><Pressy label={b.name} role="link" style={s.brand}><Text variant="label" tone={color.text}>{b.name}</Text></Pressy></Link>
              ))}</View></>
          ) : null}
        </View>
      ) : null}
      <Text variant="caption" accessibilityLiveRegion="polite">{list.loading ? t("common.loading") : t("discover.results", { n: list.total })}</Text>
    </View>
  );
  return (
    <FlatList
      style={{ flex: 1, backgroundColor: color.canvas }}
      contentContainerStyle={{ paddingTop: insets.top + space[3], paddingBottom: insets.bottom + space[6], gap: space[4] }}
      data={list.items} numColumns={2} keyExtractor={(p) => p.id} columnWrapperStyle={s.col}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" initialNumToRender={8} windowSize={7}
      ListHeaderComponent={header}
      renderItem={({ item }) => <ProductCard product={item} width="47.5%" />}
      onEndReached={list.loadMore} onEndReachedThreshold={0.6}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void list.refresh()} tintColor={color.gold} />}
      ListEmptyComponent={list.loading ? <View style={s.skel}>{[0, 1].map((i) => <View key={i} style={s.skelRow}><Skeleton height={200} style={s.half} /><Skeleton height={200} style={s.half} /></View>)}</View>
        : list.error ? <ErrorState error={list.error} onRetry={() => void list.refresh()} />
        : <StateCard icon="search" title={t("discover.noResults")} body={t("discover.noResultsBody")} />}
      ListFooterComponent={(list.more ? <Text variant="caption" style={s.foot} accessibilityLiveRegion="polite">{t("common.moreLoading")}</Text> : list.error && list.items.length ? <ErrorState error={list.error} onRetry={list.loadMore} /> : null) ?? undefined}
    />
  );
}
const s = StyleSheet.create({
  head: { paddingHorizontal: space[4], gap: space[3] },
  filters: { flexDirection: "row" },
  grow: { flexGrow: 1 },
  wrapChips: { flexWrap: "wrap" },
  sort: { flexDirection: "row", alignItems: "center", gap: space[2], alignSelf: "flex-start", paddingHorizontal: space[3], borderRadius: 999, borderWidth: 1, borderColor: color.hair },
  chips: { gap: space[2], flexDirection: "row", alignItems: "center" },
  bleed: { marginHorizontal: -space[4] },
  wrap: { gap: space[2], flexDirection: "row", flexWrap: "wrap" },
  col: { justifyContent: "space-between", paddingHorizontal: space[4] },
  found: { gap: space[2] },
  ep: { paddingVertical: space[2], gap: 2, justifyContent: "center", borderTopWidth: 1, borderTopColor: color.hair },
  brand: { paddingHorizontal: space[3], justifyContent: "center", borderWidth: 1, borderColor: color.hair, borderRadius: 999 },
  skel: { gap: space[4], paddingHorizontal: space[4] },
  skelRow: { flexDirection: "row", justifyContent: "space-between" },
  half: { width: "47.5%" },
  foot: { textAlign: "center", padding: space[3] },
});
