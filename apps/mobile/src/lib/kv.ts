import * as SecureStore from 'expo-secure-store';

/**
 * Tiny key/value store on top of expo-secure-store. Used for the session token and for small
 * preferences, because it's available in headless background tasks (push + widget) too.
 */
const PREFIX = 'lockheart.';

export async function getString(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(PREFIX + key);
  } catch {
    return null;
  }
}

export async function setString(key: string, value: string | null): Promise<void> {
  if (value == null) await SecureStore.deleteItemAsync(PREFIX + key);
  else await SecureStore.setItemAsync(PREFIX + key, value);
}

export async function getJson<T>(key: string): Promise<T | null> {
  const raw = await getString(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export const setJson = (key: string, value: unknown) => setString(key, value == null ? null : JSON.stringify(value));
