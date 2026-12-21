import { readdirSync, readFileSync } from 'node:fs';
import { STATUSES } from '@lockheart/shared';
import { Hono } from 'hono';

/** The front page and its files. Next to both src/ and dist/. */
const PUBLIC = new URL('../public/', import.meta.url);
const read = (name: string) => readFileSync(new URL(name, PUBLIC), 'utf8');
const MOODS = STATUSES.map(
  (m) => `<button type="button" data-notice="${m.notice}"><img src="/site/${m.id}.webp" width="192" height="192" alt="" loading="lazy">${m.label}</button>`,
).join('');
// Style and script go inside the page, so a new version never meets an old one kept by the browser.
const LANDING = read('index.html')
  .replace('{{CSS}}', () => read('page.css'))
  .replace('{{JS}}', () => read('page.js'))
  .replace('{{MOODS}}', () => MOODS);
const TYPES: Record<string, string> = { webp: 'image/webp', png: 'image/png', woff2: 'font/woff2' };
const FILES = new Map(
  readdirSync(PUBLIC).flatMap((name) => {
    const type = TYPES[name.split('.').pop()!];
    return type || name === 'lenis.js' ? [[name, { type: type ?? 'text/javascript', body: new Uint8Array(readFileSync(new URL(name, PUBLIC))) }] as const] : [];
  }),
);
const PLAY = '<svg viewBox="0 0 20 22" fill="currentColor" aria-hidden="true"><path d="M2 1.6C2 .4 3.3-.4 4.4.2l14 9.2c1 .6 1 2 0 2.6l-14 9.2C3.3 21.8 2 21 2 19.8z"/></svg>';
const landing = (playUrl?: string) => {
  const url = playUrl?.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  return LANDING.replaceAll('{{PLAY}}', () =>
    url ? `<a class="get" href="${url}">${PLAY}Get it on Google Play</a>` : '<span class="get">Coming soon to Google Play</span>',
  );
};

/**
 * Public pages Google Play asks for: a privacy policy and an account deletion page.
 * Linked from the Play Console as https://<domain>/privacy and https://<domain>/delete-account.
 */
