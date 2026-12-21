import type {
  AuthResponse,
  CountdownInput,
  CoupleInfo,
  DailyQuestion,
  Drawing,
  DrawingsPage,
  Jar,
  KeysInfo,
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
import { File, Paths, UploadType } from 'expo-file-system';
import { API_URL } from './config';
import type { KeyServer } from './crypt/couple-keys';
import { lockMoment, lockPlace, openCouple, openMessage, openMessages, openMoment, openPast, openQuestion, openTodo } from './crypt/items';
import { isEncrypted, lockBytes, lockText, OURS, setKeyServer } from './crypt/vault';
import { keepPicture, packPicture, type PictureOf, type ReadyPicture } from './pictures';
import { getToken } from './session';
import { uuid } from './uuid';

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

let onSealed: (() => void) | null = null;
export const setSealedHandler = (fn: () => void) => {
  onSealed = fn;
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
    // Your partner's phone locked the two of you just now; after this one knows too, it goes through.
    if (body.error === 'must_be_sealed') onSealed?.();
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
    must_be_sealed: 'Your chat was just encrypted. Try once more.',
    partner_asked: 'Your partner’s phone needs the key too. Use your recovery code.',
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
  /** Returns what to pass as `before` the next time. */
  async putLocation(lat: number, lng: number, before: string | null): Promise<string | null> {
    if (!(await isEncrypted())) {
      await request('/me/location', { method: 'PUT', json: { lat, lng } });
      return null;
    }
    const { text, locked, moved } = await lockPlace({ lat, lng }, before);
    await request('/me/location', { method: 'PUT', json: { place: locked, moved } });
    return moved ? text : before;
  },

  pairCreate: () => request<PairCreateResponse>('/pair/create', { method: 'POST' }),
  pairJoin: (code: string) => request<Me>('/pair/join', { method: 'POST', json: { code } }),
  pairLeave: () => request<Me>('/pair/leave', { method: 'POST' }),

  couple: async () => openCouple(await request<CoupleInfo>('/couple')),
  setCountdown: async (input: CountdownInput) =>
    request('/couple/countdown', {
      method: 'PUT',
      json: { ...input, label: input.label && (await lockText({ kind: 'countdown', id: '', mine: OURS }, input.label)) },
    }),
  setTogether: (input: TogetherInput) => request('/couple/together', { method: 'PUT', json: input }),

  drawings: (before?: string) => request<DrawingsPage>(`/drawings?limit=30${before ? `&before=${encodeURIComponent(before)}` : ''}`),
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

  async uploadDrawing(picture: ReadyPicture, meta: { hasPhoto: boolean; openAt?: Date }) {
    const id = uuid();
    const sent = await sendPicture<Drawing>('/drawings', 'drawings', id, picture, {
      id,
      width: String(picture.width),
      height: String(picture.height),
      hasPhoto: String(meta.hasPhoto),
      ...(meta.openAt ? { openAt: meta.openAt.toISOString() } : {}),
    });
    await keepPicture({ of: 'drawings', id: sent.id, size: 'image' }, picture.uri).catch(() => {});
    return sent;
  },

  live: () => request<Live>('/live'),
  setStatus: (status: StatusId | null) => request<{ status: Status | null }>('/me/status', { method: 'PUT', json: { status } }),

  async todos() {
    const { items } = await request<{ items: Todo[] }>('/todos');
    return { items: await Promise.all(items.map(openTodo)) };
  },
  async addTodo(title: string) {
    const id = uuid();
    return openTodo(
      await request<Todo>('/todos', { method: 'POST', json: { id, title: await lockText({ kind: 'todo', id, mine: OURS }, title) } }),
    );
  },
  async updateTodo(id: string, { title, done }: TodoUpdate) {
    const json = { done, ...(title == null ? {} : { title: await lockText({ kind: 'todo', id, mine: OURS }, title) }) };
    return openTodo(await request<Todo>(`/todos/${id}`, { method: 'PUT', json }));
  },
  deleteTodo: (id: string) => request(`/todos/${id}`, { method: 'DELETE' }),

  async moments() {
    const { items } = await request<{ items: Moment[] }>('/moments');
    return {
      items: (await Promise.all(items.map(openMoment))).sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
      ),
    };
  },
  async addMoment({ photo, ...secret }: { title: string; date: string; color: string; photo: ReadyPicture | null }): Promise<Moment> {
    const id = uuid();
    const fields = { id, ...(await lockMoment(id, secret)) };
    return openMoment(
      photo
        ? await sendPicture<Moment>('/moments', 'moments', id, photo, fields)
        : await request<Moment>('/moments', { method: 'POST', form: fields }),
    );
  },
  updateMoment: async (id: string, secret: { title: string; date: string; color: string }) =>
    openMoment(await request<Moment>(`/moments/${id}`, { method: 'PUT', json: await lockMoment(id, secret) })),
  moveMoment: async (id: string, position: NonNullable<MomentUpdate['position']>) =>
    openMoment(await request<Moment>(`/moments/${id}`, { method: 'PUT', json: { position } })),
  setMomentPhoto: async (id: string, photo: ReadyPicture) =>
    openMoment(await sendPicture<Moment>(`/moments/${id}/photo`, 'moments', id, photo, {}, 'PUT')),
  removeMomentPhoto: async (id: string) => openMoment(await request<Moment>(`/moments/${id}/photo`, { method: 'DELETE' })),
  deleteMoment: (id: string) => request(`/moments/${id}`, { method: 'DELETE' }),

  /** `read`: whatever comes back is on your screen, so it counts as seen right away. */
  messages: async (opts: { before?: string; limit?: number; here?: boolean; read?: boolean } = {}) =>
    openMessages(
      await request<MessagesPage>(
        `/messages${opts.before ? `?before=${encodeURIComponent(opts.before)}${opts.limit ? `&limit=${opts.limit}` : ''}` : opts.here ? `?here=1${opts.read ? '&read=1' : ''}` : ''}`,
      ),
    ),
  sendMessage: async (id: string, text: string, replyTo?: string) =>
    openMessage(
      await request<Message>('/messages', {
        method: 'POST',
        json: { id, text: await lockText({ kind: 'text', id, mine: true }, text), replyTo },
      }),
    ),
  async sendPhoto(id: string, photo: ReadyPicture, caption: string | null, replyTo?: string) {
    const text = caption && (await lockText({ kind: 'text', id, mine: true }, caption));
    const sent = await sendPicture<Message>('/messages/photo', 'messages', id, photo, {
      id,
      ...(text ? { text } : {}),
      ...(replyTo ? { replyTo } : {}),
    });
    // Both sizes are the one you have: it isn't downloaded again, and looks at least as good.
    for (const size of ['image', 'thumb'] as const) await keepPicture({ of: 'messages', id, size }, photo.uri).catch(() => {});
    return openMessage(sent);
  },
  async sendVoice(id: string, uri: string, voice: { ms: number; wave: number[] }, replyTo?: string) {
    const fields = { id, ms: String(Math.round(voice.ms)), ...(replyTo ? { replyTo } : {}) };
    const wave = JSON.stringify(voice.wave);
    if (!(await isEncrypted())) return upload<Message>('/messages/voice', new File(uri), 'audio/mp4', { ...fields, wave });
    const locked = new File(Paths.cache, `${uuid()}.sealed`);
    try {
      locked.create({ overwrite: true });
      await locked.write(await lockBytes({ kind: 'voice', id, mine: true }, await new File(uri).bytes()));
      const text = await lockText({ kind: 'wave', id, mine: true }, wave);
      return await openMessage(await upload<Message>('/messages/voice', locked, 'application/octet-stream', { ...fields, text }));
    } finally {
      if (locked.exists) locked.delete();
    }
  },
  playedVoice: (id: string) => request(`/messages/${id}/played`, { method: 'PUT' }),
  react: async (id: string, reaction: Reaction | null) =>
    openMessage(
      await request<Message>(`/messages/${id}/reaction`, {
        method: 'PUT',
        json: { reaction: reaction && (await lockText({ kind: 'reaction', id, mine: true }, reaction)) },
      }),
    ),
  saveMessage: async (id: string, saved: boolean) =>
    openMessage(await request<Message>(`/messages/${id}/saved`, { method: 'PUT', json: { saved } })),
  savedMessages: async (before?: string) =>
    openMessages(await request<SavedMessagesPage>(`/messages/saved${before ? `?before=${before}` : ''}`)),
  messagesArrived: () => request('/messages/arrived', { method: 'PUT' }),
  leaveChat: () => request('/messages/away', { method: 'PUT' }),
  readMessages: () => request('/messages/read', { method: 'PUT' }),
  editMessage: async (id: string, text: string) =>
    openMessage(
      await request<Message>(`/messages/${id}`, { method: 'PUT', json: { text: await lockText({ kind: 'text', id, mine: true }, text) } }),
    ),
  deleteMessage: (id: string) => request(`/messages/${id}`, { method: 'DELETE' }),

  jar: () => request<Jar>('/jar'),
  callForJar: () => request('/jar/call', { method: 'POST' }),
  callForKiss: () => request('/kiss/call', { method: 'POST' }),

  question: async (day: string) => openQuestion(await request<DailyQuestion>(`/question?day=${day}`)),
  answerQuestion: async (day: string, answer: string) =>
    openQuestion(
      await request<DailyQuestion>('/question', {
        method: 'PUT',
        json: { day, answer: await lockText({ kind: 'answer', id: day, mine: true }, answer) },
      }),
    ),
  async pastQuestions({ saved, before }: { saved: boolean; before?: string }) {
    const page = await request<PastQuestionsPage>(`/question/past?limit=30${saved ? '&saved=1' : ''}${before ? `&before=${before}` : ''}`);
    return { ...page, items: await Promise.all(page.items.map(openPast)) };
  },
  saveAnswers: (day: string, saved: boolean) => request(`/question/${day}/saved`, { method: 'PUT', json: { saved } }),
};

