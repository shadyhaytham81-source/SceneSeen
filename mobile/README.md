# SceneSeen app

The viewer app (Expo SDK 58, React Native, TypeScript): iPhone, Android and web from one codebase. Photograph the TV,
see similar clothes from partner brands, save them or open the brand's shop.

## Run it

Needs Node 22+ and the backend set up with its `.env` file ([backend README](../backend/README.md#start-it)). Two
terminals, both starting in the project folder:

```bash
.venv/bin/python -m uvicorn backend.main:app --host 0.0.0.0 --port 8100
```

```bash
cd mobile && npm install && npm run web
```

**On your phone:** same Wi-Fi as the computer, run `npm start` in `mobile/`, and scan the QR code with Expo Go. Both must
be signed in to the same Expo account (`npx expo login` on the computer). Without an account, open
`http://<computer's Wi-Fi address>:8081` in the phone's browser. The app finds the backend on the computer by itself. For a deployed backend, set `EXPO_PUBLIC_API_URL`.

## Where to change things

| To change | Edit |
|---|---|
| Colours, fonts, spacing, corner radius | `src/theme/brand.ts` |
| Logo | `src/components/Logo.tsx` (app icons are in `assets/`) |
| Any text, or add a language | `src/copy/en.ts` |
| A screen | `src/app/` (one file per screen) |
| Buttons, cards, brackets, subtitles | `src/components/` |
| How the app talks to the backend | `src/api/` |
| What is kept on the phone (saved items, recent scans) | `src/state/` |
| Which clothes a scan looks for, and how sure it must be | `backend/services/wardrobe.py` |
| How strict matching is | `match_cutoff` in `backend/settings.py` |
| How matching learns from Yes / Mid / No | [backend README](../backend/README.md#learning-from-ratings) |
| Which models run | `backend/deps.py` |

Check types with `npm run typecheck`.

## Not built yet

Accounts, show/episode tagging (so no "Seen on screen" labels), filters, and recommendations. To keep clicks and scans
when the backend restarts, connect Supabase ([backend README](../backend/README.md#supabase-shared-database)).

The current catalogue is for internal testing only: get each brand's agreement before showing its products publicly.