const page = (title: string, body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Lockheart</title>
<style>
  body{font:16px/1.6 system-ui,sans-serif;max-width:680px;margin:0 auto;padding:32px 20px;color:#3A1F2A;background:#FFF7F8}
  h1{color:#E8456B;font-size:28px;margin-bottom:4px} h2{font-size:18px;margin-top:28px} li{margin:4px 0}
  .muted{color:#8C6B77;font-size:14px}
</style></head><body>${body}</body></html>`;

const PRIVACY = page(
  'Privacy policy',
  `<h1>Lockheart privacy policy</h1>
<p class="muted">Last updated: December 2026</p>
<p>Lockheart is a private app for two people: you draw something, and it becomes your partner's lock screen.
This page explains what the app stores and why.</p>
<h2>What only the two of you can read</h2>
<p>From version 1.1.0 on, the two of you can turn on end-to-end encryption; couples who pair with it start with it. From then on your messages, photos, voice messages,
drawings, board, list, answers, the name of your countdown and your location are locked on your phone with a key that only your two phones have.
Our server stores and passes on what it can't open, and neither can we. If you both lose your phones and your recovery code, nobody can bring it back.</p>
<p>What you sent before that stays readable on our server until you choose to lock it too. The readable originals are then kept as a safety copy until we delete them.</p>
<p>The server always sees what it needs to deliver things: who you are paired with, when something is sent, seen or listened to, what kind of thing it is, its size and length,
your status, your taps and hearts, the date you got together and the countdown's date, and where your finger is while you're both in Touch.</p>
<h2>What we store</h2>
<ul>
  <li><b>Account</b>: your username, an optional display name, and your password (stored only as a one-way hash).</li>
  <li><b>Email</b> (optional): only if you add one. It's used to sign you in and to send you codes when you confirm it or forget your password, nothing else. Your partner doesn't see it, and you can remove it in Settings.</li>
  <li><b>Drawings</b>: the drawings and photos you send to your partner, as image files.</li>
  <li><b>Board, list and chat</b>: the special dates and photos you add to your board, the things you plan to do together, the messages, reactions, photos and voice messages you send each other, whether they arrived and were seen or listened to, and your answers to the question of the day. Details hidden inside photos, such as where they were taken, are removed on your phone or when they arrive.</li>
  <li><b>Voice messages</b>: the microphone is only on while you record one, and you decide whether to send it. Nothing is recorded in the background.</li>
  <li><b>Status</b>: the feeling or activity you pick. Your partner stops seeing it after a day.</li>
  <li><b>Location</b> (precise, if you allow it): your phone's last known position, updated when you open the app and sometimes when a drawing arrives. It is used only to show the distance between you and your partner. With end-to-end encryption it is first rounded to about 1 km and locked, and your partner's phone works out the distance; without it, it is stored on our server. Your partner never gets your exact location.</li>
  <li><b>Taps and dates</b>: when you send a "thinking of you" tap, and the dates you set (together since, countdown).</li>
  <li><b>Push token</b>: an identifier so your phone can receive your partner's drawings, taps and messages.</li>
</ul>
<h2>Who can see it</h2>
<p>Only you and the one person you paired with. Images are never public: they're only served to the two of you after sign-in.
Nothing is sold, used for ads, or shared with anyone else. Push notifications are delivered through Expo and Google Firebase Cloud Messaging, which see only the push token and the notification itself (with end-to-end encryption it only says that a message, photo or drawing came; without it, a chat message's notification includes its text).
Emails with codes are sent through Resend, which sees your email address and that email.</p>
<h2>Where it's stored</h2>
<p>On Lockheart's own server, over encrypted (HTTPS) connections. Every night it makes a backup of everything on it. It keeps the last 7 days of the database and only the newest copy of the images. They're on the same server, with an encrypted copy in Cloudflare's storage (R2) that Cloudflare can't open. What's locked stays locked in the backups too.</p>
<h2>Deleting your data</h2>
<p>You can delete your account at any time in the app: <b>Settings → Delete account</b>. This permanently removes your account and everything you sent.
See <a href="/delete-account">how to delete your account</a>.</p>
<h2>Contact</h2>
<p>Open an issue at <a href="https://github.com/urboifox/lockheart">github.com/urboifox/lockheart</a>.</p>`,
);

const DELETE_ACCOUNT = page(
  'Delete your account',
  `<h1>Delete your Lockheart account</h1>
<p>In the app, open <b>Settings → Delete account</b>, type your password, and confirm.</p>
<h2>What gets deleted</h2>
<ul>
  <li>Your account (username, display name, email, password hash) and all your sign-ins.</li>
  <li>Every drawing and photo you sent, including the image files.</li>
  <li>Your chat messages, voice messages, reactions and answers, and everything you added to your board and list.</li>
  <li>Your "thinking of you" taps and your last known location.</li>
</ul>
<p>What your partner sent or added stays in your partner's account. Deletion is immediate and permanent. It can stay in our backups for up to a week, until they are replaced, and it's never brought back from there.</p>
<p>Can't open the app anymore? Open an issue at <a href="https://github.com/urboifox/lockheart">github.com/urboifox/lockheart</a> with your username and we'll delete it for you.</p>`,
);

export function pageRoutes(playUrl?: string) {
  const app = new Hono();
  const front = landing(playUrl);
  app.get('/', (c) => c.html(front));
  app.get('/site/:name', (c) => {
    const file = FILES.get(c.req.param('name'));
    if (!file) return c.notFound();
    return c.body(file.body, 200, { 'Content-Type': file.type, 'Cache-Control': 'public, max-age=86400' });
  });
  app.get('/privacy', (c) => c.html(PRIVACY));
  app.get('/delete-account', (c) => c.html(DELETE_ACCOUNT));
  return app;
}
