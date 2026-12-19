import { Screen } from "../src/components/Screen";
import { Section } from "../src/components/Section";
import { Async } from "../src/components/Async";
import { ProductRow } from "../src/components/ProductRow";
import { ShowCard } from "../src/components/ShowCard";
import { chunk } from "../src/components/ProductRow";
import { View } from "react-native";
import { useHome, useShows } from "../src/lib/queries";
import { useT } from "../src/i18n";
import { space } from "../src/theme";

export default function Trending() {
  const { t } = useT();
  const shows = useShows(30);
  const home = useHome();
  return (
    <Screen onRefresh={async () => { await Promise.all([shows.refetch(), home.refetch()]); }} refreshing={shows.refreshing}>
      <Async q={shows}>
        {(d) => (
          <Section title={t("home.trendingShows")}>
            {chunk(d.items, 2).map((pair, i) => (
              <View key={i} style={{ flexDirection: "row", gap: space[4], paddingHorizontal: space[4] }}>{pair.map((s) => <ShowCard key={s.id} show={s} width={150} />)}</View>
            ))}
          </Section>
        )}
      </Async>
      {home.data?.trending.length ? <Section title={t("home.trending")}><ProductRow items={home.data.trending} /></Section> : null}
    </Screen>
  );
}
