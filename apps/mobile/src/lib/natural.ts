import { useState } from "react";

/** The shape of a film frame once it has loaded (16:9 until then, while nothing is visible anyway). Boxes need it when the picture is cropped. */
export function useNatural(uri: string | null | undefined): [number, (e: { source?: { width?: number; height?: number } | null }) => void] {
  const [n, set] = useState<{ uri: string; a: number } | null>(null);
  return [n && n.uri === uri ? n.a : 16 / 9, (e) => { const s = e?.source; if (uri && s?.width && s?.height) set({ uri, a: s.width / s.height }); }];
}
