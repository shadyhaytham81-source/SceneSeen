/**
 * The SceneSeen look. Change the brand here and every screen follows.
 *
 * Flat bright colours, big rounded words, and people cut out of the brands' own photos. The scan itself is always
 * shown as a normal photo. Opening a product fills the page with that product's colour (`takeover`).
 */
export type Palette = {
  background: string;
  surface: string; // quiet buttons, image placeholders
  text: string;
  muted: string; // secondary words; still dark enough to read easily
  line: string;
  accent: string; // the main action
  onAccent: string;
  hero: string; // behind the home page and the scan
  ask: string; // behind "Pick the closest one"
};

export const bright = { sky: '#B9D7FF', sun: '#FFE14D', rose: '#FFB3D1', mint: '#C8F2B0', ink: '#13204A', white: '#FFFFFF' };

export const palettes: Record<'light' | 'dark', Palette> = {
  light: {
    background: '#FFFFFF',
    surface: '#EEF2FA',
    text: bright.ink,
    muted: '#3E4970',
    line: '#D9DFED',
    accent: bright.ink,
    onAccent: '#FFFFFF',
    hero: bright.sky,
    ask: bright.sun,
  },
  dark: {
    background: '#0C1330',
    surface: '#1D2750',
    text: '#FFFFFF',
    muted: '#CDD5EE',
    line: '#2B3767',
    accent: bright.sun,
    onAccent: bright.ink,
    hero: '#1B2A63',
    ask: '#1B2A63',
  },
};

/** Product tiles take these in turn. They stay bright in dark mode, so the words on them are always ink. */
export const tiles = [bright.rose, bright.mint, bright.sun, bright.sky];

/** Swatches for the colour groups in the backend's product_taxonomy.json. */
export const swatches: Record<string, string> = {
  black: '#1B1B1F', white: '#FFFFFF', grey: '#8F939C', beige: '#D9C4A0', brown: '#7B5332', red: '#D5392E',
  pink: '#F291B8', orange: '#F0832B', yellow: '#F2C230', green: '#3F9A57', blue: '#2F6BD0', purple: '#7F55B8',
};

/** The page behind an open product. Never the garment's exact colour, or it would disappear into it. */
export const takeover: Record<string, string> = {
  black: '#9AA6C4', white: '#8DB8F5', grey: '#B4C0D8', beige: '#C99A5B', brown: '#D98A55', red: '#F26B5B',
  pink: '#F56FA6', orange: '#FFA24D', yellow: '#FFE98A', green: '#79C98B', blue: '#6FA3F5', purple: '#B08BE6',
};

// Readex Pro covers Latin and Arabic, so the app can be translated without changing typeface.
export const fonts = {
  regular: 'ReadexPro_400Regular',
  medium: 'ReadexPro_500Medium',
  semibold: 'ReadexPro_600SemiBold',
  bold: 'ReadexPro_700Bold',
};

export const type = {
  display: { fontFamily: fonts.bold, fontSize: 58, lineHeight: 58, letterSpacing: -2.6 },
  title: { fontFamily: fonts.bold, fontSize: 32, lineHeight: 36, letterSpacing: -1.2 },
  heading: { fontFamily: fonts.bold, fontSize: 20, lineHeight: 25, letterSpacing: -0.5 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 24 },
  label: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22, letterSpacing: -0.2 },
  small: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  smallStrong: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 19, letterSpacing: -0.2 },
} as const;

export const space = { xs: 4, s: 8, m: 12, l: 20, xl: 32 };
export const radius = { s: 12, m: 18, l: 26 };
/** Widest the content gets on tablets and desktop browsers. */
export const maxWidth = 560;

/** One feel for everything that moves: quick, with a little bounce. */
export const spring = { damping: 17, stiffness: 190, mass: 0.9 };
