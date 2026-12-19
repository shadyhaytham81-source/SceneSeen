import { api } from "@/lib/api";

export interface UploadResult { ok: boolean; status: number; message: string | null; code?: string; /** The episode that already holds the same video, when you may see it. */ existing?: string }
/** PUT the raw file with progress. Goes through the same-origin proxy so the cookie session applies. */
export function uploadRaw(path: string, file: File, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<UploadResult> {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open("PUT", `/api/proxy${path}`);
    x.setRequestHeader("content-type", file.type || "application/octet-stream");
    x.setRequestHeader("accept", "application/json");
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    const failure = () => { try { return (JSON.parse(x.responseText) as { error?: { message?: string; code?: string; existing_episode?: { episode_id: string } } }).error; } catch { return undefined; } };
    x.onload = () => {
      const e = x.status >= 300 ? failure() : undefined;
      resolve({ ok: x.status >= 200 && x.status < 300, status: x.status, message: x.status >= 300 ? e?.message ?? `Upload failed (${x.status}).` : null, code: e?.code, existing: e?.existing_episode?.episode_id });
    };
    x.onerror = () => resolve({ ok: false, status: 0, message: "The connection dropped during the upload. Check your internet and try again." });
    x.onabort = () => resolve({ ok: false, status: 0, message: "Upload cancelled." });
    signal?.addEventListener("abort", () => x.abort());
    x.send(file);
  });
}
/** Fetch through the proxy with the session and save as a file. */
export async function download(path: string, filename: string): Promise<void> {
  const r = await api.raw("GET", path);
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export const MAX_IMAGE_MB = 10;
export function imageError(f: File): string | null {
  if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) return "Use a PNG, JPEG or WebP image.";
  if (f.size > MAX_IMAGE_MB * 1024 * 1024) return `Images must be smaller than ${MAX_IMAGE_MB} MB.`;
  return null;
}
