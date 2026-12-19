import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Link } from "expo-router";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { objectLabel, timecode, type Product, type Scan, type ScanCandidate, type SceneObject } from "@sceneseen/api-client";
import { Text } from "../components/Text";
import { Button } from "../components/Button";
import { Frame } from "../components/Frame";
import { Pressy } from "../components/Pressy";
import { StateCard } from "../components/Async";
import { showTitle } from "../components/ShowCard";
import { ExactCard } from "./results/ExactCard";
import { SimilarCarousel } from "./results/SimilarCarousel";
import { ObjectSelector } from "./results/ObjectSelector";
import { DiscoverView } from "./results/DiscoverView";
import { discoverItems } from "../lib/discover";
import type { DiscoverItem } from "../lib/region";
import { objectView, isUnknownObject } from "../lib/sections";
import { tap } from "../lib/haptics";
import { useT } from "../i18n";
import { color, radius, space } from "../theme";

export interface ResultsProps {
  scan: Scan; photoUri?: string | null; busy?: boolean; selected?: string; onSelect?: (instanceId: string) => void; active?: boolean;
  onChoose?: (c: ScanCandidate) => void; onPick?: () => void; onRetake?: () => void;
  /** Areas the viewer selected on an unknown scene's photo (a known scene gets them as extra objects instead). */
  extraItems?: DiscoverItem[]; onSelectArea?: () => void; regionBusy?: boolean; regionError?: string | null;
}
/** Similar products spotted in the user's own photo (never Exact: nobody confirmed them). */
export const detectedSimilar = (scan: Scan): Product[] => scan.detected_items.flatMap((d) => d.similar.map((s) => s.product));

