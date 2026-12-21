import { z } from 'zod';
import { TAP_PATTERN_IDS } from './patterns';
import { STATUS_IDS, type Status } from './status';

export * from './patterns';
export * from './status';

// ---------- Auth ----------

export const PASSWORD_MIN = 8;

/**
 * A text only the two phones can open: "e1:" and then base64. It travels in the same fields as plain text did.
 * Longer than the text itself: 33 bytes around it, every letter up to 4 bytes, and base64.
 */
export const SEALED = 'e1:';
export const isSealed = (text: string | null | undefined): text is string => !!text && text.startsWith(SEALED);
const sealedText = (max: number) =>
  z
    .string()
    .regex(/^e1:[A-Za-z0-9+/]+={0,2}$/)
    .max(SEALED.length + Math.ceil((max * 4 + 33) / 3) * 4 + 4);

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(
    z
      .string()
      .min(3, 'Username must be at least 3 characters')
      .max(30, 'Username can be at most 30 characters')
      .regex(/^[a-z0-9_.]+$/, 'Use only letters, numbers, dots and underscores'),
  );

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `Password must be at least ${PASSWORD_MIN} characters`)
  .max(200);

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('That email doesn’t look right').max(254));
const codeSchema = z.string().trim().regex(/^\d{6}$/, 'The code has 6 digits');

export const signupSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
  /** Optional. It only counts once it's confirmed with the code we send there. */
  email: emailSchema.optional().nullable(),
  displayName: z.string().trim().max(40).optional().nullable(),
});
export type SignupInput = z.infer<typeof signupSchema>;

/** A username or a confirmed email. */
const whoSchema = z.string().trim().toLowerCase().min(1).max(254);

export const loginSchema = z.object({
  username: whoSchema,
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotSchema = z.object({ username: whoSchema });
export const resetSchema = z.object({ username: whoSchema, code: codeSchema, password: passwordSchema });
export const setEmailSchema = z.object({ email: emailSchema });
export const verifyEmailSchema = z.object({ code: codeSchema });

/** Deleting your account asks for your password again. */
export const deleteAccountSchema = z.object({ password: z.string().min(1).max(200) });
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;

// ---------- Me ----------

export const meSchema = z.object({
  id: z.string(),
  username: z.string(),
  /** Confirmed. */
  email: z.string().nullable(),
  /** Waiting for its code. */
  emailPending: z.string().nullable(),
  displayName: z.string().nullable(),
  coupleId: z.string().nullable(),
  paired: z.boolean(),
});
export type Me = z.infer<typeof meSchema>;
export type AuthResponse = { token: string; user: Me };

export const pushTokenSchema = z.object({
  token: z.string().trim().min(1).max(300).nullable(),
  /** The heartbeat notification channel this phone created (newer builds send it). */
  tapChannel: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]{1,64}$/)
    .optional(),
});
export type PushTokenInput = z.infer<typeof pushTokenSchema>;

export const locationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
/** Locked: the server only passes it on. `moved`: far enough for your partner's phone to look again. */
export const placeSchema = z.object({ place: sealedText(100), moved: z.boolean() });
export type LocationInput = z.infer<typeof locationSchema>;

export const updateMeSchema = z.object({
  displayName: z.string().trim().max(40).nullable(),
});
export type UpdateMeInput = z.infer<typeof updateMeSchema>;

/** null clears it. */
export const statusSchema = z.object({ status: z.enum(STATUS_IDS).nullable() });
export type StatusInput = z.infer<typeof statusSchema>;

// ---------- Pairing / couple ----------

/** Unambiguous alphabet: no 0/O, 1/I/L. */
export const PAIR_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const PAIR_CODE_LENGTH = 6;

export const pairJoinSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(new RegExp(`^[${PAIR_CODE_ALPHABET}]{${PAIR_CODE_LENGTH}}$`), 'Invalid code'),
});
export type PairJoinInput = z.infer<typeof pairJoinSchema>;

export const pairCreateResponseSchema = z.object({ code: z.string() });
export type PairCreateResponse = z.infer<typeof pairCreateResponseSchema>;

