import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { VOICE_DOTS } from '@lockheart/shared';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { makeTestApp, testPng, type TestCtx } from './helpers';

// The app's own code, with Node's AES and a plain object instead of the phone's secure storage.
vi.mock('../../mobile/src/lib/crypt/aes-phone', async () => ({ phoneAes: (await import('./node-aes')).aes }));

let t: TestCtx;
beforeAll(async () => {
  t = await makeTestApp();
});
afterAll(() => t.close());

type Who = { token: string; user: { id: string } };
async function phone(me: Who, partner: Who, coupleId: string) {
  vi.resetModules();
  const disk: Record<string, string> = {};
  const storage = { broken: false };
  vi.doMock('../../mobile/src/lib/kv', () => ({
    readJson: async (k: string) => {
      if (storage.broken) throw new Error('secure storage');
      return disk[k] ? JSON.parse(disk[k]!) : null;
    },
    setJson: async (k: string, v: unknown) => void (v == null ? delete disk[k] : (disk[k] = JSON.stringify(v))),
  }));
  const vault = await import('../../mobile/src/lib/crypt/vault');
  const items = await import('../../mobile/src/lib/crypt/items');
  const { mover } = await import('../../mobile/src/lib/crypt/mover');
  const call = async (method: string, path: string, json?: unknown) => {
    const r = await t.req(method, path, { token: me.token, json });
    if (r.status >= 400) throw new Error(`${method} ${path}: ${r.data.error}`);
    return r.data;
  };
  vault.setKeyServer({
    info: () => call('GET', '/keys'),
    phone: (open) => call('PUT', '/keys/phone', { open }),
    ask: (promise) => call('POST', '/keys/handover', { promise }),
    hello: (hello) => call('PUT', '/keys/handover', hello),
    create: (keys) => call('POST', '/keys', keys),
  });
  await vault.setPair({ coupleId, myId: me.user.id, partnerId: partner.user.id });
  const form = async (path: string, fields: Record<string, string>, file: Uint8Array | null) => {
    const body = new FormData();
    for (const [k, v] of Object.entries(fields)) body.append(k, v);
    if (file) body.append('image', new Blob([new Uint8Array(file)]), 'x');
    const r = await t.req('POST', path, { token: me.token, body });
    if (r.status >= 400) throw new Error(`${path}: ${r.data.error}`);
    return r.data;
  };
  const small = async (p: Uint8Array) => new Uint8Array(await sharp(p).resize(48).webp().toBuffer());
  const both = async (kind: string, id: string, mine: boolean | null, p: Uint8Array) => {
    const a = await vault.lockBytes({ kind: `${kind}-small`, id, mine }, await small(p));
    return { file: Buffer.concat([a, await vault.lockBytes({ kind, id, mine }, p)]), thumb: String(a.length) };
  };
  const download = async (path: string) => {
    const r = await t.req('GET', path, { token: me.token });
    if (r.status >= 400) throw new Error(path);
    return new Uint8Array(r.data);
  };
  const tools = {
    myId: me.user.id,
    lock: vault.lockBytes,
    open: vault.openBytes,
    small,
    base64: (d: Uint8Array) => Buffer.from(d).toString('base64'),
    fromBase64: (s: string) => new Uint8Array(Buffer.from(s, 'base64')),
    download,
    next: () => call('GET', '/move/next'),
    send: (kind: string, item: string, fields: Record<string, string>, file: Uint8Array | null) =>
      form(`/move/${kind}/${item}`, fields, file),
    sendText: (kind: string, item: string, text: string) => call('PUT', '/move/text', { kind, item, text }),
    originals: () => call('GET', '/move/originals'),
    checked: (kind: string, item: string, same: boolean) => call('PUT', '/move/checked', { kind, item, same }),
  };
  return {
    me,
    disk,
    storage,
    vault,
    items,
    call,
    form,
    both,
    download,
    tools,
    mover: (change = {}) => mover({ ...tools, ...change }),
    token: me.token,
  };
}
type Phone = Awaited<ReturnType<typeof phone>>;

async function encrypt(A: Phone, B: Phone) {
  const [ka, kb] = [(await A.vault.coupleKeys())!, (await B.vault.coupleKeys())!];
  await ka.sync();
  await kb.ask();
  await ka.code();
  expect(await kb.code()).toBe(await ka.code());
  await ka.handOver();
  expect(await kb.accept()).toBe('ready');
  await A.call('POST', '/keys/seal');
  for (const [p, k] of [
    [A, ka],
    [B, kb],
  ] as const) {
    await k.mark({ sealed: true });
    await p.vault.reloadVault();
  }
}
async function phones() {
  const { a, b } = await t.couple();
  const { coupleId } = (await t.req('GET', '/me', { token: a.token })).data;
  return { a, b, coupleId, A: await phone(a, b, coupleId), B: await phone(b, a, coupleId) };
}

