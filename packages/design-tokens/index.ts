/**
 * SceneSeen brand tokens. Source: the launch film's own source values (accent #f2b544, text #f3efe8, teal #6cb4a8, similar text #9fded2,
 * surfaces #0b0b0d / #141418 / #1d1d23), reconciled with the redesign brief (#090909, #141416, #222224, #F4B64C, #F3F0EA, #92C9C5). docs/DESIGN.md
 */
export const color = {
  canvas: "#090909",      // the dark room
  surface: "#141416",     // sheets, panels
  raised: "#222224",      // cards on surfaces, controls
  hair: "#2e2e31",        // borders: rgba(255,255,255,.1) on surface
  text: "#f3efe8",        // warm white
  muted: "#a39e96",       // secondary text (7.3:1 on canvas)
  gold: "#f2b544",        // primary action and Exact. Nothing else
  goldInk: "#1a1408",
  goldDeep: "#3a2c10",    // gold-tinted surface for selected rows
  teal: "#92c9c5",        // Similar. Nothing else
  tealInk: "#0d2422",
  tealDeep: "#14302d",
  go: "#8fe0a8", stop: "#f0837a", stopInk: "#2a0a08",
} as const;
export const font = { text: "Inter", arabic: "IBM Plex Sans Arabic" } as const;
/** Film type: tight bold sentences, spaced uppercase kickers. Arabic never gets letter-spacing. */
export const type = { displayTracking: -0.03, titleTracking: -0.02, kickerTracking: 0.28, wordmarkTracking: 0.28 } as const;
export const space = [0, 4, 8, 12, 16, 24, 32, 48, 72] as const;
export const radius = { frame: 14, card: 20, sheet: 30, pill: 999 } as const;
export const ratio = { frame: 16 / 9, poster: 2 / 3, product: 4 / 5 } as const;
/** The mark: two panes, 34 : 8 (gap) : 58 of the width, height 74/118. Also the product's signature split. */
export const mark = { width: 118, height: 74, gold: { x: 0, w: 40.12 }, pane: { x: 49.56, w: 68.44 }, r: 14 } as const;
/** Milliseconds, from the brief's motion choreography. */
export const motion = { capture: 130, save: 150, tab: 190, hover: 180, sheet: 300, logo: 420, stagger: 42, staggerMax: 200 } as const;
export const ease = { out: [0.22, 1, 0.36, 1], inOut: [0.65, 0, 0.35, 1] } as const;
export const spring = { sheet: { damping: 30, stiffness: 300, mass: 0.9 } } as const;      // minimal overshoot
