# Lockheart ♡

A tiny Android app for two people. Draw something (or draw on a photo) and it becomes your partner's **lock screen**. Tap a big heart and their phone buzzes like a heartbeat. Home screen widgets show the distance between you, days together, days until your next date, and their latest drawing.

- **Setting it up / deploying / testing on phones:** [SETUP.md](SETUP.md)
- **Why things are the way they are:** [DECISIONS.md](DECISIONS.md)

## Layout

```
apps/mobile        Expo (SDK 58) app, Android only, development build
  modules/lock-screen   local Expo module (Kotlin): setLockScreen(base64)
  src/app               screens (Expo Router)
  src/background        push task (runs when the app is closed)
  src/widget            home screen widget (react-native-android-widget)
apps/server        Hono API on Node, postgres.js, argon2id, sharp, expo-server-sdk
  migrations            plain SQL, applied on startup
  src/storage           storage interface: local disk (default) or ImageKit
packages/shared    zod schemas + types + the heartbeat vibration, used by both
deploy/            Caddy (HTTPS) compose override, backup/restore scripts
docker-compose.yml Postgres 17 + API
```

## Quick start

```bash
pnpm install
cp .env.example .env
docker compose up -d --build          # API on :3000
pnpm test:server                      # server tests (needs the compose Postgres)

cp apps/mobile/.env.example apps/mobile/.env   # set EXPO_PUBLIC_API_URL to your laptop's LAN IP
cd apps/mobile && pnpm start          # Metro for the development build
```
