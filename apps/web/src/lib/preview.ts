import "server-only";
import { headers } from "next/headers";
import { API, WEB } from "./config";
export async function previewEnabled(){
  const h=await headers();
  return process.env.AUTH_PROVIDER !== "supabase" && !!process.env.SCENESEEN_PREVIEW_ACCOUNTS && /^http:\/\/127\.0\.0\.1:\d+$/.test(WEB)
    && /^http:\/\/127\.0\.0\.1:\d+$/.test(API) && h.get("host")===new URL(WEB).host
    && !h.get("forwarded") && (!h.get("x-forwarded-host") || h.get("x-forwarded-host")===h.get("host"))
    && ["127.0.0.1","::ffff:127.0.0.1"].includes(h.get("x-forwarded-for")??"");
}

/** The one-time "create my all-access account" form: the local preview, plus a flag only the QA start script sets. */
export async function ownerSetupEnabled() {
  const v = process.env.SCENESEEN_VAR ?? "";
  return process.env.SCENESEEN_OWNER_SETUP === "1" && v.includes("/ss-pilot-qa") && !!process.env.SCENESEEN_PYTHON && !!process.env.SCENESEEN_REPO && await previewEnabled();
}

/** E-mail of the account already made through that form, or null. Read from the QA data folder; holds no password. */
export async function ownerAccount(): Promise<string | null> {
  try { return JSON.parse(await (await import("node:fs/promises")).readFile(`${process.env.SCENESEEN_VAR}/owner-account.json`, "utf8")).email ?? null; } catch { return null; }
}
