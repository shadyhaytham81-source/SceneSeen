export type ShortcutAction = "next" | "prev" | "confirm" | "notCommercial" | "identify" | "play" | "help";
export interface KeyInfo { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; tag?: string; editable?: boolean; dialogOpen?: boolean }
const TEXT = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const KEYS: Record<string, ShortcutAction> = { j: "next", k: "prev", c: "confirm", x: "notCommercial", i: "identify", " ": "play", "?": "help" };

/** Maps a key press to a review action. Typing in a field, using modifiers or an open dialog never triggers one. */
export function shortcutFor(e: KeyInfo): ShortcutAction | null {
  if (e.ctrlKey || e.metaKey || e.altKey || e.editable || e.dialogOpen) return null;
  const tag = (e.tag ?? "").toUpperCase();
  if (TEXT.has(tag)) return null;
  const a = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (!a) return null;
  // Space presses buttons and follows links; leave those alone.
  if (a === "play" && (tag === "BUTTON" || tag === "A" || tag === "SUMMARY")) return null;
  return a;
}
export const SHORTCUT_HELP: { keys: string; text: string }[] = [
  { keys: "j / k", text: "Next / previous object" }, { keys: "c", text: "Confirm the object" }, { keys: "x", text: "Mark as not commercial" },
  { keys: "i", text: "Identify (open the form)" }, { keys: "Space", text: "Play or pause" }, { keys: "?", text: "Show this help" },
];
export const step = (len: number, index: number, dir: 1 | -1) => (len === 0 ? -1 : index < 0 ? (dir === 1 ? 0 : len - 1) : Math.min(len - 1, Math.max(0, index + dir)));
