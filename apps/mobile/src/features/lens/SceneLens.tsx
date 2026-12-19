import { useNatural } from "../../lib/natural";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Linking, Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { Image } from "expo-image";
import { useFocusEffect, useRouter } from "expo-router";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ApiError, objectLabel, type Scan, type ScanCandidate } from "@sceneseen/api-client";
import { coverBox, paneState } from "@sceneseen/design-tokens/panes";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { Pressy } from "../../components/Pressy";
import { Wordmark, BrandMark } from "../../components/BrandMark";
import { Panes } from "../../components/Panes";
import { ResultsSheet } from "../ResultsSheet";
import { ResultsView } from "../ResultsView";
import { RegionPicker } from "./RegionPicker";
import { lensGeometry, pictureRect, RING } from "./geometry";
import { api } from "../../lib/api";
import { holdScan, heldScan, updateHeld } from "../../lib/scanStore";
import { seed, invalidate } from "../../lib/cache";
import { toUpload } from "../../lib/upload";
import { scanTrace as trace } from "../../lib/scanTrace";
import { CaptureError, FileError, mapScanError, type ScanErrorKind } from "../../lib/scanErrors";
import { scanErrorCopy } from "./copy";
import { parseQrPayload } from "../../lib/qr";
import { capture as hapticCapture, soft, success, tap, warn } from "../../lib/haptics";
import { sceneFrame, hotspotRect } from "../../lib/browse";
import { track } from "../../lib/events";
import { API_BASE, mediaUrl } from "../../config";
import { initialMachine, isCurrent, isPending, paneFor, transition, type Action, type Machine, type Source } from "../../lib/scanPhase";
import { newRequestId, runScan } from "../../lib/scanRun";
import { bigEnough, boxToFrame, fitRect, type Box4 } from "../../lib/photoBox";
import { cropRegion, regionAsObject, regionItem, type DiscoverItem } from "../../lib/region";
import { discoverItems, displayNames, pickDiscoverItem } from "../../lib/discover";
import { useReducedMotion } from "../../lib/motion";
import { useT } from "../../i18n";
import { color, motion, radius, space } from "../../theme";

let openedThisLaunch = false;
/** takePictureAsync normally answers in well under 2 s; past this the camera is considered stuck. */
const CAPTURE_TIMEOUT_MS = 10000;
/** Failures where sending the same photo again cannot help. */
const NO_RETRY: ScanErrorKind[] = ["invalidImage", "tooLarge", "unsupported", "file"];

/** Rejects with a CaptureError if `p` has not settled in `ms`. The late result, if any, is ignored by the caller. */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new CaptureError("cameraTimeout", `takePictureAsync did not answer within ${ms} ms`)), ms);
    p.then((v) => { clearTimeout(id); resolve(v); }, (e: unknown) => { clearTimeout(id); reject(e); });
  });
}

/**
 * SceneLens: one continuous screen. Live camera -> shutter (the two panes close and reopen) -> the same picture stays, the gold pane sweeps
 * while the request really runs -> the picture rises while the results sheet rises over it. Nothing waits for decoration; every step is interruptible.
 *
 * State: the scan itself is a pure machine (lib/scanPhase). Every async step carries the run it started in and is dropped when the run is no longer
 * current, so a late answer can never overwrite a newer scan. Locks, timers and requests are released by `dropWork` on cancel, blur, background and unmount.
 */
