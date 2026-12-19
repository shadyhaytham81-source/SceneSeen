import { useState } from "react";
import { Share, StyleSheet, View } from "react-native";
import Animated, { FadeIn, ReduceMotion } from "react-native-reanimated";
import { Link, Stack, useLocalSearchParams, useRouter } from "expo-router";
import { money, timecode, type Label } from "@sceneseen/api-client";
import { Screen, Pad } from "../../src/components/Screen";
import { Text } from "../../src/components/Text";
import { ProductMat } from "../../src/components/ProductMat";
import { Button } from "../../src/components/Button";
import { Chip } from "../../src/components/Chip";
import { Pressy } from "../../src/components/Pressy";
import { Async } from "../../src/components/Async";
import { Section } from "../../src/components/Section";
import { ProductRow } from "../../src/components/ProductRow";
import { SimilarPill, ExactPill, DemoPill } from "../../src/components/Pills";
import { showTitle } from "../../src/components/ShowCard";
import { useProduct } from "../../src/lib/queries";
import { useSaved } from "../../src/lib/saved";
import { openStore } from "../../src/lib/shop";
import { WEB_URL } from "../../src/config";
import { useDemo } from "../../src/lib/demo";
import { useT } from "../../src/i18n";
import { color, space } from "../../src/theme";

