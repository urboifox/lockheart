/** API base URL, from EXPO_PUBLIC_API_URL in apps/mobile/.env (inlined at build/bundle time). */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');

if (!API_URL) {
  console.warn('[lockheart] EXPO_PUBLIC_API_URL is not set. Copy apps/mobile/.env.example to apps/mobile/.env.');
}
