# Decisions

Choices made while building Lockheart overnight, roughly in build order. Anything marked **UNTESTED** has not run against the real thing.

## Repo & tooling

1. **Moved the Expo template into `apps/mobile`.** The repo root held a fresh `create-expo-app` template (bun, SDK 58). I moved it into the requested pnpm workspace layout, deleted `bun.lock`, and replaced the template screens and assets with Lockheart's own.
2. **pnpm 12, `nodeLinker: hoisted`** (in `pnpm-workspace.yaml`). React Native autolinking and Gradle work most reliably with a flat `node_modules`. `allowBuilds` lists `argon2`, `esbuild` and `sharp` because pnpm blocks install scripts by default. pnpm isn't installed globally on the laptop; I ran it as `npx pnpm@12.29.0`. Corepack no longer ships with Node 25.
3. **Node version.** The laptop has Node 25. React Native 0.88 declares Node `^22.18 || ^24.11 || >=26`, so pnpm prints engine warnings, though everything worked. Docker images use **Node 24 LTS**. Switching the laptop to Node 24 (`nvm install 24`) would silence the warnings.
4. **`packages/shared` ships TypeScript source** (no build step). Metro compiles it for the app. `tsup` bundles it into the server's `dist/` for Docker.
5. **Hono 5 + `@hono/node-server` 2, postgres.js 4, zod 4, vitest 5.** These are the current majors. I checked their APIs against the installed type definitions, not memory.
6. **Postgres is published on host port 5433**, not 5432, because something on the laptop already uses 5432 (a `darb-db` container on 5442 and a Postgres on 5432). Inside Docker the server still uses `db:5432`. Ports for Postgres and Mailpit bind to `127.0.0.1` only. The API binds to `0.0.0.0:3000` so phones on the Wi-Fi can reach it.

## Server

7. **Migration runner**: every pending `*.sql` file runs inside one transaction (a savepoint per file), under a Postgres advisory lock, and is recorded in a `migrations` table. A failed file rolls back everything from that run.
8. **Schema additions beyond the spec**: `password_resets.attempts` (needed to enforce "max 5 tries") and `password_resets.created_at`. Indexes on the foreign keys and on `(couple_id, created_at DESC)`. `users.email` has a `CHECK (email = lower(email))`.
9. **Passwords: argon2id.** It built fine from prebuilt binaries, so bcrypt wasn't needed. Logins for unknown usernames still run a dummy argon2 verify, so response timing doesn't reveal which emails exist.
10. **Session tokens**: 32 random bytes (base64url). Only the SHA-256 is stored. Sessions have no expiry. Sign-out deletes the session.
11. **"One session per phone"**: implemented through the push token. When a phone registers its Expo push token (`PUT /me/push-token`), any *other* session holding the same token (an older sign-in on the same phone) is deleted. Sign-out also clears the token first.
12. **Reset codes**: 6 digits from `crypto.randomInt`. They are stored as SHA-256(userId + code), not argon2: a code lives 15 minutes, is single-use, and dies after 5 wrong tries, so a slow hash adds little. Requesting a new code invalidates older ones. The reset email is sent in the background so `/auth/forgot` takes the same time whether or not the email exists. The response body is identical either way.
13. **Reset signs out every session**, including the phone doing the reset, and then returns a fresh session for that phone. This satisfies "signs out all other sessions" and also covers a leaked token.
14. **Rate limits** (in-memory fixed windows, fine for a single server process; they reset on restart):
    - signup: 10 per hour per IP
    - login: 30 per 15 minutes per IP, and 10 per 15 minutes per username
    - forgot: 20 per hour per IP, and 5 per hour per email
    - reset: 20 per 15 minutes per IP, and 10 per 15 minutes per username
    - uploads: 60 per hour per user; taps: 30 per minute per user

    Behind Caddy, `TRUST_PROXY=true` makes the limiter use `X-Forwarded-For`. The production compose override sets it.
15. **Pairing details**:
    - Codes are 6 characters from an unambiguous alphabet (no 0/O/1/I/L), case-insensitive, and don't expire. Pressing "Show my code" again returns the same code.
    - The code is cleared once the partner joins.
    - Joining checks under `FOR UPDATE` locks that the couple has exactly one member.
    - **Leaving**: the person who leaves is detached, and the partner keeps the couple and its history (they can show a new code to re-pair and keep everything). When the *last* member leaves, the couple, its drawings and its image files are deleted.
16. **Drawings**:
    - The upload must be a real PNG: the magic bytes are checked and sharp must decode it. Stored width and height come from the image itself, not from the client's form fields.
    - Max 5 MB, plus a 64 KB multipart allowance.
    - **The thumbnail is a 360 px wide WebP**, not PNG, because it's much smaller for the grid.
    - Storage keys are `couples/<coupleId>/<drawingId>.png` and `..._thumb.webp`.
    - Deleting a drawing sets `deleted_at` and removes both files immediately. Either partner can delete any of their shared drawings.
    - Other couples get **404**, never 403, so they can't tell a drawing id exists.
    - Image responses are `Cache-Control: private, max-age=31536000, immutable`, because a drawing id's bytes never change.
