import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, Share, StyleSheet, View } from "react-native";
import Constants from "expo-constants";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Screen, Pad } from "../src/components/Screen";
import { Text } from "../src/components/Text";
import { Button } from "../src/components/Button";
import { API_BASE, API_ORIGIN } from "../src/config";
import { useSession } from "../src/lib/api";
import { events } from "../src/lib/events";
import { probe, type ProbeResult } from "../src/lib/probe";
import { formatLine, scanTrace } from "../src/lib/scanTrace";
import { formatReport, type TestResult } from "../src/lib/diagnostics";
import { initialResults, runTest, TESTS, type TestDef, type TestId } from "../src/lib/diagTests";
import { color, space } from "../src/theme";

const stamp = (at: number) => new Date(at).toISOString().slice(11, 23);

/**
 * Developer diagnostics. Reached from Profile only in development or by a long press on the logo; it is not part of the product UI,
 * so its text is English only. Shows no tokens, passwords, e-mail addresses or photos.
 * Seven tests follow a request from the phone to the screen. Each shows PASS or FAIL, the endpoint, the HTTP status, the time, the stage it failed in
 * (prepare-file, build-request, send, http-status, parse, render), a cleaned-up error and the request id that is also in the server log.
 */
export default function Diagnostics() {
  const { user, ready } = useSession();
  const [perm, askPerm] = useCameraPermissions();
  const [health, setHealth] = useState<ProbeResult | null>(null);
  const [readyz, setReadyz] = useState<ProbeResult | null>(null);
  const [results, setResults] = useState<Record<TestId, TestResult>>(initialResults);
  const [running, setRunning] = useState<TestId | "all" | null>(null);
  const [camOpen, setCamOpen] = useState(false);
  const [camReady, setCamReady] = useState(false);
  const [, tick] = useState(0);
  const cam = useRef<CameraView>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => scanTrace.subscribe(() => tick((n) => n + 1)), []);
  const lines = scanTrace.last(30);
  const last = scanTrace.lastScan();

  const check = useCallback(async () => {
    const [h, r] = await Promise.all([probe(`${API_ORIGIN}/health`), probe(`${API_ORIGIN}/ready`)]);
    if (!alive.current) return;
    setHealth(h); setReadyz(r);
    scanTrace.log("diagnostics:health", { status: h.status, ms: h.ms, error: h.error });
  }, []);
  useEffect(() => { void check(); }, [check]);

  const signedIn = !!user;
  const run = useCallback(async (id: TestId, uri?: string) => {
    setRunning(id);
    setResults((r) => ({ ...r, [id]: { ...r[id], status: "running", error: null, stage: null, kind: null, detail: null } }));
    const res = await runTest(id, { signedIn, uri });
    scanTrace.log(`diagnostics:${id}`, { status: res.status, http: res.httpStatus, ms: res.ms, stage: res.stage, kind: res.kind, requestId: res.requestId });
    if (!alive.current) return;
    setResults((r) => ({ ...r, [id]: res }));
    setRunning(null);
  }, [signedIn]);
  const runAll = useCallback(async () => {
    setRunning("all");
    for (const t of TESTS.filter((d) => d.auto)) {
      setResults((r) => ({ ...r, [t.id]: { ...r[t.id], status: "running", error: null, stage: null, kind: null, detail: null } }));
      const res = await runTest(t.id, { signedIn });
      scanTrace.log(`diagnostics:${t.id}`, { status: res.status, http: res.httpStatus, ms: res.ms, stage: res.stage, kind: res.kind, requestId: res.requestId });
      if (!alive.current) return;
      setResults((r) => ({ ...r, [t.id]: res }));
    }
    setRunning(null);
  }, [signedIn]);

  const capture = useCallback(async () => {
    if (!cam.current || !camReady) return;
    setRunning("camera");
    try {
      const photo = await cam.current.takePictureAsync({ quality: 0.9, exif: true });
      setCamOpen(false);
      await run("camera", photo.uri);
    } catch (e) {
      setCamOpen(false);
      const msg = e instanceof Error ? e.message : String(e);
      setResults((r) => ({ ...r, camera: { ...r.camera, status: "fail", stage: "prepare-file", kind: "camera", error: msg.slice(0, 200), ms: null } }));
      setRunning(null);
    }
  }, [camReady, run]);

  const cfg = Constants.expoConfig;
  const rows: [string, string][] = [
    ["API base URL", API_BASE],
    ["GET /health", health ? (health.ok ? `OK ${health.status} in ${health.ms} ms ${health.body ?? ""}` : `FAILED ${health.status ?? ""} ${health.error ?? health.body ?? ""} (${health.ms} ms)`) : "checking"],
    ["GET /ready", readyz ? (readyz.ok ? `${readyz.status} ${recognition(readyz.body)}` : `FAILED ${readyz.status ?? ""} ${readyz.error ?? readyz.body ?? ""}`) : "checking"],
    ["Sign-in", !ready ? "loading" : signedIn ? "signed in" : "signed out (guest)"],
    ["Camera permission", perm ? `granted=${perm.granted} status=${perm.status} canAskAgain=${perm.canAskAgain}` : "loading"],
    ["App version", cfg?.version ?? "unknown"],
    ["SDK version", cfg?.sdkVersion ?? "unknown"],
    ["Expo Go / runtime", `${Constants.expoVersion ?? "n/a"} (${Constants.executionEnvironment})`],
    ["Event queue (unsent)", String(events.pending())],
  ];
  const share = () => {
    const env = { api: API_BASE, signedIn: ready ? signedIn : null, platform: Platform.OS, appVersion: cfg?.version ?? "unknown", sdk: cfg?.sdkVersion ?? "unknown", at: new Date().toISOString() };
    void Share.share({ message: formatReport(TESTS.map((t) => results[t.id]), env, lines.map((l) => `${stamp(l.at)} ${formatLine(l).replace("[scan] ", "")}`)) });
  };
  const busy = running !== null;
  return (
    <Screen gap={space[4]}>
      <Pad gap={space[4]}>
        <Text variant="heading" accessibilityRole="header">Tests</Text>
        <Text variant="caption">Run all runs a, b, c, d and g. Tests e and f need your hand: choose a photo, or press Capture.</Text>
        <Button title={running === "all" ? "Running" : "Run all tests"} onPress={() => void runAll()} busy={running === "all"} disabled={busy && running !== "all"} testID="run-all" />
        <Button title="Share diagnostics" kind="secondary" onPress={share} testID="share" />
        {TESTS.map((d) => (
          <TestCard key={d.id} def={d} r={results[d.id]} disabled={busy}
            onRun={() => {
              if (d.id === "camera") {
                if (camOpen) { setCamOpen(false); return; }
                if (!perm?.granted) { void askPerm(); return; }
                setCamReady(false); setCamOpen(true);
              } else void run(d.id);
            }}
            runLabel={d.id === "gallery" ? "Choose a photo" : d.id === "camera" ? (camOpen ? "Close camera" : "Open camera") : "Run"} />
        ))}
        {camOpen ? (
          <View style={s.cam}>
            <CameraView ref={cam} style={StyleSheet.absoluteFill} facing="back" mode="picture" onCameraReady={() => setCamReady(true)} onMountError={(e) => { setCamOpen(false); setResults((r) => ({ ...r, camera: { ...r.camera, status: "fail", stage: "prepare-file", kind: "camera", error: `camera did not start: ${e.message}`.slice(0, 200) } })); }} />
          </View>
        ) : null}
        {camOpen ? <Button title={camReady ? "Capture and scan" : "Camera starting"} onPress={() => void capture()} disabled={!camReady || running === "camera"} testID="camera-capture" /> : null}

        <Text variant="heading" accessibilityRole="header">Connection</Text>
        <Button title="Check again" kind="secondary" onPress={() => void check()} />
        {rows.map(([k, v]) => (
          <View key={k} style={s.row}>
            <Text variant="label" tone={color.muted}>{k}</Text>
            <Text variant="caption" selectable style={s.mono}>{v}</Text>
          </View>
        ))}
        <View style={s.row}>
          <Text variant="label" tone={color.muted}>Last scan</Text>
          <Text variant="caption" selectable style={s.mono}>
            {last ? `request: POST ${last.url} (${last.source})\nrequest id: ${last.requestId ?? "none"}\nstatus: ${last.status ?? "none"} ${last.code ?? ""}\nresult: ${last.outcome ?? "none"}\nerror: ${last.error ?? "none"}\ntime: ${last.ms ?? "?"} ms` : "No scan since the app started. If you pressed the shutter and this stays empty, the failure is before upload: read the trace."}
          </Text>
        </View>
        <Text variant="heading" accessibilityRole="header">Trace (last 30)</Text>
        {lines.length === 0 ? <Text variant="caption">Empty. Open the Scan tab and press the shutter.</Text> : lines.map((l) => (
          <Text key={l.n} variant="caption" selectable tone={l.level === "warn" ? color.stop : color.text} style={s.mono}>{`${stamp(l.at)} ${formatLine(l).replace("[scan] ", "")}`}</Text>
        ))}
        <Button title="Clear trace" kind="secondary" onPress={() => scanTrace.clear()} />
      </Pad>
    </Screen>
  );
}

