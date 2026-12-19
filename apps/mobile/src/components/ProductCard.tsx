import { Link, useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { money, type Label, type Product } from "@sceneseen/api-client";
import { Frame } from "./Frame";
import { Text } from "./Text";
import { Pressy } from "./Pressy";
import { SaveMark } from "./SaveMark";
import { color, ratio, space } from "../theme";
import { useT } from "../i18n";
import { useSaved } from "../lib/saved";

export interface ProductCardProps { product: Product; label?: Label; episodeId?: string; width?: number | `${number}%`; aspect?: number }
export function productLabel(p: Product, locale: string, t: (k: "label.similarNote") => string, label?: Label) {
  const price = money(p.price, p.currency, locale);
  return [p.title, p.brand.name, price, label === "similar" ? t("label.similarNote") : ""].filter(Boolean).join(", ");
}
/**
 * A product as the film shows it: the picture, the name, the price. No card around it.
 * Long press saves (signed in) with a haptic; screen readers get a "Save" action.
 */
export function ProductCard({ product: p, label, episodeId, width = "100%", aspect = ratio.product }: ProductCardProps) {
  const { t, locale } = useT();
  const router = useRouter();
  const saved = useSaved();
  const price = money(p.price, p.currency, locale);
  const was = p.compare_at_price && p.compare_at_price > (p.price ?? 0) ? money(p.compare_at_price, p.currency, locale) : null;
  const isSaved = saved.ids.has(p.id);
  const save = () => { if (!saved.signedIn) { router.push("/auth"); return; } void saved.toggle(p, { label }).catch(() => {}); };
  return (
    <View style={{ width }}>
      <Link href={{ pathname: "/products/[id]", params: { id: p.id, ...(label ? { label } : {}), ...(episodeId ? { episode: episodeId } : {}) } }} asChild>
        <Pressy label={productLabel(p, locale, t, label)} role="link" style={s.card} onLongPress={save} delayLongPress={380}
          accessibilityActions={[{ name: "save", label: isSaved ? t("common.saved") : t("common.save") }]} onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === "save") save(); }}>
          <View>
            <Frame uri={p.image_url} title={p.title} aspect={aspect} decorative />
            <SaveMark saved={isSaved} />
          </View>
          <Text variant="bodyStrong" numberOfLines={2} style={s.title}>{p.title}</Text>
          <Text variant="caption" numberOfLines={1}>{p.brand.name}</Text>
          <View style={s.priceRow}>
            {price ? <Text variant="price">{price}</Text> : null}
            {was ? <Text variant="caption" style={s.was}>{was}</Text> : null}
          </View>
          {label === "similar" ? <Text variant="label" tone={color.teal}>{t("label.similar")}</Text> : null}
        </Pressy>
      </Link>
    </View>
  );
}
const s = StyleSheet.create({
  card: { gap: 2, padding: 0 },
  title: { fontSize: 15, lineHeight: 20, marginTop: space[2] },
  priceRow: { flexDirection: "row", alignItems: "baseline", gap: space[2], flexWrap: "wrap" },
  was: { textDecorationLine: "line-through" },
});
