import type { ReadyPhoto } from './photo-upload';

/** A photo on its way to the chat. `make` shrinks it and draws on it what you drew, off the screen you're leaving. */
export type PhotoToSend = { make: () => Promise<ReadyPhoto>; caption: string };
type Picks = { uris: string[]; onSend: (photos: PhotoToSend[]) => void };

export const MAX_PICKS = 10;
let picks: Picks | null = null;

/** Hands photos to the screen where you draw on them, which can't get a function through its address. */
export const setPicks = (next: Picks) => {
  picks = next;
};
export const getPicks = () => picks;