/** YYYY-MM-DD */
export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  // No 31st of February.
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
  }, 'Use a real date');

export const countdownSchema = z.object({
  date: isoDateSchema.nullable(),
  label: z.union([sealedText(40), z.string().trim().max(40)]).nullable(),
});
export type CountdownInput = z.infer<typeof countdownSchema>;

export const togetherSchema = z.object({ date: isoDateSchema.nullable() });
export type TogetherInput = z.infer<typeof togetherSchema>;

export type Partner = {
  id: string;
  displayName: string | null;
  username: string;
  locationUpdatedAt: string | null;
  status: Status | null;
};

export type CoupleInfo = {
  id: string;
  /** Pair code, only present while waiting for the partner to join. */
  pairCode: string | null;
  partner: Partner | null;
  /** Both locked places; the phone works out `distanceKm` from them. */
  places?: { mine: string | null; partner: string | null };
  /** Kilometres, rounded to 1 decimal; null if either location is unknown. */
  distanceKm: number | null;
  countdown: { date: string | null; label: string | null; daysLeft: number | null };
  /** YYYY-MM-DD the two of you got together, or null. */
  togetherSince: string | null;
  myStatus: Status | null;
};

// ---------- Drawings ----------

export const MAX_DRAWING_BYTES = 5 * 1024 * 1024;

export const drawingUploadFieldsSchema = z.object({
  width: z.coerce.number().int().min(1).max(4096),
  height: z.coerce.number().int().min(1).max(8192),
  hasPhoto: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .transform((v) => v === true || v === 'true' || v === '1'),
  /** Open-when drawings: stays hidden from your partner until then. */
  openAt: z.iso.datetime({ offset: true }).optional(),
  id: z.uuid().optional(),
});
/** How far ahead a drawing can be left. */
export const OPEN_LATER_MAX_MS = 5 * 366 * 24 * 60 * 60_000;
export type DrawingUploadFields = z.input<typeof drawingUploadFieldsSchema>;

export type Drawing = {
  id: string;
  senderUserId: string;
  senderName: string | null;
  fromMe: boolean;
  width: number;
  height: number;
  hasPhoto: boolean;
  createdAt: string;
  /** When it was last sent (later than createdAt if it was sent again). */
  sentAt: string;
  /** The one who received it put a heart on it. */
  loved: boolean;
  /** Only while it's waiting, and only for the one who made it: when your partner gets it. */
  opensAt: string | null;
};

export const loveSchema = z.object({ loved: z.boolean() });
export type LoveInput = z.infer<typeof loveSchema>;

export const drawingsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  /** Cursor: id of the last item of the previous page (from `nextCursor`). */
  before: z.uuid().optional(),
});
export type DrawingsPage = { items: Drawing[]; nextCursor: string | null };

// ---------- Taps ----------

export const tapSchema = z.object({
  pattern: z.enum(TAP_PATTERN_IDS),
});
export type TapInput = z.infer<typeof tapSchema>;

// ---------- Photos (board and chat) ----------

/** The app sends resized JPEGs well under this; the server re-encodes them (and drops GPS data). */
export const MAX_PHOTO_BYTES = 6 * 1024 * 1024;

// ---------- Things to do together ----------

export const TODO_MAX = 120;
const todoTitle = z.union([sealedText(TODO_MAX), z.string().trim().min(1, 'Write something first').max(TODO_MAX)]);
/** The phone makes the id: a locked title is bound to it. */
export const todoCreateSchema = z.object({ title: todoTitle, id: z.uuid().optional() });
export const todoUpdateSchema = z.object({ title: todoTitle.optional(), done: z.boolean().optional() });
export type TodoUpdate = z.infer<typeof todoUpdateSchema>;

export type Todo = { id: string; title: string; createdAt: string; doneAt: string | null };

// ---------- Board of special dates ----------