const WORD = 'zeppelin-marmalade';
const wave = Array.from({ length: VOICE_DOTS }, (_, i) => (i * 7) % 100);
const recording = () =>
  Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypM4A '), Buffer.from(`${WORD}-recorded`), Buffer.alloc(900, 7)]);
const noise = () =>
  sharp(Buffer.from(Array.from({ length: 300 * 200 * 3 }, (_, i) => (i * 7919) % 251)), { raw: { width: 300, height: 200, channels: 3 } })
    .webp({ lossless: true })
    .toBuffer();

/** Everything the server has of this couple: rows, files, and what went out as notifications. */
async function everything(coupleId: string) {
  const rows = [];
  for (const [table, where] of [
    ['messages', t.sql`couple_id = ${coupleId}`],
    ['message_reactions', t.sql`message_id IN (SELECT id FROM messages WHERE couple_id = ${coupleId})`],
    ['drawings', t.sql`couple_id = ${coupleId}`],
    ['moments', t.sql`couple_id = ${coupleId}`],
    ['todos', t.sql`couple_id = ${coupleId}`],
    ['answers', t.sql`couple_id = ${coupleId}`],
    ['couples', t.sql`id = ${coupleId}`],
    ['users', t.sql`couple_id = ${coupleId}`],
  ] as const)
    rows.push(...(await t.sql`SELECT to_jsonb(x) AS row FROM ${t.sql(table)} x WHERE ${where}`));
  const folder = join(t.dir, 'couples', coupleId);
  const names = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  const files = await Promise.all(names.filter((n) => n.isFile()).map((n) => readFile(join(n.parentPath, n.name))));
  return { text: JSON.stringify(rows) + JSON.stringify(t.pusher.sent), files };
}

