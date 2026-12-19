import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findMagic } from '../../mobile/src/lib/magic';
import { makeTestApp, type TestCtx } from './helpers';

let t: TestCtx;
beforeAll(async () => {
  t = await makeTestApp();
});
afterAll(() => t.close());

describe('love jar', () => {
  it('fills with messages and taps, opens once when full, and keeps what did not fit', async () => {
    const { a, b } = await t.couple();
    const hearts = async () => (await t.req('GET', '/jar', { token: a.token })).data.hearts;
    expect(await hearts()).toBe(0);
    await t.req('POST', '/messages', { token: a.token, json: { id: randomUUID(), text: 'hi' } });
    await t.req('POST', '/taps', { token: b.token, json: { pattern: 'heartbeat' } });
    const drawing = (await t.upload(a.token)).data;
    expect(await hearts()).toBe(3);
    expect((await t.req('POST', '/jar/open', { token: a.token })).status).toBe(409);

    const [row] = await t.sql`SELECT couple_id FROM users WHERE id = ${a.user.id}`;
    await t.sql`INSERT INTO taps (couple_id, sender_user_id, pattern) SELECT ${row!.couple_id}, ${a.user.id}, 'heartbeat' FROM generate_series(1, 101)`;
    expect(await hearts()).toBe(100);
    const to = `ExponentPushToken[${randomUUID()}]`;
    await t.req('PUT', '/me/push-token', { token: b.token, json: { token: to } });
    const both = await Promise.all([a, b].map((u) => t.req('POST', '/jar/open', { token: u.token })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(both.find((r) => r.status === 200)!.data).toEqual({ hearts: 4, opened: 1, memory: { kind: 'drawing', id: drawing.id } });
    expect((await t.req('GET', '/jar', { token: b.token })).data).toEqual({ hearts: 4, opened: 1 });
  });
});

describe('magic words', () => {
  it.each([
    ['love', 'بحبك'],
    ['love', 'بحبككككك اوي'],
    ['love', 'وبحبك كمان'],
    ['love', 'I LOVE YOU!!'],
    ['love', 'love youuuu'],
    ['love', 'بموت فيكي'],
    ['love', 'لاف يو'],
    ['love', 'لاف يوووو يا قلبي'],
    ['miss', 'مفتقدك'],
    ['miss', 'مفتقداك اوي'],
    ['miss', 'وحشتيني'],
    ['miss', 'وحشتييييني جدا'],
    ['miss', 'I miss you so much'],
    ['miss', 'وَحَشتني'],
    ['night', 'تصبحي علي خير يا قلبي'],
    ['night', 'تصبح على خير'],
    ['night', 'goooood night'],
    ['night', 'gn ❤️'],
    ['morning', 'صباح الخير يا حبيبي'],
    ['morning', 'Good morning'],
    ['kiss', 'بوسة'],
    ['kiss', 'بوسه كبيرة'],
    ['kiss', 'أمواااااه'],
    ['kiss', '😘'],
    ['hug', 'حضن'],
    ['hug', 'need a hug'],
    ['laugh', 'هههههه'],
    ['laugh', 'ههه'],
    ['laugh', 'hahahaha'],
    ['laugh', '😂'],
    ['sad', 'انا زعلانه'],
    ['sad', "I'm sad"],
    ['party', 'الف مبروك'],
    ['party', 'Happy Birthday my love'],
  ])('%s: %s', (magic, text) => expect(findMagic(text)).toBe(magic));
  it.each(['اللهههه', 'ok', 'design', 'family', 'huge', 'haha', 'هو هنا', 'Saad called', '', 'sadly', 'واحد'])('nothing: %s', (text) =>
    expect(findMagic(text)).toBeNull(),
  );
});
