import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { createApp } from '../src/app';
import { createDb, type Sql } from '../src/db';
import { loadEnv } from '../src/env';
import type { Mail, Mailer } from '../src/mail';
import { MemoryPusher } from '../src/push';
import { RateLimiter } from '../src/rateLimit';
import { LocalStorage } from '../src/storage/local';

export const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://lockheart:lockheart@localhost:5433/lockheart_test';

export class CaptureMailer implements Mailer {
  sent: Mail[] = [];
  async send(mail: Mail) {
    this.sent.push(mail);
  }
  lastCodeFor(email: string): string | null {
    const m = [...this.sent].reverse().find((x) => x.to === email);
    return m ? (/\b(\d{6})\b/.exec(m.text)?.[1] ?? null) : null;
  }
}

export type TestCtx = Awaited<ReturnType<typeof makeTestApp>>;

export async function makeTestApp(opts: { rateLimit?: boolean } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'lockheart-test-'));
  const env = loadEnv({ ...process.env, NODE_ENV: 'test', DATABASE_URL: TEST_DB_URL, STORAGE_LOCAL_DIR: dir });
  const sql: Sql = createDb(TEST_DB_URL);
  const mailer = new CaptureMailer();
  const pusher = new MemoryPusher();
  const storage = new LocalStorage(dir);
  const app = createApp({ env, sql, storage, mailer, pusher, limiter: new RateLimiter(opts.rateLimit ?? false) });

  async function req(method: string, path: string, init: { token?: string; json?: unknown; body?: BodyInit } = {}) {
    const headers: Record<string, string> = {};
    if (init.token) headers.authorization = `Bearer ${init.token}`;
    let body = init.body;
    if (init.json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(init.json);
    }
    const res = await app.request(path, { method, headers, body });
    const type = res.headers.get('content-type') ?? '';
    const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data: data as any, headers: res.headers };
  }

  let n = 0;
  const uniqueEmail = () => `user${Date.now()}_${n++}_${Math.random().toString(36).slice(2, 7)}@example.com`;

  async function signup(email = uniqueEmail(), password = 'correct horse battery') {
    const r = await req('POST', '/auth/signup', { json: { email, password } });
    if (r.status !== 201) throw new Error(`signup failed: ${r.status} ${JSON.stringify(r.data)}`);
    return { email, password, token: r.data.token as string, user: r.data.user };
  }

  /** Two signed-up users who are paired with each other. */
  async function couple() {
    const a = await signup();
    const b = await signup();
    const created = await req('POST', '/pair/create', { token: a.token });
    const joined = await req('POST', '/pair/join', { token: b.token, json: { code: created.data.code } });
    if (joined.status !== 200) throw new Error(`join failed: ${JSON.stringify(joined.data)}`);
    return { a, b };
  }

  async function upload(token: string, png?: Buffer, extra: Record<string, string> = {}) {
    const img = png ?? (await testPng());
    const form = new FormData();
    form.append('image', new Blob([new Uint8Array(img)], { type: 'image/png' }), 'drawing.png');
    form.append('width', extra.width ?? '1080');
    form.append('height', extra.height ?? '1920');
    form.append('hasPhoto', extra.hasPhoto ?? 'false');
    return req('POST', '/drawings', { token, body: form });
  }

  async function close() {
    await sql.end();
    await rm(dir, { recursive: true, force: true });
  }

  return { app, sql, env, mailer, pusher, storage, dir, req, signup, couple, upload, uniqueEmail, close };
}

export function testPng(width = 1080, height = 1920, color = '#ff6688'): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer();
}
