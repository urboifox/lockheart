# Lockheart setup: what to do tomorrow

Everything runs on your laptop tonight. Each step below is something only you can do (accounts, credentials, phones), in the order to do it.

Conventions:

- Commands run from the **repo root** unless a step says `cd apps/mobile`.
- `pnpm` isn't installed globally on this laptop. Either install it once (`npm i -g pnpm@12`) or replace `pnpm` with `npx pnpm@12.29.0` everywhere.
- Your laptop's LAN IP was `192.168.1.108` when this was written. Check it with `ip -4 route get 1.1.1.1 | grep -oP 'src \K\S+'`.

---

## 1. Run it locally and point both phones at your laptop

```bash
pnpm install                      # once
cp .env.example .env              # once (already done tonight); defaults work for local dev
docker compose up -d --build      # Postgres + API (port 3000)
curl http://localhost:3000/health # → {"ok":true,"storage":"local"}
```

- **API logs**: `docker compose logs -f server`
- **Server tests** (they use the compose Postgres; `docker compose up -d db` is enough):
  ```bash
  pnpm test:server
  ```

**Point the phones at the laptop.** The phones must be on the same Wi-Fi as the laptop.

1. Put this in `apps/mobile/.env` (already created tonight with your current IP):
   ```
   EXPO_PUBLIC_API_URL=http://192.168.1.108:3000
   ```
2. If the firewall is on, allow ports 3000 (API) and 8081 (Metro):
   ```bash
   sudo ufw allow 3000/tcp && sudo ufw allow 8081/tcp
   ```
3. From a phone's browser, open `http://192.168.1.108:3000/health`. It must show `{"ok":true,...}`.
4. Start Metro for the development build:
   ```bash
   cd apps/mobile && pnpm start      # = expo start --dev-client
   ```
   After changing `.env`, restart with `pnpm start --clear`. `EXPO_PUBLIC_*` values are baked in when the JS bundle is built.

The phones need the **development build** from step 2. Expo Go won't work, because the app has native code.

---

## 2. EAS login and the development build

```bash
cd apps/mobile
npx eas-cli@latest login               # create a free Expo account if you don't have one
npx eas-cli@latest init                # creates the EAS project and prints its project id
```

`eas init` may tell you it can't edit a dynamic config. In that case, put the id in `apps/mobile/app.json`:

```json
"extra": { "eas": { "projectId": "PASTE-THE-ID-HERE" } }
```

Push notifications don't work without this id. The app logs a warning and keeps working otherwise.

**Optional:** the Android package id is `dev.urboifox.lockheart` (in `app.json`). Firebase is keyed on it, so don't change it after step 3.

Do step 3 (Firebase) **before** building, so the first development build already includes push. Then:

```bash
npx eas-cli@latest build --profile development --platform android
```

- EAS handles the signing keystore: answer **Yes** to "Generate a new Android Keystore?".
- When the build finishes, open the link or QR code on **both** phones and install the APK. Allow "install unknown apps" for your browser when Android asks.
- Open "Lockheart" on each phone. The dev launcher appears: tap your laptop's server (or scan the QR code that `pnpm start` prints).

You need a new development build whenever native code or config changes: `app.json` plugins or permissions, `google-services.json`, the Kotlin module, or a new native library. JS changes only need Metro.

**Local alternative (no EAS)**, with a phone plugged in over USB and USB debugging enabled:

```bash
cd apps/mobile && npx expo run:android
```

This needs roughly 5 GB of free disk space. Tonight the laptop's disk was full, so only `prebuild` and the Kotlin module compile were verified; see "Build check" at the end.

---

## 3. Firebase / FCM credentials for push (free Spark plan)

Expo push on Android goes through Firebase Cloud Messaging. You need two files from Firebase.

1. Go to <https://console.firebase.google.com> → **Add project** → name it "Lockheart". You can turn off Analytics. The free Spark plan is enough.
2. **Add an Android app** in the project, package name **`dev.urboifox.lockheart`**. Skip the SHA-1 and the SDK setup steps.
3. Download **`google-services.json`** and save it as **`apps/mobile/google-services.json`**. It's git-ignored, and `app.config.ts` picks it up automatically.
4. EAS builds only upload files git tracks, so also store it as an EAS file variable:
   ```bash
   cd apps/mobile
   npx eas-cli@latest env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json \
     --environment development --environment preview --environment production --visibility secret
   ```
