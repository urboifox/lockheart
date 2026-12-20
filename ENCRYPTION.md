# End-to-end encryption: the plan

Status: built and tested on the emulator on 2026-12-20 (version 1.1.0). Not live yet, and the old chat isn't moved yet.

**Goal:** what the two of you write, say, draw and photograph can only be opened on your two phones. The server, its
backups, Expo and Google only ever hold scrambled data.

## What gets encrypted

| | Server sees today | After |
|---|---|---|
| Message text, captions, edits, reactions | everything | scrambled |
| Photos, drawings, voice messages (and their small previews and sound waves) | everything | scrambled |
| Board titles, dates and photos, the list, countdown label | everything | scrambled |
| Answers to the daily question | everything | scrambled |
| Live drawing in Touch | passes through memory | scrambled |
| Location | exact position | scrambled; the phones work out the distance |

**What the server still sees:** usernames, display names, emails, who is paired with whom, when something is sent and
read, how big it is, whether it's text, a photo or a voice message and how long that is, your mood status, taps, finger
positions in Touch, and the date you got together. It needs these to deliver things, count the love jar and send
notifications.

## How it works

1. **The key.** When two people pair, one phone makes a random 256-bit key. Each phone also has its own key pair
   (X25519). The couple's key is locked for the other phone with that, so the server passes on a box it can't open.
2. **Every item** is locked with AES-256-GCM, with a fresh random number each time. Its couple, type, id and sender are
   bound to it, so the server can't change an item or put it somewhere else without the phones noticing.
3. **The key lives** in the phone's secure storage (`expo-secure-store`, protected by the Android Keystore).
4. **Key versions.** Every item says which version of the key it uses. A new key can be made later, and old items still
   open.
5. **Safety code.** Both phones show the same 6 digits when a key is handed over. If they match, nobody in between
   swapped the keys, not even the server. Each phone commits to its key before it sees the other one, so the digits
   can't be forged by trying many keys.

No home-made encryption: only these standard building blocks from known libraries. How they're put together is ours, so it
gets its own tests and a separate security review before release.

## Losing a phone or deleting the app

| What happened | What to do |
|---|---|
| One phone | Log in, partner taps "Yes, it's them" after both compare the 6 digits. Everything comes back. |
| One phone, partner away | Type the recovery code. |
| Both phones | One types the recovery code, then approves the other. |
| Both phones, no recovery code | Accounts and pairing stay. Everything encrypted is gone for good. Start again with a new key. |
| Stolen phone | Logging in on the new phone signs the old one out, and a new key is used from then on. |

- **Recovery code:** 24 letters and numbers, one for both of you, made on the phone. The server gets a box that only
  this code opens, never the code. Too long to guess, so it needs no extra password.
- It's shown when encryption turns on, with a reminder until you confirm you saved it. Settings can show it or replace it.
- Unpairing: both phones delete the key. A new partner always means a new key.

## What changes in the app

- **Notifications** say "bunny sent you a message", "a photo" or "a voice message". Nothing from the content.
- **Photos and drawings** are downloaded, unlocked and kept in the app's private storage, instead of shown straight from
  the server. Small previews are made on the phone, because the server can't open the photo anymore.
- **The lock screen drawing** has to be unlocked while the app is closed.
- **Distance:** your partner's phone needs your position for it. It's rounded to about 1 km before it's sent, so your
  partner's phone never gets your exact spot either. Short distances get less exact.
- **The server** can't check anymore whether a file really is a photo. It only checks who sends it and how big it is.
- New screens: safety code, recovery code, "Waiting for your partner", and a Privacy section in Settings.
- The privacy policy and the Google Play data form are updated to match.

## Packages, permissions, build

- `expo-crypto` (Expo's own): AES and random numbers, in native code. **Needs a new build.**
- `@noble/curves` and `@noble/hashes`: the key exchange. Plain JavaScript, no native code.
- No new permissions.
- The app becomes version **1.1.0**. Updates over the air then can't reach older apps that don't have `expo-crypto`.

## Moving your existing chat

1. Back up the database and the files, and test restoring both. (First one made and tested on 2026-12-20:
   `~/lockheart-backups/full-before-encryption` on the server. Made again right before the move.)
2. Both phones get 1.1.0. Encryption turns on when both have the key. Home reminds you until you saved the recovery code.
3. One phone downloads the old items, encrypts them and uploads them again (Settings, Encryption, "Lock them too"). It can
   stop and continue at any time. The other phone compares by itself the next time the app opens.
4. The old version stays untouched next to the encrypted one. Both phones open every new item and compare it with the original
   before the app uses it. If anything fails, the old one is still there.
5. From then on the server refuses anything unencrypted for that couple.
6. **Last, and only with a separate OK:** delete the old readable files and every old server backup. After this there's no
   way back. Until this is done, the old messages are still readable there.

Everyone who signs up later is encrypted from the first message.

## Order of work

| Step | What | Done when |
|---|---|---|
| 1 | Try the encryption itself, measure speed | A 1600 px photo and a 5 minute voice message feel instant; works with the app closed |
| 2 | Keys: pairing, safety code, recovery code, new phone, stolen phone | Every row of the table above is tested, also with a server that cheats |
| 3 | Messages, photos, voice, drawings, notifications, lock screen | Nothing readable in the database, files, logs or pushes |
| 4 | Board, list, answers, reactions, countdown, Touch, location | Same check |
| 5 | Moving the old chat | Tested on a copy with an interrupted move, compared item by item |
| 6 | Security review, privacy page, then your build, your phones, then the move | You both use it for a few days before the old data is deleted |

If step 1 is too slow, I stop and tell you before building on it.

**The check for "nothing readable":** send known words, a known photo and a known recording, then search the whole
database, all files, server logs and notifications for them. This stays as an automatic test.

## What it does not protect against

- Someone with your unlocked phone.
- You as the publisher: a future version could leak messages. The public code lets people check, but they have to trust
  that the app on Google Play is built from it.
- Someone who steals the key from a phone can read what was locked with it. WhatsApp changes keys with every message and is
  stronger here. We keep one key so your history can come back on a new phone.
- Screenshots and what your partner saves.
- A server that works together with a stolen old phone could hold back the newest key and have you use the old one again.
- A recovery box made by someone's new phone holds only the keys that phone has.

## Decided

0. **No master key**, not even for the owner of the server. Reports, if they come, are messages someone chooses to send in.
1. **One phone per person.** Logging in signs the other phone out, and it deletes its key and what it kept.
2. **Distance is rounded** to about 1 km, so your partner's phone never gets your exact position.
3. **No public launch before 1.1.0.**
