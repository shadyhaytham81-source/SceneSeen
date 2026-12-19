import { WEB_URL } from "../config";

export type QrParse = { ok: true; code: string } | { ok: false; reason: "empty" | "unsupported" };
const CODE = "([A-Za-z0-9_-]{3,64})";
const TAIL = "\\/?(?:[?#].*)?$";
const hostOf = (u: string) => /^https?:\/\/([^/?#]+)/i.exec(u)?.[1]?.toLowerCase().replace(/^www\./, "") ?? "";

/** Only https://<web>/q/CODE and sceneseen://q/CODE are ours. Anything else is rejected. */
export function parseQrPayload(data: string, webUrl: string = WEB_URL): QrParse {
  const s = data.trim();
  if (!s) return { ok: false, reason: "empty" };
  const app = new RegExp(`^sceneseen:\\/\\/q\\/${CODE}${TAIL}`, "i").exec(s);
  if (app) return { ok: true, code: app[1]! };
  const web = new RegExp(`^(https:\\/\\/[^/?#]+)\\/q\\/${CODE}${TAIL}`, "i").exec(s);
  if (web && hostOf(web[1]!) === hostOf(webUrl)) return { ok: true, code: web[2]! };
  // Local development only: when the configured web URL itself is http.
  const dev = new RegExp(`^(http:\\/\\/[^/?#]+)\\/q\\/${CODE}${TAIL}`, "i").exec(s);
  if (webUrl.startsWith("http://") && dev && hostOf(dev[1]!) === hostOf(webUrl)) return { ok: true, code: dev[2]! };
  return { ok: false, reason: "unsupported" };
}

const reported = new Set<string>();
/** True the first time a code is seen in this app session, so qrScanned is reported once per scanned code. */
export const firstTime = (code: string) => (reported.has(code) ? false : (reported.add(code), true));
export const resetReported = () => reported.clear();
