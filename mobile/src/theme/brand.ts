/**
 * The SceneSeen look. Change the brand here and every screen follows.
 *
 * Two ideas carry it: corner BRACKETS mark what we saw on screen, and SUBTITLES say what it is.
 */
export type Palette = {
  background: string;
  surface: string; // image placeholders, secondary buttons
  text: string;
  muted: string;
  line: string;
  accent: string; // main action and brackets
  onAccent: string;
};

export const palettes: Record<'light' | 'dark', Palette> = {
  dark: {
    background: '#12100E',
    surface: '#211D1A',
    text: '#F6F1E9',
    muted: '#A9A097',
    line: '#2E2925',
    accent: '#E2A93B',
    onAccent: '#15110E',
  },
  light: {
    background: '#FFFFFF',
    surface: '#F2F1EF',
    text: '#15110E',
    muted: '#6B655F',
    line: '#E4E1DD',
    accent: '#E2A93B',
    onAccent: '#15110E',
  },
};

/** The area around a photo of the screen: always dark, like the room you watch TV in. */
export const stage = {
  background: '#0B0A09',
  bracket: '#E2A93B',
  captionBackground: 'rgba(11, 10, 9, 0.84)',
  captionText: '#FFD16B',
  dot: '#FFFFFF',
};

/** The temporary logo keeps its own colours, and sits on an ink tile on light backgrounds. */
export const logo = { left: '#E2A93B', right: '#F3EBDF', tile: '#15110E' };

// Readex Pro covers Latin and Arabic, so the app can be translated without changing typeface.
export const fonts = {
  regular: 'ReadexPro_400Regular',
  medium: 'ReadexPro_500Medium',
  semibold: 'ReadexPro_600SemiBold',
};

export const type = {
  title: { fontFamily: fonts.semibold, fontSize: 26, lineHeight: 33, letterSpacing: -0.4 },
  heading: { fontFamily: fonts.semibold, fontSize: 19, lineHeight: 26, letterSpacing: -0.2 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 24 },
  label: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 },
  small: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  smallStrong: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
  caption: { fontFamily: fonts.medium, fontSize: 17, lineHeight: 24 },
} as const;

export const space = { xs: 4, s: 8, m: 12, l: 20, xl: 32 };
export const radius = { s: 8, m: 14, l: 22 };
/** Widest the content gets on tablets and desktop browsers. */
export const maxWidth = 560;