export const MOMENT_TITLE_MAX = 60;
/** Locked, it holds the title, date and color together ({@link MomentSecret}), and the date next to it is only a filler. */
const momentTitle = z.union([sealedText(MOMENT_TITLE_MAX + 100), z.string().trim().min(1, 'Give it a title').max(MOMENT_TITLE_MAX)]);
export type MomentSecret = { title: string; date: string; color: string | null };
export const FILLER_DATE = '2000-01-01';
const cardColor = z.string().regex(/^#[0-9A-F]{6}$/);
export const momentFieldsSchema = z.object({ title: momentTitle, date: isoDateSchema, color: cardColor.optional(), id: z.uuid().optional() });
const boardCoord = z.number().finite().min(-1_000_000).max(1_000_000);
export const momentUpdateSchema = z.object({
  title: momentTitle.optional(),
  date: isoDateSchema.optional(),
  color: cardColor.optional(),
  /** Where its center sits on the board. */
  position: z.object({ x: boardCoord, y: boardCoord }).optional(),
});
export type MomentUpdate = z.infer<typeof momentUpdateSchema>;

/** Size of a card on the board, in board units (dp at 100 % zoom). */
export const BOARD_CARD = { width: 156, height: 206 };

export type Moment = {
  id: string;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  /** Photo size in pixels, or null for a card without a photo. */
  photo: { width: number; height: number; /** Changes when the photo is replaced. */ version: string } | null;
  x: number;
  y: number;
  /** Degrees. */
  tilt: number;
  /** Background without a photo. Null: never picked. */
  color: string | null;
  /** When it was last put down on the board: the newest lies on top. */
  placedAt: string;
  createdAt: string;
};

// ---------- Chat ----------

export const MESSAGE_MAX = 2000;
/** The phone makes the id, so sending again after a lost answer never posts twice. */
export const messageCreateSchema = z.object({
  id: z.uuid(),
  text: z.union([sealedText(MESSAGE_MAX), z.string().trim().min(1).max(MESSAGE_MAX)]),
  replyTo: z.uuid().nullish(),
});

export const messageEditSchema = messageCreateSchema.pick({ text: true });

/** 'heart' is a plain heart, the others are status characters. */
export const REACTIONS = ['heart', 'overjoyed', 'missing', 'sad', 'upset'] as const;
export type Reaction = (typeof REACTIONS)[number];
export const reactionSchema = z.object({ reaction: z.union([z.enum(REACTIONS), sealedText(16)]).nullable() });
export const savedSchema = z.object({ saved: z.boolean() });
export const savedMessagesQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(100).default(40), before: z.uuid().optional() });
export const messagesQuerySchema = z.object({
  /** Sent while the chat is on screen, so your partner can see you're there. */
  here: z.literal('1').optional(),
  /** The newest messages go right onto the screen: seen. */
  read: z.literal('1').optional(),
  limit: z.coerce.number().int().min(1).max(100).default(40),
  before: z.uuid().optional(),
});

export const MAX_VOICE_MS = 5 * 60_000;
/** Shorter than this was a slip of the finger. */
export const MIN_VOICE_MS = 500;
export const MAX_VOICE_BYTES = 4 * 1024 * 1024;
/** How many dots a voice message has. */
export const VOICE_DOTS = 36;
export const voiceSchema = z.object({
  ms: z.coerce.number().int().min(MIN_VOICE_MS).max(MAX_VOICE_MS + 5000),
  wave: z.array(z.number().int().min(0).max(100)).length(VOICE_DOTS),
});
/** A locked recording: its dots are in the locked text. */
export const sealedVoiceSchema = voiceSchema.pick({ ms: true }).extend({ text: sealedText(400) });
/** A locked picture comes with its small version in front of it, because the server can't make one. Its size in pixels too. */
export const sealedPhotoSchema = z.object({
  width: z.coerce.number().int().min(1).max(8192),
  height: z.coerce.number().int().min(1).max(8192),
  thumb: z.coerce.number().int().min(34).max(400_000),
});
/** `wave`: loudness along the way, 0 to 100. `played`: the one it was sent to listened. */
export type Voice = { ms: number; wave: number[]; played: boolean; /** The dots, locked. */ sealed?: string };

