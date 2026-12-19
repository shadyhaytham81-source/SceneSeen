# SceneSeen mobile (`@sceneseen/mobile`)

Expo SDK 58, Expo Router, TypeScript. Viewers scan the TV screen or a QR code and find the products in the scene.
Shares `@sceneseen/api-client` and `@sceneseen/design-tokens` with the web app (TypeScript source, resolved by `metro.config.js`).

## Run it

```bash
pnpm install                 # at the repo root
# API on http://localhost:8000 (backend), then:
pnpm --filter @sceneseen/mobile start      # or: pnpm mobile
```

| Script | What |
|---|---|
| `start` | Expo dev server (QR code for your phone) |
| `web` | `expo start --web --port 8081` (CORS allows 8081/8082 in dev) |
| `typecheck` | `tsc --noEmit` |
| `test` | jest-expo + Testing Library |
| `export:web` | static web export to `dist/` |

Environment (all optional): `EXPO_PUBLIC_API_URL` (default `http://localhost:8000`), `EXPO_PUBLIC_WEB_URL` (default `http://localhost:3000`, used for share links and to accept `https://<web>/q/CODE` QR codes), `EXPO_PUBLIC_WEB_HOST` (universal-link host in `app.config.ts`).
In development on a device, `localhost` is rewritten to the machine that serves the bundle (from `expo-constants` `hostUri`), so the phone must be on the same Wi-Fi as the Mac running the API. The API must listen on the network (`--host 0.0.0.0`) and allow the Expo origin in CORS only if you test the web build.

## On a phone

**Expo Go** (fastest): install Expo Go from the store, run `pnpm mobile`, scan the terminal QR code. Camera, image picker, secure store and haptics all work in Expo Go. Custom schemes work as `exp://...`; the `sceneseen://` scheme and universal links need a development build.

**Development build** (needed for the `sceneseen://` scheme, universal links and a release-like app):

```bash
cd apps/mobile
npx eas-cli login
npx eas-cli build --profile development --platform android   # or ios (simulator build is the default for ios here)
```
Install the build, then `pnpm mobile` and open it from the dev client.

**Test builds**: `eas build --profile preview` (internal distribution APK / ad-hoc iOS) and `--profile production` (store builds, auto-increment). No submit step is configured. Replace the `*.sceneseen.example` URLs in `eas.json` with the real API and web origins.

## Deep links

Scheme `sceneseen`. Routes mirror the web: `/q/[code]`, `/episodes/[id]`, `/scenes/[id]`, `/products/[id]`, `/shows/[slug]`. QR codes accepted: `https://<web>/q/CODE` and `sceneseen://q/CODE` only.
Universal links are placeholders: set `EXPO_PUBLIC_WEB_HOST`, host `/.well-known/apple-app-site-association` (iOS, `applinks`) and `/.well-known/assetlinks.json` (Android) on that host, then rebuild.

## Design (docs/DESIGN.md is binding)

- Tokens from `@sceneseen/design-tokens` (`color`, `font`, `type`, `mark`, `motion`, `ease`, `spring`) through `src/theme.ts`. Inter for Latin, IBM Plex Sans Arabic for Arabic (picked by language in `components/Text.tsx`; Arabic gets no letter-spacing or uppercase).
- `BrandMark` draws the logo with plain Views from `mark`; `scripts/make-assets.mjs` renders the same geometry into the icon, adaptive icon, splash and favicon.
- **Panes** (`components/Panes.tsx`) is the one motion element: two Animated.Views driven by `paneState()` from `@sceneseen/design-tokens/panes` (launch reveal, viewfinder, shutter, searching sweep, found box, unknown). Reanimated on the UI thread; JS only sets targets.
- **SceneLens** (`features/lens`, the gold Scan tab) is one screen: camera, shutter, request (cancellable with an AbortSignal), the captured picture rising into the header while the results sheet (`features/ResultsSheet.tsx`, pan with velocity, half/full detents) rises, then the picture dissolves into the matching scene frame so the gold box sits on real `spots[]` coordinates. The sweep exists only while the request is pending (`lib/scanPhase.ts`).
- Browsing (`features/browse`): This scene / Episode / Series under a collapsing scene frame with tappable hotspots (`lib/browse.ts`: hotspot geometry, frame choice, category filter, timeline).
- Reanimated 4.7 + worklets 0.13 + gesture-handler 3.3 (the versions `expo install` picks for SDK 58). `babel-preset-expo` adds the worklets plugin itself, so there is no babel.config.js. Jest uses a small Reanimated stand-in in `jest.setup.ts`.
- Not done: shared-element transition from a product tile to the product page (Reanimated shared transitions are not stable on web; the product image fades in instead).

## Notes

- Session tokens live in `expo-secure-store` (memory only on web). Refresh tokens rotate, so one refresh is shared by all parallel requests (`src/lib/session.ts`).
- Exact (gold outlined card, "Exact match", the real source) and Similar (teal pill, "Similar alternatives", "Not the same item") are always separate; similarity scores are never shown.
- Language switch to Arabic flips the layout direction; native needs an app restart to fully mirror (a note is shown).
- Icons/splash are generated: `node scripts/make-assets.mjs`.
- React 19.3 is required by SDK 58; `apps/web` keeps its own 19.2.3 in `apps/web/node_modules`. Metro is pinned to one copy.
- TypeScript stays at 5.9 (shared with the other workspaces); `expo-doctor` would prefer 6.0 and is told to ignore it.
- No phone or simulator was available when this was written: verified with typecheck, jest, `expo export` (web, ios, android) and the web build in Chromium with a fake camera.