export function SceneLens() {
  const { t, locale } = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [perm, ask] = useCameraPermissions();
  const mach = useRef<Machine>(initialMachine);
  const [m, setM] = useState<Machine>(initialMachine);
  const send = useCallback((a: Action): Machine => {
    const next = transition(mach.current, a);
    if (next !== mach.current) { mach.current = next; setM(next); }
    return next;
  }, []);
  const phase = m.phase;
  const taking = phase.kind === "live" && !!phase.capturing;
  const [mode, setMode] = useState<"screen" | "qr">("screen");
  const [torch, setTorch] = useState(false);
  const [active, setActive] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [shutter, setShutter] = useState(false);
  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<string | undefined>();
  const [busyChoose, setBusyChoose] = useState(false);
  // "Select an area": the draft rectangle, the areas already searched, and the request that searches one.
  const [selecting, setSelecting] = useState(false);
  const [draft, setDraft] = useState<Box4 | null>(null);
  const [mine, setMine] = useState<DiscoverItem[]>([]);
  const [regionBusy, setRegionBusy] = useState(false);
  const [regionMsg, setRegionMsg] = useState<string | null>(null);
  const cam = useRef<CameraView>(null);
  const lock = useRef<string | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const regionCtl = useRef<AbortController | null>(null);
  const regionRun = useRef(0);
  const captureId = useRef(0);
  const picking = useRef(false);
  const camLive = useRef(false);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const dissolve = useSharedValue(0);
  const grow = useSharedValue(0);
  const first = useRef(!openedThisLaunch);
  useEffect(() => { openedThisLaunch = true; }, []);

  /** setTimeout that cannot outlive the screen. */
  const later = useCallback((fn: () => void, ms: number) => {
    const id = setTimeout(() => { timers.current.delete(id); fn(); }, ms);
    timers.current.add(id);
  }, []);
  /** Releases everything in flight: the scan request, the area search, a half-taken shutter. The machine is told separately. */
  const dropWork = useCallback(() => {
    ctl.current?.abort(); ctl.current = null;
    regionRun.current++; regionCtl.current?.abort(); regionCtl.current = null;
    captureId.current++; picking.current = false;
    setRegionBusy(false); setShutter(false);
  }, []);
  useEffect(() => () => { dropWork(); timers.current.forEach(clearTimeout); timers.current.clear(); }, [dropWork]);

  const g = useMemo(() => lensGeometry({ W, H, top: insets.top, bottom: insets.bottom }), [W, H, insets.top, insets.bottom]);
  const y = useSharedValue(H);
  const resultOpen = phase.kind === "result";
  useFocusEffect(useCallback(() => {
    trace.log("screen:focus"); setActive(true); lock.current = null;
    return () => {
      trace.log("screen:blur (camera unmounts)"); setActive(false); setTorch(false);
      // Leaving the screen drops a pending scan and an area search; a result that is already shown stays for when the viewer comes back.
      dropWork(); send({ type: "leave" }); setSelecting(false); setDraft(null);
    };
  }, [dropWork, send]));
  // Back from the background: the camera session may be gone. Remount it, and never leave the shutter locked.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (st) => {
      trace.log("app:" + st);
      if (st === "active") { setShutter(false); setActive(false); later(() => setActive(true), 50); }
      else { captureId.current++; send({ type: "background" }); setShutter(false); }
    });
    return () => sub.remove();
  }, [later, send]);
  const cameraOn = active && phase.kind === "live" && !!perm?.granted;
  // The camera is only usable between onCameraReady and the moment it unmounts (blur, a result, retake).
  useEffect(() => { camLive.current = cameraOn; if (cameraOn) trace.log("camera:mounted"); else { setReady(false); trace.log("camera:unmounted"); } }, [cameraOn]);
  useEffect(() => { if (perm) trace.log("permission", { granted: perm.granted, status: perm.status, canAskAgain: perm.canAskAgain }); else trace.log("permission:loading"); }, [perm]);
  const fail = useCallback((run: number, e: unknown, uri: string, source: Source) => {
    const info = mapScanError(e, API_BASE, scanErrorCopy(t));
    trace.warn("scan:failed", { kind: info.kind, status: info.status, code: info.code, message: e instanceof Error ? e.message : String(e) });
    trace.patchLastScan({ status: info.status, code: info.code, error: `${info.kind}: ${e instanceof Error ? e.message : String(e)}` });
    send({ type: "fail", run, uri, source, status: info.status, message: info.body, title: info.title, errorKind: info.kind });
  }, [t, send]);

  const start = useCallback(async (uri: string, source: Source) => {
    const prev = mach.current;
    const next = send({ type: "start", uri, source });
    if (next === prev) { trace.warn("scan:start ignored", { phase: prev.phase.kind }); return; }
    const id = next.run;
    ctl.current?.abort();
    const ac = new AbortController();
    ctl.current = ac;
    setMsg(null); setSelected(undefined); setMine([]); setSelecting(false); setDraft(null); setRegionMsg(null);
    const t0 = Date.now();
    trace.patchLastScan({ url: `${API_BASE}/scans`, source }, true);
    try {
      // runScan checks after every await that this run is still the wanted one; a replaced or cancelled run throws "cancelled".
      const r = await runScan({ uri, source, signal: ac.signal, isCurrent: () => isCurrent(mach.current, id), onStep: (step) => send({ type: "step", run: id, step }) });
      const scan = r.scan;
      trace.log("upload:ok", { status: 200, scan: scan.id, outcome: scan.outcome, items: scan.detected_items?.length ?? 0, ms: Date.now() - t0 });
      trace.patchLastScan({ status: 200, outcome: scan.outcome, ms: Date.now() - t0 });
      holdScan(scan, r.uri); seed(`scan:${scan.id}`, scan); invalidate("history");
      if (send({ type: "done", run: id, uri: r.uri, scan }).phase.kind !== "result") return;
      if (scan.outcome === "recognised" || scan.outcome === "manual") success(); else soft();
    } catch (e) {
      if (!isCurrent(mach.current, id) || (e instanceof ApiError && e.code === "cancelled")) { trace.log("upload:cancelled (replaced or cancelled)"); return; } // a late answer is ignored
      trace.patchLastScan({ ms: Date.now() - t0 });
      fail(id, e, uri, source);
    } finally { if (ctl.current === ac) ctl.current = null; }
  }, [fail, send]);

  const takePhoto = async () => {
    const p = mach.current.phase;
    if (p.kind !== "live" || p.capturing) { trace.log("capture:ignored", { phase: p.kind, capturing: p.kind === "live" && p.capturing }); return; }
    if (!cam.current) { trace.warn("capture:ignored", { phase: p.kind, hasCamera: false }); return; }
    if (!ready) { trace.warn("capture:ignored (camera not ready)"); setMsg(t("scan.cameraStarting")); return; }
    send({ type: "capture" }); setMsg(null);
    const cid = ++captureId.current;
    trace.log("capture:pressed");
    hapticCapture(); setShutter(true);
    later(() => setShutter(false), reduced ? 0 : motion.capture);
    const t0 = Date.now();
    try {
      trace.log("takePictureAsync:start");
      const photo = await withTimeout(cam.current.takePictureAsync({ quality: 0.9, exif: true, skipProcessing: false }), CAPTURE_TIMEOUT_MS);
      const orientation: unknown = photo?.exif?.Orientation ?? photo?.exif?.orientation ?? null;
      trace.log("takePictureAsync:resolved", { ms: Date.now() - t0, uri: photo?.uri, width: photo?.width, height: photo?.height, format: photo?.format, exifOrientation: orientation });
      if (cid !== captureId.current || !camLive.current) { trace.warn("capture:discarded (camera left the screen or the app was in the background)"); return; }
      if (!photo || typeof photo.uri !== "string" || photo.uri.length === 0) throw new CaptureError("camera", "takePictureAsync resolved without a uri");
      void start(photo.uri, "camera");
    } catch (e) {
      trace.warn("takePictureAsync:rejected", { ms: Date.now() - t0, message: e instanceof Error ? e.message : String(e) });
      if (cid === captureId.current && camLive.current) { const info = mapScanError(e instanceof CaptureError ? e : new CaptureError("camera", e instanceof Error ? e.message : String(e)), API_BASE, scanErrorCopy(t)); setMsg(`${info.title}. ${info.body}`); }
      if (cid === captureId.current) setShutter(false);
    } finally { if (cid === captureId.current) send({ type: "captureEnd" }); }
  };
  const pick = async () => {
    if (picking.current) { trace.log("gallery:ignored (already open)"); return; }
    picking.current = true;
    tap();
    trace.log("gallery:open");
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8, allowsEditing: false });
      const a = r.assets?.[0];
      trace.log("gallery:result", { canceled: r.canceled, uri: a?.uri, width: a?.width, height: a?.height, mime: a?.mimeType, kb: a?.fileSize ? Math.round(a.fileSize / 1024) : null });
      if (r.canceled || !a) return;
      if (mach.current.phase.kind !== "live") { trace.warn("gallery:discarded (the scanner moved on)"); return; }
      setShutter(true); later(() => setShutter(false), reduced ? 0 : motion.capture); void start(a.uri, "upload");
    } catch (e) {
      trace.warn("gallery:failed", { message: e instanceof Error ? e.message : String(e) });
      setMsg(`${t("scan.errCameraTitle")}. ${t("scan.errCameraBody")}`);
    } finally { picking.current = false; }
  };
  /** Cancel, Scan again, Return to camera: drop everything in flight and go back to the live camera. */
  const retake = () => {
    dropWork(); send({ type: "cancel" });
    setMsg(null); setSelecting(false); setDraft(null); setMine([]); setRegionMsg(null); setSelected(undefined);
  };
  const onCode = ({ data }: { data: string }) => {
    if (mode !== "qr" || lock.current === data) return;
    lock.current = data;
    const r = parseQrPayload(data);
    if (r.ok) { router.push({ pathname: "/q/[code]", params: { code: r.code } }); later(() => { lock.current = null; }, 3000); return; }
    warn(); setMsg(r.reason === "empty" ? t("scan.qrEmpty") : t("scan.qrRejected"));
    later(() => { lock.current = null; setMsg(null); }, 2500);
  };
  const choose = async (c: ScanCandidate) => {
    const base = mach.current.phase;
    if (base.kind !== "result") return;
    setBusyChoose(true);
    try {
      const h = heldScan(base.scan.id);
      const next: Scan = await api.scans.choose(base.scan.id, { episode_id: c.episode_id, scene_id: c.scene_id }, h?.token ?? null);
      updateHeld(next); seed(`scan:${next.id}`, next);
      // Applies only if this scan is still the one on screen: a viewer who scanned again meanwhile keeps the newer result.
      send({ type: "chosen", scan: next });
      const now = mach.current.phase;
      if (now.kind === "result" && now.scan === next) success();
    } catch (e) { if (mach.current.phase.kind === "result" && mach.current.phase.scan.id === base.scan.id) setMsg(e instanceof Error ? e.message : t("state.error")); } finally { setBusyChoose(false); }
  };

  const result = phase.kind === "result" ? phase : null;
  const scan = result?.scan;
  const known = !!scan && (scan.outcome === "recognised" || scan.outcome === "manual");
  const unknownScan = !!scan && scan.outcome === "unknown";
  const sceneObjects = useMemo(() => (known ? scan?.scene?.objects ?? [] : []), [known, scan]);
  const mineSel = selected ? mine.find((i) => i.id === selected) : undefined;           // an area the viewer drew is selected
  const items = useMemo(() => (unknownScan && scan ? [...discoverItems(scan), ...mine] : []), [unknownScan, scan, mine]);
  const discoverSel = unknownScan ? pickDiscoverItem(items, selected) : null;
  // A known scene: the box is only ever drawn on the frame it was observed in (spot.frame_url): the photo dissolves into that frame first.
  const preferred = mineSel ? undefined : selected ?? sceneObjects.find((o) => o.exact)?.instance_id ?? sceneObjects[0]?.instance_id;
  const frameData = useMemo(() => (known && !mineSel ? sceneFrame(sceneObjects, preferred) : null), [known, mineSel, sceneObjects, preferred]);
  const selObj = mineSel ? undefined : sceneObjects.find((o) => o.instance_id === (frameData?.hotspots.some((h) => h.id === preferred) ? preferred : frameData?.hotspots[0]?.id ?? preferred)) ?? sceneObjects[0];
  const sceneUri = selecting ? null : mediaUrl(frameData?.frameUrl);
  const [natural, onSceneLoad] = useNatural(sceneUri);
  // The viewer's own photo is shown whole (contain) whenever boxes are drawn on it, so a fraction of the photo maps exactly onto the screen.
  const userPhoto = unknownScan || selecting || !!mineSel;
  const pictureUri = phase.kind === "live" ? null : phase.uri;
  const [photoAspect, onPhotoLoad] = useNatural(pictureUri);
  const rf = g.resultFrame;
  const photoRect = useMemo(() => fitRect(photoAspect, rf.w, rf.h, "contain"), [photoAspect, rf.w, rf.h]);
  const names = useMemo(() => displayNames(items, (d) => (d.mine ? d.label : objectLabel(d.label, locale))), [items, locale]);
  const rawBox = frameData && selObj ? frameData.hotspots.find((h) => h.id === selObj.instance_id)?.box ?? null : null;
  const userBox = unknownScan ? discoverSel?.box : mineSel?.box;
  const box = selecting ? null : userBox ? boxToFrame(userBox, photoRect, rf.w, rf.h) : rawBox ? coverBox(rawBox, natural, rf.w, rf.h) : null;      // the header crops the frame: the box is cropped with it
  const currentId = unknownScan ? discoverSel?.id : mineSel ? mineSel.id : selObj?.instance_id;
  const selectObject = useCallback((id: string) => {
    if (id === currentId) return;
    setSelected(id);
    if (scan) track({ type: "object_selected", scan_id: scan.id, scene_id: scan.scene?.id, episode_id: scan.episode?.id, object_id: id });      // local ids (areas, detected items) are dropped by track()
    trace.log("object:selected", { object: id });
  }, [currentId, scan]);
  // Tappable hotspots (same mapping as the gold box). They sit under the sheet, so a raised sheet covers them.
  const spots = useMemo(() => {
    if (!result || selecting) return [];
    if (unknownScan) return items.flatMap((d) => { const b = d.box ? boxToFrame(d.box, photoRect, rf.w, rf.h) : null; return b ? [{ id: d.id, label: d.label, mine: !!d.mine, rect: hotspotRect(b, rf.w, rf.h), name: names[d.id] }] : []; });
    if (!sceneUri || !frameData) return [];
    return frameData.hotspots.flatMap((h) => { const b = coverBox(h.box, natural, rf.w, rf.h); return b ? [{ id: h.id, label: h.label, mine: false, rect: hotspotRect(b, rf.w, rf.h), name: undefined as string | undefined }] : []; });
  }, [result, selecting, unknownScan, items, names, photoRect, sceneUri, frameData, natural, rf.w, rf.h]);
  const shownScan = useMemo(() => (scan && known && mine.length && scan.scene ? { ...scan, scene: { ...scan.scene, objects: [...sceneObjects, ...mine.map(regionAsObject)] } } : scan), [scan, known, mine, sceneObjects]);
  const canSelectArea = !!result && (unknownScan || (known && !!scan?.scene));
  useEffect(() => { dissolve.value = withTiming(result && sceneUri ? 1 : 0, { duration: reduced || !result ? 0 : 280 }); }, [result, sceneUri, reduced, dissolve]);
  const dissolveStyle = useAnimatedStyle(() => ({ opacity: dissolve.value }));
  const pane = shutter ? "shutter" : paneFor(phase, { hasBox: !!box, discovered: unknownScan && items.length > 0 });
  const panesShown = !selecting && (phase.kind !== "result" || !!box);
  const frame = result ? g.resultFrame : phase.kind === "live" ? g.frame : g.search;
  const markStart = useMemo(() => paneState("mark", { W, H, frame: g.frame, capture: g.capture }), [W, H, g]);

  // ---- Select an area ----
  const searchBox = g.search;
  const searchRect = useMemo(() => fitRect(photoAspect, searchBox.w, searchBox.h, "contain"), [photoAspect, searchBox.w, searchBox.h]);
  const openSelect = () => { if (!canSelectArea) return; tap(); setSelecting(true); setDraft(null); setRegionMsg(null); trace.log("region:open"); };
  const cancelSelect = () => { regionRun.current++; regionCtl.current?.abort(); regionCtl.current = null; setRegionBusy(false); setSelecting(false); setDraft(null); setRegionMsg(null); trace.log("region:cancel"); };
  const submitRegion = async () => {
    const r = mach.current.phase;
    if (r.kind !== "result" || regionBusy) return;
    if (!draft || !bigEnough(draft)) { setRegionMsg(t("region.tooSmall")); return; }
    const scanId = r.scan.id, uri = r.uri, area = draft;
    const id = ++regionRun.current;
    regionCtl.current?.abort();
    const ac = new AbortController(); regionCtl.current = ac;
    const stale = () => id !== regionRun.current || mach.current.phase.kind !== "result" || mach.current.phase.scan.id !== scanId;
    setRegionBusy(true); setRegionMsg(null);
    const t0 = Date.now();
    try {
      let blob: Blob, thumb: string;
      try { const crop = await cropRegion(uri, area); thumb = crop.uri; if (stale()) return; blob = await toUpload(crop.uri); }
      catch (e) { throw e instanceof FileError ? e : new FileError(e instanceof Error ? e.message : String(e)); }
      if (stale()) return;
      const rid = newRequestId("reg");
      trace.log("region:upload", { requestId: rid, scan: scanId, box: area.map((v) => Math.round(v * 100) / 100) });
      const res = await api.scans.region(scanId, blob, {}, heldScan(scanId)?.token ?? null, ac.signal, rid);
      if (stale()) { trace.log("region:ignored (replaced or cancelled)"); return; }
      const item = regionItem(res.item, area, thumb, t("region.mine"));
      trace.log("region:ok", { items: item.similar.length, ms: Date.now() - t0 });
      setMine((list) => [...list, item]); setSelected(item.id); setSelecting(false); setDraft(null);
      if (item.similar.length) success(); else soft();
    } catch (e) {
      if (stale() || (e instanceof ApiError && e.code === "cancelled")) return;
      trace.warn("region:failed", { message: e instanceof Error ? e.message : String(e) });
      // The endpoint may not be deployed yet (404/405/501): say so plainly instead of showing a raw error.
      if (e instanceof ApiError && [404, 405, 501].includes(e.status)) setRegionMsg(t("region.unavailable"));
      else { const info = mapScanError(e, API_BASE, scanErrorCopy(t)); setRegionMsg(info.kind === "unknown" || info.kind === "request" ? t("region.failed") : `${info.title}. ${info.body}`); }
      warn();
    } finally { if (id === regionRun.current) setRegionBusy(false); }
  };
  const close = () => {
    if (selecting) cancelSelect();
    else if (resultOpen || phase.kind === "failed" || isPending(phase)) retake();
    else if (router.canGoBack()) router.back(); else router.replace("/");
  };

  const pic = useAnimatedStyle(() => {
    const r = pictureRect(y.value, g, grow.value);
    return { left: r.x, top: r.y, width: r.w, height: r.h, opacity: r.opacity };
  });
  useEffect(() => { grow.value = withTiming(phase.kind === "live" ? 0 : 1, { duration: reduced ? 0 : motion.sheet }); }, [phase.kind, reduced, grow]);
  const top = { paddingTop: insets.top + space[2] };

  if (!perm) return <View style={s.root} />;
  if (!perm.granted) {
    const denied = !perm.canAskAgain;
    return (
      <View style={[s.root, s.perm, top]}>
        <Pressy label={t("common.close")} onPress={close} style={[s.round, s.permClose]}><Icon name="x" /></Pressy>
        <BrandMark width={72} />
        <Text variant="title" accessibilityRole="header" style={s.c}>{t("scan.permTitle")}</Text>
        <Text variant="body" tone={color.muted} style={s.c}>{denied ? t("scan.permDeniedBody") : t("scan.permBody")}</Text>
        <Button title={denied ? t("scan.permSettings") : t("scan.permAllow")} onPress={() => (denied ? void Linking.openSettings() : void ask())} />
        <Button title={t("scan.gallery")} kind="secondary" icon="image" onPress={() => void pick()} />
      </View>
    );
  }
  const live = phase.kind === "live";
  const backToCamera = resultOpen && !selecting;
  const stepText = phase.kind === "searching" ? (phase.step === "preparing" ? t("scan.stepPreparing") : phase.step === "analysing" ? t("scan.stepAnalysing") : t("scan.finding")) : "";
  return (
    <View style={s.root}>
      {active && live ? (
        <CameraView ref={cam} style={StyleSheet.absoluteFill} facing="back" enableTorch={torch} mode="picture"
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={mode === "qr" ? onCode : undefined}
          onCameraReady={() => { trace.log("camera:onCameraReady"); setReady(true); setMsg(null); }}
          onMountError={(e) => { trace.warn("camera:onMountError", { message: e?.message }); setReady(false); setMsg(t("scan.cameraUnavailable")); }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      ) : null}
      {pictureUri ? (
        <Animated.View style={[s.pic, pic]} testID="captured-picture" accessible={false}>
          <Image source={{ uri: pictureUri }} style={StyleSheet.absoluteFill} contentFit={userPhoto ? "contain" : "cover"} onLoad={onPhotoLoad} accessible accessibilityLabel={unknownScan && spots.length ? t("discover.photo", { n: spots.length }) : t("result.photo")} />
          {sceneUri ? <Animated.View style={[StyleSheet.absoluteFill, dissolveStyle]} pointerEvents="none"><Image source={{ uri: sceneUri }} style={StyleSheet.absoluteFill} contentFit="cover" onLoad={onSceneLoad} transition={160} accessibilityLabel="" accessibilityElementsHidden importantForAccessibility="no" /></Animated.View> : null}
        </Animated.View>
      ) : null}
      {panesShown ? (
        <Panes state={pane} W={W} H={H} frame={frame} capture={g.capture} box={box ?? undefined} reduced={reduced}
          initial={live && mode === "screen" ? markStart : undefined} ms={live && first.current ? motion.logo : result ? motion.sheet : pane === "shutter" ? 70 : motion.tab} />
      ) : null}

      <View style={[s.bar, top]}>
        <View style={s.sideSlot}><Pressy label={selecting ? t("region.cancel") : backToCamera ? t("scan.back") : t("common.close")} onPress={close} style={s.round} testID="close"><Icon name={backToCamera ? "camera" : "x"} /></Pressy></View>
        <Wordmark />
        {Platform.OS === "web" || !live ? <View style={s.sideSlot} /> : (
          <View style={s.side}>
            <Pressy label={t("scan.flash")} role="switch" selected={torch} onPress={() => setTorch((v) => !v)} style={[s.round, torch && s.on]}><Icon name={torch ? "zap" : "zap-off"} tone={torch ? color.goldInk : color.text} /></Pressy>
            <Text variant="label" tone={color.text} style={s.sideLabel}>{t("scan.flash")}</Text>
          </View>
        )}
      </View>

      {live ? (
        <>
          <View style={[s.hintWrap, { top: g.frame.y + g.frame.h + space[4] }]} pointerEvents="none">
            <Text variant="bodyStrong" style={s.hint}>{!ready && mode === "screen" ? t("scan.cameraStarting") : mode === "qr" ? t("scan.hintQr") : t("scan.point")}</Text>
            {msg ? <Text variant="bodyStrong" tone={color.stop} style={s.msg} accessibilityLiveRegion="assertive">{msg}</Text> : null}
          </View>
          <View style={[s.foot, { height: RING + 24 + insets.bottom, paddingBottom: insets.bottom + 24 }]}>
            <View style={s.side}>
              <Pressy label={t("scan.gallery")} onPress={() => void pick()} style={s.round}><Icon name="image" /></Pressy>
              <Text variant="label" tone={color.text} style={s.sideLabel}>{t("scan.photoShort")}</Text>
            </View>
            {mode === "screen" ? (
              <Pressy label={t("scan.capture")} onPress={() => void takePhoto()} haptic={false} disabled={!ready || taking} busy={taking} hint={ready ? undefined : t("scan.cameraStarting")} style={s.ring} testID="capture-button"><View /></Pressy>
            ) : <View style={s.ring} />}
            <View style={s.side}>
              <Pressy label={t("scan.qr")} role="switch" selected={mode === "qr"} onPress={() => setMode((v) => (v === "qr" ? "screen" : "qr"))} style={[s.round, mode === "qr" && s.on]}>
                <Icon name="maximize" tone={mode === "qr" ? color.goldInk : color.text} />
              </Pressy>
              <Text variant="label" tone={color.text} style={s.sideLabel}>{t("scan.qrShort")}</Text>
            </View>
          </View>
        </>
      ) : null}

      {isPending(phase) ? (
        <View style={[s.status, { paddingBottom: insets.bottom + 24 }]}>
          <Text variant="bodyStrong" accessibilityLiveRegion="polite" testID="finding">{stepText}</Text>
          <Button title={t("scan.cancel")} kind="secondary" onPress={retake} style={s.cancel} testID="scan-cancel" />
        </View>
      ) : null}

      {phase.kind === "failed" ? (
        <View style={[s.fail, { paddingBottom: insets.bottom + 24 }]} accessibilityRole="alert">
          <Text variant="heading" style={s.c}>{phase.title ?? t("proc.failed")}</Text>
          <Text variant="caption" style={s.c} selectable>{phase.message}</Text>
          {/* Always a way back to the camera: a failed scan must never leave the scanner stuck on one photo. */}
          <Button title={t("scan.again")} onPress={retake} testID="scan-again" />
          {phase.errorKind === "auth" ? <Button title={t("scan.signIn")} kind="secondary" onPress={() => router.push("/auth")} testID="scan-sign-in" /> : null}
          {phase.errorKind && NO_RETRY.includes(phase.errorKind) ? null : <Button title={t("scan.retry")} kind="secondary" onPress={() => void start(phase.uri, phase.source)} testID="scan-retry" />}
          <Button title={t("result.pick")} kind="secondary" onPress={() => router.push("/scan/pick")} />
        </View>
      ) : null}

      {spots.length > 0 && (unknownScan || spots.length > 1) ? (
        <View style={{ position: "absolute", left: rf.x, top: rf.y, width: rf.w, height: rf.h, zIndex: 2 }} pointerEvents="box-none" testID="hotspots">
          {spots.map((h) => (
            <Pressy key={h.id} label={t("sim.hotspot", { label: h.name ?? objectLabel(h.label, locale) })} role="radio" selected={h.id === currentId} haptic={h.id !== currentId}
              onPress={() => selectObject(h.id)} testID={`hotspot-${h.id}`}
              style={[{ position: "absolute", left: h.rect.left, top: h.rect.top, width: h.rect.width, height: h.rect.height, borderRadius: 10 }, h.id !== currentId && s.spot]}><View /></Pressy>
          ))}
        </View>
      ) : null}

      {selecting && result ? (
        <>
          <View style={{ position: "absolute", left: searchBox.x, top: searchBox.y, width: searchBox.w, height: searchBox.h, zIndex: 6 }}>
            <RegionPicker size={{ w: searchBox.w, h: searchBox.h }} image={searchRect} box={draft} onBox={(b) => { setDraft(b); setRegionMsg(null); }} disabled={regionBusy} />
          </View>
          <View style={[s.status, { paddingBottom: insets.bottom + 24 }]}>
            <Text variant="bodyStrong" accessibilityLiveRegion="polite" style={s.c}>{regionBusy ? t("region.searching") : draft && !bigEnough(draft) ? t("region.tooSmall") : t("region.hint")}</Text>
            {regionMsg ? <Text variant="caption" tone={color.stop} style={s.c} accessibilityLiveRegion="assertive" testID="region-error">{regionMsg}</Text> : null}
            <Button title={t("region.search")} onPress={() => void submitRegion()} busy={regionBusy} disabled={!draft || !bigEnough(draft)} testID="region-search" />
            <Button title={t("region.cancel")} kind="secondary" onPress={cancelSelect} style={s.cancel} testID="region-cancel" />
          </View>
        </>
      ) : null}

      <ResultsSheet y={y} detents={g.detents} open={resultOpen && !selecting} onClose={retake} reduced={reduced} label={t("scan.sheet")}>
        {shownScan ? (
          <ResultsView scan={shownScan} busy={busyChoose} selected={currentId} active={resultOpen && !selecting} onSelect={selectObject} onChoose={(c) => void choose(c)}
            onPick={() => router.push({ pathname: "/scan/pick", params: { scan: shownScan.id } })} onRetake={retake}
            extraItems={mine} onSelectArea={canSelectArea ? openSelect : undefined} regionBusy={regionBusy} regionError={selecting ? null : regionMsg} />
        ) : null}
        {msg && resultOpen ? <Text variant="caption" tone={color.stop} accessibilityLiveRegion="polite">{msg}</Text> : null}
      </ResultsSheet>
    </View>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas, overflow: "hidden" },
  perm: { alignItems: "center", justifyContent: "center", gap: space[4], paddingHorizontal: space[5] },
  permClose: { position: "absolute", top: 48, start: space[3] },
  c: { textAlign: "center" },
  pic: { position: "absolute", borderRadius: 14, overflow: "hidden", backgroundColor: color.raised },
  bar: { position: "absolute", top: 0, start: 0, end: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space[3], zIndex: 7 },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(9,9,9,.55)" },
  on: { backgroundColor: color.gold },
  side: { alignItems: "center", gap: 2, width: 64 },
  sideSlot: { width: 64, alignItems: "flex-start" },
  sideLabel: { fontSize: 12, lineHeight: 16, textShadowColor: "rgba(0,0,0,.8)", textShadowRadius: 4 },
  cancel: { minHeight: 48, paddingHorizontal: space[6] },
  hintWrap: { position: "absolute", start: 0, end: 0, alignItems: "center", gap: space[2], paddingHorizontal: space[5] },
  hint: { textAlign: "center", textShadowColor: "rgba(0,0,0,.8)", textShadowRadius: 6 },
  msg: { textAlign: "center", backgroundColor: color.canvas, paddingHorizontal: space[3], paddingVertical: space[2], borderRadius: radius.frame },
  foot: { position: "absolute", bottom: 0, start: 0, end: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space[5], zIndex: 3 },
  ring: { width: RING, height: RING, borderRadius: RING / 2, borderWidth: 4, borderColor: color.text, alignItems: "center", justifyContent: "center" },
  status: { position: "absolute", bottom: 0, start: 0, end: 0, alignItems: "center", gap: space[3], zIndex: 8, paddingHorizontal: space[5] },
  spot: { borderWidth: 1.5, borderColor: "rgba(243,239,232,.7)" },
  fail: { position: "absolute", bottom: 0, start: 0, end: 0, gap: space[3], padding: space[5], backgroundColor: color.surface, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, zIndex: 11 },
});