const TONE: Record<TestResult["status"], string> = { idle: color.muted, running: color.gold, pass: color.go, fail: color.stop, skip: color.muted };
const WORD: Record<TestResult["status"], string> = { idle: "NOT RUN", running: "RUNNING", pass: "PASS", fail: "FAIL", skip: "SKIPPED" };
/** One test: name, endpoint, a PASS/FAIL word (never colour alone) and every fact needed to find the cause. */
function TestCard({ def, r, onRun, runLabel, disabled }: { def: TestDef; r: TestResult; onRun: () => void; runLabel: string; disabled: boolean }) {
  return (
    <View style={s.card} testID={`test-${def.id}`} accessible={false}>
      <View style={s.cardHead}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyStrong">{def.name}</Text>
          <Text variant="caption" style={s.mono}>{def.endpoint}</Text>
        </View>
        <Text variant="label" tone={TONE[r.status]} testID={`status-${def.id}`} accessibilityLiveRegion="polite">{WORD[r.status]}</Text>
      </View>
      {r.status === "idle" ? <Text variant="caption" tone={color.muted}>{def.hint}</Text> : (
        <Text variant="caption" selectable style={s.mono} testID={`detail-${def.id}`}>
          {[
            `http: ${r.httpStatus ?? "-"}   time: ${r.ms ?? "-"} ms`,
            r.status === "fail" ? `failed at: ${r.stage ?? "-"}   kind: ${r.kind ?? "-"}` : null,
            r.status === "fail" ? `error: ${r.error ?? "-"}` : null,
            r.status === "skip" ? `skipped: ${r.error ?? "-"}` : null,
            r.detail ? `result: ${r.detail}` : null,
            `request id: ${r.requestId ?? "-"}`,
          ].filter(Boolean).join("\n")}
        </Text>
      )}
      <Button title={runLabel} kind="secondary" onPress={onRun} disabled={disabled} busy={r.status === "running"} testID={`run-${def.id}`} />
    </View>
  );
}

/** `/ready` answers {status, recognition:{enabled, reference_frames, index_available, models_loadable, weights_found}}; anything else is shown as it came. */
function recognition(body: string | null): string {
  if (!body) return "";
  try {
    const r = (JSON.parse(body) as { recognition?: Record<string, unknown> }).recognition;
    if (!r) return body;
    return `recognition: enabled=${String(r.enabled)} index=${String(r.index_available)} reference_frames=${String(r.reference_frames)} models_loadable=${String(r.models_loadable)}`;
  } catch { return body; }
}
const s = StyleSheet.create({
  row: { gap: space[1], paddingBottom: space[3], borderBottomWidth: 1, borderBottomColor: color.hair },
  card: { gap: space[2], padding: space[3], borderRadius: 14, borderWidth: 1, borderColor: color.hair, backgroundColor: color.raised },
  cardHead: { flexDirection: "row", alignItems: "flex-start", gap: space[2] },
  cam: { height: 220, borderRadius: 14, overflow: "hidden", backgroundColor: color.raised },
  mono: { fontFamily: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }), fontSize: 12, lineHeight: 17 },
});
