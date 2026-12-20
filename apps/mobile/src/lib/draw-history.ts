import { useReducer } from 'react';
import type { Layer, Stroke } from './drawing';

/** Everything on the canvas. Never mutated, so keeping old versions for undo costs almost nothing. */
export type Doc = { strokes: Stroke[]; layers: Layer[]; background: string };

export type DrawState = { doc: Doc; past: Doc[]; future: Doc[] };
type Action =
  /** One undoable change. */
  | { type: 'edit'; fn: (d: Doc) => Doc }
  /** Remember the canvas as it is now; the `live` changes that follow undo back to here in one step. */
  | { type: 'checkpoint' }
  /** A change in the middle of a gesture (dragging, pinching), not a step of its own. */
  | { type: 'live'; fn: (d: Doc) => Doc }
  | { type: 'undo' }
  | { type: 'redo' };

const MAX_STEPS = 200;

export function reduceHistory(s: DrawState, a: Action): DrawState {
  switch (a.type) {
    case 'edit': {
      const doc = a.fn(s.doc);
      return doc === s.doc ? s : { doc, past: [...s.past, s.doc].slice(-MAX_STEPS), future: [] };
    }
    case 'checkpoint':
      return { doc: s.doc, past: [...s.past, s.doc].slice(-MAX_STEPS), future: [] };
    case 'live':
      return { ...s, doc: a.fn(s.doc) };
    case 'undo': {
      const doc = s.past[s.past.length - 1];
      return doc ? { doc, past: s.past.slice(0, -1), future: [...s.future, s.doc] } : s;
    }
    case 'redo': {
      const doc = s.future[s.future.length - 1];
      return doc ? { doc, past: [...s.past, s.doc], future: s.future.slice(0, -1) } : s;
    }
  }
}

export const emptyDrawing = (background: string): DrawState => ({ doc: { strokes: [], layers: [], background }, past: [], future: [] });

/** The canvas with undo and redo for every change: strokes, clear, background, photos and text. */
export function useDrawHistory(start: string | DrawState) {
  const [state, dispatch] = useReducer(reduceHistory, start, (s) => (typeof s === 'string' ? emptyDrawing(s) : s));
  return { ...state, dispatch };
}
