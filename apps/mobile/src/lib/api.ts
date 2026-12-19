import type {
  AuthResponse,
  CountdownInput,
  CoupleInfo,
  Drawing,
  DrawingsPage,
  LatestTap,
  Me,
  PairCreateResponse,
  TogetherInput,
} from '@lockheart/shared';
import { File, UploadType } from 'expo-file-system';
import { API_URL } from './config';
import { getToken } from './session';

export class ApiRequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    public details?: unknown,
  ) {
    super(code);
  }
}

/** Called when the server says our session is gone (set by the auth provider). */
let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: (() => void) | null) => {
  onUnauthorized = fn;
};

type RequestOptions = { method?: string; json?: unknown; auth?: boolean; timeoutMs?: number };

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.auth !== false) {
    const token = await getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  if (opts.json !== undefined) headers['Content-Type'] = 'application/json';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 20_000);
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined,
      signal: controller.signal,
    });
  } catch {
    throw new ApiRequestError(0, 'network_error');
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  const data = text ? safeJson(text) : null;
  if (!res.ok) {
    if (res.status === 401 && opts.auth !== false) onUnauthorized?.();
    const body = (data ?? {}) as { error?: string; details?: unknown };
    throw new ApiRequestError(res.status, body.error ?? `http_${res.status}`, body.details);
  }
  return data as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Human-readable message for an API error code. */
export function errorMessage(err: unknown): string {
  if (!(err instanceof ApiRequestError)) return err instanceof Error ? err.message : 'Something went wrong';
  const map: Record<string, string> = {
    network_error: `Can't reach the server (${API_URL || 'no EXPO_PUBLIC_API_URL'}). Same Wi-Fi?`,
    invalid_credentials: 'Wrong username or password.',
    username_taken: 'That username is taken. Pick another one, or sign in.',
    validation_failed: firstIssue(err.details) ?? 'Please check what you typed.',
    rate_limited: 'Too many tries. Please wait a few minutes.',
    code_not_found: 'No one is waiting with that code.',
    own_code: "That's your own code. Your partner needs to type it on their phone.",
    couple_full: 'That code was already used.',
    already_paired: "You're already paired.",
    not_paired: 'You need to pair with your partner first.',
    too_large: 'That drawing is too big to send.',
    not_found: "That drawing doesn't exist anymore.",
  };
  return map[err.code] ?? `Something went wrong (${err.code}).`;
}

function firstIssue(details: unknown): string | null {
  if (Array.isArray(details) && details[0] && typeof details[0].message === 'string') return details[0].message;
  return null;
}

export const api = {
  signup: (username: string, password: string, displayName?: string) =>
    request<AuthResponse>('/auth/signup', { method: 'POST', json: { username, password, displayName }, auth: false }),
  login: (username: string, password: string) =>
    request<AuthResponse>('/auth/login', { method: 'POST', json: { username, password }, auth: false }),
  logout: () => request<{ ok: true }>('/auth/logout', { method: 'POST' }),
  deleteAccount: (password: string) => request<{ ok: true }>('/me', { method: 'DELETE', json: { password } }),

  me: () => request<Me>('/me'),
  updateMe: (displayName: string | null) => request<Me>('/me', { method: 'PUT', json: { displayName } }),
  putPushToken: (token: string | null, tapChannel?: string) =>
    request('/me/push-token', { method: 'PUT', json: { token, ...(tapChannel ? { tapChannel } : {}) } }),
  putLocation: (lat: number, lng: number) => request('/me/location', { method: 'PUT', json: { lat, lng } }),

  pairCreate: () => request<PairCreateResponse>('/pair/create', { method: 'POST' }),
  pairJoin: (code: string) => request<Me>('/pair/join', { method: 'POST', json: { code } }),
  pairLeave: () => request<Me>('/pair/leave', { method: 'POST' }),

  couple: () => request<CoupleInfo>('/couple'),
  setCountdown: (input: CountdownInput) => request('/couple/countdown', { method: 'PUT', json: input }),
  setTogether: (input: TogetherInput) => request('/couple/together', { method: 'PUT', json: input }),

  drawings: (before?: string) =>
    request<DrawingsPage>(`/drawings?limit=30${before ? `&before=${encodeURIComponent(before)}` : ''}`),
  drawing: (id: string) => request<Drawing>(`/drawings/${id}`),
  latestDrawing: () => request<{ drawing: Drawing | null }>('/drawings/latest'),
  deleteDrawing: (id: string) => request(`/drawings/${id}`, { method: 'DELETE' }),
  /** Puts an old drawing on the partner's lock screen again (no new history entry). */
  resendDrawing: (id: string) => request(`/drawings/${id}/resend`, { method: 'POST' }),
  /** Puts a heart on a drawing your partner sent, or takes it off. */
  loveDrawing: (id: string, loved: boolean) => request<Drawing>(`/drawings/${id}/love`, { method: 'PUT', json: { loved } }),
  /** "Thinking of you": always the heartbeat. */
  tap: () => request<{ ok: true; id: string }>('/taps', { method: 'POST', json: { pattern: 'heartbeat' } }),
  latestTap: () => request<LatestTap>('/taps/latest'),

  /** Multipart upload of a PNG file already on disk. */
  async uploadDrawing(file: File, meta: { width: number; height: number; hasPhoto: boolean }): Promise<Drawing> {
    const token = await getToken();
    let result;
    try {
      result = await file.upload(`${API_URL}/drawings`, {
        httpMethod: 'POST',
        uploadType: UploadType.MULTIPART,
        fieldName: 'image',
        mimeType: 'image/png',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        parameters: { width: String(meta.width), height: String(meta.height), hasPhoto: String(meta.hasPhoto) },
      });
    } catch {
      throw new ApiRequestError(0, 'network_error');
    }
    const data = safeJson(result.body) as (Drawing & { error?: string; details?: unknown }) | null;
    if (result.status < 200 || result.status >= 300) {
      if (result.status === 401) onUnauthorized?.();
      throw new ApiRequestError(result.status, data?.error ?? `http_${result.status}`, data?.details);
    }
    return data as Drawing;
  },
};

/** URL + headers for authenticated image loading (expo-image `source`). */
export async function imageSource(drawingId: string, kind: 'image' | 'thumb') {
  const token = await getToken();
  return { uri: `${API_URL}/drawings/${drawingId}/${kind}`, headers: { Authorization: `Bearer ${token ?? ''}` } };
}