/** Multipart upload of an image file already on disk, plus text fields. */
export async function upload<T>(
  path: string,
  file: File,
  mimeType: string,
  parameters: Record<string, string>,
  httpMethod: 'POST' | 'PUT' = 'POST',
): Promise<T> {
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
    if (data?.error === 'must_be_sealed') onSealed?.();
    throw new ApiRequestError(result.status, data?.error ?? `http_${result.status}`, data?.details);
  }
  return data as T;
}

/** A picture that's ready, with its text fields: locked if the two of you are encrypted. */
async function sendPicture<T>(
  path: string,
  of: PictureOf,
  id: string,
  picture: ReadyPicture,
  fields: Record<string, string>,
  method?: 'POST' | 'PUT',
) {
  const pack = await packPicture(of, id, picture);
  try {
    return await upload<T>(path, pack.file, 'image/webp', { ...fields, ...pack.fields }, method);
  } finally {
    pack.done();
  }
}

export const keyServer: KeyServer & { seal: () => Promise<unknown>; cancel: () => Promise<unknown> } = {
  info: () => request<KeysInfo>('/keys'),
  phone: (open) => request('/keys/phone', { method: 'PUT', json: { open } }),
  ask: (promise) => request('/keys/handover', { method: 'POST', json: { promise } }),
  hello: (hello) => request('/keys/handover', { method: 'PUT', json: hello }),
  create: (keys) => request('/keys', { method: 'POST', json: keys }),
  seal: () => request('/keys/seal', { method: 'POST' }),
  cancel: () => request('/keys/handover', { method: 'DELETE' }),
};
setKeyServer(keyServer);
