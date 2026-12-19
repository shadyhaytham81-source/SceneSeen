import { opsApi } from "./api";
import { OpsError, putBlob } from "./http";
import type { UploadSession } from "./types";

export const CHUNK = 8 * 1024 * 1024;          // the web proxy accepts at most 12 MiB per request
export const HASH_LIMIT = 512 * 1024 * 1024;   // hashing reads the whole file into memory; bigger files are checked by the server instead
export const VIDEO_EXT = [".mp4", ".mov", ".mkv", ".webm"];

/** Why a file cannot be used, or null. The server checks again and has the final word. */
export function fileProblem(f: Pick<File, "name" | "size" | "type">, maxMb?: number): string | null {
  const dot = f.name.lastIndexOf(".");
  const ext = dot >= 0 ? f.name.slice(dot).toLowerCase() : "";
  if (!VIDEO_EXT.includes(ext)) return `“${f.name}” is not a supported video. Use ${VIDEO_EXT.join(", ")}.`;
  if (f.size === 0) return "This file is empty.";
  if (f.type && !f.type.startsWith("video/") && f.type !== "application/octet-stream") return `This file reports its type as ${f.type}, not video.`;
  if (maxMb && f.size > maxMb * 1048576) return `This file is ${(f.size / 1048576).toFixed(0)} MB. The limit is ${maxMb} MB.`;
  return null;
}
export async function sha256Hex(file: File): Promise<string | null> {
  if (file.size > HASH_LIMIT || !globalThis.crypto?.subtle) return null;
  const d = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const transient = (e: unknown) => e instanceof OpsError && (e.code === "network" || e.status >= 500);
const wait = (ms: number, s?: AbortSignal) => new Promise<void>((r) => { const t = setTimeout(r, ms); s?.addEventListener("abort", () => { clearTimeout(t); r(); }, { once: true }); });

/** Send the file in order from where the server says it is. Resumes after a dropped chunk (three tries, then throws). */
export async function sendChunks(file: File, session: UploadSession, onSent: (bytes: number) => void, signal: AbortSignal): Promise<UploadSession> {
  let cur = session;
  let offset = (await opsApi.upload(session.id)).received;     // always ask: a resumed upload starts where the server stopped
  onSent(offset);
  while (offset < file.size) {
    const end = Math.min(file.size, offset + Math.min(CHUNK, cur.chunk_max_bytes));
    for (let attempt = 0; ; attempt++) {
      try {
        cur = await putBlob<UploadSession>(`/uploads/${session.id}/chunks`, { offset }, file.slice(offset, end), (n) => onSent(offset + n), signal);
        break;
      } catch (e) {
        if (signal.aborted) throw new OpsError(0, "cancelled", "Upload cancelled.");
        if (e instanceof OpsError && e.code === "offset_mismatch" && typeof e.extra.received === "number") { cur = await opsApi.upload(session.id); offset = cur.received; break; }
        if (!transient(e) || attempt >= 2) throw e;
        await wait(800 * 2 ** attempt, signal);
        offset = (await opsApi.upload(session.id)).received;
        if (offset >= end) break;
      }
    }
    offset = Math.max(offset, cur.received);
    onSent(offset);
  }
  return cur;
}
