import { Link } from "expo-router";
import { FlatList, StyleSheet, View } from "react-native";
import { money, type Product } from "@sceneseen/api-client";
import { Text } from "../../components/Text";
import { Frame } from "../../components/Frame";
import { Pressy } from "../../components/Pressy";
import { SimilarPill } from "../../components/Pills";
import { useT } from "../../i18n";
import { useImpressions } from "../../lib/impressions";
import { color, space } from "../../theme";

/** "Similar alternatives": a teal pill and compact pictures in a horizontal rail, then the line that they are not the same item. */
export function SimilarRow({ items, episodeId, sceneId, title }: { items: Product[]; episodeId?: string; sceneId?: string; title?: string }) {
  const { t, locale } = useT();
  useImpressions(items.map((p) => p.id), { episode_id: episodeId, scene_id: sceneId, label: "similar" });
  if (!items.length) return null;
  return (
    <View style={s.wrap} testID="similar-row">
      <View style={s.head}>
        <Text variant="heading" accessibilityRole="header" style={s.title}>{title ?? t("result.similarAlt")}</Text>
        <SimilarPill />
      </View>
      <FlatList horizontal data={items} keyExtractor={(p) => p.id} showsHorizontalScrollIndicator={false} contentContainerStyle={s.rail} initialNumToRender={4} windowSize={5}
        renderItem={({ item: p }) => {
          const price = money(p.price, p.currency, locale);
          return (
            <Link href={{ pathname: "/products/[id]", params: { id: p.id, label: "similar", ...(episodeId ? { episode: episodeId } : {}) } }} asChild>
              <Pressy label={`${p.title}, ${p.brand.name}${price ? `, ${price}` : ""}. ${t("label.similarNote")}`} role="link" style={s.item}>
                <Frame uri={p.image_url} title={p.title} aspect={4 / 5} decorative round={10} />
                <Text variant="label" numberOfLines={2} tone={color.text} style={s.name}>{p.title}</Text>
                {price ? <Text variant="price" style={s.price}>{price}</Text> : null}
              </Pressy>
            </Link>
          );
        }} />
      <Text variant="caption" style={s.foot}>{t("result.similarFoot")}</Text>
    </View>
  );
}
const s = StyleSheet.create({
  wrap: { gap: space[3] },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space[2], flexWrap: "wrap" },
  title: { flexShrink: 1 },
  rail: { gap: space[3] },
  item: { width: 108, padding: 0, gap: 2 },
  name: { fontSize: 12, lineHeight: 16, marginTop: space[1] },
  price: { fontSize: 12, lineHeight: 16 },
  foot: { fontSize: 12, lineHeight: 17 },
});
