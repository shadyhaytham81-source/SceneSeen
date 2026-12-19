import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { ScanCandidate } from "@sceneseen/api-client";
import { Screen } from "../../src/components/Screen";
import { Async } from "../../src/components/Async";
import { Text } from "../../src/components/Text";
import { ResultsView } from "../../src/features/ResultsView";
import { api } from "../../src/lib/api";
import { heldScan, updateHeld } from "../../src/lib/scanStore";
import { seed, useQuery } from "../../src/lib/cache";
import { useT } from "../../src/i18n";
import { color, radius, space } from "../../src/theme";

/** A saved scan (history) in the same layout as the live sheet, on the sheet surface. */
export default function ScanResult() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const sid = String(id);
  const { t } = useT();
  const router = useRouter();
  const held = heldScan(sid);
  const key = `scan:${sid}`;
  const q = useQuery(key, () => api.scans.get(sid, heldScan(sid)?.token ?? null), { staleMs: 15_000, retries: 1 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (held && q.data === undefined) seed(key, held.scan);

  const choose = async (c: ScanCandidate) => {
    setBusy(true); setErr(null);
    try {
      const next = await api.scans.choose(sid, { episode_id: c.episode_id, scene_id: c.scene_id }, held?.token ?? null);
      updateHeld(next); seed(key, next);
    } catch (e) { setErr(e instanceof Error ? e.message : t("state.error")); } finally { setBusy(false); }
  };
  return (
    <Screen onRefresh={q.refetch} refreshing={q.refreshing}>
      <Async q={q}>
        {(scan) => (
          <View style={s.sheet}>
            <ResultsView scan={scan} photoUri={held?.uri} busy={busy} onChoose={(c) => void choose(c)}
              onPick={() => router.push({ pathname: "/scan/pick", params: { scan: scan.id } })} onRetake={() => router.replace("/scan")} />
          </View>
        )}
      </Async>
      {err ? <Text variant="caption" tone={color.stop} style={{ paddingHorizontal: 16 }} accessibilityLiveRegion="polite">{err}</Text> : null}
    </Screen>
  );
}
const s = StyleSheet.create({ sheet: { marginHorizontal: space[3], padding: space[4], borderRadius: radius.sheet, backgroundColor: color.surface, borderWidth: 1, borderColor: color.hair } });
