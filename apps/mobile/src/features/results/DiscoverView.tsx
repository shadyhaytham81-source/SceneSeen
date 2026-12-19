import { ActivityIndicator, StyleSheet, View } from "react-native";
import { objectLabel } from "@sceneseen/api-client";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Frame } from "../../components/Frame";
import { Icon } from "../../components/Icon";
import { SimilarCarousel } from "./SimilarCarousel";
import { displayNames, pickDiscoverItem, sameSentence } from "../../lib/discover";
import type { DiscoverItem } from "../../lib/region";
import { useT } from "../../i18n";
import { color, radius, space } from "../../theme";

export interface DiscoverProps {
  items: DiscoverItem[]; scanId: string; selected?: string | null; onSelect: (id: string) => void; active?: boolean;
  photoUri?: string | null; onScanAgain?: () => void; onPick?: () => void; onSelectArea?: () => void;
  /** An area search is running or failed (shown under the carousel so the sheet never jumps). */
  regionBusy?: boolean; regionError?: string | null;
}

/**
 * A scene we do not know, handled as a discovery and not as a failure: "Discover products from this scene". The viewer's own photo (above the sheet,
 * with a box on each item) is the map; here the selected item gets its own Similar carousel. Exact never appears: nobody confirmed these items.
 */
export function DiscoverView({ items, scanId, selected, onSelect, active = true, photoUri, onScanAgain, onPick, onSelectArea, regionBusy, regionError }: DiscoverProps) {
  const { t, locale } = useT();
  const cur = pickDiscoverItem(items, selected);
  const names = displayNames(items, (d) => (d.mine ? d.label : objectLabel(d.label, locale)));
  return (
    <View style={s.col} testID="discover">
      <View style={s.head}>
        <Text variant="title" accessibilityRole="header">{t("discover.fromScene")}</Text>
        <Text variant="caption">{items.length ? t("discover.body") : t("discover.nothingBody")}</Text>
      </View>
      <View style={s.actions}>
        {onScanAgain ? <Button title={t("scan.again")} icon="camera" onPress={onScanAgain} testID="scan-again-result" /> : null}
        {onSelectArea ? <Button title={t("region.select")} icon="crop" kind="secondary" onPress={onSelectArea} testID="select-area" /> : null}
      </View>
      {photoUri ? <Frame uri={photoUri} title={t("result.photo")} decorative /> : null}
      {items.length ? (
        <View style={s.col}>
          <Text variant="heading" accessibilityRole="header">{t("discover.items")}</Text>
          <View style={s.chips} accessibilityRole="radiogroup" accessibilityLabel={t("sim.pickItem")}>
            {items.map((d) => <Chip key={d.id} label={names[d.id] ?? d.label} selected={d.id === cur?.id} onPress={() => onSelect(d.id)} />)}
          </View>
          {cur ? (
            cur.similar.length
              ? <SimilarCarousel key={cur.id} items={cur.similar} ctx={{ scan_id: scanId, object_id: cur.id }} active={active} />
              : (
                <View style={s.note} accessible testID="no-close-match">
                  <Icon name="search" size={20} tone={color.muted} />
                  <View style={s.noteText}>
                    <Text variant="bodyStrong">{t("discover.noMatch")}</Text>
                    <Text variant="caption">{cur.message && !sameSentence(cur.message, t("discover.noMatch")) ? cur.message : t("discover.noMatchBody")}</Text>
                  </View>
                </View>
              )
          ) : null}
        </View>
      ) : (
        <View style={s.note} accessible testID="nothing-found">
          <Icon name="search" size={20} tone={color.muted} />
          <View style={s.noteText}><Text variant="bodyStrong">{t("discover.nothing")}</Text></View>
        </View>
      )}
      {regionBusy ? <View style={s.busy} accessibilityLiveRegion="polite"><ActivityIndicator color={color.gold} /><Text variant="caption">{t("region.searching")}</Text></View> : null}
      {regionError ? <Text variant="caption" tone={color.stop} accessibilityLiveRegion="polite" testID="region-error">{regionError}</Text> : null}
      {onPick ? <Button title={t("result.pick")} kind="ghost" onPress={onPick} /> : null}
    </View>
  );
}
const s = StyleSheet.create({
  col: { gap: space[4] },
  head: { gap: space[1] },
  actions: { gap: space[2] },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space[2] },
  note: { flexDirection: "row", alignItems: "flex-start", gap: space[3], padding: space[3], borderRadius: radius.card, backgroundColor: color.raised },
  noteText: { flex: 1, gap: 2 },
  busy: { flexDirection: "row", alignItems: "center", gap: space[2] },
});
