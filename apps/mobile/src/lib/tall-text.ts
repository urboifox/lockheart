const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/** Arabic letters hang lower than Latin ones: without a taller line, their bottoms get cut off. Add after the normal style. */
export const tallText = (text: string, fontSize: number) => (ARABIC.test(text) ? { lineHeight: Math.round(fontSize * 1.75) } : null);
