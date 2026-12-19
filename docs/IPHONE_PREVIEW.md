# SceneSeen on your iPhone (Expo Go)

**Which app:** `mobile/` is the official viewer (first section). The rest of this page is for the older `apps/mobile`.

## The official viewer (`mobile/`)

**Run on a real iPhone on 20 December 2026** (Expo Go, QA copy, home Wi-Fi): 10 of 11 tests passed, each confirmed by the owner and, except for the offline message, in the server's records. Open: saving after the sign-in expires (row 10 below), which so far passes only in the browser test. Android, a standalone build and hosted sign-in are not tested.

**Before you start:** Mac and iPhone on the same trusted Wi-Fi (the preview is open to that network while it runs), *Expo Go* on the iPhone, and one Expo account on both (`cd mobile && npx expo login`, once).

**Start**, using the QA copy with its published shows and test accounts:

```bash
SCENESEEN_VAR=~/Projects/ss-pilot-qa /Users/shady/Projects/SceneSeen/.venv/bin/python scripts/preview.py --viewer
```

Allow incoming connections if macOS asks, then scan the QR code with the iPhone camera. Ctrl+C stops everything. Sign in only with a QA test account: in this mode the phone talks plain http over your Wi-Fi. Hosted sign-in always needs https and is refused here.

| # | Do this on the iPhone | Expected |
|---|---|---|
| 1 | Open the app | Home screen, no red error page |
| 2 | Saved → sign in with your QA account | "Saved to your SceneSeen account" |
| 3 | On the Mac, open `http://<mac-ip>:3000`, sign in as the same person, save a product. On the phone press *Refresh saved products* | The product appears |
| 4 | Remove it on the phone, reload Saved on the Mac | It is gone on the Mac |
| 5 | Play `cairo_hour_demo.mp4` full screen on the Mac, paused at 0:22 or 0:40; *Take a photo* (the QA copy holds The Office Hour twice, so that film asks "Which one is it?") | The scene number and show; Exact reads "Seen on screen", the rest "Similar" |
| 6 | *Choose a screenshot* of the same scene | Same result |
| 7 | Photograph something unrelated | No show is named |
| 8 | Open a product, then its shop | The shop opens in the in-app browser |
| 9 | On the Mac, open the brand's Engagement page | The product view and shop visit are counted |
| 10 | Leave the phone signed in for 35 minutes, then save something | It still works, with no sign-in prompt |
| 11 | Airplane Mode, take a photo, then turn it off and *Try again* | "SceneSeen couldn't be reached", then the result |

**Which account?** Only accounts in the QA copy work here, not your account on the hosted site. To set a new password for one (asked twice, never shown): `SCENESEEN_VAR=~/Projects/ss-pilot-qa /Users/shady/Projects/SceneSeen/.venv/bin/python -m backend dev-accounts --role admin`. This makes the account an administrator of the QA copy.

Write PASS or FAIL beside each, with a screenshot for a FAIL.

---

# The older app (`apps/mobile`)

You need the Mac and the iPhone on the **same Wi-Fi** (not a guest network), and *Expo Go* from the App Store.

**Once: sign in.** On a real iPhone, Expo Go opens a local project only when the Mac and the phone use the same Expo account.
1. Run `cd apps/mobile && npx expo login` on the Mac.
2. In Expo Go, tap the account icon (top right) and sign in with the same account.

Android needs no account. See <https://docs.expo.dev/troubleshooting/expo-go-sign-in-required/>.

## Start

1. On the Mac: `.venv/bin/python scripts/preview.py --phone`. This starts the API with its AI worker, the website and the mobile server. Allow incoming connections if macOS asks.
2. Scan the QR code with the iPhone Camera and choose *Open in Expo Go*. If iOS asks about the local network, allow it. You can also type the `exp://<mac-ip>:8081` address printed by the script into Expo Go.
3. Play the video on the Mac, full screen: `open data/acceptance/the_office_hour_e1.mp4` (or `data/synthetic/cairo_hour_demo.mp4`).

