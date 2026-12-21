import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.string().default('postgres://lockheart:lockheart@localhost:5433/lockheart'),
  /** Set to "true" when running behind a reverse proxy (Caddy) so X-Forwarded-For is trusted for rate limiting. */
  TRUST_PROXY: z
    .string()
    .default('false')
    .transform((v) => v === 'true' || v === '1'),

  STORAGE_DRIVER: z.enum(['local', 'imagekit']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('/data/images'),
  /** URL endpoint images are delivered from (e.g. https://ik.imagekit.io/your_id, or your self-hosted container). */
  IMAGEKIT_URL: z.string().optional(),
  /** Upload API base. ImageKit cloud: https://upload.imagekit.io. Self-hosted: usually the same as IMAGEKIT_URL. */
  IMAGEKIT_UPLOAD_URL: z.string().optional(),
  /** Management API base (used for delete). ImageKit cloud: https://api.imagekit.io. */
  IMAGEKIT_API_URL: z.string().optional(),
  IMAGEKIT_PUBLIC_KEY: z.string().optional(),
  IMAGEKIT_PRIVATE_KEY: z.string().optional(),
  IMAGEKIT_FOLDER: z.string().default('/lockheart'),

  /** Emails with codes go out through Resend. Without a key, adding an email and resetting a password don't work. */
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default('Lockheart <lockheart@urboifox.dev>'),

  /** Where the front page's button goes. Empty, or not a proper https link: it says "Coming soon". A typo here must not stop the server. */
  PLAY_STORE_URL: z.url({ protocol: /^https$/ }).optional().catch(undefined),

  /** Optional Expo access token (only needed if you enable "enhanced push security" in your Expo project). */
  EXPO_ACCESS_TOKEN: z.string().optional(),
  /** When "true", pushes are logged instead of sent (used by tests). */
  PUSH_DISABLED: z
    .string()
    .default('false')
    .transform((v) => v === 'true' || v === '1'),
  /** When "true", rate limits are disabled (tests only). */
  RATE_LIMIT_DISABLED: z
    .string()
    .default('false')
    .transform((v) => v === 'true' || v === '1'),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ''));
  return envSchema.parse(cleaned);
}
