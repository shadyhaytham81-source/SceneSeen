import { useRouter } from "expo-router";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { money, type Exact } from "@sceneseen/api-client";
import { Text } from "../../components/Text";
import { Frame } from "../../components/Frame";
import { Pressy } from "../../components/Pressy";
import { DemoPill, ExactPill } from "../../components/Pills";
import { useT, type Key } from "../../i18n";
import { useEffect } from "react";
import { openStore } from "../../lib/shop";
import { useExposure } from "../../lib/useExposure";
import type { RecContext } from "../../lib/events";
import { useDemo } from "../../lib/demo";
import { color, radius, space } from "../../theme";

/**
 * The Exact card, as in the film: gold outline, picture left, the right column holds the gold "Exact match" pill, the real source in gold,
 * name, brand and variant, the price and a gold "Shop now" the full width of that column. Only rendered from an `exact` record.
 * Stacks (picture on top) on narrow screens and at large text sizes. Words never break: names wrap between words only.
 */
export function ExactCard({ exact, episodeId, ctx = {}, active = true }: { exact: Exact; episodeId?: string; ctx?: RecContext; active?: boolean }) {
  const { t, locale } = useT();
  const ex = useExposure(`${ctx.scan_id ?? ""}|${ctx.object_id ?? ""}|exact`);
  // The Exact card sits at the top of the sheet: it counts as seen after 1 s with the sheet open.
  useEffect(() => {
    if (active) ex.begin(`exact:${exact.product.id}`, { ...ctx, product_id: exact.product.id, rec_type: "exact", rank: 1 }); else ex.end(`exact:${exact.product.id}`);
    return () => ex.end(`exact:${exact.product.id}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, exact.product.id, ctx.scan_id, ctx.object_id]);
  const router = useRouter();
  const demo = useDemo();
  const { width, fontScale } = useWindowDimensions();
  const p = exact.product;
  const stack = width < 320 || fontScale > 1.3;
  const price = money(p.price, p.currency, locale);
  const who = t(`evidence.${exact.verified_by}` as Key);
  const sub = [exact.brand ?? p.brand.name, exact.variant].filter(Boolean).join(" · ");
  return (
    <View style={[s.card, stack && s.stack]} testID="exact-card">
      <Pressy label={`${t("label.exactMatch")}. ${who}. ${p.title}, ${sub}${price ? `, ${price}` : ""}`} role="link" style={stack ? s.picStack : s.pic}
        onPress={() => router.push({ pathname: "/products/[id]", params: { id: p.id, label: "exact", ...(episodeId ? { episode: episodeId } : {}), ...(ctx.scan_id ? { scan: ctx.scan_id } : {}), ...(ctx.object_id ? { object: ctx.object_id } : {}), rank: "1" } })}>
        <Frame uri={p.image_url} title={p.title} aspect={stack ? 16 / 10 : 4 / 5} decorative round={12} focus="top" />
      </Pressy>
      <View style={s.body}>
        <View style={s.pills}><ExactPill />{demo ? <DemoPill /> : null}</View>
        <Text variant="label" tone={color.gold} style={s.who}>{who}</Text>
        <Text variant="heading" numberOfLines={3} style={s.name}>{p.title}</Text>
        {sub ? <Text variant="caption" numberOfLines={2}>{sub}</Text> : null}
        {price ? <Text variant="price" style={s.price} numberOfLines={1}>{price}</Text> : null}
        <Pressy label={`${t("result.shop")}: ${p.title}`} onPress={() => void openStore(p.id, { episode: episodeId, label: "exact", scan: ctx.scan_id, object: ctx.object_id, rank: 1 })} style={s.shop}>
          <Text variant="bodyStrong" tone={color.goldInk}>{t("result.shop")}</Text>
        </Pressy>
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  card: { flexDirection: "row", gap: space[3], padding: space[3], borderRadius: radius.card, backgroundColor: color.raised, borderWidth: 2, borderColor: color.gold },
  stack: { flexDirection: "column" },
  pic: { width: "34%", minHeight: 0 }, picStack: { width: "100%", minHeight: 0 },
  body: { flex: 1, minWidth: 0, gap: 2, alignItems: "stretch" },
  pills: { flexDirection: "row", alignItems: "center", gap: space[2], flexWrap: "wrap" },
  who: { fontSize: 12, lineHeight: 16 },
  name: { marginTop: 2 },
  price: { fontSize: 17, lineHeight: 22, marginTop: space[1] },
  shop: { marginTop: space[2], alignItems: "center", justifyContent: "center", borderRadius: radius.pill, backgroundColor: color.gold, paddingHorizontal: space[3], minHeight: 44 },
});
