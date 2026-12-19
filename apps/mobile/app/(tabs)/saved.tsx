import { Screen } from "../../src/components/Screen";
import { Text } from "../../src/components/Text";
import { Async, StateCard } from "../../src/components/Async";
import { ProductGrid } from "../../src/components/ProductRow";
import { SignInPrompt } from "../../src/components/SignInPrompt";
import { useSaved } from "../../src/lib/saved";
import { useT } from "../../src/i18n";
import { View } from "react-native";
import { space } from "../../src/theme";

export default function Saved() {
  const { t } = useT();
  const saved = useSaved();
  return (
    <Screen top onRefresh={saved.signedIn ? saved.query.refetch : undefined} refreshing={saved.query.refreshing}>
      <View style={{ paddingHorizontal: space[4] }}><Text variant="display" accessibilityRole="header">{t("saved.title")}</Text></View>
      {!saved.signedIn ? <SignInPrompt icon="bookmark" text={t("saved.guest")} /> : (
        <Async q={saved.query}>
          {(d) => d.items.length ? <ProductGrid items={d.items} /> : <StateCard icon="bookmark" title={t("saved.empty")} body={t("saved.emptyBody")} />}
        </Async>
      )}
    </Screen>
  );
}
