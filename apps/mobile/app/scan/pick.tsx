import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { timecode } from "@sceneseen/api-client";
import { Screen, Pad } from "../../src/components/Screen";
import { Text } from "../../src/components/Text";
import { Frame } from "../../src/components/Frame";
import { Button } from "../../src/components/Button";
import { Pressy } from "../../src/components/Pressy";
import { Async, StateCard } from "../../src/components/Async";
import { showTitle } from "../../src/components/ShowCard";
import { api } from "../../src/lib/api";
import { heldScan, updateHeld } from "../../src/lib/scanStore";
import { seed } from "../../src/lib/cache";
import { useEpisode, useShow, useShows } from "../../src/lib/queries";
import { useT } from "../../src/i18n";
import { color, radius, ratio, space } from "../../src/theme";

/**
 * Manual show -> episode -> scene picker. With a scan id it records the choice on that scan.
 * Without one (the recognition service answered 503, so there is no scan) it opens the episode or scene directly.
 */
export default function Pick() {
  const { scan } = useLocalSearchParams<{ scan?: string }>();
  const scanId = scan ? String(scan) : null;
  const { t, locale } = useT();
  const router = useRouter();
  const [slug, setSlug] = useState<string | null>(null);
  const [episodeId, setEpisodeId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const shows = useShows(30);
  const show = useShow(slug ?? "");
  const episode = useEpisode(episodeId ?? "");


  const finish = async (epId: string, sceneId: string | null) => {
    setErr(null);
    if (!scanId) { router.replace(sceneId ? { pathname: "/scenes/[id]", params: { id: sceneId } } : { pathname: "/episodes/[id]", params: { id: epId } }); return; }
    setBusy(true);
    try {
      const h = heldScan(scanId);
      const next = await api.scans.choose(scanId, { episode_id: epId, scene_id: sceneId }, h?.token ?? null);
      updateHeld(next); seed(`scan:${scanId}`, next);
      router.replace({ pathname: "/scan/[id]", params: { id: scanId } });
    } catch (e) { setErr(e instanceof Error ? e.message : t("state.error")); } finally { setBusy(false); }
  };
  const back = () => { if (episodeId) setEpisodeId(null); else if (slug) setSlug(null); else router.back(); };

  return (
    <Screen>
      <Pad gap={space[1]}>
        <Text variant="display" accessibilityRole="header">{episodeId ? t("pick.scene") : slug ? t("pick.episode") : t("pick.show")}</Text>
        {slug ? <Button title={t("common.back")} kind="ghost" icon="arrow-left" onPress={back} style={{ alignSelf: "flex-start" }} /> : null}
      </Pad>
      {err ? <Pad><Text variant="caption" tone={color.stop} accessibilityLiveRegion="polite">{err}</Text></Pad> : null}
      {!slug ? (
        <Async q={shows}>
          {(d) => d.items.length ? <Pad gap={space[2]}>{d.items.map((sh) => (
            <Pressy key={sh.id} role="button" label={showTitle(sh, locale)} onPress={() => setSlug(sh.slug)} style={s.row}>
              <Frame uri={sh.poster_url} title={sh.title} aspect={ratio.poster} width={56} decorative />
              <Text variant="bodyStrong" style={{ flex: 1 }}>{showTitle(sh, locale)}</Text>
            </Pressy>
          ))}</Pad> : <StateCard title={t("pick.empty")} />}
        </Async>
      ) : !episodeId ? (
        <Async q={show}>
          {(d) => <Pad gap={space[2]}>{d.seasons.flatMap((se) => se.episodes).map((e) => (
            <Pressy key={e.id} role="button" label={`${t("common.episodeShort", { season: e.season, episode: e.number })}, ${e.title}`} onPress={() => setEpisodeId(e.id)} style={s.row}>
              <Text variant="label">{t("common.episodeShort", { season: e.season, episode: e.number })}</Text>
              <Text variant="bodyStrong" style={{ flex: 1 }}>{e.title}</Text>
            </Pressy>
          ))}</Pad>}
        </Async>
      ) : (
        <Async q={episode}>
          {(ep) => (
            <Pad gap={space[2]}>
              <Button title={t("pick.wholeEpisode")} kind="secondary" busy={busy} onPress={() => void finish(ep.id, null)} />
              {ep.scenes.map((sc) => (
                <Pressy key={sc.id} role="button" label={`${t("common.scene", { n: sc.number })}, ${sc.title}`} busy={busy} onPress={() => void finish(ep.id, sc.id)} style={s.row}>
                  <Frame uri={sc.thumb_url} title={sc.title} width={96} timecode={timecode(sc.start)} decorative />
                  <View style={{ flex: 1 }}><Text variant="label">{t("common.scene", { n: sc.number })}</Text><Text variant="bodyStrong" numberOfLines={2}>{sc.title}</Text></View>
                </Pressy>
              ))}
            </Pad>
          )}
        </Async>
      )}
    </Screen>
  );
}
const s = StyleSheet.create({ row: { flexDirection: "row", alignItems: "center", gap: space[3], padding: space[2], borderRadius: radius.card, backgroundColor: color.surface } });
