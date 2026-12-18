/**
 * Exercises the ImageKit driver against a tiny fake of ImageKit's API (upload, signed delivery, delete).
 * This checks request shapes and our own logic only; it does NOT prove compatibility with your
 * self-hosted service (see DECISIONS.md).
 */
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ImageKitStorage } from '../src/storage/imagekit';

const PRIVATE_KEY = 'private_test_key';
const files = new Map<string, { id: string; bytes: Buffer; type: string }>();
const seen: { auth?: string; fields?: Record<string, string> } = {};
let server: Server;
let base = '';

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://x');
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks);

    if (req.method === 'POST' && url.pathname === '/api/v1/files/upload') {
      seen.auth = req.headers.authorization;
      const form = await new Request('http://x', { method: 'POST', headers: { 'content-type': req.headers['content-type']! }, body }).formData();
      const file = form.get('file') as File;
      seen.fields = Object.fromEntries([...form.entries()].filter(([k]) => k !== 'file').map(([k, v]) => [k, String(v)]));
      const filePath = `${form.get('folder')}/${form.get('fileName')}`.replace(/\/+/g, '/');
      const id = `fid_${files.size + 1}`;
      files.set(filePath, { id, bytes: Buffer.from(await file.arrayBuffer()), type: file.type });
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ fileId: id, filePath }));
      return;
    }
    if (req.method === 'DELETE' && url.pathname.startsWith('/v1/files/')) {
      const id = decodeURIComponent(url.pathname.split('/').pop()!);
      for (const [p, f] of files) if (f.id === id) files.delete(p);
      res.writeHead(204).end();
      return;
    }
    if (req.method === 'GET') {
      const path = url.pathname.slice(1);
      const t = url.searchParams.get('ik-t')!;
      const expected = createHmac('sha1', PRIVATE_KEY).update(path + t).digest('hex');
      if (url.searchParams.get('ik-s') !== expected) return void res.writeHead(401).end();
      const f = files.get('/' + path);
      if (!f) return void res.writeHead(404).end();
      res.writeHead(200, { 'content-type': f.type, 'content-length': f.bytes.length }).end(f.bytes);
      return;
    }
    res.writeHead(400).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe('ImageKit storage driver (against a fake API)', () => {
  it('uploads privately with basic auth, reads via signed URL, deletes by fileId', async () => {
    const s = new ImageKitStorage({
      urlEndpoint: base,
      uploadUrl: base,
      apiUrl: base,
      publicKey: 'public_test_key',
      privateKey: PRIVATE_KEY,
      folder: '/lockheart',
    });
    const data = Buffer.from('fake png bytes');
    const key = await s.put('couples/c1/d1.png', data, 'image/png');
    expect(key).toBe('ik:fid_1:/lockheart/couples/c1/d1.png');
    expect(seen.auth).toBe('Basic ' + Buffer.from(`${PRIVATE_KEY}:`).toString('base64'));
    expect(seen.fields).toMatchObject({ fileName: 'd1.png', folder: '/lockheart/couples/c1', isPrivateFile: 'true', useUniqueFileName: 'false' });

    const obj = await s.get(key);
    expect(obj).not.toBeNull();
    const chunks: Buffer[] = [];
    for await (const c of obj!.stream) chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe('fake png bytes');

    await s.delete(key);
    expect(await s.get(key)).toBeNull();
  });
});

describe('storage routing', () => {
  it('reads old local images after switching STORAGE_DRIVER to imagekit', async () => {
    const { mkdtemp, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { createStorage } = await import('../src/storage');
    const { loadEnv } = await import('../src/env');
    const dir = await mkdtemp(join(tmpdir(), 'lockheart-route-'));
    try {
      const localEnv = loadEnv({ STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: dir });
      const oldKey = await createStorage(localEnv).put('couples/c/old.png', Buffer.from('old'), 'image/png');

      const ikEnv = loadEnv({
        STORAGE_DRIVER: 'imagekit',
        STORAGE_LOCAL_DIR: dir,
        IMAGEKIT_URL: base,
        IMAGEKIT_UPLOAD_URL: base,
        IMAGEKIT_API_URL: base,
        IMAGEKIT_PUBLIC_KEY: 'pub',
        IMAGEKIT_PRIVATE_KEY: PRIVATE_KEY,
      });
      const s = createStorage(ikEnv);
      expect(s.driver).toBe('imagekit');
      const newKey = await s.put('couples/c/new.png', Buffer.from('new'), 'image/png');
      expect(newKey.startsWith('ik:')).toBe(true);
      expect(await s.get(oldKey)).not.toBeNull();
      expect(await s.get(newKey)).not.toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