describe('an encrypted couple', () => {
  it('reads everything on both phones, and the server nothing', async () => {
    const { A, B, coupleId } = await phones();
    for (const p of [A, B]) await p.call('PUT', '/me/push-token', { token: `ExponentPushToken[${randomUUID()}]` });
    await encrypt(A, B);
    const photo = new Uint8Array(await noise());
    const day = new Date().toISOString().slice(0, 10);

    const text = randomUUID();
    await A.call('POST', '/messages', {
      id: text,
      text: await A.vault.lockText({ kind: 'text', id: text, mine: true }, `${WORD} وحشتيني ♡`),
    });
    const answer = randomUUID();
    await B.call('POST', '/messages', {
      id: answer,
      text: await B.vault.lockText({ kind: 'text', id: answer, mine: true }, `${WORD} too`),
      replyTo: text,
    });
    await B.call('PUT', `/messages/${text}/reaction`, {
      reaction: await B.vault.lockText({ kind: 'reaction', id: text, mine: true }, 'missing'),
    });
    const pic = randomUUID();
    const locked = await A.both('photo', pic, true, photo);
    await A.form(
      '/messages/photo',
      {
        id: pic,
        text: await A.vault.lockText({ kind: 'text', id: pic, mine: true }, `${WORD} photo`),
        width: '300',
        height: '200',
        thumb: locked.thumb,
      },
      locked.file,
    );
    const voice = randomUUID();
    await A.form(
      '/messages/voice',
      { id: voice, ms: '2000', text: await A.vault.lockText({ kind: 'wave', id: voice, mine: true }, JSON.stringify(wave)) },
      await A.vault.lockBytes({ kind: 'voice', id: voice, mine: true }, recording()),
    );
    const drawing = randomUUID();
    const inked = await A.both('drawing', drawing, true, photo);
    await A.form('/drawings', { id: drawing, width: '300', height: '200', hasPhoto: 'false', thumb: inked.thumb }, inked.file);
    const todo = randomUUID();
    await A.call('POST', '/todos', { id: todo, title: await A.vault.lockText({ kind: 'todo', id: todo, mine: null }, `${WORD} trip`) });
    const card = randomUUID();
    const pinned = await A.both('card', card, null, photo);
    await A.form(
      '/moments',
      {
        id: card,
        ...(await A.items.lockMoment(card, { title: WORD, date: '2021-08-19', color: '#FFE4EA' })),
        width: '300',
        height: '200',
        thumb: pinned.thumb,
      },
      pinned.file,
    );
    for (const p of [A, B])
      await p.call('PUT', '/question', {
        day,
        answer: await p.vault.lockText({ kind: 'answer', id: day, mine: true }, `${WORD} by ${p.me.user.id}`),
      });
    await A.call('PUT', '/couple/countdown', {
      date: '2030-01-01',
      label: await A.vault.lockText({ kind: 'countdown', id: '', mine: null }, WORD),
    });
    await A.call('PUT', '/me/location', { place: (await A.items.lockPlace({ lat: 30.04442, lng: 31.23571 }, null)).locked, moved: true });
    await B.call('PUT', '/me/location', { place: (await B.items.lockPlace({ lat: 31.20009, lng: 29.91874 }, null)).locked, moved: true });

    // Both phones.
    for (const p of [A, B]) {
      const mine = p === A;
      const { items } = await p.items.openMessages(await p.call('GET', '/messages'));
      const by = Object.fromEntries(items.map((m: { id: string }) => [m.id, m])) as Record<string, any>;
      expect(by[text]).toMatchObject({
        text: `${WORD} وحشتيني ♡`,
        reactions: mine ? { mine: null, theirs: 'missing' } : { mine: 'missing', theirs: null },
      });
      expect(by[answer]).toMatchObject({ text: `${WORD} too`, replyTo: { id: text, text: `${WORD} وحشتيني ♡` } });
      expect(by[pic]).toMatchObject({ text: `${WORD} photo`, photo: { width: 300, height: 200 } });
      expect(by[voice].voice).toEqual({ ms: 2000, wave, played: false });
      expect(by[voice].text).toBeNull();
      expect(Buffer.from(await p.vault.openFileBytes({ kind: 'photo', id: pic }, await p.download(`/messages/${pic}/image`)))).toEqual(
        Buffer.from(photo),
      );
      expect(Buffer.from(await p.vault.openFileBytes({ kind: 'voice', id: voice }, await p.download(`/messages/${voice}/voice`)))).toEqual(
        recording(),
      );
      expect(
        Buffer.from(await p.vault.openFileBytes({ kind: 'drawing', id: drawing }, await p.download(`/drawings/${drawing}/image`))),
      ).toEqual(Buffer.from(photo));
      expect(
        (
          await sharp(
            await p.vault.openFileBytes({ kind: 'drawing-small', id: drawing }, await p.download(`/drawings/${drawing}/thumb`)),
          ).metadata()
        ).width,
      ).toBe(48);
      expect(await p.items.openTodo((await p.call('GET', '/todos')).items[0])).toMatchObject({ title: `${WORD} trip` });
      expect(await p.items.openMoment((await p.call('GET', '/moments')).items[0])).toMatchObject({
        title: WORD,
        date: '2021-08-19',
        color: '#FFE4EA',
      });
      const q = await p.items.openQuestion(await p.call('GET', `/question?day=${day}`));
      expect([q.mine, q.theirs]).toEqual([`${WORD} by ${p.me.user.id}`, `${WORD} by ${(mine ? B : A).me.user.id}`]);
      // Cairo to Alexandria.
      expect(await p.items.openCouple(await p.call('GET', '/couple'))).toMatchObject({ distanceKm: 181, countdown: { label: WORD } });
    }

    // The server.
    const { text: all, files } = await everything(coupleId);
    expect(files).toHaveLength(7);
    expect(all).not.toContain(WORD);
    expect(all).not.toContain(Buffer.from(WORD).toString('base64').slice(0, 20));
    expect(all).not.toMatch(/30\.04|31\.2|2021-08-19|missing|وحشتيني/);
    for (const file of files) {
      expect(file[0]).toBe(1);
      expect(file.includes(Buffer.from('RIFF')) || file.includes(Buffer.from('ftyp')) || file.includes(Buffer.from(WORD))).toBe(false);
      expect(file.includes(Buffer.from(photo.slice(40, 80)))).toBe(false);
    }
    expect(t.pusher.sent.map((p: { body?: string }) => p.body)).toContain('Sent you a message');
  });

  it('refuses anything readable, from any door', async () => {
    const { A, B } = await phones();
    await encrypt(A, B);
    const png = await testPng(40, 40);
    const tries: Promise<unknown>[] = [
      A.call('POST', '/messages', { id: randomUUID(), text: 'hi' }),
      A.form('/messages/photo', { id: randomUUID() }, png),
      A.form('/messages/voice', { id: randomUUID(), ms: '2000', wave: JSON.stringify(wave) }, recording()),
      A.form('/drawings', { width: '40', height: '40', hasPhoto: 'false' }, png),
      A.form('/moments', { title: 'hi', date: '2021-08-19' }, null),
      A.call('POST', '/todos', { title: 'hi' }),
      A.call('PUT', '/question', { day: new Date().toISOString().slice(0, 10), answer: 'hi' }),
      A.call('PUT', '/couple/countdown', { date: '2030-01-01', label: 'hi' }),
      A.call('PUT', '/me/location', { lat: 1, lng: 1 }),
    ];
    for (const r of await Promise.allSettled(tries)) expect(String((r as PromiseRejectedResult).reason)).toContain('must_be_sealed');
  });

  it('notices when the server mixes things up', async () => {
    const { A, B } = await phones();
    await encrypt(A, B);
    const [one, two] = [randomUUID(), randomUUID()];
    const locked = await A.vault.lockText({ kind: 'text', id: one, mine: true }, 'yes');
    const asB = (id: string, mine: boolean, text = locked) => B.vault.openText({ kind: 'text', id, mine }, text);
    expect(await asB(one, false)).toBe('yes');
    expect(await asB(two, false)).toBe(B.vault.UNREADABLE);
    expect(await asB(one, true)).toBe(B.vault.UNREADABLE);
    expect(await asB(one, false, `${locked.slice(0, -8)}AAAAAAA=`)).toBe(B.vault.UNREADABLE);
    // Once nothing readable is left, something readable isn't from your partner.
    expect(await asB(one, false, 'made up')).toBe('made up');
    await (await B.vault.coupleKeys())!.mark({ strict: true });
    await B.vault.reloadVault();
    expect(await asB(one, false, 'made up')).toBe(B.vault.UNREADABLE);
  });
});

