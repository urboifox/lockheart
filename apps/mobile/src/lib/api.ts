import type {
  AuthResponse,
  CountdownInput,
  CoupleInfo,
  DailyQuestion,
  Drawing,
  DrawingsPage,
  Jar,
  LatestTap,
  Live,
  Me,
  Message,
  MessagesPage,
  Moment,
  MomentUpdate,
  PairCreateResponse,
  PastQuestionsPage,
  Reaction,
  SavedMessagesPage,
  Status,
  StatusId,
  Todo,
  TodoUpdate,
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

type RequestOptions = { method?: string; json?: unknown; form?: Record<string, string>; auth?: boolean; timeoutMs?: number };

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.auth !== false) {
    const token = await getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  let body: string | FormData | undefined;
  if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.json);
  } else if (opts.form) {
    body = new FormData();
    for (const [k, v] of Object.entries(opts.form)) body.append(k, v);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 20_000);
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method: opts.method ?? 'GET',
      headers,
      body,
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
    invalid_credentials: 'Wrong username, email or password.',
    email_taken: 'Another account already uses that email.',
    email_failed: 'The email couldn’t be sent. Try again in a moment.',
    wrong_code: 'That code is wrong or too old. Check the newest email, or ask for another one.',
    username_taken: 'That username is taken. Pick another one, or sign in.',
    validation_failed: firstIssue(err.details) ?? 'Please check what you typed.',
    rate_limited: 'Too many tries. Please wait a few minutes.',
    code_not_found: 'No one is waiting with that code.',
    own_code: "That's your own code. Your partner needs to type it on their phone.",
    couple_full: 'That code was already used.',
    already_paired: "You're already paired.",
    not_paired: 'You need to pair with your partner first.',
    too_large: 'That image is too big to send.',
    invalid_image: 'Couldn’t read that photo. Try another one.',
    not_found: 'That’s not there anymore.',
    wrong_time: 'Pick a time that’s still ahead.',
    wrong_date: 'Your phone’s date looks wrong.',
    already_open: 'You’ve both answered, so it can’t change anymore.',
  };
  return map[err.code] ?? `Something went wrong (${err.code}).`;
}

function firstIssue(details: unknown): string | null {
  if (Array.isArray(details) && details[0] && typeof details[0].message === 'string') return details[0].message;
  return null;
}