export default function ProductScreen() {
  const p = useLocalSearchParams<{ id: string; label?: string; episode?: string; scan?: string; object?: string; rank?: string }>();
  const rank = p.rank !== undefined && Number.isFinite(Number(p.rank)) ? Number(p.rank) : undefined;
  const id = String(p.id);
  const label: Label | undefined = p.label === "exact" || p.label === "similar" ? p.label : undefined;
  const episode = p.episode ? String(p.episode) : undefined;
  const { t, locale } = useT();
  const router = useRouter();
  const q = useProduct(id, { episode_id: episode, label });
  const saved = useSaved();
  const demo = useDemo();
  const [img, setImg] = useState(0);
  const [variant, setVariant] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  return (
    <Screen onRefresh={q.refetch} refreshing={q.refreshing} gap={space[4]}>
      <Async q={q}>
        {(pr) => {
          const images = pr.images.length ? pr.images : pr.image_url ? [pr.image_url] : [];
          const v = pr.variants.find((x) => x.id === variant);
          const price = money(v?.price ?? pr.price, pr.currency, locale);
          const isSaved = saved.ids.has(pr.id);
          const onSave = async () => {
            if (!saved.signedIn) { setNote(t("product.signInToSave")); router.push("/auth"); return; }
            try { await saved.toggle(pr, { label }); setNote(null); } catch (e) { setNote(e instanceof Error ? e.message : null); }
          };
          const onShare = () => void Share.share({ message: `${t("product.shareMessage", { title: pr.title })} ${WEB_URL}/products/${pr.id}`, url: `${WEB_URL}/products/${pr.id}` }).catch(() => {});
          return (
            <>
              <Stack.Screen options={{ title: pr.brand.name }} />
              <Animated.View entering={FadeIn.duration(250).reduceMotion(ReduceMotion.System)}>
                <ProductMat images={images} title={pr.title} onIndex={setImg} />
                {images.length > 1 ? <View style={s.dots} accessible={false}>{images.map((_, i) => <View key={i} style={[s.dot, i === img && s.dotOn]} />)}</View> : null}
              </Animated.View>
              <Pad gap={space[2]}>
                <Link href={{ pathname: "/brands/[slug]", params: { slug: pr.brand.slug } }} asChild><Pressy role="link" label={pr.brand.name} style={{ justifyContent: "center" }}><Text variant="kicker">{pr.brand.name}</Text></Pressy></Link>
                <Text variant="display" accessibilityRole="header">{pr.title}</Text>
                <View style={s.priceRow}>
                  {price ? <Text variant="title" style={s.price}>{price}</Text> : null}
                  {pr.compare_at_price && pr.compare_at_price > (pr.price ?? 0) ? <Text variant="caption" style={s.was}>{money(pr.compare_at_price, pr.currency, locale)}</Text> : null}
                </View>
                {label === "similar" ? <><SimilarPill /><Text variant="caption">{t("label.similarNote")}</Text></> : label === "exact" ? <View style={s.pills}><ExactPill />{demo ? <DemoPill /> : null}</View> : null}
                {pr.available ? <Text variant="caption">{t("product.listed")}</Text> : <Text variant="caption" tone={color.stop}>{t("product.unavailable")}</Text>}
              </Pad>
              {pr.variants.length ? (
                <Pad gap={space[2]}>
                  <Text variant="heading">{t("product.variants")}</Text>
                  <View style={s.wrap} accessibilityRole="radiogroup">
                    {pr.variants.map((x) => <Chip key={x.id} label={[x.name, x.color, x.size].filter(Boolean).filter((a, i, arr) => arr.indexOf(a) === i).join(" · ")} selected={variant === x.id} onPress={() => setVariant(variant === x.id ? null : x.id)} />)}
                  </View>
                </Pad>
              ) : null}
              <Pad gap={space[2]}>
                <Button title={t("result.shop")} icon="shopping-bag" onPress={() => void openStore(pr.id, { episode, label, scan: p.scan ? String(p.scan) : undefined, object: p.object ? String(p.object) : undefined, rank })} />
                <View style={s.actions}>
                  <Button title={isSaved ? t("common.saved") : t("common.save")} kind="secondary" icon="bookmark" onPress={() => void onSave()} style={s.half} label={`${isSaved ? t("common.saved") : t("common.save")}: ${pr.title}`} />
                  <Button title={t("common.share")} kind="secondary" icon="share" onPress={onShare} style={s.half} />
                </View>
                {note ? <Text variant="caption" tone={color.stop} accessibilityLiveRegion="polite">{note}</Text> : null}
              </Pad>
              {pr.description ? <Pad gap={space[1]}><Text variant="heading">{t("product.description")}</Text><Text variant="body" tone={color.muted}>{pr.description}</Text></Pad> : null}
              {pr.verified_in.length ? (
                <Section title={t("product.verifiedIn")}>
                  <Pad gap={0}>
                    {pr.verified_in.map((x) => (
                      <Link key={x.episode.id} href={{ pathname: "/episodes/[id]", params: { id: x.episode.id } }} asChild>
                        <Pressy role="link" label={`${showTitle(x.show, locale)}, ${t("common.episodeShort", { season: x.episode.season, episode: x.episode.number })}`} style={s.verified}>
                          <Text variant="bodyStrong" style={{ flex: 1 }}>{showTitle(x.show, locale)} {"·"} {t("common.episodeShort", { season: x.episode.season, episode: x.episode.number })}</Text>
                          {x.episode.duration ? <Text variant="time" tone={color.muted}>{timecode(x.episode.duration)}</Text> : null}
                        </Pressy>
                      </Link>
                    ))}
                  </Pad>
                </Section>
              ) : null}
              {pr.more.length ? <Section title={t("product.more", { brand: pr.brand.name })}><ProductRow items={pr.more} /></Section> : null}
            </>
          );
        }}
      </Async>
    </Screen>
  );
}
const s = StyleSheet.create({
  pills: { flexDirection: "row", alignItems: "center", gap: space[2] },
  dots: { flexDirection: "row", justifyContent: "center", gap: space[2], marginTop: space[2] },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.hair }, dotOn: { backgroundColor: color.text },
  priceRow: { flexDirection: "row", alignItems: "baseline", gap: space[3] }, price: { fontWeight: "800" }, was: { textDecorationLine: "line-through" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space[2] },
  actions: { flexDirection: "row", gap: space[2] }, half: { flex: 1 },
  verified: { flexDirection: "row", alignItems: "center", gap: space[2], paddingVertical: space[3], borderTopWidth: 1, borderTopColor: color.hair },
});