## Before scanning: Diagnostics

Profile → **Diagnostics** (development builds only) shows:
- the API address and whether the phone reaches it (with latency)
- whether the recognition index is ready
- camera permission
- the last scan request and result
- the last 30 `[scan]` steps

The same `[scan]` lines appear in the Mac terminal that runs the preview.

| If Diagnostics shows | Then |
|---|---|
| `/health` fails | The phone cannot reach the Mac. Check the Wi-Fi, VPN and macOS firewall, and that the address is the Mac's current one. |
| `index_available: false` | No published video is indexed yet. |
| Camera "denied" | iPhone Settings → Expo Go → Camera. |

## The test (please note each result)

| Step | Expected | `[scan]` lines in the terminal |
|---|---|---|
| Tap Scan | Camera opens. The shutter says "Camera starting" until ready. | `camera:mounted`, `camera:onCameraReady` |
| Photograph the playing video | Shutter feedback, then a gold sweep while it searches | `takePictureAsync:resolved`, `upload:start`, `upload:ok` |
| Result | The matched frame, the gold box on the object, and the sheet rises | `outcome: recognised` |
| Tap another object | The box moves, with a light tick | |
| Similar products | Real photos, swipe left and right | |
| Save | Haptic, the mark fills | |
| Shop | In-app browser opens the brand's product page | |
| Photograph something unrelated | "Scene not recognised", objects in the photo, no invented show | `outcome: unknown` |

If anything fails, send the `[scan]` lines or a screenshot of Diagnostics.

Expo Go cannot show the final icon or splash, handle `sceneseen://` links, or test push notifications. Those need a development build, which needs an Apple account; we haven't bought one.

## Live debugging session

Nothing in this section has been run on a device yet: it is the script for the owner. Each step says what to open, what to press, and what must appear. Write the result next to each step; for any FAIL use **Share diagnostics** (Profile → Diagnostics → *Share diagnostics*) and send the text. The text has no tokens, no e-mail address and no photos.

Prerequisite: `scripts/preview.py --phone` is running, the iPhone is on the same Wi-Fi, and the app is open in Expo Go.

### Part 1. Diagnostics (5 minutes)

Open **Profile → Diagnostics**. The top of the page is **Tests**. Every test shows a word (PASS, FAIL, SKIPPED), its endpoint, `http` status, time, and on a failure `failed at:` (one of `prepare-file`, `build-request`, `send`, `http-status`, `parse`, `render`), `kind:` (network, request, file, auth, validation, timeout, model, server, parse, render) and a request id. The same request id is in the Mac log (`grep <id> data/platform/preview-api.log`).

| Step | Press | Expected |
|---|---|---|
| 1 | **Run all tests** | a, b, c, d and g run one after the other. |
| a | (automatic) *Server reachable, GET /health* | PASS, `http: 200`, `x-request-id echoed: yes`. FAIL at `send`, kind `network` = the phone cannot reach the Mac (Wi-Fi, VPN, firewall). |
| b | (automatic) *Signed-in request, GET /api/v1/me* | Signed out: SKIPPED "not signed in". Signed in: PASS `http: 200`. FAIL kind `auth` (401) = sign in again. |
| c | (automatic) *Small JSON request, POST /api/v1/events* | PASS `http: 200`, "dry run: rejected by the server ... nothing recorded". This is a real JSON POST that the server refuses by design, so it never reaches analytics. |
| d | (automatic) *Upload a bundled image* | PASS `http: 201`, `outcome=recognised path=known scene items=7`. **This is the test of the iPhone upload fix** (`expo-file-system` `File` as the image part). FAIL at `build-request`, kind `request`, text "`uri` is not supported" = the old bug is back. FAIL at `prepare-file`, kind `file` = the bundled image could not be read. |
| g | (automatic) *Full scene analysis* | PASS with `outcome=recognised path=known scene items=7 ... in <ms>`. FAIL at `render` = the answer arrived but cannot be drawn. |
| 2 | **Choose a photo** under *e* | The photo picker opens. Choose any photo. PASS with `picked WxH -> sent WxH` and an outcome. Closing the picker without a photo gives SKIPPED (not a failure). |
| 3 | **Open camera** under *f* | A small camera view appears (allow the camera if asked). When the button says **Capture and scan**, press it. PASS with `captured, sent WxH` and an outcome. |
| 4 | **Share diagnostics** | The share sheet opens with a text report: all results, no tokens, no e-mail. |

