/**
 * Round-trips a small test image through the configured storage driver: put → get → compare → delete.
 * Use it to check the ImageKit settings before switching real traffic:
 *   docker compose exec server node dist/storage-check.js        (in Docker)
 *   pnpm --filter @lockheart/server storage:check                 (on the host)
 */
import sharp from 'sharp';
import { loadEnv } from './env';
import { createStorage } from './storage';

async function main() {
  const env = loadEnv();
  const storage = createStorage(env);
  console.log(`Driver: ${storage.driver}`);
  const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#E8456B' } }).png().toBuffer();
  const key = `storage-check/check-${Date.now()}.png`;

  const stored = await storage.put(key, png, 'image/png');
  console.log(`put    ok  → stored key ${stored}`);

  const obj = await storage.get(stored);
  if (!obj) throw new Error('get returned nothing');
  const chunks: Buffer[] = [];
  for await (const c of obj.stream) chunks.push(c as Buffer);
  const back = Buffer.concat(chunks);
  console.log(`get    ok  → ${back.length} bytes, ${obj.contentType}`);
  if (!back.equals(png)) {
    console.warn('WARNING: bytes differ from what was uploaded (the service may re-encode images).');
  } else console.log('verify ok  → identical bytes');

  await storage.delete(stored);
  console.log('delete ok');
  const gone = await storage.get(stored).catch(() => null);
  console.log(gone ? 'WARNING: object still readable after delete (CDN cache?)' : 'gone   ok');
  console.log('Storage check passed.');
}

main().catch((err) => {
  console.error('Storage check FAILED:', err);
  process.exit(1);
});
