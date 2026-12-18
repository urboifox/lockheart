import type { Readable } from 'node:stream';

export type StoredObject = {
  /** Readable stream of the object's bytes. */
  stream: Readable;
  contentType: string;
  size?: number;
};

/**
 * Minimal blob storage used for drawing images.
 * Keys are opaque, slash-separated paths such as `couples/<id>/<drawingId>.png`.
 * Nothing in storage is ever served publicly: the API streams it after checking access.
 */
export interface Storage {
  readonly driver: string;
  /**
   * Store bytes under a suggested key. Returns the key to persist in the database
   * (drivers may encode extra info in it, e.g. ImageKit's fileId).
   */
  put(key: string, data: Buffer, contentType: string): Promise<string>;
  /** Returns null when the object doesn't exist. */
  get(key: string): Promise<StoredObject | null>;
  delete(key: string): Promise<void>;
}