export const api = {
  signup: (input: { username: string; password: string; displayName?: string; email?: string }) =>
    request<AuthResponse>('/auth/signup', { method: 'POST', json: input, auth: false }),
  /** `username` can be a confirmed email too, here and below. */
  login: (username: string, password: string) =>
    request<AuthResponse>('/auth/login', { method: 'POST', json: { username, password }, auth: false }),
  forgotPassword: (username: string) => request('/auth/forgot', { method: 'POST', json: { username }, auth: false }),
  resetPassword: (username: string, code: string, password: string) =>
    request<AuthResponse>('/auth/reset', { method: 'POST', json: { username, code, password }, auth: false }),
  logout: () => request<{ ok: true }>('/auth/logout', { method: 'POST' }),
  deleteAccount: (password: string) => request<{ ok: true }>('/me', { method: 'DELETE', json: { password } }),

  me: () => request<Me>('/me'),
  updateMe: (displayName: string | null) => request<Me>('/me', { method: 'PUT', json: { displayName } }),
  /** Sends a code to this email; it counts once that code is typed in. */
  setEmail: (email: string) => request<Me>('/me/email', { method: 'PUT', json: { email } }),
  verifyEmail: (code: string) => request<Me>('/me/email/verify', { method: 'POST', json: { code } }),
  removeEmail: () => request<Me>('/me/email', { method: 'DELETE' }),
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
  uploadDrawing: (file: File, meta: { width: number; height: number; hasPhoto: boolean; openAt?: Date }) =>
    upload<Drawing>('/drawings', file, 'image/png', {
      width: String(meta.width),
      height: String(meta.height),
      hasPhoto: String(meta.hasPhoto),
      ...(meta.openAt ? { openAt: meta.openAt.toISOString() } : {}),
    }),

  live: () => request<Live>('/live'),
  setStatus: (status: StatusId | null) => request<{ status: Status | null }>('/me/status', { method: 'PUT', json: { status } }),

  todos: () => request<{ items: Todo[] }>('/todos'),
  addTodo: (title: string) => request<Todo>('/todos', { method: 'POST', json: { title } }),
  updateTodo: (id: string, input: TodoUpdate) => request<Todo>(`/todos/${id}`, { method: 'PUT', json: input }),
  deleteTodo: (id: string) => request(`/todos/${id}`, { method: 'DELETE' }),

  moments: () => request<{ items: Moment[] }>('/moments'),
  async addMoment(input: { title: string; date: string; color: string; photoUri: string | null }): Promise<Moment> {
    const { photoUri, ...fields } = input;
    if (photoUri) return upload<Moment>('/moments', new File(photoUri), 'image/jpeg', fields);
    return request<Moment>('/moments', { method: 'POST', form: fields });
  },
  updateMoment: (id: string, input: MomentUpdate) => request<Moment>(`/moments/${id}`, { method: 'PUT', json: input }),
  setMomentPhoto: (id: string, uri: string) => upload<Moment>(`/moments/${id}/photo`, new File(uri), 'image/jpeg', {}, 'PUT'),
  removeMomentPhoto: (id: string) => request<Moment>(`/moments/${id}/photo`, { method: 'DELETE' }),
  deleteMoment: (id: string) => request(`/moments/${id}`, { method: 'DELETE' }),

  messages: (opts: { before?: string; here?: boolean } = {}) =>
    request<MessagesPage>(`/messages${opts.before ? `?before=${encodeURIComponent(opts.before)}` : opts.here ? '?here=1' : ''}`),
  sendMessage: (id: string, text: string, replyTo?: string) =>
    request<Message>('/messages', { method: 'POST', json: { id, text, replyTo } }),
  sendPhoto: (id: string, uri: string, caption: string | null, replyTo?: string) =>
    upload<Message>('/messages/photo', new File(uri), 'image/jpeg', { id, ...(caption ? { text: caption } : {}), ...(replyTo ? { replyTo } : {}) }),
  sendVoice: (id: string, uri: string, voice: { ms: number; wave: number[] }, replyTo?: string) =>
    upload<Message>('/messages/voice', new File(uri), 'audio/mp4', {
      id,
      ms: String(Math.round(voice.ms)),
      wave: JSON.stringify(voice.wave),
      ...(replyTo ? { replyTo } : {}),
    }),
  playedVoice: (id: string) => request(`/messages/${id}/played`, { method: 'PUT' }),
  react: (id: string, reaction: Reaction | null) => request<Message>(`/messages/${id}/reaction`, { method: 'PUT', json: { reaction } }),
  saveMessage: (id: string, saved: boolean) => request<Message>(`/messages/${id}/saved`, { method: 'PUT', json: { saved } }),
  savedMessages: (before?: string) => request<SavedMessagesPage>(`/messages/saved${before ? `?before=${before}` : ''}`),
  messagesArrived: () => request('/messages/arrived', { method: 'PUT' }),
  leaveChat: () => request('/messages/away', { method: 'PUT' }),
  readMessages: () => request('/messages/read', { method: 'PUT' }),
  editMessage: (id: string, text: string) => request<Message>(`/messages/${id}`, { method: 'PUT', json: { text } }),
  deleteMessage: (id: string) => request(`/messages/${id}`, { method: 'DELETE' }),

  jar: () => request<Jar>('/jar'),
  callForJar: () => request('/jar/call', { method: 'POST' }),
  callForKiss: () => request('/kiss/call', { method: 'POST' }),

  question: (day: string) => request<DailyQuestion>(`/question?day=${day}`),
  answerQuestion: (day: string, answer: string) => request<DailyQuestion>('/question', { method: 'PUT', json: { day, answer } }),
  pastQuestions: ({ saved, before }: { saved: boolean; before?: string }) =>
    request<PastQuestionsPage>(`/question/past?limit=30${saved ? '&saved=1' : ''}${before ? `&before=${before}` : ''}`),
  saveAnswers: (day: string, saved: boolean) => request(`/question/${day}/saved`, { method: 'PUT', json: { saved } }),
};

/** Multipart upload of an image file already on disk, plus text fields. */
async function upload<T>(path: string, file: File, mimeType: string, parameters: Record<string, string>, httpMethod: 'POST' | 'PUT' = 'POST'): Promise<T> {
  const token = await getToken();
  let result;
  try {
    result = await file.upload(API_URL + path, {
      httpMethod,
      uploadType: UploadType.MULTIPART,
      fieldName: 'image',
      mimeType,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      parameters,
    });
  } catch {
    throw new ApiRequestError(0, 'network_error');
  }
  const data = safeJson(result.body) as (T & { error?: string; details?: unknown }) | null;
  if (result.status < 200 || result.status >= 300) {
    if (result.status === 401) onUnauthorized?.();
    throw new ApiRequestError(result.status, data?.error ?? `http_${result.status}`, data?.details);
  }
  return data as T;
}

/** URL + headers for authenticated image loading (expo-image `source`). */
export async function imageSource(drawingId: string, kind: 'image' | 'thumb') {
  const token = await getToken();
  return { uri: `${API_URL}/drawings/${drawingId}/${kind}`, headers: { Authorization: `Bearer ${token ?? ''}` } };
}
