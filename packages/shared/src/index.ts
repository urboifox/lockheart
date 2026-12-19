import { z } from 'zod';
import { TAP_PATTERN_IDS } from './patterns';

export * from './patterns';

// ---------- Auth ----------

export const PASSWORD_MIN = 8;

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

export const signupSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
  displayName: z.string().trim().max(40).optional().nullable(),
});
export type SignupInput = z.infer<typeof signupSchema>;

export const loginSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

/** Deleting your account asks for your password again. */
export const deleteAccountSchema = z.object({ password: z.string().min(1).max(200) });
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;

// ---------- Me ----------

export const meSchema = z.object({
  id: z.string(),
  username: z.string(),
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
export type LocationInput = z.infer<typeof locationSchema>;

export const updateMeSchema = z.object({
  displayName: z.string().trim().max(40).nullable(),
});
export type UpdateMeInput = z.infer<typeof updateMeSchema>;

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
export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const countdownSchema = z.object({
  date: isoDateSchema.nullable(),
  label: z.string().trim().max(40).nullable(),
});
export type CountdownInput = z.infer<typeof countdownSchema>;

export const togetherSchema = z.object({ date: isoDateSchema.nullable() });
export type TogetherInput = z.infer<typeof togetherSchema>;

export type Partner = {
  id: string;
  displayName: string | null;
  username: string;
  locationUpdatedAt: string | null;
};

export type CoupleInfo = {
  id: string;
  /** Pair code, only present while waiting for the partner to join. */
  pairCode: string | null;
  partner: Partner | null;
  /** Kilometres, rounded to 1 decimal; null if either location is unknown. */
  distanceKm: number | null;
  countdown: { date: string | null; label: string | null; daysLeft: number | null };
  /** YYYY-MM-DD the two of you got together, or null. */
  togetherSince: string | null;
};

// ---------- Drawings ----------

export const MAX_DRAWING_BYTES = 5 * 1024 * 1024;

export const drawingUploadFieldsSchema = z.object({
  width: z.coerce.number().int().min(1).max(4096),
  height: z.coerce.number().int().min(1).max(8192),
  hasPhoto: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .transform((v) => v === true || v === 'true' || v === '1'),
});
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

// ---------- Push payloads ----------

export type DrawingPushData = { type: 'drawing'; drawingId: string };
export type LovePushData = { type: 'love'; drawingId: string };
export type TapPushData = { type: 'tap'; pattern: string; tapId: string };

export type LatestTap = { tap: { id: string; createdAt: string; senderName: string | null } | null };

// ---------- Errors ----------

export type ApiError = { error: string; details?: unknown };
