# Graduation demonstration (about 12 minutes)

Film: *Tears of Steel*, (CC BY 3.0) Blender Foundation, mango.blender.org. Brand "Demo Atelier" is **fictional**; its product photos are cut from the same film, so Exact is true by construction. Say this out loud.

**Before:** `python -m backend demo`, then `python scripts/make_cairo_demo.py` and `python -m backend demo-cairo` (the HD show, needs the launch film's assets), then `python -m backend serve --worker` and `pnpm web`. Passwords: `data/platform/demo_accounts.json`. Rehearse offline: nothing needs the internet after the first setup. To show analysis live, create a second episode; with cached results it takes about 20 seconds.

| # | Show | Where | Say |
|---|---|---|---|
| 1 | A catalogue is imported, one row is refused with a reason | brand: Import catalogue | re-import updates, never duplicates |
| 2 | Upload is refused without a right, then accepted; analysis runs | producer: episode > Overview | rights are enforced by the system |
| 3 | Scenes, shots, separate objects; split, merge, add a box | producer: Review | two shirts are two objects |
| 4 | Stylist identifies with evidence; verifier approves | stylist: Review, verifier: Verification | the same person cannot do both |
| 5 | Publish; create a QR code | producer: Publish, show page | versions and rollback |
| 6 | Scan the QR with a phone; photograph the laptop screen | phone, `/scan` | only indexed, published episodes are known |
| 7 | An unrelated photo | `/scan` | it says it does not know, and offers the manual choice |
| 8 | Exact and Similar side by side | episode page, Arabic too | never a similarity percentage |
| 9 | Open the shop link | product page | goes to example.com with tracking tags |
| 10 | The brand's report | brand: Report | observed, engagement, unavailable: three different things |
| + | Verifier revokes: Exact disappears at once. Partner player: `/partner-demo.html` | | |

The same steps run automatically: `python scripts/e2e.py`. **Phone on the same Wi-Fi:** `HOST=0.0.0.0 API_URL=http://<mac-ip>:8000 WEB_URL=http://<mac-ip>:3000 python -m backend serve --worker`, and start the web app with the same `API_URL`/`NEXT_PUBLIC_*` values.

Everything in one command afterwards: `python scripts/preview.py` (add `--phone` for an iPhone on the same Wi-Fi, `docs/IPHONE_PREVIEW.md`).