export type Message = {
  id: string;
  fromMe: boolean;
  text: string | null;
  photo: { width: number; height: number } | null;
  voice: Voice | null;
  createdAt: string;
  /** The text was changed after it was sent. */
  edited: boolean;
  /** The message this one answers, shortened. */
  replyTo: { id: string; fromMe: boolean; text: string | null; voice?: boolean } | null;
  reactions: { mine: Reaction | null; theirs: Reaction | null };
  /** You kept it in your saved messages. */
  saved: boolean;
};
/** Your saved messages, the last one saved first. */
export type SavedMessagesPage = { items: Message[]; nextCursor: string | null };
export type MessagesPage = {
  /** Newest first. */
  items: Message[];
  nextCursor: string | null;
  /** When the partner last had the chat open, for "Seen". */
  partnerReadAt: string | null;
  /** The newest of your messages that reached your partner's phone was sent then. */
  partnerDeliveredAt: string | null;
  /** Your partner has the chat open right now. */
  partnerHere: boolean;
};

// ---------- Question of the day ----------

export const ANSWER_MAX = 500;
/** `day`: today's date on the phone that asks. */
export const questionQuerySchema = z.object({ day: isoDateSchema });
export const answerSchema = z.object({ day: isoDateSchema, answer: z.union([sealedText(ANSWER_MAX), z.string().trim().min(1, 'Write something first').max(ANSWER_MAX)]) });

export type DailyQuestion = {
  day: string;
  question: string;
  mine: string | null;
  /** Your partner's answer, once you have answered too. */
  theirs: string | null;
  partnerAnswered: boolean;
  /** One of you kept this one as a favorite. */
  saved: boolean;
};
export type PastQuestion = { day: string; question: string; mine: string; theirs: string; saved: boolean };
export const pastQuestionsQuerySchema = z.object({
  before: isoDateSchema.optional(),
  saved: z.literal('1').optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export const saveAnswersSchema = z.object({ saved: z.boolean() });
export type PastQuestionsPage = {
  /** Days you both answered, newest first. */
  items: PastQuestion[];
  /** Pass as `before` for older ones. */
  nextBefore: string | null;
  total: number;
  savedTotal: number;
};

// ---------- Live check (polled while the app is open) ----------

export type Live = LatestTap & { unread: number; partnerStatus: Status | null; jar: Jar; /** Changes whenever there's something new about the key. */ keys: string };

// ---------- Love jar ----------

export const JAR_SIZE = 100;
/** `opened`: how many you two opened so far. */
export type Jar = { hearts: number; opened: number };
export type JarMemory = { kind: 'moment' | 'drawing'; id: string };
export type OpenedJar = Jar & { memory: JarMemory | null };
/** How long you both have to hold it before it pops. */
export const JAR_SHAKE_MS = 3000;
/** From the phone: you're holding it (or not anymore), nothing for "still here". */
export const jarReadySchema = z.object({ ready: z.boolean().optional() });
/** `state`: is your partner looking at the jar too, are they holding it, is it shaking. `pop`: it's open. */
export type JarEvent = { type: 'state'; here: boolean; ready: boolean; shaking: boolean } | ({ type: 'pop' } & OpenedJar);

// ---------- Chat, live ----------

/**
 * From the phone with the chat open, nothing for "still here". `looking`: the newest message is on screen (not scrolled up).
 * `read`: saw everything so far.
 */
export const chatLineSchema = z.object({ typing: z.boolean().optional(), recording: z.boolean().optional(), looking: z.boolean().optional(), read: z.literal(true).optional() });
/**
 * `message`: a new one from your partner, complete. `marks`: how far your messages got. `here`: whether your partner has the
 * chat open, and whether they're looking at the newest message. `changed`: anything else (reaction, edit, delete), fetch again.
 */
export type ChatEvent =
  /** `recording`: not typing but talking, a voice message. */
  | { type: 'typing'; typing: boolean; recording?: boolean }
  | { type: 'message'; message: Message }
  | { type: 'marks'; readAt: string | null; deliveredAt: string | null }
  | { type: 'here'; here: boolean; looking: boolean }
  | { type: 'changed' };

// ---------- Touch ----------

/** Height of a phone screen in widths, about: makes up-down and sideways count the same on both phones. */
export const KISS_ASPECT = 2;
/** Once your fingers touch, they stay together until they're this far apart. */
export const KISS_APART = 0.3;
/**
 * `s`: how much of it lies on the screen, on phones that measure it: half its width, half its length (in screen widths)
 * and the direction it lies in, if the phone knows. `id` stays the same until it lifts.
 */
const oneFingerSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  id: z.number().int().min(0).max(100).optional(),
  s: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(-7).max(7).nullable()]).optional(),
});
export const MAX_FINGERS = 5;
/** The first finger, with the others next to it: apps from before that only know the first. */
const fingerSchema = oneFingerSchema.extend({ more: z.array(oneFingerSchema).max(MAX_FINGERS - 1).optional() });
/**
 * A piece of a line: `n` is which line, `a` the sender's screen height in widths, `p` its next points as x, y, t.
 * x and y count from the middle of the screen, 10000 to its width; t is in ms since the line began.
 */
