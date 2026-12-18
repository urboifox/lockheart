/**
 * ImageKit storage driver — UNTESTED (see DECISIONS.md).
 *
 * Written against ImageKit's standard public API:
 *  - Upload:  POST {uploadUrl}/api/v1/files/upload   (multipart, HTTP Basic auth: private key as username, empty password)
 *  - Delete:  DELETE {apiUrl}/v1/files/{fileId}       (same auth)
 *  - Read:    GET {urlEndpoint}/{filePath}?ik-t={expires}&ik-s={signature}
 *             signature = HMAC-SHA1(privateKey, "{filePath without leading slash}{expires}") as hex
 *
 * Files are uploaded as private files and never handed to clients: the API server fetches them
 * with a short-lived signed URL and streams them through its own authenticated endpoint.
 *
 * Stored key format: "ik:{fileId}:{filePath}" so delete (needs fileId) and get (needs path) both work.
 */
import { createHmac } from 'node:crypto';
import { Readable } from 'node:stream';
import type { Storage, StoredObject } from './types';

export type ImageKitConfig = {
  urlEndpoint: string;
  uploadUrl: string;
  apiUrl: string;
  publicKey: string;
  privateKey: string;
  folder: string;
};

const trimSlash = (s: string) => s.replace(/\/+$/, '');

export class ImageKitStorage implements Storage {
  readonly driver = 'imagekit';
  private readonly cfg: ImageKitConfig;

  constructor(cfg: ImageKitConfig) {
    this.cfg = {
      ...cfg,
      urlEndpoint: trimSlash(cfg.urlEndpoint),
      uploadUrl: trimSlash(cfg.uploadUrl),
      apiUrl: trimSlash(cfg.apiUrl),
    };
  }

  private get authHeader(): string {
    return 'Basic ' + Buffer.from(`${this.cfg.privateKey}:`).toString('base64');
  }

  static parseKey(stored: string): { fileId: string; filePath: string } {
    const m = /^ik:([^:]+):(.+)$/.exec(stored);
    if (!m) throw new Error(`Not an ImageKit storage key: ${stored}`);
    return { fileId: m[1]!, filePath: m[2]! };
  }

  async put(key: string, data: Buffer, contentType: string): Promise<string> {
    const parts = key.split('/');
    const fileName = parts.pop()!;
    const folder = [trimSlash(this.cfg.folder), ...parts].join('/') || '/';

    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(data)], { type: contentType }), fileName);
    form.append('fileName', fileName);
    form.append('folder', folder);
    form.append('useUniqueFileName', 'false');
    form.append('isPrivateFile', 'true');
    form.append('overwriteFile', 'true');

    const res = await fetch(`${this.cfg.uploadUrl}/api/v1/files/upload`, {
      method: 'POST',
      headers: { Authorization: this.authHeader },
      body: form,
    });
    if (!res.ok) {
      throw new Error(`ImageKit upload failed: ${res.status} ${await res.text().catch(() => '')}`);
    }
    const body = (await res.json()) as { fileId?: string; filePath?: string };
    if (!body.fileId || !body.filePath) throw new Error('ImageKit upload: missing fileId/filePath in response');
    return `ik:${body.fileId}:${body.filePath}`;
  }

  /** Signed delivery URL valid for `ttlSeconds`. */
  signedUrl(filePath: string, ttlSeconds = 300): string {
    const path = filePath.replace(/^\/+/, '');
    const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
    const signature = createHmac('sha1', this.cfg.privateKey).update(path + expires).digest('hex');
    return `${this.cfg.urlEndpoint}/${path}?ik-t=${expires}&ik-s=${signature}`;
  }

  async get(stored: string): Promise<StoredObject | null> {
    const { filePath } = ImageKitStorage.parseKey(stored);
    // No transformation params: they would have to be part of the signed string.
    // Node's fetch sends no image Accept header, so ImageKit serves the original format.
    const res = await fetch(this.signedUrl(filePath));
    if (res.status === 404) return null;
    if (!res.ok || !res.body) throw new Error(`ImageKit get failed: ${res.status}`);
    const len = res.headers.get('content-length');
    return {
      stream: Readable.fromWeb(res.body as import('node:stream/web').ReadableStream),
      contentType: res.headers.get('content-type') ?? 'image/png',
      size: len ? Number(len) : undefined,
    };
  }

  async delete(stored: string): Promise<void> {
    const { fileId } = ImageKitStorage.parseKey(stored);
    const res = await fetch(`${this.cfg.apiUrl}/v1/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      headers: { Authorization: this.authHeader },
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`ImageKit delete failed: ${res.status} ${await res.text().catch(() => '')}`);
    }
  }
}
