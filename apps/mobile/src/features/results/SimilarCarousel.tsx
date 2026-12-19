import { useMemo, useRef, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";

/** The part of FlatList's ViewToken that is used here (the type is not exported by react-native). */
interface ViewToken { item: unknown; isViewable: boolean }
import { useRouter } from "expo-router";
import { money, type Product } from "@sceneseen/api-client";
import { Text } from "../../components/Text";
import { Frame } from "../../components/Frame";
import { Pressy } from "../../components/Pressy";
import { Chip } from "../../components/Chip";
import { Icon } from "../../components/Icon";
import { SaveMark } from "../../components/SaveMark";
import { SimilarPill } from "../../components/Pills";
import { useT } from "../../i18n";
import { useSaved } from "../../lib/saved";
import { useExposure } from "../../lib/useExposure";
import { applyFilter, brandsOf, NO_FILTER, priceCaps, type SimilarFilter } from "../../lib/similarFilter";
import type { RecContext } from "../../lib/events";
import { color, radius, space } from "../../theme";

const CARD = 148, GAP = space[3];

/**
 * "Similar alternatives" for one object: a snapping horizontal carousel of real product pictures with name, brand and price (or "not available").
 * Optional brand and price filters appear only when the list is long and varied enough to need them. Impressions follow the visibility rule:
 * a card must be at least 50 % visible for 1 s (see lib/events createExposure). `active` is false while the sheet is closed.
 */
export function SimilarCarousel({ items, ctx, active = true, title }: { items: Product[]; ctx: RecContext; active?: boolean; title?: string }) {
  const { t, locale } = useT();
  const router = useRouter();
  const saved = useSaved();
  const [f, setF] = useState<SimilarFilter>(NO_FILTER);
  const ex = useExposure(`${ctx.scan_id ?? ""}|${ctx.object_id ?? ""}`);
  const brands = useMemo(() => brandsOf(items), [items]);
  const caps = useMemo(() => priceCaps(items), [items]);
  const showFilters = items.length >= 4 && (brands.length > 1 || caps.length > 0);
  const shown = useMemo(() => applyFilter(items, f), [items, f]);

  // The pair must stay the same object for the life of the list (FlatList does not allow changing it).
  const live = useRef({ items, ctx, active });
  live.current = { items, ctx, active };
  const pairs = useRef([{
    viewabilityConfig: { itemVisiblePercentThreshold: 50 },
    onViewableItemsChanged: ({ changed }: { changed: ViewToken[] }) => {
      for (const c of changed) {
        const p = c.item as Product | undefined;
        if (!p) continue;
        const id = `sim:${p.id}`;
        if (c.isViewable && live.current.active) ex.begin(id, { ...live.current.ctx, product_id: p.id, rec_type: "similar", rank: live.current.items.findIndex((x) => x.id === p.id) + 1 });
        else ex.end(id);
      }
    },
  }]).current;

  if (!items.length) return null;
  const params = (p: Product) => ({ id: p.id, label: "similar", ...(ctx.episode_id ? { episode: ctx.episode_id } : {}), ...(ctx.scan_id ? { scan: ctx.scan_id } : {}), ...(ctx.object_id ? { object: ctx.object_id } : {}), rank: String(items.findIndex((x) => x.id === p.id) + 1) });
  const save = (p: Product) => { if (!saved.signedIn) { router.push("/auth"); return; } void saved.toggle(p, { label: "similar" }).catch(() => {}); };
  return (
    <View style={s.wrap} testID="similar-row">
      <View style={s.head}>
        <Text variant="heading" accessibilityRole="header" style={s.title}>{title ?? t("result.similarAlt")}</Text>
        <SimilarPill />
      </View>
      {showFilters ? (
        <View style={s.filters}>
          {brands.length > 1 ? (
            <FlatList horizontal data={[{ id: "", name: t("sim.allBrands"), n: 0 }, ...brands]} keyExtractor={(b) => b.id || "all"} showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}
              accessibilityRole="radiogroup" accessibilityLabel={t("sim.brandFilter")}
              renderItem={({ item: b }) => <Chip label={b.name} selected={(f.brand ?? "") === b.id} onPress={() => setF((x) => ({ ...x, brand: b.id || null }))} />} />
          ) : null}
          {caps.length ? (
            <FlatList horizontal data={[null, ...caps]} keyExtractor={(c) => String(c ?? "any")} showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}
              accessibilityRole="radiogroup" accessibilityLabel={t("sim.priceFilter")}
              renderItem={({ item: c }) => <Chip label={c == null ? t("sim.anyPrice") : t("sim.upTo", { price: money(c, items[0]?.currency ?? "EGP", locale) ?? String(c) })} selected={f.maxPrice === c} onPress={() => setF((x) => ({ ...x, maxPrice: c }))} />} />
          ) : null}
        </View>
      ) : null}
      {shown.length === 0 ? <Text variant="caption">{t("sim.none")}</Text> : (
        <FlatList horizontal data={shown} keyExtractor={(p) => p.id} showsHorizontalScrollIndicator={false} contentContainerStyle={s.rail}
          snapToInterval={CARD + GAP} decelerationRate="fast" snapToAlignment="start" initialNumToRender={3} windowSize={5}
          viewabilityConfigCallbackPairs={pairs}
          renderItem={({ item: p }) => {
            const price = money(p.price, p.currency, locale);
            const isSaved = saved.ids.has(p.id);
            return (
              <View style={s.card} testID="similar-card">
                <Pressy label={`${p.title}, ${p.brand.name}${price ? `, ${price}` : ""}${p.available ? "" : `, ${t("sim.unavailable")}`}. ${t("label.similarNote")}`} role="link" style={s.open}
                  onPress={() => router.push({ pathname: "/products/[id]", params: params(p) })}>
                  <Frame uri={p.image_url} title={p.title} aspect={4 / 5} decorative round={radius.frame} />
                  <Text variant="label" numberOfLines={2} tone={color.text} style={s.name}>{p.title}</Text>
                  <Text variant="caption" numberOfLines={1} style={s.sub}>{p.brand.name}</Text>
                  {price ? <Text variant="price" style={s.price}>{price}</Text> : null}
                  {!p.available ? <Text variant="caption" tone={color.muted} style={s.sub}>{t("sim.unavailable")}</Text> : null}
                </Pressy>
                <Pressy label={`${isSaved ? t("common.saved") : t("common.save")}: ${p.title}`} role="switch" selected={isSaved} haptic={false} onPress={() => save(p)} style={s.save}>
                  <View style={s.dim}><Icon name="bookmark" size={16} tone={color.text} /></View>
                  <SaveMark saved={isSaved} />
                </Pressy>
              </View>
            );
          }} />
      )}
      <Text variant="caption" style={s.foot}>{t("result.similarFoot")}</Text>
    </View>
  );
}
const s = StyleSheet.create({
  wrap: { gap: space[3] },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space[2], flexWrap: "wrap" },
  title: { flexShrink: 1 },
  filters: { gap: space[2] },
  chips: { gap: space[2] },
  rail: { gap: GAP },
  card: { width: CARD },
  open: { padding: 0, gap: 2, alignItems: "stretch" },
  name: { fontSize: 13, lineHeight: 17, marginTop: space[1] },
  sub: { fontSize: 12, lineHeight: 16 },
  price: { fontSize: 13, lineHeight: 18 },
  save: { position: "absolute", top: 0, end: 0, width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  dim: { position: "absolute", top: 8, end: 8, width: 28, height: 28, borderRadius: 14, backgroundColor: "rgba(9,9,9,.6)", alignItems: "center", justifyContent: "center" },
  foot: { fontSize: 12, lineHeight: 17 },
});