describe('moving the old chat', () => {
  async function old() {
    const p = await phones();
    const { A, B } = p;
    const photo = await noise();
    const text = randomUUID();
    await A.call('POST', '/messages', { id: text, text: `${WORD} old` });
    await B.call('PUT', `/messages/${text}/reaction`, { reaction: 'heart' });
    const pic = randomUUID();
    await B.form('/messages/photo', { id: pic, text: `${WORD} caption` }, photo);
    const voice = randomUUID();
    await B.form('/messages/voice', { id: voice, ms: '2000', wave: JSON.stringify(wave) }, recording());
    for (let i = 0; i < 25; i++) await A.call('POST', '/messages', { id: randomUUID(), text: `${WORD} ${i}` });
    const png = await testPng(300, 600);
    const drawing = (await A.form('/drawings', { width: '300', height: '600', hasPhoto: 'false' }, png)).id as string;
    await B.form('/moments', { title: WORD, date: '2021-08-19', color: '#FFE4EA' }, photo);
    await A.form('/moments', { title: `${WORD} 2`, date: '2022-08-19' }, null);
    await A.call('POST', '/todos', { title: `${WORD} todo` });
    const day = new Date().toISOString().slice(0, 10);
    for (const q of [A, B]) await q.call('PUT', '/question', { day, answer: WORD });
    await A.call('PUT', '/couple/countdown', { date: '2030-01-01', label: WORD });
    await encrypt(A, B);
    return { ...p, text, pic, voice, drawing, png };
  }
  const view = async (p: Phone) => ({
    messages: (await p.items.openMessages(await p.call('GET', '/messages?limit=100'))).items,
    moments: (await Promise.all((await p.call('GET', '/moments')).items.map(p.items.openMoment)))
      .map((m: any) => ({ ...m, photo: !!m.photo }))
      .sort((a: any, b: any) => a.id.localeCompare(b.id)),
    todos: await Promise.all((await p.call('GET', '/todos')).items.map(p.items.openTodo)),
    question: await p.items.openQuestion(await p.call('GET', `/question?day=${new Date().toISOString().slice(0, 10)}`)),
    couple: (await p.items.openCouple(await p.call('GET', '/couple'))).countdown,
  });
  const never = () => false;
  const quiet = () => {};

  it('can be interrupted anywhere, and ends with everything the same and nothing readable', async () => {
    const { A, B, coupleId, drawing, png, text, voice } = await old();
    const before = [await view(A), await view(B)];
    // The connection drops again and again, right after something went through or just before.
    let n = 0;
    const flaky =
      <T extends unknown[]>(fn: (...a: T) => Promise<unknown>) =>
      async (...args: T) => {
        n++;
        if (n % 5 === 0) throw new Error('network');
        const r = await fn(...args);
        if (n % 7 === 0) throw new Error('network');
        return r;
      };
    const m = A.mover({ send: flaky(A.tools.send), sendText: flaky(A.tools.sendText) });
    let left = Infinity;
    for (let i = 0; i < 60 && left; i++) left = await m.moveAll(quiet, never).catch(() => Infinity);
    expect(left).toBe(0);
    expect([await view(A), await view(B)]).toEqual(before);

    const { text: all } = await everything(coupleId);
    expect(all).not.toContain(WORD);
    const [kept] = await t.sql`SELECT count(*)::int AS n FROM originals WHERE couple_id = ${coupleId}`;
    expect(kept!.n).toBe(35);

    expect(await A.mover().checkAll(quiet, never)).toMatchObject({ left: 0, leftForPartner: 35 });
    expect(await B.mover().checkAll(quiet, never)).toEqual({ left: 0, leftForPartner: 0, wrong: 0 });
    expect(
      Buffer.from(await B.vault.openFileBytes({ kind: 'drawing', id: drawing }, await B.download(`/drawings/${drawing}/image`))),
    ).toEqual(png);
    // The old files are still there as they were.
    expect(Buffer.from(await A.download(`/move/file/drawing/${drawing}`))).toEqual(png);
    expect(Buffer.from(await A.download(`/move/file/message/${voice}`))).toEqual(recording());
    expect((await A.call('GET', '/keys')).readable).toBe(false);

    // Deleting something deletes what was kept of it too.
    await A.call('DELETE', `/messages/${text}`);
    await A.call('DELETE', `/drawings/${drawing}`);
    expect((await t.sql`SELECT 1 FROM originals WHERE item IN (${text}, ${drawing})`).length).toBe(0);
    await expect(A.download(`/move/file/drawing/${drawing}`)).rejects.toThrow();
  });

  it('puts the original back when the other phone finds a difference', async () => {
    const { A, B, text, pic } = await old();
    const before = await view(B);
    let broken = 0;
    const m = A.mover({
      // One phone that locks nonsense for a text and a photo.
      lock: async (item: { kind: string; id: string; mine?: boolean | null }, data: Uint8Array) => {
        if ((item.kind === 'text' && item.id === text) || (item.kind === 'photo' && item.id === pic)) {
          broken++;
          return A.vault.lockBytes(item, new Uint8Array([...data, 33]));
        }
        return A.vault.lockBytes(item, data);
      },
    });
    await m.moveAll(quiet, never);
    expect(broken).toBe(2);
    expect(await view(B)).not.toEqual(before);
    expect(await B.mover().checkAll(quiet, never)).toMatchObject({ wrong: 2, left: 0 });
    expect(await view(B)).toEqual(before);
    expect((await A.call('GET', '/move/next')).left).toBe(2);
    // And they move fine the next time.
    await A.mover().moveAll(quiet, never);
    expect(await B.mover().checkAll(quiet, never)).toMatchObject({ wrong: 0, left: 0 });
    expect(await view(A)).toMatchObject({ todos: (await view(B)).todos });
    expect(await view(B)).toEqual(before);
  });

  it('keeps an edit made before the other phone looked', async () => {
    const { A, B, text } = await old();
    await A.mover().moveAll(quiet, never);
    await A.call('PUT', `/messages/${text}`, { text: await A.vault.lockText({ kind: 'text', id: text, mine: true }, 'new words') });
    expect(await B.mover().checkAll(quiet, never)).toMatchObject({ wrong: 0 });
    expect((await view(B)).messages.find((m: any) => m.id === text)).toMatchObject({ text: 'new words', edited: true });
  });

  it('never takes a storage that fails for one without a key', async () => {
    const { A, B } = await phones();
    await encrypt(A, B);
    const before = { ...A.disk };
    const text = await B.vault.lockText({ kind: 'text', id: 'x', mine: true }, 'hello');
    // The app starts again while the storage doesn't answer.
    vi.resetModules();
    vi.doMock('../../mobile/src/lib/kv', () => ({
      readJson: async (k: string) => {
        if (A.storage.broken) throw new Error('secure storage');
        return A.disk[k] ? JSON.parse(A.disk[k]!) : null;
      },
      setJson: async (k: string, v: unknown) => void (A.disk[k] = JSON.stringify(v)),
    }));
    A.storage.broken = true;
    const vault = await import('../../mobile/src/lib/crypt/vault');
    vault.setKeyServer({} as never);
    await expect(vault.lockText({ kind: 'text', id: 'y', mine: true }, 'secret')).rejects.toThrow('secure storage');
    await expect(vault.setPair({ coupleId: 'a', myId: 'b', partnerId: 'c' })).rejects.toThrow('secure storage');
    expect(A.disk).toEqual(before);
    A.storage.broken = false;
    expect(await vault.openText({ kind: 'text', id: 'x', mine: false }, text)).toBe('hello');
  });
});