5. **FCM V1 service-account key** (this lets Expo's servers send to FCM):
   1. In Firebase, go to Project settings → **Service accounts** → **Generate new private key**. This downloads a JSON file. Keep it out of the repo.
   2. Upload it:
      ```bash
      npx eas-cli@latest credentials
      ```
      → Android → `development` (repeat for `production` later) → **Google Service Account** → **Manage your Google Service Account Key for Push Notifications (FCM V1)** → **Set up** → **Upload** → pick the JSON file.
6. Build (or rebuild) the development build from step 2 and reinstall it on both phones.
7. Check it worked: open the app, sign in, and allow notifications. Then on the laptop:
   ```bash
   docker compose exec db psql -U lockheart -c "select user_id, expo_push_token from sessions where expo_push_token is not null;"
   ```
   Each phone should have an `ExponentPushToken[...]`.

**Optional:** if you turn on "Enhanced push security" in your Expo account, create an access token at expo.dev → Access tokens and put it in the root `.env` as `EXPO_ACCESS_TOKEN=...`.

---

## 4. Deploy to your server (Docker Compose + Caddy for HTTPS)

Prerequisites:

- Docker and the Compose plugin are installed on the server.
- A domain such as `lockheart.urboifox.dev` has an **A/AAAA record pointing at the server**.
  No domain? Use `<server-ip-with-dashes>.sslip.io` (e.g. `203-0-113-7.sslip.io`): it resolves to that IP for free and Caddy can get a real certificate for it.
- Ports **80 and 443** are open.

This repo has no git remote, so copy it from the laptop (leaving out dependencies, build output and your local `.env`):

```bash
# on the laptop, from the repo root
rsync -az --exclude node_modules --exclude apps/mobile/android --exclude .env --exclude apps/mobile/.env \
  ./ you@your-server:~/lockheart/
# then on the server
cd ~/lockheart && cp .env.example .env && nano .env
```

(Or push it to a private GitHub repo and `git clone` it on the server.)

Set at least these values in `.env`. **Set `POSTGRES_PASSWORD` before the first start**, because Postgres only reads it when it creates the volume.

```
LOCKHEART_DOMAIN=lockheart.urboifox.dev
POSTGRES_PASSWORD=<long random string, e.g. from: openssl rand -hex 24>
TRUST_PROXY=true
```

Start it:

```bash
docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml up -d --build db server caddy
curl https://lockheart.urboifox.dev/health
```

- Caddy gets and renews the HTTPS certificate on its own.
- In production the API port isn't published; only Caddy (80/443) is.

**Switch the app to the server:**

- Development build (Metro on your laptop): set `apps/mobile/.env` to `EXPO_PUBLIC_API_URL=https://lockheart.urboifox.dev`, then `pnpm start --clear`.
- A standalone app that doesn't need the laptop:
  1. Put the same URL in `apps/mobile/eas.json` (`preview` and `production` → `env.EXPO_PUBLIC_API_URL`, currently `https://lockheart.urboifox.dev`).
  2. Run:
     ```bash
     cd apps/mobile && npx eas-cli@latest build --profile preview --platform android
     ```
  3. Install that APK on both phones. Upload the FCM key for that profile too (step 3.5).
- Optional hardening once everything is HTTPS: in `app.json` → `expo-build-properties`, set `"usesCleartextTraffic": false`, then rebuild.

**A standalone app built on the laptop (no EAS build, no Metro):**

```bash
cd apps/mobile
echo 'EXPO_PUBLIC_API_URL=https://lockheart.urboifox.dev' > .env   # your server
npx expo prebuild --platform android --clean                      # picks up google-services.json
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
adb install -r app/build/outputs/apk/release/app-release.apk      # once per phone
```

The API address is baked into this APK, so it works anywhere without your laptop. It's signed with the debug key, which is fine for installing on your own two phones. Push still needs steps 2 (`eas init`) and 3 (Firebase), because Expo's push service is tied to your Expo project.

**Where the images are stored:** with `STORAGE_DRIVER=local` (the default), every drawing is a PNG plus a WebP thumbnail in the Docker volume `lockheart_images`, mounted at `/data/images` inside the server container (`couples/<couple-id>/<drawing-id>.png`). They are only served through the authenticated `/drawings/:id/image` and `/thumb` endpoints, never as public files. The database (volume `lockheart_pgdata`) only holds metadata and the storage key. Back up both volumes (step 6). To use your ImageKit container instead, see step 5.

**Updates later:** copy the repo again (or `git pull`), then:

```bash
docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml up -d --build db server caddy
```

Migrations run automatically when the server starts.

Your accounts on the laptop don't move to the server. Sign up again on the server; it takes ten seconds.

---

## 5. Switch STORAGE_DRIVER to your ImageKit container

The ImageKit driver is written against ImageKit's standard API (see DECISIONS.md #25). It is **untested against your container**. Test it before switching:

1. Add these to `.env`:
   ```
   IMAGEKIT_URL=http://imagekit:PORT                # where files are delivered from
   IMAGEKIT_UPLOAD_URL=http://imagekit:PORT         # where POST /api/v1/files/upload lives
   IMAGEKIT_API_URL=http://imagekit:PORT            # where DELETE /v1/files/:id lives
   IMAGEKIT_PUBLIC_KEY=...
   IMAGEKIT_PRIVATE_KEY=...
   IMAGEKIT_FOLDER=/lockheart
   ```
   For a self-hosted clone, the three URLs are usually the same. If the container runs in another compose project, put both on one Docker network, or use the host's address.
2. With `STORAGE_DRIVER` still `local`, test the ImageKit settings directly:
   ```bash
   docker compose exec -e STORAGE_DRIVER=imagekit server node dist/storage-check.js
   ```
   It uploads a small PNG, reads it back through a signed URL, compares the bytes and deletes it. Every line should say `ok`.
3. If it passes, set `STORAGE_DRIVER=imagekit` in `.env` and restart:
   ```bash
   docker compose up -d server
   ```
   (Add the `-f` flags in production.) New drawings go to ImageKit. **Old drawings keep working**: their keys still point at the local volume, and reads are routed by key.
4. If it fails, the error says which call broke: upload, signed get, or delete. The code to adapt is all in `apps/server/src/storage/imagekit.ts`. The usual suspects:
   - the upload path
   - the auth scheme (Basic auth with the private key as username)
   - the signed-URL format (`?ik-t=&ik-s=`)
   - whether the service supports `isPrivateFile`

   `apps/server/test/imagekit.test.ts` has a fake server describing exactly what the driver expects.

---

## 6. Back up Postgres and the images volume

```bash
deploy/backup.sh               # writes backups/<timestamp>/lockheart.dump and images.tar.gz
deploy/restore.sh backups/<timestamp>   # restores (overwrites!) DB and images
```

- It's safe to run while the app is running.
- Copy `backups/` somewhere else (another machine or cloud storage). A backup on the same disk doesn't protect against losing that disk.
- To run it nightly with cron (`crontab -e` on the server):
  ```
  30 3 * * * cd /path/to/lockheart && deploy/backup.sh >> backups/backup.log 2>&1 && find backups -maxdepth 1 -type d -mtime +30 -exec rm -rf {} +
  ```
- With `STORAGE_DRIVER=imagekit`, new images live in your ImageKit container, so back up its storage too.

---

## 7. Test everything on both phones

Use phone **A** (you) and phone **B** (your fiancée), both with the dev build and Metro running, or the preview build.

1. **Accounts**
   - Sign up on A with a username and password, giving a display name.
   - Sign up on B without a display name.
   - Sign out on B and sign in again.
2. **Pairing**
   - On A: "Show my code".
   - On B: "Enter my partner's code" → type it.
   - Both phones should land on the home screen. A moves on by itself within about 4 seconds.
3. **Lock screen test, no server involved**
   - On each phone: Settings → "Test with a sample image" → lock the phone.
   - You should see the pink "Lockheart test" image on the **lock screen only**; the home screen is unchanged.
4. **Draw and send**
   - On A: Draw. Try colors, sizes, eraser, undo and clear, then Send.
   - Within seconds, **B's lock screen** shows the drawing.
   - Repeat B → A.
   - Then swipe Lockheart away on B (fully closed), send another drawing from A, and check that B's lock screen still updates.
5. **Doze fallback**
   - Turn on airplane mode on B, send from A, then turn airplane mode off and open Lockheart on B. The lock screen updates on open.
6. **Draw on a photo**
   - On the draw screen, tap the photo button (top right) and use the gallery and the camera. Erase some ink and check that the photo stays.
   - Send, and check the photo is on the partner's lock screen.
7. **History**
   - Our drawings: newest first, with "You" or their name and the time.
   - Open one: Set as lock screen, Save to gallery (check the Photos app), and Delete. Once deleted, it's gone on both phones.
8. **Thinking of you**
   - On A, tap the big heart.
   - With Lockheart open on B: B buzzes like a heartbeat within about 4 seconds and shows a hint at the bottom. This works without Firebase.
   - With B closed or its screen off: needs Firebase push (step 3). B buzzes and shows a "Thinking of you" notification.
9. **Dates and distance**
    - In Settings, set "Together since" and a countdown date with a label (e.g. "our wedding").
    - The home screen shows days together, days left, and distance (once both phones have allowed location).
10. **Widgets** (long-press the home screen → Widgets → Lockheart)
    - **Distance**: small and see-through. Your initials on the sides, a pin in the middle, the distance below.
    - **Countdown**, **Together** (days together) and **Latest drawing** (your partner's newest drawing; tap it to open it).
    - Change a date on the other phone; the widgets update after the push, or the next time you open the app.
11. **Sign out**
    - In Settings → Sign out, the phone stops getting drawings or taps for that account.

Troubleshooting:

- **"Can't reach the server"**: open `EXPO_PUBLIC_API_URL/health` in the phone's browser, check the firewall (step 1), and make sure you restarted Metro with `--clear` after editing `.env`.
- **No pushes**: check the `projectId` (step 2), `google-services.json` plus the FCM key (step 3), and that you rebuilt after adding them. Also check the push tokens query in step 3.7, and `docker compose logs server | grep push`.
- **Lock screen didn't change**: Settings → "Put new drawings on my lock screen" must be on.
  - Some phones (Xiaomi, Huawei, OPPO and others) block background work. Set Lockheart's battery mode to "Unrestricted" or "No restrictions", and allow auto-start.
  - Opening the app always catches up.
- **Lock screen test fails with `ERR_WALLPAPER_NOT_ALLOWED`**: a device policy (for example a work profile) forbids changing the wallpaper.

---

## Build check (done tonight)

- **Server tests pass**: `pnpm test:server`, 23 tests. They cover:
  - signup, login, sessions and one-session-per-phone
  - rate limiting
  - pairing, distance and countdown
  - uploads, thumbnails, cross-couple access (404), pagination, delete
  - taps (heartbeat channel, latest tap), together-since date
  - the ImageKit driver against a fake API, and storage routing
- **The Docker stack runs**: `docker compose up --build`. Against the real container, a signup, pair, upload, and image + thumbnail read all worked.
- **Typecheck passes**: `npx tsc --noEmit` in `apps/server`, `apps/mobile` and `packages/shared`.
- **`npx expo-doctor`**: 20/20 checks passed.
- **`npx expo prebuild --platform android`** succeeded. The manifest has `SET_WALLPAPER`, the widget receiver and cleartext HTTP.
- **The Kotlin LockScreen module compiles**: `./gradlew :lock-screen:compileDebugKotlin` succeeded.
- **A full `./gradlew assembleDebug` could NOT finish: the laptop's disk is full.** The root partition had about 1 MB free, and the build failed with "No space left on device". It wasn't a code error: every module compiled until the disk ran out.
  - I deleted only the build outputs from my own run, plus one duplicate npx download from tonight. About 97 MB is free again.
  - Your Gradle caches (~14 GB in `~/.gradle/caches`, from Dec 15) and Docker build cache (~8 GB, mostly other projects) are still there. Pruning those is your call: `docker builder prune`, and `rm -rf ~/.gradle/caches/8.14.3` if you no longer need Gradle 8.14.3.
  - **EAS builds in the cloud** (step 2) aren't affected by this. A local `npx expo run:android` needs roughly 5 GB free.
- **`npx expo lint` was not run**: it would install ESLint, and there was no disk space left. Run `cd apps/mobile && npx expo lint` once you have space.


> **Local production builds must include Firebase.** `google-services.json` isn't in git, so point the build at it, or push won't work at all (the build now refuses to run without it):
> ```
> GOOGLE_SERVICES_JSON=$HOME/workspace/lockheart/apps/mobile/google-services.json bunx eas-cli@latest build --profile production --platform android --local
> ```

## Sending updates without a new build (over the air)

For changes to screens, text, features or how the widgets look (anything that isn't native):

```
cd ~/workspace/lockheart/apps/mobile
bun run update -- --message "what changed"
```

Both phones download it the next time the app opens and run it from the open after that. It always uses the HTTPS server (the script pins it), whatever `.env` says.

Needs a real build instead: new permissions, new native packages, a new widget type, icon/name changes. For those, bump `version` in `app.json` (e.g. 1.0.1) so older updates don't reach the new build, then build and upload as usual.
