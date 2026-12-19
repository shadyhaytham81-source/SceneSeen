import { View } from "react-native";
import { Link, Stack, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Screen, Pad } from "../../src/components/Screen";
import { Text } from "../../src/components/Text";
import { Frame } from "../../src/components/Frame";
import { Button } from "../../src/components/Button";
import { Pressy } from "../../src/components/Pressy";
import { Async } from "../../src/components/Async";
import { Section } from "../../src/components/Section";
import { ProductGrid } from "../../src/components/ProductRow";
import { useBrand } from "../../src/lib/queries";
import { usePaged } from "../../src/lib/cache";
import { api } from "../../src/lib/api";
import { useT } from "../../src/i18n";
import { color, space } from "../../src/theme";

export default function BrandScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { t } = useT();
  const q = useBrand(String(slug));
  const products = usePaged(`brand-products:${slug}`, (offset) => api.discover.products({ brand: String(slug), limit: 12, offset }), 12);
  return (
    <Screen onRefresh={async () => { await Promise.all([q.refetch(), products.refresh()]); }} refreshing={q.refreshing}>
      <Async q={q}>
        {(b) => (
          <>
            <Stack.Screen options={{ title: b.name }} />
            <Pad>
              <View style={{ flexDirection: "row", gap: space[3], alignItems: "center" }}>
                <Frame uri={b.logo_url} title={b.name} aspect={1} width={72} fit="contain" decorative />
                <View style={{ flex: 1 }}>
                  <Text variant="display" accessibilityRole="header">{b.name}</Text>
                  <Text variant="caption">{t("brand.products", { n: b.product_count })}</Text>
                </View>
              </View>
              {b.description ? <Text variant="body" tone={color.muted}>{b.description}</Text> : null}
              {b.website ? <Button title={t("brand.website")} kind="secondary" icon="external-link" onPress={() => void WebBrowser.openBrowserAsync(b.website!)} /> : null}
            </Pad>
            {b.appears_in.length ? (
              <Section title={t("brand.appearsIn")}>
                <Pad gap={space[2]}>
                  {b.appears_in.map((a) => (
                    <View key={a.show} style={{ gap: space[1] }}>
                      <Text variant="bodyStrong">{a.show}</Text>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space[2] }}>
                        {a.episodes.map((e) => (
                          <Link key={e.episode_id} href={{ pathname: "/episodes/[id]", params: { id: e.episode_id } }} asChild>
                            <Pressy role="link" label={`${a.show} ${t("common.episodeShort", { season: e.season, episode: e.episode })}`} style={{ paddingHorizontal: space[3], justifyContent: "center", borderWidth: 1.5, borderColor: color.hair, borderRadius: 999 }}>
                              <Text variant="label" tone={color.text}>{t("common.episodeShort", { season: e.season, episode: e.episode })}</Text>
                            </Pressy>
                          </Link>
                        ))}
                      </View>
                    </View>
                  ))}
                </Pad>
              </Section>
            ) : null}
          </>
        )}
      </Async>
      {products.items.length ? <Section title={t("discover.products")}><ProductGrid items={products.items} /></Section> : null}
      {products.hasMore ? <Pad><Button title={t("common.seeAll")} kind="secondary" busy={products.more} onPress={products.loadMore} /></Pad> : null}
    </Screen>
  );
}