const inkSchema = z.object({
  n: z.number().int().min(0),
  a: z.number().min(0.2).max(5),
  p: z.array(z.number().int().min(-100_000).max(100_000_000)).max(240),
  end: z.boolean().optional(),
});
export type Ink = z.infer<typeof inkSchema>;
/** From the phone: where the fingers are (0 to 1 across the screen), null when it lifts, nothing for "still here". `draw`: from now on this finger draws, or not anymore. `keep`: whether drawn lines stay, for both phones. */
export const touchSchema = z.object({ at: fingerSchema.nullable().optional(), draw: z.boolean().optional(), keep: z.boolean().optional(), ink: inkSchema.optional(), locked: z.object({ n: z.number().int().min(0), end: z.boolean().optional(), text: z.string().max(8000).regex(/^e1:[A-Za-z0-9+/]+={0,2}$/) }).optional() });
export type OneFinger = z.infer<typeof oneFingerSchema>;
export type Finger = z.infer<typeof fingerSchema>;
/** The two fingers closest to each other, one of each of you, and how far apart they are in screen widths. */
export function closestFingers(a: Finger, b: Finger): { far: number; a: OneFinger; b: OneFinger } {
  let best = { far: Infinity, a: a as OneFinger, b: b as OneFinger };
  for (const p of [a, ...(a.more ?? [])])
    for (const q of [b, ...(b.more ?? [])]) {
      const far = Math.hypot(p.x - q.x, (p.y - q.y) * KISS_ASPECT);
      if (far < best.far) best = { far, a: p, b: q };
    }
  return best;
}
/** `mode`: whether your partner's finger draws. An `ink` with `again` is a whole line from before you came (back), `mine` if you drew it yourself. */
export type TouchEvent = { type: 'partner'; here: boolean } | { type: 'touch'; at: Finger | null } | { type: 'mode'; draw: boolean } | { type: 'keep'; keep: boolean } | { type: 'ink'; ink: Ink; again?: true; mine?: boolean } | { type: 'locked'; n: number; text: string; again?: true; mine?: boolean } | { type: 'kiss' };

// ---------- Encryption keys ----------

