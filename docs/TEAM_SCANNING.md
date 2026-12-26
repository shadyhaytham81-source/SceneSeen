# Scanning and labelling as a team

Everyone scans TV shows with the phone app on their own, at home. Every scan, Yes / Mid / No rating and `/label` answer
goes to the team's shared Supabase project, so all the data ends up in one place without sending files around.

- **Part 1** is for the project owner, once.
- **Part 2** is for each teammate, once (about 45 minutes, mostly downloads).
- **Part 3** is what everyone does each time they scan.

> **Privacy.** Scan crops are frames from TV shows: they stay in a private storage bucket and are for our internal
> testing only. Never post them, or screenshots of the `/label` page, anywhere public. Your Supabase secret key opens
> the whole project: never put it in Git, in the app, in a group chat or in a screenshot.

---

## Part 1 — Project owner, once

### 1.1 Create the shared tables and the crop storage

1. Open the Supabase dashboard and pick the SceneSeen project.
2. Left menu → **SQL Editor** → **New query**.
3. Open `backend/db/004_shared_feedback.sql` from the project, copy all of it, paste it into the editor, click **Run**.
4. It should say *Success. No rows returned*. Check: left menu → **Storage** shows a bucket called `scan-crops` marked
   *Private*, and **Table Editor** shows `feedback_items`, `feedback_ratings` and `feedback_truth`.

Run it once only. If it says a table already exists, it has been run before: do nothing.

### 1.2 Add your own name

