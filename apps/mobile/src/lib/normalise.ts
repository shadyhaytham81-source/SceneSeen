import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { scanTrace } from "./scanTrace";

export const MAX_SIDE = 1600;
export const JPEG_QUALITY = 0.8;
export interface Normalised { uri: string; width: number; height: number; changed: boolean }

/** Target size for a long side cap, never upscaling. Pure. */
export function fitWithin(w: number, h: number, max = MAX_SIDE): { width: number; height: number } {
  const long = Math.max(w, h);
  if (!(long > max)) return { width: w, height: h };
  const k = max / long;
  return { width: Math.round(w * k), height: Math.round(h * k) };
}

/**
 * Every photo that is uploaded goes through here: decoded with its EXIF orientation applied (so the pixels are upright), HEIC and PNG become JPEG,
 * and the long side is capped at 1600 px at quality 0.8. If the module fails the original is returned and the failure is traced:
 * the server then decides whether it can read it.
 */
export async function normaliseImage(uri: string): Promise<Normalised> {
  const t0 = Date.now();
  scanTrace.log("normalise:start", { uri });
  try {
    const ctx = ImageManipulator.manipulate(uri);
    const upright = await ctx.renderAsync();
    const target = fitWithin(upright.width, upright.height);
    const resized = target.width !== upright.width;
    const ref = resized ? await ImageManipulator.manipulate(upright).resize(upright.width >= upright.height ? { width: target.width } : { height: target.height }).renderAsync() : upright;
    const out = await ref.saveAsync({ format: SaveFormat.JPEG, compress: JPEG_QUALITY });
    scanTrace.log("normalise:done", { uri: out.uri, from: `${upright.width}x${upright.height}`, to: `${out.width}x${out.height}`, resized, ms: Date.now() - t0 });
    return { uri: out.uri, width: out.width, height: out.height, changed: true };
  } catch (e) {
    scanTrace.warn("normalise:failed", { message: e instanceof Error ? e.message : String(e), ms: Date.now() - t0 });
    return { uri, width: 0, height: 0, changed: false };
  }
}