/** The content of the results sheet, one layout per outcome. Same component on the scan history page. */
export function ResultsView({ scan, photoUri, busy, selected, onSelect, onChoose, onPick, onRetake, active = true, extraItems, onSelectArea, regionBusy, regionError }: ResultsProps) {
  const { t, locale, isRTL } = useT();
  const fromPhoto = detectedSimilar(scan);
  const objects = scan.scene?.objects ?? [];
  const [own, setOwn] = useState<string | null>(null);
  const current = objects.find((o) => o.instance_id === (selected ?? own)) ?? objects[0] ?? null;
  const select = (id: string) => { setOwn(id); onSelect?.(id); };
  const ep = scan.episode;
  const sub = ep ? `${showTitle(ep.show, locale)} · ${t("common.episodeShort", { season: ep.season, episode: ep.number })}` : "";
  const view = current ? objectView(current, fromPhoto) : null;
  const ctx = { scan_id: scan.id, scene_id: scan.scene?.id, episode_id: ep?.id, object_id: current?.instance_id };

  const swipe = usePanGesture({
    runOnJS: true, activeOffsetX: [-24, 24], failOffsetY: [-14, 14],
    onDeactivate: (e) => {
      if (objects.length < 2 || !current) return;
      const dir = (e.translationX + e.velocityX * 0.1 < -48 ? 1 : e.translationX + e.velocityX * 0.1 > 48 ? -1 : 0) * (isRTL ? -1 : 1);
      const i = objects.findIndex((o) => o.instance_id === current.instance_id) + dir;
      if (dir && i >= 0 && i < objects.length) { tap(); select(objects[i]!.instance_id); }
    },
  });

  if (scan.outcome === "unknown") {
    return (
      <DiscoverView items={[...discoverItems(scan), ...(extraItems ?? [])]} scanId={scan.id} selected={selected ?? own} onSelect={select} active={active} photoUri={photoUri}
        onScanAgain={onRetake} onPick={onPick} onSelectArea={onSelectArea} regionBusy={regionBusy} regionError={regionError} />
    );
  }

  if (scan.outcome === "ambiguous") {
    return (
      <View style={s.col}>
        <View style={{ gap: space[1] }}>
          <Text variant="title" accessibilityRole="header">{t("result.ambiguous")}</Text>
          <Text variant="caption">{t("result.ambiguousBody")}</Text>
        </View>
        <View style={s.actions}>
          {scan.candidates.map((c, i) => {
            const where = `${t("common.episodeShort", { season: c.season, episode: c.episode })}${c.scene_number ? ` · ${t("common.scene", { n: c.scene_number })}` : ""}`;
            return (
              <Pressy key={`${c.episode_id}${c.scene_id}${i}`} role="button" label={`${c.show_title} · ${where}`} busy={busy} onPress={() => onChoose?.(c)} style={s.cand}>
                <View style={{ flex: 1 }}>
                  <Text variant="bodyStrong">{c.show_title}</Text>
                  <Text variant="caption">{where}</Text>
                </View>
                <Text variant="time">{timecode(c.time)}</Text>
              </Pressy>
            );
          })}
          <Button title={t("result.pick")} kind="secondary" onPress={onPick} />
        </View>
      </View>
    );
  }

  // recognised or manual
  return (
    <View style={s.col}>
      {photoUri ? <Frame uri={photoUri} title={t("result.photo")} decorative /> : null}
      <Header object={current} sub={sub} fallback={ep ? showTitle(ep.show, locale) : t("result.recognised")} manual={scan.outcome === "manual"} time={scan.scene ? timecode(scan.scene.start) : undefined} />
      {scan.detection_note ? <Text variant="caption">{scan.detection_note}</Text> : null}
      {objects.length > 1 && current ? <ObjectSelector objects={objects} selected={current.instance_id} onSelect={select} /> : null}
      {view && current ? (
        <GestureDetector gesture={swipe}>
          <View style={s.col} key={current.instance_id}>
            {view.exact ? <ExactCard exact={view.exact} episodeId={ep?.id} ctx={ctx} active={active} /> : null}
            {view.brand ? (
              <View style={s.note} accessible>
                <Text variant="bodyStrong">{view.brand.brand}</Text>
                <Text variant="caption">{t("result.brandOnly")}. {t("label.exactBrandOnly")}</Text>
              </View>
            ) : null}
            {isUnknownObject(view) ? (
              <View style={s.note} testID={isSelection(current.instance_id) ? "no-close-match" : undefined}>
                <Text variant="bodyStrong">{isSelection(current.instance_id) ? t("discover.noMatch") : t("result.unknownItem")}</Text>
                <Text variant="caption">{isSelection(current.instance_id) ? t("discover.noMatchBody") : t("result.unknownItemBody")}</Text>
              </View>
            ) : null}
            <SimilarCarousel items={view.similar} ctx={ctx} active={active} />
          </View>
        </GestureDetector>
      ) : <StateCard icon="film" title={t("result.noExact")} />}
      <View style={s.actions}>
        {scan.scene ? <Link href={{ pathname: "/scenes/[id]", params: { id: scan.scene.id } }} asChild><Button title={t("result.viewScene")} kind="secondary" /></Link> : null}
        {ep ? <Link href={{ pathname: "/episodes/[id]", params: { id: ep.id } }} asChild><Button title={t("result.viewEpisode")} kind="secondary" /></Link> : null}
        {onSelectArea ? <Button title={t("region.select")} icon="crop" kind="secondary" onPress={onSelectArea} testID="select-area" /> : null}
        {regionBusy ? <Text variant="caption" accessibilityLiveRegion="polite">{t("region.searching")}</Text> : null}
        {regionError ? <Text variant="caption" tone={color.stop} accessibilityLiveRegion="polite" testID="region-error">{regionError}</Text> : null}
        <Button title={t("result.retake")} kind="ghost" onPress={onRetake} />
      </View>
    </View>
  );
}

function Header({ object, sub, fallback, manual, time }: { object: SceneObject | null; sub: string; fallback: string; manual: boolean; time?: string }) {
  const { t, locale } = useT();
  const name = object ? objectLabel(object.label, locale) : "";
  const title = object ? (isSelection(object.instance_id) ? name : t("result.objectFrom", { label: name.charAt(0).toUpperCase() + name.slice(1) })) : fallback;
  return (
    <View style={s.header}>
      {object ? <Frame uri={object.crop_url} title={object.label} aspect={1} width={44} decorative round={10} /> : null}
      <View style={s.hText}>
        <Text variant="heading" accessibilityRole="header" numberOfLines={2}>{title}</Text>
        <Text variant="caption" numberOfLines={2}>{manual ? `${t("result.manual")} · ` : ""}{sub}{time ? ` · ${time}` : ""}</Text>
      </View>
    </View>
  );
}
/** "Your selection" objects are made on the phone (lib/region.ts regionAsObject) and carry a local id. */
const isSelection = (id: string) => id.startsWith("region-");
const s = StyleSheet.create({
  col: { gap: space[4] },
  header: { flexDirection: "row", alignItems: "center", gap: space[3] },
  hText: { flex: 1, gap: 2 },
  actions: { gap: space[2] },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space[2] },
  note: { gap: 2, padding: space[3], borderRadius: radius.card, backgroundColor: color.raised },
  cand: { flexDirection: "row", alignItems: "center", gap: space[3], padding: space[3], borderRadius: radius.card, backgroundColor: color.raised, borderWidth: 1, borderColor: color.hair },
});
