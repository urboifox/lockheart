export const colors = {
  rose: '#E8456B',
  roseDark: '#C7304F',
  roseSoft: '#F7A9BA',
  /** Your own messages: light enough for dark text, still clear on the pink liquid. */
  mine: '#F9C3CF',
  blush: '#FFE4EA',
  cream: '#FFF7F8',
  ink: '#3A1F2A',
  muted: '#8C6B77',
  line: '#F2CDD6',
  white: '#FFFFFF',
  danger: '#C62828',
  dangerSoft: '#FDECEC',
};

export const radius = { sm: 10, md: 16, lg: 24, xl: 32, pill: 999 };
export const space = (n: number) => n * 4;

/** Height of the floating tab bar and how much room it takes above the system bar. */
export const TAB_BAR_HEIGHT = 60;
export const TAB_BAR_SPACE = TAB_BAR_HEIGHT + 10;

/** Soft, warm shadow for cards and floating buttons. */
export const shadow = {
  card: { elevation: 2, shadowColor: '#C7304F', shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  float: { elevation: 6, shadowColor: '#C7304F', shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
} as const;

/** For every text input: a pink caret, and the same pink for selected text. */
export const pinkCaret = { cursorColor: colors.rose, selectionHandleColor: colors.rose, selectionColor: 'rgba(232,69,107,0.28)' };