/** Everything about keys travels as hex. The server only ever gets public halves and locked boxes. */
const hex = (bytes: number) => z.string().regex(new RegExp(`^[0-9a-f]{${bytes * 2}}$`));
const lockedHex = z.string().regex(/^([0-9a-f]{2})+$/).max(40_000);
export const phoneKeySchema = z.object({ open: hex(32) });
export const askKeySchema = z.object({ promise: hex(32) });
export const helloSchema = z.object({ open: hex(32), random: hex(32) });
export type HelloHex = z.infer<typeof helloSchema>;
const keyBoxSchema = z.object({ to: hex(32), from: hex(32), box: lockedHex });
export type KeyBox = z.infer<typeof keyBoxSchema>;
/** `base`: the version it was made from, so two phones can't both make the next one. */
export const keysCreateSchema = z.object({
  base: z.number().int().min(0),
  boxes: z.array(keyBoxSchema).min(1).max(3),
  roster: lockedHex,
  intro: lockedHex.nullable(),
});
export type KeysCreate = z.infer<typeof keysCreateSchema>;
export type KeyHandover = { mine: boolean; promise: string; answer: HelloHex | null; shown: HelloHex | null };
export type KeysInfo = {
  version: number;
  mine: string | null;
  partner: string | null;
  /** Only locked content is accepted. */
  sealed: boolean;
  /** There's something from before encryption that everyone with the server could read. */
  readable: boolean;
  boxes: KeyBox[];
  roster: string | null;
  intro: string | null;
  handover: KeyHandover | null;
};

// ---------- Encrypting what was there before ----------

const sealedString = sealedText(MESSAGE_MAX);
const moveReactionsSchema = z.array(z.object({ by: z.uuid(), reaction: sealedText(16) })).max(2);
/** Next to the locked file. `reactions` as JSON, because it's a form. */
export const movedFieldsSchema = z.object({
  text: sealedString.optional(),
  reactions: z
    .string()
    .max(2000)
    .default('[]')
    .transform((text, ctx) => {
      try {
        return JSON.parse(text) as unknown;
      } catch {
        ctx.addIssue('not JSON');
        return z.NEVER;
      }
    })
    .pipe(moveReactionsSchema),
});
export const moveTextSchema = z.object({ kind: z.enum(['todo', 'answer', 'countdown']), item: z.string().max(80), text: sealedString });
export const moveCheckedSchema = z.object({
  kind: z.enum(['message', 'drawing', 'moment', 'todo', 'answer', 'countdown']),
  item: z.string().max(80),
  same: z.boolean(),
});
export type MoveKind = z.infer<typeof moveCheckedSchema>['kind'];
/** Something that's still readable on the server. */
export type MoveItem = {
  kind: MoveKind;
  item: string;
  by?: string | null;
  text?: string | null;
  wave?: number[] | null;
  voice?: boolean;
  file?: boolean;
  width?: number | null;
  height?: number | null;
  date?: string;
  color?: string | null;
  reactions?: { by: string; reaction: string }[] | null;
};
export type MoveNext = { items: MoveItem[]; left: number };
/** Rows as they're stored: before, and now (null when it was deleted meanwhile). */
export type MoveOriginals = { items: { kind: MoveKind; item: string; was: Record<string, unknown>; now: Record<string, unknown> | null }[]; left: number; leftForPartner: number };

// ---------- Push payloads ----------

/** Notification channel for chat messages (created by the app). */
export const CHAT_CHANNEL_ID = 'chat_v1';
/** `receipt`: the phone sends this code back (POST /arrived/:code) as soon as the push reaches it. */
export type ChatPushData = { type: 'chat'; messageId: string; receipt?: string };
/** Silent, next to a chat notification: asks the phone to report that messages arrived. */
/** `voiceId`: it was a voice message, so the phone can fetch it right away. */
export type ArrivedPushData = { type: 'arrived'; voiceId?: string };
export type MomentPushData = { type: 'moment'; momentId: string };

export type DrawingPushData = { type: 'drawing'; drawingId: string };
/** An open-when drawing just opened. */
export type OpenedPushData = { type: 'opened'; drawingId: string };
export type QuestionPushData = { type: 'question' };
export type KissPushData = { type: 'kiss' };
/** Your partner wants to open the full love jar with you. */
export type JarPushData = { type: 'jar' };
export type LovePushData = { type: 'love'; drawingId: string };
export type TapPushData = { type: 'tap'; pattern: string; tapId: string };

export type LatestTap = { tap: { id: string; createdAt: string; senderName: string | null } | null };

// ---------- Errors ----------

export type ApiError = { error: string; details?: unknown };
