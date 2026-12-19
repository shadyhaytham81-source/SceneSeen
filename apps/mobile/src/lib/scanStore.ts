import type { Scan } from "@sceneseen/api-client";

/** Keeps the latest scans of this session: the guest's scan token (needed to read it back) and the local photo. */
interface Held { scan: Scan; token: string | null; uri: string | null }
const held = new Map<string, Held>();
export const holdScan = (scan: Scan, uri: string | null) => held.set(scan.id, { scan, token: scan.scan_token ?? null, uri });
export const heldScan = (id: string) => held.get(id);
export const updateHeld = (scan: Scan) => { const h = held.get(scan.id); held.set(scan.id, { scan: { ...scan, scan_token: scan.scan_token ?? h?.scan.scan_token }, token: h?.token ?? null, uri: h?.uri ?? null }); };
export const clearHeld = () => held.clear();