Reading a failure: `stage` says *where*, `kind` says *what*. network = no route to the Mac. request = the app could not build the request (a bug). file = the photo could not be read. auth = 401/403. validation = another 4xx (the server refused the input). timeout = no answer in time. model = 503, recognition is off on the server. server = other 5xx. parse = the answer was not JSON. render = the answer had the wrong shape.

### Part 2. The scanner (10 minutes)

Open the **Scan** tab. Play `data/acceptance/the_office_hour_e1.mp4` full screen on the Mac.

| Step | Do | Expected |
|---|---|---|
| 1 | Open Scan | Camera, "Camera starting" for about a second, then the shutter is enabled. |
| 2 | Photograph the video | Shutter feedback; the status line reads *Preparing the photo*, then *Finding the scene* with a **Cancel** button; the gold sweep runs only while it waits. |
| 3 | Photograph again and press **Cancel** while *Finding the scene* shows | You are back at the live camera at once. When the cancelled scan's answer comes late, nothing appears. |
| 4 | Photograph the video again | The matched frame, the gold box on the object, the sheet rises. Tap another object: the box travels, light tick. Exact (if any) is labelled Exact; the rest is **Similar**. |
| 5 | On this result press **Select an area** | The photo fills the top; the sheet goes down; a hint says *Drag a rectangle around the item*; **Find similar** is disabled. |
| 6 | Drag a rectangle with your finger around anything, release | A gold rectangle follows your finger and the rest dims; **Find similar** becomes enabled. A tiny drag keeps it disabled with *Make the area a little larger.* |
| 7 | Press **Find similar** | *Looking for similar items*, then back to the results with a new object **Your selection** selected (gold box on your area) and Similar items, or the card **No close match yet**. If the Mac API was started before the endpoint existed you get *Area search is not available right now* (restart the API); the screen stays usable. |
| 8 | Press **Scan again** (at the bottom of the sheet) or ✕ | Back to the live camera. |
| 9 | Photograph something unrelated that has clothes or bags in it (a magazine, another screen) | **Discover products from this scene** (not an error card). Your photo is shown whole with a thin white box on each object found; the first object is selected (gold box) with its own **Similar alternatives**. **Scan again** is the gold button at the top of the sheet. No Exact anywhere. |
| 10 | Tap another box on the photo, or another chip | The gold box travels to it; its own Similar row appears. An object without products shows **No close match yet**. |
| 11 | Press **Select an area** and draw around an object | Same as step 5-7: **Your selection** is added next to the detected objects. |
| 12 | Turn Airplane Mode on, photograph anything | After a moment: *Cannot reach the server*, with **Scan again** and **Send the same photo again**. Turn Airplane Mode off, press **Send the same photo again**: it works. |
| 13 | Start a scan and press the Home button at once, come back | The camera is live, the shutter works (never stuck greyed out). |
| 14 | Start a scan and switch to the Home tab, then back to Scan | The live camera; no spinner left over; a late answer does not pop up. |
| 15 | Switch the app language to Arabic (in the app's settings), restart the app, repeat 9-11 | The heading reads *اكتشف منتجات من هذا المشهد*; text and buttons are right-to-left; the photo and its boxes are not mirrored. |

Also send, from Expo's terminal on the Mac, the `[scan]` lines of any step that did not behave as written. The new ones are `region:*` and `upload:cancelled (replaced or cancelled)`.