17. **`GET /drawings/latest`** returns the newest drawing **from the partner**, which is the one that belongs on *my* lock screen. Your own sends never count.
18. **History pagination** uses keyset paging on `(created_at, id)`. `nextCursor` is the id of the last item, which stays exact even when timestamps tie.
19. **Small endpoints beyond the spec**: `GET /drawings/:id` (metadata for the viewer) and `PUT /me` (change display name from Settings). Every other endpoint is exactly as specified.
20. **Push messages**:
    - **New drawing**: data-only (no title or body), `priority: high`, TTL 24 hours.
    - **Tap**: visible, on channel `tap_<pattern>_v<version>`. The title is the pattern's emoji, and the body is the sender's display name plus that emoji (only the emoji if they have no name). No message text, as asked.
    - I added two more data-only pushes: `paired` (so the waiting phone moves on) and `couple_updated` (so the partner's widget refreshes when the countdown changes).
    - If Expo reports `DeviceNotRegistered`, the server clears that token. Push receipts aren't polled; overkill for two phones.
21. **Countdown** is stored as a plain `date`. The server computes `daysLeft` in UTC. The app and widget recompute it from the phone's local date, which is what you see.
22. **Unknown routes return 401** (not 404) without a token, because everything except `/auth/*` and `/health` sits behind one auth middleware.

## Image storage

23. **Interface**: `put(key, bytes, contentType) → storedKey`, `get(key) → {stream, contentType, size} | null`, `delete(key)`. `put` returns the key to save in the database, because ImageKit needs its `fileId` in order to delete a file. The local driver returns the key unchanged.
    **Reads and deletes are routed by the stored key's format** (`ik:…` goes to ImageKit, anything else to local disk), while new uploads go to `STORAGE_DRIVER`. Switching drivers never orphans older images, which simply stay on disk. `src/storage-check.ts` round-trips a test image through the configured driver.
24. **Local driver**: files under `STORAGE_LOCAL_DIR` (`/data/images`, a named volume). Keys are validated against path traversal, and writes are atomic (temp file + rename). Images are only ever streamed by the authenticated `/drawings/:id/image|thumb` routes, never served as static files.
25. **ImageKit driver — UNTESTED against a real ImageKit or your self-hosted container.** It follows ImageKit's documented public API:
    - Upload: `POST {IMAGEKIT_UPLOAD_URL}/api/v1/files/upload` as multipart, HTTP Basic auth (private key as username, empty password), with `isPrivateFile=true` and `useUniqueFileName=false`.
    - Delete: `DELETE {IMAGEKIT_API_URL}/v1/files/{fileId}`.
    - Read: through a signed URL, `{IMAGEKIT_URL}/{filePath}?ik-t=<expiry>&ik-s=<HMAC-SHA1(privateKey, filePath+expiry)>`. The API server fetches it and streams it to the phone, so ImageKit URLs never reach a phone.
    - Stored key format: `ik:<fileId>:<filePath>`.
    - I added two env vars, `IMAGEKIT_UPLOAD_URL` and `IMAGEKIT_API_URL`, because ImageKit cloud uses three different hosts. For a self-hosted clone, set all three to the container's URL.
    - `test/imagekit.test.ts` runs the driver against a small fake of those three endpoints. That only checks our side of the contract.

## Mobile app

26. **Android only**: `platforms: ["android"]`, package id **`dev.urboifox.lockheart`** (was `app.lockheart` until 18 Dec) (change it in `app.json` before the first EAS build if you want another), light theme only. I removed the template's web and iOS-only dependencies.
27. **The Kotlin module was written by hand** in exactly the layout `create-expo-module --local` produces (`modules/lock-screen/` with `expo-module.config.json`, `android/`, `index.ts`), because that CLI is interactive.
    - `setLockScreen(base64)` runs on `Dispatchers.IO`. It checks `isSetWallpaperAllowed`, decodes the image (a `data:` prefix is fine), calls `setBitmap(bitmap, null, true, FLAG_LOCK)`, and rejects with the coded errors `ERR_WALLPAPER_NOT_ALLOWED`, `ERR_INVALID_IMAGE` or `ERR_SET_WALLPAPER_FAILED`.
    - The JS side uses `requireOptionalNativeModule`, so an old dev build without the module shows a clear message instead of crashing.
    - `SET_WALLPAPER` is declared both in `app.json` and in the module's own manifest.
28. **Bundled test image**: Settings → "Test with a sample image" sets `assets/images/lock-test.png` as the lock screen, with no server involved.
29. **Drawing export is rendered offscreen** with a Skia CPU surface, not a snapshot of the on-screen view. That makes the PNG exactly 1080 px wide (height follows the canvas's aspect ratio) on any screen density.
    - The photo background is drawn "cover"-cropped to match what you saw.
    - If a photo makes the PNG bigger than about 5 MB, it automatically re-renders at 960, 840, 720, then 600 px wide.
30. **Strokes are stored as SVG path strings**, smoothed with quadratic curves. Skia 2.14 made `SkPath` immutable, and strings work both for on-screen `<Path>` and for offscreen `MakeFromSVGString`.
31. **The eraser only erases ink**, not the photo underneath: strokes live on their own Skia layer, and eraser strokes use `BlendMode.Clear`.
32. **Touch input uses React Native's responder system**, not gesture-handler. react-native-gesture-handler 3 changed its API, and plain responders are enough for one-finger drawing.
33. **Small key-value data lives in expo-secure-store**: the session token, the last applied drawing id, the tap pattern and the widget cache. It's available inside headless background tasks (push and widget), where React state isn't.
34. **Lock-screen sync is de-duplicated**: the id of the last applied drawing is remembered. It runs from the background push task, the foreground push listener, and **every time the app opens or returns to the foreground** (the Doze fallback).
35. **An extra setting, "Put new drawings on my lock screen"** (default on), so either of you can pause it without unpairing.
36. **Notification channels**: one per vibration pattern, ids `tap_<pattern>_v<version>`. Created on every launch, which is idempotent. If you ever change a pattern's timings, bump its `version` in `packages/shared/src/patterns.ts`. The app then creates a new channel and deletes the outdated one.
    - Patterns: 💓 Heartbeat, 👆 Three quick taps, 🤗 Long hug, 🦋 Butterflies, ❤️ I · love · you.
    - The sender picks one on the home screen or in Settings, and tapping a pattern previews its vibration.
37. **Location**: foreground permission only. The app uses the last known position (up to 6 hours old) and, only while open, falls back to a low-accuracy fix. From the background push task it never prompts and only sends a last known position.
38. **Widget** (`react-native-android-widget`, 3×2 cells, resizable):
    - It shows the countdown days and the distance, and it draws from a cache, so it works offline.
    - It refreshes on app open, when a drawing push arrives, on `couple_updated` and `paired` pushes, when you save the countdown, and every 30 minutes from Android's own update.
39. **`app.config.ts`** wraps `app.json`:
    - It adds `google-services.json` only if the file exists (or `GOOGLE_SERVICES_JSON` is set on EAS), so builds work before Firebase is set up.
    - It reads the EAS project id from `EAS_PROJECT_ID` or `app.json`.
    - It's excluded from the app's `tsc` run, because it runs in Node and needs Node types the app doesn't.
40. **`usesCleartextTraffic: true`** (expo-build-properties), because tonight's API is plain `http://<laptop-ip>:3000`. Once the server is on HTTPS you can set it to `false` (see SETUP.md).
41. **Added `@react-native-community/datetimepicker`** (from Expo's SDK list) for the countdown date, and **`expo-asset`** to load the bundled test image.
42. **Generated a simple heart-and-keyhole icon**, adaptive icon layers, splash, notification icon and widget preview, with sharp from SVG.

## Not done / out of scope

- iPhone, as asked: iOS doesn't allow apps to change the lock screen.
- No account deletion screen. It wasn't requested.
- Push receipts and retry queues: not polled or retried. The app-open sync covers missed drawing pushes.

## Changed after the first build

43. **Username instead of email, and no password reset** (your call, 18 Dec). Sign-up and sign-in take a username (3–30 characters: letters, numbers, `.` and `_`, stored lowercase) and a password. Migration `002_username.sql` renames `users.email` to `username` and drops `password_resets`. `/auth/forgot`, `/auth/reset`, the mailer, nodemailer, the SMTP settings and Mailpit are all removed. Decisions 8, 12 and 13 above no longer apply. If a password is forgotten, the account can only be fixed by hand in the database for now. (Email is back as an option since 19 Dec, see 103.)
44. **Heartbeat only.** The tap always uses the heartbeat vibration; the pattern picker is gone. Its channel is `tap_heartbeat_v2` (new timings), and old tap channels are deleted on launch.
45. **Taps and drawings arrive while the app is open, even without push.** The open app checks `GET /taps/latest` and `GET /drawings/latest` every 4 seconds. A new tap buzzes the heartbeat and shows a hint at the bottom; taps older than 2 minutes when first seen don't buzz. Push (Firebase) is still needed for a closed app.
46. **"Together since" date**: `couples.together_since` (migration 003), `PUT /couple/together`, shown on the home screen and the Together widget. Day one counts as 1.
47. **Four separate widgets** instead of one: Distance (2×1, transparent: initials on the sides, a pin in the middle), Countdown, Together, and Latest drawing (the partner's newest drawing from its thumbnail, which is now 480 px wide; tapping it opens that drawing). The drawing image is cached in a file because the key store only takes small values.
48. **No native alert popups.** Confirmations (delete, discard, clear, unpair, sign out) and the camera/gallery choice use an in-app bottom sheet. Short results ("Sent", "Saved to your gallery") use Android's toast at the bottom of the screen.
49. **One Draw button.** The photo is chosen on the draw screen (photo button, top right), and can be removed there.
50. **Icons** come from `@expo/vector-icons` (Ionicons, plus the eraser from Material Community Icons); widgets use small inline SVGs. Animations use Reanimated: entrance fades, a beating heart with a ripple when tapped, and press feedback.
51. **Drawing backgrounds**: the draw screen has an Ink / Background switch; the background color is baked into the PNG (under the photo, if there is one).
52. **"Send again"** (viewer): `POST /drawings/:id/resend` marks the drawing as sent now by you (`drawings.sent_at`, `last_sent_by`, migration 004) and pushes it to your partner. `/drawings/latest` orders by `sent_at`, so the partner's lock screen and drawing widget pick it up; history keeps its original order and no copy is stored.
53. **"Together" when close**: under 300 m apart (phone location is only accurate to about 100 m), the home card and the Distance widget show a heart and "Together" instead of a distance.
54. **Calmer motion**: no springs. Sheets slide in over 240 ms with ease-out; the heart beats at 2–3 % and presses down to 94 %.
55. **Firebase is required for production builds**: `app.config.ts` now fails a production build if `google-services.json` is missing, instead of silently building an app that can never get a push token (that's what happened with the first local AAB). Local builds get the file through `GOOGLE_SERVICES_JSON=<absolute path>`; cloud builds through the EAS file variable.
56. **Heartbeat buzz comes from the notification**: with push working, the "thinking of you" notification vibrates (also when the app is closed), and opening the app no longer buzzes again. The in-app 4 s check only buzzes when this phone has no push token (fallback).
57. **No background location** (your call): the distance updates when either of you opens the app. If someone moved ≥ 250 m, the server sends the partner a silent push so their distance widget refreshes. No `ACCESS_BACKGROUND_LOCATION`, so no extra Play declaration.
58. **Photo layers**: a drawing can hold up to 4 photos above the background color and under the ink. Each can be moved, pinched to resize, twisted to rotate, brought to front or removed (move tool). Photos are downscaled to 2048 px on load to keep memory low.
59. **Full-screen drawing**: the expand button hides all controls and the status bar; one small button brings them back. Drawing touches now come from the gesture handler relative to the canvas, which fixes lines jumping to the top-left near the top buttons.
60. **Own calendar sheet** instead of the system date dialog: month grid, today marked, tap the title to jump years, future days disabled for "together since".
61. **Widgets**: the drawing widget is just the image. The distance widget is fully transparent (your choice): solid avatars, a dotted path and a pin, white distance text with a soft shadow so it reads on light wallpapers too; no white outlines.
62. **"Allow background activity" pill, only on evidence**: phones like Oppo/OnePlus/Xiaomi can hold back pushes while the app is closed. The app records every drawing push that reaches its background handler. If on opening it has to apply a drawing sent more than 3 minutes earlier whose push never arrived, it shows a small pill on home; tapping it opens a sheet with 3 steps and "Open settings" (the app's Android settings page, no permission). The next push that arrives normally hides it again; "Don't show again" hides it for good. Settings also shows whether Android battery optimization is off for the app (a native check with no permission). The app doesn't use the "ignore battery optimizations" permission popup, which Play only allows for a few app types.
63. **Countdown reminders**: each phone schedules its own local notifications at 9:00 local time: a week before ("One week until our wedding ♡"), the day before ("Tomorrow is our wedding ♡") and on the day ("Today is our wedding ♡"), on an "Our dates" channel. They're rescheduled whenever the date or its name changes, also from the headless widget task. They use expo-notifications' inexact alarms, so there's no exact-alarm permission and they may arrive a few minutes late. After the day, home shows "since <name>" and the widget "days since <name>". On the day, the countdown widget turns rose with a white heart and "Today".
64. **Heart widget**: a 1×1 rose widget. Tapping it sends a heartbeat from the widget's background task without opening the app, then shows "Sent ♡" for 2.4 s (taps during that are ignored; the time is stored, so it holds across background runs). If Android stops the task early, the next widget refresh draws the plain heart again. When not paired, it opens the app.
65. **Over-the-air updates (EAS Update)**: `expo-updates` with `runtimeVersion: { policy: "appVersion" }`, so an update reaches every build with the same `version` (1.0.0). It's computed the same way on the laptop and when publishing, unlike the fingerprint policy. Builds use channel `production` (`preview` for preview APKs). Phones check on launch and apply the update on the next launch. Publish with `bun run update` in apps/mobile: it pins `EXPO_PUBLIC_API_URL` to the HTTPS server, because `apps/mobile/.env` points at the laptop and an update would otherwise ship that address. Anything native (permissions, packages, widget types, icon) still needs a build plus a version bump.
66. **Settings footer**: the server address is gone; a small heart, "Lockheart · version x", and a Privacy policy link (opens the browser; no new package), like the darb app.
67. **Lockheart's own notification sound**: `assets/sounds/notification.wav` (your file, converted to 16-bit mono and raised to normal loudness; the original peaked at 12 %) is bundled by the expo-notifications plugin. It's used for heartbeats (channel `tap_heartbeat_v3`) and date reminders (`our_dates_v2`). A channel's sound is fixed once created, hence the new ids; the old channels are deleted. Each phone reports its heartbeat channel with its push token (`sessions.tap_channel`) and the server uses it; phones that don't report one (older builds) keep getting `tap_heartbeat_v2`, so heartbeats never go to a channel a phone doesn't have. Drawing pushes stay silent.
68. **Drawing tools**: a tools row with Pen, Glow, Hearts, Shapes, Eraser and the background bucket (replacing the Ink/Background tabs).
    - **Glow:** a blurred halo in the color plus a lighter core line.
    - **Hearts:** filled hearts stamped every ~1.15 heart widths along the finger path, alternately tilted ±10°. Their size follows the brush size.
    - **Shapes:** heart, circle, star or line, dragged out from where you start. Heart, circle and star keep their proportions.
    - **Text:** the "T" button opens a dark overlay to type up to 60 characters in the current color. Text sits above the ink with a thin contrasting outline so it reads on photos. It moves, pinches and rotates like photos (up to 6 texts), and selected text has an Edit button.
    - **Undo and redo** sit next to Send; a new stroke or Clear empties redo.
    - All brushes are stored as SVG paths, so the screen and the PNG export draw them identically.
    - No new packages or permissions, so it can ship over the air once the update-enabled build is installed.
69. **Softer notification sound**: `assets/sounds/notification.wav` is now your new file (converted to 16-bit mono), set to 80 % of the previous sound's level so it stays audible without covering the heartbeat vibration. New channels, since a channel's sound is fixed once created: `tap_heartbeat_v4` and `our_dates_v3`; the old ones are deleted. The sound is bundled natively, so it needs a new build: don't publish this over the air to a build with the old sound, or the new channels would lock in the old one.
70. **Drawing screen fixes**:
    - **Back button:** closes the typing prompt, then full screen, then asks before discarding, like the X.
    - **Shapes:** heart, circle and star stay centered on the first touch and only grow. The shape picker slides open.
    - **Background:** touches don't draw while the background colors are open.
    - **Undo and redo:** cover everything (strokes, clear, background, adding, moving, editing and removing photos and text). One drag or pinch is one step.
    - **Text:** color and a border on/off switch in the typing prompt; both can be changed later with Edit.
71. **Love a drawing**: a heart on drawings your partner sent (viewer), shown to both in the viewer and history. The sender gets "<name> loved your drawing ♡" the first time only. It uses the heartbeat channel, so older builds show it too. `PUT /drawings/:id/love`, migration 006.
72. **A lock screen you pick stays**: the phone remembers when the newest drawing it handled was sent, and only something sent later replaces your lock screen. Before, it compared with the last image set, so picking an old drawing got undone within seconds.
73. **Vibration strength** stays as is: Expo's notification channels only set the timing.
74. **Store screenshots**: `store/design/render.sh` puts the shots in `store/screenshots-raw` into a designed frame and writes `store/screenshots`. Font: Schibsted Grotesk (OFL).
75. **System popups once per visit** (`lib/ask-once.ts`): Android's permission and "turn on location" popups send the app to the background and back, so "No thanks" looked like reopening the app and asked again, forever. Each popup now comes at most once per time you open the app; closing one of our own popups doesn't count as opening it.
76. **Updates check on every open** (`lib/use-auto-update.ts`): expo-updates only checks when the app's process starts, and Android keeps it alive for widgets and pushes after the app is swiped away. The app now checks itself (at most every 10 minutes) and switches to a downloaded update the next time it's opened on the home screen. Settings shows "Updated <date>" when running one.
77. **Tabs**: Home, Board and Chat in a floating pill (`components/TabBar.tsx`); settings stays behind the gear. It hides while typing.
78. **Status**: one feeling or activity at a time, 24 to pick from, shown on both home screens and in the chat header. Gone after 24 hours, since an old status says nothing about now. The partner gets a notification when it changes (not when it's cleared or picked again), plus a silent refresh. The characters are the Lockheart heart, drawn by `design/status-icons.mjs`.
79. **Things to do together**: one shared list both can change. Finishing an item draws a line through it and offers to put it on the board with the title filled in.
80. **Board**: an endless dotted whiteboard with photo cards (title, date, photo optional). The server picks the first free spot on a spiral; hold a card to move it, for both of you, and the last one moved lies on top. Cards are plain views and the board does its own hit testing, so panning, zooming and dragging never fight over touches. There's also a list, newest date first. A card's photo can be changed or removed later (see 88).
81. **Chat**: text and photos, "Seen", delete your own. No voice, because it needs the microphone permission. The open chat checks every 3 seconds and at once on a push; no sockets. The phone makes the message id, so a retry never posts twice. Messages use their own channel, `chat_v1`.
82. **Photos** are shrunk on the phone (1600 px) and re-encoded on the server, which drops hidden details such as GPS.
83. **`GET /live`** replaces polling `/taps/latest`: newest tap, unread count and the partner's status in one request. The old route stays for older builds.
84. **Replies**: swipe a message to the right or hold it. The reply keeps a link to the original, so deleting the original removes the quote too. Tapping a quote scrolls to it.
85. **Reactions**: one per person per message, a heart or four of the status characters. Only a new reaction on the other one's message sends a notification; changing it doesn't.
86. **Sent, arrived and seen marks**, in every bubble next to the time: one check is sent, two arrived, two pink ones seen. Opening the chat also removes its notifications from the phone, and leaves the others.
87. **Open-when drawings**: the partner can't see one anywhere until its time, and isn't told it exists. The server hides it by time alone; a check every 10 seconds only sends the notification, so a restart never loses one. It counts as sent when it opens, so it lands on top of the history and on the lock screen. "Send now" opens it early.
88. **Board photos**: changing one stores it under a new name, and its version is part of the cache key, so no phone keeps showing the old one. Holding a photo in the chat can pin a copy to the board, with the day it was sent.
89. **Question of the day**: the same question for both, picked from a fixed list by couple and day (the phone's own date). The other answer is only sent to the phone once you've answered, and after that neither can change.
90. **Editing a message**: only your own text. It's marked "Edited" for both, quotes of it follow, and nobody gets a notification.
91. **Arrived**: each message also sends a silent normal-priority push, and the phone answers it even with the app closed. Not high priority, because Android limits silent high ones and drawings need those. The open app reports it by itself with `/live`.
92. **Both in the chat**: the open chat says so with its 3-second check, kept in the server's memory for 10 seconds. The background (`ChatLiquid.tsx`, one Skia shader at about 30 frames a second) is half full when you're in, full with little hearts when you both are. Still when the phone asks for less motion.
93. **Holding a message** shows the reactions over it and the actions in the header, with no sheet, so it works with the keyboard open. Double tap is a heart, again takes it off; a photo waits 300 ms for a second tap before it opens. Deleting asks first.
94. **Questions**: 405, so over a year before they start again. Answers are kept forever; days you didn't both answer aren't shown. The heart keeps a day as a favorite for both of you.
95. **Magic words** (`lib/magic.ts`): some words and emojis set off an effect behind the messages, on both phones. Yours plays when you send it, theirs the first time you see it (only the newest after a while away), and a tap plays it again. The chat's own liquid rises and changes color (`MOODS` in `ChatLiquid.tsx`); `ChatMagic.tsx` draws the rest (hearts, tears, confetti) and liquid from other sides. Nothing in the app lists the words. Off when the phone asks for less motion.
96. **Touch** (first called Thumb kiss): a WebSocket (`/touch`, package `ws` on the server only) passes each finger on, as a fraction of the screen. The server decides when they touch, so both phones kiss at the same moment. In memory, one process. The fingerprints are the app's icon filled with glitter (`GlitterPrint.tsx`); nobody's real print is read. The brush makes only your own finger draw, over the same connection (`LiveLines.tsx`); your partner can keep theirs down and watch. Your line is drawn on the UI thread straight from the finger, as baked pieces of triangles (`lib/ribbon.ts`), because repainting a whole glowing path every frame lagged. Every point goes out with its time in batches of 40 ms, and the other phone replays them about 90 ms behind, so network hiccups don't show and the shape is the same on any screen. A drawing finger doesn't kiss, and a line is gone 5 seconds after the finger lifts, unless you two let them stay (see 120). Nothing is saved. Nobody is told when you open it; "Ask … to come" sends the notification.
97. **Love jar**: every message, drawing and heart tap is a heart; 100 fill it. You can only open it together: both at the jar, both keep the button pressed for three seconds while it shakes, then it pops on both phones at once with the same random memory from the board (a drawing if the board is empty). That runs over Touch's WebSocket address with `?room=jar` (`jar-rooms.ts`), because nginx only lets that one through; letting go or leaving while it shakes keeps it closed. "Ask … to come" sends a notification. Tilt comes from Reanimated's gravity sensor: no new native code or permission.
98. **Saved messages** are private: only you see what you kept, and your partner isn't told.
99. **Cards without a photo** have a color from the drawing backgrounds, and no date under the title: it's already written big.
100. **Chat notifications** are also recognized by their title when Android returns them without their data, and cleared once more shortly after a message shows up, because the notification can land after it.
101. **Live chat**: with the chat open, the phone keeps a connection to `/touch?room=chat` (`chat-rooms.ts`). A new message is sent over it complete; anything else (seen, reaction, edit, delete) only says "fetch again". "Typing" goes the same way and runs out by itself after 6 seconds. The 3-second check stays as a safety net. Sending no longer waits for the push service.
102. **Popups in the chat**: deleting a message and sending a photo ask in a small card instead of a sheet, so the keyboard stays open (`popup` in `Dialog.tsx`).
103. **Optional email**: for signing in and for resetting a password, sent with Resend (plain `fetch`, no package). `users.email` only ever holds a confirmed one; the address waiting for its code is in `email_codes`, so nobody can block or sign in with an email that isn't theirs. Codes have 6 digits, last 15 minutes and die after 5 wrong tries. `/auth/forgot` answers the same whether or not the account exists. Resetting signs out every other phone. Changing or removing an email tells the old address.
104. **Screen file names matter**: when a guard closes the current screen, the router opens the first one left by file name. That's why it's `sign-in-forgot` and `settings-email`.
105. **Scrolled up in the chat**: nothing moves when a message comes in (`maintainVisibleContentPosition`, only while you're away from the newest one), a pill counts them, and they aren't marked as seen until you're back down.
106. **Checks ahead of the server**: with the live connection open, your own message shows "sent" at once, or "seen" when your partner is looking at the newest message right then. If the server doesn't confirm it within 4 seconds, the checks show what's really known. "Seen" goes over the live connection too. The newest 40 messages are kept in the app's cache, so the chat opens with them.
107. **Photos for the chat** come from Android's own photo sheet: several at once, and no permission. Reading the gallery ourselves would need a permission Google only gives to gallery-like apps. They go to `send-photos` first, to draw, write, turn or caption. A caption is the message's text.
108. **Links** in messages are found on the phone (`lib/links.ts`). Nothing fetches them, so there's no preview.
109. **Ripples** are our own (`Press.tsx`): Android's is always a rectangle in React Native's round buttons.
110. **"5m ago"** needs the time passed in (`useNow`): React Compiler keeps the words otherwise. The love jar's count comes with the live check, so it fills while the app is open.
111. **The chat has no tab bar**: it's a room of its own, with a way back in its header; the phone's back button goes home too. On home, the page fades out before the tab bar, because a card right above it looked like a second bar.
112. **No ripple on photos and camera**: they open over the app, which freezes its animations until you're back. Other ripples vanish when the app is paused.
113. **Voice messages** use `expo-audio`, so they need a build with it and the microphone permission. The code goes out over the air to older builds too, where importing `expo-audio` would crash: whatever imports it is only required behind `canVoice` (`lib/voice.ts`). Without it there's no microphone, and a voice message asks to update. Recordings are mono AAC at 24 kbit/s (about 180 KB a minute), at most 5 minutes, and the 36 dots come from how loud it was. The phone fetches them as they arrive, with the app closed too (the silent push names the message), and keeps them in its own folder (`lib/voice-files.ts`) until you sign out or unpair. They're stored next to the photos and only served to the two of you.
114. **Sliding on the microphone** is measured from where the finger went down. The gesture's own distance starts at its first move, so a quick slide to cancel used to be sent.
115. **Rows of the chat get functions that never change** (`useStable`). With new ones on every change, opening the chat built all 40 messages twice (about 0.45 s), and again whenever your partner typed or came online.
116. **The chat is built ahead**, a moment after home is there, and a tap on a tab moves the bar before the page is built.
117. **Recording shows on the other phone** as a kind of typing: the live line says `typing` with `recording`, so an app that doesn't know it yet just shows the typing hearts. The voice in that bubble is made up; nothing of the sound leaves the phone before it's sent.
118. **One recorder**: a new recording waits until the last one has really stopped, because they share the same native recorder.
119. **A bubble when you send** (`lib/sent-sound.ts`): once per send, also for several photos. It mixes with your music instead of pausing it, and a phone on silent or vibrate stays quiet. It needs the build with `expo-audio`.
120. **Drawings in Touch can stay** (this replaced hide and seek): one button for both phones. The server keeps the lines in memory while one of you is in Touch, so leaving and coming back brings them back; when both leave, or one of you lets them fade, they're gone. Each line that stays is painted once onto an offscreen image: replaying them all every frame took 48 ms instead of 18 with 70 lines.
121. **Only the picture**: a tap on a full screen drawing or photo hides the buttons and the status bar, the next tap brings them back (`lib/use-only-picture.ts`).
122. **Cards in "Our drawings"** carry one small white pill with who and a short date (`formatCard`); the full date and time are in the drawing itself.
123. **One voice message at a time**: `expo-audio`'s `remove()` only forgets a player while its sound goes on, so `lib/voice-player.ts` pauses and releases it. What you tapped last counts; the player's own reports are ignored for half a second, because they can be older than your tap. Dragging along the wave is quiet until you let go, then it plays on if it was playing.
124. **At your ear, a voice message plays from the earpiece** with the screen off (`modules/voice-ear`). Android only uses the earpiece for calls, so it counts as one until you take the phone away, which pauses it: nobody else should hear the rest. Both ways it goes back a second, for the time the phone is moving. Not with headphones. Leaving the chat, the app or locking the phone pauses too, and it only goes on when you press play. No new permissions. Builds from before it keep using the speaker.
125. **The next voice message plays by itself** when it's the very next message, whoever sent it (`playAfter`). It goes into the same player and skips `setAudioModeAsync`, which turns on the speaker: at your ear it would be heard out loud for a moment.
126. **The wave follows the player softly**: each report only changes how fast it goes, and it waits for the first sound. Jumping to every report made the hearts shake, most in short ones. The old animation is cancelled first, or Reanimated keeps its start time and the wave runs ahead. When one ends, it keeps its own last place and fades there.
127. **The voice message that plays lies above the others** (`useVoiceHeight`), so its hearts float over the message above it. With `elevation`, not `zIndex`, which can take the row out of the list and put it back.
128. **Android's accent color is our pink** (`plugins/with-pink-accent.js`). The cursor is set to pink in the app too, but Android sometimes draws it again from the theme, and there it was the default green. Needs a build.
129. **Holding a message works on its whole row**, not only on the bubble. A tap beside it still closes the keyboard.
130. **A finger in Touch is warmth** (`WarmGlow.tsx`), not a fingerprint: a soft glow that spreads while you hold, melts into glitter, leaves a little behind when it moves, and turns golden where you meet. Up to five fingers each, and any two of them can kiss (`closestFingers`, used by the server and both phones). The first finger is sent like before with the others next to it, so older apps still show that one. React Native doesn't say how much of a finger lies on the screen, so `modules/touch-shape` does; it needs a build, no permission. Many phones don't measure it: there a finger is a fingertip that leans like a thumb from that side.
131. **Animation steps live outside hooks** when they use small callbacks: the React Compiler lifts those out of the hook, where the UI thread can't call them, and the app crashes. Neither the type check nor lint sees it.
132. **End-to-end encryption** (`ENCRYPTION.md`). Locked texts travel in the same fields as before, as `e1:` and base64, and locked files start with a byte no picture starts with, so old and new apps and half-moved chats work side by side. Only `lib/api.ts`, the live lines and the background work lock and open; the screens don't know about it.
133. **Once a couple is sealed there's no way back**: the server refuses anything readable, and when the old chat is moved and compared, the phones refuse it too (`strict`). Otherwise the server could slip in a message of its own.
134. **Opened pictures are files in the app's cache** (`lib/pictures.ts`), because `expo-image` can't open locked ones. Signing out deletes them with the key.
135. **Pictures are WebP, made on the phone**: photos at 82, drawings at 90, previews 480 px wide. The server can't shrink what it can't open. Drawings were PNG and are about half as big now, with a photo in them a tenth or less.
136. **Check marks take their time**: clock, one check, and at least 0.9 s later the pink double, even when your partner sees it at once. Opening the chat marks it as seen in the same request that loads it, which saves a round trip.
137. **One tap on the microphone records hands-free**; holding works as before.
138. **Backups** (`scripts/backup.sh`): every night by cron, the database for the last 7 days (one file per weekday) and one copy of the images, so what's deleted is out of all of them within a week. Each is checked before it replaces the old one. An encrypted copy goes to Cloudflare R2 (keys in `~/lockheart-backups/r2.env`), which helps when the server is lost. The key that opens those copies is not on the server.
139. **"Together" asks the other one too**: while your partner's status is Together and yours isn't, home shows one button to say it back. No request goes out for it, it only reads the status that's already there.
140. **The text box keeps its own text** (`Composer.tsx`, `defaultValue` and never `value`), so slow phones show a letter before any of our code runs. When we put text in ourselves, it goes in two steps, or the box stays as tall as the message before.
141. **The chat's liquid is cheap**: the little hearts are drawn on top of it instead of being worked out for every dot, about a quarter of the work. A phone that is slow in the first seconds on two openings in a row draws it at half size from then on. Later seconds don't count: Android slows the screen down by itself when nobody touches it.
142. **The jar falls by the accelerometer where there's no gravity sensor** (`modules/tilt`). Android makes "gravity" out of the gyroscope, which phones like the Samsung A12 don't have. Needs a build; older ones leave the hearts lying still.
143. **Text on pictures is set as a paragraph** (`setWords` in `lib/drawing.ts`), border and letters from the same one: plain text in Skia knows only one font, so Arabic and emoji were empty boxes. While you write, you see that same drawing and the text field over it only shows the cursor, in a color you can't see (`transparent` turns black on Android).
144. **The typing bubble lies where the next message will**, as far from the last one. Its little hearts float over that message instead of having their own room.
145. **Tapping a quote lights up the row it takes you to** for a moment, like holding a message does. Quotes say whose message it was again.
146. **An empty picture file counts as missing** (`pictureOnPhone`): a phone that goes off right after saving leaves one, and the picture would stay blank for good.
147. **A quote from long ago loads its way back** (`loadUntil`), a hundred messages at a time, then goes there and lights up. Scrolling or the down button stops it. No jumping into the middle: the chat would have a hole in it.
148. **The hearts in the jar rest** when none has moved for a moment: nothing is worked out or drawn until you tilt it again. Slow phones take two small steps instead of a big one, which made a full jar bounce forever.
149. **The glow in Touch is only drawn where it's warm**, in flat strips instead of one box around everything, and glitter is skipped where nothing is lit. The same picture, dot for dot.
150. **The front page is on the same server** (`apps/server/public`: page, style and script, put together when the server starts). Fonts (Baloo Bhaijaan 2, Nunito, Caveat) and Lenis for the smooth scrolling are copies in that folder, so nothing is loaded from others and there are no trackers. Every effect stops when it's off screen, and with reduced motion there are none. `PLAY_STORE_URL` turns "Coming soon" into the store button; a wrong link there counts as empty and never stops the server.
151. **Sheets can be pulled down to close**, by the handle or anywhere on them, and count as cancelled. All of them come from `Dialog.tsx`. A list or wheel inside one has to use the `ScrollView` of `react-native-gesture-handler`: with the one of React Native, scrolling it pulled the sheet down too.