Open `.env` in the project folder and add a line with your first name (no spaces needed, but they're fine):

```
SCENESEEN_NAME=YourFirstName
```

### 1.3 Move your existing crops, ratings and labels up

In the project folder, with the virtual environment active (`source .venv/bin/activate` on a Mac):

```bash
python -m backend.upload_feedback
```

It prints how many crops, ratings and labels it uploaded. Safe to run twice; nothing is doubled.

### 1.4 Commit and push the code

Teammates can only get what is on GitHub. In the project folder:

```bash
git checkout feature/viewer-app
git status
```

`git status` lists every changed file. Check that **`.env` is not in the list** (it never should be: it is ignored).
Then:

```bash
git add -A
git commit -m "Share scans, ratings and labels in Supabase; fashion model; new brands"
git push origin feature/viewer-app
```

### 1.5 Check that GitHub has exactly what you have

```bash
git fetch origin
git status
git rev-parse --short HEAD
git rev-parse --short origin/feature/viewer-app
```

- `git status` must say **"Your branch is up to date with 'origin/feature/viewer-app'"** and **"nothing to commit,
  working tree clean"**. If it lists files, they were not committed: go back to 1.4.
- The two short codes (for example `a1b2c3d`) must be **identical**. That code is the version teammates must end up
  on. Send it to the team together with the branch name, `feature/viewer-app`.

### 1.6 Create a secret key for each teammate

One key per person, so one can be switched off without affecting the others.

1. Supabase dashboard → **Project Settings** (gear icon, bottom left) → **API Keys**.
2. In the **Secret keys** section, click **Add new secret key** (the button may be called *+ New secret key*).
3. Name it after the person, for example `omar-laptop`, and create it.
4. Click the eye/copy icon to copy it. It starts with `sb_secret_`.
5. Do **not** use or share the *legacy* `service_role` key.

Also copy the **Project URL**: Project Settings → **Data API** (or the **Connect** button at the top). It looks like
`https://abcdefghijkl.supabase.co`, with nothing after `.co`.

### 1.7 Send each teammate their key, privately

Send each person **their own** key in a **one-to-one** message (not the group chat), plus the Project URL, the branch
name (`feature/viewer-app`) and the commit code from 1.5. Ask them to delete the message once the key is in their
`.env`.

If a key leaks or someone leaves the project: API Keys → the key's menu (⋯) → **Revoke / Delete**. Only that person
stops working.

---

## Part 2 — Each teammate, once

You need: a laptop (Mac or Windows) with about 6 GB free, your phone, and the Project URL, your secret key, the branch
name and the commit code from the project owner.

### 2.1 Install the tools (skip what you already have)

| Tool | Mac | Windows |
|---|---|---|
| Git | `xcode-select --install` in Terminal | https://git-scm.com/download/win |
| Python 3.11 | `brew install python@3.11` (Homebrew: https://brew.sh) | https://www.python.org/downloads/ — tick **Add python.exe to PATH** |
| Node.js 22 or newer | `brew install node` | https://nodejs.org (the LTS installer) |
| Expo Go | App Store on your phone | Google Play on your phone |

Check them (open a **new** terminal first):

```bash
git --version
python3.11 --version      # Windows: py -3.11 --version
node --version            # must say v22 or higher
```

### 2.2 Get the code, on the right branch

**If you have never downloaded the project**, in the folder where you keep projects (Mac: not Desktop or Documents if
iCloud syncs them; use e.g. `~/Projects`):

```bash
git clone https://github.com/shadyhaytham81-source/SceneSeen.git
cd SceneSeen
git checkout feature/viewer-app
```

**If you already have it**, go into it and update:

```bash
cd SceneSeen
git status
```

If `git status` lists changed files you want to keep, set them aside first with `git stash` (get them back later with
`git stash pop`). Then:

```bash
git fetch origin
git checkout feature/viewer-app
git pull origin feature/viewer-app
```

### 2.3 Check you have the right version

```bash
git branch --show-current
git rev-parse --short HEAD
```

- The first must print `feature/viewer-app`.
- The second must print **the same code the project owner sent**. If it is different, run
  `git pull origin feature/viewer-app` again; if it is still different, tell the owner (they may not have pushed yet).
- One more check: the file `backend/db/004_shared_feedback.sql` must exist (`ls backend/db` on a Mac, `dir backend\db`
  on Windows).

### 2.4 Set up Python (in the SceneSeen folder)

**Mac:**

```bash
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
```

**Windows (PowerShell):**

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
```

If PowerShell refuses to run the activate script, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once and
try again. The install downloads about 1.5 GB and takes 5–15 minutes. Your prompt now starts with `(.venv)`: you must
activate it like this **in every new terminal** before running Python commands.

If you already had a `.venv` from before, still run the `pip install -r requirements.txt` line: new packages were added.

### 2.5 Create your `.env` file

Mac: `cp .env.example .env` · Windows: `copy .env.example .env`

Open `.env` in any text editor (TextEdit, Notepad, VS Code) and fill in the three lines, with no spaces around `=` and
no quotes:

```
SUPABASE_URL=https://abcdefghijkl.supabase.co
SUPABASE_SECRET_KEY=sb_secret_...the key you were sent...
SCENESEEN_NAME=YourFirstName
```

Save it. `.env` is ignored by Git, so it can never be pushed by accident. Now delete the message with your key.

### 2.6 Start the backend and check it

With `(.venv)` active, in the SceneSeen folder:

```bash
python -m uvicorn backend.main:app --host 0.0.0.0 --port 8100
```

The **first start downloads about 1.5 GB of AI models** (the garment detector and the fashion model); later starts take
under a minute. Leave this terminal open: closing it stops the backend.

If your computer asks whether to allow incoming connections for Python, click **Allow** (Windows: tick **Private
networks**). Your phone needs this to reach the laptop.

Open http://127.0.0.1:8100/health in your laptop's browser. Wait until it says `"models": "ready"` and
`"database": "connected"` (refresh every half minute). If it says `"database": "failed"`, the URL or key in `.env` is
wrong: fix it, stop the backend with Ctrl+C, and start it again.

### 2.7 Start the app and open it on your phone

Open a **second** terminal, go to the SceneSeen folder, then:

```bash
cd mobile
npm install
npx expo start --lan
```

`npm install` is only needed the first time and after updates. A QR code appears in the terminal.

- **Your phone and laptop must be on the same Wi-Fi.** If your Wi-Fi blocks this (common on university and guest
  networks), turn on your phone's **hotspot** and connect the laptop to it, then stop Expo (Ctrl+C) and run
  `npx expo start --lan` again, so it picks up the new address.
- **iPhone:** open the Camera app and point it at the QR code, then tap the banner to open in Expo Go.
  **Android:** open Expo Go → **Scan QR code**.
- The first load takes a minute. You should see the SceneSeen home screen ("Find what they're wearing").

If Expo Go asks you to sign in, or the QR does nothing, run `npx expo login` in the second terminal (free Expo account),
sign in to the same account in Expo Go, and start again.

### 2.8 Do a test scan

Photograph any show on a TV or laptop screen with **Scan the screen**. Results should appear in a few seconds. Then
open http://127.0.0.1:8100/label/scores on the laptop: your name should appear in the **Team** table with 1 or more
garments scanned. If it does, you're set up.

---

## Part 3 — Every scanning session

### 3.1 Start up

1. Terminal 1: `cd SceneSeen`, then `git pull origin feature/viewer-app` (gets any updates), activate the environment
   (`source .venv/bin/activate` / `.\.venv\Scripts\Activate.ps1`), then
   `python -m uvicorn backend.main:app --host 0.0.0.0 --port 8100`.
2. Terminal 2: `cd SceneSeen/mobile`, then `npx expo start --lan`, and scan the QR code.
3. If `git pull` changed anything in `requirements.txt` or `mobile/package.json`, run `pip install -r requirements.txt`
   or `npm install` again first.

### 3.2 Scan

- **Stick to your assigned shows** (agree on them in the team chat) so we don't all scan the same scenes.
- **Aim for clothes we sell:** sweaters, cardigans, shirts, tops, jackets, dresses, trousers. Skip scenes where nobody's
  clothes are visible.
- **Vary how you shoot:** different screens (TV, laptop), distances, angles, light on/off. That variety is the point.
- **Hold still and tap to focus** before shooting. Blur hurts matching more than anything else.
- **Target: 25 scans per session**, each with every result rated and every garment labelled.

### 3.3 Rate every result in the app

The app may first ask you to pick the closest type; answer it as you normally would. Then tap **Rate these results**
under the products and, for each one, tap:

| | When |
|---|---|
| **Yes** | You'd accept it as a match: right type, right or very close colour, similar style. |
| **Mid** | One main thing is off: right type but wrong colour · right colour but a close type (cardigan for a sweater, jacket for a blazer) · same type and colour but clearly different style (cropped vs long, plain vs striped). |
| **No** | Two or more things are off, or the wrong part of the body (trousers for a shirt). |

Judge only the garment, not the brand or price. Rate **all** results, including the in-between ones; when unsure, Mid
is a fine answer.

### 3.4 Label every garment

Open the label page: on the laptop http://127.0.0.1:8100/label, or on your phone `http://<laptop address>:8100/label`
(laptop address: Mac `ipconfig getifaddr en0`; Windows `ipconfig`, the *IPv4 Address* line).

For each crop, pick what it **really** is: the **type** and the **main colour**. Use **Skip** when it isn't clothing or
you can't tell. The page shows everyone's crops, newest first, so you can also label your teammates'. Labelling a crop
someone else already labelled is useful too: it tells us how often two people agree.

### 3.5 Rate results with reasons

Open http://127.0.0.1:8100/label/rate after labelling. It shows each labelled garment next to the products the app
suggested. Tap everything that is **different**; the page works out Yes, Mid or No by the rules in
[LABELLING_RULES.md](LABELLING_RULES.md). Nothing different? Tap Yes. If the garment's own label is wrong, use *Fix this
label* first: it opens on the same page and saves the same answer as the label page. Everyone gets the garments in the same order, so two people who each do the first 30 can be compared.

On a keyboard: 1 to 8 for the differences, Enter to save, X for can't tell, left arrow to go back.

These ratings are kept apart from the quick taps in the app (`feedback_checks`, not `feedback_ratings`). One person runs
`backend/db/006_rating_reasons.sql` once in the Supabase SQL editor before the first use.

### 3.6 Stop

Ctrl+C in both terminals. Everything is already saved in Supabase; nothing to send.

---

## When something goes wrong

| Problem | Fix |
|---|---|
| `git pull` says your local changes would be overwritten | `git stash`, then pull again. |
| `git rev-parse --short HEAD` doesn't match the owner's code | `git fetch origin` then `git pull origin feature/viewer-app`. Still different: ask the owner whether they pushed. |
| `ModuleNotFoundError` when starting the backend | The environment isn't active (no `(.venv)` in the prompt), or run `pip install -r requirements.txt` again. |
| `/health` says `"database": "failed"` | Check `.env`: URL ends in `.supabase.co` with nothing after it, key starts with `sb_secret_`, no spaces or quotes. Restart the backend. |
| `/health` stays on `"models": "loading"` | First start is downloading about 1.5 GB; give it time. Check the backend terminal for errors. |
| The phone can't open the QR / loads forever | Same Wi-Fi? Firewall allowed? Try your phone's hotspot (2.7). Close Expo Go fully and scan again. |
| Scans work but nothing appears on `/label/scores` under your name | `SCENESEEN_NAME` missing in `.env`; add it and restart the backend. Crops from before are listed as "(no name set)". |
| "port 8100 is already in use" | A backend is already running in another terminal; use that one, or close it. |
| You think your key leaked | Tell the owner at once; they revoke it (1.6) and send you a new one. |
